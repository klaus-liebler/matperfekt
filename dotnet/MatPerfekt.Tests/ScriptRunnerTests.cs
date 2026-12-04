using System.Text.Json;
using MatPerfekt.Compiler;
using Xunit;

namespace MatPerfekt.Tests;

public class ScriptRunnerTests
{
    /// <summary>Host-Attrappe: merkt sich alle Aufrufe, "simulate" liefert ein festes Ergebnis.</summary>
    private sealed class FakeHost
    {
        public readonly List<(string Op, string Json)> Calls = new();
        public string Current = """{"stopTime":5,"step":0.1,"blocks":[{"id":"G","type":"Gain","x":10,"y":20,"params":{"K":3}},{"id":"S","type":"Scope","x":0,"y":0,"params":{"Eingaenge":1}}],"lines":[{"from":{"block":"G","port":0},"to":{"block":"S","port":0}}]}""";
        public string Call(string op, string json)
        {
            Calls.Add((op, json));
            return op switch
            {
                "simulate" => """{"t":[0,0.5,1],"scopes":{"Scope3":[[0,0.4,0.6],[1,1,1]]}}""",
                "current" => Current,
                _ => "null",
            };
        }
        public IEnumerable<string> Printed => Calls.Where(c => c.Op == "print").Select(c => JsonSerializer.Deserialize<string>(c.Json)!);
    }

    private static (ScriptResult, FakeHost) Run(string src)
    {
        var host = new FakeHost();
        return (new ScriptRunner().Run(src, host.Call), host);
    }

    [Fact]
    public void BuildsModelSimulatesAndPlots()
    {
        var (r, host) = Run("""
            var m = new Model(stopTime: 1, step: 0.5);
            var u = m.Add("Step", new { Zeit = 0.2, Endwert = 1 });
            var g = m.Add("TransferFcn", new { Zaehler = new[] { 1.0 }, Nenner = new[] { 0.5, 1 } });
            var s = m.Add("Scope", new { Eingaenge = 2 });
            m.Chain(u, g).Connect(g, s.In(0)).Connect(u, s.In(1));
            var res = Simulate(m);
            Plot(res);
            Print($"Ende {res[s][0].Last():F2}");
            """);
        Assert.True(r.Success, r.Error + string.Join("\n", r.Diagnostics.Select(d => d.Message)));

        var sim = host.Calls.Single(c => c.Op == "simulate").Json;
        using var doc = JsonDocument.Parse(sim);
        var blocks = doc.RootElement.GetProperty("blocks");
        Assert.Equal(new[] { "Step1", "TransferFcn2", "Scope3" }, blocks.EnumerateArray().Select(b => b.GetProperty("id").GetString()));
        Assert.Equal(0.5, blocks[1].GetProperty("params").GetProperty("Nenner")[0].GetDouble());
        Assert.False(blocks[0].TryGetProperty("x", out _)); // Web-App ordnet an
        Assert.Equal(3, doc.RootElement.GetProperty("lines").GetArrayLength());

        Assert.Equal(2, host.Calls.Count(c => c.Op == "plot"));
        Assert.Equal(new[] { "Ende 0.60" }, host.Printed);
    }

    [Fact]
    public void SubplotsAndLabels()
    {
        var (r, host) = Run("""
            Figure("F");
            Subplot(2, 2, 1, "a"); Plot(new[] { 1.0, 2 }); XLabel("x"); YLabel("y");
            Subplot(2, 2, new[] { 3, 4 }); Plot(Sin, 0, 1, "sin"); Axis(0, 1);
            """);
        Assert.True(r.Success, r.Error + string.Join("\n", r.Diagnostics.Select(d => d.Message)));
        Assert.Equal(new[] { "figure", "subplot", "plot", "labels", "labels", "subplot", "plot", "labels" }, host.Calls.Select(c => c.Op));
        Assert.Equal("""{"rows":2,"cols":2,"span":[3,4]}""", host.Calls[5].Json);
        Assert.Equal("""{"xlim":[0,1],"ylim":[null,null]}""", host.Calls[7].Json);
    }

    [Fact]
    public void ControlToolboxScript()
    {
        var (r, host) = Run("""
            var s = Tf("s");
            Tf G = 4 / (s*s + 2*s + 10);
            Print(G);
            Figure("Sprung"); Step(G, Feedback(2 * G, 1));
            Figure("Bode"); var m = MarginPlot(G / s);
            Print(m);
            Print(StepInfo(G));
            var A = Mat("0 1; -10 -2");
            Print(Eig(A));
            Print(Inv(A));
            var Gd = C2d(G, 0.1, "tustin");
            Print(Pole(Gd));
            Ss sys = Ss(A, Mat("0; 1"), Mat("4 0"), 0);
            Print(Tf(sys));
            """);
        Assert.True(r.Success, r.Error + string.Join("\n", r.Diagnostics.Select(d => $"{d.Line + 1}: {d.Message}")));
        var printed = string.Join("\n", host.Printed);
        Assert.Contains("s^2 + 2 s + 10", printed);
        Assert.Contains("-1 + 3i", printed);
        Assert.Contains("Overshoot:    35.09", printed);
        Assert.Contains(host.Calls, c => c.Op == "labels" && c.Json.Contains("\"xscale\":\"log\""));
    }

    [Fact]
    public void SubplotRejectsInvalidCell()
    {
        var (r, _) = Run("Subplot(2, 2, 5);");
        Assert.False(r.Success);
        Assert.Contains("Feld 5 gibt es bei 2 × 2 nicht", r.Error);
    }

    [Fact]
    public void ConsoleOutputAndVectors()
    {
        var (r, host) = Run("""
            Console.WriteLine("Hallo");
            Print(Linspace(0, 1, 5));
            Print(Arange(0, 1, 0.25).Map(x => x * 2));
            Print(Round(Interp(new[] { 0.0, 1 }, new[] { 0.0, 10 }, 0.25), 3));
            """);
        Assert.True(r.Success, r.Error + string.Join("\n", r.Diagnostics.Select(d => d.Message)));
        Assert.Equal(new[] { "Hallo", "[0 0.25 0.5 0.75 1]", "[0 0.5 1 1.5 2]", "2.5" }, host.Printed);
    }

    [Fact]
    public void ReadsAndWritesCurrentModel()
    {
        var (r, host) = Run("""
            var m = CurrentModel();
            m["G"]["K"] = 5;
            Show(m);
            """);
        Assert.True(r.Success, r.Error);
        using var doc = JsonDocument.Parse(host.Calls.Single(c => c.Op == "show").Json);
        var g = doc.RootElement.GetProperty("blocks")[0];
        Assert.Equal(5, g.GetProperty("params").GetProperty("K").GetDouble());
        Assert.Equal(10, g.GetProperty("x").GetDouble());
        Assert.Equal(1, doc.RootElement.GetProperty("lines").GetArrayLength());
    }

    [Fact]
    public void CompileErrorHasScriptPosition()
    {
        var (r, _) = Run("var a = 1;\nint b = \"x\";");
        Assert.False(r.Success);
        var d = Assert.Single(r.Diagnostics, d => d.Severity == "error");
        Assert.Equal(1, d.Line);
    }

    [Fact]
    public void RuntimeErrorReportsLine()
    {
        var (r, host) = Run("Print(\"vorher\");\nvar m = new Model();\nm.Add(\"Gain\", new { K = \"zwei\" });");
        Assert.False(r.Success);
        Assert.Contains("Zahl oder double[] erwartet", r.Error);
        Assert.Equal(2, r.ErrorLine);
        Assert.Equal(new[] { "vorher" }, host.Printed);
    }
}
