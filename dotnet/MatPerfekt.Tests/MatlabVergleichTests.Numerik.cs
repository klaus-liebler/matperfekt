using MatPerfekt.Scripting;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>
/// Vergleichsaufgaben zur Numerik (num.*): fzero, fminbnd, fminsearch, integral, cumtrapz, diff, gradient, spline.
/// fminbnd und fminsearch brechen wie MATLAB bei 1e-4 ab; sie werden trotzdem eng verglichen, weil MatPerfekt denselben
/// Algorithmus mit denselben Schritten rechnet.
/// </summary>
public partial class MatlabVergleichTests
{
    private static double Rosen(double[] x) => 100 * Math.Pow(x[1] - x[0] * x[0], 2) + Math.Pow(1 - x[0], 2);

    private static Aufgabe[] NumerikAufgaben =>
    [
        new("num.fzero.cos", () => Fzero(x => Math.Cos(x) - x, 1), Tol: 1e-12),
        new("num.fzero.intervall", () => Fzero(x => x * x * x - 2 * x - 5, [2, 3]), Tol: 1e-12),
        new("num.fzero.start0", () => Fzero(x => Math.Exp(x) - 2, 0), Tol: 1e-12),
        new("num.fminbnd.cos", () => Fminbnd(Math.Cos, 3, 4), Tol: 1e-9),
        new("num.fminbnd.kubisch", () => Fminbnd(x => x * x * x - 2 * x - 5, 0, 2), Tol: 1e-9),
        new("num.fminsearch.rosen", () => Fminsearch(Rosen, [-1.2, 1]), Tol: 1e-9),
        new("num.fminsearch.skalar", () => Fminsearch(x => (x - 3) * (x - 3) + Math.Sin(5 * x), 0.0), Tol: 1e-9),
        new("num.fminsearch.tol", () => Fminsearch(Rosen, [-1.2, 1], tolX: 1e-10, tolFun: 1e-10), Tol: 1e-9),
        new("num.integral.sin", () => Integral(Math.Sin, 0, Math.PI), Tol: 1e-10),
        new("num.integral.gauss", () => Integral(x => Math.Exp(-x * x), double.NegativeInfinity, double.PositiveInfinity), Tol: 1e-10),
        new("num.integral.halb", () => Integral(x => 1 / (1 + x * x), 0, double.PositiveInfinity), Tol: 1e-10),
        new("num.integral.wurzel", () => Integral(x => 1 / Math.Sqrt(x), 0, 1), Tol: 1e-8),
        new("num.integral.osz", () => Integral(x => Math.Sin(10 * x) * Math.Exp(-x), 0, 5), Tol: 1e-10),
        new("num.cumtrapz", () => Cumtrapz([1.0, 4, 9, 16, 25])),
        new("num.cumtrapz.x", () => Cumtrapz([0, 0.5, 1, 1.5, 2], [1.0, 2, 0, 3, 1])),
        new("num.diff.2", () => Diff([1.0, 4, 9, 16, 25, 36], 2)),
        new("num.diff.matrix", () => Spaltenweise(Diff(Magic(4))).ToArray()),
        new("num.diff.dim2", () => Spaltenweise(Diff(Magic(4), 1, 2)).ToArray()),
        new("num.gradient", () => Gradient([1.0, 4, 9, 16, 25], 0.5)),
        new("num.gradient.x", () => Gradient([1.0, 4, 9, 16, 25], [0.0, 1, 3, 4, 7])),
        new("num.spline", () => Spline([0.0, 1, 2, 3, 4, 5], [0.0, 1, 0, 2, 1, 3], [0.5, 1.7, 2.2, 4.9, 5.5, -0.5]), Tol: 1e-12),
        new("num.spline.eingespannt", () => Spline([0.0, 1, 2, 3, 4], [1.0, 0, 1, 0, 1, 0, -1], [0.3, 1.5, 2.5, 3.8]), Tol: 1e-12),
        new("num.spline.drei", () => Spline([0.0, 1, 3], [1.0, 2, 0], [0.5, 2, 4]), Tol: 1e-12),
        new("num.interp1.spline", () => Interp1([1.0, 2, 3, 4, 5], [1.0, 4, 2, 5, 3], [0.5, 1.5, 2.7, 4.2, 5.5], "spline"), Tol: 1e-12),
    ];
}
