using System.Numerics;
using System.Text.Json;
using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>
/// Beispiele aus der MATLAB-Dokumentation (bzw. analytisch nachrechenbare Lehrbuchfälle).
/// Die Referenzwerte stehen so in der Doku (4–5 signifikante Stellen) oder sind im Kommentar hergeleitet.
/// </summary>
[Collection("Host")]
public class MatlabDocTests
{
    public MatlabDocTests()
    {
        // Plot-Aufrufe der API gehen ins Leere
        Host.Call = (op, json) => "null";
    }

    private static void Near(double expected, double actual, double tol = 1e-4) =>
        Assert.True(Math.Abs(expected - actual) <= tol * Math.Max(1, Math.Abs(expected)), $"erwartet {expected}, erhalten {actual}");

    private static void Near(double[] expected, double[] actual, double tol = 1e-4)
    {
        Assert.Equal(expected.Length, actual.Length);
        for (int i = 0; i < expected.Length; i++) Near(expected[i], actual[i], tol);
    }

    private static void Near(Matrix expected, Matrix actual, double tol = 1e-4)
    {
        Assert.Equal((expected.Rows, expected.Cols), (actual.Rows, actual.Cols));
        Near(expected.ToArray(), actual.ToArray(), tol);
    }

    private static void SameRoots(Complex[] expected, Complex[] actual, double tol = 1e-4)
    {
        Assert.Equal(expected.Length, actual.Length);
        var rest = actual.ToList();
        foreach (var e in expected)
        {
            var best = rest.OrderBy(a => Complex.Abs(a - e)).First();
            Assert.True(Complex.Abs(best - e) <= tol * Math.Max(1, Complex.Abs(e)), $"Wurzel {e} fehlt, nächste {best}");
            rest.Remove(best);
        }
    }

    private static Complex[] Re(params double[] v) => v.Select(x => new Complex(x, 0)).ToArray();

    // ---------- Lineare Algebra ----------

    [Fact] // doc: inv
    public void Inv()
    {
        var A = Mat("1 0 2; -1 5 0; 0 3 -9");
        Near(Mat("0.8824 -0.1176 0.1961; 0.1765 0.1765 0.0392; 0.0588 0.0588 -0.0980"), Script.Inv(A), 2e-4);
        Near(Eye(3), A * Script.Inv(A), 1e-12);
    }

    [Fact] // doc: det
    public void Det() => Near(-32, Script.Det(Mat("1 -2 4; -5 2 0; 1 0 3")), 1e-12);

    [Fact] // doc: mldivide, magic(3) \ [15;15;15]
    public void SolveMagic() => Near(Mat("1; 1; 1"), Solve(Mat("8 1 6; 3 5 7; 4 9 2"), Mat("15; 15; 15")), 1e-12);

    [Fact] // doc: rank(magic(4)) = 3
    public void RankMagic4() => Assert.Equal(3, Script.Rank(Mat("16 2 3 13; 5 11 10 8; 9 7 6 12; 4 14 15 1")));

    [Fact] // doc: poly(A) für A = [1 2 3; 4 5 6; 7 8 0]
    public void CharPolyAndEig()
    {
        var A = Mat("1 2 3; 4 5 6; 7 8 0");
        Near(new[] { 1.0, -6, -72, -27 }, CharPoly(A), 1e-10);
        var e = Script.Eig(A);
        Near(A.Trace(), e.Sum(z => z.Real), 1e-10);
        foreach (var l in e) Near(0, (A - l.Real * Eye(3)).Det(), 1e-8);
        SameRoots(Re(-5.7345, -0.3884, 12.1229), e);
    }

    [Fact]
    public void EigComplexAndRepeated()
    {
        SameRoots(new[] { Complex.ImaginaryOne, -Complex.ImaginaryOne }, Script.Eig(Mat("0 -1; 1 0")), 1e-12);
        SameRoots(Re(-1, -2), Script.Eig(Mat("0 1; -2 -3")), 1e-12);
        SameRoots(Re(2, 2), Script.Eig(Mat("2 1; 0 2")), 1e-6);
        // Begleitmatrix mit stark unterschiedlichen Beträgen
        SameRoots(Re(-0.001, -1, -1000), Roots(PolyFromRoots(-0.001, -1, -1000)), 1e-8);
    }

    [Fact] // Wilkinson-Polynom bis 10: Wurzeln 1 … 10
    public void RootsWilkinson10() => SameRoots(Re(Enumerable.Range(1, 10).Select(i => (double)i).ToArray()), Roots(PolyFromRoots(Enumerable.Range(1, 10).Select(i => (double)i).ToArray())), 1e-6);

    [Fact] // doc: roots([3 -2 -4]) = 1.5352, -0.8685
    public void RootsDoc()
    {
        SameRoots(Re(1.5352, -0.8685), Roots(3, -2, -4), 1e-4);
        SameRoots(Re(-1, 1), Roots(1, 0, -1), 1e-12);
        SameRoots(Re(0, 0, -2), Roots(1, 2, 0, 0), 1e-12);
    }

    [Fact] // doc: expm([1 1 0; 0 0 2; 0 0 -1])
    public void ExpmDoc() =>
        Near(Mat("2.7183 1.7183 1.0862; 0 1.0000 1.2642; 0 0 0.3679"), Script.Expm(Mat("1 1 0; 0 0 2; 0 0 -1")), 1e-4);

    [Fact]
    public void ExpmLargeNorm()
    {
        // e^(A t) für A = [0 1; -1 0] ist eine Drehung; große t testen Skalierung und Quadrierung
        var r = Script.Expm(10 * Mat("0 1; -1 0"));
        Near(Mat(FormattableString.Invariant($"{Math.Cos(10)} {Math.Sin(10)}; {-Math.Sin(10)} {Math.Cos(10)}")), r, 1e-9);
    }

    [Fact]
    public void PolyfitPolyvalConv()
    {
        var x = Linspace(-2, 3, 11);
        Near(new[] { 2.0, -3, 1 }, Polyfit(x, Polyval(new[] { 2.0, -3, 1 }, x), 2), 1e-9);
        Near(new[] { 1.0, 3, 2 }, Conv(new[] { 1.0, 1 }, new[] { 1.0, 2 }), 1e-15);
    }

    [Fact]
    public void MatrixOperators()
    {
        var A = Mat("1 2; 3 4");
        Near(Mat("7 10; 15 22"), A * A, 1e-15);
        Near(Mat("1 3; 2 4"), A.T, 0);
        Near(Mat("2 4; 6 8"), 2 * A, 0);
        Near(Mat("1 4; 9 16"), A.Times(A), 0);
        Near(Mat("7 10; 15 22"), A.Pow(2), 1e-15);
        Near(Mat("1 2 5; 3 4 6"), Matrix.Block(new Matrix[,] { { A, Mat("5; 6") } }), 0);
        Assert.Throws<ArgumentException>(() => A * Mat("1 2 3"));
        // singulär: wie MATLAB Inf mit Warnung statt Ausnahme
        Assert.All(Script.Inv(Mat("1 2; 2 4")).ToArray(), v => Assert.True(double.IsPositiveInfinity(v)));
    }

    // ---------- Systeme ----------

    [Fact] // doc: feedback(G, H) mit G = tf([2 5 1],[1 2 3]), H = zpk(-2,-10,5)
    public void FeedbackDoc()
    {
        var G = Script.Tf(new[] { 2.0, 5, 1 }, new[] { 1.0, 2, 3 });
        var H = Zpk(new[] { -2.0 }, new[] { -10.0 }, 5);
        var T = Feedback(G, H);
        // MATLAB: 0.18182 (s+10)(s+2.281)(s+0.2192) / ((s+3.419)(s^2+1.763s+1.064))
        Near(0.18182, T.Num[0] / T.Den[0], 1e-4);
        SameRoots(Re(-10, -2.281, -0.2192), Zero(T), 1e-3);
        var p = Pole(T);
        SameRoots(Re(-3.419).Concat(Roots(1, 1.763, 1.064)).ToArray(), p, 1e-3);
    }

    [Fact] // doc: margin(tf(1,[1 2 1 0])) → Gm = 2, Pm = 21.3864, Wcg = 1, Wcp = 0.6823 (Pm = 90° − 2·atan(Wcp), Wcp aus ω(1 + ω²) = 1)
    public void MarginDoc()
    {
        var m = Margin(Script.Tf(new[] { 1.0 }, new[] { 1.0, 2, 1, 0 }));
        Near(2, m.Gm, 1e-6);
        Near(21.3864, m.Pm, 1e-6);
        Near(1, m.Wcg, 1e-6);
        Near(0.6823, m.Wcp, 1e-4);
        Near(6.0206, m.GmDb, 1e-4);
    }

    [Fact] // doc: step(tf(4,[1 2 10])); ωn = √10, ζ = 1/√10 → Überschwingen e^(−πζ/√(1−ζ²)) = 35.09 %, Spitze bei π/ωd = π/3
    public void StepInfoSecondOrder()
    {
        var G = Script.Tf(new[] { 4.0 }, new[] { 1.0, 2, 10 });
        var info = StepInfo(G);
        Near(35.0920, info.Overshoot, 1e-3);
        Near(Math.PI / 3, info.PeakTime, 1e-3);
        Near(0.4 * 1.350920, info.Peak, 1e-3);
        // Anstiegs- und Einschwingzeit gegen die geschlossene Lösung y = 0.4 (1 − e^(−t)(cos 3t + sin(3t)/3))
        double Y(double t) => 0.4 * (1 - Math.Exp(-t) * (Math.Cos(3 * t) + Math.Sin(3 * t) / 3));
        double First(Func<double, bool> f) { for (double t = 0; ; t += 1e-5) if (f(t)) return t; }
        double rise = First(t => Y(t) >= 0.36) - First(t => Y(t) >= 0.04);
        Near(rise, info.RiseTime, 1e-3);
        double settle = 0; for (double t = 10; t > 0; t -= 1e-5) if (Math.Abs(Y(t) - 0.4) > 0.008) { settle = t; break; }
        Near(settle, info.SettlingTime, 1e-3);
        Assert.Equal(0, info.Undershoot);
    }

    [Fact]
    public void StepResponseMatchesClosedForm()
    {
        var r = StepResponse(Script.Tf(new[] { 4.0 }, new[] { 1.0, 2, 10 }), 6);
        for (int i = 0; i < r.T.Length; i += 37)
        {
            double t = r.T[i];
            Near(0.4 * (1 - Math.Exp(-t) * (Math.Cos(3 * t) + Math.Sin(3 * t) / 3)), r.Y[i], 1e-9);
        }
        Near(6, r.T[^1], 1e-12);
    }

    [Fact] // Impulsantwort von 1/(s+1) ist e^(−t); lsim mit Rampe: t − 1 + e^(−t)
    public void ImpulseAndLsim()
    {
        var G = Script.Tf(new[] { 1.0 }, new[] { 1.0, 1 });
        var r = ImpulseResponse(G, 5);
        for (int i = 0; i < r.T.Length; i += 50) Near(Math.Exp(-r.T[i]), r.Y[i], 1e-9);
        var t = Linspace(0, 5, 501);
        // Halteglied: Rampe wird treppenförmig, bei feinem Raster nahe an der Lösung
        var y = LsimResponse(G, t, t).Y;
        Near(5 - 1 + Math.Exp(-5), y[^1], 1e-2);
    }

    [Fact] // doc: damp(tf([2 5 1],[1 2 3])) → ωn = 1.7321, ζ = 0.5774
    public void DampDoc()
    {
        var d = Damp(Script.Tf(new[] { 2.0, 5, 1 }, new[] { 1.0, 2, 3 }));
        Assert.Equal(2, d.Length);
        foreach (var x in d) { Near(1.7321, x.Wn, 1e-4); Near(0.5774, x.Zeta, 1e-4); }
    }

    [Fact] // doc: pole(tf([4.2 0.25 -0.004],[1 9.6 17])) → -7.2576, -2.3424
    public void PoleZeroDcGain()
    {
        var sys = Script.Tf(new[] { 4.2, 0.25, -0.004 }, new[] { 1.0, 9.6, 17 });
        SameRoots(Re(-7.2576, -2.3424), Pole(sys), 1e-4);
        SameRoots(Roots(4.2, 0.25, -0.004), Zero(sys), 1e-12);
        Near(-1.0 / 3, DcGain(Script.Tf(new[] { 1.0, -1 }, new[] { 1.0, 2, 3 })), 1e-12); // doc: dcgain
        Assert.Equal(double.PositiveInfinity, DcGain(Script.Tf(new[] { 1.0 }, new[] { 1.0, 0 })));
    }

    [Fact] // ss2tf: A = [0 1; -25 -4], B = [0; 1], C = [1 0], D = 0 → 1/(s^2 + 4s + 25)
    public void SsToTfAndBack()
    {
        var sys = Script.Ss(Mat("0 1; -25 -4"), Mat("0; 1"), Mat("1 0"), 0);
        var g = Script.Tf(sys);
        Near(new[] { 1.0 }, g.Num, 1e-10);
        Near(new[] { 1.0, 4, 25 }, g.Den, 1e-10);

        foreach (var G in new[] { Script.Tf(new[] { 2.0, 1 }, new[] { 1.0, 3, 2 }), Script.Tf(new[] { 1.0, 3 }, new[] { 1.0, 1 }), Script.Tf(new[] { 5.0 }, new[] { 2.0, 1 }) })
        {
            var back = Script.Ss(G).ToTf();
            foreach (var w in new[] { 0.1, 1, 10 }) Near(Freqresp(G, new[] { w })[0].Magnitude, Freqresp(back, new[] { w })[0].Magnitude, 1e-9);
        }
    }

    [Fact]
    public void TfArithmeticAndMinreal()
    {
        var s = Script.Tf("s");
        var G = 4 / (s * s + 2 * s + 10);
        Near(new[] { 4.0 }, G.Num, 0); Near(new[] { 1.0, 2, 10 }, G.Den, 0);
        var m = Minreal((s + 1) / ((s + 1) * (s + 2)));
        Near(new[] { 1.0 }, m.Num, 1e-9); Near(new[] { 1.0, 2 }, m.Den, 1e-9);
        var text = ((s + 3) / ((s + 1) * (s + 1))).ToString().Split('\n').Select(l => l.Trim()).ToArray();
        Assert.Equal(new[] { "s + 3", "-------------", "s^2 + 2 s + 1" }, text);
        Assert.Throws<InvalidOperationException>(() => (s + 1) * Script.Tf("z", 0.1));
    }

    [Fact] // c2d(1/(s+1), 0.1): zoh → 0.09516/(z − 0.9048), tustin → (0.04762 z + 0.04762)/(z − 0.9048)
    public void C2dZohTustin()
    {
        var G = Script.Tf(new[] { 1.0 }, new[] { 1.0, 1 });
        var zoh = (Tf)C2d(G, 0.1);
        Near(new[] { 1 - Math.Exp(-0.1) }, zoh.Num, 1e-9);
        Near(new[] { 1.0, -Math.Exp(-0.1) }, zoh.Den, 1e-9);
        var tus = (Tf)C2d(G, 0.1, "tustin");
        Near(new[] { 0.047619, 0.047619 }, tus.Num, 1e-5);
        Near(new[] { 1.0, -0.904762 }, tus.Den, 1e-5);
    }

    [Fact] // c2d(tf([1 -1],[1 4 5]), 0.1): Pole e^((−2 ± j)·0.1), Gleichverstärkung bleibt −0.2
    public void C2dSecondOrder()
    {
        var Hd = (Tf)C2d(Script.Tf(new[] { 1.0, -1 }, new[] { 1.0, 4, 5 }), 0.1);
        Near(new[] { 1.0, -2 * Math.Exp(-0.2) * Math.Cos(0.1), Math.Exp(-0.4) }, Hd.Den, 1e-9);
        Near(-0.2, DcGain(Hd), 1e-9);
        var r = StepResponse(Hd, 10);
        Near(-0.2, r.Y[^1], 1e-6);
        Assert.Equal(101, r.T.Length);
    }

    [Fact] // Bode: 1/(s+1) bei ω = 1: −3.0103 dB, −45°; Integrator −90°; Totzeitfreie Allpass-Phase
    public void BodeValues()
    {
        var r = BodeResponse(Script.Tf(new[] { 1.0 }, new[] { 1.0, 1 }), new[] { 1.0 });
        Near(-3.0103, 20 * Math.Log10(r.Mag[0]), 1e-4);
        Near(-45, r.PhaseDeg[0], 1e-9);
        var i = BodeResponse(Script.Tf(new[] { 1.0 }, new[] { 1.0, 0 }), new[] { 0.1, 1, 10 });
        Near(new[] { -90.0, -90, -90 }, i.PhaseDeg, 1e-9);
        // 1/(s(s+1)^2): Phase läuft stetig von −90° nach −270°
        var p = BodeResponse(Script.Tf(new[] { 1.0 }, new[] { 1.0, 2, 1, 0 }));
        Assert.True(p.PhaseDeg[0] > -110 && p.PhaseDeg[^1] < -250 && p.PhaseDeg.Zip(p.PhaseDeg.Skip(1)).All(q => q.Second <= q.First), $"{p.PhaseDeg[0]} … {p.PhaseDeg[^1]}");
        // negative Verstärkung: −180°
        Near(-180, BodeResponse(Script.Tf(new[] { -1.0 }, new[] { 1.0, 1 }), new[] { 1e-4 }).PhaseDeg[0], 1e-2);
    }

    [Fact] // Ackermann: A = [0 1; 0 0], B = [0; 1], Pole −1, −2 → K = [2 3]; Steuerbarkeit
    public void AckerCtrbObsv()
    {
        var A = Mat("0 1; 0 0"); var B = Mat("0; 1");
        Near(Mat("2 3"), Acker(A, B, new[] { -1.0, -2 }), 1e-12);
        Assert.Equal(2, Script.Rank(Ctrb(A, B)));
        Assert.Equal(1, Script.Rank(Obsv(A, Mat("0 1"))));
        SameRoots(Re(-1, -2), Script.Eig(A - B * Acker(A, B, new[] { -1.0, -2 })), 1e-12);
    }

    [Fact]
    public void Stability()
    {
        Assert.True(IsStable(Script.Tf(new[] { 1.0 }, new[] { 1.0, 2, 10 })));
        Assert.False(IsStable(Script.Tf(new[] { 1.0 }, new[] { 1.0, -1 })));
        Assert.True(IsStable(Script.Tf(new[] { 1.0 }, new[] { 1.0, -0.5 }, 0.1)));
    }

    [Fact]
    public void PlotsCallHost()
    {
        var calls = new List<(string, string)>();
        Host.Call = (op, json) => { calls.Add((op, json)); return "null"; };
        var G = Script.Tf(new[] { 4.0 }, new[] { 1.0, 2, 10 });
        Step(G); Bode(G); MarginPlot(G); Nyquist(G); Pzmap(G); Rlocus(G); Step(C2d(G, 0.1));
        Assert.Contains(calls, c => c.Item1 == "labels" && c.Item2.Contains("\"xscale\":\"log\""));
        Assert.Contains(calls, c => c.Item1 == "plot" && c.Item2.Contains("\"style\":\"x\""));
        Assert.Contains(calls, c => c.Item1 == "plot" && c.Item2.Contains("\"style\":\"stairs\""));
        Assert.True(calls.Count(c => c.Item1 == "subplot") >= 4);
        Assert.Contains(calls, c => c.Item1 == "subplot" && c.Item2.Contains("Gm = "));
    }
}
