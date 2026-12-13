using System.Numerics;
using System.Text.Json;
using MatPerfekt.Compiler;
using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>
/// Schaltungssimulation Spice(...) (Api/Circuit.cs): Netzliste lesen, Analysen rechnen, Ergebnisse gegen die
/// analytische Lösung prüfen. Dateien (.cir, .include) liegen in einem Host im Speicher wie im Projektordner.
/// </summary>
[Collection("Host")]
public class SpiceTests
{
    private readonly Dictionary<string, string> files = new();
    private readonly List<(string Op, string Json)> calls = new();

    public SpiceTests()
    {
        Host.Call = (op, json) =>
        {
            calls.Add((op, json));
            if (op != "read-file") return "null";
            using var d = JsonDocument.Parse(json);
            var name = d.RootElement.GetProperty("name").GetString()!;
            return files.TryGetValue(name, out var t) ? JsonSerializer.Serialize(new { path = name, text = t })
                : JsonSerializer.Serialize(new { error = $"Datei \"{name}\" gibt es im Projekt nicht." });
        };
    }

    /// <summary>RC-Tiefpass, R = 1 kΩ, C = 1 µF: τ = 1 ms, Eckfrequenz 159,15 Hz</summary>
    private const string Rc = """
        RC-Tiefpass
        V1 in 0 PULSE(0 1 0 1n 1n 10m 20m) AC 1
        R1 in out 1k
        C1 out 0 1u
        .tran 10u 5m
        .ac dec 20 1 100k
        .meas tran vend FIND V(out) AT=5m
        .end
        """;

    [Fact]
    public void RcTiefpassSprungantwortWieAnalytisch()
    {
        var r = Spice(Rc);
        Assert.Equal("RC-Tiefpass", r.Title.Trim());
        var tran = r.Tran;
        Assert.Equal("t in s", tran.XName);
        Assert.Contains("V(out)", tran.Names);
        Assert.Contains("I(V1)", tran.Names);
        var y = tran["out"]; // kurz für V(out)
        double worst = 0;
        for (int i = 0; i < tran.X.Length; i++)
            if (tran.X[i] > 1e-5) worst = Math.Max(worst, Math.Abs(y[i] - (1 - Math.Exp(-(tran.X[i] - 1e-9) / 1e-3))));
        Assert.True(worst < 2e-3, $"größte Abweichung {worst}");
        Assert.Equal(1 - Math.Exp(-5), r.Meas["vend"], 3);
        // Strom der Quelle: SPICE zählt ihn in die Quelle hinein, beim Laden also negativ
        Assert.True(tran["I(V1)"].Skip(5).First() < 0);
    }

    [Fact]
    public void RcTiefpassFrequenzgang()
    {
        var ac = Spice(Rc).Ac;
        Assert.Equal("f in Hz", ac.XName);
        Assert.Equal(1, ac.X[0], 9);
        Assert.Equal(1e5, ac.X[^1], 3);
        double fc = 1 / (2 * Math.PI * 1e-3);
        int k = Array.FindIndex(ac.X, f => f >= fc);
        var h = ac.ComplexOf("out")[k];
        var exact = 1 / new Complex(1, ac.X[k] / fc);
        Assert.Equal(exact.Magnitude, h.Magnitude, 6);
        Assert.Equal(exact.Phase, h.Phase, 6);
        Assert.Equal(h.Magnitude, ac["V(out)"][k], 12); // Signals: Betrag
    }

    /// <summary>Modellnamen mit Ziffer vorn (2N3904 wie in LTspice) auch beim Transistor; der Lexer liest sie als Zahl</summary>
    [Fact]
    public void TransistormodellMitZifferVorn()
    {
        var r = Spice("""
            Emitterfolger
            V1 vcc 0 12
            V2 b 0 5
            Q1 vcc b e 2N3904
            R1 e 0 1k
            .model 2N3904 NPN(IS=6.734f BF=416.4)
            .op
            .end
            """);
        Assert.InRange(r.Op.Value("e"), 4.2, 4.4);
    }

    /// <summary>
    /// Herstellermodelle so lesen wie LTspice (aus Klaus' Sammlung spice-libs nachgebaut, die Dateien selbst liegen
    /// nicht im Repo): unbekannte Modellparameter (TRS1, T_MEASURED) nur als Warnung, FC=0 an der Diode,
    /// „TC=a b“ mit Leerzeichen, eine Zeile nur mit „)“ und ein Modell mit demselben Namen wie ein Bauteil.
    /// Geprüft gegen ngspice-42 mit den Originaldateien (gleiche Arbeitspunkte bis auf 0,03 %).
    /// </summary>
    [Fact]
    public void HerstellermodelleWieLtspice()
    {
        var r = Spice("""
            Herstellermodelle
            I1 0 a 10m
            D1 a 0 DX
            .model DX D(IS=390n RS=0.115 N=1.70 FC=0 TRS1=-0.005 T_MEASURED=25)
            V1 b 0 1
            R1 b 0 1k TC=1e-3 2e-5
            I2 0 c 1m
            X1 c 0 PAR
            .subckt PAR 1 2
            DBD 1 2 DBD
            .MODEL DBD D (
            + IS=1e-14
            )
            .ends
            .op
            .end
            """);
        Assert.InRange(r.Op.Value("a"), 0.44, 0.46);
        Assert.InRange(r.Op.Value("c"), 0.64, 0.67);
        Assert.Contains(r.Warnings, w => w.Contains("TRS1"));
        Assert.Contains(r.Warnings, w => w.Contains("T_MEASURED"));
    }

    [Fact]
    public void ArbeitspunktMitDiodeUndSpannungsteiler()
    {
        var r = Spice("""
            Arbeitspunkt
            V1 1 0 5
            R1 1 2 1k
            D1 2 0 DMOD
            R2 1 3 2k
            R3 3 0 3k
            .model DMOD D(IS=1e-14)
            .op
            .end
            """);
        var op = r.Op;
        Assert.Empty(op.X);
        Assert.Equal(3.0, op.Value("3"), 9);
        double ud = op.Value("2");
        Assert.InRange(ud, 0.6, 0.75);
        // Diodengleichung: (5 − U_D)/1k = I_S·(exp(U_D/U_T) − 1)
        // U_T = k·300,15 K/q
        double id = (5 - ud) / 1e3, model = 1e-14 * (Math.Exp(ud / 0.0258649) - 1);
        Assert.True(Math.Abs(id - model) < 1e-3 * id, $"{id} vs {model}");
        Assert.Contains("op: ", r.ToString());
    }

    [Fact]
    public void GleichstromkennlinieUndStep()
    {
        var r = Spice("""
            Kennlinie
            V1 in 0 0
            R1 in out {R}
            R2 out 0 1k
            .param R=1k
            .step param R list 1k 3k
            .dc V1 0 10 1
            .end
            """);
        var dc = r.Analyses.Where(a => a.Kind == "dc").ToList();
        Assert.Equal(2, dc.Count);
        Assert.Equal(11, dc[0].X.Length);
        Assert.Equal(10, dc[0].X[^1], 9);
        var halves = new[] { dc[0]["out"][^1], dc[1]["out"][^1] }.Order().ToArray();
        Assert.Equal(2.5, halves[0], 6); // R = 3k: 10 V · 1k/4k
        Assert.Equal(5.0, halves[1], 6);  // R = 1k
    }

    [Fact]
    public void DateiImProjektMitInclude()
    {
        files["schaltungen/teiler.cir"] = """
            Teiler aus Datei
            .include bauteile/last.inc
            V1 a 0 10
            R1 a b 1k
            X1 b LAST
            .op
            .end
            """;
        files["schaltungen/bauteile/last.inc"] = """
            .subckt LAST p
            R1 p 0 4k
            .ends LAST
            """;
        var r = Spice("schaltungen/teiler.cir");
        Assert.Equal(8.0, r.Op.Value("b"), 9);
        Assert.DoesNotContain(r.Op.Names, n => n.Contains('.')); // Knoten der Teilschaltung nicht
    }

    [Fact]
    public void FehlerMitZeilennummer()
    {
        var e = Assert.Throws<ArgumentException>(() => Spice("Titel\nV1 1 0 1\nR1 1 0 1k\n.tran 1u 1m\nQ7 1 2\n.end\n"));
        Assert.StartsWith("Spice: Fehler in der Netzliste", e.Message);
        Assert.Contains("Zeile", e.Message);
        Assert.Contains("keine Analyse", Assert.Throws<ArgumentException>(() => Spice("Titel\nV1 1 0 1\nR1 1 0 1k\n.end\n")).Message);
        Assert.Contains("gibt es im Projekt nicht", Assert.Throws<ArgumentException>(() => Spice("fehlt.cir")).Message);
        Assert.Contains("Vorhanden: V(1)", Assert.Throws<ArgumentException>(() => Spice("T\nV1 1 0 1\nR1 1 0 1k\n.op\n.end\n").Op["xyz"]).Message);
    }

    [Fact]
    public void PlotZeichnetTranUndBode()
    {
        Plot(Spice(Rc));
        var subplots = calls.Where(c => c.Op == "subplot").Select(c => c.Json).ToList();
        Assert.Equal(3, subplots.Count); // tran, |H| in dB, Phase
        var plots = calls.Where(c => c.Op == "plot").Select(c => JsonDocument.Parse(c.Json).RootElement).ToList();
        Assert.Equal(new[] { "V(in)", "V(out)", "V(in)", "V(out)", "V(in)", "V(out)" }, plots.Select(p => p.GetProperty("label").GetString()));
        var phase = plots[5].GetProperty("y").EnumerateArray().Select(v => v.GetDouble()).ToArray();
        Assert.InRange(phase[^1], -90, -88); // bei 100 kHz fast −90°
        Assert.Throws<ArgumentException>(() => Plot(Spice("T\nV1 1 0 1\nR1 1 0 1k\n.op\n.end\n")));
    }

    [Fact]
    public void LaeuftAlsSkript()
    {
        files["rc.cir"] = Rc;
        var printed = new List<string>();
        var result = new ScriptRunner().Run("""
            var r = Spice("rc.cir");
            Print($"{r.Meas["vend"]:F4}");
            Print(r.Tran.Names.Length);
            """, (op, json) => { if (op == "print") printed.Add(JsonSerializer.Deserialize<string>(json)!); return Host.Call(op, json); });
        Assert.True(result.Success, result.Error);
        Assert.Equal(new[] { "0.9933", "3" }, printed);
    }
}
