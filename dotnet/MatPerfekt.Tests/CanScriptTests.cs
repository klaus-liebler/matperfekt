using System.Text.Json;
using MatPerfekt.Compiler;
using MatPerfekt.Scripting;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>Skripte an der CAN-Messung (Api/CanLink.cs, Api/CanBus.cs): await, Rückrufe, Fehler, Workspace. Die App-Seite prüft web/test/can-script.test.ts.</summary>
public class CanScriptTests
{
    private const string State = """{"open":true,"running":true,"channels":[{"name":"can0","bitrate":500000,"dataBitrate":0,"listenOnly":false,"txLocked":false,"connected":true,"dbc":["BO_ 256 Motor: 8 M\n SG_ Drehzahl : 0|16@1+ (0.25,0) [0|16383.75] \"1/min\" M\n"]},{"name":"hoert","bitrate":500000,"dataBitrate":0,"listenOnly":true,"txLocked":false,"connected":true,"dbc":[]}]}""";

    private sealed class App
    {
        public readonly ScriptRunner Runner = new();
        public readonly List<JsonElement> Ops = [];
        public readonly List<string> Prints = [];
        public string Vars = "";
        public string Call(string op, string json)
        {
            if (op == "can") Ops.AddRange(JsonDocument.Parse(json).RootElement.EnumerateArray().Select(e => e.Clone()));
            if (op == "print") Prints.Add(JsonSerializer.Deserialize<string>(json)!);
            if (op == "vars") Vars = json;
            return "null";
        }
        public ScriptResult Run(string src, string state = State) { Runner.CanStart(state, true); return Runner.Run(src, Call); }
        public CanResult Send(string events = "", string frames = "") => Runner.CanDispatch($$"""{"frames":[{{frames}}],"events":[{{events}}]}""", Call);
        public JsonElement Op(string name) => Ops.Last(o => o.GetProperty("op").GetString() == name);
        public CanResult Answer(string op, string ok = "null") => Send($$"""{"id":{{Op(op).GetProperty("id").GetInt32()}},"ok":{{ok}}}""");
    }

    private static ScriptResult Ok(ScriptResult r) { Assert.True(r.Success, r.Error + string.Join("; ", r.Diagnostics.Select(d => d.Message))); return r; }

    [Fact]
    public void AwaitContinuesWithTheAnswerAndVariablesReachTheWorkspace()
    {
        var a = new App();
        var r = Ok(a.Run("var x = 1.0;\nawait Can.Wait(100);\nx = 2;\nvar v = await Can.Signal(\"Motor.Drehzahl\");\nPrint($\"{x} {v}\");\nvar z = x + v;"));
        Assert.True(r.Pending);
        Assert.Empty(a.Prints);
        Assert.Null(a.Answer("wait").Error);
        Assert.Null(a.Answer("signal", "40.5").Error);
        Assert.Equal(["2 40.5"], a.Prints);
        Assert.Contains("\"z\"", a.Vars);
        Assert.True(a.Runner.Command("Print(z + x);", a.Call).Success);
        Assert.Equal("44.5", a.Prints[^1]);
    }

    [Fact]
    public void CommandsBetweenBundlesKeepTheirVariables()
    {
        var a = new App();
        Ok(a.Run("var n = 1;"));
        Ok(a.Run("var m = n;\nawait Can.Wait(1);\nvar late = 7;"));
        Ok(a.Runner.Command("n = 5;", a.Call));
        Assert.Null(a.Answer("wait").Error);
        Ok(a.Runner.Command("Print($\"{n} {m} {late}\");", a.Call));
        Assert.Equal("5 1 7", a.Prints[^1]);
    }

    [Fact]
    public void AwaitInACommandRunsBesideTheScript()
    {
        var a = new App();
        Ok(a.Run("await Can.Wait(1);\nvar one = 1;"));
        var first = a.Op("wait").GetProperty("id").GetInt32();
        a.Runner.CanStart(State, false);
        Ok(a.Runner.Command("await Can.Wait(2); var two = 2;", a.Call));
        Assert.Null(a.Answer("wait").Error);
        Assert.Null(a.Send($$"""{"id":{{first}},"ok":null}""").Error);
        Ok(a.Runner.Command("Print(one + two);", a.Call));
        Assert.Equal("3", a.Prints[^1]);
    }

    [Fact]
    public void ReceiversFilterAndSendInOneBundle()
    {
        var a = new App();
        var r = Ok(a.Run("""
            var bus = Can.Bus("can0");
            byte n = 0;
            bus.OnReceive(0x10, f => bus.Send(new CanFrame(0x321, f.Data[0], n++)));
            bus.OnReceive("Motor", s => Print(s["Drehzahl"]));
            var h = bus.OnReceive(0x700, 0x7F0, f => Print(f));
            """));
        Assert.False(r.Pending);
        a.Ops.Clear();
        Assert.Null(a.Send(frames: """[0.1,16,0,"can0","AB"],[0.2,16,0,"hoert","AB"],[0.3,256,0,"can0","A00F000000000000"],[0.4,1797,0,"can0","01"],[0.5,16,1,"can0","AC"],[0.6,16,0,"can0","AD"]""").Error);
        Assert.Equal(["1000", "705#01"], a.Prints);
        Assert.Equal(["AB00", "AD01"], a.Ops.Select(o => o.GetProperty("frame")[3].GetString()));
        a.Runner.CanEnd(a.Call);
        Assert.True(a.Runner.Command("Print(n);", a.Call).Success); // Wert, den die Rückrufe zuletzt gesetzt haben
        Assert.Equal("2", a.Prints[^1]);
        Assert.Null(a.Send(frames: """[1,16,0,"can0","AB"]""").Error);
    }

    [Fact]
    public void CommandsSeeWhatCallbacksChanged()
    {
        var a = new App();
        Ok(a.Run("var n = 0;\nvar fest = 1;\nCan.Every(10, () => n++);"));
        for (var i = 0; i < 3; i++) Assert.Null(a.Answer("every").Error);
        a.Runner.CanStart(State, false);
        Ok(a.Runner.Command("Print(n); fest = 9;", a.Call));
        Assert.Null(a.Answer("every").Error);
        a.Runner.CanStart(State, false);
        Ok(a.Runner.Command("Print(n * 10 + fest);", a.Call));
        Assert.Equal(["3", "49"], a.Prints);
    }

    [Fact]
    public void EveryStopsAndTicks()
    {
        var a = new App();
        Ok(a.Run("int k = 0;\nCanHandle h = null;\nh = Can.Every(10, () => { k++; Print(k); if (k == 2) h.Stop(); });"));
        var id = a.Op("every").GetProperty("id").GetInt32();
        for (var i = 0; i < 3; i++) Assert.Null(a.Send($$"""{"id":{{id}},"ok":null}""").Error);
        Assert.Equal(["1", "2"], a.Prints);
        Assert.Equal(id, a.Op("off").GetProperty("id").GetInt32());
    }

    [Fact]
    public void ErrorsNameTheLine()
    {
        var a = new App();
        Ok(a.Run("await Can.Wait(1);\nvar q = new double[1];\nPrint(q[3]);"));
        var e = a.Answer("wait");
        Assert.Contains("IndexOutOfRange", e.Error);
        Assert.Equal(2, e.Line);
        Assert.False(e.Stopped);

        Ok(a.Run("Can.Bus(\"can0\").OnReceive(0x10, async f => {\n  await Can.Wait(5);\n  throw new Exception(\"kaputt\");\n});"));
        Assert.Null(a.Send(frames: """[0.1,16,0,"can0","AB"]""").Error);
        Assert.Contains("kaputt", a.Answer("wait").Error);
    }

    [Fact]
    public void ErrorsOfTheAppCanBeCaught()
    {
        var a = new App();
        Ok(a.Run("try { await Can.SaveTrace(\"x.asc\"); } catch (InvalidOperationException e) { Print(e.Message); }"));
        Assert.Null(a.Send($$"""{"id":{{a.Op("save-trace").GetProperty("id").GetInt32()}},"error":"leer"}""").Error);
        Assert.Equal(["leer"], a.Prints);
        Ok(a.Run("await Can.Wait(1);"));
        Assert.True(a.Send($$"""{"id":{{a.Op("wait").GetProperty("id").GetInt32()}},"error":"x","stopped":true}""").Stopped);
    }

    [Theory]
    [InlineData("Can.Bus(\"hoert\").Send(0x10, 1);", "hört nur mit")]
    [InlineData("Can.Bus(\"can9\");", "Vorhanden: can0, hoert")]
    [InlineData("Can.Bus().Send(new CanFrame(0x10, new byte[12]));", "klassisch")]
    [InlineData("Can.Bus().Send(new CanFrame(0, 0x800, false, []));", "zu groß")]
    [InlineData("Can.Bus().OnReceive(\"Lenkung\", s => { });", "steht in keiner DBC")]
    [InlineData("Can.Every(1, () => { });", "ab 5 ms")]
    [InlineData("await System.Threading.Tasks.Task.Delay(60000);", "await Can.Wait")]
    public void MistakesAreExplained(string src, string text)
    {
        var r = new App().Run(src);
        Assert.False(r.Success);
        Assert.Contains(text, r.Error);
    }

    [Fact]
    public void WithoutMeasurementTheScriptSaysSo()
    {
        var r = new App().Run("await Can.Wait(1);", """{"open":false,"running":false,"channels":[]}""");
        Assert.Contains("Keine CAN-Messung offen", r.Error);
        r = new App().Run("Can.Bus().Send(1, 2);", State.Replace("\"running\":true", "\"running\":false"));
        Assert.Contains("Erst die Messung starten", r.Error);
    }

    [Fact]
    public void ValuesOfTheProtocols()
    {
        var a = new App();
        Ok(a.Run("""
            var node = CanOpen.Connect("can0").Node(0x20);
            double v = await node.Sdo.Read(0x1017);
            Print(v);
            var raw = await node.Sdo.Read(0x1018, 1);
            Print($"{raw} {raw.Bytes.Length}");
            double bad = raw;
            """));
        Assert.Null(a.Answer("co-read", """{"data":"E803","value":1000,"text":"1000"}""").Error);
        Assert.Contains("LoadEds", a.Answer("co-read", """{"data":"01020304","value":null,"text":"01 02 03 04"}""").Error);
        Assert.Equal(["1000", "01 02 03 04 4"], a.Prints);
    }

    [Fact]
    public void AscLog()
    {
        // Zeilen im Aufbau, den python-can schreibt
        var f = CanLog.ParseAsc("""
            date Sat Dec 12 10:00:00.000 2026
            base hex  timestamps absolute
            no internal events logged
            Begin Triggerblock Sat Dec 12 10:00:00.000 2026
               0.000000 Start of measurement
               1.500000 1  123             Rx   d 3 01 AB FF
               1.600000 2  18DA00F1x       Tx   d 0
               1.700000 1  7FF             Rx   r
               1.750000 1  ErrorFrame
               1.800000 CANFD   1 Rx        321                                   1 0 9 12 00 01 02 03 04 05 06 07 08 09 0A 0B        0    0     3000        0        0        0        0        0
               1.900000 CANFD   2 Tx        322  Name 0 0 2  2 01 02 0 0 1000 0 0 0 0 0
               2.000000 1  Statistic: D 0 R 0 XD 0 XR 0 E 0 O 0 B 0.00%
            End TriggerBlock
            """);
        Assert.Equal(["123#01ABFF", "18DA00F1#", "7FF#R", "000#", "321##1000102030405060708090A0B", "322##00102"], f.Select(x => x.ToString()));
        Assert.Equal([0, 0.1, 0.2, 0.25, 0.3, 0.4], f.Select(x => Math.Round(x.T, 6)));
        Assert.Equal(["1", "2", "1", "1", "1", "2"], f.Select(x => x.Channel));
        Assert.True(f[1].Sent && f[2].Remote && f[3].IsError && f[4].Brs && !f[5].Brs);
        Assert.Equal("064#0A", CanLog.ParseAsc("base dec timestamps relative\n 0.5 1 100 Rx d 1 10\n 0.5 1 100 Rx d 1 11")[0].ToString());
        Assert.Equal(0.5, CanLog.ParseAsc("base dec timestamps relative\n 0.5 1 100 Rx d 1 10\n 0.5 1 100 Rx d 1 11")[1].T);
        Assert.Contains("Zeile 1", Assert.Throws<ArgumentException>(() => CanLog.ParseAsc(" 0.5 1 100 Rx d 4 10")).Message);
    }

    [Fact]
    public void CandumpKeepsChannelAndFd()
    {
        var f = CanLog.Parse("(1.0) can0 123##1AABB\n(1.1) can1 123#R\n123#01");
        Assert.Equal(["can0", "can1", ""], f.Select(x => x.Channel));
        Assert.True(f[0].Fd && f[0].Brs && f[1].Remote);
        Assert.Equal(["123##1AABB", "123#R", "123#01"], f.Select(x => x.ToString()));
    }
}
