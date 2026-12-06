// Kennwerte und Diagramme im Frequenzbereich (wie allmargin, bandwidth, nichols, sigma in MATLAB). Margin (Control.cs)
// nimmt aus Allmargin die kleinsten Reserven.
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace MatPerfekt.Scripting
{
    /// <summary>
    /// Alle Durchtritte des offenen Kreises (wie allmargin): Amplitudenreserven an jedem Phasendurchgang durch −180°,
    /// Phasenreserven an jedem Betragsdurchgang durch 1, dazu die Totzeitreserven und ob der geschlossene Kreis stabil ist.
    /// </summary>
    public sealed record AllMarginResult(double[] GainMargin, double[] GMFrequency, double[] PhaseMargin, double[] PMFrequency,
        double[] DelayMargin, double[] DMFrequency, bool Stable)
    {
        public override string ToString()
        {
            string L(double[] v) => "[" + string.Join("  ", v.Select(Script.Num)) + "]";
            return $"  GainMargin  = {L(GainMargin)} bei {L(GMFrequency)} rad/s\n  PhaseMargin = {L(PhaseMargin)}° bei {L(PMFrequency)} rad/s\n" +
                   $"  DelayMargin = {L(DelayMargin)} bei {L(DMFrequency)} rad/s\n  Stable = {(Stable ? "ja" : "nein")}";
        }
    }

    public static partial class Script
    {
        /// <summary>
        /// Alle Stabilitätsreserven des offenen Kreises sys (wie allmargin). DelayMargin: zusätzliche Totzeit bis zur
        /// Stabilitätsgrenze, in s (zeitdiskret: in Abtastschritten); bei negativer Phasenreserve mit φ + 360°.
        /// Stable: der geschlossene Kreis feedback(sys, 1) ist stabil. Mit Totzeit gibt es unendlich viele Phasendurchgänge:
        /// gesucht wird dann nur bis zur oberen Grenze des Bode-Rasters (eine Dekade über der höchsten Eckfrequenz bzw.
        /// 1/Tt); maxFrequency (rad/s) legt die obere Grenze selbst fest.
        /// </summary>
        public static AllMarginResult Allmargin(Lti sys, double maxFrequency = double.NaN)
        {
            if (sys == null) throw new ArgumentNullException(nameof(sys));
            if (!double.IsNaN(maxFrequency) && !(maxFrequency > 0 && double.IsFinite(maxFrequency)))
                throw new ArgumentException("Allmargin: maxFrequency muss eine positive Frequenz in rad/s sein");
            var (gains, phases) = Crossings(sys, maxFrequency);
            var dm = phases.Select(p =>
            {
                double rad = p.Margin * Math.PI / 180;
                if (rad < 0) rad += 2 * Math.PI;
                double d = rad / p.W;
                return sys.IsDiscrete ? d / sys.Ts : d;
            }).ToArray();
            return new AllMarginResult(gains.Select(g => g.Margin).ToArray(), gains.Select(g => g.W).ToArray(),
                phases.Select(p => p.Margin).ToArray(), phases.Select(p => p.W).ToArray(), dm, phases.Select(p => p.W).ToArray(),
                IsClosedLoopStable(sys));
        }

        /// <summary>Phasendurchgänge (Amplitudenreserve, Frequenz) und Betragsdurchgänge (Phasenreserve in °, Frequenz)</summary>
        /// <remarks>
        /// Suchbereich: Bode-Raster eine Dekade nach unten und oben erweitert. Mit Totzeit (zeitkontinuierlich) nur bis zur
        /// oberen Grenze des Bode-Rasters, sonst kämen Phasendurchgänge alle 2π/Tt ohne Ende dazu; maxFrequency legt die
        /// Grenze fest.
        /// </remarks>
        private static (List<(double Margin, double W)> Gain, List<(double Margin, double W)> Phase) Crossings(Lti sys, double maxFrequency = double.NaN)
        {
            var w = DefaultFrequencies(sys);
            double lo = Math.Log10(w[0]) - 1, hi = Math.Log10(w[^1]) + 1;
            bool delay = sys.InputDelay > 0 && !sys.IsDiscrete;
            if (!double.IsNaN(maxFrequency)) hi = Math.Log10(maxFrequency);
            else if (delay) hi = Math.Log10(w[^1]);
            if (hi <= lo) lo = hi - 2;
            // fein abtasten (mind. 800 Punkte je Dekade, mit Totzeit mind. 40 je Periode 2π/Tt), dann Bisektion
            int n = (int)Math.Max(4000, (hi - lo) * 800);
            if (delay) n = (int)Math.Max(n, Math.Pow(10, hi) * sys.InputDelay / (2 * Math.PI) * 40 * Math.Log(10) * (hi - lo));
            if (n > 400_000) throw new ArgumentException("Allmargin: maxFrequency zu groß für diese Totzeit (zu viele Durchtritte)");
            w = Logspace(lo, hi, n);
            if (sys.IsDiscrete) w = w.Where(x => x < Math.PI / sys.Ts).ToArray();
            var r = BodeResponse(sys, w);
            var gains = new List<(double, double)>(); var phases = new List<(double, double)>();
            double MagDb(double x) => 20 * Math.Log10(Complex.Abs(Freqresp(sys, new[] { x })[0]));
            double PhaseAt(double x, double near)
            {
                var p = Freqresp(sys, new[] { x })[0].Phase * 180 / Math.PI;
                return p + 360 * Math.Round((near - p) / 360);
            }
            static double Bisect(Func<double, double> f, double a, double b)
            {
                double fa = f(a);
                for (int i = 0; i < 80; i++)
                {
                    double m = Math.Sqrt(a * b), fm = f(m);
                    if (Math.Sign(fm) == Math.Sign(fa)) { a = m; fa = fm; } else b = m;
                }
                return Math.Sqrt(a * b);
            }
            for (int i = 1; i < w.Length; i++)
            {
                double m0 = 20 * Math.Log10(r.Mag[i - 1]), m1 = 20 * Math.Log10(r.Mag[i]);
                if (Math.Sign(m0) != Math.Sign(m1) && double.IsFinite(m0) && double.IsFinite(m1))
                {
                    double x = Bisect(MagDb, w[i - 1], w[i]);
                    double margin = PhaseAt(x, r.PhaseDeg[i]) + 180; margin -= 360 * Math.Round(margin / 360);
                    phases.Add((margin, x));
                }
                // Phasendurchgang durch −180° + k·360°
                double k0 = Math.Floor((r.PhaseDeg[i - 1] + 180) / 360), k1 = Math.Floor((r.PhaseDeg[i] + 180) / 360);
                if (k0 != k1)
                {
                    double target = 360 * Math.Max(k0, k1) - 180, near = r.PhaseDeg[i];
                    double x = Bisect(v => PhaseAt(v, near) - target, w[i - 1], w[i]);
                    gains.Add((1 / Complex.Abs(Freqresp(sys, new[] { x })[0]), x));
                }
            }
            if (sys.IsDiscrete)
            {
                // Bei der Nyquist-Frequenz ist der Frequenzgang reell: liegt er auf der negativen Achse, ist das ein Phasendurchgang
                double wn = Math.PI / sys.Ts;
                var h = Freqresp(sys, new[] { wn })[0];
                if (h.Real < 0 && Math.Abs(h.Imaginary) < 1e-9 * Math.Max(1, h.Magnitude) && !gains.Any(g => Math.Abs(g.Item2 - wn) < 1e-9 * wn))
                    gains.Add((1 / h.Magnitude, wn));
            }
            return (gains.OrderBy(g => g.Item2).ToList(), phases.OrderBy(p => p.Item2).ToList());
        }

        /// <summary>Geschlossener Kreis feedback(sys, 1) stabil? Totzeit über Padé 5. Ordnung.</summary>
        private static bool IsClosedLoopStable(Lti sys)
        {
            var l = sys.InputDelay > 0 && !sys.IsDiscrete ? Pade(sys, 5) : sys.ToTf();
            var den = Poly.Trim(Poly.Add(l.Den, l.Num));
            if (den.Length <= 1) return true;
            var p = Poly.Roots(den);
            return sys.IsDiscrete ? p.All(z => Complex.Abs(z) < 1 - 1e-9) : p.All(z => z.Real < -1e-9);
        }

        /// <summary>
        /// Bandbreite (wie bandwidth): erste Frequenz, bei der der Betrag um dbdrop (Vorgabe −3 dB) unter den stationären
        /// Wert fällt. Unendlich, wenn er nie so weit fällt; NaN bei unendlicher stationärer Verstärkung (Integrator).
        /// </summary>
        public static double Bandwidth(Lti sys, double dbdrop = -3)
        {
            if (sys == null) throw new ArgumentNullException(nameof(sys));
            if (!(dbdrop < 0)) throw new ArgumentException("Bandwidth: dbdrop muss negativ sein (z. B. −3)");
            double k0 = Math.Abs(DcGain(sys));
            if (!double.IsFinite(k0)) return double.NaN;
            if (k0 == 0) throw new ArgumentException("Bandwidth: stationäre Verstärkung ist null");
            double limit = k0 * Math.Pow(10, dbdrop / 20);
            var w = DefaultFrequencies(sys);
            w = Logspace(Math.Log10(w[0]) - 2, Math.Log10(w[^1]) + 2, 4000);
            if (sys.IsDiscrete) w = w.Where(x => x <= Math.PI / sys.Ts).ToArray();
            double Mag(double x) => Complex.Abs(Freqresp(sys, new[] { x })[0]);
            double prev = 0;
            foreach (var x in w)
            {
                if (Mag(x) < limit)
                {
                    double a = prev, b = x;
                    for (int i = 0; i < 100; i++) { double m = a == 0 ? b / 2 : Math.Sqrt(a * b); if (Mag(m) < limit) b = m; else a = m; }
                    return b;
                }
                prev = x;
            }
            return double.PositiveInfinity;
        }

        /// <summary>Nichols-Diagramm: Betrag in dB über der Phase in Grad, mit dem kritischen Punkt (−180°, 0 dB).</summary>
        public static FreqResponse Nichols(params Lti[] systems)
        {
            if (systems.Length == 0) throw new ArgumentException("Nichols: kein System");
            var w = DefaultFrequencies(systems);
            FreqResponse last = null;
            for (int i = 0; i < systems.Length; i++)
            {
                last = BodeResponse(systems[i], w);
                Plot(last.PhaseDeg, last.MagDb, Label(systems[i], i, systems.Length));
            }
            Plot(new[] { -180.0 }, new[] { 0.0 }, "kritischer Punkt", "x");
            Labels(title: "Nichols-Diagramm", xlabel: "Phase des offenen Kreises in °", ylabel: "Betrag in dB");
            return last;
        }

        /// <summary>Singulärwerte des Frequenzgangs in dB (wie sigma); bei einem Eingang und Ausgang der Betrag.</summary>
        public static FreqResponse Sigma(params Lti[] systems)
        {
            if (systems.Length == 0) throw new ArgumentException("Sigma: kein System");
            var w = DefaultFrequencies(systems);
            FreqResponse last = null;
            for (int i = 0; i < systems.Length; i++)
            {
                last = BodeResponse(systems[i], w);
                Plot(w, last.MagDb, Label(systems[i], i, systems.Length));
            }
            Labels(title: "Singulärwerte", xlabel: "ω in rad/s", ylabel: "Singulärwert in dB", xscale: "log");
            return last;
        }
    }
}
