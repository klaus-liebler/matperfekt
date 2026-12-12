// Laufende CAN-Messung im Skript: Can (senden, empfangen, zyklisch), CanOpen, Obd, Uds, Isobus (docs/can-skripte.md).
// Lesen dauert auf dem Bus, darum liefern diese Aufrufe Tasks: var v = await knoten.Sdo.Read(0x1018, 1);
#nullable disable
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;

namespace MatPerfekt.Scripting
{
    /// <summary>Kanal der CAN-Messung</summary>
    public sealed class CanBus
    {
        public string Name { get; }
        internal CanBus(string name) { Name = name; }
        private CanLink.Channel C => CanLink.Find(Name);
        public int Bitrate => C.Bitrate;
        /// <summary>Datenbitrate bei CAN FD, 0: klassisches CAN</summary>
        public int DataBitrate => C.DataBitrate;
        /// <summary>Kanal hört nur mit, Senden geht nicht</summary>
        public bool ListenOnly => C.ListenOnly;
        public bool Connected => C.Connected;
        /// <summary>DBC-Datenbanken des Kanals</summary>
        public Dbc[] Databases => CanLink.Databases.TryGetValue(Name, out var d) ? d : [];

        /// <summary>Botschaft senden, z. B. Send(new CanFrame(0x321, 1, 2)) oder Send(db.Encode("Motor", new { Drehzahl = 1000 }))</summary>
        public void Send(CanFrame f)
        {
            if (f == null) throw new ArgumentNullException(nameof(f));
            var c = C;
            if (c.ListenOnly) throw new InvalidOperationException($"{Name} hört nur mit, Senden geht nicht");
            if (c.TxLocked) throw new InvalidOperationException($"{Name}: Senden ist gesperrt");
            if (!CanLink.Running) throw new InvalidOperationException("Erst die Messung starten (CAN ▸ Start oder await Can.Start())");
            if (f.Id > (f.Extended ? 0x1FFFFFFFu : 0x7FFu)) throw new ArgumentException($"Kennung 0x{f.Id:X} ist zu groß");
            if (f.Data.Length > 64) throw new ArgumentException("Höchstens 64 Datenbytes (CAN FD)");
            if ((f.Fd || f.Data.Length > 8) && c.DataBitrate == 0) throw new ArgumentException($"CAN FD geht nicht, {Name} ist klassisch (höchstens 8 Byte)");
            var flags = (f.Extended ? 1 : 0) | (f.Remote ? 2 : 0) | (f.Fd ? 8 : 0) | (f.Brs ? 16 : 0);
            CanLink.Post("send", ("frame", new object[] { (long)f.Id, flags, Name, Convert.ToHexString(f.Data) }));
        }
        public void Send(uint id, params byte[] data) => Send(new CanFrame(id, data));
        /// <summary>Botschaft aus der DBC des Kanals, z. B. Send("Motor", new { Drehzahl = 1000 })</summary>
        public void Send(string message, object values) => Send(Database(message).Encode(message, values));

        /// <summary>Alle ms Millisekunden aufrufen (ab 5 ms), bis Stop() oder zum Ende der Messung</summary>
        public CanHandle Every(double ms, Action f) => Can.Every(ms, f);
        public CanHandle Every(double ms, Func<Task> f) => Can.Every(ms, f);

        /// <summary>Jede empfangene Botschaft des Kanals (ohne die selbst gesendeten)</summary>
        public CanHandle OnReceive(Action<CanFrame> f) => OnReceive(CanLink.Wrap(f));
        public CanHandle OnReceive(Func<CanFrame, Task> f) => CanLink.Receive(new() { Ch = C.Name, Call = f });
        /// <summary>Nur diese Kennung; ab 0x800 erweitert</summary>
        public CanHandle OnReceive(uint id, Action<CanFrame> f) => OnReceive(id, CanLink.Wrap(f));
        public CanHandle OnReceive(uint id, Func<CanFrame, Task> f) => CanLink.Receive(new() { Ch = C.Name, Id = id, Extended = id > 0x7FF, Call = f });
        /// <summary>Kennungen mit (Kennung &amp; mask) == (id &amp; mask)</summary>
        public CanHandle OnReceive(uint id, uint mask, Action<CanFrame> f) => OnReceive(id, mask, CanLink.Wrap(f));
        public CanHandle OnReceive(uint id, uint mask, Func<CanFrame, Task> f) => CanLink.Receive(new() { Ch = C.Name, Id = id, Mask = mask, Call = f });
        /// <summary>Botschaft aus der DBC des Kanals, zerlegt in Signale: OnReceive("Motor", s => Print(s["Drehzahl"]))</summary>
        public CanHandle OnReceive(string message, Action<Dictionary<string, double>> f) => OnReceive(message, CanLink.Wrap(f));
        public CanHandle OnReceive(string message, Func<Dictionary<string, double>, Task> f)
        {
            if (f == null) throw new ArgumentNullException(nameof(f));
            var db = Database(message);
            var m = db[message];
            return CanLink.Receive(new() { Ch = C.Name, Id = m.Id, Extended = m.Extended, Call = x => x.Remote ? Task.CompletedTask : f(db.Decode(x)) });
        }
        private Dbc Database(string message) => Databases.FirstOrDefault(d => d.Messages.Any(m => m.Name == message))
            ?? throw new ArgumentException(Databases.Length == 0 ? $"{Name} hat keine DBC (Spalte DBC der CAN-Messung)" : $"Botschaft „{message}“ steht in keiner DBC von {Name}");
        public override string ToString() => $"{Name}, {(Bitrate / 1000.0).ToString(CultureInfo.InvariantCulture)} kbit/s{(DataBitrate > 0 ? $", FD {(DataBitrate / 1e6).ToString(CultureInfo.InvariantCulture)} Mbit/s" : "")}{(ListenOnly ? ", hört nur mit" : "")}";
    }

    /// <summary>Die offene CAN-Messung</summary>
    public static class Can
    {
        /// <summary>Kanäle der Messung</summary>
        public static CanBus[] Channels => CanLink.Channels.Select(c => new CanBus(c.Name)).ToArray();
        /// <summary>Läuft die Messung?</summary>
        public static bool Running => CanLink.Running;
        /// <summary>DBC-Datenbanken aller Kanäle</summary>
        public static Dbc[] Databases => Channels.SelectMany(c => c.Databases).ToArray();
        /// <summary>Kanal nach Namen, ohne Namen der erste</summary>
        public static CanBus Bus(string name = "") => new(CanLink.Find(name).Name);
        /// <summary>Am Kanal der Botschaft senden, ohne Kanal am ersten</summary>
        public static void Send(CanFrame f) => Bus(f?.Channel ?? "").Send(f);

        /// <summary>Messung starten</summary>
        public static async Task Start() => await CanLink.Ask("start");
        /// <summary>Messung stoppen; damit enden alle Rückrufe</summary>
        public static async Task Stop() => await CanLink.Ask("stop");
        /// <summary>Warten, ohne den Empfang anzuhalten (statt Pause oder Task.Delay): await Can.Wait(500)</summary>
        public static async Task Wait(double ms) => await CanLink.Ask("wait", ("ms", ms >= 0 && double.IsFinite(ms) ? ms : throw new ArgumentException("Can.Wait: Millisekunden ab 0")));
        /// <summary>Alle ms Millisekunden aufrufen (ab 5 ms), bis Stop() oder zum Ende der Messung</summary>
        public static CanHandle Every(double ms, Action f) => Every(ms, f == null ? null : () => { f(); return Task.CompletedTask; });
        public static CanHandle Every(double ms, Func<Task> f)
        {
            if (f == null) throw new ArgumentNullException(nameof(f));
            return CanLink.Watch("every", _ => f(), ("ms", ms >= 5 && double.IsFinite(ms) ? ms : throw new ArgumentException("Every: ab 5 ms")));
        }

        /// <summary>Botschaften im Puffer der Messung, auch die gesendeten</summary>
        public static async Task<CanFrame[]> Trace() => (await CanLink.Ask("trace")).EnumerateArray().Select(CanLink.Frame).ToArray();
        /// <summary>Trace und Puffer leeren</summary>
        public static async Task ClearTrace() => await CanLink.Ask("clear");
        /// <summary>Mitschnitt ins Projekt schreiben: .asc (Vector) oder .log (candump)</summary>
        public static async Task SaveTrace(string file) => await CanLink.Ask("save-trace", ("file", file));
        /// <summary>Letzter Wert eines Signals, z. B. "Motor.Drehzahl" oder "can0/Buslast"; NaN: noch keiner</summary>
        public static async Task<double> Signal(string name)
        {
            var v = await CanLink.Ask("signal", ("name", name));
            return v.ValueKind == JsonValueKind.Number ? v.GetDouble() : double.NaN;
        }
    }

    // ---- CANopen ----

    public enum Nmt { Start, Stop, PreOperational, ResetNode, ResetCommunication }

    /// <summary>Wert aus dem Objektverzeichnis. Number und Text brauchen die EDS des Knotens, Bytes geht immer</summary>
    public sealed record SdoValue(byte[] Bytes, double Number, string Text)
    {
        public static implicit operator double(SdoValue v) => double.IsNaN(v.Number) ? throw new InvalidOperationException("Kein Zahlenwert: ohne EDS ist der Datentyp unbekannt. Bytes nehmen oder erst LoadEds aufrufen") : v.Number;
        public override string ToString() => Text;
    }

    public sealed record CanOpenPdo(int Node, uint CobId, double T, Dictionary<string, double> Values)
    {
        public double this[string name] => Values.TryGetValue(name, out var v) ? v : throw new KeyNotFoundException($"PDO {CobId:X}h hat kein Objekt „{name}“ ({string.Join(", ", Values.Keys)})");
        public override string ToString() => $"PDO {CobId:X}h, Knoten {Node}: {string.Join(", ", Values.Select(v => $"{v.Key} = {Script.Num(v.Value)}"))}";
    }

    public sealed record CanOpenEmergency(int Node, double T, int Code, int Register, byte[] Vendor, string Text)
    {
        public override string ToString() => $"Knoten {Node}: {Code:X4}h {Text}";
    }

    public sealed record CanOpenNodeState(int Node, string State) { public override string ToString() => $"Knoten {Node}: {State}"; }

    /// <summary>Eintrag einer EDS</summary>
    public sealed record EdsObject(int Index, int Sub, string Name, string Type, string Access, string Value)
    {
        public override string ToString() => $"{Index:X4}h:{Sub:X2}h {Name} ({Type}, {Access}){(Value.Length > 0 ? " = " + Value : "")}";
    }

    public sealed class Eds
    {
        public EdsObject[] Objects { get; }
        public long Vendor { get; }
        public long Product { get; }
        private Eds(JsonElement e)
        {
            Vendor = e.GetProperty("vendor").GetInt64();
            Product = e.GetProperty("product").GetInt64();
            Objects = e.GetProperty("objects").EnumerateArray().Select(o => new EdsObject(o.GetProperty("index").GetInt32(), o.GetProperty("sub").GetInt32(),
                CanLink.Text(o, "name"), CanLink.Text(o, "type"), CanLink.Text(o, "access"), CanLink.Text(o, "value"))).ToArray();
        }
        /// <summary>EDS oder DCF aus dem Projekt; "FCU": die mitgelieferte der Factory Control Unit</summary>
        public static async Task<Eds> Load(string file) => new(await CanLink.Ask("eds", ("file", file)));
        public EdsObject this[int index, int sub = 0] => Objects.FirstOrDefault(o => o.Index == index && o.Sub == sub) ?? throw new KeyNotFoundException($"{index:X4}h:{sub:X2}h steht nicht in der EDS");
        public override string ToString() => $"EDS mit {Objects.Length} Einträgen";
    }

    public sealed class CanOpenSdo
    {
        private readonly CanOpenNode n;
        internal CanOpenSdo(CanOpenNode n) { this.n = n; }
        private Task<JsonElement> Ask(string op, int index, int sub, params (string, object)[] more) =>
            CanLink.Ask(op, [("ch", n.Net.Channel), ("node", n.Id), ("index", index), ("sub", sub), ("allowWrite", n.Net.AllowWrite), .. more]);
        /// <summary>Objekt lesen: double v = await knoten.Sdo.Read(0x6041)</summary>
        public async Task<SdoValue> Read(int index, int sub = 0)
        {
            var e = await Ask("co-read", index, sub);
            var v = e.GetProperty("value");
            return new(Convert.FromHexString(CanLink.Text(e, "data")), v.ValueKind == JsonValueKind.Number ? v.GetDouble() : double.NaN, CanLink.Text(e, "text"));
        }
        /// <summary>Objekt mit dem Datentyp aus der EDS schreiben; fragt je Objekt einmal im Skriptlauf nach</summary>
        public async Task Write(int index, int sub, double value) => await Ask("co-write", index, sub, ("value", value));
        public async Task Write(int index, int sub, string value) => await Ask("co-write", index, sub, ("value", value));
        /// <summary>Bytes wie auf dem Bus (kleinstes zuerst), geht auch ohne EDS</summary>
        public async Task Write(int index, int sub, byte[] data) => await Ask("co-write", index, sub, ("data", Convert.ToHexString(data)));
    }

    public sealed class CanOpenNode
    {
        internal readonly CanOpenNet Net;
        public int Id { get; }
        public CanOpenSdo Sdo { get; }
        internal CanOpenNode(CanOpenNet net, int id)
        {
            Net = net;
            Id = id is >= 1 and <= 127 ? id : throw new ArgumentException("Node-ID 1 bis 127");
            Sdo = new(this);
        }
        /// <summary>EDS zuordnen (Datei im Projekt oder "FCU"): Werte mit Datentyp, PDOs mit Namen</summary>
        public async Task LoadEds(string file) => await CanLink.Ask("co-load", ("ch", Net.Channel), ("node", Id), ("file", file));
        public Task Nmt(Nmt command) => Net.Nmt(command, Id);
        public override string ToString() => $"Knoten {Id} an {Net.Channel}";
    }

    public sealed class CanOpenNet
    {
        public string Channel { get; }
        internal readonly bool AllowWrite;
        internal CanOpenNet(string ch, bool allowWrite) { Channel = ch; AllowWrite = allowWrite; }
        public CanOpenNode Node(int id) => new(this, id);
        /// <summary>NMT-Befehl an einen Knoten, 0: an alle; fragt nach</summary>
        public async Task Nmt(Nmt command, int node = 0)
        {
            var name = command.ToString();
            await CanLink.Ask("co-nmt", ("ch", Channel), ("cmd", char.ToLowerInvariant(name[0]) + name[1..]), ("node", node), ("allowWrite", AllowWrite));
        }
        /// <summary>Eine SYNC senden; fragt nach</summary>
        public async Task Sync() => await CanLink.Ask("co-sync", ("ch", Channel), ("allowWrite", AllowWrite));
        /// <summary>Knoten, die sich gemeldet haben oder in der Messung stehen</summary>
        public async Task<CanOpenNodeState[]> Nodes() => (await CanLink.Ask("co-nodes", ("ch", Channel))).EnumerateArray().Select(x => new CanOpenNodeState(x.GetProperty("id").GetInt32(), CanLink.Text(x, "state"))).ToArray();

        /// <summary>PDOs der Knoten mit EDS, zerlegt: OnPdo(p => Print(p["Druck"]))</summary>
        public CanHandle OnPdo(Action<CanOpenPdo> f) => OnPdo(CanLink.Wrap(f));
        public CanHandle OnPdo(Func<CanOpenPdo, Task> f) => On("pdo", f, e => new CanOpenPdo(e.GetProperty("node").GetInt32(), e.GetProperty("cobId").GetUInt32(), e.GetProperty("t").GetDouble(),
            e.GetProperty("values").EnumerateObject().ToDictionary(p => p.Name, p => p.Value.GetDouble())));
        /// <summary>Emergency-Botschaften</summary>
        public CanHandle OnEmcy(Action<CanOpenEmergency> f) => OnEmcy(CanLink.Wrap(f));
        public CanHandle OnEmcy(Func<CanOpenEmergency, Task> f) => On("emcy", f, e => new CanOpenEmergency(e.GetProperty("node").GetInt32(), e.GetProperty("t").GetDouble(),
            e.GetProperty("code").GetInt32(), e.GetProperty("register").GetInt32(), Convert.FromHexString(CanLink.Text(e, "vendor")), CanLink.Text(e, "text")));
        /// <summary>Boot-up und jeder Wechsel des Zustands, nicht jeder einzelne Heartbeat</summary>
        public CanHandle OnHeartbeat(Action<CanOpenNodeState> f) => OnHeartbeat(CanLink.Wrap(f));
        public CanHandle OnHeartbeat(Func<CanOpenNodeState, Task> f) => On("heartbeat", f, e => new CanOpenNodeState(e.GetProperty("node").GetInt32(), CanLink.Text(e, "state")));
        private CanHandle On<T>(string what, Func<T, Task> f, Func<JsonElement, T> read) => CanLink.Watch("co-on", f == null ? null : e => f(read(e)), ("ch", Channel), ("what", what));
    }

    public static class CanOpen
    {
        /// <summary>CANopen an einem Kanal der Messung, ohne Namen am ersten. NMT, SYNC und Sdo.Write brauchen allowWrite und fragen nach</summary>
        public static CanOpenNet Connect(string channel = "", bool allowWrite = false) => new(CanLink.Find(channel).Name, allowWrite);
    }

    // ---- OBD-2 und UDS ----

    /// <summary>Fehler aus dem Speicher eines Steuergeräts</summary>
    public sealed record DiagnosticCode(int Ecu, string Code, string Text, string Kind) { public override string ToString() => $"{Code} {Text} ({Kind}, {Ecu:X3}h)"; }

    public sealed record ObdValue(int Pid, string Name, double Value, string Unit, double T)
    {
        public static implicit operator double(ObdValue v) => v.Value;
        public override string ToString() => $"{Name}: {Script.Num(Value)} {Unit}".TrimEnd();
    }

    /// <summary>Wert einer Momentaufnahme; ohne belegte Formel ist Value NaN und nur Raw gilt</summary>
    public sealed record FreezeValue(int Pid, string Name, double Value, string Unit, byte[] Raw)
    {
        public override string ToString() => double.IsNaN(Value) ? $"{Name}: {Convert.ToHexString(Raw)}h" : $"{Name}: {Script.Num(Value)} {Unit}".TrimEnd();
    }

    /// <summary>Momentaufnahme: Messwerte aus dem Augenblick, in dem der Fehler Code gespeichert wurde</summary>
    public sealed record FreezeFrame(int Ecu, int Number, string Code, string Text, FreezeValue[] Values)
    {
        /// <summary>Wert nach Namen, z. B. bild["Motordrehzahl"]</summary>
        public double this[string name] => (Values.FirstOrDefault(v => string.Equals(v.Name, name, StringComparison.OrdinalIgnoreCase))
            ?? throw new ArgumentException($"Momentaufnahme: kein Wert „{name}“ ({string.Join(", ", Values.Select(v => v.Name))})")).Value;
        public override string ToString() => $"{Code} {Text}: {string.Join(", ", Values.Select(v => v.ToString()))}";
    }

    /// <summary>Ergebnis einer Überwachung. Scaled false: Skalierung nicht belegt, Value, Min und Max sind Rohwerte</summary>
    public sealed record MonitorTest(int Ecu, int Monitor, string Name, int Test, string TestName, double Value, double Min, double Max, string Unit, bool Scaled, bool Passed)
    {
        public override string ToString() => $"{Name}, {TestName}: {Script.Num(Value)} ({Script.Num(Min)} … {Script.Num(Max)}) {(Scaled ? Unit : "roh")}".TrimEnd() + (Passed ? "" : ", außerhalb");
    }

    public sealed record ObdEcu(int Id, string Name, string Vin, string[] Calibration, int[] Pids) { public override string ToString() => $"{Id:X3}h {Name}".TrimEnd(); }

    /// <summary>Fahrzeugdiagnose über OBD-2</summary>
    public sealed class Obd
    {
        private readonly bool allowWrite;
        public ObdEcu[] Ecus { get; }
        /// <summary>Fahrgestellnummer</summary>
        public string Vin => Ecus.Select(e => e.Vin).FirstOrDefault(v => v.Length > 0) ?? "";
        private Obd(ObdEcu[] ecus, bool allowWrite) { Ecus = ecus; this.allowWrite = allowWrite; }
        /// <summary>Steuergeräte suchen (11 Bit, dann 29 Bit). Es gilt der Kanal der Ansicht OBD-2; ein anderer Name ist ein Fehler</summary>
        public static async Task<Obd> Connect(string channel = "", bool allowWrite = false) =>
            new((await CanLink.Ask("obd-connect", ("ch", channel))).EnumerateArray().Select(e => new ObdEcu(e.GetProperty("rx").GetInt32(), CanLink.Text(e, "name"), CanLink.Text(e, "vin"),
                e.GetProperty("calibration").EnumerateArray().Select(x => x.GetString()).ToArray(), e.GetProperty("pids").EnumerateArray().Select(x => x.GetInt32()).ToArray())).ToArray(), allowWrite);
        /// <summary>Gespeicherte, anstehende und permanente Fehler</summary>
        public async Task<DiagnosticCode[]> Dtcs() => Codes(await CanLink.Ask("obd-dtcs"));
        /// <summary>Momentaufnahmen zu Fehlern (Dienst 02), höchstens eine je Steuergerät; leer, wenn keine gespeichert ist</summary>
        public async Task<FreezeFrame[]> FreezeFrames() => (await CanLink.Ask("obd-freeze")).EnumerateArray().Select(f => new FreezeFrame(f.GetProperty("rx").GetInt32(), f.GetProperty("nr").GetInt32(),
            CanLink.Text(f, "code"), CanLink.Text(f, "text"), f.GetProperty("values").EnumerateArray().Select(v => new FreezeValue(v.GetProperty("pid").GetInt32(), CanLink.Text(v, "name"),
                v.TryGetProperty("value", out var x) ? x.GetDouble() : double.NaN, CanLink.Text(v, "unit"), Convert.FromHexString(CanLink.Text(v, "raw").Replace(" ", "")))).ToArray())).ToArray();
        /// <summary>Ergebnisse der Überwachung mit ihren Grenzen (Dienst 06)</summary>
        public async Task<MonitorTest[]> MonitorTests() => (await CanLink.Ask("obd-monitors")).EnumerateArray().Select(m => new MonitorTest(m.GetProperty("rx").GetInt32(), m.GetProperty("mid").GetInt32(),
            CanLink.Text(m, "monitor"), m.GetProperty("tid").GetInt32(), CanLink.Text(m, "test"), m.GetProperty("value").GetDouble(), m.GetProperty("min").GetDouble(), m.GetProperty("max").GetDouble(),
            CanLink.Text(m, "unit"), m.GetProperty("scaled").GetBoolean(), m.GetProperty("ok").GetBoolean())).ToArray();
        internal static DiagnosticCode[] Codes(JsonElement l) => l.EnumerateArray().Select(d => new DiagnosticCode(d.GetProperty("rx").GetInt32(), CanLink.Text(d, "code"), CanLink.Text(d, "text"), CanLink.Text(d, "kind"))).ToArray();
        /// <summary>Fehlerspeicher löschen; braucht allowWrite und fragt nach</summary>
        public async Task ClearDtcs() => await CanLink.Ask("obd-clear", ("allowWrite", allowWrite));
        /// <summary>Messwert lesen, z. B. Read(0x0C) oder Read("Motordrehzahl")</summary>
        public Task<ObdValue> Read(int pid) => ReadAny(pid);
        public Task<ObdValue> Read(string name) => ReadAny(name);
        private static async Task<ObdValue> ReadAny(object pid)
        {
            var e = await CanLink.Ask("obd-read", ("pid", pid));
            return new(e.GetProperty("pid").GetInt32(), CanLink.Text(e, "name"), e.GetProperty("value").GetDouble(), CanLink.Text(e, "unit"), e.GetProperty("t").GetDouble());
        }
        /// <summary>Messwerte über eine Zeit aufnehmen, je Wert eine Zeitreihe (Zeit ab 0)</summary>
        public async Task<Dictionary<string, TimeSeries>> Log(string[] names, double seconds)
        {
            if (names == null || names.Length == 0) throw new ArgumentException("Log: Messwerte fehlen");
            var acc = names.Distinct().ToDictionary(n => n, _ => (T: new List<double>(), Y: new List<double>()));
            double t0 = double.NaN, now = 0;
            while (now < seconds)
                foreach (var (name, l) in acc)
                {
                    var v = await ReadAny(name);
                    if (double.IsNaN(t0)) t0 = v.T;
                    now = v.T - t0;
                    l.T.Add(now); l.Y.Add(v.Value);
                }
            return acc.ToDictionary(a => a.Key, a => new TimeSeries(a.Value.T.ToArray(), a.Value.Y.ToArray()));
        }
    }

    /// <summary>Ein Steuergerät mit UDS (ISO 14229): lesen, und mit allowWrite nach Rückfrage schreiben</summary>
    public sealed class Uds
    {
        private readonly string ch;
        private readonly int tx, rx;
        private readonly bool allowWrite;
        private Uds(string ch, int tx, int rx, bool allowWrite) { this.ch = ch; this.tx = tx; this.rx = rx; this.allowWrite = allowWrite; }
        /// <summary>tx: Kennung der Anfrage, rx: der Antwort. Es gilt der Kanal der Ansicht OBD-2</summary>
        public static Uds Connect(string channel, int tx, int rx, bool allowWrite = false) => new(CanLink.Find(channel).Name, tx, rx, allowWrite);
        private Task<JsonElement> Ask(string op, params (string, object)[] more) => CanLink.Ask(op, [("ch", ch), ("tx", tx), ("rx", rx), .. more]);
        /// <summary>Kennung lesen (Dienst 22)</summary>
        public async Task<byte[]> Read(int did) => Convert.FromHexString((await Ask("uds-read", ("did", did))).GetString());
        /// <summary>Kennung als Text lesen, z. B. ReadText(0xF190)</summary>
        public async Task<string> ReadText(int did) => new string((await Read(did)).Where(b => b is >= 32 and < 127).Select(b => (char)b).ToArray()).Trim();
        /// <summary>Fehlerspeicher (Dienst 19)</summary>
        public async Task<DiagnosticCode[]> Dtcs() => Obd.Codes(await Ask("uds-dtcs"));
        /// <summary>
        /// Kennung schreiben (Dienst 2E): liest den alten Wert, fragt nach, schreibt und liest zurück. Nur an Steuergeräten,
        /// die in der Fahrzeugvorlage stehen und nicht gesperrt sind
        /// </summary>
        public async Task Write(int did, byte[] data) => await Ask("uds-write", ("did", did), ("data", Convert.ToHexString(data)), ("allowWrite", allowWrite));
    }

    // ---- ISOBUS ----

    public sealed record IsobusFault(int Spn, int Fmi, int Count) { public override string ToString() => $"SPN {Spn}, FMI {Fmi}, {Count}-mal"; }

    public sealed record IsobusMember(int Address, string Text, int Manufacturer, int Identity, int Function, int IndustryGroup, string Software, string Product, bool Self)
    {
        internal IsobusNet Net;
        private async Task<IsobusFault[]> Faults(string which) => (await CanLink.Ask("iso-faults", ("address", Address))).GetProperty(which).EnumerateArray()
            .Select(f => new IsobusFault(f.GetProperty("spn").GetInt32(), f.GetProperty("fmi").GetInt32(), f.GetProperty("count").GetInt32())).ToArray();
        /// <summary>Aktive Fehler (DM1)</summary>
        public Task<IsobusFault[]> ActiveFaults() => Faults("active");
        /// <summary>Frühere Fehler (DM2)</summary>
        public Task<IsobusFault[]> FormerFaults() => Faults("former");
        /// <summary>Frühere (DM3) oder aktive Fehler (DM11) löschen; braucht allowWrite und fragt nach</summary>
        public async Task ClearFaults(bool active = false) => await CanLink.Ask("iso-clear", ("address", Address), ("active", active), ("allowWrite", Net.AllowWrite));
        public override string ToString() => $"{Address:X2}h {Text}{(Software.Length > 0 ? $", {Software}" : "")}";
    }

    /// <summary>Prozessdatum eines Geräts; Value NaN: noch kein Wert</summary>
    public sealed record IsobusValue(int Address, int Element, int Ddi, string Name, double Value, string Unit, bool Settable)
    {
        public override string ToString() => $"Element {Element}, DDI {Ddi}: {Name} = {Script.Num(Value)} {Unit}".TrimEnd();
    }

    /// <summary>Teilbreite; State: aus, an, Fehler, nicht vorhanden oder unbekannt; Width in m</summary>
    public sealed record IsobusSection(int Number, string Name, double Width, string State)
    {
        public bool On => State == "an";
        public override string ToString() => $"{Name}: {State}";
    }

    /// <summary>Gestänge mit Teilbreiten; Auto: das Gerät folgt dem Task Controller</summary>
    public sealed record IsobusBoom(int Address, int Element, string Name, bool Auto, IsobusSection[] Sections)
    {
        internal IsobusNet Net;
        /// <summary>Automatik ein oder aus; braucht allowWrite und fragt nach</summary>
        public async Task SetAuto(bool on) => await CanLink.Ask("iso-auto", ("address", Address), ("element", Element), ("on", on), ("allowWrite", Net.AllowWrite));
        /// <summary>Abschnitte schalten (ab 1, ohne Angabe alle); braucht allowWrite und die Automatik und fragt nach</summary>
        public async Task Switch(bool on, params int[] sections) => await CanLink.Ask("iso-sections", ("address", Address), ("element", Element), ("on", on), ("nrs", sections), ("allowWrite", Net.AllowWrite));
        public override string ToString() => $"{Name} ({(Auto ? "Automatik" : "Hand")}): {string.Join(", ", Sections.Select(s => $"{s.Number} {s.State}"))}";
    }

    /// <summary>Am Task Controller angemeldetes Gerät mit seiner Beschreibung</summary>
    public sealed record IsobusDevice(int Address, string Name, IsobusValue[] Values)
    {
        internal IsobusNet Net;
        /// <summary>Gestänge mit Teilbreiten, Stand des Aufrufs von Devices()</summary>
        public IsobusBoom[] Booms { get; internal init; } = [];
        public IsobusValue this[int element, int ddi] => Values.FirstOrDefault(v => v.Element == element && v.Ddi == ddi) ?? throw new KeyNotFoundException($"{Name} hat am Element {element} keine DDI {ddi}");
        /// <summary>Sollwert setzen; braucht allowWrite und fragt nach</summary>
        public async Task SetValue(int element, int ddi, double value) => await CanLink.Ask("iso-set", ("address", Address), ("element", element), ("ddi", ddi), ("value", value), ("allowWrite", Net.AllowWrite));
        public override string ToString() => $"{Address:X2}h {Name}, {Values.Length} Werte";
    }

    /// <summary>Bedienelement auf der Maske eines Geräts; Kind: Taste, Knopf, Zahl, Text, Schalter oder Liste; Value NaN: hat keine Zahl</summary>
    public sealed record IsobusControl(int Address, int Id, string Kind, string Text, double Value, bool Enabled)
    {
        internal IsobusNet Net;
        private Task Do(params (string, object)[] what) => CanLink.Ask("iso-vt-do", [("address", Address), ("object", Id), ("allowWrite", Net.AllowWrite), .. what]);
        /// <summary>Taste oder Knopf drücken und loslassen; braucht allowWrite, fragt je Element und Skriptlauf einmal nach</summary>
        public async Task Press() => await Do();
        /// <summary>Zahl eingeben; Schalter 0 oder 1, Liste: Nummer des Eintrags ab 0</summary>
        public async Task Enter(double value) => await Do(("value", value));
        /// <summary>Text eingeben</summary>
        public async Task Enter(string text) => await Do(("text", text ?? ""));
        public override string ToString() => $"{Kind} {Id}: {Text}";
    }

    /// <summary>Maske, die ein Gerät gerade am Virtual Terminal zeigt; Stand des Aufrufs von Screens()</summary>
    public sealed record IsobusScreen(int Address, int Mask, bool Alarm, string Text, IsobusControl[] Controls)
    {
        /// <summary>Bedienelement nach Nummer oder nach seinem Text</summary>
        public IsobusControl this[int id] => Controls.FirstOrDefault(c => c.Id == id) ?? throw new KeyNotFoundException($"Maske {Mask} hat kein Bedienelement {id}");
        public IsobusControl this[string text] => Controls.FirstOrDefault(c => c.Text == text) ?? throw new KeyNotFoundException($"Maske {Mask} hat kein Bedienelement „{text}“ (vorhanden: {string.Join(", ", Controls.Select(c => c.Text))})");
        public override string ToString() => $"{Address:X2}h Maske {Mask}{(Alarm ? " (Alarm)" : "")}: {Text}";
    }

    public sealed class IsobusNet
    {
        internal readonly bool AllowWrite;
        public int Address { get; }
        internal IsobusNet(int address, bool allowWrite) { Address = address; AllowWrite = allowWrite; }
        public async Task<IsobusMember[]> Members() => (await CanLink.Ask("iso-members")).EnumerateArray().Select(m => new IsobusMember(m.GetProperty("address").GetInt32(), CanLink.Text(m, "text"),
            m.GetProperty("manufacturer").GetInt32(), m.GetProperty("identity").GetInt32(), m.GetProperty("function").GetInt32(), m.GetProperty("group").GetInt32(),
            CanLink.Text(m, "software"), CanLink.Text(m, "product"), m.GetProperty("self").GetBoolean()) { Net = this }).ToArray();
        /// <summary>Als Task Controller anmelden (horcht vorher bis zu 5 s, ob es schon einen gibt)</summary>
        public async Task StartTaskController() => await CanLink.Ask("iso-tc");
        /// <summary>Als Virtual Terminal anmelden (horcht vorher bis zu 5 s, ob es schon eines gibt)</summary>
        public async Task StartTerminal() => await CanLink.Ask("iso-vt");
        /// <summary>Was die Geräte gerade am Virtual Terminal zeigen</summary>
        public async Task<IsobusScreen[]> Screens() => (await CanLink.Ask("iso-screens")).EnumerateArray().Select(w =>
        {
            var a = w.GetProperty("address").GetInt32();
            return new IsobusScreen(a, w.GetProperty("mask").GetInt32(), w.GetProperty("alarm").GetBoolean(), CanLink.Text(w, "text"), w.GetProperty("controls").EnumerateArray().Select(c =>
                new IsobusControl(a, c.GetProperty("id").GetInt32(), CanLink.Text(c, "kind"), CanLink.Text(c, "text"), c.GetProperty("value") is { ValueKind: JsonValueKind.Number } v ? v.GetDouble() : double.NaN, c.GetProperty("enabled").GetBoolean()) { Net = this }).ToArray());
        }).ToArray();
        /// <summary>Geräte, die sich am Task Controller angemeldet haben</summary>
        public async Task<IsobusDevice[]> Devices() => (await CanLink.Ask("iso-devices")).EnumerateArray().Select(d =>
        {
            var a = d.GetProperty("address").GetInt32();
            return new IsobusDevice(a, CanLink.Text(d, "name"), d.GetProperty("values").EnumerateArray().Select(v => Value(v, a, v.GetProperty("settable").GetBoolean())).ToArray())
            {
                Net = this,
                Booms = d.GetProperty("booms").EnumerateArray().Select(b => new IsobusBoom(a, b.GetProperty("element").GetInt32(), CanLink.Text(b, "name"), b.GetProperty("auto").GetBoolean(),
                    b.GetProperty("sections").EnumerateArray().Select(s => new IsobusSection(s.GetProperty("nr").GetInt32(), CanLink.Text(s, "name"), s.GetProperty("width").GetDouble(), CanLink.Text(s, "state"))).ToArray()) { Net = this }).ToArray(),
            };
        }).ToArray();
        private static IsobusValue Value(JsonElement v, int address, bool settable) => new(address, v.GetProperty("element").GetInt32(), v.GetProperty("ddi").GetInt32(), CanLink.Text(v, "name"),
            v.GetProperty("value") is { ValueKind: JsonValueKind.Number } x ? x.GetDouble() : double.NaN, CanLink.Text(v, "unit"), settable);
        /// <summary>Jeder Prozesswert, den ein Gerät meldet</summary>
        public CanHandle OnValue(Action<IsobusValue> f) => OnValue(CanLink.Wrap(f));
        public CanHandle OnValue(Func<IsobusValue, Task> f) => CanLink.Watch("iso-on", f == null ? null : e => f(Value(e, e.GetProperty("address").GetInt32(), false)));
    }

    public static class Isobus
    {
        /// <summary>Am ISOBUS der Messung teilnehmen (Kanal und Adresse aus der Ansicht ISOBUS)</summary>
        public static async Task<IsobusNet> Join(string channel = "", bool allowWrite = false) => new((await CanLink.Ask("iso-join", ("ch", channel))).GetInt32(), allowWrite);
    }
}
