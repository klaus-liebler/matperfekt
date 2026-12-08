// System-Analysator (wie linearSystemAnalyzer bzw. ltiview): mehrere Systeme in bis zu vier Diagrammen nebeneinander,
// Diagrammart je Feld wählbar, Systeme ein- und ausblendbar, Kennwerte (Sprungantwort, Stabilitätsreserven) darunter.
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;

namespace MatPerfekt.Scripting
{
    public static partial class Script
    {
        /// <summary>Diagrammarten des System-Analysators; „—“ lässt ein Feld leer.</summary>
        public static readonly string[] AnalyzerPlots =
            ["Sprungantwort", "Impulsantwort", "Bode-Betrag", "Bode-Phase", "Nyquist", "Nichols", "Pol-Nullstellen", "—"];

        /// <summary>System-Analysator mit Sprungantwort und Bode-Betrag.</summary>
        public static void LinearSystemAnalyzer(params Lti[] systems) => LinearSystemAnalyzer(["Sprungantwort", "Bode-Betrag"], systems);

        /// <summary>
        /// System-Analysator (wie linearSystemAnalyzer): plots wählt die Diagramme der bis zu vier Felder (siehe AnalyzerPlots),
        /// die Felder lassen sich danach in der Oberfläche umstellen. Nur Systeme mit einem Eingang und einem Ausgang.
        /// </summary>
        public static void LinearSystemAnalyzer(string[] plots, params Lti[] systems)
        {
            if (systems == null || systems.Length == 0) throw new ArgumentException("LinearSystemAnalyzer: kein System angegeben");
            if (plots == null || plots.Length == 0 || plots.Length > 4) throw new ArgumentException("LinearSystemAnalyzer: ein bis vier Diagramme");
            foreach (var p in plots)
                if (!AnalyzerPlots.Contains(p)) throw new ArgumentException($"LinearSystemAnalyzer: Diagramm \"{p}\" gibt es nicht ({string.Join(", ", AnalyzerPlots)})");
            for (int i = 0; i < systems.Length; i++)
                if (systems[i] is Ss m && !m.IsSiso)
                    throw new ArgumentException($"LinearSystemAnalyzer: {Label(systems[i], i, systems.Length)} hat {m.Ny} Ausgänge und {m.Nu} Eingänge; einen Kanal wählen, z. B. sys[0, 1]");

            var fields = Enumerable.Range(0, 4).Select(k => Choice($"Feld {k + 1}", AnalyzerPlots, k < plots.Length ? plots[k] : "—")).ToArray();
            var names = systems.Select((s, i) => Label(s, i, systems.Length)).ToArray();
            var shown = systems.Length > 1 ? names.Select(n => Toggle(n, true)).ToArray() : null;

            Interact(() =>
            {
                var on = Enumerable.Range(0, systems.Length).Where(i => shown == null || shown[i]).ToArray();
                var chosen = fields.Select(f => (string)f).Where(f => f != "—").ToArray();
                if (chosen.Length == 0 || on.Length == 0) { Readout("Hinweis", on.Length == 0 ? "kein System eingeblendet" : "kein Diagramm gewählt"); return; }
                int cols = chosen.Length == 1 ? 1 : 2, rows = chosen.Length <= 2 ? 1 : 2;
                var sys = on.Select(i => systems[i]).ToArray();
                var label = on.Select(i => names[i]).ToArray();
                for (int k = 0; k < chosen.Length; k++)
                {
                    Subplot(rows, cols, k + 1, chosen[k]);
                    AnalyzerPanel(chosen[k], sys, label);
                }
                foreach (var i in on) AnalyzerReadouts(systems[i], names[i], systems.Length > 1);
            });
        }

        /// <summary>Ein Feld des System-Analysators (in das aktuelle Teildiagramm).</summary>
        private static void AnalyzerPanel(string plot, Lti[] sys, string[] label)
        {
            switch (plot)
            {
                case "Sprungantwort":
                case "Impulsantwort":
                {
                    bool step = plot == "Sprungantwort";
                    double tEnd = sys.Max(s => (step ? StepResponse(s) : ImpulseResponse(s)).T[^1]);
                    for (int i = 0; i < sys.Length; i++)
                    {
                        var r = step ? StepResponse(sys[i], tEnd) : ImpulseResponse(sys[i], tEnd);
                        Plot(r.T, r.Y, label[i], sys[i].IsDiscrete ? "stairs" : null);
                    }
                    Labels(xlabel: "t in s", ylabel: "Amplitude");
                    break;
                }
                case "Bode-Betrag":
                case "Bode-Phase":
                {
                    var w = DefaultFrequencies(sys);
                    for (int i = 0; i < sys.Length; i++)
                    {
                        var r = BodeResponse(sys[i], w);
                        Plot(r.W, plot == "Bode-Betrag" ? r.MagDb : r.PhaseDeg, label[i]);
                    }
                    Labels(xlabel: "ω in rad/s", ylabel: plot == "Bode-Betrag" ? "Betrag in dB" : "Phase in °", xscale: "log");
                    break;
                }
                case "Nyquist": Nyquist(Renamed(sys, label)); break;
                case "Nichols": Nichols(Renamed(sys, label)); break;
                case "Pol-Nullstellen": Pzmap(Renamed(sys, label)); break;
            }
        }

        /// <summary>Kopien mit Namen, damit die Legenden der vorhandenen Diagramme zu den Schaltern passen.</summary>
        private static Lti[] Renamed(Lti[] sys, string[] label) => sys.Select((s, i) =>
        {
            Lti c = s is Ss m ? new Ss(m.A, m.B, m.C, m.D, m.Ts) { InputDelay = m.InputDelay } : new Tf(s.ToTf().Num, s.ToTf().Den, s.Ts) { InputDelay = s.InputDelay };
            c.Name = label[i];
            return c;
        }).ToArray();

        /// <summary>Kennwerte eines Systems: Sprungantwort (falls stabil) und Stabilitätsreserven des offenen Kreises.</summary>
        private static void AnalyzerReadouts(Lti sys, string name, bool prefix)
        {
            string p = prefix ? name + ": " : "";
            if (!IsStable(sys)) { Readout(p + "Stabilität", "instabil", false); return; }
            try
            {
                var si = StepInfo(sys);
                Readout(p + "Anstiegszeit", si.RiseTime, "s", 3);
                Readout(p + "Ausregelzeit (2 %)", si.SettlingTime, "s", 3);
                Readout(p + "Überschwingen", si.Overshoot, "%", 1);
                Readout(p + "Endwert", DcGain(sys), "", 3);
            }
            catch (ArgumentException) { }
            try
            {
                var m = Margin(sys);
                Readout(p + "Amplitudenreserve", double.IsFinite(m.GmDb) ? Decimal(m.GmDb, 1) + " dB" : "∞");
                Readout(p + "Phasenreserve", double.IsFinite(m.Pm) ? Decimal(m.Pm, 1) + " °" : "∞");
            }
            catch (ArgumentException) { }
        }
    }
}
