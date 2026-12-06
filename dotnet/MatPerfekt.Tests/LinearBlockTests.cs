using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>Nullstellen/Pole, Zustandsraum (kontinuierlich und diskret), diskrete Übertragungsfunktion, Integrator mit Reset:
/// Sprungantworten gegen die geschlossene Lösung.</summary>
public class LinearBlockTests
{
    private static SimBlockInstance B(string id, string type, (string, double)[]? p = null, Dictionary<string, double[]>? v = null) =>
        new() { Id = id, Type = type, P = (p ?? []).ToDictionary(x => x.Item1, x => x.Item2), V = v ?? new() };
    private static SimLine L(string from, string to, int port = 0) => new() { From = new() { Block = from }, To = new() { Block = to, Port = port } };
    private static SimBlockInstance StepAt0(string id = "u", double v = 1) => B(id, "Step", [("Zeit", 0), ("Endwert", v), ("Anfangswert", 0)]);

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

    [Fact]
    public void NullstellenPoleReellUndKomplex()
    {
        // 2/((s+1)(s+2)): y = 1 − 2e^(−t) + e^(−2t)
        var zp = B("x", "ZeroPole", [("K", 2)], new() { ["Nullstellen"] = [], ["Nullstellen_Im"] = [], ["Pole"] = [-1, -2], ["Pole_Im"] = [] });
        var (t, y) = Run(5, 0.01, zp, StepAt0());
        for (int i = 0; i < t.Count; i += 50) Assert.Equal(1 - 2 * Math.Exp(-t[i]) + Math.Exp(-2 * t[i]), y[i], 6);
        // 5/(s² + 2s + 5) aus dem Paar −1 ± 2j, dazu eine Nullstelle bei −5 mit K = 1: (s + 5)/(s² + 2s + 5), Endwert 1
        var c = B("x", "ZeroPole", [("K", 1)], new() { ["Nullstellen"] = [-5], ["Nullstellen_Im"] = [], ["Pole"] = [-1], ["Pole_Im"] = [2] });
        var (_, yc) = Run(12, 0.01, c, StepAt0());
        Assert.Equal(1, yc[^1], 4);
        Assert.Equal([1.0, 2, 5], ZeroPoleCoeffs([-1], [2]));
        var bad = B("x", "ZeroPole", [("K", 1)], new() { ["Nullstellen"] = [1, 2], ["Pole"] = [-1] });
        Assert.Contains("nicht kausal", Assert.ThrowsAny<Exception>(() => Run(1, 0.1, bad, StepAt0())).Message);
    }
    private static double[] ZeroPoleCoeffs(double[] re, double[] im)
    {
        var m = typeof(Library).Assembly.GetType("MatPerfekt.Simulation.ZeroPole")!.GetMethod("RootsPoly")!;
        return (double[])m.Invoke(null, [re, im])!;
    }

    [Fact]
    public void ZustandsraumMitDurchgriffUndAnfangszustand()
    {
        // ẋ = −x + u, y = 2x + 0,5u: y = 2(1 − e^(−t)) + 0,5
        var ss = B("x", "StateSpace", v: new() { ["A"] = [-1], ["B"] = [1], ["C"] = [2], ["D"] = [0.5], ["Anfangszustand"] = [] });
        var (t, y) = Run(3, 0.01, ss, StepAt0());
        for (int i = 0; i < t.Count; i += 30) Assert.Equal(2 * (1 - Math.Exp(-t[i])) + 0.5, y[i], 6);
        // Zwei Zustände (Regelungsnormalform von 1/(s² + 3s + 2)), Anfangszustand x(0) = [1, 0] ohne Eingang: y = 2e^(−t) − e^(−2t)
        var two = B("x", "StateSpace", v: new() { ["A"] = [0, 1, -2, -3], ["B"] = [0, 1], ["C"] = [1, 0], ["D"] = [0], ["Anfangszustand"] = [1, 0] });
        var (t2, y2) = Run(3, 0.01, two, StepAt0("u", 0));
        for (int i = 0; i < t2.Count; i += 30) Assert.Equal(2 * Math.Exp(-t2[i]) - Math.Exp(-2 * t2[i]), y2[i], 6);
        var bad = B("x", "StateSpace", v: new() { ["A"] = [1, 2], ["B"] = [1], ["C"] = [1], ["D"] = [0], ["Anfangszustand"] = [] });
        Assert.Contains("A braucht", Assert.ThrowsAny<Exception>(() => Run(1, 0.1, bad, StepAt0())).Message);
    }

    [Fact]
    public void DiskreteUebertragungsfunktionUndZustandsraum()
    {
        // 0,2/(z − 0,8), Sprung: y(k) = 1 − 0,8^k, zwischen den Abtastzeitpunkten gehalten (Ts = 0,1, Raster 0,01)
        var tf = B("x", "DiscreteTransferFcn", [("Abtastzeit", 0.1)], new() { ["Zaehler"] = [0.2], ["Nenner"] = [1, -0.8] });
        var (t, y) = Run(2, 0.01, tf, StepAt0());
        for (int i = 0; i < t.Count; i++) Assert.Equal(1 - Math.Pow(0.8, Math.Floor(t[i] / 0.1 + 1e-9)), y[i], 9);
        // dasselbe als Zustandsraum
        var ss = B("x", "DiscreteStateSpace", [("Abtastzeit", 0.1)], new() { ["A"] = [0.8], ["B"] = [1], ["C"] = [0.2], ["D"] = [0], ["Anfangszustand"] = [] });
        var (_, y2) = Run(2, 0.01, ss, StepAt0());
        for (int i = 0; i < y.Count; i++) Assert.Equal(y[i], y2[i], 12);
        // Durchgriff: (z + 0,5)/z = 1 + 0,5·z⁻¹ → 1 im ersten Schritt, dann 1,5
        var fir = B("x", "DiscreteTransferFcn", [("Abtastzeit", 0.1)], new() { ["Zaehler"] = [1, 0.5], ["Nenner"] = [1, 0] });
        var (t3, y3) = Run(0.5, 0.1, fir, StepAt0());
        Assert.Equal([1, 1.5, 1.5, 1.5, 1.5, 1.5], y3.Select(v => Math.Round(v, 12)));
        Assert.Contains("Abtastzeit", Assert.ThrowsAny<Exception>(() => Run(1, 0.1, B("x", "DiscreteTransferFcn", [("Abtastzeit", 0)], new() { ["Zaehler"] = [1], ["Nenner"] = [1, 0] }), StepAt0())).Message);
    }

    [Fact]
    public void IntegratorMitReset()
    {
        // Konstante 1 integrieren; Reset durch einen Puls (Periode 1 s, an ab 0,5 s für 20 %)
        SimBlockInstance Pulse() => B("r", "Pulse", [("Amplitude", 1), ("Periode", 1), ("Breite_Prozent", 20), ("Verzoegerung", 0.5)]);
        SimBlockInstance I(double mode) => B("x", "Integrator", [("Startwert", 0), ("Reset", mode)]);
        var one = B("u", "Constant", [("Wert", 1)]);
        double At(List<double> t, List<double> y, double when) => y[t.FindIndex(v => Math.Abs(v - when) < 1e-9)];
        // steigend: Reset bei 0,5, 1,5, …
        var (t, y) = Run(3, 0.01, I(1), one, Pulse());
        Assert.Equal(0.4, At(t, y, 0.4), 9); Assert.Equal(0.0, At(t, y, 0.5), 9); Assert.Equal(0.9, At(t, y, 1.4), 9); Assert.Equal(0.3, At(t, y, 1.8), 9);
        // fallend: bei 0,7, 1,7, …
        var (tf, yf) = Run(3, 0.01, I(2), one, Pulse());
        Assert.Equal(0.6, At(tf, yf, 0.6), 9); Assert.Equal(0.0, At(tf, yf, 0.7), 9); Assert.Equal(0.5, At(tf, yf, 1.2), 9);
        // Pegel: hält bei 0, solange der Puls an ist (0,5 … 0,7), dann von vorn
        var (tl, yl) = Run(3, 0.01, I(4), one, Pulse());
        Assert.Equal(0.0, At(tl, yl, 0.6), 9); Assert.Equal(0.0, At(tl, yl, 0.7), 9); Assert.Equal(0.3, At(tl, yl, 1.0), 9);
        // ohne Reset: ein Eingang
        Assert.Equal(3, Run(3, 0.01, B("x", "Integrator", [("Startwert", 0)]), one).Y[^1], 9);
    }
}
