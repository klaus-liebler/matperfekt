using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>Blöcke Trigger Start und Trigger Stop: Schmitt-Trigger, Flanken, Nachlauf, Ende des Laufs</summary>
public class TriggerTests
{
    private static SimBlockInstance B(string id, string type, params (string Name, double Value)[] p) =>
        new() { Id = id, Type = type, P = p.ToDictionary(x => x.Name, x => x.Value) };
    private static SimLine L(string from, string to) => new() { From = new() { Block = from }, To = new() { Block = to } };
    private static (string, double)[] T(double edge, double thr, double hyst, string time, double v) => [("Flanke", edge), ("Schwelle", thr), ("Hysterese", hyst), (time, v)];

    /// <summary>Sinus mit Amplitude 1 und 1 Hz: kreuzt 0,5 steigend bei 1/12 s, fallend bei 5/12 s</summary>
    private static SimResult Run(double stop, params SimBlockInstance[] triggers) => new Simulator(new SimModel
    {
        StopTime = stop, Step = 0.001, Solver = "rk4",
        Blocks = [B("s", "Sine", ("Amplitude", 1), ("Frequenz_Hz", 1), ("Phase_rad", 0), ("Offset", 0)), .. triggers],
        Lines = [.. triggers.Select(t => L("s", t.Id))],
    }, Library.Resolver()).Run();

    /// <summary>Ausgelöst wird im ersten Hauptschritt nach der Flanke</summary>
    private static void Near(double edge, double at) => Assert.InRange(at - edge, 0, 0.001 + 1e-9);
    private static double First(SimResult r, string id) { var y = r.Recorded.Single(x => x.Id == id).Y; return r.T[y.IndexOf(1)]; }

    [Fact]
    public void FlankenMitSchwelleUndHysterese()
    {
        var r = Run(2, B("a", "TriggerStart", T(0, 0.5, 0, "Vorlauf", 0)), B("b", "TriggerStart", T(1, 0.5, 0, "Vorlauf", 0)),
            B("c", "TriggerStart", T(2, 0.5, 0, "Vorlauf", 0)), B("d", "TriggerStart", T(0, 0.5, 0.4, "Vorlauf", 0)));
        Near(1.0 / 12, First(r, "a"));
        Near(5.0 / 12, First(r, "b"));
        Near(1.0 / 12, First(r, "c"));
        Near(Math.Asin(0.7) / (2 * Math.PI), First(r, "d")); // erst über 0,5 + 0,2
        Assert.Equal(2001, r.T.Count);
        Assert.True(r.Recorded.Single(x => x.Id == "a").Y.Skip(100).All(v => v == 1)); // bleibt ausgelöst
    }

    [Fact]
    public void KeineFlankeAmAnfang()
    {
        // Startet über der Schwelle: steigend kommt erst in der nächsten Periode
        var r = new Simulator(new SimModel
        {
            StopTime = 2, Step = 0.001, Solver = "rk4",
            Blocks = [B("s", "Sine", ("Amplitude", 1), ("Frequenz_Hz", 1), ("Phase_rad", Math.PI / 2), ("Offset", 0)), B("a", "TriggerStart", T(0, 0.5, 0, "Vorlauf", 0))],
            Lines = [L("s", "a")],
        }, Library.Resolver()).Run();
        Near(1 - 1.0 / 6, First(r, "a"));
    }

    [Fact]
    public void TriggerStopBeendetDenLaufNachDemNachlauf()
    {
        var r = Run(10, B("e", "TriggerStop", T(1, 0.5, 0, "Nachlauf", 0.25)));
        Assert.Equal(5.0 / 12 + 0.25, r.T[^1], 2);
        Assert.Equal(1, r.Recorded.Single(x => x.Id == "e").Y[^1]);
    }

    [Fact]
    public void StoppzeitInfMitTriggerStop()
    {
        var r = Run(double.PositiveInfinity, B("e", "TriggerStop", T(0, 0.5, 0, "Nachlauf", 1)));
        Assert.Equal(1 + 1.0 / 12, r.T[^1], 2);
        // ohne Flanke: klare Meldung statt endlos
        var e = Assert.Throws<SimulationException>(() => Run(double.PositiveInfinity, B("e", "TriggerStop", T(0, 5, 0, "Nachlauf", 0))));
        Assert.Contains("nicht ausgelöst", e.Message);
    }
}
