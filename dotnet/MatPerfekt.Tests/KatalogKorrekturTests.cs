using System.Numerics;
using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>Fehler, die der Beispielkatalog gefunden hat: C2d behält Ss, Place bei steifen Systemen, Polyfit bei Filip.</summary>
public class KatalogKorrekturTests
{
    [Fact]
    public void C2d_Ss_bleibt_Ss_mit_denselben_Zustaenden()
    {
        var sys = Ss(new double[,] { { 0, 1 }, { -20, -10 } }, new double[,] { { 0 }, { 1 } }, new double[,] { { 1, 0 } }, 0);
        foreach (var methode in new[] { "zoh", "tustin" })
        {
            var d = C2d(sys, 0.01, methode);
            var ss = Assert.IsType<Ss>(d);
            Assert.Equal(0.01, ss.Ts);
            Assert.Equal(2, ss.A.Rows);
        }
        var z = (Ss)C2d(sys, 0.01);
        Assert.Equal(0.9990, z.A[0, 0], 4); Assert.Equal(0.0095, z.A[0, 1], 4);
        Assert.Equal(-0.1903, z.A[1, 0], 4); Assert.Equal(0.9039, z.A[1, 1], 4);
        Assert.Equal(0.0095, z.B[1, 0], 4);
        Assert.IsType<Tf>(C2d(Tf([1], [1, 10, 20]), 0.01));
    }

    [Fact]
    public void Place_steifer_Gleichstrommotor()
    {
        // CTM DC-Motor Position, R/L ≈ 1.45e6: Ctrb ist numerisch singulär, (A, B) aber steuerbar
        double J = 3.2284e-6, b = 3.5077e-6, K = 0.0274, R = 4, L = 2.75e-6;
        Matrix a = new double[,] { { 0, 1, 0 }, { 0, -b / J, K / J }, { 0, -K / L, -R / L } };
        Matrix bb = new double[,] { { 0 }, { 0 }, { 1 / L } };
        var p = new[] { new Complex(-100, 100), new Complex(-100, -100), new Complex(-200, 0) };
        var k = Place(a, bb, p);
        Assert.Equal(1.2961e-3, k[0, 0], 1e-6);
        Assert.Equal(-2.7381e-2, k[0, 1], 1e-5);
        Assert.Equal(-3.9989, k[0, 2], 1e-3);
        var ist = Eig(a - bb * k).OrderBy(z => z.Imaginary).ToArray();
        Assert.Equal(-100, ist[0].Real, 1e-3); Assert.Equal(-100, ist[0].Imaginary, 1e-3);
        Assert.Equal(-200, ist[1].Real, 1e-3);
    }

    [Fact]
    public void Place_erkennt_weiter_nicht_steuerbare_Systeme()
    {
        Matrix a = new double[,] { { -1, 0 }, { 0, -2 } };
        Matrix b = new double[,] { { 1 }, { 0 } };
        var ex = Assert.Throws<ArgumentException>(() => Place(a, b, new[] { -3.0, -4.0 }));
        Assert.Contains("nicht steuerbar", ex.Message);
    }

    [Fact]
    public void Polyfit_schlecht_konditioniert_ohne_Rangschnitt()
    {
        // y = 1 + x + … + x^8 exakt auf x ∈ [10, 11]: Vandermonde-Matrix mit cond ≈ 1e17 in der Rohform
        var x = Linspace(10, 11, 30);
        var y = x.Select(v => Enumerable.Range(0, 9).Sum(i => Math.Pow(v, i))).ToArray();
        var c = Polyfit(x, y, 8);
        var fit = Polyval(c, x);
        for (int i = 0; i < x.Length; i++) Assert.Equal(y[i], fit[i], Math.Abs(y[i]) * 1e-8);
        // einfacher Fall unverändert genau
        Assert.Equal(new[] { 2.0, -3.0, 1.0 }, Polyfit([0, 1, 2, 3], [1, 0, 3, 10], 2).Select(v => Math.Round(v, 12)));
    }
}
