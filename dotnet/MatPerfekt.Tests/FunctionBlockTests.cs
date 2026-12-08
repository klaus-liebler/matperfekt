using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>
/// Block „C#-Funktion“: Code direkt im Block (wie MATLAB Function). Rechnet im Regelkreis, mit mehreren Ein- und Ausgängen,
/// ohne Eingang als Quelle über t; Übersetzungs- und Laufzeitfehler erscheinen am Block mit Zeile.
/// </summary>
[Collection("Host")]
public class FunctionBlockTests
{
    private static SimBlockInstance B(string id, string type, (string, double)[]? p = null, Dictionary<string, double[]>? v = null, string? code = null) =>
        new() { Id = id, Type = type, P = (p ?? []).ToDictionary(x => x.Item1, x => x.Item2), V = v ?? new(), S = code == null ? new() : new() { ["Code"] = code } };
    private static SimLine L(string from, string to, int fromPort = 0, int port = 0) => new() { From = new() { Block = from, Port = fromPort }, To = new() { Block = to, Port = port } };
    private static Dictionary<string, List<double>> Run(SimModel m) =>
        new Simulator(m, Library.Resolver()).Run().Recorded.ToDictionary(x => x.Id, x => x.Y);

    [Fact]
    public void ZweiEingaengeZweiAusgaenge()
    {
        var r = Run(new SimModel
        {
            StopTime = 1, Step = 0.1, Solver = "rk4",
            Blocks = [
                B("a", "Clock"), B("b", "Constant", [("Wert", 3)]),
                B("f", "CsFunction", [("Eingaenge", 2), ("Ausgaenge", 2)], code: """
                    // Betrag und Winkel eines Zeigers
                    y1 = Sqrt(u1 * u1 + u2 * u2);
                    y2 = Atan2(u2, u1);
                    if (t > 0.55) return;   // früher Rücksprung: die Ausgänge gelten trotzdem
                    """),
                B("r1", "ToWorkspace"), B("r2", "ToWorkspace")],
            Lines = [L("a", "f"), L("b", "f", 0, 1), L("f", "r1"), L("f", "r2", 1)],
        });
        for (int k = 0; k < r["r1"].Count; k++)
        {
            double t = 0.1 * k;
            Assert.Equal(Math.Sqrt(t * t + 9), r["r1"][k], 12);
            Assert.Equal(Math.Atan2(3, t), r["r2"][k], 12);
        }
    }

    [Fact]
    public void QuelleOhneEingangUndImRegelkreis()
    {
        // y = Sägezahn aus t, dahinter ein Regelkreis mit nichtlinearer Kennlinie als Funktion: x' = −x³ + u
        var r = Run(new SimModel
        {
            StopTime = 4, Step = 0.01, Solver = "rk4",
            Blocks = [
                B("saw", "CsFunction", [("Eingaenge", 0), ("Ausgaenge", 1)], code: "y = t % 1;"),
                B("kub", "CsFunction", [("Eingaenge", 1), ("Ausgaenge", 1)], code: "y = -u * u * u;"),
                B("sum", "Sum", [("Vorzeichen2", 1), ("Vorzeichen3", 0)]), B("int", "Integrator", [("Startwert", 0), ("Reset", 0)]),
                B("rs", "ToWorkspace"), B("rx", "ToWorkspace")],
            Lines = [L("saw", "rs"), L("int", "kub"), L("kub", "sum"), L("saw", "sum", 0, 1), L("sum", "int"), L("int", "rx")],
        });
        Assert.Equal(0.5, r["rs"][50], 12);
        Assert.Equal(0.0, r["rs"][100], 9);
        // gleich mit derselben Gleichung von Hand (RK4)
        double x = 0, h = 0.01;
        double F(double tt, double xx) => -xx * xx * xx + tt % 1;
        for (int k = 0; k < 400; k++)
        {
            double t = k * h, k1 = F(t, x), k2 = F(t + h / 2, x + h / 2 * k1), k3 = F(t + h / 2, x + h / 2 * k2), k4 = F(t + h, x + h * k3);
            x += h / 6 * (k1 + 2 * k2 + 2 * k3 + k4);
        }
        Assert.Equal(x, r["rx"][^1], 2);   // Sägezahn springt: Schritt über den Sprung weicht wenig ab
    }

    [Fact]
    public void FehlerMitZeileAmBlock()
    {
        SimModel M(string code) => new()
        {
            StopTime = 1, Step = 0.1, Solver = "rk4",
            Blocks = [B("c", "Constant", [("Wert", 1)]), B("f", "CsFunction", [("Eingaenge", 1), ("Ausgaenge", 1)], code: code), B("r", "ToWorkspace")],
            Lines = [L("c", "f"), L("f", "r")],
        };
        var e = Assert.Throws<SimulationException>(() => Run(M("double k = 2;\ny = k * v;")));
        Assert.Equal("f", e.BlockId);
        Assert.Contains("Zeile 2", e.Message);
        Assert.Contains("'v'", e.Message);
        e = Assert.Throws<SimulationException>(() => Run(M("var a = new double[1];\ny = a[(int)u];")));
        Assert.Contains("C#-Funktion bei t = 0", e.Message);
        e = Assert.Throws<SimulationException>(() => Run(M("  ")));
        Assert.Contains("leer", e.Message);
    }

    [Fact]
    public void ErzeugterQuelltextNenntDieAnschluesse()
    {
        var s = FunctionCompiler.Source("y2 = u;", 1, 2);
        Assert.Contains("double u = __u[0];", s);
        Assert.Contains("double y1 = 0;", s);
        Assert.Contains("#line 1 \"Funktion\"", s);
    }
}
