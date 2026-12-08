using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>Arbeitspunkt im Simulationskern (Simulator.Findop) und Linearize um diesen Punkt, gegen Rechnung von Hand.</summary>
public class FindopTests
{
    private static SimBlockInstance B(string id, string type, params (string Name, double Value)[] p) =>
        new() { Id = id, Type = type, P = p.ToDictionary(x => x.Name, x => x.Value) };
    private static SimLine L(string from, string to, int toPort = 0) =>
        new() { From = new() { Block = from, Port = 0 }, To = new() { Block = to, Port = toPort } };

    /// <summary>Tank: h' = c1·u − c2·√h mit c1 = 0,5, c2 = 0,25; stationär h0 = (c1·u/c2)²</summary>
    private static SimModel Tank() => new()
    {
        StopTime = 60, Step = 0.05,
        Blocks = [B("Zulauf", "Step", ("Zeit", 2), ("Anfangswert", 0), ("Endwert", 1)), B("Pumpe", "Gain", ("K", 0.5)), B("Bilanz", "Sum", ("Vorzeichen2", -1)),
            B("h", "Integrator", ("Startwert", 0)), B("Wurzel", "Sqrt"), B("Ablauf", "Gain", ("K", 0.25))],
        Lines = [L("Zulauf", "Pumpe"), L("Pumpe", "Bilanz"), L("Bilanz", "h"), L("h", "Wurzel"), L("Wurzel", "Ablauf"), L("Ablauf", "Bilanz", 1)],
    };
    private static TrimResult Find(SimModel m, double t = 0, TrimInput[]? ins = null, TrimOutput[]? outs = null) =>
        new Simulator(m, Library.Resolver()).Findop(new TrimSpec { Inputs = ins ?? [], Outputs = outs ?? [] }, t);

    [Fact]
    public void TankMitQuellenDesModells()
    {
        // Nach dem Sprung (t = 5) ist u = 1: h0 = 4, von h = 0 aus (Wurzel am Rand des Definitionsbereichs)
        var r = Find(Tank(), t: 5);
        Assert.True(r.Converged, $"Rest {r.Residual}");
        Assert.Equal(["h"], r.States);
        Assert.Equal(4, r.X[0], 8);
        Assert.Equal(0, r.Dx[0], 9);
    }

    [Fact]
    public void TankFreierZulaufFuerZielhoehe()
    {
        // h = 9 verlangt u = c2·3/c1 = 1,5
        var r = Find(Tank(), ins: [new() { Block = "Zulauf", Known = false, Value = 0 }], outs: [new() { Block = "h", Value = 9 }]);
        Assert.True(r.Converged);
        Assert.Equal(1.5, r.U[0], 8);
        Assert.Equal(9, r.X[0], 8);
        Assert.Equal(9, r.Y[0], 8);
        // fester Eingang
        var f = Find(Tank(), ins: [new() { Block = "Zulauf", Value = 2 }]);
        Assert.Equal(16, f.X[0], 7);
    }

    [Fact]
    public void LinearisierenUmDenArbeitspunkt()
    {
        var r = Find(Tank(), ins: [new() { Block = "Zulauf", Known = false, Value = 1 }], outs: [new() { Block = "h", Value = 9 }]);
        var op = new OpPoint { X = r.X, Inputs = [new() { Block = "Zulauf", Value = r.U[0] }], Delays = r.Delays };
        var lin = new Simulator(Tank(), Library.Resolver()).Linearize(new LinSpec { Inputs = [new() { Block = "Zulauf" }], Outputs = [new() { Block = "h" }], Op = op });
        Assert.Equal(-0.25 / (2 * 3), lin.A[0][0], 7); // −c2/(2√h0), exakt im Gleichgewicht
        Assert.Equal(0.5, lin.B[0][0], 8);
        Assert.Equal(9, lin.Y0[0], 8);
    }

    [Fact]
    public void RegelkreisMitIntegratorUndTotzeit()
    {
        // w = 2 → e = w − y → K·∫e → Totzeit 0,5 s → PT1 (K 2, T 1) → y: stationär y = w, PT1-Eingang 1, Integrator 1/3·…
        var m = new SimModel
        {
            StopTime = 10, Step = 0.01,
            Blocks = [B("w", "Constant", ("Wert", 2)), B("e", "Sum", ("Vorzeichen2", -1)), B("k", "Gain", ("K", 3)), B("i", "Integrator", ("Startwert", 0)),
                B("d", "TransportDelay", ("Totzeit", 0.5), ("Anfangswert", 0)), B("g", "PT1", ("K", 2), ("T", 1))],
            Lines = [L("w", "e"), L("e", "k"), L("k", "i"), L("i", "d"), L("d", "g"), L("g", "e", 1)],
        };
        var r = Find(m);
        Assert.True(r.Converged, $"Rest {r.Residual}");
        Assert.Equal(1, r.X[Array.IndexOf(r.States, "i")], 8);
        Assert.Equal(2, r.X[Array.IndexOf(r.States, "g")], 8);
        Assert.Equal("d", Assert.Single(r.Delays).Block);
        Assert.Equal(1, r.Delays[0].Value, 8);
    }

    [Fact]
    public void OhneGleichgewichtMeldetDenZustand()
    {
        // Integrator mit konstantem Eingang kommt nie zur Ruhe
        var m = new SimModel { StopTime = 1, Step = 0.01, Blocks = [B("c", "Constant", ("Wert", 1)), B("i", "Integrator", ("Startwert", 0)), B("g", "PT1", ("K", 1), ("T", 1))], Lines = [L("c", "i"), L("c", "g")] };
        var r = Find(m);
        Assert.False(r.Converged);
        Assert.Equal(["i"], r.Unsteady);
        Assert.Equal(1, r.X[Array.IndexOf(r.States, "g")], 8);
        Assert.Throws<SimulationException>(() => Find(m, ins: [new() { Block = "gibtsnicht" }]));
    }
}
