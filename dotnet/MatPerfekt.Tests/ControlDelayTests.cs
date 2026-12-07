using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>
/// Totzeit (InputDelay, Exp, Pade), Pidstd und Wendetangente. Referenzzahlen aus @klaus-liebler/control-sim (rt_labor), dort
/// mit eigener Phasensumme und eigener Schrittsimulation gerechnet.
/// </summary>
public class ControlDelayTests
{
    private static readonly Tf S = Tf("s");
    private static readonly Tf G = 1 / ((10 * S + 1) * (3 * S + 1) * (S + 1));

    [Fact]
    public void ExpMakesADeadTimeThatAddsInSeries()
    {
        var d = Exp(-2 * S);
        Assert.Equal(2, d.InputDelay);
        var gd = G * d * Exp(-0.5 * S);
        Assert.Equal(2.5, gd.InputDelay);
        Assert.Equal(G.Den, gd.Den);
        Assert.Contains("Totzeit (InputDelay): 2.5 s", gd.ToString());
        Assert.Equal(2.5, (3 * gd).InputDelay);
        Assert.Equal(2.5, gd.ToSs().ToTf().InputDelay);
        Assert.Throws<ArgumentException>(() => Exp(2 * S));
        Assert.Throws<ArgumentException>(() => Exp(1 / S));
        Assert.Throws<InvalidOperationException>(() => Feedback(gd, 1));
        Assert.Throws<InvalidOperationException>(() => gd + G);
        Assert.Equal(2.5, (gd + gd).InputDelay);
    }

    [Fact]
    public void FrequencyResponseAndMarginsWithDeadTime()
    {
        var b = BodeResponse(G * Exp(-2 * S), new[] { 0.1, 1 });
        Assert.Equal(-78.86899327410973, b.PhaseDeg[0], 9);
        Assert.Equal(-315.446017065743, b.PhaseDeg[1], 9);
        // dichtes Raster: Phase stetig über viele Umläufe
        var w = Logspace(-2, 2, 400);
        var p = BodeResponse(G * Exp(-2 * S), w).PhaseDeg;
        for (int i = 1; i < p.Length; i++) Assert.True(p[i] < p[i - 1] + 1e-9);
        Assert.Equal(-(Math.Atan(1000) + Math.Atan(300) + Math.Atan(100) + 200) * 180 / Math.PI, p[^1], 9);

        var m = Margin(Pidstd(2, 8) * G * Exp(-1 * S));
        // control-sim interpoliert auf einem Raster, Margin sucht die Durchgänge genau: Abweichung um 1e-5
        Assert.Equal(8.535201238663916, m.GmDb, 1e-4);
        Assert.Equal(34.651062977583905, m.Pm, 1e-4);
        Assert.Equal(0.3530410228269018, m.Wcg, 5);
        Assert.Equal(0.18319737110169199, m.Wcp, 5);
        // kritische Verstärkung und Periodendauer (Schwingversuch) aus dem Amplitudenrand
        var u = Margin(G * Exp(-2 * S));
        Assert.Equal(5.604979602910238, u.Gm, 2e-5);
        Assert.Equal(17.925327038510147, 2 * Math.PI / u.Wcg, 2e-4);
    }

    [Fact]
    public void StepResponseIsShiftedAndPadeApproximatesIt()
    {
        var t = Linspace(0, 60, 1201);
        var y0 = StepResponse(G, t).Y;
        var y = StepResponse(G * Exp(-2 * S), t).Y;
        for (int k = 0; k < 40; k++) Assert.Equal(0, y[k]);
        for (int k = 40; k < t.Length; k++) Assert.Equal(y0[k - 40], y[k], 12);
        var pade = Pade(G * Exp(-2 * S), 6);
        Assert.Equal(0, pade.InputDelay);
        Assert.Equal(3 + 6, pade.Den.Length - 1);
        var yp = StepResponse(pade, t).Y;
        for (int k = 0; k < t.Length; k++) Assert.True(Math.Abs(yp[k] - y[k]) < 2e-3, $"t = {t[k]}: {yp[k]} statt {y[k]}");
        // mit Pade geht auch der geschlossene Kreis
        Assert.True(IsStable(Feedback(2 * Pade(G * Exp(-2 * S), 4), 1)));
        Assert.False(IsStable(Feedback(8 * Pade(G * Exp(-2 * S), 4), 1)));
        // Lsim verschiebt genauso
        var u = t.Select(x => Math.Sin(0.3 * x)).ToArray();
        var l0 = LsimResponse(G, u, t).Y; var l = LsimResponse(G * Exp(-1 * S), u, t).Y;
        Assert.Equal(l0[100], l[120], 12);
    }

    [Fact]
    public void DiscretisingADeadTimeOfWholeSamples()
    {
        var d = (Tf)C2d(G * Exp(-0.3 * S), 0.1);
        var plain = (Tf)C2d(G, 0.1);
        Assert.Equal(plain.Den.Length + 3, d.Den.Length);
        var yd = StepResponse(d, 6).Y; var yp = StepResponse(plain, 6).Y;
        Assert.Equal(yp[20], yd[23], 12);
        Assert.Throws<ArgumentException>(() => C2d(G * Exp(-0.25 * S), 0.1));
    }

    [Fact]
    public void PidstdIsTheStandardForm()
    {
        var c = Pidstd(2, 8, 1.5, 10);
        var w = new[] { 0.3 };
        var expected = 2 * (1 + 1 / new System.Numerics.Complex(0, 0.3 * 8) + new System.Numerics.Complex(0, 0.3 * 1.5) / new System.Numerics.Complex(1, 0.3 * 0.15));
        Assert.Equal(expected.Real, Freqresp(c, w)[0].Real, 12);
        Assert.Equal(expected.Imaginary, Freqresp(c, w)[0].Imaginary, 12);
        Assert.Equal(new[] { 2.0 }, Pidstd(2).Num);
        Assert.Equal(new[] { 8.0, 0 }, Pidstd(2, 8).Den);
        Assert.Throws<ArgumentException>(() => Pidstd(1, 0));
    }

    [Fact]
    public void InflectionTangentGivesTeAndTb()
    {
        var t = Linspace(0, 60, 1201);
        var r = InflectionTangent(StepResponse(G, t).Y, t, 1);
        Assert.Equal(2.3068042524198065, r.TE, 4);
        Assert.Equal(17.120842925514083, r.TB, 3);
        var s = InflectionTangent(G * Exp(-2 * S));
        Assert.Equal(2.3068042524198065 + 2, s.TE, 2);
        Assert.Equal(17.120842925514083, s.TB, 2);
        Assert.Equal(s.TE / s.TB, s.Ratio);
        // fallende Antwort
        var f = InflectionTangent(StepResponse(-3 * G, t).Y, t, -3);
        Assert.Equal(r.TE, f.TE, 9);
        Assert.Equal(r.TB, f.TB, 9);
        Assert.Throws<ArgumentException>(() => InflectionTangent(new double[] { 1, 1, 1 }, new double[] { 0, 1, 2 }));
    }

    /// <summary>Verrauschte Messung: PT2 mit T1 = T2 = 1 s, K = 2, ±3 % Rauschen. Tabelle: T_E = 0,2817 s, T_B = e s.</summary>
    [Fact]
    public void InflectionTangentWithWindowSmoothsNoise()
    {
        var rnd = new Random(1);
        var t = Linspace(0, 15, 1501);
        var y = t.Select(x => 2 * (1 - (1 + x) * Math.Exp(-x)) + 0.06 * (2 * rnd.NextDouble() - 1)).ToArray();
        var s = InflectionTangent(y, t, window: 1);
        Assert.InRange(s.TE, 0.2817 - 0.05, 0.2817 + 0.05);
        Assert.InRange(s.TB / Math.E, 0.95, 1.05);
        Assert.InRange(s.Tw, 0.7, 1.3); // am Wendepunkt ist die Steigung flach: die Lage streut stärker als T_E und T_B
        // ohne Glättung: Steigung aus zwei Nachbarwerten, vom Rauschen bestimmt
        var raw = InflectionTangent(y, t);
        Assert.True(Math.Abs(raw.TB / Math.E - 1) > 0.5, $"ohne Glättung T_B = {raw.TB}");
        // ohne Rauschen: gleiche Werte wie ohne Fenster
        var clean = t.Select(x => 2 * (1 - (1 + x) * Math.Exp(-x))).ToArray();
        var a = InflectionTangent(clean, t, 2, window: 0.05);
        var b = InflectionTangent(clean, t, 2);
        Assert.Equal(b.TE, a.TE, 2);
        Assert.Equal(b.TB, a.TB, 2);
    }
}
