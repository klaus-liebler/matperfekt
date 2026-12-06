// Interaktiver Reglerentwurf an der Wurzelortskurve (wie sisotool/controlSystemDesigner in MATLAB). Neben dem Skript:
//  - Wurzelortskurve des offenen Kreises K·C(s)·G(s) mit Linien gleicher Dämpfung ζ und Eigenfrequenz ωn,
//  - ein Pol des geschlossenen Kreises zum Ziehen (setzt K, bleibt auf der Kurve), K auch als Schieber,
//  - Nullstellen und Pole des Reglers zum Hinzufügen und Ziehen (auf der reellen Achse reell, darüber ein konjugiertes Paar),
//    dazu ein Integrator zum Ein- und Ausschalten,
//  - Vorgaben für Überschwingen und Ausregelzeit als schraffierte verbotene Bereiche,
//  - Bode des offenen Kreises mit Reserven und die Sprungantwort des geschlossenen Kreises,
//  - „In Block … übernehmen“: als PID (wenn der Regler die Form hat) oder als Transfer Fcn.
//
//   SisoTool(G);                     Strecke, Regler am Anfang C = 1
//   SisoTool(G, C, "Regler");        mit Startregler und Taster für den Block im offenen Modell
//   SisoTool("Regler");              Strecke und Regler aus dem offenen Modell
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace MatPerfekt.Scripting
{
    public static partial class Script
    {
        private sealed class Singularity
        {
            public Handle H; public bool IsPole;
        }

        /// <summary>
        /// Interaktiver Entwurf an der Wurzelortskurve (wie sisotool). plant: Strecke; compensator: Regler am Anfang
        /// (null: C = 1); block: Name eines Blocks im offenen Modell für den Taster „In Block … übernehmen“.
        /// </summary>
        public static void SisoTool(Lti plant, Lti compensator = null, string block = null)
        {
            if (plant == null) throw new ArgumentNullException(nameof(plant));
            if (plant.IsDiscrete) throw new ArgumentException("SisoTool: bisher nur zeitkontinuierliche Strecken");
            var g = plant.ToTf(); g.InputDelay = plant.InputDelay;
            var gl = g.InputDelay > 0 ? Pade(g, 3) : new Tf(g.Num, g.Den);
            var gStep = g.InputDelay > 0 ? Pade(g, 6) : gl;
            if (g.InputDelay > 0) Print($"Hinweis: Die Totzeit {Num(g.InputDelay)} s nähert in der Wurzelortskurve Padé 3. Ordnung; Bode rechnet sie exakt.");

            // Regler am Anfang: K·Π(s − z)/Π(s − p), Integrator getrennt
            double k0 = 1, sign = 1;
            var startZeros = new List<Complex>(); var startPoles = new List<Complex>(); bool startInteg = false;
            if (compensator != null)
            {
                var c = compensator.ToTf();
                if (c.IsDiscrete) throw new ArgumentException("SisoTool: Regler muss zeitkontinuierlich sein");
                startZeros = Zero(c).ToList(); startPoles = Pole(c).ToList();
                int i0 = startPoles.FindIndex(p => Complex.Abs(p) < 1e-9);
                if (i0 >= 0) { startInteg = true; startPoles.RemoveAt(i0); }
                var n = Poly.Trim(c.Num); var d = Poly.Trim(c.Den);
                k0 = n[0] / d[0];
                if (k0 < 0) { sign = -1; k0 = -k0; }
                if (k0 == 0) k0 = 1;
            }
            double scale = Pole(gl).Concat(Zero(gl)).Concat(startZeros).Concat(startPoles).Select(Complex.Abs).Where(v => v > 1e-9).DefaultIfEmpty(1).Max();
            double wref = Math.Exp(Pole(gl).Select(Complex.Abs).Where(v => v > 1e-9).Select(v => Math.Log(v)).DefaultIfEmpty(0).Average());

            var list = new List<Singularity>();
            int nz = 0, np = 0;
            Singularity Add(bool isPole, Complex at)
            {
                var name = isPole ? $"Reglerpol {++np}" : $"Reglernullstelle {++nz}";
                var h = Handle(name, at.Real, Math.Abs(at.Imaginary), isPole ? "#7a3db8" : "#2e8b57");
                h.YMin = 0;
                var s = new Singularity { H = h, IsPole = isPole };
                list.Add(s);
                return s;
            }
            foreach (var z in startZeros.Where(z => z.Imaginary >= -1e-12)) Add(false, z);
            foreach (var p in startPoles.Where(p => p.Imaginary >= -1e-12)) Add(true, p);

            var kSlider = Slider("Verstärkung K", k0 / 1000, k0 * 1000, k0, "", Math.Max(3, 4 - (int)Math.Floor(Math.Log10(k0))), log: true);
            var integ = Toggle("Integrator 1/s", startInteg);
            var osMax = Slider("Überschwingen höchstens", 0, 60, 0, "%", 0);
            double tsTop = Math.Max(0.01, Math.Round(40 / wref, 2));
            var tsMax = Slider("Ausregelzeit höchstens", 0, tsTop, 0, "s", Math.Max(1, 2 - (int)Math.Floor(Math.Log10(tsTop))));
            var pol = Handle("Pol des Regelkreises", 0, 0, "#c62828");
            pol.YMin = 0;
            Button("Nullstelle +", () => Add(false, new Complex(-scale * 0.5, 0)));
            Button("Pol +", () => Add(true, new Complex(-scale * 2, 0)));
            Button("Letzte entfernen", () => { if (list.Count > 0) list.RemoveAt(list.Count - 1); });

            Tf current = null;   // K·C(s), zuletzt gezeichnet
            if (block != null) Button($"In Block {block} übernehmen", () =>
            {
                if (current == null) throw new InvalidOperationException("SisoTool: noch kein gültiger Regler");
                var m = CurrentModel();
                var b = m.Blocks.FirstOrDefault(x => x.Id == block) ?? throw new ArgumentException($"SisoTool: Block \"{block}\" ist im offenen Modell nicht (nur Blöcke der obersten Ebene)");
                var pid = PidOf(current);
                if (pid != null && b.Type is "PID")
                {
                    foreach (var (name, value) in pid.BlockParameters()) b[name] = value;
                    Print($"{block}: {string.Join(", ", pid.BlockParameters().Skip(1).Select(p => $"{p.Name} = {Num(Convert.ToDouble(p.Value))}"))}");
                }
                else
                {
                    if (Poly.Trim(current.Num).Length > Poly.Trim(current.Den).Length) throw new InvalidOperationException("SisoTool: Der Regler hat mehr Nullstellen als Pole und lässt sich nicht als Block rechnen. Einen Pol hinzufügen");
                    m.Replace(block, "TransferFcn", new { Zaehler = Poly.Trim(current.Num), Nenner = Poly.Trim(current.Den) });
                    Print($"{block} ist jetzt eine Transfer Fcn: {PolyString(Poly.Trim(current.Num))} / {PolyString(Poly.Trim(current.Den))}");
                }
                Show(m);
            });

            double lastX = double.NaN, lastY = double.NaN;
            string locusKey = null; RootLocusResult locus = null;
            double snap = 0.02 * scale;
            IEnumerable<Complex> Roots(bool poles) => list.Where(s => s.IsPole == poles).SelectMany(s =>
                s.H.Y > snap ? new[] { new Complex(s.H.X, s.H.Y), new Complex(s.H.X, -s.H.Y) } : new[] { new Complex(s.H.X, 0) });

            Interact(() =>
            {
                foreach (var s in list) if (s.H.Y <= snap) s.H.Y = 0;   // auf der Achse einrasten
                var zs = Roots(false).ToList();
                var ps = Roots(true).ToList();
                if (integ) ps.Add(0);
                var c1 = new Tf(Poly.Scale(Poly.FromRoots(zs), sign), Poly.FromRoots(ps));
                var l1 = c1 * gl;
                if (Poly.Trim(l1.Num).Length > Poly.Trim(l1.Den).Length) { Readout("Regler", "Kreis hat mehr Nullstellen als Pole: einen Pol hinzufügen", false); current = null; return; }

                // Gezogener Pol: K aus der Betragsbedingung, der Pol rastet auf der Kurve ein
                double K = kSlider;
                bool dragged = !double.IsNaN(lastX) && (pol.X != lastX || pol.Y != lastY);
                var target = new Complex(pol.X, pol.Y);
                if (dragged)
                {
                    K = Rlocfind(l1, target).K;
                    if (K < kSlider.Min || K > kSlider.Max) kSlider.SetRange(K / 1000, K * 1000);
                    kSlider.Value = K;
                    K = kSlider.Value;
                }
                var cl = ClosedPoles(l1, K);
                Complex shown;
                if (dragged || !double.IsNaN(lastX)) shown = cl.OrderBy(p => Complex.Abs(new Complex(p.Real, Math.Abs(p.Imaginary)) - (dragged ? target : new Complex(lastX, lastY)))).First();
                else shown = cl.OrderByDescending(p => p.Real).ThenByDescending(p => p.Imaginary).First();
                (pol.X, pol.Y) = (shown.Real, Math.Abs(shown.Imaginary));
                (lastX, lastY) = (pol.X, pol.Y);
                current = K * c1;

                // ---- Wurzelortskurve ----
                var key = string.Join(";", zs.Concat(new[] { Complex.NaN }).Concat(ps).Select(z => $"{z.Real:R},{z.Imaginary:R}"));
                if (key != locusKey) { locus = RlocusData(l1); locusKey = key; }
                var olp = Pole(l1); var olz = Zero(l1);
                double R = 1.3 * olp.Concat(olz).Concat(cl).Select(Complex.Abs).Where(double.IsFinite).DefaultIfEmpty(1).Max();
                if (!(R > 0)) R = 1;
                double right = Math.Max(0.3 * R, olp.Concat(cl).Select(p => p.Real).DefaultIfEmpty(0).Max() + 0.15 * R);
                Subplot(4, 2, new[] { 1, 2, 3, 4 });
                const string forbidden = "rgba(217,106,0,0.14)";
                double zeta = osMax > 0 ? -Math.Log(osMax / 100) / Math.Sqrt(Math.PI * Math.PI + Math.Pow(Math.Log(osMax / 100), 2)) : 0;
                double sigma = tsMax > 0 ? 4 / tsMax : 0;
                if (zeta > 0)
                {
                    double tan = Math.Sqrt(1 - zeta * zeta) / zeta;
                    var xs = Linspace(-R * 1.5, 0, 60);
                    Fill(xs, xs.Select(x => -x * tan).ToArray(), xs.Select(_ => 1.5 * R).ToArray(), forbidden);
                    Fill(xs, xs.Select(_ => -1.5 * R).ToArray(), xs.Select(x => x * tan).ToArray(), forbidden);
                }
                if (zeta > 0 || sigma > 0) XBand(-sigma, 2 * right, forbidden);
                // Linien gleicher Dämpfung und gleicher Eigenfrequenz
                foreach (var z in new[] { 0.2, 0.4, 0.6, 0.8 })
                {
                    double x = -1.5 * R * z, y = 1.5 * R * Math.Sqrt(1 - z * z);
                    Plot(new[] { 0, x }, new[] { 0, y }, null, "dash", "#c3ccd3", 1);
                    Plot(new[] { 0, x }, new[] { 0, -y }, null, "dash", "#c3ccd3", 1);
                }
                double step = Nice(R / 3);
                var phi = Linspace(Math.PI / 2, 1.5 * Math.PI, 60);
                for (double wn = step; wn < 1.5 * R; wn += step)
                    Plot(phi.Select(a => wn * Math.Cos(a)).ToArray(), phi.Select(a => wn * Math.Sin(a)).ToArray(), null, "dash", "#dde3e7", 1);
                XLine(0, null, "#8b969e"); YLine(0, null, "#8b969e");
                for (int j = 0; j < locus.Branches; j++)
                    Plot(locus.Poles.Select(b => b[j].Real).ToArray(), locus.Poles.Select(b => b[j].Imaginary).ToArray(), j == 0 ? "Wurzelortskurve" : null, null, "#0082c8", 1.5);
                var plantPoles = Pole(gl); var plantZeros = Zero(gl);
                if (plantPoles.Length > 0) Plot(plantPoles.Select(p => p.Real).ToArray(), plantPoles.Select(p => p.Imaginary).ToArray(), "Pole der Strecke", "x", "#37474f");
                if (plantZeros.Length > 0) Plot(plantZeros.Select(p => p.Real).ToArray(), plantZeros.Select(p => p.Imaginary).ToArray(), "Nullstellen der Strecke", "o", "#37474f");
                if (integ) Point(0, 0, null, "#7a3db8", "x", "Integrator");
                foreach (var s in list)
                {
                    Draw(s.H);
                    if (s.H.Y > snap) Point(s.H.X, -s.H.Y, null, s.H.Color, s.IsPole ? "x" : "o");
                }
                Plot(cl.Select(p => p.Real).ToArray(), cl.Select(p => p.Imaginary).ToArray(), "Pole des Regelkreises", "o", "#c62828");
                Draw(pol);
                Axis(-R, right, -R, R);
                Title($"Wurzelortskurve, K = {Num(K)}"); XLabel("Re in 1/s"); YLabel("Im in 1/s");

                // ---- Bode des offenen Kreises ----
                var L = current * g; L.InputDelay = g.InputDelay;
                var bode = BodeResponse(L);
                var mg = Margin(L);
                Subplot(4, 2, 5);
                Plot(bode.W, bode.Mag.Select(v => 20 * Math.Log10(v)).ToArray(), null, null, "#0082c8");
                Labels(xscale: "log"); YLine(0);
                if (double.IsFinite(mg.Wcp)) XLine(mg.Wcp, null, "#8b969e");
                Title($"|L|, Amplitudenreserve {(double.IsFinite(mg.Gm) ? Num(20 * Math.Log10(mg.Gm)) + " dB" : "∞")}"); YLabel("|L| in dB");
                Subplot(4, 2, 6);
                Plot(bode.W, bode.PhaseDeg, null, null, "#0082c8");
                Labels(xscale: "log"); YLine(-180);
                if (double.IsFinite(mg.Wcp)) XLine(mg.Wcp, null, "#8b969e");
                Title($"Phasenreserve {(double.IsFinite(mg.Pm) ? Num(mg.Pm) + "°" : "–")}"); YLabel("φ in °"); XLabel("ω in rad/s");

                // ---- Sprungantwort ----
                bool stable = cl.All(p => p.Real < 0);
                bool properC = zs.Count <= ps.Count;
                Subplot(4, 2, new[] { 7, 8 });
                StepInfoResult info = null;
                if (properC)
                {
                    var T = Feedback(current * gStep, 1);
                    double slow = stable ? cl.Max(p => p.Real) : -wref;
                    double tEnd = Math.Clamp(8 / Math.Max(1e-6, -slow), 1e-3, 1e5) + 2 * g.InputDelay;
                    if (tsMax > 0) tEnd = Math.Max(tEnd, 1.3 * tsMax);
                    var t = Linspace(0, tEnd, 800);
                    var y = StepResponse(T, t).Y;
                    if (!stable) y = y.Select(v => Math.Clamp(v, -10, 10)).ToArray();
                    Plot(t, y, null, null, "#c62828");
                    YLine(1);
                    if (osMax > 0) YLine(1 + osMax / 100, $"{Num(osMax)} %", "#d96a00");
                    if (tsMax > 0) XLine(tsMax, null, "#d96a00");
                    if (stable) info = StepInfo(T);
                }
                Title(properC ? "Führungssprung" : "Führungssprung: Regler nicht realisierbar (mehr Nullstellen als Pole)"); XLabel("t in s");

                // ---- Kennwerte ----
                Readout("K", K, "", 4);
                Readout("C(s)", $"{Num(K * sign)} · ({PolyString(Poly.FromRoots(zs))}) / ({PolyString(Poly.FromRoots(ps))})");
                Readout("Stabil", stable ? "ja" : "nein", stable);
                if (shown.Imaginary != 0 || shown.Real != 0)
                {
                    double wn = Complex.Abs(shown), z = -shown.Real / wn;
                    Readout("ζ (gezogener Pol)", z, "", 3);
                    Readout("ω_n", wn, "rad/s", 3);
                }
                Readout("Phasenreserve", mg.Pm, "°", 1);
                if (info != null)
                {
                    Readout("Überschwingen", info.Overshoot, "%", 1, osMax > 0 ? info.Overshoot <= osMax + 0.05 : null);
                    Readout("Ausregelzeit (2 %)", info.SettlingTime, "s", 3, tsMax > 0 ? info.SettlingTime <= tsMax : null);
                }
                if (osMax > 0 || tsMax > 0)
                {
                    bool ok = cl.All(p => p.Real < -sigma + 1e-12 && (zeta == 0 || -p.Real >= zeta * Complex.Abs(p) - 1e-12));
                    Readout("Pole im erlaubten Bereich", ok ? "ja" : "nein", ok);
                }
                var pid = PidOf(current);
                Readout("Als PID", pid == null ? "nein" : pid.Type);
            });
        }

        /// <summary>1, 2 oder 5 mal einer Zehnerpotenz, nicht größer als x</summary>
        private static double Nice(double x)
        {
            if (!(x > 0)) return 1;
            double e = Math.Pow(10, Math.Floor(Math.Log10(x))), f = x / e;
            return (f >= 5 ? 5 : f >= 2 ? 2 : 1) * e;
        }

        /// <summary>
        /// SisoTool für einen Regler im offenen Modell: Strecke per Linearize vom Ausgang des Blocks bis zu seinem Eingang,
        /// Startregler aus den Parametern des Blocks (PID oder Transfer Fcn).
        /// </summary>
        public static void SisoTool(string block)
        {
            var g = PlantOf(block, "SisoTool");
            var b = CurrentModel()[block];
            Tf c = null;
            try { c = ControllerOf(b); }
            catch (Exception e) { Print($"Hinweis: Regler aus {block} nicht übernommen ({e.Message}), Start mit C = 1"); }
            SisoTool(g, c, block);
        }

        /// <summary>Übertragungsfunktion eines Blocks PID oder TransferFcn aus seinen Parametern</summary>
        private static Tf ControllerOf(BlockRef b)
        {
            double P(string name, double def) => !b.Params.TryGetValue(name, out var v) ? def : v is double d ? d
                : throw new InvalidOperationException($"{name} ist ein Ausdruck");
            switch (b.Type)
            {
                case "PID":
                {
                    double kp = P("Kp", 2), ki, kd;
                    if (P("Struktur", 0) == 1) { double tn = P("Tn", 1); ki = tn > 0 ? kp / tn : 0; kd = kp * P("Tv", 0); }
                    else { ki = P("Ki", 1); kd = P("Kd", 0); }
                    if (P("I_aktiv", 1) == 0) ki = 0;
                    if (P("D_aktiv", 1) == 0) kd = 0;
                    double n = P("N", 100);
                    Tf c = kp;
                    if (ki != 0) c = c + new Tf(new[] { ki }, new[] { 1.0, 0 });
                    if (kd != 0) c = c + new Tf(new[] { kd * n, 0 }, new[] { 1.0, n });
                    return c;
                }
                case "TransferFcn":
                    if (b.Params.TryGetValue("Zaehler", out var z) && z is double[] num && b.Params.TryGetValue("Nenner", out var d) && d is double[] den) return new Tf(num, den);
                    throw new InvalidOperationException("Zähler/Nenner sind Ausdrücke");
                default: throw new InvalidOperationException($"Block {b.Type} ist kein PID und keine Transfer Fcn");
            }
        }
    }
}
