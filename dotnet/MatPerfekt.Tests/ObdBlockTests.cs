// Block „OBD-PID lesen“ (Simulation/ObdBlocks.cs): Anfrage, Umrechnung, Ablehnung, Zeitüberschreitung, mehrere Blöcke
using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

public class ObdBlockTests
{
    private static SimBlockInstance Pid(string id, string pid, string ecu = "7E8", double periode = 0.1) =>
        new() { Id = id, Type = "ObdPidRead", P = new() { ["Periode"] = periode, ["Anfangswert"] = -1 }, S = new() { ["PID"] = pid, ["Steuergeraet"] = ecu } };
    private static SimBlockInstance W(string id) => new() { Id = id, Type = "ToWorkspace", P = new(), S = new() };
    private static SimLine L(string from, string to, int port = 0) => new() { From = new() { Block = from, Port = port }, To = new() { Block = to, Port = 0 } };
    private static double Y(Simulator sim, string id) => sim.Result.Recorded.Single(r => r.Id == id).Y[^1];
    private static Simulator Run(params SimBlockInstance[] pids) => new(new SimModel
    {
        StopTime = 10, Step = 0.01,
        Blocks = [.. pids, .. pids.SelectMany(p => new[] { W(p.Id + "w"), W(p.Id + "e") })],
        Lines = [.. pids.SelectMany(p => new[] { L(p.Id, p.Id + "w"), L(p.Id, p.Id + "e", 1) })],
    }, Library.Resolver());
    private static void Steps(Simulator sim, int n) { for (var i = 0; i < n; i++) sim.Advance(); }
    private static void Answer(Simulator sim, params byte[] d) { sim.Can.Receive(new CanBusFrame(0, 0x7E8, false, d)); Steps(sim, 2); }

    [Fact]
    public void AnfrageAntwortAblehnungUndZeitueberschreitung()
    {
        var sim = Run(Pid("n", "0C"));
        Steps(sim, 2);
        var q = sim.Can.Log.Single();
        Assert.Equal((0x7E0u, false), (q.Id, q.Extended));
        Assert.Equal([2, 1, 0x0C, 0x55, 0x55, 0x55, 0x55, 0x55], q.Data);
        Assert.Equal(-1, Y(sim, "nw"));
        Answer(sim, 3, 0x41, 0x05, 100, 0, 0, 0, 0);   // anderer Messwert: zählt nicht
        Assert.Equal(-1, Y(sim, "nw"));
        Answer(sim, 4, 0x41, 0x0C, 0x1A, 0xF8, 0, 0, 0);
        Assert.Equal((1726, 0), (Y(sim, "nw"), Y(sim, "ne")));
        while (sim.Can.Log.Count < 2) sim.Advance();
        Answer(sim, 3, 0x7F, 0x01, 0x78, 0, 0, 0, 0);   // Antwort folgt: wartet länger als 1 s
        Steps(sim, 150);
        Assert.Equal((2, 0), (sim.Can.Log.Count, Y(sim, "ne")));
        Answer(sim, 3, 0x7F, 0x01, 0x12, 0, 0, 0, 0);
        Assert.Equal((1726, 0x12), (Y(sim, "nw"), Y(sim, "ne")));
        Steps(sim, 105);   // keine Antwort: nach 1 s Fehler 1, dann die nächste Anfrage
        Assert.Equal((1726, 1), (Y(sim, "nw"), Y(sim, "ne")));
        Assert.Equal(4, sim.Can.Log.Count);
    }

    [Fact]
    public void MehrereBloeckeFragenNacheinander()
    {
        // Antwort braucht länger als die Periode: Der erste Block darf den zweiten nicht verdrängen
        var sim = Run(Pid("a", "0D", periode: 0.01), Pid("b", "05", periode: 0.01));
        Steps(sim, 2);
        for (var i = 0; i < 6; i++)
        {
            Assert.Equal(i + 1, sim.Can.Log.Count);
            var p = sim.Can.Log[^1].Data[2];
            Assert.Equal(i % 2 == 0 ? 0x0D : 0x05, p);
            Steps(sim, 3);
            Answer(sim, 3, 0x41, p, (byte)(100 + i), 0, 0, 0, 0);
        }
        Assert.Equal((104, 65), (Y(sim, "aw"), Y(sim, "bw")));
    }

    [Fact]
    public void Kennung29BitUndParameter()
    {
        var sim = Run(Pid("n", "0Ch", "18DAF110"));
        Steps(sim, 2);
        Assert.Equal((0x18DA10F1u, true), (sim.Can.Log[0].Id, sim.Can.Log[0].Extended));
        sim.Can.Receive(new CanBusFrame(0, 0x18DAF110, true, [4, 0x41, 0x0C, 0x1A, 0xF8]));
        Steps(sim, 2);
        Assert.Equal(1726, Y(sim, "nw"));
        string Err(SimBlockInstance b) => Assert.Throws<SimulationException>(() => Steps(Run(b), 1)).Message;
        Assert.Contains("0C Motordrehzahl", Err(Pid("n", "FF")));
        Assert.Contains("7E8", Err(Pid("n", "0C", "7E0")));
        Assert.Contains("Periode", Err(Pid("n", "0C", periode: 0)));
    }

    [Fact]
    public void TabelleWieImModusObd()
    {
        Assert.Equal(35, ObdPid.All.Count);
        Assert.Equal(-40, ObdPid.Parse("05").Decode([0]));
        Assert.Equal("1/min", ObdPid.Parse("0C").Unit);
    }
}
