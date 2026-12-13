// Schaltungssimulation wie LTspice: Netzliste (Text oder .cir-Datei im Projekt) einlesen, alle Analysen (.op, .dc, .ac,
// .tran, auch mit .step) rechnen, Ergebnisse als Vektoren zurückgeben und zeichnen. Rechenkern und Netzlistenleser
// sind SpiceSharp, SpiceSharpBehavioral und SpiceSharpParser (MIT, als Quelltext unter dotnet/third_party/SpiceSharp).
#nullable disable
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Numerics;
using System.Text;
using SpiceSharp.Components;
using SpiceSharp.Simulations;
using SpiceSharpParser;
using SpiceSharpParser.Diagnostics;
using SpiceSharpParser.ModelReaders.Netlist.Spice;

namespace MatPerfekt.Scripting
{
    /// <summary>Eine Analyse einer Netzliste (.op, .dc, .ac, .tran, .noise): x-Achse und alle Signale.</summary>
    public sealed class SpiceAnalysis
    {
        private readonly Dictionary<string, double[]> signals;
        private readonly Dictionary<string, Complex[]> complex;

        internal SpiceAnalysis(string kind, string name, string xName, double[] x, Dictionary<string, double[]> signals, Dictionary<string, Complex[]> complex)
        {
            Kind = kind; Name = name; XName = xName; X = x;
            this.signals = signals; this.complex = complex;
        }

        /// <summary>"op", "dc", "ac", "tran" oder "noise"</summary>
        public string Kind { get; }
        /// <summary>Name der Simulation im Netzlistenleser, bei .step mit dem Schrittwert</summary>
        public string Name { get; }
        /// <summary>Beschriftung der x-Achse: "t in s", "f in Hz" oder die gewobbelte Quelle</summary>
        public string XName { get; }
        /// <summary>Zeit (tran), Frequenz (ac, noise) oder Wobbelwert (dc); bei op ein leerer Vektor</summary>
        public double[] X { get; }
        /// <summary>Alle Signale, z. B. "V(out)", "I(V1)". Bei ac der Betrag, die komplexen Werte stehen in Complex.</summary>
        public IReadOnlyDictionary<string, double[]> Signals => signals;
        /// <summary>Komplexe Werte (nur ac): r.Ac.Complex["V(out)"]</summary>
        public IReadOnlyDictionary<string, Complex[]> Complex => complex;
        /// <summary>Namen aller Signale</summary>
        public string[] Names => signals.Keys.ToArray();

        /// <summary>Ein Signal: "V(out)", "out" (Knotenspannung) oder "I(V1)", Groß-/Kleinschreibung egal.</summary>
        public double[] this[string signal] => signals[Key(signal)];

        /// <summary>Komplexes Signal der ac-Analyse (Betrag mit Abs, Phase mit Phase)</summary>
        public Complex[] ComplexOf(string signal) => complex.TryGetValue(Key(signal), out var c) ? c
            : throw new ArgumentException($"Spice: \"{signal}\" hat keine komplexen Werte (nur bei .ac ohne .save-Ausdruck wie VDB)");

        /// <summary>Signal über der Zeit (für Plot und Weiterverarbeitung wie andere Messreihen)</summary>
        public TimeSeries Series(string signal) => new(X, this[signal]);

        /// <summary>Wert am Arbeitspunkt (op) bzw. letzter Wert</summary>
        public double Value(string signal) { var v = this[signal]; return v.Length > 0 ? v[^1] : double.NaN; }

        private string Key(string signal)
        {
            if (signal == null) throw new ArgumentNullException(nameof(signal));
            foreach (var k in new[] { signal, $"V({signal})" })
            {
                var hit = signals.Keys.FirstOrDefault(n => string.Equals(n, k, StringComparison.OrdinalIgnoreCase));
                if (hit != null) return hit;
            }
            throw new ArgumentException($"Spice: Signal \"{signal}\" gibt es in der Analyse {Name} nicht. Vorhanden: {string.Join(", ", signals.Keys)}");
        }

        public override string ToString()
        {
            if (Kind == "op")
                return $"op: {string.Join(", ", signals.Select(s => $"{s.Key} = {SpiceEngine.Format(s.Value.FirstOrDefault())}"))}";
            return $"{Name}: {X.Length} Punkte, {XName} {SpiceEngine.Format(X.FirstOrDefault())} … {SpiceEngine.Format(X.LastOrDefault())}; {string.Join(", ", signals.Keys)}";
        }
    }

    /// <summary>Ergebnis von Spice(...): alle Analysen der Netzliste, Messwerte (.meas) und Warnungen.</summary>
    public sealed class SpiceResult
    {
        internal SpiceResult(string title, List<SpiceAnalysis> analyses, Dictionary<string, double> meas, string[] warnings)
        {
            Title = (title ?? "").Trim().TrimStart('*').Trim(); Analyses = analyses; Meas = meas; Warnings = warnings;
        }

        /// <summary>Titelzeile der Netzliste (ohne führendes *)</summary>
        public string Title { get; }
        /// <summary>Alle Analysen in der Reihenfolge der Netzliste (bei .step je Schritt eine)</summary>
        public IReadOnlyList<SpiceAnalysis> Analyses { get; }
        /// <summary>Messwerte aus .meas: r.Meas["vmax"] (bei .step der Wert des ersten Schritts, alle in MeasAll)</summary>
        public IReadOnlyDictionary<string, double> Meas { get; }
        /// <summary>Messwerte aus .meas, bei .step je Schritt einer</summary>
        public IReadOnlyDictionary<string, double[]> MeasAll { get; internal set; } = new Dictionary<string, double[]>();
        /// <summary>Warnungen des Netzlistenlesers mit Zeilennummer</summary>
        public string[] Warnings { get; }

        /// <summary>Erste Analyse der Art "op", "dc", "ac", "tran" oder "noise"; null, wenn es sie nicht gibt.</summary>
        public SpiceAnalysis this[string kind] => Analyses.FirstOrDefault(a => a.Kind == kind.ToLowerInvariant());
        /// <summary>Erste Transientenanalyse (.tran)</summary>
        public SpiceAnalysis Tran => this["tran"];
        /// <summary>Erste Kleinsignalanalyse (.ac)</summary>
        public SpiceAnalysis Ac => this["ac"];
        /// <summary>Erste Gleichstromkennlinie (.dc)</summary>
        public SpiceAnalysis Dc => this["dc"];
        /// <summary>Arbeitspunkt (.op)</summary>
        public SpiceAnalysis Op => this["op"];

        public override string ToString()
        {
            var sb = new StringBuilder();
            sb.Append(string.IsNullOrWhiteSpace(Title) ? "Schaltung" : Title);
            foreach (var a in Analyses) sb.Append("\n  ").Append(a);
            if (Meas.Count > 0) sb.Append("\n  .meas: ").Append(string.Join(", ", Meas.Select(m => $"{m.Key} = {SpiceEngine.Format(m.Value)}")));
            foreach (var w in Warnings) sb.Append("\n  Warnung: ").Append(w);
            return sb.ToString();
        }
    }

    /// <summary>Netzliste lesen und rechnen (ohne Host: testbar mit einem eigenen Dateisystem).</summary>
    internal static class SpiceEngine
    {
        /// <summary>Endungen, bei denen Spice("…") eine Datei im Projekt meint</summary>
        internal static readonly string[] Extensions = [".cir", ".net", ".sp", ".spi", ".spice", ".lib", ".inc"];

        internal static bool IsFileName(string s) =>
            !s.Contains('\n') && Extensions.Any(e => s.TrimEnd().EndsWith(e, StringComparison.OrdinalIgnoreCase));

        internal static string Format(double v) => v.ToString("G6", CultureInfo.InvariantCulture);

        internal static SpiceDialect Dialect(string dialect) => dialect?.Trim().ToLowerInvariant() switch
        {
            null or "" or "ltspice" => SpiceDialect.LTspice,
            "pspice" => SpiceDialect.PSpice,
            "spice3" or "ngspice" => SpiceDialect.Spice3,
            _ => throw new ArgumentException($"Spice: Dialekt \"{dialect}\" gibt es nicht (LTspice, PSpice, Spice3)"),
        };

        /// <summary>
        /// Netzliste rechnen. path: Pfad der Datei im Projekt ("" bei Text), readFile: Projektdatei lesen (Pfad mit "/",
        /// ohne führenden "/"), null wenn es sie nicht gibt. Fehler der Netzliste: ArgumentException mit Zeilennummern.
        /// </summary>
        internal static SpiceResult Run(string text, string path, Func<string, string> readFile, string dialect = null)
        {
            var dir = "/" + (path.Contains('/') ? path[..path.LastIndexOf('/')] : "");
            var cache = new Dictionary<string, string>();
            string Read(string full)
            {
                var p = Normalize(full);
                if (!cache.TryGetValue(p, out var t)) cache[p] = t = Compat(readFile?.Invoke(p));
                return t;
            }
            var options = new SpiceCompileOptions
            {
                Dialect = Dialect(dialect),
                WorkingDirectory = dir,
                RunLinter = false,
                ConfigureParser = s =>
                {
                    s.FileExists = f => Read(f) != null;
                    s.FileReader = new ProjectFiles(f => Read(f) ?? throw new System.IO.FileNotFoundException(f));
                },
            };
            var compiled = SpiceCompiler.CompileText(Compat(text), string.IsNullOrEmpty(path) ? "Netzliste" : path, options);
            static string Where(SpiceDiagnostic d) => d.Span.IsKnown ? $"Zeile {d.Span.Start.Line}: " : "";
            var errors = compiled.Diagnostics.Where(d => d.Severity == DiagnosticSeverity.Error).ToArray();
            if (errors.Length > 0 || compiled.Model == null)
                throw new ArgumentException("Spice: Fehler in der Netzliste\n" + string.Join("\n", errors.Select(d => $"  {Where(d)}{d.Message}")));
            var warnings = compiled.Diagnostics.Where(d => d.Severity == DiagnosticSeverity.Warning).Select(d => Where(d) + d.Message).ToArray();
            var model = compiled.Model;
            if (model.Simulations.Count == 0)
                throw new ArgumentException("Spice: Die Netzliste hat keine Analyse. Eine Zeile wie .op, .dc, .ac oder .tran ergänzen.");

            var analyses = new List<SpiceAnalysis>();
            foreach (var sim in model.Simulations) analyses.Add(RunOne(model, sim));

            var all = new Dictionary<string, double[]>(StringComparer.OrdinalIgnoreCase);
            foreach (var (name, list) in model.Measurements.OrderBy(m => m.Key, StringComparer.Ordinal))
                all[name] = list.Select(r => r.Success ? r.Value : double.NaN).ToArray();
            var first = all.ToDictionary(m => m.Key, m => m.Value.FirstOrDefault(double.NaN), StringComparer.OrdinalIgnoreCase);
            return new SpiceResult(model.Title, analyses, first, warnings) { MeasAll = all };
        }

        private static SpiceAnalysis RunOne(SpiceSharpModel model, SpiceSharpParser.Common.ISimulationWithEvents sim)
        {
            var (kind, xName) = sim switch
            {
                Transient => ("tran", "t in s"),
                AC => ("ac", "f in Hz"),
                Noise => ("noise", "f in Hz"),
                DC dc => ("dc", dc.DCParameters.Sweeps.LastOrDefault()?.Name ?? "Wobbelwert"),
                _ => ("op", ""),
            };
            var x = new List<double>();
            var real = new List<(string Name, Func<double> Get, List<double> Values)>();
            var complexes = new List<(string Name, Func<Complex> Get, List<Complex> Values)>();

            var own = model.Exports.Where(e => e.Simulation == sim).ToList();
            foreach (var e in own) real.Add((e.Name, e.Extract, new List<double>()));
            if (own.Count == 0) // ohne .save: alle Knotenspannungen und die Ströme der Spannungsquellen (wie LTspice)
            {
                foreach (var node in Nodes(model.Circuit))
                {
                    if (sim is IFrequencySimulation f) { var c = new ComplexVoltageExport(f, node); complexes.Add(($"V({node})", () => c.Value, new List<Complex>())); }
                    else if (sim is IBiasingSimulation b) { var r = new RealVoltageExport(b, node); real.Add(($"V({node})", () => r.Value, new List<double>())); }
                }
                foreach (var source in model.Circuit.OfType<VoltageSource>().Select(v => v.Name).Where(n => !n.Contains('.')).OrderBy(n => n, StringComparer.OrdinalIgnoreCase))
                {
                    if (sim is IFrequencySimulation f) { var c = new ComplexCurrentExport(f, source); complexes.Add(($"I({source})", () => c.Value, new List<Complex>())); }
                    else if (sim is IBiasingSimulation b) { var r = new RealCurrentExport(b, source); real.Add(($"I({source})", () => r.Value, new List<double>())); }
                }
            }

            sim.EventExportData += (_, _) =>
            {
                switch (sim)
                {
                    case Transient t: x.Add(t.Time); break;
                    case AC ac: x.Add(ac.Frequency); break;
                    case Noise n: x.Add(n.Frequency); break;
                    case DC dc: x.Add(dc.GetCurrentSweepValue()?.LastOrDefault() ?? double.NaN); break;
                }
                foreach (var s in real) s.Values.Add(Safe(s.Get));
                foreach (var s in complexes) s.Values.Add(SafeC(s.Get));
            };
            try { SpiceSharpParser.Common.SimulationExtensions.Execute(sim, model.Circuit); }
            catch (Exception e) { throw new InvalidOperationException($"Spice: Analyse {sim.Name} ist gescheitert: {e.Message}", e); }

            var signals = new Dictionary<string, double[]>(StringComparer.OrdinalIgnoreCase);
            var complex = new Dictionary<string, Complex[]>(StringComparer.OrdinalIgnoreCase);
            foreach (var s in real) signals[s.Name] = s.Values.ToArray();
            foreach (var s in complexes) { complex[s.Name] = s.Values.ToArray(); signals[s.Name] = s.Values.Select(c => c.Magnitude).ToArray(); }
            return new SpiceAnalysis(kind, sim.Name, xName, kind == "op" ? [] : x.ToArray(), signals, complex);
        }

        private static double Safe(Func<double> get) { try { return get(); } catch (Exception) { return double.NaN; } }
        private static Complex SafeC(Func<Complex> get) { try { return get(); } catch (Exception) { return new Complex(double.NaN, double.NaN); } }

        /// <summary>Knoten der obersten Ebene ohne Masse, sortiert (Knoten in Teilschaltungen enthalten einen Punkt)</summary>
        private static IEnumerable<string> Nodes(SpiceSharp.Circuit circuit) =>
            circuit.OfType<SpiceSharp.Components.IComponent>().SelectMany(c => c.Nodes)
                .Where(n => n != null && n != "0" && !n.Equals("gnd", StringComparison.OrdinalIgnoreCase) && !n.Contains('.'))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .OrderBy(n => n, Comparer<string>.Create(NaturalCompare));

        /// <summary>n2 vor n10</summary>
        private static int NaturalCompare(string a, string b)
        {
            static (string, long) Split(string s)
            {
                int i = s.Length;
                while (i > 0 && char.IsDigit(s[i - 1])) i--;
                return (s[..i].ToLowerInvariant(), i < s.Length && s.Length - i < 18 ? long.Parse(s[i..], CultureInfo.InvariantCulture) : -1);
            }
            var (pa, na) = Split(a); var (pb, nb) = Split(b);
            int c = string.CompareOrdinal(pa, pb);
            return c != 0 ? c : na != nb ? na.CompareTo(nb) : string.CompareOrdinal(a, b);
        }

        /// <summary>"/a/./b/../c.inc" → "a/c.inc"</summary>
        internal static string Normalize(string full)
        {
            var parts = new List<string>();
            foreach (var p in full.Replace('\\', '/').Split('/'))
            {
                if (p is "" or ".") continue;
                if (p == "..") { if (parts.Count > 0) parts.RemoveAt(parts.Count - 1); continue; }
                parts.Add(p);
            }
            return string.Join("/", parts);
        }

        /// <summary>
        /// Herstellermodelle so angleichen, wie LTspice sie liest: eine Zeile nur mit „)“ schließt die Klammer der
        /// vorigen Zeile (ohne „+“); ein .model mit dem Namen eines Bauteils (z. B. „DBD S D DBD“) bekommt einen eigenen
        /// Namen, weil SpiceSharp Bauteile und Modelle in einem Namensraum führt. Zeilennummern bleiben erhalten.
        /// </summary>
        internal static string Compat(string text)
        {
            if (text == null) return null;
            var lines = text.Replace("\r\n", "\n").Split('\n');
            for (var i = 0; i < lines.Length; i++)
                if (lines[i].Trim() == ")") lines[i] = "+ )";
            static string First(string l) { var t = l.TrimStart(); var k = t.IndexOfAny([' ', '\t']); return k < 0 ? t : t[..k]; }
            var models = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var l in lines)
                if (First(l).Equals(".model", StringComparison.OrdinalIgnoreCase))
                {
                    var parts = l.Trim().Split([' ', '\t', '('], StringSplitOptions.RemoveEmptyEntries);
                    if (parts.Length > 1) models.Add(parts[1]);
                }
            var clash = lines.Select(First).Where(f => f.Length > 0 && char.IsLetter(f[0]) && models.Contains(f)).ToHashSet(StringComparer.OrdinalIgnoreCase);
            if (clash.Count == 0) return string.Join("\n", lines);
            for (var i = 0; i < lines.Length; i++)
            {
                var l = lines[i];
                var lead = l.Length - l.TrimStart().Length;
                var tokens = System.Text.RegularExpressions.Regex.Split(l.Substring(lead), @"(\s+|\(|\))");
                // ab dem zweiten Wort (beim Bauteil) bzw. das Wort nach .model umbenennen
                var start = First(l).Equals(".model", StringComparison.OrdinalIgnoreCase) || !First(l).StartsWith('.') ? 1 : int.MaxValue;
                for (var k = start; k < tokens.Length; k++)
                    if (clash.Contains(tokens[k])) tokens[k] += "__modell";
                lines[i] = l[..lead] + string.Concat(tokens);
            }
            return string.Join("\n", lines);
        }

        private sealed class ProjectFiles(Func<string, string> read) : SpiceSharpParser.Common.FileSystem.IFileReader
        {
            public string ReadAll(string path) => read(path);
        }
    }

    public static partial class Script
    {
        /// <summary>
        /// Schaltung wie in LTspice simulieren: Netzliste als Text oder Name einer Datei im Projekt (.cir, .net, .sp).
        /// Rechnet alle Analysen (.op, .dc, .ac, .tran, auch mit .step und .meas). Ohne .save werden alle
        /// Knotenspannungen V(knoten) und die Ströme der Spannungsquellen I(V1) aufgezeichnet.
        /// dialect: "LTspice" (Vorgabe), "PSpice" oder "Spice3". .include/.lib lesen Dateien im Projekt, relativ zur
        /// Netzliste; bei Text als netlist relativ zu file (Pfad der Netzliste im Projekt, so ruft die Schaltungsansicht auf).
        /// </summary>
        public static SpiceResult Spice(string netlist, string dialect = "LTspice", string file = null)
        {
            if (string.IsNullOrWhiteSpace(netlist)) throw new ArgumentException("Spice: Netzliste oder Dateiname fehlt");
            string path = file?.Trim().Replace('\\', '/').TrimStart('/') ?? "", text = netlist;
            if (SpiceEngine.IsFileName(netlist)) (path, text) = ReadProjectFile(netlist.Trim(), "Spice");
            return SpiceEngine.Run(text, path, ReadProjectFileOrNull, dialect);
        }

        private static string ReadProjectFileOrNull(string path)
        {
            try { return ReadProjectFile(path, "Spice").Text; }
            catch (ArgumentException) { return null; }
        }

        /// <summary>
        /// Alle Analysen zeichnen: je Art ein Diagramm (bei .ac Betrag in dB und Phase in Grad, logarithmische
        /// Frequenzachse). signals wählt Signale aus, z. B. Plot(r, "out", "I(V1)"); ohne Angabe alle Spannungen.
        /// </summary>
        public static void Plot(SpiceResult r, params string[] signals)
        {
            var order = new[] { "tran", "dc", "ac", "noise" }; // feste Reihenfolge der Diagramme, wie die Analysen in der Netzliste auch stehen
            var kinds = r.Analyses.Where(a => a.Kind != "op").GroupBy(a => a.Kind).OrderBy(g => Array.IndexOf(order, g.Key)).ToList();
            if (kinds.Count == 0) throw new ArgumentException("Plot: Die Schaltung hat nur einen Arbeitspunkt (.op), es gibt nichts zu zeichnen. Werte: r.Op");
            int rows = kinds.Sum(g => g.Key is "ac" or "noise" && g.Any(a => a.Complex.Count > 0) ? 2 : 1), row = 0;
            foreach (var g in kinds)
            {
                var list = g.ToList();
                bool bode = g.Key is "ac" or "noise" && list.Any(a => a.Complex.Count > 0);
                Subplot(rows, 1, ++row);
                foreach (var a in list) foreach (var name in Pick(a, signals))
                {
                    var label = list.Count > 1 ? $"{name} {a.Name}" : name;
                    var y = a.Complex.TryGetValue(name, out var c) ? c.Select(z => 20 * Math.Log10(z.Magnitude)).ToArray() : a.Signals[name];
                    Plot(a.X, y, label);
                }
                var first = list[0];
                Labels(title: g.Key switch { "tran" => "Transientenanalyse (.tran)", "ac" => "Frequenzgang (.ac)", "dc" => "Gleichstromkennlinie (.dc)", _ => "Rauschen (.noise)" },
                    xlabel: bode ? null : first.XName, ylabel: bode ? "Betrag in dB" : null, xscale: g.Key is "ac" or "noise" ? "log" : null);
                Legend(true);
                if (!bode) continue;
                Subplot(rows, 1, ++row);
                foreach (var a in list) foreach (var name in Pick(a, signals).Where(a.Complex.ContainsKey))
                    Plot(a.X, Unwrap(a.Complex[name].Select(z => z.Phase).ToArray()).Select(p => p * 180 / Math.PI).ToArray(), list.Count > 1 ? $"{name} {a.Name}" : name);
                Labels(xlabel: first.XName, ylabel: "Phase in °", xscale: "log");
            }
        }

        /// <summary>Eine Analyse zeichnen, z. B. Plot(r.Tran, "out")</summary>
        public static void Plot(SpiceAnalysis a, params string[] signals)
        {
            if (a == null) throw new ArgumentNullException(nameof(a), "Plot: Analyse gibt es nicht (z. B. r.Tran ohne .tran in der Netzliste)");
            foreach (var name in Pick(a, signals))
                Plot(a.X, a.Complex.TryGetValue(name, out var c) ? c.Select(z => 20 * Math.Log10(z.Magnitude)).ToArray() : a.Signals[name], name);
            Labels(xlabel: a.XName, ylabel: a.Kind == "ac" ? "Betrag in dB" : null, xscale: a.Kind is "ac" or "noise" ? "log" : null);
            Legend(true);
        }

        /// <summary>Gewählte Signale, ohne Wahl alle Spannungen (gibt es keine, alle Signale)</summary>
        private static IEnumerable<string> Pick(SpiceAnalysis a, string[] signals)
        {
            if (signals is { Length: > 0 })
                return signals.Select(s => a.Names.FirstOrDefault(n => string.Equals(n, s, StringComparison.OrdinalIgnoreCase) || string.Equals(n, $"V({s})", StringComparison.OrdinalIgnoreCase))
                    ?? throw new ArgumentException($"Plot: Signal \"{s}\" gibt es nicht. Vorhanden: {string.Join(", ", a.Names)}"));
            var volts = a.Names.Where(n => !n.StartsWith("I(", StringComparison.OrdinalIgnoreCase)).ToArray();
            return volts.Length > 0 ? volts : a.Names;
        }
    }
}
