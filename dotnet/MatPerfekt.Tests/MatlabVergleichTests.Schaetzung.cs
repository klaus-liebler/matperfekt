using MatPerfekt.Scripting;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>
/// Vergleichsaufgaben zur Zustandsschätzung (est.*): kalman (stetig und zeitdiskret, mit Rauschen am Ausgang und
/// Kreuzkovarianz), estim, lqg und Lsim mit mehreren Ein- und Ausgängen. Die Schätzer werden mit ihren Matrizen verglichen
/// (A, B, C, D spaltenweise hintereinander): MatPerfekt baut dieselbe Realisierung wie MATLAB.
/// </summary>
public partial class MatlabVergleichTests
{
    private static Ss SsM(string a, string b, string c, string d, double ts = 0) => new(Mat(a), Mat(b), Mat(c), Mat(d), ts);
    private static double[] SsAlle(Ss s) => new[] { s.A, s.B, s.C, s.D }.SelectMany(Spaltenweise).ToArray();
    private static IEnumerable<double> Spaltenweise(Matrix m) { for (int j = 0; j < m.Cols; j++) for (int i = 0; i < m.Rows; i++) yield return m[i, j]; }

    private static readonly Ss SK = SsM("-1 1; 0 -2", "1 0.5; 0 1", "1 0", "0 0");
    private static readonly Ss SKh = SsM("-1 1; 0 -2", "1 0.5; 0 1", "1 0", "0 0.2");
    private static readonly Ss SD = SsM("0.9 0.1; 0 0.8", "1 0.5; 0 1", "1 0", "0 0", 0.1);
    private static readonly Ss SDh = SsM("0.9 0.1; 0 0.8", "1 0.5; 0 1", "1 0", "0 0.2", 0.1);
    private static readonly Ss S2 = SsM("-1 1; 0 -2", "1 0.5; 0 1", "1 0; 0 1", "0 0; 0 0");
    private static readonly Matrix Q2 = Mat("2"), R05 = Mat("0.5"), N03 = Mat("0.3");

    /// <summary>Pendel x = [φ; ω], Messung sin(φ) + 0,5·ω, 20 Schritte; wie filterLauf in matlab_vergleich.m.</summary>
    private static double[] FilterLauf(string typ, bool jacobi)
    {
        Func<double[], double[], double[]> f = (x, u) => [x[0] + 0.1 * x[1], x[1] - 0.1 * Math.Sin(x[0]) + 0.1 * u[0]];
        Func<double[], double[]> h = x => [Math.Sin(x[0]) + 0.5 * x[1]];
        StateFilter filter;
        Func<double, double[]> predict; Func<double, double[]> correct;
        if (typ == "ekf")
        {
            var ekf = new ExtendedKalmanFilter(f, h, [0.5, 0], q: Eye(2) * 0.01, r: Mat("0.1"));
            if (jacobi)
            {
                ekf.StateTransitionJacobian = (x, _) => Matrix.FromRows([1, 0.1], [-0.1 * Math.Cos(x[0]), 1]);
                ekf.MeasurementJacobian = x => Matrix.Row(Math.Cos(x[0]), 0.5);
            }
            (filter, predict, correct) = (ekf, u => ekf.Predict(u), y => ekf.Correct(y));
        }
        else
        {
            var ukf = new UnscentedKalmanFilter(f, h, [0.5, 0], q: Eye(2) * 0.01, r: Mat("0.1"));
            (filter, predict, correct) = (ukf, u => ukf.Predict(u), y => ukf.Correct(y));
        }
        for (int k = 1; k <= 20; k++) { correct(0.4 * Math.Cos(0.3 * k)); predict(0.2 * Math.Sin(0.5 * k)); }
        return filter.State.Concat(Spaltenweise(filter.StateCovariance)).ToArray();
    }

    private static Aufgabe[] SchaetzAufgaben =>
    [
        new("est.kalman.kont.l", () => Kalman(SK, Q2, R05).L, Tol: 1e-8),
        new("est.kalman.kont.p", () => Kalman(SK, Q2, R05).P, Tol: 1e-8),
        new("est.kalman.kont.kest", () => SsAlle(Kalman(SK, Q2, R05).Kest), Tol: 1e-8),
        new("est.kalman.kont.nh.l", () => Kalman(SKh, Q2, R05, N03).L, Tol: 1e-8),
        new("est.kalman.kont.nh.kest", () => SsAlle(Kalman(SKh, Q2, R05, N03).Kest), Tol: 1e-8),
        new("est.kalman.mimo.l", () => Kalman(S2, Q2, Diag(0.5, 0.2)).L, Tol: 1e-8),
        new("est.kalman.disk.l", () => Kalman(SD, Q2, R05).L, Tol: 1e-8),
        new("est.kalman.disk.p", () => Kalman(SD, Q2, R05).P, Tol: 1e-8),
        new("est.kalman.disk.m", () => Kalman(SD, Q2, R05).M, Tol: 1e-8),
        new("est.kalman.disk.z", () => Kalman(SD, Q2, R05).Z, Tol: 1e-8),
        new("est.kalman.disk.kest", () => SsAlle(Kalman(SD, Q2, R05).Kest), Tol: 1e-8),
        new("est.kalman.disk.delayed", () => SsAlle(Kalman(SD, Q2, R05, Mat("0"), "delayed").Kest), Tol: 1e-8),
        new("est.kalman.disk.nh.l", () => Kalman(SDh, Q2, R05, N03).L, Tol: 1e-8),
        new("est.kalman.disk.nh.m", () => Kalman(SDh, Q2, R05, N03).M, Tol: 1e-8),
        new("est.kalman.disk.nh.z", () => Kalman(SDh, Q2, R05, N03).Z, Tol: 1e-8),
        new("est.kalman.disk.nh.kest", () => SsAlle(Kalman(SDh, Q2, R05, N03).Kest), Tol: 1e-8),
        new("est.estim.kont", () => SsAlle(Estim(SsM("-1 1; 0 -2", "0; 1", "1 0", "0"), Mat("3; 2"))), Tol: 1e-12),
        new("est.estim.disk", () => SsAlle(Estim(SsM("0.9 0.1; 0 0.8", "0; 1", "1 0", "0", 0.1), Mat("0.5; 0.2"))), Tol: 1e-12),
        new("est.estim.known", () => SsAlle(Estim(SsM("-1 1; 0 -2", "1 0.5; 0 1", "1 0; 0 1", "0 0.1; 0 0"), Mat("2; 1"), [0], [0])), Tol: 1e-12),
        new("est.lqg.kont", () => SsAlle(Lqg(SsM("-1 1; 0 -2", "0; 1", "1 0", "0"), Diag(1, 1, 1), Diag(1, 1, 0.1))), Tol: 1e-8),
        new("est.lqg.disk", () => SsAlle(Lqg(SsM("0.9 0.1; 0 0.8", "0; 1", "1 0", "0", 0.1), Diag(1, 1, 1), Diag(1, 1, 0.1))), Tol: 1e-8),
        new("est.lqg.disk.current", () => SsAlle(Lqg(SsM("0.9 0.1; 0 0.8", "0; 1", "1 0", "0", 0.1), Diag(1, 1, 1), Diag(1, 1, 0.1), "current")), Tol: 1e-8),
        new("est.ekf.jacobi", () => FilterLauf("ekf", true), Tol: 1e-10),
        // MATLAB rechnet die Jacobi-Matrizen mit eigener Schrittweite, MatPerfekt mit zentralen Differenzen
        new("est.ekf.numerisch", () => FilterLauf("ekf", false), Tol: 1e-6),
        // Gewichte mit Faktor 1e6 (Alpha = 1e-3): MATLAB rechnet in Wurzelform, Auslöschung um 1e-7
        new("est.ukf", () => FilterLauf("ukf", false), Tol: 1e-6),
        new("est.lsim.mimo", () =>
        {
            var t = Enumerable.Range(0, 50).Select(k => k * 0.1).ToArray();
            var u = Columns(Enumerable.Range(0, 50).Select(k => Math.Sin(k / 4.0)).ToArray(), Enumerable.Range(0, 50).Select(k => Math.Cos(k / 7.0)).ToArray());
            var y = Lsim(SsM("0.9 0.1; 0 0.8", "1 0; 0 1", "1 0; 1 1", "0 0; 0 0.5", 0.1), u, t).Y;
            var all = Spaltenweise(y).ToArray();
            return new[] { 1, 2, 10, 25, 50, 51, 60, 75, 100 }.Select(i => all[i - 1]).ToArray();
        }, Tol: 1e-10),
    ];
}
