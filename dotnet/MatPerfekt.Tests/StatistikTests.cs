using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>Histcounts, Cov, Corrcoef, Prctile, Mode gegen Rechnung von Hand (der Vergleich mit MATLAB steht in stat.*).</summary>
public class StatistikTests
{
    [Fact]
    public void HistcountsKantenUndRand()
    {
        // ganze Zahlen: je Zahl eine Klasse um die Zahl
        var (n, e) = Histcounts([1.0, 2, 2, 3, 3, 3]);
        Assert.Equal([0.5, 1.5, 2.5, 3.5], e);
        Assert.Equal([1.0, 2, 3], n);
        // der rechte Rand gehört zur letzten Klasse, Werte außerhalb und NaN zählen nicht
        var h = Histcounts([0.0, 0.5, 1, 2, 5, double.NaN], [0.0, 1, 2]);
        Assert.Equal([2.0, 2], h.N);
        // Normierungen: Summe der Wahrscheinlichkeiten 1, Fläche der Dichte 1, cdf endet bei 1
        var x = Enumerable.Range(0, 100).Select(k => Math.Sin(k * 0.7)).ToArray();
        Assert.Equal(1, Histcounts(x, 5, "probability").N.Sum(), 12);
        var pdf = Histcounts(x, 5, "pdf");
        Assert.Equal(1, pdf.N.Zip(pdf.BinWidth, (a, b) => a * b).Sum(), 12);
        Assert.Equal(1, Histcounts(x, "cdf").N[^1], 12);
        Assert.Throws<ArgumentException>(() => Histcounts(x, "dichte"));
    }

    [Fact]
    public void KovarianzKorrelationPerzentilModalwert()
    {
        double[] x = [1, 2, 3, 4], y = [2, 4, 6, 8.5];
        Assert.Equal(Var(x), Cov(x), 14);
        var c = Cov(x, y);
        Assert.Equal(5.0 / 3, c[0, 0], 14);
        Assert.Equal(c[0, 1], c[1, 0]);
        var r = Corrcoef(x, [-1.0, -2, -3, -4]);
        Assert.Equal(-1, r[0, 1], 14);
        Assert.Equal([1.0, 2.5, 4], Prctile(x, [0, 50, 100]));
        Assert.Equal(1.5, Prctile(x, 25), 14);   // Stützstellen bei 12,5 %, 37,5 % …
        Assert.Equal(2.5, Quantile(x, 0.5), 14);
        Assert.Equal(1, Mode([3.0, 1, 3, 1, 2]));
    }
}
