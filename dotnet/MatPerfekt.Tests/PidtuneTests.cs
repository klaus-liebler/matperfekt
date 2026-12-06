using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>Pidtune gegen die Beispiele der MATLAB-Doku zu pidtune (Strecke 1/(s+1)³) und eigene Prüfungen.</summary>
[Collection("Host")]
public class PidtuneTests
{
    private static readonly Tf G3 = Script.Tf(new[] { 1.0 }, new[] { 1.0, 3, 3, 1 });
    private readonly Xunit.Abstractions.ITestOutputHelper o;
    public PidtuneTests(Xunit.Abstractions.ITestOutputHelper o) { this.o = o; Host.Call = (op, json) => "null"; }

    private static void Near(double expected, double actual, double rel) =>
        Assert.True(Math.Abs(expected - actual) <= rel * Math.Abs(expected), $"erwartet {expected}, erhalten {actual}");

    [Fact]
    public void AlleTypenAutomatisch()
    {
        foreach (var t in new[] { "P", "I", "PI", "PD", "PID", "PIDF" })
        {
            var r = Pidtune(G3, t);
            o.WriteLine(r.ToString());
            Assert.True(r.Stable, t);
            // Mit I-Anteil genau 60°; P, PD und I erreichen an der Bandbreitengrenze auch mehr
            if (t is "PI" or "PID" or "PIDF") Near(60, r.PhaseMargin, 0.005); else Assert.True(r.PhaseMargin >= 59.7, $"{t}: {r.PhaseMargin}");
            Assert.True(r.Kp >= 0 && r.Ki >= 0 && r.Kd >= 0, t);
        }
    }

    [Fact]
    public void AutomatischBegrenztAufBandbreite()
    {
        // PT1 und PT2: Ki wüchse mit wc ohne Grenze; automatisch höchstens 1,1·Bandbreite (ohne D) bzw. 2·Bandbreite (mit D)
        var pt1 = Script.Tf(new[] { 1.0 }, new[] { 2.0, 1 });   // Bandbreite 0,5 rad/s
        Assert.InRange(Pidtune(pt1, "PI").CrossoverFrequency, 0.5, 0.56);
        Assert.InRange(Pidtune(pt1, "PIDF").CrossoverFrequency, 0.9, 1.01);
        var integrierend = Script.Tf(new[] { 1.0 }, new[] { 1.0, 1, 0 });   // ohne Integrator: Bandbreite 1 rad/s
        var r = Pidtune(integrierend, "PI");
        Assert.True(r.Stable); Assert.InRange(r.CrossoverFrequency, 0.05, 1.1); Near(60, r.PhaseMargin, 0.005);
    }

    [Fact]
    public void PiAutomatisch()
    {
        // MATLAB: Kp = 1.14, Ki = 0.454, wc = 0.5205, PM = 60. Ki ist dort fast am Maximum (0.45408 statt 0.45417 bei
        // wc = 0.5255, wo Pidtune landet); Kp ändert sich in der Gegend schneller, darum 2 %.
        var r = Pidtune(G3, "PI");
        Near(1.14, r.Kp, 0.02); Near(0.454, r.Ki, 0.002); Near(0.5205, r.CrossoverFrequency, 0.015); Near(60, r.PhaseMargin, 0.005);
        Assert.True(r.Stable);
    }

    [Fact]
    public void PiMitWc1()
    {
        // MATLAB: Kp = 2.83, Ki = 0.0495, PM = 43.9973 (60° sind mit PI bei wc = 1 nicht erreichbar)
        var r = Pidtune(G3, "PI", 1.0);
        Near(2.83, r.Kp, 0.01); Near(0.0495, r.Ki, 0.02); Near(1, r.CrossoverFrequency, 1e-3); Near(43.9973, r.PhaseMargin, 0.01);
    }

    [Fact]
    public void PidfMitWc1()
    {
        // MATLAB: Kp = 2.72, Ki = 0.985, Kd = 1.72, Tf = 0.00875. Pidtune legt Ti = 4·Td und Tf = Td/10 fest (Tf größer, weniger
        // Rauschen im D-Anteil); Kp, Ki, Kd liegen trotzdem innerhalb von 5 %.
        var r = Pidtune(G3, "PIDF", 1.0);
        Near(2.72, r.Kp, 0.05); Near(0.985, r.Ki, 0.05); Near(1.72, r.Kd, 0.05); Near(60, r.PhaseMargin, 1e-3);
        Near(10, r.Td / r.Tf, 1e-6); Near(1 / r.Tf, r.N, 1e-12);
    }

    [Fact]
    public void VorgabeWirdEingehalten()
    {
        foreach (var t in new[] { "PI", "PID", "PIDF" })
        {
            var r = Pidtune(G3, t, 0.8, 50);
            Near(0.8, r.CrossoverFrequency, 1e-3); Near(50, r.PhaseMargin, 1e-3);
            Assert.True(r.Stable);
        }
        var pd = Pidtune(Script.Tf(new[] { 1.0 }, new[] { 1.0, 1, 0 }), "PD", 2);
        Near(2, pd.CrossoverFrequency, 1e-3); Near(60, pd.PhaseMargin, 1e-3);
    }

    [Fact]
    public void TotzeitStrecke()
    {
        var g = Script.Tf(new[] { 2.0 }, new[] { 5.0, 1 }); g.InputDelay = 1;
        var r = Pidtune(g, "PI");
        Assert.True(r.Stable); Near(60, r.PhaseMargin, 0.005);
        var c = r.C * g; c.InputDelay = 1;
        Near(60, Margin(c).Pm, 0.005);
    }

    [Fact]
    public void PidOfErkenntDieParallelform()
    {
        foreach (var t in new[] { "PI", "PID", "PIDF", "PD", "P" })
        {
            var r = Pidtune(G3, t, 0.8);
            var back = PidOf(r.C * 3.0 / 3.0);   // Zähler und Nenner einmal durchgemischt
            Assert.NotNull(back);
            Near(r.Kp, back.Kp, 1e-9); if (r.Ki != 0) Near(r.Ki, back.Ki, 1e-9); if (r.Kd != 0) Near(r.Kd, back.Kd, 1e-9); if (r.Tf != 0) Near(r.Tf, back.Tf, 1e-9);
        }
        // Lead-Glied mit Pol und Nullstelle ist ein PDF; zwei Pole sind kein PID
        var lead = PidOf(Script.Tf(new[] { 2.0, 2 }, new[] { 1.0, 10 }));
        Assert.NotNull(lead); Near(0.2, lead.Kp, 1e-12); Near(0.1, lead.Tf, 1e-12); Near(0.18, lead.Kd, 1e-12);
        Assert.Null(PidOf(Script.Tf(new[] { 1.0 }, new[] { 1.0, 3, 2 })));
    }

    [Fact]
    public void Fehler()
    {
        Assert.Throws<ArgumentException>(() => Pidtune(G3, "PX"));
        Assert.Throws<ArgumentException>(() => Pidtune(-1 * G3, "PI"));
    }
}
