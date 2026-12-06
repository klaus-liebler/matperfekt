using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>Ode45 im Skript: Ausgabepunkte wie MATLAB (Refine = 4, stetige Erweiterung) und vorgegebene Ausgabezeiten.</summary>
public class OdeScriptTests
{
    private static double[] Osc(double t, double[] y) => [y[1], -y[0]];

    [Fact]
    public void RefineVierPunkteJeSchrittGenauWieDieSchritte()
    {
        var (steps, ys) = Ode45(Osc, [0, 10], [1, 0], refine: 1);
        var (t, y) = Ode45(Osc, [0, 10], [1, 0]);
        Assert.Equal(4 * (steps.Length - 1) + 1, t.Length);
        for (int i = 0; i < steps.Length; i++) { Assert.Equal(steps[i], t[4 * i]); Assert.Equal(ys[i, 0], y[4 * i, 0]); }
        // Zwischenpunkte so genau wie die Schritte selbst (Fehler der Schritte bei RelTol 1e-3)
        double errSteps = steps.Select((s, i) => Math.Abs(ys[i, 0] - Math.Cos(s))).Max();
        double errAll = t.Select((s, i) => Math.Abs(y[i, 0] - Math.Cos(s))).Max();
        Assert.True(errAll < 2 * errSteps + 1e-4, $"{errAll} gegen {errSteps}");
        var (t8, _) = Ode45(Osc, [0, 10], [1, 0], refine: 8);
        Assert.Equal(8 * (steps.Length - 1) + 1, t8.Length);
    }

    [Fact]
    public void AusgabeZuVorgegebenenZeiten()
    {
        var times = Linspace(0, 10, 21);
        var (t, y) = Ode45(Osc, times, [1, 0], 1e-8, 1e-10);
        Assert.Equal(times, t);
        for (int i = 0; i < t.Length; i++) Assert.Equal(Math.Cos(t[i]), y[i, 0], 6);
        // rückwärts
        var (tb, yb) = Ode45((s, v) => -v, [1.0, 0.5, 0], 1.0, 1e-8, 1e-10);
        Assert.Equal(new[] { 1.0, 0.5, 0 }, tb);
        Assert.Equal(Math.Exp(1), yb[^1], 6);
    }

    [Fact]
    public void Fehler()
    {
        Assert.Throws<ArgumentException>(() => Ode45(Osc, [0, 1], [1, 0], refine: 0));
        Assert.Throws<ArgumentException>(() => Ode45(Osc, [0, 2, 1], [1, 0]));
        Assert.Throws<ArgumentException>(() => Ode45(Osc, [0], [1, 0]));
    }
}
