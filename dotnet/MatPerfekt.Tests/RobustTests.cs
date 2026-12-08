using System.Numerics;
using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>Norm (H2, H∞), Hinfnorm, Loopsens und Ureal gegen geschlossene Formeln und ein feines Frequenzraster.</summary>
public class RobustTests
{
    [Fact]
    public void Pt1HatGeschlosseneNormen()
    {
        var g = Tf([3], [2, 1]);                       // K = 3, T = 2
        Assert.Equal(3 / Math.Sqrt(4), Norm(g), 12);   // K/√(2T)
        var h = Hinfnorm(g);
        Assert.Equal(3, h.Gamma, 10);
        Assert.Equal(0, h.Fpeak, 10);
    }

    [Theory]
    [InlineData(0.05)]
    [InlineData(0.2)]
    [InlineData(0.5)]
    public void ResonanzSpitzeUndFrequenz(double zeta)
    {
        var g = Tf([1], [1, 2 * zeta, 1]);
        var h = Hinfnorm(g);
        Assert.Equal(1 / (2 * zeta * Math.Sqrt(1 - zeta * zeta)), h.Gamma, 9);
        Assert.Equal(Math.Sqrt(1 - 2 * zeta * zeta), h.Fpeak, 6);
        Assert.Equal(Math.Sqrt(1 / (4 * zeta)), Norm(g), 10);
    }

    [Fact]
    public void DurchgriffUndInstabil()
    {
        Assert.True(double.IsPositiveInfinity(Norm(Tf([1, 2], [1, 3]))));               // D ≠ 0
        // instabil: Hinfnorm ∞, Norm(…, inf) wie in MATLAB der Spitzenwert des Frequenzgangs (L∞)
        Assert.True(double.IsPositiveInfinity(Hinfnorm(Tf([1], [1, -1])).Gamma));
        Assert.Equal(1, Norm(Tf([1], [1, -1]), "inf"), 10);
        Assert.True(double.IsPositiveInfinity(Norm(Tf([1], [1, 0]), "inf")));
        Assert.True(double.IsPositiveInfinity(Norm(Tf([1], [1, 0]))));                  // Integrator
        var hp = Hinfnorm(Tf([2, 0], [1, 1]));
        Assert.Equal(2, hp.Gamma, 10);
        Assert.True(double.IsPositiveInfinity(hp.Fpeak));
    }

    private static double Raster(Lti sys, double wmax, bool diskret = false)
    {
        var s = sys.ToSs();
        double best = 0;
        for (int k = 0; k <= 200000; k++)
        {
            double w = diskret ? Math.PI / s.Ts * k / 200000 : Math.Pow(10, -3 + 6.0 * k / 200000) * wmax / 1000;
            var z = diskret ? Complex.Exp(new Complex(0, w * s.Ts)) : new Complex(0, w);
            var m = MathNet.Numerics.LinearAlgebra.Matrix<Complex>.Build;
            var a = m.Dense(s.Order, s.Order, (i, j) => (i == j ? z : 0) - s.A[i, j]);
            var g = m.Dense(s.Ny, s.Order, (i, j) => s.C[i, j]) * a.Solve(m.Dense(s.Order, s.Nu, (i, j) => s.B[i, j]))
                    + m.Dense(s.Ny, s.Nu, (i, j) => s.D[i, j]);
            best = Math.Max(best, g.L2Norm());
        }
        return best;
    }

    [Fact]
    public void MehrgroessenUndDiskretWieRaster()
    {
        var mimo = Ss(new Lti[,] { { Tf([2], [1, 3]), Tf([1, 1], [1, 0.4, 5]) }, { Tf([1], [0.1, 1]), (Tf)0.5 } });
        Assert.Equal(Raster(mimo, 100), Hinfnorm(mimo).Gamma, 5);
        var d = C2d(Tf([1], [1, 0.2, 1]), 0.1);
        Assert.Equal(Raster(d, 0, diskret: true), Hinfnorm(d).Gamma, 5);
        Assert.InRange(Hinfnorm(d).Fpeak, 0.9, 1.05);
        // H2 diskret: √(Σ h[k]²) mit h[0] = D, h[k] = C·A^(k−1)·B
        var sd = d.ToSs(); double e = sd.D[0, 0] * sd.D[0, 0]; var x = sd.B;
        for (int k = 1; k < 5000; k++) { double h = (sd.C * x)[0, 0]; e += h * h; x = sd.A * x; }
        Assert.Equal(Math.Sqrt(e), Norm(d), 10);
    }

    [Fact]
    public void LoopsensErfuelltSPlusTGleichEins()
    {
        var p = Tf([1], [1, 2, 1]); var c = Tf([2, 1], [1, 0]);
        var l = Loopsens(p, c);
        Assert.True(l.Stable);
        Assert.Equal(3, l.Poles.Length);
        foreach (var w in new[] { 0.1, 1, 3, 10 })
        {
            var s = Freqresp(l.So, [w])[0]; var t = Freqresp(l.To, [w])[0];
            Assert.True(Complex.Abs(s + t - 1) < 1e-10);
            var psi = Freqresp(l.PSi, [w])[0]; var pp = Freqresp(p, [w])[0];
            Assert.True(Complex.Abs(psi - pp * s) < 1e-10);
        }
        Assert.True(l.Ms >= 1);
        Assert.False(Loopsens(p, 20 * c * Tf([1], [0.1, 1])).Stable);
    }

    [Fact]
    public void LoopsensMehrgroessen()
    {
        var p = Ss(new Lti[,] { { Tf([2], [1, 3]), Tf([1, 1], [1, 2, 5]) }, { Tf([1], [0.1, 1]), (Tf)0.5 } });
        var c = Append(Tf([1, 1], [1, 0]), Tf([2], [1, 0]));
        var l = Loopsens(p, c);
        var so = (Ss)l.So; var to = (Ss)l.To;
        Assert.Equal(2, so.Ny);
        // So + To = I bei jeder Frequenz (Kanal [0,0] und [1,0])
        foreach (var w in new[] { 0.5, 2.0 })
        {
            Assert.True(Complex.Abs(Freqresp(so[0, 0], [w])[0] + Freqresp(to[0, 0], [w])[0] - 1) < 1e-8);
            Assert.True(Complex.Abs(Freqresp(so[1, 0], [w])[0] + Freqresp(to[1, 0], [w])[0]) < 1e-8);
        }
    }

    [Fact]
    public void UrealUndUsample()
    {
        var k = Ureal("k", 2, 0.5);
        Assert.Equal([1.5, 2, 2.5], k.Samples(3));
        Assert.Equal([2.0], k.Samples(1));
        Assert.All(k.Random(50, 1), v => Assert.InRange(v, 1.5, 2.5));
        Assert.Equal([1.6, 2.4], UrealPercent("k", 2, 20).Samples(2).Select(v => Math.Round(v, 12)));
        Assert.Throws<ArgumentException>(() => Ureal("T", 5, [1.0, 3]));
        var fam = Usample(k, 3, v => Tf([v], [1, 1]));
        Assert.Equal(3, fam.Length);
        Assert.Equal("k = 2.5", fam[2].Name);
        Assert.Equal(2.5, Norm(fam[2], "inf"), 10);
    }
}
