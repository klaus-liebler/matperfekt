// Messdaten für die Identifikation aufbereiten (wie detrend, retrend, idfilt, resample, merge, plot(data)) und Testsignale (idinput).
// Dazu Butterworth-Filter (butter) und nullphasiges Filtern (filtfilt).
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace MatPerfekt.Scripting
{
    /// <summary>Von Detrend entfernter Trend (wie TrendInfo): Ausgang und Eingang je Offset + Steigung·(t − T0).</summary>
    public sealed record IdTrend(double YOffset, double YSlope, double UOffset, double USlope, double T0)
    {
        public override string ToString() => $"Ausgang: {Line(YOffset, YSlope)}, Eingang: {Line(UOffset, USlope)}";
        private string Line(double off, double slope)
        {
            if (slope == 0) return Script.Num(off);
            string t = T0 == 0 ? "t" : $"(t − {Script.Num(T0)})";
            return $"{Script.Num(off)} {(slope < 0 ? "−" : "+")} {Script.Num(Math.Abs(slope))}·{t}";
        }
    }

    public static partial class Script
    {
        /// <summary>
        /// Mittelwert (order 0) oder Gerade (order 1) aus Ausgang und Eingang entfernen (wie detrend(data, order)). Danach ist der
        /// Arbeitspunkt Y0 = U0 = 0; der entfernte Trend steht in Trend, Retrend rechnet ihn zurück.
        /// </summary>
        public static IdData Detrend(IdData d, int order = 0)
        {
            if (order is not (0 or 1)) throw new ArgumentException("Detrend: order 0 (Mittelwert) oder 1 (Gerade)");
            if (d.Parts != null) return Merge(d.Parts.Select(p => Detrend(p, order)).ToArray());
            double t0 = d.T[0];
            (double Off, double Slope) Line(double[] v)
            {
                if (order == 0) return (v.Average(), 0);
                double tm = d.T.Average() - t0, vm = v.Average(), sxy = 0, sxx = 0;
                for (int i = 0; i < v.Length; i++) { double x = d.T[i] - t0 - tm; sxy += x * (v[i] - vm); sxx += x * x; }
                double k = sxy / sxx;
                return (vm - k * tm, k);
            }
            var (yo, ys) = Line(d.Y); var (uo, us) = Line(d.U);
            var tr = new IdTrend(yo, ys, uo, us, t0);
            return new IdData(d.T, d.Y.Select((v, i) => v - yo - ys * (d.T[i] - t0)).ToArray(), d.U.Select((v, i) => v - uo - us * (d.T[i] - t0)).ToArray())
            { Y0 = 0, U0 = 0, Trend = tr, OutputName = d.OutputName, InputName = d.InputName, OutputUnit = d.OutputUnit, InputUnit = d.InputUnit };
        }

        /// <summary>Den von Detrend entfernten Trend wieder addieren (wie retrend); ohne trend den in d gespeicherten.</summary>
        public static IdData Retrend(IdData d, IdTrend trend = null)
        {
            trend ??= d.Trend ?? throw new ArgumentException("Retrend: die Daten haben keinen Trend (vorher Detrend oder einen Trend angeben)");
            return new IdData(d.T, d.Y.Select((v, i) => v + trend.YOffset + trend.YSlope * (d.T[i] - trend.T0)).ToArray(),
                d.U.Select((v, i) => v + trend.UOffset + trend.USlope * (d.T[i] - trend.T0)).ToArray())
            { Y0 = d.Y0 + trend.YOffset, U0 = d.U0 + trend.UOffset, OutputName = d.OutputName, InputName = d.InputName, OutputUnit = d.OutputUnit, InputUnit = d.InputUnit };
        }

        /// <summary>
        /// Ausgang und Eingang mit demselben Filter b/a filtern (wie idfilt(data, {b, a})). Weil beide gleich gefiltert werden, bleibt
        /// das Modell vom Eingang zum Ausgang dasselbe; das Filter betont aber den Frequenzbereich, in dem das Modell gut passen soll.
        /// </summary>
        public static IdData Idfilt(IdData d, double[] b, double[] a)
        {
            if (d.Parts != null) return Merge(d.Parts.Select(p => Idfilt(p, b, a)).ToArray());
            double y0 = d.Y0, u0 = d.U0;
            return new IdData(d.T, Filter(b, a, d.Y.Select(v => v - y0).ToArray()), Filter(b, a, d.U.Select(v => v - u0).ToArray()))
            { Y0 = 0, U0 = 0, OutputName = d.OutputName, InputName = d.InputName, OutputUnit = d.OutputUnit, InputUnit = d.InputUnit };
        }

        /// <summary>
        /// Butterworth-Filter der Ordnung order auf Ausgang und Eingang (wie idfilt(data, N, Wn)). Grenzen relativ zur
        /// Nyquist-Frequenz (0 … 1): wHigh &lt; 1 und wLow = 0 ist ein Tiefpass, wLow &gt; 0 und wHigh = 1 ein Hochpass, beides ein Bandpass
        /// (Hoch- und Tiefpass hintereinander). Gefiltert wird kausal, nur vorwärts.
        /// </summary>
        public static IdData Idfilt(IdData d, int order, double wLow, double wHigh)
        {
            if (!(wLow >= 0 && wHigh <= 1 && wLow < wHigh)) throw new ArgumentException("Idfilt: Grenzen 0 ≤ wLow < wHigh ≤ 1 (relativ zur Nyquist-Frequenz)");
            if (wLow == 0 && wHigh == 1) return d;
            IdData r = d;
            if (wHigh < 1) { var (b, a) = Butter(order, wHigh); r = Idfilt(r, b, a); }
            if (wLow > 0) { var (b, a) = Butter(order, wLow, "high"); r = Idfilt(r, b, a); }
            return r;
        }

        /// <summary>Neu abtasten mit der Abtastzeit ts (wie resample(data, P, Q) mit ts = Ts·Q/P). Beim Ausdünnen vorher Tiefpass (nullphasig, Butterworth 8. Ordnung).</summary>
        public static IdData Resample(IdData d, double ts)
        {
            if (!(ts > 0)) throw new ArgumentException("Resample: Abtastzeit muss > 0 sein");
            if (d.Parts != null) return Merge(d.Parts.Select(p => Resample(p, ts)).ToArray());
            double old = UniformTs(d, "Resample");
            double[] y = d.Y.Select(v => v - d.Y0).ToArray(), u = d.U.Select(v => v - d.U0).ToArray();
            if (ts > old * (1 + 1e-9))
            {
                var (b, a) = Butter(8, 0.8 * old / ts);
                y = Filtfilt(b, a, y); u = Filtfilt(b, a, u);
            }
            int n = (int)Math.Floor((d.T[^1] - d.T[0]) / ts + 1e-9) + 1;
            var tq = Enumerable.Range(0, n).Select(k => d.T[0] + k * ts).ToArray();
            double y0 = d.Y0, u0 = d.U0;
            return new IdData(tq, Interp1(d.T, y, tq).Select(v => v + y0).ToArray(), Interp1(d.T, u, tq).Select(v => v + u0).ToArray())
            { Y0 = d.Y0, U0 = d.U0, OutputName = d.OutputName, InputName = d.InputName, OutputUnit = d.OutputUnit, InputUnit = d.InputUnit };
        }
        /// <summary>Umtasten mit dem Faktor p/q (wie resample(data, P, Q)): neue Abtastzeit Ts·q/p.</summary>
        public static IdData Resample(IdData d, int p, int q)
        {
            if (p < 1 || q < 1) throw new ArgumentException("Resample: P und Q müssen ≥ 1 sein");
            return Resample(d, UniformTs(d, "Resample") * q / p);
        }

        /// <summary>
        /// Mehrere Versuche zu einem Datensatz zusammenfassen (wie merge). Die zeitdiskreten Verfahren schätzen ein Modell, das zu allen
        /// passt, ohne die Übergänge zwischen den Versuchen zu verwenden. Alle Versuche brauchen dieselbe Abtastzeit.
        /// </summary>
        public static IdData Merge(params IdData[] parts)
        {
            if (parts == null || parts.Length == 0) throw new ArgumentException("Merge: mindestens ein Versuch");
            var flat = parts.SelectMany(p => p.Parts ?? new[] { p }).ToArray();
            if (flat.Length == 1) return flat[0];
            double ts = UniformTs(flat[0], "Merge");
            if (flat.Any(p => Math.Abs(UniformTs(p, "Merge") - ts) > 1e-9 * ts)) throw new ArgumentException("Merge: alle Versuche brauchen dieselbe Abtastzeit");
            var t = new List<double>(); var y = new List<double>(); var u = new List<double>();
            double off = 0;
            foreach (var p in flat)
            {
                t.AddRange(p.T.Select(v => v - p.T[0] + off)); y.AddRange(p.Y); u.AddRange(p.U);
                off = t[^1] + ts;
            }
            return new IdData(t.ToArray(), y.ToArray(), u.ToArray())
            { Y0 = flat[0].Y0, U0 = flat[0].U0, Parts = flat, OutputName = flat[0].OutputName, InputName = flat[0].InputName, OutputUnit = flat[0].OutputUnit, InputUnit = flat[0].InputUnit };
        }

        /// <summary>Messdaten zeichnen (wie plot(data)): oben der Ausgang, unten der Eingang als Treppe.</summary>
        public static void Plot(IdData d)
        {
            string Unit(string u) => u != "" ? $" in {u}" : "";
            Subplot(2, 1, 1, "Messdaten");
            Plot(d.T, d.Y, d.OutputName);
            Labels(ylabel: d.OutputName + Unit(d.OutputUnit));
            Subplot(2, 1, 2);
            Plot(d.T, d.U, d.InputName, "stairs");
            Labels(ylabel: d.InputName + Unit(d.InputUnit), xlabel: "t in s");
        }

        /// <summary>
        /// Testsignal für die Identifikation (wie idinput(n, type, band, levels)). type: "rbs" (zufälliges Binärsignal, Vorgabe),
        /// "prbs" (pseudozufällig, Schieberegister maximaler Länge), "rgs" (normalverteilt), "sine" (Summe von Sinusschwingungen).
        /// band: Frequenzbereich relativ zur Nyquist-Frequenz, z. B. {0, 0.2} für ein langsames Signal (bei prbs: Haltedauer 1/band[1] Takte).
        /// levels: die zwei Werte (rbs, prbs, sine: Min/Max; rgs: Mittelwert ± Standardabweichung). Mit Rng(seed) wiederholbar.
        /// </summary>
        public static double[] Idinput(int n, string type = "rbs", double[] band = null, double[] levels = null)
        {
            if (n < 2) throw new ArgumentException("Idinput: mindestens 2 Werte");
            band ??= new[] { 0.0, 1 }; levels ??= new[] { -1.0, 1 };
            if (band.Length != 2 || !(band[0] >= 0 && band[1] <= 1 && band[0] < band[1])) throw new ArgumentException("Idinput: band = {wLow, wHigh} mit 0 ≤ wLow < wHigh ≤ 1");
            if (levels.Length != 2 || !(levels[0] < levels[1])) throw new ArgumentException("Idinput: levels = {min, max} mit min < max");
            double lo = levels[0], hi = levels[1], mid = (lo + hi) / 2, amp = (hi - lo) / 2;
            double[] Filtered()
            {
                var e = Randn(n);
                if (band[0] == 0 && band[1] == 1) return e;
                double[] x = e;
                if (band[1] < 1) { var (b, a) = Butter(8, band[1]); x = Filter(b, a, x); }
                if (band[0] > 0) { var (b, a) = Butter(8, band[0], "high"); x = Filter(b, a, x); }
                return x;
            }
            switch ((type ?? "").ToLowerInvariant())
            {
                case "rgs":
                {
                    var x = Filtered();
                    double m = x.Average(), s = Math.Sqrt(x.Select(v => (v - m) * (v - m)).Sum() / (n - 1));
                    return x.Select(v => mid + amp * (v - m) / s).ToArray();
                }
                case "rbs":
                    return Filtered().Select(v => v >= 0 ? hi : lo).ToArray();
                case "prbs":
                {
                    if (band[0] != 0) throw new ArgumentException("Idinput: prbs nur mit band = {0, B}");
                    int hold = Math.Max(1, (int)Math.Round(1 / band[1]));
                    int bits = (n + hold - 1) / hold;
                    int order = 2; while (order < 18 && (1 << order) - 1 < bits) order++;
                    var seq = Mls(order);
                    return Enumerable.Range(0, n).Select(k => seq[(k / hold) % seq.Length] ? hi : lo).ToArray();
                }
                case "sine":
                {
                    // zehn Frequenzen gleichmäßig im Band, Phasen zufällig, auf levels skaliert
                    int k = 10;
                    var w = Enumerable.Range(0, k).Select(i => Math.PI * (band[0] + (band[1] - band[0]) * (i + 0.5) / k)).ToArray();
                    var ph = Rand(k).Select(v => 2 * Math.PI * v).ToArray();
                    var x = Enumerable.Range(0, n).Select(t => Enumerable.Range(0, k).Sum(i => Math.Sin(w[i] * t + ph[i]))).ToArray();
                    double mx = x.Max(Math.Abs);
                    return x.Select(v => mid + amp * v / mx).ToArray();
                }
                default:
                    throw new ArgumentException($"Idinput: Typ \"{type}\" gibt es nicht. Möglich: \"rbs\", \"prbs\", \"rgs\", \"sine\"");
            }
        }

        /// <summary>Folge maximaler Länge 2^order − 1 aus einem rückgekoppelten Schieberegister (Fibonacci, Abgriffe nach Tabelle).</summary>
        private static bool[] Mls(int order)
        {
            // Abgriffe (Exponenten des primitiven Polynoms) für Ordnung 2 … 18
            int[][] taps =
            {
                null, null, new[] { 2, 1 }, new[] { 3, 2 }, new[] { 4, 3 }, new[] { 5, 3 }, new[] { 6, 5 }, new[] { 7, 6 }, new[] { 8, 6, 5, 4 },
                new[] { 9, 5 }, new[] { 10, 7 }, new[] { 11, 9 }, new[] { 12, 11, 10, 4 }, new[] { 13, 12, 11, 8 }, new[] { 14, 13, 12, 2 },
                new[] { 15, 14 }, new[] { 16, 15, 13, 4 }, new[] { 17, 14 }, new[] { 18, 11 },
            };
            int len = (1 << order) - 1, reg = 1;
            var r = new bool[len];
            for (int i = 0; i < len; i++)
            {
                r[i] = (reg & 1) != 0;
                int fb = 0; foreach (var t in taps[order]) fb ^= (reg >> (order - t)) & 1;
                reg = (reg >> 1) | (fb << (order - 1));
            }
            return r;
        }

        /// <summary>
        /// Butterworth-Filter (wie [b, a] = butter(n, wn, type)): Ordnung n, Grenzfrequenz wn relativ zur Nyquist-Frequenz (0 &lt; wn &lt; 1),
        /// type "low" (Vorgabe) oder "high". Zeitdiskret über die bilineare Transformation mit Vorverzerrung.
        /// </summary>
        public static (double[] B, double[] A) Butter(int n, double wn, string type = "low")
        {
            if (n < 1 || n > 20) throw new ArgumentException("Butter: Ordnung 1 … 20");
            if (!(wn > 0 && wn < 1)) throw new ArgumentException("Butter: Grenzfrequenz relativ zur Nyquist-Frequenz, 0 < wn < 1");
            bool high = (type ?? "low").ToLowerInvariant() switch { "low" => false, "high" => true, _ => throw new ArgumentException($"Butter: Typ \"{type}\" gibt es nicht, nur \"low\" oder \"high\"") };
            double wc = Math.Tan(Math.PI * wn / 2);   // vorverzerrt, bilineare Transformation mit T = 2
            var poles = new List<Complex>();
            for (int k = 0; k < n; k++)
            {
                var p = Complex.FromPolarCoordinates(1, Math.PI * (2 * k + n + 1) / (2.0 * n));
                var ps = high ? wc / p : wc * p;
                poles.Add((1 + ps) / (1 - ps));
            }
            var a = Poly.FromRoots(poles);
            var b = Poly.FromRoots(Enumerable.Repeat(new Complex(high ? 1 : -1, 0), n));
            // Verstärkung 1 bei ω = 0 (Tiefpass) bzw. bei der Nyquist-Frequenz (Hochpass)
            double z = high ? -1 : 1;
            double g = Poly.Eval(a, z) / Poly.Eval(b, z);
            return (b.Select(v => v * g).ToArray(), a);
        }

        /// <summary>Nullphasig filtern (wie filtfilt): vorwärts und rückwärts, Ränder gespiegelt fortgesetzt, Anfangszustand eingeschwungen.</summary>
        public static double[] Filtfilt(double[] b, double[] a, double[] x)
        {
            int nf = Math.Max(a.Length, b.Length), edge = 3 * (nf - 1);
            if (x.Length <= edge) throw new ArgumentException($"Filtfilt: mindestens {edge + 1} Werte für dieses Filter");
            // Ränder punktsymmetrisch fortsetzen wie MATLAB
            var ext = new double[x.Length + 2 * edge];
            for (int i = 0; i < edge; i++) { ext[i] = 2 * x[0] - x[edge - i]; ext[^(i + 1)] = 2 * x[^1] - x[x.Length - 1 - edge + i]; }
            Array.Copy(x, 0, ext, edge, x.Length);
            var zi = SteadyState(b, a);
            var f = Filter(b, a, ext, zi.Select(v => v * ext[0]).ToArray());
            Array.Reverse(f);
            var g = Filter(b, a, f, zi.Select(v => v * f[0]).ToArray());
            Array.Reverse(g);
            return g[edge..(edge + x.Length)];
        }

        /// <summary>Anfangszustand der Direktform II transponiert für einen Einheitssprung im Gleichgewicht (wie lfilter_zi).</summary>
        private static double[] SteadyState(double[] b, double[] a)
        {
            int n = Math.Max(a.Length, b.Length);
            var bn = new double[n]; var an = new double[n];
            for (int i = 0; i < b.Length; i++) bn[i] = b[i] / a[0];
            for (int i = 0; i < a.Length; i++) an[i] = a[i] / a[0];
            if (n == 1) return Array.Empty<double>();
            // (I − companion) zi = B − A·b0
            var m = new double[n - 1, n - 1]; var rhs = new double[n - 1];
            for (int i = 0; i < n - 1; i++)
            {
                m[i, 0] = (i == 0 ? 1 : 0) + an[i + 1];
                if (i > 0) m[i - 1, i] = -1;
                rhs[i] = bn[i + 1] - an[i + 1] * bn[0];
            }
            for (int i = 1; i < n - 1; i++) m[i, i] += 1;
            return SolveSmall(m, rhs) ?? new double[n - 1];
        }

        // ---- intern: Daten für zeitdiskrete Verfahren ----

        internal static double UniformTs(IdData d, string who)
        {
            double ts = d.Parts != null ? d.Parts[0].Ts : d.Ts;
            if (double.IsNaN(ts)) throw new ArgumentException($"{who}: braucht gleichmäßig abgetastete Daten (Abtastzeit Ts); vorher Resample(d, ts)");
            return ts;
        }

        /// <summary>Versuche als Abweichungen vom Arbeitspunkt (y − Y0, u − U0), für die zeitdiskreten Verfahren.</summary>
        internal static (double[] Y, double[] U)[] Segments(IdData d, string who)
        {
            UniformTs(d, who);
            return (d.Parts ?? new[] { d }).Select(p => (p.Y.Select(v => v - p.Y0).ToArray(), p.U.Select(v => v - p.U0).ToArray())).ToArray();
        }
    }
}
