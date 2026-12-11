// CANopen im Blockdiagramm (docs/canopen.md): „CANopen PDO empfangen“, „CANopen PDO senden“ und „CANopen SDO lesen“.
// Sie laufen wie die CAN-Blöcke auf dem Bus des Laufs (CanBus): ohne Adapter im Modell selbst, in Echtzeit über den Kanal
// des CAN-Hubs, dort auch gegen einen virtuellen CANopen-Knoten (web/src/can/canopen/node.ts).
//
// Die Abbildung eines PDO steht als Text im Block, eine Zeile je Eintrag: „Index:Subindex Datentyp Name“, z. B.
// „6032:01 UNSIGNED32 CAN_TX_COUNT“ (Index und Subindex hex). Die App CANopen kopiert sie aus der EDS eines Knotens.
// Bits ab Bit 0 von Byte 0, little-endian (CiA 301). Quellen wie web/src/can/canopen/protocol.ts.
using System.Globalization;

namespace MatPerfekt.Simulation;

/// <summary>Datentyp eines Eintrags: Name wie in CiA 301, Bits, Art (i ganzzahlig mit Vorzeichen, u ohne, r Gleitkomma, b Bool)</summary>
public readonly record struct CanopenType(string Name, int Bits, char Kind)
{
    private static readonly CanopenType[] All =
    [
        new("BOOLEAN", 1, 'b'), new("INTEGER8", 8, 'i'), new("INTEGER16", 16, 'i'), new("INTEGER24", 24, 'i'), new("INTEGER32", 32, 'i'),
        new("INTEGER64", 64, 'i'), new("UNSIGNED8", 8, 'u'), new("UNSIGNED16", 16, 'u'), new("UNSIGNED24", 24, 'u'), new("UNSIGNED32", 32, 'u'),
        new("UNSIGNED64", 64, 'u'), new("REAL32", 32, 'r'), new("REAL64", 64, 'r'),
    ];
    public static IEnumerable<string> Names => All.Select(t => t.Name);

    public static CanopenType Parse(string name) =>
        All.FirstOrDefault(t => string.Equals(t.Name, name.Trim(), StringComparison.OrdinalIgnoreCase)) is { Name: not null } t ? t
            : throw new Exception($"Datentyp „{name}“ unbekannt ({string.Join(", ", Names)})");

    /// <summary>Wert ab Bitposition aus den Daten</summary>
    public double Decode(byte[] d, int pos)
    {
        ulong raw = 0;
        for (var i = 0; i < Bits; i++)
        {
            var p = pos + i;
            if (p >> 3 < d.Length && (d[p >> 3] & (1 << (p & 7))) != 0) raw |= 1UL << i;
        }
        return Kind switch
        {
            'r' when Bits == 32 => BitConverter.Int32BitsToSingle((int)raw),
            'r' => BitConverter.Int64BitsToDouble((long)raw),
            'i' when Bits < 64 && (raw & (1UL << (Bits - 1))) != 0 => (long)(raw | (~0UL << Bits)),
            'i' => (long)raw,
            _ => raw,
        };
    }

    /// <summary>Wert ab Bitposition in die Daten; Ganzzahlen gerundet und auf den Bereich des Typs begrenzt</summary>
    public void Encode(byte[] d, int pos, double v)
    {
        ulong raw;
        if (Kind == 'r') raw = Bits == 32 ? (uint)BitConverter.SingleToInt32Bits((float)v) : (ulong)BitConverter.DoubleToInt64Bits(v);
        else if (Kind == 'b') raw = v != 0 ? 1UL : 0;
        else
        {
            var r = Math.Round(v);
            if (Kind == 'i')
            {
                double min = -Math.Pow(2, Bits - 1), max = Math.Pow(2, Bits - 1) - 1;
                raw = (ulong)(long)Math.Clamp(r, min, max);
            }
            else raw = (ulong)Math.Clamp(r, 0, Math.Pow(2, Bits) - 1);
        }
        for (var i = 0; i < Bits; i++)
        {
            var p = pos + i;
            if (p >> 3 >= d.Length) break;
            if ((raw & (1UL << i)) != 0) d[p >> 3] |= (byte)(1 << (p & 7)); else d[p >> 3] &= (byte)~(1 << (p & 7));
        }
    }
}

/// <summary>Ein Eintrag der PDO-Abbildung</summary>
public sealed record CanopenMapEntry(int Index, int Sub, CanopenType Type, string Name);

public static class CanopenMap
{
    private static IEnumerable<string> Lines(string text) =>
        (text ?? "").Split('\n').Select(l => { var k = l.IndexOf('#'); return (k >= 0 ? l[..k] : l).Trim(); }).Where(l => l.Length > 0);

    /// <summary>Zahl der Einträge (Ports), auch bei Fehlern im Text; dieselbe Zählung wie canopenMapCount in library.ts</summary>
    public static int Count(string text) => Math.Clamp(Lines(text).Count(), 1, 64);

    /// <summary>Abbildung lesen: „Index:Subindex Datentyp Name“ je Zeile, # leitet einen Kommentar ein</summary>
    public static List<CanopenMapEntry> Parse(string text)
    {
        var r = new List<CanopenMapEntry>();
        var n = 0;
        foreach (var line in Lines(text))
        {
            n++;
            var parts = line.Split((char[]?)null, 3, StringSplitOptions.RemoveEmptyEntries);
            var mux = parts[0].Split(':');
            if (parts.Length < 2 || mux.Length != 2
                || !int.TryParse(mux[0].TrimEnd('h', 'H'), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var index)
                || !int.TryParse(mux[1].TrimEnd('h', 'H'), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var sub) || index > 0xFFFF || sub > 0xFF)
                throw new Exception($"Abbildung, Eintrag {n}: „{line}“ (erwartet z. B. „6032:01 UNSIGNED32 CAN_TX_COUNT“)");
            r.Add(new(index, sub, CanopenType.Parse(parts[1]), parts.Length > 2 ? parts[2].Trim() : $"{index:X4}:{sub:X2}"));
        }
        var bits = r.Sum(e => e.Type.Bits);
        if (bits > 64) throw new Exception($"Abbildung: {bits} Bit, ein PDO fasst höchstens 64 (8 Byte, klassisches CAN)");
        return r;
    }

    /// <summary>Kennung eines PDO der vorbelegten Zuordnung: TPDO n = 180h + 100h·(n−1) + Knoten, RPDO n = 200h + …</summary>
    public static uint DefaultCobId(bool tpdo, int pdo, int node)
    {
        if (node < 1 || node > 127) throw new Exception($"Knoten {node}: Node-ID 1 … 127");
        if (pdo < 1 || pdo > 4) throw new Exception($"PDO {pdo}: vorbelegt sind 1 … 4, sonst COB_ID angeben");
        return (uint)((tpdo ? 0x180 : 0x200) + 0x100 * (pdo - 1) + node);
    }
}

/// <summary>Gemeinsam: Knoten, PDO, Kennung und Abbildung aus den Parametern</summary>
internal abstract class CanopenPdoBlock : SimBlock
{
    protected List<CanopenMapEntry> map = [];
    protected uint cobId;
    protected int channel, bytes;
    protected abstract bool Tpdo { get; }

    public override void Init(Ctx c)
    {
        map = CanopenMap.Parse(c.S("Abbildung"));
        if (map.Count == 0) throw new Exception("Abbildung ist leer");
        var id = c.P("COB_ID");
        cobId = id > 0 ? (uint)id : CanopenMap.DefaultCobId(Tpdo, (int)c.P("PDO"), (int)c.P("Knoten"));
        if (cobId > 0x7FF) throw new Exception($"COB_ID {cobId:X}h: CANopen nutzt 11-Bit-Kennungen (höchstens 7FFh)");
        bytes = (map.Sum(e => e.Type.Bits) + 7) / 8;
        channel = c.Can?.Channel(c.S("Kanal")) ?? 0;
    }
}

/// <summary>CANopen PDO empfangen (TPDO eines Knotens): je Eintrag der Abbildung ein Ausgang, wahlweise ein Zähler</summary>
internal sealed class CanopenPdoReceive : CanopenPdoBlock
{
    private double[] y = [];
    private int seen;
    protected override bool Tpdo => true;
    public override int Inputs(Resolved r) => 0;
    public override int Outputs(Resolved r) => CanopenMap.Count(r.S.GetValueOrDefault("Abbildung") ?? "") + (r["Zaehler_ausgeben"] > 0 ? 1 : 0);
    public override bool Feedthrough(Resolved r) => false;

    public override void Init(Ctx c)
    {
        base.Init(c);
        var n = c.Y.Length - (c.P("Zaehler_ausgeben") > 0 ? 1 : 0);
        if (n != map.Count) throw new Exception($"Abbildung hat {map.Count} Einträge, der Block {n} Ausgänge");
        y = Enumerable.Repeat(double.IsNaN(c.P("Anfangswert")) ? 0 : c.P("Anfangswert"), n).ToArray();
        seen = 0;
    }

    public override void Output(Ctx c)
    {
        CanBusFrame f = default;
        var count = c.Can?.TryGet(cobId, false, out f, channel) ?? 0;
        if (count != seen && c.Major)
        {
            // Zu kurze Botschaft: Einträge, die nicht ganz drin sind, behalten ihren Wert (der Knoten meldet EMCY 8210h)
            var pos = 0;
            for (var i = 0; i < y.Length; i++)
            {
                if (pos + map[i].Type.Bits <= f.Data.Length * 8) y[i] = map[i].Type.Decode(f.Data, pos);
                pos += map[i].Type.Bits;
            }
            seen = count;
        }
        for (var i = 0; i < y.Length; i++) c.Y[i] = y[i];
        if (c.Y.Length > y.Length) c.Y[^1] = seen;
    }
}

/// <summary>CANopen PDO senden (RPDO an einen Knoten): je Eintrag ein Eingang; gesendet im Hauptschritt alle Periode s</summary>
internal sealed class CanopenPdoSend : CanopenPdoBlock
{
    private double next;
    protected override bool Tpdo => false;
    public override int Inputs(Resolved r) => CanopenMap.Count(r.S.GetValueOrDefault("Abbildung") ?? "");
    public override int Outputs(Resolved r) => 0;
    public override bool Feedthrough(Resolved r) => true;
    public override bool ScalarOnly => true;

    public override void Init(Ctx c)
    {
        base.Init(c);
        if (c.U.Length != map.Count) throw new Exception($"Abbildung hat {map.Count} Einträge, der Block {c.U.Length} Eingänge");
        next = 0;
    }

    public override void Output(Ctx c) { }

    public override void Update(Ctx c)
    {
        if (c.T + 1e-9 < next) return;
        var p = c.P("Periode");
        next = p > 0 ? next + p * Math.Max(1, Math.Floor((c.T + 1e-9 - next) / p) + 1) : c.T;
        var data = new byte[bytes];
        var pos = 0;
        for (var i = 0; i < map.Count; i++) { if (double.IsFinite(c.U[i])) map[i].Type.Encode(data, pos, c.U[i]); pos += map[i].Type.Bits; }
        c.Can?.Send(new CanBusFrame(c.T, cobId, false, data, channel));
    }
}

/// <summary>
/// CANopen SDO lesen: liest ein Objekt (bis 4 Byte, beschleunigte Übertragung) alle Periode s. Ausgänge: Wert und
/// Fehler (0: in Ordnung, sonst der Abbruchcode, 05040000h bei Zeitüberschreitung). Der Wert bleibt bei Fehlern stehen.
/// </summary>
internal sealed class CanopenSdoRead : SimBlock
{
    private int node, index, sub, channel, seen;
    private CanopenType type;
    private double next, value, error;
    private bool waiting;
    public override int Inputs(Resolved r) => 0;
    public override int Outputs(Resolved r) => 2;
    public override bool Feedthrough(Resolved r) => false;

    public override void Init(Ctx c)
    {
        node = (int)c.P("Knoten");
        if (node < 1 || node > 127) throw new Exception($"Knoten {node}: Node-ID 1 … 127");
        var mux = c.S("Objekt").Trim().Split(':');
        if (mux.Length != 2 || !int.TryParse(mux[0].TrimEnd('h', 'H'), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out index)
            || !int.TryParse(mux[1].TrimEnd('h', 'H'), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out sub) || index > 0xFFFF || sub > 0xFF)
            throw new Exception($"Objekt „{c.S("Objekt")}“: Index:Subindex hex, z. B. 1018:02");
        type = CanopenType.Parse(c.S("Datentyp"));
        if (type.Bits > 32) throw new Exception($"{type.Name}: der Block liest bis 4 Byte (beschleunigte Übertragung)");
        if (!(c.P("Periode") > 0)) throw new Exception("Periode: Abstand der Anfragen in s, größer als 0");
        channel = c.Can?.Channel(c.S("Kanal")) ?? 0;
        value = double.IsNaN(c.P("Anfangswert")) ? 0 : c.P("Anfangswert");
        error = 0; next = 0; waiting = false;
        seen = c.Can?.TryGet((uint)(0x580 + node), false, out _, channel) ?? 0;
    }

    public override void Output(Ctx c)
    {
        CanBusFrame f = default;
        var count = c.Can?.TryGet((uint)(0x580 + node), false, out f, channel) ?? 0;
        if (count != seen && c.Major && waiting)
        {
            seen = count;
            var d = f.Data;
            if (d.Length == 8 && (d[1] | (d[2] << 8)) == index && d[3] == sub)
            {
                waiting = false;
                if (d[0] == 0x80) error = BitConverter.ToUInt32(d, 4);
                else if ((d[0] & 0xE3) == 0x43) { value = type.Decode(d[4..8], 0); error = 0; }
                else if ((d[0] & 0xE0) == 0x40)
                {
                    // segmentiert angeboten: zu lang für diesen Block, Übertragung abbrechen
                    error = 0x06070012;
                    c.Can?.Send(new CanBusFrame(c.T, (uint)(0x600 + node), false, Abort(0x06070012), channel));
                }
            }
        }
        c.Y[0] = value;
        c.Y[1] = error;
    }

    private byte[] Abort(uint code) => [0x80, (byte)index, (byte)(index >> 8), (byte)sub, (byte)code, (byte)(code >> 8), (byte)(code >> 16), (byte)(code >> 24)];

    public override void Update(Ctx c)
    {
        if (c.T + 1e-9 < next) return;
        if (waiting) error = 0x05040000;
        var p = c.P("Periode");
        next += p * Math.Max(1, Math.Floor((c.T + 1e-9 - next) / p) + 1);
        waiting = true;
        c.Can?.Send(new CanBusFrame(c.T, (uint)(0x600 + node), false, [0x40, (byte)index, (byte)(index >> 8), (byte)sub, 0, 0, 0, 0], channel));
    }
}
