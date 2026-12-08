using System.Numerics;
using MatPerfekt.Scripting;
using static MatPerfekt.Scripting.Script;
using static MatPerfekt.Tests.MatlabVergleichTests;

namespace MatPerfekt.Tests;

// Numerik und lineare Algebra (Recherche: tests/beispielkatalog/recherche/numerik.md). Lehrverfahren (Bisektion, Newton,
// Sekante, Jacobi, RK4, Euler, Simpson, quadtx …) sind hier und in bk_numerik.m von Hand nachprogrammiert.
public partial class BeispielkatalogTests
{
    private const string NcmZeros = "https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/zeros.pdf",
        NcmLu = "https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/lu.pdf",
        NcmLsq = "https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/leastsquares.pdf",
        NcmInterp = "https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/interp.pdf",
        NcmQuad = "https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/quad.pdf",
        NcmOdes = "https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/odes.pdf",
        Gruene = "https://num.math.uni-bayreuth.de/de/team/lars-gruene/skripten/num_ing/num_nat_ing_1.pdf",
        Rc = "https://rosettacode.org/wiki/";

    private static Fall[] FaelleNumerik =>
    [
        // ---------- Nullstellen: √2 (Moler NCM Kap. 4) ----------
        new("num.ncm.sqrt2.bisekt.schritte", NcmZeros, () => (double)NumerikKern.Bisektion(1, 2).k, Soll: 52.0, Tol: 0),
        new("num.ncm.sqrt2.bisekt.ab", NcmZeros, () => { var (_, a, b) = NumerikKern.Bisektion(1, 2); return new[] { a, b }; },
            Soll: new[] { 1.414213562373095, 1.414213562373096 }, Tol: 1e-15),
        new("num.ncm.sqrt2.newton", NcmZeros, () => NumerikKern.Newton(x => x * x - 2, x => 2 * x, 1, 5),
            Soll: new[] { 1.5, 1.416666666666667, 1.414215686274510, 1.414213562374690, 1.414213562373095 }, Tol: 1e-15),
        new("num.ncm.sqrt2.sekante", NcmZeros, () => NumerikKern.Sekante(x => x * x - 2, 1, 2, 6),
            Soll: new[] { 1.333333333333333, 1.4, 1.414634146341463, 1.414211438474870, 1.414213562057320, 1.414213562373095 }, Tol: 1e-15),

        // ---------- Nullstellen (Grüne, Bsp. 4.7, 4.8, 4.11, 4.12) ----------
        new("num.gruene.newton.sqrt2", Gruene, () => NumerikKern.Newton(x => x * x - 2, x => 2 * x, 2, 4),
            Soll: new[] { 1.5, 17.0 / 12, 577.0 / 408, 665857.0 / 470832 }, Tol: 1e-14),
        new("num.gruene.newton.zyklus", Gruene, () => NumerikKern.Newton(x => 1.25 * x - 0.25 * x * x * x, x => 1.25 - 0.75 * x * x, 1, 6),
            Soll: new double[] { -1, 1, -1, 1, -1, 1 }, Tol: 1e-14),
        new("num.gruene.sekante.sqrt2", Gruene, () => NumerikKern.Sekante(x => x * x - 2, 2, 1, 5),
            Soll: new[] { 4.0 / 3, 10.0 / 7, 41.0 / 29, 816.0 / 577, 66922.0 / 47321 }, Tol: 1e-14),
        new("num.gruene.newton2d", Gruene, () => NumerikKern.Newton2d(4),
            Soll: Mat(new double[] { 0, 0, 0, 0 }, new[] { 1.5, 13.0 / 12, 313.0 / 312, 195313.0 / 195312 }), Tol: 1e-14),

        // ---------- LU, Kondition, PageRank (Moler NCM Kap. 2) ----------
        new("num.ncm.lu.l", NcmLu, () => Lu(M("10 -7 0; -3 2 6; 5 -1 5")).L, Soll: M("1 0 0; 0.5 1 0; -0.3 -0.04 1"), Tol: 1e-14),
        new("num.ncm.lu.u", NcmLu, () => Lu(M("10 -7 0; -3 2 6; 5 -1 5")).U, Soll: M("10 -7 0; 0 2.5 5; 0 0 6.2"), Tol: 1e-14),
        new("num.ncm.lu.p", NcmLu, () => Lu(M("10 -7 0; -3 2 6; 5 -1 5")).P, Soll: M("1 0 0; 0 0 1; 0 1 0"), Tol: 0),
        new("num.ncm.lu.x", NcmLu, () => M("10 -7 0; -3 2 6; 5 -1 5").Solve(Col(7, 4, 6)), Soll: Col(0, -1, 1), Tol: 1e-14),
        new("num.ncm.cond.x", NcmLu, () => M("4.1 2.8; 9.7 6.6").Solve(Col(4.1, 9.7)), Soll: Col(1, 0), Tol: 1e-12),
        // Quelle nennt nur 2 Stellen
        new("num.ncm.cond.xgestoert", NcmLu, () => M("4.1 2.8; 9.7 6.6").Solve(Col(4.11, 9.70)), Soll: Col(0.34, 0.97), Tol: 1e-2),
        new("num.ncm.cond.kappa1", NcmLu, () => Cond(M("4.1 2.8; 9.7 6.6"), 1), Soll: 2249.4, Tol: 5e-5),
        new("num.ncm.cond.normen", NcmLu, () => { var x = Arange(1, 4).Select(v => v / 5).ToArray(); return new[] { Norm(x, 1), Norm(x), Norm(x, double.PositiveInfinity) }; },
            Soll: new[] { 2.0, 1.0954, 0.8 }, Tol: 5e-5, Boden: 0),
        new("num.ncm.cond.diagdet", NcmLu, () => Det(Matrix.Eye(100) * 0.1), Soll: 1e-100, Tol: 1e-10, Boden: 0),
        new("num.ncm.cond.diagcond", NcmLu, () => Cond(Matrix.Eye(100) * 0.1), Soll: 1.0, Tol: 1e-12),
        // Reihenfolge alpha beta gamma delta rho sigma; Kanten aus Abb. 2.2 des Buchs
        new("num.ncm.pagerank", NcmLu, NumerikKern.PageRank,
            Soll: new[] { 0.3210, 0.1705, 0.1066, 0.1368, 0.0643, 0.2007 }, Tol: 1e-3, Boden: 0),

        // ---------- Ausgleichsrechnung (Moler NCM Kap. 5) ----------
        new("num.ncm.zensus.beta", NcmLsq, () => NumerikKern.ZensusX().Solve(NumerikKern.ZensusY), Soll: new[] { 5.7013, 121.1341, 152.4745 }, Tol: 1e-5),
        new("num.ncm.zensus.residuum", NcmLsq, () => { var X = NumerikKern.ZensusX(); return Norm(X * X.Solve(NumerikKern.ZensusY) - NumerikKern.ZensusY); },
            Soll: 5.2219, Tol: 2e-5),
        new("num.ncm.zensus.prognose2010", NcmLsq, () => Polyval(NumerikKern.ZensusX().Solve(NumerikKern.ZensusY), 1.2), Soll: 306.0453, Tol: 1e-6),
        new("num.ncm.zensus.diagr", NcmLsq, () => { var R = Qr(NumerikKern.ZensusX()).R; return new[] { R[0, 0], R[1, 1], R[2, 2] }; },
            Soll: new[] { -1.2516, -0.3627, 1.1034 }, Tol: 2e-4, Boden: 0),
        new("num.ncm.rangdefizit.backslash", NcmLsq, () => M("1 2 3; 4 5 6; 7 8 9; 10 11 12; 13 14 15").Solve(Col(16, 17, 18, 19, 20)),
            Soll: new[] { -7.5, 0, 7.8333 }, Tol: 5e-5),
        new("num.ncm.rangdefizit.pinv", NcmLsq, () => Pinv(M("1 2 3; 4 5 6; 7 8 9; 10 11 12; 13 14 15")) * Col(16, 17, 18, 19, 20),
            Soll: new[] { -7.5556, 0.1111, 7.7778 }, Tol: 5e-5),
        new("num.ncm.rangdefizit.normen", NcmLsq, () =>
        {
            var X = M("1 2 3; 4 5 6; 7 8 9; 10 11 12; 13 14 15"); var y = Col(16, 17, 18, 19, 20);
            return new[] { Norm(X.Solve(y)), Norm(Pinv(X) * y) };
        }, Soll: new[] { 10.8449, 10.8440 }, Tol: 1e-5),

        // ---------- Vandermonde (Moler NCM Kap. 3); vander fehlt, V von Hand ----------
        new("num.ncm.vander.c", NcmInterp, () => NumerikKern.Vander([0, 1, 2, 3]).Solve(Col(-5, -6, -1, 16)), Soll: new double[] { 1, 0, -2, -5 }, Tol: 1e-12),
        new("num.ncm.vander.polyfit", NcmInterp, () => Polyfit([0, 1, 2, 3], [-5, -6, -1, 16], 3), Soll: new double[] { 1, 0, -2, -5 }, Tol: 1e-12),

        // ---------- Zerlegungen (Rosetta Code) ----------
        new("num.rc.chol.3", Rc + "Cholesky_decomposition", () => Chol(M("25 15 -5; 15 18 0; -5 0 11")).T, Soll: M("5 0 0; 3 3 0; -1 1 3"), Tol: 1e-14),
        new("num.rc.chol.4", Rc + "Cholesky_decomposition", () => Chol(M("18 22 54 42; 22 70 86 62; 54 86 174 134; 42 62 134 106")).T,
            Soll: M("4.24264 0 0 0; 5.18545 6.56591 0 0; 12.72792 3.04604 1.64974 0; 9.89949 1.62455 1.84971 1.39262"), Tol: 5e-6),
        new("num.rc.lu3.l", Rc + "LU_decomposition", () => Lu(M("1 3 5; 2 4 7; 1 1 0")).L, Soll: M("1 0 0; 0.5 1 0; 0.5 -1 1"), Tol: 1e-14),
        new("num.rc.lu3.u", Rc + "LU_decomposition", () => Lu(M("1 3 5; 2 4 7; 1 1 0")).U, Soll: M("2 4 7; 0 1 1.5; 0 0 -2"), Tol: 1e-14),
        new("num.rc.lu3.p", Rc + "LU_decomposition", () => Lu(M("1 3 5; 2 4 7; 1 1 0")).P, Soll: M("0 1 0; 1 0 0; 0 0 1"), Tol: 0),
        new("num.rc.lu4.l", Rc + "LU_decomposition", () => Lu(M("11 9 24 2; 1 5 2 6; 3 17 18 1; 2 5 7 1")).L,
            Soll: M("1 0 0 0; 0.27273 1 0 0; 0.09091 0.28750 1 0; 0.18182 0.23125 0.00360 1"), Tol: 1e-5),
        new("num.rc.lu4.u", Rc + "LU_decomposition", () => Lu(M("11 9 24 2; 1 5 2 6; 3 17 18 1; 2 5 7 1")).U,
            Soll: M("11 9 24 2; 0 14.54545 11.45455 0.45455; 0 0 -3.47500 5.68750; 0 0 0 0.51079"), Tol: 1e-5),
        new("num.rc.lu4.p", Rc + "LU_decomposition", () => Lu(M("11 9 24 2; 1 5 2 6; 3 17 18 1; 2 5 7 1")).P,
            Soll: M("1 0 0 0; 0 0 1 0; 0 1 0 0; 0 0 0 1"), Tol: 0),
        // Vorzeichen so normiert, dass diag(R) > 0 (Rosetta-Konvention; MATLAB/LAPACK liefert R(1,1) < 0)
        new("num.rc.qr.r", Rc + "QR_decomposition", () => NumerikKern.QrPositiv(M("12 -51 4; 6 167 -68; -4 24 -41")).R,
            Soll: M("14 21 -14; 0 175 -70; 0 0 35"), Tol: 1e-12),
        new("num.rc.qr.q", Rc + "QR_decomposition", () => NumerikKern.QrPositiv(M("12 -51 4; 6 167 -68; -4 24 -41")).Q,
            Soll: M("0.857143 -0.394286 -0.331429; 0.428571 0.902857 0.034286; -0.285714 0.171429 -0.942857"), Tol: 1e-6),
        new("num.rc.qr.regression", Rc + "QR_decomposition", () =>
        {
            var x = Arange(0, 10); var X = Mat(x.Select(v => new[] { 1, v, v * v }).ToArray());
            var (Q, R) = Qr(X);
            return R.Solve(Q.T * Col(1, 6, 17, 34, 57, 86, 121, 162, 209, 262, 321));
        }, Soll: new double[] { 1, 2, 3 }, Tol: 1e-10),
        new("num.rc.polyfit", Rc + "Polynomial_regression", () => Polyfit(Arange(0, 10), [1, 6, 17, 34, 57, 86, 121, 162, 209, 262, 321], 2),
            Soll: new[] { 2.999999999999998, 2.000000000000019, 0.999999999999956 }, Tol: 1e-12),
        new("num.rc.gauss6", Rc + "Gaussian_elimination", () => NumerikKern.Gauss6A.Solve(Col(-0.01, 0.61, 0.91, 0.99, 0.60, 0.02)),
            Soll: new[] { -0.01, 1.60279, -1.6132, 1.24549, -0.49099, 0.0657607 }, Tol: 5e-6, Boden: 0),
        new("num.rc.cramer", Rc + "Cramer%27s_rule", () => NumerikKern.Cramer(M("2 -1 5 1; 3 2 2 -6; 1 3 3 -1; 5 -2 -3 3"), [-3, -32, -47, 49]),
            Soll: new double[] { 2, -12, -4, 1 }, Tol: 1e-12),

        // ---------- Gauß und Jacobi (Grüne, Bsp. 1.1, 1.9) ----------
        new("num.gruene.gauss", Gruene, () => M("1 5 6; 7 9 6; 2 3 4").Solve(Col(29, 43, 20)), Soll: Col(1, 2, 3), Tol: 1e-12),
        new("num.gruene.jacobi.x1bis5", Gruene, () => NumerikKern.Jacobi(M("15 3 4; 2 17 3; 2 3 21"), [33, 45, 71], 5),
            Soll: M("2.2000 0.7690 1.0968 0.9735 1.0090; 2.6471 1.7916 2.0637 1.9795 2.0064; 3.3810 2.7933 3.0518 2.9817 3.0055"), Tol: 6e-5),
        new("num.gruene.jacobi.x10", Gruene, () => { var X = NumerikKern.Jacobi(M("15 3 4; 2 17 3; 2 3 21"), [33, 45, 71], 10); return X.GetColumn(9); },
            Soll: new double[] { 1, 2, 3 }, Tol: 6e-5),

        // ---------- kron, cross (MathWorks-Doku) ----------
        new("num.mw.kron.blockdiag", "https://www.mathworks.com/help/matlab/ref/kron.html", () => Kron(Matrix.Eye(4), M("1 -1; -1 1")),
            Soll: M("1 -1 0 0 0 0 0 0; -1 1 0 0 0 0 0 0; 0 0 1 -1 0 0 0 0; 0 0 -1 1 0 0 0 0; 0 0 0 0 1 -1 0 0; 0 0 0 0 -1 1 0 0; 0 0 0 0 0 0 1 -1; 0 0 0 0 0 0 -1 1"), Tol: 0),
        new("num.mw.kron.ones", "https://www.mathworks.com/help/matlab/ref/kron.html", () => Kron(M("1 2 3; 4 5 6"), Matrix.Ones(2, 2)),
            Soll: M("1 1 2 2 3 3; 1 1 2 2 3 3; 4 4 5 5 6 6; 4 4 5 5 6 6"), Tol: 0),
        // 2D-Laplace n = 5 voll statt dünn besetzt; nnz gezählt
        new("num.mw.kron.laplace.nnz", "https://www.mathworks.com/help/matlab/ref/kron.html", () =>
        {
            var D = NumerikKern.Tridiag(5, 1, -2, 1); var I = Matrix.Eye(5);
            var A = Kron(D, I) + Kron(I, D);
            return (double)A.ToArray().Count(v => v != 0);
        }, Soll: 105.0, Tol: 0),
        new("num.mw.cross.vektor", "https://www.mathworks.com/help/matlab/ref/cross.html", () => Cross([4, -2, 1], [1, -1, 3]), Soll: new double[] { -5, -11, -2 }, Tol: 0),
        new("num.mw.cross.dot", "https://www.mathworks.com/help/matlab/ref/cross.html", () => Dot(Cross([4, -2, 1], [1, -1, 3]), [4, -2, 1]), Soll: 0.0, Tol: 0),
        // Cross nur für Vektoren: Spalten einzeln
        new("num.mw.cross.matrix", "https://www.mathworks.com/help/matlab/ref/cross.html", () =>
        {
            var A = M("13 14 5 15 15; 14 10 9 3 8; 2 2 15 15 13"); var B = M("4 20 1 17 10; 11 24 22 19 17; 23 17 24 19 5");
            var C = new Matrix(3, 5);
            for (int j = 0; j < 5; j++) { var c = Cross(A.GetColumn(j), B.GetColumn(j)); for (int i = 0; i < 3; i++) C[i, j] = c[i]; }
            return C;
        }, Soll: M("300 122 -114 -228 -181; -291 -198 -105 -30 55; 87 136 101 234 175"), Tol: 0),

        // ---------- pchip (Octave-Tests, Moler NCM Kap. 3 und 6) ----------
        new("num.oct.pchip.knoten", "https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/polynomial/pchip.m",
            () => Interp1(Arange(0, 8), [1, 1, 1, 1, 0.5, 0, 0, 0, 0], Arange(0, 8), "pchip"), Soll: new[] { 1, 1, 1, 1, 0.5, 0, 0, 0, 0 }, Tol: 1e-14),
        new("num.oct.pchip.sincos.pi", "https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/polynomial/pchip.m", () =>
        {
            var x = Arange(0, 8).Select(k => k * Math.PI / 4).ToArray();
            return new[] { Interp1(x, x.Select(Math.Sin).ToArray(), Math.PI, "pchip"), Interp1(x, x.Select(Math.Cos).ToArray(), Math.PI, "pchip") };
        }, Soll: new double[] { 0, -1 }, Tol: 1e-14),
        new("num.ncm.diskretquad.trapz", NcmQuad, () => Trapz(Arange(1, 6), [6, 8, 11, 7, 5, 2]), Soll: 35.0, Tol: 1e-14),
        // pchip ist stückweise kubisch: Simpson je Intervall ist exakt
        new("num.ncm.diskretquad.pchip", NcmQuad, () =>
        {
            var xq = Arange(1, 6, 0.5); var p = Interp1(Arange(1, 6), [6, 8, 11, 7, 5, 2], xq, "pchip");
            double s = 0; for (int k = 0; k + 2 < p.Length; k += 2) s += (p[k] + 4 * p[k + 1] + p[k + 2]) / 6;
            return s;
        }, Soll: 35.41667, Tol: 2e-7),
        // Steigungen aus dem kubischen Stück je Intervall (polyfit durch 4 Punkte); Sollwerte nach den Buchformeln von Hand
        new("num.ncm.pchip.steigungen", NcmInterp, () => NumerikKern.PchipSteigungen(Arange(1, 6), [16, 18, 21, 17, 15, 12]),
            Soll: new[] { 1.5, 2.4, 0, -8.0 / 3, -2.4, -3.5 }, Von: Herkunft.Nachgerechnet, Tol: 1e-9),

        // ---------- Quadratur ----------
        new("num.rc.integ.x3", Rc + "Numerical_integration", () => NumerikKern.Rosetta(x => x * x * x, 0, 1, 100),
            Soll: new[] { 0.245025, 0.2499875, 0.255025, 0.250025, 0.25 }, Tol: 1e-9, Boden: 0),
        new("num.rc.integ.invx", Rc + "Numerical_integration", () => NumerikKern.Rosetta(x => 1 / x, 1, 100, 1000),
            Soll: new[] { 4.654991, 4.604763, 4.556981, 4.605986, 4.605170 }, Tol: 2e-7, Boden: 0),
        new("num.rc.integ.x5000", Rc + "Numerical_integration", () => { var x = Linspace(0, 5000, 5_000_001); return Trapz(x, x); }, Soll: 12500000.0, Tol: 1e-9),
        new("num.rc.integ.x6000", Rc + "Numerical_integration", () => { var x = Linspace(0, 6000, 6_000_001); return Trapz(x, x); }, Soll: 18000000.0, Tol: 1e-9),
        new("num.rc.gausslegendre.knoten", Rc + "Numerical_integration/Gauss-Legendre_Quadrature", () => NumerikKern.GaussLegendre5().x,
            Soll: new[] { -0.90618, -0.53847, 0, 0.53847, 0.90618 }, Tol: 1e-5),
        new("num.rc.gausslegendre.gewichte", Rc + "Numerical_integration/Gauss-Legendre_Quadrature", () => NumerikKern.GaussLegendre5().w,
            Soll: new[] { 0.23693, 0.47863, 0.56889, 0.47863, 0.23693 }, Tol: 1e-5),
        new("num.rc.gausslegendre.exp", Rc + "Numerical_integration/Gauss-Legendre_Quadrature", () =>
        {
            var (x, w) = NumerikKern.GaussLegendre5();
            return 3 * x.Select((v, i) => w[i] * Math.Exp(3 * v)).Sum();
        }, Soll: 20.035577718, Tol: 1e-10),
        new("num.rc.adaptsimpson", Rc + "Numerical_integration/Adaptive_Simpson%27s_method", () => NumerikKern.AdaptSimpson(Math.Sin, 0, 1, 1e-9),
            Soll: 0.459697694, Tol: 1e-9),
        new("num.ncm.quadtx.q", NcmQuad, () => new[] { 1e-4, 1e-6, 1e-8, 1e-12 }.Select(t => NumerikKern.Quadtx(NumerikKern.Humps, 0, 1, t).Q).ToArray(),
            Soll: new[] { 29.85832444437543, 29.85832540194041, 29.85832539552631, 29.85832539549867 }, Tol: 1e-14),
        new("num.ncm.quadtx.fcount", NcmQuad, () => new[] { 1e-4, 1e-6, 1e-8, 1e-12 }.Select(t => (double)NumerikKern.Quadtx(NumerikKern.Humps, 0, 1, t).n).ToArray(),
            Soll: new double[] { 93, 265, 605, 4245 }, Tol: 0),
        new("num.ncm.quadtx.exakt", NcmQuad, () => NumerikKern.Quadtx(NumerikKern.Humps, 0, 1, 1e-12).Q, Soll: 29.858325395498674, Tol: 1e-12),
        new("num.ncm.mittelpunkt.trapez", NcmQuad, () => { Func<double, double> f = x => x * x; return new[] { f(0.5), (f(0) + f(1)) / 2 }; },
            Soll: new[] { 0.25, 0.5 }, Tol: 0),

        // ---------- Polynome ----------
        new("num.gruene.newtoninterp.dd", Gruene, () => NumerikKern.DividierteDifferenzen([3, 2, 5], [68, 16, 352]), Soll: new double[] { 68, 52, 30 }, Tol: 1e-14),
        new("num.gruene.newtoninterp.poly", Gruene, () => Polyfit([3, 2, 5], [68, 16, 352], 2), Soll: new double[] { 30, -98, 92 }, Von: Herkunft.Nachgerechnet, Tol: 1e-12),
        // deconv fehlt: Division per Schleife; Ergebnis [Quotient Rest]
        new("num.rc.polydiv", Rc + "Polynomial_long_division", () => NumerikKern.PolyDiv([1, -12, 0, -42], [1, -3]), Soll: new double[] { 1, -9, -27, -123 }, Tol: 1e-14),

        // ---------- ODEs mit festem Schritt (Rosetta Code) ----------
        new("num.rc.rk4.werte", Rc + "Runge-Kutta_method", () => { var y = NumerikKern.Rk4(); return new[] { y[10], y[20], y[50], y[100] }; },
            Soll: new[] { 1.56250, 4.00000, 52.56249, 675.99995 }, Tol: 5e-6),
        new("num.rc.rk4.fehler", Rc + "Runge-Kutta_method", () =>
        {
            var y = NumerikKern.Rk4();
            return new[] { 1, 2, 5, 10 }.Select(t => Math.Abs((t * t + 4.0) * (t * t + 4) / 16 - y[10 * t])).ToArray();
        }, Soll: new[] { 1.457e-7, 9.195e-7, 1.082e-5, 5.098e-5 }, Tol: 1e-3, Boden: 0),
        new("num.rc.euler.t100", Rc + "Euler_method", () => new[] { 2.0, 5, 10 }.Select(h => NumerikKern.EulerAbkuehlung(h, 100)).ToArray(),
            Soll: new[] { 20.042, 20.0145, 20.0005 }, Tol: 3e-5),
        new("num.rc.euler.h10t10", Rc + "Euler_method", () => NumerikKern.EulerAbkuehlung(10, 10), Soll: 44.0, Tol: 1e-12),

        // ---------- ODEs mit Schrittweitensteuerung ----------
        new("num.oct.vdp.ode45", "https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/ode/ode45.m",
            () => Letzte(Ode45(NumerikKern.Vdp1, [0, 2], [2, 0]).Y), Soll: new[] { 0.32331666704577, -1.83297456798624 }, Tol: 1e-2, TolMatlab: 5e-3),
        new("num.oct.vdp.ode45.genau", "https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/ode/ode45.m",
            () => Letzte(Ode45(NumerikKern.Vdp1, [0, 2], [2, 0], 1e-10, 1e-12).Y), Soll: new[] { 0.32331666704577, -1.83297456798624 }, Tol: 1e-7),
        // Octave-Referenz rückwärts nur auf ~5e-5 genau (DOP853, rtol 1e-13: −1.2053389, 0.9514818)
        new("num.oct.vdp.ode45.rueckwaerts", "https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/ode/ode45.m",
            () => Letzte(Ode45(NumerikKern.Vdp1, [0, -2], [2, 0], 1e-10, 1e-12).Y), Soll: new[] { -1.205364552835178, 0.951542399860817 }, Tol: 1e-3),
        new("num.oct.vdp.ode15s", "https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/ode/ode15s.m",
            () => Letzte(Ode15s(NumerikKern.Vdp1, [0, 2], [2, 0]).Y), Soll: new[] { 0.32331666704577, -1.83297456798624 }, Tol: 1e-2, TolMatlab: 5e-3),
        new("num.oct.robertson.y13", "https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/ode/ode15s.m",
            () => { var y = Letzte(Ode15s(NumerikKern.Rober, [0, 100], [1, 0, 0], 1e-6, 1e-10).Y); return new[] { y[0], y[2] }; },
            Soll: new[] { 0.617234887614937, 0.382758958793666 }, Tol: 1e-3, TolMatlab: 5e-3),
        new("num.oct.robertson.y2", "https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/ode/ode15s.m",
            () => Letzte(Ode15s(NumerikKern.Rober, [0, 100], [1, 0, 0], 1e-6, 1e-10).Y)[1], Soll: 0.000006153591397, Tol: 1e-3, Boden: 0, TolMatlab: 5e-3),
        new("num.bari.robertson.ode15s", "https://archimede.uniba.it/~testset/report/rober.pdf",
            () => Letzte(Ode15s(NumerikKern.Rober, [0, 1e11], [1, 0, 0], 1e-8, 1e-20).Y),
            Soll: new[] { 0.2083340149701255e-7, 0.8333360770334713e-13, 0.9999999791665050 }, Tol: 1e-2, Boden: 0, TolMatlab: 5e-3),
        new("num.bari.robertson.ode23s", "https://archimede.uniba.it/~testset/report/rober.pdf",
            () => Letzte(Ode23s(NumerikKern.Rober, [0, 1e11], [1, 0, 0], 1e-8, 1e-20).Y),
            Soll: new[] { 0.2083340149701255e-7, 0.8333360770334713e-13, 0.9999999791665050 }, Tol: 1e-2, Boden: 0, TolMatlab: 5e-3),
        // y' = -1e9 y: Lösung bei t = 0.5 ist 0 (exp(-5e8))
        new("num.mw.ode15s.lambda1e9", "https://mathworks.com/help/matlab/ref/ode15s.html",
            () => Ode15s((t, y) => -1e9 * y, [0, 0.5], 1.0).Y[^1], Soll: 0.0, Von: Herkunft.Nachgerechnet, Tol: 1e-6),
        new("num.mw.ode23s.lambda1e9", "https://mathworks.com/help/matlab/ref/ode15s.html",
            () => Ode23s((t, y) => -1e9 * y, [0, 0.5], 1.0).Y[^1], Soll: 0.0, Von: Herkunft.Nachgerechnet, Tol: 1e-6),
        // Flammenmodell δ = 1e-4, RelTol 1e-4: y(2/δ) = 1
        new("num.ncm.flamme.ode45", "https://blogs.mathworks.com/cleve/2014/06/09/ordinary-differential-equations-stiffness/",
            () => Ode45((t, y) => y * y - y * y * y, [0, 2e4], 1e-4, 1e-4).Y[^1], Soll: 1.0, Von: Herkunft.Nachgerechnet, Tol: 1e-3, TolMatlab: 5e-3),
        new("num.ncm.flamme.ode23s", "https://blogs.mathworks.com/cleve/2014/06/09/ordinary-differential-equations-stiffness/",
            () => Ode23s((t, y) => y * y - y * y * y, [0, 2e4], 1e-4, 1e-4).Y[^1], Soll: 1.0, Von: Herkunft.Nachgerechnet, Tol: 1e-3),
        new("num.ncm.flamme.ode15s", "https://blogs.mathworks.com/cleve/2014/06/09/ordinary-differential-equations-stiffness/",
            () => Ode15s((t, y) => y * y - y * y * y, [0, 2e4], 1e-4, 1e-4).Y[^1], Soll: 1.0, Von: Herkunft.Nachgerechnet, Tol: 1e-3),
        // Schrittzahlen hängen am Regler: nur berichten
        new("num.ncm.flamme.ode45.schritte", "https://blogs.mathworks.com/cleve/2014/06/09/ordinary-differential-equations-stiffness/",
            () => (double)(Ode45((t, y) => y * y - y * y * y, [0, 2e4], 1e-4, 1e-4, 1e-6, 1).T.Length - 1), Soll: 3040.0, Tol: 0.05, Info: true),
        new("num.ncm.flamme.ode23s.schritte", "https://blogs.mathworks.com/cleve/2014/06/09/ordinary-differential-equations-stiffness/",
            () => (double)(Ode23s((t, y) => y * y - y * y * y, [0, 2e4], 1e-4, 1e-4, 1e-6, 1).T.Length - 1), Soll: 99.0, Tol: 0.2, Info: true),
        // ABWEICHUNG: Ode15s braucht 187 Schritte statt 140 (MATLAB, Blog); Endwert stimmt
        new("num.ncm.flamme.ode15s.schritte", "https://blogs.mathworks.com/cleve/2014/06/09/ordinary-differential-equations-stiffness/",
            () => (double)(Ode15s((t, y) => y * y - y * y * y, [0, 2e4], 1e-4, 1e-4, 1e-6, 1).T.Length - 1), Soll: 140.0, Tol: 0.2, Info: true),

        // ---------- Lorenz-Fixpunkt (Moler NCM Kap. 7) ----------
        new("num.ncm.lorenz.eta", NcmOdes, () => Math.Sqrt(8.0 / 3 * 27), Soll: 8.4853, Von: Herkunft.Nachgerechnet, Tol: 1e-5),
        new("num.ncm.lorenz.fixpunkt", NcmOdes, () => { double e = Math.Sqrt(8.0 / 3 * 27); return Norm(NumerikKern.Lorenz(0, [27, e, e])); },
            Soll: 0.0, Von: Herkunft.Nachgerechnet, Tol: 1e-12),
        new("num.ncm.lorenz.eig", NcmOdes, () => { double e = Math.Sqrt(8.0 / 3 * 27); return Eig(Mat(new[] { -8.0 / 3, e, e }, new double[] { 0, -10, 10 }, new[] { -e, 1, -1 })); },
            Soll: new Complex[] { -13.8546, new(0.0940, 10.1945), new(0.0940, -10.1945) }, Von: Herkunft.Nachgerechnet, Art: Art.Menge, Tol: 1e-5),

        // ---------- Randwertprobleme: Schießverfahren statt bvp4c (linear, daher ein Schuss) ----------
        new("num.mw.bvp.sin.anstieg", "https://www.mathworks.com/help/matlab/ref/bvp4c.html", () => NumerikKern.Schiessen1(),
            Soll: 2.0, Von: Herkunft.Nachgerechnet, Tol: 1e-7),
        new("num.mw.bvp.sin1x.mitte", "https://www.mathworks.com/help/matlab/ref/bvp4c.html", () => NumerikKern.Schiessen2(),
            Soll: Math.Sin(2), Von: Herkunft.Nachgerechnet, Tol: 1e-6),
    ];

    private static double[] Letzte(Matrix y) => y.GetRow(y.Rows - 1);

    /// <summary>Von Hand programmierte Lehrverfahren (Gegenstück: lokale Funktionen in bk_numerik.m)</summary>
    private static class NumerikKern
    {
        public static (int k, double a, double b) Bisektion(double a, double b)
        {
            int k = 0;
            while (b - a > Eps())
            {
                double x = (a + b) / 2;
                if (x * x > 2) b = x; else a = x;
                k++;
            }
            return (k, a, b);
        }

        public static double[] Newton(Func<double, double> f, Func<double, double> df, double x, int n)
        {
            var r = new double[n];
            for (int k = 0; k < n; k++) { x -= f(x) / df(x); r[k] = x; }
            return r;
        }

        public static double[] Sekante(Func<double, double> f, double a, double b, int n)
        {
            var r = new double[n];
            for (int k = 0; k < n; k++)
            {
                double c = b - f(b) * (b - a) / (f(b) - f(a));
                a = b; b = c; r[k] = c;
            }
            return r;
        }

        // F(x) = (x1² + x2² − 1, x1), Start (1, 1); Spalten = Iterierte
        public static Matrix Newton2d(int n)
        {
            var x = Col(1, 1); var X = new Matrix(2, n);
            for (int k = 0; k < n; k++)
            {
                var F = Col(x[0] * x[0] + x[1] * x[1] - 1, x[0]);
                var J = Mat(new[] { 2 * x[0], 2 * x[1] }, new double[] { 1, 0 });
                x = x - J.Solve(F);
                X[0, k] = x[0]; X[1, k] = x[1];
            }
            return X;
        }

        public static double[] PageRank()
        {
            int[] i = [2, 6, 3, 4, 4, 5, 6, 1, 1], j = [1, 1, 2, 2, 3, 3, 3, 4, 6];
            int n = 6; double p = 0.85;
            var G = new Matrix(n, n);
            for (int k = 0; k < i.Length; k++) G[i[k] - 1, j[k] - 1] = 1;
            var D = new Matrix(n, n);
            for (int c = 0; c < n; c++) { double s = G.GetColumn(c).Sum(); D[c, c] = s == 0 ? 0 : 1 / s; }
            double[] x = (Matrix.Eye(n) - p * G * D).Solve(Matrix.Ones(n, 1));
            return x.Select(v => v / x.Sum()).ToArray();
        }

        // US-Zensus 1950–2000 (Mio.), s = (t − 1950)/50, X = [s² s 1]
        public static Matrix ZensusY => Col(150.697, 179.323, 203.212, 226.505, 249.633, 281.422);
        public static Matrix ZensusX() => Mat(Enumerable.Range(0, 6).Select(k => { double s = k / 5.0; return new[] { s * s, s, 1 }; }).ToArray());

        public static Matrix Vander(double[] x)
        {
            int n = x.Length; var V = new Matrix(n, n);
            for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) V[i, j] = Math.Pow(x[i], n - 1 - j);
            return V;
        }

        public static (Matrix Q, Matrix R) QrPositiv(Matrix a)
        {
            var (Q, R) = Qr(a);
            var d = Diag(Enumerable.Range(0, R.Rows).Select(k => R[k, k] < 0 ? -1.0 : 1.0).ToArray());
            return (Q * d, d * R);
        }

        public static Matrix Gauss6A => M("1.00 0.00 0.00 0.00 0.00 0.00; 1.00 0.63 0.39 0.25 0.16 0.10; 1.00 1.26 1.58 1.98 2.49 3.13; " +
            "1.00 1.88 3.55 6.70 12.62 23.80; 1.00 2.51 6.32 15.88 39.90 100.28; 1.00 3.14 9.87 31.01 97.41 306.02");

        public static double[] Cramer(Matrix A, double[] b)
        {
            double d = Det(A); var x = new double[b.Length];
            for (int k = 0; k < b.Length; k++)
            {
                var Ak = A.Clone();
                for (int i = 0; i < b.Length; i++) Ak[i, k] = b[i];
                x[k] = Det(Ak) / d;
            }
            return x;
        }

        // Spalten = x1 … xn, Start x0 = 0
        public static Matrix Jacobi(Matrix A, double[] b, int n)
        {
            int m = b.Length; var x = new double[m]; var X = new Matrix(m, n);
            for (int k = 0; k < n; k++)
            {
                var neu = new double[m];
                for (int i = 0; i < m; i++)
                {
                    double s = b[i];
                    for (int j = 0; j < m; j++) if (j != i) s -= A[i, j] * x[j];
                    neu[i] = s / A[i, i];
                }
                x = neu;
                for (int i = 0; i < m; i++) X[i, k] = x[i];
            }
            return X;
        }

        public static Matrix Tridiag(int n, double u, double d, double o)
        {
            var T = new Matrix(n, n);
            for (int i = 0; i < n; i++) { T[i, i] = d; if (i > 0) T[i, i - 1] = u; if (i < n - 1) T[i, i + 1] = o; }
            return T;
        }

        public static double[] PchipSteigungen(double[] x, double[] y)
        {
            int n = x.Length; var d = new double[n];
            for (int k = 0; k < n - 1; k++)
            {
                double h = x[k + 1] - x[k];
                var s = new[] { 0, h / 3, 2 * h / 3, h };
                var p = Polyfit(s, Interp1(x, y, s.Select(v => x[k] + v).ToArray(), "pchip"), 3);
                d[k] = p[2];
                if (k == n - 2) d[n - 1] = 3 * p[0] * h * h + 2 * p[1] * h + p[2];
            }
            return d;
        }

        // links, Mitte, rechts, Trapez, Simpson mit n Teilintervallen
        public static double[] Rosetta(Func<double, double> f, double a, double b, int n)
        {
            double h = (b - a) / n, l = 0, m = 0, r = 0, inner = 0;
            for (int i = 0; i < n; i++) { l += f(a + i * h); m += f(a + (i + 0.5) * h); r += f(a + (i + 1) * h); }
            for (int i = 1; i < n; i++) inner += f(a + i * h);
            double trap = h * ((f(a) + f(b)) / 2 + inner);
            double simp = h / 6 * (f(a) + f(b) + 4 * m + 2 * inner);
            return [h * l, h * m, h * r, trap, simp];
        }

        // Knoten = Nullstellen von P5, Gewichte 2/((1 − x²) P5'(x)²)
        public static (double[] x, double[] w) GaussLegendre5()
        {
            double[] p5 = [63.0 / 8, 0, -70.0 / 8, 0, 15.0 / 8, 0], dp5 = [315.0 / 8, 0, -210.0 / 8, 0, 15.0 / 8];
            var x = Roots(p5).Select(z => z.Real).OrderBy(v => v).ToArray();
            var w = x.Select(v => 2 / ((1 - v * v) * Math.Pow(Polyval(dp5, v), 2))).ToArray();
            return (x, w);
        }

        public static double AdaptSimpson(Func<double, double> f, double a, double b, double eps)
        {
            double fa = f(a), fb = f(b), m = (a + b) / 2, fm = f(m);
            double whole = Math.Abs(b - a) / 6 * (fa + 4 * fm + fb);
            return Rek(a, fa, b, fb, m, fm, whole, eps);

            double Rek(double a, double fa, double b, double fb, double m, double fm, double whole, double eps)
            {
                double lm = (a + m) / 2, flm = f(lm), rm = (m + b) / 2, frm = f(rm);
                double left = Math.Abs(m - a) / 6 * (fa + 4 * flm + fm), right = Math.Abs(b - m) / 6 * (fm + 4 * frm + fb);
                double delta = left + right - whole;
                if (Math.Abs(delta) <= 15 * eps) return left + right + delta / 15;
                return Rek(a, fa, m, fm, lm, flm, left, eps / 2) + Rek(m, fm, b, fb, rm, frm, right, eps / 2);
            }
        }

        public static double Humps(double x) => 1 / ((x - 0.3) * (x - 0.3) + 0.01) + 1 / ((x - 0.9) * (x - 0.9) + 0.04) - 6;

        // quadtx nach Moler: adaptive Simpson mit Richardson-Korrektur, tol bleibt in der Rekursion gleich
        public static (double Q, int n) Quadtx(Func<double, double> F, double a, double b, double tol)
        {
            double c = (a + b) / 2;
            var (Q, k) = Schritt(a, b, F(a), F(c), F(b));
            return (Q, k + 3);

            (double, int) Schritt(double a, double b, double fa, double fc, double fb)
            {
                double h = b - a, c = (a + b) / 2;
                double fd = F((a + c) / 2), fe = F((c + b) / 2);
                double Q1 = h / 6 * (fa + 4 * fc + fb), Q2 = h / 12 * (fa + 4 * fd + 2 * fc + 4 * fe + fb);
                if (Math.Abs(Q2 - Q1) <= tol) return (Q2 + (Q2 - Q1) / 15, 2);
                var (Qa, ka) = Schritt(a, c, fa, fd, fc);
                var (Qb, kb) = Schritt(c, b, fc, fe, fb);
                return (Qa + Qb, ka + kb + 2);
            }
        }

        public static double[] DividierteDifferenzen(double[] x, double[] y)
        {
            int n = x.Length; var c = (double[])y.Clone();
            for (int j = 1; j < n; j++)
                for (int i = n - 1; i >= j; i--) c[i] = (c[i] - c[i - 1]) / (x[i] - x[i - j]);
            return c;
        }

        // Polynomdivision n / d: [Quotient, letzter Rest-Koeffizient]
        public static double[] PolyDiv(double[] n, double[] d)
        {
            var r = (double[])n.Clone(); int m = n.Length - d.Length + 1; var q = new double[m];
            for (int k = 0; k < m; k++)
            {
                q[k] = r[k] / d[0];
                for (int j = 0; j < d.Length; j++) r[k + j] -= q[k] * d[j];
            }
            return [.. q, r[^1]];
        }

        // y' = t √y, y(0) = 1, h = 0.1 bis t = 10; y[k] gehört zu t = k h
        public static double[] Rk4()
        {
            double h = 0.1; var y = new double[101]; y[0] = 1;
            static double f(double t, double y) => t * Math.Sqrt(y);
            for (int k = 0; k < 100; k++)
            {
                double t = k * h, v = y[k];
                double k1 = h * f(t, v), k2 = h * f(t + h / 2, v + k1 / 2), k3 = h * f(t + h / 2, v + k2 / 2), k4 = h * f(t + h, v + k3);
                y[k + 1] = v + (k1 + 2 * k2 + 2 * k3 + k4) / 6;
            }
            return y;
        }

        // dT/dt = −0.07 (T − 20), T(0) = 100, Euler mit Schritt h bis tEnde
        public static double EulerAbkuehlung(double h, double tEnde)
        {
            double T = 100; int n = (int)Math.Round(tEnde / h);
            for (int k = 0; k < n; k++) T += h * (-0.07 * (T - 20));
            return T;
        }

        public static double[] Vdp1(double t, double[] y) => [y[1], (1 - y[0] * y[0]) * y[1] - y[0]];
        public static double[] Rober(double t, double[] y) =>
            [-0.04 * y[0] + 1e4 * y[1] * y[2], 0.04 * y[0] - 1e4 * y[1] * y[2] - 3e7 * y[1] * y[1], 3e7 * y[1] * y[1]];

        // Moler: y' = A(y) y mit A = [−β 0 y2; 0 −σ σ; −y2 ρ −1]
        public static double[] Lorenz(double t, double[] y)
        {
            double s = 10, r = 28, b = 8.0 / 3;
            return [-b * y[0] + y[1] * y[2], -s * y[1] + s * y[2], -y[1] * y[0] + r * y[1] - y[2]];
        }

        // y'' + y = 0, y(0) = 0, y(π/2) = 2: Schuss mit y'(0) = 1, dann skalieren → y'(0)
        public static double Schiessen1()
        {
            var y = Ode45((t, v) => [v[1], -v[0]], [0, Math.PI / 2], [0, 1], 1e-10, 1e-12).Y;
            return 2 / y[y.Rows - 1, 0];
        }

        // y'' + (2/x) y' + y/x⁴ = 0 auf [1/(3π), 1], y(a) = 0, y(1) = sin 1: Schuss mit y'(a) = 1, skaliert; Wert bei x = 1/2
        public static double Schiessen2()
        {
            double a = 1 / (3 * Math.PI);
            Func<double, double[], double[]> f = (x, v) => [v[1], -2 / x * v[1] - v[0] / (x * x * x * x)];
            var (T, Y) = Ode45(f, [a, 0.5, 1], [0, 1], 1e-10, 1e-12);
            double s = Math.Sin(1) / Y[2, 0];
            return s * Y[1, 0];
        }
    }
}
