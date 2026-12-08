// Workspace übergeben: ein Tutorial-Versuch gibt seine Variablen an MatPerfekt weiter (Knopf „Workspace konservieren
// und zurück zu MatPerfekt“, web/src/tutorial/handover.ts). Übertragbar sind Werte, die sich ohne Verweise auf
// anderes beschreiben lassen: Zahlen, bool, string, Vektoren, Matrizen, Tf/Ss, Signale und Simulationsergebnisse.
#nullable disable
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;

namespace MatPerfekt.Scripting
{
    public static partial class Workspace
    {
        /// <summary>
        /// JSON {"vars":[{"name","type", …Wert}], "skipped":[{"name","type"}]}: skipped sind Variablen, deren Typ sich
        /// nicht übertragen lässt (Modelle, Funktionen, eigene Klassen …).
        /// </summary>
        public static string Conserve(List<(string Name, object Value)> vars)
        {
            using var stream = new MemoryStream();
            using (var w = new Utf8JsonWriter(stream))
            {
                w.WriteStartObject();
                var skipped = new List<(string, string)>();
                w.WriteStartArray("vars");
                foreach (var (name, value) in vars)
                {
                    var type = TransferType(value);
                    if (type == null) { skipped.Add((name, TypeName(value))); continue; }
                    w.WriteStartObject();
                    w.WriteString("name", name);
                    w.WriteString("type", type);
                    WriteValue(w, value);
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
        public static List<(string Name, string Type, string Code, object Value)> Restore(string json)
        {
            using var doc = JsonDocument.Parse(json);
            var result = new List<(string, string, string, object)>();
            foreach (var v in doc.RootElement.GetProperty("vars").EnumerateArray())
            {
                var type = v.GetProperty("type").GetString();
                var value = ReadValue(type, v);
                result.Add((v.GetProperty("name").GetString(), type, Code(type), value));
            }
            return result;
        }

        private static string TransferType(object v) => v switch
        {
            double => "double",
            int => "int",
            bool => "bool",
            string => "string",
            double[] => "double[]",
            Matrix => "Matrix",
            Tf => "Tf",
            Ss => "Ss",
            TimeSeries => "TimeSeries",
            SimResult => "SimResult",
            _ => null,
        };

        private static string Code(string type) => type switch
        {
            "double" or "int" or "bool" or "string" or "double[]" => type,
            _ => "global::MatPerfekt.Scripting." + type,
        };

        /// <summary>Typ wie im Quelltext: Func&lt;double, double&gt; statt Func`2.</summary>
        internal static string TypeName(object v) => v == null ? "null" : TypeName(v.GetType());
        private static string TypeName(Type t)
        {
            if (t.IsArray) return TypeName(t.GetElementType()) + "[" + new string(',', t.GetArrayRank() - 1) + "]";
            var simple = Type.GetTypeCode(t) switch
            {
                TypeCode.Double => "double", TypeCode.Int32 => "int", TypeCode.Boolean => "bool", TypeCode.String => "string",
                TypeCode.Single => "float", TypeCode.Int64 => "long", TypeCode.Decimal => "decimal", TypeCode.Char => "char", _ => null,
            };
            if (simple != null) return simple;
            if (t.Name.StartsWith("<>", StringComparison.Ordinal) || t.Name.Contains("AnonymousType")) return "anonym";
            if (!t.IsGenericType) return t.Name;
            var name = t.Name.Substring(0, t.Name.IndexOf('`') is var i and >= 0 ? i : t.Name.Length);
            if (name == "ValueTuple") return "(" + string.Join(", ", t.GetGenericArguments().Select(TypeName)) + ")";
            return name + "<" + string.Join(", ", t.GetGenericArguments().Select(TypeName)) + ">";
        }

        private static void WriteValue(Utf8JsonWriter w, object value)
        {
            switch (value)
            {
                case double d: w.WritePropertyName("value"); Number(w, d); break;
                case int i: w.WriteNumber("value", i); break;
                case bool b: w.WriteBoolean("value", b); break;
                case string s: w.WriteString("value", s); break;
                case double[] a: Numbers(w, "value", a); break;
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
                        foreach (var y in inputs) { w.WriteStartArray(); foreach (var x in y) Number(w, x); w.WriteEndArray(); }
                        w.WriteEndArray();
                    }
                    w.WriteEndObject();
                    w.WriteStartObject("out");
                    foreach (var (key, s) in r.Out) { w.WriteStartObject(key); Numbers(w, "t", s.T); Numbers(w, "y", s.Y); w.WriteEndObject(); }
                    w.WriteEndObject();
                    break;
            }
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
            w.WriteStartArray("v");
            for (int i = 0; i < m.Rows; i++) for (int j = 0; j < m.Cols; j++) Number(w, m[i, j]);
            w.WriteEndArray();
            w.WriteEndObject();
        }

        private static void Numbers(Utf8JsonWriter w, string key, double[] a)
        {
            w.WriteStartArray(key);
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
        private static double[] Nums(JsonElement e) => e.EnumerateArray().Select(Num).ToArray();

        private static Matrix ReadMatrix(JsonElement e)
        {
            var m = new Matrix(e.GetProperty("rows").GetInt32(), e.GetProperty("cols").GetInt32());
            var v = Nums(e.GetProperty("v"));
            for (int i = 0; i < m.Rows; i++) for (int j = 0; j < m.Cols; j++) m[i, j] = v[i * m.Cols + j];
            return m;
        }

        private static object ReadValue(string type, JsonElement v)
        {
            JsonElement P(string key) => v.GetProperty(key);
            T Lti<T>(T l) where T : Lti
            {
                if (v.TryGetProperty("label", out var name)) l.Name = name.GetString();
                if (v.TryGetProperty("delay", out var delay)) l.InputDelay = Num(delay);
                return l;
            }
            switch (type)
            {
                case "double": return Num(P("value"));
                case "int": return P("value").GetInt32();
                case "bool": return P("value").GetBoolean();
                case "string": return P("value").GetString();
                case "double[]": return Nums(P("value"));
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
                default: throw new ArgumentException($"Workspace: Typ {type} lässt sich nicht übertragen");
            }
        }
    }
}
