using System.Globalization;
using System.Numerics;
using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>
/// Zeitdiskrete Identifikation, Datenwerkzeuge, Testsignale, Validierung und rekursive Schätzung: bekannte Systeme aus
/// simulierten Daten zurückgewinnen. Die Messdaten mit Rauschen kommen aus tests/matlab-vergleich/ident_*.csv
/// (dieselben wie im MATLAB-Vergleich), Abweichungen werden an der geschätzten Standardabweichung gemessen.
/// </summary>
[Collection("Host")]
public class IdentDiscreteTests
{
    public IdentDiscreteTests() { Host.Call = (op, json) => "null"; }

    private static string Ordner()
    {
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d != null; d = d.Parent)
        {
            var p = Path.Combine(d.FullName, "tests", "matlab-vergleich");
            if (Directory.Exists(p)) return p;
        }
        throw new DirectoryNotFoundException("tests/matlab-vergleich");
    }
    private static IdData Csv(string name, double ts)
    {
        var rows = File.ReadAllLines(Path.Combine(Ordner(), name)).Where(l => l.Trim() != "")
            .Select(l => l.Split(',').Select(v => double.Parse(v, CultureInfo.InvariantCulture)).ToArray()).ToArray();
        int c = rows[0].Length;
        return new IdData(rows.Select(r => r[c - 1]).ToArray(), rows.Select(r => r[c - 2]).ToArray(), ts) { Y0 = 0, U0 = 0 };
    }
    private static readonly double[] ATrue = [1, -1.5, 0.7], BTrue = [0, 1, 0.5], CTrue = [1, -1, 0.2];

    /// <summary>Jeder Parameter höchstens k Standardabweichungen von der Wahrheit</summary>
    private static void NaheWahrheit(IdModel m, double[] wahr, double k = 4)
    {
        Assert.Equal(wahr.Length, m.Parameters.Count);
        for (int i = 0; i < wahr.Length; i++)
        {
            var p = m.Parameters[i];
            Assert.True(Math.Abs(p.Value - wahr[i]) <= k * p.Std, $"{p.Name}: {p.Value} ± {p.Std}, wahr {wahr[i]}");
        }
    }

    private static IdData ArxDaten(int n, double sd, int seed)
    {
        Rng(seed);
        var u = Idinput(n, "rbs");
        var e = Randn(n).Select(v => sd * v).ToArray();
        var y = Filter(BTrue, ATrue, u).Zip(Filter([1.0], ATrue, e), (a, b) => a + b).ToArray();
        return new IdData(y, u, 1) { Y0 = 0, U0 = 0 };
    }

    [Fact]
    public void ArxOhneRauschenExakt()
    {
        var m = Arx(ArxDaten(300, 0, 1), 2, 2, 1);
        for (int i = 0; i < 3; i++) { Assert.Equal(ATrue[i], m.A[i], 10); Assert.Equal(BTrue[i], m.B[i], 10); }
        Assert.Equal(1, m.Nk);
        Assert.True(m.Fit > 99.999);
        Assert.Equal("ARX", m.Structure);
        Assert.True(m.Sys.IsDiscrete);
        // B/A als Übertragungsfunktion in z: (z + 0,5)/(z² − 1,5 z + 0,7)
        Assert.Equal([1.0, 0.5], m.Sys.Num.Select(v => Math.Round(v, 9)).ToArray());
    }

    [Fact]
    public void ArxMitWeissemRauschenUndStandardabweichung()
    {
        var m = Arx(ArxDaten(2000, 0.3, 2), 2, 2, 1);
        NaheWahrheit(m, [-1.5, 0.7, 1, 0.5]);
        Assert.InRange(m.NoiseVariance, 0.08, 0.1);
    }

    [Fact]
    public void ArmaxLjungBeispiel()
    {
        var d = Csv("ident_armax.csv", 1);
        var m = Armax(d, 2, 2, 2, 1);
        NaheWahrheit(m, [-1.5, 0.7, 1, 0.5, -1, 0.2]);
        // Arx ist bei farbigem Rauschen verzerrt, Armax nicht: Armax sagt besser vorher
        var arx = Arx(d, 2, 2, 1);
        Assert.True(m.Fit > arx.Fit, $"Armax {m.Fit} %, Arx {arx.Fit} %");
        Assert.True(m.Fpe < arx.Fpe);
        Assert.InRange(m.NoiseVariance, 0.2, 0.3);   // σ = 0,5
    }

    [Fact]
    public void OeUndBjBoxJenkinsSystem()
    {
        var d = Csv("ident_bj.csv", 1);
        var oe = Oe(d, 2, 2, 1);
        NaheWahrheit(oe, [1, 0.5, -1.2, 0.5], 5);
        var bj = Bj(d, 2, 1, 1, 2, 1);
        NaheWahrheit(bj, [1, 0.5, 0.5, -0.8, -1.2, 0.5]);
        Assert.Equal("BJ", bj.Structure);
        // Störmodell C/D = (1 + 0,5 q⁻¹)/(1 − 0,8 q⁻¹)
        Assert.True(bj.Noise.IsDiscrete);
        Assert.True(bj.Fit > oe.Fit);
    }

    [Fact]
    public void ImpulseestFirExakt()
    {
        Rng(3);
        var u = Idinput(400, "rgs");
        var g = new[] { 0.0, 0.5, 0.3, 0.1, -0.05 };
        var y = Filter(g, [1.0], u);
        var m = Impulseest(new IdData(y, u, 0.01) { Y0 = 0, U0 = 0 }, 8, 0);
        for (int i = 0; i < 8; i++) Assert.Equal(i < g.Length ? g[i] : 0, m.B[i], 9);
        Assert.Equal("FIR", m.Structure);
    }

    [Fact]
    public void SpaUndEtfeTreffenDenFrequenzgang()
    {
        var d = Csv("ident_armax.csv", 1);
        var g = Tf([0, 1, 0.5], [1, -1.5, 0.7], 1);
        var w = new[] { 0.05, 0.1, 0.2, 0.4 };
        var wahr = Freqresp(g, w);
        var s = Spa(d, 60, w);
        for (int i = 0; i < w.Length; i++) Assert.True(Complex.Abs(s.H[i] - wahr[i]) < 0.15 * Complex.Abs(wahr[i]), $"spa bei {w[i]}: {s.H[i]} statt {wahr[i]}");
        var e = Etfe(d, 30);
        int k = Array.FindIndex(e.W, x => x >= 0.2);
        var h = Freqresp(g, [e.W[k]])[0];
        Assert.True(Complex.Abs(e.H[k] - h) < 0.25 * Complex.Abs(h), $"etfe bei {e.W[k]}: {e.H[k]} statt {h}");
        Assert.Equal("spa", s.Method);
        Bode(s, Arx(d, 2, 2, 1));
    }

    [Fact]
    public void CraFindetDieImpulsantwort()
    {
        Rng(5);
        var u = Idinput(2000, "rgs");
        var y = Filter([0, 1, 0.5], [1, -0.5], u);
        var g = Cra(new IdData(y, u, 1) { Y0 = 0, U0 = 0 }, 10);
        var wahr = Filter([0, 1, 0.5], [1, -0.5], [1.0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        for (int i = 0; i <= 10; i++) Assert.True(Math.Abs(g[i] - wahr[i]) < 0.08, $"g({i}) = {g[i]}, wahr {wahr[i]}");
    }

    [Fact]
    public void N4sidOhneRauschenExaktUndSsest()
    {
        var gd = C2d(Tf([2], [1, 0.8, 1]), 0.1);
        Rng(7);
        var u = Idinput(600, "rbs", [0, 0.2]);
        var y = Filter(new[] { 0.0 }.Concat(gd.ToTf().Num).ToArray(), gd.ToTf().Den, u);   // Zähler eine Potenz niedriger: ein Takt Verzögerung
        var d = new IdData(y, u, 0.1) { Y0 = 0, U0 = 0 };
        var m = N4sid(d, 2);
        var pw = Pole(gd).OrderBy(p => p.Imaginary).ToArray();
        var pm = Pole(m.Ss).OrderBy(p => p.Imaginary).ToArray();
        for (int i = 0; i < 2; i++) Assert.True(Complex.Abs(pw[i] - pm[i]) < 1e-6, $"{pm[i]} statt {pw[i]}");
        Assert.True(m.Fit > 99.99);
        // Ssest zeitkontinuierlich über D2c: Pole −0,4 ± 0,9165i
        var s = Ssest(d, 2);
        Assert.False(s.Ss.IsDiscrete);
        foreach (var p in Pole(s.Ss)) Assert.True(Math.Abs(p.Real + 0.4) < 1e-3 && Math.Abs(Math.Abs(p.Imaginary) - Math.Sqrt(0.84)) < 1e-3, $"Pol {p}");
        Assert.Equal(2, DcGain(s.Ss), 3);
        var sd = Ssest(d, 2, discrete: true);
        Assert.True(sd.Ss.IsDiscrete);
        Assert.True(sd.Fit > 99.9);
    }

    [Fact]
    public void SsestMitRauschen()
    {
        var s = Ssest(Csv("ident_kont.csv", 0.1), 2);
        foreach (var p in Pole(s.Ss)) Assert.True(Math.Abs(p.Real + 0.4) < 0.02 && Math.Abs(Math.Abs(p.Imaginary) - Math.Sqrt(0.84)) < 0.02, $"Pol {p}");
        Assert.True(s.Fit > 95);
    }

    [Fact]
    public void D2cUmkehrungVonC2d()
    {
        Lti g = Tf([1, 3], [1, 4, 6, 4]);
        foreach (var method in new[] { "zoh", "tustin" })
        {
            var back = D2c(C2d(g, 0.2, method), method).ToTf();
            var gt = g.ToTf();
            Assert.Equal(gt.Den.Length, back.Den.Length);
            for (int i = 0; i < gt.Den.Length; i++) Assert.Equal(gt.Den[i], back.Den[i] / back.Den[0], 8);
            var nb = back.Num.Select(v => v / back.Den[0]).SkipWhile(v => Math.Abs(v) < 1e-9).ToArray();
            for (int i = 0; i < gt.Num.Length; i++) Assert.Equal(gt.Num[i], nb[i], 8);
        }
        var dss = D2c(C2d(Ss(g), 0.1));
        Assert.True(dss is Ss, dss.GetType().Name + " " + C2d(Ss(g), 0.1).GetType().Name);
        var ex = Assert.Throws<ArgumentException>(() => D2c(Tf([1], [1, 0.5], 1)));
        Assert.Contains("negativen reellen Achse", ex.Message);
    }

    [Fact]
    public void DetrendRetrendMergeAusschnitt()
    {
        var t = Enumerable.Range(0, 100).Select(k => k * 0.5).ToArray();
        var y = t.Select(x => 3 + 0.2 * x + Math.Sin(x)).ToArray();
        var u = t.Select(x => 1 + Math.Cos(x)).ToArray();
        var d = new IdData(y, u, 0.5);
        var d1 = Detrend(d, 1);
        Assert.Equal(0, d1.Y0); Assert.Equal(0, d1.U0);
        Assert.True(Math.Abs(d1.Trend.YSlope - 0.2) < 0.02, $"Steigung {d1.Trend.YSlope}");
        var back = Retrend(d1);
        for (int i = 0; i < y.Length; i++) { Assert.Equal(y[i], back.Y[i], 10); Assert.Equal(u[i], back.U[i], 10); }
        var d0 = Detrend(d);
        Assert.Equal(0, d0.Y.Average(), 10);

        Assert.Equal(0.5, d.Ts);
        var a = d[..40]; var b = d[40..];
        Assert.Equal(40, a.Length); Assert.Equal(60, b.Length); Assert.Equal(20, b.T[0]);
        var m = Merge(a, b);
        Assert.Equal(2, m.Experiments);
        Assert.Equal(100, m.Length);
        Assert.Same(b, m.GetExp(1));
        Assert.Throws<ArgumentException>(() => Merge(a, new IdData(y, u, 0.1)));
        Assert.Throws<InvalidOperationException>(() => m[..10]);
        Assert.Contains("2 Versuche", m.ToString());
    }

    [Fact]
    public void MergeSchaetztAusZweiVersuchen()
    {
        var d1 = ArxDaten(300, 0.1, 11); var d2 = ArxDaten(300, 0.1, 12);
        var m = Arx(Merge(d1, d2), 2, 2, 1);
        NaheWahrheit(m, [-1.5, 0.7, 1, 0.5]);
        Assert.Equal(600, m.N);
        Assert.Throws<ArgumentException>(() => Tfest(Merge(d1, d2), 2));
    }

    [Fact]
    public void IdinputSignale()
    {
        Rng(1);
        var rbs = Idinput(500, "rbs", null, [0, 5]);
        Assert.True(rbs.All(v => v == 0 || v == 5));
        Rng(1);
        Assert.Equal(rbs, Idinput(500, "rbs", null, [0, 5]));   // wiederholbar
        var prbs = Idinput(63, "prbs");
        Assert.Equal(32, prbs.Count(v => v == 1));   // Folge maximaler Länge 2^6 − 1: 32 Einsen, 31 Minus-Einsen
        var slow = Idinput(630, "prbs", [0, 0.1]);
        Assert.True(Enumerable.Range(0, 63).All(k => slow.Skip(10 * k).Take(10).Distinct().Count() == 1));
        var rgs = Idinput(5000, "rgs", null, [1, 3]);
        Assert.Equal(2, rgs.Average(), 6);
        Assert.Equal(1, Std(rgs), 6);
        int Wechsel(double[] x) => Enumerable.Range(1, x.Length - 1).Count(i => Math.Sign(x[i]) != Math.Sign(x[i - 1]));
        Assert.True(Wechsel(Idinput(2000, "rbs", [0, 0.1])) < Wechsel(Idinput(2000, "rbs")) / 4);
        var sine = Idinput(300, "sine", [0, 0.3]);
        Assert.Equal(1, sine.Max(Math.Abs), 9);
        Assert.Throws<ArgumentException>(() => Idinput(100, "weiss"));
    }

    [Fact]
    public void ButterUndFiltfilt()
    {
        var (b, a) = Butter(4, 0.3);
        Assert.Equal(1, Poly.Eval(b, 1.0) / Poly.Eval(a, 1.0), 12);
        Assert.Equal(0, Poly.Eval(b, -1.0) / Poly.Eval(a, -1.0), 12);
        // −3 dB bei der Grenzfrequenz
        var h = Poly.Eval(b, Complex.FromPolarCoordinates(1, 0.3 * Math.PI)) / Poly.Eval(a, Complex.FromPolarCoordinates(1, 0.3 * Math.PI));
        Assert.Equal(1 / Math.Sqrt(2), Complex.Abs(h), 9);
        var (bh, ah) = Butter(3, 0.6, "high");
        Assert.Equal(1, Math.Abs(Poly.Eval(bh, -1.0) / Poly.Eval(ah, -1.0)), 12);
        var c = Filtfilt(b, a, Enumerable.Repeat(2.5, 100).ToArray());
        Assert.All(c, v => Assert.Equal(2.5, v, 9));
    }

    [Fact]
    public void ResampleDuenntAus()
    {
        var t = Enumerable.Range(0, 1000).Select(k => k * 0.01).ToArray();
        var d = new IdData(t, t.Select(x => Math.Sin(x)).ToArray(), t.Select(x => Math.Cos(x)).ToArray());
        var r = Resample(d, 0.1);
        Assert.Equal(0.1, r.Ts, 12);
        Assert.Equal(100, r.Length);
        for (int i = 10; i < 90; i++) Assert.Equal(Math.Sin(r.T[i]), r.Y[i], 3);
        Assert.Equal(0.05, Resample(d, 1, 5).Ts, 12);
    }

    [Fact]
    public void PredictUndCompare()
    {
        var d = Csv("ident_armax.csv", 1);
        var m = Armax(d, 2, 2, 2, 1);
        var p1 = Predict(m, d, 1);
        var e = d.Y.Select((v, i) => v - p1[i]).ToArray();
        Assert.True(Math.Abs(m.Mse - e.Select(v => v * v).Average()) < 1e-10, $"{m.Mse} statt {e.Select(v => v * v).Average()}");
        // weiter voraus wird die Vorhersage schlechter, unendlich weit ist die Simulation
        var f = new[] { 1, 5, int.MaxValue }.Select(k => Compare(d, k, m)[0]).ToArray();
        Assert.True(f[0] > f[1] && f[1] > f[2], string.Join(", ", f));
        var sim = Predict(m, d, 100000);
        var direkt = Filter(m.B, Poly.Mul(m.A, m.F), d.U);
        for (int i = 0; i < 50; i++) Assert.Equal(direkt[i], sim[i], 10);
    }

    [Fact]
    public void ResidUndOrdnungswahl()
    {
        var d = Csv("ident_armax.csv", 1);
        var r = Resid(d, Armax(d, 2, 2, 2, 1));
        Assert.True(r.OutsideAuto <= 1 && r.OutsideCross <= 1, r.ToString());
        Assert.Equal(1, r.Ree[0], 12);
        var falsch = Resid(d, Arx(d, 1, 1, 1));
        Assert.False(falsch.IsWhite);
        // Aic/Fpe: auf reinen ARX-Daten ist Ordnung 1 viel schlechter, höhere Ordnungen als 2 bringen kaum noch etwas
        var da = ArxDaten(1000, 0.3, 21);
        var ms = Enumerable.Range(1, 4).Select(n => Arx(da, n, n, 1)).ToArray();
        var aic = Aic(ms); var fpe = Fpe(ms);
        Assert.True(aic[1] < aic[0] - 100 && Math.Abs(aic[3] - aic[1]) < 5, string.Join(", ", aic));
        Assert.True(fpe[1] < fpe[0] / 10 && Math.Abs(fpe[3] - fpe[1]) < 0.01 * fpe[1], string.Join(", ", fpe));
    }

    [Fact]
    public void RekursivWieBatchUndMitVergessen()
    {
        var d = ArxDaten(500, 0.1, 31);
        var r = Rarx(d, 2, 2, 1);
        var batch = Arx(d, 2, 2, 1);
        for (int i = 0; i < 4; i++) Assert.Equal(batch.Parameters[i].Value, r.Model.Parameters[i].Value, 3);
        Assert.Equal(500, r.Theta.Rows);
        // Strecke ändert die Verstärkung in der Mitte: mit Vergessen folgt die Schätzung
        var est = new RecursiveArx(1, 1, 1, 0.95);
        Rng(4);
        var u = Idinput(400, "rbs");
        double y = 0, uPrev = 0;
        for (int k = 0; k < 400; k++)
        {
            double b = k < 200 ? 1 : 2;
            y = 0.8 * y + b * uPrev;
            est.Step(y, u[k]);
            uPrev = u[k];
        }
        Assert.Equal(-0.8, est.A[1], 4);
        Assert.Equal(2, est.B[1], 4);
        Assert.True(Math.Abs(est.Error) < 1e-3, $"Fehler {est.Error}");
    }

    [Fact]
    public void GreyestFederMasseDaempfer()
    {
        // m·x'' + c·x' + k·x = F, m = 1 bekannt, c und k gesucht
        Lti Modell(double[] p) => Tf([1], [1, p[0], p[1]]);
        var t = Enumerable.Range(0, 801).Select(k => k * 0.025).ToArray();
        Rng(9);
        var u = Idinput(t.Length, "rbs", [0, 0.05]);
        var y = LsimResponse(Modell([0.6, 4]), u, t, "zoh").Y;
        var g = Greyest(new IdData(t, y, u) { Y0 = 0, U0 = 0 }, Modell, [1, 2], ["c", "k"]);
        Assert.Equal(0.6, g.P[0], 5); Assert.Equal(4, g.P[1], 5);
        Assert.Equal("c", g.Parameters[0].Name);
        Assert.True(g.Fit > 99.99);
    }

    [Fact]
    public void ProcestMitWendetangenteUndPresent()
    {
        var t = Linspace(0, 20, 2001);
        var g = Tf([2], [3, 1]); g.InputDelay = 0.8;
        var p = Procest(IdData.Step(t, StepResponse(g, t).Y), "P1D");
        Assert.True(Math.Abs(p.TE - 0.8) < 0.01 && Math.Abs(p.TB - 3) < 0.01, $"T_E = {p.TE}, T_B = {p.TB}");
        Assert.Equal(["Kp", "Tp1", "Td"], p.Parameters.Select(x => x.Name).ToArray());
        var sb = new StringWriter(); var old = Console.Out; Console.SetOut(sb);
        try { Present(Arx(ArxDaten(300, 0.1, 1), 2, 2, 1)); } finally { Console.SetOut(old); }
        Assert.Contains("a1 = ", sb.ToString());
        Assert.Contains("±", sb.ToString());
        Assert.Contains("FPE", sb.ToString());
    }

    [Fact]
    public void Fehlermeldungen()
    {
        var t = new double[] { 0, 1, 2.5, 3, 4, 5, 6, 7, 8, 9, 10 };
        var ung = new IdData(t, t.Select(x => x * x).ToArray(), t);
        Assert.True(double.IsNaN(ung.Ts));
        Assert.Contains("gleichmäßig", Assert.Throws<ArgumentException>(() => Arx(ung, 1, 1)).Message);
        var d = ArxDaten(100, 0, 1);
        Assert.Throws<ArgumentException>(() => Arx(d, 1, 0));
        Assert.Throws<ArgumentException>(() => Butter(2, 1.5));
        Assert.Throws<ArgumentException>(() => N4sid(d, 30));
        Assert.Contains("Ts", Assert.Throws<ArgumentException>(() => Predict(Arx(d, 2, 2), new IdData(d.Y, d.U, 0.5) { Y0 = 0, U0 = 0 })).Message);
    }
}
