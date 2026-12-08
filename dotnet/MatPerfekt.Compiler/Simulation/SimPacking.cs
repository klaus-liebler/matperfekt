// Übergabe an die Web-App: ein kleiner Kopf als JSON und alle Zahlen in einem double[] (schnell über die WASM-Grenze).
// Gegenstück: unpack() in web/src/engine/sim-core.ts.
using System.Text;
using System.Text.Json;

namespace MatPerfekt.Simulation;

public static class SimPacking
{
    /// <summary>
    /// Schritte ab from. Reihenfolge in data: t, die Eingänge jedes Scopes, die aufgezeichneten Signale, je Schritt ein Wert;
    /// dann die Ausgänge aller Blöcke im Schritt probe.
    /// </summary>
    public static string Pack(Simulator sim, int from, out double[] data)
    {
        var r = sim.Result;
        var n = r.T.Count - from;
        var probe = r.Probe;
        var size = n * (1 + r.Scopes.Sum(s => s.Channels.Length) + r.Recorded.Count) + (probe?.Values.Sum(v => v.Length) ?? 0);
        var d = data = new double[size];
        var k = 0;
        void Copy(List<double> y) { y.CopyTo(from, d, k, n); k += n; }
        Copy(r.T);
        foreach (var (_, ch) in r.Scopes) foreach (var y in ch) Copy(y);
        foreach (var (_, y) in r.Recorded) Copy(y);
        if (probe != null) foreach (var y in probe.Values) { y.CopyTo(d, k); k += y.Length; }

        using var ms = new MemoryStream();
        using (var w = new Utf8JsonWriter(ms))
        {
            w.WriteStartObject();
            w.WriteNumber("from", from);
            w.WriteNumber("n", n);
            w.WriteBoolean("done", sim.Done);
            if (r.Accepted > 0) { w.WriteNumber("accepted", r.Accepted); w.WriteNumber("rejected", r.Rejected); w.WriteNumber("minStep", r.MinStep); if (r.ZeroCrossings > 0) w.WriteNumber("zeroCrossings", r.ZeroCrossings); }
            w.WriteStartArray("scopes");
            foreach (var (id, ch) in r.Scopes) { w.WriteStartObject(); w.WriteString("id", id); w.WriteNumber("channels", ch.Length); w.WriteEndObject(); }
            w.WriteEndArray();
            w.WriteStartArray("recorded");
            foreach (var (id, _) in r.Recorded) w.WriteStringValue(id);
            w.WriteEndArray();
            // Vektorsignale: Breiten der Ein- und Ausgänge der Blöcke, bei denen nicht alles skalar ist
            var vectors = sim.Nodes.Where(n => n.InW.Any(w => w != 1) || n.OutW.Any(w => w != 1)).ToArray();
            if (vectors.Length > 0)
            {
                w.WriteStartArray("vectors");
                foreach (var v in vectors)
                {
                    w.WriteStartObject();
                    w.WriteString("id", v.Id);
                    w.WriteStartArray("in"); foreach (var x in v.InW) w.WriteNumberValue(x); w.WriteEndArray();
                    w.WriteStartArray("out"); foreach (var x in v.OutW) w.WriteNumberValue(x); w.WriteEndArray();
                    w.WriteEndObject();
                }
                w.WriteEndArray();
            }
            if (probe != null)
            {
                w.WriteStartArray("probe");
                foreach (var (id, y) in probe) { w.WriteStartObject(); w.WriteString("id", id); w.WriteNumber("n", y.Length); w.WriteEndObject(); }
                w.WriteEndArray();
            }
            // Endzustand (SimState) mit dem letzten Teil eines Laufs
            if (sim.Done && sim.SavesFinalState) { w.WritePropertyName("finalState"); w.WriteRawValue(sim.SaveState().ToJson()); }
            w.WriteEndObject();
        }
        return Encoding.UTF8.GetString(ms.ToArray());
    }

    public static string Error(SimulationException e) =>
        JsonSerializer.Serialize(new Dictionary<string, string?> { ["error"] = e.Message, ["blockId"] = e.BlockId }, ErrorJson.Default.DictionaryStringString);

    /// <summary>Messung aus dem Speicher des Geräts: {"pins":[…],"rate":…,"data":[…]}, leer: keine</summary>
    public static IHardware? Recording(string json)
    {
        if (string.IsNullOrWhiteSpace(json)) return null;
        using var doc = JsonDocument.Parse(json);
        var root = doc.RootElement;
        return new RecordingHw(root.GetProperty("pins").EnumerateArray().Select(p => p.GetInt32()).ToArray(), root.GetProperty("rate").GetDouble(),
            root.GetProperty("data").EnumerateArray().Select(p => p.GetDouble()).ToArray());
    }
}

[System.Text.Json.Serialization.JsonSerializable(typeof(Dictionary<string, string?>))]
internal partial class ErrorJson : System.Text.Json.Serialization.JsonSerializerContext { }

/// <summary>Je Pin ein Wert alle 1/rate Sekunden (wie Recording in web/src/engine/io.ts)</summary>
public sealed class RecordingHw(int[] pins, double rate, double[] data) : IHardware
{
    public double? Read(int pin, double t)
    {
        var k = Array.IndexOf(pins, pin);
        if (k < 0) return null;
        var n = data.Length / pins.Length;
        return data[(int)Math.Min(n - 1, Math.Floor(t * rate + 1e-6)) * pins.Length + k];
    }
}

/// <summary>Neueste Messwerte vom Gerät: Pin, Wert, Pin, Wert …</summary>
public sealed class PinSnapshot(double[] pairs) : IHardware
{
    public double? Read(int pin, double t)
    {
        for (var i = 0; i + 1 < pairs.Length; i += 2) if ((int)pairs[i] == pin) return pairs[i + 1];
        return null;
    }
}
