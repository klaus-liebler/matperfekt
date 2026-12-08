using MatPerfekt.Numerics;
using MatPerfekt.Scripting;
using MatPerfekt.Simulation;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>
/// Block „MPC-Regler“ im Simulationskern: regelt eine kontinuierliche Strecke wie Mpc.Sim im Skript (gleicher Rechenkern),
/// hält die Stellgrenzen ein, und das Modell aus Zähler/Nenner wird genauso diskretisiert wie mit C2d.
/// </summary>
[Collection("Host")]
public class MpcBlockTests
{
    private static SimBlockInstance B(string id, string type, (string, double)[]? p = null, Dictionary<string, double[]>? v = null) =>
        new() { Id = id, Type = type, P = (p ?? []).ToDictionary(x => x.Item1, x => x.Item2), V = v ?? new() };
    private static SimLine L(string from, string to, int fromPort = 0, int port = 0) => new() { From = new() { Block = from, Port = fromPort }, To = new() { Block = to, Port = port } };

    private static Dictionary<string, List<double>> Regelkreis(double[] uMax)
    {
        var mpc = B("mpc", "Mpc", [("Modell", 0), ("p", 20), ("m", 3), ("GewichtY", 1), ("GewichtDu", 0.1), ("GewichtU", 0), ("Abtastzeit", 0.1)], new()
        {
            ["Zaehler"] = [2], ["Nenner"] = [1, 3, 2], ["UMin"] = [], ["UMax"] = uMax, ["DuMin"] = [], ["DuMax"] = [], ["YMin"] = [], ["YMax"] = [],
        });
        return new Simulator(new SimModel
        {
            StopTime = 5, Step = 0.01, Solver = "rk4",
            Blocks = [
                B("r", "Constant", [("Wert", 1)]), mpc,
                B("g", "TransferFcn", v: new() { ["Zaehler"] = [2], ["Nenner"] = [1, 3, 2] }),
                B("ru", "ToWorkspace"), B("ry", "ToWorkspace")],
            Lines = [L("g", "mpc"), L("r", "mpc", 0, 1), L("mpc", "g"), L("mpc", "ru"), L("g", "ry")],
        }, Library.Resolver()).Run().Recorded.ToDictionary(x => x.Id, x => x.Y);
    }

    [Fact]
    public void BlockRegeltWieMpcImSkript()
    {
        var r = Regelkreis([]);
        var s = new Mpc(Tf([2], [1, 3, 2]), 0.1, 20, 3).Sim(5, 1);
        for (int k = 0; k < s.U.Length; k++)
        {
            Assert.Equal(s.U[k], r["ru"][k * 10], 5);   // u wird über die Abtastzeit gehalten
            Assert.Equal(s.Y[k], r["ry"][k * 10], 5);   // rk4 mit 0,01 s gegen exakte Diskretisierung
        }
        Assert.Equal(1, r["ry"][^1], 3);
    }

    [Fact]
    public void BlockHaeltDieStellgrenze()
    {
        var r = Regelkreis([1.2]);
        Assert.All(r["ru"], u => Assert.True(u <= 1.2 + 1e-9));
        Assert.Equal(1.2, r["ru"].Max(), 9);
        Assert.Equal(1, r["ry"][^1], 2);
    }

    [Fact]
    public void ModellAusZaehlerUndNennerWieC2d()
    {
        var (a, b, c) = MpcCore.FromTransferFunction([1, 2], [2, 3, 4, 1], 0.2, true);
        var soll = C2d(Tf([1, 2], [2, 3, 4, 1]), 0.2).ToTf();
        var ist = new Ss(new Matrix(a), Matrix.Column(b), Matrix.Row(c), Mat("0"), 0.2).ToTf();
        var dc = DcGain(soll);
        Assert.Equal(dc, DcGain(ist), 10);
        double[] w = [0.3, 1.0, 5.0];
        var hs = Freqresp(soll, w); var hi = Freqresp(ist, w);
        for (int i = 0; i < w.Length; i++) Assert.True((hs[i] - hi[i]).Magnitude < 1e-10);
        Assert.Contains("Durchgriff", Assert.Throws<ArgumentException>(() => MpcCore.FromTransferFunction([1, 0], [1, 1], 0.1, true)).Message);
    }
}
