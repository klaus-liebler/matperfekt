// MatPerfekt Skript-API: Histogramme, Kovarianz, Korrelation, Perzentile und Modalwert (wie MATLAB histcounts, histogram,
// cov, corrcoef, prctile, quantile, mode). Die Klasseneinteilung folgt MATLABs Regeln (Scott, ganze Zahlen, „schöne“
// Klassenbreiten 1, 2, 3, 5 · 10^k), damit Kanten und Zählungen mit MATLAB übereinstimmen.
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;

namespace MatPerfekt.Scripting
{
    /// <summary>Ergebnis von Histcounts: N[k] Werte in [Edges[k], Edges[k+1]) (letzte Klasse mit rechtem Rand)</summary>
    public sealed class HistCounts
    {
        public double[] N { get; }
        public double[] Edges { get; }
        public HistCounts(double[] n, double[] edges) { N = n; Edges = edges; }
        /// <summary>var (n, edges) = Histcounts(x)</summary>
        public void Deconstruct(out double[] n, out double[] edges) { n = N; edges = Edges; }
        /// <summary>Breite je Klasse</summary>
        public double[] BinWidth => Enumerable.Range(0, N.Length).Select(k => Edges[k + 1] - Edges[k]).ToArray();
        public override string ToString() => $"N = [{string.Join(" ", N.Select(Script.Num))}], Edges = [{string.Join(" ", Edges.Select(Script.Num))}]";
    }

    public static partial class Script
    {
        // ---- Histogramme ----
        /// <summary>
        /// Häufigkeiten wie MATLAB histcounts(x): Klassenbreite nach Scott (3,5·σ/n^⅓) auf 1, 2, 3, 5 · 10^k gerundet, bei
        /// ganzen Zahlen (Spannweite ≤ 50) je Zahl eine Klasse. normalization: "count", "probability", "percentage",
        /// "countdensity", "pdf", "cumcount", "cdf".
        /// </summary>
        public static HistCounts Histcounts(double[] x, string normalization = "count")
        {
            var v = Finite(x);
            if (v.Length == 0) return Norm(new HistCounts([], [0, 1]), x, normalization);
            double lo = v.Min(), hi = v.Max();
            double[] edges;
            if (v.All(e => e == Math.Floor(e)) && hi - lo <= 50) edges = IntegerEdges(lo, hi);
            else
            {
                double sd = v.Length > 1 ? Std(v) : 0;
                edges = BinPicker(lo, hi, null, 3.5 * sd / Math.Pow(v.Length, 1.0 / 3));
            }
            return Norm(Count(x, edges), x, normalization);
        }

        /// <summary>nbins Klassen mit „schönen“ Kanten wie MATLAB histcounts(x, nbins)</summary>
        public static HistCounts Histcounts(double[] x, int nbins, string normalization = "count")
        {
            if (nbins < 1) throw new ArgumentException("Histcounts: nbins ≥ 1");
            var v = Finite(x);
            if (v.Length == 0) return Norm(new HistCounts(new double[nbins], Linspace(0, 1, nbins + 1)), x, normalization);
            double lo = v.Min(), hi = v.Max();
            return Norm(Count(x, BinPicker(lo, hi, nbins, (hi - lo) / nbins)), x, normalization);
        }

        /// <summary>Klassen mit vorgegebenen Kanten (aufsteigend): Histcounts(x, [0, 1, 2, 5])</summary>
        public static HistCounts Histcounts(double[] x, double[] edges, string normalization = "count")
        {
            if (edges == null || edges.Length < 2) throw new ArgumentException("Histcounts: mindestens zwei Kanten");
            for (int i = 1; i < edges.Length; i++) if (!(edges[i] > edges[i - 1])) throw new ArgumentException("Histcounts: Die Kanten müssen aufsteigen");
            return Norm(Count(x, (double[])edges.Clone()), x, normalization);
        }

        /// <summary>Klassen fester Breite (wie histcounts(x, 'BinWidth', w)): linke Kante ein Vielfaches von w</summary>
        public static HistCounts HistcountsWidth(double[] x, double binWidth, string normalization = "count")
        {
            if (!(binWidth > 0)) throw new ArgumentException("HistcountsWidth: Breite > 0");
            var v = Finite(x);
            if (v.Length == 0) return Norm(new HistCounts([], [0, binWidth]), x, normalization);
            double lo = v.Min(), hi = v.Max();
            double left = Math.Min(binWidth * Math.Floor(lo / binWidth), lo);
            int n = Math.Max(1, (int)Math.Ceiling((hi - left) / binWidth));
            var edges = Enumerable.Range(0, n + 1).Select(k => k == n ? Math.Max(left + n * binWidth, hi) : left + k * binWidth).ToArray();
            return Norm(Count(x, edges), x, normalization);
        }

        /// <summary>
        /// Histogramm in das aktuelle Diagramm (wie histogram(x)), Klassen wie Histcounts. Gibt die Zählung zurück.
        /// Histogram(x, 20), Histogram(x, normalization: "pdf") und dazu die Dichte als Linie.
        /// </summary>
        public static HistCounts Histogram(double[] x, int nbins = 0, string label = null, string normalization = "count")
        {
            var h = nbins > 0 ? Histcounts(x, nbins, normalization) : Histcounts(x, normalization);
            PlotHist(h, label);
            return h;
        }
        /// <summary>Histogramm mit vorgegebenen Kanten</summary>
        public static HistCounts Histogram(double[] x, double[] edges, string label = null, string normalization = "count")
        {
            var h = Histcounts(x, edges, normalization);
            PlotHist(h, label);
            return h;
        }

        private static void PlotHist(HistCounts h, string label) =>
            Ask("plot", w =>
            {
                WriteArray(w, "x", h.Edges); WriteArray(w, "y", h.N.Append(double.NaN));
                w.WriteString("label", label ?? ""); if (label == null) w.WriteBoolean("nolegend", true);
                w.WriteString("style", "hist");
            });

        private static double[] Finite(double[] x) => x.Where(double.IsFinite).ToArray();

        /// <summary>Zählen: [e_k, e_k+1), die letzte Klasse schließt den rechten Rand ein; außerhalb und NaN zählen nicht</summary>
        private static HistCounts Count(double[] x, double[] edges)
        {
            int n = edges.Length - 1;
            var c = new double[n];
            foreach (var v in x)
            {
                if (!(v >= edges[0] && v <= edges[n])) continue;
                int k = Array.BinarySearch(edges, v);
                if (k < 0) k = ~k - 1;
                c[Math.Min(k, n - 1)]++;
            }
            return new HistCounts(c, edges);
        }

        private static HistCounts Norm(HistCounts h, double[] x, string normalization)
        {
            double total = x.Count(v => !double.IsNaN(v));
            var w = h.BinWidth;
            double[] n = (normalization ?? "count").ToLowerInvariant() switch
            {
                "count" => h.N,
                "probability" => h.N.Select(v => v / total).ToArray(),
                "percentage" => h.N.Select(v => 100 * v / total).ToArray(),
                "countdensity" => h.N.Select((v, k) => v / w[k]).ToArray(),
                "pdf" => h.N.Select((v, k) => v / total / w[k]).ToArray(),
                "cumcount" => Cumsum(h.N),
                "cdf" => Cumsum(h.N).Select(v => v / total).ToArray(),
                _ => throw new ArgumentException($"Histcounts: Normierung \"{normalization}\" gibt es nicht (count, probability, percentage, countdensity, pdf, cumcount, cdf)"),
            };
            return new HistCounts(n, h.Edges);
        }

        /// <summary>Ganze Zahlen: je Zahl eine Klasse, Kanten auf halben Zahlen</summary>
        private static double[] IntegerEdges(double lo, double hi)
        {
            double left = Math.Floor(lo) - 0.5, right = Math.Ceiling(hi) + 0.5;
            int n = (int)Math.Round(right - left);
            return Enumerable.Range(0, n + 1).Select(k => left + k).ToArray();
        }

        /// <summary>Kanten wie MATLABs binpicker: „schöne“ Breite, linke Kante ein Vielfaches davon</summary>
        private static double[] BinPicker(double xmin, double xmax, int? nbins, double rawBinWidth)
        {
            double xscale = Math.Max(Math.Abs(xmin), Math.Abs(xmax)), xrange = xmax - xmin;
            rawBinWidth = Math.Max(rawBinWidth, Eps(xscale));
            double left, right, binWidth;
            int count;
            if (xrange > Math.Max(Math.Sqrt(Eps(xscale)), double.Epsilon))
            {
                double pow10 = Math.Pow(10, Math.Floor(Math.Log10(rawBinWidth))), rel = rawBinWidth / pow10;
                if (nbins == null)
                {
                    binWidth = pow10 * (rel < 1.5 ? 1 : rel < 2.5 ? 2 : rel < 4 ? 3 : rel < 7.5 ? 5 : 10);
                    left = Math.Max(Math.Min(binWidth * Math.Floor(xmin / binWidth), xmin), -double.MaxValue);
                    count = Math.Max(1, (int)Math.Ceiling((xmax - left) / binWidth));
                }
                else
                {
                    binWidth = pow10 * Math.Floor(rel);
                    left = Math.Max(Math.Min(binWidth * Math.Floor(xmin / binWidth), xmin), -double.MaxValue);
                    count = nbins.Value;
                    if (count > 1)
                    {
                        double ll = (xmax - left) / count, ul = (xmax - left) / (count - 1), p10 = Math.Pow(10, Math.Floor(Math.Log10(ul - ll)));
                        binWidth = p10 * Math.Ceiling(ll / p10);
                    }
                }
                right = Math.Min(Math.Max(left + count * binWidth, xmax), double.MaxValue);
            }
            else
            {
                // (fast) konstante Daten
                count = nbins ?? 1;
                double range = Math.Max(1, Math.Ceiling(count * Eps(xscale)));
                left = Math.Floor(2 * (xmin - range / 4)) / 2;
                right = Math.Ceiling(2 * (xmax + range / 4)) / 2;
                binWidth = (right - left) / count;
            }
            var e = new double[count + 1];
            e[0] = left; e[count] = right;
            for (int k = 1; k < count; k++) e[k] = left + k * binWidth;
            return e;
        }

        // ---- Kovarianz und Korrelation ----
        /// <summary>Varianz eines Vektors (wie cov(x)); w = 1 teilt durch n statt n − 1</summary>
        public static double Cov(double[] x, int w = 0) => CovMatrix(Matrix.Column(x), w)[0, 0];
        /// <summary>2×2-Kovarianzmatrix von x und y (wie cov(x, y))</summary>
        public static Matrix Cov(double[] x, double[] y, int w = 0)
        {
            if (x.Length != y.Length) throw new ArgumentException($"Cov: x hat {x.Length}, y hat {y.Length} Werte");
            return CovMatrix(Matrix.FromRows(x, y).T, w);
        }
        /// <summary>Kovarianzmatrix der Spalten (Variablen in Spalten, Beobachtungen in Zeilen)</summary>
        public static Matrix Cov(Matrix a, int w = 0) => CovMatrix(a.Rows == 1 ? a.T : a, w);

        private static Matrix CovMatrix(Matrix a, int w)
        {
            int n = a.Rows, m = a.Cols;
            if (w != 0 && w != 1) throw new ArgumentException("Cov: w ist 0 (n − 1) oder 1 (n)");
            var mean = Enumerable.Range(0, m).Select(j => Enumerable.Range(0, n).Sum(i => a[i, j]) / n).ToArray();
            double div = n == 1 ? 1 : w == 1 ? n : n - 1;
            var c = new Matrix(m, m);
            for (int p = 0; p < m; p++)
                for (int q = p; q < m; q++)
                {
                    double s = 0;
                    for (int i = 0; i < n; i++) s += (a[i, p] - mean[p]) * (a[i, q] - mean[q]);
                    c[p, q] = c[q, p] = s / div;
                }
            return c;
        }

        /// <summary>Korrelationskoeffizienten (wie corrcoef(x, y)): 2×2 mit 1 auf der Diagonalen</summary>
        public static Matrix Corrcoef(double[] x, double[] y) => Correlation(Cov(x, y));
        /// <summary>Korrelationsmatrix der Spalten</summary>
        public static Matrix Corrcoef(Matrix a) => Correlation(Cov(a));
        private static Matrix Correlation(Matrix c)
        {
            int m = c.Rows;
            var r = new Matrix(m, m);
            for (int p = 0; p < m; p++)
                for (int q = 0; q < m; q++) r[p, q] = p == q ? 1 : c[p, q] / Math.Sqrt(c[p, p] * c[q, q]);
            return r;
        }

        // ---- Perzentile und Modalwert ----
        /// <summary>
        /// Perzentile wie MATLAB prctile: Stützstellen bei 100·(i − 0,5)/n der sortierten Werte, dazwischen linear,
        /// außerhalb Minimum bzw. Maximum. Prctile(x, [25, 50, 75]).
        /// </summary>
        public static double[] Prctile(double[] x, double[] p)
        {
            var v = x.Where(e => !double.IsNaN(e)).OrderBy(e => e).ToArray();
            int n = v.Length;
            return p.Select(pp =>
            {
                if (pp < 0 || pp > 100 || double.IsNaN(pp)) throw new ArgumentException($"Prctile: {pp} liegt nicht zwischen 0 und 100");
                if (n == 0) return double.NaN;
                double pos = n * pp / 100 + 0.5;       // 1-basierte Lage
                if (pos <= 1) return v[0];
                if (pos >= n) return v[n - 1];
                int k = (int)Math.Floor(pos);
                return v[k - 1] + (pos - k) * (v[k] - v[k - 1]);
            }).ToArray();
        }
        public static double Prctile(double[] x, double p) => Prctile(x, new[] { p })[0];
        /// <summary>Quantile (p zwischen 0 und 1) wie MATLAB quantile, gleiche Regel wie Prctile</summary>
        public static double[] Quantile(double[] x, double[] p) => Prctile(x, p.Select(v => 100 * v).ToArray());
        public static double Quantile(double[] x, double p) => Prctile(x, 100 * p);
        /// <summary>Häufigster Wert (wie mode); bei Gleichstand der kleinste</summary>
        public static double Mode(double[] x)
        {
            var v = x.Where(e => !double.IsNaN(e)).ToArray();
            if (v.Length == 0) return double.NaN;
            return v.GroupBy(e => e).OrderByDescending(g => g.Count()).ThenBy(g => g.Key).First().Key;
        }
    }
}
