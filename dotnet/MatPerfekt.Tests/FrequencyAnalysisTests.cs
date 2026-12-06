using System.Numerics;
using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>Allmargin, Bandwidth, Nichols, Sigma an Fällen mit bekannten Werten.</summary>
[Collection("Host")]
public class FrequencyAnalysisTests
{
    public FrequencyAnalysisTests() { Host.Call = (op, json) => "null"; }

    [Fact]
    public void AllmarginWieMatlabDoku()
    {
        // margin(tf(1,[1 2 1 0])): Gm = 2 bei 1 rad/s, Pm = 21,39° bei 0,6823 rad/s
        var a = Allmargin(Script.Tf(new[] { 1.0 }, new[] { 1.0, 2, 1, 0 }));
        Assert.Equal(2, Assert.Single(a.GainMargin), 6);
        Assert.Equal(1, Assert.Single(a.GMFrequency), 6);
        Assert.Equal(21.3864, Assert.Single(a.PhaseMargin), 3);
        Assert.Equal(0.68233, Assert.Single(a.PMFrequency), 4);
        Assert.Equal(21.3864 * Math.PI / 180 / 0.68233, Assert.Single(a.DelayMargin), 3);
        Assert.True(a.Stable);
        var m = Margin(Script.Tf(new[] { 1.0 }, new[] { 1.0, 2, 1, 0 }));
        Assert.Equal(2, m.Gm, 6);
        Assert.Equal(21.3864, m.Pm, 3);
    }

    [Fact]
    public void BedingtStabilMitMehrerenDurchgaengen()
    {
        // L = 100 (s+1)² / (s³ (s+10)²): Phase startet bei −270°, steigt über −180° (Maximum −160° bei √10) und fällt auf −270°
        var s = Script.Tf("s");
        var l = 100 * (s + 1) * (s + 1) / (s * s * s * (s + 10) * (s + 10));
        var a = Allmargin(l);
        Assert.Equal(2, a.GainMargin.Length);
        for (int i = 0; i < a.GainMargin.Length; i++)
        {
            var h = Freqresp(l, new[] { a.GMFrequency[i] })[0];
            Assert.Equal(Math.PI, Math.Abs(h.Phase), 6);
            Assert.Equal(1, a.GainMargin[i] * h.Magnitude, 6);
        }
        // Verstärkung darf höchstens auf das 0,83-Fache sinken und auf das 12-Fache steigen (Kontrolle mit NumPy)
        Assert.Equal(0.828758, a.GainMargin[0], 5);
        Assert.Equal(12.06624, a.GainMargin[1], 4);
        foreach (var w in a.PMFrequency) Assert.Equal(1, Freqresp(l, new[] { w })[0].Magnitude, 6);
        Assert.True(a.Stable);
        Assert.Equal(IsStableClosed(l), a.Stable);
    }

    private static bool IsStableClosed(Lti l) => IsStable(Feedback(l, 1));

    [Fact]
    public void ZeitdiskretMitNyquistFrequenzUndTotzeitreserveInSchritten()
    {
        // L = 0,5/(z − 1), Ts = 1: |L| = 1 bei ω = 2·asin(1/4), Phase −(90° + ω/2); bei ω = π ist L = −0,25 → Gm = 4
        var l = Script.Tf(new[] { 0.5 }, new[] { 1.0, -1 }, 1);
        var a = Allmargin(l);
        double wc = 2 * Math.Asin(0.25), pm = 90 - wc / 2 * 180 / Math.PI;
        Assert.Equal(wc, Assert.Single(a.PMFrequency), 6);
        Assert.Equal(pm, a.PhaseMargin[0], 4);
        Assert.Equal(pm * Math.PI / 180 / wc, a.DelayMargin[0], 4);
        Assert.Equal(4, Assert.Single(a.GainMargin), 6);
        Assert.Equal(Math.PI, a.GMFrequency[0], 6);
        Assert.True(a.Stable);
    }

    [Fact]
    public void InstabilerKreis()
    {
        // 10/(s(s+1)(s+2)) ist geschlossen instabil (Grenze K = 6), Phasenreserve negativ, Totzeitreserve mit φ + 360°
        var a = Allmargin(Script.Tf(new[] { 10.0 }, new[] { 1.0, 3, 2, 0 }));
        Assert.False(a.Stable);
        Assert.Equal(0.6, Assert.Single(a.GainMargin), 6);
        Assert.True(a.PhaseMargin[0] < 0);
        Assert.Equal((a.PhaseMargin[0] + 360) * Math.PI / 180 / a.PMFrequency[0], a.DelayMargin[0], 9);
    }

    [Fact]
    public void Bandbreite()
    {
        // bandwidth(tf(1,[1 1])) = √(10^0,3 − 1) = 0,9976
        Assert.Equal(Math.Sqrt(Math.Pow(10, 0.3) - 1), Bandwidth(Script.Tf(new[] { 1.0 }, new[] { 1.0, 1 })), 9);
        var g = Script.Tf(new[] { 2.0 }, new[] { 1.0, 0.8, 1 });
        foreach (var drop in new[] { -3.0, -6 })
        {
            double wb = Bandwidth(g, drop);
            Assert.Equal(2 * Math.Pow(10, drop / 20), Freqresp(g, new[] { wb })[0].Magnitude, 9);
        }
        Assert.True(double.IsNaN(Bandwidth(Script.Tf(new[] { 1.0 }, new[] { 1.0, 0 }))));            // Integrator
        Assert.True(double.IsPositiveInfinity(Bandwidth(Script.Tf(new[] { 1.0, 1.2 }, new[] { 1.0, 1 })))); // fällt nur um 1,6 dB
        Assert.Throws<ArgumentException>(() => Bandwidth(g, 3));
    }

    [Fact]
    public void TotzeitSuchtBisZurBodeGrenzeOderMaxFrequency()
    {
        // 2/(s+1)·e^(−0,5s): Phasendurchgänge bei −atan(ω) − 0,5ω = −180° − k·360°, ohne Ende. Bode-Raster bis 100 rad/s.
        var g = Script.Tf(new[] { 2.0 }, new[] { 1.0, 1 });
        g.InputDelay = 0.5;
        var a = Allmargin(g);
        Assert.Equal(8, a.GMFrequency.Length);
        Assert.Equal(3.6731936287076268, a.GMFrequency[0], 6);   // Werte aus MATLAB R2025b
        Assert.Equal(1.9034410572682772, a.GainMargin[0], 6);
        Assert.Equal(91.128127231883468, a.GMFrequency[^1], 5);
        Assert.Equal(120 - 0.5 * Math.Sqrt(3) * 180 / Math.PI, a.PhaseMargin[0], 6);  // |G| = 1 bei ω = √3 (MATLAB: 70.3826)
        foreach (var (w, gm) in a.GMFrequency.Zip(a.GainMargin))
        {
            Assert.Equal(Math.PI, Math.Abs(Freqresp(g, new[] { w })[0].Phase), 8);
            Assert.Equal(Math.Sqrt(1 + w * w) / 2, gm, 8);
        }
        var b = Allmargin(g, maxFrequency: 110);  // wie MATLAB: 9 Durchtritte bis 103,67 rad/s
        Assert.Equal(9, b.GMFrequency.Length);
        Assert.Equal(103.67255756846318, b.GMFrequency[^1], 103.68 * 1e-3);  // MATLAB auf 2e-4 genau, exakt: atan(ω) + ω/2 = 17π
        Assert.Equal(17 * Math.PI, Math.Atan(b.GMFrequency[^1]) + b.GMFrequency[^1] / 2, 9);
        Assert.Equal(80, Allmargin(g, 1000).GMFrequency.Length);
        Assert.Equal(a.PhaseMargin, b.PhaseMargin);
        Assert.Throws<ArgumentException>(() => Allmargin(g, -1));
        Assert.Throws<ArgumentException>(() => Allmargin(g, 1e9));
        Assert.Equal(1.9034410572682772, Margin(g).Gm, 6);
    }

    [Fact]
    public void BandbreiteMitTotzeitUndZeitdiskret()
    {
        var g = Script.Tf(new[] { 1.0 }, new[] { 1.0, 1 });
        g.InputDelay = 2; // Totzeit ändert den Betrag nicht
        Assert.Equal(Math.Sqrt(Math.Pow(10, 0.3) - 1), Bandwidth(g), 9);
        var d = C2d(Script.Tf(new[] { 1.0 }, new[] { 1.0, 1 }), 0.1);
        double wb = Bandwidth(d);
        Assert.Equal(Math.Pow(10, -3.0 / 20), Freqresp(d, new[] { wb })[0].Magnitude, 9);
    }

    [Fact]
    public void NicholsUndSigmaGebenDenFrequenzgang()
    {
        var g = Script.Tf(new[] { 1.0 }, new[] { 1.0, 2, 1, 0 });
        var n = Nichols(g);
        Assert.Equal(-90 - 2 * Math.Atan(n.W[0]) * 180 / Math.PI, n.PhaseDeg[0], 6);
        var s = Sigma(g);
        Assert.Equal(n.W.Length, s.W.Length);
        Assert.Throws<ArgumentException>(() => Nichols());
    }
}
