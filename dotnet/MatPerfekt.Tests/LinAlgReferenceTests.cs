// Referenztests für die lineare Algebra der Skript-API (Matrix.cs, Numerics.cs).
//
// Herkunft der Testfälle:
//  - Matrixexponential: "Burkardt"-Sammlung und Pascal-Fall aus der SciPy-Testsuite
//    (scipy/sparse/linalg/tests/test_matfuncs.py, BSD-3-Clause, Copyright SciPy Developers),
//    ursprünglich aus Moler/Van Loan "Nineteen Dubious Ways…" (2003), Ward (1977), NAG F01ECF.
//  - Randfälle nach numpy/linalg/tests/test_linalg.py und scipy/linalg/tests/test_basic.py
//    (BSD-3-Clause): leere Matrizen, schlecht skalierte Matrizen, Über-/Unterlauf, NaN/Inf.
//  - Eigenschaftstests (Rekonstruktion, Orthogonalität, Rückwärtsfehler) wie in
//    numpy test_linalg.py (LinalgTestCase: A ≈ U·S·V', Q'·Q ≈ I, ‖A·x − b‖ klein).
//
// Tests mit dem Kommentar "behoben:" waren Befunde der Prüfung vom 2026-12-05
// (docs/lineare-algebra-bewertung.md) und sind seit 2026-12-06 behoben.
// Für künftige bekannte Abweichungen gibt es [Befund("…")]: übersprungen, außer MATPERFEKT_BEFUNDE=1.
using System.Numerics;
using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>Bekannte Abweichung zu MATLAB/numpy: nur mit MATPERFEKT_BEFUNDE=1 aktiv.</summary>
public sealed class BefundAttribute : FactAttribute
{
    public BefundAttribute(string befund)
    {
        if (Environment.GetEnvironmentVariable("MATPERFEKT_BEFUNDE") != "1") Skip = "Befund: " + befund;
    }
}

[Collection("Host")]
public class LinAlgReferenceTests
{
    public LinAlgReferenceTests() { Host.Call = (op, json) => "null"; }

    private static readonly double E = Math.E;
    private const double Eps1 = 2.220446049250313e-16;

    /// <summary>Wie numpy.testing.assert_allclose: |a − d| ≤ atol + rtol·|d| elementweise.</summary>
    private static void AllClose(Matrix desired, Matrix actual, double rtol = 1e-7, double atol = 0)
    {
        Assert.Equal((desired.Rows, desired.Cols), (actual.Rows, actual.Cols));
        for (int i = 0; i < desired.Rows; i++)
            for (int j = 0; j < desired.Cols; j++)
            {
                double d = desired[i, j], a = actual[i, j];
                Assert.True(Math.Abs(a - d) <= atol + rtol * Math.Abs(d), $"({i},{j}): erwartet {d:R}, erhalten {a:R}");
            }
    }

    private static void AllClose(double[] desired, double[] actual, double rtol = 1e-7, double atol = 0) =>
        AllClose(Matrix.Row(desired), Matrix.Row(actual), rtol, atol);

    private static double Fro(Matrix m) => m.Norm();

    private static Matrix Rand(int r, int c, int seed)
    {
        var rng = new Random(seed);
        var m = new Matrix(r, c);
        for (int i = 0; i < r; i++) for (int j = 0; j < c; j++) m[i, j] = rng.NextDouble() * 2 - 1;
        return m;
    }

    // ================= Matrixexponential (SciPy test_matfuncs.py, TestExpM) =================

    [Fact]
    public void Expm_Burkardt1_Diagonal() => AllClose(Mat($"{E} 0; 0 {E * E}".Replace(',', '.')), Expm(Mat("1 0; 0 2")));

    [Fact]
    public void Expm_Burkardt2_Symmetric() => AllClose(
        Mat("39.322809708033859 46.166301438885753; 46.166301438885768 54.711576854329110"), Expm(Mat("1 3; 3 2")));

    [Fact]
    public void Expm_Burkardt3_Laub()
    {
        double e39 = Math.Exp(39), em1 = Math.Exp(-38) - 1; // np.expm1(-38)
        var d = Mat(new[] { 39 / (38 * E) - 1 / (38 * e39), -em1 / (38 * E) }, new[] { 39 * em1 / (38 * E), -1 / (38 * E) + 39 / (38 * e39) });
        AllClose(d, Expm(Mat("0 1; -39 -40")));
    }

    [Fact]
    public void Expm_Burkardt4_MolerVanLoan()
    {
        var U = Mat("3 1; 4 2"); var V = Mat("1 -0.5; -2 1.5");
        var d = U * Diag(Math.Exp(-17), Math.Exp(-1)) * V;
        AllClose(d, Expm(Mat("-49 24; -64 31")));
    }

    [Fact]
    public void Expm_Burkardt5_Nilpotent() =>
        AllClose(Mat("1 6 18 36; 0 1 6 18; 0 0 1 6; 0 0 0 1"), Expm(Mat("0 6 0 0; 0 0 6 0; 0 0 0 6; 0 0 0 0")));

    [Fact]
    public void Expm_Burkardt6_Defective() => AllClose(Mat(new[] { E, E }, new[] { 0, E }), Expm(Mat("1 1; 0 1")));

    [Fact]
    public void Expm_Burkardt7_NearlyDefective()
    {
        var A = Mat(new[] { 1 + Eps1, 1 }, new[] { 0, 1 - Eps1 });
        AllClose(Mat(new[] { E, E }, new[] { 0, E }), Expm(A));
    }

    [Fact]
    public void Expm_Burkardt8_Wikipedia()
    {
        double e4 = Math.Exp(4), e16 = Math.Exp(16);
        var d = 0.25 * Mat(new[] { 13 * e16 - e4, 13 * e16 - 5 * e4, 2 * e16 - 2 * e4 },
                           new[] { -9 * e16 + e4, -9 * e16 + 5 * e4, -2 * e16 + 2 * e4 },
                           new[] { 16 * e16, 16 * e16, 4 * e16 });
        AllClose(d, Expm(Mat("21 17 6; -5 -1 -6; 4 4 16")));
    }

    [Fact] // NAG F01ECF, 4 Nachkommastellen
    public void Expm_Burkardt9_Nag() => AllClose(
        Mat("740.7038 610.8500 542.2743 549.1753; 731.2510 603.5524 535.0884 542.2743; 823.7630 679.4257 603.5524 610.8500; 998.4355 823.7630 731.2510 740.7038"),
        Expm(Mat("1 2 2 2; 3 1 1 2; 3 2 1 2; 3 3 3 1")), 1e-6);

    [Fact]
    public void Expm_Burkardt10_Ward1() => AllClose(
        Mat("147.8666224463699 183.7651386463682 71.79703239999647; 127.7810855231823 183.7651386463682 91.88256932318415; 127.7810855231824 163.6796017231806 111.9681062463718"),
        Expm(Mat("4 2 0; 1 4 1; 1 1 4")));

    [Fact]
    public void Expm_Burkardt11_Ward2_Symmetric() => AllClose(
        Mat("5.496313853692378E+15 -1.823188097200898E+16 -3.047577080858001E+16; -1.823188097200899E+16 6.060522870222108E+16 1.012918429302482E+17; -3.047577080858001E+16 1.012918429302482E+17 1.692944112408493E+17"),
        Expm(Mat("29.87942128909879 0.7815750847907159 -2.289519314033932; 0.7815750847907159 25.72656945571064 8.680737820540137; -2.289519314033932 8.680737820540137 34.39400925519054")));

    [Fact]
    public void Expm_Burkardt12_Ward3() => AllClose(
        Mat("-1.509644158793135 0.3678794391096522 0.1353352811751005; -5.632570799891469 1.471517758499875 0.4060058435250609; -4.934938326088363 1.103638317328798 0.5413411267617766"),
        Expm(Mat("-131 19 18; -390 56 54; -387 57 52")));

    [Fact]
    public void Expm_Burkardt13_Forsythe()
    {
        foreach (int n in new[] { 2, 3, 4, 10 })
        {
            var A = new Matrix(n, n);
            for (int i = 0; i < n - 1; i++) A[i, i + 1] = 1;
            A[n - 1, 0] = Math.Pow(10, -n);
            // Taylorreihe ist hier exakt genug (alle Summanden positiv)
            int k = Math.Max(1, (int)Math.Ceiling(16.0 / n));
            Matrix d = Zeros(n, n), Ap = Eye(n); double f = 1;
            for (int p = 0; p < n * k; p++) { d += Ap / f; Ap = Ap * A; f *= p + 1; }
            AllClose(d, Expm(A));
        }
    }

    [Fact] // behoben: Expm (Padé 6, ohne Balancierung) hat beim schlecht skalierten Moler-Beispiel nur ~6 Stellen; MATLAB/SciPy (Higham 2005/2009, Padé 13) exakt
    public void Expm_Burkardt14_BadlyScaled() => AllClose(
        Mat("0.446849468283175 1.54044157383952e-09 0.462811453558774; -5743067.77947947 -0.0152830038686819 -4526542.71278401; 0.447722977849494 1.54270484519591e-09 0.463480648837651"),
        Expm(Mat(new[] { 0, 1e-8, 0 }, new[] { -(2e10 + 4e8 / 6.0), -3, 2e10 }, new[] { 200.0 / 3, 0, -200.0 / 3 })));

    [Fact] // gh-8029: nilpotente Pascal-Matrix
    public void Expm_Pascal()
    {
        foreach (double scale in new[] { 1.0, 1e-3, 1e-6 })
            for (int n = 0; n < 40; n += 3)
            {
                var sc = Enumerable.Range(0, n + 1).Select(i => Math.Pow(scale, n - i)).ToArray();
                if (sc.Any(v => v < 1e-300)) break;
                var A = new Matrix(n + 1, n + 1);
                for (int i = 1; i <= n; i++) A[i, i - 1] = i * scale;
                var exp = new Matrix(n + 1, n + 1);
                for (int i = 0; i <= n; i++) for (int j = 0; j <= i; j++) exp[i, j] = Binom(i, j) * sc[j] / sc[i];
                double max = exp.ToArray().Max(Math.Abs);
                AllClose(exp, Expm(A), 1e-7, 1e-13 * max);
            }
    }

    private static double Binom(int n, int k) { double r = 1; for (int i = 1; i <= k; i++) r = r * (n - k + i) / i; return r; }

    [Fact]
    public void Expm_EmptyAndScalar()
    {
        Assert.Equal((0, 0), (Expm(Zeros(0, 0)).Rows, Expm(Zeros(0, 0)).Cols));
        AllClose(Mat($"{E}".Replace(',', '.')), Expm(Mat("1")));
    }

    [Fact] // expm(A)·expm(−A) = I und expm(2A) = expm(A)² für zufällige Matrizen mit wachsender Norm
    public void Expm_Properties()
    {
        for (int n = 1; n <= 8; n++)
            foreach (double s in new[] { 0.1, 1, 10 })
            {
                var A = s * Rand(n, n, 100 * n + (int)s);
                var P = Expm(A) * Expm(-A);
                Assert.True(Fro(P - Eye(n)) < 1e-10 * Math.Exp(2 * A.NormInf()), $"n={n}, s={s}: {Fro(P - Eye(n))}");
                var X = Expm(A);
                Assert.True(Fro(Expm(2 * A) - X * X) <= 1e-12 * Fro(X * X) * Math.Max(1, A.NormInf()), $"n={n}, s={s}");
            }
    }

    // ================= Lösen, Inverse, Determinante (numpy TestSolve/TestInv/TestDet) =================

    [Fact] // numpy LinalgTestCase: Rückwärtsfehler ‖A·x − b‖ / (‖A‖·‖x‖) ≈ eps
    public void Solve_BackwardError()
    {
        for (int n = 1; n <= 30; n++)
        {
            var A = Rand(n, n, n); var b = Rand(n, 2, 1000 + n);
            var x = Solve(A, b);
            double be = Fro(A * x - b) / (Fro(A) * Fro(x) + Fro(b));
            Assert.True(be < 100 * n * Eps1, $"n={n}: Rückwärtsfehler {be}");
        }
    }

    [Fact] // scipy test_basic: Skalierung darf keine Rolle spielen
    public void Solve_ScaleInvariant()
    {
        var A = Mat("1 2; 3 4"); var b = Mat("1; 1");
        foreach (double s in new[] { 1e-150, 1e-20, 1, 1e20, 1e150 })
            AllClose(Solve(A, b), s * Solve(s * A, b), 1e-12);
    }

    [Fact] // behoben: A\b bricht bei fast singulären Matrizen ab; MATLAB warnt (RCOND) und rechnet weiter
    public void Solve_NearlySingular_LikeMatlab()
    {
        var H = Hilb(12);
        var x = Solve(H, H * Ones(12, 1));
        Assert.True(Fro(H * x - H * Ones(12, 1)) < 1e-12);
    }

    [Fact] // behoben: inv(singulär) wirft; MATLAB liefert Inf mit Warnung
    public void Inv_Singular_IsInf() => Assert.True(Script.Inv(Mat("1 2; 2 4")).ToArray().All(double.IsInfinity));

    [Fact]
    public void Det_KnownValues()
    {
        Assert.Equal(1, Script.Det(Zeros(0, 0)));                   // numpy: det([]) = 1
        AllClose(new[] { -2.0 }, new[] { Script.Det(Mat("1 2; 3 4")) }, 1e-14);
        Assert.Equal(0, Script.Det(Mat("1 2; 2 4")), 12);
        // det(hilb(n)) exakt bekannt: 1/det = 2160 (n=3), 6048000 (n=4)
        AllClose(new[] { 1 / 2160.0, 1 / 6048000.0 }, new[] { Script.Det(Hilb(3)), Script.Det(Hilb(4)) }, 1e-12);
    }

    // ================= Kleinste Quadrate (numpy TestLstsq, MATLAB mldivide) =================

    [Fact] // MATLAB-Doku mldivide: [1 2 3]\6 = Basislösung [0;0;2]
    public void Lstsq_BasicSolution() => AllClose(Mat("0; 0; 2"), Solve(Mat("1 2 3"), Mat("6")), 1e-14, 1e-14);

    [Fact]
    public void Lstsq_Overdetermined_NormalEquationsHold()
    {
        for (int m = 3; m <= 20; m += 4)
        {
            var A = Rand(m, 3, m); var b = Rand(m, 1, 50 + m);
            var x = Solve(A, b);
            Assert.True(Fro(A.T * (A * x - b)) < 1e-12 * Fro(A) * Fro(b), $"m={m}");
        }
    }

    [Fact] // behoben: Polyfit nutzt die Normalgleichungen (V'V)\(V'y): schon Grad 3 bei x ≈ 1000 scheitert; MATLAB/numpy nehmen QR
    public void Polyfit_ShiftedData()
    {
        // Die Koeffizienten selbst sind hier schlecht bestimmt (auch numpy liefert für den konstanten Term 8,4 statt 5),
        // geprüft wird deshalb wie in numpy die Güte der Anpassung.
        var x = Linspace(1000, 1010, 11);
        var y = x.Select(v => 2 * v * v * v - v + 5).ToArray();
        var p = Polyfit(x, y, 3);
        AllClose(y, Polyval(p, x), 1e-10);
        AllClose(new[] { 2.0 }, new[] { p[0] }, 1e-6);
    }

    // ================= SVD, Rang, Pseudoinverse, Normen =================

    [Fact] // numpy TestSVD: Rekonstruktion und Orthogonalität, auch für breite/hohe Matrizen
    public void Svd_Reconstruction()
    {
        foreach (var (m, n) in new[] { (1, 1), (3, 3), (5, 2), (2, 5), (10, 7), (7, 10) })
        {
            var A = Rand(m, n, m * 31 + n);
            var (U, S, V) = Svd(A);
            Assert.True(Fro(U * S * V.T - A) < 1e-13 * Math.Max(1, Fro(A)), $"{m}×{n}");
            Assert.True(Fro(U.T * U - Eye(m)) < 1e-13 && Fro(V.T * V - Eye(n)) < 1e-13, $"{m}×{n}");
            var s = SingularValues(A);
            Assert.True(s.Zip(s.Skip(1)).All(p => p.First >= p.Second) && s.All(v => v >= 0));
        }
    }

    [Fact]
    public void Rank_ScaleInvariant()
    {
        Assert.Equal(3, Script.Rank(1e-20 * Eye(3)));
        Assert.Equal(3, Script.Rank(1e20 * Magic(4)));
        Assert.Equal(11, Script.Rank(Hilb(12)));   // numpy.linalg.matrix_rank(hilbert(12)) = 11
        Assert.Equal(0, Script.Rank(Zeros(3, 2)));
    }

    [Fact] // numpy TestPinv: Moore-Penrose-Bedingungen
    public void Pinv_PenroseConditions()
    {
        foreach (var (m, n) in new[] { (3, 2), (2, 3), (4, 4), (6, 3) })
        {
            var A = Rand(m, n, 7 * m + n); var X = Pinv(A);
            Assert.True(Fro(A * X * A - A) < 1e-12);
            Assert.True(Fro(X * A * X - X) < 1e-12);
            Assert.True(Fro((A * X).T - A * X) < 1e-12);
            Assert.True(Fro((X * A).T - X * A) < 1e-12);
        }
    }

    [Fact] // behoben: Pinv (Math.NET PseudoInverse) ist falsch bei klein skalierten Matrizen
    public void Pinv_SmallScale()
    {
        var A = Mat("1 2; 3 4; 5 6");
        AllClose(1e20 * Pinv(A), Pinv(1e-20 * A), 1e-10);
    }

    [Fact] // behoben: Pinv(Nullmatrix) liefert NaN statt der Nullmatrix (numpy/MATLAB: zeros(n, m))
    public void Pinv_Zero() => AllClose(Zeros(3, 2), Pinv(Zeros(2, 3)), 0, 0);

    [Fact] // behoben: Vektornorm über- bzw. unterläuft: norm([1e200 1e200]) = Inf, norm([1e-200 1e-200]) = 0; MATLAB skaliert (hypot)
    public void Norm_NoOverflow()
    {
        AllClose(new[] { Math.Sqrt(2) * 1e200, Math.Sqrt(2) * 1e-200 },
            new[] { Norm(Mat("1e200 1e200")), Norm(Mat("1e-200 1e-200")) }, 1e-14);
    }

    [Fact] // behoben: 2-Norm/SVD von diag(1e200, 1e200): Math.NET-SVD konvergiert nicht (Überlauf)
    public void Norm2_LargeEntries() => AllClose(new[] { 1e200 }, new[] { Norm(1e200 * Eye(2)) }, 1e-14);

    [Fact]
    public void Norm_MatlabDoc()
    {
        var X = Mat("2 0 1; -1 1 0; -3 3 0");
        AllClose(new[] { 4.723421263784789, 6.0, 6.0, 5.0 }, new[] { Norm(X), Norm(X, 1), Norm(X, double.PositiveInfinity), Norm(X, "fro") }, 1e-14);
        AllClose(new[] { 7.0, 5, 4 }, new[] { Norm(Mat("3 4"), 1), Norm(Mat("3 4")), Norm(Mat("3 -4"), double.PositiveInfinity) }, 1e-15);
    }

    [Fact] // behoben: cond(A, 1) wirft bei singulärer Matrix; MATLAB/numpy liefern Inf
    public void Cond_Singular_IsInf() => Assert.True(double.IsPositiveInfinity(Cond(Mat("1 2; 2 4"), 1)));

    [Fact] // numpy TestCond: cond(A, p) für p = 2, 1, inf (Werte von numpy.linalg.cond)
    public void Cond_Known()
    {
        var A = Mat("1 0 1; 0 -2 0; 0 0 3");
        AllClose(new[] { 3.3699240762154807, 4, 4 }, new[] { Cond(A), Cond(A, 1), Cond(A, double.PositiveInfinity) }, 1e-12);
    }

    // ================= QR, LU, Cholesky =================

    [Fact]
    public void Qr_Tall()
    {
        var A = Rand(6, 3, 11); var (Q, R) = Qr(A);
        Assert.True(Fro(Q * R - A) < 1e-14 && Fro(Q.T * Q - Eye(6)) < 1e-14);
        for (int i = 1; i < 6; i++) for (int j = 0; j < Math.Min(i, 3); j++) Assert.Equal(0, R[i, j], 14);
    }

    [Fact] // behoben: qr für breite Matrizen (m < n) wirft (Math.NET QR)
    public void Qr_Wide() { var A = Mat("1 2 3; 4 5 6"); var (Q, R) = Qr(A); Assert.True(Fro(Q * R - A) < 1e-14); }

    [Fact]
    public void Lu_PermutedReconstruction()
    {
        foreach (int n in new[] { 1, 2, 5, 12 })
        {
            var A = Rand(n, n, n + 77); var (L, U, P) = Lu(A);
            Assert.True(Fro(P * A - L * U) < 1e-14 * n * Fro(A));
            Assert.True(L.ToArray().All(v => Math.Abs(v) <= 1 + 1e-15)); // Spaltenpivotsuche: |L| ≤ 1
        }
    }

    [Fact] // behoben: lu für Rechteckmatrizen wird nicht unterstützt (MATLAB: [L,U,P] = lu(A) mit A m×n)
    public void Lu_Rectangular() { var A = Mat("1 2 3; 4 5 6"); var (L, U, P) = Lu(A); Assert.True(Fro(P * A - L * U) < 1e-14); }

    [Fact]
    public void Chol_Reconstruction()
    {
        var B = Rand(6, 4, 3); var A = B.T * B;
        var R = Chol(A);
        Assert.True(Fro(R.T * R - A) < 1e-13 * Fro(A));
        Assert.Throws<ArgumentException>(() => Chol(Mat("1 2; 2 1")));
    }

    // ================= Eigenwerte, Nullstellen =================

    [Fact] // Begleitmatrix und Wilkinson-Polynom Grad 10 (numpy test_polynomial roots)
    public void Roots_Wilkinson10()
    {
        var r = Roots(PolyFromRoots(Enumerable.Range(1, 10).Select(i => (double)i).ToArray()));
        AllClose(Enumerable.Range(1, 10).Select(i => (double)i).ToArray(), r.Select(z => z.Real).ToArray(), 1e-8);
    }

    [Fact]
    public void Eig_SymmetricAndRotation()
    {
        AllClose(new[] { 1.0, 3 }, Script.Eig(Mat("2 1; 1 2")).Select(z => z.Real).ToArray(), 1e-14);
        var r = Script.Eig(Mat("0 -1; 1 0"));
        AllClose(new[] { -1.0, 1 }, r.Select(z => z.Imaginary).ToArray(), 1e-14);
    }

    [Fact] // badly scaled, Balancieren nötig
    public void Eig_BadlyScaled() => AllClose(new[] { 0.0, 2 }, Script.Eig(Mat("1 1e10; 1e-10 1")).Select(z => z.Real).ToArray(), 1e-8, 1e-8);

    [Fact] // behoben: Eig setzt Imaginärteile < 1e-10·‖A‖ auf 0: eig([1 1e-11; -1e-11 1]) wird 1, 1 statt 1 ± 1e-11i
    public void Eig_SmallImaginaryParts() =>
        AllClose(new[] { -1e-11, 1e-11 }, Script.Eig(Mat("1 1e-11; -1e-11 1")).Select(z => z.Imaginary).ToArray(), 1e-6);

    // ================= Neu seit 2026-12-06: rcond, rank(A, tol), Warnungen =================

    [Fact] // MATLAB-Doku rcond: rcond(hilb(10)) ≈ 2.8e-14 (Schätzer, gleiche Größenordnung)
    public void Rcond_Estimates()
    {
        Assert.Equal(1.0, Rcond(Eye(4)), 12);
        Assert.Equal(0.0, Rcond(Mat("1 2; 2 4")));
        // exakt: 1/(‖A‖₁‖A⁻¹‖₁); der Schätzer ist eine untere Schranke für ‖A⁻¹‖₁, also rcond ≥ exakt, und selten mehr als Faktor 3 daneben
        foreach (int n in new[] { 2, 5, 10, 20 })
        {
            var A = Rand(n, n, 500 + n);
            double exact = 1 / (Norm(A, 1) * Norm(Script.Inv(A), 1));
            double est = Rcond(A);
            Assert.True(est >= exact * (1 - 1e-12) && est <= 3 * exact, $"n={n}: exakt {exact}, geschätzt {est}");
        }
        double h = Rcond(Hilb(10));
        Assert.True(h > 1e-14 && h < 1e-13, $"rcond(hilb(10)) = {h}");
    }

    [Fact]
    public void Rank_WithTolerance()
    {
        var A = Mat("1 0; 0 1e-6");
        Assert.Equal(2, Script.Rank(A));
        Assert.Equal(1, Script.Rank(A, 1e-3));
    }

    [Fact] // MATLAB: A\b bei singulärer Matrix warnt, statt abzubrechen
    public void Solve_Singular_WarnsInsteadOfThrowing()
    {
        var old = Console.Out; var sw = new StringWriter(); Console.SetOut(sw);
        try
        {
            var x = Solve(Hilb(14), Ones(14, 1));
            Assert.Equal(14, x.Rows);
            Assert.Contains("Warnung", sw.ToString());
        }
        finally { Console.SetOut(old); }
    }

    [Fact] // Higham 2005: auch für große Normen, mit vielen Quadrierungen
    public void Expm_LargeNorm_Scalar()
    {
        AllClose(new[] { Math.Exp(100), Math.Exp(-30), Math.Exp(0.01) },
            new[] { Expm(Mat("100"))[0, 0], Expm(Mat("-30"))[0, 0], Expm(Mat("0.01"))[0, 0] }, 1e-13);
    }

    [Fact] // Pinv/Svd/Lu für leere Matrizen wie numpy
    public void EmptyMatrices()
    {
        var P = Pinv(Zeros(0, 3));
        Assert.Equal((3, 0), (P.Rows, P.Cols));
        Assert.Empty(SingularValues(Zeros(0, 3)));
        Assert.Equal(0, Script.Rank(Zeros(0, 0)));
    }

    // ================= IEEE-Randfälle =================

    [Fact] // behoben: Matrixprodukt überspringt Nullen: [0 1]*[Inf; 1] = 1 statt NaN (0·Inf), ebenso 0·NaN
    public void MatMul_PropagatesNaN()
    {
        Assert.True(double.IsNaN((Mat("0 1") * Matrix.Column(double.PositiveInfinity, 1))[0, 0]));
        Assert.True(double.IsNaN((Mat("0 1") * Matrix.Column(double.NaN, 1))[0, 0]));
    }
}
