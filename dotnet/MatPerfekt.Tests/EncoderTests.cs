using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>Inkrementalgeber: Zählerstand modulo 65536 vom Gerät, im Modell über Überläufe hinweg aufsummiert.
/// Auf dem Board mit angeschlossenem Geber noch zu prüfen (HW-Test ausstehend).</summary>
public class EncoderTests
{
    /// <summary>Gerät, das je Millisekunde um step zählt (als uint16 wie über USB)</summary>
    private sealed class Counting(double step) : IHardware
    {
        public double? Read(int pin, double t) => pin == 4 ? (ushort)((long)Math.Round(t * 1000 * step) & 0xFFFF) : null;
    }

    private static List<double> Run(IHardware? hw, double faktor = 1, double test = 0)
    {
        var sim = new Simulator(new SimModel
        {
            StopTime = 1, Step = 0.001, Solver = "rk4",
            Blocks = [new() { Id = "e", Type = "EncoderIn", P = new() { ["PinA"] = 4, ["PinB"] = 5, ["Faktor"] = faktor, ["Testwert"] = test } },
                new() { Id = "w", Type = "ToWorkspace" }],
            Lines = [new() { From = new() { Block = "e" }, To = new() { Block = "w" } }],
        }, Library.Resolver()) { Hardware = hw };
        return sim.Run().Recorded.Single(r => r.Id == "w").Y;
    }

    [Theory]
    [InlineData(250)]    // 250 000 Zählschritte in 1 s: fast vier Überläufe
    [InlineData(-300)]   // rückwärts, unter 0
    public void SummiertUeberDenUeberlaufHinweg(double step)
    {
        var y = Run(new Counting(step));
        for (int k = 0; k < y.Count; k++) Assert.Equal(k * step, y[k]);
    }

    [Fact]
    public void FaktorUndTestwert()
    {
        // 100 Striche je Umdrehung, vierfach: 360/400 Grad je Zählschritt
        Assert.Equal(90, Run(new Counting(0.1), 360.0 / 400)[1000], 9);
        Assert.Equal(-6, Run(null, 2, -3)[^1]);
    }
}
