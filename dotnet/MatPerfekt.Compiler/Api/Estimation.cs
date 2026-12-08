// Zustandsschätzung aus der Control System Toolbox: kalman, estim, lqg und Lsim für Zustandsmodelle mit mehreren
// Ein- und Ausgängen. Die Filterobjekte (KalmanFilter, ExtendedKalmanFilter, UnscentedKalmanFilter) stehen in Filters.cs.
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;

namespace MatPerfekt.Scripting
{
    /// <summary>Ergebnis von Kalman: Schätzer, Verstärkungen, Kovarianzen (wie [kest,L,P,M,Z] = kalman(…)).</summary>
    public sealed record KalmanResult(Ss Kest, Matrix L, Matrix P, Matrix M, Matrix Z)
    {
        public override string ToString() =>
            $"Kalman-Schätzer mit {Kest.Order} Zuständen, Eingänge [u; y] ({Kest.Nu}), Ausgänge [ŷ; x̂] ({Kest.Ny})\n\nL =\n{L}\n\nP =\n{P}" +
            (M != null ? $"\n\nM =\n{M}\n\nZ =\n{Z}" : "");
    }

    /// <summary>Antwort eines Zustandsmodells mit mehreren Ein- und Ausgängen: Y (eine Spalte je Ausgang), X (je Zustand).</summary>
    public sealed record MimoResponse(double[] T, Matrix Y, Matrix X)
    {
        /// <summary>Verlauf von Ausgang i (ab 0).</summary>
        public double[] Out(int i) => Y.GetColumn(i);
        /// <summary>Verlauf von Zustand i (ab 0).</summary>
        public double[] State(int i) => X.GetColumn(i);
    }

    public static partial class Script
    {
        /// <summary>
        /// Kalman-Filter für x' = A·x + B·u + G·w, y = C·x + D·u + H·w + v (zeitdiskret x[n+1] = …), wie kalman(sys, Qn, Rn, Nn).
        /// sys hat die Eingänge [u; w]: die letzten Qn.Rows sind das Prozessrauschen w, die ersten die bekannten Eingänge u.
        /// Qn, Rn, Nn: Kovarianzen von w, v und zwischen w und v. Der Schätzer Kest hat die Eingänge [u; y] und die Ausgänge
        /// [ŷ; x̂]. Zeitkontinuierlich: x̂' = A·x̂ + B·u + L·(y − C·x̂ − D·u). Zeitdiskret „current“ (Standard wie MATLAB):
        /// Ausgänge aus x̂[n|n] = x̂[n|n−1] + M·(y − C·x̂[n|n−1] − D·u), „delayed“: aus x̂[n|n−1]. P: stationäre Kovarianz des
        /// Schätzfehlers (zeitdiskret vor der Messung), Z: nach der Messung.
        /// </summary>
        public static KalmanResult Kalman(Ss sys, Matrix qn, Matrix rn, Matrix nn = null, string type = "current")
        {
            if (sys == null) throw new ArgumentNullException(nameof(sys));
            int n = sys.Order, ny = sys.Ny, nw = qn.Rows, nu = sys.Nu - nw;
            if (!qn.IsSquare || nw < 1) throw new ArgumentException("Kalman: Qn muss quadratisch sein (Kovarianz des Prozessrauschens w)");
            if (nu < 0) throw new ArgumentException($"Kalman: Qn ist {nw}×{nw}, sys hat aber nur {sys.Nu} Eingänge");
            if (rn.Rows != ny || rn.Cols != ny) throw new ArgumentException($"Kalman: Rn muss {ny}×{ny} sein (ein Messrauschen je Ausgang)");
            if (nn != null && (nn.Rows != nw || nn.Cols != ny)) throw new ArgumentException($"Kalman: Nn muss {nw}×{ny} sein");
            type = (type ?? "current").ToLowerInvariant();
            if (type != "current" && type != "delayed") throw new ArgumentException($"Kalman: Typ \"{type}\" gibt es nicht (\"current\" oder \"delayed\")");
            if (n == 0) throw new ArgumentException("Kalman: Das System hat keine Zustände");
            Matrix A = sys.A, C = sys.C, Bu = sys.B.Sub(0, 0, n, nu), G = sys.B.Sub(0, nu, n, nw), Du = sys.D.Sub(0, 0, ny, nu), H = sys.D.Sub(0, nu, ny, nw);
            nn ??= Matrix.Zeros(nw, ny);
            var qbar = G * qn * G.T;
            var rbar = rn + H * nn + nn.T * H.T + H * qn * H.T;
            var nbar = G * (qn * H.T + nn);
            if (!IsPositiveDefinite(rbar)) throw new ArgumentException("Kalman: Die Kovarianz des Messrauschens (R + H·N + N'·H' + H·Q·H') muss positiv definit sein");
            Matrix L, P, M = null, Z = null;
            if (!sys.IsDiscrete)
            {
                var (X, K, _) = Care(A.T, C.T, qbar, rbar, nbar);
                (L, P) = (K.T, Sym(X));
                var kest = new Ss(A - L * C, Matrix.Block(new[,] { { Bu - L * Du, L } }),
                    Matrix.Block(new[,] { { C }, { Matrix.Eye(n) } }), Matrix.Block(new[,] { { Du, Matrix.Zeros(ny, ny) }, { Matrix.Zeros(n, nu), Matrix.Zeros(n, ny) } }))
                    { Name = "Kalman-Schätzer", InputName = Names("u", nu).Concat(Names("y", ny)).ToArray(), OutputName = Names("ŷ", ny).Concat(Names("x̂", n)).ToArray() };
                return new KalmanResult(kest, L, P, null, null);
            }
            {
                var (X, _, _) = Dare(A.T, C.T, qbar, rbar, nbar);
                P = Sym(X);
                var s = Inv(C * P * C.T + rbar);
                L = (A * P * C.T + nbar) * s;
                M = P * C.T * s;
                Z = Sym(P - M * C * P);
                Matrix ak = A - L * C, bk = Matrix.Block(new[,] { { Bu - L * Du, L } }), ck, dk;
                if (type == "delayed")
                {
                    ck = Matrix.Block(new[,] { { C }, { Matrix.Eye(n) } });
                    dk = Matrix.Block(new[,] { { Du, Matrix.Zeros(ny, ny) }, { Matrix.Zeros(n, nu), Matrix.Zeros(n, ny) } });
                }
                else
                {
                    // ŷ[n|n] = C·x̂[n|n] + D·u + H·ŵ[n|n] mit ŵ[n|n] = (Q·H' + N)·(C·P·C' + R̄)⁻¹·(y − C·x̂[n|n−1] − D·u)
                    var imc = Matrix.Eye(n) - M * C;
                    var ky = C * M + H * (qn * H.T + nn) * s;
                    ck = Matrix.Block(new[,] { { C - ky * C }, { imc } });
                    dk = Matrix.Block(new[,] { { Du - ky * Du, ky }, { -M * Du, M } });
                }
                var kest = new Ss(ak, bk, ck, dk, sys.Ts)
                    { Name = "Kalman-Schätzer", InputName = Names("u", nu).Concat(Names("y", ny)).ToArray(), OutputName = Names("ŷ", ny).Concat(Names("x̂", n)).ToArray() };
                return new KalmanResult(kest, L, P, M, Z);
            }
        }

        /// <summary>
        /// Beobachter (Luenberger) mit gegebener Verstärkung L, wie estim(sys, L, sensors, known): x̂' = A·x̂ + B·u + L·(y − C·x̂ − D·u)
        /// (zeitdiskret x̂[n+1|n]). sensors: gemessene Ausgänge (Standard: alle), known: bekannte Eingänge (Standard: keine,
        /// alle Eingänge gelten als Rauschen). Eingänge [u_known; y_sensors], Ausgänge [ŷ_sensors; x̂].
        /// </summary>
        public static Ss Estim(Ss sys, Matrix l, int[] sensors = null, int[] known = null)
        {
            if (sys == null) throw new ArgumentNullException(nameof(sys));
            int n = sys.Order;
            sensors ??= Enumerable.Range(0, sys.Ny).ToArray();
            known ??= [];
            if (sensors.Any(i => i < 0 || i >= sys.Ny)) throw new ArgumentException($"Estim: sensors ab 0 bis {sys.Ny - 1}");
            if (known.Any(i => i < 0 || i >= sys.Nu)) throw new ArgumentException($"Estim: known ab 0 bis {sys.Nu - 1}");
            if (l.Rows != n || l.Cols != sensors.Length) throw new ArgumentException($"Estim: L muss {n}×{sensors.Length} sein (Zustände × gemessene Ausgänge)");
            var Cs = Rows(sys.C, sensors); var Bk = Cols(sys.B, known); var Dsk = Cols(Rows(sys.D, sensors), known);
            int ns = sensors.Length, nk = known.Length;
            return new Ss(sys.A - l * Cs, Matrix.Block(new[,] { { Bk - l * Dsk, l } }),
                Matrix.Block(new[,] { { Cs }, { Matrix.Eye(n) } }),
                Matrix.Block(new[,] { { Dsk, Matrix.Zeros(ns, ns) }, { Matrix.Zeros(n, nk), Matrix.Zeros(n, ns) } }), sys.Ts)
                { Name = "Beobachter", InputName = known.Select(i => $"u{i + 1}").Concat(sensors.Select(i => $"y{i + 1}")).ToArray(), OutputName = sensors.Select(i => $"ŷ{i + 1}").Concat(Names("x̂", n)).ToArray() };
        }

        /// <summary>
        /// LQG-Regler, wie lqg(sys, QXU, QWV): Zustandsrückführung u = −K·x̂ aus Lqr (Gewichte QXU = [Q N; N' R] auf [x; u]) und
        /// Kalman-Filter für x' = A·x + B·u + w, y = C·x + D·u + v mit QWV = [Qw Nwv; Nwv' Rv]. Der Regler hat den Eingang y und
        /// den Ausgang u und wird mit positiver Rückführung angeschlossen: Feedback(sys, reg, +1). Zeitdiskret „delayed“ (Standard)
        /// oder „current“ (u aus x̂[n|n]).
        /// </summary>
        public static Ss Lqg(Ss sys, Matrix qxu, Matrix qwv, string type = "delayed")
        {
            if (sys == null) throw new ArgumentNullException(nameof(sys));
            int n = sys.Order, nu = sys.Nu, ny = sys.Ny;
            if (qxu.Rows != n + nu || qxu.Cols != n + nu) throw new ArgumentException($"Lqg: QXU muss {n + nu}×{n + nu} sein (Zustände und Eingänge)");
            if (qwv.Rows != n + ny || qwv.Cols != n + ny) throw new ArgumentException($"Lqg: QWV muss {n + ny}×{n + ny} sein (Zustände und Ausgänge)");
            type = (type ?? "delayed").ToLowerInvariant();
            if (type != "current" && type != "delayed") throw new ArgumentException($"Lqg: Typ \"{type}\" gibt es nicht (\"delayed\" oder \"current\")");
            Matrix q = qxu.Sub(0, 0, n, n), nxu = qxu.Sub(0, n, n, nu), r = qxu.Sub(n, n, nu, nu);
            Matrix qw = qwv.Sub(0, 0, n, n), nwv = qwv.Sub(0, n, n, ny), rv = qwv.Sub(n, n, ny, ny);
            // Das Rauschen w wirkt auf jeden Zustand: Kalman mit G = I, H = 0
            var noisy = new Ss(sys.A, Matrix.Block(new[,] { { sys.B, Matrix.Eye(n) } }), sys.C, Matrix.Block(new[,] { { sys.D, Matrix.Zeros(ny, n) } }), sys.Ts);
            Matrix A = sys.A, B = sys.B, C = sys.C, D = sys.D;
            if (!sys.IsDiscrete)
            {
                var K = Lqr(A, B, q, r, nxu).K;
                var L = Kalman(noisy, qw, rv, nwv).L;
                return new Ss(A - B * K - L * C + L * D * K, L, -K, Matrix.Zeros(nu, ny)) { Name = "LQG-Regler" };
            }
            {
                var K = Dlqr(A, B, q, r, nxu).K;
                var kf = Kalman(noisy, qw, rv, nwv, type);
                var L = kf.L;
                if (type == "delayed") return new Ss(A - B * K - L * C + L * D * K, L, -K, Matrix.Zeros(nu, ny), sys.Ts) { Name = "LQG-Regler" };
                if (D.ToArray().Any(v => v != 0)) throw new ArgumentException("Lqg: \"current\" nur ohne Durchgriff (D = 0)");
                var M = kf.M;
                var imc = Matrix.Eye(n) - M * C;
                return new Ss(A - L * C - B * K * imc, L - B * K * M, -K * imc, -K * M, sys.Ts) { Name = "LQG-Regler" };
            }
        }

        /// <summary>
        /// Antwort eines Zustandsmodells mit mehreren Ein- und Ausgängen auf u (eine Spalte je Eingang, eine Zeile je Zeitpunkt),
        /// Eingang je Schritt gehalten (zoh). Zeitdiskret: t im Raster Ts. x0: Anfangszustand (Spalte), sonst 0.
        /// </summary>
        public static MimoResponse Lsim(Ss sys, Matrix u, double[] t, Matrix x0 = null)
        {
            if (sys == null) throw new ArgumentNullException(nameof(sys));
            if (u.Rows != t.Length || u.Cols != sys.Nu) throw new ArgumentException($"Lsim: u muss {t.Length}×{sys.Nu} sein (Zeitpunkte × Eingänge), nicht {u.Rows}×{u.Cols}");
            int n = sys.Order;
            if (x0 != null && x0.Length != n) throw new ArgumentException($"Lsim: x0 braucht {n} Werte");
            double dt = t.Length > 1 ? t[1] - t[0] : sys.IsDiscrete ? sys.Ts : 1;
            for (int i = 2; i < t.Length; i++)
                if (Math.Abs(t[i] - t[i - 1] - dt) > 1e-6 * Math.Max(dt, 1e-12)) throw new ArgumentException("Lsim: Zeitvektor muss gleichmäßig sein");
            if (sys.IsDiscrete && t.Length > 1 && Math.Abs(dt - sys.Ts) > 1e-9 * sys.Ts) throw new ArgumentException($"Lsim: Zeitschritt {Num(dt)} passt nicht zur Abtastzeit {Num(sys.Ts)}");
            var (ad, bd) = sys.IsDiscrete ? (sys.A, sys.B) : Discretize(sys.A, sys.B, dt);
            var x = x0 != null ? Matrix.FromRows(x0.ToArray().Select(v => new[] { v }).ToArray()) : Matrix.Zeros(n, 1);
            var Y = new Matrix(t.Length, sys.Ny); var X = new Matrix(t.Length, n);
            for (int k = 0; k < t.Length; k++)
            {
                var uk = u.Sub(k, 0, 1, sys.Nu).T;
                var yk = sys.C * x + sys.D * uk;
                for (int i = 0; i < sys.Ny; i++) Y[k, i] = yk[i, 0];
                for (int i = 0; i < n; i++) X[k, i] = x[i, 0];
                x = ad * x + bd * uk;
            }
            return new MimoResponse(t, Y, X);
        }

        /// <summary>Spalten nebeneinander als Matrix (je Signal eine Spalte), z. B. Lsim(kest, Columns(u, y), t).</summary>
        public static Matrix Columns(params double[][] signals)
        {
            if (signals.Length == 0) throw new ArgumentException("Columns: mindestens ein Signal");
            int len = signals[0].Length;
            if (signals.Any(s => s.Length != len)) throw new ArgumentException("Columns: Alle Signale brauchen gleich viele Werte");
            var m = new Matrix(len, signals.Length);
            for (int j = 0; j < signals.Length; j++) for (int i = 0; i < len; i++) m[i, j] = signals[j][i];
            return m;
        }

        private static IEnumerable<string> Names(string p, int n) => Enumerable.Range(1, n).Select(i => $"{p}{i}");
        private static Matrix Rows(Matrix m, int[] idx) { var r = new Matrix(idx.Length, m.Cols); for (int i = 0; i < idx.Length; i++) for (int j = 0; j < m.Cols; j++) r[i, j] = m[idx[i], j]; return r; }
        private static Matrix Cols(Matrix m, int[] idx) { var r = new Matrix(m.Rows, idx.Length); for (int i = 0; i < m.Rows; i++) for (int j = 0; j < idx.Length; j++) r[i, j] = m[i, idx[j]]; return r; }
        private static bool IsPositiveDefinite(Matrix m)
        {
            try { return Sym(m).Eig().All(z => z.Real > 0); } catch { return false; }
        }
    }
}
