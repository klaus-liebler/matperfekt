// MatPerfekt Skript-API: Eigenvektoren, Schur-Zerlegung, Kronecker-Produkt, Spaltenfunktionen,
// Sylvester-, Lyapunov- und Riccati-Gleichungen, LQR (wie in MATLAB).
//
//   var (V, D) = EigVectors(A);                 // [V,D] = eig(A), komplex
//   var (U, T) = Schur(A);                      // [U,T] = schur(A), reelle Schur-Form
//   var X = Lyap(A, Q);                         // A·X + X·A' + Q = 0
//   var (K, S, P) = Lqr(A, B, Q, R);            // [K,S,P] = lqr(A,B,Q,R)
//
// Verfahren:
//  - Reelle Schur-Form: Hessenberg-Reduktion und Francis-QR mit Doppelshift nach JAMA (orthes/hqr2,
//    gemeinfrei; dieselbe Grundlage nutzt Math.NET Numerics intern), ohne die Rücksubstitution für Eigenvektoren.
//  - Komplexe Schur-Form: aus der reellen wie MATLAB rsf2csf; Umsortieren mit Givens-Rotationen wie LAPACK ztrexc.
//  - Sylvester/Lyapunov: Bartels–Stewart über die komplexe Schur-Form (Golub/Van Loan, Matrix Computations, 7.6.3).
//  - CARE: Schur-Verfahren nach Laub (1979) mit der Hamilton-Matrix, dann ein Newton-Schritt (Kleinman) zur Nachbesserung.
//  - DARE: Structure-preserving Doubling Algorithm (Chu, Fan, Lin, Linear Algebra Appl. 396, 2005), kommt ohne A⁻¹ aus.
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;
using MathNet.Numerics.LinearAlgebra;

namespace MatPerfekt.Scripting
{
    public static partial class Script
    {
        // ======================= Eigenvektoren =======================

        /// <summary>
        /// Eigenvektoren und Eigenwerte: A·V = V·D (MATLAB: [V,D] = eig(A)). V und D sind komplex (Math.NET Matrix&lt;Complex&gt;),
        /// Spalten von V haben die Länge 1, Reihenfolge wie Eig(A). Reelle Teile: V.Real().
        /// </summary>
        public static (Matrix<Complex> V, Matrix<Complex> D) EigVectors(Matrix a)
        {
            if (!a.IsSquare) throw new ArgumentException($"EigVectors: Matrix muss quadratisch sein ({a.Rows}×{a.Cols})");
            int n = a.Rows;
            var CM = Matrix<Complex>.Build;
            if (n == 0) return (CM.Dense(0, 0), CM.Dense(0, 0));
            if (!a.ToArray().All(double.IsFinite)) throw new ArgumentException("EigVectors: Die Matrix enthält NaN oder unendliche Werte");
            var b = Matrix.Balance(a, out var d);
            var evd = b.ToMathNet().Evd();
            var lam = evd.EigenValues.ToArray();
            var W = evd.EigenVectors;
            var cols = new List<(Complex L, Complex[] V)>();
            for (int j = 0; j < n; j++)
            {
                var v = new Complex[n];
                if (lam[j].Imaginary == 0) for (int i = 0; i < n; i++) v[i] = W[i, j];
                else
                {
                    // Math.NET legt ein komplexes Paar als Real- und Imaginärteil in zwei Nachbarspalten ab
                    int jr = j, ji = j + 1;
                    if (j > 0 && lam[j - 1] == Complex.Conjugate(lam[j]) && (j + 1 >= n || lam[j + 1] != Complex.Conjugate(lam[j]))) { jr = j - 1; ji = j; }
                    var v1 = new Complex[n]; var v2 = new Complex[n];
                    for (int i = 0; i < n; i++) { v1[i] = new Complex(W[i, jr], W[i, ji]); v2[i] = new Complex(W[i, jr], -W[i, ji]); }
                    v = EigResidual(b, lam[j], v1) <= EigResidual(b, lam[j], v2) ? v1 : v2;
                }
                for (int i = 0; i < n; i++) v[i] *= d[i];              // zurück vom balancierten System: A = D·B·D⁻¹
                double nv = Math.Sqrt(v.Sum(z => z.Real * z.Real + z.Imaginary * z.Imaginary));
                if (nv > 0) for (int i = 0; i < n; i++) v[i] /= nv;
                cols.Add((lam[j], v));
            }
            cols = cols.OrderBy(c => c.L.Real).ThenBy(c => c.L.Imaginary).ToList();
            var V = CM.Dense(n, n, (i, j) => cols[j].V[i]);
            var D = CM.Diagonal(n, n, i => cols[i].L);
            return (V, D);
        }

        private static double EigResidual(Matrix b, Complex l, Complex[] v)
        {
            double r = 0;
            for (int i = 0; i < b.Rows; i++)
            {
                Complex s = -l * v[i];
                for (int k = 0; k < b.Cols; k++) s += b[i, k] * v[k];
                r += Complex.Abs(s);
            }
            return r;
        }

        /// <summary>Symmetrische Matrix: reelle, orthonormale Eigenvektoren, Eigenwerte aufsteigend (A = V·D·V').</summary>
        public static (Matrix V, Matrix D) EigSym(Matrix a)
        {
            if (!a.IsSquare) throw new ArgumentException($"EigSym: Matrix muss quadratisch sein ({a.Rows}×{a.Cols})");
            if (a.Rows == 0) return (new Matrix(0, 0), new Matrix(0, 0));
            var s = (a + a.T) / 2;
            var evd = s.ToMathNet().Evd(MathNet.Numerics.LinearAlgebra.Symmetricity.Symmetric);
            var lam = evd.EigenValues.Select(z => z.Real).ToArray();
            var order = Enumerable.Range(0, lam.Length).OrderBy(i => lam[i]).ToArray();
            var V = new Matrix(a.Rows, a.Rows);
            for (int j = 0; j < order.Length; j++) for (int i = 0; i < a.Rows; i++) V[i, j] = evd.EigenVectors[i, order[j]];
            return (V, Matrix.Diag(order.Select(i => lam[i]).ToArray()));
        }

        // ======================= Schur =======================

        /// <summary>Reelle Schur-Zerlegung A = U·T·U' (MATLAB: [U,T] = schur(A)). T ist quasi-obere Dreiecksmatrix mit 1×1- und 2×2-Blöcken.</summary>
        public static (Matrix U, Matrix T) Schur(Matrix a)
        {
            if (!a.IsSquare) throw new ArgumentException($"Schur: Matrix muss quadratisch sein ({a.Rows}×{a.Cols})");
            if (!a.ToArray().All(double.IsFinite)) throw new ArgumentException("Schur: Die Matrix enthält NaN oder unendliche Werte");
            int n = a.Rows;
            var H = new double[n, n];
            for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) H[i, j] = a[i, j];
            var V = new double[n, n];
            Orthes(H, V, n);
            Hqr(H, V, n);
            return (new Matrix(V), new Matrix(H));
        }

        /// <summary>Komplexe Schur-Zerlegung A = U·T·U* mit oberer Dreiecksmatrix T (MATLAB: schur(A, "complex")).</summary>
        public static (Matrix<Complex> U, Matrix<Complex> T) SchurComplex(Matrix a)
        {
            var (U, T) = ComplexSchur(a);
            return (Matrix<Complex>.Build.DenseOfArray(U), Matrix<Complex>.Build.DenseOfArray(T));
        }

        // Hessenberg-Reduktion mit Householder (JAMA orthes)
        private static void Orthes(double[,] H, double[,] V, int n)
        {
            int low = 0, high = n - 1;
            var ort = new double[n];
            for (int m = low + 1; m <= high - 1; m++)
            {
                double scale = 0;
                for (int i = m; i <= high; i++) scale += Math.Abs(H[i, m - 1]);
                if (scale == 0) continue;
                double h = 0;
                for (int i = high; i >= m; i--) { ort[i] = H[i, m - 1] / scale; h += ort[i] * ort[i]; }
                double g = Math.Sqrt(h);
                if (ort[m] > 0) g = -g;
                h -= ort[m] * g;
                ort[m] -= g;
                for (int j = m; j < n; j++)
                {
                    double f = 0;
                    for (int i = high; i >= m; i--) f += ort[i] * H[i, j];
                    f /= h;
                    for (int i = m; i <= high; i++) H[i, j] -= f * ort[i];
                }
                for (int i = 0; i <= high; i++)
                {
                    double f = 0;
                    for (int j = high; j >= m; j--) f += ort[j] * H[i, j];
                    f /= h;
                    for (int j = m; j <= high; j++) H[i, j] -= f * ort[j];
                }
                ort[m] = scale * ort[m];
                H[m, m - 1] = scale * g;
            }
            for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) V[i, j] = i == j ? 1 : 0;
            for (int m = high - 1; m >= low + 1; m--)
            {
                if (H[m, m - 1] == 0) continue;
                for (int i = m + 1; i <= high; i++) ort[i] = H[i, m - 1];
                for (int j = m; j <= high; j++)
                {
                    double g = 0;
                    for (int i = m; i <= high; i++) g += ort[i] * V[i, j];
                    g = g / ort[m] / H[m, m - 1];
                    for (int i = m; i <= high; i++) V[i, j] += g * ort[i];
                }
            }
            for (int i = 2; i < n; i++) for (int j = 0; j < i - 1; j++) H[i, j] = 0;
        }

        // Francis-QR mit Doppelshift (JAMA hqr2 ohne Rücksubstitution): H wird zur reellen Schur-Form, V sammelt die Transformationen
        private static void Hqr(double[,] H, double[,] V, int nn)
        {
            int n = nn - 1, low = 0, high = nn - 1, iter = 0, total = 0;
            double eps = Math.Pow(2, -52), exshift = 0, p = 0, q = 0, r = 0, s = 0, z = 0, w, x, y;
            double norm = 0;
            for (int i = 0; i < nn; i++) for (int j = Math.Max(i - 1, 0); j < nn; j++) norm += Math.Abs(H[i, j]);
            while (n >= low)
            {
                int l = n;
                while (l > low)
                {
                    s = Math.Abs(H[l - 1, l - 1]) + Math.Abs(H[l, l]);
                    if (s == 0) s = norm;
                    if (Math.Abs(H[l, l - 1]) < eps * s) break;
                    l--;
                }
                if (l == n)
                {
                    H[n, n] += exshift;
                    if (n > 0) H[n, n - 1] = 0;
                    n--; iter = 0;
                }
                else if (l == n - 1)
                {
                    w = H[n, n - 1] * H[n - 1, n];
                    p = (H[n - 1, n - 1] - H[n, n]) / 2;
                    q = p * p + w;
                    z = Math.Sqrt(Math.Abs(q));
                    H[n, n] += exshift;
                    H[n - 1, n - 1] += exshift;
                    x = H[n, n];
                    if (q >= 0)
                    {
                        // reelles Paar: 2×2-Block mit einer Rotation auf Dreiecksform bringen
                        z = p >= 0 ? p + z : p - z;
                        x = H[n, n - 1];
                        s = Math.Abs(x) + Math.Abs(z);
                        p = x / s; q = z / s;
                        r = Math.Sqrt(p * p + q * q);
                        p /= r; q /= r;
                        for (int j = n - 1; j < nn; j++) { z = H[n - 1, j]; H[n - 1, j] = q * z + p * H[n, j]; H[n, j] = q * H[n, j] - p * z; }
                        for (int i = 0; i <= n; i++) { z = H[i, n - 1]; H[i, n - 1] = q * z + p * H[i, n]; H[i, n] = q * H[i, n] - p * z; }
                        for (int i = low; i <= high; i++) { z = V[i, n - 1]; V[i, n - 1] = q * z + p * V[i, n]; V[i, n] = q * V[i, n] - p * z; }
                        H[n, n - 1] = 0;
                    }
                    if (n > 1) H[n - 1, n - 2] = 0;
                    n -= 2; iter = 0;
                }
                else
                {
                    if (++total > 100 * nn) throw new InvalidOperationException("Schur: QR-Verfahren konvergiert nicht");
                    x = H[n, n]; y = 0; w = 0;
                    if (l < n) { y = H[n - 1, n - 1]; w = H[n, n - 1] * H[n - 1, n]; }
                    if (iter == 10)
                    {
                        exshift += x;
                        for (int i = low; i <= n; i++) H[i, i] -= x;
                        s = Math.Abs(H[n, n - 1]) + Math.Abs(H[n - 1, n - 2]);
                        x = y = 0.75 * s;
                        w = -0.4375 * s * s;
                    }
                    if (iter == 30)
                    {
                        s = (y - x) / 2;
                        s = s * s + w;
                        if (s > 0)
                        {
                            s = Math.Sqrt(s);
                            if (y < x) s = -s;
                            s = x - w / ((y - x) / 2 + s);
                            for (int i = low; i <= n; i++) H[i, i] -= s;
                            exshift += s;
                            x = y = w = 0.964;
                        }
                    }
                    iter++;
                    int m = n - 2;
                    while (m >= l)
                    {
                        z = H[m, m];
                        r = x - z; s = y - z;
                        p = (r * s - w) / H[m + 1, m] + H[m, m + 1];
                        q = H[m + 1, m + 1] - z - r - s;
                        r = H[m + 2, m + 1];
                        s = Math.Abs(p) + Math.Abs(q) + Math.Abs(r);
                        p /= s; q /= s; r /= s;
                        if (m == l) break;
                        if (Math.Abs(H[m, m - 1]) * (Math.Abs(q) + Math.Abs(r)) <
                            eps * (Math.Abs(p) * (Math.Abs(H[m - 1, m - 1]) + Math.Abs(z) + Math.Abs(H[m + 1, m + 1])))) break;
                        m--;
                    }
                    for (int i = m + 2; i <= n; i++) { H[i, i - 2] = 0; if (i > m + 2) H[i, i - 3] = 0; }
                    for (int k = m; k <= n - 1; k++)
                    {
                        bool notlast = k != n - 1;
                        if (k != m)
                        {
                            p = H[k, k - 1]; q = H[k + 1, k - 1]; r = notlast ? H[k + 2, k - 1] : 0;
                            x = Math.Abs(p) + Math.Abs(q) + Math.Abs(r);
                            if (x == 0) continue;
                            p /= x; q /= x; r /= x;
                        }
                        s = Math.Sqrt(p * p + q * q + r * r);
                        if (p < 0) s = -s;
                        if (s == 0) continue;
                        if (k != m) H[k, k - 1] = -s * x;
                        else if (l != m) H[k, k - 1] = -H[k, k - 1];
                        p += s;
                        x = p / s; y = q / s; z = r / s;
                        q /= p; r /= p;
                        for (int j = k; j < nn; j++)
                        {
                            p = H[k, j] + q * H[k + 1, j];
                            if (notlast) { p += r * H[k + 2, j]; H[k + 2, j] -= p * z; }
                            H[k, j] -= p * x; H[k + 1, j] -= p * y;
                        }
                        for (int i = 0; i <= Math.Min(n, k + 3); i++)
                        {
                            p = x * H[i, k] + y * H[i, k + 1];
                            if (notlast) { p += z * H[i, k + 2]; H[i, k + 2] -= p * r; }
                            H[i, k] -= p; H[i, k + 1] -= p * q;
                        }
                        for (int i = low; i <= high; i++)
                        {
                            p = x * V[i, k] + y * V[i, k + 1];
                            if (notlast) { p += z * V[i, k + 2]; V[i, k + 2] -= p * r; }
                            V[i, k] -= p; V[i, k + 1] -= p * q;
                        }
                    }
                }
            }
            for (int i = 2; i < nn; i++) for (int j = 0; j < i - 1; j++) H[i, j] = 0;
        }

        /// <summary>Komplexe Schur-Form aus der reellen (wie MATLAB rsf2csf).</summary>
        private static (Complex[,] U, Complex[,] T) ComplexSchur(Matrix a)
        {
            var (Ur, Tr) = Schur(a);
            int n = a.Rows;
            var U = new Complex[n, n]; var T = new Complex[n, n];
            for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) { U[i, j] = Ur[i, j]; T[i, j] = Tr[i, j]; }
            for (int m = n - 1; m >= 1; m--)
            {
                if (T[m, m - 1] == Complex.Zero) continue;
                // Eigenwert des 2×2-Blocks
                Complex a11 = T[m - 1, m - 1], a12 = T[m - 1, m], a21 = T[m, m - 1], a22 = T[m, m];
                Complex tr = a11 + a22, det = a11 * a22 - a12 * a21;
                Complex disc = Complex.Sqrt(tr * tr / 4 - det);
                Complex mu = tr / 2 + disc - a22;
                double rr = Math.Sqrt(Complex.Abs(mu) * Complex.Abs(mu) + Complex.Abs(a21) * Complex.Abs(a21));
                Complex c = mu / rr, s = a21 / rr;
                // G = [c' s; -s c]
                Complex g11 = Complex.Conjugate(c), g12 = s, g21 = -s, g22 = c;
                for (int j = m - 1; j < n; j++)
                {
                    Complex t1 = T[m - 1, j], t2 = T[m, j];
                    T[m - 1, j] = g11 * t1 + g12 * t2; T[m, j] = g21 * t1 + g22 * t2;
                }
                for (int i = 0; i <= m; i++)
                {
                    Complex t1 = T[i, m - 1], t2 = T[i, m];
                    T[i, m - 1] = t1 * Complex.Conjugate(g11) + t2 * Complex.Conjugate(g12);
                    T[i, m] = t1 * Complex.Conjugate(g21) + t2 * Complex.Conjugate(g22);
                }
                for (int i = 0; i < n; i++)
                {
                    Complex t1 = U[i, m - 1], t2 = U[i, m];
                    U[i, m - 1] = t1 * Complex.Conjugate(g11) + t2 * Complex.Conjugate(g12);
                    U[i, m] = t1 * Complex.Conjugate(g21) + t2 * Complex.Conjugate(g22);
                }
                T[m, m - 1] = 0;
            }
            return (U, T);
        }

        /// <summary>Sortiert die komplexe Schur-Form so, dass die Eigenwerte mit select(λ) = true vorne stehen (LAPACK ztrexc). Liefert deren Anzahl.</summary>
        private static int ReorderSchur(Complex[,] U, Complex[,] T, Func<Complex, bool> select)
        {
            int n = T.GetLength(0), front = 0;
            for (int k = 0; k < n; k++)
            {
                if (!select(T[k, k])) continue;
                for (int j = k - 1; j >= front; j--) SwapSchur(U, T, j);
                front++;
            }
            return front;
        }

        // Tauscht die Diagonalelemente k und k+1 einer oberen Dreiecksmatrix (unitäre Ähnlichkeitstransformation)
        private static void SwapSchur(Complex[,] U, Complex[,] T, int k)
        {
            int n = T.GetLength(0);
            Complex t11 = T[k, k], t22 = T[k + 1, k + 1];
            Complex f = T[k, k + 1], g = t22 - t11;
            double cs; Complex sn;
            if (g == Complex.Zero) { cs = 1; sn = 0; }
            else if (f == Complex.Zero) { cs = 0; sn = Complex.Conjugate(g) / Complex.Abs(g); }
            else
            {
                double af = Complex.Abs(f), nrm = Math.Sqrt(af * af + Complex.Abs(g) * Complex.Abs(g));
                cs = af / nrm; sn = f / af * Complex.Conjugate(g) / nrm;
            }
            // Zeilen k, k+1 ab Spalte k+2: x' = c·x + s·y, y' = c·y − conj(s)·x
            for (int j = k + 2; j < n; j++)
            {
                Complex x = T[k, j], y = T[k + 1, j];
                T[k, j] = cs * x + sn * y; T[k + 1, j] = cs * y - Complex.Conjugate(sn) * x;
            }
            // Spalten k, k+1 bis Zeile k−1 mit conj(s)
            Complex sc = Complex.Conjugate(sn);
            for (int i = 0; i < k; i++)
            {
                Complex x = T[i, k], y = T[i, k + 1];
                T[i, k] = cs * x + sc * y; T[i, k + 1] = cs * y - Complex.Conjugate(sc) * x;
            }
            T[k, k] = t22; T[k + 1, k + 1] = t11;
            for (int i = 0; i < n; i++)
            {
                Complex x = U[i, k], y = U[i, k + 1];
                U[i, k] = cs * x + sc * y; U[i, k + 1] = cs * y - Complex.Conjugate(sc) * x;
            }
        }

        // ======================= Sylvester und Lyapunov =======================

        /// <summary>Sylvester-Gleichung A·X + X·B + C = 0 (MATLAB: lyap(A, B, C)).</summary>
        public static Matrix Lyap(Matrix a, Matrix b, Matrix c) => Sylvester(a, b, c, discrete: false);

        /// <summary>Lyapunov-Gleichung A·X + X·A' + Q = 0 (MATLAB: lyap(A, Q)).</summary>
        public static Matrix Lyap(Matrix a, Matrix q)
        {
            var x = Sylvester(a, a.T, q, discrete: false);
            return IsSymmetric(q) ? (x + x.T) / 2 : x;
        }

        /// <summary>Diskrete Sylvester-Gleichung A·X·B − X + C = 0 (MATLAB: dlyap(A, B, C)).</summary>
        public static Matrix Dlyap(Matrix a, Matrix b, Matrix c) => Sylvester(a, b, c, discrete: true);

        /// <summary>Diskrete Lyapunov-Gleichung A·X·A' − X + Q = 0 (MATLAB: dlyap(A, Q)).</summary>
        public static Matrix Dlyap(Matrix a, Matrix q)
        {
            var x = Sylvester(a, a.T, q, discrete: true);
            return IsSymmetric(q) ? (x + x.T) / 2 : x;
        }

        private static bool IsSymmetric(Matrix m)
        {
            if (!m.IsSquare) return false;
            double tol = 1e-12 * Math.Max(1e-300, m.NormInf());
            for (int i = 0; i < m.Rows; i++) for (int j = 0; j < i; j++) if (Math.Abs(m[i, j] - m[j, i]) > tol) return false;
            return true;
        }

        /// <summary>
        /// Bartels–Stewart über die komplexe Schur-Form: A = U·T·U*, B = W·S·W*, Y = U*·X·W.
        /// Stetig: T·Y + Y·S = −C̃, diskret: T·Y·S − Y = −C̃; spaltenweise mit Dreieckssystemen.
        /// </summary>
        private static Matrix Sylvester(Matrix a, Matrix b, Matrix c, bool discrete)
        {
            string name = discrete ? "Dlyap" : "Lyap";
            if (!a.IsSquare || !b.IsSquare) throw new ArgumentException($"{name}: A und B müssen quadratisch sein");
            if (c.Rows != a.Rows || c.Cols != b.Rows) throw new ArgumentException($"{name}: C muss {a.Rows}×{b.Rows} sein, ist aber {c.Rows}×{c.Cols}");
            int m = a.Rows, n = b.Rows;
            if (m == 0 || n == 0) return new Matrix(m, n);
            var (U, T) = ComplexSchur(a);
            var (W, S) = ComplexSchur(b);
            // C̃ = U*·C·W
            var Ct = new Complex[m, n];
            for (int i = 0; i < m; i++)
                for (int j = 0; j < n; j++)
                {
                    Complex s = 0;
                    for (int k = 0; k < m; k++) for (int l = 0; l < n; l++) { if (c[k, l] != 0) s += Complex.Conjugate(U[k, i]) * c[k, l] * W[l, j]; }
                    Ct[i, j] = s;
                }
            var Y = new Complex[m, n];
            double scale = Math.Max(1e-300, Math.Max(NormC(T), NormC(S)));
            for (int j = 0; j < n; j++)
            {
                var rhs = new Complex[m];
                for (int i = 0; i < m; i++) rhs[i] = -Ct[i, j];
                if (!discrete)
                {
                    // (T + S_jj·I)·y_j = −c̃_j − Σ_{k<j} S_kj·y_k
                    for (int k = 0; k < j; k++) if (S[k, j] != Complex.Zero) for (int i = 0; i < m; i++) rhs[i] -= S[k, j] * Y[i, k];
                    var y = SolveUpper(T, S[j, j], Complex.One, rhs, scale, name);
                    for (int i = 0; i < m; i++) Y[i, j] = y[i];
                }
                else
                {
                    // (S_jj·T − I)·y_j = −c̃_j − T·Σ_{k<j} S_kj·y_k
                    var acc = new Complex[m];
                    for (int k = 0; k < j; k++) if (S[k, j] != Complex.Zero) for (int i = 0; i < m; i++) acc[i] += S[k, j] * Y[i, k];
                    for (int i = 0; i < m; i++) { Complex s = 0; for (int k = i; k < m; k++) s += T[i, k] * acc[k]; rhs[i] -= s; }
                    var y = SolveUpperScaled(T, S[j, j], rhs, name);
                    for (int i = 0; i < m; i++) Y[i, j] = y[i];
                }
            }
            // X = U·Y·W*
            var X = new Matrix(m, n);
            double imag = 0, real = 0;
            for (int i = 0; i < m; i++)
                for (int j = 0; j < n; j++)
                {
                    Complex s = 0;
                    for (int k = 0; k < m; k++)
                    {
                        Complex t = 0;
                        for (int l = 0; l < n; l++) t += Y[k, l] * Complex.Conjugate(W[j, l]);
                        s += U[i, k] * t;
                    }
                    X[i, j] = s.Real; imag = Math.Max(imag, Math.Abs(s.Imaginary)); real = Math.Max(real, Math.Abs(s.Real));
                }
            return X;
        }

        private static double NormC(Complex[,] t)
        {
            double best = 0;
            for (int i = 0; i < t.GetLength(0); i++) { double s = 0; for (int j = 0; j < t.GetLength(1); j++) s += Complex.Abs(t[i, j]); best = Math.Max(best, s); }
            return best;
        }

        // (T + σ·I)·y = r mit oberer Dreiecksmatrix T
        private static Complex[] SolveUpper(Complex[,] T, Complex sigma, Complex one, Complex[] r, double scale, string name)
        {
            int m = r.Length; var y = new Complex[m];
            for (int i = m - 1; i >= 0; i--)
            {
                Complex s = r[i];
                for (int k = i + 1; k < m; k++) s -= T[i, k] * y[k];
                Complex d = T[i, i] + sigma;
                if (Complex.Abs(d) <= 1e-14 * scale) throw new InvalidOperationException($"{name}: Keine eindeutige Lösung (Eigenwerte λ_i(A) + λ_j(B) = 0)");
                y[i] = s / d;
            }
            return y;
        }

        // (σ·T − I)·y = r mit oberer Dreiecksmatrix T
        private static Complex[] SolveUpperScaled(Complex[,] T, Complex sigma, Complex[] r, string name)
        {
            int m = r.Length; var y = new Complex[m];
            for (int i = m - 1; i >= 0; i--)
            {
                Complex s = r[i];
                for (int k = i + 1; k < m; k++) s -= sigma * T[i, k] * y[k];
                Complex d = sigma * T[i, i] - 1;
                if (Complex.Abs(d) <= 1e-14) throw new InvalidOperationException($"{name}: Keine eindeutige Lösung (Eigenwerte λ_i(A)·λ_j(B) = 1)");
                y[i] = s / d;
            }
            return y;
        }

        // ======================= Riccati-Gleichungen und LQR =======================

        /// <summary>
        /// Stetige algebraische Riccati-Gleichung A'X + XA − (XB + S)R⁻¹(B'X + S') + Q = 0 (MATLAB: [X,K,L] = icare(A,B,Q,R,S)).
        /// K = R⁻¹(B'X + S') ist die Rückführung, L die Eigenwerte von A − B·K. R und S dürfen fehlen (R = I, S = 0).
        /// </summary>
        public static (Matrix X, Matrix K, Complex[] L) Care(Matrix a, Matrix b, Matrix q, Matrix r = null, Matrix s = null)
        {
            CheckAre("Care", a, b, q, ref r, ref s);
            int n = a.Rows;
            if (n == 0) return (new Matrix(0, 0), new Matrix(b.Cols, 0), Array.Empty<Complex>());
            // Querterm eliminieren: A₀ = A − B·R⁻¹·S', Q₀ = Q − S·R⁻¹·S'
            var RiSt = r.Solve(s.T); var RiBt = r.Solve(b.T);
            var A0 = a - b * RiSt;
            var Q0 = Sym(q - s * RiSt);
            var G = Sym(b * RiBt);
            // Hamilton-Matrix H = [A₀ −G; −Q₀ −A₀'], stabiler invarianter Unterraum [U₁₁; U₂₁], X = U₂₁·U₁₁⁻¹
            var H = Matrix.Block(new Matrix[,] { { A0, -G }, { -Q0, -A0.T } });
            var X = StableSubspaceSolution(H, n, "Care", l => l.Real < 0);
            // Ein Newton-Schritt (Kleinman) verbessert die Genauigkeit: (A₀ − G·X)'·X⁺ + X⁺·(A₀ − G·X) + Q₀ + X·G·X = 0
            var Ac = A0 - G * X;
            try
            {
                var Xn = Lyap(Ac.T, Sym(Q0 + X * G * X));
                if (CareResidual(A0, G, Q0, Xn) < CareResidual(A0, G, Q0, X)) X = Xn;
            }
            catch (InvalidOperationException) { }
            var K = r.Solve(b.T * X + s.T);
            return (X, K, (a - b * K).Eig());
        }

        private static double CareResidual(Matrix a, Matrix g, Matrix q, Matrix x) => (a.T * x + x * a - x * g * x + q).Norm();

        /// <summary>
        /// Diskrete algebraische Riccati-Gleichung A'XA − X − (A'XB + S)(B'XB + R)⁻¹(B'XA + S') + Q = 0 (MATLAB: [X,K,L] = idare(A,B,Q,R,S)).
        /// K = (B'XB + R)⁻¹(B'XA + S'), L die Eigenwerte von A − B·K.
        /// </summary>
        public static (Matrix X, Matrix K, Complex[] L) Dare(Matrix a, Matrix b, Matrix q, Matrix r = null, Matrix s = null)
        {
            CheckAre("Dare", a, b, q, ref r, ref s);
            int n = a.Rows;
            if (n == 0) return (new Matrix(0, 0), new Matrix(b.Cols, 0), Array.Empty<Complex>());
            var RiSt = r.Solve(s.T);
            Matrix Ak = a - b * RiSt, Hk = Sym(q - s * RiSt), Gk = Sym(b * r.Solve(b.T));
            var I = Matrix.Eye(n);
            bool converged = false;
            for (int it = 0; it < 100; it++)
            {
                var W = I + Gk * Hk;
                if (W.Rcond() < 1e-15) throw new InvalidOperationException("Dare: Keine stabilisierende Lösung (I + G·H singulär)");
                var WiA = Quiet(() => W.Solve(Ak));
                var WiG = Quiet(() => W.Solve(Gk));
                var Hn = Sym(Hk + Ak.T * Hk * WiA);
                var Gn = Sym(Gk + Ak * WiG * Ak.T);
                var An = Ak * WiA;
                double change = (Hn - Hk).Norm();
                Ak = An; Gk = Gn; Hk = Hn;
                if (!Hk.ToArray().All(double.IsFinite)) break;
                if (change <= 1e-15 * Math.Max(1, Hk.Norm()) || An.Norm() <= 1e-300) { converged = true; break; }
            }
            if (!converged) throw new InvalidOperationException("Dare: Keine stabilisierende Lösung gefunden (Verdopplungsverfahren konvergiert nicht)");
            var X = Hk;
            var K = (b.T * X * b + r).Solve(b.T * X * a + s.T);
            var L = (a - b * K).Eig();
            if (L.Any(z => Complex.Abs(z) >= 1)) throw new InvalidOperationException("Dare: Keine stabilisierende Lösung (Eigenwerte von A − B·K nicht im Einheitskreis)");
            return (X, K, L);
        }

        /// <summary>Linear-quadratischer Regler (MATLAB: [K,S,P] = lqr(A,B,Q,R,N)): u = −K·x minimiert ∫ x'Qx + u'Ru + 2x'Nu dt.</summary>
        public static (Matrix K, Matrix S, Complex[] P) Lqr(Matrix a, Matrix b, Matrix q, Matrix r, Matrix n = null)
        {
            var (X, K, L) = Care(a, b, q, r, n);
            return (K, X, L);
        }

        /// <summary>LQR für ein Zustandsraummodell: Lqr(sys, Q, R), zeitdiskrete Systeme wie dlqr.</summary>
        public static (Matrix K, Matrix S, Complex[] P) Lqr(Lti sys, Matrix q, Matrix r, Matrix n = null)
        {
            var ss = sys as Ss ?? Ss(sys);
            return ss.Ts > 0 ? Dlqr(ss.A, ss.B, q, r, n) : Lqr(ss.A, ss.B, q, r, n);
        }

        /// <summary>Zeitdiskreter LQR (MATLAB: [K,S,e] = dlqr(A,B,Q,R,N)): u[k] = −K·x[k].</summary>
        public static (Matrix K, Matrix S, Complex[] P) Dlqr(Matrix a, Matrix b, Matrix q, Matrix r, Matrix n = null)
        {
            var (X, K, L) = Dare(a, b, q, r, n);
            return (K, X, L);
        }

        private static void CheckAre(string name, Matrix a, Matrix b, Matrix q, ref Matrix r, ref Matrix s)
        {
            int n = a.Rows, m = b.Cols;
            if (!a.IsSquare) throw new ArgumentException($"{name}: A muss quadratisch sein ({a.Rows}×{a.Cols})");
            if (b.Rows != n) throw new ArgumentException($"{name}: B muss {n} Zeilen haben");
            if (q.Rows != n || q.Cols != n) throw new ArgumentException($"{name}: Q muss {n}×{n} sein");
            r ??= Matrix.Eye(m);
            s ??= new Matrix(n, m);
            if (r.Rows != m || r.Cols != m) throw new ArgumentException($"{name}: R muss {m}×{m} sein");
            if (s.Rows != n || s.Cols != m) throw new ArgumentException($"{name}: S muss {n}×{m} sein");
            if (!IsSymmetric(q) || !IsSymmetric(r)) throw new ArgumentException($"{name}: Q und R müssen symmetrisch sein");
            if (m > 0 && r.Rcond() < 1e-14) throw new ArgumentException($"{name}: R ist singulär oder fast singulär");
            foreach (var x in new[] { a, b, q, r, s }) if (!x.ToArray().All(double.IsFinite)) throw new ArgumentException($"{name}: Die Matrizen enthalten NaN oder unendliche Werte");
        }

        private static Matrix Sym(Matrix m) => (m + m.T) / 2;

        private static T Quiet<T>(Func<T> f)
        {
            var old = Console.Out; Console.SetOut(System.IO.TextWriter.Null);
            try { return f(); } finally { Console.SetOut(old); }
        }

        /// <summary>X = U₂₁·U₁₁⁻¹ aus dem invarianten Unterraum zu den ausgewählten Eigenwerten von H (2n×2n).</summary>
        private static Matrix StableSubspaceSolution(Matrix h, int n, string name, Func<Complex, bool> select)
        {
            // Symplektisch balancieren: D = diag(d, 1/d) erhält die Hamilton-Struktur (wie SciPy solve_continuous_are)
            var (hb, d) = SymplecticBalance(h, n);
            var (U, T) = ComplexSchur(hb);
            int k = ReorderSchur(U, T, select);
            if (k != n) throw new InvalidOperationException($"{name}: Keine stabilisierende Lösung (Eigenwerte auf der Stabilitätsgrenze oder System nicht stabilisierbar)");
            // X·U₁₁ = U₂₁  →  U₁₁ᵀ·Xᵀ = U₂₁ᵀ (komplex), dann Rücktransformation der Balancierung: X = D₂⁻¹·Xb·D₁⁻¹
            var CM = Matrix<Complex>.Build;
            var U11 = CM.Dense(n, n, (i, j) => U[i, j]);
            var U21 = CM.Dense(n, n, (i, j) => U[n + i, j]);
            var lu = U11.Transpose().LU();
            if (lu.U.Diagonal().Any(z => z == Complex.Zero)) throw new InvalidOperationException($"{name}: Keine stabilisierende Lösung (U₁₁ singulär)");
            var Xb = lu.Solve(U21.Transpose()).Transpose();
            var X = new Matrix(n, n);
            for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) X[i, j] = Xb[i, j].Real * d[i] * d[j];
            return Sym(X);
        }

        private static (Matrix H, double[] d) SymplecticBalance(Matrix h, int n)
        {
            Matrix.Balance(h, out var full);
            // d_i = sqrt(full_i / full_{n+i}) als Zweierpotenz; Skalierung diag(d, 1/d)
            var d = new double[n];
            for (int i = 0; i < n; i++) d[i] = Math.Pow(2, Math.Round(0.5 * (Math.Log2(full[i]) - Math.Log2(full[n + i]))));
            var hb = h.Clone();
            for (int i = 0; i < 2 * n; i++)
                for (int j = 0; j < 2 * n; j++)
                {
                    double di = i < n ? d[i] : 1 / d[i - n], dj = j < n ? d[j] : 1 / d[j - n];
                    hb[i, j] = h[i, j] / di * dj;
                }
            // Hb = D⁻¹·H·D mit D = diag(d, 1/d) ist wieder eine Hamilton-Matrix. Unterraum von H = D·(Unterraum von Hb),
            // also X = diag(1/d)·Xb·diag(1/d); der Aufrufer bekommt deshalb 1/d.
            var inv = d.Select(v => 1 / v).ToArray();
            return (hb, inv);
        }

        // ======================= Kronecker, dot, cross =======================

        /// <summary>Kronecker-Produkt (MATLAB: kron(A, B)).</summary>
        public static Matrix Kron(Matrix a, Matrix b)
        {
            var k = new Matrix(a.Rows * b.Rows, a.Cols * b.Cols);
            for (int i = 0; i < a.Rows; i++) for (int j = 0; j < a.Cols; j++)
                for (int p = 0; p < b.Rows; p++) for (int q = 0; q < b.Cols; q++)
                    k[i * b.Rows + p, j * b.Cols + q] = a[i, j] * b[p, q];
            return k;
        }

        /// <summary>Skalarprodukt zweier Vektoren (MATLAB: dot(a, b)).</summary>
        public static double Dot(double[] a, double[] b)
        {
            if (a.Length != b.Length) throw new ArgumentException($"Dot: Vektoren verschieden lang ({a.Length} und {b.Length})");
            double s = 0; for (int i = 0; i < a.Length; i++) s += a[i] * b[i]; return s;
        }

        /// <summary>Kreuzprodukt zweier 3er-Vektoren (MATLAB: cross(a, b)).</summary>
        public static double[] Cross(double[] a, double[] b)
        {
            if (a.Length != 3 || b.Length != 3) throw new ArgumentException("Cross: Beide Vektoren brauchen 3 Werte");
            return new[] { a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0] };
        }

        // ======================= Spaltenfunktionen =======================
        // Wie MATLAB mit Richtung: dim 1 = je Spalte, dim 2 = je Zeile. Ohne dim gelten weiter die Vektorfassungen
        // (Sum(v), Max(v) … liefern eine Zahl); für Matrizen deshalb Sum(A, 1) statt sum(A) schreiben.

        private static IEnumerable<double[]> Slices(Matrix a, int dim)
        {
            if (dim == 0) dim = a.Rows != 1 ? 1 : 2;
            if (dim != 1 && dim != 2) throw new ArgumentException("dim ist 1 (Spalten) oder 2 (Zeilen)");
            return dim == 1 ? Enumerable.Range(0, a.Cols).Select(a.GetColumn) : Enumerable.Range(0, a.Rows).Select(a.GetRow);
        }

        private static bool OmitNan(string nanflag) => nanflag switch
        {
            "omitnan" or "omitmissing" => true,
            "includenan" or "includemissing" => false,
            _ => throw new ArgumentException($"\"{nanflag}\": erlaubt sind \"omitnan\", \"omitmissing\", \"includenan\""),
        };

        /// <summary>Summe je Spalte (dim 1) oder Zeile (dim 2) (MATLAB: sum(A, 1), sum(A, 2), sum(A, 1, "omitnan")).</summary>
        public static double[] Sum(Matrix a, int dim, string nanflag = "includenan")
        {
            bool omit = OmitNan(nanflag);
            return Slices(a, dim).Select(x => x.Where(v => !omit || !double.IsNaN(v)).Sum()).ToArray();
        }
        /// <summary>Summe eines Vektors ohne NaN: Sum(x, "omitnan").</summary>
        public static double Sum(double[] x, string nanflag) => x.Where(v => !OmitNan(nanflag) || !double.IsNaN(v)).Sum();

        /// <summary>Produkt je Spalte (dim 1) oder Zeile (dim 2) (MATLAB: prod(A, 1), prod(A, 2)).</summary>
        public static double[] Prod(Matrix a, int dim, string nanflag = "includenan")
        {
            bool omit = OmitNan(nanflag);
            return Slices(a, dim).Select(x => x.Where(v => !omit || !double.IsNaN(v)).Aggregate(1.0, (p, v) => p * v)).ToArray();
        }
        public static double Prod(double[] x) => x.Aggregate(1.0, (p, v) => p * v);

        /// <summary>Elementweises Maximum, auch mit Skalar (MATLAB: max(A, B)).</summary>
        public static Matrix Max(Matrix a, Matrix b) => Pairwise(a, b, (x, y) => double.IsNaN(x) ? y : double.IsNaN(y) ? x : Math.Max(x, y), "Max");
        /// <summary>Größter Wert je Spalte (dim 1) oder Zeile (dim 2), NaN wird übergangen (MATLAB: max(A, [], 1)): Max(A, [], 1).</summary>
        public static double[] Max(Matrix a, Matrix empty, int dim) => Slices(a, dim).Select(x => Extreme(x, true)).ToArray();

        /// <summary>Elementweises Minimum, auch mit Skalar (MATLAB: min(A, B)).</summary>
        public static Matrix Min(Matrix a, Matrix b) => Pairwise(a, b, (x, y) => double.IsNaN(x) ? y : double.IsNaN(y) ? x : Math.Min(x, y), "Min");
        /// <summary>Kleinster Wert je Spalte (dim 1) oder Zeile (dim 2), NaN wird übergangen (MATLAB: min(A, [], 1)): Min(A, [], 1).</summary>
        public static double[] Min(Matrix a, Matrix empty, int dim) => Slices(a, dim).Select(x => Extreme(x, false)).ToArray();

        private static double Extreme(double[] x, bool max)
        {
            var v = x.Where(t => !double.IsNaN(t)).ToArray();
            return v.Length == 0 ? double.NaN : max ? v.Max() : v.Min();
        }

        private static Matrix Pairwise(Matrix a, Matrix b, Func<double, double, double> f, string op)
        {
            if (b.Length == 1) return a.Map(x => f(x, b[0, 0]));
            if (a.Length == 1) return b.Map(y => f(a[0, 0], y));
            if (a.Rows != b.Rows || a.Cols != b.Cols) throw new ArgumentException($"{op}: Größen passen nicht ({a.Rows}×{a.Cols} und {b.Rows}×{b.Cols})");
            var m = new Matrix(a.Rows, a.Cols);
            for (int i = 0; i < a.Rows; i++) for (int j = 0; j < a.Cols; j++) m[i, j] = f(a[i, j], b[i, j]);
            return m;
        }

        /// <summary>Kumulierte Summe (MATLAB: cumsum(x)).</summary>
        public static double[] Cumsum(double[] x) { var r = new double[x.Length]; double s = 0; for (int i = 0; i < x.Length; i++) r[i] = s += x[i]; return r; }
        /// <summary>Kumulierte Summe je Spalte bzw. Zeile (MATLAB: cumsum(A), cumsum(A, 2)).</summary>
        public static Matrix Cumsum(Matrix a, int dim = 0) => Cumulative(a, dim, (p, v) => p + v, 0);
        /// <summary>Kumuliertes Produkt (MATLAB: cumprod(x)).</summary>
        public static double[] Cumprod(double[] x) { var r = new double[x.Length]; double s = 1; for (int i = 0; i < x.Length; i++) r[i] = s *= x[i]; return r; }
        /// <summary>Kumuliertes Produkt je Spalte bzw. Zeile (MATLAB: cumprod(A), cumprod(A, 2)).</summary>
        public static Matrix Cumprod(Matrix a, int dim = 0) => Cumulative(a, dim, (p, v) => p * v, 1);

        private static Matrix Cumulative(Matrix a, int dim, Func<double, double, double> f, double start)
        {
            if (dim == 0) dim = a.Rows != 1 ? 1 : 2;
            if (dim != 1 && dim != 2) throw new ArgumentException("dim ist 1 (Spalten) oder 2 (Zeilen)");
            var m = new Matrix(a.Rows, a.Cols);
            if (dim == 1) for (int j = 0; j < a.Cols; j++) { double s = start; for (int i = 0; i < a.Rows; i++) m[i, j] = s = f(s, a[i, j]); }
            else for (int i = 0; i < a.Rows; i++) { double s = start; for (int j = 0; j < a.Cols; j++) m[i, j] = s = f(s, a[i, j]); }
            return m;
        }
    }
}
