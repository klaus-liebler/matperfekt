using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>Block „USB-Leistungsmesser“ (ALIENTEK C2, docs/alientek-c2.md): Messwerte über die Schlüssel von powerKey in
/// web/src/hw/power-meter.ts, sonst Testwerte. Am echten Gerät noch zu prüfen (HW-Test ausstehend).</summary>
public class PowerMeterBlockTests
{
    private static double[] Run(IHardware? hw)
    {
        SimBlockInstance[] blocks = [new() { Id = "C2", Type = "PowerMeter", P = new() { ["Testspannung"] = 9, ["Teststrom"] = 0.5 } },
            .. Enumerable.Range(0, 3).Select(k => new SimBlockInstance { Id = $"w{k}", Type = "ToWorkspace" })];
        var lines = Enumerable.Range(0, 3).Select(k => new SimLine { From = new() { Block = "C2", Port = k }, To = new() { Block = $"w{k}" } }).ToArray();
        var r = new Simulator(new SimModel { StopTime = 0.1, Step = 0.1, Solver = "rk4", Blocks = blocks, Lines = lines }, Library.Resolver()) { Hardware = hw }.Run();
        return [.. Enumerable.Range(0, 3).Select(k => r.Recorded.Single(x => x.Id == $"w{k}").Y[^1])];
    }

    [Fact]
    public void OhneGeraetTestwerte() => Assert.Equal([9, 0.5, 4.5], Run(null));

    [Fact]
    public void MesswerteUnterIhrenSchluesseln()
    {
        int Key(int k) => (1 << 30) + (k << 27) + (31 << 22);
        Assert.Equal([20.1, -1.5, -30.15], Run(new PinSnapshot([Key(0), 20.1, Key(1), -1.5, Key(2), -30.15])));
    }
}
