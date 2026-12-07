using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>Drehzahl aus dem Pulszähler (Tacho am Arduino Mega, Pin 2): Zählerstand mod 65536 vom Gerät, Drehzahl je Schritt.
/// Dazu floor/ceil/round der mathematischen Funktion (Data Type Conversion mit Rundung im Praktikumsmodell).
/// Auf dem Board mit angeschlossenem Tacho noch zu prüfen (HW-Test ausstehend).</summary>
public class PulseInTests
{
    /// <summary>Geber mit rpm Umdrehungen je Minute und ppr Pulsen je Umdrehung; Zählerstand wie über die serielle Verbindung</summary>
    private sealed class Tacho(double rpm, double ppr, double start = 0) : IHardware
    {
        public double? Read(int pin, double t) => pin == 2 ? (ushort)((long)Math.Floor(start + t * rpm / 60 * ppr + 1e-9) & 0xFFFF) : null;
    }

    private static List<double> Run(SimBlockInstance source, IHardware? hw = null, params SimBlockInstance[] chain)
    {
        var blocks = new List<SimBlockInstance> { source };
        blocks.AddRange(chain);
        blocks.Add(new() { Id = "w", Type = "ToWorkspace" });
        var lines = blocks.Zip(blocks.Skip(1), (a, b) => new SimLine { From = new() { Block = a.Id }, To = new() { Block = b.Id } }).ToArray();
        var sim = new Simulator(new SimModel { StopTime = 2, Step = 0.1, Solver = "rk4", Blocks = [.. blocks], Lines = lines }, Library.Resolver()) { Hardware = hw };
        return sim.Run().Recorded.Single(r => r.Id == "w").Y;
    }
    private static SimBlockInstance Pulse(double ppr = 1, double test = 0) => new() { Id = "n", Type = "PulseIn", P = new() { ["Pin"] = 2, ["PulseJeUmdrehung"] = ppr, ["Testwert"] = test } };

    [Fact]
    public void DrehzahlAusPulsenJeSchritt()
    {
        var y = Run(Pulse(), new Tacho(3000, 1));   // 50 Pulse/s: 5 je 0,1 s
        Assert.Equal(0, y[0]);
        for (int k = 1; k < y.Count; k++) Assert.Equal(3000, y[k], 6);
        Assert.Equal(1200, Run(Pulse(2), new Tacho(1200, 2))[^1], 6);   // zwei Pulse je Umdrehung
    }

    [Fact]
    public void UeberlaufDesZaehlersUndTestwert()
    {
        var y = Run(Pulse(), new Tacho(6000, 1, start: 65530));   // Zähler läuft gleich über 65535
        for (int k = 1; k < y.Count; k++) Assert.Equal(6000, y[k], 6);
        Assert.Equal(1500, Run(Pulse(1, 1500))[^1]);
    }

    [Theory]
    [InlineData(-1.5, 12, -2)] [InlineData(-1.5, 13, -1)] [InlineData(-1.5, 14, -2)] [InlineData(2.5, 14, 3)] [InlineData(2.4, 12, 2)]
    public void AbrundenAufrundenRunden(double u, int funktion, double y)
    {
        var c = new SimBlockInstance { Id = "c", Type = "Constant", P = new() { ["Wert"] = u } };
        Assert.Equal(y, Run(c, null, new SimBlockInstance { Id = "f", Type = "MathFcn", P = new() { ["Funktion"] = funktion } })[^1]);
    }
}
