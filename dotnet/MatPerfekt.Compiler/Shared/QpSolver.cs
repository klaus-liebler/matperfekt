// Gemeinsamer Rechenkern (Skript-API und Simulationskern übersetzen diese Datei beide, siehe MatPerfekt.ScriptApi.csproj):
// streng konvexe quadratische Programme min ½·x'·H·x + f'·x unter N_i'·x ≥ d_i (die ersten meq als Gleichungen).
// Duales Verfahren mit aktiver Menge nach Goldfarb und Idnani (1983): startet im unbeschränkten Minimum und nimmt verletzte
// Nebenbedingungen nacheinander auf, ein zulässiger Startpunkt ist nicht nötig. Nur Felder, keine Matrix-Klasse.
#nullable enable
using System;
using System.Collections.Generic;

namespace MatPerfekt.Numerics
{
    internal static class QpSolver
    {
        /// <summary>Status: 1 gelöst, −2 unzulässig, −3 H nicht positiv definit, −4 zu viele Schritte.</summary>
        public readonly record struct Result(double[] X, double[] Lambda, int Status, int Iterations);

        /// <param name="h">n×n, symmetrisch positiv definit</param>
        /// <param name="normals">Zeilen N_i (je n Werte)</param>
        /// <param name="meq">die ersten meq Nebenbedingungen sind Gleichungen</param>
        public static Result Solve(double[,] h, double[] f, IReadOnlyList<double[]> normals, IReadOnlyList<double> d, int meq = 0)
        {
            int n = f.Length, mc = normals.Count;
            var hinv = InverseSpd(h);
            if (hinv == null) return new Result(new double[n], new double[mc], -3, 0);
            var x = new double[n];
            for (int i = 0; i < n; i++) { double s = 0; for (int j = 0; j < n; j++) s -= hinv[i, j] * f[j]; x[i] = s; }
            var active = new List<int>(); var u = new List<double>();
            var sign = new double[mc];
            for (int c = 0; c < mc; c++) sign[c] = 1;
            double nmax = 0, xmax = 0;
            foreach (var v in normals) foreach (var e in v) nmax = Math.Max(nmax, Math.Abs(e));
            foreach (var e in x) xmax = Math.Max(xmax, Math.Abs(e));
            double scale = 1 + nmax * (1 + xmax), tol = 1e-10 * scale;
            int iter = 0, limit = 50 * (mc + n) + 100;
            var isActive = new bool[mc];

            double Slack(int c) { var v = normals[c]; double s = 0; for (int i = 0; i < n; i++) s += v[i] * x[i]; return sign[c] * (s - d[c]); }
            double NormalAt(int c, int i) => sign[c] * normals[c][i];

            while (true)
            {
                if (++iter > limit) return new Result(x, Multipliers(), -4, iter);
                int p = -1;
                for (int c = 0; c < meq && p < 0; c++)
                    if (!isActive[c]) { sign[c] = 1; sign[c] = Slack(c) <= 0 ? 1 : -1; p = c; }
                if (p < 0)
                {
                    double worst = -tol;
                    for (int c = meq; c < mc; c++)
                    {
                        if (isActive[c]) continue;
                        double nn = 0; foreach (var e in normals[c]) nn += e * e;
                        double s = Slack(c) / Math.Max(1, Math.Sqrt(nn));
                        if (s < worst) { worst = s; p = c; }
                    }
                }
                if (p < 0) return new Result(x, Multipliers(), 1, iter);
                var np = new double[n];
                for (int i = 0; i < n; i++) np[i] = NormalAt(p, i);
                double uPlus = 0;
                while (true)
                {
                    if (++iter > limit) return new Result(x, Multipliers(), -4, iter);
                    var (z, r) = Directions(np);
                    double t1 = double.PositiveInfinity; int k = -1;
                    for (int j = 0; j < active.Count; j++)
                        if (active[j] >= meq && r[j] > 1e-14 && u[j] / r[j] < t1) { t1 = u[j] / r[j]; k = j; }
                    double zn = 0; for (int i = 0; i < n; i++) zn += z[i] * np[i];
                    double t2 = Math.Abs(zn) <= 1e-14 * scale ? double.PositiveInfinity : -Slack(p) / zn;
                    double t = Math.Min(t1, t2);
                    if (double.IsPositiveInfinity(t)) return new Result(x, Multipliers(), -2, iter);
                    for (int j = 0; j < active.Count; j++) u[j] -= t * r[j];
                    uPlus += t;
                    if (double.IsPositiveInfinity(t2)) { isActive[active[k]] = false; active.RemoveAt(k); u.RemoveAt(k); continue; }
                    for (int i = 0; i < n; i++) x[i] += t * z[i];
                    if (t == t2) { active.Add(p); u.Add(uPlus); isActive[p] = true; break; }
                    isActive[active[k]] = false; active.RemoveAt(k); u.RemoveAt(k);
                }
            }

            double[] Multipliers()
            {
                var lam = new double[mc];
                for (int j = 0; j < active.Count; j++) lam[active[j]] = u[j] * sign[active[j]];
                return lam;
            }

            // Primalrichtung z = H*·np und Dualrichtung r = N*·np zur aktiven Menge mit den Normalen N (n×q):
            // H* = H⁻¹ − H⁻¹N(N'H⁻¹N)⁻¹N'H⁻¹, N* = (N'H⁻¹N)⁻¹N'H⁻¹
            (double[] z, double[] r) Directions(double[] v)
            {
                int q = active.Count;
                var hv = new double[n];
                for (int i = 0; i < n; i++) { double s = 0; for (int j = 0; j < n; j++) s += hinv[i, j] * v[j]; hv[i] = s; }
                if (q == 0) return (hv, Array.Empty<double>());
                var hin = new double[n, q];
                for (int a = 0; a < q; a++)
                    for (int i = 0; i < n; i++) { double s = 0; for (int j = 0; j < n; j++) s += hinv[i, j] * NormalAt(active[a], j); hin[i, a] = s; }
                var g = new double[q, q];
                for (int a = 0; a < q; a++) for (int b = 0; b < q; b++) { double s = 0; for (int i = 0; i < n; i++) s += NormalAt(active[a], i) * hin[i, b]; g[a, b] = s; }
                var rhs = new double[q];
                for (int a = 0; a < q; a++) { double s = 0; for (int i = 0; i < n; i++) s += hin[i, a] * v[i]; rhs[a] = s; }
                var r = SolveSpd(g, rhs) ?? SolveGeneral(g, rhs);
                var z = new double[n];
                for (int i = 0; i < n; i++) { double s = hv[i]; for (int a = 0; a < q; a++) s -= hin[i, a] * r[a]; z[i] = s; }
                return (z, r);
            }
        }

        /// <summary>Inverse einer symmetrisch positiv definiten Matrix über Cholesky; null, wenn sie das nicht ist.</summary>
        public static double[,]? InverseSpd(double[,] a)
        {
            int n = a.GetLength(0);
            var l = Cholesky(a);
            if (l == null) return null;
            var inv = new double[n, n];
            for (int c = 0; c < n; c++)
            {
                var e = new double[n]; e[c] = 1;
                var x = CholSolve(l, e);
                for (int i = 0; i < n; i++) inv[i, c] = x[i];
            }
            for (int i = 0; i < n; i++) for (int j = 0; j < i; j++) inv[i, j] = inv[j, i] = (inv[i, j] + inv[j, i]) / 2;
            return inv;
        }

        private static double[,]? Cholesky(double[,] a)
        {
            int n = a.GetLength(0);
            double amax = 0;
            for (int i = 0; i < n; i++) amax = Math.Max(amax, Math.Abs(a[i, i]));
            var l = new double[n, n];
            for (int j = 0; j < n; j++)
            {
                double s = (a[j, j] + a[j, j]) / 2;
                for (int k = 0; k < j; k++) s -= l[j, k] * l[j, k];
                if (!(s > 1e-14 * Math.Max(1, amax))) return null;
                l[j, j] = Math.Sqrt(s);
                for (int i = j + 1; i < n; i++)
                {
                    double v = (a[i, j] + a[j, i]) / 2;
                    for (int k = 0; k < j; k++) v -= l[i, k] * l[j, k];
                    l[i, j] = v / l[j, j];
                }
            }
            return l;
        }

        private static double[] CholSolve(double[,] l, double[] b)
        {
            int n = b.Length;
            var y = new double[n];
            for (int i = 0; i < n; i++) { double s = b[i]; for (int k = 0; k < i; k++) s -= l[i, k] * y[k]; y[i] = s / l[i, i]; }
            var x = new double[n];
            for (int i = n - 1; i >= 0; i--) { double s = y[i]; for (int k = i + 1; k < n; k++) s -= l[k, i] * x[k]; x[i] = s / l[i, i]; }
            return x;
        }

        private static double[]? SolveSpd(double[,] a, double[] b)
        {
            var l = Cholesky(a);
            return l == null ? null : CholSolve(l, b);
        }

        /// <summary>Gauß mit Spaltenpivot (Ersatz, falls die aktiven Normalen fast abhängig sind).</summary>
        public static double[] SolveGeneral(double[,] a0, double[] b0)
        {
            int n = b0.Length;
            var a = (double[,])a0.Clone(); var b = (double[])b0.Clone();
            for (int c = 0; c < n; c++)
            {
                int p = c;
                for (int i = c + 1; i < n; i++) if (Math.Abs(a[i, c]) > Math.Abs(a[p, c])) p = i;
                if (a[p, c] == 0) continue;
                if (p != c) { for (int j = 0; j < n; j++) (a[c, j], a[p, j]) = (a[p, j], a[c, j]); (b[c], b[p]) = (b[p], b[c]); }
                for (int i = c + 1; i < n; i++) { double m = a[i, c] / a[c, c]; for (int j = c; j < n; j++) a[i, j] -= m * a[c, j]; b[i] -= m * b[c]; }
            }
            var x = new double[n];
            for (int i = n - 1; i >= 0; i--) { double s = b[i]; for (int j = i + 1; j < n; j++) s -= a[i, j] * x[j]; x[i] = a[i, i] == 0 ? 0 : s / a[i, i]; }
            return x;
        }
    }
}
