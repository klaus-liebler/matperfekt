using System.Text.Json;
using MatPerfekt.Compiler;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>Sim("modell", Parameter) aus Skripten: was an die Web-App geht und welche Variablen dabei gelten.</summary>
public class SimApiTests
{
    private const string Result = """{"t":[0,1],"scopes":{"Scope":[[0,1],[2,3]]},"out":{"y":[5,6]}}""";

    private static (ScriptResult R, List<JsonElement> Sent, List<string> Seen, List<string> Printed) Run(string src, string workspace = "")
    {
        var runner = new ScriptRunner();
        var sent = new List<JsonElement>();
        var seen = new List<string>();
        var printed = new List<string>();
        string Host(string op, string json)
        {
            switch (op)
            {
                case "sim-model":
                    sent.Add(JsonDocument.Parse(json).RootElement.Clone());
                    // Wie der Host: rechnet die Ausdrücke des Modells mitten in der Anfrage aus
                    var v = runner.Evaluate(["2*Kp"])[0];
                    seen.Add(v.Error ?? v.Value![0].ToString(System.Globalization.CultureInfo.InvariantCulture));
                    return Result;
                case "print": printed.Add(JsonSerializer.Deserialize<string>(json)!); return "null";
                default: return "null";
            }
        }
        if (workspace != "") Assert.True(runner.Command(workspace, Host).Success);
        return (runner.Run(src, Host), sent, seen, printed);
    }

    [Fact]
    public void SendsBlockParametersSettingsAndVariables()
    {
        var (r, sent, seen, printed) = Run("""
            var res = Sim("pid-regelkreis", ("Regler.Kp", 3), ("Kp", 1.5), ("StopTime", 20), ("Solver", "ode45"), ("Strecke.Nenner", new[] { 1.0, 2, 1 }));
            Print(res["Scope"][1][1]); Print(res.Out["y"].Y[1]); Print(res.T.Length);
            """);
        Assert.True(r.Success, r.Error);
        var q = Assert.Single(sent);
        Assert.Equal("pid-regelkreis", q.GetProperty("name").GetString());
        Assert.Equal("""[{"block":"Regler","param":"Kp","value":3},{"block":"Strecke","param":"Nenner","value":[1,2,1]}]""", q.GetProperty("blocks").GetRawText());
        Assert.Equal("""{"stopTime":20,"solver":"ode45"}""", q.GetProperty("settings").GetRawText());
        Assert.Equal("""["Kp"]""", q.GetProperty("vars").GetRawText());
        Assert.Equal(["3"], seen); // 2*Kp mit Kp = 1,5 nur während des Laufs
        Assert.Equal(["3", "6", "2"], printed);
    }

    [Fact]
    public void VariablesOnlyHoldDuringTheRun()
    {
        var (r, _, seen, printed) = Run("""
            foreach (var kp in new[] { 1, 2 }) Sim("m", new { Kp = kp });
            Sim("m");
            Print(Kp);
            """, "Kp = 10;");
        Assert.True(r.Success, r.Error);
        Assert.Equal(["2", "4", "20"], seen);
        Assert.Equal(["10"], printed);
    }

    [Fact]
    public void ModelFromScriptAndNoWorkspaceVariables()
    {
        var (r, sent, _, printed) = Run("""
            var m = new Model(stopTime: 1, step: 0.5);
            var g = m.Add("Gain", new { K = 2 });
            Sim(m, ("Gain1.K", 4));
            Print(Workspace.Watched.Any(w => w.Name == "y") ? "y da" : "kein y");
            """);
        Assert.True(r.Success, r.Error);
        var q = Assert.Single(sent);
        Assert.Equal(1, q.GetProperty("model").GetProperty("stopTime").GetDouble());
        Assert.False(q.TryGetProperty("name", out _));
        Assert.Equal("kein y", printed.Single());
    }
}
