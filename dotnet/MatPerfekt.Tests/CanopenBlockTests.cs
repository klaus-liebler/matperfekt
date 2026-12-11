// Blöcke „CANopen PDO empfangen/senden“ und „CANopen SDO lesen“ (Simulation/CanopenBlocks.cs): Abbildung lesen,
// Bits packen, Rückschleife im Modell, SDO-Anfrage und -Antwort, Abbruch, Zeitüberschreitung.
using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

public class CanopenBlockTests
{
    // RPDO 3 und TPDO 3 der Factory Control Unit (examples/canopen/FactoryControlUnit.eds)
    private const string Pwm = "7028:01 UNSIGNED16 CONVEYOR_PWM\n7028:02 UNSIGNED16 COMPRESSOR_PWM";
    private const string Gemischt = "# Kommentar\n2000:01 INTEGER8 a\n2000:02 BOOLEAN b\n2000:03 REAL32 c\n";

    private static SimBlockInstance B(string id, string type, Dictionary<string, double>? p = null, Dictionary<string, string>? s = null) =>
        new() { Id = id, Type = type, P = p ?? new(), S = s ?? new() };
    private static SimLine L(string from, string to, int fromPort = 0, int toPort = 0) =>
        new() { From = new() { Block = from, Port = fromPort }, To = new() { Block = to, Port = toPort } };
    private static List<double> Y(Simulator sim, string id) => sim.Result.Recorded.Single(r => r.Id == id).Y;

    [Fact]
    public void AbbildungLesenUndBitsPacken()
    {
        var m = CanopenMap.Parse(Gemischt);
        Assert.Equal(3, m.Count);
        Assert.Equal((0x2000, 3, "REAL32", "c"), (m[2].Index, m[2].Sub, m[2].Type.Name, m[2].Name));
        Assert.Equal(3, CanopenMap.Count(Gemischt));
        Assert.Equal(1, CanopenMap.Count(""));
        var d = new byte[6];
        int pos = 0;
        m[0].Type.Encode(d, pos, -3); pos += 8;
        m[1].Type.Encode(d, pos, 1); pos += 1;
        m[2].Type.Encode(d, pos, 1.5);
        Assert.Equal(-3, m[0].Type.Decode(d, 0));
        Assert.Equal(1, m[1].Type.Decode(d, 8));
        Assert.Equal(1.5, m[2].Type.Decode(d, 9));
        var u8 = CanopenType.Parse("unsigned8");
        var b = new byte[1];
        u8.Encode(b, 0, 300);
        Assert.Equal(255, b[0]);
        Assert.Equal(0x3A0u, CanopenMap.DefaultCobId(true, 3, 0x20));
        Assert.Equal(0x420u, CanopenMap.DefaultCobId(false, 3, 0x20));
        Assert.Contains("6032:01", Assert.Throws<Exception>(() => CanopenMap.Parse("6032 UNSIGNED32")).Message);
        Assert.Contains("UNSIGNED", Assert.Throws<Exception>(() => CanopenMap.Parse("6032:01 UINT32")).Message);
        Assert.Contains("64", Assert.Throws<Exception>(() => CanopenMap.Parse("1:1 UNSIGNED64\n1:2 UNSIGNED8")).Message);
        Assert.Throws<Exception>(() => CanopenMap.DefaultCobId(true, 5, 1));
    }

    [Fact]
    public void PdoSendenUndEmpfangenImModell()
    {
        // Senden an RPDO 3 von Knoten 20h, Empfangen derselben Kennung (420h) über COB_ID
        var model = new SimModel
        {
            StopTime = 0.1, Step = 0.01,
            Blocks =
            [
                B("a", "Constant", new() { ["Wert"] = 1234 }), B("b", "Constant", new() { ["Wert"] = 70000 }),
                B("tx", "CanopenPdoSend", new() { ["Knoten"] = 0x20, ["PDO"] = 3, ["Periode"] = 0.02 }, new() { ["Abbildung"] = Pwm }),
                B("rx", "CanopenPdoReceive", new() { ["Knoten"] = 0x20, ["PDO"] = 3, ["COB_ID"] = 0x420, ["Anfangswert"] = -1, ["Zaehler_ausgeben"] = 1 }, new() { ["Abbildung"] = Pwm }),
                B("y0", "ToWorkspace"), B("y1", "ToWorkspace"), B("n", "ToWorkspace"),
            ],
            Lines = [L("a", "tx"), L("b", "tx", 0, 1), L("rx", "y0"), L("rx", "y1", 1), L("rx", "n", 2)],
        };
        var sim = new Simulator(model, Library.Resolver());
        sim.Run();
        Assert.Equal(1234, Y(sim, "y0")[^1]);
        Assert.Equal(65535, Y(sim, "y1")[^1]);   // auf UNSIGNED16 begrenzt
        Assert.Equal(-1, Y(sim, "y0")[0]);
        Assert.Equal(5, sim.Can.Log.Count(f => f.Id == 0x420));
        Assert.Equal([0xD2, 0x04, 0xFF, 0xFF], sim.Can.Log[0].Data);
        Assert.Equal(Y(sim, "n")[^1], sim.Can.Log.Count);
    }

    [Fact]
    public void PortsAusDerAbbildung()
    {
        var rx = Library.Resolver()("CanopenPdoReceive")!;
        var tx = Library.Resolver()("CanopenPdoSend")!;
        Resolved R(string map, double zaehler = 0) => new(new Dictionary<string, double> { ["Zaehler_ausgeben"] = zaehler }) { S = new() { ["Abbildung"] = map } };
        Assert.Equal(2, rx.Outputs(R(Pwm)));
        Assert.Equal(4, rx.Outputs(R(Gemischt, 1)));
        Assert.Equal(3, tx.Inputs(R(Gemischt)));
        Assert.Equal(1, tx.Inputs(R("")));
    }

    private static Simulator SdoModel(out SimModel model)
    {
        model = new SimModel
        {
            StopTime = 1, Step = 0.01,
            Blocks = [B("sdo", "CanopenSdoRead", new() { ["Knoten"] = 0x20, ["Periode"] = 0.1, ["Anfangswert"] = -1 }, new() { ["Objekt"] = "1018:02", ["Datentyp"] = "UNSIGNED32" }),
                B("w", "ToWorkspace"), B("e", "ToWorkspace")],
            Lines = [L("sdo", "w"), L("sdo", "e", 1)],
        };
        return new Simulator(model, Library.Resolver());
    }

    [Fact]
    public void SdoLesenMitAntwortAbbruchUndZeitueberschreitung()
    {
        var sim = SdoModel(out _);
        sim.Advance(); sim.Advance();
        var req = sim.Can.Log.Single();
        Assert.Equal(0x620u, req.Id);
        Assert.Equal([0x40, 0x18, 0x10, 0x02, 0, 0, 0, 0], req.Data);
        // Antwort des Knotens: beschleunigt, 4 Byte, 00464355h
        sim.Can.Receive(new CanBusFrame(0, 0x5A0, false, [0x43, 0x18, 0x10, 0x02, 0x55, 0x43, 0x46, 0x00]));
        sim.Advance(); sim.Advance();
        Assert.Equal(0x464355, Y(sim, "w")[^1]);
        Assert.Equal(0, Y(sim, "e")[^1]);
        // nächste Anfrage nach 0,1 s, Antwort: Abbruch „Objekt gibt es nicht“
        while (sim.Can.Log.Count < 2) sim.Advance();
        sim.Can.Receive(new CanBusFrame(0, 0x5A0, false, [0x80, 0x18, 0x10, 0x02, 0x00, 0x00, 0x02, 0x06]));
        sim.Advance(); sim.Advance();
        Assert.Equal(0x06020000, Y(sim, "e")[^1]);
        Assert.Equal(0x464355, Y(sim, "w")[^1]);   // Wert bleibt
        // keine Antwort bis zur nächsten Anfrage: Zeitüberschreitung
        while (sim.Can.Log.Count < 4) sim.Advance();
        sim.Advance();
        Assert.Equal(0x05040000, Y(sim, "e")[^1]);
    }

    [Fact]
    public void SdoLesenBrichtSegmentiertAb()
    {
        var sim = SdoModel(out _);
        sim.Advance(); sim.Advance();
        sim.Can.Receive(new CanBusFrame(0, 0x5A0, false, [0x41, 0x18, 0x10, 0x02, 20, 0, 0, 0]));
        sim.Advance(); sim.Advance();
        Assert.Equal(0x06070012, Y(sim, "e")[^1]);
        var abort = sim.Can.Log.Last();
        Assert.Equal((0x620u, (byte)0x80), (abort.Id, abort.Data[0]));
    }

    [Fact]
    public void SdoParameterPruefen()
    {
        SimModel M(string objekt, string typ, double periode = 0.1) => new()
        {
            StopTime = 0.05, Step = 0.01,
            Blocks = [B("sdo", "CanopenSdoRead", new() { ["Knoten"] = 5, ["Periode"] = periode }, new() { ["Objekt"] = objekt, ["Datentyp"] = typ }), B("w", "ToWorkspace")],
            Lines = [L("sdo", "w")],
        };
        Assert.Contains("1018:02", Assert.Throws<SimulationException>(() => new Simulator(M("1018", "UNSIGNED8"), Library.Resolver()).Run()).Message);
        Assert.Contains("4 Byte", Assert.Throws<SimulationException>(() => new Simulator(M("1018:01", "UNSIGNED64"), Library.Resolver()).Run()).Message);
        Assert.Contains("Periode", Assert.Throws<SimulationException>(() => new Simulator(M("1018:01", "UNSIGNED8", 0), Library.Resolver()).Run()).Message);
    }
}
