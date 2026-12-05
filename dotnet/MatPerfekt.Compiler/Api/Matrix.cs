// MatPerfekt Skript-API: Matrizen und lineare Algebra (wie in MATLAB).
//
//   Matrix A = [[0, 1], [-2, -3]];    // wie [0 1; -2 -3]; im Command Window auch ohne Typ
//   var x = A.Solve([[0], [1]]);      // A \ b
//   Print(A.T * A);  Print(Inv(A));  Print(Eig(A));  Print(Expm(A));
#nullable disable
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Numerics;
using System.Runtime.CompilerServices;
using System.Text;
using MathNet.Numerics.LinearAlgebra;

namespace MatPerfekt.Scripting
{
    /// <summary>Zeile oder einzelne Zahl in einem Matrixliteral. So ist [1, 2] eine Zeile und [[1], [2]] eine Spalte.</summary>
    [CollectionBuilder(typeof(Matrix), nameof(Matrix.CreateRow))]
    public readonly struct MatrixRow
    {
        internal readonly double[] Values;
        internal readonly bool IsNumber;
        internal MatrixRow(double[] values, bool isNumber = false) { Values = values; IsNumber = isNumber; }
        public static implicit operator MatrixRow(double v) => new(new[] { v }, true);
        public static implicit operator MatrixRow(double[] v) => new(v);
        public double this[int i] => Values[i];
        public int Length => Values.Length;
        public IEnumerator<double> GetEnumerator() => ((IEnumerable<double>)Values).GetEnumerator();
    }

    /// <summary>Reelle Matrix (zeilenweise gespeichert). Vektoren sind n×1 oder 1×n. Zerlegungen rechnet Math.NET Numerics.</summary>
    [CollectionBuilder(typeof(Matrix), nameof(Create))]
    public sealed class Matrix
    {
        /// <summary>Für Literale: Matrix A = [[1, 2], [3, 4]];</summary>
        public static Matrix Create(ReadOnlySpan<MatrixRow> rows)
        {
            var r = rows.ToArray();
            if (r.Length > 0 && r.All(x => x.IsNumber)) return Row(r.Select(x => x.Values[0]).ToArray());
            return FromRows(r.Select(x => x.Values).ToArray());
        }
        public static MatrixRow CreateRow(ReadOnlySpan<double> values) => new(values.ToArray());
        /// <summary>foreach liefert die Zeilen.</summary>
        public IEnumerator<MatrixRow> GetEnumerator() { for (int i = 0; i < Rows; i++) yield return GetRow(i); }

        /// <summary>Umwandeln von und nach Math.NET, zum Beispiel für A.ToMathNet().Evd().</summary>
        public Matrix<double> ToMathNet() => Matrix<double>.Build.DenseOfRowMajor(Rows, Cols, a);
        public static implicit operator Matrix(Matrix<double> m) { var r = new Matrix(m.RowCount, m.ColumnCount); m.ToRowMajorArray().CopyTo(r.a, 0); return r; }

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
        /// <summary>Vektoren passen überall, wo ein double[] erwartet wird.</summary>
        public static implicit operator double[](Matrix m) => m == null ? null : m.IsVector || m.Length == 0 ? m.ToArray()
            : throw new InvalidOperationException($"Hier wird ein Vektor gebraucht, keine {m.Rows}×{m.Cols}-Matrix");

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

        // ---- Zerlegungen (Math.NET) ----
        public double Det() { RequireSquare("Det"); return Rows == 0 ? 1 : ToMathNet().Determinant(); }

        /// <summary>Löst A·X = B (MATLAB: A \ B). Nicht quadratisch: kleinste Quadrate wie MATLAB (QR mit Spaltentausch).</summary>
        public Matrix Solve(Matrix b)
        {
            if (b.Rows != Rows) throw new ArgumentException($"Solve: B hat {b.Rows} Zeilen, A hat {Rows}");
            if (!IsSquare) return LeastSquares(b);
            if (Length == 0) return b.Clone();
            var lu = ToMathNet().LU();
            if (lu.U.Diagonal().AbsoluteMinimum() <= 1e-14 * Math.Max(NormInf(), 1e-300)) throw new InvalidOperationException("Matrix ist singulär");
            return lu.Solve(b.ToMathNet());
        }

        /// <summary>
        /// Householder-QR mit Spaltentausch (größte Restnorm zuerst). Überbestimmt: Ausgleichslösung; unterbestimmt oder
        /// rangdefizient: Basislösung mit höchstens Rang(A) Werten ungleich 0, wie MATLAB.
        /// </summary>
        private Matrix LeastSquares(Matrix b)
        {
            int m = Rows, n = Cols, k = Math.Min(m, n);
            Matrix q = Clone(), y = b.Clone();
            var perm = Enumerable.Range(0, n).ToArray();
            int r = 0;
            for (int j = 0; j < k; j++, r++)
            {
                int p = j; double best = -1;
                for (int c = j; c < n; c++) { double s = 0; for (int i = j; i < m; i++) s += q[i, c] * q[i, c]; if (s > best) { best = s; p = c; } }
                if (p != j) { for (int i = 0; i < m; i++) (q[i, j], q[i, p]) = (q[i, p], q[i, j]); (perm[j], perm[p]) = (perm[p], perm[j]); }
                double alpha = Math.Sqrt(best);
                if (alpha == 0) break;
                if (q[j, j] > 0) alpha = -alpha;
                var v = new double[m - j];
                for (int i = j; i < m; i++) v[i - j] = q[i, j];
                v[0] -= alpha;
                double vv = v.Sum(x => x * x);
                void Reflect(Matrix t, int c) { double d = 0; for (int i = j; i < m; i++) d += v[i - j] * t[i, c]; d *= 2 / vv; for (int i = j; i < m; i++) t[i, c] -= d * v[i - j]; }
                if (vv > 0) { for (int c = j; c < n; c++) Reflect(q, c); for (int c = 0; c < y.Cols; c++) Reflect(y, c); }
            }
            double tol = Math.Max(m, n) * (r > 0 ? Math.BitIncrement(Math.Abs(q[0, 0])) - Math.Abs(q[0, 0]) : 0);
            while (r > 0 && Math.Abs(q[r - 1, r - 1]) <= tol) r--;
            var x = new Matrix(n, y.Cols);
            for (int c = 0; c < y.Cols; c++)
                for (int i = r - 1; i >= 0; i--)
                {
                    double s = y[i, c];
                    for (int j = i + 1; j < r; j++) s -= q[i, j] * x[perm[j], c];
                    x[perm[i], c] = s / q[i, i];
                }
            return x;
        }

        public Matrix Inv() { RequireSquare("Inv"); return Solve(Eye(Rows)); }
        public int Rank() => Length == 0 ? 0 : ToMathNet().Rank();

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
        /// <summary>Eigenwerte (komplex), aufsteigend nach Realteil.</summary>
        public Complex[] Eig()
        {
            RequireSquare("Eig");
            if (Rows == 0) return Array.Empty<Complex>();
            if (!a.All(double.IsFinite)) throw new InvalidOperationException("Eig: Die Matrix enthält NaN oder unendliche Werte");
            // Balancieren verbessert die Genauigkeit bei stark unterschiedlich skalierten Einträgen (z. B. Begleitmatrizen)
            var h = Balance(this);
            // Reelle Eigenwerte bereinigen und sortieren
            double scale = Math.Max(1, h.NormInf());
            return h.ToMathNet().Evd().EigenValues.Select(z => Math.Abs(z.Imaginary) < 1e-10 * scale ? new Complex(z.Real, 0) : z)
                .OrderBy(z => z.Real).ThenBy(z => z.Imaginary).ToArray();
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
