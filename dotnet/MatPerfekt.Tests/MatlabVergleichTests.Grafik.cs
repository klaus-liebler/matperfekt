using MatPerfekt.Scripting;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>
/// Vergleichsaufgaben zur 3D-Grafik (graf.*): meshgrid, peaks und die Höhenlinien von contourc. Verglichen werden die
/// Schnittpunkte mit dem Gitter (unabhängig davon, wie Sattelzellen verbunden werden), die Zahl der Linienzüge und die
/// automatisch gewählten Höhen.
/// </summary>
public partial class MatlabVergleichTests
{
    private static double[] GrV => Linspace(-3, 3, 25);

    private static object Kontur(double h, string feld)
    {
        var lines = Contourc(GrV, GrV, Peaks(25), [h]);
        var p = lines.SelectMany(l => l.X.Select((x, i) => (X: Math.Round(x * 1e9) / 1e9, Y: Math.Round(l.Y[i] * 1e9) / 1e9))).Distinct().ToArray();
        return feld switch
        {
            "n" => (double)p.Length,
            "x" => p.Select(q => q.X).Order().ToArray(),
            "y" => p.Select(q => q.Y).Order().ToArray(),
            _ => (double)lines.Length,
        };
    }

    private static Aufgabe[] GrafikAufgaben =>
    [
        new("graf.meshgrid.x", () => Meshgrid([1.0, 2, 3, 4], [10.0, 20, 30]).X, Tol: 0),
        new("graf.meshgrid.y", () => Meshgrid([1.0, 2, 3, 4], [10.0, 20, 30]).Y, Tol: 0),
        new("graf.peaks", () => Peaks(5), Tol: 1e-12),
        new("graf.peaks.xy", () => Peaks(Mat("0 0.5; 1 -1"), Mat("0 0.5; -2 2")), Tol: 1e-12),
        new("graf.contourc.1.n", () => Kontur(1, "n"), Tol: 0),
        new("graf.contourc.1.x", () => Kontur(1, "x"), Tol: 1e-8),
        new("graf.contourc.1.y", () => Kontur(1, "y"), Tol: 1e-8),
        new("graf.contourc.1.linien", () => Kontur(1, "linien"), Tol: 0),
        new("graf.contourc.m2.x", () => Kontur(-2, "x"), Tol: 1e-8),
        new("graf.contourc.m2.y", () => Kontur(-2, "y"), Tol: 1e-8),
        new("graf.contourc.n5.hoehen", () => Contourc(Peaks(25), 5).Select(l => l.Level).Distinct().Order().ToArray(), Tol: 1e-12),
    ];
}
