// MatPerfekt Skript-API: Zerlegungen, FFT, Statistik und Differentialgleichungen (wie in MATLAB), gerechnet mit Math.NET Numerics.
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;
using MathNet.Numerics.IntegralTransforms;
using MathNet.Numerics.LinearAlgebra;
using MathNet.Numerics.Statistics;

namespace MatPerfekt.Scripting
{
    public static partial class Script
    {
        // ---- Zerlegungen ----
        /// <summary>A = U·S·V' mit var (U, S, V) = Svd(A)</summary>
        public static (Matrix U, Matrix S, Matrix V) Svd(Matrix a) { var s = a.ToMathNet().Svd(); return (s.U, s.W, s.VT.Transpose()); }
        /// <summary>A = Q·R mit var (Q, R) = Qr(A)</summary>
        public static (Matrix Q, Matrix R) Qr(Matrix a) { var q = a.ToMathNet().QR(MathNet.Numerics.LinearAlgebra.Factorization.QRMethod.Full); return (q.Q, q.R); }
        /// <summary>Obere Dreiecksmatrix R mit R'·R = A (A symmetrisch und positiv definit).</summary>
        public static Matrix Chol(Matrix a) => a.ToMathNet().Cholesky().Factor.Transpose();
        /// <summary>Pseudoinverse</summary>
        public static Matrix Pinv(Matrix a) => a.ToMathNet().PseudoInverse();
        /// <summary>Basis des Nullraums (Spalten)</summary>
        public static Matrix Null(Matrix a) { var s = a.ToMathNet().Svd(); return s.VT.Transpose().SubMatrix(0, a.Cols, s.Rank, a.Cols - s.Rank); }
        /// <summary>Orthonormale Basis des Bildraums (Spalten)</summary>
        public static Matrix Orth(Matrix a) { var s = a.ToMathNet().Svd(); return s.U.SubMatrix(0, a.Rows, 0, s.Rank); }

        // ---- Fourier ----
        public static Complex[] Fft(double[] x) => Fft(x.Select(v => new Complex(v, 0)).ToArray());
        public static Complex[] Fft(Complex[] x) { var y = (Complex[])x.Clone(); Fourier.Forward(y, FourierOptions.Matlab); return y; }
        public static Complex[] Ifft(Complex[] x) { var y = (Complex[])x.Clone(); Fourier.Inverse(y, FourierOptions.Matlab); return y; }
        /// <summary>Beträge, zum Beispiel Plot(Abs(Fft(x)))</summary>
        public static double[] Abs(Complex[] x) => x.Select(Complex.Abs).ToArray();

        // ---- Statistik ----
        public static double Median(double[] x) => Statistics.Median(x);
        /// <summary>Standardabweichung und Varianz der Stichprobe (geteilt durch n − 1)</summary>
        public static double Std(double[] x) => x.Length == 1 ? 0 : Statistics.StandardDeviation(x);
        public static double Var(double[] x) => x.Length == 1 ? 0 : Statistics.Variance(x);

        // ---- Differentialgleichungen ----
        /// <summary>Löst y' = f(t, y) mit Schrittweitensteuerung: var (t, y) = Ode45((t, y) => [y[1], -y[0]], [0, 10], [1, 0]). Jede Spalte von y ist ein Zustand.</summary>
        public static (double[] T, Matrix Y) Ode45(Func<double, double[], double[]> f, double[] tspan, double[] y0, double relTol = 1e-3, double absTol = 1e-6)
        {
            if (tspan.Length != 2) throw new ArgumentException("Ode45: tspan ist [Anfang, Ende]");
            double t = tspan[0], end = tspan[1], dir = Math.Sign(end - t), span = Math.Abs(end - t);
            var y = (double[])y0.Clone();
            var (ts, ys) = (new List<double> { t }, new List<double[]> { y });
            var k = new double[7][];
            k[0] = f(t, y);
            if (k[0].Length != y.Length) throw new ArgumentException($"Ode45: f liefert {k[0].Length} statt {y.Length} Werte");
            double Error(double[] e, double[] a, double[] b) => e.Select((v, i) => Math.Abs(v) / Math.Max(absTol, relTol * Math.Max(Math.Abs(a[i]), Math.Abs(b[i])))).DefaultIfEmpty(0).Max();
            double h = Math.Min(span / 10, 0.8 * Math.Pow(relTol, 0.2) / Math.Max(1e-12, relTol * Error(k[0], y, y)));
            while (dir * (end - t) > 1e-13 * span)
            {
                if (h < 1e-14 * Math.Max(Math.Abs(t), span)) throw new InvalidOperationException($"Ode45: Schrittweite zu klein bei t = {Num(t)}");
                double s = dir * Math.Min(h, Math.Abs(end - t));
                double[] Sum(double[] c) => y.Select((v, i) => v + s * c.Select((w, j) => w == 0 ? 0 : w * k[j][i]).Sum()).ToArray();
                double[] next = null;
                for (int j = 1; j < 7; j++) k[j] = f(t + Nodes[j] * s, next = Sum(Stages[j]));
                var e = y.Select((_, i) => s * ErrorWeights.Select((w, j) => w * k[j][i]).Sum()).ToArray();
                double r = Error(e, y, next);
                if (r <= 1) { t += s; y = next; k[0] = k[6]; ts.Add(t); ys.Add(y); }
                h = Math.Abs(s) * (double.IsFinite(r) ? Math.Clamp(0.8 * Math.Pow(Math.Max(r, 1e-10), -0.2), 0.2, 5) : 0.2);
            }
            return (ts.ToArray(), Matrix.FromRows(ys.ToArray()));
        }
        public static (double[] T, double[] Y) Ode45(Func<double, double, double> f, double[] tspan, double y0, double relTol = 1e-3, double absTol = 1e-6)
        {
            var (t, y) = Ode45((s, v) => new[] { f(s, v[0]) }, tspan, new[] { y0 }, relTol, absTol);
            return (t, y.GetColumn(0));
        }

        // Runge-Kutta-Verfahren nach Dormand und Prince, Ordnung 5 mit Fehlerschätzung der Ordnung 4
        private static readonly double[] Nodes = { 0, 1 / 5.0, 3 / 10.0, 4 / 5.0, 8 / 9.0, 1, 1 };
        private static readonly double[][] Stages =
        {
            new double[0],
            new[] { 1 / 5.0 },
            new[] { 3 / 40.0, 9 / 40.0 },
            new[] { 44 / 45.0, -56 / 15.0, 32 / 9.0 },
            new[] { 19372 / 6561.0, -25360 / 2187.0, 64448 / 6561.0, -212 / 729.0 },
            new[] { 9017 / 3168.0, -355 / 33.0, 46732 / 5247.0, 49 / 176.0, -5103 / 18656.0 },
            new[] { 35 / 384.0, 0, 500 / 1113.0, 125 / 192.0, -2187 / 6784.0, 11 / 84.0 },
        };
        private static readonly double[] ErrorWeights = { 71 / 57600.0, 0, -71 / 16695.0, 71 / 1920.0, -17253 / 339200.0, 22 / 525.0, -1 / 40.0 };
    }
}
