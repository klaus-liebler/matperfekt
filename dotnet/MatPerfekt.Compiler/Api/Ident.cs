// Systemidentifikation aus Messdaten (wie iddata, procest, tfest, compare): Prozessmodelle mit Totzeit, Übertragungsfunktionen.
// Gütemaß ist der Ausgangsfehler (Simulation mit dem gemessenen Eingang), minimiert mit Levenberg-Marquardt.
// Startwerte für Prozessmodelle aus der Wendetangente (T_E, T_B), für Tfest aus einem Zustandsvariablenfilter (kleinste Quadrate).
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace MatPerfekt.Scripting
{
    /// <summary>
    /// Messdaten für die Identifikation (wie iddata): Ausgang Y, Eingang U über der Zeit T. Die Daten beginnen in Ruhe im
    /// Arbeitspunkt (Y0, U0), Vorgabe sind die ersten Werte. Gerechnet wird mit den Abweichungen davon, die Modelle beschreiben also Änderungen.
    /// </summary>
    public sealed class IdData
    {
        /// <summary>Gleichmäßig abgetastet mit der Abtastzeit ts, Beginn bei t = 0.</summary>
        public IdData(double[] y, double[] u, double ts) : this(Enumerable.Range(0, y.Length).Select(k => k * ts).ToArray(), y, u)
        {
            if (!(ts > 0)) throw new ArgumentException("IdData: Abtastzeit muss > 0 sein");
        }
        /// <summary>Zeitpunkte t (aufsteigend), Ausgang y, Eingang u.</summary>
        public IdData(double[] t, double[] y, double[] u)
        {
            if (t.Length != y.Length || u.Length != y.Length) throw new ArgumentException($"IdData: t, y und u brauchen gleich viele Werte ({t.Length}, {y.Length}, {u.Length})");
            if (y.Length < 10) throw new ArgumentException("IdData: mindestens 10 Messwerte");
            for (int i = 1; i < t.Length; i++) if (!(t[i] > t[i - 1])) throw new ArgumentException("IdData: die Zeiten müssen aufsteigen");
            if (y.Concat(u).Any(v => !double.IsFinite(v))) throw new ArgumentException("IdData: Messwerte müssen endlich sein (NaN oder ∞ entfernen)");
            T = t; Y = y; U = u; Y0 = y[0]; U0 = u[0];
            double dt = (t[^1] - t[0]) / (t.Length - 1);
            bool uniform = true;
            for (int i = 1; i < t.Length && uniform; i++) uniform = Math.Abs(t[i] - t[i - 1] - dt) <= 1e-6 * dt;
            Ts = uniform ? dt : double.NaN;
        }
        /// <summary>Aus zwei Signalen von „To Workspace“ (gleiche Zeitpunkte).</summary>
        public IdData(TimeSeries y, TimeSeries u) : this(y.T, y.Y, u.Y)
        {
            if (y.T.Length != u.T.Length) throw new ArgumentException("IdData: y und u haben verschieden viele Zeitpunkte");
        }
        /// <summary>Sprungantwort: Der Eingang springt bei stepTime von 0 auf amplitude.</summary>
        public static IdData Step(double[] t, double[] y, double amplitude = 1, double stepTime = 0) =>
            new(t, y, t.Select(x => x >= stepTime ? amplitude : 0).ToArray()) { U0 = 0 };
        /// <summary>Sprungantwort aus einem Signal von „To Workspace“.</summary>
        public static IdData Step(TimeSeries y, double amplitude = 1, double stepTime = 0) => Step(y.T, y.Y, amplitude, stepTime);

        public double[] T { get; }
        public double[] Y { get; }
        public double[] U { get; }
        public int Length => T.Length;
        /// <summary>Abtastzeit in s; NaN, wenn die Zeitpunkte nicht gleichmäßig verteilt sind (dann nur Procest, Tfest, Greyest).</summary>
        public double Ts { get; }
        /// <summary>Namen und Einheiten für Diagramme (wie OutputName, InputName, OutputUnit, InputUnit).</summary>
        public string OutputName { get; init; } = "y";
        public string InputName { get; init; } = "u";
        public string OutputUnit { get; init; } = "";
        public string InputUnit { get; init; } = "";
        /// <summary>Trend, den Detrend entfernt hat (für Retrend); sonst null.</summary>
        public IdTrend Trend { get; init; }
        /// <summary>Versuche, die Merge zusammengefasst hat; sonst null.</summary>
        internal IdData[] Parts { get; init; }
        /// <summary>Zahl der Versuche (1, außer nach Merge).</summary>
        public int Experiments => Parts?.Length ?? 1;
        /// <summary>Ein Versuch aus zusammengefassten Daten (wie getexp), gezählt ab 0.</summary>
        public IdData GetExp(int i)
        {
            if (i < 0 || i >= Experiments) throw new ArgumentOutOfRangeException(nameof(i), $"GetExp: Versuch {i} gibt es nicht (0 … {Experiments - 1})");
            return Parts == null ? this : Parts[i];
        }
        /// <summary>Ausschnitt (wie data(a:b)), z. B. d[..500] zum Schätzen, d[500..] zum Prüfen. Der Arbeitspunkt bleibt.</summary>
        public IdData this[Range r]
        {
            get
            {
                if (Parts != null) throw new InvalidOperationException("IdData: Ausschnitte nur aus einem Versuch, vorher GetExp(i)");
                var (off, len) = r.GetOffsetAndLength(Length);
                return new IdData(T[off..(off + len)], Y[off..(off + len)], U[off..(off + len)]) { Y0 = Y0, U0 = U0, OutputName = OutputName, InputName = InputName, OutputUnit = OutputUnit, InputUnit = InputUnit, Trend = Trend };
            }
        }
        /// <summary>Arbeitspunkt des Ausgangs (Vorgabe: erster Messwert).</summary>
        public double Y0 { get; init; }
        /// <summary>Arbeitspunkt des Eingangs vor der Anregung (Vorgabe: erster Wert; bei Step 0, auch wenn der Sprung bei t = 0 liegt).</summary>
        public double U0 { get; init; }
        public override string ToString() => $"{Length} Messwerte, t = {Script.Num(T[0])} … {Script.Num(T[^1])} s" +
            (double.IsNaN(Ts) ? "" : $", Ts = {Script.Num(Ts)} s") + (Experiments > 1 ? $", {Experiments} Versuche" : "");
    }

    /// <summary>Geschätzter Parameter mit Standardabweichung (aus der Kovarianz der Schätzung, wie present).</summary>
    public sealed record IdParam(string Name, double Value, double Std)
    {
        public override string ToString() => double.IsNaN(Std) ? $"{Name} = {Script.Num(Value)}" : $"{Name} = {Script.Num(Value)} ± {Script.Num(Std)}";
    }

    /// <summary>
    /// Ergebnis einer Identifikation: Modell, Übereinstimmung mit den Messdaten (Fit in %), mittlerer quadratischer Fehler,
    /// Gütemaße (Aic, Fpe) und die Parameter mit Standardabweichung.
    /// </summary>
    public class IdModel
    {
        internal IdModel(Tf sys, double fit, double mse) { Sys = sys; Fit = fit; Mse = mse; }
        /// <summary>Das Modell als Übertragungsfunktion (Totzeit als InputDelay; zeitdiskret mit Ts).</summary>
        public Tf Sys { get; }
        /// <summary>
        /// Übereinstimmung in %: 100·(1 − ‖y − ŷ‖/‖y − mittel(y)‖), 100 ist perfekt. Bei Modellen mit Störmodell (Arx, Armax, Bj)
        /// ist ŷ die Vorhersage einen Schritt voraus (wie MATLABs Fit „prediction focus“), sonst die Simulation.
        /// </summary>
        public double Fit { get; }
        /// <summary>Mittlerer quadratischer Fehler (Vorhersagefehler bzw. Ausgangsfehler), die Verlustfunktion V.</summary>
        public double Mse { get; }
        /// <summary>Zahl der geschätzten Parameter.</summary>
        public int Npar { get; internal init; }
        /// <summary>Zahl der Messwerte, mit denen geschätzt wurde.</summary>
        public int N { get; internal init; }
        /// <summary>Geschätzte Anfangswerte (bei Arx die ersten max(na, nb + nk − 1) Werte je Versuch); zählen bei Fpe, Aic und NoiseVariance mit.</summary>
        internal int Nx0 { get; init; }
        private int Dof => Npar + Nx0;
        /// <summary>Varianz des Rauschens e, erwartungstreu: Summe der Fehlerquadrate/(N − d), d = Zahl der Parameter (wie NoiseVariance).</summary>
        public double NoiseVariance => N > Dof ? Mse * N / (N - Dof) : double.NaN;
        /// <summary>Final Prediction Error nach Akaike (wie fpe): V·(1 + d/N)/(1 − d/N) mit V = Mse. Kleiner ist besser.</summary>
        public double Fpe => N > Dof && Dof > 0 ? Mse * (1 + (double)Dof / N) / (1 - (double)Dof / N) : double.NaN;
        /// <summary>Akaike-Informationskriterium (wie aic(m, "AIC")): N·ln V + 2·d + N·(ln 2π + 1). Kleiner ist besser.</summary>
        public double Aic => N > 0 ? N * Math.Log(Mse) + 2 * Dof + N * (Math.Log(2 * Math.PI) + 1) : double.NaN;
        /// <summary>Die geschätzten Parameter mit Standardabweichung (NaN, wenn die Kovarianz nicht bestimmbar ist).</summary>
        public IReadOnlyList<IdParam> Parameters { get; internal init; } = Array.Empty<IdParam>();
        public static implicit operator Tf(IdModel m) => m.Sys;
        public override string ToString() => $"{Sys}\n\n  Fit: {Script.Num(Fit)} %";
    }

    /// <summary>
    /// Prozessmodell (wie idproc): Kp·(1 + Tz·s)/((1 + Tp1·s)(1 + Tp2·s)(1 + Tp3·s))·e^(−Td·s), schwingfähig mit
    /// 1/(1 + 2·Zeta·Tw·s + (Tw·s)²), mit Integrator zusätzlich 1/s.
    /// </summary>
    public sealed class ProcModel : IdModel
    {
        internal ProcModel(string type, Tf sys, double fit, double mse) : base(sys, fit, mse) { Type = type; }
        public string Type { get; }
        public double Kp { get; internal init; }
        public double Tp1 { get; internal init; } = double.NaN;
        public double Tp2 { get; internal init; } = double.NaN;
        public double Tp3 { get; internal init; } = double.NaN;
        public double Tw { get; internal init; } = double.NaN;
        public double Zeta { get; internal init; } = double.NaN;
        public double Td { get; internal init; }
        public double Tz { get; internal init; } = double.NaN;
        /// <summary>Ersatztotzeit T_E der Wendetangente an die Sprungantwort des Modells (mit Totzeit); NaN mit Integrator.</summary>
        public double TE { get; internal init; } = double.NaN;
        /// <summary>Ausgleichszeit T_B der Wendetangente an die Sprungantwort des Modells; NaN mit Integrator.</summary>
        public double TB { get; internal init; } = double.NaN;
        public override string ToString()
        {
            var parts = new List<string> { $"  Kp = {Script.Num(Kp)}" };
            foreach (var (name, v) in new[] { ("Tp1", Tp1), ("Tp2", Tp2), ("Tp3", Tp3), ("Tw", Tw), ("Zeta", Zeta), ("Tz", Tz) })
                if (!double.IsNaN(v)) parts.Add($"  {name} = {Script.Num(v)}");
            if (Type.Contains('D')) parts.Add($"  Td = {Script.Num(Td)}");
            if (!double.IsNaN(TE)) parts.Add($"  Wendetangente: T_E = {Script.Num(TE)}, T_B = {Script.Num(TB)}");
            return $"Prozessmodell {Type}:\n{string.Join("\n", parts)}\n\n  Fit: {Script.Num(Fit)} %";
        }
    }

    public static partial class Script
    {
        /// <summary>
        /// Prozessmodell an Messdaten anpassen (wie procest). type: "P1", "P2", "P3" (Zahl der Pole), dazu "D" für Totzeit,
        /// "U" für schwingfähig (nur P2), "I" für Integrator, "Z" für eine Nullstelle, z. B. "P1D" (Küpfmüller), "P2U", "P3DI".
        /// </summary>
        public static ProcModel Procest(IdData data, string type)
        {
            var (poles, delay, under, integ, zero) = ParseProcType(type);
            var (t, y, u) = Increments(data);
            var tan = Tangent(t, y, u, integ);
            double k0 = tan.Gain;
            // Startwerte aus der Wendetangente: Verhältnisse der PTn-Glieder (n = 1, 2, 3) zwischen T_E, T_B und T
            double tb = tan.TB, te = tan.TE;
            double tn = poles switch { 1 => tb, 2 => tb / Math.E, _ => tb / 3.695 };
            double td0 = !delay ? 0 : Math.Max(0, poles switch { 1 => te, 2 => te - 0.104 * tb, _ => te - 0.218 * tb });
            if (poles == 1 && !delay) tn = tan.T63;

            // Parameter: Kp linear, Zeitkonstanten und Dämpfung logarithmisch, Td = q², Tz linear
            Tf Model(double[] p)
            {
                int i = 1;
                Tf den;
                double tp1 = double.NaN, tp2 = double.NaN, tp3 = double.NaN, tw = double.NaN, zeta = double.NaN;
                if (under) { tw = Math.Exp(p[i++]); zeta = Math.Exp(p[i++]); den = new Tf(new[] { 1.0 }, new[] { tw * tw, 2 * zeta * tw, 1 }); }
                else
                {
                    tp1 = Math.Exp(p[i++]); den = new Tf(new[] { 1.0 }, new[] { tp1, 1 });
                    if (poles >= 2) { tp2 = Math.Exp(p[i++]); den *= new Tf(new[] { 1.0 }, new[] { tp2, 1 }); }
                    if (poles >= 3) { tp3 = Math.Exp(p[i++]); den *= new Tf(new[] { 1.0 }, new[] { tp3, 1 }); }
                }
                var g = p[0] * den;
                if (zero) g *= new Tf(new[] { p[i++], 1 }, new[] { 1.0 });
                if (integ) g *= new Tf(new[] { 1.0 }, new[] { 1.0, 0 });
                if (delay) g.InputDelay = p[i] * p[i];
                return g;
            }
            var starts = new List<double[]>();
            foreach (var scale in new[] { 1.0, 0.5, 2.0 })
                foreach (var z in under ? new[] { 0.7, 0.3 } : new[] { 0.0 })
                {
                    var p = new List<double> { k0 };
                    if (under) { p.Add(Math.Log(tn * scale)); p.Add(Math.Log(z)); }
                    else for (int k = 0; k < poles; k++) p.Add(Math.Log(tn * scale * (1 + 0.1 * k)));   // gleiche Zeitkonstanten wären entartet
                    if (zero) p.Add(0.1 * tn);
                    if (delay) p.Add(Math.Sqrt(td0));
                    starts.Add(p.ToArray());
                }
            // Zusätzlich Start aus kleinsten Quadraten (Zustandsvariablenfilter): nötig, wenn der Eingang kein Sprung ist (PRBS),
            // dann sagt die Wendetangente nichts
            if (!integ)
            {
                var uS = ShiftInput(t, u, td0);
                int found = 0;
                foreach (var ls in new[] { 1.0, 3.0, 0.3 })
                {
                    var (a, b) = SvfEstimate(t, y, uS, poles, 0, ls * poles / Math.Max(tb + te, 1e-9));
                    if (a == null || !Stable(a)) continue;
                    var p = new List<double> { b[0] / a[^1] };
                    if (under)
                    {
                        double wn = Math.Sqrt(a[1]);
                        p.Add(Math.Log(1 / wn)); p.Add(Math.Log(Math.Max(a[0] / (2 * wn), 0.02)));
                    }
                    else
                    {
                        var tc = Poly.Roots(new[] { 1.0 }.Concat(a).ToArray()).Select(r => 1 / Math.Max(Complex.Abs(r), 1e-9)).OrderByDescending(v => v).ToArray();
                        for (int k = 0; k < poles; k++) p.Add(Math.Log(tc[k] * (1 + 0.01 * k)));
                    }
                    if (zero) p.Add(0);
                    if (delay) p.Add(Math.Sqrt(td0));
                    starts.Insert(0, p.ToArray());
                    if (++found == 2) break;
                }
            }
            var (best, mse) = FitBest(starts, p => Model(p), t, y, u);
            var g = Model(best);
            // Parameter mit Standardabweichung: Kovarianz im Suchraum, über die Abbildung auf die physikalischen Größen
            var names = new List<string> { "Kp" };
            if (under) names.AddRange(new[] { "Tw", "Zeta" }); else for (int k = 1; k <= poles; k++) names.Add($"Tp{k}");
            if (zero) names.Add("Tz");
            if (delay) names.Add("Td");
            double[] Phys(double[] p)
            {
                var r = new List<double> { p[0] };
                int i = 1;
                for (int k = 0; k < (under ? 2 : poles); k++) r.Add(Math.Exp(p[i++]));
                if (zero) r.Add(p[i++]);
                if (delay) r.Add(p[i] * p[i]);
                return r.ToArray();
            }
            var cov = ParamCov(OeResidual(Model, t, y, u, null), best, mse * y.Length / Math.Max(1, y.Length - best.Length));
            // P1 (mit Totzeit): Die Tangente liegt im Knick bei Td, T_E = Td und T_B = Tp1 genau; sonst an der Sprungantwort
            var (teM, tbM) = poles == 1 && !zero && !integ ? (delay ? best[^1] * best[^1] : 0, Math.Exp(best[1])) : ModelTangent(g, integ, t[^1] - t[0]);
            int j = 1;
            double Next() => Math.Exp(best[j++]);
            var m = new ProcModel(type.ToUpperInvariant(), g, FitPercent(y, Simulate(g, t, u)), mse)
            {
                Kp = best[0],
                Tw = under ? Next() : double.NaN,
                Zeta = under ? Next() : double.NaN,
                Tp1 = !under ? Next() : double.NaN,
                Tp2 = !under && poles >= 2 ? Next() : double.NaN,
                Tp3 = !under && poles >= 3 ? Next() : double.NaN,
                Tz = zero ? best[j++] : double.NaN,
                Td = delay ? best[j] * best[j] : 0,
                TE = teM, TB = tbM,
                Npar = best.Length, N = y.Length,
                Parameters = IdParams(names, Phys, best, cov),
            };
            return m;
        }

        /// <summary>
        /// Übertragungsfunktion mit np Polen und nz Nullstellen an Messdaten anpassen (wie tfest). Vorgabe nz = np − 1.
        /// ioDelay: feste Totzeit in s, NaN schätzt sie mit. Das Ergebnis ist stabil.
        /// </summary>
        public static IdModel Tfest(IdData data, int np, int nz = -1, double ioDelay = 0) => TfestFit(data, np, nz, ioDelay, null, null);

        /// <summary>Tfest mit optionalen Startwerten a0 (Nenner ohne führende 1) und b0 (Zähler, nz + 1 Werte), etwa aus N4sid.</summary>
        internal static IdModel TfestFit(IdData data, int np, int nz, double ioDelay, double[] a0Given, double[] b0Given)
        {
            if (np < 1 || np > 8) throw new ArgumentException("Tfest: 1 bis 8 Pole");
            if (nz < 0) nz = np - 1;
            if (nz > np) throw new ArgumentException("Tfest: höchstens so viele Nullstellen wie Pole");
            if (!double.IsNaN(ioDelay) && !(ioDelay >= 0)) throw new ArgumentException("Tfest: Totzeit muss ≥ 0 sein");
            var (t, y, u) = Increments(data);
            var tan = Tangent(t, y, u, false);
            bool estDelay = double.IsNaN(ioDelay);
            double delay0 = estDelay ? Math.Max(0, tan.TE * 0.5) : ioDelay;
            // Start: kleinste Quadrate über einen Zustandsvariablenfilter λ^n/(s + λ)^n
            var uShift = ShiftInput(t, u, delay0);
            double[] a0 = a0Given, b0 = b0Given;
            if (a0 != null && (a0.Length != np || b0 == null || b0.Length != nz + 1 || !Stable(a0))) a0 = b0 = null;
            if (a0 == null) foreach (var lambdaScale in new[] { 2.0, 1.0, 4.0, 0.5 })
            {
                var (a, b) = SvfEstimate(t, y, uShift, np, nz, lambdaScale * np / Math.Max(tan.TB + tan.TE, 1e-9));
                if (a != null && Stable(a)) { a0 = a; b0 = b; break; }
            }
            if (a0 == null)
            {
                // Rückfall: gleiche Pole bei −np/T_B, Verstärkung aus dem Endwert
                a0 = Poly.FromRoots(Enumerable.Repeat(new Complex(-np / Math.Max(tan.TB, 1e-9), 0), np)).Skip(1).ToArray();
                b0 = new double[nz + 1]; b0[nz] = tan.Gain * a0[^1];
            }
            // Parameter relativ zum Start (Größenordnungen der Koeffizienten sind sehr verschieden)
            double[] scale = a0.Concat(b0).Select(v => Math.Abs(v) > 1e-12 ? Math.Abs(v) : 1).ToArray();
            Tf Model(double[] p)
            {
                var den = new double[np + 1]; den[0] = 1;
                for (int i = 0; i < np; i++) den[i + 1] = p[i] * scale[i];
                var num = new double[nz + 1];
                for (int i = 0; i <= nz; i++) num[i] = p[np + i] * scale[np + i];
                var g = new Tf(num, den);
                if (estDelay) g.InputDelay = p[^1] * p[^1];
                else g.InputDelay = ioDelay;
                return g;
            }
            var start = a0.Concat(b0).Select((v, i) => v / scale[i]).ToList();
            if (estDelay) start.Add(Math.Sqrt(delay0));
            var (best, mse) = FitBest(new List<double[]> { start.ToArray() }, Model, t, y, u, p => Stable(Enumerable.Range(0, np).Select(i => p[i] * scale[i]).ToArray()));
            var g = Model(best);
            var cov = ParamCov(OeResidual(Model, t, y, u, null), best, mse * y.Length / Math.Max(1, y.Length - best.Length));
            var names = Enumerable.Range(1, np).Select(i => $"a{i}").Concat(Enumerable.Range(0, nz + 1).Select(i => $"b{i}")).ToList();
            if (estDelay) names.Add("Td");
            double[] Phys(double[] p) => p.Select((v, i) => i < scale.Length ? v * scale[i] : v * v).ToArray();
            return new IdModel(g, FitPercent(y, Simulate(g, t, u)), mse) { Npar = best.Length, N = y.Length, Parameters = IdParams(names, Phys, best, cov) };
        }

        /// <summary>Messdaten und Modellantworten übereinander zeichnen (wie compare). Gibt je Modell den Fit in % zurück.</summary>
        public static double[] Compare(IdData data, params Lti[] models)
        {
            var (t, y, u) = Increments(data);
            double y0 = data.Y0;
            Plot(data.T, data.Y, "Messung");
            var fits = new double[models.Length];
            for (int i = 0; i < models.Length; i++)
            {
                var yh = Simulate(models[i], t, u);
                fits[i] = FitPercent(y, yh);
                Plot(data.T, yh.Select(v => v + y0).ToArray(), $"{(models.Length > 1 ? $"Modell {i + 1}" : "Modell")}: {Num(Math.Round(fits[i], 1))} %");
            }
            Labels(title: "Vergleich mit der Messung", xlabel: "t in s", ylabel: "y");
            return fits;
        }

        // ---- intern ----

        private static (int Poles, bool Delay, bool Under, bool Integ, bool Zero) ParseProcType(string type)
        {
            var s = (type ?? "").Trim().ToUpperInvariant();
            if (s.Length < 2 || s[0] != 'P' || s[1] < '1' || s[1] > '3' || s.Skip(2).Any(c => !"DUIZ".Contains(c)) || s.Skip(2).Distinct().Count() != s.Length - 2)
                throw new ArgumentException($"Procest: Typ \"{type}\" gibt es nicht. Möglich: P1, P2, P3, dazu D (Totzeit), U (schwingfähig, nur P2), I (Integrator), Z (Nullstelle), z. B. \"P1D\"");
            int poles = s[1] - '0';
            bool under = s.Contains('U');
            if (under && poles != 2) throw new ArgumentException("Procest: U (schwingfähig) gibt es nur bei P2");
            return (poles, s.Contains('D'), under, s.Contains('I'), s.Contains('Z'));
        }

        /// <summary>Abweichungen vom Arbeitspunkt (erster Wert), Zeit ab 0.</summary>
        private static (double[] T, double[] Y, double[] U) Increments(IdData d)
        {
            if (d.Parts != null) throw new ArgumentException("Identifikation: zusammengefasste Versuche (Merge) nur für die zeitdiskreten Verfahren; sonst GetExp(i)");
            double t0 = d.T[0], y0 = d.Y0, u0 = d.U0;
            var u = d.U.Select(v => v - u0).ToArray();
            if (u.All(v => v == 0)) throw new ArgumentException("Identifikation: Der Eingang ändert sich nicht, so lässt sich nichts schätzen");
            return (d.T.Select(v => v - t0).ToArray(), d.Y.Select(v => v - y0).ToArray(), u);
        }

        private sealed record TangentGuess(double Gain, double TE, double TB, double T63);

        /// <summary>Kennwerte für Startwerte: Verstärkung, T_E und T_B der Wendetangente ab der ersten Änderung des Eingangs, Zeit bis 63 %.</summary>
        private static TangentGuess Tangent(double[] t, double[] y, double[] u, bool integ)
        {
            int k0 = Array.FindIndex(u, v => v != 0);
            double uEnd = u[^1], span = t[^1] - t[k0];
            var ts = t[k0..]; var ys = y[k0..];
            double yEnd = ys.Skip(ys.Length * 9 / 10).Average();
            if (integ)
            {
                // Integrierend: Steigung am Ende je Eingang
                int a = ys.Length * 8 / 10;
                double slope = (ys[^1] - ys[a]) / (ts[^1] - ts[a]);
                return new TangentGuess(uEnd != 0 ? slope / uEnd : slope, 0, span / 5, span / 5);
            }
            double gain = uEnd != 0 && Math.Abs(yEnd) > 0 ? yEnd / uEnd : 1;
            try
            {
                var r = InflectionTangent(ys, ts, yEnd);
                int i63 = Array.FindIndex(ys, v => (v - ys[0]) / (yEnd - ys[0]) >= 0.632);
                double t63 = i63 > 0 ? ts[i63] - ts[0] : r.TB;
                if (r.TB > 0 && r.TE >= 0 && r.TB < 10 * span) return new TangentGuess(gain, Math.Min(r.TE, span / 2), r.TB, Math.Max(t63, 1e-9));
            }
            catch (ArgumentException) { }
            return new TangentGuess(gain, 0, span / 5, span / 5);
        }

        /// <summary>Antwort des Modells auf den Eingang u (beide Abweichungen vom Arbeitspunkt).</summary>
        internal static double[] Simulate(Lti g, double[] t, double[] u) => LsimResponse(g, u, t, "zoh").Y;

        private static double FitPercent(double[] y, double[] yh)
        {
            double mean = y.Average(), e = 0, d = 0;
            for (int i = 0; i < y.Length; i++) { e += (y[i] - yh[i]) * (y[i] - yh[i]); d += (y[i] - mean) * (y[i] - mean); }
            return d == 0 ? double.NaN : 100 * (1 - Math.Sqrt(e / d));
        }

        /// <summary>Levenberg-Marquardt von mehreren Startpunkten, das beste Ergebnis gewinnt.</summary>
        private static (double[] P, double Mse) FitBest(List<double[]> starts, Func<double[], Lti> model, double[] t, double[] y, double[] u, Func<double[], bool> valid = null)
        {
            var Residual = OeResidual(model, t, y, u, valid);
            double[] best = null; double cost = double.PositiveInfinity;
            foreach (var s in starts)
            {
                var (p, c) = LevenbergMarquardt(Residual, s);
                if (c < cost) { best = p; cost = c; }
            }
            if (best == null) throw new InvalidOperationException("Identifikation: kein Modell passt (Simulation scheitert an jedem Startwert)");
            return (best, cost / y.Length);
        }

        /// <summary>Ausgangsfehler ŷ − y der Simulation mit dem gemessenen Eingang; null, wenn der Parametersatz ungültig ist.</summary>
        private static Func<double[], double[]> OeResidual(Func<double[], Lti> model, double[] t, double[] y, double[] u, Func<double[], bool> valid) => p =>
        {
            if (valid != null && !valid(p)) return null;
            try
            {
                var yh = Simulate(model(p), t, u);
                var r = new double[y.Length];
                for (int i = 0; i < r.Length; i++) { r[i] = yh[i] - y[i]; if (!double.IsFinite(r[i])) return null; }
                return r;
            }
            catch (Exception e) when (e is ArgumentException or InvalidOperationException or ArithmeticException) { return null; }
        };

        /// <summary>T_E und T_B der Wendetangente an die Sprungantwort des Modells; NaN, wenn es keine gibt (Integrator, Schwingung ohne Wendepunkt).</summary>
        private static (double TE, double TB) ModelTangent(Tf g, bool integ, double span)
        {
            if (integ) return (double.NaN, double.NaN);
            try
            {
                var r = StepResponse(g, Linspace(0, Math.Max(span, 1e-6) * 2, 8001));
                var w = InflectionTangent(r.Y, r.T);
                return (w.TE, w.TB);
            }
            catch (Exception e) when (e is ArgumentException or InvalidOperationException or ArithmeticException) { return (double.NaN, double.NaN); }
        }

        private static double SumSq(double[] r) { double s = 0; foreach (var v in r) s += v * v; return s; }

        private static (double[] P, double Cost) LevenbergMarquardt(Func<double[], double[]> residual, double[] p0, int maxIter = 200)
        {
            var p = (double[])p0.Clone();
            var r = residual(p);
            if (r == null) return (p, double.PositiveInfinity);
            double cost = SumSq(r), mu = 1e-3;
            int n = p.Length;
            for (int it = 0; it < maxIter; it++)
            {
                // Jacobi-Matrix numerisch (Vorwärtsdifferenzen)
                var J = new double[n][];
                for (int k = 0; k < n; k++)
                {
                    double h = 1e-6 * Math.Max(Math.Abs(p[k]), 1e-3);
                    var q = (double[])p.Clone(); q[k] += h;
                    var rq = residual(q);
                    if (rq == null) { q[k] = p[k] - h; rq = residual(q); h = -h; }
                    J[k] = rq == null ? new double[r.Length] : rq.Select((v, i) => (v - r[i]) / h).ToArray();
                }
                var A = new double[n, n]; var g = new double[n];
                for (int a = 0; a < n; a++)
                {
                    for (int b = a; b < n; b++) { double s = 0; for (int i = 0; i < r.Length; i++) s += J[a][i] * J[b][i]; A[a, b] = A[b, a] = s; }
                    double gs = 0; for (int i = 0; i < r.Length; i++) gs += J[a][i] * r[i]; g[a] = gs;
                }
                bool improved = false;
                for (int tries = 0; tries < 12 && !improved; tries++)
                {
                    var M = (double[,])A.Clone();
                    for (int a = 0; a < n; a++) M[a, a] += mu * Math.Max(A[a, a], 1e-12);
                    var step = SolveSmall(M, g.Select(v => -v).ToArray());
                    if (step == null) { mu *= 10; continue; }
                    var q = p.Select((v, i) => v + step[i]).ToArray();
                    var rq = residual(q);
                    double cq = rq == null ? double.PositiveInfinity : SumSq(rq);
                    if (cq < cost)
                    {
                        bool small = cost - cq < 1e-12 * cost + 1e-300 || step.Select((v, i) => Math.Abs(v) / (Math.Abs(p[i]) + 1e-9)).Max() < 1e-10;
                        p = q; r = rq; cost = cq; mu = Math.Max(mu / 3, 1e-12); improved = true;
                        if (small) return (p, cost);
                    }
                    else mu *= 4;
                }
                if (!improved) break;
            }
            return (p, cost);
        }

        /// <summary>Kleines lineares Gleichungssystem (Gauß mit Spaltenpivot); null bei singulär.</summary>
        private static double[] SolveSmall(double[,] a, double[] b)
        {
            int n = b.Length;
            var m = (double[,])a.Clone(); var x = (double[])b.Clone();
            for (int c = 0; c < n; c++)
            {
                int piv = c;
                for (int r = c + 1; r < n; r++) if (Math.Abs(m[r, c]) > Math.Abs(m[piv, c])) piv = r;
                if (!(Math.Abs(m[piv, c]) > 1e-300)) return null;
                if (piv != c) { for (int k = 0; k < n; k++) (m[c, k], m[piv, k]) = (m[piv, k], m[c, k]); (x[c], x[piv]) = (x[piv], x[c]); }
                for (int r = c + 1; r < n; r++)
                {
                    double f = m[r, c] / m[c, c];
                    for (int k = c; k < n; k++) m[r, k] -= f * m[c, k];
                    x[r] -= f * x[c];
                }
            }
            for (int r = n - 1; r >= 0; r--) { double s = x[r]; for (int k = r + 1; k < n; k++) s -= m[r, k] * x[k]; x[r] = s / m[r, r]; }
            return x.All(double.IsFinite) ? x : null;
        }

        /// <summary>Nenner s^n + a1·s^(n−1) + … + an (a ohne die führende 1) hat nur Pole links.</summary>
        private static bool Stable(double[] a)
        {
            if (a.Any(v => !(v > 0))) return false;
            var p = new double[a.Length + 1]; p[0] = 1; a.CopyTo(p, 1);
            return Poly.Roots(p).All(r => r.Real < 0);
        }

        /// <summary>Eingang um die Totzeit verschoben (linear interpoliert, davor 0).</summary>
        private static double[] ShiftInput(double[] t, double[] u, double delay)
        {
            if (delay <= 0) return u;
            var r = new double[u.Length];
            int j = 0;
            for (int i = 0; i < t.Length; i++)
            {
                double ti = t[i] - delay;
                if (ti < t[0]) continue;
                while (j + 1 < t.Length && t[j + 1] <= ti) j++;
                r[i] = j + 1 < t.Length ? u[j] + (u[j + 1] - u[j]) * (ti - t[j]) / (t[j + 1] - t[j]) : u[j];
            }
            return r;
        }

        /// <summary>
        /// Kleinste Quadrate mit Zustandsvariablenfilter: Ableitungen von y und u, gefiltert mit λ^n/(s + λ)^n, ergeben
        /// y⁽ⁿ⁾ = −a1·y⁽ⁿ⁻¹⁾ − … − an·y + b0·u⁽ᵐ⁾ + … + bm·u (linear in a und b).
        /// </summary>
        private static (double[] A, double[] B) SvfEstimate(double[] t, double[] y, double[] u, int np, int nz, double lambda)
        {
            var filt = Poly.FromRoots(Enumerable.Repeat(new Complex(-lambda, 0), np));
            double[] Deriv(double[] x, int k)
            {
                var num = new double[k + 1]; num[0] = Math.Pow(lambda, np);
                return LsimResponse(new Tf(num, filt), x, t, "foh").Y;
            }
            int cols = np + nz + 1;
            var yd = Enumerable.Range(0, np + 1).Select(k => Deriv(y, k)).ToArray();
            var ud = Enumerable.Range(0, nz + 1).Select(k => Deriv(u, k)).ToArray();
            // Einschwingen des Filters überspringen
            int start = Math.Min(t.Length / 10, Array.FindIndex(t, v => v >= t[0] + 3.0 / lambda) is var s and >= 0 ? s : 0);
            var A = new double[cols, cols]; var rhs = new double[cols];
            for (int i = start; i < t.Length; i++)
            {
                var row = new double[cols];
                for (int k = 0; k < np; k++) row[k] = -yd[np - 1 - k][i];
                for (int k = 0; k <= nz; k++) row[np + k] = ud[nz - k][i];
                for (int a = 0; a < cols; a++) { rhs[a] += row[a] * yd[np][i]; for (int b = 0; b < cols; b++) A[a, b] += row[a] * row[b]; }
            }
            var x = SolveSmall(A, rhs);
            return x == null ? (null, null) : (x[..np], x[np..]);
        }
    }
}
