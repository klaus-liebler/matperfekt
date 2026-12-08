using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>
/// Block „Zustandsautomat“ (Stateflow-Teilmenge): Anfangszustand, Übergänge mit Bedingung, after(), Reihenfolge der
/// Aktionen (exit, Übergangsaktion, entry), höchstens ein Übergang je Schritt, Zwischenstufen des Solvers ändern nichts,
/// Fehler mit Zeile.
/// </summary>
[Collection("Host")]
public class StateChartTests
{
    private static SimBlockInstance B(string id, string type, (string, double)[]? p = null, string? code = null, string key = "Code") =>
        new() { Id = id, Type = type, P = (p ?? []).ToDictionary(x => x.Item1, x => x.Item2), V = new(), S = code == null ? new() : new() { [key] = code } };
    private static SimLine L(string from, string to, int fromPort = 0, int port = 0) => new() { From = new() { Block = from, Port = fromPort }, To = new() { Block = to, Port = port } };
    private static Dictionary<string, List<double>> Run(SimModel m) =>
        new Simulator(m, Library.Resolver()).Run().Recorded.ToDictionary(x => x.Id, x => x.Y);

    /// <summary>Eingang aus einer C#-Funktion von t, Automat mit ny Ausgängen und Zustandsnummer, alles aufgezeichnet</summary>
    private static Dictionary<string, List<double>> Chart(string input, string chart, int ny = 1, double stop = 8, string solver = "rk4", bool extra = false)
    {
        var blocks = new List<SimBlockInstance>
        {
            B("in", "CsFunction", [("Eingaenge", 0), ("Ausgaenge", 1)], input),
            B("sc", "StateChart", [("Eingaenge", 1), ("Ausgaenge", ny), ("Zustand_ausgeben", 1)], chart, "Diagramm"),
            B("rz", "ToWorkspace"),
        };
        var lines = new List<SimLine> { L("in", "sc"), L("sc", "rz", ny) };
        for (int i = 0; i < ny; i++) { blocks.Add(B($"r{i}", "ToWorkspace")); lines.Add(L("sc", $"r{i}", i)); }
        if (extra)
        {
            // ein Integrator im Modell: rk4 ruft Output in Zwischenstufen
            blocks.Add(B("int", "Integrator", [("Startwert", 0), ("Reset", 0)])); blocks.Add(B("ri", "ToWorkspace"));
            lines.Add(L("sc", "int")); lines.Add(L("int", "ri"));
        }
        return Run(new SimModel { StopTime = stop, Step = 0.1, Solver = solver, Blocks = [.. blocks], Lines = [.. lines] });
    }

    private const string Zweipunkt = """
        // Zweipunktregler mit Mindestlaufzeit
        var schaltungen = 0;
        Aus:
          entry: y1 = 0;
        Ein:
          entry: y1 = 1; schaltungen = schaltungen + 1;
          during: y2 = schaltungen;
        Aus -> Ein [u < 19]
        Ein -> Aus [u > 21 && after(5)]
        """;

    [Fact]
    public void ZweipunktreglerMitMindestlaufzeit()
    {
        // u = 18 bis 2 s, dann 22: Ein ab dem zweiten Schritt (t = 0,1), Aus erst nach 5 s im Zustand (t = 5,1)
        var r = Chart("y = t < 2 ? 18 : 22;", Zweipunkt, ny: 2);
        int At(double t) => (int)Math.Round(t / 0.1);
        Assert.Equal(0, r["r0"][0]);          // t = 0: nur der Anfangszustand
        Assert.Equal(1, r["rz"][0]);
        Assert.Equal(1, r["r0"][At(0.1)]);
        Assert.Equal(2, r["rz"][At(0.1)]);
        Assert.Equal(1, r["r0"][At(5.0)]);
        Assert.Equal(0, r["r0"][At(5.1)]);
        Assert.Equal(1, r["r1"][At(3)]);      // during: Zahl der Schaltungen
        Assert.Equal(2, r["rz"][At(5.0)]); Assert.Equal(1, r["rz"][At(8)]);
    }

    [Fact]
    public void ZwischenstufenDesSolversZaehlenNicht()
    {
        // during zählt je Hauptschritt einmal, auch mit rk4 und einem Integrator dahinter
        var r = Chart("y = 0;", """
            var n = 0;
            Z:
              during: n = n + 1; y = n;
            """, stop: 1, extra: true);
        Assert.Equal(0, r["r0"][0]);
        Assert.Equal(10, r["r0"][10]);
        // Integral von y (Treppe 0, 1, 2 …) mit rk4: Summe der Stufen · 0,1
        Assert.Equal(0.1 * (0 + 1 + 2 + 3 + 4 + 5 + 6 + 7 + 8 + 9), r["ri"][10], 9);
    }

    [Fact]
    public void RegelkreisHaeltDieAusgaengeInZwischenstufen()
    {
        // Heizung im Regelkreis mit rk4: Würde der Automat in den Zwischenstufen schalten, regelte er ohne Hysterese genau
        // auf 21 °C. Richtig ist ein Pendeln zwischen etwa 19 und 21 °C (plus Überschwingen durch die Mindestlaufzeit).
        var r = Run(new SimModel
        {
            StopTime = 300, Step = 0.1, Solver = "rk4",
            Blocks = [
                B("aussen", "Constant", [("Wert", 10)]), B("raum", "PT1", [("K", 15), ("T", 20)]), B("sum", "Sum", [("Vorzeichen2", 1), ("Vorzeichen3", 0)]),
                B("sc", "StateChart", [("Eingaenge", 1), ("Ausgaenge", 2), ("Zustand_ausgeben", 0)], Zweipunkt, "Diagramm"),
                B("rt", "ToWorkspace"), B("rn", "ToWorkspace")],
            Lines = [L("sc", "raum"), L("raum", "sum"), L("aussen", "sum", 0, 1), L("sum", "sc"), L("sum", "rt"), L("sc", "rn", 1)],
        });
        var th = r["rt"].Skip(1000).ToArray();
        Assert.InRange(th.Min(), 18.5, 19.05);
        Assert.InRange(th.Max(), 21.0, 23);
        Assert.True(r["rn"][^1] >= 4, $"Schaltungen {r["rn"][^1]}");
    }

    [Fact]
    public void ReihenfolgeDerAktionenUndPrioritaet()
    {
        // Ziffern anhängen: exit von A (1), Übergangsaktion (2), entry von B (3); der erste gültige Übergang gewinnt
        var r = Chart("y = 1;", """
            A:
              entry: y = 9;
              exit: y = y * 10 + 1;
            B:
              entry: y = y * 10 + 3;
            C:
              entry: y = 0;
            A -> B [u > 0] { y = y * 10 + 2; }
            A -> C [u > 0]
            """, stop: 0.3);
        Assert.Equal(9, r["r0"][0]);
        Assert.Equal(9123, r["r0"][1]);
        Assert.Equal(2, r["rz"][1]);
        Assert.Equal(9123, r["r0"][3]);   // B hat keinen Übergang: bleibt
    }

    [Fact]
    public void HoechstensEinUebergangJeSchrittUndSelbstuebergang()
    {
        // A -> B -> C ohne Bedingung: je Schritt ein Zustand weiter; C -> C nach 0,25 s setzt et zurück
        var r = Chart("y = 0;", """
            var k = 0;
            A:
            B:
            C:
              entry: k = k + 1; y = k;
            A -> B
            B -> C
            C -> C [after(0.25)]
            """, stop: 1);
        Assert.Equal([1, 2, 3, 3, 3], r["rz"].Take(5));
        // C betreten bei t = 0,2, dann alle 0,3 s (erster Schritt mit et ≥ 0,25): 0,2 → 0,5 → 0,8
        Assert.Equal(1, r["r0"][4]);
        Assert.Equal(2, r["r0"][5]);
        Assert.Equal(3, r["r0"][8]);
    }

    [Fact]
    public void FehlerMitZeile()
    {
        var e = Assert.Throws<SimulationException>(() => Chart("y = 0;", "A:\n  entry: y = 1;\nA -> X"));
        Assert.Equal("sc", e.BlockId);
        Assert.Contains("Zeile 3", e.Message);
        Assert.Contains("„X“", e.Message);
        e = Assert.Throws<SimulationException>(() => Chart("y = 0;", "A:\n  entry: y = z;"));
        Assert.Contains("Zeile 2", e.Message);
        Assert.Contains("'z'", e.Message);
        e = Assert.Throws<SimulationException>(() => Chart("y = 0;", "// nur ein Kommentar"));
        Assert.Contains("keinen Zustand", e.Message);
        e = Assert.Throws<SimulationException>(() => Chart("y = 0;", "A:\nA -> A [u > 0] y = 1;"));
        Assert.Contains("Unerwartet", e.Message);
    }

    [Fact]
    public void ZerlegtDenText()
    {
        var d = ChartDef.Parse(Zweipunkt);
        Assert.Equal(["Aus", "Ein"], d.States.Select(s => s.Name));
        Assert.Equal("u > 21 && after(5)", d.Transitions[1].Condition);
        Assert.Equal(9, d.Transitions[1].Line);
        Assert.Equal("schaltungen", d.Locals[0].Name);
        Assert.Single(d.States[1].During);
    }
}
