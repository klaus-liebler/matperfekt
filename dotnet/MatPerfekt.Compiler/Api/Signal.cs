// Signalverarbeitung für Messdaten (wie filter, xcorr, pwelch, hamming, hann in MATLAB).
#nullable disable
using System;
using System.Linq;
using System.Numerics;

namespace MatPerfekt.Scripting
{
    /// <summary>Kreuzkorrelation: R[i] gehört zur Verschiebung Lags[i] (R(m) = Σ x(n+m)·y(n)).</summary>
    public sealed record XcorrResult(double[] R, int[] Lags);

    /// <summary>Spektrale Leistungsdichte: Pxx[i] bei der Frequenz F[i] (in Hz mit fs, sonst rad/Abtastschritt).</summary>
    public sealed record PsdResult(double[] Pxx, double[] F);

    public static partial class Script
    {
        /// <summary>
        /// Digitales Filter (wie filter): a[0]·y(n) = Σ b[k]·x(n−k) − Σ a[k]·y(n−k), k ≥ 1. Direktform II transponiert wie
        /// MATLAB; zi: Anfangszustand (Länge max(Länge a, Länge b) − 1), sonst Ruhe.
        /// </summary>
        public static double[] Filter(double[] b, double[] a, double[] x, double[] zi = null) => Filter(b, a, x, zi, out _);

        /// <summary>Filter mit Endzustand zf (wie [y, zf] = filter(b, a, x, zi)), etwa zum blockweisen Filtern</summary>
        public static double[] Filter(double[] b, double[] a, double[] x, double[] zi, out double[] zf)
        {
            if (b == null || a == null || x == null) throw new ArgumentNullException();
            if (b.Length == 0 || a.Length == 0) throw new ArgumentException("Filter: a und b dürfen nicht leer sein");
            if (a[0] == 0) throw new ArgumentException("Filter: a[0] darf nicht null sein");
            int n = Math.Max(a.Length, b.Length);
            var bn = new double[n]; var an = new double[n];
            for (int i = 0; i < b.Length; i++) bn[i] = b[i] / a[0];
            for (int i = 0; i < a.Length; i++) an[i] = a[i] / a[0];
            var z = new double[n];
            if (zi != null)
            {
                if (zi.Length != n - 1) throw new ArgumentException($"Filter: zi muss {n - 1} Werte haben");
                Array.Copy(zi, z, n - 1);
            }
            var y = new double[x.Length];
            for (int k = 0; k < x.Length; k++)
            {
                double yk = bn[0] * x[k] + z[0];
                for (int i = 1; i < n; i++) z[i - 1] = bn[i] * x[k] + z[i] - an[i] * yk;
                y[k] = yk;
            }
            zf = z.Take(n - 1).ToArray();
            return y;
        }

        /// <summary>
        /// Kreuzkorrelation (wie [r, lags] = xcorr(x, y, maxlag, scale)); ohne y die Autokorrelation. Verschiedene Längen
        /// werden mit Nullen aufgefüllt. scale: "none", "biased" (durch N), "unbiased" (durch N − |m|), "normalized"
        /// bzw. "coeff" (Autokorrelation bei 0 gleich 1). maxlag &lt; 0: alle Verschiebungen.
        /// </summary>
        public static XcorrResult Xcorr(double[] x, double[] y = null, int maxlag = -1, string scale = "none")
        {
            if (x == null || x.Length == 0) throw new ArgumentException("Xcorr: x ist leer");
            bool auto = y == null; y ??= x;
            int n = Math.Max(x.Length, y.Length);
            var xs = x.Concat(new double[n - x.Length]).ToArray(); var ys = y.Concat(new double[n - y.Length]).ToArray();
            if (maxlag < 0) maxlag = n - 1;
            if (maxlag > n - 1) throw new ArgumentException($"Xcorr: maxlag höchstens {n - 1}");
            var lags = Enumerable.Range(-maxlag, 2 * maxlag + 1).ToArray();
            var r = lags.Select(m =>
            {
                double s = 0;
                for (int i = Math.Max(0, -m); i < n && i + m < n; i++) s += xs[i + m] * ys[i];
                return s;
            }).ToArray();
            switch ((scale ?? "none").ToLowerInvariant())
            {
                case "none": break;
                case "biased": r = r.Select(v => v / n).ToArray(); break;
                case "unbiased": r = r.Select((v, i) => v / (n - Math.Abs(lags[i]))).ToArray(); break;
                case "normalized": case "coeff":
                    if (x.Length != y.Length) throw new ArgumentException("Xcorr: \"normalized\" braucht gleich lange Vektoren");
                    double nx = xs.Sum(v => v * v), ny = ys.Sum(v => v * v);
                    double c = auto ? nx : Math.Sqrt(nx * ny);
                    r = r.Select(v => v / c).ToArray(); break;
                default: throw new ArgumentException($"Xcorr: scale \"{scale}\" gibt es nicht (none, biased, unbiased, normalized)");
            }
            return new XcorrResult(r, lags);
        }

        /// <summary>Hamming-Fenster der Länge n (symmetrisch wie hamming(n))</summary>
        public static double[] Hamming(int n) => n == 1 ? new[] { 1.0 } : Enumerable.Range(0, n).Select(k => 0.54 - 0.46 * Math.Cos(2 * Math.PI * k / (n - 1))).ToArray();

        /// <summary>Hann-Fenster der Länge n (symmetrisch wie hann(n))</summary>
        public static double[] Hann(int n) => n == 1 ? new[] { 1.0 } : Enumerable.Range(0, n).Select(k => 0.5 - 0.5 * Math.Cos(2 * Math.PI * k / (n - 1))).ToArray();

        /// <summary>
        /// Leistungsdichtespektrum nach Welch (wie [pxx, f] = pwelch(x, window, noverlap, nfft, fs)): Segmente mit Fenster
        /// (Vorgabe: Hamming, Länge so, dass 8 Segmente mit 50 % Überlappung entstehen), gemittelte Periodogramme, einseitig.
        /// windowLength statt window: Hamming dieser Länge. fs in Hz (Vorgabe: ohne, dann F in rad/Abtastschritt).
        /// Σ Pxx·ΔF ist die mittlere Leistung (Varianz bei mittelwertfreien Signalen).
        /// </summary>
        public static PsdResult Pwelch(double[] x, double[] window = null, int noverlap = -1, int nfft = -1, double fs = double.NaN, int windowLength = 0)
        {
            if (x == null || x.Length < 2) throw new ArgumentException("Pwelch: x braucht mindestens 2 Werte");
            int N = x.Length;
            if (window == null)
            {
                int L = windowLength > 0 ? windowLength : Math.Max(1, (int)(N / 4.5));
                window = Hamming(L);
            }
            int len = window.Length;
            if (len > N) throw new ArgumentException($"Pwelch: Fenster ({len}) länger als das Signal ({N})");
            if (noverlap < 0) noverlap = len / 2;
            if (noverlap >= len) throw new ArgumentException("Pwelch: noverlap muss kleiner als die Fensterlänge sein");
            if (nfft <= 0) nfft = Math.Max(256, (int)Math.Pow(2, Math.Ceiling(Math.Log2(len))));
            int segments = (N - noverlap) / (len - noverlap);
            double u = window.Sum(w => w * w);
            int half = nfft / 2 + 1;
            var p = new double[half];
            for (int s = 0; s < segments; s++)
            {
                var seg = new double[len];
                for (int i = 0; i < len; i++) seg[i] = x[s * (len - noverlap) + i] * window[i];
                var X = Fft(seg, nfft);
                for (int k = 0; k < half; k++) p[k] += X[k].Magnitude * X[k].Magnitude;
            }
            bool hz = !double.IsNaN(fs);
            double norm = segments * u * (hz ? fs : 2 * Math.PI);
            for (int k = 0; k < half; k++)
            {
                p[k] /= norm;
                // einseitig: alles außer Gleichanteil (und Nyquist bei geradem nfft) doppelt
                if (k > 0 && !(nfft % 2 == 0 && k == half - 1)) p[k] *= 2;
            }
            var f = Enumerable.Range(0, half).Select(k => k * (hz ? fs : 2 * Math.PI) / nfft).ToArray();
            return new PsdResult(p, f);
        }
    }
}
