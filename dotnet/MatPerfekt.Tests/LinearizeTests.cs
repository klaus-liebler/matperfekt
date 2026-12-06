using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>Jacobi-Matrizen des Simulationskerns (Simulator.Linearize) gegen analytisch linearisierte Modelle.</summary>
public class LinearizeTests
{
    private static SimBlockInstance B(string id, string type, params (string Name, double Value)[] p) =>
        new() { Id = id, Type = type, P = p.ToDictionary(x => x.Name, x => x.Value) };
    private static SimLine L(string from, string to, int toPort = 0) =>
        new() { From = new() { Block = from, Port = 0 }, To = new() { Block = to, Port = toPort } };
    private static readonly (string, double)[] StepAt1 = [("Zeit", 1), ("Anfangswert", 0), ("Endwert", 1)];
    private static LinResult Lin(SimModel m, string input, string output, double t = 0, bool open = false) =>
        new Simulator(m, Library.Resolver()).Linearize(new LinSpec { Inputs = [new() { Block = input, Open = open }], Outputs = [new() { Block = output }], T = t });

    [Fact]
    public void Pt1()
    {
        var m = new SimModel { StopTime = 5, Step = 0.01, Blocks = [B("u", "Step", StepAt1), B("g", "PT1", ("K", 2), ("T", 0.5)), B("s", "Scope", ("Eingaenge", 1))], Lines = [L("u", "g"), L("g", "s")] };
        var r = Lin(m, "u", "g");
        Assert.Equal(["g"], r.States);
        Assert.Equal(-2, r.A[0][0], 8); Assert.Equal(4, r.B[0][0], 8); Assert.Equal(1, r.C[0][0], 8); Assert.Equal(0, r.D[0][0]);
    }

    [Fact]
    public void GeschlossenerUndOffenerKreis()
    {
        // w → e = w − y → K → Integrator → y: geschlossen K/(s + K), am Regler aufgeschnitten K/s
        var m = new SimModel
        {
            StopTime = 5, Step = 0.01,
            Blocks = [B("w", "Step", StepAt1), B("e", "Sum", ("Vorzeichen2", -1)), B("k", "Gain", ("K", 3)), B("i", "Integrator", ("Startwert", 0)), B("x", "PT1", ("K", 1), ("T", 1))],
            Lines = [L("w", "e"), L("e", "k"), L("k", "i"), L("i", "e", 1), L("w", "x")],
        };
        var c = Lin(m, "w", "i");
        Assert.Equal(["i"], c.States); // PT1 x liegt nicht zwischen w und i
        Assert.Equal(-3, c.A[0][0], 8); Assert.Equal(3, c.B[0][0], 8); Assert.Equal(1, c.C[0][0], 8);
        var o = Lin(m, "e", "i", open: true);
        Assert.Equal(0, o.A[0][0], 8); Assert.Equal(3, o.B[0][0], 8);
    }

    [Fact]
    public void TankUmArbeitspunkt()
    {
        // h' = c1·u − c2·√h, im Gleichgewicht h0 = (c1·u0/c2)² = 4: δh' = c1 δu − c2/(2√h0) δh
        var m = new SimModel
        {
            StopTime = 400, Step = 0.05,
            Blocks = [B("Zulauf", "Step", ("Zeit", 2), ("Anfangswert", 0), ("Endwert", 1)), B("Pumpe", "Gain", ("K", 0.5)), B("Bilanz", "Sum", ("Vorzeichen2", -1)),
                B("h", "Integrator", ("Startwert", 0)), B("Wurzel", "Sqrt"), B("Ablauf", "Gain", ("K", 0.25))],
            Lines = [L("Zulauf", "Pumpe"), L("Pumpe", "Bilanz"), L("Bilanz", "h"), L("h", "Wurzel"), L("Wurzel", "Ablauf"), L("Ablauf", "Bilanz", 1)],
        };
        var r = Lin(m, "Zulauf", "h", 400);
        Assert.Equal(400, r.Time, 9);
        Assert.Equal(4, r.Y0[0], 3);
        Assert.Equal(-0.25 / (2 * Math.Sqrt(r.Y0[0])), r.A[0][0], 6);
        Assert.Equal(0.5, r.B[0][0], 8);
    }

    [Fact]
    public void TotzeitWirdAufgeschnitten()
    {
        var m = new SimModel
        {
            StopTime = 5, Step = 0.01,
            Blocks = [B("u", "Step", StepAt1), B("d", "TransportDelay", ("Totzeit", 0.7), ("Anfangswert", 0)), B("g", "PT1", ("K", 2), ("T", 0.5))],
            Lines = [L("u", "d"), L("d", "g")],
        };
        var r = Lin(m, "u", "g");
        Assert.Equal("d", Assert.Single(r.Delays).Block);
        Assert.Equal(0.7, r.Delays[0].Delay);
        // Eingänge [u, w], Ausgänge [y, v]: w wirkt auf g, u nur auf v
        Assert.Equal([0, 4], r.B[0].Select(v => Math.Round(v, 8)));
        Assert.Equal([1, 0], r.C.Select(row => Math.Round(row[0], 8)));
        Assert.Equal([0, 0], r.D[0].Select(v => Math.Round(v, 8)));
        Assert.Equal([1, 0], r.D[1].Select(v => Math.Round(v, 8)));
    }

    [Fact]
    public void Fehlermeldungen()
    {
        var m = new SimModel { StopTime = 5, Step = 0.01, Blocks = [B("u", "Step", StepAt1), B("g", "PT1", ("K", 2), ("T", 0.5))], Lines = [L("u", "g")] };
        Assert.Contains("\"x\" gibt es nicht", Assert.Throws<SimulationException>(() => Lin(m, "x", "g")).Message);
        Assert.Contains("hinter der Stoppzeit", Assert.Throws<SimulationException>(() => Lin(m, "u", "g", 9)).Message);
    }
}
