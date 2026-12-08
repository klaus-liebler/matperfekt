using System.Text.Json;
using MatPerfekt.Compiler;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>Check, CheckNear, CheckRange und die Bilanz am Ende des Laufs; dazu die Zeilenmeldungen von Live.</summary>
public class GraderTests
{
    private static (ScriptResult R, List<string> Printed, List<int> At) Run(string src, ScriptRunner? runner = null, bool live = false)
    {
        var printed = new List<string>();
        var at = new List<int>();
        int line = -1;
        string Call(string op, string json)
        {
            if (op == "at") line = int.Parse(json);
            if (op == "print") { printed.Add(JsonSerializer.Deserialize<string>(json)!); at.Add(line); }
            return "null";
        }
        runner ??= new ScriptRunner();
        return (live ? runner.Live(src, Call) : runner.Run(src, Call), printed, at);
    }

    [Fact]
    public void PruefungenMitGrundUndBilanz()
    {
        var (r, p, _) = Run("""
            var G = Tf(new[] { 1.0 }, new[] { 1.0, 3, 3, 1 });
            var m = Margin(G);
            Check("Strecke stabil", IsStable(G));
            CheckNear("Verstärkung", DcGain(G), 1);
            CheckRange("Phasenreserve ≥ 45°", m.Pm, 45, double.PositiveInfinity);
            CheckNear("Pole", new[] { -1.0, -1, -1 }, new[] { -1.0, -1, -1.1 }, 0.01);
            CheckNear("Länge", new[] { 1.0 }, new[] { 1.0, 2 });
            """);
        Assert.True(r.Success, r.Error);
        Assert.Equal("✓ Strecke stabil", p[0]);
        Assert.Equal("✓ Verstärkung", p[1]);
        Assert.Equal("✓ Phasenreserve ≥ 45°", p[2]); // |G| ≤ 1 für alle ω: Phasenreserve groß
        Assert.Equal("✗ Pole: Element 3: ist -1, erwartet -1.1 ± 0.01", p[3]);
        Assert.Equal("✗ Länge: 1 Werte, erwartet 2", p[4]);
        Assert.Equal("☑ Prüfungen: 3 von 5 bestanden", p[^1]);
        Assert.Equal(6, p.Count);
    }

    [Fact]
    public void BilanzNurEinmalUndJeLaufNeu()
    {
        var runner = new ScriptRunner();
        var (_, p, _) = Run("""
            var ok = CheckRange("x", 2, 0, 1);
            var (n, m) = CheckSummary();
            Print($"{ok} {n}/{m}");
            """, runner);
        Assert.Equal(["✗ x: ist 2, erlaubt [0, 1]", "☑ Prüfungen: 0 von 1 bestanden", "False 0/1"], p);
        // zweiter Lauf: Zähler wieder bei null, ohne Prüfung keine Bilanz
        Assert.Equal(["✓ y", "☑ Prüfungen: 1 von 1 bestanden"], Run("Check(\"y\", true);", runner).Printed);
        Assert.Equal(["1"], Run("Print(1);", runner).Printed);
        // NaN besteht nie
        Assert.StartsWith("✗ v: Element 2 ist NaN", Run("CheckNear(\"v\", new[] { 1.0, double.NaN }, new[] { 1.0, 2 });", runner).Printed[0]);
    }

    [Fact]
    public void LiveMeldetDieZeileVorJederAusgabe()
    {
        var (r, p, at) = Run("var a = 1;\nPrint(a);\n\nCheck(\"a\", a == 1);", live: true);
        Assert.True(r.Success, r.Error);
        Assert.Equal(["1", "✓ a", "☑ Prüfungen: 1 von 1 bestanden"], p);
        Assert.Equal([1, 3, 3], at);
    }
}
