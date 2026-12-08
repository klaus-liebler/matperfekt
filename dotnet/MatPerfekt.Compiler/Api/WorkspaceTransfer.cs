// Workspace als JSON: die Workspace-Datei *.mpws (Save/Load, Knöpfe im Workspace, Doppelklick im Explorer) und die
// Übergabe aus einem Tutorial (Knopf „Workspace konservieren und zurück zu MatPerfekt“, web/src/tutorial/handover.ts).
// Übertragbar sind Werte, die sich ohne Verweise auf anderes beschreiben lassen: Zahlen, bool, string, Arrays davon,
// Complex, Matrizen, Tf/Ss, Signale, Simulationsergebnisse und -zustände, IdData, Tabellen, Struct (auch aus .mat) und
// object[] (Zellen). Lange Zahlenreihen stehen als Base64 (Float64, little endian) in {"f64": "…"}.
// Gegenstück in TypeScript: web/src/script/workspace-file.ts (Format, .mat-Import in mat-file.ts).
#nullable disable
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Numerics;
using System.Text;
using System.Text.Json;

namespace MatPerfekt.Scripting
{
    /// <summary>
    /// Struktur mit benannten Feldern, wie ein MATLAB-struct (aus .mat-Dateien und als Ergebnis von Load):
    /// s["name"], s.Get&lt;double[]&gt;("y"), s.Fields. Die Reihenfolge der Felder bleibt erhalten.
    /// </summary>
    public sealed class Struct
    {
        private readonly List<string> order = new();
        private readonly Dictionary<string, object> values = new();
        public Struct() { }
        public Struct(IEnumerable<(string Name, object Value)> fields) { foreach (var (n, v) in fields) this[n] = v; }
        /// <summary>Namen der Felder in ihrer Reihenfolge</summary>
        public string[] Fields => order.ToArray();
        public int Count => order.Count;
        public bool Has(string field) => values.ContainsKey(field);
        public object this[string field]
        {
            get => values.TryGetValue(field, out var v) ? v : throw new KeyNotFoundException($"Struct: Feld \"{field}\" gibt es nicht. Vorhanden: {string.Join(", ", order)}");
            set { if (!values.ContainsKey(field)) order.Add(field); values[field] = value; }
        }
        /// <summary>Feld mit Typ: s.Get&lt;double[]&gt;("y"); eine Zahl passt auch zu double[], ein Vektor zu Matrix (Spalte)</summary>
        public T Get<T>(string field)
        {
            var v = this[field];
            if (v is T t) return t;
            object c = typeof(T) == typeof(double[]) && v is double d ? new[] { d }
                : typeof(T) == typeof(Matrix) && v is double[] a ? Matrix.Column(a)
                : typeof(T) == typeof(double) && v is int i ? (double)i : null;
            return c is T ok ? ok : throw new InvalidCastException($"Struct: Feld \"{field}\" ist {Workspace.TypeName(v)}, nicht {typeof(T).Name}");
        }
        public override string ToString() => $"struct mit {order.Count} Feld{(order.Count == 1 ? "" : "ern")}: {string.Join(", ", order)}";
    }

    public static partial class Workspace
    {
        public const string FileFormat = "MatPerfekt-Workspace";
        /// <summary>Ab so vielen Zahlen Base64 statt JSON-Zahlen</summary>
        private const int Base64From = 16;

        /// <summary>
        /// JSON {"format", "version", "vars":[{"name","type", …Wert}], "skipped":[{"name","type"}]}: skipped sind Variablen,
        /// deren Typ sich nicht übertragen lässt (Modelle, Funktionen, eigene Klassen …).
        /// </summary>
        public static string Conserve(List<(string Name, object Value)> vars)
        {
            using var stream = new MemoryStream();
            using (var w = new Utf8JsonWriter(stream, new JsonWriterOptions { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }))
            {
                w.WriteStartObject();
                w.WriteString("format", FileFormat);
                w.WriteNumber("version", 1);
                var skipped = new List<(string, string)>();
                w.WriteStartArray("vars");
                foreach (var (name, value) in vars)
                {
                    var type = TransferType(value);
                    if (type == null) { skipped.Add((name, TypeName(value))); continue; }
                    w.WriteStartObject();
                    w.WriteString("name", name);
                    WriteValue(w, value, type);
                    w.WriteEndObject();
                }
                w.WriteEndArray();
                w.WriteStartArray("skipped");
                foreach (var (name, type) in skipped) { w.WriteStartObject(); w.WriteString("name", name); w.WriteString("type", type); w.WriteEndObject(); }
                w.WriteEndArray();
                w.WriteEndObject();
            }
            return Encoding.UTF8.GetString(stream.ToArray());
        }

        /// <summary>Gegenstück zu Conserve: Name, angezeigter Typ, Typ als C#-Code (für die Felder des nächsten Laufs) und Wert.</summary>
        public static List<(string Name, string Type, string Code, object Value)> Restore(string json) =>
            Read(json).Select(v => (v.Name, v.Type, Code(v.Type), v.Value)).ToList();

        /// <summary>Nur Name und Typ (für die Felder eines Skripts, das die Datei mit Load liest), ohne Werte.</summary>
        public static List<(string Name, string Type, string Code)> Peek(string json)
        {
            using var doc = Parse(json);
            return doc.RootElement.GetProperty("vars").EnumerateArray().Select(v => v.GetProperty("type").GetString()).Zip(
                doc.RootElement.GetProperty("vars").EnumerateArray().Select(v => v.GetProperty("name").GetString()), (t, n) => (n, t, Code(t))).ToList();
        }

        private static JsonDocument Parse(string json)
        {
            JsonDocument doc;
            try { doc = JsonDocument.Parse(json); }
            catch (JsonException e) { throw new ArgumentException($"keine Workspace-Datei ({e.Message})"); }
            if (doc.RootElement.ValueKind != JsonValueKind.Object || !doc.RootElement.TryGetProperty("vars", out _)) throw new ArgumentException("keine Workspace-Datei (Liste \"vars\" fehlt)");
            return doc;
        }

        /// <summary>Variablen mit Typ und Wert; nicht lesbare werfen mit Namen.</summary>
        internal static List<(string Name, string Type, object Value)> Read(string json)
        {
            using var doc = Parse(json);
            var result = new List<(string, string, object)>();
            foreach (var v in doc.RootElement.GetProperty("vars").EnumerateArray())
            {
                var (name, type) = (v.GetProperty("name").GetString(), v.GetProperty("type").GetString());
                try { result.Add((name, type, ReadValue(type, v))); }
                catch (Exception e) when (e is not ArgumentException { Message: var m } || !m.StartsWith("Workspace:")) { throw new ArgumentException($"Variable {name} ({type}): {e.Message}", e); }
            }
            return result;
        }

        /// <summary>Übersprungene Variablen der Datei (aus .mat: MATLAB-Objekte …) mit Grund</summary>
        internal static List<(string Name, string Type, string Reason)> Skipped(string json)
        {
            using var doc = Parse(json);
            return doc.RootElement.TryGetProperty("skipped", out var s) ? s.EnumerateArray().Select(x => (x.GetProperty("name").GetString(), x.TryGetProperty("type", out var t) ? t.GetString() : "",
                x.TryGetProperty("reason", out var r) ? r.GetString() : null)).ToList() : new();
        }

        /// <summary>Name des Typs in der Datei; null, wenn er sich nicht übertragen lässt.</summary>
        private static string TransferType(object v) => v switch
        {
            double => "double",
            int => "int",
            bool => "bool",
            string => "string",
            double[] => "double[]",
            int[] => "int[]",
            bool[] => "bool[]",
            string[] => "string[]",
            Complex => "Complex",
            Complex[] => "Complex[]",
            Matrix => "Matrix",
            Tf => "Tf",
            Ss => "Ss",
            TimeSeries => "TimeSeries",
            SimResult => "SimResult",
            SimState => "SimState",
            IdData => "IdData",
            DataTable => "DataTable",
            Struct => "Struct",
            Struct[] => "Struct[]",
            object[] => "object[]",
            _ => null,
        };

        private static string Code(string type) => type switch
        {
            "double" or "int" or "bool" or "string" or "double[]" or "int[]" or "bool[]" or "string[]" or "object[]" => type,
            "Complex" or "Complex[]" => "global::System.Numerics." + type,
            _ => "global::MatPerfekt.Scripting." + type,
        };

        /// <summary>Typ wie im Quelltext: Func&lt;double, double&gt; statt Func`2.</summary>
        public static string TypeName(object v) => v == null ? "null" : TypeName(v.GetType());
        private static string TypeName(Type t)
        {
            if (t.IsArray) return TypeName(t.GetElementType()) + "[" + new string(',', t.GetArrayRank() - 1) + "]";
            var simple = Type.GetTypeCode(t) switch
            {
                TypeCode.Double => "double", TypeCode.Int32 => "int", TypeCode.Boolean => "bool", TypeCode.String => "string",
                TypeCode.Single => "float", TypeCode.Int64 => "long", TypeCode.Decimal => "decimal", TypeCode.Char => "char", _ => null,
            };
            if (simple != null) return simple;
            if (t == typeof(object)) return "object";
            if (t.Name.StartsWith("<>", StringComparison.Ordinal) || t.Name.Contains("AnonymousType")) return "anonym";
            if (!t.IsGenericType) return t.Name;
            var name = t.Name.Substring(0, t.Name.IndexOf('`') is var i and >= 0 ? i : t.Name.Length);
            if (name == "ValueTuple") return "(" + string.Join(", ", t.GetGenericArguments().Select(TypeName)) + ")";
            return name + "<" + string.Join(", ", t.GetGenericArguments().Select(TypeName)) + ">";
        }

        /// <summary>"type" und die Felder des Werts in das offene Objekt</summary>
        private static void WriteValue(Utf8JsonWriter w, object value, string type)
        {
            w.WriteString("type", type);
            switch (value)
            {
                case double d: w.WritePropertyName("value"); Number(w, d); break;
                case int i: w.WriteNumber("value", i); break;
                case bool b: w.WriteBoolean("value", b); break;
                case string s: w.WriteString("value", s); break;
                case double[] a: Numbers(w, "value", a); break;
                case int[] a: Numbers(w, "value", a.Select(x => (double)x).ToArray()); break;
                case bool[] a: w.WriteStartArray("value"); foreach (var x in a) w.WriteBooleanValue(x); w.WriteEndArray(); break;
                case string[] a: w.WriteStartArray("value"); foreach (var x in a) w.WriteStringValue(x); w.WriteEndArray(); break;
                case Complex c: w.WritePropertyName("re"); Number(w, c.Real); w.WritePropertyName("im"); Number(w, c.Imaginary); break;
                case Complex[] a: Numbers(w, "re", a.Select(c => c.Real).ToArray()); Numbers(w, "im", a.Select(c => c.Imaginary).ToArray()); break;
                case Matrix m: w.WritePropertyName("value"); WriteMatrix(w, m); break;
                case Tf t:
                    Numbers(w, "num", t.Num); Numbers(w, "den", t.Den); LtiProps(w, t);
                    break;
                case Ss s:
                    foreach (var (key, m) in new[] { ("a", s.A), ("b", s.B), ("c", s.C), ("d", s.D) }) { w.WritePropertyName(key); WriteMatrix(w, m); }
                    LtiProps(w, s);
                    break;
                case TimeSeries ts: Numbers(w, "t", ts.T); Numbers(w, "y", ts.Y); break;
                case SimResult r:
                    Numbers(w, "t", r.T);
                    w.WriteStartObject("scopes");
                    foreach (var (scope, inputs) in r.Scopes)
                    {
                        w.WriteStartArray(scope);
                        foreach (var y in inputs) NumbersValue(w, y);
                        w.WriteEndArray();
                    }
                    w.WriteEndObject();
                    w.WriteStartObject("out");
                    foreach (var (key, s) in r.Out) { w.WriteStartObject(key); Numbers(w, "t", s.T); Numbers(w, "y", s.Y); w.WriteEndObject(); }
                    w.WriteEndObject();
                    break;
                case SimState st: w.WriteString("json", st.Json); break;
                case IdData d:
                    Numbers(w, "t", d.T); Numbers(w, "y", d.Y); Numbers(w, "u", d.U);
                    w.WritePropertyName("y0"); Number(w, d.Y0); w.WritePropertyName("u0"); Number(w, d.U0);
                    w.WriteString("outputName", d.OutputName); w.WriteString("inputName", d.InputName);
                    w.WriteString("outputUnit", d.OutputUnit); w.WriteString("inputUnit", d.InputUnit);
                    break;
                case DataTable dt:
                    w.WriteStartArray("names"); foreach (var n in dt.Names) w.WriteStringValue(n); w.WriteEndArray();
                    w.WritePropertyName("value"); WriteMatrix(w, dt.Data);
                    break;
                case Struct st: WriteFields(w, st); break;
                case Struct[] a:
                    w.WriteStartArray("items");
                    foreach (var st in a) { w.WriteStartObject(); WriteFields(w, st); w.WriteEndObject(); }
                    w.WriteEndArray();
                    break;
                case object[] a:
                    w.WriteStartArray("items");
                    foreach (var x in a) { w.WriteStartObject(); WriteValue(w, x, TransferType(x) ?? "null"); w.WriteEndObject(); }
                    w.WriteEndArray();
                    break;
            }
        }

        /// <summary>Felder eines Struct; nicht übertragbare als "null" mit Grund</summary>
        private static void WriteFields(Utf8JsonWriter w, Struct st)
        {
            w.WriteStartArray("fields");
            foreach (var f in st.Fields)
            {
                var v = st[f];
                w.WriteStartObject();
                w.WriteString("name", f);
                var type = TransferType(v);
                if (type == null) { w.WriteString("type", "null"); w.WriteString("reason", $"{TypeName(v)} nicht übertragbar"); }
                else WriteValue(w, v, type);
                w.WriteEndObject();
            }
            w.WriteEndArray();
        }

        private static void LtiProps(Utf8JsonWriter w, Lti l)
        {
            w.WritePropertyName("ts"); Number(w, l.Ts);
            if (!string.IsNullOrEmpty(l.Name)) w.WriteString("label", l.Name);
            if (l.InputDelay != 0) { w.WritePropertyName("delay"); Number(w, l.InputDelay); }
        }

        private static void WriteMatrix(Utf8JsonWriter w, Matrix m)
        {
            w.WriteStartObject();
            w.WriteNumber("rows", m.Rows); w.WriteNumber("cols", m.Cols);
            var v = new double[m.Rows * m.Cols];
            for (int i = 0; i < m.Rows; i++) for (int j = 0; j < m.Cols; j++) v[i * m.Cols + j] = m[i, j];
            Numbers(w, "v", v);
            w.WriteEndObject();
        }

        private static void Numbers(Utf8JsonWriter w, string key, double[] a)
        {
            w.WritePropertyName(key);
            NumbersValue(w, a);
        }

        /// <summary>Kurz als JSON-Zahlen, lang als {"f64": Base64}</summary>
        private static void NumbersValue(Utf8JsonWriter w, double[] a)
        {
            if (a.Length >= Base64From)
            {
                var bytes = new byte[a.Length * 8];
                for (int i = 0; i < a.Length; i++) System.Buffers.Binary.BinaryPrimitives.WriteDoubleLittleEndian(bytes.AsSpan(i * 8), a[i]);
                w.WriteStartObject(); w.WriteString("f64", Convert.ToBase64String(bytes)); w.WriteEndObject();
                return;
            }
            w.WriteStartArray();
            foreach (var x in a) Number(w, x);
            w.WriteEndArray();
        }

        /// <summary>NaN und ±Inf kennt JSON nicht: als Text.</summary>
        private static void Number(Utf8JsonWriter w, double d)
        {
            if (double.IsFinite(d)) w.WriteNumberValue(d);
            else w.WriteStringValue(d.ToString(CultureInfo.InvariantCulture));
        }

        private static double Num(JsonElement e) => e.ValueKind == JsonValueKind.String ? double.Parse(e.GetString(), CultureInfo.InvariantCulture) : e.GetDouble();
        private static double[] Nums(JsonElement e)
        {
            if (e.ValueKind == JsonValueKind.Object && e.TryGetProperty("f64", out var b))
            {
                var bytes = Convert.FromBase64String(b.GetString());
                var a = new double[bytes.Length / 8];
                for (int i = 0; i < a.Length; i++) a[i] = System.Buffers.Binary.BinaryPrimitives.ReadDoubleLittleEndian(bytes.AsSpan(i * 8));
                return a;
            }
            return e.EnumerateArray().Select(Num).ToArray();
        }

        private static Matrix ReadMatrix(JsonElement e)
        {
            var m = new Matrix(e.GetProperty("rows").GetInt32(), e.GetProperty("cols").GetInt32());
            var v = Nums(e.GetProperty("v"));
            for (int i = 0; i < m.Rows; i++) for (int j = 0; j < m.Cols; j++) m[i, j] = v[i * m.Cols + j];
            return m;
        }

        private static Struct ReadFields(JsonElement v) =>
            new(v.GetProperty("fields").EnumerateArray().Select(f => (f.GetProperty("name").GetString(), ReadValue(f.GetProperty("type").GetString(), f))));

        private static object ReadValue(string type, JsonElement v)
        {
            JsonElement P(string key) => v.GetProperty(key);
            string S(string key, string fallback) => v.TryGetProperty(key, out var x) ? x.GetString() : fallback;
            T Lti<T>(T l) where T : Lti
            {
                if (v.TryGetProperty("label", out var name)) l.Name = name.GetString();
                if (v.TryGetProperty("delay", out var delay)) l.InputDelay = Num(delay);
                return l;
            }
            switch (type)
            {
                case "null": return null;
                case "double": return Num(P("value"));
                case "int": return (int)Num(P("value"));
                case "bool": return P("value").GetBoolean();
                case "string": return P("value").GetString();
                case "double[]": return Nums(P("value"));
                case "int[]": return Nums(P("value")).Select(x => (int)x).ToArray();
                case "bool[]": return P("value").EnumerateArray().Select(x => x.GetBoolean()).ToArray();
                case "string[]": return P("value").EnumerateArray().Select(x => x.GetString()).ToArray();
                case "Complex": return new Complex(Num(P("re")), Num(P("im")));
                case "Complex[]": return Nums(P("re")).Zip(Nums(P("im")), (re, im) => new Complex(re, im)).ToArray();
                case "Matrix": return ReadMatrix(P("value"));
                case "Tf": return Lti(new Tf(Nums(P("num")), Nums(P("den")), Num(P("ts"))));
                case "Ss": return Lti(new Ss(ReadMatrix(P("a")), ReadMatrix(P("b")), ReadMatrix(P("c")), ReadMatrix(P("d")), Num(P("ts"))));
                case "TimeSeries": return new TimeSeries(Nums(P("t")), Nums(P("y")));
                case "SimResult":
                    var scopes = P("scopes").EnumerateObject().ToDictionary(s => s.Name, s => s.Value.EnumerateArray().Select(Nums).ToArray());
                    return new SimResult(Nums(P("t")), scopes)
                    {
                        Out = P("out").EnumerateObject().ToDictionary(s => s.Name, s => new TimeSeries(Nums(s.Value.GetProperty("t")), Nums(s.Value.GetProperty("y")))),
                    };
                case "SimState": return new SimState(P("json").GetString());
                case "IdData":
                    return new IdData(Nums(P("t")), Nums(P("y")), Nums(P("u")))
                    {
                        Y0 = Num(P("y0")), U0 = Num(P("u0")),
                        OutputName = S("outputName", "y"), InputName = S("inputName", "u"), OutputUnit = S("outputUnit", ""), InputUnit = S("inputUnit", ""),
                    };
                case "DataTable": return new DataTable(P("names").EnumerateArray().Select(x => x.GetString()).ToArray(), ReadMatrix(P("value")));
                case "Struct": return ReadFields(v);
                case "Struct[]": return P("items").EnumerateArray().Select(ReadFields).ToArray();
                case "object[]": return P("items").EnumerateArray().Select(x => ReadValue(x.GetProperty("type").GetString(), x)).ToArray();
                default: throw new ArgumentException($"Workspace: Typ {type} lässt sich nicht übertragen");
            }
        }
    }
}
