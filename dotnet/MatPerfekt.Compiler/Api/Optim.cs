// MatPerfekt Skript-API: Nullstellen, Minimierung, Quadratur, Splines und Differenzen (wie MATLAB fzero, fminbnd,
// fminsearch, integral, spline, cumtrapz, diff, gradient). Die Verfahren folgen den in MATLAB dokumentierten
// Algorithmen (Brent/Dekker, Brents Minimumsuche, Nelder-Mead nach Lagarias, adaptives Gauß-Kronrod 7-15), damit auch
// Startwertabhängigkeiten und Abbruchgenauigkeiten zu MATLAB passen.
#nullable disable
using System;
using System.Linq;

namespace MatPerfekt.Scripting
{
    public static partial class Script
    {
        // ---- Nullstellen ----
        /// <summary>
        /// Nullstelle von f nahe x0 (wie MATLAB fzero): sucht erst ein Intervall mit Vorzeichenwechsel, dann Brent-Dekker
        /// (Bisektion, Sekante, inverse quadratische Interpolation). Fzero(x => Cos(x) - x, 1) ist 0.739085.
        /// </summary>
        public static double Fzero(Func<double, double> f, double x0, double tolX = 2.220446049250313e-16)
        {
            double fx = f(x0);
            if (fx == 0) return x0;
            if (!double.IsFinite(fx)) throw new ArgumentException("Fzero: f(x0) ist nicht endlich");
            double dx = x0 != 0 ? x0 / 50 : 1.0 / 50;
            double a = x0, fa = fx, b = x0, fb = fx;
            while ((fa > 0) == (fb > 0))
            {
                dx *= Math.Sqrt(2);
                a = x0 - dx; fa = f(a);
                if (!double.IsFinite(fa) || !double.IsFinite(a)) throw new ArgumentException($"Fzero: kein Vorzeichenwechsel gefunden (f({a:g6}) = {fa})");
                if ((fa > 0) != (fb > 0)) break;
                b = x0 + dx; fb = f(b);
                if (!double.IsFinite(fb) || !double.IsFinite(b)) throw new ArgumentException($"Fzero: kein Vorzeichenwechsel gefunden (f({b:g6}) = {fb})");
            }
            return Zeroin(f, a, fa, b, fb, tolX);
        }

        /// <summary>Nullstelle im Intervall [a, b]; f(a) und f(b) müssen verschiedene Vorzeichen haben: Fzero(f, [0, 2])</summary>
        public static double Fzero(Func<double, double> f, double[] interval, double tolX = 2.220446049250313e-16)
        {
            if (interval == null || interval.Length != 2) throw new ArgumentException("Fzero: Intervall [a, b] mit zwei Werten");
            if (interval.Length == 1) return Fzero(f, interval[0], tolX);
            double a = interval[0], b = interval[1], fa = f(a), fb = f(b);
            if (fa == 0) return a;
            if (fb == 0) return b;
            if ((fa > 0) == (fb > 0)) throw new ArgumentException($"Fzero: f hat an den Intervallgrenzen dasselbe Vorzeichen (f({a:g6}) = {fa:g6}, f({b:g6}) = {fb:g6})");
            return Zeroin(f, a, fa, b, fb, tolX);
        }

        private static double Zeroin(Func<double, double> f, double a, double fa, double b, double fb, double tol)
        {
            double c = a, fc = fb, d = b - a, e = d;
            for (int iter = 0; fb != 0 && a != b; iter++)
            {
                if (iter > 10000) throw new InvalidOperationException("Fzero: keine Konvergenz");
                if ((fb > 0) == (fc > 0)) { c = a; fc = fa; d = b - a; e = d; }
                if (Math.Abs(fc) < Math.Abs(fb)) { a = b; b = c; c = a; fa = fb; fb = fc; fc = fa; }
                double m = 0.5 * (c - b), toler = 2.0 * tol * Math.Max(Math.Abs(b), 1.0);
                if (Math.Abs(m) <= toler || fb == 0) break;
                if (Math.Abs(e) < toler || Math.Abs(fa) <= Math.Abs(fb)) { d = m; e = m; }
                else
                {
                    double s = fb / fa, p, q;
                    if (a == c) { p = 2.0 * m * s; q = 1.0 - s; }
                    else
                    {
                        q = fa / fc; double r = fb / fc;
                        p = s * (2.0 * m * q * (q - r) - (b - a) * (r - 1.0));
                        q = (q - 1.0) * (r - 1.0) * (s - 1.0);
                    }
                    if (p > 0) q = -q; else p = -p;
                    if (2.0 * p < 3.0 * m * q - Math.Abs(toler * q) && p < Math.Abs(0.5 * e * q)) { e = d; d = p / q; }
                    else { d = m; e = m; }
                }
                a = b; fa = fb;
                if (Math.Abs(d) > toler) b += d;
                else if (b > c) b -= toler;
                else b += toler;
                fb = f(b);
            }
            return b;
        }

        // ---- Minimierung ----
        /// <summary>
        /// Minimum von f im Intervall [a, b] (wie MATLAB fminbnd): Goldener Schnitt mit parabolischer Interpolation nach
        /// Brent, Abbruch bei tolX (Vorgabe 1e-4 wie MATLAB). Fminbnd(x => (x - 2) * (x - 2), 0, 5) ist 2.
        /// </summary>
        public static double Fminbnd(Func<double, double> f, double a, double b, double tolX = 1e-4, int maxIter = 500)
        {
            if (!(a < b)) throw new ArgumentException("Fminbnd: a < b");
            double seps = Math.Sqrt(2.220446049250313e-16), c = 0.5 * (3.0 - Math.Sqrt(5.0));
            double v = a + c * (b - a), w = v, xf = v, d = 0, e = 0, x = xf;
            double fx = f(x), fv = fx, fw = fx;
            double xm = 0.5 * (a + b), tol1 = seps * Math.Abs(xf) + tolX / 3.0, tol2 = 2.0 * tol1;
            for (int iter = 0; Math.Abs(xf - xm) > tol2 - 0.5 * (b - a) && iter < maxIter; iter++)
            {
                bool gs = true;
                if (Math.Abs(e) > tol1)
                {
                    gs = false;
                    double r = (xf - w) * (fx - fv), q = (xf - v) * (fx - fw), p = (xf - v) * q - (xf - w) * r;
                    q = 2.0 * (q - r);
                    if (q > 0) p = -p;
                    q = Math.Abs(q); r = e; e = d;
                    if (Math.Abs(p) < Math.Abs(0.5 * q * r) && p > q * (a - xf) && p < q * (b - xf))
                    {
                        d = p / q; x = xf + d;
                        if (x - a < tol2 || b - x < tol2) d = tol1 * (Math.Sign(xm - xf) + (xm - xf == 0 ? 1 : 0));
                    }
                    else gs = true;
                }
                if (gs) { e = xf >= xm ? a - xf : b - xf; d = c * e; }
                x = xf + (Math.Sign(d) + (d == 0 ? 1 : 0)) * Math.Max(Math.Abs(d), tol1);
                double fu = f(x);
                if (fu <= fx)
                {
                    if (x >= xf) a = xf; else b = xf;
                    v = w; fv = fw; w = xf; fw = fx; xf = x; fx = fu;
                }
                else
                {
                    if (x < xf) a = x; else b = x;
                    if (fu <= fw || w == xf) { v = w; fv = fw; w = x; fw = fu; }
                    else if (fu <= fv || v == xf || v == w) { v = x; fv = fu; }
                }
                xm = 0.5 * (a + b); tol1 = seps * Math.Abs(xf) + tolX / 3.0; tol2 = 2.0 * tol1;
            }
            return xf;
        }

        /// <summary>
        /// Minimum von f ohne Ableitungen (wie MATLAB fminsearch, Nelder-Mead nach Lagarias et al.): Startsimplex mit 5 %
        /// Auslenkung je Koordinate (0.00025 bei 0), Abbruch, wenn Simplex und Funktionswerte enger als tolX bzw. tolFun
        /// (Vorgabe je 1e-4) sind, höchstens 200·n Iterationen und Auswertungen.
        /// Beispiel Rosenbrock: Fminsearch(x => 100 * Pow(x[1] - x[0] * x[0], 2) + Pow(1 - x[0], 2), [-1.2, 1]) ≈ [1, 1].
        /// </summary>
        public static double[] Fminsearch(Func<double[], double> f, double[] x0, double tolX = 1e-4, double tolFun = 1e-4, int maxIter = 0, int maxFunEvals = 0)
        {
            int n = x0.Length;
            if (n == 0) throw new ArgumentException("Fminsearch: x0 ist leer");
            if (maxIter <= 0) maxIter = 200 * n;
            if (maxFunEvals <= 0) maxFunEvals = 200 * n;
            var v = new double[n + 1][];
            var fv = new double[n + 1];
            v[0] = (double[])x0.Clone(); fv[0] = f((double[])v[0].Clone());
            for (int j = 0; j < n; j++)
            {
                var y = (double[])x0.Clone();
                y[j] = y[j] != 0 ? 1.05 * y[j] : 0.00025;
                v[j + 1] = y; fv[j + 1] = f((double[])y.Clone());
            }
            void Sort()
            {
                var idx = Enumerable.Range(0, n + 1).OrderBy(i => fv[i]).ToArray();   // stabil wie MATLAB sort
                var nv = idx.Select(i => v[i]).ToArray(); var nf = idx.Select(i => fv[i]).ToArray();
                Array.Copy(nv, v, n + 1); Array.Copy(nf, fv, n + 1);
            }
            double[] Comb(double a, double[] p, double b, double[] q) { var r = new double[n]; for (int i = 0; i < n; i++) r[i] = a * p[i] + b * q[i]; return r; }
            Sort();
            int iter = 1, evals = n + 1;
            while (evals < maxFunEvals && iter < maxIter)
            {
                double df = 0, dxm = 0, vmax = v[0].Max();
                for (int j = 1; j <= n; j++)
                {
                    df = Math.Max(df, Math.Abs(fv[0] - fv[j]));
                    for (int i = 0; i < n; i++) dxm = Math.Max(dxm, Math.Abs(v[j][i] - v[0][i]));
                }
                if (df <= Math.Max(tolFun, 10 * Eps(fv[0])) && dxm <= Math.Max(tolX, 10 * Eps(vmax))) break;
                var xbar = new double[n];
                for (int j = 0; j < n; j++) for (int i = 0; i < n; i++) xbar[i] += v[j][i];
                for (int i = 0; i < n; i++) xbar[i] /= n;
                var xr = Comb(2, xbar, -1, v[n]); double fxr = f((double[])xr.Clone()); evals++;
                if (fxr < fv[0])
                {
                    var xe = Comb(3, xbar, -2, v[n]); double fxe = f((double[])xe.Clone()); evals++;
                    if (fxe < fxr) { v[n] = xe; fv[n] = fxe; } else { v[n] = xr; fv[n] = fxr; }
                }
                else if (fxr < fv[n - 1]) { v[n] = xr; fv[n] = fxr; }
                else
                {
                    bool shrink;
                    if (fxr < fv[n])
                    {
                        var xc = Comb(1.5, xbar, -0.5, v[n]); double fxc = f((double[])xc.Clone()); evals++;
                        shrink = !(fxc <= fxr);
                        if (!shrink) { v[n] = xc; fv[n] = fxc; }
                    }
                    else
                    {
                        var xcc = Comb(0.5, xbar, 0.5, v[n]); double fxcc = f((double[])xcc.Clone()); evals++;
                        shrink = !(fxcc < fv[n]);
                        if (!shrink) { v[n] = xcc; fv[n] = fxcc; }
                    }
                    if (shrink)
                    {
                        for (int j = 1; j <= n; j++) { v[j] = Comb(0.5, v[0], 0.5, v[j]); fv[j] = f((double[])v[j].Clone()); }
                        evals += n;
                    }
                }
                Sort();
                iter++;
            }
            return v[0];
        }

        /// <summary>Fminsearch für eine Variable: Fminsearch(x => (x - 2) * (x - 2), 0)</summary>
        public static double Fminsearch(Func<double, double> f, double x0, double tolX = 1e-4, double tolFun = 1e-4, int maxIter = 0, int maxFunEvals = 0) =>
            Fminsearch(x => f(x[0]), new[] { x0 }, tolX, tolFun, maxIter, maxFunEvals)[0];

        // ---- Quadratur ----
        private static readonly double[] GkX =
        {
            0.991455371120812639206854697526329, 0.949107912342758524526189684047851, 0.864864423359769072789712788640926,
            0.741531185599394439863864773280788, 0.586087235467691130294144845693013, 0.405845151377397166906606412076961,
            0.207784955007898467600689403773245, 0.0,
        };
        private static readonly double[] GkWk =
        {
            0.022935322010529224963732008058970, 0.063092092629978553290700663189204, 0.104790010322250183839876322541518,
            0.140653259715525918745189590510238, 0.169004726639267902826583426598550, 0.190350578064785409913256402421014,
            0.204432940075298892414161999234649, 0.209482141084727828012999174891714,
        };
        private static readonly double[] GkWg =
        {
            0, 0.129484966168869693270611432679082, 0, 0.279705391489276667901467771423780,
            0, 0.381830050505118944950369775488975, 0, 0.417959183673469387755102040816327,
        };

        /// <summary>
        /// Bestimmtes Integral von a bis b (wie MATLAB integral): adaptives Gauß-Kronrod 7-15 mit globaler Fehlerschätzung,
        /// Grenzen auch ±Infinity. Fertig, wenn der Fehler ≤ max(absTol, relTol·|Q|) ist (Vorgabe 1e-10 und 1e-6 wie MATLAB;
        /// meist ist das Ergebnis viel genauer). Integral(x => Exp(-x * x), double.NegativeInfinity, double.PositiveInfinity) = √π.
        /// </summary>
        public static double Integral(Func<double, double> f, double a, double b, double absTol = 1e-10, double relTol = 1e-6)
        {
            if (double.IsNaN(a) || double.IsNaN(b)) return double.NaN;
            if (a == b) return 0;
            if (a > b) return -Integral(f, b, a, absTol, relTol);
            Func<double, double> g; double ta, tb;
            bool ia = double.IsNegativeInfinity(a), ib = double.IsPositiveInfinity(b);
            if (ia && ib) { g = t => { double d = 1 - t * t; return f(t / d) * (1 + t * t) / (d * d); }; ta = -1; tb = 1; }
            else if (ib) { g = t => { double d = 1 - t; return f(a + t / d) / (d * d); }; ta = 0; tb = 1; }
            else if (ia) { g = t => { double d = 1 + t; return f(b + t / d) / (d * d); }; ta = -1; tb = 0; }
            else { g = f; ta = a; tb = b; }

            var segs = new System.Collections.Generic.List<(double A, double B, double Q, double E)>();
            const int start = 10;
            for (int k = 0; k < start; k++)
            {
                double s0 = ta + (tb - ta) * k / start, s1 = ta + (tb - ta) * (k + 1) / start;
                var (q, e) = Gk15(g, s0, s1);
                segs.Add((s0, s1, q, e));
            }
            for (int it = 0; it < 650; it++)
            {
                double Q = 0, E = 0;
                foreach (var s in segs) { Q += s.Q; E += s.E; }
                if (double.IsNaN(Q)) return double.NaN;
                double tol = Math.Max(absTol, relTol * Math.Abs(Q));
                // Etwas strenger als gefordert, damit das Ergebnis wie bei MATLAB meist viel genauer ist als die Schranke
                if (E <= tol / 1000 || (E <= tol && it > 50)) return Q;
                int worst = 0;
                for (int k = 1; k < segs.Count; k++) if (segs[k].E > segs[worst].E) worst = k;
                var w = segs[worst];
                double mid = 0.5 * (w.A + w.B);
                if (mid <= w.A || mid >= w.B) return Q;   // Intervall nicht weiter teilbar
                var (q1, e1) = Gk15(g, w.A, mid);
                var (q2, e2) = Gk15(g, mid, w.B);
                segs[worst] = (w.A, mid, q1, e1);
                segs.Add((mid, w.B, q2, e2));
            }
            double qs = 0, es = 0;
            foreach (var s in segs) { qs += s.Q; es += s.E; }
            if (es > Math.Max(absTol, relTol * Math.Abs(qs))) Console.WriteLine($"Warnung: Integral erreicht die Toleranz nicht, geschätzter Fehler {es:g3}");
            return qs;
        }

        private static (double Q, double E) Gk15(Func<double, double> f, double a, double b)
        {
            double c = 0.5 * (a + b), h = 0.5 * (b - a), k = 0, gs = 0;
            for (int i = 0; i < 8; i++)
            {
                double fsum = i == 7 ? f(c) : f(c - h * GkX[i]) + f(c + h * GkX[i]);
                k += GkWk[i] * fsum; gs += GkWg[i] * fsum;
            }
            return (k * h, Math.Abs((k - gs) * h));
        }

        /// <summary>Kumulative Trapezregel mit Abstand 1 (wie MATLAB cumtrapz): erster Wert 0, letzter = Trapz(y)</summary>
        public static double[] Cumtrapz(double[] y)
        {
            var r = new double[y.Length];
            for (int i = 1; i < y.Length; i++) r[i] = r[i - 1] + (y[i] + y[i - 1]) / 2;
            return r;
        }
        /// <summary>Kumulative Trapezregel über den Stützstellen x: Cumtrapz(t, v) ist der zurückgelegte Weg</summary>
        public static double[] Cumtrapz(double[] x, double[] y)
        {
            if (x.Length != y.Length) throw new ArgumentException($"Cumtrapz: x hat {x.Length}, y hat {y.Length} Werte");
            var r = new double[y.Length];
            for (int i = 1; i < y.Length; i++) r[i] = r[i - 1] + (x[i] - x[i - 1]) * (y[i] + y[i - 1]) / 2;
            return r;
        }

        // ---- Differenzen ----
        /// <summary>Differenzen benachbarter Werte (wie MATLAB diff): Diff([1, 4, 9, 16]) = [3, 5, 7]; n-te Differenz mit n</summary>
        public static double[] Diff(double[] x, int n = 1)
        {
            if (n < 0) throw new ArgumentException("Diff: n ≥ 0");
            for (int k = 0; k < n && x.Length > 0; k++)
            {
                var d = new double[x.Length - 1];
                for (int i = 0; i < d.Length; i++) d[i] = x[i + 1] - x[i];
                x = d;
            }
            return x;
        }
        /// <summary>Differenzen je Spalte (dim 1, Vorgabe bei mehr als einer Zeile) oder je Zeile (dim 2)</summary>
        public static Matrix Diff(Matrix a, int n = 1, int dim = 0)
        {
            if (dim == 0) dim = a.Rows != 1 ? 1 : 2;
            if (dim == 2) return Diff(a.T, n, 1).T;
            if (dim != 1) throw new ArgumentException("Diff: dim ist 1 oder 2");
            int rows = Math.Max(0, a.Rows - n);
            var r = new Matrix(rows, a.Cols);
            for (int j = 0; j < a.Cols; j++)
            {
                var d = Diff(a.GetColumn(j), n);
                for (int i = 0; i < rows; i++) r[i, j] = d[i];
            }
            return r;
        }

        /// <summary>
        /// Numerische Ableitung (wie MATLAB gradient): innen zentrale Differenzen, an den Rändern einseitig.
        /// Gradient(y, h) mit Abstand h, Gradient(y, x) mit Stützstellen x.
        /// </summary>
        public static double[] Gradient(double[] y, double h = 1)
        {
            var x = new double[y.Length];
            for (int i = 0; i < x.Length; i++) x[i] = i * h;
            return Gradient(y, x);
        }
        public static double[] Gradient(double[] y, double[] x)
        {
            int n = y.Length;
            if (x.Length != n) throw new ArgumentException($"Gradient: x hat {x.Length}, y hat {n} Werte");
            var g = new double[n];
            if (n < 2) return g;
            g[0] = (y[1] - y[0]) / (x[1] - x[0]);
            g[n - 1] = (y[n - 1] - y[n - 2]) / (x[n - 1] - x[n - 2]);
            for (int i = 1; i < n - 1; i++) g[i] = (y[i + 1] - y[i - 1]) / (x[i + 1] - x[i - 1]);
            return g;
        }

        // ---- Kubische Splines ----
        /// <summary>
        /// Kubischer Spline durch (x, y) an den Stellen xq (wie MATLAB spline): zweimal stetig differenzierbar,
        /// Randbedingung not-a-knot; hat y zwei Werte mehr als x, sind der erste und letzte die Randsteigungen (eingespannt).
        /// Außerhalb setzen die Randpolynome fort. Spline([0, 1, 2, 3], [0, 1, 8, 27], 1.5) = 3.375 (x³ exakt).
        /// </summary>
        public static double[] Spline(double[] x, double[] y, double[] xq)
        {
            int n = x.Length;
            if (n < 2) throw new ArgumentException("Spline: mindestens 2 Stützstellen");
            double? d0 = null, dn = null;
            if (y.Length == n + 2) { d0 = y[0]; dn = y[^1]; y = y.Skip(1).Take(n).ToArray(); }
            else if (y.Length != n) throw new ArgumentException($"Spline: x hat {n}, y hat {y.Length} Werte (erlaubt: gleich viele oder zwei mehr)");
            var order = Enumerable.Range(0, n).OrderBy(i => x[i]).ToArray();
            x = order.Select(i => x[i]).ToArray(); y = order.Select(i => y[i]).ToArray();
            for (int i = 1; i < n; i++) if (!(x[i] > x[i - 1])) throw new ArgumentException("Spline: Die Stützstellen müssen verschieden sein");
            var s = SplineSlopes(x, y, d0, dn);
            return xq.Select(v => HermiteAt(x, y, s, v)).ToArray();
        }
        public static double Spline(double[] x, double[] y, double xq) => Spline(x, y, new[] { xq })[0];

        /// <summary>Steigungen des kubischen Splines (not-a-knot oder eingespannt mit d0, dn)</summary>
        internal static double[] SplineSlopes(double[] x, double[] y, double? d0 = null, double? dn = null)
        {
            int n = x.Length;
            var dx = new double[n - 1]; var del = new double[n - 1];
            for (int i = 0; i < n - 1; i++) { dx[i] = x[i + 1] - x[i]; del[i] = (y[i + 1] - y[i]) / dx[i]; }
            var s = new double[n];
            if (n == 2 && d0 == null) { s[0] = s[1] = del[0]; return s; }
            if (n == 3 && d0 == null)
            {
                // not-a-knot mit drei Punkten: die Parabel durch alle drei
                double c2 = (del[1] - del[0]) / (x[2] - x[0]);
                s[0] = del[0] - c2 * dx[0]; s[1] = del[0] + c2 * dx[0]; s[2] = del[1] + c2 * dx[1];
                return s;
            }
            // Tridiagonales System: lo[i]·s[i-1] + di[i]·s[i] + up[i]·s[i+1] = rhs[i]
            var lo = new double[n]; var di = new double[n]; var up = new double[n]; var rhs = new double[n];
            for (int i = 1; i < n - 1; i++)
            {
                lo[i] = dx[i]; di[i] = 2 * (dx[i - 1] + dx[i]); up[i] = dx[i - 1];
                rhs[i] = 3 * (dx[i] * del[i - 1] + dx[i - 1] * del[i]);
            }
            if (d0 != null) { di[0] = 1; rhs[0] = d0.Value; di[n - 1] = 1; rhs[n - 1] = dn.Value; }
            else
            {
                double x31 = x[2] - x[0], xn = x[n - 1] - x[n - 3];
                di[0] = dx[1]; up[0] = x31;
                rhs[0] = ((dx[0] + 2 * x31) * dx[1] * del[0] + dx[0] * dx[0] * del[1]) / x31;
                lo[n - 1] = xn; di[n - 1] = dx[n - 3];
                rhs[n - 1] = (dx[n - 2] * dx[n - 2] * del[n - 3] + (2 * xn + dx[n - 2]) * dx[n - 3] * del[n - 2]) / xn;
            }
            // Thomas-Algorithmus
            for (int i = 1; i < n; i++)
            {
                double m = lo[i] / di[i - 1];
                di[i] -= m * up[i - 1]; rhs[i] -= m * rhs[i - 1];
            }
            s[n - 1] = rhs[n - 1] / di[n - 1];
            for (int i = n - 2; i >= 0; i--) s[i] = (rhs[i] - up[i] * s[i + 1]) / di[i];
            return s;
        }

        /// <summary>Kubische Hermite-Interpolation mit Steigungen d; außerhalb das Randpolynom</summary>
        private static double HermiteAt(double[] x, double[] y, double[] d, double v)
        {
            if (double.IsNaN(v)) return double.NaN;
            int n = x.Length;
            int k = Array.BinarySearch(x, v);
            if (k < 0) k = ~k - 1;
            k = Math.Clamp(k, 0, n - 2);
            double h = x[k + 1] - x[k], s = (v - x[k]) / h;
            double h00 = (1 + 2 * s) * (1 - s) * (1 - s), h10 = s * (1 - s) * (1 - s), h01 = s * s * (3 - 2 * s), h11 = s * s * (s - 1);
            return h00 * y[k] + h10 * h * d[k] + h01 * y[k + 1] + h11 * h * d[k + 1];
        }
    }
}
