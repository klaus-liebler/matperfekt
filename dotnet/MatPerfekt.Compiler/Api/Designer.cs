// Interaktiver Reglerentwurf (wie pidTuner in MATLAB): Durchtrittsfrequenz und Phasenreserve mit Schiebereglern
// einstellen, Führungs- und Störsprung rechnen sofort nach, Kennwerte darunter. Der Entwurf kommt aus Pidtune; ein
// Taster schreibt ihn in einen Block PID des offenen Modells (Rückgängig geht).
//
//   PidTuner(G);                      // Strecke als Übertragungsfunktion
//   PidTuner(G, "PI", "Regler");      // mit Taster „In Block Regler übernehmen“
//   PidTuner("Regler");               // Strecke aus dem offenen Modell: linearisiert vom Ausgang des Blocks bis zu seinem Eingang
#nullable disable
using System;
using System.Linq;

namespace MatPerfekt.Scripting
{
    public static partial class Script
    {
        private static readonly string[] TunerTypes = { "PI", "PID", "PIDF", "P", "PD", "I" };

        /// <summary>
        /// Interaktiver PID-Entwurf für die Strecke (wie pidTuner). type: Reglertyp am Anfang (PI, PID, PIDF, P, PD, I).
        /// block: Name eines Blocks PID im offenen Modell; dann schreibt der Taster „In Block … übernehmen“ die Werte hinein.
        /// Gestrichelt bleibt der Startentwurf (Pidtune automatisch) zum Vergleich stehen.
        /// </summary>
        public static void PidTuner(Lti plant, string type = "PIDF", string block = null)
        {
            if (plant == null) throw new ArgumentNullException(nameof(plant));
            type = (type ?? "PIDF").ToUpperInvariant();
            if (!TunerTypes.Contains(type)) throw new ArgumentException($"PidTuner: Reglertyp \"{type}\" gibt es nicht ({string.Join(", ", TunerTypes)})");
            var g = plant.ToTf(); g.InputDelay = plant.InputDelay;
            var start = Pidtune(g, type);
            double w0 = start.CrossoverFrequency;
            var typ = Choice("Reglertyp", TunerTypes, type);
            var wc = Slider("Durchtritt ω_D", w0 / 30, w0 * 30, w0, "rad/s", Math.Max(2, 1 - (int)Math.Floor(Math.Log10(w0 / 30))), log: true);
            var pm = Slider("Phasenreserve φ_R", 20, 85, 60, "°", 0);
            PidTuneResult last = start;
            Button("Automatisch", () =>
            {
                var r = Pidtune(g, typ, 0, pm);
                if (r.CrossoverFrequency < wc.Min || r.CrossoverFrequency > wc.Max) wc.SetRange(r.CrossoverFrequency / 30, r.CrossoverFrequency * 30);
                wc.Value = r.CrossoverFrequency;
            });
            if (block != null) Button($"In Block {block} übernehmen", () =>
            {
                var m = CurrentModel();
                var b = m.Blocks.FirstOrDefault(x => x.Id == block) ?? throw new ArgumentException($"PidTuner: Block \"{block}\" ist im offenen Modell nicht (nur Blöcke der obersten Ebene)");
                if (b.Type is not ("PID" or "PIDT1")) throw new ArgumentException($"PidTuner: {block} ist ein Block {b.Type}, kein PID");
                foreach (var (name, value) in last.BlockParameters()) b[name] = value;
                Show(m);
                Print($"{block}: {string.Join(", ", last.BlockParameters().Skip(1).Select(p => $"{p.Name} = {Num(Convert.ToDouble(p.Value))}"))}");
            });

            Lti Closed(Tf c, bool disturbance)
            {
                // Mit Totzeit ist der geschlossene Kreis keine Übertragungsfunktion mehr: Padé 6. Ordnung für den Zeitbereich
                var s = g.InputDelay > 0 ? Pade(g, 6) : g;
                return disturbance ? Feedback(s, c) : Feedback(c * s, 1);
            }
            var t0 = Closed(start.C, false);
            var d0 = Closed(start.C, true);

            Interact(() =>
            {
                PidTuneResult r;
                try { r = Pidtune(g, typ, wc, pm); }
                catch (Exception e) { Readout("Entwurf", e.Message, false); return; }
                last = r;
                double tEnd = 15 / Math.Min(r.CrossoverFrequency, start.CrossoverFrequency) + 2 * g.InputDelay;
                var t = Linspace(0, tEnd, 800);
                var T = Closed(r.C, false);
                Subplot(2, 1, 1);
                Plot(t, StepResponse(t0, t).Y, "Start (Pidtune automatisch)", "dash", "#8b969e", 1.5);
                Plot(t, StepResponse(T, t).Y, $"{r.Type}, ω_D = {Num(r.CrossoverFrequency)} rad/s", null, "#0082c8");
                YLine(1);
                Title("Führungssprung"); XLabel("t in s");
                Subplot(2, 1, 2);
                Plot(t, StepResponse(d0, t).Y, "Start", "dash", "#8b969e", 1.5);
                Plot(t, StepResponse(Closed(r.C, true), t).Y, r.Type, null, "#d96a00");
                YLine(0);
                Title("Störsprung am Streckeneingang"); XLabel("t in s");

                Readout("K_P", r.Kp, "", 4);
                if (r.Ki != 0) Readout("K_I", r.Ki, "1/s", 4);
                if (r.Kd != 0) Readout("K_D", r.Kd, "s", 4);
                if (r.Tf != 0) Readout("T_f", r.Tf, "s", 4);
                if (r.Ki != 0 && r.Kp != 0) Readout("T_I", r.Ti, "s", 3);
                if (r.Kd != 0) Readout("T_D", r.Td, "s", 3);
                Readout("Phasenreserve", r.PhaseMargin, "°", 1, r.PhaseMargin >= pm - 0.5);
                Readout("Stabil", r.Stable ? "ja" : "nein", r.Stable);
                if (r.Stable)
                {
                    var info = StepInfo(T);
                    Readout("Anstiegszeit", info.RiseTime, "s", 2);
                    Readout("Ausregelzeit (2 %)", info.SettlingTime, "s", 2);
                    Readout("Überschwingen", info.Overshoot, "%", 1);
                }
            });
        }

        /// <summary>
        /// Interaktiver PID-Entwurf für einen Block PID im offenen Modell: Die Strecke kommt aus Linearize vom Ausgang des
        /// Blocks bis zu dem Signal an seinem Eingang (Kreis dort aufgeschnitten, Gegenkopplung über einen Summierer).
        /// </summary>
        public static void PidTuner(string block, string type = "PIDF") => PidTuner(PlantOf(block, "PidTuner"), type, block);

        /// <summary>Strecke für den Regler block im offenen Modell: vom Ausgang des Blocks bis zum Signal an seinem Eingang</summary>
        private static Tf PlantOf(string block, string tool)
        {
            var m = CurrentModel();
            var b = m.Blocks.FirstOrDefault(x => x.Id == block) ?? throw new ArgumentException($"{tool}: Block \"{block}\" ist im offenen Modell nicht (nur Blöcke der obersten Ebene)");
            var src = m.SourceOf(block) ?? throw new ArgumentException($"{tool}: Eingang von {block} ist nicht verbunden");
            var signal = src.Index == 0 ? src.Block.Id : $"{src.Block.Id}:{src.Index}";
            // Vom Reglerausgang zur Regelabweichung e = w − y: −G
            var lin = Linearize(m, block, signal, openInput: true);
            var g = -1.0 * Tf(lin);
            g.InputDelay = lin.InputDelay;
            if (g.Num.All(v => v == 0)) throw new InvalidOperationException($"{tool}: Der Ausgang von {block} wirkt nicht auf {signal} zurück");
            double k = DcGain(g);
            if (double.IsFinite(k) && k < 0)
            {
                g = Tf(lin);
                Print($"Hinweis: {signal} wächst mit dem Ausgang von {block} (Mitkopplung?). Entworfen wird für die Strecke ohne Vorzeichenwechsel.");
            }
            Print($"Strecke von {block} bis {signal}:");
            Print(g);
            return g;
        }

    }
}
