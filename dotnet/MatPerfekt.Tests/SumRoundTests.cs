using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>Runder Summierer (SumRound): Vorzeichen aus der Operatorenfolge, rechnet wie die Summe; Lage der Ports zählt nicht.</summary>
public class SumRoundTests
{
    private static SimBlockInstance B(string id, string type, (string, double)[]? p = null, string? ops = null) =>
        new() { Id = id, Type = type, P = (p ?? []).ToDictionary(x => x.Item1, x => x.Item2), V = new(), S = ops == null ? new() : new() { ["Operatoren"] = ops } };
    private static SimLine L(string from, string to, int port = 0) => new() { From = new() { Block = from, Port = 0 }, To = new() { Block = to, Port = port } };

    private static double Sum(string? ops, params double[] u)
    {
        var blocks = u.Select((x, i) => B($"c{i}", "Constant", [("Wert", x)])).ToList();
        blocks.Add(B("s", "SumRound", [("Startwinkel", 90), ("Drehrichtung", 0), ("Schrittwinkel", 90)], ops));
        blocks.Add(B("r", "ToWorkspace"));
        var lines = u.Select((_, i) => L($"c{i}", "s", i)).Append(L("s", "r")).ToList();
        var res = new Simulator(new SimModel { StopTime = 0.1, Step = 0.1, Solver = "rk4", Blocks = [.. blocks], Lines = [.. lines] }, Library.Resolver()).Run();
        return res.Recorded.Single(x => x.Id == "r").Y[^1];
    }

    [Fact]
    public void VorgabePlusMinus() => Assert.Equal(3 - 5, Sum(null, 3, 5));

    [Theory]
    [InlineData("+ -", 1 - 2)]
    [InlineData("++-", 1 + 2 - 4)]
    [InlineData("- + −", -1 + 2 - 4)]
    public void Operatorenfolge(string ops, double expected)
    {
        double[] u = ops.Count(c => !char.IsWhiteSpace(c)) == 2 ? [1, 2] : [1, 2, 4];
        Assert.Equal(expected, Sum(ops, u));
    }

    [Fact]
    public void FalscherOperatorWirdGemeldet()
    {
        var e = Assert.ThrowsAny<Exception>(() => Sum("+*", 1, 2));
        Assert.Contains("nur + und -", e.Message);
    }
}
