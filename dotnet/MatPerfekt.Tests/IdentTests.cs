using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>Procest, Tfest, Compare: Modelle aus simulierten Messdaten bekannter Systeme zurückgewinnen, auch mit Rauschen.</summary>
[Collection("Host")]
public class IdentTests
{
    public IdentTests() { Host.Call = (op, json) => "null"; }

    private static double[] Time(double end, double dt) => Enumerable.Range(0, (int)Math.Round(end / dt) + 1).Select(k => k * dt).ToArray();
    private static double[] Noise(int n, double sd, int seed)
    {
        var r = new Random(seed);
        return Enumerable.Range(0, n).Select(_ => sd * Math.Sqrt(-2 * Math.Log(1 - r.NextDouble())) * Math.Cos(2 * Math.PI * r.NextDouble())).ToArray();
    }
    /// <summary>Sprungantwort des Systems mit Arbeitspunkt (y0, u0) und Rauschen</summary>
    private static IdData StepData(Lti g, double end, double dt, double sd = 0, double y0 = 0, double u0 = 0, double amp = 1, double tStep = 0)
    {
        var t = Time(end, dt);
        var u = t.Select(x => x >= tStep ? amp : 0).ToArray();
        var y = LsimResponse(g, u, t, "zoh").Y;
        var n = Noise(t.Length, sd, 42);
        return new IdData(t, y.Select((v, i) => v + y0 + n[i]).ToArray(), u.Select(v => v + u0).ToArray()) { Y0 = y0, U0 = u0 };
    }
    private static void Rel(double want, double got, double tol, string what) =>
        Assert.True(Math.Abs(got - want) <= tol * Math.Abs(want), $"{what}: erwartet {want}, bekommen {got}");

    [Fact]
    public void P1DKuepfmuellerOhneRauschen()
    {
        var g = Tf([2], [3, 1]); g.InputDelay = 0.8;
        var m = Procest(StepData(g, 20, 0.02, tStep: 1), "P1D");
        Rel(2, m.Kp, 1e-4, "Kp"); Rel(3, m.Tp1, 1e-3, "Tp1"); Rel(0.8, m.Td, 1e-3, "Td");
        Assert.True(m.Fit > 99.9, $"Fit {m.Fit}");
        Assert.Equal(0.8, m.Sys.InputDelay, 3);
    }

    [Fact]
    public void P2MitRauschenUndArbeitspunkt()
    {
        var g = Tf([1.5], Conv([2, 1], [0.5, 1]));
        var m = Procest(StepData(g, 15, 0.01, sd: 0.01, y0: 5, u0: 1, amp: 2), "P2");
        Rel(1.5, m.Kp, 0.01, "Kp");
        Rel(2, Math.Max(m.Tp1, m.Tp2), 0.03, "große Zeitkonstante");
        Rel(0.5, Math.Min(m.Tp1, m.Tp2), 0.06, "kleine Zeitkonstante");
        Assert.True(m.Fit > 95, $"Fit {m.Fit}");
    }

    [Fact]
    public void P2USchwingfaehig()
    {
        // ω0 = 2, D = 0,3: Tw = 0,5
        var m = Procest(StepData(Tf([4], [1, 1.2, 4]), 15, 0.01), "P2U");
        Rel(1, m.Kp, 1e-3, "Kp"); Rel(0.5, m.Tw, 1e-3, "Tw"); Rel(0.3, m.Zeta, 1e-3, "Zeta");
    }

    [Fact]
    public void P1IIntegrierend()
    {
        var g = Tf([0.5], [2, 1, 0]);
        var m = Procest(StepData(g, 20, 0.02), "P1I");
        Rel(0.5, m.Kp, 1e-3, "Kp"); Rel(2, m.Tp1, 1e-3, "Tp1");
    }

    [Fact]
    public void P3DUndNullstelle()
    {
        var g = Tf([1], Conv(Conv([1, 1], [0.6, 1]), [0.3, 1])); g.InputDelay = 0.4;
        var m = Procest(StepData(g, 20, 0.01), "P3D");
        var tp = new[] { m.Tp1, m.Tp2, m.Tp3 }.OrderBy(v => v).ToArray();
        Rel(0.4, m.Td, 0.01, "Td"); Rel(1, tp[2], 0.01, "Tp größte"); Rel(0.6, tp[1], 0.02, "Tp mittlere"); Rel(0.3, tp[0], 0.03, "Tp kleinste");
        var z = Procest(StepData(Tf([1.5, 1], [2, 1]) * Tf([1], [0.5, 1]), 15, 0.01), "P2Z");
        Rel(1.5, z.Tz, 1e-3, "Tz");
    }

    [Fact]
    public void P1DAusSchwebekoerperAehnlicherStrecke()
    {
        // Ersatzmodell nach Küpfmüller aus einer PT3-Strecke: Fit gut, aber nicht perfekt; Kp exakt
        var g = Tf([3], Conv(Conv([1, 1], [1, 1]), [1, 1]));
        var m = Procest(StepData(g, 20, 0.01), "P1D");
        Rel(3, m.Kp, 0.01, "Kp");
        Assert.InRange(m.Td, 0.5, 1.2);
        Assert.InRange(m.Fit, 90, 99.5);
    }

    [Fact]
    public void TfestZweiPoleEineNullstelleMitAnregung()
    {
        // Pseudozufällige Rechteckfolge als Eingang
        var t = Time(30, 0.01);
        var r = new Random(3);
        double level = 1; var u = new double[t.Length];
        for (int i = 0; i < u.Length; i++) { if (i % 100 == 0 && r.NextDouble() < 0.5) level = -level; u[i] = level; }
        var g = Tf([1, 3], [1, 2, 5]);
        var y = LsimResponse(g, u, t, "zoh").Y;
        var n = Noise(t.Length, 0.005, 7);
        // Das System startet in Ruhe bei u = 0, der Eingang beginnt mit −1 oder 1: Arbeitspunkt angeben
        var m = Tfest(new IdData(t, y.Select((v, i) => v + n[i]).ToArray(), u) { U0 = 0, Y0 = 0 }, 2);
        double a0 = m.Sys.Den[0];
        Rel(2, m.Sys.Den[1] / a0, 0.01, "a1"); Rel(5, m.Sys.Den[2] / a0, 0.01, "a2");
        Rel(1, m.Sys.Num[^2] / a0, 0.01, "b0"); Rel(3, m.Sys.Num[^1] / a0, 0.01, "b1");
        Assert.True(m.Fit > 98, $"Fit {m.Fit}");
    }

    [Fact]
    public void TfestMitTotzeitUndOhneNullstellen()
    {
        var g = Tf([2], [1, 3, 2]); g.InputDelay = 0.5;
        var m = Tfest(StepData(g, 10, 0.01, tStep: 0.5), 2, 0, double.NaN);
        Rel(0.5, m.Sys.InputDelay, 1e-3, "Totzeit");
        Rel(1, DcGain(m.Sys), 1e-3, "Verstärkung");
        Assert.All(Pole(m.Sys), p => Assert.True(p.Real < 0));
        var fest = Tfest(StepData(g, 10, 0.01, tStep: 0.5), 2, 0, 0.5);
        Assert.Equal(0.5, fest.Sys.InputDelay);
        Rel(3, fest.Sys.Den[1] / fest.Sys.Den[0], 1e-3, "a1");
    }

    [Fact]
    public void CompareUndDatenAusToWorkspace()
    {
        var g = Tf([1], [1, 1]);
        var d = StepData(g, 8, 0.01, y0: 2);
        var fits = Compare(d, g, Tf([1], [2, 1]));
        Assert.True(fits[0] > 99.99 && fits[1] < 90, string.Join(", ", fits));
        var t = Time(1, 0.1);
        var ws = new IdData(new TimeSeries(t, t.Select(v => v * v).ToArray()), new TimeSeries(t, t.Select(v => v > 0 ? 1.0 : 0).ToArray()));
        Assert.Equal(11, ws.Length);
        Assert.Equal("11 Messwerte, t = 0 … 1 s, Ts = 0.1 s", ws.ToString());
        Assert.Equal(1, IdData.Step(t, t, 2, 0.5).U.Count(v => v == 0) == 5 ? 1 : 0);
    }

    [Fact]
    public void Fehlermeldungen()
    {
        var d = StepData(Tf([1], [1, 1]), 5, 0.01);
        Assert.Contains("Typ \"P4\"", Assert.Throws<ArgumentException>(() => Procest(d, "P4")).Message);
        Assert.Contains("nur bei P2", Assert.Throws<ArgumentException>(() => Procest(d, "P1U")).Message);
        Assert.Contains("ändert sich nicht", Assert.Throws<ArgumentException>(() => Procest(new IdData(d.Y, d.Y.Select(_ => 1.0).ToArray(), 0.01), "P1")).Message);
        Assert.Contains("gleich viele", Assert.Throws<ArgumentException>(() => new IdData(d.T, d.Y, d.U[1..])).Message);
        Assert.Contains("höchstens so viele Nullstellen", Assert.Throws<ArgumentException>(() => Tfest(d, 1, 2)).Message);
    }
}
