// Fenster MPC Designer (wie der MPC Designer der Toolbox): Horizonte, Gewichte und Grenzen mit Reglern einstellen, Führungs-
// und Störsprung im geschlossenen Kreis ansehen, den Regler ins Workspace, als Code oder als Block ins offene Modell.
//
//   MpcDesigner(G);          // Strecke aus dem Workspace, Abtastzeit aus den Polen
//   MpcDesigner(G, 0.05);    // mit fester Abtastzeit
#nullable disable
using System;
using System.Globalization;
using System.Linq;

namespace MatPerfekt.Scripting
{
    public static partial class Script
    {
        /// <summary>
        /// Interaktiver MPC-Entwurf für eine Strecke mit einem Ein- und Ausgang. ts = 0: ein Zehntel der kleinsten Zeitkonstante
        /// (aus dem schnellsten Pol). Gezeigt wird der Sollwertsprung auf 1, auf Wunsch ab der Hälfte eine Störung −0,2 am Ausgang;
        /// die Grenzen beziehen sich auf den Verlauf ohne Grenzen (u_max als Anteil des größten freien u).
        /// </summary>
        public static void MpcDesigner(Lti plant, double ts = 0)
        {
            if (plant == null) throw new ArgumentNullException(nameof(plant));
            if (ts <= 0) ts = plant.IsDiscrete ? plant.Ts : SuggestTs(plant);
            var probe = new Mpc(plant, ts, 20, 3);
            double tEnd = 60 * ts;
            var free = probe.Sim(tEnd, 1);
            double uFree = Math.Max(free.U.Max(Math.Abs), 1e-9);
            double duFree = Math.Max(free.U.Zip(free.U.Skip(1), (a, b) => Math.Abs(b - a)).Prepend(Math.Abs(free.U[0])).Max(), 1e-9);

            var p = Slider("Prädiktionshorizont p", 2, 60, 20, "Schritte", 0);
            var m = Slider("Stellhorizont m", 1, 10, 3, "Schritte", 0);
            var wdu = Slider("Gewicht Δu", 1e-3, 10, 0.1, "", 3, log: true);
            var dist = Toggle("Störsprung am Ausgang");
            var limU = Toggle("u begrenzen");
            var uMax = Slider("u_max", uFree / 20, uFree, uFree / 2, "", Digits(uFree / 20));
            var limDu = Toggle("Δu begrenzen");
            var duMax = Slider("Δu_max", duFree / 50, duFree, duFree / 5, "", Digits(duFree / 50));
            var limY = Toggle("y ≤ 1,02 (weich)");
            Mpc last = null;

            Mpc Build()
            {
                int pp = (int)Math.Round(p.Value);
                var c = new Mpc(plant, ts, pp, Math.Min((int)Math.Round(m.Value), pp)) { RateWeight = wdu };
                if (limU) { c.UMax = uMax; c.UMin = -uMax; }
                if (limDu) { c.DuMax = duMax; c.DuMin = -duMax; }
                if (limY) c.YMax = 1.02;
                return c;
            }
            Button("Ins Workspace", () =>
            {
                Workspace.Assign("mpcobj", last ?? Build());
                Print("mpcobj steht im Workspace (Mpc)");
            });
            Button("Als Code", () => Print(Code(last ?? Build())));
            Button("Als Block", () =>
            {
                var c = last ?? Build();
                var g = c.Model.ToTf();
                var cm = CurrentModel();
                var lim = (double v) => double.IsInfinity(v) ? Array.Empty<double>() : new[] { v };
                cm.Add("Mpc", new
                {
                    Zaehler = g.Num, Nenner = g.Den, Modell = 1, p = c.PredictionHorizon, m = c.ControlHorizon,
                    GewichtY = c.OutputWeight, GewichtDu = c.RateWeight, GewichtU = c.InputWeight,
                    UMin = lim(c.UMin), UMax = lim(c.UMax), DuMin = lim(c.DuMin), DuMax = lim(c.DuMax), YMin = lim(c.YMin), YMax = lim(c.YMax),
                    Abtastzeit = c.Ts,
                }, "MPC");
                Show(cm);
                Print("Block MPC im Modell eingefügt (Eingänge y und r, noch nicht verbunden)");
            });

            Interact(() =>
            {
                uMax.Enabled = limU; duMax.Enabled = limDu;
                Mpc c;
                try { c = Build(); }
                catch (ArgumentException e) { Readout("Entwurf", e.Message, false); return; }
                last = c;
                var s = c.Sim(tEnd, t => 1, null, dist ? t => t >= tEnd / 2 ? -0.2 : 0 : null);
                Subplot(2, 1, 1);
                Plot(free.T, free.Y, "Start (p = 20, m = 3, ohne Grenzen)", "dash", "#8b969e", 1.5);
                Plot(s.T, s.Y, "y", null, "#0082c8");
                YLine(1);
                if (limY) YLine(1.02, "y_max", "#d96a00");
                Title("Regelgröße"); XLabel("t in s");
                Subplot(2, 1, 2);
                // u hält über die Abtastzeit: als Treppe zeichnen
                var tu = s.T.SelectMany((t, k) => k == 0 ? new[] { t } : new[] { t, t }).ToArray();
                var uu = s.U.SelectMany((u, k) => k == s.U.Length - 1 ? new[] { u } : new[] { u, u }).ToArray();
                Plot(tu, uu, "u", null, "#d96a00");
                if (limU) { YLine(uMax, "u_max", "#d96a00"); YLine(-uMax, null, "#d96a00"); }
                Title("Stellgröße"); XLabel("t in s");

                Readout("Abtastzeit", c.Ts, "s", 4);
                Readout("Überschwingen", 100 * s.Y.Take(s.Y.Length / 2).Max(y => y - 1) is var o && o > 0 ? o : 0, "%", 1);
                double settle = SettleTime(s.T, s.Y, dist ? s.Y.Length / 2 : s.Y.Length);
                Readout("Ausregelzeit (2 %)", double.IsNaN(settle) ? "nicht in der Zeit" : $"{Num(Math.Round(settle, 3))} s", !double.IsNaN(settle));
                Readout("größtes |u|", s.U.Max(Math.Abs), "", 3);
                Readout("Bleibende Abweichung", Math.Abs(1 - s.Y[^1]), "", 4, Math.Abs(1 - s.Y[^1]) < 0.01);
                Readout("QP", c.Status == 1 ? "gelöst" : "Grenzen widersprechen sich", c.Status == 1);
            });
        }

        private static int Digits(double step) => Math.Max(1, Math.Min(6, 2 - (int)Math.Floor(Math.Log10(step))));

        private static double SettleTime(double[] t, double[] y, int end)
        {
            // letzter Zeitpunkt (bis end) außerhalb ±2 % um 1, danach drin
            int last = -1;
            for (int k = 0; k < end; k++) if (Math.Abs(y[k] - 1) > 0.02) last = k;
            return last >= end - 1 ? double.NaN : last < 0 ? 0 : t[last + 1];
        }

        /// <summary>Abtastzeit für den MPC: ein Zehntel der kleinsten Zeitkonstante (schnellster Pol ≠ 0), sonst 0,1 s.</summary>
        private static double SuggestTs(Lti plant)
        {
            var fast = Pole(plant).Select(z => z.Magnitude).Where(v => v > 1e-9).DefaultIfEmpty(0).Max();
            if (fast == 0) return 0.1;
            double ts = 0.1 / fast, e = Math.Pow(10, Math.Floor(Math.Log10(ts)));
            return new[] { 1, 2, 5, 10 }.Select(f => f * e).Last(v => v <= ts * 1.0001);   // auf 1, 2, 5 abrunden
        }

        private static string Code(Mpc c)
        {
            string F(double v) => v.ToString("R", CultureInfo.InvariantCulture);
            var lines = new System.Collections.Generic.List<string> { $"var mpcobj = new Mpc(G, {F(c.Ts)}, {c.PredictionHorizon}, {c.ControlHorizon}) {{ RateWeight = {F(c.RateWeight)}" };
            if (!double.IsInfinity(c.UMax)) lines[0] += $", UMin = {F(c.UMin)}, UMax = {F(c.UMax)}";
            if (!double.IsInfinity(c.DuMax)) lines[0] += $", DuMin = {F(c.DuMin)}, DuMax = {F(c.DuMax)}";
            if (!double.IsInfinity(c.YMax)) lines[0] += $", YMax = {F(c.YMax)}";
            lines[0] += " };   // G: die Strecke";
            return string.Join("\n", lines);
        }
    }
}
