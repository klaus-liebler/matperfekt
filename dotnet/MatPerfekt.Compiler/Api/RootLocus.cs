// Wurzelortskurve als Zahlen (wie [r,k] = rlocus(sys), rlocfind): Pole des geschlossenen Kreises 1 + K·G(s) = 0 für K ≥ 0,
// Verstärkung zu einer Stelle der s-Ebene, Verzweigungspunkte. Die Zeichnung macht Rlocus (Control.cs), den interaktiven
// Entwurf SisoTool (Designer.cs). Totzeiten nähert Padé 3. Ordnung.
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace MatPerfekt.Scripting
{
    /// <summary>Ergebnis von RlocusData: zu jeder Verstärkung K[i] die Pole Poles[i][ast], Äste stetig sortiert.</summary>
    public sealed record RootLocusResult(double[] K, Complex[][] Poles)
    {
        /// <summary>Anzahl der Äste (Ordnung des Kreises)</summary>
        public int Branches => Poles.Length > 0 ? Poles[0].Length : 0;
        /// <summary>Ein Ast als Folge von Polen über K</summary>
        public Complex[] Branch(int j) => Poles.Select(p => p[j]).ToArray();
    }

    /// <summary>Verstärkung K, mit der ein Pol des geschlossenen Kreises (fast) an der gewünschten Stelle liegt.</summary>
    public sealed record RlocfindResult(double K, Complex[] Poles, Complex Nearest)
    {
        public override string ToString() => $"K = {Script.Num(K)}, nächster Pol {Script.Num(Nearest)}, alle Pole {Script.Format(Poles)}";
    }

    /// <summary>Verzweigungs- oder Vereinigungspunkt der Wurzelortskurve mit seiner Verstärkung.</summary>
    public sealed record BreakawayPoint(Complex S, double K)
    {
        public override string ToString() => $"s = {Script.Num(S)} bei K = {Script.Num(K)}";
    }

    public static partial class Script
    {
        private static Tf LocusTf(Lti sys)
        {
            if (sys == null) throw new ArgumentNullException(nameof(sys));
            var g = sys.InputDelay > 0 ? Pade(sys, 3) : sys.ToTf();
            if (g.Num.Length > g.Den.Length) throw new ArgumentException("Wurzelortskurve: mehr Nullstellen als Pole (nicht proper)");
            if (g.Num.All(v => v == 0)) throw new ArgumentException("Wurzelortskurve: Zähler ist null");
            return g;
        }

        private static Complex[] ClosedPoles(Tf g, double k)
        {
            var p = Poly.Trim(Poly.Add(g.Den, Poly.Scale(g.Num, k)));
            return p.Length <= 1 ? Array.Empty<Complex>() : Poly.Roots(p);
        }

        /// <summary>
        /// Wurzelortskurve als Zahlen (wie [r, k] = rlocus(sys)): Pole von 1 + K·G für K ≥ 0. Ohne gains wählt die Funktion die
        /// Verstärkungen selbst und verfeinert, wo die Pole springen. Totzeiten nähert Padé 3. Ordnung.
        /// </summary>
        public static RootLocusResult RlocusData(Lti sys, double[] gains = null)
        {
            var g = LocusTf(sys);
            int n = g.Den.Length - 1;
            List<double> ks;
            if (gains != null) ks = gains.Where(k => k >= 0).OrderBy(k => k).ToList();
            else
            {
                // Bezugsgröße: Verstärkung, bei der |K·G| um die Pole herum etwa 1 ist
                double d0 = g.Den[^1], n0 = g.Num[^1];
                double kref = d0 != 0 && n0 != 0 ? Math.Abs(d0 / n0) : Math.Abs(g.Den[0] / g.Num.First(v => v != 0));
                if (!(kref > 0) || double.IsInfinity(kref)) kref = 1;
                ks = new List<double> { 0 };
                ks.AddRange(Logspace(Math.Log10(kref) - 5, Math.Log10(kref) + 5, 500));
            }
            var poles = ks.Select(k => ClosedPoles(g, k)).ToList();
            if (gains == null)
            {
                // Verfeinern, wo ein Pol weiter als 2 % der Bildgröße springt
                double scale = Pole(g).Concat(Zero(g)).Select(Complex.Abs).DefaultIfEmpty(1).Max();
                if (!(scale > 0)) scale = 1;
                for (int pass = 0; pass < 6; pass++)
                {
                    bool added = false;
                    for (int i = ks.Count - 2; i >= 0; i--)
                    {
                        if (poles[i].Length != n || poles[i + 1].Length != n) continue;
                        if (Jump(poles[i], poles[i + 1]) <= 0.02 * scale || ks.Count > 4000) continue;
                        double km = ks[i] == 0 ? ks[i + 1] / 10 : Math.Sqrt(ks[i] * ks[i + 1]);
                        ks.Insert(i + 1, km); poles.Insert(i + 1, ClosedPoles(g, km));
                        added = true;
                    }
                    if (!added) break;
                }
            }
            // Äste stetig: jeder Pol zum nächsten des vorigen Schritts
            var outK = new List<double>(); var outP = new List<Complex[]>();
            Complex[] prev = null;
            for (int i = 0; i < ks.Count; i++)
            {
                var r = poles[i];
                if (r.Length != n) continue;
                if (prev != null)
                {
                    var rest = r.ToList(); var ordered = new Complex[n];
                    for (int j = 0; j < n; j++)
                    {
                        int best = 0; for (int q = 1; q < rest.Count; q++) if (Complex.Abs(rest[q] - prev[j]) < Complex.Abs(rest[best] - prev[j])) best = q;
                        ordered[j] = rest[best]; rest.RemoveAt(best);
                    }
                    r = ordered;
                }
                outK.Add(ks[i]); outP.Add(r); prev = r;
            }
            return new RootLocusResult(outK.ToArray(), outP.ToArray());
        }

        private static double Jump(Complex[] a, Complex[] b)
        {
            // Größter Abstand eines Pols zum nächsten Pol der anderen Menge
            return a.Max(x => b.Min(y => Complex.Abs(x - y)));
        }

        /// <summary>
        /// Verstärkung für einen Pol an der Stelle s (wie rlocfind): K = |Nenner(s) / Zähler(s)|, dazu alle Pole des
        /// geschlossenen Kreises bei diesem K und der Pol, der s am nächsten liegt. Liegt s nicht auf der Ortskurve, gilt die
        /// Betragsbedingung allein; der nächste Pol zeigt, wo die Kurve tatsächlich verläuft.
        /// </summary>
        public static RlocfindResult Rlocfind(Lti sys, Complex s)
        {
            var g = LocusTf(sys);
            var num = Poly.Eval(g.Num, s);
            double k = Complex.Abs(num) < 1e-300 ? double.PositiveInfinity : Complex.Abs(Poly.Eval(g.Den, s) / num);
            if (double.IsInfinity(k)) throw new ArgumentException($"Rlocfind: {Num(s)} ist eine Nullstelle (K unendlich)");
            var p = ClosedPoles(g, k);
            var nearest = p.Length == 0 ? s : p.OrderBy(x => Complex.Abs(x - s)).First();
            return new RlocfindResult(k, p, nearest);
        }

        public static RlocfindResult Rlocfind(Lti sys, double re, double im = 0) => Rlocfind(sys, new Complex(re, im));

        /// <summary>
        /// Verzweigungs- und Vereinigungspunkte der Wurzelortskurve (dK/ds = 0 mit K &gt; 0): Nullstellen von
        /// N'·D − N·D' mit reellem, positivem K = −D/N.
        /// </summary>
        public static BreakawayPoint[] Breakaway(Lti sys)
        {
            var g = LocusTf(sys);
            double[] D(double[] p) => p.Length <= 1 ? new[] { 0.0 } : p.Take(p.Length - 1).Select((c, i) => c * (p.Length - 1 - i)).ToArray();
            var eq = Poly.Trim(Poly.Add(Poly.Mul(D(g.Num), g.Den), Poly.Scale(Poly.Mul(g.Num, D(g.Den)), -1)));
            if (eq.Length <= 1) return Array.Empty<BreakawayPoint>();
            double scale = Math.Max(1, Pole(g).Concat(Zero(g)).Select(Complex.Abs).DefaultIfEmpty(1).Max());
            var result = new List<BreakawayPoint>();
            foreach (var s in Poly.Roots(eq))
            {
                var den = Poly.Eval(g.Num, s);
                if (Complex.Abs(den) < 1e-14) continue;
                var k = -Poly.Eval(g.Den, s) / den;
                if (k.Real <= 0 || Math.Abs(k.Imaginary) > 1e-6 * Math.Max(1, Math.Abs(k.Real))) continue;
                var at = Math.Abs(s.Imaginary) < 1e-9 * scale ? new Complex(s.Real, 0) : s;
                result.Add(new BreakawayPoint(at, k.Real));
            }
            return result.OrderBy(b => b.K).ToArray();
        }
    }
}
