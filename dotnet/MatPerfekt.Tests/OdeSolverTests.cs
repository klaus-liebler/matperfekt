using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>Ode23, Ode23s, Ode15s: Genauigkeit an exakten Lösungen, steife Testprobleme, Ausgabe.</summary>
public class OdeSolverTests
{
    private static double[] Osc(double t, double[] y) => [y[1], -y[0]];

    public static TheoryData<string> Solvers => new() { "Ode23", "Ode23s", "Ode15s", "Ode45" };

    private static (double[] T, Matrix Y) Solve(string name, Func<double, double[], double[]> f, double[] tspan, double[] y0, double rel = 1e-3, double abs = 1e-6) => name switch
    {
        "Ode23" => Ode23(f, tspan, y0, rel, abs),
        "Ode23s" => Ode23s(f, tspan, y0, rel, abs),
        "Ode15s" => Ode15s(f, tspan, y0, rel, abs),
        _ => Ode45(f, tspan, y0, rel, abs),
    };

    [Theory, MemberData(nameof(Solvers))]
    public void HarmonischerOszillatorGenauNachToleranz(string name)
    {
        foreach (var tol in new[] { 1e-3, 1e-6 })
        {
            var (t, y) = Solve(name, Osc, [0, 10], [1, 0], tol, tol * 1e-3);
            Assert.Equal(10, t[^1]);
            double err = t.Select((s, i) => Math.Abs(y[i, 0] - Math.Cos(s))).Max();
            Assert.True(err < 300 * tol, $"{name} tol {tol}: Fehler {err}");
        }
    }

    [Theory, MemberData(nameof(Solvers))]
    public void AusgabeZuVorgegebenenZeitenUndRueckwaerts(string name)
    {
        var times = Linspace(0, 5, 11);
        var (t, y) = Solve(name, Osc, times, [1, 0], 1e-7, 1e-10);
        Assert.Equal(times, t);
        for (int i = 0; i < t.Length; i++) Assert.True(Math.Abs(Math.Cos(t[i]) - y[i, 0]) < 2e-4, $"{name} t = {t[i]}");
        var (tb, yb) = Solve(name, (s, v) => [-v[0]], [1.0, 0], [1.0], 1e-8, 1e-10);
        Assert.Equal(0, tb[^1]);
        Assert.Equal(Math.E, yb[yb.Rows - 1, 0], 3);
    }

    // Lineares steifes System mit Eigenwerten −1 und −1000: exakte Lösung über Expm
    private static readonly Matrix Stiff = Matrix.FromRows(new[] { -500.5, 499.5 }, new[] { 499.5, -500.5 });

    [Theory]
    [InlineData("Ode23s", 5e-3)] // Ordnung 2: globaler Fehler deutlich über der lokalen Toleranz
    [InlineData("Ode15s", 1e-3)]
    public void SteifesLinearesSystemMitWenigenSchritten(string name, double relErr)
    {
        var (t, y) = Solve(name, (s, v) => [-500.5 * v[0] + 499.5 * v[1], 499.5 * v[0] - 500.5 * v[1]], [0, 10], [2, 0], 1e-5, 1e-8);
        var exact = Expm(10 * Stiff) * Matrix.FromRows(new[] { 2.0 }, new[] { 0.0 });
        Assert.True(Math.Abs(y[y.Rows - 1, 0] - exact[0, 0]) < relErr * Math.Abs(exact[0, 0]), $"{y[y.Rows - 1, 0]} statt {exact[0, 0]}");
        var (t45, _) = Ode45((s, v) => [-500.5 * v[0] + 499.5 * v[1], 499.5 * v[0] - 500.5 * v[1]], [0, 10], [2, 0], 1e-5, 1e-8, refine: 1);
        Assert.True(t.Length * 5 < t45.Length, $"{name}: {t.Length} Schritte, Ode45 {t45.Length}");
    }

    // Robertson (Chemie, MATLAB-Doku zu ode15s): bei t = 40 y1 = 0,7158271, y2 = 9,185535e-6, y3 = 0,2841637
    private static double[] Robertson(double t, double[] y) =>
        [-0.04 * y[0] + 1e4 * y[1] * y[2], 0.04 * y[0] - 1e4 * y[1] * y[2] - 3e7 * y[1] * y[1], 3e7 * y[1] * y[1]];

    [Theory]
    [InlineData("Ode23s")]
    [InlineData("Ode15s")]
    public void Robertson40(string name)
    {
        var (t, y) = Solve(name, Robertson, [0, 40], [1, 0, 0], 1e-6, 1e-12);
        int last = y.Rows - 1;
        Assert.Equal(0.7158271, y[last, 0], 4);
        Assert.Equal(9.185535e-6, y[last, 1], 8);
        Assert.Equal(0.2841637, y[last, 2], 4);
        Assert.Equal(1, y[last, 0] + y[last, 1] + y[last, 2], 9); // Masse bleibt erhalten
        Assert.True(t.Length < 2000, $"{name}: {t.Length} Schritte");
    }

    [Fact]
    public void Ode15sWechseltDieOrdnungBeiGlattenLoesungen()
    {
        // Glatte, nicht steife Lösung: höhere Ordnungen sparen Schritte gegenüber maxOrder = 1 (implizites Euler mit Korrektur)
        var (t5, _) = Ode15s(Osc, [0, 20], [1, 0], 1e-6, 1e-9);
        var (t1, _) = Ode15s(Osc, [0, 20], [1, 0], 1e-6, 1e-9, maxOrder: 1);
        Assert.True(t5.Length * 4 < t1.Length, $"Ordnung 5: {t5.Length}, Ordnung 1: {t1.Length}");
    }

    [Fact]
    public void SkalareFormUndFehler()
    {
        var (t, y) = Ode23((s, v) => -v, [0, 1], 1.0, 1e-8, 1e-10);
        Assert.Equal(Math.Exp(-1), y[^1], 6);
        var (_, ys) = Ode15s((s, v) => -100 * (v - Math.Cos(s)), [0, 1], 0.0, 1e-6, 1e-9);
        Assert.Equal(100 * (100 * Math.Cos(1) + Math.Sin(1) - 100 * Math.Exp(-100)) / 10001, ys[^1], 5);
        Assert.Throws<ArgumentException>(() => Ode23((s, v) => [v[0], 1, 2], [0, 1], [1.0]));
        Assert.Throws<ArgumentException>(() => Ode15s(Osc, [0, 1], [1, 0], maxOrder: 6));
        Assert.Throws<ArgumentException>(() => Ode23s(Osc, [1, 1], [1, 0]));
    }
}
