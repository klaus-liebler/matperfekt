using System.Numerics;
using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>Wurzelortskurve als Zahlen an Lehrbuchfällen mit bekannten Werten.</summary>
[Collection("Host")]
public class RootLocusTests
{
    public RootLocusTests() { Host.Call = (op, json) => "null"; }
    // G = 1/(s(s+1)(s+2)): Verzweigung bei −1 + 1/√3 = −0,4226 mit K = 2/(3√3) = 0,3849, imaginäre Achse bei ω = √2 mit K = 6
    private static readonly Tf G = Script.Tf(new[] { 1.0 }, new[] { 1.0, 3, 2, 0 });

    [Fact]
    public void Verzweigungspunkt()
    {
        var b = Assert.Single(Breakaway(G));
        Assert.Equal(-1 + 1 / Math.Sqrt(3), b.S.Real, 9);
        Assert.Equal(0, b.S.Imaginary);
        Assert.Equal(2 / (3 * Math.Sqrt(3)), b.K, 9);
    }

    [Fact]
    public void StabilitaetsgrenzeMitRlocfind()
    {
        var r = Rlocfind(G, 0, Math.Sqrt(2));
        Assert.Equal(6, r.K, 9);
        Assert.Equal(0, r.Nearest.Real, 6);
        Assert.Equal(Math.Sqrt(2), r.Nearest.Imaginary, 6);
        Assert.Contains(r.Poles, p => Math.Abs(p.Real + 3) < 1e-6); // dritter Pol bei −3
    }

    [Fact]
    public void AesteStetigUndVollstaendig()
    {
        var rl = RlocusData(G);
        Assert.Equal(3, rl.Branches);
        Assert.Equal(0, rl.K[0]);
        Assert.Equal(new[] { 0.0, -1, -2 }, rl.Poles[0].Select(p => Math.Round(p.Real, 9)).OrderByDescending(v => v));
        // Übergang in die rechte Halbebene zwischen den Verstärkungen um K = 6
        int i = Array.FindIndex(rl.Poles, p => p.Any(x => x.Real > 0));
        Assert.InRange(rl.K[i - 1], 5.5, 6); Assert.InRange(rl.K[i], 6, 6.5);
        // keine großen Sprünge entlang eines Asts
        for (int j = 0; j < 3; j++)
        {
            var b = rl.Branch(j);
            for (int k = 1; k < b.Length; k++) Assert.True(Complex.Abs(b[k] - b[k - 1]) < 0.5 || rl.K[k] > 1e4, $"Ast {j} springt bei K = {rl.K[k]}");
        }
    }

    [Fact]
    public void MitNullstelleZweiVerzweigungen()
    {
        // G = (s+3)/(s(s+1)): Verzweigung bei −3 + √6 = −0,551 (K = 0,101) und Vereinigung bei −3 − √6 = −5,449 (K = 9,899)
        var b = Breakaway(Script.Tf(new[] { 1.0, 3 }, new[] { 1.0, 1, 0 }));
        Assert.Equal(2, b.Length);
        Assert.Equal(-3 + Math.Sqrt(6), b[0].S.Real, 9); Assert.Equal(5 - 2 * Math.Sqrt(6), b[0].K, 9);
        Assert.Equal(-3 - Math.Sqrt(6), b[1].S.Real, 9); Assert.Equal(5 + 2 * Math.Sqrt(6), b[1].K, 9);
    }

    [Fact]
    public void Fehler()
    {
        Assert.Throws<ArgumentException>(() => RlocusData(Script.Tf(new[] { 1.0, 0, 0 }, new[] { 1.0, 1 })));
        Assert.Throws<ArgumentException>(() => Rlocfind(Script.Tf(new[] { 1.0, 2 }, new[] { 1.0, 1 }), -2));
    }
}
