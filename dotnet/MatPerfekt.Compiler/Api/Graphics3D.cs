// 3D-Grafik wie in MATLAB: meshgrid, peaks, plot3, surf, mesh, view, zlabel, zlim, colormap, colorbar, contour und
// contourc. Gezeichnet wird im Browser (web/src/ui/plot3d.ts) mit Parallelprojektion und Maleralgorithmus (Flächen von
// hinten nach vorn); Contour rechnet die Höhenlinien hier (Marching Squares wie contourc) und zeichnet sie als Linien.
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;

namespace MatPerfekt.Scripting
{
    /// <summary>Eine Höhenlinie (wie ein Abschnitt der Kontourmatrix von contourc): Höhe und Punkte; geschlossen, wenn der letzte Punkt der erste ist.</summary>
    public sealed record ContourLine(double Level, double[] X, double[] Y)
    {
        public override string ToString() => $"Höhe {Script.Num(Level)}: {X.Length} Punkte";
    }

    public static partial class Script
    {
        // ======================= Gitter und Testfunktion =======================

        /// <summary>
        /// Gitter wie [X, Y] = meshgrid(x, y): X hat in jeder Zeile x, Y in jeder Spalte y; beide sind y.Length × x.Length.
        /// Z[i, j] gehört dann zum Punkt (x[j], y[i]).
        /// </summary>
        public static (Matrix X, Matrix Y) Meshgrid(double[] x, double[] y)
        {
            var X = new Matrix(y.Length, x.Length); var Y = new Matrix(y.Length, x.Length);
            for (int i = 0; i < y.Length; i++) for (int j = 0; j < x.Length; j++) { X[i, j] = x[j]; Y[i, j] = y[i]; }
            return (X, Y);
        }
        /// <summary>Meshgrid(x) = Meshgrid(x, x)</summary>
        public static (Matrix X, Matrix Y) Meshgrid(double[] x) => Meshgrid(x, x);

        /// <summary>Elementweise f(X[i, j], Y[i, j]), etwa Z = Map2(X, Y, (x, y) => x * Exp(-x*x - y*y))</summary>
        public static Matrix Map2(Matrix x, Matrix y, Func<double, double, double> f)
        {
            if (x.Rows != y.Rows || x.Cols != y.Cols) throw new ArgumentException($"Map2: X ist {x.Rows}×{x.Cols}, Y {y.Rows}×{y.Cols}");
            var z = new Matrix(x.Rows, x.Cols);
            for (int i = 0; i < x.Rows; i++) for (int j = 0; j < x.Cols; j++) z[i, j] = f(x[i, j], y[i, j]);
            return z;
        }

        /// <summary>MATLABs Testfläche peaks(n) auf [−3, 3]² (n × n Werte)</summary>
        public static Matrix Peaks(int n = 49)
        {
            var (x, y) = Meshgrid(Linspace(-3, 3, n));
            return Map2(x, y, PeaksAt);
        }
        /// <summary>peaks(X, Y): die Testfläche an beliebigen Punkten</summary>
        public static Matrix Peaks(Matrix x, Matrix y) => Map2(x, y, PeaksAt);
        private static double PeaksAt(double x, double y) =>
            3 * (1 - x) * (1 - x) * Math.Exp(-x * x - (y + 1) * (y + 1))
            - 10 * (x / 5 - x * x * x - Math.Pow(y, 5)) * Math.Exp(-x * x - y * y)
            - 1.0 / 3 * Math.Exp(-(x + 1) * (x + 1) - y * y);

        // ======================= Zeichnen =======================

        /// <summary>Linie im Raum wie plot3(x, y, z); style wie bei Plot ("o", "x", "dash")</summary>
        public static void Plot3(double[] x, double[] y, double[] z, string label = null, string style = null)
        {
            if (x.Length != y.Length || x.Length != z.Length) throw new ArgumentException($"Plot3: x, y und z brauchen gleich viele Werte ({x.Length}, {y.Length}, {z.Length})");
            Ask("plot3", w => { WriteArray(w, "x", x); WriteArray(w, "y", y); WriteArray(w, "z", z); w.WriteString("label", label ?? ""); if (style != null) w.WriteString("style", style); });
        }

        /// <summary>Fläche wie surf(X, Y, Z): Vierecke zwischen benachbarten Gitterpunkten, eingefärbt nach z (Colormap)</summary>
        public static void Surf(Matrix x, Matrix y, Matrix z) => Surface("surf", x, y, z);
        /// <summary>surf(Z): x und y sind die Spalten- und Zeilennummern 1, 2, …</summary>
        public static void Surf(Matrix z) { var (x, y) = Indices(z); Surface("surf", x, y, z); }
        /// <summary>surf(x, y, Z) mit Vektoren x (Spalten) und y (Zeilen)</summary>
        public static void Surf(double[] x, double[] y, Matrix z) { var (X, Y) = Meshgrid(x, y); Surface("surf", X, Y, z); }
        /// <summary>Gitternetz wie mesh(X, Y, Z): nur die Kanten, eingefärbt nach z</summary>
        public static void Mesh(Matrix x, Matrix y, Matrix z) => Surface("mesh", x, y, z);
        public static void Mesh(Matrix z) { var (x, y) = Indices(z); Surface("mesh", x, y, z); }
        public static void Mesh(double[] x, double[] y, Matrix z) { var (X, Y) = Meshgrid(x, y); Surface("mesh", X, Y, z); }

        private static (Matrix X, Matrix Y) Indices(Matrix z) =>
            Meshgrid(Enumerable.Range(1, z.Cols).Select(v => (double)v).ToArray(), Enumerable.Range(1, z.Rows).Select(v => (double)v).ToArray());

        private static void Surface(string kind, Matrix x, Matrix y, Matrix z)
        {
            string who = kind == "surf" ? "Surf" : "Mesh";
            if (x.Rows != z.Rows || x.Cols != z.Cols || y.Rows != z.Rows || y.Cols != z.Cols)
                throw new ArgumentException($"{who}: X, Y und Z müssen gleich groß sein (X {x.Rows}×{x.Cols}, Y {y.Rows}×{y.Cols}, Z {z.Rows}×{z.Cols}); Meshgrid(x, y) baut X und Y");
            if (z.Rows < 2 || z.Cols < 2) throw new ArgumentException($"{who}: Z braucht mindestens 2×2 Werte");
            Ask("surf", w =>
            {
                w.WriteString("kind", kind); w.WriteNumber("rows", z.Rows); w.WriteNumber("cols", z.Cols);
                WriteArray(w, "x", x.ToArray()); WriteArray(w, "y", y.ToArray()); WriteArray(w, "z", z.ToArray());
            });
        }

        /// <summary>
        /// Blickrichtung wie view(az, el) in Grad: Azimut um die z-Achse (von der negativen y-Achse aus, gegen den
        /// Uhrzeigersinn), Elevation über der x-y-Ebene. Vorgabe in 3D: −37,5° und 30°. Ziehen mit der Maus dreht ebenfalls.
        /// </summary>
        public static void View(double az, double el) => Ask("labels", w => { w.WriteStartArray("view"); w.WriteNumberValue(az); w.WriteNumberValue(el); w.WriteEndArray(); });
        /// <summary>View(2): Draufsicht (0°, 90°), View(3): Standardansicht (−37,5°, 30°)</summary>
        public static void View(int dim) => View(dim == 2 ? 0 : dim == 3 ? -37.5 : throw new ArgumentException("View: 2 (Draufsicht) oder 3"), dim == 2 ? 90 : 30);

        /// <summary>Beschriftung der z-Achse</summary>
        public static void ZLabel(string text, string interpreter = null) => Label("zlabel", text, interpreter);
        /// <summary>Wertebereich der z-Achse; double.NaN lässt eine Grenze automatisch</summary>
        public static void Zlim(double min, double max) => Ask("labels", w => WriteArray(w, "zlim", new[] { min, max }));

        /// <summary>Farbtabelle wie colormap: "parula" (Vorgabe), "jet", "turbo", "viridis", "hot", "cool", "gray"</summary>
        public static void Colormap(string name)
        {
            var n = name?.ToLowerInvariant();
            if (n is not ("parula" or "jet" or "turbo" or "viridis" or "hot" or "cool" or "gray")) throw new ArgumentException($"Colormap: \"{name}\" gibt es nicht (parula, jet, turbo, viridis, hot, cool, gray)");
            Ask("labels", w => w.WriteString("colormap", n));
        }
        /// <summary>Farbskala rechts neben dem Diagramm (wie colorbar); Colorbar(false) blendet sie aus</summary>
        public static void Colorbar(bool on = true) => Ask("labels", w => w.WriteBoolean("colorbar", on));

        // ======================= Höhenlinien =======================

        /// <summary>
        /// Höhenlinien wie contourc(x, y, Z, levels): je Höhe die zusammenhängenden Linienzüge, Punkte linear zwischen den
        /// Gitterpunkten interpoliert (Marching Squares). x gehört zu den Spalten, y zu den Zeilen von Z.
        /// </summary>
        public static ContourLine[] Contourc(double[] x, double[] y, Matrix z, double[] levels)
        {
            if (x.Length != z.Cols || y.Length != z.Rows) throw new ArgumentException($"Contourc: x braucht {z.Cols} Werte (Spalten von Z), y {z.Rows} (Zeilen)");
            var lines = new List<ContourLine>();
            foreach (var v in levels) lines.AddRange(LevelLines(x, y, z, v));
            return lines.ToArray();
        }
        /// <summary>Contourc(x, y, Z, n): n Höhen gleichmäßig zwischen Minimum und Maximum (ohne diese)</summary>
        public static ContourLine[] Contourc(double[] x, double[] y, Matrix z, int n) => Contourc(x, y, z, EvenLevels(z, n));
        /// <summary>Contourc(Z, …): x und y sind 1, 2, …</summary>
        public static ContourLine[] Contourc(Matrix z, double[] levels) => Contourc(Seq(z.Cols), Seq(z.Rows), z, levels);
        public static ContourLine[] Contourc(Matrix z, int n = 0) => Contourc(Seq(z.Cols), Seq(z.Rows), z, n > 0 ? EvenLevels(z, n) : AutoLevels(z));

        private static double[] Seq(int n) => Enumerable.Range(1, n).Select(v => (double)v).ToArray();
        private static (double Lo, double Hi) Range(Matrix z)
        {
            var v = z.ToArray().Where(double.IsFinite).ToArray();
            return v.Length == 0 ? (0, 0) : (v.Min(), v.Max());
        }
        private static double[] EvenLevels(Matrix z, int n)
        {
            if (n < 1) throw new ArgumentException("Contour: mindestens eine Höhe");
            var (lo, hi) = Range(z);
            return Enumerable.Range(1, n).Select(k => lo + (hi - lo) * k / (n + 1)).ToArray();
        }
        /// <summary>Runde Höhen (1, 2, 5 · 10ⁿ) im Wertebereich, etwa zehn Stück</summary>
        private static double[] AutoLevels(Matrix z)
        {
            var (lo, hi) = Range(z);
            if (!(hi > lo)) return new[] { lo };
            double raw = (hi - lo) / 10, mag = Math.Pow(10, Math.Floor(Math.Log10(raw))), f = raw / mag;
            double step = (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * mag;
            var r = new List<double>();
            for (double v = Math.Ceiling(lo / step) * step; v <= hi; v += step) r.Add(Math.Round(v / step) * step);
            return r.ToArray();
        }

        /// <summary>
        /// Höhenlinien einer Höhe. Jeder Schnittpunkt liegt auf einer Gitterkante; Kanten haben feste Nummern, darüber werden
        /// die Stücke der Zellen exakt zu Linienzügen verbunden. Sattelzellen entscheidet der Mittelwert der vier Ecken.
        /// </summary>
        private static List<ContourLine> LevelLines(double[] x, double[] y, Matrix z, double v)
        {
            int m = z.Rows, n = z.Cols;
            // Kante: waagrecht (i, j)–(i, j+1): Nummer i·n + j; senkrecht (i, j)–(i+1, j): m·n + i·n + j
            long H(int i, int j) => (long)i * n + j;
            long V(int i, int j) => (long)m * n + (long)i * n + j;
            var pts = new Dictionary<long, (double X, double Y)>();
            (double, double) Cut(double z1, double z2, double xa, double ya, double xb, double yb)
            {
                double t = (v - z1) / (z2 - z1);
                return (xa + t * (xb - xa), ya + t * (yb - ya));
            }
            bool Above(double q) => q >= v;
            var adj = new Dictionary<long, List<long>>();
            void Link(long a, long b) { (adj.TryGetValue(a, out var la) ? la : adj[a] = new()).Add(b); (adj.TryGetValue(b, out var lb) ? lb : adj[b] = new()).Add(a); }
            for (int i = 0; i + 1 < m; i++)
                for (int j = 0; j + 1 < n; j++)
                {
                    double z00 = z[i, j], z01 = z[i, j + 1], z11 = z[i + 1, j + 1], z10 = z[i + 1, j];
                    if (!double.IsFinite(z00) || !double.IsFinite(z01) || !double.IsFinite(z11) || !double.IsFinite(z10)) continue;
                    // Kanten der Zelle im Umlauf: unten (i), rechts (j+1), oben (i+1), links (j)
                    var e = new List<long>();
                    void Edge(double za, double zb, long id, double xa, double ya, double xb, double yb)
                    {
                        if (Above(za) == Above(zb)) return;
                        e.Add(id);
                        if (!pts.ContainsKey(id)) pts[id] = Cut(za, zb, xa, ya, xb, yb);
                    }
                    Edge(z00, z01, H(i, j), x[j], y[i], x[j + 1], y[i]);
                    Edge(z01, z11, V(i, j + 1), x[j + 1], y[i], x[j + 1], y[i + 1]);
                    Edge(z10, z11, H(i + 1, j), x[j], y[i + 1], x[j + 1], y[i + 1]);
                    Edge(z00, z10, V(i, j), x[j], y[i], x[j], y[i + 1]);
                    if (e.Count == 2) Link(e[0], e[1]);
                    else if (e.Count == 4)
                    {
                        // Sattel: liegt die Mitte auf der Seite von z00, trennen die Linien z00 von z01 und z10 (Ecken 0|1, 3|2 …)
                        bool center = Above((z00 + z01 + z11 + z10) / 4);
                        if (center == Above(z00)) { Link(e[0], e[1]); Link(e[2], e[3]); }
                        else { Link(e[0], e[3]); Link(e[1], e[2]); }
                    }
                }
            // Linienzüge: zuerst von Enden (Grad 1) aus, dann die geschlossenen
            var used = new HashSet<(long, long)>();
            var result = new List<ContourLine>();
            bool Use(long a, long b) => used.Add(a < b ? (a, b) : (b, a));
            void Walk(long start)
            {
                var chain = new List<long> { start };
                long cur = start;
                while (true)
                {
                    long next = -1;
                    foreach (var q in adj[cur]) if (Use(cur, q)) { next = q; break; }
                    if (next < 0) break;
                    chain.Add(next); cur = next;
                    if (next == start) break;
                }
                if (chain.Count < 2) return;
                result.Add(new ContourLine(v, chain.Select(k => pts[k].X).ToArray(), chain.Select(k => pts[k].Y).ToArray()));
            }
            foreach (var k in adj.Keys.OrderBy(k => k)) if (adj[k].Count == 1 && adj[k].Any(q => !used.Contains(k < q ? (k, q) : (q, k)))) Walk(k);
            foreach (var k in adj.Keys.OrderBy(k => k)) if (adj[k].Any(q => !used.Contains(k < q ? (k, q) : (q, k)))) Walk(k);
            return result;
        }

        /// <summary>
        /// Höhenlinien zeichnen wie contour(X, Y, Z): je Höhe eine Farbe aus der Colormap. Ohne Angabe etwa zehn runde
        /// Höhen; n: so viele Höhen gleichmäßig verteilt; levels: genau diese. Gibt die Linien zurück (wie [C, h] = contour).
        /// </summary>
        public static ContourLine[] Contour(Matrix x, Matrix y, Matrix z, int n = 0) => Contour(x.GetRow(0), y.GetColumn(0), z, n > 0 ? EvenLevels(z, n) : AutoLevels(z));
        public static ContourLine[] Contour(Matrix x, Matrix y, Matrix z, double[] levels) => Contour(x.GetRow(0), y.GetColumn(0), z, levels);
        public static ContourLine[] Contour(Matrix z, int n = 0) => Contour(Seq(z.Cols), Seq(z.Rows), z, n > 0 ? EvenLevels(z, n) : AutoLevels(z));
        public static ContourLine[] Contour(double[] x, double[] y, Matrix z, double[] levels)
        {
            var lines = Contourc(x, y, z, levels);
            var (lo, hi) = Range(z);
            Ask("contour", w =>
            {
                w.WriteNumber("lo", lo); w.WriteNumber("hi", hi);
                w.WriteStartArray("lines");
                foreach (var l in lines) { w.WriteStartObject(); w.WriteNumber("level", l.Level); WriteArray(w, "x", l.X); WriteArray(w, "y", l.Y); w.WriteEndObject(); }
                w.WriteEndArray();
            });
            return lines;
        }
    }
}
