using MatPerfekt.Compiler;
using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>
/// Systemzustand speichern und laden: Ein Lauf bis 3 s, gespeichert und ab dort fortgesetzt, liefert genau dieselben
/// Werte wie ein Lauf am Stück, auch mit Totzeit, Rauschen, diskreten Blöcken, Zustandsautomat, elementweisen
/// Blöcken und ode45. Parameter kommen aus dem Modell, nicht aus dem Zustand. Passt der Zustand nicht, gibt es eine klare Meldung.
/// </summary>
[Collection("Host")]
public class SimStateTests
{
    private static SimBlockInstance B(string id, string type, params (string Name, double Value)[] p) =>
        new() { Id = id, Type = type, P = p.ToDictionary(x => x.Name, x => x.Value) };
    private static SimLine L(string from, string to, int port = 0) => new() { From = new() { Block = from }, To = new() { Block = to, Port = port } };

    private const string Automat = """
        Aus:
          entry: y = 0;
        Ein:
          entry: y = 1;
        Aus -> Ein [u < 0.9]
        Ein -> Aus [u > 1.1 && after(0.5)]
        """;

    private static SimModel Model(double stop, string solver = "rk4", double kp = 2, string? init = null, bool save = false, double step = 0.01)
    {
        var chart = B("z", "StateChart", ("Eingaenge", 1), ("Ausgaenge", 1), ("Zustand_ausgeben", 0));
        chart.S = new() { ["Diagramm"] = Automat };
        return new()
        {
            StopTime = stop, Step = step, Solver = solver, RelTol = 1e-6, InitialState = init, SaveFinalState = save,
            Blocks =
            [
                B("w", "Step", ("Zeit", 1), ("Anfangswert", 0), ("Endwert", 1)), B("e", "Sum", ("Vorzeichen2", -1)),
                B("r", "PID", ("Struktur", 0), ("Kp", kp), ("I_aktiv", 1), ("Ki", 1), ("D_aktiv", 1), ("Kd", 0.2), ("N", 20), ("AntiWindup", 0)),
                B("d", "TransportDelay", ("Totzeit", 0.3), ("Anfangswert", 0)), B("g", "PT2", ("K", 1), ("D", 0.3), ("w0", 2)),
                B("n", "Noise", ("Standardabweichung", 0.1), ("Mittelwert", 0), ("Abtastzeit", 0.1), ("Startwert_Zufall", 5)),
                B("ud", "UnitDelay", ("Abtastzeit", 0.2), ("Anfangswert", 0)),
                B("m", "Mux", ("Eingaenge", 2)), B("pv", "PT1", ("K", 1), ("T", 0.4)),
                chart,
                B("s", "Scope", ("Eingaenge", 4)),
            ],
            Lines = [L("w", "e"), L("g", "e", 1), L("e", "r"), L("r", "d"), L("d", "g"), L("g", "s"),
                L("n", "ud"), L("ud", "s", 1), L("g", "m"), L("w", "m", 1), L("m", "pv"), L("pv", "s", 2), L("g", "z"), L("z", "s", 3)],
        };
    }

    private static (List<double> T, List<double>[] Y, Simulator Sim) Run(SimModel m)
    {
        var sim = new Simulator(m, Library.Resolver());
        var r = sim.Run();
        return (r.T, r.Scopes[0].Channels, sim);
    }

    [Theory]
    [InlineData("rk4")]
    [InlineData("euler")]
    [InlineData("ode45")]
    public void FortsetzenGleichtDemLaufAmStueck(string solver)
    {
        var whole = Run(Model(6, solver));
        var first = Run(Model(3, solver, save: true));
        var json = first.Sim.SaveState().ToJson();
        var rest = Run(Model(6, solver, init: json));
        Assert.Equal(3, rest.T[0], 12);
        Assert.Equal(301, rest.T.Count);           // 3 s bis 6 s mit 0,01 s, der Anfangspunkt eingeschlossen
        Assert.Equal(5, whole.Y.Length);           // g, Rauschen, zwei Elemente des PT1 (Vektor), Automat
        for (var c = 0; c < whole.Y.Length; c++)
            for (var k = 0; k < rest.T.Count; k++)
                Assert.True(whole.Y[c][300 + k] == rest.Y[c][k], $"{solver}, Kanal {c}, t = {rest.T[k]}: {whole.Y[c][300 + k]} ≠ {rest.Y[c][k]}");
        Assert.Contains(1.0, whole.Y[4]);          // der Automat hat geschaltet
    }

    [Fact]
    public void ZustandAlsJsonZurueckGleich()
    {
        var s = Run(Model(2)).Sim.SaveState();
        var back = SimState.Parse(s.ToJson());
        Assert.Equal(s.T, back.T);
        Assert.Equal(200, back.K);
        Assert.Equal(s.X, back.X);
        Assert.Equal(s.ToJson(), back.ToJson());
        Assert.Contains("\"line\"", s.ToJson());   // Ringpuffer der Totzeit ist dabei
    }

    [Fact]
    public void ParameterKommenAusDemModell()
    {
        // Gespeichert mit Kp = 2, weiter mit Kp = 5: Ab dem Zustand rechnet der Regler mit 5
        var json = Run(Model(3)).Sim.SaveState().ToJson();
        var same = Run(Model(6, init: json)).Y[0];
        var other = Run(Model(6, kp: 5, init: json)).Y[0];
        Assert.Equal(same[0], other[0]);           // Anfangspunkt: Zustände gleich
        Assert.NotEqual(same[^1], other[^1], 6);
        // Der Regler hat nach dem Laden Kp aus dem Modell (Bind nach dem Laden), sein Speicher (Integral) aus dem Zustand
        var sim = new Simulator(Model(6, kp: 5, init: json), Library.Resolver());
        sim.Advance();
        var pid = (System.Text.Json.Nodes.JsonObject)sim.SaveState().Blocks["r"]!["lanes"]![0]!;
        Assert.Equal(5, (double)pid["kp"]!);
    }

    [Fact]
    public void EigeneCsBloeckeMitSpeicher()
    {
        // Eigener Block mit privaten Feldern (Zähler, Liste, Hilfsobjekt): Der Kern findet sie ohne Zusatzcode
        var c = new BlockCompiler();
        var r = c.Compile("""
            public sealed class Spur { public double Summe; }
            [Block("Flanken")]
            public sealed class Flanken : Block
            {
                [Input] public double U;
                [Output] public double Y;
                private bool oben;
                private int zahl;
                private readonly List<double> zeiten = new();
                private readonly Spur spur = new();
                public override void Output(double t)
                {
                    if (U > 0.5 && !oben) { zahl++; zeiten.Add(t); }
                    oben = U > 0.5;
                    spur.Summe += U;
                    Y = zahl + 1e-3 * zeiten.Count + 1e-9 * spur.Summe;
                }
            }
            """);
        Assert.True(r.Success, string.Join("; ", r.Diagnostics.Select(d => d.Message)));
        var resolve = Library.Resolver(CustomBlock.Resolver(c));
        SimModel M(double stop, string? init = null) => new()
        {
            StopTime = stop, Step = 0.05, Solver = "rk4", InitialState = init, SaveFinalState = true,
            Blocks = [B("u", "Sine", ("Amplitude", 1), ("Frequenz_Hz", 0.7), ("Phase_rad", 0), ("Offset", 0)), B("f", "cs:Flanken"), B("s", "Scope", ("Eingaenge", 1))],
            Lines = [L("u", "f"), L("f", "s")],
        };
        var whole = new Simulator(M(8), resolve).Run().Scopes[0].Channels[0];
        var first = new Simulator(M(4), resolve); first.Run();
        var json = first.SaveState().ToJson();
        Assert.Contains("\"zeiten\"", json);
        var rest = new Simulator(M(8, json), resolve).Run().Scopes[0].Channels[0];
        Assert.Equal(whole.Skip(80), rest);
        Assert.True(whole[^1] >= 5);
    }

    [Fact]
    public void MeldetUnpassendenZustand()
    {
        var json = Run(Model(3)).Sim.SaveState().ToJson();
        var e = Assert.Throws<SimulationException>(() => Run(Model(6, init: json, step: 0.02)));
        Assert.Contains("Schrittweite muss gleich sein", e.Message);
        e = Assert.Throws<SimulationException>(() => Run(Model(2, init: json)));
        Assert.Contains("Stoppzeit", e.Message);
        var m = Model(6, init: json);
        m.Blocks = m.Blocks.Where(b => b.Id != "ud").ToArray();
        m.Lines = m.Lines.Where(l => l.From.Block != "ud" && l.To.Block != "ud").ToArray();
        e = Assert.Throws<SimulationException>(() => Run(m));
        Assert.Contains("Block ud gibt es nicht mehr", e.Message);
        e = Assert.Throws<SimulationException>(() => Run(Model(6, init: "{\"t\":1}")));
        Assert.Contains("Format", e.Message);
    }
}
