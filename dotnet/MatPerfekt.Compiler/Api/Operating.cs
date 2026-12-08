// Arbeitspunkt bestimmen aus Skripten (wie operspec/findop in Simulink Control Design). Gerechnet wird im Simulationskern
// (Simulation/Findop.cs); Linearize(…, op: op) linearisiert danach genau um diesen Punkt.
#nullable disable
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.Json;

namespace MatPerfekt.Scripting
{
    /// <summary>
    /// Vorgaben für Findop (wie operspec): Input(signal, wert) setzt ein Signal fest, FreeInput(signal, start) lässt es suchen,
    /// Output(signal, ziel) gibt einen Zielwert vor. Signale wie bei Linearize: Block-ID, Ausgang 1 als "Block:1".
    /// </summary>
    public sealed class OperSpec
    {
        internal readonly List<(string Signal, double Value, bool Known)> Inputs = new();
        internal readonly List<(string Signal, double Value)> Outputs = new();
        public OperSpec Input(string signal, double value) { Inputs.Add((Check(signal), value, true)); return this; }
        public OperSpec FreeInput(string signal, double start = 0) { Inputs.Add((Check(signal), start, false)); return this; }
        public OperSpec Output(string signal, double target) { Outputs.Add((Check(signal), target)); return this; }
        /// <summary>Höchstzahl der Schritte (Levenberg-Marquardt)</summary>
        public int MaxIterations { get; set; } = 200;
        private static string Check(string s) => string.IsNullOrWhiteSpace(s) ? throw new ArgumentException("OperSpec: Signal fehlt") : s.Trim();
    }

    /// <summary>Ergebnis von Findop: stationärer Arbeitspunkt mit Zuständen, Eingängen und vorgegebenen Signalen.</summary>
    public sealed class OperatingPoint
    {
        public string[] States { get; internal set; }
        public double[] X { get; internal set; }
        /// <summary>Ableitungen im Arbeitspunkt (stationär: nahe null)</summary>
        public double[] Dx { get; internal set; }
        public string[] Inputs { get; internal set; }
        public double[] U { get; internal set; }
        public string[] Outputs { get; internal set; }
        public double[] Y { get; internal set; }
        public bool Converged { get; internal set; }
        public double Residual { get; internal set; }
        public int Iterations { get; internal set; }
        /// <summary>Zeit, zu der die Quellen des Modells gelten</summary>
        public double Time { get; internal set; }
        /// <summary>Zustände, die sich nicht in Ruhe bringen lassen</summary>
        public string[] Unsteady { get; internal set; }
        internal bool[] Known;
        internal (string Block, double Value)[] Delays;

        /// <summary>Wert eines Zustands, Eingangs oder vorgegebenen Signals nach Namen</summary>
        public double this[string name]
        {
            get
            {
                int i = Array.IndexOf(States, name); if (i >= 0) return X[i];
                i = Array.IndexOf(Inputs, name); if (i >= 0) return U[i];
                i = Array.IndexOf(Outputs, name); if (i >= 0) return Y[i];
                throw new ArgumentException($"Arbeitspunkt: \"{name}\" gibt es nicht. Zustände: {string.Join(", ", States)}; Eingänge: {string.Join(", ", Inputs)}; Ausgänge: {string.Join(", ", Outputs)}");
            }
        }

        public override string ToString()
        {
            var sb = new StringBuilder();
            sb.Append(Converged ? "Arbeitspunkt gefunden" : "Kein Arbeitspunkt gefunden, bester Versuch").Append($" ({Iterations} Schritte, Rest {Script.Num(Residual)})");
            if (States.Length > 0) sb.Append("\nZustände:\n").Append(string.Join("\n", States.Select((s, i) => $"  {s} = {Script.Num(X[i])}{(Math.Abs(Dx[i]) > 1e-6 ? $"   (Ableitung {Script.Num(Dx[i])})" : "")}")));
            if (Inputs.Length > 0) sb.Append("\nEingänge:\n").Append(string.Join("\n", Inputs.Select((s, i) => $"  {s} = {Script.Num(U[i])}{(Known[i] ? "" : "   (gesucht)")}")));
            if (Outputs.Length > 0) sb.Append("\nAusgänge:\n").Append(string.Join("\n", Outputs.Select((s, i) => $"  {s} = {Script.Num(Y[i])}")));
            if (Unsteady.Length > 0) sb.Append($"\nNicht in Ruhe: {string.Join(", ", Unsteady)}");
            return sb.ToString();
        }
    }

    public static partial class Script
    {
        /// <summary>Erste Vorgaben für Findop (wie operspec): new OperSpec().FreeInput("Zulauf").Output("Füllstand", 4)</summary>
        public static OperSpec Operspec() => new();

        /// <summary>
        /// Stationärer Arbeitspunkt (wie findop): alle Ableitungen null, Zielwerte erreicht, freie Eingänge passend. Ohne spec
        /// gelten die Quellen des Modells zur Zeit t; Startwerte sind die Zustände der Simulation zur Zeit t.
        /// parameters wie bei Sim.
        /// </summary>
        public static OperatingPoint Findop(string model, OperSpec spec = null, double t = 0, object parameters = null) =>
            FindopCore(w => w.WriteString("name", model ?? throw new ArgumentNullException(nameof(model))), spec ?? new OperSpec(), t, parameters);

        public static OperatingPoint Findop(Model model, OperSpec spec = null, double t = 0, object parameters = null) =>
            FindopCore(ModelBody(model), spec ?? new OperSpec(), t, parameters);

        private static (string Block, int Port) SignalPoint(string s, string tool)
        {
            var colon = s.LastIndexOf(':');
            return colon > 0 && int.TryParse(s.Substring(colon + 1), out var port) ? (s.Substring(0, colon).Trim(), port) : (s.Trim(), 0);
        }

        private static OperatingPoint FindopCore(Action<Utf8JsonWriter> model, OperSpec spec, double t, object parameters)
        {
            if (!(t >= 0) || double.IsInfinity(t)) throw new ArgumentException("Findop: t muss endlich und ≥ 0 sein");
            var op = SimRequest("linearize", model, Pairs(parameters), reply =>
            {
                using var doc = JsonDocument.Parse(reply);
                var r = doc.RootElement;
                static double N(JsonElement e) => e.ValueKind == JsonValueKind.Number ? e.GetDouble() : double.NaN;
                static double[] Nums(JsonElement e) => e.EnumerateArray().Select(N).ToArray();
                static string[] Strs(JsonElement e) => e.EnumerateArray().Select(x => x.GetString()).ToArray();
                return new OperatingPoint
                {
                    X = Nums(r.GetProperty("x")), States = Strs(r.GetProperty("states")), Dx = Nums(r.GetProperty("dx")),
                    U = Nums(r.GetProperty("u")), Y = Nums(r.GetProperty("y")),
                    Inputs = spec.Inputs.Select(i => i.Signal).ToArray(), Outputs = spec.Outputs.Select(o => o.Signal).ToArray(),
                    Known = spec.Inputs.Select(i => i.Known).ToArray(),
                    Converged = r.GetProperty("converged").GetBoolean(), Residual = N(r.GetProperty("residual")), Iterations = r.GetProperty("iterations").GetInt32(),
                    Time = N(r.GetProperty("time")), Unsteady = Strs(r.GetProperty("unsteady")),
                    Delays = r.GetProperty("delays").EnumerateArray().Select(d => (d.GetProperty("block").GetString(), N(d.GetProperty("value")))).ToArray(),
                };
            }, w =>
            {
                w.WriteNumber("t", t);
                w.WriteStartArray("inputs"); w.WriteEndArray();
                w.WriteStartArray("outputs"); w.WriteEndArray();
                w.WriteStartObject("trim");
                w.WriteStartArray("inputs");
                foreach (var (s, v, known) in spec.Inputs)
                {
                    var (b, p) = SignalPoint(s, "Findop");
                    w.WriteStartObject(); w.WriteString("block", b); w.WriteNumber("port", p); w.WriteNumber("value", v); w.WriteBoolean("known", known); w.WriteEndObject();
                }
                w.WriteEndArray();
                w.WriteStartArray("outputs");
                foreach (var (s, v) in spec.Outputs)
                {
                    var (b, p) = SignalPoint(s, "Findop");
                    w.WriteStartObject(); w.WriteString("block", b); w.WriteNumber("port", p); w.WriteNumber("value", v); w.WriteEndObject();
                }
                w.WriteEndArray();
                w.WriteNumber("maxIterations", spec.MaxIterations);
                w.WriteEndObject();
            });
            if (!op.Converged) Print($"Hinweis: Findop hat keinen Arbeitspunkt gefunden (Rest {Num(op.Residual)}){(op.Unsteady.Length > 0 ? $", nicht in Ruhe: {string.Join(", ", op.Unsteady)}" : "")}");
            return op;
        }

        /// <summary>Arbeitspunkt für den Kern (Teil der Anfrage von Linearize)</summary>
        internal static void WriteOp(Utf8JsonWriter w, OperatingPoint op)
        {
            w.WriteStartObject("op");
            WriteNumbers(w, "x", op.X);
            w.WriteStartArray("inputs");
            for (int i = 0; i < op.Inputs.Length; i++)
            {
                var (b, p) = SignalPoint(op.Inputs[i], "Linearize");
                w.WriteStartObject(); w.WriteString("block", b); w.WriteNumber("port", p); w.WriteNumber("value", op.U[i]); w.WriteEndObject();
            }
            w.WriteEndArray();
            w.WriteStartArray("delays");
            foreach (var (b, v) in op.Delays) { w.WriteStartObject(); w.WriteString("block", b); w.WriteNumber("value", v); w.WriteEndObject(); }
            w.WriteEndArray();
            w.WriteEndObject();
        }
    }
}
