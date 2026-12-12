// CAN im Blockdiagramm (wie „CAN Receive“ + „CAN Unpack“ und „CAN Pack“ + „CAN Transmit“ der Vehicle Network Toolbox):
// Die Blöcke tragen die DBC als Text und den Namen einer Botschaft. Je Signal der Botschaft ein Ausgang (Empfangen)
// bzw. ein Eingang (Senden), in der Reihenfolge der SG_-Zeilen. Bits packen: Shared/DbcCore.cs.
//
// Der Bus des Laufs (CanBus) hält je Kennung die neueste Botschaft. Ohne Adapter kommt, was ein Senden-Block im selben
// Modell schickt, beim Empfangen an (Rückschleife): so lässt sich ein Steuergerätenetz ganz in der Simulation prüfen.
// In Echtzeit (web/src/engine/realtime.ts) bringt der Adapter (web/src/hw/can.ts) fremde Botschaften herein und
// sendet, was die Senden-Blöcke schicken.
using System.Text.RegularExpressions;
using MatPerfekt.Numerics;

namespace MatPerfekt.Simulation;

/// <summary>Eine Botschaft auf dem Bus des Laufs (Zeit in s); Channel: Nummer in CanBus.Channels (0: erster Kanal)</summary>
public readonly record struct CanBusFrame(double T, uint Id, bool Extended, byte[] Data, int Channel = 0);

/// <summary>
/// Die CAN-Busse eines Laufs: neueste Botschaft je Kanal und Kennung, Zähler, gesendete Botschaften. Kanäle heißen wie
/// im CAN-Hub (can0, virtuell0 …); der leere Name ist der erste Kanal des Hubs und hat immer die Nummer 0.
/// </summary>
public sealed class CanBus
{
    private readonly Dictionary<(int, ulong), (CanBusFrame Frame, int Count)> latest = new();
    /// <summary>Namen der Kanäle, die die Blöcke des Modells benutzen (Parameter Kanal), in der Reihenfolge der Nummern</summary>
    public List<string> Channels { get; } = [""];

    /// <summary>Nummer eines Kanals; ein neuer Name bekommt die nächste</summary>
    public int Channel(string name)
    {
        name = name.Trim();
        var i = Channels.IndexOf(name);
        if (i >= 0) return i;
        Channels.Add(name);
        return Channels.Count - 1;
    }
    private readonly Dictionary<(int, uint), Queue<object>> lines = new();
    /// <summary>Warteschlange der Blöcke, die dasselbe Gerät fragen (Kennung seiner Antwort): Nur der vorderste sendet</summary>
    internal Queue<object> Line(int channel, uint rx) =>
        lines.TryGetValue((channel, rx), out var q) ? q : lines[(channel, rx)] = new();
    private readonly List<CanBusFrame> outbox = new();
    /// <summary>Alle gesendeten Botschaften des Laufs (höchstens MaxLog, danach die ältesten verworfen)</summary>
    public List<CanBusFrame> Log { get; } = new();
    public const int MaxLog = 100_000;

    private static ulong Key(uint id, bool ext) => id | (ext ? 1UL << 32 : 0);

    /// <summary>Vom Adapter empfangen (oder zurückgeschleift)</summary>
    public void Receive(CanBusFrame f)
    {
        var k = (f.Channel, Key(f.Id, f.Extended));
        latest[k] = (f, latest.TryGetValue(k, out var old) ? old.Count + 1 : 1);
    }

    /// <summary>Neueste Botschaft mit dieser Kennung auf diesem Kanal und wie viele bisher kamen (0: noch keine)</summary>
    public int TryGet(uint id, bool ext, out CanBusFrame f, int channel = 0)
    {
        if (latest.TryGetValue((channel, Key(id, ext)), out var e)) { f = e.Frame; return e.Count; }
        f = default; return 0;
    }

    /// <summary>Senden: kommt sofort auch beim Empfangen an (wie auf dem Bus, wo jeder Teilnehmer alles hört)</summary>
    public void Send(CanBusFrame f)
    {
        outbox.Add(f);
        if (Log.Count >= MaxLog) Log.RemoveRange(0, MaxLog / 10);
        Log.Add(f);
        Receive(f);
    }

    /// <summary>Gepackt für JavaScript: je Botschaft t, Kennung, Merker (Bit 0: 29 Bit, darüber die Kanalnummer), Länge, Datenbytes</summary>
    public static double[] Pack(IEnumerable<CanBusFrame> frames)
    {
        var r = new List<double>();
        foreach (var f in frames) { r.Add(f.T); r.Add(f.Id); r.Add((f.Extended ? 1 : 0) + 2 * f.Channel); r.Add(f.Data.Length); foreach (var b in f.Data) r.Add(b); }
        return r.ToArray();
    }

    public static List<CanBusFrame> Unpack(double[] p)
    {
        var r = new List<CanBusFrame>();
        for (var i = 0; i + 3 < p.Length;)
        {
            int n = Math.Clamp((int)p[i + 3], 0, 64);
            if (i + 4 + n > p.Length) break;
            var d = new byte[n];
            for (var j = 0; j < n; j++) d[j] = (byte)p[i + 4 + j];
            var m = (int)p[i + 2];
            r.Add(new CanBusFrame(p[i], (uint)p[i + 1], (m & 1) != 0, d, Math.Max(0, m >> 1)));
            i += 4 + n;
        }
        return r;
    }

    /// <summary>Was seit dem letzten Abholen gesendet wurde (für den Adapter)</summary>
    public double[] TakeOutbox() { var r = Pack(outbox); outbox.Clear(); return r; }
}

/// <summary>Gemeinsam für Empfangen und Senden: DBC und Botschaft aus den Textparametern</summary>
internal abstract class CanBlock : SimBlock
{
    private static readonly Dictionary<string, DbcDatabase> Cache = new();
    protected DbcMessage? msg;
    /// <summary>Nummer des Kanals (Parameter Kanal, leer: der erste) in CanBus.Channels</summary>
    protected int channel;

    private static DbcDatabase Get(string text)
    {
        lock (Cache)
        {
            if (Cache.TryGetValue(text, out var db)) return db;
            try { db = DbcDatabase.Parse(text); }
            catch (ArgumentException e) { throw new Exception(e.Message); }
            if (Cache.Count > 64) Cache.Clear();
            return Cache[text] = db;
        }
    }

    private static readonly Regex BoLine = new(@"^\s*BO_\s+\d+\s+([A-Za-z_]\w*)\s*:", RegexOptions.Compiled);
    private static readonly Regex SgLine = new(@"^\s*SG_\s", RegexOptions.Compiled);

    /// <summary>
    /// Zahl der SG_-Zeilen der Botschaft (leer: der ersten), auch wenn der übrige Text noch Fehler hat: Die Ports
    /// bleiben stabil. Dieselbe Zählung wie canSignals in web/src/engine/library.ts.
    /// </summary>
    internal static int Count(Resolved r)
    {
        r.S.TryGetValue("DBC", out var text);
        r.S.TryGetValue("Botschaft", out var name);
        name = (name ?? "").Trim();
        int n = 0; bool inside = false, any = false;
        foreach (var line in (text ?? "").Split('\n'))
        {
            var bo = BoLine.Match(line);
            if (bo.Success)
            {
                if (any && inside) break;
                inside = name.Length == 0 ? !any : string.Equals(bo.Groups[1].Value, name, StringComparison.OrdinalIgnoreCase);
                any |= inside;
                continue;
            }
            if (inside && SgLine.IsMatch(line)) n++;
        }
        return Math.Clamp(n, 1, 64);
    }

    public override void Init(Ctx c)
    {
        var db = Get(c.S("DBC"));
        if (db.Messages.Count == 0) throw new Exception("DBC: keine Botschaft (BO_) gefunden");
        var name = c.S("Botschaft").Trim();
        try { msg = name.Length == 0 ? db.Messages[0] : db.Find(name); }
        catch (ArgumentException e) { throw new Exception(e.Message); }
        if (msg.Signals.Count == 0) throw new Exception($"Botschaft „{msg.Name}“ hat keine Signale");
        channel = c.Can?.Channel(c.S("Kanal")) ?? 0;
    }
}

/// <summary>CAN empfangen: je Signal ein Ausgang (physikalischer Wert der neuesten Botschaft), wahlweise dazu ein Zähler</summary>
internal sealed class CanReceive : CanBlock
{
    private double[] y = [];
    private int seen;
    public override int Inputs(Resolved r) => 0;
    public override int Outputs(Resolved r) => Count(r) + (r["Zaehler_ausgeben"] > 0 ? 1 : 0);
    public override bool Feedthrough(Resolved r) => false;

    public override void Init(Ctx c)
    {
        base.Init(c);
        var n = c.Y.Length - (c.P("Zaehler_ausgeben") > 0 ? 1 : 0);
        if (n != msg!.Signals.Count) throw new Exception($"Botschaft „{msg.Name}“ hat {msg.Signals.Count} Signale, der Block {n} Ausgänge");
        y = new double[n];
        for (var i = 0; i < n; i++) y[i] = double.IsNaN(c.P("Anfangswert")) ? 0 : c.P("Anfangswert");
        seen = 0;
    }

    public override void Output(Ctx c)
    {
        CanBusFrame f = default;
        var count = c.Can?.TryGet(msg!.Id, msg.Extended, out f, channel) ?? 0;
        if (count != seen && c.Major)
        {
            // Bei Multiplexern gelten nur die Signale dieser Seite, die übrigen behalten ihren letzten Wert
            var active = msg!.Active(f.Data).ToHashSet();
            for (var i = 0; i < y.Length; i++) if (active.Contains(msg.Signals[i])) y[i] = msg.Signals[i].Decode(f.Data);
            seen = count;
        }
        for (var i = 0; i < y.Length; i++) c.Y[i] = y[i];
        if (c.Y.Length > y.Length) c.Y[^1] = seen;
    }
}

/// <summary>CAN senden: je Signal ein Eingang; gesendet wird im Hauptschritt, alle Periode Sekunden</summary>
internal sealed class CanSend : CanBlock
{
    private double next;
    public override int Inputs(Resolved r) => Count(r);
    public override int Outputs(Resolved r) => 0;
    public override bool Feedthrough(Resolved r) => true;
    public override bool ScalarOnly => true;

    public override void Init(Ctx c)
    {
        base.Init(c);
        if (c.U.Length != msg!.Signals.Count) throw new Exception($"Botschaft „{msg.Name}“ hat {msg.Signals.Count} Signale, der Block {c.U.Length} Eingänge");
        next = 0;
    }

    public override void Output(Ctx c) { }

    /// <summary>Abstand der Sendungen: Parameter Periode, bei 0 die Zykluszeit aus der DBC, sonst jeder Hauptschritt</summary>
    private double Period(Ctx c) => c.P("Periode") > 0 ? c.P("Periode") : msg!.CycleTime > 0 ? msg.CycleTime / 1000 : 0;

    public override void Update(Ctx c)
    {
        if (c.T + 1e-9 < next) return;
        var p = Period(c);
        next = p > 0 ? next + p * Math.Max(1, Math.Floor((c.T + 1e-9 - next) / p) + 1) : c.T;
        var data = new byte[msg!.Length];
        var mux = msg.Multiplexer;
        long? page = null;
        if (mux != null) { var k = msg.Signals.IndexOf(mux); mux.Encode(data, c.U[k]); page = mux.Raw(data); }
        for (var i = 0; i < c.U.Length; i++)
        {
            var s = msg.Signals[i];
            if (s.IsMultiplexer || (s.MuxValue != null && s.MuxValue != page)) continue;
            if (double.IsFinite(c.U[i])) s.Encode(data, c.U[i]);
        }
        c.Can?.Send(new CanBusFrame(c.T, msg.Id, msg.Extended, data, channel));
    }
}
