using System.Text.Json;
using MatPerfekt.Compiler;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>Workspace übergeben (Tutorial → MatPerfekt): CompiledScript.Conserve und ScriptRunner.Restore.</summary>
public class WorkspaceTransferTests
{
    private const string Script = """
        double k = 2;
        int n = 3;
        bool an = true;
        string text = "Hallo \"Welt\"";
        double[] v = { 1, double.NaN, double.PositiveInfinity };
        var A = Matrix.FromRows(new[] { 1.0, 2 }, new[] { 3.0, 4 });
        var G = Tf(new[] { 2.0 }, new[] { 1.0, 3 });
        G.Name = "Strecke";
        var S = Ss(G);
        var sig = new TimeSeries(new[] { 0.0, 1 }, new[] { 5.0, 6 });
        Func<double, double> f = x => x * k;
        var m = new Model(stopTime: 1, step: 0.1);
        var tik = Slider("k", 0, 10, 2);
        Live(dt => k += 1);
        """;

    [Fact]
    public void VorübersetztesSkriptGibtVariablenMitAktuellemWertWeiter()
    {
        var (image, diagnostics) = ScriptRunner.Precompile(Script, "Uebergabe");
        Assert.True(image != null, string.Join("; ", diagnostics.Select(d => d.Message)));
        CompiledScript.ResetUi();
        var host = (string op, string json) => "null";
        var r = CompiledScript.Run(image!, host);
        Assert.True(r.Success, r.Error);
        // Ein Takt von Live ändert k nach dem Lauf: Conserve sieht den neuen Wert
        Assert.Null(CompiledScript.Dispatch("""{"tick":0.1}""", host));

        var json = CompiledScript.Conserve();
        var root = JsonDocument.Parse(json).RootElement;
        var vars = root.GetProperty("vars").EnumerateArray().ToDictionary(v => v.GetProperty("name").GetString()!, v => v.Clone());
        Assert.Equal(new[] { "k", "n", "an", "text", "v", "A", "G", "S", "sig" }, vars.Keys);
        Assert.Equal(3, vars["k"].GetProperty("value").GetDouble());
        Assert.Equal("Matrix", vars["A"].GetProperty("type").GetString());
        var skipped = root.GetProperty("skipped").EnumerateArray().ToDictionary(v => v.GetProperty("name").GetString()!, v => v.GetProperty("type").GetString());
        Assert.Equal("Func<double, double>", skipped["f"]);
        Assert.Equal("Model", skipped["m"]);
        Assert.Equal("Slider", skipped["tik"]);

        var runner = new ScriptRunner();
        Assert.Equal(vars.Keys, runner.Restore(json));
        var lines = new List<string>();
        var r2 = runner.Run("""
            Print($"{k} {n} {an} {text} {v[1]} {v[2]} {A[1, 0]} {G.Name} {Dcgain(G)} {S.Order} {sig.Y[1]}");
            """, (op, j) => { if (op == "print") lines.Add(JsonSerializer.Deserialize<string>(j)!); return "null"; });
        Assert.True(r2.Success, r2.Error + string.Join("; ", r2.Diagnostics.Select(d => d.Message)));
        Assert.Equal("3 3 True Hallo \"Welt\" NaN Infinity 3 Strecke 0.6666666666666666 1 6", lines.Single());
    }

    [Fact]
    public void ToWorkspaceDatenUndSimulationsergebnisse()
    {
        var src = """
            var m = new Model(stopTime: 1, step: 0.5);
            var u = m.Add("Constant", new { Wert = 2 });
            var w = m.Add("To Workspace", new { Name = "h" });
            var s = m.Add("Scope");
            m.Connect(u, w); m.Connect(u, s);
            var r = Simulate(m);
            """;
        var (image, diagnostics) = ScriptRunner.Precompile(src, "Uebergabe2");
        Assert.True(image != null, string.Join("; ", diagnostics.Select(d => d.Message)));
        // Antwort des Simulators wie aus der Web-App: Zeit, Scopes und To-Workspace-Signale
        var res = CompiledScript.Run(image!, (op, json) => op == "simulate" ? """{"t":[0,0.5,1],"scopes":{"Scope":[[2,2,2]]},"out":{"h":[2,2,2]}}""" : "null");
        Assert.True(res.Success, res.Error);
        var json = CompiledScript.Conserve();
        var runner = new ScriptRunner();
        var names = runner.Restore(json);
        Assert.Contains("r", names);
        Assert.Contains("h", names);
        var lines = new List<string>();
        var r2 = runner.Run("""Print($"{h.Y[^1]} {r.T.Length} {r.Out["h"].Y[0]}");""", (op, j) => { if (op == "print") lines.Add(JsonSerializer.Deserialize<string>(j)!); return "null"; });
        Assert.True(r2.Success, r2.Error + string.Join("; ", r2.Diagnostics.Select(d => d.Message)));
        Assert.Equal("2 3 2", lines.Single());
    }
}
