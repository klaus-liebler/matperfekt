using System.Numerics;
using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>
/// Ss2ss, Canon, Minreal für Zustandsmodelle, Balreal/Hsvd/Balred, Initial, C2d mit foh/matched/prewarp und D2d.
/// Vergleichswerte aus SciPy (cont2discrete, solve_continuous_lyapunov) und von Hand gerechnet.
/// </summary>
[Collection("Host")]
public class StateSpaceToolsTests
{
    public StateSpaceToolsTests() { Host.Call = (op, json) => "null"; }

    /// <summary>Gleiche Übertragungsfunktion: Frequenzgang an einigen Punkten gleich</summary>
    private static void SameTf(Lti want, Lti got, double tol = 1e-9)
    {
        Assert.Equal(want.IsDiscrete, got.IsDiscrete);
        foreach (var w in new[] { 0.01, 0.3, 1, 3, 10 })
        {
            var x = want.IsDiscrete ? Complex.Exp(new Complex(0, w * want.Ts)) : new Complex(0, w);
            Tf a = want.ToTf(), b = got.ToTf();
            Complex ga = Poly.Eval(a.Num, x) / Poly.Eval(a.Den, x), gb = Poly.Eval(b.Num, x) / Poly.Eval(b.Den, x);
            Assert.True(Complex.Abs(ga - gb) < tol * Math.Max(1, Complex.Abs(ga)), $"G({x}) = {ga} ≠ {gb}");
        }
    }
    private static Matrix M(params double[][] rows) => Matrix.FromRows(rows);

    [Fact]
    public void Ss2ssAendertNurDieZustaende()
    {
        var s = new Ss(M([0, 1], [-2, -3]), M([0], [1]), M([1, 0]), M([0]));
        var t = M([1, 1], [0, 2]);
        var z = Ss2ss(s, t);
        var want = t * s.A * t.Inv();
        for (int i = 0; i < 2; i++) for (int j = 0; j < 2; j++) Assert.Equal(want[i, j], z.A[i, j], 12);
        SameTf(s, z);
        Assert.Throws<ArgumentException>(() => Ss2ss(s, M([1, 2], [2, 4])));
    }

    [Fact]
    public void ModalformMitKomplexemPaar()
    {
        // Pole −1 ± j und −3: Block [σ ω; −ω σ] = [−1 1; −1 −1], dazu −3 auf der Diagonale
        var g = new Tf([2.0, 1], Poly.FromRoots([new Complex(-1, 1), new Complex(-1, -1), new Complex(-3, 0)]));
        var m = Canon(g.ToSs(), "modal", out var t);
        var blocks = new List<double>();
        for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) if (Math.Abs(m.A[i, j]) > 1e-9) blocks.Add(Math.Round(m.A[i, j], 9));
        Assert.Equal(new[] { -1.0, 1, -1, -1, -3 }.OrderBy(x => x), blocks.OrderBy(x => x));
        Assert.Equal(-3, Enumerable.Range(0, 3).Select(i => m.A[i, i]).Min(), 9);
        SameTf(g, m);
        Assert.Equal(3, t.Rows);
    }

    [Fact]
    public void BegleitformUndMehrfacherEigenwert()
    {
        // 1/(s² + 3 s + 2): A = [0 −2; 1 −3], B = [1; 0] (charakteristisches Polynom in der letzten Spalte)
        var g = new Tf([1.0], [1.0, 3, 2]);
        var c = Canon(g, "companion");
        Assert.Equal(0, c.A[0, 0], 9); Assert.Equal(-2, c.A[0, 1], 9); Assert.Equal(1, c.A[1, 0], 9); Assert.Equal(-3, c.A[1, 1], 9);
        Assert.Equal(1, c.B[0, 0], 9); Assert.Equal(0, c.B[1, 0], 9);
        SameTf(g, c);
        // Jordan-Block: keine Modalform
        var j = new Ss(M([-1, 1], [0, -1]), M([0], [1]), M([1, 0]), M([0]));
        Assert.Contains("Eigenvektoren", Assert.Throws<ArgumentException>(() => Canon(j, "modal")).Message);
    }

    [Fact]
    public void MinrealEntferntNichtSteuerbarUndNichtBeobachtbar()
    {
        // Zustand 2 wird nicht angeregt, Zustand 3 nicht gemessen: übrig bleibt 1/(s + 1)
        var s = new Ss(Matrix.Diag(-1, -2, -3), M([1], [0], [1]), M([1, 1, 0]), M([0]));
        var r = Minreal(s);
        Assert.Equal(1, r.Order);
        Assert.Equal(-1, r.A[0, 0], 9);
        SameTf(new Tf([1.0], [1.0, 1]), r);
        // schon minimal: bleibt
        Assert.Equal(2, Minreal(new Tf([1.0], [1.0, 3, 2]).ToSs()).Order);
    }

    [Fact]
    public void BalrealGramscheGleichUndDiagonal()
    {
        // (s + 3)/((s + 1)(s + 2)(s + 4)); Hankel-Singulärwerte aus SciPy (Lyapunov-Gleichungen)
        var g = new Tf([1.0, 3], Poly.FromRoots([new Complex(-1, 0), new Complex(-2, 0), new Complex(-4, 0)]));
        var b = Balreal(g);
        double[] want = [0.21883785, 0.0307648, 0.00057304];
        for (int i = 0; i < 3; i++) Assert.Equal(want[i], b.G[i], 7);
        Matrix wc = Gram(b.Sys, "c"), wo = Gram(b.Sys, "o");
        for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++)
        {
            Assert.Equal(i == j ? b.G[i] : 0, wc[i, j], 8);
            Assert.Equal(i == j ? b.G[i] : 0, wo[i, j], 8);
        }
        SameTf(g, b.Sys, 1e-8);
        Assert.Equal(b.G, Hsvd(g));
        // Reduktion auf 2 Zustände: Fehler im Frequenzgang höchstens 2·(Summe der weggelassenen Hankel-Singulärwerte), hier bei ω → 0 fast erreicht
        var r = Balred(g, 2, "truncate");
        Assert.Equal(2, r.Order);
        foreach (var w in Logspace(-2, 2, 50))
        {
            var x = new Complex(0, w);
            Tf a = g, c = r.ToTf();
            double err = Complex.Abs(Poly.Eval(a.Num, x) / Poly.Eval(a.Den, x) - Poly.Eval(c.Num, x) / Poly.Eval(c.Den, x));
            Assert.True(err <= 2 * b.G[2] * (1 + 1e-6), $"Fehler {err} bei ω = {w}, D = {r.D[0, 0]}");
        }
        // Vorgabe wie MATLAB: matchdc, die statische Verstärkung bleibt genau
        Assert.Equal(DcGain(g), DcGain(Balred(g, 1)), 12);
        Assert.Contains("Minreal", Assert.Throws<ArgumentException>(() => Balreal(new Ss(Matrix.Diag(-1, -2), M([1], [0]), M([1, 1]), M([0])))).Message);
    }

    [Fact]
    public void InitialFreieBewegung()
    {
        // Gedämpfter Schwinger x1' = x2, x2' = −x1 − 0,4 x2 (D = 0,2, ω0 = 1), y = x1, x(0) = [1; 0]
        var s = new Ss(M([0, 1], [-1, -0.4]), M([0], [1]), M([1, 0]), M([0]));
        var r = InitialResponse(s, [1, 0], 10);
        double wd = Math.Sqrt(1 - 0.04);
        for (int k = 0; k < r.T.Length; k += 97)
        {
            double t = r.T[k], want = Math.Exp(-0.2 * t) * (Math.Cos(wd * t) + 0.2 / wd * Math.Sin(wd * t));
            Assert.Equal(want, r.Y[k], 6);
        }
        Assert.Throws<ArgumentException>(() => InitialResponse(new Tf([1.0], [1.0, 1]), [1]));
        Assert.Throws<ArgumentException>(() => InitialResponse(s, [1]));
    }

    [Fact]
    public void C2dFohMatchedPrewarp()
    {
        // foh: SciPy cont2discrete(([1], [1, 2, 1]), 0.1, "foh")
        var g = new Tf([1.0], [1.0, 2, 1]);
        var f = C2d(g, 0.1, "foh").ToTf();
        double k = f.Den[0];
        double[] num = [0.00158578, 0.00603527, 0.00143487], den = [1, -1.80967484, 0.81873075];
        for (int i = 0; i < 3; i++) { Assert.Equal(num[i], f.Num[^(3 - i)] / k, 2e-8); Assert.Equal(den[i], f.Den[i] / k, 2e-8); }
        // foh hat den Endwert und bei einer Rampe am Eingang keinen Verzug: dieselbe Antwort wie das Original an den Abtastpunkten
        Assert.Equal(1, DcGain(f), 9);
        // matched: (K z + K)/(z − e^(−0,1))², Verstärkung bei z = 1 gleich 1
        var m = C2d(g, 0.1, "matched").ToTf();
        double e = Math.Exp(-0.1), kk = (1 - e) * (1 - e) / 2;
        SameTf(new Tf([kk, kk], [1, -2 * e, e * e], 0.1), m);
        // prewarp: bei ω = 5 rad/s stimmt der Frequenzgang genau, Tustin nicht
        var p = C2d(g, 0.1, "prewarp", 5).ToTf(); var tu = C2d(g, 0.1, "tustin").ToTf();
        Complex want = 1 / Poly.Eval(g.Den, new Complex(0, 5)), z = Complex.Exp(new Complex(0, 0.5));
        Assert.True(Complex.Abs(Poly.Eval(p.Num, z) / Poly.Eval(p.Den, z) - want) < 1e-12);
        Assert.True(Complex.Abs(Poly.Eval(tu.Num, z) / Poly.Eval(tu.Den, z) - want) > 1e-4);
        Assert.Throws<ArgumentException>(() => C2d(g, 0.1, "prewarp"));
        Assert.Contains("matched", Assert.Throws<ArgumentException>(() => C2d(g, 0.1, "gibtsnicht")).Message);
        // Zustandsmodell bleibt Zustandsmodell
        Assert.IsType<Ss>(C2d(g.ToSs(), 0.1, "foh"));
    }

    [Fact]
    public void D2dNeueAbtastzeit()
    {
        var g = new Tf([1.0], [1.0, 2, 1]);
        SameTf(C2d(g, 0.2), D2d(C2d(g, 0.1), 0.2), 1e-8);
        SameTf(C2d(g, 0.05, "tustin"), D2d(C2d(g, 0.1, "tustin"), 0.05, "tustin"), 1e-8);
        Assert.Throws<ArgumentException>(() => D2d(g, 0.1));
    }
}
