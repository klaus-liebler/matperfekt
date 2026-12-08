// Zustandsraum-Werkzeuge (wie ss2ss, canon, minreal, balreal, hsvd, balred, initial in MATLAB) und die übrigen
// Diskretisierungen (c2d mit foh, matched, prewarp; d2d). Formeln:
//  - Modalform: reelle Blockdiagonale aus den Eigenvektoren, ein komplexes Paar σ ± jω als Block [σ ω; −ω σ] (MATLAB).
//  - Begleitform: x = Ctrb·z, das charakteristische Polynom steht in der letzten Spalte von A (MATLAB "companion").
//  - Minreal: orthonormale Krylov-Basen des steuerbaren und danach des beobachtbaren Unterraums (Gram-Schmidt zweimal).
//  - Balreal: Laub (1987): Wc = Rcᵀ·Rc, Wo = Roᵀ·Ro, Ro·Rcᵀ = U·Σ·Vᵀ, T = Σ^(−1/2)·Uᵀ·Ro, T⁻¹ = Rcᵀ·V·Σ^(−1/2).
//  - foh: e^(F·T) mit F = [A B 0; 0 0 I/T; 0 0 0] (Franklin/Powell), Bd = Γ1 + Φ·Γ2 − Γ2, Dd = D + C·Γ2.
//  - matched: Pole und endliche Nullstellen nach z = e^(sT), Nullstellen im Unendlichen bis auf eine nach z = −1,
//    Verstärkung bei s = 0 (bei Polen oder Nullstellen dort bei einer kleinen Frequenz) gleich.
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace MatPerfekt.Scripting
{
    /// <summary>Balancierte Realisierung: System, Hankel-Singulärwerte G (absteigend) und Transformation z = T·x (Ti = T⁻¹).</summary>
    public sealed record BalrealResult(Ss Sys, double[] G, Matrix T, Matrix Ti)
    {
        public static implicit operator Ss(BalrealResult r) => r.Sys;
    }

    public static partial class Script
    {
        /// <summary>Zustandstransformation z = T·x (wie ss2ss): A' = T·A·T⁻¹, B' = T·B, C' = C·T⁻¹, D' = D.</summary>
        public static Ss Ss2ss(Lti sys, Matrix t)
        {
            var s = sys.ToSs();
            if (!t.IsSquare || t.Rows != s.Order) throw new ArgumentException($"Ss2ss: T muss {s.Order}×{s.Order} sein, nicht {t.Rows}×{t.Cols}");
            if (Rank(t) < s.Order) throw new ArgumentException("Ss2ss: T ist singulär");
            var ti = t.Inv();
            return new Ss(t * s.A * ti, t * s.B, s.C * ti, s.D, s.Ts) { Name = s.Name, InputDelay = s.InputDelay, InputName = s.InputName, OutputName = s.OutputName };
        }

        /// <summary>Kanonische Form (wie canon): "modal" (Eigenwerte auf der Diagonale, komplexe Paare als 2×2-Blöcke) oder "companion" (Begleitform, ein Eingang).</summary>
        public static Ss Canon(Lti sys, string type = "modal") => Canon(sys, type, out _);
        /// <summary>Kanonische Form mit der Transformation z = T·x.</summary>
        public static Ss Canon(Lti sys, string type, out Matrix t)
        {
            var s = sys.ToSs();
            int n = s.Order;
            switch ((type ?? "modal").ToLowerInvariant())
            {
                case "modal":
                {
                    var (vc, _) = EigVectors(s.A);
                    var eig = EigOf(s.A, vc);
                    bool Pair(Complex e) => Math.Abs(e.Imaginary) > 1e-9 * Math.Max(1, Complex.Abs(e));
                    var v = new Matrix(n, n);
                    var am = new Matrix(n, n); // die Modalform genau, ohne Rundungsreste außerhalb der Blöcke
                    int col = 0;
                    for (int j = 0; j < n && col < n; j++)
                    {
                        var e = eig[j];
                        if (Pair(e) && e.Imaginary < 0) continue; // das Paar steht beim Eigenwert mit positivem Imaginärteil
                        for (int i = 0; i < n; i++)
                        {
                            v[i, col] = vc[i, j].Real;
                            if (Pair(e)) v[i, col + 1] = vc[i, j].Imaginary;
                        }
                        if (Pair(e) && col + 1 < n) { am[col, col] = am[col + 1, col + 1] = e.Real; am[col, col + 1] = e.Imaginary; am[col + 1, col] = -e.Imaginary; }
                        else if (col < n) am[col, col] = e.Real;
                        col += Pair(e) ? 2 : 1;
                    }
                    if (n > 0 && (col != n || SingularValues(v).Min() < 1e-10 * SingularValues(v).Max())) throw new ArgumentException("Canon: A hat zu wenige unabhängige Eigenvektoren (mehrfacher Eigenwert), die Modalform gibt es nicht");
                    t = n == 0 ? Matrix.Zeros(0, 0) : v.Inv();
                    var z = Ss2ss(s, t);
                    return new Ss(am, z.B, z.C, z.D, z.Ts) { Name = z.Name, InputDelay = z.InputDelay, InputName = z.InputName, OutputName = z.OutputName };
                }
                case "companion":
                {
                    if (s.Nu != 1) throw new ArgumentException($"Canon: Die Begleitform braucht einen Eingang, das System hat {s.Nu}");
                    var c = Ctrb(s.A, s.B);
                    if (Rank(c) < n) throw new ArgumentException("Canon: (A, B) ist nicht steuerbar, die Begleitform gibt es nicht (vorher Minreal)");
                    t = c.Inv();
                    // genau: Einsen unter der Diagonale, −a_k in der letzten Spalte, B = e1, C·Ctrb
                    var p = Poly.Char(s.A);
                    var ac = new Matrix(n, n); var bc = new Matrix(n, 1);
                    for (int i = 0; i < n; i++) { if (i > 0) ac[i, i - 1] = 1; ac[i, n - 1] = -p[n - i]; }
                    if (n > 0) bc[0, 0] = 1;
                    return new Ss(ac, bc, s.C * c, s.D, s.Ts) { Name = s.Name, InputDelay = s.InputDelay, InputName = s.InputName, OutputName = s.OutputName };
                }
                default: throw new ArgumentException($"Canon: Form \"{type}\" gibt es nicht (\"modal\" oder \"companion\")");
            }
        }

        /// <summary>Eigenwerte in der Reihenfolge der Spalten von EigVectors (aus A·v = λ·v).</summary>
        private static Complex[] EigOf(Matrix a, MathNet.Numerics.LinearAlgebra.Matrix<Complex> v)
        {
            int n = a.Rows;
            var r = new Complex[n];
            for (int j = 0; j < n; j++)
            {
                // λ = vᴴ·A·v / vᴴ·v
                Complex num = 0, den = 0;
                for (int i = 0; i < n; i++)
                {
                    Complex av = 0;
                    for (int k = 0; k < n; k++) av += a[i, k] * v[k, j];
                    num += Complex.Conjugate(v[i, j]) * av; den += Complex.Conjugate(v[i, j]) * v[i, j];
                }
                r[j] = num / den;
            }
            return r;
        }

        /// <summary>
        /// Minimale Realisierung (wie minreal für ss): entfernt nicht steuerbare und nicht beobachtbare Zustände.
        /// tol: relative Schwelle, unter der eine neue Richtung als abhängig gilt.
        /// </summary>
        public static Ss Minreal(Ss sys, double tol = 1e-6)
        {
            var q = Krylov(sys.A, sys.B, tol);
            Matrix a = q.T * sys.A * q, b = q.T * sys.B, c = sys.C * q;
            var p = Krylov(a.T, c.T, tol);
            return new Ss(p.T * a * p, p.T * b, c * p, sys.D, sys.Ts) { Name = sys.Name, InputDelay = sys.InputDelay, InputName = sys.InputName, OutputName = sys.OutputName };
        }

        /// <summary>Orthonormale Basis von span{B, A·B, A²·B, …} als Spalten.</summary>
        private static Matrix Krylov(Matrix a, Matrix b, double tol)
        {
            int n = a.Rows;
            var basis = new List<double[]>();
            var block = Enumerable.Range(0, b.Cols).Select(j => Enumerable.Range(0, n).Select(i => b[i, j]).ToArray()).ToList();
            while (block.Count > 0 && basis.Count < n)
            {
                var next = new List<double[]>();
                foreach (var v0 in block)
                {
                    var v = (double[])v0.Clone();
                    double norm0 = Math.Sqrt(v.Sum(x => x * x));
                    if (norm0 == 0) continue;
                    for (int pass = 0; pass < 2; pass++)
                        foreach (var q in basis) { double d = 0; for (int i = 0; i < n; i++) d += q[i] * v[i]; for (int i = 0; i < n; i++) v[i] -= d * q[i]; }
                    double norm = Math.Sqrt(v.Sum(x => x * x));
                    if (norm <= tol * norm0 || basis.Count == n) continue;
                    for (int i = 0; i < n; i++) v[i] /= norm;
                    basis.Add(v);
                    var av = new double[n];
                    for (int i = 0; i < n; i++) for (int k = 0; k < n; k++) av[i] += a[i, k] * v[k];
                    next.Add(av);
                }
                block = next;
            }
            var m = new Matrix(n, basis.Count);
            for (int j = 0; j < basis.Count; j++) for (int i = 0; i < n; i++) m[i, j] = basis[j][i];
            return m;
        }

        /// <summary>Hankel-Singulärwerte (wie hsvd), absteigend: wie stark jeder Zustand zwischen Eingang und Ausgang wirkt.</summary>
        public static double[] Hsvd(Lti sys) => Balreal(sys).G;

        /// <summary>Balancierte Realisierung (wie balreal): Steuerbarkeits- und Beobachtbarkeits-Gramsche gleich und diagonal (G).</summary>
        public static BalrealResult Balreal(Lti sys)
        {
            var s = sys.ToSs();
            Matrix wc = Gram(s, "c"), wo = Gram(s, "o");
            Matrix rc, ro;
            try { rc = Chol((wc + wc.T) / 2); ro = Chol((wo + wo.T) / 2); }
            catch (ArgumentException) { throw new ArgumentException("Balreal: Das System ist nicht minimal (nicht steuerbare oder nicht beobachtbare Zustände), vorher Minreal"); }
            var (u, sg, v) = Svd(ro * rc.T);
            int n = s.Order;
            var g = Enumerable.Range(0, n).Select(i => sg[i, i]).ToArray();
            var isq = Matrix.Diag(g.Select(x => 1 / Math.Sqrt(x)).ToArray());
            Matrix t = isq * u.T * ro, ti = rc.T * v * isq;
            var b = new Ss(t * s.A * ti, t * s.B, s.C * ti, s.D, s.Ts) { Name = s.Name, InputDelay = s.InputDelay, InputName = s.InputName, OutputName = s.OutputName };
            return new BalrealResult(b, g, t, ti);
        }

        /// <summary>Modellreduktion (wie balred, Abschneiden): behält die order Zustände mit den größten Hankel-Singulärwerten.</summary>
        public static Ss Balred(Lti sys, int order)
        {
            var r = Balreal(sys);
            int n = r.Sys.Order;
            if (order < 0 || order > n) throw new ArgumentException($"Balred: Ordnung {order} geht nicht (0 bis {n})");
            var s = r.Sys;
            return new Ss(s.A.Sub(0, 0, order, order), s.B.Sub(0, 0, order, s.Nu), s.C.Sub(0, 0, s.Ny, order), s.D, s.Ts)
                { Name = s.Name, InputDelay = s.InputDelay, InputName = s.InputName, OutputName = s.OutputName };
        }

        /// <summary>Antwort auf den Anfangszustand x0 ohne Eingang (wie initial), ohne Diagramm.</summary>
        public static Response InitialResponse(Lti sys, double[] x0, double tFinal = 0)
        {
            var s = sys as Ss ?? throw new ArgumentException("Initial: braucht ein Zustandsmodell (Ss), bei einer Übertragungsfunktion sind die Zustände nicht festgelegt");
            if (x0.Length != s.Order) throw new ArgumentException($"Initial: x0 braucht {s.Order} Werte, nicht {x0.Length}");
            var t = DefaultTime(s, tFinal);
            return new Response(t, Run(s, t, new double[t.Length], Matrix.Column(x0)));
        }

        /// <summary>Antwort auf den Anfangszustand x0 (wie initial) in das aktuelle Diagramm.</summary>
        public static Response Initial(Lti sys, double[] x0, double tFinal = 0)
        {
            var r = InitialResponse(sys, x0, tFinal);
            Plot(r.T, r.Y, Label(sys, 0, 1), sys.IsDiscrete ? "stairs" : null);
            Labels(title: "Antwort auf den Anfangszustand", xlabel: "t in s", ylabel: "Amplitude");
            return r;
        }

        /// <summary>Neue Abtastzeit für ein zeitdiskretes System (wie d2d): über das zeitkontinuierliche ("zoh" oder "tustin").</summary>
        public static Lti D2d(Lti sys, double ts, string method = "zoh")
        {
            if (!sys.IsDiscrete) throw new ArgumentException("D2d: das System ist zeitkontinuierlich (C2d nehmen)");
            if (!(ts > 0)) throw new ArgumentException("D2d: Abtastzeit muss > 0 sein");
            var r = C2d(D2c(sys, method), ts, method);
            r.Name = sys.Name;
            return r;
        }

        /// <summary>Diskretisierung mit Rampen-Halteglied (foh, wie c2d(…, "foh")).</summary>
        private static Ss C2dFoh(Ss s, double ts)
        {
            int n = s.Order, m = s.Nu;
            var f = Matrix.Zeros(n + 2 * m, n + 2 * m);
            f.SetSub(0, 0, s.A * ts); f.SetSub(0, n, s.B * ts); f.SetSub(n, n + m, Matrix.Eye(m));
            var e = f.Expm();
            Matrix phi = e.Sub(0, 0, n, n), g1 = e.Sub(0, n, n, m), g2 = e.Sub(0, n + m, n, m);
            return new Ss(phi, g1 + phi * g2 - g2, s.C, s.D + s.C * g2, ts);
        }

        /// <summary>Pol-Nullstellen-Zuordnung (matched): z = e^(sT), Nullstellen im Unendlichen bis auf eine nach z = −1.</summary>
        private static Tf C2dMatched(Tf g, double ts)
        {
            var zs = Zero(g); var ps = Pole(g);
            int excess = ps.Length - zs.Length;
            if (excess < 0) throw new ArgumentException("C2d: \"matched\" geht nur für Systeme mit nicht mehr Nullstellen als Polen");
            var zz = zs.Select(z => Complex.Exp(z * ts)).Concat(Enumerable.Repeat(new Complex(-1, 0), Math.Max(0, excess - 1))).ToArray();
            var pz = ps.Select(p => Complex.Exp(p * ts)).ToArray();
            double[] num = Poly.FromRoots(zz), den = Poly.FromRoots(pz);
            // Verstärkung bei s = 0 ↔ z = 1; liegt dort ein Pol oder eine Nullstelle, bei ω = 0,01/T
            bool atZero = zs.Concat(ps).Any(r => Complex.Abs(r) < 1e-12);
            Complex sv = atZero ? new Complex(0, 0.01 / ts) : 0, zv = Complex.Exp(sv * ts);
            double k = Complex.Abs(Poly.Eval(g.Num, sv) / Poly.Eval(g.Den, sv)) / Complex.Abs(Poly.Eval(num, zv) / Poly.Eval(den, zv));
            if ((Poly.Eval(g.Num, sv) / Poly.Eval(g.Den, sv) / (Poly.Eval(num, zv) / Poly.Eval(den, zv))).Real < 0) k = -k;
            return new Tf(Poly.Scale(num, k), den, ts);
        }
    }
}
