using System.Text.Json;
using MatPerfekt.Compiler;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>Fenster Systemidentifikation (Api/IdentApp.cs): schätzen, vergleichen, übernehmen, über die Oberfläche bedient.</summary>
public class IdentAppTests
{
    private sealed class Host
    {
        public readonly List<(string Op, string Json)> Calls = new();
        public string Call(string op, string json) { Calls.Add((op, json)); return "null"; }
        public List<JsonElement> Ui => Calls.Where(c => c.Op == "ui").SelectMany(c => JsonDocument.Parse(c.Json).RootElement.EnumerateArray().Select(e => e.Clone())).ToList();
        public Dictionary<string, string> Readouts => Ui.Where(u => u.GetProperty("op").GetString() == "readout")
            .GroupBy(u => u.GetProperty("name").GetString()!).ToDictionary(g => g.Key, g => g.Last().GetProperty("text").GetString()!);
    }

    [Fact]
    public void SchaetzenVergleichenUebernehmen()
    {
        var runner = new ScriptRunner();
        runner.ResetUi();
        var host = new Host();
        var r = runner.Run("""
            Rng(1);
            var u = Idinput(600, "rbs", new[] { 0, 0.3 });
            var y = Filter(new[] { 0, 0.4, 0.2 }, new[] { 1, -1.2, 0.5 }, u).Zip(Randn(600), (a, b) => a + 0.05 * b).ToArray();
            var d = new IdData(y, u, 0.1) { Y0 = 0, U0 = 0 };
            SystemIdentification(d);
            """, host.Call);
        Assert.True(r.Success, r.Error + string.Join("; ", (r.Diagnostics ?? []).Select(x => x.Message)));
        var controls = host.Ui.Where(u => u.GetProperty("op").GetString() == "control").Select(u => u.GetProperty("name").GetString()).ToList();
        Assert.Contains("Struktur", controls);
        Assert.Contains("Schätzen", controls);
        Assert.Contains("Ins Workspace", controls);
        Assert.StartsWith("noch keins", host.Readouts["Modelle"]);

        // Arx(2,2,1) und Oe(1,1,1) schätzen; Fit an den Prüfdaten (zweite Hälfte)
        Assert.Null(runner.Dispatch("""{"values":{"Struktur":"Arx","Ordnung n":2,"Totzeit nk (Takte)":1},"press":"Schätzen"}""", host.Call));
        Assert.Null(runner.Dispatch("""{"values":{"Struktur":"Oe","Ordnung n":1},"press":"Schätzen"}""", host.Call));
        var ro = host.Readouts;
        Assert.Matches(@"^Fit [89]\d\.\d %, FPE", ro["Nr. 1: arx221"]);
        Assert.True(ro.ContainsKey("Nr. 2: oe111"), string.Join(", ", ro.Keys));
        Assert.Equal("arx221", ro["Übernehmen"]);

        // Ansichten wechseln ohne Fehler, Residuen des gewählten Modells
        foreach (var v in new[] { "Sprungantwort", "Bode", "Residuen" })
            Assert.Null(runner.Dispatch("{\"values\":{\"Ansicht\":\"" + v + "\"}}", host.Call));
        Assert.Null(runner.Dispatch("""{"values":{"Übernehmen":"zuletzt geschätzt"}}""", host.Call));
        Assert.Equal("oe111", host.Readouts["Übernehmen"]);
        Assert.Null(runner.Dispatch("""{"press":"Ins Workspace"}""", host.Call));
        host.Calls.Clear();
        runner.Report(host.Call);
        Assert.Contains("\"oe111\"", string.Join("", host.Calls.Where(c => c.Op == "vars").Select(c => c.Json)));
        Assert.Null(runner.Dispatch("""{"values":{"Übernehmen":"Nr. 6"}}""", host.Call));
        Assert.Equal("–", host.Readouts["Übernehmen"]);
        Assert.Contains("gibt es nicht", runner.Dispatch("""{"press":"Als Code"}""", host.Call));
        Assert.Null(runner.Dispatch("""{"press":"Liste leeren"}""", host.Call));
    }
}
