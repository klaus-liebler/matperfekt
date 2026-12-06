using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>
/// Einstellbare Parameter als Eingang (Ports): der Wert kommt in jedem Schritt vom Signal, die Eingänge stehen hinter den
/// eigenen des Blocks. Tune lässt sie in Ruhe; ein Vektorsignal ist ein Fehler.
/// </summary>
public class ParamPortTests
{
    private static SimBlockInstance B(string id, string type, params (string Name, double Value)[] p) =>
        new() { Id = id, Type = type, P = p.ToDictionary(x => x.Name, x => x.Value) };
    private static SimLine L(string from, string to, int toPort = 0, int fromPort = 0) =>
        new() { From = new() { Block = from, Port = fromPort }, To = new() { Block = to, Port = toPort } };
    private static SimModel M(SimBlockInstance[] blocks, SimLine[] lines, double stop = 2) =>
        new() { StopTime = stop, Step = 0.01, Solver = "rk4", Blocks = blocks, Lines = lines };
    private static Simulator Sim(SimModel m) => new(m, Library.Resolver(), null);
    private static List<double> Scope(SimResult r) => r.Scopes.Single(s => s.Id == "s").Channels[0];

    // Konstante 3 → Verstärkung, K als Eingang von einer Rampe mit Steigung 1: y = 3 t
    private static SimModel GainRamp(double k = 2) => M([B("u", "Constant", ("Wert", 3)), B("r", "Ramp", ("Steigung", 1), ("Startzeit", 0), ("Anfangswert", 0)),
        new() { Id = "g", Type = "Gain", P = new() { ["K"] = k }, Ports = ["K"] }, B("s", "Scope", ("Eingaenge", 1))],
        [L("u", "g"), L("r", "g", 1), L("g", "s")]);

    [Fact]
    public void VerstaerkungFolgtDemSignalAmParameterEingang()
    {
        var y = Scope(Sim(GainRamp()).Run());
        Assert.Equal(0, y[0], 9);
        Assert.Equal(3, y[100], 6);
        Assert.Equal(6, y[^1], 6);
    }

    [Fact]
    public void TuneLaesstDenHerausgefuehrtenParameterInRuhe()
    {
        var sim = Sim(GainRamp());
        for (var i = 0; i < 100; i++) sim.Advance();
        sim.Tune(M([new() { Id = "g", Type = "Gain", P = new() { ["K"] = 50 }, Ports = ["K"] }], []));
        sim.Run();
        Assert.Equal(6, Scope(sim.Result)[^1], 6);
    }

    [Fact]
    public void ZeitkonstanteAlsEingangWirktAufDieZustaende()
    {
        // PT1 mit K als Eingang: K springt bei 0,5 s von 0 auf 2, danach wie ein PT1 mit K = 2, das bei 0,5 s anfängt
        var exposed = Sim(M([B("u", "Constant", ("Wert", 1)), B("k", "Step", ("Zeit", 0.5), ("Anfangswert", 0), ("Endwert", 2)),
            new() { Id = "p", Type = "PT1", P = new() { ["K"] = 1, ["T"] = 0.2 }, Ports = ["K"] }, B("s", "Scope", ("Eingaenge", 1))],
            [L("u", "p"), L("k", "p", 1), L("p", "s")])).Run();
        var y = Scope(exposed);
        Assert.Equal(0, y[49], 9);
        Assert.Equal(2 * (1 - Math.Exp(-1.5 / 0.2)), y[^1], 2);
    }

    [Fact]
    public void VektorAmParameterEingangIstEinFehler()
    {
        var e = Assert.Throws<SimulationException>(() => Sim(M([B("u", "Constant", ("Wert", 3)), B("a", "Constant", ("Wert", 1)), B("m", "Mux", ("Eingaenge", 2)),
            new() { Id = "g", Type = "Gain", P = new() { ["K"] = 1 }, Ports = ["K"] }, B("s", "Scope", ("Eingaenge", 1))],
            [L("u", "g"), L("a", "m"), L("a", "m", 1), L("m", "g", 1), L("g", "s")])));
        Assert.Contains("skalares Signal", e.Message);
    }
}
