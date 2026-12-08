// Fenster Systemidentifikation (wie die System Identification App): Modellstruktur und Ordnung wählen, schätzen, mehrere Modelle
// an Prüfdaten vergleichen (Fit, FPE), Residuen ansehen, das beste ins Workspace, als Code oder als Block ins offene Modell.
//
//   SystemIdentification(d);              // IdData aus dem Workspace
//   SystemIdentification(simout_y, simout_u);   // zwei Signale aus „To Workspace“
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;

namespace MatPerfekt.Scripting
{
    public static partial class Script
    {
        private static readonly string[] IdentStructures = { "Procest P1D", "Procest P2", "Procest P2U", "Tfest", "Ssest", "Arx", "Armax", "Oe", "Bj", "N4sid" };
        private static readonly string[] IdentViews = { "Vergleich", "Sprungantwort", "Bode", "Residuen" };

        /// <summary>
        /// Fenster zur Systemidentifikation: Struktur und Ordnung wählen, „Schätzen“ legt ein Modell an (bis zu sechs), verglichen wird an
        /// der zweiten Hälfte der Daten (oder an allen). Taster übernehmen das gewählte Modell ins Workspace, als Code oder als Block.
        /// name: Name der Daten im erzeugten Code.
        /// </summary>
        public static void SystemIdentification(IdData data, string name = "d")
        {
            if (data == null) throw new ArgumentNullException(nameof(data));
            bool discreteOk = !double.IsNaN(data.Parts != null ? data.Parts[0].Ts : data.Ts);
            var structures = discreteOk ? IdentStructures : IdentStructures.Take(4).ToArray();
            var models = new List<(string Name, string Code, IdModel Model)>();
            var structure = Choice("Struktur", structures, discreteOk ? "Arx" : "Procest P1D");
            var order = Slider("Ordnung n", 1, 6, 2, "", 0);
            var nk = Slider("Totzeit nk (Takte)", 0, 10, 1, "", 0);
            var split = Toggle("Prüfen mit zweiter Hälfte", data.Parts == null && data.Length >= 40);
            var view = Choice("Ansicht", IdentViews, "Vergleich");
            var pick = Choice("Übernehmen", new[] { "bester Fit", "zuletzt geschätzt", "Nr. 1", "Nr. 2", "Nr. 3", "Nr. 4", "Nr. 5", "Nr. 6" }, "bester Fit");

            IdData Est() => split && data.Parts == null ? data[..(data.Length / 2)] : data;
            IdData Val() => split && data.Parts == null ? data[(data.Length / 2)..] : data;
            string EstCode() => split && data.Parts == null ? $"{name}[..{data.Length / 2}]" : name;

            Button("Schätzen", () =>
            {
                int n = (int)Math.Round(order), k = (int)Math.Round(nk);
                string s = structure, e = EstCode();
                (string Label, string Code, Func<IdModel> Fit) job = s switch
                {
                    "Procest P1D" => ("P1D", $"Procest({e}, \"P1D\")", () => Procest(Est(), "P1D")),
                    "Procest P2" => ("P2", $"Procest({e}, \"P2\")", () => Procest(Est(), "P2")),
                    "Procest P2U" => ("P2U", $"Procest({e}, \"P2U\")", () => Procest(Est(), "P2U")),
                    "Tfest" => ($"tf{n}", $"Tfest({e}, {n})", () => Tfest(Est(), n)),
                    "Ssest" => ($"ss{n}", $"Ssest({e}, {n})", () => Ssest(Est(), n)),
                    "Arx" => ($"arx{n}{n}{k}", $"Arx({e}, {n}, {n}, {k})", () => Arx(Est(), n, n, k)),
                    "Armax" => ($"armax{n}{n}{n}{k}", $"Armax({e}, {n}, {n}, {n}, {k})", () => Armax(Est(), n, n, n, k)),
                    "Oe" => ($"oe{n}{n}{k}", $"Oe({e}, {n}, {n}, {k})", () => Oe(Est(), n, n, k)),
                    "Bj" => ($"bj{n}{n}{n}{n}{k}", $"Bj({e}, {n}, 1, 1, {n}, {k})", () => Bj(Est(), n, 1, 1, n, k)),
                    _ => ($"n4s{n}", $"N4sid({e}, {n})", () => N4sid(Est(), n)),
                };
                var model = job.Fit();
                model.Sys.Name = job.Label;
                models.RemoveAll(m => m.Name == job.Label);
                models.Add((job.Label, job.Code, model));
                if (models.Count > 6) models.RemoveAt(0);
            });
            Button("Ins Workspace", () =>
            {
                var m = Selected();
                Workspace.Assign(m.Name, m.Model);
                Print($"{m.Name} steht im Workspace ({m.Model.GetType().Name}, Fit {Num(Math.Round(m.Model.Fit, 1))} %)");
            });
            Button("Als Code", () =>
            {
                var m = Selected();
                Print($"var {m.Name} = {m.Code};");
            });
            Button("Als Block", () =>
            {
                var m = Selected();
                var cm = CurrentModel();
                var g = m.Model.Sys;
                if (g.IsDiscrete) cm.Add("DiscreteTransferFcn", new { Zaehler = g.Num, Nenner = g.Den, Abtastzeit = g.Ts }, m.Name);
                else cm.Add(g, m.Name);
                Show(cm);
                Print($"Block {m.Name} im Modell eingefügt (noch nicht verbunden)");
            });
            Button("Liste leeren", () => models.Clear());

            // Fit an den Prüfdaten (Simulation), Grundlage für „bester Fit“
            double ValFit(IdModel m) => Val() == data ? m.Fit : FitPercent(SegmentsY(Val()), Responses(m, Val(), int.MaxValue).SelectMany(v => v).ToArray());
            (string Name, string Code, IdModel Model) Selected()
            {
                if (models.Count == 0) throw new InvalidOperationException("Erst ein Modell schätzen");
                int i = pick.Index switch
                {
                    0 => models.Select((m, k) => (k, f: ValFit(m.Model))).OrderByDescending(x => double.IsNaN(x.f) ? double.NegativeInfinity : x.f).First().k,
                    1 => models.Count - 1,
                    var j => j - 2,
                };
                if (i >= models.Count) throw new InvalidOperationException($"Modell Nr. {i + 1} gibt es nicht (nur {models.Count})");
                return models[i];
            }

            Interact(() =>
            {
                order.Enabled = structure.Value is "Tfest" or "Ssest" or "Arx" or "Armax" or "Oe" or "Bj" or "N4sid";
                nk.Enabled = structure.Value is "Arx" or "Armax" or "Oe" or "Bj";
                var val = Val();
                if (models.Count == 0)
                {
                    Plot(data);
                    Readout("Modelle", "noch keins: Struktur wählen, „Schätzen“");
                    return;
                }
                switch (view.Value)
                {
                    case "Vergleich":
                        Compare(val, models.Select(m => m.Model).ToArray());
                        break;
                    case "Sprungantwort":
                        Step(models.Select(m => (Lti)m.Model.Sys).ToArray());
                        break;
                    case "Bode":
                        Bode(models.Select(m => (Lti)m.Model.Sys).ToArray());
                        break;
                    default:
                        try { Resid(val, Selected().Model); } catch (InvalidOperationException e) { Readout("Residuen", e.Message, false); }
                        break;
                }
                for (int i = 0; i < models.Count; i++)
                {
                    var (n, _, m) = models[i];
                    Readout($"Nr. {i + 1}: {n}", $"Fit {Num(Math.Round(ValFit(m), 1))} %, FPE {Num(Math.Round(m.Fpe, 4))}");
                }
                string chosen;
                try { chosen = Selected().Name; } catch (InvalidOperationException) { chosen = "–"; }
                Readout("Übernehmen", chosen);
            });
        }

        private static double[] SegmentsY(IdData d) => (d.Parts ?? new[] { d }).SelectMany(p => p.Y.Select(v => v - p.Y0)).ToArray();

        /// <summary>Fenster Systemidentifikation für zwei Signale aus „To Workspace“: Ausgang y, Eingang u.</summary>
        public static void SystemIdentification(TimeSeries y, TimeSeries u) => SystemIdentification(new IdData(y, u), "d");
    }
}
