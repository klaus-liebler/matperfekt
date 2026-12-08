// MatPerfekt Skript-API: Zerlegungen, FFT, Statistik und Differentialgleichungen (wie in MATLAB), gerechnet mit Math.NET Numerics.
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;
using MathNet.Numerics.IntegralTransforms;
using MathNet.Numerics.LinearAlgebra;
using MathNet.Numerics.Statistics;

namespace MatPerfekt.Scripting
{
    public static partial class Script
    {
        // ---- Zerlegungen ----
        /// <summary>A = U·S·V' mit var (U, S, V) = Svd(A)</summary>
        public static (Matrix U, Matrix S, Matrix V) Svd(Matrix a) { var (s, f) = ScaledSvd(a, true); return (s.U, f * s.W, s.VT.Transpose()); }

        /// <summary>
        /// SVD von A/f mit f = max|a_ij| (Zweierpotenz, also exakt): Math.NET läuft sonst bei Einträgen um 1e200 über
        /// und konvergiert nicht. Die Singulärwerte von A sind f·S.
        /// </summary>
        private static (MathNet.Numerics.LinearAlgebra.Factorization.Svd<double> Svd, double Scale) ScaledSvd(Matrix a, bool vectors)
        {
            var x = a.ToArray();
            if (x.Any(double.IsNaN) || x.Any(double.IsInfinity)) throw new ArgumentException("Svd: Die Matrix enthält NaN oder unendliche Werte");
            double max = x.Length == 0 ? 0 : x.Max(Math.Abs);
            double f = max == 0 ? 1 : Math.Pow(2, Math.ILogB(max));
            var m = a.ToMathNet();
            if (f != 1) m = m / f;
            return (m.Svd(vectors), f);
        }

        /// <summary>A = Q·R mit var (Q, R) = Qr(A), auch für breite Matrizen (m &lt; n).</summary>
        public static (Matrix Q, Matrix R) Qr(Matrix a)
        {
            if (a.Rows >= a.Cols) { var q = a.ToMathNet().QR(MathNet.Numerics.LinearAlgebra.Factorization.QRMethod.Full); return (q.Q, q.R); }
            // Breit: Q aus den ersten m Spalten, R = Q'·A (obere Trapezmatrix)
            var (Q, _) = Qr(a.Sub(0, 0, a.Rows, a.Rows));
            var R = Q.T * a;
            for (int i = 1; i < R.Rows; i++) for (int j = 0; j < i; j++) R[i, j] = 0;
            return (Q, R);
        }
        /// <summary>Singulärwerte, absteigend (MATLAB: s = svd(A))</summary>
        public static double[] SingularValues(Matrix a)
        {
            if (a.Length == 0) return new double[0];
            var (s, f) = ScaledSvd(a, false);
            return s.S.Select(v => v * f).ToArray();
        }
        /// <summary>Obere Dreiecksmatrix R mit R'·R = A (A symmetrisch und positiv definit).</summary>
        public static Matrix Chol(Matrix a)
        {
            if (!a.IsSquare) throw new ArgumentException($"Chol: Matrix muss quadratisch sein ({a.Rows}×{a.Cols})");
            var m = a.ToMathNet();
            if (!m.Equals(m.Transpose())) throw new ArgumentException("Chol: Matrix ist nicht symmetrisch");
            try
            {
                var r = m.Cholesky().Factor.Transpose();
                if (!r.Enumerate().All(double.IsFinite)) throw new ArgumentException();
                return r;
            }
            catch (ArgumentException) { throw new ArgumentException("Chol: Matrix ist nicht positiv definit"); }
        }
        /// <summary>LU-Zerlegung mit Zeilentausch wie MATLAB: P·A = L·U, var (L, U, P) = Lu(A)</summary>
        /// <remarks>A m×n: L m×k, U k×n mit k = min(m, n), P m×m (wie MATLAB).</remarks>
        public static (Matrix L, Matrix U, Matrix P) Lu(Matrix a)
        {
            int m = a.Rows, n = a.Cols, kmax = Math.Min(m, n);
            Matrix u = a.Clone(), l = Matrix.Eye(m);
            var perm = Enumerable.Range(0, m).ToArray();
            for (int k = 0; k < kmax; k++)
            {
                int p = k;
                for (int i = k + 1; i < m; i++) if (Math.Abs(u[i, k]) > Math.Abs(u[p, k])) p = i;
                if (p != k)
                {
                    for (int j = 0; j < n; j++) (u[k, j], u[p, j]) = (u[p, j], u[k, j]);
                    for (int j = 0; j < k; j++) (l[k, j], l[p, j]) = (l[p, j], l[k, j]);
                    (perm[k], perm[p]) = (perm[p], perm[k]);
                }
                if (u[k, k] == 0) continue;
                for (int i = k + 1; i < m; i++)
                {
                    double f = u[i, k] / u[k, k];
                    l[i, k] = f;
                    for (int j = k; j < n; j++) u[i, j] -= f * u[k, j];
                    u[i, k] = 0;
                }
            }
            var pm = new Matrix(m, m);
            for (int i = 0; i < m; i++) pm[i, perm[i]] = 1;
            return (l.Sub(0, 0, m, kmax), u.Sub(0, 0, kmax, n), pm);
        }
        /// <summary>Pseudoinverse</summary>
        /// <remarks>Über die SVD, Singulärwerte bis max(m, n)·eps(σ_max) gelten als 0 (wie MATLAB/numpy).</remarks>
        public static Matrix Pinv(Matrix a, double tol = double.NaN)
        {
            if (a.Length == 0) return new Matrix(a.Cols, a.Rows);
            var (s, f) = ScaledSvd(a, true);
            var sv = s.S.Select(v => v * f).ToArray();
            int r = SvdRank(sv, a, tol);
            var x = new Matrix(a.Cols, a.Rows);
            if (r == 0) return x;
            var U = s.U; var V = s.VT.Transpose();
            for (int i = 0; i < a.Cols; i++)
                for (int j = 0; j < a.Rows; j++)
                {
                    double sum = 0;
                    for (int k = 0; k < r; k++) sum += V[i, k] * U[j, k] / sv[k];
                    x[i, j] = sum;
                }
            return x;
        }

        /// <summary>Rang mit eigener Toleranz (MATLAB: rank(A, tol)); ohne tol max(m, n)·eps(σ_max).</summary>
        public static int Rank(Matrix a, double tol) => a.Length == 0 ? 0 : SvdRank(SingularValues(a), a, tol);

        /// <summary>Kehrwert der geschätzten Konditionszahl in der 1-Norm (MATLAB: rcond).</summary>
        public static double Rcond(Matrix a) => a.Rcond();
        /// <summary>Basis des Nullraums (Spalten). Singulärwerte bis tol gelten als 0, ohne tol wie in MATLAB max(m, n)·eps(σ_max).</summary>
        public static Matrix Null(Matrix a, double tol = double.NaN)
        {
            var (s, f) = ScaledSvd(a, true);
            int r = SvdRank(s.S.Select(v => v * f).ToArray(), a, tol);
            return s.VT.Transpose().SubMatrix(0, a.Cols, r, a.Cols - r);
        }
        /// <summary>Orthonormale Basis des Bildraums (Spalten), tol wie bei Null</summary>
        public static Matrix Orth(Matrix a, double tol = double.NaN)
        {
            var (s, f) = ScaledSvd(a, true);
            return s.U.SubMatrix(0, a.Rows, 0, SvdRank(s.S.Select(v => v * f).ToArray(), a, tol));
        }
        private static int SvdRank(double[] s, Matrix a, double tol)
        {
            if (double.IsNaN(tol)) tol = Math.Max(a.Rows, a.Cols) * Eps(s.Length > 0 ? s[0] : 0);
            return s.Count(v => v > tol);
        }
        /// <summary>Abstand zur nächsten Gleitkommazahl (MATLAB: eps(x))</summary>
        public static double Eps(double x = 1) => Math.BitIncrement(Math.Abs(x)) - Math.Abs(x);

        // ---- Normen ----
        /// <summary>Wie MATLAB: Vektor euklidisch, Matrix größter Singulärwert (2-Norm)</summary>
        public static double Norm(Matrix a)
        {
            if (a.IsVector || a.Length == 0) return a.Norm();
            var x = a.ToArray();
            if (x.Any(double.IsNaN)) return double.NaN;
            if (x.Any(double.IsInfinity)) return double.PositiveInfinity;
            return SingularValues(a)[0];
        }
        /// <summary>p-Norm. Vektor: beliebiges p, auch double.PositiveInfinity; Matrix: 1 (Spaltensumme), 2 oder unendlich (Zeilensumme)</summary>
        public static double Norm(Matrix a, double p)
        {
            var x = a.ToArray();
            if (a.IsVector || a.Length == 0)
                return double.IsPositiveInfinity(p) ? x.Select(Math.Abs).DefaultIfEmpty(0).Max()
                    : double.IsNegativeInfinity(p) ? x.Select(Math.Abs).DefaultIfEmpty(0).Min()
                    : p == 2 ? Matrix.ScaledNorm2(x)
                    : PNorm(x, p);
            if (p == 1) return a.Norm1();
            if (p == 2) return Norm(a);
            if (double.IsPositiveInfinity(p)) return a.NormInf();
            throw new ArgumentException("Norm: Für Matrizen gibt es p = 1, 2, unendlich und \"fro\"");
        }
        /// <summary>Norm(A, "fro") oder Norm(A, "inf")</summary>
        public static double Norm(Matrix a, string p) => p switch
        {
            "fro" => a.Norm(),
            "inf" or "Inf" => Norm(a, double.PositiveInfinity),
            _ => throw new ArgumentException($"Norm: \"{p}\" gibt es nicht, nur \"fro\" und \"inf\""),
        };
        public static double Norm(double[] x, double p = 2) => Norm(Matrix.Row(x), p);

        private static double PNorm(double[] x, double p)
        {
            if (p == 1) return x.Sum(Math.Abs);
            double max = x.Length == 0 ? 0 : x.Max(Math.Abs);
            if (max == 0 || !double.IsFinite(max) || p <= 0) return p <= 0 ? Math.Pow(x.Sum(v => Math.Pow(Math.Abs(v), p)), 1 / p) : max;
            return max * Math.Pow(x.Sum(v => Math.Pow(Math.Abs(v) / max, p)), 1 / p);
        }
        /// <summary>Konditionszahl in der 2-Norm: σ_max / σ_min</summary>
        public static double Cond(Matrix a)
        {
            if (a.ToArray().Any(v => !double.IsFinite(v))) return double.NaN;
            var s = SingularValues(a);
            return s.Length == 0 ? 0 : s[^1] == 0 ? double.PositiveInfinity : s[0] / s[^1];
        }
        /// <summary>Konditionszahl in der p-Norm (1, 2, unendlich): Norm(A, p)·Norm(Inv(A), p)</summary>
        public static double Cond(Matrix a, double p)
        {
            if (p == 2) return Cond(a);
            if (!a.IsSquare) throw new ArgumentException("Cond: Für p ≠ 2 muss die Matrix quadratisch sein");
            if (a.Length == 0) return 0;
            if (a.Rcond() == 0) return double.PositiveInfinity;
            return Norm(a, p) * Norm(a.Inv(), p);
        }

        // ---- Besondere Matrizen ----
        /// <summary>Magisches Quadrat wie MATLAB magic(n)</summary>
        public static Matrix Magic(int n)
        {
            if (n < 1) return new Matrix(0, 0);
            var m = new Matrix(n, n);
            if (n % 2 == 1)
            {
                for (int i = 1; i <= n; i++)
                    for (int j = 1; j <= n; j++)
                    {
                        int a = Mod(i + j - (n + 3) / 2, n), b = Mod(i + 2 * j - 2, n);
                        m[i - 1, j - 1] = n * a + b + 1;
                    }
            }
            else if (n % 4 == 0)
            {
                for (int i = 1; i <= n; i++)
                    for (int j = 1; j <= n; j++)
                    {
                        double v = (i - 1) * n + j;
                        m[i - 1, j - 1] = (i % 4) / 2 == (j % 4) / 2 ? n * n + 1 - v : v;
                    }
            }
            else
            {
                int p = n / 2, k = (n - 2) / 4;
                var q = Magic(p);
                for (int i = 0; i < p; i++)
                    for (int j = 0; j < p; j++)
                    {
                        m[i, j] = q[i, j]; m[i, j + p] = q[i, j] + 2 * p * p;
                        m[i + p, j] = q[i, j] + 3 * p * p; m[i + p, j + p] = q[i, j] + p * p;
                    }
                if (n == 2) return m;
                var cols = Enumerable.Range(1, k).Concat(Enumerable.Range(n - k + 2, k - 1)).Select(c => c - 1);
                foreach (var j in cols) for (int i = 0; i < p; i++) (m[i, j], m[i + p, j]) = (m[i + p, j], m[i, j]);
                foreach (var j in new[] { 0, k }) (m[k, j], m[k + p, j]) = (m[k + p, j], m[k, j]);
            }
            return m;
        }
        private static int Mod(int a, int n) => ((a % n) + n) % n;
        /// <summary>Hilbert-Matrix 1/(i + j − 1)</summary>
        public static Matrix Hilb(int n) { var m = new Matrix(n, n); for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) m[i, j] = 1.0 / (i + j + 1); return m; }
        /// <summary>Pascal-Matrix (symmetrisch, Binomialkoeffizienten)</summary>
        public static Matrix Pascal(int n)
        {
            var m = new Matrix(n, n);
            for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) m[i, j] = i == 0 || j == 0 ? 1 : m[i - 1, j] + m[i, j - 1];
            return m;
        }

        // ---- Fourier ----
        public static Complex[] Fft(double[] x) => Fft(x.Select(v => new Complex(v, 0)).ToArray());
        public static Complex[] Fft(Complex[] x) { var y = (Complex[])x.Clone(); Fourier.Forward(y, FourierOptions.Matlab); return y; }
        public static Complex[] Ifft(Complex[] x) { var y = (Complex[])x.Clone(); Fourier.Inverse(y, FourierOptions.Matlab); return y; }
        /// <summary>FFT mit n Punkten: kürzt x oder füllt mit Nullen auf (MATLAB: fft(x, n))</summary>
        public static Complex[] Fft(double[] x, int n) => Fft(x.Concat(new double[Math.Max(0, n - x.Length)]).Take(n).ToArray());
        /// <summary>Phasenwinkel in rad</summary>
        public static double[] Angle(Complex[] x) => x.Select(v => v.Phase).ToArray();
        /// <summary>Beträge, zum Beispiel Plot(Abs(Fft(x)))</summary>
        public static double[] Abs(Complex[] x) => x.Select(Complex.Abs).ToArray();

        // ---- Statistik ----
        // Matrizen spaltenweise (dim 1) oder zeilenweise (dim 2), ohne dim entlang der ersten Richtung mit mehr als einem Wert.
        // nanflag "omitnan" oder "omitmissing" lässt NaN weg, sonst ist das Ergebnis NaN.
        public static double Median(double[] x) => Statistics.Median(x);
        /// <summary>Standardabweichung und Varianz der Stichprobe (geteilt durch n − 1)</summary>
        public static double Std(double[] x) => x.Length == 1 ? 0 : Statistics.StandardDeviation(x);
        public static double Var(double[] x) => x.Length == 1 ? 0 : Statistics.Variance(x);
        public static double[] Mean(Matrix a, int dim = 0, string nanflag = "includenan") => Along(a, dim, nanflag, x => x.Average());
        public static double[] Mean(Matrix a, string nanflag) => Mean(a, 0, nanflag);
        public static double[] Median(Matrix a, int dim = 0, string nanflag = "includenan") => Along(a, dim, nanflag, x => Statistics.Median(x));
        public static double[] Median(Matrix a, string nanflag) => Median(a, 0, nanflag);
        /// <summary>w = 0: geteilt durch n − 1, w = 1: durch n</summary>
        public static double[] Var(Matrix a, double w = 0, int dim = 0, string nanflag = "includenan")
        {
            if (w != 0 && w != 1) throw new ArgumentException("Var: w ist 0, 1 oder ein Vektor mit Gewichten");
            return Along(a, dim, nanflag, x => x.Length == 1 && w == 0 ? 0 : x.Sum(v => (v - x.Average()) * (v - x.Average())) / (x.Length - 1 + w));
        }
        public static double[] Var(Matrix a, string nanflag) => Var(a, 0, 0, nanflag);
        /// <summary>Gewichtete Varianz: Gewichte normiert auf Summe 1, Mittelwert und Varianz damit gewichtet</summary>
        public static double[] Var(Matrix a, double[] w, int dim = 0)
        {
            if (w.Any(v => v < 0) || w.Sum() <= 0) throw new ArgumentException("Var: Gewichte müssen ≥ 0 sein, nicht alle 0");
            var g = w.Select(v => v / w.Sum()).ToArray();
            return Along(a, dim, "includenan", x =>
            {
                if (x.Length != g.Length) throw new ArgumentException($"Var: {g.Length} Gewichte für {x.Length} Werte");
                double mu = x.Select((v, i) => g[i] * v).Sum();
                return x.Select((v, i) => g[i] * (v - mu) * (v - mu)).Sum();
            });
        }
        public static double[] Std(Matrix a, double w = 0, int dim = 0, string nanflag = "includenan") => Var(a, w, dim, nanflag).Select(Math.Sqrt).ToArray();
        public static double[] Std(Matrix a, string nanflag) => Std(a, 0, 0, nanflag);
        public static double[] Std(Matrix a, double[] w, int dim = 0) => Var(a, w, dim).Select(Math.Sqrt).ToArray();

        private static double[] Along(Matrix a, int dim, string nanflag, Func<double[], double> f)
        {
            bool omit = nanflag switch
            {
                "omitnan" or "omitmissing" => true,
                "includenan" or "includemissing" => false,
                _ => throw new ArgumentException($"\"{nanflag}\": erlaubt sind \"omitnan\", \"omitmissing\", \"includenan\""),
            };
            if (dim == 0) dim = a.Rows != 1 ? 1 : 2;
            if (dim != 1 && dim != 2) throw new ArgumentException("dim ist 1 (Spalten) oder 2 (Zeilen)");
            var parts = dim == 1 ? Enumerable.Range(0, a.Cols).Select(a.GetColumn) : Enumerable.Range(0, a.Rows).Select(a.GetRow);
            return parts.Select(x =>
            {
                if (omit) x = x.Where(v => !double.IsNaN(v)).ToArray();
                return x.Length == 0 || x.Any(double.IsNaN) ? double.NaN : f(x);
            }).ToArray();
        }

        // ---- Integrieren und Interpolieren ----
        /// <summary>Trapezregel mit Abstand 1</summary>
        public static double Trapz(double[] y) => Enumerable.Range(1, Math.Max(0, y.Length - 1)).Sum(i => (y[i] + y[i - 1]) / 2);
        /// <summary>Trapezregel über den Stützstellen x</summary>
        public static double Trapz(double[] x, double[] y)
        {
            if (x.Length != y.Length) throw new ArgumentException($"Trapz: x hat {x.Length}, y hat {y.Length} Werte");
            return Enumerable.Range(1, Math.Max(0, y.Length - 1)).Sum(i => (x[i] - x[i - 1]) * (y[i] + y[i - 1]) / 2);
        }
        /// <summary>Trapezregel je Spalte (dim 1) oder je Zeile (dim 2)</summary>
        public static double[] Trapz(Matrix y, int dim = 0) => TrapzAlong(y, dim, v => Trapz(v));
        public static double[] Trapz(double[] x, Matrix y, int dim = 0) => TrapzAlong(y, dim, v => Trapz(x, v));
        private static double[] TrapzAlong(Matrix y, int dim, Func<double[], double> f)
        {
            if (dim == 0) dim = y.Rows != 1 ? 1 : 2;
            var parts = dim == 1 ? Enumerable.Range(0, y.Cols).Select(y.GetColumn) : Enumerable.Range(0, y.Rows).Select(y.GetRow);
            return parts.Select(f).ToArray();
        }

        /// <summary>
        /// Interpolation wie MATLAB interp1. method: "linear", "nearest", "previous", "next", "pchip" oder "spline".
        /// Außerhalb von x: NaN, bei "pchip" und "spline" wird verlängert. Interp1(x, y, xq, "linear", "extrap") verlängert immer.
        /// </summary>
        public static double[] Interp1(double[] x, double[] y, double[] xq, string method = "linear") =>
            Interp1Core(x, y, xq, method, method is "pchip" or "spline" ? (double?)null : double.NaN);
        public static double[] Interp1(double[] x, double[] y, double[] xq, string method, string extrapolation) =>
            extrapolation == "extrap" ? Interp1Core(x, y, xq, method, null) : throw new ArgumentException("Interp1: Für Werte außerhalb gibt es \"extrap\" oder eine Zahl");
        /// <summary>Außerhalb von x gilt der Wert outside</summary>
        public static double[] Interp1(double[] x, double[] y, double[] xq, string method, double outside) => Interp1Core(x, y, xq, method, outside);
        public static double Interp1(double[] x, double[] y, double xq, string method = "linear") => Interp1(x, y, new[] { xq }, method)[0];

        private static double[] Interp1Core(double[] x, double[] y, double[] xq, string method, double? outside)
        {
            if (x.Length != y.Length) throw new ArgumentException($"Interp1: x hat {x.Length}, y hat {y.Length} Werte");
            if (x.Length < 2) throw new ArgumentException("Interp1: mindestens 2 Stützstellen");
            var order = Enumerable.Range(0, x.Length).OrderBy(i => x[i]).ToArray();
            x = order.Select(i => x[i]).ToArray(); y = order.Select(i => y[i]).ToArray();
            for (int i = 1; i < x.Length; i++) if (!(x[i] > x[i - 1])) throw new ArgumentException("Interp1: Die Stützstellen müssen verschieden sein");
            int n = x.Length;
            double[] d = method == "pchip" ? PchipSlopes(x, y) : method == "spline" ? SplineSlopes(x, y) : null;
            if (method is not ("linear" or "nearest" or "previous" or "next" or "pchip" or "spline"))
                throw new ArgumentException($"Interp1: Verfahren \"{method}\" gibt es nicht. Möglich: linear, nearest, previous, next, pchip, spline");
            return xq.Select(v =>
            {
                if (double.IsNaN(v)) return double.NaN;
                bool inside = v >= x[0] && v <= x[^1];
                if (!inside && outside.HasValue) return outside.Value;
                int k = Array.BinarySearch(x, v);
                if (k < 0) k = ~k - 1;
                k = Math.Clamp(k, 0, n - 2);   // Abschnitt [x[k], x[k+1]], außerhalb der erste oder letzte
                double h = x[k + 1] - x[k], s = (v - x[k]) / h;
                switch (method)
                {
                    case "nearest": return inside ? (s < 0.5 ? y[k] : y[k + 1]) : v < x[0] ? y[0] : y[^1];
                    case "previous": return v < x[0] ? double.NaN : v >= x[^1] ? y[^1] : y[k];
                    case "next": return v > x[^1] ? double.NaN : v <= x[0] ? y[0] : s == 0 ? y[k] : y[k + 1];
                    case "pchip":
                    case "spline":
                        {
                            double h00 = (1 + 2 * s) * (1 - s) * (1 - s), h10 = s * (1 - s) * (1 - s), h01 = s * s * (3 - 2 * s), h11 = s * s * (s - 1);
                            return h00 * y[k] + h10 * h * d[k] + h01 * y[k + 1] + h11 * h * d[k + 1];
                        }
                    default: return y[k] + s * (y[k + 1] - y[k]);
                }
            }).ToArray();
        }

        /// <summary>Steigungen der formerhaltenden kubischen Interpolation (Fritsch-Carlson wie MATLAB pchip)</summary>
        private static double[] PchipSlopes(double[] x, double[] y)
        {
            int n = x.Length;
            var h = Enumerable.Range(0, n - 1).Select(k => x[k + 1] - x[k]).ToArray();
            var del = Enumerable.Range(0, n - 1).Select(k => (y[k + 1] - y[k]) / h[k]).ToArray();
            var d = new double[n];
            if (n == 2) { d[0] = d[1] = del[0]; return d; }
            for (int k = 1; k < n - 1; k++)
            {
                if (Math.Sign(del[k - 1]) * Math.Sign(del[k]) > 0)
                {
                    double w1 = 2 * h[k] + h[k - 1], w2 = h[k] + 2 * h[k - 1];
                    d[k] = (w1 + w2) / (w1 / del[k - 1] + w2 / del[k]);
                }
            }
            double End(double h0, double h1, double d0, double d1)
            {
                double v = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
                if (Math.Sign(v) != Math.Sign(d0)) return 0;
                if (Math.Sign(d0) != Math.Sign(d1) && Math.Abs(v) > Math.Abs(3 * d0)) return 3 * d0;
                return v;
            }
            d[0] = End(h[0], h[1], del[0], del[1]);
            d[n - 1] = End(h[n - 2], h[n - 3], del[n - 2], del[n - 3]);
            return d;
        }

        // ---- Differentialgleichungen ----
        /// <summary>
        /// Löst y' = f(t, y) mit Schrittweitensteuerung: var (t, y) = Ode45((t, y) => [y[1], -y[0]], [0, 10], [1, 0]). Jede
        /// Spalte von y ist ein Zustand. Wie MATLAB gibt es je Schritt refine Ausgabepunkte (Vorgabe 4, über die stetige
        /// Erweiterung nach Dormand und Prince); refine: 1 liefert nur die Schritte. Mit mehr als zwei Werten in tspan kommen
        /// die Ergebnisse genau zu diesen Zeiten.
        /// </summary>
        public static (double[] T, Matrix Y) Ode45(Func<double, double[], double[]> f, double[] tspan, double[] y0, double relTol = 1e-3, double absTol = 1e-6, int refine = 4)
        {
            if (tspan == null || tspan.Length < 2) throw new ArgumentException("Ode45: tspan ist [Anfang, Ende] oder eine Folge von Ausgabezeiten");
            if (refine < 1) throw new ArgumentException("Ode45: refine muss mindestens 1 sein");
            double t = tspan[0], end = tspan[^1], dir = Math.Sign(end - t), span = Math.Abs(end - t);
            for (int i = 1; i < tspan.Length; i++)
                if (Math.Sign(tspan[i] - tspan[i - 1]) != dir) throw new ArgumentException("Ode45: tspan muss streng monoton sein");
            int nextOut = 1; // Index der nächsten Ausgabezeit, wenn tspan mehr als zwei Werte hat
            var y = (double[])y0.Clone();
            var (ts, ys) = (new List<double> { t }, new List<double[]> { y });
            var k = new double[7][];
            k[0] = f(t, y);
            if (k[0].Length != y.Length) throw new ArgumentException($"Ode45: f liefert {k[0].Length} statt {y.Length} Werte");
            double Error(double[] e, double[] a, double[] b) => e.Select((v, i) => Math.Abs(v) / Math.Max(absTol, relTol * Math.Max(Math.Abs(a[i]), Math.Abs(b[i])))).DefaultIfEmpty(0).Max();
            // Schrittweitensteuerung wie MATLAB ode45: höchstens ein Zehntel des Intervalls, nach einem Fehlschlag kein Wachsen
            double hmax = span / 10, h = Math.Min(hmax, 0.8 * Math.Pow(relTol, 0.2) / Math.Max(1e-300, relTol * Error(k[0], y, y)));
            while (dir * (end - t) > 0)
            {
                double hmin = 16 * Eps(t);
                h = Math.Min(hmax, Math.Max(hmin, h));
                if (1.1 * h >= Math.Abs(end - t)) h = Math.Abs(end - t);
                bool failed = false;
                double[] next;
                double r;
                while (true)
                {
                    double s = dir * h;
                    double[] Sum(double[] c) => y.Select((v, i) => v + s * c.Select((w, j) => w == 0 ? 0 : w * k[j][i]).Sum()).ToArray();
                    next = null;
                    for (int j = 1; j < 7; j++) k[j] = f(t + Nodes[j] * s, next = Sum(Stages[j]));
                    var e = y.Select((_, i) => s * ErrorWeights.Select((w, j) => w * k[j][i]).Sum()).ToArray();
                    r = Error(e, y, next);
                    if (r <= 1) break;
                    if (h <= hmin) throw new InvalidOperationException($"Ode45: Schrittweite zu klein bei t = {Num(t)}");
                    h = Math.Max(hmin, failed || !double.IsFinite(r) ? 0.5 * h : h * Math.Max(0.1, 0.8 * Math.Pow(r, -0.2)));
                    failed = true;
                }
                double tNew = Math.Abs(end - t) <= h * (1 + 1e-12) ? end : t + dir * h;
                if (tspan.Length > 2)
                {
                    // Ausgabe genau zu den vorgegebenen Zeiten in (t, tNew]
                    while (nextOut < tspan.Length && dir * (tspan[nextOut] - tNew) <= 0)
                    {
                        double tq = tspan[nextOut++];
                        ts.Add(tq); ys.Add(tq == tNew ? next : Dense(y, k, t, tNew - t, tq));
                    }
                }
                else
                {
                    for (int i = 1; i < refine; i++) { double tq = t + (tNew - t) * i / refine; ts.Add(tq); ys.Add(Dense(y, k, t, tNew - t, tq)); }
                    ts.Add(tNew); ys.Add(next);
                }
                t = tNew;
                y = next; k[0] = k[6];
                if (!failed) { double g = 1.25 * Math.Pow(r, 0.2); h = g > 0.2 ? h / g : 5 * h; }
            }
            return (ts.ToArray(), Matrix.FromRows(ys.ToArray()));
        }
        public static (double[] T, double[] Y) Ode45(Func<double, double, double> f, double[] tspan, double y0, double relTol = 1e-3, double absTol = 1e-6, int refine = 4)
        {
            var (t, y) = Ode45((s, v) => new[] { f(s, v[0]) }, tspan, new[] { y0 }, relTol, absTol, refine);
            return (t, y.GetColumn(0));
        }

        /// <summary>Stetige Erweiterung des Dormand-Prince-Schritts (wie ntrp45 in MATLAB): y(tq) aus y(t), den Stufen k und h</summary>
        private static double[] Dense(double[] y, double[][] k, double t, double h, double tq)
        {
            double s = (tq - t) / h;
            var pw = new[] { s, s * s, s * s * s, s * s * s * s };
            var b = DenseWeights.Select(row => row[0] * pw[0] + row[1] * pw[1] + row[2] * pw[2] + row[3] * pw[3]).ToArray();
            return y.Select((v, i) => { double acc = 0; for (int j = 0; j < 7; j++) if (b[j] != 0) acc += b[j] * k[j][i]; return v + h * acc; }).ToArray();
        }

        private static readonly double[][] DenseWeights =
        {
            new[] { 1, -183 / 64.0, 37 / 12.0, -145 / 128.0 },
            new[] { 0.0, 0, 0, 0 },
            new[] { 0, 1500 / 371.0, -1000 / 159.0, 1000 / 371.0 },
            new[] { 0, -125 / 32.0, 125 / 12.0, -375 / 64.0 },
            new[] { 0, 9477 / 3392.0, -729 / 106.0, 25515 / 6784.0 },
            new[] { 0, -11 / 7.0, 11 / 3.0, -55 / 28.0 },
            new[] { 0, 3 / 2.0, -4.0, 5 / 2.0 },
        };

        // Runge-Kutta-Verfahren nach Dormand und Prince, Ordnung 5 mit Fehlerschätzung der Ordnung 4
        private static readonly double[] Nodes = { 0, 1 / 5.0, 3 / 10.0, 4 / 5.0, 8 / 9.0, 1, 1 };
        private static readonly double[][] Stages =
        {
            new double[0],
            new[] { 1 / 5.0 },
            new[] { 3 / 40.0, 9 / 40.0 },
            new[] { 44 / 45.0, -56 / 15.0, 32 / 9.0 },
            new[] { 19372 / 6561.0, -25360 / 2187.0, 64448 / 6561.0, -212 / 729.0 },
            new[] { 9017 / 3168.0, -355 / 33.0, 46732 / 5247.0, 49 / 176.0, -5103 / 18656.0 },
            new[] { 35 / 384.0, 0, 500 / 1113.0, 125 / 192.0, -2187 / 6784.0, 11 / 84.0 },
        };
        private static readonly double[] ErrorWeights = { 71 / 57600.0, 0, -71 / 16695.0, 71 / 1920.0, -17253 / 339200.0, 22 / 525.0, -1 / 40.0 };
    }
}
