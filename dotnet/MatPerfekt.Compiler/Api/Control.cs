// MatPerfekt Skript-API: Regelungstechnik (angelehnt an die MATLAB Control System Toolbox).
//
//   var s = Tf("s");
//   var G = 4 / (s*s + 2*s + 10);           // oder Tf(new[] { 4.0 }, new[] { 1.0, 2, 10 })
//   Step(G);  Bode(G);  var m = Margin(G);  Print(StepInfo(G));
//   var T = Feedback(Kp * G, 1);  var Gd = C2d(G, 0.1);
//
// Systeme sind SISO. Polynome stehen mit der höchsten Potenz zuerst (wie in MATLAB).
#nullable disable
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Numerics;
using System.Text;

namespace MatPerfekt.Scripting
{
    /// <summary>Lineares zeitinvariantes System (Ts = 0: zeitkontinuierlich, Ts &gt; 0: zeitdiskret).</summary>
    public abstract class Lti
    {
        public double Ts { get; protected init; }
        public bool IsDiscrete => Ts > 0;
        /// <summary>Name für Legenden.</summary>
        public string Name { get; set; } = "";
        private double inputDelay;
        /// <summary>Totzeit am Eingang in s (wie InputDelay in MATLAB): G(s)·e^(−InputDelay·s). Nur zeitkontinuierlich.</summary>
        public double InputDelay
        {
            get => inputDelay;
            set
            {
                if (!(value >= 0) || double.IsInfinity(value)) throw new ArgumentException($"InputDelay: Totzeit muss endlich und ≥ 0 sein, nicht {value}");
                if (value > 0 && IsDiscrete) throw new ArgumentException("InputDelay: bei zeitdiskreten Systemen mit z^-k schreiben");
                inputDelay = value;
            }
        }
        /// <summary>Namen der Eingänge und Ausgänge (wie InputName, OutputName), sonst leer. Connect verbindet über diese Namen.</summary>
        public string[] InputName { get; set; } = [];
        public string[] OutputName { get; set; } = [];
        internal string DelayText => InputDelay > 0 ? $"\n\n  Totzeit (InputDelay): {Script.Num(InputDelay)} s" : "";
        public abstract Tf ToTf();
        public abstract Ss ToSs();
        internal string Var => IsDiscrete ? "z" : "s";
    }

    /// <summary>Übertragungsfunktion Zähler/Nenner.</summary>
    public sealed class Tf : Lti
    {
        public double[] Num { get; }
        public double[] Den { get; }

        public Tf(double[] num, double[] den, double ts = 0)
        {
            Num = Poly.Trim(num); Den = Poly.Trim(den); Ts = ts;
            if (Den.All(v => v == 0)) throw new ArgumentException("Tf: Nenner ist null");
            if (ts < 0) throw new ArgumentException("Tf: Abtastzeit muss ≥ 0 sein");
        }

        public override Tf ToTf() => this;

        /// <summary>Regelungsnormalform (steuerbar). Nur für proper Übertragungsfunktionen.</summary>
        public override Ss ToSs()
        {
            int n = Den.Length - 1;
            if (Num.Length - 1 > n) throw new InvalidOperationException("Tf → Ss: Zählergrad größer als Nennergrad (nicht proper)");
            double a0 = Den[0];
            var den = Den.Select(v => v / a0).ToArray();
            var num = new double[n + 1];
            for (int i = 0; i < Num.Length; i++) num[n + 1 - Num.Length + i] = Num[i] / a0;
            double d = num[0];
            var A = new Matrix(n, n); var B = new Matrix(n, 1); var C = new Matrix(1, n);
            for (int j = 0; j < n; j++) A[0, j] = -den[j + 1];
            for (int i = 1; i < n; i++) A[i, i - 1] = 1;
            if (n > 0) B[0, 0] = 1;
            for (int j = 0; j < n; j++) C[0, j] = num[j + 1] - d * den[j + 1];
            return new Ss(A, B, C, Matrix.Zeros(1, 1) + d, Ts) { Name = Name, InputDelay = InputDelay, InputName = InputName, OutputName = OutputName };
        }

        private static double CommonTs(Tf a, Tf b)
        {
            if (a.Ts == b.Ts) return a.Ts;
            if (a.IsStatic) return b.Ts;
            if (b.IsStatic) return a.Ts;
            throw new InvalidOperationException($"Systeme mit verschiedenen Abtastzeiten ({a.Ts} und {b.Ts}) lassen sich nicht verknüpfen");
        }

        internal bool IsStatic => Num.Length == 1 && Den.Length == 1;

        public static implicit operator Tf(double k) => new(new[] { k }, new[] { 1.0 });
        public static implicit operator Tf(Ss s) => s.ToTf();

        private static Tf Delayed(Tf t, double delay) { t.InputDelay = delay; return t; }
        private static bool IsZero(Tf t) => t.Num.All(v => v == 0);
        /// <summary>Totzeit der Summe: gleich, oder einer der Summanden ist null.</summary>
        private static double SumDelay(Tf a, Tf b)
        {
            if (a.InputDelay == b.InputDelay || IsZero(b)) return a.InputDelay;
            if (IsZero(a)) return b.InputDelay;
            throw new InvalidOperationException($"Summe von Systemen mit verschiedenen Totzeiten ({Script.Num(a.InputDelay)} s und {Script.Num(b.InputDelay)} s) " +
                "ist keine Übertragungsfunktion mit einer Totzeit. Die Totzeit mit Pade(sys, n) nähern oder im Modell mit dem Block Totzeit rechnen");
        }

        public static Tf operator +(Tf a, Tf b) => Delayed(new(Poly.Add(Poly.Mul(a.Num, b.Den), Poly.Mul(b.Num, a.Den)), Poly.Mul(a.Den, b.Den), CommonTs(a, b)), SumDelay(a, b));
        public static Tf operator -(Tf a, Tf b) => a + (-b);
        public static Tf operator -(Tf a) => Delayed(new(Poly.Scale(a.Num, -1), a.Den, a.Ts), a.InputDelay);
        public static Tf operator *(Tf a, Tf b) => Delayed(new(Poly.Mul(a.Num, b.Num), Poly.Mul(a.Den, b.Den), CommonTs(a, b)), a.InputDelay + b.InputDelay);
        public static Tf operator /(Tf a, Tf b)
        {
            if (b.Num.All(v => v == 0)) throw new DivideByZeroException("Division durch die Null-Übertragungsfunktion");
            if (b.InputDelay > a.InputDelay) throw new InvalidOperationException("Division durch ein System mit Totzeit: Das Ergebnis würde vorauseilen (negative Totzeit)");
            return Delayed(new(Poly.Mul(a.Num, b.Den), Poly.Mul(a.Den, b.Num), CommonTs(a, b)), a.InputDelay - b.InputDelay);
        }
        public Tf Pow(int n)
        {
            if (n < 0) return (1.0 / (Tf)this).Pow(-n);
            Tf r = new(new[] { 1.0 }, new[] { 1.0 }, Ts);
            for (int i = 0; i < n; i++) r *= this;
            return r;
        }

        /// <summary>Kürzt gemeinsame Pol-/Nullstellen (Toleranz relativ).</summary>
        public Tf Minreal(double tol = 1e-6)
        {
            var z = Poly.Roots(Num).ToList(); var p = Poly.Roots(Den).ToList();
            if (Num.All(v => v == 0)) return new Tf(new[] { 0.0 }, new[] { 1.0 }, Ts) { Name = Name };
            for (int i = z.Count - 1; i >= 0; i--)
            {
                int j = p.FindIndex(q => Complex.Abs(q - z[i]) <= tol * Math.Max(1, Complex.Abs(q)));
                if (j >= 0) { p.RemoveAt(j); z.RemoveAt(i); }
            }
            double k = Num[0] / Den[0];
            return new Tf(Poly.Scale(Poly.FromRoots(z), k), Poly.FromRoots(p), Ts) { Name = Name, InputDelay = InputDelay };
        }

        public override string ToString()
        {
            string n = Script.PolyString(Num, Var), d = Script.PolyString(Den, Var);
            if (Den.Length == 1 && Den[0] == 1) return n + (IsDiscrete ? $"\n(Ts = {Script.Num(Ts)})" : "") + DelayText;
            int w = Math.Max(n.Length, d.Length);
            string Center(string t) => new string(' ', (w - t.Length) / 2) + t;
            return $"  {Center(n)}\n  {new string('-', w)}\n  {Center(d)}" + (IsDiscrete ? $"\n\n  Ts = {Script.Num(Ts)}" : "") + DelayText;
        }
    }

    /// <summary>
    /// Zustandsraummodell x' = A x + B u, y = C x + D u (diskret: x[k+1] = …). Mehrere Ein- und Ausgänge (B n×m, C p×n,
    /// D p×m) für Beobachter, Kalman-Filter und LQG; Übertragungsfunktion, Frequenzgang und Zeitantworten brauchen einen
    /// Eingang und einen Ausgang: sys[i, j] wählt den Kanal von Eingang j zu Ausgang i.
    /// </summary>
    public sealed class Ss : Lti
    {
        public Matrix A { get; } public Matrix B { get; } public Matrix C { get; } public Matrix D { get; }

        public Ss(Matrix a, Matrix b, Matrix c, Matrix d, double ts = 0)
        {
            int n = a.Rows;
            if (!a.IsSquare) throw new ArgumentException("Ss: A muss quadratisch sein");
            if (b.Rows != n || c.Cols != n) throw new ArgumentException($"Ss: Größen passen nicht (A {a.Rows}×{a.Cols}, B {b.Rows}×{b.Cols}, C {c.Rows}×{c.Cols})");
            if (b.Cols < 1 || c.Rows < 1) throw new ArgumentException("Ss: mindestens ein Eingang (Spalte von B) und ein Ausgang (Zeile von C)");
            // D = 0 als Zahl steht für die Nullmatrix passender Größe
            if (d.Length == 1 && d[0, 0] == 0 && (c.Rows > 1 || b.Cols > 1)) d = Matrix.Zeros(c.Rows, b.Cols);
            if (d.Rows != c.Rows || d.Cols != b.Cols) throw new ArgumentException($"Ss: D muss {c.Rows}×{b.Cols} sein (Ausgänge × Eingänge), nicht {d.Rows}×{d.Cols}");
            if (ts < 0) throw new ArgumentException("Ss: Abtastzeit muss ≥ 0 sein");
            A = a; B = b; C = c; D = d; Ts = ts;
        }

        private static string Names(string[] n) => n.Length > 0 ? $" ({string.Join(", ", n)})" : "";
        public int Order => A.Rows;
        /// <summary>Zahl der Eingänge und Ausgänge.</summary>
        public int Nu => B.Cols;
        public int Ny => C.Rows;
        public bool IsSiso => Nu == 1 && Ny == 1;
        public override Ss ToSs() => this;

        /// <summary>Kanal von Eingang input zu Ausgang output (ab 0), wie sys(output, input) in MATLAB.</summary>
        public Ss this[int output, int input]
        {
            get
            {
                if (output < 0 || output >= Ny || input < 0 || input >= Nu)
                    throw new ArgumentOutOfRangeException(null, $"Ss: Kanal [{output}, {input}] gibt es nicht ({Ny} Ausgänge, {Nu} Eingänge, ab 0 gezählt)");
                return new Ss(A, B.Sub(0, input, Order, 1), C.Sub(output, 0, 1, Order), D.Sub(output, input, 1, 1), Ts)
                    { Name = Name, InputDelay = InputDelay };
            }
        }

        /// <summary>Wirft bei mehreren Ein- oder Ausgängen eine verständliche Meldung.</summary>
        internal Ss Siso(string who)
        {
            if (!IsSiso) throw new InvalidOperationException($"{who}: Das Zustandsmodell hat {Nu} Eingänge und {Ny} Ausgänge. sys[i, j] wählt den Kanal von Eingang j zu Ausgang i");
            return this;
        }

        /// <summary>G = D + C (sI − A)⁻¹ B über det(sI − A + BC) = det(sI − A)(1 + C (sI − A)⁻¹ B).</summary>
        public override Tf ToTf()
        {
            Siso("Tf");
            if (Order == 0) return new Tf(new[] { D[0, 0] }, new[] { 1.0 }, Ts) { Name = Name, InputDelay = InputDelay };
            var pa = Poly.Char(A);
            var pbc = Poly.Char(A - B * C);
            var num = Poly.Add(Poly.Add(pbc, Poly.Scale(pa, -1)), Poly.Scale(pa, D[0, 0]));
            // numerisches Rauschen in führenden Koeffizienten entfernen
            double scale = num.Select(Math.Abs).DefaultIfEmpty(0).Max();
            num = Poly.Trim(num.Select(v => Math.Abs(v) < 1e-12 * Math.Max(scale, 1) ? 0 : v).ToArray());
            return new Tf(num, pa, Ts) { Name = Name, InputDelay = InputDelay };
        }

        public override string ToString() =>
            (IsSiso ? "" : $"{Nu} Eingänge{Names(InputName)}, {Ny} Ausgänge{Names(OutputName)}\n\n") +
            $"A =\n{A}\n\nB =\n{B}\n\nC =\n{C}\n\nD =\n{D}" + (IsDiscrete ? $"\n\nTs = {Script.Num(Ts)}" : "") + DelayText;
    }

    /// <summary>Kennwerte der Sprungantwort (wie stepinfo).</summary>
    public sealed record StepInfoResult(double RiseTime, double SettlingTime, double SettlingMin, double SettlingMax,
        double Overshoot, double Undershoot, double Peak, double PeakTime)
    {
        public override string ToString() => string.Join("\n", new[]
        {
            $"  RiseTime:     {Script.Num(RiseTime)}",
            $"  SettlingTime: {Script.Num(SettlingTime)}",
            $"  SettlingMin:  {Script.Num(SettlingMin)}",
            $"  SettlingMax:  {Script.Num(SettlingMax)}",
            $"  Overshoot:    {Script.Num(Overshoot)}",
            $"  Undershoot:   {Script.Num(Undershoot)}",
            $"  Peak:         {Script.Num(Peak)}",
            $"  PeakTime:     {Script.Num(PeakTime)}",
        });
    }

    /// <summary>Stabilitätsreserven (wie margin): Gm absolut, Pm in Grad, Frequenzen in rad/s.</summary>
    public sealed record MarginResult(double Gm, double Pm, double Wcg, double Wcp)
    {
        public double GmDb => 20 * Math.Log10(Gm);
        public override string ToString() =>
            $"  Gm = {Script.Num(Gm)} ({Script.Num(GmDb)} dB) bei Wcg = {Script.Num(Wcg)} rad/s\n  Pm = {Script.Num(Pm)}° bei Wcp = {Script.Num(Wcp)} rad/s";
    }

    /// <summary>
    /// Wendetangente an eine Sprungantwort: Ersatztotzeit TE (vom Sprung bis zum Schnitt mit dem Anfangswert), Ausgleichszeit TB
    /// (Anstieg vom Anfangs- bis zum Endwert), Wendepunkt (Tw, Yw) und Steigung dort.
    /// </summary>
    public sealed record TangentResult(double TE, double TB, double Tw, double Yw, double Slope)
    {
        /// <summary>Schwierigkeitsgrad TE/TB der Strecke.</summary>
        public double Ratio => TE / TB;
        public override string ToString() =>
            $"  T_E: {Script.Num(TE)}\n  T_B: {Script.Num(TB)}\n  T_E/T_B: {Script.Num(Ratio)}\n  Wendepunkt: t = {Script.Num(Tw)}, y = {Script.Num(Yw)}";
    }

    public sealed record Response(double[] T, double[] Y);
    public sealed record FreqResponse(double[] W, double[] Mag, double[] PhaseDeg, Complex[] H)
    {
        /// <summary>Betrag in dB.</summary>
        public double[] MagDb => Mag.Select(m => 20 * Math.Log10(m)).ToArray();
    }
    public sealed record DampInfo(Complex Pole, double Wn, double Zeta, double TimeConstant);

    public static partial class Script
    {
        // ---- Systeme erzeugen ----
        public static Tf Tf(double[] num, double[] den, double ts = 0) => new(num, den, ts);
        /// <summary>Tf("s") bzw. Tf("z", Ts): Variable für Ausdrücke wie 1/(s*s + 2*s + 1).</summary>
        public static Tf Tf(string variable, double ts = 0)
        {
            if (variable == "s" && ts == 0) return new Tf(new[] { 1.0, 0 }, new[] { 1.0 });
            if (variable == "z" && ts > 0) return new Tf(new[] { 1.0, 0 }, new[] { 1.0 }, ts);
            if (variable == "z") throw new ArgumentException("Tf(\"z\", Ts): Abtastzeit angeben");
            throw new ArgumentException($"Tf: Variable \"{variable}\" unbekannt (\"s\" oder \"z\")");
        }
        public static Tf Tf(Lti sys) => sys.ToTf();

        /// <summary>Nullstellen, Pole, Verstärkung: k·∏(s − z)/∏(s − p).</summary>
        public static Tf Zpk(double[] zeros, double[] poles, double k, double ts = 0) =>
            Zpk(zeros.Select(v => new Complex(v, 0)), poles.Select(v => new Complex(v, 0)), k, ts);
        public static Tf Zpk(IEnumerable<Complex> zeros, IEnumerable<Complex> poles, double k, double ts = 0) =>
            new(Poly.Scale(Poly.FromRoots(zeros), k), Poly.FromRoots(poles), ts);

        public static Ss Ss(Matrix a, Matrix b, Matrix c, Matrix d, double ts = 0) => new(a, b, c, d, ts);
        public static Ss Ss(Lti sys) => sys.ToSs();

        // ---- Verschalten ----
        public static Tf Series(Lti a, Lti b) => a.ToTf() * b.ToTf();
        public static Tf Parallel(Lti a, Lti b) => a.ToTf() + b.ToTf();
        /// <summary>Rückführung: G / (1 + G·H) bei sign = −1 (Gegenkopplung, Standard).</summary>
        public static Tf Feedback(Lti g, Lti h, int sign = -1)
        {
            Tf G = g.ToTf(), H = h.ToTf();
            if (G.InputDelay > 0 || H.InputDelay > 0)
                throw new InvalidOperationException("Feedback: Ein Regelkreis mit Totzeit ist keine Übertragungsfunktion mehr. Die Totzeit mit Pade(sys, n) " +
                    "nähern, für den Frequenzgang den offenen Kreis nehmen (Margin, Nyquist) oder den Kreis im Modell mit dem Block Totzeit simulieren");
            var ts = G.Ts > 0 ? G.Ts : H.Ts;
            return new Tf(Poly.Mul(G.Num, H.Den), Poly.Add(Poly.Mul(G.Den, H.Den), Poly.Scale(Poly.Mul(G.Num, H.Num), -sign)), ts);
        }
        public static Tf Feedback(Lti g, double h = 1, int sign = -1) => Feedback(g, (Tf)h, sign);

        // ---- Totzeit ----
        /// <summary>Totzeitglied wie in MATLAB: Exp(-2 * s) mit s = Tf("s") ist e^(−2s), also eine Totzeit von 2 s.</summary>
        public static Tf Exp(Tf x)
        {
            if (x.Num.All(v => v == 0) && !x.IsDiscrete) return 1; // e^0
            var g = x.Minreal();
            bool ok = !g.IsDiscrete && g.InputDelay == 0 && g.Den.Length == 1 && g.Num.Length == 2 && g.Num[1] == 0 && g.Num[0] / g.Den[0] <= 0;
            if (!ok) throw new ArgumentException("Exp(Tf): nur e^(−T·s) für eine Totzeit T ≥ 0, z. B. Exp(-2 * s)");
            return new Tf(new[] { 1.0 }, new[] { 1.0 }) { InputDelay = -g.Num[0] / g.Den[0] };
        }

        /// <summary>Padé-Näherung der Totzeit n-ter Ordnung (wie pade): das System ohne Totzeit mal einer Übertragungsfunktion.</summary>
        public static Tf Pade(Lti sys, int n = 3)
        {
            if (n < 1 || n > 20) throw new ArgumentException("Pade: Ordnung 1 bis 20");
            var g = sys.ToTf();
            var plain = new Tf(g.Num, g.Den, g.Ts) { Name = sys.Name };
            if (!(g.InputDelay > 0)) return plain;
            double T = g.InputDelay;
            // c_k = (2n − k)! n! / ((2n)! k! (n − k)!), Polynome in s absteigend
            double C(int k)
            {
                double c = 1;
                for (int i = 0; i < k; i++) c *= (double)(n - i) / ((2 * n - i) * (i + 1));
                return c;
            }
            var num = new double[n + 1]; var den = new double[n + 1];
            for (int k = 0; k <= n; k++) { double c = C(k) * Math.Pow(T, k); den[n - k] = c; num[n - k] = (k % 2 == 0 ? 1 : -1) * c; }
            var r = plain * new Tf(num, den);
            r.Name = sys.Name;
            return r;
        }

        // ---- Regler ----
        /// <summary>
        /// PID-Regler in Normalform (wie pidstd): Kp·(1 + 1/(Ti·s) + Td·s/(Td/N·s + 1)). Ti unendlich: kein I-Anteil, Td = 0: kein
        /// D-Anteil, N unendlich: idealer D-Anteil (nicht proper, nur für den Frequenzgang).
        /// </summary>
        public static Tf Pidstd(double kp, double ti = double.PositiveInfinity, double td = 0, double n = double.PositiveInfinity)
        {
            if (!(ti > 0)) throw new ArgumentException("Pidstd: Ti muss > 0 sein (unendlich: kein I-Anteil)");
            if (!(td >= 0)) throw new ArgumentException("Pidstd: Td muss ≥ 0 sein");
            if (!(n > 0)) throw new ArgumentException("Pidstd: N muss > 0 sein");
            Tf c = 1;
            if (double.IsFinite(ti)) c += new Tf(new[] { 1.0 }, new[] { ti, 0 });
            if (td > 0) c += new Tf(new[] { td, 0 }, double.IsFinite(n) ? new[] { td / n, 1 } : new[] { 1.0 });
            return kp * c;
        }

        // ---- Kennwerte der Sprungantwort ----
        /// <summary>
        /// Wendetangente der Sprungantwort (Sprung bei t[0]): T_E, T_B und Wendepunkt. yFinal: Endwert (NaN: letzter Wert).
        /// window &gt; 0 (in s): für verrauschte Messungen die Steigung als Ausgleichsgerade über so ein Fenster (gleitend, größte
        /// Steigung gewinnt), Wendepunkt auf der Ausgleichsgeraden, Anfangswert gemittelt über das erste Zehntel der Fensterbreite,
        /// Endwert (ohne yFinal) über die letzte Fensterbreite. Dasselbe Verfahren wie das Werkzeug „Tangente“ in den Diagrammen.
        /// </summary>
        public static TangentResult InflectionTangent(double[] y, double[] t, double yFinal = double.NaN, double window = 0)
        {
            if (y.Length != t.Length || y.Length < 3) throw new ArgumentException("InflectionTangent: y und t gleich lang, mindestens drei Werte");
            if (window > 0) return SmoothTangent(y, t, yFinal, window);
            if (double.IsNaN(yFinal)) yFinal = y[^1];
            double y0 = y[0], dir = Math.Sign(yFinal - y0);
            if (dir == 0) throw new ArgumentException("InflectionTangent: Anfangs- und Endwert sind gleich");
            int best = -1; double slope = 0;
            for (int i = 1; i + 1 < t.Length; i++)
            {
                double m = (y[i + 1] - y[i - 1]) / (t[i + 1] - t[i - 1]);
                if (m * dir > slope * dir) { slope = m; best = i; }
            }
            if (best < 0) throw new ArgumentException("InflectionTangent: Die Antwort steigt nirgends zum Endwert hin");
            return new TangentResult(t[best] - (y[best] - y0) / slope - t[0], (yFinal - y0) / slope, t[best], y[best], slope);
        }

        /// <summary>Wendetangente mit gleitender Ausgleichsgeraden der Breite window (s), siehe InflectionTangent.</summary>
        private static TangentResult SmoothTangent(double[] y, double[] t, double yFinal, double window)
        {
            int n = t.Length;
            double Mean(Func<double, bool> inside) { double s = 0; int k = 0; for (int i = 0; i < n; i++) if (inside(t[i])) { s += y[i]; k++; } return k > 0 ? s / k : double.NaN; }
            double y0 = Mean(x => x <= t[0] + window / 10); // kurz: die Antwort beginnt bei t[0] schon zu laufen
            if (double.IsNaN(yFinal)) yFinal = Mean(x => x >= t[^1] - window);
            double dir = Math.Sign(yFinal - y0);
            if (dir == 0) throw new ArgumentException("InflectionTangent: Anfangs- und Endwert sind gleich");
            // Summen ab Index 0, x relativ zu t[0]: Ausgleichsgerade je Fenster in O(1)
            var S = new double[n + 1]; var Sx = new double[n + 1]; var Sy = new double[n + 1]; var Sxx = new double[n + 1]; var Sxy = new double[n + 1];
            for (int i = 0; i < n; i++)
            {
                double x = t[i] - t[0];
                S[i + 1] = S[i] + 1; Sx[i + 1] = Sx[i] + x; Sy[i + 1] = Sy[i] + y[i]; Sxx[i + 1] = Sxx[i] + x * x; Sxy[i + 1] = Sxy[i] + x * y[i];
            }
            double bestSlope = double.NegativeInfinity, tw = double.NaN, yw = double.NaN;
            int lo = 0, hi = 0;
            for (int i = 0; i < n; i++)
            {
                double a = t[i] - window / 2, b = t[i] + window / 2;
                while (lo < n && t[lo] < a) lo++;
                if (hi < lo) hi = lo;
                while (hi < n && t[hi] <= b) hi++;
                double k = S[hi] - S[lo];
                if (k < 3) continue;
                double sx = Sx[hi] - Sx[lo], sy = Sy[hi] - Sy[lo], sxx = Sxx[hi] - Sxx[lo], sxy = Sxy[hi] - Sxy[lo], den = k * sxx - sx * sx;
                if (!(den > 0)) continue;
                double m = (k * sxy - sx * sy) / den;
                if (m * dir > bestSlope) { bestSlope = m * dir; tw = t[i]; yw = sy / k + m * (t[i] - t[0] - sx / k); }
            }
            if (!(bestSlope > 0)) throw new ArgumentException("InflectionTangent: Die Antwort steigt nirgends zum Endwert hin");
            double slope = bestSlope * dir;
            return new TangentResult(tw - (yw - y0) / slope - t[0], (yFinal - y0) / slope, tw, yw, slope);
        }

        /// <summary>Wendetangente an die Sprungantwort des Systems (feines Zeitraster).</summary>
        public static TangentResult InflectionTangent(Lti sys)
        {
            var t = sys.IsDiscrete ? DefaultTime(sys, 0) : Linspace(0, DefaultTime(sys, 0)[^1], 20001);
            return InflectionTangent(StepResponse(sys, t).Y, t, DcGain(sys));
        }
        public static Tf Minreal(Lti sys, double tol = 1e-6) => sys.ToTf().Minreal(tol);

        // ---- Eigenschaften ----
        public static Complex[] Pole(Lti sys) => sys is Ss s ? s.A.Eig() : Poly.Roots(sys.ToTf().Den);
        public static Complex[] Zero(Lti sys) { var n = sys.ToTf().Num; return n.Length <= 1 ? Array.Empty<Complex>() : Poly.Roots(n); }
        public static double DcGain(Lti sys)
        {
            var g = sys.ToTf();
            double x = g.IsDiscrete ? 1 : 0;
            double d = Poly.Eval(g.Den, x), n = Poly.Eval(g.Num, x);
            return d == 0 ? (n == 0 ? double.NaN : double.PositiveInfinity * Math.Sign(n)) : n / d;
        }
        public static bool IsStable(Lti sys) => Pole(sys).All(p => sys.IsDiscrete ? Complex.Abs(p) < 1 : p.Real < 0);

        /// <summary>Eigenfrequenz, Dämpfung und Zeitkonstante jedes Pols (wie damp).</summary>
        public static DampInfo[] Damp(Lti sys) => Pole(sys).Select(p =>
        {
            var s = sys.IsDiscrete ? Complex.Log(p) / sys.Ts : p;
            double wn = Complex.Abs(s);
            double zeta = wn == 0 ? -1 : -s.Real / wn;
            return new DampInfo(p, wn, zeta, s.Real == 0 ? double.PositiveInfinity : -1 / s.Real);
        }).OrderBy(d => d.Wn).ToArray();

        public static Matrix Ctrb(Matrix a, Matrix b)
        {
            int n = a.Rows; var m = new Matrix(n, n * b.Cols); var ak = b;
            for (int k = 0; k < n; k++) { m.SetSub(0, k * b.Cols, ak); ak = a * ak; }
            return m;
        }
        public static Matrix Obsv(Matrix a, Matrix c) => Ctrb(a.T, c.T).T;

        /// <summary>Zustandsrückführung u = −K x mit Polen p (Ackermann, ein Eingang).</summary>
        public static Matrix Acker(Matrix a, Matrix b, double[] poles) => Acker(a, b, poles.Select(p => new Complex(p, 0)));
        public static Matrix Acker(Matrix a, Matrix b, IEnumerable<Complex> poles)
        {
            int n = a.Rows;
            var p = Poly.FromRoots(poles);
            if (p.Length != n + 1) throw new ArgumentException($"Acker: {n} Pole nötig, {p.Length - 1} angegeben");
            var phi = Matrix.Zeros(n, n);
            for (int i = 0; i <= n; i++) phi += p[i] * a.Pow(n - i);
            var e = Matrix.Zeros(1, n); e[0, n - 1] = 1;
            return e * Ctrb(a, b).Solve(phi);
        }

        // ---- Diskretisieren ----
        /// <summary>
        /// Zeitdiskretes Modell mit Abtastzeit ts: "zoh" (Halteglied, Standard), "foh" (Rampen-Halteglied), "tustin",
        /// "prewarp" (Tustin, bei der Frequenz prewarp in rad/s exakt) oder "matched" (Pole und Nullstellen nach z = e^(sT)).
        /// </summary>
        public static Lti C2d(Lti sys, double ts, string method = "zoh", double prewarp = 0)
        {
            if (sys.IsDiscrete) throw new ArgumentException("C2d: System ist schon zeitdiskret");
            if (ts <= 0) throw new ArgumentException("C2d: Abtastzeit muss > 0 sein");
            int delaySteps = 0;
            if (sys.InputDelay > 0)
            {
                delaySteps = (int)Math.Round(sys.InputDelay / ts);
                if (Math.Abs(delaySteps * ts - sys.InputDelay) > 1e-9 * Math.Max(1, sys.InputDelay))
                    throw new ArgumentException($"C2d: Die Totzeit {Script.Num(sys.InputDelay)} s ist kein Vielfaches der Abtastzeit {Script.Num(ts)} s");
                var plain = sys is Ss ss ? new Ss(ss.A, ss.B, ss.C, ss.D) { Name = sys.Name } : (Lti)new Tf(sys.ToTf().Num, sys.ToTf().Den) { Name = sys.Name };
                var d = C2d(plain, ts, method, prewarp).ToTf();
                var z = new Tf(new[] { 1.0 }, new[] { 1.0, 0 }, ts).Pow(delaySteps);
                Lti delayed = d * z;
                delayed = sys is Ss ? delayed.ToSs() : delayed;
                delayed.Name = sys.Name;
                return delayed;
            }
            Lti result;
            switch (method.ToLowerInvariant())
            {
                case "zoh":
                {
                    var s = sys.ToSs();
                    var (ad, bd) = Discretize(s.A, s.B, ts);
                    var d = new Ss(ad, bd, s.C, s.D, ts);
                    result = sys is Ss ? (Lti)d : d.ToTf(); // (Lti): sonst wäre der Typ Tf (Ss wandelt sich implizit in Tf)
                    break;
                }
                case "foh":
                {
                    var d = C2dFoh(sys.ToSs(), ts);
                    result = sys is Ss ? (Lti)d : d.ToTf();
                    break;
                }
                case "matched":
                {
                    var d = C2dMatched(sys.ToTf(), ts);
                    result = sys is Ss ? (Lti)d.ToSs() : d;
                    break;
                }
                case "tustin":
                case "prewarp":
                {
                    // s = k·(z−1)/(z+1) mit k = 2/T (Tustin) oder ω/tan(ω·T/2): dann stimmt der Frequenzgang bei ω genau
                    bool warp = method.Equals("prewarp", StringComparison.OrdinalIgnoreCase);
                    if (warp && !(prewarp > 0 && prewarp * ts < Math.PI)) throw new ArgumentException($"C2d: \"prewarp\" braucht eine Frequenz zwischen 0 und π/T = {Script.Num(Math.PI / ts)} rad/s, z. B. C2d(G, {Script.Num(ts)}, \"prewarp\", 10)");
                    double kw = warp ? prewarp / Math.Tan(prewarp * ts / 2) : 2 / ts;
                    var g = sys.ToTf();
                    int n = Math.Max(g.Num.Length, g.Den.Length) - 1;
                    double[] Map(double[] p)
                    {
                        // Σ c_k s^k mit s = (2/Ts)(z−1)/(z+1), mit (z+1)^n durchmultipliziert
                        var r = new double[] { 0 };
                        int deg = p.Length - 1;
                        for (int i = 0; i < p.Length; i++)
                        {
                            int k = deg - i;
                            var term = new[] { p[i] * Math.Pow(kw, k) };
                            for (int j = 0; j < k; j++) term = Poly.Mul(term, new[] { 1.0, -1 });
                            for (int j = 0; j < n - k; j++) term = Poly.Mul(term, new[] { 1.0, 1 });
                            r = Poly.Add(r, term);
                        }
                        return r;
                    }
                    var num = Map(g.Num); var den = Map(g.Den);
                    double a0 = den[0];
                    var t = new Tf(Poly.Scale(num, 1 / a0), Poly.Scale(den, 1 / a0), ts);
                    result = sys is Ss ? (Lti)t.ToSs() : t;
                    break;
                }
                default: throw new ArgumentException($"C2d: Verfahren \"{method}\" unbekannt (\"zoh\", \"foh\", \"tustin\", \"prewarp\" oder \"matched\")");
            }
            result.Name = sys.Name;
            return result;
        }

        /// <summary>Exakte Diskretisierung mit Halteglied: e^(A·dt) und ∫e^(Aτ)dτ·B.</summary>
        internal static (Matrix ad, Matrix bd) Discretize(Matrix a, Matrix b, double dt)
        {
            int n = a.Rows, m = b.Cols;
            var big = Matrix.Zeros(n + m, n + m);
            big.SetSub(0, 0, a * dt); big.SetSub(0, n, b * dt);
            var e = big.Expm();
            return (e.Sub(0, 0, n, n), e.Sub(0, n, n, m));
        }

        // ---- Zeitantworten ----
        private static double[] DefaultTime(Lti sys, double tFinal)
        {
            var p = Pole(sys);
            if (sys.IsDiscrete)
            {
                if (!(tFinal > 0))
                {
                    var s = p.Where(z => Complex.Abs(z) > 1e-12).Select(z => Complex.Log(z) / sys.Ts).ToArray();
                    tFinal = EstimateHorizon(s);
                }
                int k = Math.Max(1, (int)Math.Ceiling(tFinal / sys.Ts - 1e-9));
                return Enumerable.Range(0, k + 1).Select(i => i * sys.Ts).ToArray();
            }
            if (!(tFinal > 0)) tFinal = EstimateHorizon(p) + sys.InputDelay;
            double wmax = p.Select(z => Complex.Abs(z)).DefaultIfEmpty(1).Max();
            int nPts = (int)Math.Clamp(Math.Ceiling(tFinal * Math.Max(wmax, 1e-3) * 4), 500, 5000);
            return Enumerable.Range(0, nPts + 1).Select(i => tFinal * i / nPts).ToArray();
        }

        private static double EstimateHorizon(Complex[] poles)
        {
            var stable = poles.Where(z => z.Real < -1e-9).ToArray();
            var unstable = poles.Where(z => z.Real > 1e-9).ToArray();
            double t;
            if (unstable.Length > 0) t = 5 / unstable.Max(z => z.Real);
            else if (stable.Length > 0)
            {
                t = 7 / stable.Min(z => -z.Real);
                // ungedämpfte/integrierende Anteile: einige Perioden zeigen
                var marginal = poles.Where(z => Math.Abs(z.Real) <= 1e-9 && Math.Abs(z.Imaginary) > 1e-9).ToArray();
                if (marginal.Length > 0) t = Math.Max(t, 20 * Math.PI / marginal.Min(z => Math.Abs(z.Imaginary)));
            }
            else
            {
                var osc = poles.Where(z => Math.Abs(z.Imaginary) > 1e-9).ToArray();
                t = osc.Length > 0 ? 20 * Math.PI / osc.Min(z => Math.Abs(z.Imaginary)) : 10;
            }
            // auf eine runde Zahl
            double mag = Math.Pow(10, Math.Floor(Math.Log10(t)));
            double f = t / mag;
            return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag;
        }

        /// <summary>Simuliert y für den Eingang u(t) (Halteglied zwischen den Abtastwerten, gleichmäßiges t).</summary>
        /// <summary>foh: Eingang zwischen den Zeitpunkten linear (sonst gehalten)</summary>
        private static double[] Run(Ss s, double[] t, double[] u, Matrix x0 = null, bool foh = false)
        {
            s.Siso("Lsim/Step");
            int n = s.Order;
            var y = new double[t.Length];
            var x = x0 ?? Matrix.Zeros(n, 1);
            Matrix ad, bd, g2 = null;
            double dt0 = t.Length > 1 ? t[1] - t[0] : 1;
            if (s.IsDiscrete) { ad = s.A; bd = s.B; }
            else if (foh && n > 0)
            {
                // e^(F·dt) mit F = [A B 0; 0 0 I; 0 0 0] liefert Φ, Γ1 und Γ2 = ∫e^(Aσ)(dt − σ)dσ·B
                var big = Matrix.Zeros(n + 2, n + 2);
                big.SetSub(0, 0, s.A * dt0); big.SetSub(0, n, s.B * dt0); big[n, n + 1] = dt0;
                var e = big.Expm();
                (ad, bd, g2) = (e.Sub(0, 0, n, n), e.Sub(0, n, n, 1), e.Sub(0, n + 1, n, 1) / dt0);
            }
            else
            {
                double dt = t.Length > 1 ? t[1] - t[0] : 1;
                for (int i = 2; i < t.Length; i++)
                    if (Math.Abs(t[i] - t[i - 1] - dt) > 1e-6 * Math.Max(dt, 1e-12)) throw new ArgumentException("Lsim: Zeitvektor muss gleichmäßig sein");
                (ad, bd) = Discretize(s.A, s.B, dt);
            }
            double d = s.D[0, 0];
            for (int k = 0; k < t.Length; k++)
            {
                y[k] = (n > 0 ? (s.C * x)[0, 0] : 0) + d * u[k];
                if (n > 0) x = ad * x + bd * u[k];
                if (g2 != null && k + 1 < t.Length) x += g2 * (u[k + 1] - u[k]);
            }
            return y;
        }

        /// <summary>Antwort y(t) eines Systems mit Totzeit: die Antwort ohne Totzeit, um InputDelay verschoben (vorher 0).</summary>
        private static double[] Shift(double[] t, double[] y, double delay)
        {
            if (!(delay > 0)) return y;
            var r = new double[t.Length];
            int j = 0;
            for (int k = 0; k < t.Length; k++)
            {
                double at = t[k] - delay;
                if (at < t[0]) continue;
                while (j + 1 < t.Length - 1 && t[j + 1] < at) j++;
                int i = Math.Min(j + 1, t.Length - 1);
                r[k] = t[i] == t[j] ? y[j] : y[j] + (y[i] - y[j]) * (at - t[j]) / (t[i] - t[j]);
            }
            return r;
        }

        public static Response StepResponse(Lti sys, double tFinal = 0)
        {
            var t = DefaultTime(sys, tFinal);
            return StepResponse(sys, t);
        }

        public static Response StepResponse(Lti sys, double[] t) =>
            new(t, Shift(t, Run(sys.ToSs(), t, Enumerable.Repeat(1.0, t.Length).ToArray()), sys.InputDelay));

        /// <summary>Impulsantwort (diskret: Rechteckpuls der Fläche 1, wie MATLAB).</summary>
        public static Response ImpulseResponse(Lti sys, double tFinal = 0)
        {
            var t = DefaultTime(sys, tFinal);
            var s = sys.ToSs();
            if (s.IsDiscrete)
            {
                var u = new double[t.Length]; u[0] = 1 / s.Ts;
                return new Response(t, Run(s, t, u));
            }
            if (s.D[0, 0] != 0) throw new InvalidOperationException("Impulse: System hat Durchgriff (D ≠ 0), die Antwort enthält einen Dirac-Stoß");
            return new Response(t, Shift(t, Run(s, t, new double[t.Length], s.B), sys.InputDelay));
        }

        /// <summary>
        /// Antwort auf den Eingang u. method wie MATLAB: "zoh" hält u je Schritt, "foh" verbindet linear; "auto" nimmt foh,
        /// außer u springt (ein Schritt ändert u um mehr als ein Viertel seines Wertebereichs).
        /// </summary>
        public static Response LsimResponse(Lti sys, double[] u, double[] t, string method = "auto")
        {
            if (u.Length != t.Length) throw new ArgumentException($"Lsim: u hat {u.Length}, t hat {t.Length} Werte");
            double range = u.Length == 0 ? 0 : u.Max() - u.Min();
            bool foh = method switch
            {
                "zoh" => false,
                "foh" => true,
                "auto" => u.Length < 2 || Enumerable.Range(1, u.Length - 1).All(k => Math.Abs(u[k] - u[k - 1]) <= 0.25 * range),
                _ => throw new ArgumentException($"Lsim: Verfahren \"{method}\" gibt es nicht (\"zoh\", \"foh\", \"auto\")"),
            };
            return new Response(t, Shift(t, Run(sys.ToSs(), t, u, foh: foh), sys.InputDelay));
        }

        /// <summary>Anstiegszeit (10–90 %), Einschwingzeit (2 %), Überschwingen in % usw.</summary>
        public static StepInfoResult StepInfo(Lti sys, double settlingThreshold = 0.02)
        {
            // feines Zeitraster, damit Kennwerte genau werden
            var coarse = DefaultTime(sys, 0);
            double tEnd = coarse[^1];
            if (sys.IsDiscrete) return StepInfo(StepResponse(sys, coarse).Y, coarse, DcGain(sys), settlingThreshold, discrete: true);
            var t = Linspace(0, tEnd, 20001);
            var y = StepResponse(sys, t).Y;
            // Langer Horizont (langsamer Pol) bei früher Spitze: Anfang noch einmal fein rechnen und beide Raster mischen.
            // Die Werte sind exakt (Halteglied, Sprung konstant), also passen beide Raster zusammen.
            double yFinal = DcGain(sys), y0 = y[0], dy = yFinal - y0;
            int iPeak = 0; for (int i = 1; i < y.Length; i++) if ((y[i] - y[iPeak]) * Math.Sign(dy == 0 ? 1 : dy) > 0) iPeak = i;
            int i90 = Array.FindIndex(y, v => (v - (y0 + 0.9 * dy)) * Math.Sign(dy) >= 0);
            double tA = 4 * Math.Max(t[Math.Min(iPeak + 1, t.Length - 1)], i90 < 0 ? 0 : t[Math.Min(i90 + 1, t.Length - 1)]);
            if (tA > 0 && tA < tEnd / 20)
            {
                var t2 = Linspace(0, tA, 20001);
                var y2 = StepResponse(sys, t2).Y;
                var merged = t2.Select((v, i) => (v, y2[i])).Concat(t.Select((v, i) => (v, y[i])).Where(p => p.v > tA))
                    .OrderBy(p => p.v).ToArray();
                t = merged.Select(p => p.v).ToArray(); y = merged.Select(p => p.Item2).ToArray();
            }
            return StepInfo(y, t, yFinal, settlingThreshold);
        }

        /// <param name="discrete">zeitdiskret: Einschwingzeit am Abtastzeitpunkt, nicht zwischen den Abtastwerten interpoliert (wie MATLAB)</param>
        public static StepInfoResult StepInfo(double[] y, double[] t, double yFinal, double settlingThreshold = 0.02, bool discrete = false)
        {
            double y0 = y[0], dy = yFinal - y0;
            double Cross(double level)
            {
                for (int i = 1; i < y.Length; i++)
                    if ((y[i] - level) * Math.Sign(dy) >= 0)
                        return t[i - 1] + (t[i] - t[i - 1]) * (level - y[i - 1]) / (y[i] - y[i - 1]);
                return double.NaN;
            }
            double rise = Cross(y0 + 0.9 * dy) - Cross(y0 + 0.1 * dy);
            double tol = settlingThreshold * Math.Abs(dy);
            double settle = 0;
            for (int i = y.Length - 1; i >= 0; i--)
                if (Math.Abs(y[i] - yFinal) > tol)
                {
                    settle = i == y.Length - 1 ? double.NaN : discrete ? t[i + 1]
                        : t[i] + (t[i + 1] - t[i]) * (Math.Abs(y[i] - yFinal) - tol) / (Math.Abs(y[i] - yFinal) - Math.Abs(y[i + 1] - yFinal));
                    break;
                }
            int iPeak = 0; for (int i = 1; i < y.Length; i++) if (Math.Abs(y[i]) > Math.Abs(y[iPeak])) iPeak = i;
            double over = dy == 0 ? 0 : Math.Max(0, 100 * (y.Max(v => (v - y0) * Math.Sign(dy)) - Math.Abs(dy)) / Math.Abs(dy));
            double under = dy == 0 ? 0 : Math.Max(0, 100 * -y.Min(v => (v - y0) * Math.Sign(dy)) / Math.Abs(dy));
            int iRise = Array.FindIndex(y, v => (v - (y0 + 0.9 * dy)) * Math.Sign(dy) >= 0);
            var after = iRise < 0 ? y : y.Skip(iRise).ToArray();
            return new StepInfoResult(rise, settle, after.Min(), after.Max(), over, under, Math.Abs(y[iPeak]), t[iPeak]);
        }

        // ---- Frequenzgang ----
        public static Complex[] Freqresp(Lti sys, double[] w)
        {
            var g = sys.ToTf();
            return w.Select(x =>
            {
                var s = g.IsDiscrete ? Complex.Exp(new Complex(0, x * g.Ts)) : new Complex(0, x);
                var h = Poly.Eval(g.Num, s) / Poly.Eval(g.Den, s);
                return sys.InputDelay > 0 ? h * Complex.Exp(new Complex(0, -x * sys.InputDelay)) : h;
            }).ToArray();
        }

        /// <summary>Logarithmisch verteilte Werte 10^a … 10^b.</summary>
        public static double[] Logspace(double a, double b, int n = 50) => Linspace(a, b, n).Select(v => Math.Pow(10, v)).ToArray();

        private static double[] DefaultFrequencies(params Lti[] systems)
        {
            var corners = systems.SelectMany(s =>
            {
                var r = Pole(s).Concat(Zero(s));
                if (s.IsDiscrete) r = r.Where(z => Complex.Abs(z) > 1e-12).Select(z => Complex.Log(z) / s.Ts);
                return r;
            }).Select(z => Complex.Abs(z)).Concat(systems.Where(s => s.InputDelay > 0).Select(s => 1 / s.InputDelay))
              .Where(v => v > 1e-9 && double.IsFinite(v)).ToArray();
            double lo = corners.Length > 0 ? Math.Floor(Math.Log10(corners.Min())) - 1 : -1;
            double hi = corners.Length > 0 ? Math.Ceiling(Math.Log10(corners.Max())) + 1 : 1;
            var discrete = systems.Where(s => s.IsDiscrete).Select(s => Math.PI / s.Ts).DefaultIfEmpty(double.PositiveInfinity).Min();
            if (double.IsFinite(discrete)) hi = Math.Min(hi, Math.Log10(discrete));
            if (hi - lo < 2) { lo = (lo + hi) / 2 - 1; hi = lo + 2; }
            int n = (int)Math.Ceiling((hi - lo) * 100) + 1;
            return Logspace(lo, hi, n);
        }

        private static double[] Unwrap(double[] phaseRad)
        {
            var r = (double[])phaseRad.Clone();
            for (int i = 1; i < r.Length; i++)
            {
                double d = r[i] - r[i - 1];
                r[i] -= 2 * Math.PI * Math.Round(d / (2 * Math.PI));
            }
            return r;
        }

        public static FreqResponse BodeResponse(Lti sys, double[] w = null)
        {
            w ??= DefaultFrequencies(sys);
            var h = Freqresp(sys, w);
            // Phase des gebrochen rationalen Teils entfalten, die der Totzeit (−ω·Tt) genau dazurechnen: Bei großem ω·Tt
            // springt die Phase zwischen zwei Rasterpunkten sonst um mehr als 180°.
            double tt = sys.InputDelay;
            var ph = Unwrap(h.Select((z, i) => z.Phase + w[i] * tt).ToArray()).Select((v, i) => (v - w[i] * tt) * 180 / Math.PI).ToArray();
            // Phase bei kleinen Frequenzen so wählen, wie sie sich aus Polen/Nullstellen ergibt (MATLAB-Konvention)
            var g = sys.ToTf();
            if (!g.IsDiscrete && ph.Length > 0)
            {
                int integrators = 0; foreach (var v in g.Den.Reverse()) { if (v == 0) integrators++; else break; }
                int differentiators = 0; foreach (var v in g.Num.Reverse()) { if (v == 0) differentiators++; else break; }
                double k = Poly.Eval(g.Num[..^differentiators], 0.0) / Poly.Eval(g.Den[..^integrators], 0.0);
                double expected = (differentiators - integrators) * 90 + (k < 0 ? -180 : 0);
                double shift = 360 * Math.Round((expected - ph[0]) / 360);
                ph = ph.Select(v => v + shift).ToArray();
            }
            return new FreqResponse(w, h.Select(z => z.Magnitude).ToArray(), ph, h);
        }

        /// <summary>Kleinste Stabilitätsreserven (wie margin): aus allen Durchtritten (Allmargin) die betragsmäßig kleinsten.</summary>
        public static MarginResult Margin(Lti sys)
        {
            var (gains, phases) = Crossings(sys);
            double gm = double.PositiveInfinity, wcg = double.NaN, pm = double.PositiveInfinity, wcp = double.NaN;
            foreach (var (m, x) in gains) if (Math.Abs(Math.Log(m)) < Math.Abs(Math.Log(gm))) { gm = m; wcg = x; }
            if (gains.Count == 0) wcg = double.PositiveInfinity; // wie MATLAB: kein Phasendurchgang, Gm = Inf bei Wcg = Inf
            foreach (var (m, x) in phases) if (Math.Abs(m) < Math.Abs(pm)) { pm = m; wcp = x; }
            return new MarginResult(gm, pm, wcg, wcp);
        }

        // ---- Diagramme ----
        private static string Label(Lti s, int i, int n) => s.Name != "" ? s.Name : n > 1 ? $"sys{i + 1}" : "sys";

        /// <summary>Sprungantworten in das aktuelle Diagramm.</summary>
        public static Response Step(params Lti[] systems) => Step(0, systems);
        public static Response Step(double tFinal, params Lti[] systems)
        {
            if (systems.Any(x => x is Ss m && !m.IsSiso)) return GridPlot(systems, x => StepResponse(x, tFinal), "Sprungantwort");
            Response last = null;
            for (int i = 0; i < systems.Length; i++)
            {
                last = StepResponse(systems[i], tFinal);
                Plot(last.T, last.Y, Label(systems[i], i, systems.Length), systems[i].IsDiscrete ? "stairs" : null);
            }
            Labels(title: "Sprungantwort", xlabel: "t in s", ylabel: "Amplitude");
            return last;
        }

        public static Response Impulse(params Lti[] systems)
        {
            if (systems.Any(x => x is Ss m && !m.IsSiso)) return GridPlot(systems, x => ImpulseResponse(x), "Impulsantwort");
            Response last = null;
            for (int i = 0; i < systems.Length; i++)
            {
                last = ImpulseResponse(systems[i]);
                Plot(last.T, last.Y, Label(systems[i], i, systems.Length), systems[i].IsDiscrete ? "stairs" : null);
            }
            Labels(title: "Impulsantwort", xlabel: "t in s", ylabel: "Amplitude");
            return last;
        }

        /// <summary>Mehrgrößensysteme: ein Diagramm je Kanal, Zeilen sind Ausgänge, Spalten Eingänge (wie step in MATLAB).</summary>
        private static Response GridPlot(Lti[] systems, Func<Lti, Response> response, string title)
        {
            var ss = systems.Select(x => x.ToSs()).ToArray();
            int ny = ss.Max(x => x.Ny), nu = ss.Max(x => x.Nu);
            static string Of(string[] names, int k, string prefix) => k < names.Length && names[k] != "" ? names[k] : $"{prefix}{k + 1}";
            Response last = null;
            for (int i = 0; i < ny; i++)
                for (int j = 0; j < nu; j++)
                {
                    Subplot(ny, nu, i * nu + j + 1, $"{(i == 0 && j == 0 ? title + ": " : "")}{Of(ss[0].InputName, j, "u")} → {Of(ss[0].OutputName, i, "y")}");
                    for (int k = 0; k < ss.Length; k++)
                    {
                        if (i >= ss[k].Ny || j >= ss[k].Nu) continue;
                        last = response(ss[k][i, j]);
                        Plot(last.T, last.Y, Label(systems[k], k, systems.Length), ss[k].IsDiscrete ? "stairs" : null);
                    }
                    if (i == ny - 1) Labels(xlabel: "t in s");
                }
            return last;
        }

        public static Response Lsim(Lti sys, double[] u, double[] t, string method = "auto")
        {
            var r = LsimResponse(sys, u, t, method);
            Plot(t, u, "u", sys.IsDiscrete ? "stairs" : null);
            Plot(t, r.Y, Label(sys, 0, 1), sys.IsDiscrete ? "stairs" : null);
            Labels(title: "Lineare Simulation", xlabel: "t in s", ylabel: "Amplitude");
            return r;
        }

        /// <summary>Bode-Diagramm: Betrag in dB und Phase in Grad untereinander (zwei Subplots im aktuellen Fenster).</summary>
        public static FreqResponse Bode(params Lti[] systems) => Bode((double[])null, systems);
        public static FreqResponse Bode(double[] w, params Lti[] systems)
        {
            w ??= DefaultFrequencies(systems);
            var rs = systems.Select(s => BodeResponse(s, w)).ToArray();
            Subplot(2, 1, 1, "Bode-Diagramm");
            for (int i = 0; i < rs.Length; i++) Plot(rs[i].W, rs[i].Mag.Select(m => 20 * Math.Log10(m)).ToArray(), Label(systems[i], i, systems.Length));
            Labels(ylabel: "Betrag in dB", xscale: "log");
            Subplot(2, 1, 2);
            for (int i = 0; i < rs.Length; i++) Plot(rs[i].W, rs[i].PhaseDeg, Label(systems[i], i, systems.Length));
            Labels(ylabel: "Phase in °", xlabel: "ω in rad/s", xscale: "log");
            return rs[^1];
        }

        /// <summary>Bode-Diagramm mit Stabilitätsreserven im Titel (wie margin ohne Rückgabewerte).</summary>
        public static MarginResult MarginPlot(Lti sys)
        {
            var m = Margin(sys);
            Bode(sys);
            Subplot(2, 1, 1, $"Gm = {Num(m.GmDb)} dB (bei {Num(m.Wcg)} rad/s), Pm = {Num(m.Pm)}° (bei {Num(m.Wcp)} rad/s)");
            return m;
        }

        /// <summary>Nyquist-Ortskurve (positive und negative Frequenzen) mit dem kritischen Punkt −1.</summary>
        public static void Nyquist(params Lti[] systems)
        {
            var w = DefaultFrequencies(systems);
            w = Logspace(Math.Log10(w[0]) - 1, Math.Log10(w[^1]) + 1, 2000);
            for (int i = 0; i < systems.Length; i++)
            {
                var h = Freqresp(systems[i], w);
                var re = h.Reverse().Select(z => z.Real).Concat(h.Select(z => z.Real)).ToArray();
                var im = h.Reverse().Select(z => -z.Imaginary).Concat(h.Select(z => z.Imaginary)).ToArray();
                // Pole auf der imaginären Achse (z. B. Integrator) lassen die Kurve gegen unendlich laufen:
                // dann auf den Bereich um den kritischen Punkt beschränken, wie MATLAB
                bool marginal = Pole(systems[i]).Any(p => systems[i].IsDiscrete ? Math.Abs(Complex.Abs(p) - 1) < 1e-9 : Math.Abs(p.Real) < 1e-9);
                if (marginal)
                {
                    var mags = h.Select(z => z.Magnitude).Where(double.IsFinite).OrderBy(v => v).ToArray();
                    double lim = 5 * Math.Max(1, mags.Length > 0 ? mags[mags.Length / 2] : 1);
                    for (int k = 0; k < re.Length; k++) if (Math.Abs(re[k]) > lim || Math.Abs(im[k]) > lim) { re[k] = double.NaN; im[k] = double.NaN; }
                }
                Plot(re, im, Label(systems[i], i, systems.Length));
            }
            Plot(new[] { -1.0 }, new[] { 0.0 }, "−1", "x");
            Labels(title: "Nyquist-Diagramm", xlabel: "Re", ylabel: "Im");
        }

        /// <summary>Pol-Nullstellen-Plan: Pole als ×, Nullstellen als ○.</summary>
        public static void Pzmap(params Lti[] systems)
        {
            for (int i = 0; i < systems.Length; i++)
            {
                var p = Pole(systems[i]); var z = Zero(systems[i]);
                var name = Label(systems[i], i, systems.Length);
                if (p.Length > 0) Plot(p.Select(c => c.Real).ToArray(), p.Select(c => c.Imaginary).ToArray(), $"{name} Pole", "x");
                if (z.Length > 0) Plot(z.Select(c => c.Real).ToArray(), z.Select(c => c.Imaginary).ToArray(), $"{name} Nullstellen", "o");
            }
            if (systems.Any(s => s.IsDiscrete))
            {
                var phi = Linspace(0, 2 * Math.PI, 200);
                Plot(phi.Select(Math.Cos).ToArray(), phi.Select(Math.Sin).ToArray(), "Einheitskreis", "dash");
            }
            Labels(title: "Pol-Nullstellen-Plan", xlabel: "Re", ylabel: "Im");
        }

        /// <summary>Wurzelortskurve für k ≥ 0 (Pole von 1 + k·G).</summary>
        public static void Rlocus(Lti sys, double[] gains = null)
        {
            var g = sys.InputDelay > 0 ? Pade(sys, 3) : sys.ToTf();
            var rl = RlocusData(g, gains);
            for (int j = 0; j < rl.Branches; j++)
                Plot(rl.Poles.Select(b => b[j].Real).ToArray(), rl.Poles.Select(b => b[j].Imaginary).ToArray(), $"Ast {j + 1}");
            var p = Pole(g); var z = Zero(g);
            Plot(p.Select(c => c.Real).ToArray(), p.Select(c => c.Imaginary).ToArray(), "Pole", "x");
            if (z.Length > 0) Plot(z.Select(c => c.Real).ToArray(), z.Select(c => c.Imaginary).ToArray(), "Nullstellen", "o");
            Labels(title: "Wurzelortskurve", xlabel: "Re", ylabel: "Im");
        }
    }
}
