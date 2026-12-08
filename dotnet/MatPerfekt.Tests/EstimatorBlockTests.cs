using MatPerfekt.Scripting;
using MatPerfekt.Simulation;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>
/// Blöcke „Kalman-Filter“ und „Beobachter (Luenberger)“ im Simulationskern: dieselben Zahlen wie KalmanFilter und Kalman
/// der Skript-API, und der Beobachter findet die Zustände einer Strecke, die anders startet als er.
/// </summary>
[Collection("Host")]
public class EstimatorBlockTests
{
    private static SimBlockInstance B(string id, string type, (string, double)[]? p = null, Dictionary<string, double[]>? v = null) =>
        new() { Id = id, Type = type, P = (p ?? []).ToDictionary(x => x.Item1, x => x.Item2), V = v ?? new() };
    private static SimLine L(string from, string to, int fromPort = 0, int port = 0) => new() { From = new() { Block = from, Port = fromPort }, To = new() { Block = to, Port = port } };
    private static Dictionary<string, List<double>> Run(SimModel m) =>
        new Simulator(m, Library.Resolver()).Run().Recorded.ToDictionary(x => x.Id, x => x.Y);

    /// <summary>Doppelintegrator (Position, Geschwindigkeit) mit verrauschter Positionsmessung, Ts = 0,1 s</summary>
    private static Dictionary<string, List<double>> KalmanLauf(int form)
    {
        var kf = B("kf", "KalmanFilter", [("R", 0.5), ("Form", form), ("Abtastzeit", 0.1)], new()
        {
            ["A"] = [1, 0.1, 0, 1], ["B"] = [0.005, 0.1], ["C"] = [1, 0], ["D"] = [0], ["Q"] = [0.01], ["x0"] = [], ["P0"] = [10],
        });
        return Run(new SimModel
        {
            StopTime = 10, Step = 0.1, Solver = "rk4",
            Blocks = [
                B("u", "Sine", [("Amplitude", 1), ("Frequenz_Hz", 0.2), ("Phase", 0), ("Offset", 0)]),
                B("y", "Noise", [("Standardabweichung", 0.7), ("Mittelwert", 0), ("Abtastzeit", 0.1), ("Startwert_Zufall", 5)]),
                kf, B("dm", "Demux", [("Ausgaenge", 2)]),
                B("x1", "ToWorkspace"), B("x2", "ToWorkspace"), B("yh", "ToWorkspace"), B("ru", "ToWorkspace"), B("ry", "ToWorkspace")],
            Lines = [L("u", "kf"), L("y", "kf", 0, 1), L("kf", "dm"), L("dm", "x1"), L("dm", "x2", 1), L("kf", "yh", 1), L("u", "ru"), L("y", "ry")],
        });
    }

    [Fact]
    public void KalmanBlockRechnetWieDasFilterobjekt()
    {
        var r = KalmanLauf(0);
        var kf = new KalmanFilter(Mat("1 0.1; 0 1"), Mat("1 0"), Eye(2) * 0.01, Mat("0.5"), p0: Eye(2) * 10, b: Mat("0.005; 0.1"), d: Mat("0"));
        for (int k = 0; k < r["ru"].Count; k++)
        {
            var x = kf.Correct([r["ry"][k]], [r["ru"][k]]);
            Assert.Equal(x[0], r["x1"][k], 10);
            Assert.Equal(x[1], r["x2"][k], 10);
            Assert.Equal(x[0], r["yh"][k], 10);
            kf.Predict(r["ru"][k]);
        }
    }

    [Fact]
    public void StationaeresKalmanFilterWieKalmanImSkript()
    {
        var r = KalmanLauf(1);
        var sys = new Ss(Mat("1 0.1; 0 1"), Mat("0.005 1 0; 0.1 0 1"), Mat("1 0"), Mat("0 0 0"), 0.1);   // [u w1 w2]
        var kest = Kalman(sys, Eye(2) * 0.01, Mat("0.5")).Kest;
        var t = Enumerable.Range(0, r["ru"].Count).Select(k => k * 0.1).ToArray();
        var soll = Lsim(kest, Columns(r["ru"].ToArray(), r["ry"].ToArray()), t);
        for (int k = 0; k < t.Length; k++)
        {
            Assert.Equal(soll.Out(1)[k], r["x1"][k], 9);
            Assert.Equal(soll.Out(2)[k], r["x2"][k], 9);
        }
    }

    [Fact]
    public void BeobachterFindetDieZustaende()
    {
        // Strecke ẋ = [0 1; −2 −3]·x + [0; 1]·u startet bei [1; −1], der Beobachter bei 0; Pole von A − L·C bei −5 ± 2,6j
        Dictionary<string, double[]> Strecke(double[] c) => new() { ["A"] = [0, 1, -2, -3], ["B"] = [0, 1], ["C"] = c, ["D"] = [0], ["Anfangszustand"] = [1, -1] };
        var r = Run(new SimModel
        {
            StopTime = 4, Step = 0.01, Solver = "rk4",
            Blocks = [
                B("u", "Step", [("Zeit", 0), ("Endwert", 1), ("Anfangswert", 0)]),
                B("g1", "StateSpace", v: Strecke([1, 0])), B("g2", "StateSpace", v: Strecke([0, 1])),
                B("obs", "Luenberger", v: new() { ["A"] = [0, 1, -2, -3], ["B"] = [0, 1], ["C"] = [1, 0], ["D"] = [0], ["L"] = [7, 9], ["Anfangszustand"] = [] }),
                B("dm", "Demux", [("Ausgaenge", 2)]),
                B("x1", "ToWorkspace"), B("x2", "ToWorkspace"), B("h1", "ToWorkspace"), B("h2", "ToWorkspace")],
            Lines = [L("u", "g1"), L("u", "g2"), L("u", "obs"), L("g1", "obs", 0, 1), L("obs", "dm"), L("dm", "h1"), L("dm", "h2", 1), L("g1", "x1"), L("g2", "x2")],
        });
        Assert.True(Math.Abs(r["h1"][0] - r["x1"][0]) > 0.9);
        Assert.True(Math.Abs(r["h1"][^1] - r["x1"][^1]) < 1e-5, $"x̂1 {r["h1"][^1]}, x1 {r["x1"][^1]}");
        Assert.True(Math.Abs(r["h2"][^1] - r["x2"][^1]) < 1e-5);
    }

    [Fact]
    public void Fehlermeldungen()
    {
        var bad = B("obs", "Luenberger", v: new() { ["A"] = [0, 1, -2, -3], ["B"] = [0, 1], ["C"] = [1, 0], ["D"] = [0], ["L"] = [7], ["Anfangszustand"] = [] });
        var m = new SimModel
        {
            StopTime = 1, Step = 0.1, Solver = "rk4",
            Blocks = [B("u", "Constant", [("Wert", 1)]), bad, B("dm", "Demux", [("Ausgaenge", 2)]), B("a", "ToWorkspace"), B("b", "ToWorkspace")],
            Lines = [L("u", "obs"), L("u", "obs", 0, 1), L("obs", "dm"), L("dm", "a"), L("dm", "b", 1)],
        };
        Assert.Contains("L braucht 2 Werte", Assert.ThrowsAny<Exception>(() => Run(m)).Message);
    }
}
