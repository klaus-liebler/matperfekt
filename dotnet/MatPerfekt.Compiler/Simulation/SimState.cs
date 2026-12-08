// Systemzustand speichern und laden (wie Simulinks „Final states“ mit Operating Point): Zeit, kontinuierliche Zustände
// und der Speicher jedes Blocks. Den Speicher liest der Kern aus den Feldern der Blöcke (Reflexion), so sind auch
// eigene C#-Blöcke und neue Blocktypen ohne Zusatzcode dabei. Parameter stehen zwar auch in Feldern, Bind setzt sie
// nach dem Laden aber wieder auf die Werte des Modells: Ein gespeicherter Zustand ändert keine Parameter.
using System.Collections;
using System.Globalization;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace MatPerfekt.Simulation;

/// <summary>Zustand eines Laufs zu einem Zeitpunkt; als JSON speicherbar.</summary>
public sealed class SimState
{
    public const int FormatVersion = 1;
    /// <summary>Zeit des Zustands</summary>
    public double T { get; init; }
    /// <summary>Zahl der gerechneten Schritte (T = K · H)</summary>
    public int K { get; init; }
    /// <summary>Schrittweite des Laufs</summary>
    public double H { get; init; }
    /// <summary>ode45: zuletzt gewählte innere Schrittweite</summary>
    public double InnerStep { get; init; }
    /// <summary>Kontinuierliche Zustände aller Blöcke</summary>
    public double[] X { get; init; } = [];
    /// <summary>Je Block: Typ, Lage der Zustände in X und Speicher je Instanz (elementweise Blöcke haben mehrere)</summary>
    public JsonObject Blocks { get; init; } = new();

    public string ToJson()
    {
        var o = new JsonObject
        {
            ["format"] = FormatVersion,
            ["t"] = StateCodec.Number(T),
            ["k"] = K,
            ["h"] = StateCodec.Number(H),
            ["innerStep"] = StateCodec.Number(InnerStep),
            ["x"] = new JsonArray(X.Select(StateCodec.Number).ToArray()),
            ["blocks"] = Blocks.DeepClone(),
        };
        return o.ToJsonString();
    }

    public static SimState Parse(string json)
    {
        JsonObject o;
        try { o = JsonNode.Parse(json) as JsonObject ?? throw new SimulationException("Anfangszustand: kein JSON-Objekt"); }
        catch (JsonException e) { throw new SimulationException($"Anfangszustand ist kein gültiges JSON: {e.Message}"); }
        if (o["format"]?.GetValue<int>() is not FormatVersion) throw new SimulationException("Anfangszustand: unbekanntes Format (format fehlt oder ist neuer)");
        return new SimState
        {
            T = StateCodec.Read(o["t"]),
            K = o["k"]!.GetValue<int>(),
            H = StateCodec.Read(o["h"]),
            InnerStep = StateCodec.Read(o["innerStep"]),
            X = (o["x"] as JsonArray ?? []).Select(StateCodec.Read).ToArray(),
            Blocks = (JsonObject?)o["blocks"]?.DeepClone() ?? new(),
        };
    }
}

/// <summary>Felder eines Blocks lesen und zurückschreiben.</summary>
internal static class StateCodec
{
    /// <summary>Zahl als JSON; NaN und ±∞ als Text wie in den Modelldateien</summary>
    public static JsonNode Number(double v) => double.IsFinite(v) ? JsonValue.Create(v) : JsonValue.Create(double.IsNaN(v) ? "NaN" : v > 0 ? "Infinity" : "-Infinity");
    public static double Read(JsonNode? n) => n is null ? double.NaN
        : n.GetValueKind() == JsonValueKind.String ? n.GetValue<string>() switch { "Infinity" => double.PositiveInfinity, "-Infinity" => double.NegativeInfinity, _ => double.NaN }
        : n.GetValue<double>();

    private const int MaxDepth = 6;
    private const BindingFlags Fields = BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.DeclaredOnly;

    /// <summary>Kein Zustand: Verweise auf Modell, Übersetzer und Code</summary>
    private static bool Skip(Type t) =>
        typeof(Delegate).IsAssignableFrom(t) || typeof(MemberInfo).IsAssignableFrom(t) || t == typeof(string)
        || t == typeof(Resolved) || t == typeof(Ctx) || t == typeof(Compiler.BlockType) || t == typeof(CompiledChart) || t == typeof(MatPerfekt.Numerics.FuzzySystem) || t == typeof(MatPerfekt.Numerics.DbcMessage) || t == typeof(CanBus)
        || t == typeof(MultibodyBlock.Joint) || t == typeof(MultibodyBlock.Solid) || t == typeof(MultibodyBlock.Attach)
        || (t.IsArray && t.GetElementType() is { } el && el != typeof(double) && Skip(el))
        || t.IsPointer || t.IsByRefLike;

    private static IEnumerable<FieldInfo> AllFields(Type t)
    {
        for (var c = t; c != null && c != typeof(SimBlock) && c != typeof(object) && c != typeof(ValueType); c = c.BaseType)
            foreach (var f in c.GetFields(Fields))
                if (!f.IsLiteral && !Skip(f.FieldType)) yield return f;
    }

    private static string Key(FieldInfo f, HashSet<string> used) => used.Add(f.Name) ? f.Name : $"{f.DeclaringType!.Name}.{f.Name}";

    public static JsonObject Save(object o) => SaveObject(o, 0, new(ReferenceEqualityComparer.Instance));

    private static JsonObject SaveObject(object o, int depth, HashSet<object> seen)
    {
        var r = new JsonObject();
        if (!o.GetType().IsValueType && !seen.Add(o)) return r;
        var used = new HashSet<string>();
        foreach (var f in AllFields(o.GetType()))
        {
            var key = Key(f, used);
            var v = f.GetValue(o);
            if (v != null && Skip(v.GetType())) continue;
            if (TrySave(v, depth, seen, out var n)) r[key] = n;
        }
        return r;
    }

    private static bool TrySave(object? v, int depth, HashSet<object> seen, out JsonNode? n)
    {
        n = null;
        switch (v)
        {
            case null: return true;
            case double d: n = Number(d); return true;
            case float f: n = Number(f); return true;
            case bool b: n = JsonValue.Create(b); return true;
            case int or long or short or byte or sbyte or ushort or uint or ulong: n = JsonValue.Create(Convert.ToDecimal(v, CultureInfo.InvariantCulture)); return true;
            case Enum e: n = JsonValue.Create(Convert.ToInt64(e, CultureInfo.InvariantCulture)); return true;
            case Array a when a.Rank == 1:
            {
                var arr = new JsonArray();
                foreach (var x in a) { if (!TrySave(x, depth + 1, seen, out var xn)) return false; arr.Add(xn); }
                n = arr; return true;
            }
            case IList l when v.GetType().IsGenericType && v.GetType().GetGenericTypeDefinition() == typeof(List<>):
            {
                var arr = new JsonArray();
                foreach (var x in l) { if (!TrySave(x, depth + 1, seen, out var xn)) return false; arr.Add(xn); }
                n = arr; return true;
            }
        }
        var t = v.GetType();
        if (depth >= MaxDepth || Skip(t) || t.Namespace?.StartsWith("System") == true && !t.Name.StartsWith("ValueTuple")) return false;
        n = SaveObject(v, depth + 1, seen);
        return true;
    }

    public static void Load(object o, JsonObject state) => LoadObject(o, state, 0);

    private static void LoadObject(object o, JsonObject state, int depth)
    {
        var used = new HashSet<string>();
        foreach (var f in AllFields(o.GetType()))
        {
            var key = Key(f, used);
            if (!state.TryGetPropertyValue(key, out var n)) continue;
            var cur = f.GetValue(o);
            if (cur != null && Skip(cur.GetType())) continue;
            if (TryLoad(f.FieldType, cur, n, depth, out var v)) f.SetValue(o, v);
        }
    }

    /// <summary>Neuer Wert für ein Feld vom Typ t mit dem bisherigen Wert cur; false: Feld nicht ändern</summary>
    private static bool TryLoad(Type t, object? cur, JsonNode? n, int depth, out object? v)
    {
        v = null;
        var under = Nullable.GetUnderlyingType(t);
        if (n is null) return under != null || !t.IsValueType;
        if (under != null) t = under;
        if (t == typeof(double)) { v = Read(n); return true; }
        if (t == typeof(float)) { v = (float)Read(n); return true; }
        if (t == typeof(bool)) { v = n.GetValue<bool>(); return true; }
        if (t.IsEnum) { v = Enum.ToObject(t, n.GetValue<long>()); return true; }
        if (t.IsPrimitive) { v = Convert.ChangeType(n.GetValue<decimal>(), t, CultureInfo.InvariantCulture); return true; }
        if (t.IsArray && t.GetArrayRank() == 1 && n is JsonArray ja)
        {
            var et = t.GetElementType()!;
            var a = cur is Array ca && ca.Length == ja.Count ? ca : Array.CreateInstance(et, ja.Count);
            for (var i = 0; i < ja.Count; i++)
                if (TryLoad(et, a.GetValue(i), ja[i], depth + 1, out var e)) a.SetValue(e, i);
            v = a; return true;
        }
        if (t.IsGenericType && t.GetGenericTypeDefinition() == typeof(List<>) && n is JsonArray jl)
        {
            var et = t.GetGenericArguments()[0];
            var l = (IList)(cur ?? Activator.CreateInstance(t)!);
            l.Clear();
            foreach (var x in jl) { if (TryLoad(et, null, x, depth + 1, out var e)) l.Add(e); else l.Add(et.IsValueType ? Activator.CreateInstance(et) : null); }
            v = l; return true;
        }
        if (n is JsonObject jo && depth < MaxDepth)
        {
            // Objekt (Ringpuffer, Instanz eines eigenen Blocks): in das vorhandene schreiben; Strukturen als Kopie
            var target = cur ?? (t.IsValueType ? Activator.CreateInstance(t) : null);
            if (target == null) return false;
            LoadObject(target, jo, depth + 1);
            v = target; return true;
        }
        return false;
    }
}
