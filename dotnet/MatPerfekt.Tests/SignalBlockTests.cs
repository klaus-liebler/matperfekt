using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>Blöcke aus Quellen, Mathematik, Logik, Unstetigkeiten und Signalführung: Werte von Hand nachgerechnet.</summary>
public class SignalBlockTests
{
    private static SimBlockInstance B(string id, string type, params (string Name, double Value)[] p) =>
        new() { Id = id, Type = type, P = p.ToDictionary(x => x.Name, x => x.Value) };
    private static SimLine L(string from, string to, int port = 0) => new() { From = new() { Block = from }, To = new() { Block = to, Port = port } };
    private static SimBlockInstance Const(string id, double v) => B(id, "Constant", ("Wert", v));
    private static SimBlockInstance Ramp(string id, double slope, double y0 = 0) => B(id, "Ramp", ("Steigung", slope), ("Startzeit", 0), ("Anfangswert", y0));

    /// <summary>Block "x" mit den Quellen an den Eingängen 0, 1, …; aufgezeichnet wird sein Ausgang</summary>
    private static (List<double> T, List<double> Y) Run(double stop, double step, SimBlockInstance x, params SimBlockInstance[] sources)
    {
        var r = new Simulator(new SimModel
        {
            StopTime = stop, Step = step, Solver = "rk4",
            Blocks = [.. sources, x, B("rec", "ToWorkspace")],
            Lines = [.. sources.Select((s, i) => L(s.Id, x.Id, i)), L(x.Id, "rec")],
        }, Library.Resolver()).Run();
        return (r.T, r.Recorded.Single(z => z.Id == "rec").Y);
    }
    private static double Last(SimBlockInstance x, params SimBlockInstance[] sources) => Run(0.1, 0.1, x, sources).Y[^1];

    [Fact]
    public void WiederholteFolge()
    {
        // Dreieck 0 → 1 → 0 mit Periode 2, dazu eine Treppe über doppelte Zeiten
        var x = new SimBlockInstance { Id = "x", Type = "RepeatingSequence", V = new() { ["Zeiten"] = [0, 1, 2], ["Werte"] = [0, 1, 0] } };
        var (t, y) = Run(5, 0.25, x);
        for (int i = 0; i < t.Count; i++) { double s = t[i] % 2; Assert.Equal(s <= 1 ? s : 2 - s, y[i], 12); }
        var stair = new SimBlockInstance { Id = "x", Type = "RepeatingSequence", V = new() { ["Zeiten"] = [0, 1, 1, 2], ["Werte"] = [0, 0, 1, 1] } };
        var (t2, y2) = Run(3.5, 0.25, stair);
        for (int i = 0; i < t2.Count; i++) Assert.Equal(t2[i] % 2 >= 1 ? 1 : 0, y2[i], 12);
        var bad = new SimBlockInstance { Id = "x", Type = "RepeatingSequence", V = new() { ["Zeiten"] = [1, 2], ["Werte"] = [0, 1] } };
        Assert.Contains("erste Zeit", Assert.ThrowsAny<Exception>(() => Run(1, 0.1, bad)).Message);
    }

    [Fact]
    public void Signalverlauf()
    {
        SimBlockInstance S(double[] t, double[] y, double interp, double end) =>
            new() { Id = "x", Type = "SignalEditor", V = new() { ["Zeiten"] = t, ["Werte"] = y }, P = new() { ["Interpolation"] = interp, ["Ende"] = end } };
        double At(List<double> T, List<double> Y, double tt) => Y[T.FindIndex(v => Math.Abs(v - tt) < 1e-9)];
        // Rampe 1 → 3 zwischen 1 s und 2 s, davor der erste Wert, danach gehalten
        var (t, y) = Run(4, 0.25, S([1, 2], [1, 3], 0, 0));
        Assert.Equal(1, At(t, y, 0.5), 12); Assert.Equal(2, At(t, y, 1.5), 12); Assert.Equal(3, At(t, y, 4), 12);
        // Treppe: Wert bleibt bis zum nächsten Punkt; danach 0
        (t, y) = Run(4, 0.25, S([0, 1, 2], [5, 7, 9], 1, 2));
        Assert.Equal(5, At(t, y, 0.75), 12); Assert.Equal(7, At(t, y, 1), 12); Assert.Equal(7, At(t, y, 1.75), 12); Assert.Equal(0, At(t, y, 2), 12); Assert.Equal(0, At(t, y, 3.5), 12);
        // Wiederholt mit Periode 2: Sägezahn
        (t, y) = Run(5, 0.25, S([0, 2], [0, 4], 0, 1));
        Assert.Equal(1, At(t, y, 0.5), 12); Assert.Equal(1, At(t, y, 2.5), 12); Assert.Equal(3, At(t, y, 3.5), 12);
        // Ein Punkt: konstant
        Assert.Equal(2.5, Run(1, 0.5, S([0], [2.5], 0, 0)).Y[^1]);
        Assert.Contains("fallen", Assert.ThrowsAny<Exception>(() => Run(1, 0.1, S([1, 0.5], [0, 1], 0, 0))).Message);
        Assert.Contains("Periode", Assert.ThrowsAny<Exception>(() => Run(1, 0.1, S([0], [1], 0, 1))).Message);
    }

    [Fact]
    public void PwmGeneratorMitTastgrad()
    {
        // 10 Hz, Tastgrad 0,3: in jeder Periode 30 % an. Raster 1 ms
        var (t, y) = Run(1, 0.001, B("x", "PwmGenerator", ("Frequenz_Hz", 10), ("Amplitude", 5), ("Eingang", 0)), Const("d", 0.3));
        Assert.Equal(0.3, y.Average() / 5, 2);
        Assert.Equal(5, y[0]);
        Assert.Equal(0, y[30]);
        Assert.Equal(5, y[100]);
        // in Prozent
        Assert.Equal(0.75, Run(1, 0.001, B("x", "PwmGenerator", ("Frequenz_Hz", 10), ("Amplitude", 1), ("Eingang", 1)), Const("d", 75)).Y.Average(), 2);
    }

    [Fact]
    public void MinMaxUndDivision()
    {
        Assert.Equal(-2, Last(B("x", "MinMax", ("Funktion", 0), ("Eingaenge", 3)), Const("a", 1), Const("b", -2), Const("c", 4)));
        Assert.Equal(4, Last(B("x", "MinMax", ("Funktion", 1), ("Eingaenge", 3)), Const("a", 1), Const("b", -2), Const("c", 4)));
        Assert.Equal(-0.5, Last(B("x", "Divide"), Const("a", 1), Const("b", -2)));
        Assert.Equal(double.PositiveInfinity, Last(B("x", "Divide"), Const("a", 1), Const("b", 0)));
    }

    [Theory]
    [InlineData(0, 0, 1, 0)] [InlineData(1, 1, 0, 1)] [InlineData(2, 1, 0, 0)] [InlineData(3, 1, 1, 0)] [InlineData(4, 0, 0, 1)] [InlineData(5, 0, 1, 1)]
    public void Vergleich(int op, double less, double equal, double greater)
    {
        // Operator == ≠ < ≤ > ≥: erster Eingang 1, 2 oder 3 gegen 2
        foreach (var (a, want) in new[] { (1.0, less), (2.0, equal), (3.0, greater) })
        {
            Assert.Equal(want, Last(B("x", "RelationalOperator", ("Operator", op)), Const("a", a), Const("b", 2)));
            Assert.Equal(want, Last(B("x", "CompareToConstant", ("Operator", op), ("Konstante", 2)), Const("a", a)));
        }
    }

    [Fact]
    public void Logikgatter()
    {
        double Gate(int op, params double[] u) => Last(B("x", "LogicalOperator", ("Operator", op), ("Eingaenge", u.Length)), [.. u.Select((v, i) => Const("u" + i, v))]);
        // 0,5 und −3 gelten als wahr
        Assert.Equal(1, Gate(0, 0.5, -3, 1)); Assert.Equal(0, Gate(0, 1, 0, 1));
        Assert.Equal(1, Gate(1, 0, 0, 2)); Assert.Equal(0, Gate(1, 0, 0, 0));
        Assert.Equal(1, Gate(2, 1, 1, 1)); Assert.Equal(0, Gate(2, 1, 1, 0));
        Assert.Equal(1, Gate(3, 1, 0)); Assert.Equal(0, Gate(3, 1, 1));
        Assert.Equal(1, Gate(4, 0, 0)); Assert.Equal(0, Gate(4, 0, 1));
        Assert.Equal(1, Last(B("x", "LogicalOperator", ("Operator", 5), ("Eingaenge", 2)), Const("a", 0)));
    }

    [Fact]
    public void QuantisiererRundetVomNullpunktWeg()
    {
        double Q(double u) => Last(B("x", "Quantizer", ("Intervall", 0.5)), Const("a", u));
        Assert.Equal(0.5, Q(0.3)); Assert.Equal(0.5, Q(0.25)); Assert.Equal(-0.5, Q(-0.25)); Assert.Equal(1, Q(1.1)); Assert.Equal(0, Q(0.2));
    }

    [Fact]
    public void LoseFolgtErstNachDemSpiel()
    {
        // Rampe 1/s hin, Totgang 1: der Ausgang bleibt bis t = 0,5 bei 0, dann u − 0,5
        var (t, y) = Run(2, 0.1, B("x", "Backlash", ("Totgang", 1), ("Anfangswert", 0)), Ramp("u", 1));
        for (int i = 0; i < t.Count; i++) Assert.Equal(Math.Max(0, t[i] - 0.5), y[i], 9);
        // Umkehr: Dreieck 0 → 2 → 0 (Periode 4); nach der Spitze bleibt der Ausgang bei 1,5, bis u auf 1 gefallen ist (t = 3)
        var tri = new SimBlockInstance { Id = "u", Type = "RepeatingSequence", V = new() { ["Zeiten"] = [0, 2, 4], ["Werte"] = [0, 2, 0] } };
        var (t2, y2) = Run(4, 0.1, B("x", "Backlash", ("Totgang", 1), ("Anfangswert", 0)), tri);
        Assert.Equal(1.5, y2[t2.FindIndex(v => Math.Abs(v - 2.5) < 1e-9)], 9);
        Assert.Equal(1.5, y2[t2.FindIndex(v => Math.Abs(v - 3) < 1e-9)], 9);
        Assert.Equal(1.0, y2[t2.FindIndex(v => Math.Abs(v - 3.5) < 1e-9)], 9); // folgt wieder: u + 0,5
    }

    [Fact]
    public void HandUndMehrfachschalter()
    {
        Assert.Equal(1, Last(B("x", "ManualSwitch", ("Stellung", 0)), Const("a", 1), Const("b", 2)));
        Assert.Equal(2, Last(B("x", "ManualSwitch", ("Stellung", 1)), Const("a", 1), Const("b", 2)));
        double M(double k, double z) => Last(B("x", "MultiportSwitch", ("Eingaenge", 3), ("Zaehlung", z)), Const("k", k), Const("a", 10), Const("b", 20), Const("c", 30));
        Assert.Equal(10, M(1, 0)); Assert.Equal(20, M(2.4, 0)); Assert.Equal(30, M(3, 0)); Assert.Equal(30, M(9, 0)); Assert.Equal(10, M(-1, 0));
        Assert.Equal(10, M(0, 1)); Assert.Equal(30, M(2, 1));
    }

    [Fact]
    public void DifferenziererAlsDifferenzenquotient()
    {
        // du/dt einer Rampe mit Steigung 3: im ersten Schritt 0, danach 3
        var (_, y) = Run(1, 0.01, B("x", "Derivative"), Ramp("u", 3));
        Assert.Equal(0, y[0]);
        Assert.All(y.Skip(1), v => Assert.Equal(3, v, 9));
        // Sinus: nahe am Kosinus (Fehler etwa h/2·ω²)
        var (t, s) = Run(2, 0.001, B("x", "Derivative"), B("u", "Sine", ("Amplitude", 1), ("Frequenz_Hz", 1), ("Phase_rad", 0), ("Offset", 0)));
        for (int i = 10; i < t.Count; i++) Assert.InRange(s[i] - 2 * Math.PI * Math.Cos(2 * Math.PI * t[i]), -0.03, 0.03);
    }

    [Fact]
    public void SimulationBeendenBeiWertUngleichNull()
    {
        // Rampe ab −1 mit 1/s: bei t = 1 ist sie 0, danach ungleich 0 → Ende im ersten Schritt danach
        var r = new Simulator(new SimModel
        {
            StopTime = 10, Step = 0.1, Solver = "rk4",
            Blocks = [Ramp("u", 1, -1), B("s", "StopSimulation"), B("t", "Terminator")],
            Lines = [L("u", "s"), L("u", "t")],
        }, Library.Resolver()).Run();
        Assert.Equal(0, r.T[0]); // bei t = 0 ist u = −1: sofort zu Ende
        Assert.Single(r.T);
        var r2 = new Simulator(new SimModel
        {
            StopTime = 10, Step = 0.1, Solver = "rk4",
            Blocks = [B("u", "Step", ("Zeit", 2.05), ("Endwert", 1), ("Anfangswert", 0)), B("s", "StopSimulation")],
            Lines = [L("u", "s")],
        }, Library.Resolver()).Run();
        Assert.Equal(2.1, r2.T[^1], 9);
    }
}
