// Weitere ODE-Löser wie in MATLAB: Ode23 (Bogacki-Shampine 3(2)), für steife Systeme Ode23s (Rosenbrock 2(3)) und
// Ode15s (NDF der Ordnung 1 bis 5 mit veränderlicher Ordnung nach Shampine und Reichelt, „The MATLAB ODE Suite“, 1997).
// Ode45 steht in Numerics.cs. Fehlermaß überall wie MATLAB: |Fehler_i| ≤ max(AbsTol, RelTol·|y_i|).
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;
using LA = MathNet.Numerics.LinearAlgebra;

namespace MatPerfekt.Scripting
{
    public static partial class Script
    {
        // ---------- gemeinsame Teile ----------

        /// <summary>Sammelt die Ausgabe: alle Schritte (mit refine Zwischenpunkten) oder genau die Zeiten in tspan</summary>
        private sealed class OdeOutput
        {
            private readonly double[] tspan; private readonly int refine; private readonly double dir; private int next = 1;
            public readonly List<double> T = new(); public readonly List<double[]> Y = new();
            public OdeOutput(string name, double[] tspan, double[] y0, int refine)
            {
                if (tspan == null || tspan.Length < 2) throw new ArgumentException($"{name}: tspan ist [Anfang, Ende] oder eine Folge von Ausgabezeiten");
                if (refine < 1) throw new ArgumentException($"{name}: refine muss mindestens 1 sein");
                dir = Math.Sign(tspan[^1] - tspan[0]);
                if (dir == 0) throw new ArgumentException($"{name}: Anfang und Ende von tspan sind gleich");
                for (int i = 1; i < tspan.Length; i++)
                    if (Math.Sign(tspan[i] - tspan[i - 1]) != dir) throw new ArgumentException($"{name}: tspan muss streng monoton sein");
                this.tspan = tspan; this.refine = refine;
                T.Add(tspan[0]); Y.Add((double[])y0.Clone());
            }
            /// <summary>Schritt von t nach tNew; interp(tq) liefert Zwischenwerte</summary>
            public void Step(double t, double tNew, double[] yNew, Func<double, double[]> interp)
            {
                if (tspan.Length > 2)
                {
                    while (next < tspan.Length && dir * (tspan[next] - tNew) <= 0)
                    {
                        double tq = tspan[next++];
                        T.Add(tq); Y.Add(tq == tNew ? (double[])yNew.Clone() : interp(tq));
                    }
                    return;
                }
                for (int i = 1; i < refine; i++) { double tq = t + (tNew - t) * i / refine; T.Add(tq); Y.Add(interp(tq)); }
                T.Add(tNew); Y.Add((double[])yNew.Clone());
            }
            public (double[] T, Matrix Y) Result() => (T.ToArray(), Matrix.FromRows(Y.ToArray()));
        }

        /// <summary>Fehler im Maß der Toleranz: ≤ 1 heißt eingehalten</summary>
        private static double TolNorm(double[] e, double[] a, double[] b, double relTol, double absTol)
        {
            double m = 0;
            for (int i = 0; i < e.Length; i++) m = Math.Max(m, Math.Abs(e[i]) / Math.Max(absTol, relTol * Math.Max(Math.Abs(a[i]), Math.Abs(b[i]))));
            return m;
        }

        /// <summary>Jacobi-Matrix ∂f/∂y durch Vorwärtsdifferenzen</summary>
        private static LA.Matrix<double> NumJacobian(Func<double, double[], double[]> f, double t, double[] y, double[] fy, double absTol, double relTol)
        {
            int n = y.Length; var J = LA.Matrix<double>.Build.Dense(n, n);
            var yp = (double[])y.Clone();
            for (int j = 0; j < n; j++)
            {
                double thresh = absTol / relTol;
                double del = Math.Sqrt(2.2e-16) * Math.Max(Math.Abs(y[j]), thresh);
                if (del == 0) del = 1e-8;
                yp[j] = y[j] + del; del = yp[j] - y[j];
                var fp = f(t, yp);
                for (int i = 0; i < n; i++) J[i, j] = (fp[i] - fy[i]) / del;
                yp[j] = y[j];
            }
            return J;
        }

        private static double[] Checked(string name, double[] v, int n)
        {
            if (v == null || v.Length != n) throw new ArgumentException($"{name}: f liefert {v?.Length ?? 0} statt {n} Werte");
            return v;
        }

        /// <summary>Kubische Hermite-Interpolation zwischen (t0, y0, f0) und (t1, y1, f1)</summary>
        private static double[] Hermite(double t0, double[] y0, double[] f0, double t1, double[] y1, double[] f1, double tq)
        {
            double h = t1 - t0, s = (tq - t0) / h, s2 = s * s, s3 = s2 * s;
            double h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
            return y0.Select((v, i) => h00 * v + h10 * h * f0[i] + h01 * y1[i] + h11 * h * f1[i]).ToArray();
        }

        // ---------- Ode23 ----------

        /// <summary>
        /// Löst y' = f(t, y) mit dem Verfahren von Bogacki und Shampine (Ordnung 3 mit Fehlerschätzung 2. Ordnung), wie ode23.
        /// Weniger genau als Ode45, bei groben Toleranzen und leicht steifen Systemen oft schneller. refine: Ausgabepunkte
        /// je Schritt (Vorgabe 1 wie MATLAB), tspan mit mehr als zwei Werten: Ergebnisse genau zu diesen Zeiten.
        /// </summary>
        public static (double[] T, Matrix Y) Ode23(Func<double, double[], double[]> f, double[] tspan, double[] y0, double relTol = 1e-3, double absTol = 1e-6, int refine = 1)
        {
            var output = new OdeOutput("Ode23", tspan, y0, refine);
            double t = tspan[0], end = tspan[^1], dir = Math.Sign(end - t), span = Math.Abs(end - t);
            var y = (double[])y0.Clone(); int n = y.Length;
            var k1 = Checked("Ode23", f(t, y), n);
            double hmax = span / 10;
            double rh = TolNorm(k1, y, y, relTol, absTol) * relTol / (0.8 * Math.Pow(relTol, 1.0 / 3));
            double h = Math.Min(hmax, span); if (h * rh > 1) h = 1 / rh;
            while (dir * (end - t) > 0)
            {
                double hmin = 16 * Eps(t);
                h = Math.Min(hmax, Math.Max(hmin, h));
                if (1.1 * h >= Math.Abs(end - t)) h = Math.Abs(end - t);
                bool failed = false; double r; double[] yNew, k4;
                while (true)
                {
                    double s = dir * h;
                    var k2 = f(t + s / 2, y.Select((v, i) => v + s / 2 * k1[i]).ToArray());
                    var k3 = f(t + 0.75 * s, y.Select((v, i) => v + 0.75 * s * k2[i]).ToArray());
                    yNew = y.Select((v, i) => v + s * (2.0 / 9 * k1[i] + 1.0 / 3 * k2[i] + 4.0 / 9 * k3[i])).ToArray();
                    k4 = f(t + s, yNew);
                    var e = y.Select((_, i) => s * (-5.0 / 72 * k1[i] + 1.0 / 12 * k2[i] + 1.0 / 9 * k3[i] - 1.0 / 8 * k4[i])).ToArray();
                    r = TolNorm(e, y, yNew, relTol, absTol);
                    if (r <= 1) break;
                    if (h <= hmin) throw new InvalidOperationException($"Ode23: Schrittweite zu klein bei t = {Num(t)}");
                    h = Math.Max(hmin, failed || !double.IsFinite(r) ? 0.5 * h : h * Math.Max(0.5, 0.8 * Math.Pow(r, -1.0 / 3)));
                    failed = true;
                }
                double tNew = Math.Abs(end - t) <= h * (1 + 1e-12) ? end : t + dir * h;
                double tOld = t; var yOld = y; var fOld = k1; var yN = yNew; var fN = k4;
                output.Step(t, tNew, yNew, tq => Hermite(tOld, yOld, fOld, tNew, yN, fN, tq));
                t = tNew; y = yNew; k1 = k4;
                if (!failed) { double g = 1.25 * Math.Pow(r, 1.0 / 3); h = g > 0.2 ? h / g : 5 * h; }
            }
            return output.Result();
        }

        public static (double[] T, double[] Y) Ode23(Func<double, double, double> f, double[] tspan, double y0, double relTol = 1e-3, double absTol = 1e-6, int refine = 1)
        {
            var (t, y) = Ode23((s, v) => new[] { f(s, v[0]) }, tspan, new[] { y0 }, relTol, absTol, refine);
            return (t, y.GetColumn(0));
        }

        // ---------- Ode23s ----------

        /// <summary>
        /// Steife Systeme mit einem Rosenbrock-Verfahren 2. Ordnung mit Fehlerschätzung 3. Ordnung (wie ode23s): je Schritt
        /// eine Jacobi-Matrix (Vorwärtsdifferenzen) und eine LR-Zerlegung, keine Newton-Iteration. Gut bei groben
        /// Toleranzen und schnell veränderlichen Jacobi-Matrizen.
        /// </summary>
        public static (double[] T, Matrix Y) Ode23s(Func<double, double[], double[]> f, double[] tspan, double[] y0, double relTol = 1e-3, double absTol = 1e-6, int refine = 1)
        {
            var output = new OdeOutput("Ode23s", tspan, y0, refine);
            double t = tspan[0], end = tspan[^1], dir = Math.Sign(end - t), span = Math.Abs(end - t);
            var y = (double[])y0.Clone(); int n = y.Length;
            var F0 = Checked("Ode23s", f(t, y), n);
            double d = 1 / (2 + Math.Sqrt(2)), e32 = 6 + Math.Sqrt(2), hmax = span / 10;
            double rh = 1.25 * TolNorm(F0, y, y, relTol, absTol) * relTol / Math.Sqrt(relTol);
            double h = Math.Min(hmax, span); if (h * rh > 1) h = 1 / rh;
            var I = LA.Matrix<double>.Build.DenseIdentity(n);
            LA.Vector<double> V(double[] a) => LA.Vector<double>.Build.DenseOfArray(a);
            while (dir * (end - t) > 0)
            {
                double hmin = 16 * Eps(t);
                h = Math.Min(hmax, Math.Max(hmin, h));
                if (1.1 * h >= Math.Abs(end - t)) h = Math.Abs(end - t);
                var J = NumJacobian(f, t, y, F0, absTol, relTol);
                double dt = Math.Sqrt(2.2e-16) * Math.Max(Math.Abs(t), Math.Abs(t + dir * h));
                var T = V(f(t + dir * dt, y)).Subtract(V(F0)).Divide(dir * dt);
                bool failed = false; double r; double[] yNew, F2, k1a, k2a, F1a;
                while (true)
                {
                    double s = dir * h;
                    var lu = (I - s * d * J).LU();
                    var k1 = lu.Solve(V(F0) + s * d * T);
                    var F1 = V(f(t + 0.5 * s, y.Select((v, i) => v + 0.5 * s * k1[i]).ToArray()));
                    var k2 = lu.Solve(F1 - k1) + k1;
                    yNew = y.Select((v, i) => v + s * k2[i]).ToArray();
                    F2 = f(t + s, yNew);
                    var k3 = lu.Solve(V(F2) - e32 * (k2 - F1) - 2 * (k1 - V(F0)) + s * d * T);
                    var e = (k1 - 2 * k2 + k3).Multiply(s / 6).ToArray();
                    r = TolNorm(e, y, yNew, relTol, absTol);
                    k1a = k1.ToArray(); k2a = k2.ToArray(); F1a = F1.ToArray();
                    if (r <= 1 && yNew.All(double.IsFinite)) break;
                    if (h <= hmin) throw new InvalidOperationException($"Ode23s: Schrittweite zu klein bei t = {Num(t)}");
                    h = Math.Max(hmin, failed || !double.IsFinite(r) ? 0.5 * h : h * Math.Max(0.5, 0.8 * Math.Pow(r, -1.0 / 3)));
                    failed = true;
                }
                double tNew = Math.Abs(end - t) <= h * (1 + 1e-12) ? end : t + dir * h;
                double tOld = t; var yOld = y; var fOld = F0; var yN = yNew; var fN = F2;
                output.Step(t, tNew, yNew, tq => Hermite(tOld, yOld, fOld, tNew, yN, fN, tq));
                t = tNew; y = yNew; F0 = F2;
                if (!failed) { double g = 1.25 * Math.Pow(r, 1.0 / 3); h = g > 0.2 ? h / g : 5 * h; }
            }
            return output.Result();
        }

        public static (double[] T, double[] Y) Ode23s(Func<double, double, double> f, double[] tspan, double y0, double relTol = 1e-3, double absTol = 1e-6, int refine = 1)
        {
            var (t, y) = Ode23s((s, v) => new[] { f(s, v[0]) }, tspan, new[] { y0 }, relTol, absTol, refine);
            return (t, y.GetColumn(0));
        }

        // ---------- Ode15s ----------

        private static readonly double[] NdfKappa = { -0.1850, -1.0 / 9, -0.0823, -0.0415, 0 };

        /// <summary>
        /// Steife Systeme mit numerischen Differenzierformeln (NDF) der Ordnung 1 bis 5, Ordnung und Schrittweite
        /// veränderlich (wie ode15s). Je Schritt eine vereinfachte Newton-Iteration; die Jacobi-Matrix (Vorwärtsdifferenzen)
        /// wird nur neu gebildet, wenn die Iteration nicht konvergiert. maxOrder: höchste Ordnung (1 bis 5, Vorgabe 5).
        /// </summary>
        public static (double[] T, Matrix Y) Ode15s(Func<double, double[], double[]> f, double[] tspan, double[] y0, double relTol = 1e-3, double absTol = 1e-6, int refine = 1, int maxOrder = 5)
        {
            if (maxOrder < 1 || maxOrder > 5) throw new ArgumentException("Ode15s: maxOrder liegt zwischen 1 und 5");
            var output = new OdeOutput("Ode15s", tspan, y0, refine);
            double t = tspan[0], end = tspan[^1], dir = Math.Sign(end - t), span = Math.Abs(end - t);
            var y = (double[])y0.Clone(); int n = y.Length, maxk = maxOrder;
            var yp = Checked("Ode15s", f(t, y), n);
            var G = new double[maxk + 1]; for (int j = 1; j <= maxk; j++) G[j] = G[j - 1] + 1.0 / j;       // γ_j
            double Kap(int k) => NdfKappa[k - 1];
            double InvGa(int k) => 1 / ((1 - Kap(k)) * G[k]);
            double ErConst(int k) => Kap(k) * G[k] + 1.0 / (k + 1);
            double W(double[] v, double[] yref) => TolNorm(v, yref, yref, relTol, absTol);
            // dif[j] = ∇^(j+1) y_n, Spalten 0 … maxk+1
            var dif = new double[maxk + 2][]; for (int j = 0; j < dif.Length; j++) dif[j] = new double[n];
            double hmax = span / 10;
            double rh = 1.25 * TolNorm(yp, y, y, relTol, absTol) * relTol / Math.Sqrt(relTol);
            double h = Math.Min(hmax, span); if (h * rh > 1) h = 1 / rh;
            h = Math.Max(h, 16 * Eps(t));
            for (int i = 0; i < n; i++) dif[0][i] = dir * h * yp[i];
            int k = 1, nconhk = 0;
            var J = NumJacobian(f, t, y, yp, absTol, relTol); bool jCurrent = true;
            var I = LA.Matrix<double>.Build.DenseIdentity(n);

            // Rückwärtsdifferenzen auf neue Schrittweite umrechnen (Matrix R·U wie in MATLAB)
            void Rescale(double ratio)
            {
                int m = k;
                var M = new double[maxk, maxk]; var U = new double[maxk, maxk];
                for (int col = 0; col < maxk; col++)
                {
                    double pm = 1, pu = 1;
                    for (int row = 0; row < maxk; row++)
                    {
                        pm *= (row - (col + 1) * ratio) / (row + 1); M[row, col] = pm;
                        pu *= (row - (col + 1.0)) / (row + 1); U[row, col] = pu;
                    }
                }
                var RU = new double[m, m];
                for (int a = 0; a < m; a++) for (int b = 0; b < m; b++) { double s = 0; for (int c = 0; c < maxk; c++) s += M[a, c] * U[c, b]; RU[a, b] = s; }
                var nd = new double[m][];
                for (int b = 0; b < m; b++) { nd[b] = new double[n]; for (int a = 0; a < m; a++) for (int i = 0; i < n; i++) nd[b][i] += dif[a][i] * RU[a, b]; }
                for (int b = 0; b < m; b++) dif[b] = nd[b];
            }

            while (dir * (end - t) > 0)
            {
                double hmin = 16 * Eps(t);
                double hNew = Math.Min(hmax, Math.Max(hmin, h));
                if (1.1 * hNew >= Math.Abs(end - t)) hNew = Math.Abs(end - t);
                if (hNew != h) { Rescale(hNew / h); h = hNew; nconhk = 0; }
                bool failed = false;
                double[] d, yNew; double err;
                while (true)
                {
                    double s = dir * h, tNew = t + s;
                    if (Math.Abs(end - tNew) <= 1e-12 * Math.Max(1, Math.Abs(end))) tNew = end;
                    // Prädiktor und Newton-Iteration für die Korrektur d = y_{n+1} − y⁽⁰⁾
                    var y0p = (double[])y.Clone();
                    for (int j = 0; j < k; j++) for (int i = 0; i < n; i++) y0p[i] += dif[j][i];
                    var psi = new double[n];
                    for (int j = 0; j < k; j++) for (int i = 0; i < n; i++) psi[i] += dif[j][i] * G[j + 1] * InvGa(k);
                    double hInvGak = s * InvGa(k);
                    d = new double[n]; yNew = (double[])y0p.Clone();
                    bool converged = false;
                    var lu = (I - hInvGak * J).LU();
                    double oldNorm = 0;
                    for (int iter = 0; iter < 4; iter++)
                    {
                        var fy = f(tNew, yNew);
                        var rhs = LA.Vector<double>.Build.Dense(n, i => hInvGak * fy[i] - psi[i] - d[i]);
                        var del = lu.Solve(rhs).ToArray();
                        if (!del.All(double.IsFinite)) break;
                        double newNorm = W(del, yNew);
                        for (int i = 0; i < n; i++) { d[i] += del[i]; yNew[i] = y0p[i] + d[i]; }
                        if (newNorm <= 1e-4) { converged = true; break; }
                        if (iter > 0)
                        {
                            double rate = newNorm / oldNorm;
                            if (rate > 0.9) break;
                            if (newNorm * rate / (1 - rate) <= 0.05) { converged = true; break; }
                        }
                        oldNorm = newNorm;
                    }
                    if (!converged)
                    {
                        if (h <= hmin) throw new InvalidOperationException($"Ode15s: Schrittweite zu klein bei t = {Num(t)} (Newton-Iteration konvergiert nicht)");
                        if (!jCurrent) { J = NumJacobian(f, t, y, f(t, y), absTol, relTol); jCurrent = true; continue; }
                        double hn = Math.Max(hmin, 0.3 * h);
                        Rescale(hn / h); h = hn; nconhk = 0; continue;
                    }
                    err = W(d, yNew) * ErConst(k);
                    if (err <= 1) break;
                    if (h <= hmin) throw new InvalidOperationException($"Ode15s: Schrittweite zu klein bei t = {Num(t)}");
                    double hopt;
                    if (!failed)
                    {
                        failed = true;
                        hopt = h * Math.Max(0.1, 0.833 * Math.Pow(1 / err, 1.0 / (k + 1)));
                        if (k > 1)
                        {
                            var v = d.Select((x, i) => x + dif[k - 1][i]).ToArray();
                            double errkm1 = W(v, yNew) * ErConst(k - 1);
                            double hkm1 = h * Math.Max(0.1, 0.769 * Math.Pow(1 / errkm1, 1.0 / k));
                            if (hkm1 > hopt) { hopt = Math.Min(h, hkm1); k--; }
                        }
                    }
                    else hopt = 0.5 * h;
                    hopt = Math.Max(hmin, hopt);
                    Rescale(hopt / h); h = hopt; nconhk = 0;
                }
                // Schritt annehmen: Differenzen fortschreiben
                double tN = Math.Abs(end - (t + dir * h)) <= 1e-12 * Math.Max(1, Math.Abs(end)) ? end : t + dir * h;
                for (int i = 0; i < n; i++) { dif[k + 1][i] = d[i] - dif[k][i]; dif[k][i] = d[i]; }
                for (int j = k - 1; j >= 0; j--) for (int i = 0; i < n; i++) dif[j][i] += dif[j + 1][i];
                int kk = k; double hh = dir * h; var difs = dif.Take(kk).Select(v => (double[])v.Clone()).ToArray(); var yN = (double[])yNew.Clone();
                output.Step(t, tN, yNew, tq =>
                {
                    // Newtonsche Rückwärtsformel um t_{n+1}
                    double s = (tq - tN) / hh, c = 1; var r = (double[])yN.Clone();
                    for (int j = 0; j < kk; j++) { c *= (s + j) / (j + 1); for (int i = 0; i < n; i++) r[i] += difs[j][i] * c; }
                    return r;
                });
                t = tN; y = yNew; jCurrent = false;
                nconhk = Math.Min(nconhk + 1, maxk + 2);
                if (nconhk >= k + 2)
                {
                    double temp = 1.2 * Math.Pow(err, 1.0 / (k + 1));
                    double hopt = temp > 0.1 ? h / temp : 10 * h; int kopt = k;
                    if (k > 1)
                    {
                        double errkm1 = W(dif[k - 1], y) * ErConst(k - 1);
                        temp = 1.3 * Math.Pow(errkm1, 1.0 / k);
                        double hkm1 = temp > 0.1 ? h / temp : 10 * h;
                        if (hkm1 > hopt) { hopt = Math.Min(h, hkm1); kopt = k - 1; }
                    }
                    if (k < maxk)
                    {
                        double errkp1 = W(dif[k + 1], y) * ErConst(k + 1);
                        temp = 1.4 * Math.Pow(errkp1, 1.0 / (k + 2));
                        double hkp1 = temp > 0.1 ? h / temp : 10 * h;
                        if (hkp1 > hopt) { hopt = hkp1; kopt = k + 1; }
                    }
                    if (hopt > h)
                    {
                        k = kopt;
                        Rescale(hopt / h); h = hopt; nconhk = 0;
                    }
                }
            }
            return output.Result();
        }

        public static (double[] T, double[] Y) Ode15s(Func<double, double, double> f, double[] tspan, double y0, double relTol = 1e-3, double absTol = 1e-6, int refine = 1)
        {
            var (t, y) = Ode15s((s, v) => new[] { f(s, v[0]) }, tspan, new[] { y0 }, relTol, absTol, refine);
            return (t, y.GetColumn(0));
        }
    }
}
