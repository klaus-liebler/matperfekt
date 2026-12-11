// Blöcke „CAN empfangen“ und „CAN senden“ (Simulation/CanBlocks.cs): Rückschleife im Modell, Periode, Zähler,
// Botschaften von außen (Adapter), Multiplexer, Ports aus dem DBC-Text.
using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

public class CanBlockTests
{
    private const string Dbc = """
        BU_: Motor Anzeige
        BO_ 256 Motor: 8 Motor
         SG_ Drehzahl : 0|16@1+ (0.25,0) [0|16383.75] "1/min" Anzeige
         SG_ Temp : 16|8@1- (1,-40) [-168|87] "°C" Anzeige
         SG_ Gang : 24|4@1+ (1,0) [0|15] "" Anzeige
        BO_ 2147484416 Seiten: 4 Motor
         SG_ Seite M : 0|8@1+ (1,0) [0|255] "" Anzeige
         SG_ Strom m1 : 8|16@1+ (0.01,0) [0|655.35] "A" Anzeige
         SG_ Spannung m2 : 8|16@1+ (0.01,0) [0|655.35] "V" Anzeige
        BA_ "GenMsgCycleTime" BO_ 256 20;
        """;

    private static SimBlockInstance B(string id, string type, Dictionary<string, double>? p = null, Dictionary<string, string>? s = null) =>
        new() { Id = id, Type = type, P = p ?? new(), S = s ?? new() };
    private static SimLine L(string from, string to, int fromPort = 0, int toPort = 0) =>
        new() { From = new() { Block = from, Port = fromPort }, To = new() { Block = to, Port = toPort } };
    private static Dictionary<string, string> Msg(string name) => new() { ["DBC"] = Dbc, ["Botschaft"] = name };

    /// <summary>Drehzahl als Rampe, Temperatur und Gang fest: gesendet und im selben Modell wieder empfangen</summary>
    private static Simulator Loop(double periode = -1, bool zaehler = false)
    {
        var send = new Dictionary<string, double>();
        if (periode >= 0) send["Periode"] = periode;
        var model = new SimModel
        {
            StopTime = 1, Step = 0.01, Solver = "rk4",
            Blocks =
            [
                B("n", "Ramp", new() { ["Steigung"] = 1000, ["Startzeit"] = 0, ["Anfangswert"] = 0 }),
                B("temp", "Constant", new() { ["Wert"] = 25 }),
                B("gang", "Constant", new() { ["Wert"] = 3 }),
                B("tx", "CanSend", send, Msg("Motor")),
                B("rx", "CanReceive", new() { ["Zaehler_ausgeben"] = zaehler ? 1 : 0 }, Msg("motor")),
                B("y0", "ToWorkspace"), B("y1", "ToWorkspace"), B("y2", "ToWorkspace"), B("y3", "ToWorkspace"),
            ],
            Lines = [L("n", "tx"), L("temp", "tx", 0, 1), L("gang", "tx", 0, 2), L("rx", "y0"), L("rx", "y1", 1), L("rx", "y2", 2), .. (zaehler ? new[] { L("rx", "y3", 3) } : Array.Empty<SimLine>())],
        };
        if (!zaehler) model.Blocks = model.Blocks.Where(b => b.Id != "y3").ToArray();
        var sim = new Simulator(model, Library.Resolver());
        sim.Run();
        return sim;
    }

    private static List<double> Y(Simulator sim, string id) => sim.Result.Recorded.Single(r => r.Id == id).Y;

    [Fact]
    public void GesendetKommtImSelbenModellAn()
    {
        var sim = Loop(periode: 0.01);
        var n = Y(sim, "y0");
        Assert.Equal(101, n.Count);
        Assert.Equal(0, n[0]);
        // Empfangen kommt vor Senden (Quelle ohne Eingang): einen Schritt später, auf 0,25 1/min gerundet
        for (var k = 1; k < n.Count; k++) Assert.Equal(Math.Round((k - 1) * 10.0 / 0.25) * 0.25, n[k], 9);
        Assert.Equal(25, Y(sim, "y1")[^1]);
        Assert.Equal(3, Y(sim, "y2")[^1]);
        // Jeder Hauptschritt sendet einmal (nach dem Rechnen des Schritts, also nicht mehr bei der Stoppzeit);
        // der Mitschnitt hat Zeit, Kennung und Daten
        Assert.Equal(100, sim.Can.Log.Count);
        var last = sim.Can.Log[^1];
        Assert.Equal(0.99, last.T, 9);
        Assert.Equal(0x100u, last.Id);
        Assert.False(last.Extended);
        Assert.Equal("780F4103", Convert.ToHexString(last.Data[..4])); // 990 1/min = 3960 · 0,25, 25 °C, Gang 3
    }

    [Fact]
    public void PeriodeUndZykluszeitAusDerDbc()
    {
        Assert.Equal(10, Loop(periode: 0.1).Can.Log.Count);   // 0; 0,1; … 0,9 s
        Assert.Equal(50, Loop().Can.Log.Count);              // Periode 0: GenMsgCycleTime 20 ms aus der DBC
        var t = Loop(periode: 0.25).Can.Log.Select(f => f.T).ToArray();
        Assert.Equal([0, 0.25, 0.5, 0.75], t.Select(x => Math.Round(x, 9)));
    }

    [Fact]
    public void ZaehlerZaehltEmpfangeneBotschaften()
    {
        var c = Y(Loop(periode: 0.1, zaehler: true), "y3");
        Assert.Equal(0, c[0]);
        Assert.Equal(1, c[1]);
        Assert.Equal(10, c[^1]);
    }

    [Fact]
    public void BotschaftVonAussenUndAnfangswert()
    {
        var model = new SimModel
        {
            StopTime = 0.1, Step = 0.01,
            Blocks = [B("rx", "CanReceive", new() { ["Anfangswert"] = -1 }, Msg("Motor")), B("a", "ToWorkspace"), B("b", "ToWorkspace"), B("c", "ToWorkspace")],
            Lines = [L("rx", "a"), L("rx", "b", 1), L("rx", "c", 2)],
        };
        var leer = new Simulator(model, Library.Resolver());
        leer.Run();
        Assert.All(Y(leer, "a"), v => Assert.Equal(-1, v));
        var sim = new Simulator(model, Library.Resolver());
        // So bringt der Adapter (web/src/hw/can.ts) eine Botschaft herein
        foreach (var f in CanBus.Unpack(CanBus.Pack([new CanBusFrame(0, 0x100, false, Convert.FromHexString("A00F410300000000"))]))) sim.Can.Receive(f);
        sim.Run();
        Assert.Equal(1000, Y(sim, "a")[0]);
        Assert.Equal(25, Y(sim, "b")[0]);
        Assert.Equal(3, Y(sim, "c")[0]);
    }

    [Fact]
    public void MultiplexerSchreibtNurSeineSeite()
    {
        var model = new SimModel
        {
            StopTime = 0.04, Step = 0.01,
            Blocks =
            [
                B("seite", "Constant", new() { ["Wert"] = 2 }), B("i", "Constant", new() { ["Wert"] = 1.5 }), B("u", "Constant", new() { ["Wert"] = 12 }),
                B("tx", "CanSend", new() { ["Periode"] = 0 }, Msg("Seiten")),
                B("rx", "CanReceive", null, Msg("Seiten")), B("a", "ToWorkspace"), B("b", "ToWorkspace"), B("c", "ToWorkspace"),
            ],
            Lines = [L("seite", "tx"), L("i", "tx", 0, 1), L("u", "tx", 0, 2), L("rx", "a"), L("rx", "b", 1), L("rx", "c", 2)],
        };
        var sim = new Simulator(model, Library.Resolver());
        sim.Run();
        var f = sim.Can.Log[0];
        Assert.True(f.Extended);
        Assert.Equal(0x300u, f.Id);
        Assert.Equal("02B004", Convert.ToHexString(f.Data[..3])); // Seite 2, Spannung 1200 · 0,01 V
        Assert.Equal(2, Y(sim, "a")[^1]);
        Assert.Equal(0, Y(sim, "b")[^1]);   // Strom gehört zu Seite 1: behält den Anfangswert
        Assert.Equal(12, Y(sim, "c")[^1], 9);
    }

    [Fact]
    public void PortsAusDemDbcText()
    {
        var rx = Library.Resolver()("CanReceive")!;
        var tx = Library.Resolver()("CanSend")!;
        Resolved R(string name, string dbc = Dbc, double zaehler = 0) => new(new Dictionary<string, double> { ["Zaehler_ausgeben"] = zaehler }) { S = new() { ["DBC"] = dbc, ["Botschaft"] = name } };
        Assert.Equal(3, rx.Outputs(R("Motor")));
        Assert.Equal(4, rx.Outputs(R("Motor", zaehler: 1)));
        Assert.Equal(3, tx.Inputs(R("")));          // leer: die erste Botschaft
        Assert.Equal(3, tx.Inputs(R("SEITEN")));    // Groß und klein egal
        Assert.Equal(1, tx.Inputs(R("Gibtsnicht")));
        Assert.Equal(1, tx.Inputs(R("", "kaputt")));
        var e = Assert.Throws<SimulationException>(() => new Simulator(new SimModel
        {
            StopTime = 0.1, Step = 0.01,
            Blocks = [B("rx", "CanReceive", null, Msg("Gibtsnicht")), B("a", "ToWorkspace")],
            Lines = [L("rx", "a")],
        }, Library.Resolver()).Run());
        Assert.Contains("Gibtsnicht", e.Message);
        Assert.Contains("Motor", e.Message);
    }

    [Fact]
    public void PackenUndEntpacken()
    {
        var frames = new[] { new CanBusFrame(0.5, 0x1234567, true, [1, 2, 3]), new CanBusFrame(1, 0x7FF, false, []) };
        var back = CanBus.Unpack(CanBus.Pack(frames));
        Assert.Equal(2, back.Count);
        Assert.Equal((0.5, 0x1234567u, true), (back[0].T, back[0].Id, back[0].Extended));
        Assert.Equal([1, 2, 3], back[0].Data);
        Assert.Empty(back[1].Data);
        Assert.Empty(CanBus.Unpack([0, 1, 0, 8, 1, 2]));    // abgeschnitten: verworfen
        // Kanalnummer im Merker über dem 29-Bit-Bit
        var k = CanBus.Unpack(CanBus.Pack([new CanBusFrame(0, 0x10, true, [], 3), new CanBusFrame(0, 0x10, false, [], 2)]));
        Assert.Equal((true, 3), (k[0].Extended, k[0].Channel));
        Assert.Equal((false, 2), (k[1].Extended, k[1].Channel));
        Assert.Equal(7, CanBus.Pack([new CanBusFrame(0, 0x10, true, [], 3)])[2]);
    }

    [Fact]
    public void KanaeleSindGetrennt()
    {
        // Gesendet auf can1, Empfänger auf can1 und auf dem ersten Kanal: nur can1 hört es
        Dictionary<string, string> M(string kanal) => new(Msg("Motor")) { ["Kanal"] = kanal };
        var model = new SimModel
        {
            StopTime = 0.05, Step = 0.01,
            Blocks =
            [
                B("n", "Constant", new() { ["Wert"] = 1000 }), B("t", "Constant", new() { ["Wert"] = 25 }), B("g", "Constant", new() { ["Wert"] = 3 }),
                B("tx", "CanSend", new() { ["Periode"] = 0 }, M("can1")),
                B("rx1", "CanReceive", new() { ["Anfangswert"] = -1 }, M(" can1 ")), B("rx0", "CanReceive", new() { ["Anfangswert"] = -1 }, M("")),
                B("a", "ToWorkspace"), B("b", "ToWorkspace"),
            ],
            Lines = [L("n", "tx"), L("t", "tx", 0, 1), L("g", "tx", 0, 2), L("rx1", "a"), L("rx0", "b")],
        };
        var sim = new Simulator(model, Library.Resolver());
        sim.Run();
        Assert.Equal(1000, Y(sim, "a")[^1]);
        Assert.Equal(-1, Y(sim, "b")[^1]);
        Assert.Equal(["", "can1"], sim.Can.Channels);
        Assert.All(sim.Can.Log, f => Assert.Equal(1, f.Channel));

        // Vorgegebene Tabelle wie im Echtzeitlauf (SimCanChannels): Botschaft von außen auf Kanal 0 erreicht nur rx0
        var rt = new Simulator(model, Library.Resolver());
        rt.Can.Channels.AddRange(["can1"]);
        rt.Can.Receive(new CanBusFrame(0, 0x100, false, Convert.FromHexString("401F410300000000"), 0));
        rt.Run();
        Assert.Equal(2000, Y(rt, "b")[0]);
        Assert.Equal(1000, Y(rt, "a")[^1]);
    }
}
