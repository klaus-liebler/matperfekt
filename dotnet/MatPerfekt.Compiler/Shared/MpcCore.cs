// Gemeinsamer Rechenkern der modellprädiktiven Regelung (Skript-API: Mpc, Simulationskern: Block „MPC-Regler“).
// Strecke zeitdiskret mit einem Eingang u und einem Ausgang y, ohne Durchgriff. Gütemaß über den Prädiktionshorizont p mit
// m Stellgrößenänderungen (danach hält u), Beschränkungen von u, Δu (hart) und y (weich, mit Schlupf ε), gelöst als
// quadratisches Programm (QpSolver). Zustandsschätzung wie in der MPC Toolbox: Kalman-Filter („current“) am Modell mit
// integrierender Ausgangsstörung, das macht die Regelung stationär genau; bei integrierender Strecke ohne Störmodell.
#nullable enable
using System;
using System.Collections.Generic;

namespace MatPerfekt.Numerics
{
    internal sealed class MpcCore
    {
        private readonly double[,] a; private readonly double[] b, c;
        private readonly int nx;
        public double Ts { get; }
        public int P { get; private set; }
        public int M { get; private set; }
        public double WeightY = 1, WeightDu = 0.1, WeightU = 0;
        public double UMin = double.NegativeInfinity, UMax = double.PositiveInfinity;
        public double DuMin = double.NegativeInfinity, DuMax = double.PositiveInfinity;
        public double YMin = double.NegativeInfinity, YMax = double.PositiveInfinity;
        /// <summary>Gewicht des Schlupfs der weichen Ausgangsgrenzen (groß: fast hart).</summary>
        public double SoftWeight = 1e5;

        // erweitertes Modell (Strecke + Störung), Schätzung
        private double[,] aa = new double[0, 0]; private double[] ba = [], ca = [];
        private double[] gain = [];
        private int na;
        private double[] xa = [];
        private double uPrev;
        private double[] step = [];      // Sprungantwortkoeffizienten s_1 … s_p des erweiterten Modells
        private double[][] psi = [];     // Ca·Aa^i, i = 1 … p

        public bool DisturbanceModel { get; private set; }
        /// <summary>Vorhergesagte Ausgänge y[k+1] … y[k+p] und geplante Stellgrößen u[k] … u[k+p−1] des letzten Schritts.</summary>
        public double[] PredictedY { get; private set; } = [];
        public double[] PlannedU { get; private set; } = [];
        /// <summary>1: QP gelöst, −2: unzulässig (u, Δu widersprechen sich), dann wird u auf die Grenzen gesetzt.</summary>
        public int Status { get; private set; } = 1;
        public double Cost { get; private set; }
        public double U => uPrev;
        /// <summary>Geschätzter Zustand x̂[k|k] der Strecke (ohne Störung) nach dem letzten Schritt.</summary>
        public double[] State { get; private set; } = [];

        public MpcCore(double[,] a, double[] b, double[] c, double ts, int p, int m)
        {
            nx = b.Length;
            if (a.GetLength(0) != nx || a.GetLength(1) != nx || c.Length != nx) throw new ArgumentException("MPC: A, B, C passen nicht zusammen");
            if (nx == 0) throw new ArgumentException("MPC: Die Strecke braucht mindestens einen Zustand");
            if (!(ts > 0)) throw new ArgumentException("MPC: Abtastzeit muss größer als 0 sein");
            this.a = a; this.b = b; this.c = c; Ts = ts;
            SetHorizons(p, m);
            Reset();
        }

        public void SetHorizons(int p, int m)
        {
            if (p < 1 || p > 500) throw new ArgumentException("MPC: Prädiktionshorizont p zwischen 1 und 500");
            if (m < 1 || m > p) throw new ArgumentException("MPC: Stellhorizont m zwischen 1 und p");
            P = p; M = m;
            if (ba.Length > 0) Prediction();
        }

        /// <summary>Schätzung und letztes u zurücksetzen (Anfang: Strecke in Ruhe, Störung 0).</summary>
        public void Reset(double u0 = 0)
        {
            // Integrierende Strecke (Eigenwert 1): mit Ausgangsintegrator wäre die Störung nicht von der Strecke zu unterscheiden
            DisturbanceModel = !HasUnitPole();
            na = nx + (DisturbanceModel ? 1 : 0);
            aa = new double[na, na]; ba = new double[na]; ca = new double[na];
            for (int i = 0; i < nx; i++) { for (int j = 0; j < nx; j++) aa[i, j] = a[i, j]; ba[i] = b[i]; ca[i] = c[i]; }
            var g = new double[na];
            if (DisturbanceModel) { aa[nx, nx] = 1; ca[nx] = 1; g[nx] = 1; }
            else Array.Copy(b, g, nx);   // Störung am Eingang der Strecke
            gain = KalmanGain(aa, ca, g);
            xa = new double[na]; uPrev = u0;
            State = new double[nx];
            Prediction();
        }

        private bool HasUnitPole()
        {
            // det(A − I) ≈ 0
            var m = new double[nx, nx];
            for (int i = 0; i < nx; i++) for (int j = 0; j < nx; j++) m[i, j] = a[i, j] - (i == j ? 1 : 0);
            double det = 1, scale = 1;
            for (int i = 0; i < nx; i++) for (int j = 0; j < nx; j++) scale = Math.Max(scale, Math.Abs(a[i, j]));
            for (int col = 0; col < nx; col++)
            {
                int p = col;
                for (int i = col + 1; i < nx; i++) if (Math.Abs(m[i, col]) > Math.Abs(m[p, col])) p = i;
                if (Math.Abs(m[p, col]) < 1e-9 * scale) return true;
                if (p != col) { for (int j = 0; j < nx; j++) (m[col, j], m[p, j]) = (m[p, j], m[col, j]); det = -det; }
                det *= m[col, col];
                for (int i = col + 1; i < nx; i++) { double f = m[i, col] / m[col, col]; for (int j = col; j < nx; j++) m[i, j] -= f * m[col, j]; }
            }
            return Math.Abs(det) < 1e-9 * Math.Pow(scale, nx);
        }

        /// <summary>Stationäre Verstärkung M = P·C'/(C·P·C' + 1) des Kalman-Filters mit Prozessrauschen g·w (Varianz 1), Messrauschen 1.</summary>
        private static double[] KalmanGain(double[,] A, double[] C, double[] g)
        {
            int n = C.Length;
            var p = new double[n, n];
            for (int i = 0; i < n; i++) p[i, i] = 1;
            var mg = new double[n];
            for (int it = 0; it < 20000; it++)
            {
                var pc = new double[n];
                for (int i = 0; i < n; i++) { double s = 0; for (int j = 0; j < n; j++) s += p[i, j] * C[j]; pc[i] = s; }
                double cpc = 1; for (int i = 0; i < n; i++) cpc += C[i] * pc[i];
                for (int i = 0; i < n; i++) mg[i] = pc[i] / cpc;
                var z = new double[n, n];
                for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) z[i, j] = p[i, j] - mg[i] * pc[j];
                var pn = new double[n, n]; double change = 0, size = 0;
                for (int i = 0; i < n; i++)
                    for (int j = 0; j < n; j++)
                    {
                        double s = g[i] * g[j];
                        for (int k = 0; k < n; k++) { double az = 0; for (int l = 0; l < n; l++) az += z[k, l] * A[j, l]; s += A[i, k] * az; }
                        pn[i, j] = s; change = Math.Max(change, Math.Abs(s - p[i, j])); size = Math.Max(size, Math.Abs(s));
                    }
                p = pn;
                if (!double.IsFinite(size)) throw new ArgumentException("MPC: Die Zustandsschätzung konvergiert nicht (Strecke nicht beobachtbar?)");
                if (change <= 1e-12 * (1 + size)) break;
            }
            return mg;
        }

        private void Prediction()
        {
            // h_k = Ca·Aa^k·Ba, s_q = Σ_{k<q} h_k, psi_i = Ca·Aa^i
            step = new double[P + 1]; psi = new double[P + 1][];
            var row = (double[])ca.Clone();    // Ca·Aa^k
            for (int k = 0; k <= P; k++)
            {
                if (k > 0)
                {
                    var next = new double[na];
                    for (int j = 0; j < na; j++) { double s = 0; for (int i = 0; i < na; i++) s += row[i] * aa[i, j]; next[j] = s; }
                    row = next;
                    psi[k] = row;
                }
                if (k < P) { double h = 0; for (int i = 0; i < na; i++) h += row[i] * ba[i]; step[k + 1] = step[k] + h; }
            }
        }

        /// <summary>Ein Regelschritt mit Messung ym und Sollwert r (konstant über den Horizont); gibt u[k] zurück.</summary>
        public double Move(double ym, double r) => Move(ym, Fill(r));

        /// <summary>Mit Sollwertverlauf r[k+1] … r[k+p] (Vorausschau; kürzere Felder halten den letzten Wert).</summary>
        public double Move(double ym, double[] r)
        {
            if (r.Length == 0) throw new ArgumentException("MPC: Sollwert fehlt");
            if (!double.IsFinite(ym)) throw new ArgumentException("MPC: Messwert ist keine Zahl");
            // Korrektur der Schätzung mit der Messung
            double e = ym; for (int i = 0; i < na; i++) e -= ca[i] * xa[i];
            var xc = new double[na];
            for (int i = 0; i < na; i++) xc[i] = xa[i] + gain[i] * e;
            State = new double[nx]; Array.Copy(xc, State, nx);

            // freie Antwort bei gehaltenem u[k−1]
            var free = new double[P];
            for (int i = 1; i <= P; i++) { double s = step[i] * uPrev; for (int j = 0; j < na; j++) s += psi[i][j] * xc[j]; free[i - 1] = s; }
            bool soft = !double.IsNegativeInfinity(YMin) || !double.IsPositiveInfinity(YMax);
            int nz = M + (soft ? 1 : 0);
            // Θ[i, l] = s_{i−l} (i ≥ l + 1), T[j, l] = 1 (l ≤ min(j, m − 1))
            double Theta(int i, int l) => i > l ? step[i - l] : 0;   // i = 1 … p
            double wy2 = WeightY * WeightY, wdu2 = WeightDu * WeightDu, wu2 = WeightU * WeightU;
            var h = new double[nz, nz]; var f = new double[nz];
            for (int l = 0; l < M; l++)
            {
                for (int k = 0; k < M; k++)
                {
                    double s = 0;
                    for (int i = 1; i <= P; i++) s += Theta(i, l) * Theta(i, k);
                    s *= wy2;
                    // Gewicht auf u: u_j enthält Δu_l für l ≤ j; über j = 0 … p − 1
                    s += wu2 * (P - Math.Max(l, k));
                    if (l == k) s += wdu2;
                    h[l, k] = 2 * s;
                }
                double g = 0;
                for (int i = 1; i <= P; i++) g += Theta(i, l) * (free[i - 1] - r[Math.Min(i - 1, r.Length - 1)]);
                f[l] = 2 * (wy2 * g + wu2 * (P - l) * uPrev);
            }
            double tr = 0; for (int l = 0; l < M; l++) tr += h[l, l];
            for (int l = 0; l < M; l++) h[l, l] += 1e-10 * Math.Max(tr / M, 1e-6);   // streng konvex, auch ohne Gewicht auf Δu
            if (soft) h[M, M] = 2 * SoftWeight;

            var normals = new List<double[]>(); var d = new List<double>();
            void Add(Func<int, double> coef, double rhs) { var v = new double[nz]; for (int l = 0; l < nz; l++) v[l] = coef(l); normals.Add(v); d.Add(rhs); }
            for (int j = 0; j < M; j++)
            {
                int jj = j;
                if (!double.IsPositiveInfinity(UMax)) Add(l => l < M && l <= jj ? -1 : 0, uPrev - UMax);
                if (!double.IsNegativeInfinity(UMin)) Add(l => l < M && l <= jj ? 1 : 0, UMin - uPrev);
                if (!double.IsPositiveInfinity(DuMax)) Add(l => l == jj ? -1 : 0, -DuMax);
                if (!double.IsNegativeInfinity(DuMin)) Add(l => l == jj ? 1 : 0, DuMin);
            }
            if (soft)
            {
                for (int i = 1; i <= P; i++)
                {
                    int ii = i;
                    if (!double.IsPositiveInfinity(YMax)) Add(l => l < M ? -Theta(ii, l) : 1, free[i - 1] - YMax);
                    if (!double.IsNegativeInfinity(YMin)) Add(l => l < M ? Theta(ii, l) : 1, YMin - free[i - 1]);
                }
                Add(l => l == M ? 1 : 0, 0);
            }
            var res = QpSolver.Solve(h, f, normals, d);
            Status = res.Status == 1 ? 1 : -2;
            double du0;
            var dus = new double[M];
            if (res.Status == 1) { Array.Copy(res.X, dus, M); du0 = res.X[0]; }
            else
            {
                // unzulässig: so nah an die Grenzen wie möglich
                double u = Math.Clamp(uPrev, Math.Min(UMin, UMax), Math.Max(UMin, UMax));
                du0 = Math.Clamp(u - uPrev, DuMin, DuMax);
                dus[0] = du0;
            }
            double uk = uPrev + du0;

            // Verlauf für die Anzeige
            PredictedY = new double[P]; PlannedU = new double[P];
            double uu = uPrev, cost = 0;
            for (int j = 0; j < P; j++) { if (j < M) uu += dus[j]; PlannedU[j] = uu; }
            for (int i = 1; i <= P; i++)
            {
                double s = free[i - 1];
                for (int l = 0; l < M; l++) s += Theta(i, l) * dus[l];
                PredictedY[i - 1] = s;
                cost += wy2 * Math.Pow(s - r[Math.Min(i - 1, r.Length - 1)], 2) + wu2 * PlannedU[i - 1] * PlannedU[i - 1];
            }
            for (int l = 0; l < M; l++) cost += wdu2 * dus[l] * dus[l];
            Cost = cost;

            // Vorhersage für den nächsten Schritt
            var xn = new double[na];
            for (int i = 0; i < na; i++) { double s = ba[i] * uk; for (int j = 0; j < na; j++) s += aa[i, j] * xc[j]; xn[i] = s; }
            xa = xn; uPrev = uk;
            return uk;
        }

        /// <summary>
        /// Zeitdiskretes Zustandsmodell aus Zähler und Nenner (absteigende Potenzen), streng proper. Zeitkontinuierlich
        /// (continuous) mit Halteglied diskretisiert: [Ad Bd; 0 1] = exp([A B; 0 0]·Ts).
        /// </summary>
        public static (double[,] A, double[] B, double[] C) FromTransferFunction(double[] num, double[] den, double ts, bool continuous)
        {
            int lead = 0; while (lead < den.Length && den[lead] == 0) lead++;
            if (lead == den.Length) throw new ArgumentException("MPC: Der Nenner ist 0");
            den = den[lead..];
            int zn = 0; while (zn < num.Length - 1 && num[zn] == 0) zn++;
            num = num[zn..];
            int n = den.Length - 1;
            if (n < 1) throw new ArgumentException("MPC: Die Strecke braucht mindestens einen Pol");
            if (num.Length > n || num.Length == n + 1 && num[0] != 0) throw new ArgumentException("MPC: Die Strecke darf keinen Durchgriff haben (Zählergrad kleiner als Nennergrad)");
            double a0 = den[0];
            // Regelungsnormalform: x' = A·x + B·u, y = C·x
            var a = new double[n, n]; var b = new double[n]; var c = new double[n];
            for (int i = 0; i < n - 1; i++) a[i, i + 1] = 1;
            for (int j = 0; j < n; j++) a[n - 1, j] = -den[n - j] / a0;
            b[n - 1] = 1;
            for (int k = 0; k < num.Length; k++) c[num.Length - 1 - k] = num[k] / a0;
            if (!continuous) return (a, b, c);
            // Halteglied: exp der erweiterten Matrix, Skalieren und Quadrieren mit Taylorreihe
            int m = n + 1;
            var e = new double[m, m];
            for (int i = 0; i < n; i++) { for (int j = 0; j < n; j++) e[i, j] = a[i, j] * ts; e[i, n] = b[i] * ts; }
            double norm = 0;
            for (int i = 0; i < m; i++) { double r = 0; for (int j = 0; j < m; j++) r += Math.Abs(e[i, j]); norm = Math.Max(norm, r); }
            int sq = norm > 0.5 ? (int)Math.Ceiling(Math.Log2(norm / 0.5)) : 0;
            double sc = Math.Pow(2, -sq);
            for (int i = 0; i < m; i++) for (int j = 0; j < m; j++) e[i, j] *= sc;
            var res = new double[m, m]; var term = new double[m, m];
            for (int i = 0; i < m; i++) { res[i, i] = 1; term[i, i] = 1; }
            for (int k = 1; k <= 20; k++)
            {
                term = Mul(term, e, m);
                for (int i = 0; i < m; i++) for (int j = 0; j < m; j++) { term[i, j] /= k; res[i, j] += term[i, j]; }
            }
            for (int s = 0; s < sq; s++) res = Mul(res, res, m);
            var ad = new double[n, n]; var bd = new double[n];
            for (int i = 0; i < n; i++) { for (int j = 0; j < n; j++) ad[i, j] = res[i, j]; bd[i] = res[i, n]; }
            return (ad, bd, c);
        }

        private static double[,] Mul(double[,] x, double[,] y, int m)
        {
            var r = new double[m, m];
            for (int i = 0; i < m; i++) for (int k = 0; k < m; k++) { double v = x[i, k]; if (v == 0) continue; for (int j = 0; j < m; j++) r[i, j] += v * y[k, j]; }
            return r;
        }

        private double[] Fill(double r) { var v = new double[P]; for (int i = 0; i < P; i++) v[i] = r; return v; }
    }
}
