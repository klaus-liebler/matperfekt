using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>
/// Nulldurchgangserkennung mit ode45 (wie Zero-Crossing Detection in Simulink): Relais, Schalter, Begrenzung und
/// Dreipunktglied schalten genau am Durchgang statt erst auf dem nächsten Rasterpunkt. Geprüft am Integral des
/// geschalteten Signals, das sich exakt ausrechnen lässt. Feste Schrittweite rechnet wie bisher.
/// </summary>
[Collection("Host")]
public class ZeroCrossingTests
{
    private static SimBlockInstance B(string id, string type, params (string, double)[] p) => new() { Id = id, Type = type, P = p.ToDictionary(x => x.Item1, x => x.Item2) };
    private static SimLine L(string from, string to, int port = 0) => new() { From = new() { Block = from, Port = 0 }, To = new() { Block = to, Port = port } };
    private static readonly (string, double)[] Int0 = [("Startwert", 0), ("Reset", 0)];

    private static (Dictionary<string, List<double>> Y, SimResult R) Run(string solver, SimBlockInstance sw, bool? zc = null, double stop = 1, double step = 0.1)
    {
        // Zeit t → geschalteter Block → Integrator → aufzeichnen
        var model = new SimModel
        {
            StopTime = stop, Step = step, Solver = solver, ZeroCrossing = zc,
            Blocks = [B("t", "Clock"), B("eins", "Constant", ("Wert", 1)), B("null", "Constant", ("Wert", 0)), sw, B("int", "Integrator", Int0), B("y", "ToWorkspace")],
            Lines = sw.Type == "Switch" ? [L("eins", "sw"), L("t", "sw", 1), L("null", "sw", 2), L("sw", "int"), L("int", "y")] : [L("t", "sw"), L("sw", "int"), L("int", "y")],
        };
        var sim = new Simulator(model, Library.Resolver());
        sim.Run();
        return (sim.Result.Recorded.ToDictionary(x => x.Id, x => x.Y), sim.Result);
    }

    [Fact]
    public void RelaisSchaltetGenauAmDurchgang()
    {
        var relay = B("sw", "Relay", ("Ein_ab", 0.237), ("Aus_ab", 0.1), ("Wert_Ein", 1), ("Wert_Aus", 0));
        var (y, r) = Run("ode45", relay);
        Assert.Equal(1 - 0.237, y["y"][^1], 9);         // ∫ ab t = 0,237
        Assert.Equal(1, r.ZeroCrossings);
        // feste Schrittweite und ode45 ohne Nulldurchgänge: Schalten erst auf dem Raster bei 0,3 s (wie bisher)
        Assert.Equal(0.7, Run("rk4", relay).Y["y"][^1], 9);
        Assert.Equal(0.7, Run("ode45", relay, zc: false).Y["y"][^1], 6);
    }

    [Fact]
    public void SchalterUndBegrenzung()
    {
        var (y, _) = Run("ode45", B("sw", "Switch", ("Schwelle", 0.33)));
        Assert.Equal(1 - 0.33, y["y"][^1], 9);
        // Begrenzung von t auf 0,45: ∫ = 0,45²/2 + 0,45·(1 − 0,45)
        var (s, rs) = Run("ode45", B("sw", "Saturation", ("Min", -1), ("Max", 0.45)));
        Assert.Equal(0.45 * 0.45 / 2 + 0.45 * 0.55, s["y"][^1], 9);
        Assert.Equal(1, rs.ZeroCrossings);
    }

    [Fact]
    public void DreipunktgliedMitHysterese()
    {
        // Eingang t − 0,5: −1 bis 0,1 aus (unter −a = −0,2 bei t < 0,3), dann 0 bis t = 0,7 (Ansprechwert 0,2), dann +1
        var model = new SimModel
        {
            StopTime = 1, Step = 0.1, Solver = "ode45",
            Blocks = [B("t", "Clock"), B("off", "Constant", ("Wert", -0.5)), B("sum", "Sum", ("Vorzeichen2", 1), ("Vorzeichen3", 0)),
                B("dp", "ThreePoint", ("Ansprechwert", 0.2), ("Hysterese", 0.05), ("Wert", 1)), B("int", "Integrator", Int0), B("y", "ToWorkspace")],
            Lines = [L("t", "sum"), L("off", "sum", 1), L("sum", "dp"), L("dp", "int"), L("int", "y")],
        };
        var sim = new Simulator(model, Library.Resolver());
        sim.Run();
        // −1 bis t = 0,35 (u > −off = −0,15), +1 ab t = 0,7
        Assert.Equal(-0.35 + 0.3, sim.Result.Recorded.Single(x => x.Id == "y").Y[^1], 9);
        Assert.Equal(2, sim.Result.ZeroCrossings);
    }

    [Fact]
    public void ZweipunktregelungMitHysterese()
    {
        // Thermostat: x' = −x + 2·Heizung, Heizung ein bei x ≤ 0,4, aus bei x ≥ 0,6. Einschaltdauer exakt aus der Lösung
        var model = new SimModel
        {
            StopTime = 60, Step = 0.5, Solver = "ode45",
            Blocks = [B("w", "Constant", ("Wert", 0.5)), B("e", "Sum", ("Vorzeichen2", -1), ("Vorzeichen3", 0)),
                B("rel", "Relay", ("Ein_ab", 0.1), ("Aus_ab", -0.1), ("Wert_Ein", 2), ("Wert_Aus", 0)),
                B("s", "Sum", ("Vorzeichen2", -1), ("Vorzeichen3", 0)), B("x", "Integrator", Int0),
                B("an", "Integrator", Int0), B("ra", "ToWorkspace")],
            Lines = [L("w", "e"), L("x", "e", 1), L("e", "rel"), L("rel", "s"), L("x", "s", 1), L("s", "x"), L("rel", "an"), L("an", "ra")],
        };
        var sim = new Simulator(model, Library.Resolver());
        sim.Run();
        double heat = Math.Log(1.6 / 1.4), cool = Math.Log(1.5), duty = heat / (heat + cool);
        var an = sim.Result.Recorded.Single(x => x.Id == "ra").Y;
        // Mittel über die letzten 40 s (eingeschwungen), Einschaltzeit = ∫ Heizung / 2
        double mean = (an[^1] - an[^81]) / 2 / 40;
        Assert.Equal(duty, mean, 2);
        Assert.True(sim.Result.ZeroCrossings > 100, $"{sim.Result.ZeroCrossings} Durchgänge");
    }
}
