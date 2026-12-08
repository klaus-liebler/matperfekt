using MatPerfekt.Scripting;
using MatPerfekt.Simulation;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>
/// Fuzzy-Regler nach Mamdani (Fis im Skript, Block „Fuzzy-Regler“). Die Fuzzy Logic Toolbox ist lokal nicht vorhanden;
/// geprüft wird gegen Werte, die sich von Hand ergeben: Zugehörigkeitsfunktionen an Stützstellen, Defuzzifizierung
/// symmetrischer Flächen, Schwerpunkt einer Dreiecksfläche (gleiche Summenformel wie evalfis), Symmetrie, Gewichte,
/// „not“, Begrenzung der Eingänge, Text hin und zurück, Fehler mit Zeile und der Block gleich dem Skript.
/// </summary>
[Collection("Host")]
public class FuzzyTests
{
    private const string Linear = """
        // e → u, drei Regeln
        input e [-1 1]
          N trimf [-2 -1 0]
          Z trimf [-1 0 1]
          P trimf [0 1 2]
        output u [-1 1]
          N trimf [-2 -1 0]
          Z trimf [-1 0 1]
          P trimf [0 1 2]
        if e is N then u is N
        if e is Z then u is Z
        if e is P then u is P
        """;

    [Fact]
    public void ZugehoerigkeitsfunktionenAnStuetzstellen()
    {
        double[] x = [-1, 0, 0.5, 1, 2, 3];
        Assert.Equal([0, 0, 0.5, 1, 0.5, 0], Trimf(x, [0, 1, 3]).Select(v => Math.Round(v, 12)));
        Assert.Equal([0, 0.5, 0.75, 1, 1, 0], Trapmf(x, [-1, 1, 2, 3]).Select(v => Math.Round(v, 12)));
        Assert.Equal(Math.Exp(-0.5), Gaussmf([1], [1, 0])[0], 12);           // eine Standardabweichung neben der Mitte
        Assert.Equal(0.5, Evalmf([1], "gbellmf", 1, 2, 0)[0], 12);           // 1/(1+|x/a|^(2b)) bei x = a
        Assert.Equal(0.5, Evalmf([2], "sigmf", 3, 2)[0], 12);                // Wendepunkt bei c
        Assert.Equal(1, Evalmf([0], "trimf", 0, 0, 1)[0]);                   // senkrechte linke Flanke
        Assert.Throws<ArgumentException>(() => Evalmf([0], "trimf", 0, 1));
        Assert.Throws<ArgumentException>(() => Evalmf([0], "dreieck", 0, 1, 2));
    }

    [Fact]
    public void DefuzzifizierungEinerTrapezflaeche()
    {
        var x = Linspace(0, 10, 101);
        var mf = Trapmf(x, [2, 4, 6, 8]);
        Assert.Equal(5, Defuzz(x, mf, "centroid"), 9);
        Assert.Equal(5, Defuzz(x, mf, "bisector"), 9);
        Assert.Equal(5, Defuzz(x, mf, "mom"), 9);
        Assert.Equal(4, Defuzz(x, mf, "som"), 9);
        Assert.Equal(6, Defuzz(x, mf, "lom"), 9);
        Assert.Throws<ArgumentException>(() => Defuzz(x, new double[x.Length]));
    }

    [Fact]
    public void SchwerpunktEinerDreiecksflaeche()
    {
        // Eine Regel, voll erfüllt: die Ausgangsfläche ist das Dreieck [0 0 2] selbst. Schwerpunkt über 101 Stützstellen
        // wie evalfis: Σ x·μ / Σ μ (stetig wäre es 2/3)
        var f = Fis.Parse("input e [0 1]\n  A trimf [0 1 1]\noutput u [0 2]\n  D trimf [0 0 2]\nif e is A then u is D");
        var xs = Linspace(0, 2, 101);
        var mu = xs.Select(v => 1 - v / 2).ToArray();
        var expected = xs.Zip(mu, (a, b) => a * b).Sum() / mu.Sum();
        Assert.Equal(expected, f.Eval(1), 12);
        Assert.InRange(f.Eval(1), 2.0 / 3 - 0.01, 2.0 / 3);
        // halb erfüllt: min schneidet ab, prod skaliert (Schwerpunkt dann unverändert)
        f.ImplicationMethod = "prod";
        Assert.Equal(expected, f.Eval(0.5), 12);
    }

    [Fact]
    public void SymmetrischerReglerIstUngeradeUndMonoton()
    {
        var f = Fis.Parse(Linear);
        Assert.Equal(0, f.Eval(0), 12);
        var e = Linspace(-1, 1, 41);
        var u = f.Eval(e, "u");
        for (int i = 0; i < e.Length; i++) Assert.Equal(-u[i], u[e.Length - 1 - i], 9);
        for (int i = 1; i < e.Length; i++) Assert.True(u[i] >= u[i - 1] - 1e-12);
        Assert.True(f.Eval(1) > 0.5);
        // außerhalb des Bereichs zählt die Grenze
        Assert.Equal(f.Eval(1), f.Eval(5), 12);
        Assert.Equal(f.Eval(-1), f.Eval(-5), 12);
        Assert.Equal("Fuzzy-Regler fis: e (3) → u (3), 3 Regeln", f.ToString());
    }

    [Fact]
    public void AufbauSchrittweiseGleichText()
    {
        var f = Mamfis("lin")
            .AddInput("e", -1, 1).AddMF("e", "N", "trimf", -2, -1, 0).AddMF("e", "Z", "trimf", -1, 0, 1).AddMF("e", "P", "trimf", 0, 1, 2)
            .AddOutput("u", [-1, 1]).AddMF("u", "N", "trimf", -2, -1, 0).AddMF("u", "Z", "trimf", -1, 0, 1).AddMF("u", "P", "trimf", 0, 1, 2)
            .AddRule("e==N => u=N", "if e is Z then u is Z", "if e is P then u is P");
        var g = Fis.Parse(Linear);
        foreach (var e in Linspace(-1, 1, 17)) Assert.Equal(g.Eval(e), f.Eval(e), 12);
        // Text hin und zurück
        var h = Fis.Parse(f.ToText());
        Assert.Equal("lin", h.Name);
        Assert.Equal(f.Rules, h.Rules);
        foreach (var e in Linspace(-1, 1, 17)) Assert.Equal(f.Eval(e), h.Eval(e), 12);
    }

    [Fact]
    public void ZweiEingaengeNotUndGewichte()
    {
        var f = Fis.Parse("""
            and prod
            input a [0 1]
              H trimf [0 1 1]
            input b [0 1]
              H trimf [0 1 1]
            output u [0 1]
              L trimf [0 0 0.5]
              G trimf [0.5 1 1]
            if a is H and b is H then u is G
            if a is not H then u is L (0.5)
            """);
        Assert.Equal([0.6 * 0.8, 0.4 * 0.5], f.RuleFiring(0.6, 0.8).Select(v => Math.Round(v, 12)));
        Assert.Equal(["if a is H and b is H then u is G", "if a is not H then u is L (0.5)"], f.Rules);
        // a = 1, b = 1: nur die erste Regel, Fläche = Dreieck G
        Assert.True(f.Eval(1, 1) > 0.8);
        // a = 0: nur die zweite Regel mit halbem Gewicht, Fläche = abgeschnittenes L
        Assert.True(f.Eval(0, 1) < 0.25);
        Assert.Throws<ArgumentException>(() => f.Eval(1));
    }

    [Fact]
    public void KeineRegelGreiftGibtBereichsmitte()
    {
        var f = Fis.Parse("input e [0 10]\n  A trimf [0 1 2]\noutput u [2 6]\n  B trimf [2 3 4]\nif e is A then u is B");
        Assert.Equal(4, f.Eval(9), 12);
    }

    [Fact]
    public void FehlerMitZeile()
    {
        var e = Assert.Throws<ArgumentException>(() => Fis.Parse("input e [-1 1]\n  N trimf [-2 -1 0]\n  Z dreieck [1 2 3]"));
        Assert.Contains("Zeile 3", e.Message);
        e = Assert.Throws<ArgumentException>(() => Fis.Parse(Linear.Replace("u is P\n", "u is Q\n").Replace("e is P then u is P", "e is P then u is Q")));
        Assert.Contains("Q", e.Message);
        e = Assert.Throws<ArgumentException>(() => Fis.Parse("input e [1 -1]"));
        Assert.Contains("leer", e.Message);
        e = Assert.Throws<ArgumentException>(() => Fis.Parse(Linear + "\nif e is N or e is P then u is Z"));
        Assert.Contains("zweimal", e.Message);
        e = Assert.Throws<ArgumentException>(() => Mamfis().AddInput("e", 0, 1).AddMF("x", "A", "trimf", 0, 0, 1));
        Assert.StartsWith("Fis:", e.Message);
        Assert.Throws<ArgumentException>(() => { Mamfis().DefuzzificationMethod = "median"; });
    }

    [Fact]
    public void BlockRechnetWieDasSkript()
    {
        // Rampe e = t − 1 von −1 bis 1 in den Block, Ausgang gleich Fis.Eval
        var text = Linear;
        var model = new SimModel
        {
            StopTime = 2, Step = 0.05, Solver = "rk4",
            Blocks =
            [
                new() { Id = "in", Type = "CsFunction", P = new() { ["Eingaenge"] = 0, ["Ausgaenge"] = 1 }, S = new() { ["Code"] = "y = t - 1;" } },
                new() { Id = "fz", Type = "FuzzyLogic", S = new() { ["Regler"] = text } },
                new() { Id = "r", Type = "ToWorkspace" },
            ],
            Lines = [new() { From = new() { Block = "in" }, To = new() { Block = "fz" } }, new() { From = new() { Block = "fz" }, To = new() { Block = "r" } }],
        };
        var y = new Simulator(model, Library.Resolver()).Run().Recorded.Single(x => x.Id == "r").Y;
        var f = Fis.Parse(text);
        for (int k = 0; k < y.Count; k++) Assert.Equal(f.Eval(k * 0.05 - 1), y[k], 9);
    }

    [Fact]
    public void BlockPortsAusDemText()
    {
        var b = new FuzzyBlockProbe();
        var two = "input a [0 1]\n  H trimf [0 1 1]\ninput b [0 1]\n  H trimf [0 1 1]\noutput u [0 1]\n  G trimf [0 1 1]\noutput v [0 1]\n  G trimf [0 1 1]\noutput w [0 1]\n  G trimf [0 1 1]\nif a is H then u is G, v is G, w is G";
        Assert.Equal((2, 3), b.Ports(two));
        Assert.Equal((1, 1), b.Ports(""));
        var e = Assert.Throws<SimulationException>(() => new Simulator(new SimModel
        {
            StopTime = 1, Step = 0.1,
            Blocks = [new() { Id = "c", Type = "Constant", P = new() { ["Wert"] = 0 } }, new() { Id = "fz", Type = "FuzzyLogic", S = new() { ["Regler"] = "input e [0 1]\n  A trimf [0 1 1]" } }],
            Lines = [new() { From = new() { Block = "c" }, To = new() { Block = "fz" } }],
        }, Library.Resolver()).Run());
        Assert.Contains("output", e.Message);
    }

    private sealed class FuzzyBlockProbe
    {
        public (int, int) Ports(string text)
        {
            var r = new Resolved { S = new() { ["Regler"] = text } };
            var b = Library.Resolver()("FuzzyLogic")!;
            return (b.Inputs(r), b.Outputs(r));
        }
    }
}
