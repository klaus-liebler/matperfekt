// MatPerfekt Skript-API. Dieser Quelltext wird in jede Skript-Kompilierung eingebettet.
//
// Ein Skript besteht aus Top-Level-Anweisungen (wie ein MATLAB-Skript). Alle Funktionen von
// MatPerfekt.Scripting.Script und System.Math sind direkt aufrufbar:
//
//   var m = new Model(stopTime: 10, step: 0.01);
//   var u = m.Add("Step", new { Zeit = 1 });
//   var g = m.Add("PT1", new { K = 2, T = 0.5 });
//   var s = m.Add("Scope", new { Eingaenge = 2 });
//   m.Connect(u, g); m.Connect(u, s.In(0)); m.Connect(g, s.In(1));
//   var r = Simulate(m);
//   Plot(r);
//   Print($"Endwert: {r[s][1].Last():F3}");
#nullable disable
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Numerics;
using System.Text.Json;

namespace MatPerfekt.Scripting
{
    /// <summary>Verbindung zur Web-App. Wird vom Skript-Runner gesetzt.</summary>
    public static class Host
    {
        public static Func<string, string, string> Call = (op, json) => throw new InvalidOperationException("Kein Host verbunden");
        /// <summary>Zeile (0-basiert) der zuletzt begonnenen Skriptanweisung, für Fehlermeldungen.</summary>
        public static int Line = -1;

        /// <summary>Zeitprofil: Aufrufe und Zeit (Stopwatch-Ticks) je Zeile, nur bei "Run and Time".</summary>
        public static readonly SortedDictionary<int, (int Count, long Ticks)> Profile = new();
        private static long since;

        /// <summary>Wie "Line = line", rechnet aber die Zeit seit der letzten Marke der vorigen Zeile zu.</summary>
        public static void Mark(int line)
        {
            var now = System.Diagnostics.Stopwatch.GetTimestamp();
            if (Line >= 0) { var p = Profile[Line]; Profile[Line] = (p.Count, p.Ticks + now - since); }
            if (line >= 0) { Profile.TryGetValue(line, out var p); Profile[line] = (p.Count + 1, p.Ticks); }
            Line = line;
            since = System.Diagnostics.Stopwatch.GetTimestamp();
        }
    }

    /// <summary>Ein Port eines Blocks: block.Out(1), block.In(0).</summary>
    public readonly struct Port
    {
        public Port(BlockRef block, int index) { Block = block; Index = index; }
        public BlockRef Block { get; }
        public int Index { get; }
    }

    /// <summary>Ein Block im Modell. Parameter mit Set() oder dem Indexer ändern.</summary>
    public sealed class BlockRef
    {
        internal BlockRef(string id, string type) { Id = id; Type = type; }
        public string Id { get; }
        public string Type { get; }
        /// <summary>Position im Diagramm; ohne Angabe ordnet die Web-App die Blöcke automatisch an.</summary>
        public double? X { get; set; }
        public double? Y { get; set; }
        public Dictionary<string, object> Params { get; } = new();
        public Port Out(int i = 0) => new(this, i);
        public Port In(int i = 0) => new(this, i);
        public object this[string param] { get => Params[param]; set => Params[param] = Script.CheckParam(Id, param, value); }
        public BlockRef Set(string param, object value) { this[param] = value; return this; }
        public override string ToString() => $"{Id} ({Type})";
    }

    public sealed class Model
    {
        private readonly List<BlockRef> blocks = new();
        private readonly List<(Port From, Port To)> lines = new();

        public Model(double stopTime = 10, double step = 0.01) { StopTime = stopTime; Step = step; }
        public double StopTime { get; set; }
        public double Step { get; set; }
        /// <summary>"rk4", "heun" oder "euler" mit fester Schrittweite, oder "ode45" mit variabler (Step ist dann das Ausgaberaster).</summary>
        public string Solver { get; set; } = "rk4";
        /// <summary>ode45: relative Toleranz, null heißt 1e-3.</summary>
        public double? RelTol { get; set; }
        /// <summary>ode45: größte Schrittweite, null heißt die Schrittweite des Rasters.</summary>
        public double? MaxStep { get; set; }
        /// <summary>ode45: Nulldurchgänge von Relais, Schalter, Sättigung und Dreipunktglied genau treffen (Vorgabe true).</summary>
        public bool ZeroCrossing { get; set; } = true;
        public IReadOnlyList<BlockRef> Blocks => blocks;

        /// <summary>Fügt einen Block hinzu. parameters: anonymes Objekt, z. B. new { K = 2, T = 0.5 }.</summary>
        public BlockRef Add(string type, object parameters = null, string id = null)
        {
            id ??= NextId(type);
            if (blocks.Any(b => b.Id == id)) throw new ArgumentException($"Block-ID {id} gibt es schon");
            var b = new BlockRef(id, type);
            if (parameters is IDictionary<string, object> dict)
                foreach (var kv in dict) b[kv.Key] = kv.Value;
            else if (parameters != null)
                foreach (var p in parameters.GetType().GetProperties()) b[p.Name] = p.GetValue(parameters);
            blocks.Add(b);
            return b;
        }

        /// <summary>
        /// Übertragungsfunktion als Block TransferFcn (Zähler und Nenner aus sys). Eine Totzeit (InputDelay) kommt als eigener Block
        /// TransportDelay davor: Dann ist der zurückgegebene Block die Totzeit, der Ausgang hängt am TransferFcn-Block id + "_G".
        /// Ohne Totzeit ist es ein Block. Zum Verbinden in beiden Fällen: m.Connect(u, g.In); m.Connect(g.Out, y).
        /// </summary>
        public (BlockRef In, BlockRef Out) Add(Lti sys, string id = null)
        {
            if (sys.IsDiscrete) throw new ArgumentException("Model.Add(sys): nur zeitkontinuierliche Systeme (TransferFcn)");
            var g = sys.ToTf();
            if (g.Num.Length > g.Den.Length) throw new ArgumentException("Model.Add(sys): Zählergrad größer als Nennergrad, als Block nicht berechenbar");
            if (!(sys.InputDelay > 0)) { var b = Add("TransferFcn", new { Zaehler = g.Num, Nenner = g.Den }, id); return (b, b); }
            var d = Add("TransportDelay", new { Totzeit = sys.InputDelay }, id);
            var f = Add("TransferFcn", new { Zaehler = g.Num, Nenner = g.Den }, id == null ? null : id + "_G");
            Connect(d, f);
            return (d, f);
        }

        public BlockRef this[string id] => blocks.FirstOrDefault(b => b.Id == id) ?? throw new KeyNotFoundException($"Kein Block {id}");

        public Model Connect(Port from, Port to)
        {
            if (!blocks.Contains(from.Block) || !blocks.Contains(to.Block)) throw new ArgumentException("Block gehört nicht zu diesem Modell");
            // physikalische Anschlüsse (Simscape-artig) dürfen mehrere Leitungen haben: alle derselbe Knoten
            if (!MatPerfekt.Numerics.PhysicalPorts.IsConnector(to.Block.Type, to.Index) && lines.Any(l => l.To.Block == to.Block && l.To.Index == to.Index))
                throw new ArgumentException($"Eingang {to.Index} von {to.Block.Id} ist schon verbunden");
            lines.Add((from, to));
            return this;
        }
        public Model Connect(BlockRef from, BlockRef to) => Connect(from.Out(0), to.In(0));
        public Model Connect(BlockRef from, Port to) => Connect(from.Out(0), to);
        public Model Connect(Port from, BlockRef to) => Connect(from, to.In(0));

        /// <summary>
        /// Ersetzt einen Block durch einen anderen Typ mit derselben ID und Lage; die Leitungen bleiben (gleiche Anschlüsse
        /// vorausgesetzt), etwa einen PID durch eine TransferFcn.
        /// </summary>
        public BlockRef Replace(string id, string type, object parameters = null)
        {
            var old = this[id];
            var b = new BlockRef(id, type) { X = old.X, Y = old.Y };
            if (parameters is IDictionary<string, object> dict) foreach (var kv in dict) b[kv.Key] = kv.Value;
            else if (parameters != null) foreach (var p in parameters.GetType().GetProperties()) b[p.Name] = p.GetValue(parameters);
            blocks[blocks.IndexOf(old)] = b;
            for (int i = 0; i < lines.Count; i++)
            {
                var (f, t) = lines[i];
                lines[i] = (f.Block == old ? new Port(b, f.Index) : f, t.Block == old ? new Port(b, t.Index) : t);
            }
            return b;
        }

        /// <summary>Der Ausgang, der am Eingang input des Blocks hängt; null, wenn der Eingang offen ist.</summary>
        public Port? SourceOf(string id, int input = 0)
        {
            var b = this[id];
            foreach (var l in lines) if (l.To.Block == b && l.To.Index == input) return l.From;
            return null;
        }

        /// <summary>Verbindet die Blöcke der Reihe nach (Ausgang 0 → Eingang 0).</summary>
        public Model Chain(params BlockRef[] chain)
        {
            for (int i = 1; i < chain.Length; i++) Connect(chain[i - 1], chain[i]);
            return this;
        }

        private string NextId(string type)
        {
            var baseName = type.StartsWith("cs:") ? type.Substring(type.LastIndexOf('.') + 1) : type;
            for (int n = blocks.Count + 1; ; n++)
                if (blocks.All(b => b.Id != baseName + n)) return baseName + n;
        }

        public string ToJson()
        {
            var ms = new MemoryStream();
            using (var w = new Utf8JsonWriter(ms))
            {
                w.WriteStartObject();
                if (double.IsPositiveInfinity(StopTime)) w.WriteString("stopTime", "inf"); else w.WriteNumber("stopTime", StopTime);
                w.WriteNumber("step", Step);
                w.WriteString("solver", Solver);
                if (RelTol is double tol) w.WriteNumber("relTol", tol);
                if (MaxStep is double max) w.WriteNumber("maxStep", max);
                if (!ZeroCrossing) w.WriteBoolean("zeroCrossing", false);
                w.WriteStartArray("blocks");
                foreach (var b in blocks)
                {
                    w.WriteStartObject();
                    w.WriteString("id", b.Id);
                    w.WriteString("type", b.Type);
                    if (b.X is double x) w.WriteNumber("x", x);
                    if (b.Y is double y) w.WriteNumber("y", y);
                    w.WriteStartObject("params");
                    foreach (var kv in b.Params)
                    {
                        if (kv.Value is double[] v) { w.WriteStartArray(kv.Key); foreach (var e in v) w.WriteNumberValue(e); w.WriteEndArray(); }
                        else if (kv.Value is string s) w.WriteString(kv.Key, s);
                        else if (kv.Value is double d && !double.IsFinite(d)) w.WriteString(kv.Key, double.IsNaN(d) ? "double.NaN" : d > 0 ? "double.PositiveInfinity" : "double.NegativeInfinity");
                        else w.WriteNumber(kv.Key, (double)kv.Value);
                    }
                    w.WriteEndObject();
                    w.WriteEndObject();
                }
                w.WriteEndArray();
                w.WriteStartArray("lines");
                foreach (var (f, t) in lines)
                {
                    w.WriteStartObject();
                    w.WriteStartObject("from"); w.WriteString("block", f.Block.Id); w.WriteNumber("port", f.Index); w.WriteEndObject();
                    w.WriteStartObject("to"); w.WriteString("block", t.Block.Id); w.WriteNumber("port", t.Index); w.WriteEndObject();
                    w.WriteEndObject();
                }
                w.WriteEndArray();
                w.WriteEndObject();
            }
            return Encoding.UTF8.GetString(ms.ToArray());
        }

        public static Model FromJson(string json)
        {
            using var doc = JsonDocument.Parse(json);
            var r = doc.RootElement;
            var stop = r.GetProperty("stopTime");
            var m = new Model(stop.ValueKind == JsonValueKind.String ? double.PositiveInfinity : stop.GetDouble(), r.GetProperty("step").GetDouble());
            if (r.TryGetProperty("solver", out var solver)) m.Solver = solver.GetString();
            if (r.TryGetProperty("relTol", out var tol)) m.RelTol = tol.GetDouble();
            if (r.TryGetProperty("maxStep", out var max)) m.MaxStep = max.GetDouble();
            if (r.TryGetProperty("zeroCrossing", out var zc) && zc.ValueKind == JsonValueKind.False) m.ZeroCrossing = false;
            foreach (var e in r.GetProperty("blocks").EnumerateArray())
            {
                var b = m.Add(e.GetProperty("type").GetString(), null, e.GetProperty("id").GetString());
                if (e.TryGetProperty("x", out var x)) b.X = x.GetDouble();
                if (e.TryGetProperty("y", out var y)) b.Y = y.GetDouble();
                foreach (var p in e.GetProperty("params").EnumerateObject())
                    b.Params[p.Name] = p.Value.ValueKind switch
                    {
                        JsonValueKind.Array => p.Value.EnumerateArray().Select(v => v.GetDouble()).ToArray(),
                        JsonValueKind.String => p.Value.GetString(),
                        _ => p.Value.GetDouble(),
                    };
            }
            foreach (var l in r.GetProperty("lines").EnumerateArray())
            {
                Port P(string k) { var o = l.GetProperty(k); return new Port(m[o.GetProperty("block").GetString()], o.GetProperty("port").GetInt32()); }
                m.Connect(P("from"), P("to"));
            }
            return m;
        }
    }

    /// <summary>
    /// Laufende Simulation, Schritt für Schritt (wie Echtzeit mit Monitor &amp; Tune): Start(m) beginnt, Advance(dt) rechnet weiter.
    /// Geänderte Blockparameter (block["K"] = 2) gelten ab dem nächsten Advance. Für Live-Versuche mit Stoppzeit inf:
    ///   var m = new Model(double.PositiveInfinity, 0.01); …
    ///   var sim = Start(m);
    ///   Live(dt => { strecke["K"] = k; sim.Advance(dt); Readout("x", sim["x"]); });
    /// </summary>
    public sealed class SimRun
    {
        private readonly Model model;
        private string sent;
        private double owed;
        internal SimRun(Model m)
        {
            model = m;
            sent = m.ToJson();
            Script.CheckSim(Host.Call("sim-start", sent));
        }

        public Model Model => model;
        /// <summary>Simulierte Zeit am Ende des letzten Advance.</summary>
        public double Time { get; private set; }
        /// <summary>Zeitpunkte, die der letzte Advance gerechnet hat.</summary>
        public double[] T { get; private set; } = Array.Empty<double>();
        /// <summary>Werte der To-Workspace-Blöcke im letzten Advance (je Variable so viele wie T).</summary>
        public IReadOnlyDictionary<string, double[]> Out { get; private set; } = new Dictionary<string, double[]>();
        /// <summary>Kanäle der Scopes im letzten Advance.</summary>
        public IReadOnlyDictionary<string, double[][]> Scopes { get; private set; } = new Dictionary<string, double[][]>();
        /// <summary>Letzter Wert einer To-Workspace-Variablen.</summary>
        public double this[string variable] => Out.TryGetValue(variable, out var v) ? (v.Length > 0 ? v[^1] : last.GetValueOrDefault(variable, double.NaN))
            : throw new KeyNotFoundException($"Keine To-Workspace-Variable {variable}");
        private readonly Dictionary<string, double> last = new();

        /// <summary>Rechnet dt Sekunden weiter (ganze Schritte; der Rest kommt beim nächsten Mal dazu).</summary>
        public SimRun Advance(double dt)
        {
            if (!(dt >= 0)) throw new ArgumentException("Advance: dt muss ≥ 0 sein");
            var json = model.ToJson();
            if (json != sent) { Host.Call("sim-tune", json); sent = json; }
            owed += dt / model.Step;
            int steps = (int)Math.Floor(owed + 1e-9);
            owed -= steps;
            using var doc = JsonDocument.Parse(Host.Call("sim-advance", $"{{\"steps\":{steps}}}"));
            var r = doc.RootElement;
            if (r.TryGetProperty("error", out var err)) throw new InvalidOperationException(err.GetString());
            static double[] Values(JsonElement a) => a.EnumerateArray().Select(e => e.ValueKind == JsonValueKind.Number ? e.GetDouble() : double.NaN).ToArray();
            T = Values(r.GetProperty("t"));
            if (T.Length > 0) Time = T[^1];
            var outs = r.GetProperty("out").EnumerateObject().ToDictionary(p => p.Name, p => Values(p.Value));
            foreach (var (k, v) in outs) if (v.Length > 0) last[k] = v[^1];
            Out = outs;
            Scopes = r.GetProperty("scopes").EnumerateObject().ToDictionary(p => p.Name, p => p.Value.EnumerateArray().Select(Values).ToArray());
            return this;
        }

        /// <summary>Beginnt von vorn (Zustände auf die Startwerte).</summary>
        public SimRun Restart()
        {
            sent = model.ToJson();
            Script.CheckSim(Host.Call("sim-start", sent));
            Time = 0; owed = 0; T = Array.Empty<double>(); last.Clear();
            Out = new Dictionary<string, double[]>(); Scopes = new Dictionary<string, double[][]>();
            return this;
        }
    }

    /// <summary>Signal über der Zeit, wie es der Block "To Workspace" ablegt.</summary>
    public sealed class TimeSeries
    {
        public TimeSeries(double[] t, double[] y)
        {
            if (t.Length != y.Length) throw new ArgumentException($"TimeSeries: t hat {t.Length}, y hat {y.Length} Werte");
            T = t; Y = y;
        }
        public double[] T { get; }
        public double[] Y { get; }
        public override string ToString() => $"{T.Length} Zeitpunkte";
    }

    /// <summary>Ergebnis einer Simulation: Zeitvektor und die Eingänge jedes Scopes.</summary>
    public sealed class SimResult
    {
        internal SimResult(double[] t, Dictionary<string, double[][]> scopes) { T = t; Scopes = scopes; }
        /// <summary>Signale der Blöcke "To Workspace" nach ihrem Variablennamen: r.Out["h"].Y</summary>
        public IReadOnlyDictionary<string, TimeSeries> Out { get; internal set; } = new Dictionary<string, TimeSeries>();
        public double[] T { get; }
        public IReadOnlyDictionary<string, double[][]> Scopes { get; }
        /// <summary>Alle Eingänge eines Scopes: r["Scope5"][0].</summary>
        public double[][] this[string scope] => Scopes.TryGetValue(scope, out var s) ? s : throw new KeyNotFoundException($"Kein Scope {scope}");
        public double[][] this[BlockRef scope] => this[scope.Id];
        /// <summary>Endzustand des Laufs, wenn mit ("SaveFinalState", true) simuliert (sonst null): Sim(…, ("InitialState", r.FinalState)) rechnet dort weiter.</summary>
        public SimState FinalState { get; internal set; }
    }

    /// <summary>
    /// Zustand einer Simulation zu einer Zeit T (wie ein Operating Point in Simulink): Zeit, kontinuierliche Zustände und
    /// Speicher aller Blöcke (Totzeiten, Verzögerungen, Zähler, Zustandsautomaten, eigene C#-Blöcke). Ein Lauf mit
    /// ("InitialState", x) beginnt bei x.T und rechnet bis StopTime weiter; Schrittweite und Blöcke müssen gleich sein,
    /// Parameter dürfen sich ändern.
    /// </summary>
    public sealed class SimState
    {
        /// <summary>Der Zustand als JSON (Format des Simulationskerns)</summary>
        public string Json { get; }
        public SimState(string json)
        {
            Json = json ?? throw new ArgumentNullException(nameof(json));
            using var doc = JsonDocument.Parse(json);
            var r = doc.RootElement;
            if (r.ValueKind != JsonValueKind.Object || !r.TryGetProperty("t", out var t) || !r.TryGetProperty("blocks", out var b))
                throw new ArgumentException("Kein Simulationszustand (JSON mit t und blocks erwartet)");
            T = t.GetDouble();
            X = r.TryGetProperty("x", out var x) ? x.EnumerateArray().Select(e => e.ValueKind == JsonValueKind.Number ? e.GetDouble() : double.NaN).ToArray() : Array.Empty<double>();
            Blocks = b.EnumerateObject().Select(p => p.Name).ToArray();
        }
        /// <summary>Zeit des Zustands in s</summary>
        public double T { get; }
        /// <summary>Kontinuierliche Zustände aller Blöcke (Integratoren, Übertragungsfunktionen …)</summary>
        public double[] X { get; }
        /// <summary>Namen der Blöcke im Zustand</summary>
        public string[] Blocks { get; }
        /// <summary>Speichert den Zustand im Projekt; ohne Endung als name.simstate.json.</summary>
        public void Save(string file) => Script.WriteStateFile(WithExt(file), Json);
        /// <summary>Liest einen Zustand aus einer Datei im Projekt (name oder name.simstate.json).</summary>
        public static SimState Load(string file) => new(Script.ReadStateFile(WithExt(file)));
        private static string WithExt(string file) => file != null && !System.IO.Path.HasExtension(file) ? file + ".simstate.json" : file;
        public override string ToString() => $"Simulationszustand bei t = {T.ToString("G6", CultureInfo.InvariantCulture)} s ({X.Length} Zustände, {Blocks.Length} Blöcke)";
    }

    public static partial class Script
    {
        internal static string Ask(string op, Action<Utf8JsonWriter> body)
        {
            var ms = new MemoryStream();
            using (var w = new Utf8JsonWriter(ms)) { w.WriteStartObject(); body(w); w.WriteEndObject(); }
            return Host.Call(op, Encoding.UTF8.GetString(ms.ToArray()));
        }

        private static void WriteArray(Utf8JsonWriter w, string name, IEnumerable<double> v)
        {
            w.WriteStartArray(name);
            foreach (var e in v) if (double.IsFinite(e)) w.WriteNumberValue(e); else w.WriteNullValue();
            w.WriteEndArray();
        }

        internal static object CheckParam(string id, string name, object v) => v switch
        {
            double d => d,
            float f => (double)f,
            int i => (double)i,
            long l => (double)l,
            decimal m => (double)m,
            bool b => b ? 1.0 : 0.0,
            double[] a => a.ToArray(),
            int[] a => a.Select(e => (double)e).ToArray(),
            IEnumerable<double> e => e.ToArray(),
            Matrix m => m.Length == 1 ? m[0] : m.ToArray(),
            TimeSeries s => s.T.SelectMany((t, i) => new[] { t, s.Y[i] }).ToArray(), // wie eine Matrix [t y]
            string s => s, // Ausdruck mit Workspace-Variablen
            // Bedienelemente als Wert: m["Wert"] = an ? slider : 0 ist wegen object als Zieltyp ein Slider, kein double
            Slider sl => sl.Value,
            Toggle tg => tg.Value ? 1.0 : 0.0,
            _ => throw new ArgumentException($"{(id == null ? "" : $"Parameter {id}.{name}: ")}Zahl oder double[] erwartet, nicht {v?.GetType().Name ?? "null"}"),
        };

        /// <summary>Gibt einen Wert im Ausgabefenster aus (Vektoren und Matrizen lesbar formatiert).</summary>
        public static void Print(object value = null) => Console.WriteLine(Format(value));

        public static string Format(object value) => value switch
        {
            null => "",
            string s => s,
            double d => Num(d),
            Complex z => Num(z),
            double[] v => "[" + string.Join(" ", v.Select(Num)) + "]",
            int[] v => "[" + string.Join(" ", v) + "]",
            Complex[] v => "[" + string.Join("  ", v.Select(Num)) + "]",
            Matrix m => m.Rows == 1 || m.Length == 0 ? "[" + string.Join(" ", m.ToArray().Select(Num)) + "]" : m.ToString(),
            double[][] m => string.Join("\n", m.Select(Format)),
            double[,] m => string.Join("\n", Enumerable.Range(0, m.GetLength(0)).Select(i => Format(Enumerable.Range(0, m.GetLength(1)).Select(j => m[i, j]).ToArray()))),
            System.Collections.IEnumerable e => "[" + string.Join(", ", e.Cast<object>().Select(Format)) + "]",
            IFormattable f => f.ToString(null, CultureInfo.InvariantCulture),
            _ => value.ToString(),
        };

        /// <summary>Zahl kompakt mit 5 signifikanten Stellen (wie MATLAB "format short g").</summary>
        public static string Num(double d)
        {
            if (double.IsNaN(d)) return "NaN";
            if (double.IsPositiveInfinity(d)) return "Inf";
            if (double.IsNegativeInfinity(d)) return "-Inf";
            if (d == 0) return "0";
            return d.ToString(numberFormat, CultureInfo.InvariantCulture);
        }

        private static string numberFormat = "G5";
        /// <summary>
        /// Zahlenformat der Ausgabe wie format in MATLAB: "short" (5 Stellen, Vorgabe) oder "long" (15 Stellen); "shortG"/"longG"
        /// gehen auch. Gilt bis zum nächsten Aufruf, auch für spätere Befehle.
        /// </summary>
        public static void NumberFormat(string style = "short") => numberFormat = style?.ToLowerInvariant() switch
        {
            "short" or "shortg" or "" or null => "G5",
            "long" or "longg" => "G15",
            _ => throw new ArgumentException($"NumberFormat: \"{style}\" gibt es nicht (short, long)"),
        };

        public static string Num(Complex z)
        {
            if (z.Imaginary == 0) return Num(z.Real);
            var im = Num(Math.Abs(z.Imaginary)) + "i";
            return z.Real == 0 ? (z.Imaginary < 0 ? "-" : "") + im : $"{Num(z.Real)} {(z.Imaginary < 0 ? "-" : "+")} {im}";
        }

        /// <summary>Polynom als Text, z. B. "s^2 + 2 s + 10".</summary>
        public static string PolyString(double[] p, string v = "s")
        {
            var sb = new StringBuilder();
            int n = p.Length - 1;
            for (int i = 0; i <= n; i++)
            {
                double c = p[i]; int k = n - i;
                if (c == 0 && n > 0) continue;
                string mag = Num(Math.Abs(c));
                string term = k == 0 ? mag : (Math.Abs(c) == 1 ? "" : mag + " ") + (k == 1 ? v : $"{v}^{k}");
                if (sb.Length == 0) sb.Append(c < 0 ? "-" : "").Append(term);
                else sb.Append(c < 0 ? " - " : " + ").Append(term);
            }
            return sb.Length == 0 ? "0" : sb.ToString();
        }

        // ---- Matrizen (wie in MATLAB) ----
        /// <summary>Matrix in MATLAB-Schreibweise: Mat("1 2; 3 4").</summary>
        public static Matrix Mat(string text) => Matrix.Parse(text);
        public static Matrix Mat(params double[][] rows) => Matrix.FromRows(rows);
        public static Matrix Eye(int n) => Matrix.Eye(n);
        public static Matrix Zeros(int rows, int cols) => Matrix.Zeros(rows, cols);
        public static Matrix Ones(int rows, int cols) => Matrix.Ones(rows, cols);
        public static Matrix Diag(params double[] d) => Matrix.Diag(d);
        public static Matrix Inv(Matrix a) => a.Inv();
        public static double Det(Matrix a) => a.Det();
        public static Complex[] Eig(Matrix a) => a.Eig();
        public static Matrix Expm(Matrix a) => a.Expm();
        public static int Rank(Matrix a) => a.Rank();
        public static double Trace(Matrix a) => a.Trace();
        /// <summary>A \ b</summary>
        public static Matrix Solve(Matrix a, Matrix b) => a.Solve(b);

        // ---- Polynome ----
        public static Complex[] Roots(params double[] p) => Poly.Roots(p);
        /// <summary>Koeffizienten aus Nullstellen (poly(r)).</summary>
        public static double[] PolyFromRoots(params double[] r) => Poly.FromRoots(r.Select(v => new Complex(v, 0)));
        public static double[] PolyFromRoots(IEnumerable<Complex> r) => Poly.FromRoots(r);
        /// <summary>Charakteristisches Polynom einer Matrix (poly(A)).</summary>
        public static double[] CharPoly(Matrix a) => Poly.Char(a);
        public static double Polyval(double[] p, double x) => Poly.Eval(p, x);
        public static double[] Polyval(double[] p, double[] x) => x.Select(v => Poly.Eval(p, v)).ToArray();
        public static double[] Polyfit(double[] x, double[] y, int n) => Poly.Fit(x, y, n);
        /// <summary>Polynommultiplikation (conv).</summary>
        public static double[] Conv(double[] p, double[] q) => Poly.Mul(p, q);

        // ---- Vektoren (wie in MATLAB) ----
        public static double[] Linspace(double a, double b, int n = 100) =>
            n == 1 ? new[] { b } : Enumerable.Range(0, n).Select(i => a + (b - a) * i / (n - 1)).ToArray();
        /// <summary>a:step:b</summary>
        public static double[] Arange(double a, double b, double step = 1)
        {
            if (step == 0) throw new ArgumentException("Schrittweite 0");
            var n = (int)Math.Floor((b - a) / step + 1e-10) + 1;
            return n <= 0 ? Array.Empty<double>() : Enumerable.Range(0, n).Select(i => a + i * step).ToArray();
        }
        public static double[] Zeros(int n) => new double[n];
        public static double[] Ones(int n) => Enumerable.Repeat(1.0, n).ToArray();
        public static double[] Map(this double[] x, Func<double, double> f) => x.Select(f).ToArray();
        public static double[] Map(double[] x, double[] y, Func<double, double, double> f) => x.Zip(y, f).ToArray();
        public static double Max(double[] x) => x.Max();
        public static double Min(double[] x) => x.Min();
        public static double Mean(double[] x) => x.Average();
        public static double Sum(double[] x) => x.Sum();
        /// <summary>Wert des Signals zur Zeit t (lineare Interpolation).</summary>
        public static double Interp(double[] t, double[] y, double at)
        {
            if (at <= t[0]) return y[0];
            for (int i = 1; i < t.Length; i++)
                if (at <= t[i]) return y[i - 1] + (y[i] - y[i - 1]) * (at - t[i - 1]) / (t[i] - t[i - 1]);
            return y[^1];
        }

        // ---- Simulation ----
        /// <summary>Simuliert das Modell mit dem Simulator der Web-App.</summary>
        public static SimResult Simulate(Model m)
        {
            var r = ReadResult(Host.Call("simulate", m.ToJson()));
            foreach (var s in r.Out) Workspace.Assign(s.Key, s.Value);
            return r;
        }

        private static SimResult ReadResult(string reply)
        {
            using var doc = JsonDocument.Parse(reply);
            var r = doc.RootElement;
            static double[] Values(JsonElement a) => a.EnumerateArray().Select(e => e.ValueKind == JsonValueKind.Number ? e.GetDouble() : double.NaN).ToArray();
            var t = Values(r.GetProperty("t"));
            var scopes = r.GetProperty("scopes").EnumerateObject().ToDictionary(s => s.Name, s => s.Value.EnumerateArray().Select(Values).ToArray());
            var series = r.TryGetProperty("out", out var o) ? o.EnumerateObject().ToDictionary(s => s.Name, s => new TimeSeries(t, Values(s.Value))) : new();
            return new SimResult(t, scopes) { Out = series, FinalState = r.TryGetProperty("finalState", out var fs) && fs.ValueKind == JsonValueKind.String ? new SimState(fs.GetString()) : null };
        }

        /// <summary>
        /// Simuliert ein Modell aus dem Projekt, wie sim in MATLAB. model: Dateiname mit oder ohne Ordner und Endung
        /// ("pid-regelkreis", "modelle/pid-regelkreis.mpm.json"). Ist das Modell geöffnet, gilt sein aktueller Stand.
        /// Parameter gelten nur für diesen Lauf, das Modell selbst bleibt unverändert:
        ///   ("Regler.Kp", 3)   Blockparameter (Block.Parameter)
        ///   ("Kp", 3)          Workspace-Variable, die ein Parameter des Modells benutzt
        ///   ("StopTime", 20)   Einstellung: StopTime, Step, Solver, RelTol, MaxStep
        ///   ("SaveFinalState", true)  Endzustand in r.FinalState; ("InitialState", x) rechnet ab dem Zustand x weiter
        /// Ergebnis: Zeit, Scopes (r["Scope"][1]) und To-Workspace-Signale (r.Out["y"]). Anders als Simulate legt Sim
        /// keine Variablen im Workspace an; so lässt es sich in Schleifen aufrufen.
        ///   foreach (var kp in new[] { 1.0, 2, 4 }) { var r = Sim("pid-regelkreis", ("Regler.Kp", kp)); Plot(r.T, r["Scope"][1], $"Kp = {kp}"); }
        /// </summary>
        public static SimResult Sim(string model, params (string Name, object Value)[] parameters) =>
            SimRequest("sim-model", w => w.WriteString("name", model ?? throw new ArgumentNullException(nameof(model))), parameters, ReadResult);

        /// <summary>Wie Sim(model, ("Name", Wert), …) mit den Parametern als Objekt: Sim("tank", new { A = 2, StopTime = 50 }).</summary>
        public static SimResult Sim(string model, object parameters) => Sim(model, Pairs(parameters));

        /// <summary>Simuliert ein Modell aus dem Skript mit Parametern nur für diesen Lauf (wie Sim mit Dateinamen).</summary>
        public static SimResult Sim(Model model, params (string Name, object Value)[] parameters) =>
            SimRequest("sim-model", w => { w.WritePropertyName("model"); w.WriteRawValue((model ?? throw new ArgumentNullException(nameof(model))).ToJson()); }, parameters, ReadResult);

        public static SimResult Sim(Model model, object parameters) => Sim(model, Pairs(parameters));

        /// <summary>Workspace-Variablen, die nur während einer Anfrage an den Simulator gelten (Sim, Linearize); liest ScriptRunner.Evaluate.</summary>
        internal static Dictionary<string, object> SimVariables;

        private static readonly string[] SimSettings = { "StopTime", "Step", "Solver", "RelTol", "MaxStep", "SaveFinalState", "InitialState" };

        internal static void WriteStateFile(string file, string json) => WriteProjectFile(file, json, "SimState.Save");
        internal static string ReadStateFile(string file) => ReadProjectFile(file, "SimState.Load").Text;

        internal static (string, object)[] Pairs(object parameters) => parameters switch
        {
            null => Array.Empty<(string, object)>(),
            (string Name, object Value)[] a => a,
            IDictionary<string, object> d => d.Select(kv => (kv.Key, kv.Value)).ToArray(),
            IDictionary<string, double> d => d.Select(kv => (kv.Key, (object)kv.Value)).ToArray(),
            string => throw new ArgumentException("Parameter als (\"Name\", Wert) oder new { Name = Wert } angeben"),
            _ => parameters.GetType().GetProperties().Where(p => p.GetIndexParameters().Length == 0).Select(p => (p.Name, p.GetValue(parameters))).ToArray(),
        };

        /// <summary>Schickt eine Anfrage mit Modell und Parametern; Workspace-Variablen gelten nur während des Aufrufs.</summary>
        internal static T SimRequest<T>(string op, Action<Utf8JsonWriter> model, (string Name, object Value)[] parameters, Func<string, T> read, Action<Utf8JsonWriter> more = null)
        {
            var vars = new Dictionary<string, object>();
            var reply = Ask(op, w =>
            {
                model(w);
                w.WriteStartArray("blocks");
                foreach (var (name, value) in parameters)
                {
                    if (string.IsNullOrWhiteSpace(name)) throw new ArgumentException("Parameter ohne Namen");
                    var dot = name.LastIndexOf('.');
                    var setting = SimSettings.FirstOrDefault(x => string.Equals(x, name, StringComparison.OrdinalIgnoreCase));
                    if (dot > 0)
                    {
                        w.WriteStartObject();
                        w.WriteString("block", name.Substring(0, dot)); w.WriteString("param", name.Substring(dot + 1));
                        WriteValue(w, "value", CheckParam(name.Substring(0, dot), name.Substring(dot + 1), value));
                        w.WriteEndObject();
                    }
                    else if (setting == null) vars[name] = value is int or long or float or decimal ? Convert.ToDouble(value, CultureInfo.InvariantCulture) : value;
                }
                w.WriteEndArray();
                w.WriteStartObject("settings");
                foreach (var (name, value) in parameters)
                    if (SimSettings.FirstOrDefault(x => string.Equals(x, name, StringComparison.OrdinalIgnoreCase)) is { } setting)
                    {
                        var key = char.ToLowerInvariant(setting[0]) + setting.Substring(1);
                        if (setting == "InitialState")
                        {
                            if (value is not SimState st) throw new ArgumentException("InitialState: einen SimState angeben (r.FinalState oder SimState.Load(\"datei.json\"))");
                            w.WriteString(key, st.Json);
                        }
                        else if (setting == "SaveFinalState")
                        {
                            if (value is not bool on) throw new ArgumentException("SaveFinalState: true oder false");
                            w.WriteBoolean(key, on);
                        }
                        else if (value is string text) w.WriteString(key, text);
                        else WriteValue(w, key, CheckParam(null, setting, value));
                    }
                w.WriteEndObject();
                w.WriteStartArray("vars");
                foreach (var v in vars.Keys) w.WriteStringValue(v);
                w.WriteEndArray();
                more?.Invoke(w);
            }, vars);
            return read(reply);
        }

        private static void WriteValue(Utf8JsonWriter w, string name, object v)
        {
            switch (v)
            {
                case double d: if (double.IsFinite(d)) w.WriteNumber(name, d); else w.WriteString(name, double.IsNaN(d) ? "NaN" : d > 0 ? "inf" : "-inf"); break;
                case double[] a: WriteArray(w, name, a); break;
                default: w.WriteString(name, (string)v); break;
            }
        }

        /// <summary>Ask mit Workspace-Variablen, die nur während des Aufrufs gelten.</summary>
        private static string Ask(string op, Action<Utf8JsonWriter> body, Dictionary<string, object> vars)
        {
            var before = SimVariables;
            SimVariables = vars; // füllt sich erst beim Schreiben der Anfrage
            try { return Ask(op, body); }
            finally { SimVariables = before; }
        }

        /// <summary>Beginnt eine schrittweise Simulation des Modells (SimRun.Advance), etwa in Live().</summary>
        public static SimRun Start(Model m) => new(m);

        internal static void CheckSim(string reply)
        {
            using var doc = JsonDocument.Parse(reply);
            if (doc.RootElement.ValueKind == JsonValueKind.Object && doc.RootElement.TryGetProperty("error", out var e)) throw new InvalidOperationException(e.GetString());
        }

        /// <summary>Das Modell, das gerade im Diagramm offen ist.</summary>
        public static Model CurrentModel() => Model.FromJson(Host.Call("current", "{}"));

        /// <summary>Öffnet das Modell im Diagramm (Rückgängig ist möglich).</summary>
        public static void Show(Model m) => Host.Call("show", m.ToJson());

        /// <summary>Verfügbare Blocktypen mit Ports und Parametern.</summary>
        public static void Blocks() { using var d = JsonDocument.Parse(Host.Call("blocks", "{}")); Print(d.RootElement.GetString()); }

        // ---- Plots ----
        // Wie in MATLAB: Figure() beginnt ein neues Fenster, Subplot(zeilen, spalten, nr) wählt ein Teildiagramm
        // (nr ab 1, zeilenweise), Plot() zeichnet in das aktuelle Teildiagramm. Mehrere Plot-Aufrufe
        // landen im selben Diagramm (wie "hold on").

        /// <summary>Beginnt ein neues Diagrammfenster; folgende Plot-Aufrufe zeichnen hinein.</summary>
        public static void Figure(string title = null) => Ask("figure", w => w.WriteString("title", title ?? ""));

        /// <summary>Teilt das aktuelle Fenster in zeilen × spalten und wählt Teildiagramm nr (ab 1, zeilenweise).</summary>
        public static void Subplot(int rows, int cols, int index, string title = null) => Subplot(rows, cols, new[] { index }, title);

        /// <summary>Teildiagramm über mehrere Felder, z. B. Subplot(2, 2, new[] { 3, 4 }) für die ganze untere Zeile.</summary>
        public static void Subplot(int rows, int cols, int[] span, string title = null)
        {
            if (rows < 1 || cols < 1 || rows * cols > 64) throw new ArgumentException($"Subplot: {rows} × {cols} Felder geht nicht (1 bis 64)");
            if (span == null || span.Length == 0) throw new ArgumentException("Subplot: kein Feld angegeben");
            foreach (var i in span)
                if (i < 1 || i > rows * cols) throw new ArgumentException($"Subplot: Feld {i} gibt es bei {rows} × {cols} nicht (1 bis {rows * cols})");
            Ask("subplot", w =>
            {
                w.WriteNumber("rows", rows); w.WriteNumber("cols", cols);
                w.WriteStartArray("span"); foreach (var i in span) w.WriteNumberValue(i); w.WriteEndArray();
                if (title != null) w.WriteString("title", title);
            });
        }

        /// <summary>
        /// Überschrift des aktuellen (Teil-)Diagramms. interpreter wie in MATLAB: "tex" (Vorgabe: \omega_0, x^2, \alpha),
        /// "latex" (Formeln in $…$ mit \frac, \sqrt, \dot …) oder "none" (Text genau so).
        /// </summary>
        public static void Title(string text, string interpreter = null) => Label("title", text, interpreter);
        /// <summary>Beschriftung der x-Achse; interpreter wie bei Title</summary>
        public static void XLabel(string text, string interpreter = null) => Label("xlabel", text, interpreter);
        /// <summary>Beschriftung der y-Achse, z. B. YLabel("$\frac{y}{K}$", interpreter: "latex")</summary>
        public static void YLabel(string text, string interpreter = null) => Label("ylabel", text, interpreter);
        /// <summary>Überschrift über allen Teilbildern der Figure (wie sgtitle); interpreter wie bei Title</summary>
        public static void Sgtitle(string text, string interpreter = null) =>
            Ask("sgtitle", w => { w.WriteString("title", text ?? ""); if (interpreter != null) w.WriteString("interpreter", CheckInterpreter(interpreter, "Sgtitle")); });

        private static void Label(string key, string text, string interpreter) => Ask("labels", w =>
        {
            w.WriteString(key, text ?? "");
            if (interpreter != null) w.WriteString("interpreter", CheckInterpreter(interpreter, key switch { "title" => "Title", "xlabel" => "XLabel", "zlabel" => "ZLabel", _ => "YLabel" }));
        });

        /// <summary>"tex", "latex" oder "none" (Groß-/Kleinschreibung egal)</summary>
        internal static string CheckInterpreter(string interpreter, string where)
        {
            var v = interpreter.Trim().ToLowerInvariant();
            return v is "tex" or "latex" or "none" ? v : throw new ArgumentException($"{where}: Interpreter \"{interpreter}\" gibt es nicht (tex, latex, none)");
        }

        /// <summary>
        /// Achsen wie axis('tight') usw.: "tight" (Grenzen genau an den Daten), "auto" (wieder automatisch), "equal" (gleicher
        /// Maßstab), "normal" (Maßstab wieder frei)
        /// </summary>
        public static void Axis(string mode)
        {
            switch (mode?.ToLowerInvariant())
            {
                case "tight": Ask("labels", w => w.WriteBoolean("tight", true)); break;
                case "auto": Axis(double.NaN, double.NaN, double.NaN, double.NaN); break;
                case "equal": Ask("labels", w => w.WriteBoolean("equal", true)); break;
                case "normal": Ask("labels", w => w.WriteBoolean("equal", false)); break;
                default: throw new ArgumentException($"Axis: \"{mode}\" gibt es nicht (tight, auto, equal, normal)");
            }
        }

        /// <summary>Wertebereich der Achsen; double.NaN lässt eine Grenze automatisch.</summary>
        public static void Axis(double xmin, double xmax, double ymin = double.NaN, double ymax = double.NaN) =>
            Ask("labels", w => { WriteArray(w, "xlim", new[] { xmin, xmax }); WriteArray(w, "ylim", new[] { ymin, ymax }); });

        /// <summary>Linie (Standard) oder style: "x", "o" (Marker), "stairs" (Treppe), "dash" (gestrichelt).</summary>
        public static void Plot(double[] x, double[] y, string label = null, string style = null)
        {
            if (x.Length != y.Length) throw new ArgumentException($"Plot: x hat {x.Length}, y hat {y.Length} Werte");
            Ask("plot", w => { WriteArray(w, "x", x); WriteArray(w, "y", y); w.WriteString("label", label ?? ""); if (style != null) w.WriteString("style", style); });
        }

        /// <summary>Plot mit logarithmischer x-Achse.</summary>
        public static void Semilogx(double[] x, double[] y, string label = null) { Plot(x, y, label); Labels(xscale: "log"); }

        /// <summary>Mehrere Beschriftungen auf einmal; null lässt den Wert unverändert.</summary>
        public static void Labels(string title = null, string xlabel = null, string ylabel = null, string xscale = null) =>
            Ask("labels", w =>
            {
                if (title != null) w.WriteString("title", title);
                if (xlabel != null) w.WriteString("xlabel", xlabel);
                if (ylabel != null) w.WriteString("ylabel", ylabel);
                if (xscale != null) w.WriteString("xscale", xscale);
            });
        public static void Plot(TimeSeries s, string label = null, string style = null) { Plot(s.T, s.Y, label, style); XLabel("t in s"); }
        public static void Plot(double[] y, string label = null) => Plot(Enumerable.Range(0, y.Length).Select(i => (double)i).ToArray(), y, label);
        public static void Plot(Func<double, double> f, double a, double b, string label = null)
        {
            var x = Linspace(a, b, 400);
            Plot(x, x.Map(f), label);
        }

        /// <summary>Zeichnet alle Scope-Signale (oder die eines Scopes) über der Zeit.</summary>
        public static void Plot(SimResult r, string scope = null)
        {
            foreach (var (id, ys) in r.Scopes)
                if (scope == null || scope == id)
                    for (int i = 0; i < ys.Length; i++) Plot(r.T, ys[i], ys.Length > 1 ? $"{id}[{i}]" : id);
            XLabel("t in s");
        }
        public static void Plot(SimResult r, BlockRef scope) => Plot(r, scope.Id);
    }
}
