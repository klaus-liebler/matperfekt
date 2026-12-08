using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>XY-Graph (Senke wie in Simulink): zeichnet Eingang x und y auf wie ein Scope mit zwei Kanälen; die Ansicht trägt y über x auf.</summary>
[Collection("Host")]
public class XYGraphTests
{
    private static SimBlockInstance B(string id, string type, params (string, double)[] p) => new() { Id = id, Type = type, P = p.ToDictionary(x => x.Item1, x => x.Item2) };
    private static SimLine L(string from, string to, int port = 0) => new() { From = new() { Block = from, Port = 0 }, To = new() { Block = to, Port = port } };

    [Fact]
    public void KreisAusSinusUndKosinus()
    {
        // x = sin(2π t), y = cos(2π t): alle Punkte liegen auf dem Einheitskreis
        var model = new SimModel
        {
            StopTime = 1, Step = 0.01, Solver = "rk4",
            Blocks = [B("x", "Sine", ("Amplitude", 1), ("Frequenz_Hz", 1), ("Phase_rad", 0), ("Offset", 0)),
                      B("y", "Sine", ("Amplitude", 1), ("Frequenz_Hz", 1), ("Phase_rad", Math.PI / 2), ("Offset", 0)),
                      B("xy", "XYGraph", ("Gleich_skaliert", 1))],
            Lines = [L("x", "xy"), L("y", "xy", 1)],
        };
        var sim = new Simulator(model, Library.Resolver());
        sim.Run();
        var (id, ch) = Assert.Single(sim.Result.Scopes);
        Assert.Equal("xy", id);
        Assert.Equal(2, ch.Length);
        Assert.Equal(sim.Result.T.Count, ch[0].Count);
        for (var i = 0; i < ch[0].Count; i++) Assert.Equal(1, ch[0][i] * ch[0][i] + ch[1][i] * ch[1][i], 9);
    }

    [Fact]
    public void VektorAmEingangWirdGemeldet()
    {
        var model = new SimModel
        {
            StopTime = 0.1, Step = 0.01, Solver = "rk4",
            Blocks = [B("a", "Constant", ("Wert", 1)), B("mux", "Mux", ("Eingaenge", 2)), B("xy", "XYGraph", ("Gleich_skaliert", 0))],
            Lines = [L("a", "mux"), L("a", "mux", 1), L("mux", "xy"), L("a", "xy", 1)],
        };
        var e = Assert.Throws<SimulationException>(() => new Simulator(model, Library.Resolver()).Run());
        Assert.Contains("skalares Signal", e.Message);
    }
}
