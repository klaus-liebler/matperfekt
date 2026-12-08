using MatPerfekt.Scripting;
using MatPerfekt.Simulation;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>
/// Block „Online-Identifikation (RLS)“: schätzt im laufenden Modell die Strecke y(k) = 0,8·y(k−1) + 0,5·u(k−1)
/// (Diskrete Übertragungsfunktion 0,5/(z − 0,8)) aus Rauschen am Eingang und rechnet genau wie RecursiveArx der Skript-API.
/// </summary>
[Collection("Host")]
public class RecursiveArxBlockTests
{
    private static SimBlockInstance B(string id, string type, (string, double)[]? p = null, Dictionary<string, double[]>? v = null) =>
        new() { Id = id, Type = type, P = (p ?? []).ToDictionary(x => x.Item1, x => x.Item2), V = v ?? new() };
    private static SimLine L(string from, string to, int fromPort = 0, int port = 0) => new() { From = new() { Block = from, Port = fromPort }, To = new() { Block = to, Port = port } };

    private static Dictionary<string, List<double>> Run(double lambda = 1, double[]? start = null, double ts = 0.1)
    {
        var rls = B("rls", "RecursiveArx", [("na", 1), ("nb", 1), ("nk", 1), ("Vergessensfaktor", lambda), ("P0", 1e4), ("Abtastzeit", ts)],
            new() { ["Startwerte"] = start ?? [] });
        var r = new Simulator(new SimModel
        {
            StopTime = 20, Step = 0.1, Solver = "rk4",
            Blocks = [
                B("u", "Noise", [("Standardabweichung", 1), ("Mittelwert", 0), ("Abtastzeit", 0.1), ("Startwert_Zufall", 3)]),
                B("g", "DiscreteTransferFcn", [("Abtastzeit", 0.1)], new() { ["Zaehler"] = [0.5], ["Nenner"] = [1, -0.8] }),
                rls, B("dm", "Demux", [("Ausgaenge", 2)]),
                B("a1", "ToWorkspace"), B("b1", "ToWorkspace"), B("e", "ToWorkspace"), B("yu", "ToWorkspace"), B("yy", "ToWorkspace")],
            Lines = [L("u", "g"), L("u", "rls"), L("g", "rls", 0, 1), L("rls", "dm"), L("dm", "a1"), L("dm", "b1", 1), L("rls", "e", 1), L("u", "yu"), L("g", "yy")],
        }, Library.Resolver()).Run();
        return r.Recorded.ToDictionary(x => x.Id, x => x.Y);
    }

    [Fact]
    public void FindetDieStreckeWieRecursiveArx()
    {
        var r = Run();
        // Ohne Rauschen am Ausgang trifft RLS die Parameter bis auf den Einfluss von P0 (Regularisierung 1/P0)
        Assert.Equal(-0.8, r["a1"][^1], 4);
        Assert.Equal(0.5, r["b1"][^1], 4);
        Assert.True(Math.Abs(r["e"][^1]) < 1e-4);
        // Schritt für Schritt dieselben Zahlen wie die Skript-API mit den aufgezeichneten u und y
        var est = new RecursiveArx(1, 1, 1);
        for (int k = 0; k < r["yu"].Count; k++)
        {
            var th = est.Step(r["yy"][k], r["yu"][k]);
            Assert.Equal(th[0], r["a1"][k], 9);
            Assert.Equal(th[1], r["b1"][k], 9);
            Assert.Equal(est.Error, r["e"][k], 9);
        }
    }

    [Fact]
    public void LangsamereAbtastungHaeltDieWerte()
    {
        // Abtastzeit 0,2 s bei Schrittweite 0,1 s: zwischen zwei Abtastungen bleiben θ und e stehen
        var r = Run(ts: 0.2);
        for (int k = 1; k < r["a1"].Count; k += 2) Assert.Equal(r["a1"][k - 1], r["a1"][k]);
        Assert.True(Math.Abs(r["a1"][^1] + 0.8) < 0.2, $"a1 = {r["a1"][^1]}");
    }

    [Fact]
    public void StartwerteUndFehlermeldungen()
    {
        var r = Run(start: [-0.8, 0.5]);
        Assert.Equal(-0.8, r["a1"][0], 9); // richtige Startwerte: nichts zu korrigieren
        Assert.Contains("Startwerte", Assert.ThrowsAny<Exception>(() => Run(start: [1, 2, 3])).Message);
        Assert.Contains("Vergessensfaktor", Assert.ThrowsAny<Exception>(() => Run(lambda: 1.5)).Message);
    }
}
