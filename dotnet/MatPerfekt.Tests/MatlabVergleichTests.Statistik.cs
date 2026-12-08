using MatPerfekt.Scripting;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>
/// Vergleichsaufgaben zur Statistik (stat.*): histcounts mit MATLABs Klasseneinteilung (Scott, ganze Zahlen, nbins,
/// Kanten, Breite, Normierungen), cov, corrcoef, prctile, quantile, mode. Die Daten sind feste Formeln, auf beiden Seiten gleich.
/// </summary>
public partial class MatlabVergleichTests
{
    /// <summary>sin(1,3·k)·k^0,3 für k = 1…200 (ungleichmäßig verteilt, nicht ganzzahlig)</summary>
    private static double[] StA => Enumerable.Range(1, 200).Select(k => Math.Sin(1.3 * k) * Math.Pow(k, 0.3)).ToArray();
    /// <summary>ganze Zahlen 0…12</summary>
    private static double[] StB => Enumerable.Range(1, 60).Select(k => (double)((k * k) % 13)).ToArray();
    private static double[] StC => Enumerable.Range(1, 40).Select(k => 3 + 0.01 * Math.Cos(k)).ToArray();
    private static double[] StY => StA.Select((v, i) => 0.7 * v + Math.Cos(0.9 * (i + 1))).ToArray();

    private static Aufgabe[] StatistikAufgaben =>
    [
        new("stat.hist.auto.n", () => Histcounts(StA).N, Tol: 0),
        new("stat.hist.auto.edges", () => Histcounts(StA).Edges, Tol: 1e-12),
        new("stat.hist.int.edges", () => Histcounts(StB).Edges, Tol: 0),
        new("stat.hist.int.n", () => Histcounts(StB).N, Tol: 0),
        new("stat.hist.eng.edges", () => Histcounts(StC).Edges, Tol: 1e-12),
        new("stat.hist.eng.n", () => Histcounts(StC).N, Tol: 0),
        new("stat.hist.konst.edges", () => Histcounts([0.5, 0.5, 0.5], 4).Edges, Tol: 1e-12),
        new("stat.hist.n7.edges", () => Histcounts(StA, 7).Edges, Tol: 1e-12),
        new("stat.hist.n7.n", () => Histcounts(StA, 7).N, Tol: 0),
        new("stat.hist.n25.edges", () => Histcounts(StA, 25).Edges, Tol: 1e-12),
        new("stat.hist.n25.n", () => Histcounts(StA, 25).N, Tol: 0),
        new("stat.hist.kanten", () => Histcounts(StA, [-3, -1, 0, 0.5, 4]).N, Tol: 0),
        new("stat.hist.breite.edges", () => HistcountsWidth(StA, 0.75).Edges, Tol: 1e-12),
        new("stat.hist.breite.n", () => HistcountsWidth(StA, 0.75).N, Tol: 0),
        new("stat.hist.pdf", () => Histcounts(StA, 7, "pdf").N, Tol: 1e-12),
        new("stat.hist.cdf", () => Histcounts(StA, 7, "cdf").N, Tol: 1e-12),
        new("stat.hist.probability", () => Histcounts(StB, "probability").N, Tol: 1e-12),
        new("stat.cov.x", () => Cov(StA), Tol: 1e-12),
        new("stat.cov.xy", () => Spaltenweise(Cov(StA, StY)).ToArray(), Tol: 1e-12),
        new("stat.cov.xy.w1", () => Spaltenweise(Cov(StA, StY, 1)).ToArray(), Tol: 1e-12),
        new("stat.cov.matrix", () => Spaltenweise(Cov(Magic(4))).ToArray(), Tol: 1e-12),
        new("stat.corrcoef", () => Spaltenweise(Corrcoef(StA, StY)).ToArray(), Tol: 1e-12),
        new("stat.corrcoef.matrix", () => Spaltenweise(Corrcoef(Mat("1 2 4; 2 1 3; 3 5 1; 4 3 2; 5 6 6"))).ToArray(), Tol: 1e-12),
        new("stat.prctile", () => Prctile(StA, [0, 5, 25, 50, 75, 99, 100]), Tol: 1e-12),
        new("stat.prctile.klein", () => Prctile([4.0, 1, 3], [10, 30, 50, 70, 90]), Tol: 1e-12),
        new("stat.quantile", () => Quantile(StB, [0.1, 0.5, 0.9]), Tol: 1e-12),
        new("stat.mode", () => Mode(StB)),
        new("stat.mode.gleich", () => Mode([3.0, 1, 3, 1, 2])),
    ];
}
