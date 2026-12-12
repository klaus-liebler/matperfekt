// CAN im Skript: DBC-Datenbanken lesen, Botschaften kodieren und dekodieren, Mitschnitte (candump) als Zeitreihen
// auswerten. Wie canDatabase, pack/unpack, canSignalTimetable der Vehicle Network Toolbox. Rechenkern Shared/DbcCore.cs.
#nullable disable
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using MatPerfekt.Numerics;

namespace MatPerfekt.Scripting
{
    /// <summary>Eine CAN-Botschaft: Zeit in s, Kennung, erweitert (29 Bit) oder Standard (11 Bit), Datenbytes</summary>
    public sealed record CanFrame(double T, uint Id, bool Extended, byte[] Data)
    {
        public CanFrame(uint id, params byte[] data) : this(0, id, id > 0x7FF, data) { }
        /// <summary>Kanal der Messung bzw. des Mitschnitts</summary>
        public string Channel { get; init; } = "";
        /// <summary>CAN FD, Brs: Datenteil mit höherer Bitrate</summary>
        public bool Fd { get; init; } = Data.Length > 8;
        public bool Brs { get; init; }
        /// <summary>Datenanforderung (RTR)</summary>
        public bool Remote { get; init; }
        /// <summary>Selbst gesendet</summary>
        public bool Sent { get; init; }
        /// <summary>Fehlerbotschaft des Adapters</summary>
        public bool IsError { get; init; }
        /// <summary>Wie candump: „123#DEADBEEF“ bzw. „12345678#00FF“ bei erweiterter Kennung</summary>
        public override string ToString() => $"{(Extended ? Id.ToString("X8") : Id.ToString("X3"))}#{(Remote ? "R" : Fd ? $"#{(Brs ? 1 : 0)}{Convert.ToHexString(Data)}" : Convert.ToHexString(Data))}";
    }

    /// <summary>Signal einer Botschaft in der DBC</summary>
    public sealed class CanSignal
    {
        internal readonly DbcSignal S;
        internal CanSignal(DbcSignal s) { S = s; }
        public string Name => S.Name;
        public int StartBit => S.Start;
        public int Length => S.Length;
        /// <summary>Intel (true) oder Motorola</summary>
        public bool LittleEndian => S.LittleEndian;
        public bool Signed => S.Signed;
        public double Factor => S.Factor;
        public double Offset => S.Offset;
        public double Minimum => S.Min;
        public double Maximum => S.Max;
        public string Unit => S.Unit;
        public string Comment => S.Comment;
        /// <summary>Gilt nur bei diesem Wert des Multiplexers (null: immer)</summary>
        public long? MuxValue => S.MuxValue;
        public bool IsMultiplexer => S.IsMultiplexer;
        /// <summary>Wertetabelle (VAL_): Rohwert → Text</summary>
        public IReadOnlyDictionary<long, string> Values => S.Values;
        public override string ToString() =>
            $"{Name}: {Start()}|{Length}@{(LittleEndian ? "Intel" : "Motorola")}{(Signed ? " signed" : "")} ×{Script.Num(Factor)} + {Script.Num(Offset)}{(Unit.Length > 0 ? " " + Unit : "")}";
        private string Start() => StartBit.ToString(CultureInfo.InvariantCulture);
    }

    /// <summary>Botschaft der DBC</summary>
    public sealed class CanMessage
    {
        internal readonly DbcMessage M;
        internal CanMessage(DbcMessage m) { M = m; }
        public string Name => M.Name;
        public uint Id => M.Id;
        public bool Extended => M.Extended;
        public int Length => M.Length;
        public string Sender => M.Sender;
        public string Comment => M.Comment;
        /// <summary>Zykluszeit in ms (GenMsgCycleTime), 0: keine</summary>
        public double CycleTime => M.CycleTime;
        public CanSignal[] Signals => M.Signals.Select(s => new CanSignal(s)).ToArray();
        public CanSignal this[string signal] => new(M.Signals.FirstOrDefault(s => string.Equals(s.Name, signal, StringComparison.OrdinalIgnoreCase))
            ?? throw new ArgumentException($"Signal „{signal}“ gibt es in {Name} nicht ({string.Join(", ", M.Signals.Select(s => s.Name))})"));
        public override string ToString() => $"{Name} (0x{Id:X}{(Extended ? ", erweitert" : "")}, {Length} Byte{(CycleTime > 0 ? $", alle {Script.Num(CycleTime)} ms" : "")}): {string.Join(", ", M.Signals.Select(s => s.Name))}";
    }

    /// <summary>
    /// CAN-Datenbank aus einer DBC-Datei, wie canDatabase. Encode/Decode wie pack/unpack, Signals wie canSignalTimetable.
    /// </summary>
    public sealed class Dbc
    {
        internal readonly DbcDatabase Db;
        private Dbc(DbcDatabase db) { Db = db; }

        /// <summary>DBC aus Text</summary>
        public static Dbc Parse(string text) => new(Wrap(() => DbcDatabase.Parse(text)));
        /// <summary>DBC-Datei aus dem Projekt (Endung .dbc)</summary>
        public static Dbc Load(string file) => Parse(Script.ReadDbcFile(file.EndsWith(".dbc", StringComparison.OrdinalIgnoreCase) ? file : file + ".dbc"));

        public CanMessage[] Messages => Db.Messages.Select(m => new CanMessage(m)).ToArray();
        public string[] Nodes => Db.Nodes.ToArray();
        /// <summary>Hinweise beim Lesen (Teile der DBC, die nicht ausgewertet werden)</summary>
        public string[] Warnings => Db.Warnings.ToArray();
        public CanMessage this[string message] => new(Wrap(() => Db.Find(message)));
        public CanMessage this[uint id] => Db.Find(id) is { } m ? new(m) : throw new ArgumentException($"Dbc: Botschaft 0x{id:X} gibt es nicht");

        /// <summary>Datenbytes einer Botschaft aus Signalwerten, z. B. Encode("Motor", new { Drehzahl = 1200, Temp = 80 }); fehlende Signale 0</summary>
        public CanFrame Encode(string message, object values, double t = 0)
        {
            var m = Wrap(() => Db.Find(message));
            var data = new byte[m.Length];
            var given = Values(values);
            // Multiplexer zuerst, damit nur die passenden Signale geschrieben werden
            long? mux = null;
            if (m.Multiplexer is { } mx)
            {
                var v = given.TryGetValue(mx.Name, out var mv) ? mv : 0;
                Wrap(() => { mx.Encode(data, v); return 0; });
                mux = mx.Raw(data);
            }
            foreach (var (name, v) in given)
            {
                var s = m.Signals.FirstOrDefault(x => string.Equals(x.Name, name, StringComparison.OrdinalIgnoreCase))
                    ?? throw new ArgumentException($"Dbc.Encode: Signal „{name}“ gibt es in {m.Name} nicht ({string.Join(", ", m.Signals.Select(x => x.Name))})");
                if (s.IsMultiplexer) continue;
                if (s.MuxValue != null && s.MuxValue != mux) throw new ArgumentException($"Dbc.Encode: {s.Name} gilt nur bei Multiplexer = {s.MuxValue}, nicht {mux}");
                Wrap(() => { s.Encode(data, v); return 0; });
            }
            return new CanFrame(t, m.Id, m.Extended, data);
        }
        public CanFrame Encode(string message, IDictionary<string, double> values, double t = 0) => Encode(message, (object)values, t);

        /// <summary>Signalwerte einer Botschaft (nur die nach dem Multiplexer gültigen); unbekannte Kennung: leer</summary>
        public Dictionary<string, double> Decode(CanFrame frame)
        {
            var m = Db.Find(frame.Id, frame.Extended) ?? Db.Find(frame.Id);
            if (m == null) return new();
            return m.Active(frame.Data).ToDictionary(s => s.Name, s => s.Decode(frame.Data));
        }
        public Dictionary<string, double> Decode(uint id, params byte[] data) => Decode(new CanFrame(id, data));

        /// <summary>Lesbar: „Motor: Drehzahl = 1200 1/min, Gang = 3 (Dritter)“</summary>
        public string Describe(CanFrame frame)
        {
            var m = Db.Find(frame.Id, frame.Extended) ?? Db.Find(frame.Id);
            if (m == null) return $"{frame} (unbekannt)";
            return $"{m.Name}: " + string.Join(", ", m.Active(frame.Data).Select(s =>
            {
                var v = s.Decode(frame.Data);
                var text = s.Text(v);
                return $"{s.Name} = {Script.Num(v)}{(s.Unit.Length > 0 ? " " + s.Unit : "")}{(text != null ? $" ({text})" : "")}";
            }));
        }

        /// <summary>Zeitreihen aller Signale („Botschaft.Signal“) aus einem Mitschnitt, wie canSignalTimetable</summary>
        public Dictionary<string, TimeSeries> Signals(IEnumerable<CanFrame> frames)
        {
            var acc = new Dictionary<string, (List<double> T, List<double> Y)>();
            foreach (var f in frames)
            {
                var m = Db.Find(f.Id, f.Extended) ?? Db.Find(f.Id);
                if (m == null) continue;
                foreach (var s in m.Active(f.Data))
                {
                    var key = $"{m.Name}.{s.Name}";
                    if (!acc.TryGetValue(key, out var l)) acc[key] = l = (new(), new());
                    l.T.Add(f.T); l.Y.Add(s.Decode(f.Data));
                }
            }
            return acc.ToDictionary(kv => kv.Key, kv => new TimeSeries(kv.Value.T.ToArray(), kv.Value.Y.ToArray()));
        }

        public override string ToString() => $"DBC mit {Db.Messages.Count} Botschaften, {Db.Messages.Sum(m => m.Signals.Count)} Signalen";

        private static Dictionary<string, double> Values(object values)
        {
            var d = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
            if (values == null) return d;
            if (values is IDictionary<string, double> dict) { foreach (var kv in dict) d[kv.Key] = kv.Value; return d; }
            foreach (var p in values.GetType().GetProperties()) d[p.Name] = Convert.ToDouble(p.GetValue(values), CultureInfo.InvariantCulture);
            return d;
        }

        private static T Wrap<T>(Func<T> f)
        {
            try { return f(); }
            catch (ArgumentException e) when (!e.Message.StartsWith("Dbc", StringComparison.Ordinal)) { throw new ArgumentException("Dbc: " + e.Message); }
        }
    }

    /// <summary>CAN-Mitschnitte</summary>
    public static class CanLog
    {
        /// <summary>
        /// Mitschnitt im Format von candump -l: „(1690000000.123456) can0 123#DEADBEEF“; auch ohne Zeit und Schnittstelle.
        /// Zeiten relativ zur ersten Botschaft
        /// </summary>
        public static CanFrame[] Parse(string text)
        {
            var list = new List<CanFrame>();
            decimal? t0 = null; // decimal: Unix-Zeiten mit µs verlieren in double die letzten Stellen
            var n = 0;
            foreach (var raw in (text ?? "").Replace("\r\n", "\n").Split('\n'))
            {
                n++;
                var line = raw.Trim();
                if (line.Length == 0 || line.StartsWith('#')) continue;
                decimal t = list.Count;
                var parts = line.Split((char[])null, StringSplitOptions.RemoveEmptyEntries);
                var k = 0;
                if (parts[0].StartsWith('('))
                {
                    if (!decimal.TryParse(parts[0].Trim('(', ')'), NumberStyles.Float, CultureInfo.InvariantCulture, out t)) throw new ArgumentException($"CanLog, Zeile {n}: Zeit {parts[0]} verstehe ich nicht");
                    k = 1;
                }
                var frame = parts.Skip(k).FirstOrDefault(p => p.Contains('#')) ?? throw new ArgumentException($"CanLog, Zeile {n}: „{line}“ hat keine Botschaft (Kennung#Daten)");
                var hash = frame.IndexOf('#');
                var idText = frame[..hash];
                if (!uint.TryParse(idText, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var id)) throw new ArgumentException($"CanLog, Zeile {n}: Kennung {idText} verstehe ich nicht");
                var dataText = frame[(hash + 1)..];
                bool fd = dataText.StartsWith('#'), brs = fd && dataText.Length > 1 && "13579BDFbdf".Contains(dataText[1]), remote = dataText.StartsWith('R');
                if (fd) dataText = dataText.Length > 2 ? dataText[2..] : ""; // CAN FD: 123##1DEAD…
                if (remote) dataText = "";
                var channel = parts.Skip(k).First() is var c && c != frame ? c : "";
                byte[] data;
                try { data = Convert.FromHexString(dataText.Replace(".", "")); }
                catch (FormatException) { throw new ArgumentException($"CanLog, Zeile {n}: Daten {dataText} sind kein Hex"); }
                t0 ??= t;
                list.Add(new CanFrame((double)(t - t0.Value), id, idText.Length > 3, data) { Channel = channel, Fd = fd, Brs = brs, Remote = remote });
            }
            return list.ToArray();
        }

        /// <summary>
        /// Mitschnitt im Format Vector ASC. Zeiten relativ zur ersten Botschaft, Kanäle heißen „1“, „2“ …; andere Zeilen
        /// (Kommentare, Statistik) werden übergangen
        /// </summary>
        public static CanFrame[] ParseAsc(string text)
        {
            var list = new List<CanFrame>();
            var (hex, relative, sum, n) = (true, false, 0.0, 0);
            double? t0 = null;
            foreach (var raw in (text ?? "").Replace("\r\n", "\n").Split('\n'))
            {
                n++;
                var p = raw.Split((char[])null, StringSplitOptions.RemoveEmptyEntries);
                if (p.Length == 0) continue;
                if (p[0].Equals("base", StringComparison.OrdinalIgnoreCase))
                {
                    hex = !p.Contains("dec", StringComparer.OrdinalIgnoreCase);
                    relative = p.Contains("relative", StringComparer.OrdinalIgnoreCase);
                    continue;
                }
                if (p.Length < 3 || !p[0].Contains('.') || !double.TryParse(p[0], NumberStyles.Float, CultureInfo.InvariantCulture, out var t)) continue;
                if (relative) t = sum += t;
                try
                {
                    var f = p[1] == "CANFD" ? AscFd(p, hex) : p[1].All(char.IsAsciiDigit) ? AscClassic(p, hex) : null;
                    if (f == null) continue;
                    t0 ??= t;
                    list.Add(f with { T = t - t0.Value });
                }
                catch (Exception e) when (e is FormatException or OverflowException or IndexOutOfRangeException) { throw new ArgumentException($"CanLog, Zeile {n}: „{raw.Trim()}“ verstehe ich nicht"); }
            }
            return list.ToArray();
        }

        private static (uint Id, bool Extended) AscId(string s, bool hex)
        {
            var x = s.EndsWith('x') || s.EndsWith('X');
            return (uint.Parse(x ? s[..^1] : s, hex ? NumberStyles.HexNumber : NumberStyles.None, CultureInfo.InvariantCulture), x);
        }
        private static byte[] AscData(string[] p, int from, int n, bool hex) => Enumerable.Range(0, n).Select(i => byte.Parse(p[from + i], hex ? NumberStyles.HexNumber : NumberStyles.None, CultureInfo.InvariantCulture)).ToArray();

        // Zeit Kanal Kennung Rx|Tx d Länge Daten… bzw. r
        private static CanFrame AscClassic(string[] p, bool hex)
        {
            if (p[2].Equals("ErrorFrame", StringComparison.OrdinalIgnoreCase)) return new CanFrame(0, 0, false, []) { Channel = p[1], IsError = true };
            if (p.Length < 5 || !(p[3] is "Rx" or "Tx") || !(p[4] is "d" or "r")) return null;
            var (id, x) = AscId(p[2], hex);
            // Länge als Ziffer; 9 bis 15 heißen bei klassischem CAN auch 8 Byte
            var n = p[4] == "r" ? 0 : Math.Min(8, int.Parse(p[5], hex ? NumberStyles.HexNumber : NumberStyles.None, CultureInfo.InvariantCulture));
            return new CanFrame(0, id, x, AscData(p, 6, n, hex)) { Channel = p[1], Sent = p[3] == "Tx", Remote = p[4] == "r" };
        }

        // Zeit CANFD Kanal Rx|Tx Kennung [Name] BRS ESI DLC Länge Daten… Dauer Bitlänge Merker …
        private static CanFrame AscFd(string[] p, bool hex)
        {
            if (p.Length < 5 || !(p[3] is "Rx" or "Tx")) return null;
            if (p[4].Equals("ErrorFrame", StringComparison.OrdinalIgnoreCase)) return new CanFrame(0, 0, false, []) { Channel = p[2], Fd = true, IsError = true };
            var (id, x) = AscId(p[4], hex);
            var k = p[5] is "0" or "1" ? 5 : 6;
            var n = int.Parse(p[k + 3], CultureInfo.InvariantCulture);
            var data = AscData(p, k + 4, n, hex);
            // Merker: Bit 12 = FD, Bit 4 = RTR; ohne Merker ist es FD
            var flags = p.Length > k + 6 + n && uint.TryParse(p[k + 6 + n], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var m) ? m : 0x1000;
            var fd = (flags & 0x1000) != 0 || n > 8;
            return new CanFrame(0, id, x, data) { Channel = p[2], Sent = p[3] == "Tx", Fd = fd, Brs = fd && p[k] == "1", Remote = !fd && (flags & 0x10) != 0 };
        }

        /// <summary>Mitschnitt aus einer Datei im Projekt: candump (.log, .txt) oder Vector ASC (.asc)</summary>
        public static CanFrame[] Load(string file) => file.EndsWith(".asc", StringComparison.OrdinalIgnoreCase) ? ParseAsc(Script.ReadCanLogFile(file)) : Parse(Script.ReadCanLogFile(file));
    }

    public static partial class Script
    {
        internal static string ReadDbcFile(string file) => ReadProjectFile(file, "Dbc.Load").Text;
        internal static string ReadCanLogFile(string file) => ReadProjectFile(file, "CanLog.Load").Text;
    }
}
