using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>Fzero, Fminbnd, Fminsearch, Integral, Cumtrapz, Diff, Gradient und Spline gegen exakte Werte.</summary>
public class NumerikTests
{
    [Fact]
    public void FzeroMitStartwertUndIntervall()
    {
        Assert.Equal(0.7390851332151607, Fzero(x => Math.Cos(x) - x, 1), 14);
        Assert.Equal(Math.Sqrt(2), Fzero(x => x * x - 2, [0, 2]), 14);
        Assert.Equal(Math.PI, Fzero(Math.Sin, 3), 14);
        Assert.Equal(0, Fzero(x => x * x * x, 0.0));          // Startwert ist schon die Nullstelle
        Assert.Throws<ArgumentException>(() => Fzero(x => x * x + 1, [-1, 1]));
    }

    [Fact]
    public void FminbndUndFminsearch()
    {
        Assert.Equal(2, Fminbnd(x => (x - 2) * (x - 2), 0, 5), 4);
        Assert.Equal(Math.PI, Fminbnd(Math.Cos, 3, 4), 4);
        var x = Fminsearch(v => 100 * Math.Pow(v[1] - v[0] * v[0], 2) + Math.Pow(1 - v[0], 2), [-1.2, 1]);
        Assert.Equal(1, x[0], 3); Assert.Equal(1, x[1], 3);
        Assert.Equal(3, Fminsearch(v => (v - 3) * (v - 3) + 1, 0.0), 3);
    }

    [Fact]
    public void IntegralEndlichUndUnendlich()
    {
        Assert.Equal(2, Integral(Math.Sin, 0, Math.PI), 12);
        Assert.Equal(Math.Sqrt(Math.PI), Integral(x => Math.Exp(-x * x), double.NegativeInfinity, double.PositiveInfinity), 10);
        Assert.Equal(1, Integral(x => Math.Exp(-x), 0, double.PositiveInfinity), 10);
        Assert.Equal(-2, Integral(Math.Sin, Math.PI, 0), 12);
        Assert.Equal(2, Integral(x => 1 / Math.Sqrt(x), 0, 1), 6);   // Singularität am Rand
    }

    [Fact]
    public void CumtrapzDiffGradient()
    {
        Assert.Equal([0, 1.5, 4, 7.5], Cumtrapz([1.0, 2, 3, 4]));
        var t = Linspace(0, 1, 11);
        Assert.Equal(Trapz(t, t.Select(v => v * v).ToArray()), Cumtrapz(t, t.Select(v => v * v).ToArray())[^1], 14);
        Assert.Equal([3.0, 5, 7], Diff([1.0, 4, 9, 16]));
        Assert.Equal([2.0, 2], Diff([1.0, 4, 9, 16], 2));
        var d = Diff(Mat("1 2; 4 5; 9 10"));
        Assert.Equal([3.0, 5], d.GetColumn(0)); Assert.Equal([3.0, 5], d.GetColumn(1));
        Assert.Equal([3.0, 4, 6, 7], Gradient([1.0, 4, 9, 16]));
        Assert.Equal([1.5, 1.5, 1.5], Gradient([0.0, 3, 6], 2));
    }

    [Fact]
    public void SplineNotAKnotUndEingespannt()
    {
        double[] x = [0, 1, 2, 3, 4];
        var y = x.Select(v => v * v * v - 2 * v).ToArray();
        // not-a-knot gibt jede kubische Funktion exakt wieder, auch außerhalb
        Assert.Equal(1.5 * 1.5 * 1.5 - 3, Spline(x, y, 1.5), 12);
        Assert.Equal(125 - 10, Spline(x, y, 5.0), 10);
        // eingespannt mit den richtigen Randsteigungen ebenfalls
        Assert.Equal(2.5 * 2.5 * 2.5 - 5, Spline(x, [-2, .. y, 46], 2.5), 12);
        // drei Punkte: Parabel, zwei Punkte: Gerade
        Assert.Equal(2.25, Spline([0.0, 1, 2], [0.0, 1, 4], 1.5), 12);
        Assert.Equal(0.5, Spline([0.0, 1], [0.0, 1], 0.5), 12);
    }
}
