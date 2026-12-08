// Quadratische Programme wie quadprog: min ½·x'·H·x + f'·x mit A·x ≤ b, Aeq·x = beq, lb ≤ x ≤ ub.
// Rechenkern: Shared/QpSolver.cs (Goldfarb-Idnani), den auch MPC und der Block „MPC-Regler“ nutzen.
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;
using MatPerfekt.Numerics;

namespace MatPerfekt.Scripting
{
    /// <summary>Ergebnis von Quadprog: Lösung, Zielfunktionswert, Status und Lagrange-Multiplikatoren (≥ 0 für Ungleichungen).</summary>
    public sealed record QpResult(double[] X, double Fval, int ExitFlag, int Iterations, double[] LambdaIneq, double[] LambdaEq, double[] LambdaLower, double[] LambdaUpper)
    {
        /// <summary>1: Lösung gefunden, −2: keine zulässige Lösung (Nebenbedingungen widersprechen sich).</summary>
        public bool Success => ExitFlag == 1;
        public override string ToString() => Success
            ? $"x = [{string.Join(", ", X.Select(Script.Num))}], fval = {Script.Num(Fval)}"
            : "Quadprog: keine zulässige Lösung";
    }

    public static partial class Script
    {
        /// <summary>
        /// Quadratisches Programm wie quadprog(H, f, A, b, Aeq, beq, lb, ub): min ½·x'·H·x + f'·x unter A·x ≤ b, Aeq·x = beq,
        /// lb ≤ x ≤ ub (null: entfällt; ±Infinity in lb/ub: keine Schranke). H symmetrisch und positiv definit.
        /// Verfahren: dual mit aktiver Menge (Goldfarb-Idnani), exakt bis auf Rundung. Lambda wie MATLAB:
        /// H·x + f + A'·λineq + Aeq'·λeq − λlower + λupper = 0.
        /// </summary>
        public static QpResult Quadprog(Matrix h, double[] f, Matrix a = null, double[] b = null, Matrix aeq = null, double[] beq = null, double[] lb = null, double[] ub = null)
        {
            if (h == null || !h.IsSquare) throw new ArgumentException("Quadprog: H muss quadratisch sein");
            int n = h.Rows;
            f ??= new double[n];
            if (f.Length != n) throw new ArgumentException($"Quadprog: f braucht {n} Werte");
            int mi = a?.Rows ?? 0, me = aeq?.Rows ?? 0;
            if (a != null && (a.Cols != n || b == null || b.Length != mi)) throw new ArgumentException($"Quadprog: A braucht {n} Spalten und b {mi} Werte");
            if (aeq != null && (aeq.Cols != n || beq == null || beq.Length != me)) throw new ArgumentException($"Quadprog: Aeq braucht {n} Spalten und beq {me} Werte");
            if (lb != null && lb.Length != n || ub != null && ub.Length != n) throw new ArgumentException($"Quadprog: lb und ub brauchen je {n} Werte");
            if (lb != null && ub != null && lb.Zip(ub).Any(p => p.First > p.Second)) throw new ArgumentException("Quadprog: lb > ub");

            // Alle Nebenbedingungen als N_i'·x ≥ d_i, Gleichungen zuerst
            var normals = new List<double[]>(); var d = new List<double>(); var kind = new List<(char K, int I)>();
            for (int i = 0; i < me; i++) { normals.Add(aeq.GetRow(i)); d.Add(beq[i]); kind.Add(('e', i)); }
            for (int i = 0; i < mi; i++) { normals.Add(a.GetRow(i).Select(v => -v).ToArray()); d.Add(-b[i]); kind.Add(('i', i)); }
            for (int i = 0; i < n; i++)
            {
                if (lb != null && !double.IsNegativeInfinity(lb[i])) { var e = new double[n]; e[i] = 1; normals.Add(e); d.Add(lb[i]); kind.Add(('l', i)); }
                if (ub != null && !double.IsPositiveInfinity(ub[i])) { var e = new double[n]; e[i] = -1; normals.Add(e); d.Add(-ub[i]); kind.Add(('u', i)); }
            }
            var H = new double[n, n];
            for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) H[i, j] = (h[i, j] + h[j, i]) / 2;
            var r = QpSolver.Solve(H, f, normals, d, me);
            if (r.Status == -3) throw new ArgumentException("Quadprog: H muss positiv definit sein (dieses Verfahren löst nur streng konvexe Probleme)");
            if (r.Status == -4) throw new InvalidOperationException("Quadprog: zu viele Schritte (numerische Probleme?)");

            var lamIneq = new double[mi]; var lamEq = new double[me]; var lamL = new double[n]; var lamU = new double[n];
            for (int c = 0; c < kind.Count; c++)
            {
                var (K, I) = kind[c];
                double l = r.Lambda[c];
                switch (K)
                {
                    case 'e': lamEq[I] = -l; break;
                    case 'i': lamIneq[I] = l; break;
                    case 'l': lamL[I] = l; break;
                    case 'u': lamU[I] = l; break;
                }
            }
            double fval = 0;
            for (int i = 0; i < n; i++) { fval += f[i] * r.X[i]; for (int j = 0; j < n; j++) fval += 0.5 * r.X[i] * H[i, j] * r.X[j]; }
            return r.Status == 1
                ? new QpResult(r.X, fval, 1, r.Iterations, lamIneq, lamEq, lamL, lamU)
                : new QpResult(r.X, double.NaN, -2, r.Iterations, lamIneq, lamEq, lamL, lamU);
        }
    }
}
