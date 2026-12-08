using System.Text.Json;
using MatPerfekt.Compiler;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>Fenster MPC Designer (Api/MpcApp.cs): einstellen, Grenzen einschalten, Kennwerte lesen, übernehmen.</summary>
public class MpcAppTests
{
    private sealed class Host
    {
        public readonly List<(string Op, string Json)> Calls = new();
        public string Call(string op, string json) { Calls.Add((op, json)); return "null"; }
        public List<JsonElement> Ui => Calls.Where(c => c.Op == "ui").SelectMany(c => JsonDocument.Parse(c.Json).RootElement.EnumerateArray().Select(e => e.Clone())).ToList();
        public Dictionary<string, string> Readouts => Ui.Where(u => u.GetProperty("op").GetString() == "readout")
            .GroupBy(u => u.GetProperty("name").GetString()!).ToDictionary(g => g.Key, g => g.Last().GetProperty("text").GetString()!);
    }

    private static double Zahl(string text) => double.Parse(text.Split(' ')[0].Replace(',', '.'), System.Globalization.CultureInfo.InvariantCulture);

    [Fact]
    public void EinstellenBegrenzenUebernehmen()
    {
        var runner = new ScriptRunner();
        runner.ResetUi();
        var host = new Host();
        var r = runner.Run("var G = Tf([2], [1, 3, 2]); MpcDesigner(G);", host.Call);
        Assert.True(r.Success, r.Error + string.Join("; ", (r.Diagnostics ?? []).Select(x => x.Message)));
        var controls = host.Ui.Where(u => u.GetProperty("op").GetString() == "control").Select(u => u.GetProperty("name").GetString()).ToList();
        Assert.Contains("Prädiktionshorizont p", controls);
        Assert.Contains("u begrenzen", controls);
        Assert.Contains("Als Block", controls);
        var ro = host.Readouts;
        Assert.StartsWith("0,05", ro["Abtastzeit"]);                // schnellster Pol −2: ein Zehntel von 1/2 s
        Assert.Equal("gelöst", ro["QP"]);
        double uFrei = Zahl(ro["größtes |u|"]);

        // u begrenzen: das größte u sinkt auf die Grenze, der Sollwert wird trotzdem erreicht
        Assert.Null(runner.Dispatch("""{"values":{"u begrenzen":true}}""", host.Call));
        ro = host.Readouts;
        Assert.True(Zahl(ro["größtes |u|"]) < uFrei * 0.51, ro["größtes |u|"]);
        Assert.True(Zahl(ro["Bleibende Abweichung"]) < 0.01);

        // Störsprung: wird ausgeregelt
        Assert.Null(runner.Dispatch("""{"values":{"Störsprung am Ausgang":true,"Gewicht Δu":0.01}}""", host.Call));
        Assert.True(Zahl(host.Readouts["Bleibende Abweichung"]) < 0.01);

        Assert.Null(runner.Dispatch("""{"press":"Ins Workspace"}""", host.Call));
        host.Calls.Clear();
        runner.Report(host.Call);
        Assert.Contains("\"mpcobj\"", string.Join("", host.Calls.Where(c => c.Op == "vars").Select(c => c.Json)));
        host.Calls.Clear();
        Assert.Null(runner.Dispatch("""{"press":"Als Code"}""", host.Call));
        Assert.Contains("new Mpc(G, 0.05, 20, 3) { RateWeight = 0.01, UMin = -", string.Join("", host.Calls.Select(c => c.Json)));
    }
}
