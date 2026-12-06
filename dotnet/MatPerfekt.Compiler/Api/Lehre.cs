// MatPerfekt Skript-API: Werkzeuge für die Lehre (Regelungstechnik-Tutorial). Portiert aus @klaus-liebler/control-sim,
// damit die Versuche aus rt_labor dieselben Zahlen liefern.
//
//   var G = Lag(1, 10, 3, 1);                                  // P-T3, K = 1
//   var r = SimulateLoop(G, new PidController(2, 8, 1.5), Linspace(0, 60, 1201), t => 1, deadTime: 2);
//   var q = ControlQuality(r.T, r.X, 1, 0, 0.02);              // Überschwingweite, An- und Ausregelzeit
//   var w = InflectionTangent(s.T, s.Y, 0, 1);                 // Ersatztotzeit T_E und Ausgleichszeit T_B
//   var m = StabilityMargins(R * G, deadTime: 1);              // Phasen- und Amplitudenrand, auch mit Totzeit
//   var p = ChienHronesReswick("PI", 1, w.TE, w.TB, overshoot20: false, reference: true);
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace MatPerfekt.Scripting
{
    /// <summary>Regler im Takt: Stellgröße aus der Regeldifferenz e, einmal je Zeitschritt.</summary>
    public interface IController
    {
        void Reset();
        double Update(double e, double dt);
    }

    /// <summary>
    /// PID-Regler KP·(1 + 1/(TN s) + TV s/(TD s + 1)) mit Stellgrenzen und Anti-Windup.
    /// antiWindup: "none" (einfacher Integrierer), "clamp" (I-Anteil begrenzen), "hold" (nicht weiter integrieren, solange begrenzt),
    /// "reset" (I-Anteil löschen, wenn e das Vorzeichen wechselt).
    /// </summary>
    public sealed class PidController : IController
    {
        public PidController(double kp, double tn = double.PositiveInfinity, double tv = 0, double td = double.NaN,
            double min = double.NegativeInfinity, double max = double.PositiveInfinity, string antiWindup = "none", double bias = 0)
        {
            if (antiWindup is not ("none" or "clamp" or "hold" or "reset")) throw new ArgumentException($"PidController: Anti-Windup \"{antiWindup}\" gibt es nicht (none, clamp, hold, reset)");
            (KP, TN, TV, TD, Min, Max, AntiWindup, Bias) = (kp, tn, tv, double.IsNaN(td) ? 0.2 * tv : td, min, max, antiWindup, bias);
        }
        public double KP { get; set; }
        /// <summary>Nachstellzeit; unendlich schaltet den I-Anteil ab.</summary>
        public double TN { get; set; }
        /// <summary>Vorhaltzeit; 0 schaltet den D-Anteil ab.</summary>
        public double TV { get; set; }
        /// <summary>Zeitkonstante des D-Filters (Vorgabe 0,2·TV).</summary>
        public double TD { get; set; }
        public double Min { get; set; }
        public double Max { get; set; }
        public string AntiWindup { get; set; }
        /// <summary>Stellgröße im Arbeitspunkt.</summary>
        public double Bias { get; set; }
        /// <summary>Anteile nach dem letzten Update.</summary>
        public double P { get; private set; }
        public double I { get; private set; }
        public double D { get; private set; }
        private double filtered, lastError;

        public void Reset() { P = I = D = filtered = lastError = 0; }

        public double Update(double e, double dt)
        {
            P = KP * e;
            if (TV > 0)
            {
                D = KP * TV * (e - filtered) / TD;
                filtered += (1 - Math.Exp(-dt / TD)) * (e - filtered);
            }
            else D = 0;
            if (AntiWindup == "reset" && e * lastError < 0) I = 0;
            lastError = e;
            double raw = Bias + P + I + D;
            double y = Math.Min(Math.Max(raw, Min), Max);
            double growth = double.IsFinite(TN) ? KP / TN * e * dt : 0;
            if (!(AntiWindup == "hold" && (raw - y) * growth > 0)) I += growth;
            if (AntiWindup == "clamp") I = Math.Min(Math.Max(I, Min - Bias), Max - Bias);
            return y;
        }
    }

    /// <summary>Zweipunktregler mit Schaltdifferenz (Hysterese) difference.</summary>
    public sealed class TwoPointController : IController
    {
        public TwoPointController(double min, double max, double difference = 0) { (Min, Max, Difference) = (min, max, difference); }
        public double Min { get; set; }
        public double Max { get; set; }
        public double Difference { get; set; }
        public bool On { get; private set; }
        public void Reset() => On = false;
        public double Update(double e, double dt = 0)
        {
            if (e > Difference / 2) On = true;
            else if (e < -Difference / 2) On = false;
            return On ? Max : Min;
        }
    }

    /// <summary>
    /// LTI-System im Zeittakt, exakt für einen Eingang, der je Schritt konstant bleibt oder linear läuft. Für laufende Versuche (Live)
    /// und Regelkreise mit Begrenzungen. Rechnet in skalierter Zeit, damit weit gestreute Zeitkonstanten genau bleiben.
    /// </summary>
    public sealed class LtiStepper
    {
        private readonly double[,] phi;
        private readonly double[] gamma, gammaRamp, c;
        private readonly double d;
        private double[] q, next;
        public double Output { get; private set; }
        public double Dt { get; }

        public LtiStepper(Lti sys, double dt)
        {
            var g = sys.ToTf();
            if (g.IsDiscrete) throw new ArgumentException("LtiStepper: nur zeitkontinuierliche Systeme");
            var den = Poly.Trim(g.Den);
            var num = Poly.Trim(g.Num);
            int n = den.Length - 1;
            if (n < 0) throw new ArgumentException("LtiStepper: Nenner ist null");
            if (num.Length > den.Length) throw new ArgumentException("LtiStepper: Zählergrad größer als Nennergrad");
            double scale = Lehre.NaturalFrequency(den);
            var a = den.Select((v, k) => v / den[0] / Math.Pow(scale, k)).ToArray();
            var b = new double[den.Length - num.Length].Concat(num).Select((v, k) => v / den[0] / Math.Pow(scale, k)).ToArray();
            d = b[0];
            c = Enumerable.Range(0, n).Select(i => b[i + 1] - a[i + 1] * d).ToArray();
            double h = dt * scale;
            var block = new Matrix(n + 2, n + 2);
            for (int j = 0; j < n; j++) block[0, j] = -a[j + 1] * h;
            for (int i = 1; i < n; i++) block[i, i - 1] = h;
            if (n > 0) block[0, n] = h;
            block[n, n + 1] = 1;
            var e = block.Expm();
            phi = new double[n, n];
            gamma = new double[n];
            gammaRamp = new double[n];
            for (int i = 0; i < n; i++)
            {
                for (int j = 0; j < n; j++) phi[i, j] = e[i, j];
                gamma[i] = e[i, n];
                gammaRamp[i] = e[i, n + 1];
            }
            q = new double[n];
            next = new double[n];
            Dt = dt;
        }

        /// <summary>Ausgang für den jetzigen Zustand und den jetzt anliegenden Eingang u.</summary>
        public double Read(double u = 0)
        {
            double y = d * u;
            for (int i = 0; i < q.Length; i++) y += c[i] * q[i];
            return Output = y;
        }

        /// <summary>Einen Schritt weiter, während der Eingang von u nach uEnd läuft (Vorgabe: bleibt u).</summary>
        public void Step(double u, double uEnd = double.NaN)
        {
            if (double.IsNaN(uEnd)) uEnd = u;
            int n = q.Length;
            for (int i = 0; i < n; i++)
            {
                double v = gamma[i] * u + gammaRamp[i] * (uEnd - u);
                for (int j = 0; j < n; j++) v += phi[i, j] * q[j];
                next[i] = v;
            }
            (q, next) = (next, q);
        }

        /// <summary>Ausgang nach einem Schritt mit dem Eingang u (Read nach Step).</summary>
        public double Next(double u) { Step(u); return Read(u); }

        public void Reset() { Array.Clear(q); Output = 0; }
    }

    public sealed record LoopResult(double[] T, double[] X, double[] Y);
    public sealed record Tangent(double TE, double TB);
    /// <summary>Gütemaße nach DIN IEC 60050-351. NaN: nicht erreicht.</summary>
    public sealed record Quality(double Overshoot, double RiseTime, double SettlingTime, double SteadyError, double Start);
    public sealed record BodeData(double[] W, double[] MagDb, double[] PhaseDeg);
    /// <summary>Stabilitätsränder des offenen Kreises. GainMargin in dB. NaN: kein Schnittpunkt.</summary>
    public sealed record Margins(double GainMargin, double PhaseMargin, double W180, double WCrossover);
    public sealed record HurwitzCheck(string Condition, bool Ok);
    public sealed record HurwitzResult(bool Stable, HurwitzCheck[] Checks);
    public sealed record Tuning(double KP, double TN, double TV)
    {
        public PidController Controller(double min = double.NegativeInfinity, double max = double.PositiveInfinity, string antiWindup = "none") =>
            new(KP, TN, TV, double.NaN, min, max, antiWindup);
    }

    /// <summary>Behälter mit freiem Auslauf (Torricelli). Längen in m, Auslassfläche in m², Pumpenspannung in V.</summary>
    public sealed class Tank
    {
        public const double Gravity = 9.81;
        public Tank(double area = 30e-4, double pumpFactor = 2e-3, double density = 1000)
        {
            C1 = Math.Sqrt(2 * Gravity) / area;
            C2 = pumpFactor / (density * area);
        }
        public double C1 { get; }
        public double C2 { get; }
        /// <summary>Änderungsgeschwindigkeit des Füllstands.</summary>
        public double Rate(double h, double pump, double outlet) => C2 * pump - C1 * outlet * Math.Sqrt(Math.Max(h, 0));
        /// <summary>Dasselbe, linearisiert um den Arbeitspunkt (h0, pump0, outlet0).</summary>
        public double LinearRate(double h, double pump, double outlet, double h0, double pump0, double outlet0)
        {
            double root = Math.Sqrt(h0);
            return C2 * (pump - pump0) - C1 * root * (outlet - outlet0) - C1 * outlet0 / (2 * root) * (h - h0);
        }
        public double SteadyLevel(double pump, double outlet) => Math.Pow(C2 * pump / (C1 * outlet), 2);
    }

    /// <summary>
    /// Bausteine für kleine Wirkungspläne in einer Animationsfläche (Scene): Wirkungslinien mit Pfeil, Kästen, Additionsstellen,
    /// Beschriftungen. Texte dürfen Signale enthalten ("G_1: {a1}"), x_y wird tiefgestellt.
    /// </summary>
    public static class Sketch
    {
        public const string Line = "#0082c8", Ink = "#1d252c", Box = "#dcebf4";

        /// <summary>Wirkungslinie durch die Punkte x0, y0, x1, y1, …, mit Pfeilspitze am Ende.</summary>
        public static object Arrow(string color, params double[] xy)
        {
            int n = xy.Length / 2;
            if (n < 2 || xy.Length % 2 != 0) throw new ArgumentException("Sketch.Arrow: mindestens zwei Punkte (x, y)");
            var parts = new List<object>();
            if (n > 2) parts.Add(new { type = "poly", points = Enumerable.Range(0, n - 1).Select(i => new[] { xy[2 * i], xy[2 * i + 1] }).ToArray(), stroke = color ?? Line, lineWidth = 2.5 });
            parts.Add(new { type = "arrow", x1 = xy[2 * n - 4], y1 = xy[2 * n - 3], x2 = xy[2 * n - 2], y2 = xy[2 * n - 1], stroke = color ?? Line, lineWidth = 2.5, head = 11 });
            return new { type = "group", children = parts };
        }

        public static object Arrow(params double[] xy) => Arrow(Line, xy);

        /// <summary>Kasten (Übertragungsglied) mit Text in der Mitte.</summary>
        public static object Block(double x, double y, string text, double w = 90, double h = 46, string fill = Box) => new
        {
            type = "group",
            children = new object[] {
                new { type = "rect", x, y, w, h, fill, stroke = Ink, lineWidth = 1.5 },
                new { type = "text", x = x + w / 2, y = y + h / 2, w = w - 6, text, size = 15, fill = Ink, align = "center" } },
        };

        /// <summary>Additionsstelle; minus: Minuszeichen am Eingang von unten.</summary>
        public static object Junction(double x, double y, bool minus = false) => new
        {
            type = "group",
            children = new object[] {
                new { type = "circle", x, y, r = 11, fill = "white", stroke = Ink, lineWidth = 1.5 },
                new { type = "text", x = x + 16, y = y + 26, text = minus ? "−" : "", size = 18, fill = Ink, align = "center" } },
        };

        /// <summary>Beschriftung, mittig über (x, y).</summary>
        public static object Label(double x, double y, string text, string color = Ink, double size = 15) =>
            new { type = "text", x, y, text, size, fill = color, align = "center" };

        /// <summary>Gruppe, die nur sichtbar ist, wenn die Formel visible stimmt (z. B. "art == 'Reihe'").</summary>
        public static object When(string visible, params object[] children) => new { type = "group", visible, children };
    }

    /// <summary>Hilfen für die Lehrversuche (control-sim).</summary>
    public static class Lehre
    {
        /// <summary>Obere Schranke der Wurzelbeträge; skaliert Polynome auf Koeffizienten nahe 1.</summary>
        internal static double NaturalFrequency(double[] p)
        {
            double w = 0;
            for (int k = 1; k < p.Length; k++) w = Math.Max(w, Math.Pow(Math.Abs(p[k] / p[0]), 1.0 / k));
            return w > 0 ? w : 1;
        }

        internal static Complex Eval(double[] p, Complex s)
        {
            Complex r = 0;
            foreach (var c in p) r = r * s + c;
            return r;
        }
    }

    public static partial class Script
    {
        /// <summary>Verzögerungsglieder in Reihe mit der Gesamtverstärkung K (P-Tn): K / ((T1 s + 1)(T2 s + 1)…).</summary>
        public static Tf Lag(double k, params double[] timeConstants) =>
            new(new[] { k }, timeConstants.Aggregate(new[] { 1.0 }, (den, t) => Poly.Mul(den, new[] { t, 1.0 })));

        /// <summary>PID-Regler als Übertragungsfunktion KP·(1 + 1/(TN s) + TV s/(TD s + 1)); TN unendlich: kein I-Anteil, TV 0: kein D-Anteil.</summary>
        public static Tf PidTf(double kp, double tn = double.PositiveInfinity, double tv = 0, double td = double.NaN)
        {
            if (double.IsNaN(td)) td = 0.2 * tv;
            Tf g = 1;
            if (double.IsFinite(tn)) g = g + new Tf(new[] { 1.0 }, new[] { tn, 0 });
            if (tv > 0) g = g + new Tf(new[] { tv, 0 }, new[] { td, 1 });
            return new Tf(Poly.Scale(g.Num, kp), g.Den);
        }

        /// <summary>
        /// Regelkreis in festen Zeitschritten: Regler, Strecke, Totzeit vor der Strecke, Störungen am Eingang (Versorgung) und
        /// Ausgang (Last) der Strecke, Messrauschen. onStep(k) läuft nach jedem Reglerschritt (z. B. um P, I, D aufzuzeichnen).
        /// </summary>
        public static LoopResult SimulateLoop(Lti plant, IController controller, double[] t, Func<double, double> setpoint,
            Func<double, double> inputDisturbance = null, Func<double, double> outputDisturbance = null, Func<double, double> noise = null,
            double deadTime = 0, Action<int> onStep = null)
        {
            int n = t.Length;
            if (n < 2) throw new ArgumentException("SimulateLoop: mindestens zwei Zeitpunkte");
            double dt = t[1] - t[0];
            var system = new LtiStepper(plant, dt);
            var x = new double[n];
            var y = new double[n];
            int delay = (int)Math.Round(deadTime / dt);
            controller.Reset();
            for (int k = 0; k < n; k++)
            {
                double tk = t[k];
                x[k] = system.Read() + (outputDisturbance?.Invoke(tk) ?? 0);
                if (!(Math.Abs(x[k]) < 1e12))
                {
                    for (int j = k; j < n; j++) { x[j] = k > 0 ? x[k - 1] : 0; y[j] = k > 0 ? y[k - 1] : 0; }
                    break;
                }
                y[k] = controller.Update(setpoint(tk) - x[k] - (noise?.Invoke(tk) ?? 0), dt);
                onStep?.Invoke(k);
                system.Step((k >= delay ? y[k - delay] : 0) + (inputDisturbance?.Invoke(tk) ?? 0));
            }
            return new LoopResult(t, x, y);
        }

        /// <summary>Regelkreis mit festem Sollwert.</summary>
        public static LoopResult SimulateLoop(Lti plant, IController controller, double[] t, double setpoint, double deadTime = 0) =>
            SimulateLoop(plant, controller, t, _ => setpoint, deadTime: deadTime);

        // ---- Auswertung von Sprungantworten ----

        /// <summary>Wendetangente: Ersatztotzeit T_E und Ausgleichszeit T_B (Sprung bei t = 0, Anfangswert v0, Endwert vEnd).</summary>
        public static Tangent InflectionTangent(double[] t, double[] v, double v0, double vEnd)
        {
            int best = 1;
            double slope = 0, dir = Math.Sign(vEnd - v0);
            for (int i = 1; i + 1 < t.Length; i++)
            {
                double s = (v[i + 1] - v[i - 1]) / (t[i + 1] - t[i - 1]);
                if (s * dir > slope * dir) { slope = s; best = i; }
            }
            return new Tangent(t[best] - (v[best] - v0) / slope, (vEnd - v0) / slope);
        }

        /// <summary>Zeitkonstanten eines P-T2 nach Ormanns aus den Zeiten bei 30 % und 70 %; null, wenn es kein P-T2 ist.</summary>
        public static double[] Ormanns(double t30, double t70)
        {
            double r = 0.45 - t30 / t70;
            if (!(r >= 0)) return null;
            double t1 = 0.5 * (t70 / 1.2 + (t30 + t70) / 0.6 * Math.Sqrt(r));
            return new[] { t1, t70 / 1.2 - t1 };
        }

        /// <summary>Summenzeitkonstante: Fläche zwischen Endwert und Antwort, geteilt durch den Endwert.</summary>
        public static double SumTimeConstant(double[] t, double[] v, double vEnd)
        {
            double area = 0;
            for (int i = 1; i < t.Length; i++) area += (vEnd - (v[i] + v[i - 1]) / 2) * (t[i] - t[i - 1]);
            return area / vEnd;
        }

        /// <summary>Regelgüte nach DIN IEC 60050-351; tolerance ist die halbe Breite des Toleranzbands. Nach einer Störung beginnt die Zeit, wenn x das Band verlässt.</summary>
        public static Quality ControlQuality(double[] t, double[] x, double setpoint, double xStart, double tolerance)
        {
            int n = t.Length;
            bool Inside(int i) => Math.Abs(x[i] - setpoint) <= tolerance;
            bool reference = Math.Abs(xStart - setpoint) > tolerance;
            int i0 = 0;
            if (!reference) while (i0 < n && Inside(i0)) i0++;
            double overshoot = 0;
            for (int i = 0; i < n; i++)
            {
                double d = x[i] - setpoint;
                overshoot = Math.Max(overshoot, reference ? d * Math.Sign(setpoint - xStart) : Math.Abs(d));
            }
            double steady = setpoint - x[n - 1];
            if (i0 == n) return new Quality(overshoot, 0, 0, steady, t[0]);
            double start = t[i0];
            int rise = i0;
            while (rise < n && !Inside(rise)) rise++;
            int last = n - 1;
            while (last >= 0 && Inside(last)) last--;
            return new Quality(overshoot, rise < n ? t[rise] - start : double.NaN, last < n - 1 ? t[last + 1] - start : double.NaN, steady, start);
        }

        // ---- Frequenzbereich ----

        /// <summary>
        /// Betrag in dB und Phase in Grad, auch mit Totzeit. Die Phase wird über Pole und Nullstellen summiert statt entfaltet,
        /// so liegt sie für jedes Frequenzraster auf dem richtigen Zweig.
        /// </summary>
        public static BodeData BodeData(Lti sys, double[] w, double deadTime = 0)
        {
            var g = sys.ToTf();
            var num = Poly.Trim(g.Num);
            var den = Poly.Trim(g.Den);
            var z = num.Length > 1 ? Poly.Roots(num) : Array.Empty<Complex>();
            var p = den.Length > 1 ? Poly.Roots(den) : Array.Empty<Complex>();
            double offset = num[0] / den[0] > 0 ? 0 : -Math.PI;
            var mag = new double[w.Length];
            var phase = new double[w.Length];
            for (int i = 0; i < w.Length; i++)
            {
                var s = new Complex(0, w[i]);
                mag[i] = 20 * Math.Log10(Complex.Abs(Lehre.Eval(num, s)) / Complex.Abs(Lehre.Eval(den, s)));
                double angle = offset - w[i] * deadTime;
                foreach (var r in z) angle += Math.Atan2(w[i] - r.Imaginary, -r.Real);
                foreach (var r in p) angle -= Math.Atan2(w[i] - r.Imaginary, -r.Real);
                phase[i] = angle * 180 / Math.PI;
            }
            return new BodeData(w, mag, phase);
        }

        /// <summary>Phasen- und Amplitudenrand des offenen Kreises, auch mit Totzeit.</summary>
        public static Margins StabilityMargins(Lti open, double deadTime = 0)
        {
            var w = Logspace(-5, 5, 6000);
            var b = BodeData(open, w, deadTime);
            double Crossing(Func<int, double> y)
            {
                for (int i = 0; i + 1 < w.Length; i++)
                    if (y(i) > 0 && y(i + 1) <= 0)
                    {
                        double a = y(i) / (y(i) - y(i + 1));
                        return w[i] * Math.Pow(w[i + 1] / w[i], a);
                    }
                return double.NaN;
            }
            double w180 = Crossing(i => b.PhaseDeg[i] + 180);
            double wc = Crossing(i => b.MagDb[i]);
            return new Margins(
                double.IsNaN(w180) ? double.NaN : -BodeData(open, new[] { w180 }, deadTime).MagDb[0],
                double.IsNaN(wc) ? double.NaN : 180 + BodeData(open, new[] { wc }, deadTime).PhaseDeg[0],
                w180, wc);
        }

        /// <summary>Kritische Verstärkung K und Periodendauer T der Dauerschwingung mit P-Regler; null, wenn es keine gibt.</summary>
        public static double[] UltimateGain(Lti plant, double deadTime = 0)
        {
            var m = StabilityMargins(plant, deadTime);
            return double.IsNaN(m.GainMargin) ? null : new[] { Math.Pow(10, m.GainMargin / 20), 2 * Math.PI / m.W180 };
        }

        /// <summary>Hurwitz-Kriterium bis Ordnung 4 für a = [a0, a1, …, an] (aufsteigende Potenzen).</summary>
        public static HurwitzResult Hurwitz(params double[] a)
        {
            int n = a.Length - 1;
            if (n < 1 || n > 4) throw new ArgumentException("Hurwitz: Ordnung 1 bis 4");
            double A(int i) => i < a.Length ? a[i] : 0;
            var checks = new List<HurwitzCheck> { new("a_i > 0", a.All(c => c > 0)) };
            if (n == 3) checks.Add(new("a_1 a_2 − a_0 a_3 > 0", A(1) * A(2) - A(0) * A(3) > 0));
            if (n == 4) checks.Add(new("a_1 a_2 a_3 − a_0 a_3² − a_4 a_1² > 0", A(1) * A(2) * A(3) - A(0) * A(3) * A(3) - A(4) * A(1) * A(1) > 0));
            return new HurwitzResult(checks.All(c => c.Ok), checks.ToArray());
        }

        // ---- Einstellregeln (type: "P", "PI" oder "PID") ----

        private static Tuning Pick(string type, Tuning p, Tuning pi, Tuning pid) => type switch
        {
            "P" => p,
            "PI" => pi,
            "PID" => pid,
            _ => throw new ArgumentException($"Reglertyp \"{type}\" gibt es nicht (P, PI, PID)"),
        };
        private const double Off = double.PositiveInfinity;

        /// <summary>Ziegler-Nichols, Schwingversuch mit kritischer Verstärkung K und Periodendauer T.</summary>
        public static Tuning ZieglerNicholsOscillation(string type, double k, double t) =>
            Pick(type, new(0.5 * k, Off, 0), new(0.46 * k, 0.85 * t, 0), new(0.59 * k, 0.5 * t, 0.13 * t));

        /// <summary>Ziegler-Nichols, Sprungantwort (Wendetangente: KS, T_E, T_B).</summary>
        public static Tuning ZieglerNicholsStep(string type, double ks, double te, double tb)
        {
            double l = tb / (te * ks);
            return Pick(type, new(l, Off, 0), new(0.9 * l, 3.33 * te, 0), new(1.2 * l, 2 * te, 0.5 * te));
        }

        private static int Column(bool overshoot20, bool reference) => (overshoot20 ? 2 : 0) + (reference ? 1 : 0);

        /// <summary>Chien, Hrones und Reswick: aperiodisch oder 20 % Überschwingen, für Führung (reference) oder Störung.</summary>
        public static Tuning ChienHronesReswick(string type, double ks, double te, double tb, bool overshoot20 = false, bool reference = true)
        {
            int c = Column(overshoot20, reference);
            double l = tb / (te * ks);
            return Pick(type,
                new(new[] { 0.3, 0.3, 0.7, 0.7 }[c] * l, Off, 0),
                new(new[] { 0.6, 0.35, 0.7, 0.6 }[c] * l, new[] { 4 * te, 1.2 * tb, 2.3 * te, 1.0 * tb }[c], 0),
                new(new[] { 0.95, 0.6, 1.2, 0.95 }[c] * l, new[] { 2.4 * te, 1.0 * tb, 2.0 * te, 1.35 * tb }[c], new[] { 0.42, 0.5, 0.42, 0.47 }[c] * te));
        }

        /// <summary>Samal, Spalten wie bei Chien/Hrones/Reswick. Die PID-Zeile hat ein sehr großes TV: nur für Strecken ohne Totzeit.</summary>
        public static Tuning Samal(string type, double ks, double te, double tb, bool overshoot20 = false, bool reference = true)
        {
            int c = Column(overshoot20, reference);
            double l = tb / (te * ks);
            return Pick(type,
                new(new[] { 0.11, 0.13, 0.22, 0.25 }[c] * l, Off, 0),
                new(new[] { 0.16, 0.1, 0.37, 0.18 }[c] * l, new[] { 0.51, 0.57, 0.41, 0.46 }[c] * tb, 0),
                new(new[] { 0.68, 0.38, 0.7, 0.55 }[c] * l, new[] { 0.6, 0.51, 0.7, 0.65 }[c] * tb, new[] { 0.68, 0.6, 0.81, 0.75 }[c] * tb));
        }

        /// <summary>T-Summen-Regel; tsum ist die Summe aller Zeitkonstanten der Strecke. fast: schnelle Einstellung.</summary>
        public static Tuning TSum(string type, double ks, double tsum, bool fast = false)
        {
            var (k, n, v) = (fast, type) switch
            {
                (_, "P") => (1.0, Off, 0.0),
                (true, "PI") => (1, 0.7, 0),
                (true, "PID") => (2, 0.8, 0.194),
                (false, "PI") => (0.5, 0.5, 0),
                (false, "PID") => (1, 0.66, 0.167),
                _ => throw new ArgumentException($"Reglertyp \"{type}\" gibt es nicht (P, PI, PID)"),
            };
            return new Tuning(k / ks, n * tsum, v * tsum);
        }

        // ---- Geschlossene Formeln ----

        /// <summary>Winkelbeschleunigung eines Fliehkraftreglers; damping = d/(m l²).</summary>
        public static double GovernorAcceleration(double phi, double dphi, double omega, double length, double damping) =>
            omega * omega / 2 * Math.Sin(2 * phi) - Tank.Gravity / length * Math.Sin(phi) - damping * dphi;

        /// <summary>Beharrungszustand eines P-Reglers y = KR (w − x) + bias an einer P-Strecke x = KS (y + z): (x, y).</summary>
        public static (double X, double Y) ProportionalLoop(double ks, double kr, double w, double z, double bias)
        {
            double x = ks * (kr * w + bias + z) / (1 + ks * kr);
            return (x, kr * (w - x) + bias);
        }

        /// <summary>Ein- und Ausschaltdauer eines Zweipunktreglers mit Hysterese an einem P-T1 (Zeitkonstante T).</summary>
        public static (double On, double Off) TwoPointTimes(double t, double xMax, double xRest, double xOn, double xOff) =>
            (t * Math.Log((xMax - xOn) / (xMax - xOff)), t * Math.Log((xOff - xRest) / (xOn - xRest)));
    }
}
