using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>Diskreter PID-Regler: Diskretisierung von I-Anteil und D-Filter, Halten zwischen den Abtastzeitpunkten,
/// 2-DOF-Gewichte, Begrenzung mit Clamping und Back-Calculation. Erwartete Werte von Hand aus den Differenzengleichungen.</summary>
public class DiscretePidTests
{
    private static SimBlockInstance B(string id, string type, params (string Name, double Value)[] p) =>
        new() { Id = id, Type = type, P = p.ToDictionary(x => x.Name, x => x.Value) };
    private static SimLine L(string from, string to, int port = 0) => new() { From = new() { Block = from }, To = new() { Block = to, Port = port } };

    private static readonly (string, double)[] Defaults = [("Eingang", 0), ("Kp", 2), ("Ki", 1), ("Kd", 0), ("N", 10), ("b", 1), ("c", 0), ("Abtastzeit", 0.1),
        ("Methode", 0), ("Begrenzung", 0), ("u_min", -10), ("u_max", 10), ("AntiWindup", 1), ("Kb", 1)];
    private static SimBlockInstance Pid(params (string Name, double Value)[] p) =>
        B("r", "DiscretePID", [.. Defaults.Where(d => !p.Any(x => x.Name == d.Item1)), .. p]);

    /// <summary>Regler an Quellen, Stellgröße im Raster 0,01 s</summary>
    private static (List<double> T, List<double> U) Run(double stop, SimBlockInstance pid, params SimBlockInstance[] sources)
    {
        var r = new Simulator(new SimModel
        {
            StopTime = stop, Step = 0.01, Solver = "rk4",
            Blocks = [.. sources, pid, B("w", "ToWorkspace")],
            Lines = [.. sources.Select((s, i) => L(s.Id, "r", i)), L("r", "w")],
        }, Library.Resolver()).Run();
        return (r.T, r.Recorded.Single(x => x.Id == "w").Y);
    }
    private static SimBlockInstance Const(string id, double v) => B(id, "Constant", ("Wert", v));
    /// <summary>Wert im k-ten Abtastschritt (Ts = 0,1, Raster 0,01)</summary>
    private static double At(List<double> u, int k) => u[k * 10];

    [Theory]
    [InlineData(0, 0.0)]   // Vorwärts-Euler:  y_I(k) = 0,1·k
    [InlineData(1, 0.1)]   // Rückwärts-Euler: y_I(k) = 0,1·(k + 1)
    [InlineData(2, 0.05)]  // Trapez:          y_I(k) = 0,1·k + 0,05
    public void PiMitKonstantemFehler(int methode, double offset)
    {
        var (_, u) = Run(1, Pid(("Methode", methode)), Const("e", 1));
        for (int k = 0; k <= 10; k++) Assert.Equal(2 + 0.1 * k + offset, At(u, k), 9);
    }

    [Fact]
    public void HaeltZwischenDenAbtastzeitpunkten()
    {
        var (t, u) = Run(1, Pid(), B("e", "Ramp", ("Steigung", 1), ("Startzeit", 0), ("Anfangswert", 0)));
        // Zwischen k·Ts und (k+1)·Ts bleibt die Stellgröße stehen
        for (int i = 0; i < t.Count; i++) Assert.Equal(At(u, (int)Math.Floor(t[i] / 0.1 + 1e-9)), u[i], 12);
        Assert.True(At(u, 3) > At(u, 2));
    }

    [Theory]
    [InlineData(1, 5.0, 0.5)]           // Rückwärts-Euler: D(k) = 5·0,5^k
    [InlineData(2, 20.0 / 3, 1.0 / 3)]  // Trapez: D(0) = 10/1,5, dann Faktor (1 − 0,5)/(1 + 0,5)
    public void DAnteilMitFilter(int methode, double d0, double q)
    {
        var (_, u) = Run(1, Pid(("Kp", 0), ("Ki", 0), ("Kd", 1), ("N", 10), ("Methode", methode)), Const("e", 1));
        for (int k = 0; k <= 10; k++) Assert.Equal(d0 * Math.Pow(q, k), At(u, k), 9);
    }

    [Fact]
    public void ZweiFreiheitsgrade()
    {
        // w = 1, y = 0,25: P-Anteil Kp·(b·w − y), D-Anteil auf c·w − y; mit c = 0 und konstantem y kein Stoß vom Sollwert
        var pid = Pid(("Eingang", 1), ("Kp", 2), ("Ki", 1), ("Kd", 1), ("N", 10), ("Methode", 1), ("b", 0.5), ("c", 0));
        var (_, u) = Run(1, pid, Const("sw", 1), Const("sy", 0.25));
        // k = 0: P = 2·(0,5 − 0,25) = 0,5; I = 0,1·0,75 = 0,075; D = 10·(−0,25)/2 = −1,25
        Assert.Equal(0.5 + 0.075 - 1.25, At(u, 0), 9);
        // Ohne 2-DOF: Regelfehler e = w − y auf allen Anteilen
        var (_, e) = Run(1, Pid(("Kp", 2), ("Ki", 1), ("Kd", 1), ("N", 10), ("Methode", 1)), Const("e", 0.75));
        Assert.Equal(1.5 + 0.075 + 3.75, At(e, 0), 9);
    }

    [Fact]
    public void AntiWindupHoltDieStellgroesseFrueherZurueck()
    {
        // Reiner I-Regler, Stellgröße bis 0,5. Der Fehler ist 2 s lang +1, dann −1.
        SimBlockInstance E() => B("e", "Step", ("Zeit", 1.95), ("Endwert", -1), ("Anfangswert", 1));
        (string, double)[] I(double aw) => [("Kp", 0), ("Ki", 1), ("Begrenzung", 1), ("u_min", -0.5), ("u_max", 0.5), ("AntiWindup", aw), ("Kb", 10)];
        var ohne = Run(4, Pid(I(0)), E()).U;
        var clamp = Run(4, Pid(I(1)), E()).U;
        var back = Run(4, Pid(I(2)), E()).U;
        Assert.All(new[] { ohne, clamp, back }, u => Assert.Equal(0.5, At(u, 19), 9));
        // Ohne Anti-Windup ist der Integrator auf 2 gelaufen: 15 Schritte, bis er wieder unter 0,5 ist
        Assert.Equal(0.5, At(ohne, 30), 9);
        Assert.True(At(ohne, 36) < 0.5);
        // Clamping: der Integrator bleibt bei 0,6 stehen (einen Schritt über der Grenze) und läuft sofort zurück.
        // Back-Calculation mit Kb = 10 stellt sich ebenfalls auf 0,6 ein, zieht beim Zurücklaufen aber zusätzlich: 0,6 − 0,1·(1 + 10·0,1)
        Assert.Equal(0.5, At(clamp, 21), 9);
        Assert.Equal(0.4, At(back, 21), 9);
        Assert.Equal(-0.5, At(clamp, 35), 9);
    }

    [Fact]
    public void KontinuierlicherPidMitZweiFreiheitsgraden()
    {
        (string, double)[] Pid(double kp, double ki, double kd, double b, double c) => [("Struktur", 0), ("Kp", kp), ("Ki", ki), ("Kd", kd), ("N", 10), ("Tn", 1), ("Tv", 0),
            ("I_aktiv", 1), ("D_aktiv", 1), ("AntiWindup", 0), ("I_min", -10), ("I_max", 10), ("u_min", -10), ("u_max", 10), ("Eingang", 1), ("b", b), ("c", c)];
        // P-Anteil: Kp·(b·w − y) = 2·(0,5·1 − 0,25)
        var (_, u) = Run(1, B("r", "PID", Pid(2, 0, 0, 0.5, 0)), Const("sw", 1), Const("sy", 0.25));
        Assert.All(u, v => Assert.Equal(0.5, v, 9));
        // D-Anteil auf c·w − y = 0,05, mit Filter N = 10: 0,5·e^(−10·t)
        var (t, d) = Run(1, B("r", "PID", Pid(0, 0, 1, 1, 0.3)), Const("sw", 1), Const("sy", 0.25));
        for (int i = 0; i < t.Count; i += 10) Assert.Equal(0.5 * Math.Exp(-10 * t[i]), d[i], 5);
        // I-Anteil auf w − y = 0,75: nach 1 s also 0,75 (b und c wirken nicht)
        var (_, ii) = Run(1, B("r", "PID", Pid(0, 1, 0, 0, 0)), Const("sw", 1), Const("sy", 0.25));
        Assert.Equal(0.75, ii[^1], 9);
    }

    [Fact]
    public void Fehlermeldungen()
    {
        var ex = Assert.ThrowsAny<Exception>(() => Run(1, Pid(("Abtastzeit", 0)), Const("e", 1)));
        Assert.Contains("Abtastzeit", ex.Message);
        ex = Assert.ThrowsAny<Exception>(() => Run(1, Pid(("Begrenzung", 1), ("u_min", 1), ("u_max", 1)), Const("e", 1)));
        Assert.Contains("u_min", ex.Message);
    }
}
