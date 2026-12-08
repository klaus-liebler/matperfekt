// CAN-Datenbank im DBC-Format (Vector): Botschaften, Signale, Multiplexer, Wertetabellen, Kommentare, Zykluszeiten.
// Signale aus Datenbytes lesen und in Datenbytes schreiben, Intel (little endian, @1) und Motorola (big endian, @0),
// mit und ohne Vorzeichen, IEEE-Float (SIG_VALTYPE_). Gemeinsam für das Skript (Api/Can.cs) und die CAN-Blöcke.
#nullable enable
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;

namespace MatPerfekt.Numerics
{
    internal sealed class DbcSignal
    {
        public string Name = "";
        public int Start, Length = 1;
        public bool LittleEndian = true, Signed;
        /// <summary>0: Ganzzahl, 1: float (32 Bit), 2: double (64 Bit)</summary>
        public int ValueType;
        public double Factor = 1, Offset, Min, Max;
        public string Unit = "", Comment = "";
        public string[] Receivers = [];
        /// <summary>Multiplexer dieser Botschaft (M)</summary>
        public bool IsMultiplexer;
        /// <summary>Nur gültig, wenn der Multiplexer diesen Wert hat (m3); null: immer</summary>
        public long? MuxValue;
        public SortedDictionary<long, string> Values = new();

        /// <summary>Rohwert aus den Datenbytes</summary>
        public long Raw(byte[] data)
        {
            ulong u = 0;
            for (int i = 0; i < Length; i++)
            {
                var bit = BitAt(i);
                var b = bit >> 3 < data.Length && (data[bit >> 3] >> (bit & 7) & 1) != 0;
                if (LittleEndian) { if (b) u |= 1UL << i; }
                else u = u << 1 | (b ? 1UL : 0);
            }
            if (Signed && Length < 64 && (u >> (Length - 1) & 1) != 0) u |= ulong.MaxValue << Length;
            return (long)u;
        }

        /// <summary>Bit (Byte·8 + Bit im Byte) des i-ten Bits: Intel ab dem niedrigsten, Motorola ab dem höchsten</summary>
        private int BitAt(int i)
        {
            if (LittleEndian) return Start + i;
            // Motorola: Start ist das höchstwertige Bit; in Lesereihenfolge geht es im Byte abwärts, dann ins nächste Byte
            var linear = (Start >> 3) * 8 + (7 - (Start & 7)) + i;
            return (linear >> 3) * 8 + (7 - (linear & 7));
        }

        public double Decode(byte[] data)
        {
            var raw = Raw(data);
            double v = ValueType switch
            {
                1 => BitConverter.Int32BitsToSingle((int)raw),
                2 => BitConverter.Int64BitsToDouble(raw),
                _ => Signed ? raw : (double)(ulong)raw,
            };
            return v * Factor + Offset;
        }

        /// <summary>Physikalischen Wert in die Datenbytes schreiben (gerundet, auf den darstellbaren Bereich begrenzt)</summary>
        public void Encode(byte[] data, double value)
        {
            ulong u;
            var x = (value - Offset) / Factor;
            if (ValueType == 1) u = (uint)BitConverter.SingleToInt32Bits((float)x);
            else if (ValueType == 2) u = (ulong)BitConverter.DoubleToInt64Bits(x);
            else
            {
                double lo = Signed ? -Math.Pow(2, Length - 1) : 0, hi = Signed ? Math.Pow(2, Length - 1) - 1 : Math.Pow(2, Length) - 1;
                var r = Math.Clamp(Math.Round(double.IsNaN(x) ? 0 : x), lo, hi);
                u = Signed ? (ulong)(long)r : (ulong)r;
            }
            for (int i = 0; i < Length; i++)
            {
                var bit = BitAt(i);
                if (bit >> 3 >= data.Length) throw new ArgumentException($"Signal {Name} reicht über die {data.Length} Datenbytes hinaus");
                var set = LittleEndian ? (u >> i & 1) != 0 : (u >> (Length - 1 - i) & 1) != 0;
                if (set) data[bit >> 3] |= (byte)(1 << (bit & 7)); else data[bit >> 3] &= (byte)~(1 << (bit & 7));
            }
        }

        /// <summary>Text aus der Wertetabelle (VAL_), sonst null</summary>
        public string? Text(double physical)
        {
            var raw = Math.Round((physical - Offset) / Factor);
            return Values.TryGetValue((long)raw, out var t) ? t : null;
        }
    }

    internal sealed class DbcMessage
    {
        public uint Id;
        public bool Extended;
        public string Name = "", Sender = "", Comment = "";
        public int Length = 8;
        /// <summary>Zykluszeit in ms (Attribut GenMsgCycleTime), 0: unbekannt</summary>
        public double CycleTime;
        public List<DbcSignal> Signals = new();
        public DbcSignal? Multiplexer => Signals.FirstOrDefault(s => s.IsMultiplexer);

        /// <summary>Signale, die bei diesen Daten gelten (Multiplexer beachtet)</summary>
        public IEnumerable<DbcSignal> Active(byte[] data)
        {
            var mux = Multiplexer;
            long? m = mux?.Raw(data);
            return Signals.Where(s => s.MuxValue == null || s.MuxValue == m);
        }
    }

    internal sealed class DbcDatabase
    {
        public string Version = "";
        public List<string> Nodes = new();
        public List<DbcMessage> Messages = new();
        public List<string> Warnings = new();

        public DbcMessage? Find(uint id, bool? extended = null) => Messages.FirstOrDefault(m => m.Id == id && (extended == null || m.Extended == extended));
        public DbcMessage Find(string name) => Messages.FirstOrDefault(m => string.Equals(m.Name, name, StringComparison.OrdinalIgnoreCase))
            ?? throw new ArgumentException($"Botschaft „{name}“ gibt es nicht in der DBC ({string.Join(", ", Messages.Select(m => m.Name).Take(20))}{(Messages.Count > 20 ? " …" : "")})");

        private static readonly Regex Bo = new(@"^BO_\s+(\d+)\s+([A-Za-z_][\w]*)\s*:\s*(\d+)\s+(\S+)");
        private static readonly Regex Sg = new(@"^SG_\s+([A-Za-z_]\w*)\s*(M|m\d+M?)?\s*:\s*(\d+)\|(\d+)@([01])([+-])\s*\(\s*([^,]+),\s*([^)]+)\)\s*\[\s*([^|]*)\|([^\]]*)\]\s*""((?:[^""\\]|\\.)*)""\s*(.*)$");

        public static DbcDatabase Parse(string text)
        {
            var db = new DbcDatabase();
            var src = (text ?? "").Replace("\r\n", "\n").Replace('\r', '\n');
            // Anweisungen, die über mehrere Zeilen gehen (CM_, VAL_, BA_ …), enden mit „;“ – Zeichenketten dürfen Zeilenumbrüche enthalten
            var lines = src.Split('\n');
            DbcMessage? current = null;
            for (int n = 0; n < lines.Length; n++)
            {
                var line = lines[n].Trim();
                if (line.Length == 0) { continue; }
                string Where() => $"DBC, Zeile {n + 1}";
                if (line.StartsWith("BO_ ", StringComparison.Ordinal))
                {
                    var m = Bo.Match(line);
                    if (!m.Success) throw new ArgumentException($"{Where()}: „{Short(line)}“ verstehe ich nicht (erwartet BO_ id Name: Länge Sender)");
                    var raw = ulong.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture);
                    current = new DbcMessage
                    {
                        Id = (uint)(raw & 0x1FFFFFFF), Extended = (raw & 0x80000000) != 0 || raw > 0x7FF, Name = m.Groups[2].Value,
                        Length = int.Parse(m.Groups[3].Value, CultureInfo.InvariantCulture), Sender = m.Groups[4].Value,
                    };
                    if (current.Length is < 0 or > 64) throw new ArgumentException($"{Where()}: Länge {current.Length} (0 bis 64 Byte)");
                    db.Messages.Add(current);
                    continue;
                }
                if (line.StartsWith("SG_ ", StringComparison.Ordinal))
                {
                    if (current == null) throw new ArgumentException($"{Where()}: Signal ohne Botschaft davor");
                    var m = Sg.Match(line);
                    if (!m.Success) throw new ArgumentException($"{Where()}: „{Short(line)}“ verstehe ich nicht (erwartet SG_ Name : Start|Länge@1+ (Faktor,Offset) [Min|Max] \"Einheit\" Empfänger)");
                    var s = new DbcSignal
                    {
                        Name = m.Groups[1].Value,
                        Start = int.Parse(m.Groups[3].Value, CultureInfo.InvariantCulture), Length = int.Parse(m.Groups[4].Value, CultureInfo.InvariantCulture),
                        LittleEndian = m.Groups[5].Value == "1", Signed = m.Groups[6].Value == "-",
                        Factor = Num(m.Groups[7].Value, Where()), Offset = Num(m.Groups[8].Value, Where()),
                        Min = NumOr(m.Groups[9].Value), Max = NumOr(m.Groups[10].Value), Unit = Unescape(m.Groups[11].Value),
                        Receivers = m.Groups[12].Value.Split([',', ' '], StringSplitOptions.RemoveEmptyEntries).Where(r => r != "Vector__XXX").ToArray(),
                    };
                    var mux = m.Groups[2].Value;
                    if (mux == "M") s.IsMultiplexer = true;
                    else if (mux.StartsWith('m'))
                    {
                        s.MuxValue = long.Parse(mux.TrimEnd('M')[1..], CultureInfo.InvariantCulture);
                        if (mux.EndsWith('M')) { s.IsMultiplexer = true; db.Warnings.Add($"{current.Name}.{s.Name}: erweitertes Multiplexing (m…M) wird wie einfaches behandelt"); }
                    }
                    if (s.Length is < 1 or > 64) throw new ArgumentException($"{Where()}: Signal {s.Name} hat {s.Length} Bit (1 bis 64)");
                    if (s.Factor == 0) throw new ArgumentException($"{Where()}: Signal {s.Name} hat den Faktor 0");
                    current.Signals.Add(s);
                    continue;
                }
                current = null;
                // Anweisungen bis zum „;“ sammeln
                var head = line.Split([' ', '\t', ':'], 2)[0];
                if (head is "VERSION") { db.Version = Quoted(line) ?? ""; continue; }
                if (head is "BU_") { db.Nodes = line[(line.IndexOf(':') + 1)..].Split([' ', '\t'], StringSplitOptions.RemoveEmptyEntries).ToList(); continue; }
                if (head is "CM_" or "VAL_" or "BA_" or "SIG_VALTYPE_" or "VAL_TABLE_" or "BA_DEF_" or "BA_DEF_DEF_" or "BO_TX_BU_" or "SG_MUL_VAL_" or "EV_" or "SIG_GROUP_" or "BA_DEF_REL_" or "BA_REL_" or "BA_DEF_DEF_REL_")
                {
                    var stmt = line;
                    while (!Complete(stmt) && n + 1 < lines.Length) stmt += "\n" + lines[++n];
                    Statement(db, head, stmt);
                }
                // NS_, BS_ und Unbekanntes: überspringen
            }
            return db;
        }

        /// <summary>Anweisung vollständig: endet mit „;“ außerhalb einer Zeichenkette</summary>
        private static bool Complete(string s)
        {
            bool inStr = false;
            for (int i = 0; i < s.Length; i++)
            {
                if (s[i] == '\\' && inStr) { i++; continue; }
                if (s[i] == '"') inStr = !inStr;
            }
            return !inStr && s.TrimEnd().EndsWith(';');
        }

        private static void Statement(DbcDatabase db, string head, string s)
        {
            var tok = Tokens(s.TrimEnd().TrimEnd(';'));
            DbcMessage? Msg(string id) => ulong.TryParse(id, NumberStyles.Integer, CultureInfo.InvariantCulture, out var v) ? db.Messages.FirstOrDefault(m => m.Id == (uint)(v & 0x1FFFFFFF)) : null;
            DbcSignal? Sig(string id, string name) => Msg(id)?.Signals.FirstOrDefault(x => x.Name == name);
            switch (head)
            {
                case "CM_":
                    if (tok.Count >= 4 && tok[1] == "BO_" && Msg(tok[2]) is { } bo) bo.Comment = tok[3];
                    else if (tok.Count >= 5 && tok[1] == "SG_" && Sig(tok[2], tok[3]) is { } sg) sg.Comment = tok[4];
                    break;
                case "VAL_":
                    if (tok.Count >= 3 && Sig(tok[1], tok[2]) is { } vs)
                        for (int i = 3; i + 1 < tok.Count; i += 2)
                            if (long.TryParse(tok[i], NumberStyles.Integer, CultureInfo.InvariantCulture, out var k)) vs.Values[k] = tok[i + 1];
                    break;
                case "SIG_VALTYPE_":
                    // SIG_VALTYPE_ 100 Sig : 1;
                    if (tok.Count >= 4 && Sig(tok[1], tok[2]) is { } fs && int.TryParse(tok[^1], out var t))
                    {
                        fs.ValueType = t;
                        if (t == 1 && fs.Length != 32 || t == 2 && fs.Length != 64)
                            throw new ArgumentException($"DBC: Signal {fs.Name} ist {(t == 1 ? "float" : "double")}, hat aber {fs.Length} Bit");
                    }
                    break;
                case "BA_":
                    // BA_ "GenMsgCycleTime" BO_ 100 20;
                    if (tok.Count >= 5 && tok[1] == "GenMsgCycleTime" && tok[2] == "BO_" && Msg(tok[3]) is { } cm
                        && double.TryParse(tok[4], NumberStyles.Float, CultureInfo.InvariantCulture, out var ms)) cm.CycleTime = ms;
                    break;
                case "SG_MUL_VAL_":
                    db.Warnings.Add("SG_MUL_VAL_ (erweitertes Multiplexing) wird nicht ausgewertet");
                    break;
            }
        }

        /// <summary>Wörter und Zeichenketten (ohne Anführungszeichen) einer Anweisung; „:“ und „,“ trennen</summary>
        private static List<string> Tokens(string s)
        {
            var list = new List<string>();
            int i = 0;
            while (i < s.Length)
            {
                var c = s[i];
                if (char.IsWhiteSpace(c) || c == ':' || c == ',') { i++; continue; }
                if (c == '"')
                {
                    var b = new System.Text.StringBuilder();
                    i++;
                    while (i < s.Length && s[i] != '"') { if (s[i] == '\\' && i + 1 < s.Length) i++; b.Append(s[i++]); }
                    i++;
                    list.Add(b.ToString());
                    continue;
                }
                int j = i;
                while (j < s.Length && !char.IsWhiteSpace(s[j]) && s[j] != '"' && s[j] != ':' && s[j] != ',') j++;
                list.Add(s[i..j]);
                i = j;
            }
            return list;
        }

        private static string? Quoted(string line) { var t = Tokens(line); return t.Count > 1 ? t[1] : null; }
        private static string Unescape(string s) => s.Replace("\\\"", "\"").Replace("\\\\", "\\");
        private static string Short(string s) => s.Length > 60 ? s[..60] + " …" : s;
        private static double Num(string s, string where) =>
            double.TryParse(s.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out var v) ? v : throw new ArgumentException($"{where}: „{s}“ ist keine Zahl");
        private static double NumOr(string s) => double.TryParse(s.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out var v) ? v : 0;
    }
}
