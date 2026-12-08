// Robustheit: Systemnormen (H2, H∞ wie norm/hinfnorm), Empfindlichkeiten eines Regelkreises (wie loopsens) und unsichere
// Parameter in einer leichten Form (wie ureal mit usample). Die H∞-Norm rechnet wie MATLAB mit dem Verfahren von
// Bruinsma und Steinbuch (1990): eine untere Schranke aus dem Frequenzgang, dann die Hamilton-Matrix H(γ) bei γ etwas
// über der Schranke. Hat H(γ) Eigenwerte auf der imaginären Achse, gibt es dort Frequenzen mit σ_max > γ; in den
// Mitten der Intervalle wird neu ausgewertet. Das konvergiert quadratisch. Zeitdiskrete Systeme gehen über die
// bilineare Abbildung z = (1 + s)/(1 − s) auf ein zeitkontinuierliches mit derselben Norm.
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;
using CMatrix = MathNet.Numerics.LinearAlgebra.Matrix<System.Numerics.Complex>;

namespace MatPerfekt.Scripting
{
    /// <summary>Ergebnis von Hinfnorm: Spitzenwert γ = max σ_max(G(jω)) und die Frequenz fpeak in rad/s, an der er liegt.</summary>
    public sealed record HinfResult(double Gamma, double Fpeak)
    {
        public override string ToString() => $"H∞-Norm {Script.Num(Gamma)} ({Script.Num(20 * Math.Log10(Gamma))} dB) bei ω = {Script.Num(Fpeak)} rad/s";
    }

    /// <summary>
    /// Empfindlichkeiten des Standardregelkreises mit Strecke P und Regler C (Gegenkopplung, wie loopsens(P, C)).
    /// Am Ausgang: Lo = P·C, So = (I + Lo)⁻¹, To = I − So; am Eingang: Li = C·P, Si = (I + Li)⁻¹, Ti = I − Si.
    /// PSi = P·Si (Störung am Streckeneingang → Ausgang), CSo = C·So (Sollwert → Stellgröße).
    /// </summary>
    public sealed class LoopsensResult
    {
        public Lti So { get; init; } public Lti To { get; init; } public Lti Lo { get; init; }
        public Lti Si { get; init; } public Lti Ti { get; init; } public Lti Li { get; init; }
        public Lti PSi { get; init; } public Lti CSo { get; init; }
        /// <summary>Ist der geschlossene Kreis stabil (alle Pole links bzw. im Einheitskreis)?</summary>
        public bool Stable { get; init; }
        /// <summary>Pole des geschlossenen Kreises.</summary>
        public Complex[] Poles { get; init; }
        /// <summary>Maximum von |S| (Ms) und |T| (Mt): die üblichen Robustheitsmaße; 1/Ms ist der kleinste Abstand der Ortskurve von −1.</summary>
        public double Ms => Script.Hinfnorm(So).Gamma;
        public double Mt => Script.Hinfnorm(To).Gamma;
        public override string ToString() =>
            $"Regelkreis {(Stable ? "stabil" : "instabil")}" + (Stable ? $", Ms = {Script.Num(Ms)}, Mt = {Script.Num(Mt)}" : "");
    }

    /// <summary>
    /// Unsicherer reeller Parameter (leichte Form von ureal): Nennwert und Bereich [Min, Max]. Samples(n) liefert n Werte
    /// gleichmäßig über den Bereich (Ränder eingeschlossen), Random(n) zufällige; Usample baut daraus eine Systemfamilie.
    /// </summary>
    public sealed class Ureal
    {
        public string Name { get; }
        public double Nominal { get; }
        public double Min { get; }
        public double Max { get; }

        public Ureal(string name, double nominal, double min, double max)
        {
            if (!(min <= nominal && nominal <= max)) throw new ArgumentException($"Ureal {name}: Der Nennwert {Script.Num(nominal)} liegt nicht in [{Script.Num(min)}, {Script.Num(max)}]");
            Name = name; Nominal = nominal; Min = min; Max = max;
        }

        /// <summary>n Werte gleichmäßig von Min bis Max (n = 1: der Nennwert).</summary>
        public double[] Samples(int n = 5)
        {
            if (n < 1) throw new ArgumentException("Ureal.Samples: n ≥ 1");
            return n == 1 ? new[] { Nominal } : Enumerable.Range(0, n).Select(k => Min + (Max - Min) * k / (n - 1)).ToArray();
        }

        /// <summary>n gleichverteilte Zufallswerte aus [Min, Max]; mit seed reproduzierbar.</summary>
        public double[] Random(int n, int seed = 0)
        {
            var r = new System.Random(seed);
            return Enumerable.Range(0, n).Select(_ => Min + (Max - Min) * r.NextDouble()).ToArray();
        }

        public override string ToString() => $"{Name}: Nennwert {Script.Num(Nominal)}, Bereich [{Script.Num(Min)}, {Script.Num(Max)}]";
    }

    public static partial class Script
    {
        // ======================= Normen =======================

        /// <summary>
        /// Systemnorm wie norm(sys) und norm(sys, Inf): p = 2 ist die H2-Norm (Energie der Impulsantwort; unendlich bei
        /// D ≠ 0 im Zeitkontinuierlichen und bei instabilen Systemen), p = ∞ (double.PositiveInfinity) der Spitzenwert des
        /// Frequenzgangs (bei mehreren Ein- und Ausgängen des größten Singulärwerts). Wie in MATLAB ist das bei instabilen
        /// Systemen die L∞-Norm; Hinfnorm gibt dort ∞.
        /// </summary>
        public static double Norm(Lti sys, double p = 2)
        {
            if (p == 2) return H2Norm(sys.ToSs());
            if (double.IsPositiveInfinity(p)) return PeakGain(sys).Gamma;
            throw new ArgumentException("Norm: p ist 2 (H2) oder double.PositiveInfinity (H∞)");
        }

        /// <summary>Norm(sys, "inf") oder Norm(sys, "2").</summary>
        public static double Norm(Lti sys, string p) => p.ToLowerInvariant() switch
        {
            "inf" or "∞" => Norm(sys, double.PositiveInfinity),
            "2" => Norm(sys, 2),
            _ => throw new ArgumentException("Norm: \"2\" oder \"inf\""),
        };

        private static double H2Norm(Ss s)
        {
            if (!IsStableSs(s)) return double.PositiveInfinity;
            double dd = Enumerable.Range(0, s.D.Rows).Sum(i => Enumerable.Range(0, s.D.Cols).Sum(j => s.D[i, j] * s.D[i, j]));
            if (!s.IsDiscrete && dd > 0) return double.PositiveInfinity;
            if (s.Order == 0) return Math.Sqrt(dd);
            var wc = s.IsDiscrete ? Dlyap(s.A, s.B * s.B.T) : Lyap(s.A, s.B * s.B.T);
            return Math.Sqrt(Math.Max(0, (s.C * wc * s.C.T).Trace() + dd));
        }

        private static bool IsStableSs(Ss s) => s.Order == 0 || s.A.Eig().All(p => s.IsDiscrete ? Complex.Abs(p) < 1 : p.Real < 0);

        /// <summary>
        /// H∞-Norm mit Frequenz des Spitzenwerts (wie [ninf, fpeak] = hinfnorm(sys)). fpeak = ∞ heißt: der Spitzenwert ist
        /// der Durchgriff D bei hohen Frequenzen; zeitdiskret ist fpeak höchstens π/Ts.
        /// </summary>
        public static HinfResult Hinfnorm(Lti sys, double tol = 1e-10)
        {
            var s = sys.ToSs();
            return IsStableSs(s) ? PeakGain(s, tol) : new HinfResult(double.PositiveInfinity, double.NaN);
        }

        /// <summary>
        /// Spitzenwert des Frequenzgangs auch für instabile Systeme (L∞-Norm, wie getPeakGain und norm(sys, Inf) in
        /// MATLAB); ∞ nur bei Polen auf der imaginären Achse bzw. dem Einheitskreis.
        /// </summary>
        public static HinfResult PeakGain(Lti sys, double tol = 1e-10)
        {
            var s = sys.ToSs();
            foreach (var p in s.Order == 0 ? Array.Empty<Complex>() : s.A.Eig())
            {
                bool onAxis = s.IsDiscrete ? Math.Abs(Complex.Abs(p) - 1) < 1e-12 : Math.Abs(p.Real) < 1e-12 * Math.Max(1, Complex.Abs(p));
                if (onAxis) return new HinfResult(double.PositiveInfinity, s.IsDiscrete ? Math.Abs(p.Phase) / s.Ts : Math.Abs(p.Imaginary));
            }
            var (a, b, c, d) = s.IsDiscrete ? Bilinear(s) : (s.A, s.B, s.C, s.D);
            var (gamma, nu) = HinfContinuous(a, b, c, d, tol);
            return new HinfResult(gamma, s.IsDiscrete ? 2 * Math.Atan(nu) / s.Ts : nu);
        }

        /// <summary>z = (1 + s)/(1 − s): Einheitskreis ↔ imaginäre Achse, e^{jθ} ↔ jν mit θ = 2·atan ν.</summary>
        private static (Matrix A, Matrix B, Matrix C, Matrix D) Bilinear(Ss s)
        {
            int n = s.Order;
            if (n == 0) return (s.A, s.B, s.C, s.D);
            var ip = (Matrix.Eye(n) + s.A).Inv();
            double r2 = Math.Sqrt(2);
            return (ip * (s.A - Matrix.Eye(n)), r2 * (ip * s.B), r2 * (s.C * ip), s.D - s.C * ip * s.B);
        }

        /// <summary>σ_max von G(jω) = C (jωI − A)⁻¹ B + D; ω = ∞ gibt σ_max(D).</summary>
        private static double SigmaMax(Matrix a, Matrix b, Matrix c, Matrix d, double w)
        {
            var dm = d.ToCx();
            if (double.IsInfinity(w) || a.Rows == 0) return dm.L2Norm();
            var am = a.ToCx();
            var m = CMatrix.Build.DiagonalIdentity(a.Rows) * new Complex(0, w) - am;
            var g = c.ToCx() * m.Solve(b.ToCx()) + dm;
            return g.L2Norm();
        }

        private static CMatrix ToCx(this Matrix x) => CMatrix.Build.Dense(x.Rows, x.Cols, (i, j) => x[i, j]);

        private static (double Gamma, double Fpeak) HinfContinuous(Matrix a, Matrix b, Matrix c, Matrix d, double tol)
        {
            int n = a.Rows, m = b.Cols;
            double best = SigmaMax(a, b, c, d, double.PositiveInfinity), fpeak = double.PositiveInfinity;
            if (n == 0) return (best, best == 0 ? 0 : fpeak);
            void Try(double w) { if (w < 0 || double.IsNaN(w)) return; double v = SigmaMax(a, b, c, d, w); if (v > best) { best = v; fpeak = w; } }
            // Startwerte: ω = 0 und die Pole (Betrag und Imaginärteil, bei schwach gedämpften liegt dort die Resonanz)
            Try(0);
            foreach (var p in a.Eig()) { Try(Complex.Abs(p)); Try(Math.Abs(p.Imaginary)); }
            if (best == 0) return (0, 0);

            for (int it = 0; it < 60; it++)
            {
                double g = (1 + 2 * Math.Max(tol, 1e-9)) * best;
                var w = ImaginaryFrequencies(a, b, c, d, g);
                if (w.Count < 2 && !(w.Count == 1 && w[0] < 1e-12 * (1 + best))) break;
                w.Sort();
                double before = best;
                if (w.Count == 1) Try(w[0]);
                for (int k = 0; k + 1 < w.Count; k++) Try(0.5 * (w[k] + w[k + 1]));
                foreach (var x in w) Try(x);
                if (best <= before * (1 + 1e-14)) break;
            }
            // Feinschliff: goldener Schnitt in log ω um die Spitze (die Iteration trifft sie nur bis auf tol)
            if (!double.IsInfinity(fpeak) && fpeak > 0)
            {
                double lo = Math.Log(fpeak) - 0.02, hi = Math.Log(fpeak) + 0.02, gr = (Math.Sqrt(5) - 1) / 2;
                double x1 = hi - gr * (hi - lo), x2 = lo + gr * (hi - lo);
                double f1 = SigmaMax(a, b, c, d, Math.Exp(x1)), f2 = SigmaMax(a, b, c, d, Math.Exp(x2));
                for (int k = 0; k < 80 && hi - lo > 1e-13; k++)
                {
                    if (f1 > f2) { hi = x2; x2 = x1; f2 = f1; x1 = hi - gr * (hi - lo); f1 = SigmaMax(a, b, c, d, Math.Exp(x1)); }
                    else { lo = x1; x1 = x2; f1 = f2; x2 = lo + gr * (hi - lo); f2 = SigmaMax(a, b, c, d, Math.Exp(x2)); }
                }
                double xm = (lo + hi) / 2, fm = SigmaMax(a, b, c, d, Math.Exp(xm));
                if (fm > best) { best = fm; fpeak = Math.Exp(xm); }
            }
            return (best, fpeak);
        }

        /// <summary>
        /// Frequenzen ω ≥ 0, an denen ein Singulärwert von G(jω) gleich γ ist: die Eigenwerte jω der Hamilton-Matrix
        /// H = [A + B R⁻¹ Dᵀ C, B R⁻¹ Bᵀ; −Cᵀ (I + D R⁻¹ Dᵀ) C, −(A + B R⁻¹ Dᵀ C)ᵀ] mit R = γ² I − Dᵀ D.
        /// </summary>
        private static List<double> ImaginaryFrequencies(Matrix a, Matrix b, Matrix c, Matrix d, double g)
        {
            int n = a.Rows, m = b.Cols, p = c.Rows;
            var ri = (g * g * Matrix.Eye(m) - d.T * d).Inv();
            var ah = a + b * ri * d.T * c;
            var h = new Matrix(2 * n, 2 * n);
            h.SetSub(0, 0, ah);
            h.SetSub(0, n, b * ri * b.T);
            h.SetSub(n, 0, -(c.T * (Matrix.Eye(p) + d * ri * d.T) * c));
            h.SetSub(n, n, -ah.T);
            double scale = Math.Max(1, h.NormInf());
            var res = new List<double>();
            foreach (var z in h.Eig())
                if (z.Imaginary >= 0 && Math.Abs(z.Real) < 1e-7 * Math.Max(scale, Complex.Abs(z))) res.Add(z.Imaginary);
            return res;
        }

        // ======================= Empfindlichkeiten =======================

        /// <summary>
        /// Empfindlichkeiten des Regelkreises aus Strecke P und Regler C (wie loopsens): So, To, Si, Ti, PSi, CSo, die
        /// offenen Kreise Lo und Li, Stabilität und Pole des geschlossenen Kreises. Bei einem Ein- und Ausgang sind die
        /// Ergebnisse Übertragungsfunktionen, sonst Zustandsmodelle (mit allen Zuständen von P und C).
        /// </summary>
        public static LoopsensResult Loopsens(Lti p, Lti c)
        {
            var ps = p.ToSs(); var cs = c.ToSs();
            if (ps.Ny != cs.Nu || cs.Ny != ps.Nu) throw new ArgumentException($"Loopsens: P ist {ps.Ny}×{ps.Nu}, C muss {ps.Nu}×{ps.Ny} sein (Ausgänge × Eingänge), ist {cs.Ny}×{cs.Nu}");
            if (ps.Ts != cs.Ts) throw new ArgumentException("Loopsens: P und C brauchen dieselbe Abtastzeit");
            var cl = Feedback(ps, cs);
            var poles = cl.Order == 0 ? Array.Empty<Complex>() : cl.A.Eig();
            bool stable = poles.All(z => ps.IsDiscrete ? Complex.Abs(z) < 1 : z.Real < 0);
            if (ps.IsSiso)
            {
                Tf pt = p.ToTf(), ct = c.ToTf();
                Tf lo = pt * ct, one = new Tf(new[] { 1.0 }, new[] { 1.0 }, pt.Ts);
                Tf so = Feedback(one, lo), to = Feedback(lo, 1);
                return new LoopsensResult
                {
                    So = so, To = to, Lo = lo, Si = so, Ti = to, Li = lo,
                    PSi = Feedback(pt, ct), CSo = Feedback(ct, pt), Stable = stable, Poles = poles,
                };
            }
            Ss Eye(int k) => new(new Matrix(0, 0), new Matrix(0, k), new Matrix(k, 0), Matrix.Eye(k), ps.Ts);
            var los = Series(cs, ps); var lis = Series(ps, cs);
            return new LoopsensResult
            {
                Lo = los, So = Feedback(Eye(ps.Ny), los), To = Feedback(los, Eye(ps.Ny)),
                Li = lis, Si = Feedback(Eye(ps.Nu), lis), Ti = Feedback(lis, Eye(ps.Nu)),
                PSi = cl, CSo = Feedback(cs, ps), Stable = stable, Poles = poles,
            };
        }

        // ======================= Unsichere Parameter =======================

        /// <summary>Unsicherer Parameter mit Nennwert ± plusMinus (wie ureal(name, nominal, 'PlusMinus', d)).</summary>
        public static Ureal Ureal(string name, double nominal, double plusMinus) => new(name, nominal, nominal - Math.Abs(plusMinus), nominal + Math.Abs(plusMinus));
        /// <summary>Unsicherer Parameter im Bereich [min, max] (wie ureal(name, nominal, 'Range', [min max])).</summary>
        public static Ureal Ureal(string name, double nominal, double[] range)
        {
            if (range is not { Length: 2 }) throw new ArgumentException("Ureal: range ist [min, max]");
            return new(name, nominal, range[0], range[1]);
        }
        /// <summary>Unsicherer Parameter mit Nennwert ± percent % (wie ureal(name, nominal, 'Percentage', p)).</summary>
        public static Ureal UrealPercent(string name, double nominal, double percent) => Ureal(name, nominal, nominal * percent / 100);

        /// <summary>
        /// Systemfamilie aus einem unsicheren Parameter (wie usample): model(k) für n Werte gleichmäßig über den Bereich.
        /// Das Ergebnis geht direkt in Bode, Step oder Nyquist, die alle Varianten in ein Bild zeichnen.
        /// </summary>
        public static Lti[] Usample(Ureal par, int n, Func<double, Lti> model) =>
            par.Samples(n).Select(v => { var s = model(v); if (string.IsNullOrEmpty(s.Name)) s.Name = $"{par.Name} = {Num(v)}"; return s; }).ToArray();
    }
}
