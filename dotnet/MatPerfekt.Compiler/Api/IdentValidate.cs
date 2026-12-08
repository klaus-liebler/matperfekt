// Nichtparametrische Schätzung (spa, etfe, cra), Validierung (compare mit Vorhersagehorizont, predict, resid, aic, fpe, present)
// und rekursive Schätzung (recursiveARX, rarx).
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;
using System.Text;

namespace MatPerfekt.Scripting
{
    /// <summary>Frequenzgang aus Messdaten (wie idfrd aus spa oder etfe): Frequenzen W in rad/s und komplexe Werte H.</summary>
    public sealed class Frd
    {
        internal Frd(double[] w, Complex[] h, double ts, string method) { W = w; H = h; Ts = ts; Method = method; }
        public double[] W { get; }
        public Complex[] H { get; }
        public double Ts { get; }
        /// <summary>Verfahren: "spa", "etfe" oder "frestimate".</summary>
        public string Method { get; }
        public double[] Mag => H.Select(Complex.Abs).ToArray();
        /// <summary>Phase in Grad, entfaltet.</summary>
        public double[] PhaseDeg
        {
            get
            {
                var p = H.Select(z => z.Phase).ToArray();
                for (int i = 1; i < p.Length; i++) p[i] -= 2 * Math.PI * Math.Round((p[i] - p[i - 1]) / (2 * Math.PI));
                return p.Select(v => v * 180 / Math.PI).ToArray();
            }
        }
        public override string ToString() => $"Frequenzgang aus Daten ({Method}), {W.Length} Frequenzen von {Script.Num(W[0])} bis {Script.Num(W[^1])} rad/s";
    }

    /// <summary>Ergebnis von Resid: Residuen, normierte Auto- und Kreuzkorrelation, 99-%-Grenze und wie viele Werte sie überschreiten.</summary>
    public sealed record ResidResult(double[] E, int[] Lags, double[] Ree, int[] CrossLags, double[] Reu, double Bound, int OutsideAuto, int OutsideCross)
    {
        /// <summary>Residuen sind weiß: keine Autokorrelation (ab Verschiebung 1) außerhalb der Grenze.</summary>
        public bool IsWhite => OutsideAuto == 0;
        /// <summary>Residuen sind unabhängig vom Eingang: keine Kreuzkorrelation außerhalb der Grenze.</summary>
        public bool IsIndependent => OutsideCross == 0;
        public override string ToString() =>
            $"Residuen: Autokorrelation {OutsideAuto} von {Lags.Length - 1} Werten außerhalb ±{Script.Num(Bound)}, Kreuzkorrelation mit u {OutsideCross} von {CrossLags.Length}";
    }

    /// <summary>Ergebnis von Rarx: Parameterverlauf (eine Zeile je Abtastschritt), Vorhersage ŷ und das Modell am Ende.</summary>
    public sealed record RarxResult(Matrix Theta, double[] YHat, IdPoly Model);

    /// <summary>
    /// Rekursive ARX-Schätzung (wie recursiveARX, rekursive kleinste Quadrate mit Vergessensfaktor): Step(y, u) je Abtastschritt
    /// aktualisiert die Parameter. Für Online-Identifikation, z. B. im Skript neben einem laufenden Versuch.
    /// </summary>
    public sealed class RecursiveArx
    {
        private readonly int na, nb, nk;
        private readonly double p0;
        private double[] theta, yHist, uHist;
        public RecursiveArx(int na, int nb, int nk = 1, double lambda = 1, double p0 = 1e4)
        {
            if (na < 0 || nb < 1 || nk < 0) throw new ArgumentException("RecursiveArx: na ≥ 0, nb ≥ 1, nk ≥ 0");
            if (!(lambda > 0 && lambda <= 1)) throw new ArgumentException("RecursiveArx: Vergessensfaktor 0 < lambda ≤ 1");
            if (!(p0 > 0)) throw new ArgumentException("RecursiveArx: p0 muss > 0 sein");
            this.na = na; this.nb = nb; this.nk = nk; this.p0 = p0; Lambda = lambda;
            Reset();
        }
        /// <summary>Vergessensfaktor (1: alles gleich gewichtet, 0,98: Gedächtnis etwa 50 Schritte).</summary>
        public double Lambda { get; set; }
        /// <summary>Kovarianzmatrix der Parameter (Anfang p0·I).</summary>
        public Matrix P { get; private set; }
        /// <summary>Parameter {a1 … ana, b(nk) … }.</summary>
        public double[] Parameters => (double[])theta.Clone();
        public double[] A => new[] { 1.0 }.Concat(theta.Take(na)).ToArray();
        public double[] B => new double[nk].Concat(theta.Skip(na)).ToArray();
        /// <summary>Vorhersage ŷ des letzten Schritts (vor der Aktualisierung).</summary>
        public double EstimatedOutput { get; private set; }
        /// <summary>Vorhersagefehler y − ŷ des letzten Schritts.</summary>
        public double Error { get; private set; }
        public void Reset()
        {
            theta = new double[na + nb]; yHist = new double[na]; uHist = new double[nk + nb];
            P = Matrix.Eye(na + nb) * p0;
        }
        /// <summary>Ein Abtastschritt mit Messung y und Eingang u zum selben Zeitpunkt; gibt die neuen Parameter zurück.</summary>
        public double[] Step(double y, double u)
        {
            // u(t) vorne in die Eingangsgeschichte
            for (int k = uHist.Length - 1; k > 0; k--) uHist[k] = uHist[k - 1];
            if (uHist.Length > 0) uHist[0] = u;
            int n = na + nb;
            var phi = new double[n];
            for (int k = 0; k < na; k++) phi[k] = -yHist[k];
            for (int k = 0; k < nb; k++) phi[na + k] = uHist[nk + k];
            double yh = 0; for (int k = 0; k < n; k++) yh += phi[k] * theta[k];
            EstimatedOutput = yh; Error = y - yh;
            var pphi = new double[n];
            for (int a = 0; a < n; a++) { double s = 0; for (int b = 0; b < n; b++) s += P[a, b] * phi[b]; pphi[a] = s; }
            double den = Lambda; for (int a = 0; a < n; a++) den += phi[a] * pphi[a];
            var newP = new Matrix(n, n);
            for (int a = 0; a < n; a++)
            {
                theta[a] += pphi[a] / den * Error;
                for (int b = 0; b < n; b++) newP[a, b] = (P[a, b] - pphi[a] * pphi[b] / den) / Lambda;
            }
            P = newP;
            for (int k = yHist.Length - 1; k > 0; k--) yHist[k] = yHist[k - 1];
            if (yHist.Length > 0) yHist[0] = y;
            return Parameters;
        }
    }

    public static partial class Script
    {
        // ================= nichtparametrisch =================

        /// <summary>
        /// Frequenzgang aus Daten mit der Spektralanalyse nach Blackman-Tukey (wie spa(data, M, w)): Kovarianzen bis Verschiebung M,
        /// Hann-Fenster, G = Φyu/Φu. M (Vorgabe min(30, N/10)): größer heißt feiner aufgelöst, aber unruhiger.
        /// w: Frequenzen in rad/s (Vorgabe 128 Werte bis zur Nyquist-Frequenz).
        /// </summary>
        public static Frd Spa(IdData data, int M = 0, double[] w = null)
        {
            var (y, u, ts) = OneSegment(data, "Spa");
            int n = y.Length;
            if (M <= 0) M = Math.Min(30, n / 10);
            if (M < 2 || M >= n) throw new ArgumentException($"Spa: M muss zwischen 2 und {n - 1} liegen");
            w ??= Enumerable.Range(1, 128).Select(k => k / 128.0 * Math.PI / ts).ToArray();
            double Cov(double[] a, double[] b, int tau)
            {
                // (1/N)·Σ a(t + τ)·b(t)
                double s = 0;
                for (int t = Math.Max(0, -tau); t < n && t + tau < n; t++) s += a[t + tau] * b[t];
                return s / n;
            }
            var ruu = new double[M + 1]; var ryu = new double[2 * M + 1];
            for (int tau = 0; tau <= M; tau++) ruu[tau] = Cov(u, u, tau);
            for (int tau = -M; tau <= M; tau++) ryu[tau + M] = Cov(y, u, tau);
            double Win(int tau) => 0.5 * (1 + Math.Cos(Math.PI * tau / M));
            var h = w.Select(om =>
            {
                double wt = om * ts;
                Complex pu = ruu[0], pyu = ryu[M];
                for (int tau = 1; tau <= M; tau++)
                {
                    pu += 2 * Win(tau) * ruu[tau] * Math.Cos(wt * tau);
                    pyu += Win(tau) * (ryu[M + tau] * Complex.FromPolarCoordinates(1, -wt * tau) + ryu[M - tau] * Complex.FromPolarCoordinates(1, wt * tau));
                }
                return pyu / pu;
            }).ToArray();
            return new Frd(w, h, ts, "spa");
        }

        /// <summary>
        /// Empirischer Frequenzgang Y(ω)/U(ω) aus der FFT (wie etfe(data, M)). M &gt; 0 glättet mit einem Hamming-Fenster über etwa N/M
        /// Frequenzen (Φyu/Φu); ohne Glättung ist das Ergebnis bei Rauschen sehr unruhig.
        /// </summary>
        public static Frd Etfe(IdData data, int M = 0)
        {
            var (y, u, ts) = OneSegment(data, "Etfe");
            int nfft = 256; while (nfft < y.Length) nfft *= 2;
            var Y = Fft(y, nfft); var U = Fft(u, nfft);
            int half = nfft / 2;
            var pyu = Enumerable.Range(0, half + 1).Select(k => Y[k] * Complex.Conjugate(U[k])).ToArray();
            var pu = Enumerable.Range(0, half + 1).Select(k => U[k].Magnitude * U[k].Magnitude).ToArray();
            if (M > 0)
            {
                int len = Math.Max(3, 2 * (nfft / (2 * M)) + 1), hl = len / 2;
                var win = Hamming(len);
                Complex[] sy = new Complex[half + 1]; double[] su = new double[half + 1];
                for (int k = 0; k <= half; k++)
                    for (int j = -hl; j <= hl; j++)
                    {
                        int i = Math.Abs(k + j); if (i > half) i = 2 * half - i;   // an den Rändern spiegeln
                        sy[k] += win[j + hl] * (k + j < 0 ? Complex.Conjugate(pyu[i]) : pyu[i]);
                        su[k] += win[j + hl] * pu[i];
                    }
                pyu = sy; pu = su;
            }
            var w = Enumerable.Range(1, half).Select(k => 2 * Math.PI * k / (nfft * ts)).ToArray();
            var h = Enumerable.Range(1, half).Select(k => pu[k] > 0 ? pyu[k] / pu[k] : Complex.NaN).ToArray();
            return new Frd(w, h, ts, "etfe");
        }

        /// <summary>
        /// Impulsantwort durch Korrelationsanalyse (wie cra(data, M, na)): Eingang mit einem AR-Modell der Ordnung na weiß machen,
        /// dann g(k) = R_yu(k)/R_uu(0) für k = 0 … M. Zeichnet die Werte mit der 99-%-Grenze.
        /// </summary>
        public static double[] Cra(IdData data, int M = 20, int na = 10)
        {
            var (y, u, ts) = OneSegment(data, "Cra");
            if (M < 1 || M >= y.Length / 2) throw new ArgumentException("Cra: M zwischen 1 und N/2");
            var a = na > 0 ? ArLs(new[] { (u, u) }, na) : new[] { 1.0 };
            var uf = Filter(a, new[] { 1.0 }, u); var yf = Filter(a, new[] { 1.0 }, y);
            int n = y.Length;
            double ruu = uf.Sum(v => v * v) / n;
            var g = Enumerable.Range(0, M + 1).Select(k => { double s = 0; for (int t = 0; t + k < n; t++) s += yf[t + k] * uf[t]; return s / n / ruu; }).ToArray();
            double ryy = yf.Sum(v => v * v) / n, bound = 2.58 * Math.Sqrt(ryy / ruu / n);
            var k = Enumerable.Range(0, M + 1).Select(i => i * ts).ToArray();
            Plot(k, g, "Impulsantwort", "o");
            Plot(new[] { 0, M * ts }, new[] { bound, bound }, "99 %", "dash");
            Plot(new[] { 0, M * ts }, new[] { -bound, -bound }, "", "dash");
            Labels(title: "Korrelationsanalyse", xlabel: "t in s", ylabel: "g");
            return g;
        }

        /// <summary>Frequenzgang aus Daten (Spa, Etfe) und Modelle in einem Bode-Diagramm, Modelle auf denselben Frequenzen.</summary>
        public static FreqResponse Bode(Frd data, params Lti[] systems)
        {
            Subplot(2, 1, 1, "Bode-Diagramm");
            Plot(data.W, data.Mag.Select(m => 20 * Math.Log10(m)).ToArray(), $"Daten ({data.Method})");
            var rs = systems.Select(s => BodeResponse(s, data.W)).ToArray();
            for (int i = 0; i < rs.Length; i++) Plot(rs[i].W, rs[i].Mag.Select(m => 20 * Math.Log10(m)).ToArray(), systems[i].Name != "" ? systems[i].Name : $"Modell {i + 1}");
            Labels(ylabel: "Betrag in dB", xscale: "log");
            Subplot(2, 1, 2);
            var ph = data.PhaseDeg;
            Plot(data.W, ph, $"Daten ({data.Method})");
            for (int i = 0; i < rs.Length; i++)
            {
                // Phase des Modells auf denselben 360°-Zweig wie die Daten
                double shift = 360 * Math.Round((ph[0] - rs[i].PhaseDeg[0]) / 360);
                Plot(rs[i].W, rs[i].PhaseDeg.Select(v => v + shift).ToArray(), systems[i].Name != "" ? systems[i].Name : $"Modell {i + 1}");
            }
            Labels(ylabel: "Phase in °", xlabel: "ω in rad/s", xscale: "log");
            return new FreqResponse(data.W, data.Mag, ph, data.H);
        }

        // ================= Validierung =================

        /// <summary>
        /// Vorhersage k Schritte voraus (wie predict(model, data, k)): ŷ(t) aus den Messungen bis t − k und dem Eingang. Bei Modellen
        /// ohne Störmodell (Oe, Tfest, Procest, Ssest) ist das die Simulation. Ergebnis mit dem Arbeitspunkt Y0.
        /// </summary>
        public static double[] Predict(IdModel model, IdData data, int k = 1)
        {
            if (k < 1) throw new ArgumentException("Predict: Horizont k ≥ 1");
            var parts = data.Parts ?? new[] { data };
            return Responses(model, data, k).SelectMany((yh, i) => yh.Select(v => v + parts[i].Y0)).ToArray();
        }

        /// <summary>
        /// Messung und Modelle vergleichen mit Vorhersagehorizont k (wie compare(data, m1, m2, k)); int.MaxValue heißt Simulation.
        /// Zeichnet Messung und Modellausgänge, gibt den Fit je Modell in % zurück.
        /// </summary>
        public static double[] Compare(IdData data, int horizon, params IdModel[] models)
        {
            if (horizon < 1) throw new ArgumentException("Compare: Horizont ≥ 1 (int.MaxValue: Simulation)");
            var parts = data.Parts ?? new[] { data };
            var y = parts.SelectMany(p => p.Y.Select(v => v - p.Y0)).ToArray();
            Plot(data.T, data.Y, "Messung");
            var fits = new double[models.Length];
            string how = horizon == int.MaxValue ? "" : $", {horizon} Schritt{(horizon > 1 ? "e" : "")} voraus";
            for (int i = 0; i < models.Length; i++)
            {
                var yh = Responses(models[i], data, horizon);
                var flat = yh.SelectMany(v => v).ToArray();
                fits[i] = FitPercent(y, flat);
                var shown = yh.SelectMany((v, s) => v.Select(x => x + parts[s].Y0)).ToArray();
                string name = models[i].Sys.Name != "" ? models[i].Sys.Name : models.Length > 1 ? $"Modell {i + 1}" : "Modell";
                Plot(data.T, shown, $"{name}: {Num(Math.Round(fits[i], 1))} %");
            }
            Labels(title: $"Vergleich mit der Messung{how}", xlabel: "t in s", ylabel: data.OutputName);
            return fits;
        }
        /// <summary>Messung und identifizierte Modelle vergleichen (Simulation), wie compare(data, m1, m2).</summary>
        public static double[] Compare(IdData data, params IdModel[] models) => Compare(data, int.MaxValue, models);

        /// <summary>
        /// Residuenanalyse (wie resid(data, model)): Autokorrelation der Residuen (soll weiß sein) und Kreuzkorrelation mit dem Eingang
        /// (soll null sein) bis Verschiebung maxLag, mit 99-%-Grenze ±2,58/√N. Zeichnet beide.
        /// </summary>
        public static ResidResult Resid(IdData data, IdModel model, int maxLag = 25)
        {
            var parts = data.Parts ?? new[] { data };
            var y = parts.SelectMany(p => p.Y.Select(v => v - p.Y0)).ToArray();
            var u = parts.SelectMany(p => p.U.Select(v => v - p.U0)).ToArray();
            var yh = Responses(model, data, 1).SelectMany(v => v).ToArray();
            var e = y.Select((v, i) => v - yh[i]).ToArray();
            int n = e.Length;
            if (maxLag < 1 || maxLag >= n / 2) throw new ArgumentException("Resid: maxLag zwischen 1 und N/2");
            double ee = e.Sum(v => v * v), uu = u.Sum(v => v * v);
            var lags = Enumerable.Range(0, maxLag + 1).ToArray();
            var ree = lags.Select(tau => { double s = 0; for (int t = 0; t + tau < n; t++) s += e[t + tau] * e[t]; return s / ee; }).ToArray();
            var cl = Enumerable.Range(-maxLag, 2 * maxLag + 1).ToArray();
            var reu = cl.Select(tau => { double s = 0; for (int t = Math.Max(0, -tau); t < n && t + tau < n; t++) s += e[t + tau] * u[t]; return uu > 0 ? s / Math.Sqrt(ee * uu) : 0; }).ToArray();
            double bound = 2.58 / Math.Sqrt(n);
            int outA = ree.Skip(1).Count(v => Math.Abs(v) > bound), outC = reu.Count(v => Math.Abs(v) > bound);
            Subplot(2, 1, 1, "Autokorrelation der Residuen");
            Plot(lags.Select(v => (double)v).ToArray(), ree, "R_ee", "o");
            Plot(new[] { 0.0, maxLag }, new[] { bound, bound }, "99 %", "dash");
            Plot(new[] { 0.0, maxLag }, new[] { -bound, -bound }, "", "dash");
            Subplot(2, 1, 2, "Kreuzkorrelation Residuen – Eingang");
            Plot(cl.Select(v => (double)v).ToArray(), reu, "R_eu", "o");
            Plot(new[] { -maxLag, (double)maxLag }, new[] { bound, bound }, "99 %", "dash");
            Plot(new[] { -maxLag, (double)maxLag }, new[] { -bound, -bound }, "", "dash");
            Labels(xlabel: "Verschiebung in Takten");
            return new ResidResult(e, lags, ree, cl, reu, bound, outA, outC);
        }

        /// <summary>Akaike-Informationskriterium je Modell (wie aic(m1, m2, …)); kleiner ist besser.</summary>
        public static double[] Aic(params IdModel[] models) => models.Select(m => m.Aic).ToArray();
        /// <summary>Final Prediction Error je Modell (wie fpe(m1, m2, …)); kleiner ist besser.</summary>
        public static double[] Fpe(params IdModel[] models) => models.Select(m => m.Fpe).ToArray();

        /// <summary>Modell mit Parametern ± Standardabweichung und Gütemaßen ausgeben (wie present).</summary>
        public static void Present(IdModel model)
        {
            var sb = new StringBuilder();
            sb.AppendLine(model.ToString());
            if (model.Parameters.Count > 0)
            {
                sb.AppendLine("\n  Parameter (± Standardabweichung):");
                foreach (var p in model.Parameters) sb.AppendLine($"    {p}");
            }
            sb.Append($"\n  N = {model.N}, Parameter: {model.Npar}, MSE = {Num(model.Mse)}, FPE = {Num(model.Fpe)}, AIC = {Num(model.Aic)}");
            Print(sb.ToString());
        }

        // ================= rekursiv =================

        /// <summary>
        /// ARX rekursiv über die ganzen Daten (wie rarx bzw. recursiveARX in einer Schleife): Parameterverlauf, Vorhersage und Modell am Ende.
        /// lambda &lt; 1 vergisst alte Daten (für zeitveränderliche Strecken).
        /// </summary>
        public static RarxResult Rarx(IdData data, int na, int nb, int nk = 1, double lambda = 1)
        {
            var segs = Segments(data, "Rarx");
            var est = new RecursiveArx(na, nb, nk, lambda);
            int n = segs.Sum(s => s.Y.Length), row = 0;
            var theta = new Matrix(n, na + nb); var yh = new double[n];
            foreach (var (y, u) in segs)
                for (int t = 0; t < y.Length; t++, row++)
                {
                    var th = est.Step(y[t], u[t]);
                    yh[row] = est.EstimatedOutput;
                    for (int k = 0; k < th.Length; k++) theta[row, k] = th[k];
                }
            var model = Build(data, segs, new Orders(na, nb, 0, 0, 0, nk), est.Parameters, "ARX", null, 0);
            var parts = data.Parts ?? new[] { data };
            int p0 = 0;
            var shown = new double[n];
            foreach (var p in parts) for (int t = 0; t < p.Length; t++, p0++) shown[p0] = yh[p0] + p.Y0;
            return new RarxResult(theta, shown, model);
        }

        // ================= intern =================

        private static (double[] Y, double[] U, double Ts) OneSegment(IdData data, string who)
        {
            var segs = Segments(data, who);
            if (segs.Length > 1) throw new ArgumentException($"{who}: nur ein Versuch (GetExp(i))");
            return (segs[0].Y, segs[0].U, UniformTs(data, who));
        }

        /// <summary>Modellausgang je Versuch (Abweichung vom Arbeitspunkt): k Schritte voraus, int.MaxValue = Simulation.</summary>
        internal static double[][] Responses(IdModel model, IdData data, int k)
        {
            if (model is IdPoly p)
            {
                var segs = Segments(data, "Vorhersage");
                if (Math.Abs(UniformTs(data, "Vorhersage") - p.Ts) > 1e-9 * p.Ts)
                    throw new ArgumentException($"Vorhersage: Modell mit Ts = {Num(p.Ts)} s passt nicht zu Daten mit Ts = {Num(UniformTs(data, "Vorhersage"))} s");
                var af = QMul(p.A, p.F);
                return segs.Select(s => KStep(p, s.Y, s.U, k, af)).ToArray();
            }
            if (model.Sys.IsDiscrete)
            {
                var segs = Segments(data, "Vorhersage");
                var (num, den) = Pad(model.Sys);
                return segs.Select(s => Filter(num, den, s.U)).ToArray();
            }
            var (t, _, u) = Increments(data);
            return new[] { Simulate(model.Sys, t, u) };
        }

        /// <summary>k-Schritt-Vorhersage ŷ = (1 − H̄k·H⁻¹)·y + H̄k·H⁻¹·G·u mit H = C/(A·D), G = B/(A·F), H̄k = die ersten k Werte der Impulsantwort von H.</summary>
        private static double[] KStep(IdPoly p, double[] y, double[] u, int k, double[] af)
        {
            if (k >= y.Length) return Filter(p.B, af, u);
            var ad = QMul(p.A, p.D);
            var delta = new double[k]; delta[0] = 1;
            var hk = Filter(p.C, ad, delta);
            var yPart = Filter(QMul(hk, ad), p.C, y);
            var uPart = Filter(QMul(hk, QMul(p.D, p.B.Length > 0 ? p.B : new[] { 0.0 })), QMul(p.C, p.F), u);
            return y.Select((v, i) => v - yPart[i] + uPart[i]).ToArray();
        }
    }
}
