using System.Numerics;
using System.Text.Json;
using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>
/// Weitere Beispiele aus der MATLAB-Dokumentation (Katalog: docs/matlab-doku-testfaelle.md). Je Test steht die Doku-Seite
/// im Kommentar. Die Doku zeigt 4 bis 5 Stellen; Singulär- und Q-Vektoren sind nur bis aufs Vorzeichen der Spalte eindeutig.
/// </summary>
[Collection("Host")]
public class MatlabDocTests2
{
    public MatlabDocTests2() { Host.Call = (op, json) => "null"; }

    private static void Near(double expected, double actual, double tol = 1e-4) =>
        Assert.True(double.IsNaN(expected) ? double.IsNaN(actual) : Math.Abs(expected - actual) <= tol * Math.Max(1, Math.Abs(expected)), $"erwartet {expected}, erhalten {actual}");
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
    /// <summary>Spalten dürfen das Vorzeichen wechseln</summary>
    private static void NearColumns(Matrix expected, Matrix actual, double tol = 1e-4)
    {
        Assert.Equal((expected.Rows, expected.Cols), (actual.Rows, actual.Cols));
        for (int j = 0; j < expected.Cols; j++)
        {
            var e = expected.GetColumn(j); var a = actual.GetColumn(j);
            var sign = e.Zip(a, (p, q) => p * q).Sum() < 0 ? -1 : 1;
            Near(e, a.Select(v => sign * v).ToArray(), tol);
        }
    }
    private static Matrix Cols(Matrix a, int from, int count) => a.Sub(0, from, a.Rows, count);

    // ---------- svd (ref/double.svd) ----------

    [Fact] // doc: svd, "Singular Values of Matrix": A = [1 0 1; -1 -2 0; 0 1 -1]
    public void SvdValues() => Near([2.4605, 1.6996, 0.2391], SingularValues(Mat("1 0 1; -1 -2 0; 0 1 -1")));

    [Fact] // doc: svd, "Singular Value Decomposition": A = [1 2; 3 4; 5 6; 7 8]
    public void SvdFull()
    {
        var A = Mat("1 2; 3 4; 5 6; 7 8");
        var (U, S, V) = Svd(A);
        Near(Mat("14.2691 0; 0 0.6268; 0 0; 0 0"), S);
        NearColumns(Mat("-0.6414 0.7672; -0.7672 -0.6414"), V);
        NearColumns(Mat("-0.1525 -0.8226; -0.3499 -0.4214; -0.5474 -0.0201; -0.7448 0.3812"), Cols(U, 0, 2));
        Near(A, U * S * V.T, 1e-12);
    }

    [Fact] // doc: svd, "Rank, Null Space and Range": magic(6) ist singulär
    public void SvdMagic6()
    {
        Near([111, 50.6802, 34.3839, 10.1449, 5.5985], SingularValues(Magic(6)).Take(5).ToArray());
        Assert.True(SingularValues(Magic(6))[5] < 1e-12);
        Assert.Equal(5, Script.Rank(Magic(6)));
    }

    [Fact] // doc: svd, A = [2 0 2; 0 1 0; 0 0 0]: Rang 2, Nullraum [0.7071; 0; -0.7071]
    public void SvdRankAndNull()
    {
        var A = Mat("2 0 2; 0 1 0; 0 0 0");
        Near([2.8284, 1, 0], SingularValues(A));
        Assert.Equal(2, Script.Rank(A));
        NearColumns(Mat("0.7071; 0; -0.7071"), Null(A));
    }

    [Fact] // doc: magic: magic(3), magic(4) und die Summen von magic(n)
    public void MagicSquares()
    {
        Near(Mat("8 1 6; 3 5 7; 4 9 2"), Magic(3), 0);
        Near(Mat("16 2 3 13; 5 11 10 8; 9 7 6 12; 4 14 15 1"), Magic(4), 0);
        foreach (var n in new[] { 3, 4, 5, 6, 8, 10, 12 })
        {
            var m = Magic(n); double sum = n * (n * n + 1) / 2.0;
            for (int i = 0; i < n; i++) { Near(sum, m.GetRow(i).Sum(), 0); Near(sum, m.GetColumn(i).Sum(), 0); }
            Near(sum, Enumerable.Range(0, n).Sum(i => m[i, i]), 0);
            Assert.Equal(Enumerable.Range(1, n * n).Select(v => (double)v), m.ToArray().OrderBy(v => v));
        }
    }

    // ---------- qr (ref/qr) ----------

    [Fact] // doc: qr, "Full QR Decomposition of Matrix": magic(5)
    public void QrMagic5()
    {
        var A = Magic(5);
        var (Q, R) = Qr(A);
        Near([32.4808, 26.6311, 21.3973, 23.7063, 25.8615], R.GetRow(0).Select(Math.Abs).ToArray());
        Near([32.4808, 19.8943, 24.3985, 20.0982, 16.0005], Enumerable.Range(0, 5).Select(i => Math.Abs(R[i, i])).ToArray());
        NearColumns(Mat("-0.5234; -0.7081; -0.1231; -0.3079; -0.3387"), Cols(Q, 0, 1));
        Assert.True(Norm(A - Q * R) < 1e-13 * Norm(A));
        Near(Eye(5), Q.T * Q, 1e-12);
    }

    [Fact] // doc: qr, "Least-Squares Solution": A = magic(10)(:, 1:5), b = sum(A, 2) → x = ones(5, 1)
    public void QrLeastSquares()
    {
        var A = Cols(Magic(10), 0, 5);
        var b = Matrix.Column(Enumerable.Range(0, 10).Select(i => A.GetRow(i).Sum()).ToArray());
        Near(Matrix.Column(1, 1, 1, 1, 1), Solve(A, b), 1e-12);
    }

    // ---------- chol, lu ----------

    [Fact] // doc: chol, A = [1 0 1; 0 2 0; 1 0 3]
    public void Cholesky()
    {
        var A = Mat("1 0 1; 0 2 0; 1 0 3");
        var R = Chol(A);
        Near(Mat("1 0 1; 0 1.4142 0; 0 0 1.4142"), R);
        Near(A, R.T * R, 1e-12);
        var b = Matrix.Column(2, 2, 4);   // sum(A, 2)
        Near(Matrix.Column(1, 1, 1), Solve(R, Solve(R.T, b)), 1e-12);
    }

    [Fact] // doc: chol, pascal(5) mit A(5,5) − 1 ist nicht positiv definit
    public void CholeskyFails()
    {
        var A = Pascal(5);
        Near(Mat("1 1 1 1 1; 1 2 3 4 5; 1 3 6 10 15; 1 4 10 20 35; 1 5 15 35 70"), A, 0);
        A[4, 4] -= 1;
        Assert.Contains("nicht positiv definit", Assert.Throws<ArgumentException>(() => Chol(A)).Message);
    }

    [Fact] // doc: lu, A = [10 -7 0; -3 2 6; 5 -1 5]
    public void LuWithPivoting()
    {
        var A = Mat("10 -7 0; -3 2 6; 5 -1 5");
        var (L, U, P) = Lu(A);
        Near(Mat("1 0 0; 0.5 1 0; -0.3 -0.04 1"), L, 1e-12);
        Near(Mat("10 -7 0; 0 2.5 5; 0 0 6.2"), U, 1e-12);
        Near(Mat("1 0 0; 0 0 1; 0 1 0"), P, 0);
        Near(P * A, L * U, 1e-12);
    }

    // ---------- pinv, null, orth ----------

    [Fact] // doc: pinv, "Solve System of Linear Equations Using Pseudoinverse": magic(8)(:, 1:6), b = 260·ones(8, 1)
    public void PinvRankDeficient()
    {
        var A = Cols(Magic(8), 0, 6);
        Assert.Equal(3, Script.Rank(A));
        var x = Pinv(A) * Matrix.Column(Enumerable.Repeat(260.0, 8).ToArray());
        Near([1.1538, 1.4615, 1.3846, 1.3846, 1.4615, 1.1538], x.ToArray());
        Near(3.2817, Norm(x));
    }

    [Fact] // doc: null, ones(3)
    public void NullOnes()
    {
        var N = Null(Ones(3, 3));
        Assert.Equal((3, 2), (N.Rows, N.Cols));
        Near(Zeros(3, 2), Ones(3, 3) * N, 1e-12);
        Near(Eye(2), N.T * N, 1e-12);
    }

    [Fact] // doc: null, hilb(7): ohne Toleranz leer, mit 1e-4 drei Spalten
    public void NullHilbert()
    {
        var H = Hilb(7);
        Assert.Equal(0, Null(H).Cols);
        var Z = Null(H, 1e-4);
        Assert.Equal(3, Z.Cols);
        Near(2.9386e-05, Norm(H * Z), 1e-3);
    }

    [Fact] // doc: null, "Find Solutions of Underdetermined System": A = [1 8 15 67; 7 14 16 3], b = ones(2, 1)
    public void UnderdeterminedBasicSolution()
    {
        var A = Mat("1 8 15 67; 7 14 16 3");
        var b = Matrix.Column(1, 1);
        var x0 = Solve(A, b);
        Near([0, 0, 0.0623, 0.0010], x0.ToArray(), 1e-3);
        Assert.Equal(0, x0[0]); Assert.Equal(0, x0[1]);   // Basislösung: höchstens Rang(A) Werte ungleich 0
        Near(b, A * x0, 1e-12);
        var N = Null(A);
        Near(b, A * (x0 + N * Matrix.Column(1, -2)), 1e-12);
    }

    [Fact] // doc: orth, A = [1 0 1; -1 -2 0; 0 1 -1]
    public void OrthFullRank() =>
        NearColumns(Mat("-0.1200 -0.8097 0.5744; 0.9018 0.1531 0.4042; -0.4153 0.5665 0.7118"), Orth(Mat("1 0 1; -1 -2 0; 0 1 -1")));

    [Fact] // doc: orth, A = [1 0 1; 0 1 0; 1 0 1] (Rang 2) und orth(hilb(7), 1e-4)
    public void OrthRankDeficient()
    {
        NearColumns(Mat("-0.7071 0; 0 1; -0.7071 0"), Orth(Mat("1 0 1; 0 1 0; 1 0 1")));
        Assert.Equal(4, Orth(Hilb(7), 1e-4).Cols);
    }

    // ---------- norm, cond ----------

    [Fact] // doc: norm, "Vector Magnitude", "1-Norm of Vector", "Euclidean Distance Between Two Points", "2-Norm of Matrix"
    public void Norms()
    {
        Near(3.7417, Norm(Mat("1 -2 3")));
        Near(6, Norm(Mat("-2 3 -1"), 1), 0);
        Near(2.8284, Norm(Mat("-2 1") - Mat("0 3")));
        Near(4.7234, Norm(Mat("2 0 1; -1 1 0; -3 3 0")));            // größter Singulärwert, nicht Frobenius
        Near(5, Norm(Mat("2 0 1; -1 1 0; -3 3 0"), "fro"), 1e-12);
        Near(6, Norm(Mat("2 0 1; -1 1 0; -3 3 0"), double.PositiveInfinity), 0);
        Near(6, Norm(Mat("2 0 1; -1 1 0; -3 3 0"), 1), 0);
        Near(3, Norm([1.0, -2, 3], double.PositiveInfinity), 0);
    }

    [Fact] // doc: cond, "Condition of Matrix" und inv, "Inverse of Ill-Conditioned Matrix"
    public void ConditionNumbers()
    {
        var A = Mat("4.1 2.8; 9.7 6.6");
        Near(1.6230e3, Cond(A));
        Near(Mat("-66 28; 97 -41"), Script.Inv(A), 1e-8);
        Near(Mat("472 -200; -690.7857 292.8571"), Script.Inv(Mat("4.1 2.8; 9.671 6.608")), 1e-6);
        Near(18, Cond(Mat("1 0 -2; 3 4 6; -1 5 7"), 1), 1e-12);
    }

    // ---------- std, var, median, mean ----------

    [Fact] // doc: std, "Standard Deviation of Matrix Columns"
    public void StdColumns()
    {
        var A = Mat("4 -5 1; 2 3 5; -9 1 7");
        Near([7, 4.1633, 3.0551], Std(A));
        Near([-1, -0.3333, 4.3333], Mean(A));
    }

    [Fact] // doc: std, "Standard Deviation Along Rows" (dim 2)
    public void StdRows() => Near([11.0303, 9.4692, 5.3229], Std(Mat("6 4 23 -3; 9 -10 4 11; 2 8 -5 1"), 0, 2));

    [Fact] // doc: std, "Specify Standard Deviation Weights": w = [1 1 0.5]
    public void StdWeighted()
    {
        var A = Mat("1 5; 3 7; -9 2");
        Near([4.4900, 1.8330], Std(A, [1.0, 1, 0.5]));
        Near(Mat("-0.2 5.2"), Mat("0.4 0.4 0.2") * A, 1e-12);   // gewichteter Mittelwert
    }

    [Fact] // doc: var, "Variance of Matrix", "Specify Variance Weight Vector", "Variance Along Rows"
    public void VarDoc()
    {
        var A = Mat("4 -7 3; 1 4 -2; 10 7 9");
        Near([21, 54.3333, 30.3333], Var(A));
        Near([5, 1.3333, 3.3333], Mean(A));
        Near([6.1875, 9.5, 6.1875], Var(Mat("5 -4 6; 2 3 9; -1 1 2"), [0.5, 0.25, 0.25]));
        Near([9, 4], Var(Mat("4 -2 1; 9 5 7"), 0, 2));
        Near([14, 36.2222, 20.2222], Var(A, 1), 1e-4);   // w = 1: geteilt durch n
    }

    [Fact] // doc: median, "Median of Matrix Columns" und "Median of Matrix Rows"
    public void MedianDoc()
    {
        Near([1.5, 2.5, 2], Median(Mat("0 1 1; 2 3 2; 1 3 2; 4 2 2")));
        Near([1, 2], Median(Mat("0 1 1; 2 3 2"), 2));
    }

    [Fact] // doc: std, median, var: "Ignore Missing Values" mit A = [1.77 -0.005 NaN -2.95; NaN 0.34 NaN 0.19]
    public void OmitMissing()
    {
        var A = Mat("1.77 -0.005 NaN -2.95; NaN 0.34 NaN 0.19");
        Near([0, 0.2440, double.NaN, 2.2203], Std(A, "omitmissing"));
        Near([1.77, 0.1675, double.NaN, -1.38], Median(A, "omitmissing"));
        Near([0, 0.0595, double.NaN, 4.9298], Var(A, "omitnan"));
        Near([double.NaN, 0.2440, double.NaN, 2.2203], Std(A));
    }

    // ---------- trapz, interp1 ----------

    [Fact] // doc: trapz, "Integrate Vector Data with Unit Spacing" und "… with Nonunit Spacing" (sin auf [0, π])
    public void TrapzVectors()
    {
        Near(42, Trapz([1.0, 4, 9, 16, 25]), 0);
        var x = Arange(0, Math.PI, Math.PI / 100);
        Near(1.9998, Trapz(x, x.Map(Math.Sin)));
    }

    [Fact] // doc: trapz, "Integrate Matrix Data with Nonuniform Spacing" (dim 2)
    public void TrapzMatrixRows() =>
        Near([82.8, 85.725, 82.125], Trapz([1.0, 2.5, 7, 10], Mat("5.2 7.7 9.6 13.2; 4.8 7.0 10.5 14.5; 4.9 6.5 10.2 13.8"), 2), 1e-12);

    [Fact] // doc: trapz, "Multiple Numerical Integrations": F = x² + y² über [-3, 3] × [-5, 5]
    public void TrapzDouble()
    {
        var x = Arange(-3, 3, 0.1); var y = Arange(-5, 5, 0.1);
        var F = new Matrix(y.Length, x.Length);
        for (int i = 0; i < y.Length; i++) for (int j = 0; j < x.Length; j++) F[i, j] = x[j] * x[j] + y[i] * y[i];
        Near(680.2, Trapz(y, Trapz(x, F, 2)), 1e-10);
    }

    [Fact] // doc: interp1, "Interpolation with Out-of-Range Query Points" (Extrapolation)
    public void Interp1Extrapolation()
    {
        double[] x = [1, 2, 3, 4, 5], v = [12, 16, 31, 10, 6], xq = [0, 0.5, 1.5, 5.5, 6];
        Near([double.NaN, double.NaN, 14, double.NaN, double.NaN], Interp1(x, v, xq));
        Near([8, 10, 14, 4, 2], Interp1(x, v, xq, "linear", "extrap"), 1e-12);
        Near([19.3684, 13.6316, 13.2105, 7.4800, 12.5600], Interp1(x, v, xq, "pchip"));
    }

    [Fact] // doc: interp1, "Assign Constant Value to Out-of-Range Queries": 3x², pchip, außerhalb 27
    public void Interp1ConstantOutside()
    {
        var x = Arange(-3, 3);
        Near([27, 18.6562, 0.9375, 0.9375, 18.6562, 27], Interp1(x, x.Map(v => 3 * v * v), [-4, -2.5, -0.5, 0.5, 2.5, 4], "pchip", 27));
    }

    [Fact] // doc: interp1 Verfahren nearest, previous, next
    public void Interp1Steps()
    {
        double[] x = [1, 2, 3], v = [10, 20, 30];
        Near([10, 20, 30, double.NaN], Interp1(x, v, [1.2, 1.5, 2.6, 3.5], "nearest"));
        Near([double.NaN, 10, 20, 30], Interp1(x, v, [0.5, 1.5, 2.5, 3], "previous"));
        Near([10, 20, 30, double.NaN], Interp1(x, v, [1, 1.5, 2.5, 3.5], "next"));
    }

    // ---------- fft ----------

    [Fact] // doc: fft, "Noisy Signal" (ohne Rauschen): Fs = 1000, L = 1500, einseitiges Spektrum exakt
    public void FftSingleSidedSpectrum()
    {
        const double Fs = 1000; const int L = 1500;
        var t = Enumerable.Range(0, L).Select(i => i / Fs).ToArray();
        var S = t.Map(v => 0.8 + 0.7 * Math.Sin(2 * Math.PI * 50 * v) + Math.Sin(2 * Math.PI * 120 * v));
        var P2 = Abs(Fft(S)).Select(v => v / L).ToArray();
        var P1 = P2.Take(L / 2 + 1).Select((v, i) => i == 0 || i == L / 2 ? v : 2 * v).ToArray();
        double At(double f) => P1[(int)Math.Round(f * L / Fs)];
        Near(0.8, At(0), 1e-12); Near(0.7, At(50), 1e-12); Near(1.0, At(120), 1e-12);
        Assert.True(P1.Where((_, i) => i != 0 && i != 75 && i != 180).Max() < 1e-12);
    }

    [Fact] // doc: fft, "Phase of Sinusoids": Fs = 100, cos(2π15t − π/4) + cos(2π40t + π/2)
    public void FftPhase()
    {
        var t = Enumerable.Range(0, 100).Select(i => i / 100.0).ToArray();
        var X = Fft(t.Map(v => Math.Cos(2 * Math.PI * 15 * v - Math.PI / 4) + Math.Cos(2 * Math.PI * 40 * v + Math.PI / 2)));
        var phase = Angle(X);
        Near(-Math.PI / 4, phase[15], 1e-10);
        Near(Math.PI / 2, phase[40], 1e-10);
        Near(50, X[15].Magnitude, 1e-10);
    }

    [Fact] // doc: fft, "Interpolation of FFT" bzw. Auflösung mit Nullen: Fs = 80, L = 65, auf 128 Punkte aufgefüllt
    public void FftPadding()
    {
        const double Fs = 80;
        var t = Enumerable.Range(0, 65).Select(i => i / Fs).ToArray();
        var x = t.Map(v => 3 * Math.Cos(2 * Math.PI * 2 * v) + 2 * Math.Cos(2 * Math.PI * 4 * v) + Math.Sin(2 * Math.PI * 6 * v));
        var Y = Fft(x, 128);
        Assert.Equal(128, Y.Length);
        Near(0.625, Fs / 128, 0);
        // Aufgefüllt heißt: dieselbe DFT der 65 Werte, nur an 128 Frequenzen ausgewertet
        for (int k = 0; k < 128; k += 7)
        {
            var dft = Enumerable.Range(0, 65).Aggregate(Complex.Zero, (sum, n) => sum + x[n] * Complex.Exp(new Complex(0, -2 * Math.PI * k * n / 128)));
            Assert.True(Complex.Abs(dft - Y[k]) < 1e-10, $"Bin {k}");
        }
        // Spitzen bei 2, 4 und 6 Hz, der Größe nach wie die Amplituden 3, 2, 1. Bei nur 65 Werten verschmieren sie (Leakage).
        var P = Y.Take(65).Select(c => 2 * c.Magnitude / 65).ToArray();
        var peaks = new[] { 2.0, 4.0, 6.0 }.Select(f => Enumerable.Range((int)Math.Round(f / 0.625) - 1, 3).OrderByDescending(i => P[i]).First()).ToArray();
        for (int i = 0; i < 3; i++) Assert.True(Math.Abs(peaks[i] * 0.625 - 2 * (i + 1)) <= 0.625, $"Spitze bei {2 * (i + 1)} Hz fehlt");
        Assert.True(P[peaks[0]] > P[peaks[1]] && P[peaks[1]] > P[peaks[2]]);
        Near(3, P[peaks[0]], 0.2);
    }

    [Fact] // doc: ifft, "Inverse Transform of Vector": ifft(fft(x)) == x
    public void FftRoundTrip()
    {
        double[] x = [2, 5, -1, 0.5, 3, 7, -4];
        Near(x, Ifft(Fft(x)).Select(c => c.Real).ToArray(), 1e-12);
        Assert.True(Ifft(Fft(x)).Max(c => Math.Abs(c.Imaginary)) < 1e-12);
    }

    // ---------- ode45 ----------

    [Fact] // doc: ode45, "Solve Nonstiff Equation": y' = 2t auf [0, 5], y(0) = 0 → y = t²
    public void Ode45Polynomial()
    {
        var (t, y) = Ode45((s, _) => 2 * s, [0, 5], 0);
        for (int i = 0; i < t.Length; i++) Near(t[i] * t[i], y[i], 1e-10);
        Assert.Equal(5, t[^1]);
    }

    [Fact] // doc: ode45, "Solve Nonstiff Equation" van der Pol μ = 1 auf [0, 20], y0 = [2; 0]: erste Schritte wie MATLAB
    public void Ode45VanDerPol()
    {
        // Schritte selbst (refine: 1); die Standardausgabe hat wie MATLAB vier Punkte je Schritt (Refine = 4)
        var (steps, _) = Ode45((s, v) => [v[1], (1 - v[0] * v[0]) * v[1] - v[0]], [0, 20], [2, 0], refine: 1);
        Near([0, 1.0048e-04, 6.0285e-04, 0.0031, 0.0157, 0.0785, 0.2844, 0.5407, 0.8788, 1.4032], steps.Take(10).ToArray(), 2e-3);
        var (t, y) = Ode45((s, v) => [v[1], (1 - v[0] * v[0]) * v[1] - v[0]], [0, 20], [2, 0]);
        Assert.Equal(4 * (steps.Length - 1) + 1, t.Length);
        for (int i = 0; i < steps.Length; i++) Assert.Equal(steps[i], t[4 * i]);
        var (tr, yr) = Ode45((s, v) => [v[1], (1 - v[0] * v[0]) * v[1] - v[0]], [0, 20], [2, 0], 1e-10, 1e-12);
        Assert.Equal(20, tr[^1]);
        Near(yr[yr.Rows - 1, 0], y[y.Rows - 1, 0], 1e-2);
    }

    [Fact] // doc: ode45, "Pass Extra Parameters": y' = −2y + 2cos(t)sin(2t), y0 = −5 … 5 auf [0, 3] → alle Lösungen laufen zusammen
    public void Ode45Converging()
    {
        var ends = Enumerable.Range(-5, 11).Select(y0 => Ode45((t, y) => -2 * y + 2 * Math.Cos(t) * Math.Sin(2 * t), [0, 3], (double)y0, 1e-8, 1e-10).Y[^1]).ToArray();
        // Exakt: Abstand der Lösungen fällt mit e^(−2t)
        for (int i = 1; i < ends.Length; i++) Near(Math.Exp(-6), ends[i] - ends[i - 1], 1e-5);
    }

    [Fact] // doc: lsim, "method": glatte Eingänge linear verbunden (foh), Sprünge gehalten (zoh)
    public void LsimFirstOrderHold()
    {
        var t = Linspace(0, 2, 21);
        var y = LsimResponse(Script.Tf([1.0], [1.0, 0]), t, t).Y;               // ∫t dt = t²/2, mit foh exakt
        Near(t.Map(v => v * v / 2), y, 1e-12);
        var zoh = LsimResponse(Script.Tf([1.0], [1.0, 0]), t, t, "zoh").Y;      // gehalten: Rechtecksumme
        Near(t.Map(v => v * v / 2 - 0.05 * v), zoh, 1e-12);
        var square = t.Map(v => v < 1 ? 0 : 1);                                 // Sprung: auto nimmt zoh
        Near(LsimResponse(Script.Tf([1.0], [1.0, 0]), square, t, "zoh").Y, LsimResponse(Script.Tf([1.0], [1.0, 0]), square, t).Y, 0);
    }

    // ---------- Blöcke im Diagramm gegen step/lsim ----------

    /// <summary>
    /// Sollwerte für web/test/control.test.ts: Sprung- und Systemantworten der Control-Toolbox-Funktionen dieser API.
    /// Der Test baut dieselben Strecken als Blöcke und vergleicht die Simulation im Browser damit.
    /// Gerechnet wird auf einem feinen Raster (lsim hält den Eingang je Schritt fest) und alle 0,01 s abgelegt.
    /// </summary>
    [Fact]
    public void WritesControlReferencesForTheDiagramTest()
    {
        var cases = new List<object>();
        void Add(string name, Lti sys, double stop, Func<double, double>? u = null)
        {
            const int every = 20; const double fine = 0.01 / every;
            var t = Enumerable.Range(0, (int)Math.Round(stop / fine) + 1).Select(k => k * fine).ToArray();
            var y = u == null ? StepResponse(sys, t).Y : LsimResponse(sys, t.Map(u), t).Y;
            cases.Add(new { name, step = 0.01, y = y.Where((_, k) => k % every == 0).ToArray() });
        }
        Add("TransferFcn", Script.Tf([2.0, 5, 1], [1.0, 2, 3]), 5);              // G aus der Doku zu feedback
        Add("PT1", Script.Tf([2.0], [0.5, 1]), 3);
        Add("PT2", Script.Tf([1.5 * 16], [1.0, 2 * 0.3 * 4, 16]), 5);           // K = 1,5, D = 0,3, ω0 = 4
        Add("PT1T2", Script.Tf([1.0], Conv([0.8, 1], [0.3, 1])), 5);
        Add("DT1", Script.Tf([0.7, 0], [0.2, 1]), 2);
        Add("Integrator", Script.Tf([1.0], [1.0, 0]), 2);
        Add("lsim PT2", Script.Tf([1.5 * 16], [1.0, 2 * 0.3 * 4, 16]), 6, t => Math.Sin(2 * Math.PI * 0.5 * t));
        // PID (parallel, D-Anteil mit Filter N) am PT2 im Regelkreis: C = Kp + Ki/s + Kd·N·s/(s + N)
        double Kp = 2, Ki = 1.5, Kd = 0.3, N = 20;
        var C = Script.Tf([Kp + Kd * N, Kp * N + Ki, Ki * N], [1.0, N, 0]);
        var loop = Feedback(C * Script.Tf([1.5 * 16], [1.0, 2 * 0.3 * 4, 16]), 1);
        Add("PID-Regelkreis", loop, 8);
        var info = StepInfo(loop);
        // Diskret: Integrator mit Abtastzeit 0,1 s (Vorwärts-Euler) = c2d(1/s, 0,1, "zoh")
        var d = C2d(Script.Tf([1.0], [1.0, 0]), 0.1);
        var td = Enumerable.Range(0, 21).Select(k => k * 0.1).ToArray();
        cases.Add(new { name = "Diskreter Integrator", step = 0.1, y = StepResponse(d, td).Y });
        var file = Path.Combine(RepoRoot(), "web", "test", "fixtures", "control.json");
        TestFiles.WriteIfChanged(file, JsonSerializer.Serialize(new
        {
            comment = "Erzeugt von dotnet/MatPerfekt.Tests/MatlabDocTests2.cs",
            cases,
            pidStepInfo = new { overshoot = info.Overshoot, peakTime = info.PeakTime, riseTime = info.RiseTime, settlingTime = info.SettlingTime },
        }) + "\n");
    }

    private static string RepoRoot()
    {
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d != null; d = d.Parent)
            if (Directory.Exists(Path.Combine(d.FullName, "firmware")) && Directory.Exists(Path.Combine(d.FullName, "web"))) return d.FullName;
        throw new DirectoryNotFoundException("Wurzel des Repos nicht gefunden");
    }
}
