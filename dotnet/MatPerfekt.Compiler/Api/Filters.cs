// Filterobjekte zur Zustandsschätzung: lineares Kalman-Filter, Extended und Unscented Kalman Filter (wie
// extendedKalmanFilter/unscentedKalmanFilter der Control System Toolbox, additives Rauschen), Komplementärfilter und
// Lageschätzung aus Beschleunigung und Drehrate (Quaternion).
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;

namespace MatPerfekt.Scripting
{
    /// <summary>Gemeinsamer Teil der Kalman-Filter: Zustand, Kovarianz, Rauschen, Vorhersage und Korrektur.</summary>
    public abstract class StateFilter
    {
        private double[] x;
        private Matrix p, q, r;
        protected StateFilter(double[] x0, Matrix p0, Matrix q, Matrix r, string who)
        {
            Who = who;
            if (x0 == null || x0.Length == 0) throw new ArgumentException($"{who}: Anfangszustand x0 fehlt");
            x = (double[])x0.Clone();
            StateCovariance = p0 ?? Matrix.Eye(x.Length);
            ProcessNoise = q ?? Matrix.Eye(x.Length);
            if (r != null) MeasurementNoise = r;
        }
        protected string Who { get; }
        /// <summary>Geschätzter Zustand x̂.</summary>
        public double[] State { get => (double[])x.Clone(); set { if (value == null || value.Length != x.Length) throw new ArgumentException($"{Who}: State braucht {x.Length} Werte"); x = (double[])value.Clone(); } }
        protected double[] X { get => x; set => x = value; }
        /// <summary>Kovarianz des Schätzfehlers P.</summary>
        public Matrix StateCovariance { get => p; set => p = Square(value, x.Length, "StateCovariance"); }
        /// <summary>Kovarianz Q des Prozessrauschens (additiv).</summary>
        public Matrix ProcessNoise { get => q; set => q = Square(value, x.Length, "ProcessNoise"); }
        /// <summary>Kovarianz R des Messrauschens (additiv). Eine Zahl gilt für jede Messung gleich.</summary>
        public Matrix MeasurementNoise { get => r; set => r = value.IsSquare ? value : throw new ArgumentException($"{Who}: MeasurementNoise muss quadratisch sein"); }
        /// <summary>Residuum der letzten Korrektur y − ŷ und seine Kovarianz S.</summary>
        public double[] Residual { get; protected set; } = [];
        public Matrix ResidualCovariance { get; protected set; }

        private Matrix Square(Matrix m, int n, string name)
        {
            if (m == null) throw new ArgumentNullException(name);
            if (m.Length == 1 && n > 1) return Matrix.Eye(n) * m[0, 0];
            if (m.Rows != n || m.Cols != n) throw new ArgumentException($"{Who}: {name} muss {n}×{n} sein");
            return m;
        }
        protected Matrix Noise(int ny)
        {
            var rr = r ?? Matrix.Eye(ny);
            if (rr.Length == 1 && ny > 1) return Matrix.Eye(ny) * rr[0, 0];
            if (rr.Rows != ny) throw new ArgumentException($"{Who}: MeasurementNoise passt nicht zu {ny} Messwerten");
            return rr;
        }
        protected static Matrix Col(double[] v) => Matrix.FromRows(v.Select(z => new[] { z }).ToArray());
        protected static double[] Vec(Matrix m) => Enumerable.Range(0, m.Rows).Select(i => m[i, 0]).ToArray();
        protected static Matrix Sym(Matrix m) => (m + m.T) / 2;

        /// <summary>Lineare Korrektur mit Messmatrix H und Vorhersage ŷ; gemeinsam für KF und EKF.</summary>
        protected double[] CorrectLinear(double[] y, double[] yHat, Matrix h)
        {
            if (y.Length != yHat.Length) throw new ArgumentException($"{Who}: {y.Length} Messwerte, das Messmodell liefert {yHat.Length}");
            var rr = Noise(y.Length);
            var s = h * p * h.T + rr;
            var k = p * h.T * s.Inv();
            Residual = y.Select((v, i) => v - yHat[i]).ToArray();
            ResidualCovariance = s;
            x = Vec(Col(x) + k * Col(Residual));
            p = Sym(p - k * s * k.T);
            return State;
        }
        protected void SetCovariance(Matrix m) => p = Sym(m);
        public override string ToString() => $"{Who}: x̂ = [{string.Join(", ", x.Select(Script.Num))}]";
    }

    /// <summary>
    /// Lineares Kalman-Filter x[k+1] = A·x[k] + B·u[k] + w, y = C·x + D·u + v (wie trackingKF mit eigenen Matrizen):
    /// Predict(u) rechnet x̂ und P einen Schritt weiter, Correct(y) nimmt eine Messung auf.
    /// </summary>
    public sealed class KalmanFilter : StateFilter
    {
        public Matrix A { get; } public Matrix C { get; } public Matrix B { get; } public Matrix D { get; }
        public KalmanFilter(Matrix a, Matrix c, Matrix q = null, Matrix r = null, double[] x0 = null, Matrix p0 = null, Matrix b = null, Matrix d = null)
            : base(x0 ?? new double[a.Rows], p0, q, r, "KalmanFilter")
        {
            if (!a.IsSquare) throw new ArgumentException("KalmanFilter: A muss quadratisch sein");
            if (c.Cols != a.Rows) throw new ArgumentException($"KalmanFilter: C braucht {a.Rows} Spalten");
            if (X.Length != a.Rows) throw new ArgumentException($"KalmanFilter: x0 braucht {a.Rows} Werte");
            if (b != null && b.Rows != a.Rows) throw new ArgumentException($"KalmanFilter: B braucht {a.Rows} Zeilen");
            if (d != null && (b == null || d.Rows != c.Rows || d.Cols != b.Cols)) throw new ArgumentException("KalmanFilter: D passt nicht zu B und C");
            A = a; C = c; B = b; D = d;
        }
        /// <summary>Aus einem zeitdiskreten Zustandsmodell (Eingänge u, Ausgänge y).</summary>
        public KalmanFilter(Ss sys, Matrix q, Matrix r, double[] x0 = null, Matrix p0 = null)
            : this(sys.A, sys.C, q, r, x0, p0, sys.B, sys.D)
        {
            if (!sys.IsDiscrete) throw new ArgumentException("KalmanFilter: Das Modell muss zeitdiskret sein (vorher C2d)");
        }

        /// <summary>Vorhersage x̂ ← A·x̂ + B·u, P ← A·P·A' + Q.</summary>
        public double[] Predict(params double[] u)
        {
            var x = A * Col(X);
            if (B != null)
            {
                if (u.Length != B.Cols) throw new ArgumentException($"KalmanFilter: Predict braucht {B.Cols} Eingangswerte");
                x += B * Col(u);
            }
            else if (u.Length > 0) throw new ArgumentException("KalmanFilter: ohne B gibt es keinen Eingang");
            X = Vec(x);
            SetCovariance(A * StateCovariance * A.T + ProcessNoise);
            return State;
        }

        /// <summary>Korrektur mit der Messung y (bei Durchgriff D mit dem Eingang u des Schritts).</summary>
        public double[] Correct(double[] y, double[] u = null)
        {
            var yHat = C * Col(X);
            if (D != null && u != null) yHat += D * Col(u);
            return CorrectLinear(y, Vec(yHat), C);
        }
        public double[] Correct(double y) => Correct(new[] { y });
    }

    /// <summary>
    /// Extended Kalman Filter wie extendedKalmanFilter: x[k+1] = f(x[k], u[k]) + w, y = h(x) + v. Ohne Jacobi-Matrizen
    /// rechnet es sie mit zentralen Differenzen.
    /// </summary>
    public sealed class ExtendedKalmanFilter : StateFilter
    {
        private readonly Func<double[], double[], double[]> f;
        private readonly Func<double[], double[]> h;
        public ExtendedKalmanFilter(Func<double[], double[], double[]> stateTransition, Func<double[], double[]> measurement, double[] x0, Matrix p0 = null, Matrix q = null, Matrix r = null)
            : base(x0, p0, q, r, "ExtendedKalmanFilter")
        {
            f = stateTransition ?? throw new ArgumentNullException(nameof(stateTransition));
            h = measurement ?? throw new ArgumentNullException(nameof(measurement));
        }
        public ExtendedKalmanFilter(Func<double[], double[]> stateTransition, Func<double[], double[]> measurement, double[] x0, Matrix p0 = null, Matrix q = null, Matrix r = null)
            : this((x, _) => stateTransition(x), measurement, x0, p0, q, r) { }
        /// <summary>Jacobi-Matrix ∂f/∂x(x, u), sonst numerisch.</summary>
        public Func<double[], double[], Matrix> StateTransitionJacobian { get; set; }
        /// <summary>Jacobi-Matrix ∂h/∂x(x), sonst numerisch.</summary>
        public Func<double[], Matrix> MeasurementJacobian { get; set; }

        public double[] Predict(params double[] u)
        {
            var x = X;
            var F = StateTransitionJacobian?.Invoke(x, u) ?? Jacobian(z => f(z, u), x);
            X = Check(f(x, u), x.Length, "f");
            SetCovariance(F * StateCovariance * F.T + ProcessNoise);
            return State;
        }
        public double[] Correct(params double[] y)
        {
            var H = MeasurementJacobian?.Invoke(X) ?? Jacobian(h, X);
            return CorrectLinear(y, h(X), H);
        }
        private double[] Check(double[] v, int n, string name) => v != null && v.Length == n ? v : throw new ArgumentException($"{Who}: {name} muss {n} Werte liefern");

        /// <summary>Zentrale Differenzen mit Schritt √ε·max(|xᵢ|, 1).</summary>
        internal static Matrix Jacobian(Func<double[], double[]> g, double[] x)
        {
            var y0 = g(x);
            var J = new Matrix(y0.Length, x.Length);
            for (int j = 0; j < x.Length; j++)
            {
                double d = 1.4901161193847656e-8 * Math.Max(Math.Abs(x[j]), 1);
                var xp = (double[])x.Clone(); var xm = (double[])x.Clone(); xp[j] += d; xm[j] -= d;
                var yp = g(xp); var ym = g(xm);
                for (int i = 0; i < y0.Length; i++) J[i, j] = (yp[i] - ym[i]) / (2 * d);
            }
            return J;
        }
    }

    /// <summary>
    /// Unscented Kalman Filter wie unscentedKalmanFilter (additives Rauschen, Alpha = 1e-3, Beta = 2, Kappa = 0):
    /// Sigma-Punkte statt Jacobi-Matrizen, genauer bei starken Nichtlinearitäten. Zahlen wie MATLAB (MatlabCompatible).
    /// </summary>
    public sealed class UnscentedKalmanFilter : StateFilter
    {
        private readonly Func<double[], double[], double[]> f;
        private readonly Func<double[], double[]> h;
        public UnscentedKalmanFilter(Func<double[], double[], double[]> stateTransition, Func<double[], double[]> measurement, double[] x0, Matrix p0 = null, Matrix q = null, Matrix r = null)
            : base(x0, p0, q, r, "UnscentedKalmanFilter")
        {
            f = stateTransition ?? throw new ArgumentNullException(nameof(stateTransition));
            h = measurement ?? throw new ArgumentNullException(nameof(measurement));
        }
        public UnscentedKalmanFilter(Func<double[], double[]> stateTransition, Func<double[], double[]> measurement, double[] x0, Matrix p0 = null, Matrix q = null, Matrix r = null)
            : this((x, _) => stateTransition(x), measurement, x0, p0, q, r) { }
        public double Alpha { get; set; } = 1e-3;
        /// <summary>Beta (2: optimal für Normalverteilung) geht nur mit MatlabCompatible = false in die Gewichte ein.</summary>
        public double Beta { get; set; } = 2;
        public double Kappa { get; set; } = 0;
        /// <summary>
        /// true (Standard): Gewicht des mittleren Sigma-Punkts in der Kovarianz wie MATLAB R2025b (Wc0 = Wm0; die Wurzelform dort
        /// lässt den Beta-Anteil weg). false: Lehrbuch nach Wan/van der Merwe, Wc0 = Wm0 + 1 − Alpha² + Beta.
        /// </summary>
        public bool MatlabCompatible { get; set; } = true;

        private (double[][] pts, double[] wm, double[] wc) Sigma()
        {
            int n = X.Length;
            if (!(Alpha > 0 && Alpha <= 1)) throw new ArgumentException($"{Who}: 0 < Alpha ≤ 1");
            double c = Alpha * Alpha * (n + Kappa);
            var S = Chol(StateCovariance * c);
            var pts = new double[2 * n + 1][];
            pts[0] = X;
            for (int i = 0; i < n; i++)
            {
                pts[1 + i] = X.Select((v, k) => v + S[k, i]).ToArray();
                pts[1 + n + i] = X.Select((v, k) => v - S[k, i]).ToArray();
            }
            var wm = new double[2 * n + 1]; var wc = new double[2 * n + 1];
            wm[0] = 1 - n / c; wc[0] = MatlabCompatible ? wm[0] : wm[0] + 1 - Alpha * Alpha + Beta;
            for (int i = 1; i <= 2 * n; i++) wm[i] = wc[i] = 1 / (2 * c);
            return (pts, wm, wc);
        }

        public double[] Predict(params double[] u)
        {
            var (pts, wm, wc) = Sigma();
            var fx = pts.Select(p => f(p, u)).ToArray();
            int n = X.Length;
            if (fx.Any(v => v == null || v.Length != n)) throw new ArgumentException($"{Who}: f muss {n} Werte liefern");
            var mean = Mean(fx, wm);
            X = mean;
            SetCovariance(Cov(fx, mean, fx, mean, wc) + ProcessNoise);
            return State;
        }

        public double[] Correct(params double[] y)
        {
            var (pts, wm, wc) = Sigma();
            var hy = pts.Select(p => h(p)).ToArray();
            if (hy.Any(v => v == null || v.Length != y.Length)) throw new ArgumentException($"{Who}: {y.Length} Messwerte, das Messmodell liefert {hy[0]?.Length}");
            var yHat = Mean(hy, wm);
            var pyy = Cov(hy, yHat, hy, yHat, wc) + Noise(y.Length);
            var pxy = Cov(pts, X, hy, yHat, wc);
            var k = pxy * pyy.Inv();
            Residual = y.Select((v, i) => v - yHat[i]).ToArray();
            ResidualCovariance = pyy;
            X = Vec(Col(X) + k * Col(Residual));
            SetCovariance(StateCovariance - k * pyy * k.T);
            return State;
        }

        private static double[] Mean(double[][] pts, double[] w)
        {
            var m = new double[pts[0].Length];
            for (int i = 0; i < pts.Length; i++) for (int k = 0; k < m.Length; k++) m[k] += w[i] * pts[i][k];
            return m;
        }
        private static Matrix Cov(double[][] a, double[] ma, double[][] b, double[] mb, double[] w)
        {
            var c = new Matrix(ma.Length, mb.Length);
            for (int i = 0; i < a.Length; i++)
                for (int r = 0; r < ma.Length; r++) for (int s = 0; s < mb.Length; s++) c[r, s] += w[i] * (a[i][r] - ma[r]) * (b[i][s] - mb[s]);
            return c;
        }
        /// <summary>Untere Cholesky-Zerlegung P = S·S'.</summary>
        private Matrix Chol(Matrix p)
        {
            int n = p.Rows;
            var s = new Matrix(n, n);
            for (int j = 0; j < n; j++)
            {
                double d = p[j, j];
                for (int k = 0; k < j; k++) d -= s[j, k] * s[j, k];
                if (!(d > 0)) throw new InvalidOperationException($"{Who}: Die Kovarianz ist nicht positiv definit");
                s[j, j] = Math.Sqrt(d);
                for (int i = j + 1; i < n; i++)
                {
                    double v = p[i, j];
                    for (int k = 0; k < j; k++) v -= s[i, k] * s[j, k];
                    s[i, j] = v / s[j, j];
                }
            }
            return s;
        }
    }

    /// <summary>
    /// Komplementärfilter für einen Winkel: Drehrate integrieren (gut bei schnellen Änderungen, driftet) und mit dem Winkel aus
    /// der Beschleunigung (verrauscht, aber ohne Drift) mischen: φ ← α·(φ + ω·Ts) + (1 − α)·φ_acc mit α = T/(T + Ts).
    /// </summary>
    public sealed class ComplementaryFilter
    {
        public ComplementaryFilter(double ts, double timeConstant, double angle0 = 0)
        {
            if (!(ts > 0)) throw new ArgumentException("ComplementaryFilter: Abtastzeit Ts > 0");
            if (!(timeConstant >= 0)) throw new ArgumentException("ComplementaryFilter: Zeitkonstante T ≥ 0");
            Ts = ts; TimeConstant = timeConstant; Angle = angle0;
        }
        public double Ts { get; }
        /// <summary>Übergangszeitkonstante T: darunter zählt der Kreisel, darüber die Beschleunigung.</summary>
        public double TimeConstant { get; set; }
        public double Alpha => TimeConstant / (TimeConstant + Ts);
        public double Angle { get; private set; }
        /// <summary>Ein Schritt mit dem Winkel aus der Beschleunigung (rad) und der Drehrate (rad/s); gibt den Winkel zurück.</summary>
        public double Step(double accelAngle, double gyroRate)
        {
            Angle = Alpha * (Angle + gyroRate * Ts) + (1 - Alpha) * accelAngle;
            return Angle;
        }
    }

    /// <summary>Quaternion w + x·i + y·j + z·k für Drehungen (Einheitsquaternion), mit Euler-Winkeln.</summary>
    public readonly record struct Quaternion(double W, double X, double Y, double Z)
    {
        public static Quaternion Identity => new(1, 0, 0, 0);
        public static Quaternion operator *(Quaternion a, Quaternion b) => new(
            a.W * b.W - a.X * b.X - a.Y * b.Y - a.Z * b.Z,
            a.W * b.X + a.X * b.W + a.Y * b.Z - a.Z * b.Y,
            a.W * b.Y - a.X * b.Z + a.Y * b.W + a.Z * b.X,
            a.W * b.Z + a.X * b.Y - a.Y * b.X + a.Z * b.W);
        public Quaternion Conj => new(W, -X, -Y, -Z);
        public double Norm => Math.Sqrt(W * W + X * X + Y * Y + Z * Z);
        public Quaternion Normalize() { var n = Norm; return new(W / n, X / n, Y / n, Z / n); }
        /// <summary>Drehung um die Achse (normiert) um den Winkel in rad.</summary>
        public static Quaternion FromAxisAngle(double ax, double ay, double az, double angle)
        {
            double n = Math.Sqrt(ax * ax + ay * ay + az * az), s = Math.Sin(angle / 2) / (n > 0 ? n : 1);
            return new(Math.Cos(angle / 2), ax * s, ay * s, az * s);
        }
        /// <summary>Aus Euler-Winkeln (Roll um x, Pitch um y, Yaw um z, Reihenfolge ZYX wie in der Luftfahrt), in rad.</summary>
        public static Quaternion FromEuler(double roll, double pitch, double yaw)
        {
            double cr = Math.Cos(roll / 2), sr = Math.Sin(roll / 2), cp = Math.Cos(pitch / 2), sp = Math.Sin(pitch / 2), cy = Math.Cos(yaw / 2), sy = Math.Sin(yaw / 2);
            return new(cr * cp * cy + sr * sp * sy, sr * cp * cy - cr * sp * sy, cr * sp * cy + sr * cp * sy, cr * cp * sy - sr * sp * cy);
        }
        /// <summary>Euler-Winkel [Roll, Pitch, Yaw] in rad (ZYX).</summary>
        public double[] Euler()
        {
            double roll = Math.Atan2(2 * (W * X + Y * Z), 1 - 2 * (X * X + Y * Y));
            double pitch = Math.Asin(Math.Clamp(2 * (W * Y - Z * X), -1, 1));
            double yaw = Math.Atan2(2 * (W * Z + X * Y), 1 - 2 * (Y * Y + Z * Z));
            return [roll, pitch, yaw];
        }
        /// <summary>Vektor v (im Körpersystem) ins Bezugssystem drehen: q·v·q*.</summary>
        public double[] Rotate(double[] v)
        {
            var r = this * new Quaternion(0, v[0], v[1], v[2]) * Conj;
            return [r.X, r.Y, r.Z];
        }
        public override string ToString() => $"{Script.Num(W)} + {Script.Num(X)}i + {Script.Num(Y)}j + {Script.Num(Z)}k";
    }

    /// <summary>
    /// Lage aus Beschleunigungssensor und Kreisel (6 Achsen) mit einem Komplementärfilter auf Quaternionen (Mahony,
    /// nur P-Anteil): Die Drehrate wird integriert, die Abweichung zwischen gemessener und erwarteter Schwerkraftrichtung
    /// dreht langsam nach (Gain Kp). Ohne Magnetometer bleibt der Gierwinkel (Yaw) frei und driftet mit dem Kreisel.
    /// Einheiten: Beschleunigung beliebig (nur die Richtung zählt), Drehrate in rad/s. Achsen wie der Sensor (z nach oben in Ruhe).
    /// </summary>
    public sealed class ImuFilter
    {
        public ImuFilter(double sampleRate, double gain = 1)
        {
            if (!(sampleRate > 0)) throw new ArgumentException("ImuFilter: Abtastrate > 0");
            SampleRate = sampleRate; Gain = gain;
        }
        public double SampleRate { get; }
        /// <summary>Kp in 1/s: wie schnell die Beschleunigung die Lage nachzieht (0: nur Kreisel).</summary>
        public double Gain { get; set; }
        public Quaternion Orientation { get; set; } = Quaternion.Identity;
        /// <summary>Euler-Winkel [Roll, Pitch, Yaw] in rad.</summary>
        public double[] Euler => Orientation.Euler();

        /// <summary>Ein Schritt; gibt die neue Lage zurück.</summary>
        public Quaternion Step(double[] accel, double[] gyro)
        {
            if (accel?.Length != 3 || gyro?.Length != 3) throw new ArgumentException("ImuFilter: Beschleunigung und Drehrate je 3 Werte (x, y, z)");
            double gx = gyro[0], gy = gyro[1], gz = gyro[2];
            double an = Math.Sqrt(accel.Sum(v => v * v));
            if (an > 0 && Gain > 0)
            {
                double ax = accel[0] / an, ay = accel[1] / an, az = accel[2] / an;
                var q = Orientation;
                // erwartete Richtung von „oben“ im Körpersystem: R' · [0 0 1]
                double vx = 2 * (q.X * q.Z - q.W * q.Y), vy = 2 * (q.W * q.X + q.Y * q.Z), vz = q.W * q.W - q.X * q.X - q.Y * q.Y + q.Z * q.Z;
                // Fehler = gemessen × erwartet, als zusätzliche Drehrate
                gx += Gain * (ay * vz - az * vy); gy += Gain * (az * vx - ax * vz); gz += Gain * (ax * vy - ay * vx);
            }
            double dt = 1 / SampleRate, w = Math.Sqrt(gx * gx + gy * gy + gz * gz);
            var dq = w > 0 ? Quaternion.FromAxisAngle(gx, gy, gz, w * dt) : Quaternion.Identity;
            Orientation = (Orientation * dq).Normalize();
            return Orientation;
        }
    }
}
