// Zustandsraum-Entwurf (wie place, lqe, dlqe, gram in MATLAB). Place legt Pole mit mehreren Eingängen robust nach
// Kautsky, Nichols und Van Dooren (1985, Verfahren 0) fest; Acker (Control.cs) bleibt für einen Eingang.
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;
using CMatrix = MathNet.Numerics.LinearAlgebra.Matrix<System.Numerics.Complex>;
using CVector = MathNet.Numerics.LinearAlgebra.Vector<System.Numerics.Complex>;

namespace MatPerfekt.Scripting
{
    public static partial class Script
    {
        /// <summary>
        /// Zustandsrückführung u = −K·x, die die Pole von A − B·K auf poles legt (wie place). Mit mehreren Eingängen ist K
        /// nicht eindeutig: gewählt werden Eigenvektoren, die möglichst senkrecht aufeinander stehen (robust gegen
        /// Parameterfehler, Kautsky/Nichols/Van Dooren). Komplexe Pole paarweise konjugiert; ein Pol höchstens so oft wie
        /// B Spalten hat.
        /// </summary>
        public static Matrix Place(Matrix a, Matrix b, IEnumerable<Complex> poles)
        {
            if (a == null || b == null || poles == null) throw new ArgumentNullException();
            int n = a.Rows, m = b.Cols;
            if (!a.IsSquare) throw new ArgumentException($"Place: A muss quadratisch sein ({a.Rows}×{a.Cols})");
            if (b.Rows != n) throw new ArgumentException($"Place: B muss {n} Zeilen haben");
            var p = poles.ToArray();
            if (p.Length != n) throw new ArgumentException($"Place: {n} Pole nötig, {p.Length} angegeben");
            var pairs = PairPoles(p);
            if (Rank(b) < m) throw new ArgumentException("Place: B hat nicht vollen Spaltenrang");
            if (!Steuerbar(a, b)) throw new ArgumentException("Place: (A, B) ist nicht steuerbar");
            foreach (var g in p.GroupBy(z => z, new NearComplex()))
                if (g.Count() > m) throw new ArgumentException($"Place: Pol {Num(g.Key)} kommt {g.Count()}-mal vor, höchstens {m}-mal möglich (Spalten von B)");

            var A = CMatrix.Build.DenseOfArray(ToComplex(a.ToMathNet().ToArray()));
            var qr = b.ToMathNet().QR(MathNet.Numerics.LinearAlgebra.Factorization.QRMethod.Full);
            var U0 = qr.Q.SubMatrix(0, n, 0, m); var U1 = qr.Q.SubMatrix(0, n, m, n - m);
            var Z = qr.R.SubMatrix(0, m, 0, m);
            var u1 = CMatrix.Build.DenseOfArray(ToComplex(U1.ToArray()));

            // Für jeden Pol: Basis S_j der zulässigen Eigenvektoren (Kern von U1'·(A − λ_j·I))
            var S = new CMatrix[n];
            for (int j = 0; j < n; j++)
            {
                if (m == n) { S[j] = CMatrix.Build.DenseIdentity(n); continue; }
                var M = u1.ConjugateTranspose() * (A - p[j] * CMatrix.Build.DenseIdentity(n));
                var q = M.ConjugateTranspose().QR(MathNet.Numerics.LinearAlgebra.Factorization.QRMethod.Full).Q;
                S[j] = q.SubMatrix(0, n, n - m, m);
            }
            // Start: je Pol eine andere Basisspalte (mehrfache Pole brauchen verschiedene Eigenvektoren)
            var X = CMatrix.Build.Dense(n, n);
            foreach (var (j, partner) in pairs)
            {
                int k = 0; foreach (var (jj, _) in pairs) { if (jj == j) break; if (new NearComplex().Equals(p[jj], p[j])) k++; }
                CVector x;
                if (partner < 0) x = Realize(S[j].Column(k % m));
                else
                {
                    // Konjugiertes Paar: x und x̄ müssen unabhängig sein, also kein reeller Vektor (der Raum kann einen enthalten)
                    var w = CVector.Build.Dense(m, i => (i + k) % 2 == 0 ? Complex.One : Complex.ImaginaryOne);
                    x = S[j] * w;
                }
                X.SetColumn(j, x / x.L2Norm());
                if (partner >= 0) X.SetColumn(partner, X.Column(j).Conjugate());
            }
            // Verfahren 0: jede Spalte nacheinander senkrecht zu den übrigen stellen, im zulässigen Raum
            double last = 0;
            for (int sweep = 0; sweep < 100; sweep++)
            {
                foreach (var (j, partner) in pairs)
                {
                    // Der Partner zählt mit: x senkrecht zu x̄ hält das Paar unabhängig
                    var others = Enumerable.Range(0, n).Where(i => i != j).ToArray();
                    CVector y;
                    if (others.Length == 0) y = X.Column(j);
                    else
                    {
                        var O = CMatrix.Build.DenseOfColumnVectors(others.Select(X.Column));
                        var qo = O.QR(MathNet.Numerics.LinearAlgebra.Factorization.QRMethod.Full).Q;
                        y = qo.Column(n - 1);
                    }
                    var x = S[j] * (S[j].ConjugateTranspose() * y);
                    if (partner < 0) x = Realize(x);
                    if (x.L2Norm() < 1e-12) continue;
                    X.SetColumn(j, x / x.L2Norm());
                    if (partner >= 0) X.SetColumn(partner, X.Column(j).Conjugate());
                }
                double det = X.Determinant().Magnitude;
                if (sweep > 0 && Math.Abs(det - last) <= 1e-10 * Math.Max(det, 1e-300)) break;
                last = det;
            }
            // A − B·K = X·Λ·X⁻¹ → K = Z⁻¹·U0'·(A − X·Λ·X⁻¹)
            var lambda = CMatrix.Build.DenseOfDiagonalArray(p);
            var target = X * lambda * X.Inverse();
            var rhs = CMatrix.Build.DenseOfArray(ToComplex(U0.Transpose().ToArray())) * (A - target);
            var K = CMatrix.Build.DenseOfArray(ToComplex(Z.ToArray())).Solve(rhs);
            var k2 = new Matrix(m, n);
            for (int i = 0; i < m; i++) for (int j = 0; j < n; j++) k2[i, j] = K[i, j].Real;
            return k2;
        }

        /// <summary>Steuerbarkeit nach Hautus (PBH): Rang [A − λI, B] = n für jeden Eigenwert λ von A. Anders als der Rang der
        /// Steuerbarkeitsmatrix bleibt das bei schlecht skalierten, steifen Systemen zuverlässig (Potenzen von A fallen weg).</summary>
        private static bool Steuerbar(Matrix a, Matrix b)
        {
            int n = a.Rows, m = b.Cols;
            var A = a.ToMathNet();
            var eig = A.Evd().EigenValues;
            var B = CMatrix.Build.DenseOfArray(ToComplex(b.ToMathNet().ToArray()));
            var Ac = CMatrix.Build.DenseOfArray(ToComplex(A.ToArray()));
            double scale = Math.Max(A.L2Norm(), b.ToMathNet().L2Norm());
            foreach (var lam in eig)
            {
                var M = CMatrix.Build.Dense(n, n + m);
                M.SetSubMatrix(0, 0, Ac - lam * CMatrix.Build.DenseIdentity(n));
                M.SetSubMatrix(0, n, B);
                var sv = M.Svd(false).S;
                if (sv[n - 1].Magnitude <= 1e3 * (n + m) * 2.220446049250313e-16 * Math.Max(scale, Complex.Abs(lam))) return false;
            }
            return true;
        }

        public static Matrix Place(Matrix a, Matrix b, double[] poles) => Place(a, b, poles.Select(v => new Complex(v, 0)));

        /// <summary>Reeller Vektor aus einem komplexen: Real- oder Imaginärteil, was größer ist</summary>
        private static CVector Realize(CVector x)
        {
            var re = x.Map(z => new Complex(z.Real, 0)); var im = x.Map(z => new Complex(z.Imaginary, 0));
            return re.L2Norm() >= im.L2Norm() ? re : im;
        }

        /// <summary>Pole paaren: (Index, Index des konjugierten Partners oder −1 für reelle Pole)</summary>
        private static List<(int J, int Partner)> PairPoles(Complex[] p)
        {
            var used = new bool[p.Length]; var result = new List<(int, int)>();
            double scale = Math.Max(1, p.Max(Complex.Abs));
            for (int i = 0; i < p.Length; i++)
            {
                if (used[i]) continue;
                used[i] = true;
                if (Math.Abs(p[i].Imaginary) <= 1e-12 * scale) { p[i] = new Complex(p[i].Real, 0); result.Add((i, -1)); continue; }
                int k = Enumerable.Range(0, p.Length).FirstOrDefault(j => !used[j] && Complex.Abs(p[j] - Complex.Conjugate(p[i])) <= 1e-9 * scale, -1);
                if (k < 0) throw new ArgumentException($"Place: Zum komplexen Pol {Num(p[i])} fehlt der konjugierte");
                used[k] = true; p[k] = Complex.Conjugate(p[i]);
                result.Add((i, k));
            }
            return result;
        }

        private sealed class NearComplex : IEqualityComparer<Complex>
        {
            public bool Equals(Complex x, Complex y) => Complex.Abs(x - y) <= 1e-9 * Math.Max(1, Complex.Abs(x));
            public int GetHashCode(Complex z) => 0;
        }

        private static Complex[,] ToComplex(double[,] v)
        {
            var c = new Complex[v.GetLength(0), v.GetLength(1)];
            for (int i = 0; i < v.GetLength(0); i++) for (int j = 0; j < v.GetLength(1); j++) c[i, j] = v[i, j];
            return c;
        }

        /// <summary>
        /// Kalman-Verstärkung des stetigen Beobachters (wie [L,P,E] = lqe(A,G,C,Q,R,N)): x̂' = A·x̂ + B·u + L·(y − C·x̂) für
        /// x' = A·x + B·u + G·w, y = C·x + v mit Kovarianzen Q (w), R (v), N (w, v). P: stationäre Fehlerkovarianz,
        /// E: Eigenwerte von A − L·C.
        /// </summary>
        public static (Matrix L, Matrix P, Complex[] E) Lqe(Matrix a, Matrix g, Matrix c, Matrix q, Matrix r, Matrix n = null)
        {
            var (P, K, E) = Care(a.T, c.T, g * q * g.T, r, n == null ? null : g * n);
            return (K.T, P, E);
        }

        /// <summary>
        /// Zeitdiskreter Kalman-Filter (wie [M,P,Z,E] = dlqe(A,G,C,Q,R)): Korrektur x̂[k|k] = x̂[k|k−1] + M·(y[k] − C·x̂[k|k−1]).
        /// P: Kovarianz vor, Z nach der Messung, E: Eigenwerte von A − A·M·C.
        /// </summary>
        public static (Matrix M, Matrix P, Matrix Z, Complex[] E) Dlqe(Matrix a, Matrix g, Matrix c, Matrix q, Matrix r)
        {
            var (P, _, _) = Dare(a.T, c.T, g * q * g.T, r);
            var M = P * c.T * Inv(c * P * c.T + r);
            var Z = P - M * c * P;
            return (M, P, (Z + Z.T) / 2, (a - a * M * c).Eig());
        }

        /// <summary>
        /// Gram-Matrix (wie gram(sys, "c") bzw. "o"): Steuerbarkeit A·Wc + Wc·A' + B·B' = 0, Beobachtbarkeit
        /// A'·Wo + Wo·A + C'·C = 0; zeitdiskret die Lyapunov-Gleichungen mit dlyap. Das System muss stabil sein.
        /// </summary>
        public static Matrix Gram(Lti sys, string type = "c")
        {
            var s = sys as Ss ?? Ss(sys);
            if (!IsStable(s)) throw new ArgumentException("Gram: Das System muss stabil sein");
            bool discrete = s.IsDiscrete;
            return (type ?? "c").ToLowerInvariant() switch
            {
                "c" => discrete ? Dlyap(s.A, s.B * s.B.T) : Lyap(s.A, s.B * s.B.T),
                "o" => discrete ? Dlyap(s.A.T, s.C.T * s.C) : Lyap(s.A.T, s.C.T * s.C),
                _ => throw new ArgumentException($"Gram: Typ \"{type}\" gibt es nicht (\"c\" oder \"o\")"),
            };
        }
    }
}
