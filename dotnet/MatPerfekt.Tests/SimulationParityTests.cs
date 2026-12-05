using System.IO.Compression;
using System.Text.Json;
using System.Text.Json.Nodes;
using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>
/// Der C#-Simulationskern rechnet die Modelle nach, die der frühere TypeScript-Simulator in den Vitest-Tests gerechnet hat
/// (eingefrorene Läufe des früheren TypeScript-Simulators in web/test/fixtures/sim). Gleiche Ergebnisse, gleiche Fehlermeldungen.
/// </summary>
public class SimulationParityTests
{
    private static readonly JsonSerializerOptions Options = new() { PropertyNameCaseInsensitive = true };

    public static IEnumerable<object[]> Cases()
    {
        foreach (var (file, lines) in Files())
            for (var i = 0; i < lines.Length; i++) yield return [file, i];
    }

    private static IEnumerable<(string, string[])> Files()
    {
        var dir = Path.Combine(RepoRoot(), "web", "test", "fixtures", "sim");
        foreach (var f in Directory.GetFiles(dir).Order())
        {
            string text;
            if (f.EndsWith(".jsonl.gz"))
            {
                using var gz = new GZipStream(File.OpenRead(f), CompressionMode.Decompress);
                text = new StreamReader(gz).ReadToEnd();
            }
            else if (f.EndsWith(".jsonl")) text = File.ReadAllText(f);
            else continue;
            yield return (Path.GetFileName(f), text.Split('\n', StringSplitOptions.RemoveEmptyEntries));
        }
    }

    private static readonly Dictionary<string, string[]> Cache = Files().ToDictionary(f => f.Item1, f => f.Item2);

    [Theory]
    [MemberData(nameof(Cases))]
    public void GleichesErgebnisWieTypeScript(string file, int index)
    {
        var entry = JsonNode.Parse(Cache[file][index])!;
        var name = (string?)entry["name"];
        var model = entry["model"].Deserialize<SimModel>(Options)!;
        var probe = (int?)entry["probe"];
        SimResult r;
        try
        {
            r = new Simulator(model, Library.Resolver(), probe).Run();
        }
        catch (SimulationException e)
        {
            Assert.True(entry["error"] != null, $"{name}: unerwarteter Fehler {e.Message}");
            Assert.Equal((string?)entry["error"]!["message"], e.Message);
            Assert.Equal((string?)entry["error"]!["blockId"], e.BlockId);
            return;
        }
        Assert.True(entry["error"] == null, $"{name}: erwartet war der Fehler {entry["error"]?["message"]}");
        var res = entry["result"]!;
        int stride = (int)res["stride"]!, n = (int)res["n"]!;
        Assert.Equal(n, r.T.Count);
        void Same(string what, JsonArray expected, IList<double> actual)
        {
            for (var i = 0; i < expected.Count; i++)
            {
                var a = actual[i * stride];
                var e = expected[i];
                if (e == null) { Assert.False(double.IsFinite(a), $"{name}, {what}[{i * stride}]: {a} statt NaN/∞"); continue; }
                var v = (double)e;
                Assert.True(Math.Abs(a - v) <= 1e-9 * Math.Max(1, Math.Abs(v)), $"{name}, {what}[{i * stride}]: C# {a:R}, TypeScript {v:R}");
            }
        }
        Same("t", res["t"]!.AsArray(), r.T);
        var scopes = res["scopes"]!.AsObject();
        Assert.Equal(scopes.Select(s => s.Key), r.Scopes.Select(s => s.Id));
        foreach (var (id, ch) in r.Scopes)
        {
            var exp = scopes[id]!.AsArray();
            Assert.Equal(exp.Count, ch.Length);
            for (var j = 0; j < ch.Length; j++) Same($"{id}[{j}]", exp[j]!.AsArray(), ch[j]);
        }
        var recorded = res["recorded"]!.AsObject();
        Assert.Equal(recorded.Select(s => s.Key), r.Recorded.Select(s => s.Id));
        foreach (var (id, y) in r.Recorded) Same(id, recorded[id]!.AsArray(), y);
        if (res["probe"] is JsonObject p)
        {
            Assert.NotNull(r.Probe);
            Assert.Equal(p.Select(s => s.Key).Order(), r.Probe!.Keys.Order());
            foreach (var (id, y) in r.Probe) Same($"probe {id}", p[id]!.AsArray(), y);
        }
        else Assert.Null(r.Probe);
    }

    private static string RepoRoot()
    {
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d != null; d = d.Parent)
            if (Directory.Exists(Path.Combine(d.FullName, "firmware")) && Directory.Exists(Path.Combine(d.FullName, "web"))) return d.FullName;
        throw new DirectoryNotFoundException("Wurzel des Repos nicht gefunden");
    }
}
