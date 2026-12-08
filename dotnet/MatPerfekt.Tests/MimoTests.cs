using System.Numerics;
using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>Mehrgrößensysteme: Append, Series/Parallel/Feedback für Ss, Named, Sumblk, Connect, Ss aus Tf-Matrix, TfMatrix, DcGainMatrix.</summary>
[Collection("Host")]
public class MimoTests
{
    public MimoTests() { Host.Call = (op, json) => "null"; }

    private static void SameTf(Lti want, Lti got, double tol = 1e-9)
    {
        foreach (var w in new[] { 0.01, 0.3, 1, 3, 10 })
        {
            var x = want.IsDiscrete ? Complex.Exp(new Complex(0, w * want.Ts)) : new Complex(0, w);
            Tf a = want.ToTf(), b = got.ToTf();
            Complex ga = Poly.Eval(a.Num, x) / Poly.Eval(a.Den, x), gb = Poly.Eval(b.Num, x) / Poly.Eval(b.Den, x);
            Assert.True(Complex.Abs(ga - gb) < tol * Math.Max(1, Complex.Abs(ga)), $"G({x}) = {ga} ≠ {gb}");
        }
    }

    private static readonly Tf G1 = Tf([2], [1, 3]), G2 = Tf([1, 1], [1, 2, 5]), H = Tf([1], [0.1, 1]);

    [Fact]
    public void AppendIstBlockdiagonal()
    {
        var s = Append(G1, G2);
        Assert.Equal((2, 2, 3), (s.Ny, s.Nu, s.Order));
        SameTf(G1, s[0, 0]); SameTf(G2, s[1, 1]);
        Assert.Equal(0, DcGain(s[0, 1]), 12); Assert.Equal(0, DcGain(s[1, 0]), 12);
    }

    [Fact]
    public void SeriesParallelFeedbackWieBeiTf()
    {
        Ss a = G1.ToSs(), b = G2.ToSs(), h = H.ToSs();
        SameTf(Series((Lti)G1, G2), Series(a, b));
        SameTf(Parallel((Lti)G1, G2), Parallel(a, b));
        SameTf(Feedback((Lti)G1, H), Feedback(a, h));
        SameTf(Feedback((Lti)G1, H, +1), Feedback(a, h, +1));
        Assert.Throws<ArgumentException>(() => Series(Append(G1, G2), a));
    }

    [Fact]
    public void ConnectMitSumblkErgibtDenRegelkreis()
    {
        var c = Named(Tf([2, 1], [1, 0]), "e", "u");
        var g = Named(G2, "u", "y");
        var t = Connect([c, g, Sumblk("e = r - y")], "r", "y");
        SameTf(Feedback(Series((Lti)Tf([2, 1], [1, 0]), G2), 1), t);
        Assert.Equal(["r"], t.InputName); Assert.Equal(["y"], t.OutputName);
        // zweiter Ausgang: Stellgröße
        var tu = Connect([c, g, Sumblk("e = r - y")], ["r"], ["y", "u"]);
        Assert.Equal(2, tu.Ny);
        SameTf(Feedback((Lti)Tf([2, 1], [1, 0]), G2), tu[1, 0]);
    }

    [Fact]
    public void ConnectMeldetFehler()
    {
        var g = Named(G2, "u", "y");
        Assert.Contains("mit nichts verbunden", Assert.Throws<ArgumentException>(() => Connect([g], "r", "y")).Message);
        Assert.Contains("keine Namen", Assert.Throws<ArgumentException>(() => Connect([G2], "u", "y")).Message);
        Assert.Contains("gibt es nicht", Assert.Throws<ArgumentException>(() => Connect([g], "u", "z")).Message);
        // algebraische Schleife: y = u, u = y + r mit Mitkopplung 1
        var k = Named((Tf)1.0, "e", "y");
        Assert.Contains("algebraische Schleife", Assert.Throws<ArgumentException>(() => Connect([k, Sumblk("e = r + y")], "r", "y")).Message);
        Assert.Throws<ArgumentException>(() => Sumblk("e = r * y"));
    }

    [Fact]
    public void SumblkMitBreite()
    {
        var s = Sumblk("e = r - y", 2);
        Assert.Equal(["r(1)", "r(2)", "y(1)", "y(2)"], s.InputName);
        Assert.Equal(["e(1)", "e(2)"], s.OutputName);
        Assert.Equal(-1, s.D[1, 3]); Assert.Equal(1, s.D[0, 0]); Assert.Equal(0, s.D[0, 1]);
    }

    [Fact]
    public void TfMatrixHinUndZurueck()
    {
        Lti[,] g = { { G1, G2 }, { H, (Tf)0.5 } };
        var s = Ss(g);
        Assert.Equal((2, 2), (s.Ny, s.Nu));
        Assert.Equal(4, s.Order); // 1 + 2 + 1, minimal
        var t = TfMatrix(s);
        SameTf(G1, t[0, 0]); SameTf(G2, t[0, 1]); SameTf(H, t[1, 0]); SameTf((Tf)0.5, t[1, 1]);
        var k = DcGainMatrix(s);
        Assert.Equal(2.0 / 3, k[0, 0], 12); Assert.Equal(0.2, k[0, 1], 12); Assert.Equal(1, k[1, 0], 12); Assert.Equal(0.5, k[1, 1], 12);
        Assert.Throws<ArgumentException>(() => DcGainMatrix(Tf([1], [1, 0])));
    }

    [Fact]
    public void GemeinsameNennerWerdenGekuerzt()
    {
        // zwei Kanäle mit gleichem Pol: minimal reicht ein Zustand
        Lti[,] g = { { Tf([1], [1, 1]), Tf([2], [1, 1]) } };
        Assert.Equal(1, Ss(g).Order);
    }

    [Fact]
    public void ZeitdiskretUndGemischt()
    {
        var a = C2d(G1, 0.1); var b = C2d(G2, 0.1);
        SameTf(Series((Lti)a, b), Series(a.ToSs(), b.ToSs()));
        Assert.Contains("gemischt", Assert.Throws<ArgumentException>(() => Append(a, G2)).Message);
        Assert.Contains("Abtastzeiten", Assert.Throws<ArgumentException>(() => Append(a, C2d(G2, 0.2))).Message);
    }

    [Fact]
    public void StepZeichnetEinRasterJeKanal()
    {
        var calls = new List<string>();
        Host.Call = (op, json) => { calls.Add(op + json); return "null"; };
        Step(5, Append(G1, G2));
        Assert.Equal(4, calls.Count(c => c.StartsWith("subplot")));
    }
}
