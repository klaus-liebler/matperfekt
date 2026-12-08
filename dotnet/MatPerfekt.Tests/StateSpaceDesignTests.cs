using System.Numerics;
using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>Place (auch mehrere Eingänge), Lqe, Dlqe, Gram an Fällen mit bekannten Werten.</summary>
[Collection("Host")]
public class StateSpaceDesignTests
{
    public StateSpaceDesignTests() { Host.Call = (op, json) => "null"; }

    private static void SamePoles(IEnumerable<Complex> want, Complex[] got, double tol = 1e-8)
    {
        var w = want.OrderBy(z => z.Real).ThenBy(z => z.Imaginary).ToArray();
        var g = got.OrderBy(z => z.Real).ThenBy(z => z.Imaginary).ToArray();
        Assert.Equal(w.Length, g.Length);
        for (int i = 0; i < w.Length; i++) Assert.True(Complex.Abs(w[i] - g[i]) < tol * Math.Max(1, Complex.Abs(w[i])), $"Pol {w[i]} ≠ {g[i]}");
    }

    [Fact]
    public void PlaceErkenntNichtSteuerbar()
    {
        // Zweiter Zustand hängt nicht am Eingang: Pol −2 ist fest (Hautus-Test)
        var a = Matrix.FromRows(new[] { -1.0, 0 }, new[] { 0.0, -2 });
        var b = Matrix.FromRows(new[] { 1.0 }, new[] { 0.0 });
        var ex = Assert.Throws<ArgumentException>(() => Place(a, b, new[] { -5.0, -6 }));
        Assert.Contains("nicht steuerbar", ex.Message);
    }

    [Fact]
    public void PlaceSteifSchlechtSkaliert()
    {
        // CTMS DC-Motor Position (R/L ≈ 1.45e6): Ctrb ist numerisch rangdefizient, das System aber steuerbar
        double J = 3.2284e-6, bb = 3.5077e-6, K = 0.0274, R = 4, L = 2.75e-6;
        var a = Matrix.FromRows(new[] { 0.0, 1, 0 }, new[] { 0, -bb / J, K / J }, new[] { 0, -K / L, -R / L });
        var b = Matrix.FromRows(new[] { 0.0 }, new[] { 0.0 }, new[] { 1 / L });
        var poles = new[] { new Complex(-100, 100), new Complex(-100, -100), new Complex(-200, 0) };
        var k = Place(a, b, poles);
        SamePoles(poles, Eig(a - b * k).ToArray(), 1e-6);
    }

    [Fact]
    public void PlaceEinEingangWieAcker()
    {
        // A − B·K = [0 1; −2−k1 −3−k2] mit Polen −5, −6 (s² + 11 s + 30): K = [28 8]
        var a = Matrix.FromRows(new[] { 0.0, 1 }, new[] { -2.0, -3 });
        var b = Matrix.FromRows(new[] { 0.0 }, new[] { 1.0 });
        var k = Place(a, b, new[] { -5.0, -6 });
        Assert.Equal(28, k[0, 0], 9);
        Assert.Equal(8, k[0, 1], 9);
        var ka = Acker(a, b, new[] { -5.0, -6 });
        Assert.Equal(ka[0, 0], k[0, 0], 9);
    }

    // Beispiel aus Kautsky/Nichols/Van Dooren (1985), auch in der SciPy-Doku zu place_poles
    private static readonly Matrix A4 = Matrix.FromRows(
        new[] { 1.380, -0.2077, 6.715, -5.676 }, new[] { -0.5814, -4.290, 0, 0.6750 },
        new[] { 1.067, 4.273, -6.654, 5.893 }, new[] { 0.0480, 4.273, 1.343, -2.104 });
    private static readonly Matrix B4 = Matrix.FromRows(new[] { 0.0, 5.679 }, new[] { 1.136, 1.136 }, new[] { 0.0, 0 }, new[] { -3.146, 0 });

    [Fact]
    public void PlaceMehrereEingaengeReellUndKomplex()
    {
        foreach (var poles in new[]
        {
            new Complex[] { -0.2, -0.5, -5.0566, -8.6659 },
            new Complex[] { new(-0.5, 1), new(-0.5, -1), -5.0566, -8.6659 },
            new Complex[] { new(-1, 2), new(-1, -2), new(-3, 1), new(-3, -1) },
        })
        {
            var k = Place(A4, B4, poles);
            Assert.Equal(2, k.Rows);
            SamePoles(poles, (A4 - B4 * k).Eig(), 1e-7);
            // Robust: Eigenvektoren gut konditioniert
            var (V, _) = EigVectors(A4 - B4 * k);
            double cond = V.ConditionNumber().Magnitude;
            Assert.True(cond < 50, $"cond(V) = {cond}");
        }
    }

    [Fact]
    public void PlaceKomplexesPaarObwohlDerRaumEinenReellenVektorEnthaelt()
    {
        // B = [e2 e3]: für jedes λ enthält der zulässige Raum e3; das Paar darf trotzdem nicht reell werden (sonst X singulär)
        var a = Matrix.FromRows(new[] { 0.0, 1, 0 }, new[] { 0.0, 0, 1 }, new[] { -6.0, -11, -6 });
        var b = Matrix.FromRows(new[] { 0.0, 0 }, new[] { 1.0, 0 }, new[] { 0.0, 1 });
        var poles = new Complex[] { new(-2, 1), new(-2, -1), -5 };
        var k = Place(a, b, poles);
        Assert.True(k.ToMathNet().Enumerate().All(double.IsFinite));
        SamePoles(poles, (a - b * k).Eig(), 1e-8);
    }

    [Fact]
    public void PlaceDoppelpolNurMitZweiEingaengen()
    {
        var k = Place(A4, B4, new[] { -2.0, -2, -3, -4 });
        SamePoles(new Complex[] { -2, -2, -3, -4 }, (A4 - B4 * k).Eig(), 1e-6);
        var ex = Assert.Throws<ArgumentException>(() => Place(A4, B4, new[] { -2.0, -2, -2, -4 }));
        Assert.Contains("höchstens 2-mal", ex.Message);
    }

    [Fact]
    public void PlaceFehler()
    {
        var a = Matrix.FromRows(new[] { -1.0, 0 }, new[] { 0.0, -2 });
        var b = Matrix.FromRows(new[] { 1.0 }, new[] { 0.0 });
        Assert.Contains("steuerbar", Assert.Throws<ArgumentException>(() => Place(a, b, new[] { -3.0, -4 })).Message);
        var b2 = Matrix.FromRows(new[] { 1.0 }, new[] { 1.0 });
        Assert.Contains("konjugierte", Assert.Throws<ArgumentException>(() => Place(a, b2, new Complex[] { new(-1, 1), -2 })).Message);
        Assert.Throws<ArgumentException>(() => Place(a, b2, new[] { -1.0 }));
    }

    [Fact]
    public void LqeSkalarUndDualZuLqr()
    {
        // ẋ = −x + w, y = x + v, Q = R = 1: −2P − P² + 1 = 0 → P = √2 − 1 = L, Pol −√2
        var one = Matrix.FromRows(new[] { 1.0 });
        var (L, P, E) = Lqe(Matrix.FromRows(new[] { -1.0 }), one, one, one, one);
        Assert.Equal(Math.Sqrt(2) - 1, L[0, 0], 9);
        Assert.Equal(Math.Sqrt(2) - 1, P[0, 0], 9);
        Assert.Equal(-Math.Sqrt(2), E[0].Real, 9);
        // Dualität: L = lqr(A', C', G·Q·G', R)'
        var a = Matrix.FromRows(new[] { 0.0, 1 }, new[] { -2.0, -3 });
        var g = Matrix.FromRows(new[] { 0.0 }, new[] { 1.0 });
        var c = Matrix.FromRows(new[] { 1.0, 0 });
        var q = Matrix.FromRows(new[] { 4.0 }); var r = Matrix.FromRows(new[] { 0.1 });
        var (L2, _, _) = Lqe(a, g, c, q, r);
        var (K, _, _) = Lqr(a.T, c.T, g * q * g.T, r);
        Assert.True((L2 - K.T).Norm() < 1e-9);
    }

    [Fact]
    public void DlqeSkalar()
    {
        // x[k+1] = x[k] + w, y = x + v, Q = R = 1: P² − P − 1 = 0 → P = φ = 1,618, M = P/(P + 1) = 0,618, Z = M, Pol 1 − M
        var one = Matrix.FromRows(new[] { 1.0 });
        var (M, P, Z, E) = Dlqe(one, one, one, one, one);
        double phi = (1 + Math.Sqrt(5)) / 2;
        Assert.Equal(phi, P[0, 0], 9);
        Assert.Equal(phi / (phi + 1), M[0, 0], 9);
        Assert.Equal(phi / (phi + 1), Z[0, 0], 9);
        Assert.Equal(1 - phi / (phi + 1), E[0].Real, 9);
    }

    [Fact]
    public void GramSteuerbarkeitUndBeobachtbarkeit()
    {
        var g = Script.Tf(new[] { 1.0 }, new[] { 1.0, 1 });
        Assert.Equal(0.5, Gram(g, "c")[0, 0], 9);
        Assert.Equal(0.5, Gram(g, "o")[0, 0], 9);
        var s = Ss(Script.Tf(new[] { 1.0, 2 }, new[] { 1.0, 3, 2 }));
        var wc = Gram(s); var wo = Gram(s, "o");
        Assert.True((s.A * wc + wc * s.A.T + s.B * s.B.T).Norm() < 1e-9);
        Assert.True((s.A.T * wo + wo * s.A + s.C.T * s.C).Norm() < 1e-9);
        // zeitdiskret: x[k+1] = 0,5 x[k] + u → Wc = 1/(1 − 0,25)
        var d = Ss(Matrix.FromRows(new[] { 0.5 }), Matrix.FromRows(new[] { 1.0 }), Matrix.FromRows(new[] { 1.0 }), Matrix.FromRows(new[] { 0.0 }), 1);
        Assert.Equal(4.0 / 3, Gram(d)[0, 0], 9);
        Assert.Throws<ArgumentException>(() => Gram(Script.Tf(new[] { 1.0 }, new[] { 1.0, -1 })));
        Assert.Throws<ArgumentException>(() => Gram(g, "x"));
    }
}
