// PID-Entwurf (wie pidtune in MATLAB): Regler in Parallelform Kp + Ki/s + Kd·s/(Tf·s + 1) für eine Strecke, so dass der
// offene Kreis bei der Durchtrittsfrequenz wc die gewünschte Phasenreserve hat (Vorgabe 60°).
//  - wc vorgegeben: Betrag und Phase des Reglers bei wc folgen aus der Strecke. PI hat damit genau zwei Gleichungen für
//    zwei Parameter; bei PID und PIDF gilt zusätzlich Ti = 4·Td (Nullstellen des Reglers wie bei Ziegler-Nichols), bei
//    PIDF ein Filter mit Tf = Td/10. Ist die Phasenreserve mit dem Reglertyp nicht erreichbar, nimmt der Regler die
//    nächste erreichbare Phase (der I-Anteil senkt die Phase um mindestens 1°) und die Reserve wird kleiner.
//  - wc nicht vorgegeben: unter allen wc mit der vollen Phasenreserve, stabilem Kreis und nur einem Durchtritt das mit dem
//    größten Ki (beste Ausregelung von Störungen), ohne I-Anteil das größte wc. Höchstens bis zur Bandbreite der Strecke
//    (−3 dB ohne Integratoren, mit 1,1 bzw. bei D-Anteil 2 multipliziert), für PID und PIDF zusätzlich höchstens eine
//    Überhöhung der Empfindlichkeit Ms = max |1/(1 + L)| von MaxMs.
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace MatPerfekt.Scripting
{
    /// <summary>Ergebnis von Pidtune: Parameter in Parallelform und Normalform, Kennwerte des offenen Kreises.</summary>
    public sealed record PidTuneResult(string Type, double Kp, double Ki, double Kd, double Tf, double CrossoverFrequency, double PhaseMargin, bool Stable)
    {
        /// <summary>Nachstellzeit Kp/Ki (unendlich ohne I-Anteil)</summary>
        public double Ti => Ki > 0 ? Kp / Ki : double.PositiveInfinity;
        /// <summary>Vorhaltzeit Kd/Kp</summary>
        public double Td => Kp != 0 ? Kd / Kp : 0;
        /// <summary>Filterfrequenz des D-Anteils N = 1/Tf in rad/s wie im Block PID (Kd·N·s/(s + N))</summary>
        public double N => Tf > 0 ? 1 / Tf : double.PositiveInfinity;
        /// <summary>
        /// Parameter für einen Block PID (Struktur parallel), etwa für Sim("modell", r.For("Regler")) oder
        /// Sim("modell", r.For("Regler").Append(("StopTime", 20)).ToArray()).
        /// </summary>
        public (string Name, object Value)[] For(string block) => BlockParameters().Select(p => ($"{block}.{p.Name}", p.Value)).ToArray();

        /// <summary>Parameter eines Blocks PID ohne Blocknamen (Struktur, Kp, Ki, Kd, I_aktiv, D_aktiv, N)</summary>
        public (string Name, object Value)[] BlockParameters()
        {
            var p = new List<(string, object)> { ("Struktur", 0.0), ("Kp", Kp), ("Ki", Ki), ("Kd", Kd), ("I_aktiv", Ki != 0 ? 1.0 : 0), ("D_aktiv", Kd != 0 ? 1.0 : 0) };
            if (Tf > 0) p.Add(("N", N));
            return p.ToArray();
        }
        /// <summary>Der Regler als Übertragungsfunktion. Ein PID ohne Filter ist nicht proper: nur für den Frequenzgang.</summary>
        public global::MatPerfekt.Scripting.Tf C
        {
            get
            {
                global::MatPerfekt.Scripting.Tf c = Kp;
                if (Ki != 0) c = c + new global::MatPerfekt.Scripting.Tf(new[] { Ki }, new[] { 1.0, 0 });
                if (Kd != 0) c = c + new global::MatPerfekt.Scripting.Tf(new[] { Kd, 0 }, Tf > 0 ? new[] { Tf, 1 } : new[] { 1.0 });
                return c;
            }
        }
        public static implicit operator global::MatPerfekt.Scripting.Tf(PidTuneResult r) => r.C;

        public override string ToString()
        {
            var parts = new List<string> { $"Kp = {Script.Num(Kp)}" };
            if (Ki != 0) parts.Add($"Ki = {Script.Num(Ki)}");
            if (Kd != 0) parts.Add($"Kd = {Script.Num(Kd)}");
            if (Tf != 0) parts.Add($"Tf = {Script.Num(Tf)}");
            var std = new List<string>();
            if (Ki != 0 && Kp != 0) std.Add($"Ti = {Script.Num(Ti)}");
            if (Kd != 0) std.Add($"Td = {Script.Num(Td)}");
            return $"  {Type}: {string.Join(", ", parts)}" + (std.Count > 0 ? $"  (Normalform: {string.Join(", ", std)})" : "") +
                   $"\n  Durchtritt {Script.Num(CrossoverFrequency)} rad/s, Phasenreserve {Script.Num(PhaseMargin)}°, {(Stable ? "stabil" : "INSTABIL")}";
        }
    }

    public static partial class Script
    {
        /// <summary>
        /// Der Regler c als PID in Parallelform, wenn er diese Form hat (Kp + Ki/s + Kd·s/(Tf·s + 1) mit Tf ≥ 0): Nenner 1, s,
        /// s + q oder s·(s + q) mit q &gt; 0 und passend kleiner Zähler. Sonst null.
        /// </summary>
        public static PidTuneResult PidOf(Lti c)
        {
            var t = c.ToTf();
            if (t.IsDiscrete || t.InputDelay > 0) return null;
            var den = Poly.Trim(t.Den); var num = Poly.Trim(t.Num);
            double lead = den[0];
            den = Poly.Scale(den, 1 / lead); num = Poly.Scale(num, 1 / lead);
            double[] Pad(double[] p, int n) => p.Length > n ? null : Enumerable.Repeat(0.0, n - p.Length).Concat(p).ToArray();
            double kp, ki = 0, kd = 0, tf = 0;
            bool integ = den.Length >= 2 && Math.Abs(den[^1]) < 1e-12 * den.Select(Math.Abs).Max();
            var rest = integ ? den.Take(den.Length - 1).ToArray() : den;   // Nenner ohne den Faktor s
            if (rest.Length == 1)
            {
                var n = Pad(num, integ ? 3 : 2);
                if (n == null) return null;
                if (integ) (kd, kp, ki) = (n[0], n[1], n[2]); else (kd, kp) = (n[0], n[1]);
            }
            else if (rest.Length == 2 && rest[1] > 0)
            {
                tf = 1 / rest[1];
                var n = Pad(Poly.Scale(num, tf), integ ? 3 : 2);
                if (n == null) return null;
                if (integ) { ki = n[2]; kp = n[1] - ki * tf; kd = n[0] - kp * tf; }
                else { kp = n[1]; kd = n[0] - kp * tf; }
            }
            else return null;
            double scale = Math.Max(Math.Abs(kp), Math.Max(Math.Abs(ki), Math.Abs(kd)));
            double Clean(double v) => Math.Abs(v) < 1e-12 * scale ? 0 : v;
            (kp, ki, kd) = (Clean(kp), Clean(ki), Clean(kd));
            if (kd == 0) tf = 0;
            string type = (kp != 0 ? "P" : "") + (ki != 0 ? "I" : "") + (kd != 0 ? "D" : "") + (tf > 0 ? "F" : "");
            return new PidTuneResult(type == "" ? "P" : type, kp, ki, kd, tf, double.NaN, double.NaN, true);
        }

        /// <summary>Größte Überhöhung der Empfindlichkeit beim automatischen Entwurf von PID und PIDF</summary>
        internal static double MaxMs = 1.6;

        /// <summary>
        /// Entwirft einen Regler für die Strecke (wie pidtune in MATLAB). type: "P", "I", "PI", "PD", "PID" oder "PIDF"
        /// (D-Anteil mit Filter). wc: gewünschte Durchtrittsfrequenz in rad/s, 0: automatisch. phaseMargin: gewünschte
        /// Phasenreserve in Grad. Ergebnis: Kp, Ki, Kd, Tf (Parallelform), Ti, Td, N (Normalform), C als Tf, Kennwerte.
        ///   var r = Pidtune(G, "PI");  Print(r);  var T = Feedback(r.C * G, 1);
        /// </summary>
        public static PidTuneResult Pidtune(Lti plant, string type = "PID", double wc = 0, double phaseMargin = 60)
        {
            if (plant == null) throw new ArgumentNullException(nameof(plant));
            if (plant.IsDiscrete) throw new ArgumentException("Pidtune: bisher nur zeitkontinuierliche Strecken (sonst erst D2c)");
            type = (type ?? "PID").ToUpperInvariant();
            if (type is not ("P" or "I" or "PI" or "PD" or "PID" or "PIDF")) throw new ArgumentException($"Pidtune: Reglertyp \"{type}\" gibt es nicht (P, I, PI, PD, PID, PIDF)");
            if (!(phaseMargin > 0 && phaseMargin < 90)) throw new ArgumentException("Pidtune: Phasenreserve zwischen 0 und 90°");
            if (!(wc >= 0) || double.IsInfinity(wc)) throw new ArgumentException("Pidtune: wc muss ≥ 0 sein (0: automatisch)");
            if (DcGain(plant) is var k0 && double.IsFinite(k0) && k0 < 0) throw new ArgumentException("Pidtune: Strecke mit negativer Verstärkung, erst mit −1 multiplizieren");

            // Phase der Strecke stetig (entfaltet) über einem Raster, das wc enthält
            var w = DefaultFrequencies(plant);
            w = Logspace(Math.Log10(w[0]) - 1, Math.Log10(w[^1]) + 1, 600);
            if (wc > 0) w = w.Append(wc).OrderBy(x => x).ToArray();
            var bode = BodeResponse(plant, w);

            var g = plant.ToTf();
            // Strecke bei beliebigem x: Phase stetig, an das Raster angelehnt
            (double Mag, double Phase) At(double x)
            {
                var h = Freqresp(plant, new[] { x })[0];
                double near = Interp(bode.W, bode.PhaseDeg, x), ph = h.Phase * 180 / Math.PI;
                ph += 360 * Math.Round((near - ph) / 360);
                return (h.Magnitude, ph);
            }
            // Automatisch nicht schneller als die Strecke selbst (ohne D-Anteil) bzw. doppelt so schnell (mit D-Anteil):
            // sonst wächst Ki bei Strecken erster und zweiter Ordnung ohne Grenze
            double cap = wc > 0 ? double.PositiveInfinity : PlantBandwidth(g) * (type.Contains('D') ? 2 : 1.1);
            PidTuneResult Design(double x, bool check)
            {
                if (check && x > cap) return null;
                var (mag, phiG) = At(x);
                double phiC = -180 + phaseMargin - phiG;
                var p = Gains(type, x, 1 / mag, phiC, out var achieved);
                if (p == null || (check && achieved < phiC - 1e-9)) return null;   // weniger Phasenreserve als verlangt
                var r = new PidTuneResult(type, p.Value.Kp, p.Value.Ki, p.Value.Kd, p.Value.Tf, x, double.NaN, true);
                if (check && (r.Kp < 0 || r.Ki < 0 || r.Kd < 0)) return null;
                return r;
            }
            bool Ok(PidTuneResult r)
            {
                if (r == null) return false;
                var loop = r.C * g; loop.InputDelay = plant.InputDelay;
                return Acceptable(loop, r, type);
            }
            double Score(PidTuneResult r) => r.Ki > 0 ? r.Ki : r.CrossoverFrequency;

            PidTuneResult best = null;
            if (wc > 0) best = Design(wc, false) ?? throw new InvalidOperationException($"Pidtune: Bei wc = {Num(wc)} rad/s geht kein {type}-Regler");
            else
            {
                int bi = -1;
                for (int i = 0; i < w.Length; i++)
                {
                    var r = Design(w[i], true);
                    if (r == null || (best != null && Score(r) <= Score(best)) || !Ok(r)) continue;
                    best = r; bi = i;
                }
                if (best == null) throw new InvalidOperationException($"Pidtune: kein stabiler {type}-Regler mit {Num(phaseMargin)}° Phasenreserve gefunden. Anderen Reglertyp oder wc vorgeben");
                // Verfeinern zwischen den Nachbarn im Raster
                double a = w[Math.Max(0, bi - 1)], b = w[Math.Min(w.Length - 1, bi + 1)];
                if (best.Ki > 0)
                {
                    double ScoreAt(double x) { var r = Design(x, true); return r != null && Ok(r) ? r.Ki : double.NegativeInfinity; }
                    for (int k = 0; k < 60; k++)
                    {
                        double m1 = a * Math.Pow(b / a, 0.382), m2 = a * Math.Pow(b / a, 0.618);
                        if (ScoreAt(m1) < ScoreAt(m2)) a = m1; else b = m2;
                    }
                }
                else
                {
                    a = w[bi];   // größtes wc: Grenze zum nächsten Rasterpunkt
                    for (int k = 0; k < 60; k++) { double mid = Math.Sqrt(a * b); if (Ok(Design(mid, true))) a = mid; else b = mid; }
                }
                if (Design(a, true) is { } fine && Ok(fine) && Score(fine) >= Score(best)) best = fine;
            }
            var l = best.C * g; l.InputDelay = plant.InputDelay;
            var m = Margin(l);
            return best with { CrossoverFrequency = double.IsNaN(m.Wcp) ? best.CrossoverFrequency : m.Wcp, PhaseMargin = m.Pm, Stable = ClosedLoopStable(l) };
        }

        /// <summary>Bandbreite der Strecke ohne Integratoren: |G| fällt auf 1/√2 des stationären Werts; unendlich, wenn nie</summary>
        private static double PlantBandwidth(Tf g)
        {
            var den = g.Den.ToList();
            while (den.Count > 1 && den[^1] == 0) den.RemoveAt(den.Count - 1);
            if (g.Num[^1] == 0) return double.PositiveInfinity;
            var h = new Tf(g.Num, den.ToArray());
            double k0 = Math.Abs(g.Num[^1] / den[^1]);
            var w = Logspace(-6, 6, 2400);
            var r = Freqresp(h, w);
            for (int i = 0; i < w.Length; i++) if (r[i].Magnitude < k0 / Math.Sqrt(2)) return w[i];
            return double.PositiveInfinity;
        }

        /// <summary>Stabil, nur ein Durchtritt (bei wc), bei PID/PIDF höchstens MaxMs</summary>
        private static bool Acceptable(Tf loop, PidTuneResult r, string type)
        {
            if (!ClosedLoopStable(loop)) return false;
            var w = Logspace(Math.Log10(r.CrossoverFrequency) - 3, Math.Log10(r.CrossoverFrequency) + 3, 300);
            var h = Freqresp(loop, w);
            int crossings = 0;
            for (int i = 1; i < h.Length; i++) if ((h[i - 1].Magnitude - 1) * (h[i].Magnitude - 1) < 0) crossings++;
            if (crossings > 1) return false;
            if (type is "PID" or "PIDF" && h.Max(z => 1 / (1 + z).Magnitude) > MaxMs) return false;
            return true;
        }

        private static bool ClosedLoopStable(Tf loop)
        {
            var l = loop.InputDelay > 0 ? Pade(loop, 5) : loop;
            var den = Poly.Add(l.Den, l.Num);
            return Poly.Roots(den).All(p => p.Real < -1e-9);
        }

        /// <summary>Reglerparameter mit |C(j·x)| = mag und arg C(j·x) = phi (Grad), soweit erreichbar; achieved: Phase des Reglers</summary>
        private static (double Kp, double Ki, double Kd, double Tf)? Gains(string type, double x, double mag, double phi, out double achieved)
        {
            achieved = phi;
            double Clamp(double v, double lo, double hi, ref double c) { c = Math.Clamp(v, lo, hi); return c; }
            double rad(double d) => d * Math.PI / 180;
            switch (type)
            {
                case "P": achieved = 0; return (mag, 0, 0, 0);
                case "I": achieved = -90; return (0, mag * x, 0, 0);
                case "PI":
                {
                    var p = Clamp(phi, -89, -1, ref achieved);
                    return (mag * Math.Cos(rad(p)), -x * mag * Math.Sin(rad(p)), 0, 0);
                }
                case "PD":
                {
                    var p = Clamp(phi, 0, 89, ref achieved);
                    return (mag * Math.Cos(rad(p)), 0, mag * Math.Sin(rad(p)) / x, 0);
                }
                default:
                {
                    // Kp·(1 + 1/(Ti·s) + Td·s/(Td/N·s + 1)) mit Ti = 4·Td; a = Td·x
                    bool filtered = type == "PIDF";
                    const double N = 10;
                    Complex Bracket(double a) => 1 + 1 / new Complex(0, 4 * a) + new Complex(0, a) / (filtered ? 1 + new Complex(0, a / N) : 1);
                    double Arg(double a) => Bracket(a).Phase * 180 / Math.PI;
                    double lo = 1e-6, hi = 1e6;
                    if (filtered)
                    {
                        // Phase steigt bis zu einem Höchstwert und fällt dann wieder: nur der steigende Ast
                        double a1 = 1e-3, a2 = 1e4;
                        for (int k = 0; k < 200; k++) { double m1 = a1 * Math.Pow(a2 / a1, 0.382), m2 = a1 * Math.Pow(a2 / a1, 0.618); if (Arg(m1) < Arg(m2)) a1 = m1; else a2 = m2; }
                        hi = Math.Sqrt(a1 * a2);
                    }
                    var p = Clamp(phi, Arg(lo) + 1, Arg(hi) - 1, ref achieved);
                    for (int k = 0; k < 200; k++) { double mid = Math.Sqrt(lo * hi); if (Arg(mid) < p) lo = mid; else hi = mid; }
                    double a = Math.Sqrt(lo * hi), td = a / x, kp = mag / Bracket(a).Magnitude;
                    return (kp, kp / (4 * td), kp * td, filtered ? td / N : 0);
                }
            }
        }
    }
}
