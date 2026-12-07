using System.Text.Json;
using MatPerfekt.Compiler;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>Interaktive Skripte (Api/Ui.cs): Bedienelemente, Interact, Live, Messwerte, Flächen.</summary>
public class UiTests
{
    private sealed class Host
    {
        public readonly List<(string Op, string Json)> Calls = new();
        public string Call(string op, string json) { Calls.Add((op, json)); return "null"; }
        /// <summary>Alle UI-Meldungen (op ui kommt als JSON-Liste)</summary>
        public List<JsonElement> Ui => Calls.Where(c => c.Op == "ui").SelectMany(c => JsonDocument.Parse(c.Json).RootElement.EnumerateArray().Select(e => e.Clone())).ToList();
        public IEnumerable<string> Ops(string op) => Calls.Where(c => c.Op == op).Select(c => c.Json);
    }

    private static (ScriptRunner, Host, ScriptResult) Run(string src)
    {
        var runner = new ScriptRunner();
        runner.ResetUi();
        var host = new Host();
        var r = runner.Run(src, host.Call);
        return (runner, host, r);
    }

    [Fact]
    public void ControlsAreDeclaredAndInteractRunsAtOnce()
    {
        var (_, host, r) = Run("""
            var K = Slider("K_P", 0.1, 10, 2, unit: "", digits: 1);
            var art = Choice("Regler", "P", "PI");
            var an = Toggle("Wind");
            Interact(() => { Plot(new[] { 0.0, 1 }, new[] { 0.0, K * 2 }); Readout("K", K.Value, "", 1, ok: K > 1); });
            """);
        Assert.True(r.Success, r.Error + string.Join("; ", (r.Diagnostics ?? []).Select(d => d.Message)));
        var ui = host.Ui;
        Assert.Equal(new[] { "control", "control", "control", "interact", "redraw", "readout" }, ui.Select(u => u.GetProperty("op").GetString()));
        Assert.Equal("slider", ui[0].GetProperty("kind").GetString());
        Assert.Equal(2, ui[0].GetProperty("value").GetDouble());
        Assert.Equal(new[] { "P", "PI" }, ui[1].GetProperty("options").EnumerateArray().Select(e => e.GetString()));
        Assert.Equal("2,0", ui[5].GetProperty("text").GetString());
        Assert.True(ui[5].GetProperty("ok").GetBoolean());
        Assert.Single(host.Ops("plot"));
    }

    [Fact]
    public void DispatchTakesValuesAndRedrawsInOneBatch()
    {
        var (runner, host, r) = Run("""
            var K = Slider("K", 0, 10, 1);
            var art = Choice("Art", "A", "B");
            Interact(() => Readout("Wert", $"{art}:{K.Value}"));
            """);
        Assert.True(r.Success, r.Error);
        host.Calls.Clear();
        Assert.Null(runner.Dispatch("""{"values":{"K":7.5,"Art":"B"}}""", host.Call));
        Assert.Single(host.Ops("ui")); // eine Sammelmeldung
        var ui = host.Ui;
        Assert.Equal("redraw", ui[0].GetProperty("op").GetString());
        Assert.Equal("B:7.5", ui[1].GetProperty("text").GetString());
        // Grenzen gelten auch für Werte aus der Oberfläche
        host.Calls.Clear();
        runner.Dispatch("""{"values":{"K":99}}""", host.Call);
        Assert.Equal("B:10", host.Ui[1].GetProperty("text").GetString());
    }

    [Fact]
    public void ButtonAndLiveTick()
    {
        var (runner, host, r) = Run("""
            double x = 0, t = 0;
            var s = Strip("Weg", 10, new[] { "x" });
            Button("Stoß", () => x += 5);
            Live(dt => { t += dt; x *= 0.5; s.Add(t, x); Signal("x", x); });
            """);
        Assert.True(r.Success, r.Error);
        Assert.Contains(host.Ui, u => u.GetProperty("op").GetString() == "live");
        host.Calls.Clear();
        runner.Dispatch("""{"press":"Stoß"}""", host.Call);
        runner.Dispatch("""{"tick":0.1}""", host.Call);
        var add = host.Ui.First(u => u.GetProperty("op").GetString() == "strip-add");
        Assert.Equal(0.1, add.GetProperty("t").GetDouble(), 9);
        Assert.Equal(2.5, add.GetProperty("v")[0].GetDouble(), 9);
        Assert.Equal(2.5, host.Ui.First(u => u.GetProperty("op").GetString() == "signal").GetProperty("value").GetDouble(), 9);
    }

    [Fact]
    public void ErrorsInCallbacksAreReported()
    {
        var (runner, host, r) = Run("""
            var K = Slider("K", 0, 10, 1);
            Live(dt => { if (K > 5) throw new InvalidOperationException("zu groß"); });
            """);
        Assert.True(r.Success, r.Error);
        Assert.Null(runner.Dispatch("""{"tick":0.016}""", host.Call));
        Assert.Equal("InvalidOperationException: zu groß", runner.Dispatch("""{"values":{"K":8},"tick":0.016}""", host.Call));
    }

    [Fact]
    public void SceneFromAnonymousObject()
    {
        var (_, host, r) = Run("""
            var s = Scene(new { width = 800, height = 400, background = "#d7ebf5", objects = new object[] {
                new { type = "group", x = "x", rotate = "psi", children = new object[] { new { type = "path", d = "M0 0 L10 0", fill = "white" } } },
                new { type = "poly", points = new[] { new object[] { 0, "y" }, new object[] { 1, 2 } }, closed = true },
            } }).Show(1.4);
            Signal("psi", 12.5);
            """);
        Assert.True(r.Success, r.Error);
        var scene = host.Ui.First(u => u.GetProperty("op").GetString() == "scene");
        Assert.Equal(1.4, scene.GetProperty("weight").GetDouble());
        var objs = scene.GetProperty("scene").GetProperty("objects");
        Assert.Equal("psi", objs[0].GetProperty("rotate").GetString());
        Assert.Equal("y", objs[1].GetProperty("points")[0][1].GetString());
        Assert.True(objs[1].GetProperty("closed").GetBoolean());
    }

    [Fact]
    public void PlotAdditionsAndHandles()
    {
        var (runner, host, r) = Run("""
            var p = Handle("Pol", -1, 0.5);
            p.XMax = 0;
            Interact(() => { Plot(new[] { 0.0, 1 }, new[] { 0.0, 1 }, null, null, "#f00", 3); Band(0.4, 0.6); YLine(1, "Sollwert"); Point(p.X, -p.Y, "konjugiert", marker: "x"); AxisEqual(); Draw(p); });
            """);
        Assert.True(r.Success, r.Error + string.Join("; ", (r.Diagnostics ?? []).Select(d => d.Message)));
        Assert.Contains(host.Ops("plot"), j => j.Contains("\"nolegend\":true") && j.Contains("\"color\":\"#f00\""));
        Assert.Single(host.Ops("band"));
        Assert.Single(host.Ops("guide"));
        Assert.Contains(host.Ops("labels"), j => j.Contains("\"equal\":true"));
        host.Calls.Clear();
        runner.Dispatch("""{"values":{"Pol":[0.7,2]}}""", host.Call);
        var h = JsonDocument.Parse(host.Ops("handle").Single()).RootElement;
        Assert.Equal(0, h.GetProperty("x").GetDouble()); // XMax
        Assert.Equal(2, h.GetProperty("y").GetDouble());
    }

    [Fact]
    public void NewScriptForgetsOldCallbacks()
    {
        var (runner, host, _) = Run("""Live(dt => Print("alt"));""");
        runner.ResetUi();
        runner.Run("var a = 1;", host.Call);
        host.Calls.Clear();
        Assert.Null(runner.Dispatch("""{"tick":0.1}""", host.Call));
        Assert.DoesNotContain(host.Calls, c => c.Op == "print");
    }

    /// <summary>Segelboot „Am Ruder: Sie selbst“: handruder["Wert"] = an ? hand : 0 übergibt (Zieltyp object) den Slider selbst.</summary>
    [Fact]
    public void SliderAndToggleAsBlockParameter()
    {
        var (_, host, r) = Run("""
            var hand = Slider("Ihr Ruder", -30, 30, 12);
            var an = Toggle("An", true);
            var m = new Model(1, 0.1);
            var c = m.Add("Constant", new { Wert = 0 });
            c["Wert"] = an ? hand : 0;
            Print(c["Wert"]);
            c["Wert"] = an;
            Print(c["Wert"]);
            """);
        Assert.True(r.Success, r.Error + string.Join("; ", (r.Diagnostics ?? []).Select(d => d.Message)));
        Assert.Equal(new[] { "12", "1" }, host.Ops("print").Select(j => JsonDocument.Parse(j).RootElement.GetString()!.Trim()));
    }
}
