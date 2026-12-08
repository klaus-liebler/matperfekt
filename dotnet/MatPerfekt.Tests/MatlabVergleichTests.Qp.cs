using MatPerfekt.Scripting;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>
/// Vergleichsaufgaben zu Quadprog (qp.*) gegen quadprog der Optimization Toolbox. MATLAB nimmt ein Innere-Punkte-Verfahren
/// (mit engen Toleranzen aufgerufen), MatPerfekt die aktive Menge nach Goldfarb-Idnani: gleiche Lösung bis etwa 1e-8.
/// </summary>
public partial class MatlabVergleichTests
{
    private static readonly Matrix Hq = Mat("2 0.5 0; 0.5 1 0.2; 0 0.2 3");
    private static readonly double[] Fq = [-1, -2, 1];
    private static readonly Matrix Aq = Mat("1 1 1; -1 2 0");
    private static readonly double[] Bq = [1, 0.5];
    private static QpResult QpGleich() => Quadprog(Hq, Fq, aeq: Mat("1 -1 1"), beq: [0.2], lb: [0, 0, -1], ub: [0.5, 1, 1]);

    private static QpResult QpAcht()
    {
        double[] c = [4, 1, 0.5, 0.2, 0.1, 0, 0, 0];
        var h = new Matrix(8, 8);
        for (int i = 0; i < 8; i++) for (int j = 0; j < 8; j++) h[i, j] = c[Math.Abs(i - j)];
        var f = Enumerable.Range(1, 8).Select(k => k * Math.Cos(k)).ToArray();
        var a = Matrix.FromRows(Enumerable.Repeat(1.0, 8).ToArray(), Enumerable.Range(1, 8).Select(k => k % 2 == 0 ? 1.0 : -1).ToArray(), Enumerable.Range(1, 8).Select(k => (double)k).ToArray());
        return Quadprog(h, f, a, [2, 0.3, 5], lb: Enumerable.Repeat(-1.0, 8).ToArray(), ub: Enumerable.Repeat(1.0, 8).ToArray());
    }

    private static Aufgabe[] QpAufgaben =>
    [
        new("qp.frei", () => Quadprog(Hq, Fq).X, Tol: 1e-8),
        new("qp.ungleich", () => Quadprog(Hq, Fq, Aq, Bq).X, Tol: 1e-8),
        new("qp.ungleich.lambda", () => Quadprog(Hq, Fq, Aq, Bq).LambdaIneq, Tol: 1e-7),
        new("qp.gleich.schranken", () => QpGleich().X, Tol: 1e-8),
        new("qp.gleich.lambda", () => QpGleich().LambdaEq, Tol: 1e-7),
        new("qp.schranken.lambda", () => Matrix.FromRows(QpGleich().LambdaLower, QpGleich().LambdaUpper), Tol: 1e-7),
        new("qp.fval", () => Quadprog(Hq, Fq, Aq, Bq).Fval, Tol: 1e-8),
        new("qp.acht", () => QpAcht().X, Tol: 1e-7),
        new("qp.unzulaessig", () => (double)Quadprog(Hq, Fq, Mat("1 0 0; -1 0 0"), [0, -1]).ExitFlag),
    ];
}
