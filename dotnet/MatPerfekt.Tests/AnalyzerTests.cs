using System.Text.Json;
using MatPerfekt.Compiler;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>System-Analysator (Api/Analyzer.cs): Felder, ein- und ausblendbare Systeme, Kennwerte.</summary>
public class AnalyzerTests
{
    private sealed class Host
    {
        public readonly List<(string Op, string Json)> Calls = new();
        public string Call(string op, string json) { Calls.Add((op, json)); return "null"; }
        public List<JsonElement> Ui => Calls.Where(c => c.Op == "ui").SelectMany(c => JsonDocument.Parse(c.Json).RootElement.EnumerateArray().Select(e => e.Clone())).ToList();
        public List<JsonElement> Ops(string op) => Calls.Where(c => c.Op == op).Select(c => JsonDocument.Parse(c.Json).RootElement.Clone()).ToList();
        public Dictionary<string, string> Readouts => Ui.Where(u => u.GetProperty("op").GetString() == "readout")
            .ToDictionary(u => u.GetProperty("name").GetString()!, u => u.GetProperty("text").GetString()!);
    }

    private static (ScriptRunner, Host) Run(string src)
    {
        var runner = new ScriptRunner();
        runner.ResetUi();
        var host = new Host();
        var r = runner.Run(src, host.Call);
        Assert.True(r.Success, r.Error + string.Join("; ", (r.Diagnostics ?? []).Select(d => d.Message)));
        return (runner, host);
    }

    private const string Zwei = """
        var s = Tf("s");
        var G1 = 1 / (s * s + 0.6 * s + 1); G1.Name = "schwach gedämpft";
        var G2 = 1 / (s + 1); G2.Name = "PT1";
        LinearSystemAnalyzer(G1, G2);
        """;

    [Fact]
    public void ZweiFelderUndSchalterJeSystem()
    {
        var (_, host) = Run(Zwei);
        var controls = host.Ui.Where(u => u.GetProperty("op").GetString() == "control").ToList();
        Assert.Equal(["Feld 1", "Feld 2", "Feld 3", "Feld 4", "schwach gedämpft", "PT1"], controls.Select(c => c.GetProperty("name").GetString()));
        Assert.Equal(2, host.Ops("subplot").Count);
        Assert.Equal(4, host.Ops("plot").Count); // zwei Systeme je Feld
        var r = host.Readouts;
        Assert.Equal("37,2 %", r["schwach gedämpft: Überschwingen"]); // e^(−πζ/√(1−ζ²)) mit ζ = 0,3
        Assert.Equal("0,0 %", r["PT1: Überschwingen"]);
        Assert.Equal("∞", r["PT1: Amplitudenreserve"]);
    }

    [Fact]
    public void FeldUmstellenUndSystemAusblenden()
    {
        var (runner, host) = Run(Zwei);
        host.Calls.Clear();
        Assert.Null(runner.Dispatch("""{"values":{"Feld 3":"Nyquist","PT1":false}}""", host.Call));
        var sub = host.Ops("subplot");
        Assert.Equal(3, sub.Count);
        Assert.Equal(2, sub[0].GetProperty("rows").GetInt32());
        // je Feld nur noch ein System, bei Nyquist dazu der Punkt −1
        Assert.Equal(4, host.Ops("plot").Count);
        Assert.DoesNotContain(host.Readouts.Keys, k => k.StartsWith("PT1"));
    }

    [Fact]
    public void InstabilUndFehler()
    {
        var (_, host) = Run("""LinearSystemAnalyzer(["Pol-Nullstellen"], Tf([1.0], [1.0, -1]));""");
        Assert.Equal("instabil", host.Readouts["Stabilität"]);
        var runner = new ScriptRunner(); runner.ResetUi();
        var r = runner.Run("""LinearSystemAnalyzer(Append(Tf([1.0], [1.0, 1]), Tf([1.0], [1.0, 2])));""", new Host().Call);
        Assert.False(r.Success);
        Assert.Contains("einen Kanal wählen", r.Error);
        r = runner.Run("""LinearSystemAnalyzer(["Wurzelort"], Tf([1.0], [1.0, 1]));""", new Host().Call);
        Assert.Contains("gibt es nicht", r.Error);
    }

    [Fact]
    public void BeispielskriptLaeuft()
    {
        var d = new DirectoryInfo(AppContext.BaseDirectory);
        while (d != null && !Directory.Exists(Path.Combine(d.FullName, "examples", "skripte"))) d = d.Parent;
        var (_, host) = Run(File.ReadAllText(Path.Combine(d!.FullName, "examples", "skripte", "17-systemanalysator.cs")));
        Assert.Equal(4, host.Ops("subplot").Count);
        Assert.Equal(4, host.Ui.Count(u => u.GetProperty("op").GetString() == "control" && u.GetProperty("kind").GetString() == "toggle"));
        Assert.Equal("∞", host.Readouts["D = 1: Amplitudenreserve"]);
    }
}
