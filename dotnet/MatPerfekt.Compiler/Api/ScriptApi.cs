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
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;

namespace MatPerfekt.Scripting
{
    /// <summary>Verbindung zur Web-App. Wird vom Skript-Runner gesetzt.</summary>
    public static class Host
    {
        public static Func<string, string, string> Call = (op, json) => throw new InvalidOperationException("Kein Host verbunden");
        /// <summary>Zeile (0-basiert) der zuletzt begonnenen Skriptanweisung, für Fehlermeldungen.</summary>
        public static int Line = -1;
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

        public BlockRef this[string id] => blocks.FirstOrDefault(b => b.Id == id) ?? throw new KeyNotFoundException($"Kein Block {id}");

        public Model Connect(Port from, Port to)
        {
            if (!blocks.Contains(from.Block) || !blocks.Contains(to.Block)) throw new ArgumentException("Block gehört nicht zu diesem Modell");
            if (lines.Any(l => l.To.Block == to.Block && l.To.Index == to.Index))
                throw new ArgumentException($"Eingang {to.Index} von {to.Block.Id} ist schon verbunden");
            lines.Add((from, to));
            return this;
        }
        public Model Connect(BlockRef from, BlockRef to) => Connect(from.Out(0), to.In(0));
        public Model Connect(BlockRef from, Port to) => Connect(from.Out(0), to);
        public Model Connect(Port from, BlockRef to) => Connect(from, to.In(0));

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
                w.WriteNumber("stopTime", StopTime);
                w.WriteNumber("step", Step);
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
            var m = new Model(r.GetProperty("stopTime").GetDouble(), r.GetProperty("step").GetDouble());
            foreach (var e in r.GetProperty("blocks").EnumerateArray())
            {
                var b = m.Add(e.GetProperty("type").GetString(), null, e.GetProperty("id").GetString());
                if (e.TryGetProperty("x", out var x)) b.X = x.GetDouble();
                if (e.TryGetProperty("y", out var y)) b.Y = y.GetDouble();
                foreach (var p in e.GetProperty("params").EnumerateObject())
                    b.Params[p.Name] = p.Value.ValueKind == JsonValueKind.Array
                        ? p.Value.EnumerateArray().Select(v => v.GetDouble()).ToArray()
                        : p.Value.GetDouble();
            }
            foreach (var l in r.GetProperty("lines").EnumerateArray())
            {
                Port P(string k) { var o = l.GetProperty(k); return new Port(m[o.GetProperty("block").GetString()], o.GetProperty("port").GetInt32()); }
                m.Connect(P("from"), P("to"));
            }
            return m;
        }
    }

    /// <summary>Ergebnis einer Simulation: Zeitvektor und die Eingänge jedes Scopes.</summary>
    public sealed class SimResult
    {
        internal SimResult(double[] t, Dictionary<string, double[][]> scopes) { T = t; Scopes = scopes; }
        public double[] T { get; }
        public IReadOnlyDictionary<string, double[][]> Scopes { get; }
        /// <summary>Alle Eingänge eines Scopes: r["Scope5"][0].</summary>
        public double[][] this[string scope] => Scopes.TryGetValue(scope, out var s) ? s : throw new KeyNotFoundException($"Kein Scope {scope}");
        public double[][] this[BlockRef scope] => this[scope.Id];
    }

    public static class Script
    {
        private static string Ask(string op, Action<Utf8JsonWriter> body)
        {
            var ms = new MemoryStream();
            using (var w = new Utf8JsonWriter(ms)) { w.WriteStartObject(); body(w); w.WriteEndObject(); }
            return Host.Call(op, Encoding.UTF8.GetString(ms.ToArray()));
        }

        private static void Array(Utf8JsonWriter w, string name, IEnumerable<double> v)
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
            _ => throw new ArgumentException($"Parameter {id}.{name}: Zahl oder double[] erwartet, nicht {v?.GetType().Name ?? "null"}"),
        };

        /// <summary>Gibt einen Wert im Ausgabefenster aus (Vektoren und Matrizen lesbar formatiert).</summary>
        public static void Print(object value = null) => Console.WriteLine(Format(value));

        public static string Format(object value) => value switch
        {
            null => "",
            string s => s,
            double d => d.ToString("G6", CultureInfo.InvariantCulture),
            double[] v => "[" + string.Join(" ", v.Select(e => e.ToString("G6", CultureInfo.InvariantCulture))) + "]",
            double[][] m => string.Join("\n", m.Select(Format)),
            double[,] m => string.Join("\n", Enumerable.Range(0, m.GetLength(0)).Select(i => Format(Enumerable.Range(0, m.GetLength(1)).Select(j => m[i, j]).ToArray()))),
            System.Collections.IEnumerable e => "[" + string.Join(", ", e.Cast<object>().Select(Format)) + "]",
            IFormattable f => f.ToString(null, CultureInfo.InvariantCulture),
            _ => value.ToString(),
        };

        // ---- Vektoren (wie in MATLAB) ----
        public static double[] Linspace(double a, double b, int n = 100) =>
            n == 1 ? new[] { b } : Enumerable.Range(0, n).Select(i => a + (b - a) * i / (n - 1)).ToArray();
        /// <summary>a:step:b</summary>
        public static double[] Arange(double a, double b, double step = 1)
        {
            if (step == 0) throw new ArgumentException("Schrittweite 0");
            var n = (int)Math.Floor((b - a) / step + 1e-10) + 1;
            return n <= 0 ? System.Array.Empty<double>() : Enumerable.Range(0, n).Select(i => a + i * step).ToArray();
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
            using var doc = JsonDocument.Parse(Host.Call("simulate", m.ToJson()));
            var r = doc.RootElement;
            var t = r.GetProperty("t").EnumerateArray().Select(e => e.GetDouble()).ToArray();
            var scopes = new Dictionary<string, double[][]>();
            foreach (var s in r.GetProperty("scopes").EnumerateObject())
                scopes[s.Name] = s.Value.EnumerateArray().Select(a => a.EnumerateArray().Select(e => e.ValueKind == JsonValueKind.Number ? e.GetDouble() : double.NaN).ToArray()).ToArray();
            return new SimResult(t, scopes);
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

        /// <summary>Überschrift des aktuellen (Teil-)Diagramms.</summary>
        public static void Title(string text) => Ask("labels", w => w.WriteString("title", text ?? ""));
        public static void XLabel(string text) => Ask("labels", w => w.WriteString("xlabel", text ?? ""));
        public static void YLabel(string text) => Ask("labels", w => w.WriteString("ylabel", text ?? ""));

        /// <summary>Wertebereich der Achsen; double.NaN lässt eine Grenze automatisch.</summary>
        public static void Axis(double xmin, double xmax, double ymin = double.NaN, double ymax = double.NaN) =>
            Ask("labels", w => { Array(w, "xlim", new[] { xmin, xmax }); Array(w, "ylim", new[] { ymin, ymax }); });

        public static void Plot(double[] x, double[] y, string label = null)
        {
            if (x.Length != y.Length) throw new ArgumentException($"Plot: x hat {x.Length}, y hat {y.Length} Werte");
            Ask("plot", w => { Array(w, "x", x); Array(w, "y", y); w.WriteString("label", label ?? ""); });
        }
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
