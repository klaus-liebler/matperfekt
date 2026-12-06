using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>Api/Lehre.cs gegen @klaus-liebler/control-sim: dieselben Zahlen wie in rt_labor (Referenzwerte aus control-sim).</summary>
public class LehreTests
{
    private static readonly double[] T = Linspace(0, 60, 1201);
    private static readonly Tf G = Lag(1, 10, 3, 1);

    [Fact]
    public void LoopWithDeadTimeLimitsAndDisturbanceMatchesControlSim()
    {
        var pid = new PidController(2, 8, 1.5, min: 0, max: 3, antiWindup: "clamp");
        var r = SimulateLoop(G, pid, T, _ => 1, inputDisturbance: t => t > 30 ? -0.5 : 0, deadTime: 2);
        Assert.Equal(0.8697670118897155, r.X[200], 9);
        Assert.Equal(0.9806035002093789, r.X[600], 9);
        Assert.Equal(1.033365178823957, r.X[1200], 9);
        Assert.Equal(2.563839426891927, r.Y[100], 9);
        var q = ControlQuality(T, r.X, 1, 0, 0.02);
        Assert.Equal(0.37234189374715654, q.Overshoot, 9);
        Assert.Equal(10.85, q.RiseTime, 9);
        Assert.True(double.IsNaN(q.SettlingTime));
        Assert.Equal(-0.033365178823957065, q.SteadyError, 9);
    }

    [Fact]
    public void StepResponseEvaluation()
    {
        var s = StepResponse(G, T);
        var w = InflectionTangent(T, s.Y, 0, 1);
        Assert.Equal(2.3068042524198065, w.TE, 4);
        Assert.Equal(17.120842925514083, w.TB, 3);
        Assert.Equal(13.960654649066445, SumTimeConstant(T, s.Y, 1), 3);
        var o = Ormanns(2, 8);
        Assert.Equal(7.060113295832983, o[0], 9);
        Assert.Null(Ormanns(5, 8));
    }

    [Fact]
    public void FrequencyDomainWithDeadTime()
    {
        var m = StabilityMargins(PidTf(2, 8) * G, 1);
        Assert.Equal(8.535201238663916, m.GainMargin, 6);
        Assert.Equal(34.651062977583905, m.PhaseMargin, 6);
        Assert.Equal(0.3530410228269018, m.W180, 6);
        Assert.Equal(0.18319737110169199, m.WCrossover, 6);
        var u = UltimateGain(G, 2);
        Assert.Equal(5.604979602910238, u[0], 6);
        Assert.Equal(17.925327038510147, u[1], 6);
        var b = BodeData(G, new[] { 0.1, 1 }, 2);
        Assert.Equal(-78.86899327410973, b.PhaseDeg[0], 9);
        Assert.Equal(-315.446017065743, b.PhaseDeg[1], 9);
        Assert.Equal(-3.4277786738724747, BodeData(G, new[] { 0.1 }).MagDb[0], 9);
        Assert.True(double.IsNaN(StabilityMargins(Lag(1, 1)).GainMargin));
    }

    [Fact]
    public void TuningRulesAndHurwitz()
    {
        var p = ChienHronesReswick("PID", 1, 2.3068042524198065, 17.120842925514083, overshoot20: true, reference: false);
        Assert.Equal(8.906265665613136, p.KP, 6);
        Assert.Equal(4.613608504839613, p.TN, 6);
        Assert.Equal(0.9688577860163187, p.TV, 6);
        Assert.Equal(new Tuning(0.5 / 2, 0.5 * 10, 0), TSum("PI", 2, 10));
        Assert.Equal(double.PositiveInfinity, ZieglerNicholsOscillation("P", 4, 10).TN);
        Assert.Throws<ArgumentException>(() => Samal("PD", 1, 1, 1));
        Assert.True(Hurwitz(1, 3, 3, 1).Stable);
        var h = Hurwitz(10, 1, 1, 1);
        Assert.False(h.Stable);
        Assert.Equal(2, h.Checks.Length);
    }

    [Fact]
    public void TwoPointControllerAndStepper()
    {
        var r = SimulateLoop(Lag(2, 5), new TwoPointController(0, 1, 0.2), T, 1);
        Assert.Equal(0.9700629920896154, r.X[1200], 9);
        // Stepper mit konstantem Eingang = Sprungantwort
        var st = new LtiStepper(G, 0.05);
        double y = 0;
        for (int k = 0; k < 600; k++) y = st.Next(1);
        Assert.Equal(StepResponse(G, T).Y[600], y, 9);
    }
}
