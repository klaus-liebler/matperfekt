using System.Numerics;
using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;
using Quaternion = MatPerfekt.Scripting.Quaternion;

namespace MatPerfekt.Tests;

/// <summary>
/// Zustandsschätzung: Zustandsmodelle mit mehreren Ein- und Ausgängen, Kalman/Estim/Lqg (Zahlen gegen MATLAB in
/// MatlabVergleichTests.Schaetzung), Filterobjekte KF/EKF/UKF, Komplementärfilter und Lage aus IMU-Daten.
/// Geprüft werden Eigenschaften: Fehler kleiner als die Messung, Separationsprinzip, Konvergenz zur stationären Lösung.
/// </summary>
[Collection("Host")]
public class EstimationTests
{
    private static readonly Ss Strecke = new(Mat("0.9 0.1; 0 0.8"), Mat("0; 1"), Mat("1 0"), Mat("0"), 0.1);

    [Fact]
    public void SsMitMehrerenEinUndAusgaengen()
    {
        var s = new Ss(Mat("-1 1; 0 -2"), Mat("1 0.5; 0 1"), Mat("1 0; 0 1"), Mat("0"));
        Assert.Equal((2, 2), (s.Ny, s.Nu));
        Assert.False(s.IsSiso);
        Assert.Equal(new double[,] { { 0, 0 }, { 0, 0 } }, s.D.ToMathNet().ToArray()); // D = 0 wird zur Nullmatrix
        var g = s[1, 1].ToTf();                         // Eingang 2 → Ausgang 2: 1/(s + 2)
        Assert.Equal(0.5, DcGain(g), 12);
        var e = Assert.Throws<InvalidOperationException>(() => s.ToTf());
        Assert.Contains("sys[i, j]", e.Message);
        Assert.Contains("2 Eingänge", s.ToString());
        Assert.Throws<ArgumentException>(() => new Ss(Mat("-1"), Mat("1 2"), Mat("1"), Mat("0 0 0")));
    }

    [Fact]
    public void KalmanFiltertVerrauschteMessung()
    {
        // PT1-ähnliche Strecke mit Prozessrauschen; Kalman („current“) schätzt x1 besser als die Messung selbst
        var sys = new Ss(Mat("0.95"), Mat("0.05 1"), Mat("1"), Mat("0 0"), 0.1);  // Eingänge [u w]
        double q = 0.01, r = 1;
        var kf = Kalman(sys, Mat("0.01"), Mat("1"));
        Rng(4);
        int n = 2000;
        var w = Randn(n); var v = Randn(n);
        double x = 0, errMess = 0, errKalman = 0;
        var u = Enumerable.Range(0, n).Select(k => k % 200 < 100 ? 1.0 : -1.0).ToArray();
        var y = new double[n]; var xs = new double[n];
        for (int k = 0; k < n; k++) { xs[k] = x; y[k] = x + Math.Sqrt(r) * v[k]; x = 0.95 * x + 0.05 * u[k] + Math.Sqrt(q) * w[k]; }
        var t = Enumerable.Range(0, n).Select(k => k * 0.1).ToArray();
        var est = Lsim(kf.Kest, Columns(u, y), t).Out(1);   // Ausgänge [ŷ; x̂]: x̂ ist Ausgang 1
        for (int k = 100; k < n; k++) { errMess += Math.Pow(y[k] - xs[k], 2); errKalman += Math.Pow(est[k] - xs[k], 2); }
        Assert.True(errKalman < 0.2 * errMess, $"Kalman {errKalman / (n - 100):F3}, Messung {errMess / (n - 100):F3}");
        // stationäre Fehlervarianz nach der Messung (Z) passt zur beobachteten
        Assert.InRange(errKalman / (n - 100), 0.5 * kf.Z[0, 0], 1.5 * kf.Z[0, 0]);
    }

    [Fact]
    public void KalmanFilterObjektKonvergiertZurStationaerenLoesung()
    {
        var sys = new Ss(Strecke.A, Mat("0 1; 1 0.5"), Strecke.C, Mat("0 0"), 0.1);  // [u w]
        var stat = Kalman(sys, Mat("0.2"), Mat("0.5"));
        var g = Mat("1; 0.5");
        var kf = new KalmanFilter(Strecke, g * Mat("0.2") * g.T, Mat("0.5"), p0: Eye(2) * 100);
        for (int k = 0; k < 300; k++) { kf.Predict(0); kf.Correct(0); }
        // nach der Korrektur: P = Z, eine Vorhersage weiter: P = P der stationären Lösung
        AssertNah(stat.Z, kf.StateCovariance, 1e-9);
        kf.Predict(0);
        AssertNah(stat.P, kf.StateCovariance, 1e-9);
        Assert.Throws<ArgumentException>(() => kf.Predict(1, 2));
        Assert.Throws<ArgumentException>(() => new KalmanFilter(Mat("1 0; 0 1"), Mat("1 0 0")));
    }

    [Fact]
    public void BeobachterMitPolvorgabe()
    {
        // L so, dass A − L·C die Pole 0,2 und 0,3 hat; der Schätzfehler verschwindet nach wenigen Schritten
        var L = Place(Strecke.A.T, Strecke.C.T, new[] { 0.2, 0.3 }).T;
        var est = Estim(new Ss(Strecke.A, Strecke.B, Strecke.C, Strecke.D, 0.1), L, known: [0]);
        Assert.Equal(new[] { 0.2, 0.3 }, Pole(new Ss(est.A, est.B, est.C, est.D, 0.1)).Select(z => Math.Round(z.Real, 9)).OrderBy(z => z));
        var t = Enumerable.Range(0, 30).Select(k => k * 0.1).ToArray();
        var u = t.Select(z => Math.Sin(z)).ToArray();
        var sim = Lsim(Strecke, Columns(u), t, Mat("1; -1"));    // wahre Strecke startet woanders als der Beobachter (0)
        var xh = Lsim(est, Columns(u, sim.Out(0)), t);
        for (int i = 0; i < 2; i++) Assert.True(Math.Abs(xh.Out(1 + i)[^1] - sim.State(i)[^1]) < 1e-8);
        Assert.True(Math.Abs(xh.Out(1)[0] - sim.State(0)[0]) > 0.5);
    }

    [Fact]
    public void LqgSeparationsprinzip()
    {
        // Pole des geschlossenen Kreises = Pole der Zustandsrückführung ∪ Pole des Beobachters
        var sys = new Ss(Mat("-1 1; 0 -2"), Mat("0; 1"), Mat("1 0"), Mat("0"));
        var reg = Lqg(sys, Diag(1, 1, 1), Diag(1, 1, 0.1));
        var K = Lqr(sys.A, sys.B, Eye(2), Mat("1")).K;
        var noisy = new Ss(sys.A, Mat("0 1 0; 1 0 1"), sys.C, Mat("0 0 0"));
        var L = Kalman(noisy, Eye(2), Mat("0.1")).L;
        var kreis = Feedback(sys, reg, +1);
        var soll = (sys.A - sys.B * K).Eig().Concat((sys.A - L * sys.C).Eig()).OrderBy(z => z.Real).ThenBy(z => z.Imaginary).ToArray();
        var ist = Pole(kreis).OrderBy(z => z.Real).ThenBy(z => z.Imaginary).ToArray();
        Assert.Equal(soll.Length, ist.Length);
        for (int i = 0; i < soll.Length; i++) Assert.True(Complex.Abs(soll[i] - ist[i]) < 1e-6, $"{soll[i]} statt {ist[i]}");
        Assert.Throws<ArgumentException>(() => Lqg(sys, Eye(2), Eye(3)));
    }

    [Fact]
    public void EkfUndUkfVerfolgenEinPendel()
    {
        // Pendel φ'' = −sin φ, gemessen wird nur sin(φ) mit Rauschen; beide Filter finden φ und ω
        double dt = 0.05;
        Func<double[], double[]> f = x => [x[0] + dt * x[1], x[1] - dt * Math.Sin(x[0])];
        Func<double[], double[]> h = x => [Math.Sin(x[0])];
        var ekf = new ExtendedKalmanFilter(f, h, [0, 0], Eye(2), Eye(2) * 1e-5, Mat("0.01"));
        var ukf = new UnscentedKalmanFilter(f, h, [0, 0], Eye(2), Eye(2) * 1e-5, Mat("0.01"));
        Rng(7);
        double[] x = [1.0, 0];
        double eE = 0, eU = 0;
        for (int k = 0; k < 400; k++)
        {
            x = f(x);
            double y = Math.Sin(x[0]) + 0.1 * Randn();
            ekf.Predict(); ekf.Correct(y);
            ukf.Predict(); ukf.Correct(y);
            if (k >= 200) { eE += Math.Pow(ekf.State[0] - x[0], 2); eU += Math.Pow(ukf.State[0] - x[0], 2); }
        }
        Assert.True(Math.Sqrt(eE / 200) < 0.05, $"EKF {Math.Sqrt(eE / 200)}");
        Assert.True(Math.Sqrt(eU / 200) < 0.05, $"UKF {Math.Sqrt(eU / 200)}");
        Assert.Single(ekf.Residual);
        Assert.Throws<ArgumentException>(() => ekf.Correct(1, 2));
    }

    [Fact]
    public void KomplementaerfilterUnterdruecktDrift()
    {
        // Kreisel mit Offset 0,05 rad/s driftet beim Integrieren weg; der Komplementärfilter bleibt beim wahren Winkel 0,3
        var cf = new ComplementaryFilter(0.01, 1);
        Rng(2);
        double nurKreisel = 0;
        for (int k = 0; k < 3000; k++) { cf.Step(0.3 + 0.05 * Randn(), 0.05); nurKreisel += 0.05 * 0.01; }
        Assert.InRange(cf.Angle, 0.3 + 0.05 * 0.99 - 0.02, 0.3 + 0.05 * 0.99 + 0.02);   // bleibende Abweichung Offset·T
        Assert.True(nurKreisel > 1.4);
        Assert.Equal(1 / 1.01, cf.Alpha, 12);
    }

    [Fact]
    public void ImuFilterFindetDieNeigung()
    {
        // In Ruhe um 30° um x geneigt: die Beschleunigung zeigt (0, sin 30°, cos 30°) im Körpersystem
        var imu = new ImuFilter(100, gain: 2);
        double phi = 30 * Math.PI / 180;
        for (int k = 0; k < 1000; k++) imu.Step([0, Math.Sin(phi), Math.Cos(phi)], [0, 0, 0]);
        Assert.Equal(phi, imu.Euler[0], 3);
        Assert.Equal(0, imu.Euler[1], 3);
        // Drehung um z mit 0,5 rad/s für 2 s: der Gierwinkel folgt dem Kreisel
        var g = new ImuFilter(100, 1);
        for (int k = 0; k < 200; k++) g.Step([0, 0, 1], [0, 0, 0.5]);
        Assert.Equal(1.0, g.Euler[2], 6);
        var q = Quaternion.FromEuler(0.1, -0.2, 0.3);
        Assert.Equal(new[] { 0.1, -0.2, 0.3 }, q.Euler().Select(v => Math.Round(v, 12)));
        Assert.Equal(1, q.Norm, 12);
    }

    private static void AssertNah(Matrix soll, Matrix ist, double tol)
    {
        for (int i = 0; i < soll.Rows; i++) for (int j = 0; j < soll.Cols; j++) Assert.True(Math.Abs(soll[i, j] - ist[i, j]) <= tol, $"[{i},{j}] {ist[i, j]} statt {soll[i, j]}");
    }
}
