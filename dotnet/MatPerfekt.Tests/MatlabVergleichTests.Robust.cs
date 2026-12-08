using System.Numerics;
using MatPerfekt.Scripting;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>
/// Vergleichsaufgaben zur Robustheit (rob.*): H2- und H∞-Norm (mit Spitzenfrequenz, auch zeitdiskret und mit mehreren
/// Ein- und Ausgängen) und loopsens; Übertragungen aus loopsens werden über ihre H∞-Norm verglichen.
/// </summary>
public partial class MatlabVergleichTests
{
    private static readonly Tf RbR = Tf([1], [1, 0.2, 1]), RbG = Tf([1, 2], [1, 3, 2, 1]);
    private static readonly Tf RbP = Tf([1], [1, 2, 1]), RbC = Tf([2, 1], [1, 0]);
    private static Lti RbD => C2d(RbR, 0.1);
    private static Ss RbM => Ss(new Lti[,] { { M1, M2 }, { MH, (Tf)0 } });
    private static Ss RbCm => Append(Tf([1, 1], [1, 0]), Tf([2], [1, 0]));

    private static object Lsens(Lti p, Lti c, string feld)
    {
        var l = Loopsens(p, c);
        return feld switch
        {
            "Stable" => l.Stable ? 1.0 : 0.0,
            "Poles" => l.Poles,
            _ => Norm((Lti)typeof(LoopsensResult).GetProperty(feld)!.GetValue(l)!, double.PositiveInfinity),
        };
    }

    private static Aufgabe[] RobustAufgaben =>
    [
        new("rob.h2.resonanz", () => Norm(RbR), Tol: 1e-10),
        new("rob.h2.g", () => Norm(RbG), Tol: 1e-10),
        new("rob.h2.diskret", () => Norm(RbD), Tol: 1e-10),
        new("rob.h2.mimo", () => Norm(RbM), Tol: 1e-10),
        new("rob.h2.durchgriff", () => Norm(Tf([1, 2], [1, 3]))),
        new("rob.h2.instabil", () => Norm(Tf([1], [1, -1]))),
        new("rob.hinf.resonanz", () => Hinfnorm(RbR).Gamma, Tol: 1e-8),
        new("rob.hinf.resonanz.f", () => Hinfnorm(RbR).Fpeak, Tol: 1e-5),
        new("rob.hinf.g", () => Norm(RbG, double.PositiveInfinity), Tol: 1e-8),
        new("rob.hinf.g.f", () => Hinfnorm(RbG).Fpeak, Tol: 1e-5),
        new("rob.hinf.diskret", () => Hinfnorm(RbD).Gamma, Tol: 1e-8),
        new("rob.hinf.diskret.f", () => Hinfnorm(RbD).Fpeak, Tol: 1e-5),
        new("rob.hinf.mimo", () => Norm(Mg, "inf"), Tol: 1e-8),
        new("rob.hinf.mimo.f", () => Hinfnorm(Mg).Fpeak, Tol: 1e-5),
        new("rob.hinf.hochpass", () => Hinfnorm(Tf([2, 0], [1, 1])).Gamma, Tol: 1e-10),
        new("rob.hinf.instabil", () => Norm(Tf([1], [1, -1]), double.PositiveInfinity)),
        new("rob.loopsens.ms", () => Lsens(RbP, RbC, "So"), Tol: 1e-8),
        new("rob.loopsens.mt", () => Lsens(RbP, RbC, "To"), Tol: 1e-8),
        new("rob.loopsens.psi", () => Lsens(RbP, RbC, "PSi"), Tol: 1e-8),
        new("rob.loopsens.cso", () => Lsens(RbP, RbC, "CSo"), Tol: 1e-8),
        new("rob.loopsens.stabil", () => Lsens(RbP, RbC, "Stable"), Tol: 0),
        new("rob.loopsens.pole", () => Lsens(RbP, RbC, "Poles"), Art.Menge, Tol: 1e-8),
        new("rob.loopsens.instabil", () => Lsens(RbP, Tf([20], [1]) * RbC * Tf([1], [0.1, 1]), "Stable"), Tol: 0),
        new("rob.loopsens.mimo.so", () => Lsens(Mg, RbCm, "So"), Tol: 1e-8),
        new("rob.loopsens.mimo.ti", () => Lsens(Mg, RbCm, "Ti"), Tol: 1e-8),
        new("rob.loopsens.mimo.stabil", () => Lsens(Mg, RbCm, "Stable"), Tol: 0),
    ];
}
