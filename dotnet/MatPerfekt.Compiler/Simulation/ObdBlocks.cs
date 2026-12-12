// Fahrzeugdiagnose im Blockdiagramm (docs/can-obd.md): „OBD-PID lesen“ fragt einen Messwert eines Steuergeräts zyklisch ab
// (Dienst 01). Läuft wie die CAN-Blöcke auf dem Bus des Laufs (CanBus): in Echtzeit über den Kanal des CAN-Hubs, dort
// auch gegen das virtuelle Fahrzeug einer CAN-Messung. Formeln aus derselben Tabelle wie der Modus OBD-2
// (web/src/can/diag-tables/obd-pids.json, hier eingebettet).
using System.Globalization;
using System.Text.Json;

namespace MatPerfekt.Simulation;

/// <summary>Messwert aus der Tabelle: Rohwert (Big Endian, Bytes lang) · Factor + Offset</summary>
public readonly record struct ObdPid(int Pid, string Name, int Bytes, double Factor, double Offset, string Unit)
{
    private static readonly Lazy<Dictionary<int, ObdPid>> Table = new(() =>
    {
        using var s = typeof(ObdPid).Assembly.GetManifestResourceStream("MatPerfekt.ObdPids.json")!;
        using var doc = JsonDocument.Parse(s);
        return doc.RootElement.GetProperty("pids").EnumerateArray().Select(p => new ObdPid(
            int.Parse(p.GetProperty("pid").GetString()!, NumberStyles.HexNumber, CultureInfo.InvariantCulture), p.GetProperty("name").GetString()!,
            p.GetProperty("bytes").GetInt32(), p.GetProperty("faktor").GetDouble(), p.GetProperty("offset").GetDouble(),
            p.GetProperty("einheit").GetString()!)).ToDictionary(p => p.Pid);
    });
    public static IReadOnlyDictionary<int, ObdPid> All => Table.Value;

    public static ObdPid Parse(string text) =>
        Hex(text, out var n) && All.TryGetValue((int)n, out var p) ? p
            : throw new Exception($"PID „{text}“ steht nicht in der Tabelle (hex, z. B. 0C Motordrehzahl; Liste in der CAN-Messung, Modus OBD-2)");

    internal static bool Hex(string text, out uint n) =>
        uint.TryParse(text.Trim().TrimEnd('h', 'H'), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out n);

    public double Decode(ReadOnlySpan<byte> d)
    {
        double raw = 0;
        for (var i = 0; i < Bytes; i++) raw = raw * 256 + d[i];
        return raw * Factor + Offset;
    }
}

/// <summary>
/// OBD-PID lesen: Ausgänge Wert (physikalisch) und Fehler (0: in Ordnung, 1: keine Antwort innerhalb 1 s, sonst der
/// Ablehnungsgrund des Steuergeräts). Der Wert bleibt bei Fehlern stehen. Ein Steuergerät beantwortet eine Anfrage zur Zeit:
/// Mehrere Blöcke am selben Steuergerät stellen sich in CanBus.Line an.
/// </summary>
internal sealed class ObdPidRead : SimBlock
{
    private const double Timeout = 1, Pending = 5;
    private ObdPid pid;
    private uint rx, tx;
    private bool ext, waiting, queued;
    private int channel, seen;
    private double next, deadline, value, error;
    public override int Inputs(Resolved r) => 0;
    public override int Outputs(Resolved r) => 2;
    public override bool Feedthrough(Resolved r) => false;

    public override void Init(Ctx c)
    {
        pid = ObdPid.Parse(c.S("PID"));
        if (!ObdPid.Hex(c.S("Steuergeraet"), out rx) || !(rx is >= 0x7E8 and <= 0x7EF || rx >> 8 == 0x18DAF1))
            throw new Exception($"Steuergerät „{c.S("Steuergeraet")}“: Kennung der Antwort, 7E8 … 7EF oder 18DAF1xx (29 Bit)");
        ext = rx > 0x7FF;
        tx = ext ? 0x18DA00F1 | (rx & 0xFF) << 8 : rx - 8;
        if (!(c.P("Periode") > 0)) throw new Exception("Periode: Abstand der Anfragen in s, größer als 0");
        channel = c.Can?.Channel(c.S("Kanal")) ?? 0;
        value = double.IsNaN(c.P("Anfangswert")) ? 0 : c.P("Anfangswert");
        error = 0; next = 0; waiting = queued = false;
        seen = c.Can?.TryGet(rx, ext, out _, channel) ?? 0;
    }

    public override void Output(Ctx c)
    {
        CanBusFrame f = default;
        var count = c.Can?.TryGet(rx, ext, out f, channel) ?? 0;
        if (c.Major && waiting && count != seen)
        {
            seen = count;
            var d = f.Data;
            // Einzelrahmen nach ISO 15765-2: Byte 0 ist die Länge
            if (d.Length >= 4 && d[0] is >= 3 and <= 7 && d.Length > d[0])
            {
                if (d[1] == 0x41 && d[2] == pid.Pid && d[0] >= 2 + pid.Bytes) Done(c, 0, pid.Decode(d.AsSpan(3)));
                else if (d[1] == 0x7F && d[2] == 1) { if (d[3] == 0x78) deadline = c.T + Pending; else Done(c, d[3], value); }
            }
        }
        c.Y[0] = value;
        c.Y[1] = error;
    }

    private void Done(Ctx c, double e, double v)
    {
        error = e; value = v; waiting = queued = false;
        c.Can!.Line(channel, rx).Dequeue();
    }

    public override void Update(Ctx c)
    {
        if (c.Can is not { } bus) return;
        if (waiting && c.T + 1e-9 >= deadline) Done(c, 1, value);
        var line = bus.Line(channel, rx);
        if (!queued && c.T + 1e-9 >= next)
        {
            var p = c.P("Periode");
            next += p * Math.Max(1, Math.Floor((c.T + 1e-9 - next) / p) + 1);
            queued = true;
            line.Enqueue(this);
        }
        if (waiting || !queued || line.Peek() != this) return;
        waiting = true;
        deadline = c.T + Timeout;
        seen = bus.TryGet(rx, ext, out _, channel);
        bus.Send(new CanBusFrame(c.T, tx, ext, [2, 1, (byte)pid.Pid, 0x55, 0x55, 0x55, 0x55, 0x55], channel));
    }
}
