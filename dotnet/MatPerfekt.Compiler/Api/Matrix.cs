// MatPerfekt Skript-API: Matrizen und lineare Algebra (wie in MATLAB).
//
//   var A = Mat("0 1; -2 -3");        // wie [0 1; -2 -3]
//   var x = A.Solve(Mat("0; 1"));     // A \ b
//   Print(A.T * A);  Print(Inv(A));  Print(Eig(A));  Print(Expm(A));
#nullable disable
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Numerics;
using System.Text;

namespace MatPerfekt.Scripting
{
    /// <summary>Reelle Matrix (zeilenweise gespeichert). Vektoren sind n×1 oder 1×n.</summary>
    public sealed class Matrix
    {
        private readonly double[] a;
        public int Rows { get; }
        public int Cols { get; }

        public Matrix(int rows, int cols)
        {
            if (rows < 0 || cols < 0) throw new ArgumentException("Negative Matrixgröße");
            Rows = rows; Cols = cols; a = new double[rows * cols];
        }

        public Matrix(double[,] values) : this(values.GetLength(0), values.GetLength(1))
        {
            for (int i = 0; i < Rows; i++) for (int j = 0; j < Cols; j++) this[i, j] = values[i, j];
        }

        public double this[int i, int j]
        {
            get => a[Check(i, j)];
            set => a[Check(i, j)] = value;
        }

        /// <summary>Element eines Vektors (Zeilen- oder Spaltenvektor).</summary>
        public double this[int k]
        {
            get { if (Rows != 1 && Cols != 1) throw new InvalidOperationException("Einzelindex nur bei Vektoren"); return a[k]; }
            set { if (Rows != 1 && Cols != 1) throw new InvalidOperationException("Einzelindex nur bei Vektoren"); a[k] = value; }
        }

        private int Check(int i, int j)
        {
            if ((uint)i >= (uint)Rows || (uint)j >= (uint)Cols) throw new IndexOutOfRangeException($"Index ({i}, {j}) außerhalb einer {Rows}×{Cols}-Matrix");
            return i * Cols + j;
        }

        public int Length => Rows * Cols;
        public bool IsSquare => Rows == Cols;
        public bool IsVector => Rows == 1 || Cols == 1;

        // ---- Erzeugen ----
        public static Matrix Zeros(int r, int c) => new(r, c);
        public static Matrix Ones(int r, int c) { var m = new Matrix(r, c); Array.Fill(m.a, 1.0); return m; }
        public static Matrix Eye(int n) { var m = new Matrix(n, n); for (int i = 0; i < n; i++) m[i, i] = 1; return m; }
        public static Matrix Diag(params double[] d) { var m = new Matrix(d.Length, d.Length); for (int i = 0; i < d.Length; i++) m[i, i] = d[i]; return m; }
        public static Matrix Row(params double[] v) { var m = new Matrix(1, v.Length); v.CopyTo(m.a, 0); return m; }
        public static Matrix Column(params double[] v) { var m = new Matrix(v.Length, 1); v.CopyTo(m.a, 0); return m; }
        public static Matrix FromRows(params double[][] rows)
        {
            if (rows.Length == 0) return new Matrix(0, 0);
            var m = new Matrix(rows.Length, rows[0].Length);
            for (int i = 0; i < rows.Length; i++)
            {
                if (rows[i].Length != m.Cols) throw new ArgumentException($"Zeile {i + 1} hat {rows[i].Length} statt {m.Cols} Werte");
                rows[i].CopyTo(m.a, i * m.Cols);
            }
            return m;
        }

        /// <summary>MATLAB-Schreibweise: "1 2; 3 4" oder "[1, 2; 3, 4]".</summary>
        public static Matrix Parse(string text)
        {
            var t = text.Trim().TrimStart('[').TrimEnd(']');
            if (t.Trim().Length == 0) return new Matrix(0, 0);
            var rows = t.Split(new[] { ';', '\n' }, StringSplitOptions.RemoveEmptyEntries)
                .Where(r => r.Trim().Length > 0)
                .Select(r => r.Split(new[] { ' ', ',', '\t' }, StringSplitOptions.RemoveEmptyEntries)
                    .Select(v => double.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out var d)
                        ? d : throw new FormatException($"\"{v}\" ist keine Zahl"))
                    .ToArray())
                .ToArray();
            return FromRows(rows);
        }

        public static implicit operator Matrix(double v) { var m = new Matrix(1, 1); m.a[0] = v; return m; }
        public static implicit operator Matrix(double[] v) => Row(v);
        public static implicit operator Matrix(double[,] v) => new(v);

        /// <summary>Werte als Array (zeilenweise).</summary>
        public double[] ToArray() => (double[])a.Clone();
        public double ToScalar() => Length == 1 ? a[0] : throw new InvalidOperationException($"{Rows}×{Cols}-Matrix ist kein Skalar");
        public double[] GetRow(int i) => Enumerable.Range(0, Cols).Select(j => this[i, j]).ToArray();
        public double[] GetColumn(int j) => Enumerable.Range(0, Rows).Select(i => this[i, j]).ToArray();
        public Matrix Clone() { var m = new Matrix(Rows, Cols); a.CopyTo(m.a, 0); return m; }

        /// <summary>Teilmatrix ab (r, c) mit h Zeilen und w Spalten.</summary>
        public Matrix Sub(int r, int c, int h, int w)
        {
            var m = new Matrix(h, w);
            for (int i = 0; i < h; i++) for (int j = 0; j < w; j++) m[i, j] = this[r + i, c + j];
            return m;
        }

        public void SetSub(int r, int c, Matrix m)
        {
            for (int i = 0; i < m.Rows; i++) for (int j = 0; j < m.Cols; j++) this[r + i, c + j] = m[i, j];
        }

        /// <summary>Blockmatrix aus Teilen: Block(new[,] { { A, B }, { C, D } }).</summary>
        public static Matrix Block(Matrix[,] parts)
        {
            int br = parts.GetLength(0), bc = parts.GetLength(1);
            var heights = Enumerable.Range(0, br).Select(i => parts[i, 0].Rows).ToArray();
            var widths = Enumerable.Range(0, bc).Select(j => parts[0, j].Cols).ToArray();
            var m = new Matrix(heights.Sum(), widths.Sum());
            int r = 0;
            for (int i = 0; i < br; i++)
            {
                int c = 0;
                for (int j = 0; j < bc; j++)
                {
                    var p = parts[i, j];
                    if (p.Rows != heights[i] || p.Cols != widths[j]) throw new ArgumentException($"Block ({i + 1}, {j + 1}) hat die Größe {p.Rows}×{p.Cols} statt {heights[i]}×{widths[j]}");
                    m.SetSub(r, c, p);
                    c += widths[j];
                }
                r += heights[i];
            }
            return m;
        }

        // ---- Rechnen ----
        private static Matrix Zip(Matrix x, Matrix y, Func<double, double, double> f, string op)
        {
            if (x.Length == 1 && y.Length != 1) return y.Map(v => f(x.a[0], v));
            if (y.Length == 1 && x.Length != 1) return x.Map(v => f(v, y.a[0]));
            if (x.Rows != y.Rows || x.Cols != y.Cols) throw new ArgumentException($"{op}: Größen passen nicht ({x.Rows}×{x.Cols} und {y.Rows}×{y.Cols})");
            var m = new Matrix(x.Rows, x.Cols);
            for (int k = 0; k < m.a.Length; k++) m.a[k] = f(x.a[k], y.a[k]);
            return m;
        }

        public Matrix Map(Func<double, double> f) { var m = new Matrix(Rows, Cols); for (int k = 0; k < a.Length; k++) m.a[k] = f(a[k]); return m; }

        public static Matrix operator +(Matrix x, Matrix y) => Zip(x, y, (p, q) => p + q, "+");
        public static Matrix operator -(Matrix x, Matrix y) => Zip(x, y, (p, q) => p - q, "-");
        public static Matrix operator -(Matrix x) => x.Map(v => -v);
        public static Matrix operator /(Matrix x, double s) => x.Map(v => v / s);
        public static Matrix operator *(double s, Matrix x) => x.Map(v => s * v);
        public static Matrix operator *(Matrix x, double s) => x.Map(v => s * v);

        /// <summary>Matrixprodukt (Skalare als 1×1 werden elementweise multipliziert).</summary>
        public static Matrix operator *(Matrix x, Matrix y)
        {
            if (x.Length == 1) return x.a[0] * y;
            if (y.Length == 1) return x * y.a[0];
            if (x.Cols != y.Rows) throw new ArgumentException($"*: innere Größen passen nicht ({x.Rows}×{x.Cols} mal {y.Rows}×{y.Cols})");
            var m = new Matrix(x.Rows, y.Cols);
            for (int i = 0; i < x.Rows; i++)
                for (int k = 0; k < x.Cols; k++)
                {
                    var v = x.a[i * x.Cols + k];
                    if (v == 0) continue;
                    for (int j = 0; j < y.Cols; j++) m.a[i * y.Cols + j] += v * y.a[k * y.Cols + j];
                }
            return m;
        }

        /// <summary>Elementweise: A.Times(B) wie A .* B, A.Over(B) wie A ./ B.</summary>
        public Matrix Times(Matrix y) => Zip(this, y, (p, q) => p * q, ".*");
        public Matrix Over(Matrix y) => Zip(this, y, (p, q) => p / q, "./");

        /// <summary>Transponierte (MATLAB: A').</summary>
        public Matrix T
        {
            get
            {
                var m = new Matrix(Cols, Rows);
                for (int i = 0; i < Rows; i++) for (int j = 0; j < Cols; j++) m[j, i] = this[i, j];
                return m;
            }
        }

        public Matrix Pow(int n)
        {
            RequireSquare("Pow");
            if (n < 0) return Inv().Pow(-n);
            Matrix r = Eye(Rows), b = this;
            while (n > 0) { if ((n & 1) != 0) r *= b; b *= b; n >>= 1; }
            return r;
        }

        public double Trace() { RequireSquare("Trace"); double s = 0; for (int i = 0; i < Rows; i++) s += this[i, i]; return s; }

        /// <summary>Frobenius-Norm (Vektor: euklidische Länge).</summary>
        public double Norm() => Math.Sqrt(a.Sum(v => v * v));

        public double NormInf()
        {
            double best = 0;
            for (int i = 0; i < Rows; i++) { double s = 0; for (int j = 0; j < Cols; j++) s += Math.Abs(this[i, j]); best = Math.Max(best, s); }
            return best;
        }

        private void RequireSquare(string op) { if (!IsSquare) throw new InvalidOperationException($"{op}: Matrix muss quadratisch sein ({Rows}×{Cols})"); }

        // ---- LU-Zerlegung mit Spaltenpivotisierung ----
        private (Matrix lu, int[] perm, int sign) Lu()
        {
            RequireSquare("LU");
            int n = Rows; var lu = Clone(); var perm = Enumerable.Range(0, n).ToArray(); int sign = 1;
            for (int k = 0; k < n; k++)
            {
                int p = k; double max = Math.Abs(lu[k, k]);
                for (int i = k + 1; i < n; i++) if (Math.Abs(lu[i, k]) > max) { max = Math.Abs(lu[i, k]); p = i; }
                if (p != k)
                {
                    for (int j = 0; j < n; j++) (lu[k, j], lu[p, j]) = (lu[p, j], lu[k, j]);
                    (perm[k], perm[p]) = (perm[p], perm[k]); sign = -sign;
                }
                if (lu[k, k] == 0) continue;
                for (int i = k + 1; i < n; i++)
                {
                    lu[i, k] /= lu[k, k];
                    var f = lu[i, k];
                    if (f != 0) for (int j = k + 1; j < n; j++) lu[i, j] -= f * lu[k, j];
                }
            }
            return (lu, perm, sign);
        }

        public double Det()
        {
            var (lu, _, sign) = Lu();
            double d = sign;
            for (int i = 0; i < Rows; i++) d *= lu[i, i];
            return d;
        }

        /// <summary>Löst A·X = B (MATLAB: A \ B).</summary>
        public Matrix Solve(Matrix b)
        {
            if (b.Rows != Rows) throw new ArgumentException($"Solve: B hat {b.Rows} Zeilen, A hat {Rows}");
            var (lu, perm, _) = Lu();
            int n = Rows;
            double scale = NormInf();
            for (int i = 0; i < n; i++)
                if (Math.Abs(lu[i, i]) <= 1e-14 * Math.Max(scale, 1e-300)) throw new InvalidOperationException("Matrix ist singulär");
            var x = new Matrix(n, b.Cols);
            for (int c = 0; c < b.Cols; c++)
            {
                var y = new double[n];
                for (int i = 0; i < n; i++) { double s = b[perm[i], c]; for (int j = 0; j < i; j++) s -= lu[i, j] * y[j]; y[i] = s; }
                for (int i = n - 1; i >= 0; i--) { double s = y[i]; for (int j = i + 1; j < n; j++) s -= lu[i, j] * x[j, c]; x[i, c] = s / lu[i, i]; }
            }
            return x;
        }

        public Matrix Inv() => Solve(Eye(Rows));

        /// <summary>Rang über Gauß-Elimination mit Toleranz.</summary>
        public int Rank()
        {
            var m = Clone(); int rank = 0; double tol = Math.Max(Rows, Cols) * 1e-12 * Math.Max(m.NormInf(), 1e-300);
            for (int c = 0; c < Cols && rank < Rows; c++)
            {
                int p = rank; for (int i = rank + 1; i < Rows; i++) if (Math.Abs(m[i, c]) > Math.Abs(m[p, c])) p = i;
                if (Math.Abs(m[p, c]) <= tol) continue;
                for (int j = 0; j < Cols; j++) (m[rank, j], m[p, j]) = (m[p, j], m[rank, j]);
                for (int i = rank + 1; i < Rows; i++) { var f = m[i, c] / m[rank, c]; for (int j = c; j < Cols; j++) m[i, j] -= f * m[rank, j]; }
                rank++;
            }
            return rank;
        }

        /// <summary>Matrixexponential e^A (Skalierung und Quadrierung mit Padé-Näherung).</summary>
        public Matrix Expm()
        {
            RequireSquare("Expm");
            int n = Rows;
            double norm = NormInf();
            int s = norm > 0.5 ? Math.Max(0, (int)Math.Ceiling(Math.Log2(norm / 0.5))) : 0;
            var x = this / Math.Pow(2, s);
            // Padé (q = 6)
            const int q = 6;
            double c = 0.5;
            Matrix e = Eye(n) + c * x, d = Eye(n) - c * x, xk = x;
            bool positive = true;
            for (int k = 2; k <= q; k++)
            {
                c = c * (q - k + 1) / (k * (2 * q - k + 1));
                xk = x * xk;
                e += c * xk;
                d = positive ? d + c * xk : d - c * xk;
                positive = !positive;
            }
            var r = d.Solve(e);
            for (int k = 0; k < s; k++) r *= r;
            return r;
        }

        // ---- Eigenwerte ----
        /// <summary>Eigenwerte (komplex). Hessenberg-Form und QR-Verfahren mit Wilkinson-Shift.</summary>
        public Complex[] Eig()
        {
            RequireSquare("Eig");
            int n = Rows;
            if (n == 0) return Array.Empty<Complex>();
            // Balancieren verbessert die Genauigkeit bei stark unterschiedlich skalierten Einträgen (z. B. Begleitmatrizen)
            var h = Balance(this);
            // Hessenberg-Form mit Householder-Spiegelungen
            for (int k = 0; k < n - 2; k++)
            {
                double alpha = 0; for (int i = k + 1; i < n; i++) alpha += h[i, k] * h[i, k];
                alpha = Math.Sqrt(alpha);
                if (alpha < 1e-300) continue;
                if (h[k + 1, k] > 0) alpha = -alpha;
                var v = new double[n];
                v[k + 1] = h[k + 1, k] - alpha;
                for (int i = k + 2; i < n; i++) v[i] = h[i, k];
                double vv = 0; for (int i = k + 1; i < n; i++) vv += v[i] * v[i];
                if (vv < 1e-300) continue;
                for (int j = 0; j < n; j++) { double s = 0; for (int i = k + 1; i < n; i++) s += v[i] * h[i, j]; s = 2 * s / vv; for (int i = k + 1; i < n; i++) h[i, j] -= s * v[i]; }
                for (int i = 0; i < n; i++) { double s = 0; for (int j = k + 1; j < n; j++) s += h[i, j] * v[j]; s = 2 * s / vv; for (int j = k + 1; j < n; j++) h[i, j] -= s * v[j]; }
            }
            // Komplexes QR-Verfahren auf der Hessenberg-Matrix
            var H = new Complex[n, n];
            for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) H[i, j] = h[i, j];
            var eig = new Complex[n];
            int hi = n - 1, iter = 0;
            while (hi >= 0)
            {
                if (hi == 0) { eig[0] = H[0, 0]; break; }
                // Deflation: kleines Subdiagonalelement suchen
                int lo = hi;
                while (lo > 0)
                {
                    double s = Complex.Abs(H[lo - 1, lo - 1]) + Complex.Abs(H[lo, lo]);
                    if (s == 0) s = 1;
                    if (Complex.Abs(H[lo, lo - 1]) < 1e-15 * s) { H[lo, lo - 1] = 0; break; }
                    lo--;
                }
                if (lo == hi) { eig[hi] = H[hi, hi]; hi--; iter = 0; continue; }
                if (++iter > 100 * n) throw new InvalidOperationException("Eig: QR-Verfahren konvergiert nicht");
                // Wilkinson-Shift aus dem unteren 2×2-Block
                Complex a11 = H[hi - 1, hi - 1], a12 = H[hi - 1, hi], a21 = H[hi, hi - 1], a22 = H[hi, hi];
                Complex tr = a11 + a22, det = a11 * a22 - a12 * a21;
                Complex disc = Complex.Sqrt(tr * tr / 4 - det);
                Complex l1 = tr / 2 + disc, l2 = tr / 2 - disc;
                Complex mu = Complex.Abs(l1 - a22) < Complex.Abs(l2 - a22) ? l1 : l2;
                if (iter % 11 == 10) mu += Complex.Abs(H[hi, hi - 1]) * 0.75; // Ausnahmeshift gegen Zyklen
                // QR-Schritt mit Givens-Rotationen auf H[lo..hi, lo..hi]
                var cs = new (Complex c, Complex s)[hi - lo];
                for (int i = lo; i <= hi; i++) H[i, i] -= mu;
                for (int k = lo; k < hi; k++)
                {
                    Complex x = H[k, k], y = H[k + 1, k];
                    double r = Math.Sqrt(Complex.Abs(x) * Complex.Abs(x) + Complex.Abs(y) * Complex.Abs(y));
                    Complex c, s;
                    if (r == 0) { c = 1; s = 0; } else { c = x / r; s = y / r; }
                    cs[k - lo] = (c, s);
                    for (int j = k; j < n; j++)
                    {
                        Complex t1 = H[k, j], t2 = H[k + 1, j];
                        H[k, j] = Complex.Conjugate(c) * t1 + Complex.Conjugate(s) * t2;
                        H[k + 1, j] = -s * t1 + c * t2;
                    }
                }
                for (int k = lo; k < hi; k++)
                {
                    var (c, s) = cs[k - lo];
                    for (int i = 0; i <= Math.Min(k + 2, hi); i++)
                    {
                        Complex t1 = H[i, k], t2 = H[i, k + 1];
                        H[i, k] = t1 * c + t2 * s;
                        H[i, k + 1] = -t1 * Complex.Conjugate(s) + t2 * Complex.Conjugate(c);
                    }
                }
                for (int i = lo; i <= hi; i++) H[i, i] += mu;
            }
            // Reelle Eigenwerte bereinigen, konjugierte Paare symmetrisch machen, sortieren
            double scale = Math.Max(1, h.NormInf());
            var list = eig.Select(z => Math.Abs(z.Imaginary) < 1e-10 * scale ? new Complex(z.Real, 0) : z).ToList();
            return list.OrderBy(z => z.Real).ThenBy(z => z.Imaginary).ToArray();
        }

        private static Matrix Balance(Matrix m)
        {
            var b = m.Clone(); int n = b.Rows;
            for (int pass = 0; pass < 20; pass++)
            {
                bool done = true;
                for (int i = 0; i < n; i++)
                {
                    double r = 0, c = 0;
                    for (int j = 0; j < n; j++) if (j != i) { r += Math.Abs(b[i, j]); c += Math.Abs(b[j, i]); }
                    if (r == 0 || c == 0) continue;
                    double f = 1, s = r + c;
                    while (c < r / 2) { c *= 2; r /= 2; f *= 2; }
                    while (c >= r * 2) { c /= 2; r *= 2; f /= 2; }
                    if ((c + r) / f < 0.95 * s)
                    {
                        done = false;
                        for (int j = 0; j < n; j++) { b[i, j] /= f; b[j, i] *= f; }
                    }
                }
                if (done) break;
            }
            return b;
        }

        public override string ToString()
        {
            if (Length == 0) return "[]";
            var cells = new string[Rows, Cols];
            int w = 0;
            for (int i = 0; i < Rows; i++) for (int j = 0; j < Cols; j++) { cells[i, j] = Script.Num(this[i, j]); w = Math.Max(w, cells[i, j].Length); }
            var sb = new StringBuilder();
            for (int i = 0; i < Rows; i++)
            {
                if (i > 0) sb.Append('\n');
                for (int j = 0; j < Cols; j++) sb.Append(cells[i, j].PadLeft(w + 2));
            }
            return sb.ToString();
        }
    }

    /// <summary>Polynome als Koeffizientenvektor mit der höchsten Potenz zuerst (wie in MATLAB).</summary>
    public static class Poly
    {
        /// <summary>Nullstellen (Eigenwerte der Begleitmatrix).</summary>
        public static Complex[] Roots(double[] p)
        {
            var c = Trim(p);
            int lead = 0;
            int n = c.Length - 1;
            // Nullstellen bei 0 (abschließende Nullen)
            int zeros = 0;
            while (n > 0 && c[n] == 0) { n--; zeros++; }
            var roots = new List<Complex>();
            if (n >= 1)
            {
                var m = new Matrix(n, n);
                for (int j = 0; j < n; j++) m[0, j] = -c[j + 1 + lead] / c[lead];
                for (int i = 1; i < n; i++) m[i, i - 1] = 1;
                roots.AddRange(m.Eig());
            }
            for (int i = 0; i < zeros; i++) roots.Add(Complex.Zero);
            return roots.OrderBy(z => z.Real).ThenBy(z => z.Imaginary).ToArray();
        }

        /// <summary>Polynom mit den gegebenen Nullstellen (komplexe Paare ergeben reelle Koeffizienten).</summary>
        public static double[] FromRoots(IEnumerable<Complex> roots)
        {
            var c = new List<Complex> { Complex.One };
            foreach (var r in roots)
            {
                c.Add(Complex.Zero);
                for (int i = c.Count - 1; i > 0; i--) c[i] -= r * c[i - 1];
            }
            return c.Select(z => z.Real).ToArray();
        }

        /// <summary>Charakteristisches Polynom det(sI − A).</summary>
        public static double[] Char(Matrix a) => FromRoots(a.Eig());

        public static double[] Trim(double[] p)
        {
            int k = 0; while (k < p.Length - 1 && p[k] == 0) k++;
            return p.Length == 0 ? new[] { 0.0 } : p.Skip(k).ToArray();
        }

        public static double[] Add(double[] p, double[] q)
        {
            int n = Math.Max(p.Length, q.Length);
            var r = new double[n];
            for (int i = 0; i < p.Length; i++) r[n - p.Length + i] += p[i];
            for (int i = 0; i < q.Length; i++) r[n - q.Length + i] += q[i];
            return Trim(r);
        }

        public static double[] Scale(double[] p, double s) => p.Select(v => v * s).ToArray();

        public static double[] Mul(double[] p, double[] q)
        {
            var r = new double[p.Length + q.Length - 1];
            for (int i = 0; i < p.Length; i++) for (int j = 0; j < q.Length; j++) r[i + j] += p[i] * q[j];
            return Trim(r);
        }

        public static Complex Eval(double[] p, Complex s) { Complex v = 0; foreach (var c in p) v = v * s + c; return v; }
        public static double Eval(double[] p, double x) { double v = 0; foreach (var c in p) v = v * x + c; return v; }

        /// <summary>Ausgleichspolynom vom Grad n (kleinste Quadrate).</summary>
        public static double[] Fit(double[] x, double[] y, int n)
        {
            if (x.Length != y.Length) throw new ArgumentException("Polyfit: x und y verschieden lang");
            var v = new Matrix(x.Length, n + 1);
            for (int i = 0; i < x.Length; i++) for (int j = 0; j <= n; j++) v[i, j] = Math.Pow(x[i], n - j);
            var c = (v.T * v).Solve(v.T * Matrix.Column(y));
            return c.ToArray();
        }
    }
}
