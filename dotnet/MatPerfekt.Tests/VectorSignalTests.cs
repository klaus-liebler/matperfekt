using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>Vektorsignale im Simulationskern: Mux, Demux, elementweise Blöcke, Breiten in Rückführungen und Fehler.</summary>
public class VectorSignalTests
{
    private static SimBlockInstance B(string id, string type, params (string Name, double Value)[] p) =>
        new() { Id = id, Type = type, P = p.ToDictionary(x => x.Name, x => x.Value) };
    private static SimLine L(string from, string to, int toPort = 0, int fromPort = 0) =>
        new() { From = new() { Block = from, Port = fromPort }, To = new() { Block = to, Port = toPort } };
    private static SimModel M(SimBlockInstance[] blocks, SimLine[] lines, double stop = 2, double step = 0.01) =>
        new() { StopTime = stop, Step = step, Solver = "rk4", Blocks = blocks, Lines = lines };
    private static Simulator Sim(SimModel m, int? probe = null) => new(m, Library.Resolver(), probe);
    private static List<double>[] Scope(SimResult r, string id) => r.Scopes.Single(s => s.Id == id).Channels;

    private static readonly (string, double)[] Step1 = [("Zeit", 0), ("Anfangswert", 0), ("Endwert", 1)];
    private static readonly (string, double)[] Step3 = [("Zeit", 0.5), ("Anfangswert", 0), ("Endwert", 3)];

    [Fact]
    public void MuxGibtJedemElementEinenScopeKanal()
    {
        var r = Sim(M([B("a", "Step", Step1), B("b", "Step", Step3), B("m", "Mux", ("Eingaenge", 2)), B("k", "Gain", ("K", 2)), B("s", "Scope", ("Eingaenge", 1))],
            [L("a", "m"), L("b", "m", 1), L("m", "k"), L("k", "s")])).Run();
        var ch = Scope(r, "s");
        Assert.Equal(2, ch.Length);
        Assert.Equal(2, ch[0].Last());
        Assert.Equal(6, ch[1].Last());
        Assert.Equal(0, ch[1][10]);
    }

    [Fact]
    public void ElementweiseZustaendeRechnenWieGetrennteBloecke()
    {
        // PT1 mit Vektor wie zwei einzelne PT1, auch über Demux wieder getrennt
        var pt1 = new[] { ("K", 1.0), ("T", 0.3) };
        var vec = Sim(M([B("a", "Step", Step1), B("b", "Step", Step3), B("m", "Mux", ("Eingaenge", 2)), B("p", "PT1", pt1), B("d", "Demux", ("Ausgaenge", 2)),
            B("s", "Scope", ("Eingaenge", 2))], [L("a", "m"), L("b", "m", 1), L("m", "p"), L("p", "d"), L("d", "s"), L("d", "s", 1, 1)])).Run();
        var one = Sim(M([B("a", "Step", Step1), B("b", "Step", Step3), B("p1", "PT1", pt1), B("p2", "PT1", pt1), B("s", "Scope", ("Eingaenge", 2))],
            [L("a", "p1"), L("b", "p2"), L("p1", "s"), L("p2", "s", 1)])).Run();
        var v = Scope(vec, "s");
        var o = Scope(one, "s");
        Assert.Equal(o[0], v[0]);
        Assert.Equal(o[1], v[1]);
    }

    [Fact]
    public void RueckfuehrungMitVektorFindetDieBreite()
    {
        // e = w − y, y = ∫e: der Integrator kennt seine Breite erst über die Schleife
        var r = Sim(M([B("a", "Step", Step1), B("b", "Step", Step3), B("m", "Mux", ("Eingaenge", 2)), B("e", "Sum", ("Vorzeichen2", -1)),
            B("i", "Integrator", ("Startwert", 0)), B("s", "Scope", ("Eingaenge", 1))],
            [L("a", "m"), L("b", "m", 1), L("m", "e"), L("i", "e", 1), L("e", "i"), L("i", "s")]), probe: 0).Run();
        var ch = Scope(r, "s");
        Assert.Equal(2, ch.Length);
        Assert.Equal(1 - Math.Exp(-2), ch[0].Last(), 6);
        Assert.Equal(3 * (1 - Math.Exp(-1.5)), ch[1].Last(), 2); // Sprung mitten im Schritt: RK4 nur auf O(h) genau
        Assert.Equal(2, r.Probe!["i"].Length); // Probe: alle Elemente
    }

    [Fact]
    public void SkalarGiltFuerAlleElemente()
    {
        var r = Sim(M([B("a", "Step", Step1), B("b", "Step", Step3), B("m", "Mux", ("Eingaenge", 2)), B("c", "Constant", ("Wert", 10)), B("e", "Sum", ("Vorzeichen2", 1)),
            B("s", "Scope", ("Eingaenge", 1))], [L("a", "m"), L("b", "m", 1), L("m", "e"), L("c", "e", 1), L("e", "s")])).Run();
        var ch = Scope(r, "s");
        Assert.Equal([11.0, 13.0], ch.Select(c => c.Last()));
    }

    [Fact]
    public void DemuxTeiltGleichmaessigAuf()
    {
        var blocks = new List<SimBlockInstance> { B("m", "Mux", ("Eingaenge", 4)), B("d", "Demux", ("Ausgaenge", 2)), B("s", "Scope", ("Eingaenge", 2)) };
        var lines = new List<SimLine> { L("m", "d"), L("d", "s"), L("d", "s", 1, 1) };
        for (var i = 0; i < 4; i++) { blocks.Add(B("c" + i, "Constant", ("Wert", i + 1))); lines.Add(L("c" + i, "m", i)); }
        var sim = Sim(M([.. blocks], [.. lines], 0.1));
        Assert.Equal([2, 2], sim.Nodes.Single(n => n.Id == "d").OutW);
        Assert.Equal([1.0, 2, 3, 4], Scope(sim.Run(), "s").Select(c => c.Last()));

        blocks[1] = B("d", "Demux", ("Ausgaenge", 3));
        var e = Assert.Throws<SimulationException>(() => Sim(M([.. blocks], [.. lines], 0.1)));
        Assert.Equal("d", e.BlockId);
        Assert.Contains("Breite 4", e.Message);
    }

    [Fact]
    public void FehlerBeiVerschiedenenBreitenUndSkalarenSenken()
    {
        var blocks = new[] { B("a", "Step", Step1), B("m2", "Mux", ("Eingaenge", 2)), B("m3", "Mux", ("Eingaenge", 3)), B("e", "Sum", ("Vorzeichen2", 1)) };
        var e = Assert.Throws<SimulationException>(() => Sim(M(blocks, [L("a", "m2"), L("a", "m3"), L("m2", "e"), L("m3", "e", 1)])));
        Assert.Equal("e", e.BlockId);
        Assert.Contains("(2 und 3)", e.Message);

        var d = Assert.Throws<SimulationException>(() => Sim(M([B("a", "Step", Step1), B("m", "Mux", ("Eingaenge", 2)), B("w", "ToWorkspace")], [L("a", "m"), L("m", "w")])));
        Assert.Equal("w", d.BlockId);
        Assert.Contains("Demux", d.Message);
    }

    [Fact]
    public void MuxInDerSchleifeWirdGemeldet()
    {
        // Ausgang des Mux wieder auf seinen Eingang (über einen Integrator): die Breite wächst ohne Ende
        var e = Assert.Throws<SimulationException>(() => Sim(M([B("a", "Step", Step1), B("m", "Mux", ("Eingaenge", 2)), B("i", "Integrator", ("Startwert", 0))],
            [L("a", "m"), L("m", "i"), L("i", "m", 1)])));
        Assert.Contains("Rückführung", e.Message);
    }

    [Fact]
    public void TuneTrifftAlleElemente()
    {
        var sim = Sim(M([B("a", "Step", Step1), B("b", "Step", Step3), B("m", "Mux", ("Eingaenge", 2)), B("k", "Gain", ("K", 2)), B("s", "Scope", ("Eingaenge", 1))],
            [L("a", "m"), L("b", "m", 1), L("m", "k"), L("k", "s")]));
        for (var i = 0; i < 100; i++) sim.Advance();
        sim.Tune(M([B("k", "Gain", ("K", 5))], []));
        sim.Run();
        Assert.Equal([5.0, 15.0], Scope(sim.Result, "s").Select(c => c.Last()));
    }
}
