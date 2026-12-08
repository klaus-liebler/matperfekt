// Tests für LinAlg.cs: Eigenvektoren, Schur, Kronecker, Spaltenfunktionen, Lyapunov, Riccati, LQR.
// Riccati: CAREX/DAREX-Sammlung aus der SciPy-Testsuite (AreBenchmarkData.cs, BSD-3-Clause), Prüfung wie dort über das Residuum.
// Sylvester/Lyapunov: Fälle aus scipy/linalg/tests/test_solvers.py (TestSolveLyapunov, TestSolveSylvester) und MATLAB-Doku.
using System.IO.Compression;
using System.Numerics;
using System.Text;
using System.Text.Json;
using MatPerfekt.Scripting;
using Xunit;
using Xunit.Abstractions;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

[Collection("Host")]
public class LinAlgExtensionTests
{
    private readonly ITestOutputHelper output;
    public LinAlgExtensionTests(ITestOutputHelper output) { this.output = output; Host.Call = (op, json) => "null"; }

    private static double Fro(Matrix m) => m.Norm();

    private static Matrix Rand(int r, int c, int seed)
    {
        var rng = new Random(seed);
        var m = new Matrix(r, c);
        for (int i = 0; i < r; i++) for (int j = 0; j < c; j++) m[i, j] = rng.NextDouble() * 2 - 1;
        return m;
    }

    private static void Close(Matrix expected, Matrix actual, double tol)
    {
        Assert.Equal((expected.Rows, expected.Cols), (actual.Rows, actual.Cols));
        double err = Fro(expected - actual);
        Assert.True(err <= tol * Math.Max(1, Fro(expected)), $"Abweichung {err}");
    }

    // ================= [V,D] = eig =================

    [Fact]
    public void EigVectors_Residual()
    {
        foreach (var A in new[] { Mat("1 2 3; 4 5 6; 7 8 0"), Mat("0 -1; 1 0"), Mat("1 1e10; 1e-10 1"), Rand(7, 7, 3), Mat("2 0; 0 2") })
        {
            var (V, D) = EigVectors(A);
            var Ac = A.ToMathNet().Map(v => new Complex(v, 0));
            double res = (Ac * V - V * D).FrobeniusNorm();
            Assert.True(res < 1e-10 * Math.Max(1, A.Norm()), $"‖AV − VD‖ = {res}");
            for (int j = 0; j < V.ColumnCount; j++) Assert.Equal(1, V.Column(j).L2Norm(), 12);
            // dieselbe Reihenfolge wie Eig
            var e = Script.Eig(A);
            for (int j = 0; j < e.Length; j++) Assert.True(Complex.Abs(e[j] - D[j, j]) < 1e-9 * Math.Max(1, Complex.Abs(e[j])));
        }
    }

    [Fact] // MATLAB-Doku eig: A = [1 2 3; 3 1 2; 2 3 1], Eigenwert 6 mit Eigenvektor (1,1,1)/√3
    public void EigVectors_MatlabDoc()
    {
        var (V, D) = EigVectors(Mat("1 2 3; 3 1 2; 2 3 1"));
        int k = Enumerable.Range(0, 3).First(j => Math.Abs(D[j, j].Real - 6) < 1e-12);
        var v = V.Column(k);
        Assert.True(Math.Abs(Complex.Abs(v[0]) - 1 / Math.Sqrt(3)) < 1e-12);
        Assert.True((v - v[0]).L2Norm() < 1e-12);
    }

    [Fact]
    public void EigSym_Orthonormal()
    {
        var B = Rand(6, 6, 9); var A = B + B.T;
        var (V, D) = EigSym(A);
        Close(A, V * D * V.T, 1e-13);
        Close(Eye(6), V.T * V, 1e-13);
        for (int i = 1; i < 6; i++) Assert.True(D[i - 1, i - 1] <= D[i, i]);
    }

    // ================= Schur =================

    [Fact]
    public void Schur_RealForm()
    {
        foreach (int n in new[] { 1, 2, 3, 6, 15, 40 })
            foreach (int seed in new[] { 1, 2 })
            {
                var A = Rand(n, n, 100 * n + seed);
                var (U, T) = Schur(A);
                Close(A, U * T * U.T, 1e-12);
                Close(Eye(n), U.T * U, 1e-12);
                // quasi-obere Dreiecksform: unter der Nebendiagonalen 0, keine zwei aufeinanderfolgenden Nebendiagonalelemente
                for (int i = 2; i < n; i++) for (int j = 0; j < i - 1; j++) Assert.Equal(0, T[i, j]);
                for (int i = 2; i < n; i++) Assert.False(T[i, i - 1] != 0 && T[i - 1, i - 2] != 0, $"n={n}: zwei Nebendiagonalelemente bei {i}");
                // 2×2-Blöcke haben komplexe Eigenwerte
                for (int i = 1; i < n; i++)
                    if (T[i, i - 1] != 0)
                    {
                        double p = (T[i - 1, i - 1] - T[i, i]) / 2;
                        Assert.True(p * p + T[i, i - 1] * T[i - 1, i] < 0);
                    }
            }
    }

    [Fact] // Eigenwerte der Schur-Form = Eig(A); auch für die "schwierigen" Matrizen aus der LAPACK-Testsammlung (Toeplitz, Begleitmatrix)
    public void Schur_EigenvaluesMatch()
    {
        foreach (var A in new[] { Magic(6), Hilb(8), Mat("0 0 0 -24; 1 0 0 50; 0 1 0 -35; 0 0 1 10"), Mat("1 1; 0 1") })
        {
            var (U, T) = Schur(A);
            Close(A, U * T * U.T, 1e-12);
            var (Uc, Tc) = SchurComplex(A);
            var ev = Enumerable.Range(0, A.Rows).Select(i => Tc[i, i]).OrderBy(z => z.Real).ThenBy(z => z.Imaginary).ToArray();
            var e = Script.Eig(A);
            for (int i = 0; i < e.Length; i++) Assert.True(Complex.Abs(ev[i] - e[i]) < 1e-8 * Math.Max(1, Complex.Abs(e[i])), $"{ev[i]} statt {e[i]}");
            var Ac = A.ToMathNet().Map(v => new Complex(v, 0));
            Assert.True((Ac - Uc * Tc * Uc.ConjugateTranspose()).FrobeniusNorm() < 1e-11 * Math.Max(1, A.Norm()));
            for (int i = 1; i < A.Rows; i++) for (int j = 0; j < i; j++) Assert.Equal(Complex.Zero, Tc[i, j]);
        }
    }

    // ================= Lyapunov / Sylvester =================

    [Fact] // MATLAB-Doku lyap: A = [1 2; -3 -4], Q = [3 1; 1 1] → X = [6.1667 -3.8333; -3.8333 3.0000]
    public void Lyap_MatlabDoc()
    {
        var X = Lyap(Mat("1 2; -3 -4"), Mat("3 1; 1 1"));
        Close(Mat("6.1667 -3.8333; -3.8333 3.0000"), X, 1e-4);
    }

    [Fact] // MATLAB-Doku lyap (Sylvester): A = [1 -1; 1 1], B = [1 0; -1 1]... Prüfung über das Residuum
    public void Lyap_Sylvester()
    {
        foreach (var (m, n) in new[] { (1, 1), (2, 3), (5, 4), (8, 8) })
        {
            var A = Rand(m, m, m) + 3 * Eye(m); var B = Rand(n, n, 10 + n) + 3 * Eye(n); var C = Rand(m, n, 20 + m * n);
            var X = Lyap(A, B, C);
            Assert.True(Fro(A * X + X * B + C) < 1e-12 * Fro(C), $"{m}×{n}");
            var Y = Dlyap(0.3 * A, 0.3 * B, C);
            Assert.True(Fro(0.3 * A * Y * (0.3 * B) - Y + C) < 1e-12 * Fro(C), $"diskret {m}×{n}");
        }
    }

    [Fact] // SciPy TestSolveLyapunov: Fälle mit Residuumsprüfung, hier stetig und diskret, symmetrisch
    public void Lyap_ContinuousAndDiscrete()
    {
        var cases = new[]
        {
            (Mat("1 2; 3 4"), Mat("9 10; 11 12")),
            (Mat("1.0 2.0; 3.0 5.0"), Mat("1.0 0.0; 0.0 1.0")),
            (Mat("-1 0 0; 0 -2 1; 0 0 -3"), Mat("1 2 3; 2 5 6; 3 6 10")),
        };
        foreach (var (A, Q) in cases)
        {
            var X = Lyap(A, Q);
            Assert.True(Fro(A * X + X * A.T + Q) < 1e-12 * Math.Max(1, Fro(X)), "stetig");
            var As = A / (A.Norm() * 1.5);
            var Y = Dlyap(As, Q);
            Assert.True(Fro(As * Y * As.T - Y + Q) < 1e-12 * Math.Max(1, Fro(Y)), "diskret");
        }
        // Lyapunov-Matrix eines stabilen Systems ist positiv definit: Chol klappt
        Chol(Lyap(Mat("-1 2; 0 -3"), Eye(2)));
    }

    [Fact]
    public void Lyap_NoUniqueSolution() =>
        Assert.Throws<InvalidOperationException>(() => Lyap(Mat("1 0; 0 -1"), Eye(2)));   // λ₁ + λ₂ = 0

    [Fact] // Gramsche Matrix: Wc = Lyap(A, B·B') erfüllt die Gleichung, Rang = Steuerbarkeit
    public void Lyap_Gramian()
    {
        var A = Mat("-1 1 0; 0 -2 1; 0 0 -3"); var B = Mat("0; 0; 1");
        var Wc = Lyap(A, B * B.T);
        Assert.Equal(3, Script.Rank(Wc));
        Chol(Wc);
    }

    // ================= Riccati: CAREX / DAREX aus SciPy =================

    private sealed record AreCase(string Name, char Kind, Matrix A, Matrix B, Matrix Q, Matrix R, double? Tol, string? KnownFailure);

    private static List<AreCase> LoadAre()
    {
        var bytes = Convert.FromBase64String(AreBenchmarkData.GzipBase64);
        using var gz = new GZipStream(new MemoryStream(bytes), CompressionMode.Decompress);
        using var doc = JsonDocument.Parse(gz);
        static Matrix M(JsonElement e)
        {
            var m = new Matrix(e[0].GetInt32(), e[1].GetInt32());
            foreach (var t in e[2].EnumerateArray()) m[t[0].GetInt32(), t[1].GetInt32()] = t[2].GetDouble();
            return m;
        }
        return doc.RootElement.EnumerateArray().Select(c => new AreCase(
            c.GetProperty("name").GetString()!, c.GetProperty("kind").GetString()![0],
            M(c.GetProperty("a")), M(c.GetProperty("b")), M(c.GetProperty("q")), M(c.GetProperty("r")),
            c.GetProperty("tol").ValueKind == JsonValueKind.Null ? null : c.GetProperty("tol").GetDouble(),
            c.GetProperty("knownFailure").ValueKind == JsonValueKind.Null ? null : c.GetProperty("knownFailure").GetString())).ToList();
    }

    public static IEnumerable<object[]> CarexNames() => LoadAre().Where(c => c.Kind == 'C').Select(c => new object[] { c.Name });
    public static IEnumerable<object[]> DarexNames() => LoadAre().Where(c => c.Kind == 'D').Select(c => new object[] { c.Name });

    [Theory]
    [MemberData(nameof(CarexNames))]
    public void Care_Carex(string name)
    {
        var c = LoadAre().Single(x => x.Name == name);
        if (c.Tol == null) { output.WriteLine($"{name}: SciPy erwartet hier selbst einen Fehlschlag ({c.KnownFailure}), nur Lauf ohne Prüfung"); try { Care(c.A, c.B, c.Q, c.R); } catch (Exception e) { output.WriteLine(e.Message); } return; }
        var (X, K, L) = Care(c.A, c.B, c.Q, c.R);
        // wie SciPy: res = XA + A'X + Q − XB·R⁻¹·B'X, max|res| ≤ 1.5·10^(−decimal)
        var XB = X * c.B;
        var res = X * c.A + c.A.T * X + c.Q - XB * c.R.Solve(XB.T);
        double max = res.ToArray().Max(Math.Abs);
        output.WriteLine($"{name}: max|Residuum| = {max:E2}, SciPy-Grenze {c.Tol:E1}");
        Assert.True(max <= c.Tol, $"{name}: max|Residuum| = {max:E2} > {c.Tol:E1}");
        Assert.All(L, z => Assert.True(z.Real < 0));
    }

    [Theory]
    [MemberData(nameof(DarexNames))]
    public void Dare_Darex(string name)
    {
        var c = LoadAre().Single(x => x.Name == name);
        if (c.R.Rcond() < 1e-14)
        {
            // Singuläres R (DAREX 6: R = 0, DAREX 7: R = [9 3; 3 1]) bräuchte das erweiterte Matrixbüschel mit QZ-Verfahren
            output.WriteLine($"{name}: singuläres R wird (noch) nicht unterstützt");
            Assert.Throws<ArgumentException>(() => Dare(c.A, c.B, c.Q, c.R));
            return;
        }
        var (X, K, L) = Dare(c.A, c.B, c.Q, c.R);
        // wie SciPy: res = A'XA − X + Q − A'XB·(R + B'XB)⁻¹·B'XA, |res| ≤ atol
        var XA = X * c.A; var XB = X * c.B;
        var res = c.A.T * XA - X + c.Q - c.A.T * XB * (c.R + c.B.T * XB).Solve(c.B.T * XA);
        double max = res.ToArray().Max(Math.Abs);
        output.WriteLine($"{name}: max|Residuum| = {max:E2}, SciPy-Grenze {c.Tol:E1}");
        Assert.True(max <= c.Tol, $"{name}: max|Residuum| = {max:E2} > {c.Tol:E1}");
        Assert.All(L, z => Assert.True(Complex.Abs(z) < 1));
    }

    // ================= LQR (MATLAB-Doku) =================

    [Fact] // Doppelintegrator: analytisch K = [1 √3], S = [√3 1; 1 √3] für Q = I, R = 1
    public void Lqr_DoubleIntegrator()
    {
        var (K, S, P) = Lqr(Mat("0 1; 0 0"), Mat("0; 1"), Eye(2), Mat("1"));
        Close(Mat($"1 {Math.Sqrt(3)}".Replace(',', '.')), K, 1e-12);
        Close(Matrix.FromRows(new[] { Math.Sqrt(3), 1 }, new[] { 1, Math.Sqrt(3) }), S, 1e-12);
        Assert.All(P, z => Assert.True(z.Real < 0));
    }

    [Fact] // MATLAB-Doku lqr ("LQR Control for Inverted Pendulum Model"): K = [-1.0000 -1.6567 18.6854 3.4594]
    public void Lqr_InvertedPendulum()
    {
        var A = Mat("0 1 0 0; 0 -0.1818 2.6727 0; 0 0 0 1; 0 -0.4545 31.1818 0");
        var B = Mat("0; 1.8182; 0; 4.5455");
        var C = Mat("1 0 0 0; 0 0 1 0");
        var Q = C.T * C; var R = Mat("1");
        var (K, _, _) = Lqr(A, B, Q, R);
        Close(Mat("-1.0000 -1.6567 18.6854 3.4594"), K, 1e-4);
    }

    [Fact] // mit Querterm N: Lqr(A,B,Q,R,N) = Lqr(A − B·R⁻¹N', B, Q − N·R⁻¹N', R) bis auf K
    public void Lqr_CrossTerm()
    {
        var A = Mat("0 1; -2 -3"); var B = Mat("0; 1"); var Q = Mat("2 0; 0 1"); var R = Mat("1"); var N = Mat("0.5; 0");
        var (K, S, _) = Lqr(A, B, Q, R, N);
        var res = A.T * S + S * A - (S * B + N) * R.Solve(B.T * S + N.T) + Q;
        Assert.True(Fro(res) < 1e-12);
        Close(R.Solve(B.T * S + N.T), K, 1e-12);
    }

    [Fact] // dlqr: Residuum der DARE und stabiler Regelkreis
    public void Dlqr_Discrete()
    {
        var A = Mat("1 0.1; 0 1"); var B = Mat("0.005; 0.1");
        var (K, S, P) = Dlqr(A, B, Eye(2), Mat("1"));
        var res = A.T * S * A - S - A.T * S * B * (B.T * S * B + Mat("1")).Solve(B.T * S * A) + Eye(2);
        Assert.True(Fro(res) < 1e-10);
        Assert.All(P, z => Assert.True(Complex.Abs(z) < 1));
        // Lqr mit zeitdiskretem Ss-Modell nimmt Dlqr
        var (K2, _, _) = Lqr(Ss(A, B, Mat("1 0"), Mat("0"), 0.1), Eye(2), Mat("1"));
        Close(K, K2, 1e-12);
    }

    [Fact] // nicht stabilisierbar: Fehler statt falscher Lösung
    public void Care_NotStabilizable() =>
        Assert.Throws<InvalidOperationException>(() => Care(Mat("1 0; 0 2"), Mat("1; 0"), Eye(2)));

    // ================= Kronecker, dot, cross, Spaltenfunktionen =================

    [Fact] // MATLAB-Doku kron
    public void Kron_MatlabDoc()
    {
        Close(Mat("1 2 2 4; 3 4 6 8; 3 6 4 8; 9 12 12 16"), Kron(Mat("1 2; 3 4"), Mat("1 2; 3 4")), 0);
        var A = Rand(2, 3, 1); var B = Rand(3, 2, 2); var C = Rand(3, 2, 3); var D = Rand(2, 2, 4);
        Close(Kron(A * C, B * D), Kron(A, B) * Kron(C, D), 1e-14);     // Mischproduktregel
    }

    [Fact]
    public void DotCross()
    {
        Assert.Equal(32, Dot(Mat("1 2 3"), Mat("4 5 6")));
        Assert.Equal(new[] { -3.0, 6, -3 }, Cross(Mat("1 2 3"), Mat("4 5 6")));
        Assert.Equal(new[] { 0.0, 0, 1 }, Cross(new[] { 1.0, 0, 0 }, new[] { 0.0, 1, 0 }));
    }

    [Fact] // MATLAB-Doku sum, prod, max, min, cumsum (mit Richtung)
    public void ColumnFunctions()
    {
        var A = Mat("1 3 2; 4 2 5; 6 1 4");
        Assert.Equal(new[] { 11.0, 6, 11 }, Sum(A, 1));
        Assert.Equal(new[] { 6.0, 11, 11 }, Sum(A, 2));
        Assert.Equal(new[] { 24.0, 6, 40 }, Prod(A, 1));
        Assert.Equal(new[] { 6.0, 3, 5 }, Max(A, [], 1));
        Assert.Equal(new[] { 3.0, 5, 6 }, Max(A, [], 2));
        Assert.Equal(new[] { 1.0, 1, 2 }, Min(A, [], 1));
        Assert.Equal(new[] { 1.0, 2, 1 }, Min(A, [], 2));
        Close(Mat("1 3 2; 5 5 7; 11 6 11"), Cumsum(A), 0);
        Close(Mat("1 4 6; 4 6 11; 6 7 11"), Cumsum(A, 2), 0);
        Close(Mat("1 3 2; 4 6 10; 24 6 40"), Cumprod(A), 0);
        Close(Mat("2 3 2; 4 2 5; 6 2 4"), Max(A, 2), 0);
        Close(Mat("1 2 2; 2 2 2; 2 1 2"), Min(A, 2), 0);
        // NaN: Max übergeht, Sum nur mit "omitnan"
        var N = Mat("1 NaN; 3 4");
        Assert.Equal(new[] { 3.0, 4 }, Max(N, [], 1));
        Assert.True(double.IsNaN(Sum(N, 1)[1]));
        Assert.Equal(new[] { 4.0, 4 }, Sum(N, 1, "omitnan"));
        Assert.Equal(4, Sum(new[] { 1.0, double.NaN, 3 }, "omitnan"));
        Assert.Equal(new[] { 1.0, 3, 6, 10 }, Cumsum(new[] { 1.0, 2, 3, 4 }));
        Assert.Equal(24, Prod(new[] { 1.0, 2, 3, 4 }));
    }

    [Fact] // bisherige Aufrufe mit double[] und Math.Max bleiben eindeutig
    public void ExistingOverloadsStillWork()
    {
        double[] x = { 1, 5, 3 };
        Assert.Equal(5, Max(x));
        Assert.Equal(9, Sum(x));
        Assert.Equal(4, Math.Max(3.0, 4));
        // Vektor als Matrix (Command Window: v = [1, 5, 3]) gibt weiter eine Zahl
        Matrix v = [1, 5, 3];
        double s = Sum(v), m = Max(v);
        Assert.Equal((9.0, 5.0), (s, m));
    }
}
