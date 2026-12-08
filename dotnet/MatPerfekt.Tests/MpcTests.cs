using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>
/// Quadratische Programme (eigener Löser, Zahlen gegen quadprog in MatlabVergleichTests.Qp) und modellprädiktive
/// Regelung. Die MPC Toolbox ist lokal nicht vorhanden; geprüft werden Eigenschaften: Deadbeat bei p = m = 1 ohne
/// Gewicht auf Δu, stationäre Genauigkeit trotz Modellfehler und Störung, eingehaltene Grenzen, weiche y-Grenze.
/// </summary>
[Collection("Host")]
public class MpcTests
{
    // y[k+1] = 0,8·y[k] + 0,4·u[k]: Verstärkung 2
    private static readonly Tf Pt1d = new([0.4], [1, -0.8], 0.1);

    [Fact]
    public void QuadprogErfuelltKktBedingungen()
    {
        var rnd = new Random(7);
        for (int fall = 0; fall < 30; fall++)
        {
            int n = 2 + fall % 5, m = 1 + fall % 7;
            var l = Matrix.Zeros(n, n);
            for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) l[i, j] = rnd.NextDouble() - 0.5;
            var h = l * l.T + Matrix.Eye(n) * 0.1;
            var f = Enumerable.Range(0, n).Select(_ => rnd.NextDouble() * 4 - 2).ToArray();
            var a = Matrix.Zeros(m, n);
            for (int i = 0; i < m; i++) for (int j = 0; j < n; j++) a[i, j] = rnd.NextDouble() - 0.5;
            var b = Enumerable.Range(0, m).Select(_ => rnd.NextDouble() * 0.2).ToArray();   // x = 0 ist zulässig
            var r = Quadprog(h, f, a, b);
            Assert.True(r.Success);
            var ax = a * Matrix.Column(r.X);
            for (int i = 0; i < m; i++)
            {
                Assert.True(ax[i, 0] <= b[i] + 1e-9);                                    // zulässig
                Assert.True(r.LambdaIneq[i] >= -1e-12);                                  // λ ≥ 0
                Assert.True(Math.Abs(r.LambdaIneq[i] * (ax[i, 0] - b[i])) < 1e-8);     // komplementär
            }
            var grad = h * Matrix.Column(r.X) + Matrix.Column(f) + a.T * Matrix.Column(r.LambdaIneq);
            for (int i = 0; i < n; i++) Assert.True(Math.Abs(grad[i, 0]) < 1e-8);       // stationär
        }
    }

    [Fact]
    public void QuadprogMitGleichungUndUnzulaessig()
    {
        // min x1² + x2² mit x1 + x2 = 1: x = (0,5; 0,5)
        var r = Quadprog(Mat("2 0; 0 2"), [0, 0], aeq: Mat("1 1"), beq: [1]);
        Assert.Equal(0.5, r.X[0], 12);
        Assert.Equal(0.5, r.Fval, 12);
        // x1 ≤ 0 und x1 ≥ 1 zugleich
        var u = Quadprog(Mat("2 0; 0 2"), [0, 0], Mat("1 0; -1 0"), [0, -1]);
        Assert.Equal(-2, u.ExitFlag);
        Assert.False(u.Success);
        Assert.Throws<ArgumentException>(() => Quadprog(Mat("1 0; 0 -1"), [0, 0]));
    }

    [Fact]
    public void MpcOhneGewichtIstDeadbeat()
    {
        var mpc = new Mpc(Pt1d, 0.1, 1, 1) { RateWeight = 0 };
        var s = mpc.Sim(1, 1);
        Assert.Equal(0, s.Y[0], 12);
        for (int k = 1; k < s.Y.Length; k++) Assert.Equal(1, s.Y[k], 6);   // nach einem Schritt am Ziel
        Assert.Equal(2.5, s.U[0], 6);                                          // 0,4·u = 1
    }

    [Fact]
    public void MpcRegeltTrotzModellfehlerUndStoerungOhneBleibendeAbweichung()
    {
        var g = Tf([1], [1, 3, 2]);                                   // Modell
        var echt = Tf([1.4], [1, 3, 2]);                              // wirkliche Strecke: 40 % mehr Verstärkung
        var mpc = new Mpc(g, 0.1, 20, 3);
        Assert.True(mpc.DisturbanceModel);
        var s = mpc.Sim(15, t => 1, echt, t => t > 8 ? -0.3 : 0);
        Assert.Equal(1, s.Y[79], 3);                                  // vor der Störung
        Assert.Equal(1, s.Y[^1], 3);                                  // und danach wieder
    }

    [Fact]
    public void MpcHaeltStellgrenzenEin()
    {
        var mpc = new Mpc(Tf([1], [1, 1]), 0.1, 15, 3) { UMin = -1, UMax = 1.5, DuMax = 0.2, DuMin = -0.2, RateWeight = 0.01 };
        var s = mpc.Sim(8, 1.2);
        Assert.All(s.U, u => Assert.InRange(u, -1 - 1e-9, 1.5 + 1e-9));
        for (int k = 1; k < s.U.Length; k++) Assert.InRange(s.U[k] - s.U[k - 1], -0.2 - 1e-9, 0.2 + 1e-9);
        Assert.Equal(1.5, s.U.Max(), 9);                               // die Grenze wird genutzt
        Assert.Equal(1.2, s.Y[^1], 3);
        Assert.Equal(1, mpc.Status);
        Assert.Equal(15, mpc.PredictedY.Length);
    }

    [Fact]
    public void WeicheAusgangsgrenzeVerhindertUeberschwingen()
    {
        var g = Tf([1], [1, 0.6, 1]);                                 // schwach gedämpft
        var frei = new Mpc(g, 0.1, 30, 5) { RateWeight = 0.01 };
        var mit = new Mpc(g, 0.1, 30, 5) { RateWeight = 0.01, YMax = 1.02 };
        Assert.True(frei.Sim(10, 1).Overshoot > 0.03);
        var s = mit.Sim(10, 1);
        Assert.True(s.Overshoot < 0.021, $"Überschwingen {s.Overshoot}");
        Assert.Equal(1, s.Y[^1], 3);
    }

    [Fact]
    public void IntegrierendeStreckeOhneStoermodell()
    {
        var mpc = new Mpc(Tf([1], [1, 0]), 0.1, 10, 2);               // 1/s
        Assert.False(mpc.DisturbanceModel);
        var s = mpc.Sim(5, 2);
        Assert.Equal(2, s.Y[^1], 4);
        Assert.Equal(0, s.U[^1], 4);
    }

    [Fact]
    public void FalscheEingabenWerdenErklaert()
    {
        Assert.Contains("Durchgriff", Assert.Throws<ArgumentException>(() => new Mpc(Tf([1, 0], [1, 1]), 0.1)).Message);
        Assert.Contains("Stellhorizont", Assert.Throws<ArgumentException>(() => new Mpc(Pt1d, 0.1, 5, 6)).Message);
        Assert.Contains("Abtastzeit", Assert.Throws<ArgumentException>(() => new Mpc(Pt1d, 0.2)).Message);
    }
}
