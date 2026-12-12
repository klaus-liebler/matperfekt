// Verbindung der Skripte zur laufenden CAN-Messung (docs/can-skripte.md). Gegenseite: web/src/can/script-link.ts.
// Das Skript schickt Aufträge (Host.Call("can", [...])) und läuft zu Ende oder bis zu einem await; Antworten, Botschaften
// und Takte kommen später gebündelt über Dispatch. Damit geht alles ohne Threads.
#nullable disable
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;

namespace MatPerfekt.Scripting
{
    /// <summary>Die Messung wurde gestoppt, während das Skript auf etwas wartete</summary>
    public sealed class CanStoppedException : Exception { public CanStoppedException() : base("Messung gestoppt") { } }

    /// <summary>Laufender Rückruf (Every, OnReceive …); Stop() beendet ihn</summary>
    public sealed class CanHandle
    {
        private Action stop;
        internal CanHandle(Action stop) { this.stop = stop; }
        public void Stop() { stop?.Invoke(); stop = null; }
    }

    /// <summary>Gegenstelle der App; Skripte nehmen Can, CanOpen, Obd, Uds und Isobus</summary>
    public static class CanLink
    {
        internal sealed record Channel(string Name, int Bitrate, int DataBitrate, bool ListenOnly, bool TxLocked, bool Connected);
        internal sealed class Receiver { public string Ch; public uint? Id; public uint? Mask; public bool? Extended; public Func<CanFrame, Task> Call; }

        internal static Channel[] Channels = [];
        internal static bool Open, Running;
        internal static readonly Dictionary<string, Dbc[]> Databases = new();
        private static readonly Dictionary<int, TaskCompletionSource<JsonElement>> asks = new();
        private static readonly Dictionary<int, Func<JsonElement, Task>> watches = new();
        private static readonly List<Receiver> receivers = new();
        private static int ids;
        private static List<string> batch;
        private static Exception failed;

        /// <summary>Neues Skript: alles vergessen. json: Zustand der Messung mit den DBCs der Kanäle</summary>
        public static void Start(string json)
        {
            Clear();
            Update(json);
        }
        /// <summary>Alle Rückrufe und offenen Anfragen vergessen</summary>
        public static void Clear() { asks.Clear(); watches.Clear(); receivers.Clear(); failed = null; batch = null; }

        /// <summary>Befehl neben einem laufenden Skript: nur den Zustand der Messung übernehmen</summary>
        public static void Update(string json)
        {
            using var doc = JsonDocument.Parse(json);
            Databases.Clear();
            State(doc.RootElement);
        }

        private static void State(JsonElement s)
        {
            Open = s.GetProperty("open").GetBoolean();
            Running = s.GetProperty("running").GetBoolean();
            var list = s.GetProperty("channels").EnumerateArray().ToArray();
            Channels = list.Select(c => new Channel(c.GetProperty("name").GetString(), c.GetProperty("bitrate").GetInt32(), c.GetProperty("dataBitrate").GetInt32(),
                c.GetProperty("listenOnly").GetBoolean(), c.GetProperty("txLocked").GetBoolean(), c.GetProperty("connected").GetBoolean())).ToArray();
            foreach (var c in list)
                if (c.TryGetProperty("dbc", out var d)) Databases[c.GetProperty("name").GetString()] = d.EnumerateArray().Select(x => Dbc.Parse(x.GetString())).ToArray();
        }

        /// <summary>Wartet das Skript noch auf eine Antwort?</summary>
        public static bool Waiting => asks.Count > 0;
        /// <summary>Wartet es oder hat es Rückrufe?</summary>
        public static int Orders => ids;
        public static bool Active => asks.Count + watches.Count + receivers.Count > 0;

        internal static Channel Find(string name)
        {
            NeedOpen();
            if (string.IsNullOrEmpty(name)) return Channels.FirstOrDefault() ?? throw new InvalidOperationException("Die Messung hat keinen Kanal");
            return Channels.FirstOrDefault(c => c.Name == name)
                ?? throw new ArgumentException($"Kanal „{name}“ gibt es nicht. Vorhanden: {string.Join(", ", Channels.Select(c => c.Name))}");
        }
        private static void NeedOpen() { if (!Open) throw new InvalidOperationException("Keine CAN-Messung offen (Start ▸ CAN-Messung)"); }

        internal static void Post(string op, params (string Key, object Value)[] args)
        {
            var d = new Dictionary<string, object> { ["op"] = op };
            foreach (var (k, v) in args) d[k] = v;
            var json = Ui.ToJson(d);
            if (batch != null) batch.Add(json); else Host.Call("can", "[" + json + "]");
        }

        internal static Task<JsonElement> Ask(string op, params (string Key, object Value)[] args)
        {
            NeedOpen();
            var id = ++ids;
            var t = asks[id] = new TaskCompletionSource<JsonElement>();
            Post(op, [.. args, ("id", id)]);
            return t.Task;
        }

        internal static CanHandle Watch(string op, Func<JsonElement, Task> call, params (string Key, object Value)[] args)
        {
            if (call == null) throw new ArgumentNullException(nameof(call));
            NeedOpen();
            var id = ++ids;
            watches[id] = call;
            Post(op, [.. args, ("id", id)]);
            return new CanHandle(() => { if (watches.Remove(id)) Post("off", ("id", id)); });
        }

        internal static CanHandle Receive(Receiver r)
        {
            if (r.Call == null) throw new ArgumentNullException("f");
            ids++; receivers.Add(r); Filters();
            return new CanHandle(() => { if (receivers.Remove(r)) Filters(); });
        }
        private static void Filters() => Post("filter", ("list", receivers.Select(r =>
        {
            var d = new Dictionary<string, object> { ["ch"] = r.Ch };
            if (r.Id is { } id) d["id"] = (long)id;
            if (r.Mask is { } mask) d["mask"] = (long)mask;
            if (r.Extended is { } x) d["ext"] = x;
            return d;
        }).ToArray()));

        internal static Func<T, Task> Wrap<T>(Action<T> f) => f == null ? null : x => { f(x); return Task.CompletedTask; };

        /// <summary>Async-Rückrufe laufen neben dem Skript; ihr Fehler beendet es wie ein Fehler im Skript selbst</summary>
        private static void Run(Func<Task> f)
        {
            var t = f();
            if (t == null || t.IsCompletedSuccessfully) return;
            t.ContinueWith(x => failed ??= x.Exception?.InnerException ?? new OperationCanceledException(), TaskContinuationOptions.NotOnRanToCompletion | TaskContinuationOptions.ExecuteSynchronously);
        }

        /// <summary>
        /// Bündel der App: {"state": …, "frames": [[t, id, merker, kanal, hex]], "events": [{"id", "ok"} | {"id", "error"}]}.
        /// Wirft, wenn ein Rückruf einen Fehler hatte
        /// </summary>
        public static void Dispatch(string json)
        {
            batch = [];
            try
            {
                using var doc = JsonDocument.Parse(json);
                var r = doc.RootElement;
                if (r.TryGetProperty("state", out var s)) State(s);
                foreach (var f in r.GetProperty("frames").EnumerateArray())
                {
                    if (failed != null) break;
                    var frame = Frame(f);
                    foreach (var x in receivers.ToArray())
                    {
                        if (failed != null) break;
                        if (!receivers.Contains(x) || x.Ch != frame.Channel || (x.Extended is { } e && e != frame.Extended)) continue;
                        if (x.Id is { } id && ((frame.Id ^ id) & (x.Mask ?? 0x1FFFFFFF)) != 0) continue;
                        Run(() => x.Call(frame));
                    }
                }
                foreach (var e in r.GetProperty("events").EnumerateArray())
                {
                    if (failed != null) break;
                    var id = e.GetProperty("id").GetInt32();
                    var error = e.TryGetProperty("error", out var m) ? m.GetString() : null;
                    if (asks.Remove(id, out var ask))
                    {
                        // Das Skript läuft hier weiter, bis zum nächsten await
                        if (error == null) ask.SetResult(e.GetProperty("ok").Clone());
                        else ask.SetException(e.TryGetProperty("stopped", out _) ? new CanStoppedException() : new InvalidOperationException(error));
                    }
                    else if (watches.TryGetValue(id, out var call))
                    {
                        if (error != null) { watches.Remove(id); failed = new InvalidOperationException(error); break; }
                        var ok = e.GetProperty("ok").Clone();
                        Run(() => call(ok));
                    }
                }
                if (failed != null) System.Runtime.ExceptionServices.ExceptionDispatchInfo.Throw(failed);
            }
            finally
            {
                var list = batch;
                batch = null;
                failed = null;
                if (list.Count > 0) Host.Call("can", "[" + string.Join(",", list) + "]");
            }
        }

        internal static CanFrame Frame(JsonElement f)
        {
            var flags = f[2].GetInt32();
            return new CanFrame(f[0].GetDouble(), f[1].GetUInt32(), (flags & 1) != 0, Convert.FromHexString(f[4].GetString()))
            { Channel = f[3].GetString(), Remote = (flags & 2) != 0, Sent = (flags & 4) != 0, Fd = (flags & 8) != 0, Brs = (flags & 16) != 0, IsError = (flags & 32) != 0 };
        }
        internal static string Text(JsonElement e, string key) => e.GetProperty(key).GetString();
    }
}
