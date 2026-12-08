// Zeitdiskrete Polynommodelle (wie arx, armax, oe, bj, impulseest), Zustandsraummodelle aus Daten (n4sid, ssest), Grey-Box (greyest)
// und d2c. Allgemeine Struktur A(q)·y(t) = B(q)/F(q)·u(t − nk) + C(q)/D(q)·e(t); geschätzt wird der Vorhersagefehler
// e = D/C·(A·y − B/F·u) (Prediction Error Method), bei Arx mit kleinsten Quadraten, sonst mit Levenberg-Marquardt.
// Anfangsbedingungen sind null (in MATLAB InitialCondition 'zero').
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Numerics;
using System.Text;

namespace MatPerfekt.Scripting
{
    /// <summary>
    /// Zeitdiskretes Polynommodell (wie idpoly): A(q)·y(t) = B(q)/F(q)·u(t) + C(q)/D(q)·e(t). Die Polynome stehen in Potenzen von
    /// q⁻¹ (Verzögerung um einen Takt): A = {1, a1, a2} heißt 1 + a1·q⁻¹ + a2·q⁻², B beginnt mit nk Nullen (Totzeit in Takten).
    /// </summary>
    public sealed class IdPoly : IdModel
    {
        internal IdPoly(string structure, double[] a, double[] b, double[] c, double[] d, double[] f, int nk, double ts, double fit, double mse)
            : base(QTf(b, Script.QMul(a, f), ts), fit, mse)
        {
            Structure = structure; A = a; B = b; C = c; D = d; F = f; Nk = nk; Ts = ts;
        }
        /// <summary>Art des Modells: "ARX", "ARMAX", "OE", "BJ" oder "FIR".</summary>
        public string Structure { get; }
        public double[] A { get; }
        public double[] B { get; }
        public double[] C { get; }
        public double[] D { get; }
        public double[] F { get; }
        /// <summary>Totzeit in Takten (Zahl der führenden Nullen in B).</summary>
        public int Nk { get; }
        public double Ts { get; }
        /// <summary>Störmodell H = C/(A·D) als zeitdiskrete Übertragungsfunktion.</summary>
        public Tf Noise => Script.QTf(C, Script.QMul(A, D), Ts);

        internal static Tf QTf(double[] num, double[] den, double ts) => Script.QTf(num, den, ts);

        public override string ToString()
        {
            var sb = new StringBuilder($"{Structure}-Modell (zeitdiskret, Ts = {Script.Num(Ts)} s):\n");
            void Line(string name, double[] p) { if (p.Length > 1 || name == "B") sb.AppendLine($"  {name}(q) = {QString(p)}"); }
            Line("A", A); Line("B", B); Line("C", C); Line("D", D); Line("F", F);
            sb.Append($"\n  Fit: {Script.Num(Fit)} %, FPE: {Script.Num(Fpe)}");
            return sb.ToString();
        }

        internal static string QString(double[] p)
        {
            var parts = new List<string>();
            for (int i = 0; i < p.Length; i++)
            {
                if (p[i] == 0) continue;
                string v = Script.Num(Math.Abs(p[i]));
                string term = i == 0 ? v : (v == "1" ? "" : v + " ") + (i == 1 ? "q^-1" : $"q^-{i}");
                parts.Add((parts.Count == 0 ? (p[i] < 0 ? "-" : "") : (p[i] < 0 ? " - " : " + ")) + term);
            }
            return parts.Count == 0 ? "0" : string.Concat(parts);
        }
    }

    /// <summary>Zustandsraummodell aus Messdaten (wie idss aus n4sid oder ssest). Ss ist das Modell, Sys dieselbe Übertragungsfunktion.</summary>
    public sealed class IdSs : IdModel
    {
        internal IdSs(Ss ss, double fit, double mse) : base(ss.ToTf(), fit, mse) { Ss = ss; }
        public Ss Ss { get; }
        public Matrix A => Ss.A;
        public Matrix B => Ss.B;
        public Matrix C => Ss.C;
        public Matrix D => Ss.D;
        public int Order => Ss.Order;
        public override string ToString() => $"Zustandsraummodell, Ordnung {Order}{(Ss.IsDiscrete ? $", Ts = {Script.Num(Ss.Ts)} s" : ", zeitkontinuierlich")}:\n{Ss}\n\n  Fit: {Script.Num(Fit)} %";
    }

    /// <summary>Grey-Box-Modell (wie idgrey/greyest): eigene Modellstruktur mit physikalischen Parametern.</summary>
    public sealed class GreyModel : IdModel
    {
        internal GreyModel(Lti sys, double fit, double mse) : base(sys.ToTf(), fit, mse) { Model = sys; }
        /// <summary>Das Modell in der Form, die die Modellfunktion liefert (Tf oder Ss).</summary>
        public Lti Model { get; }
        /// <summary>Die Parameterwerte in der Reihenfolge der Modellfunktion.</summary>
        public double[] P => Parameters.Select(p => p.Value).ToArray();
        public override string ToString() =>
            $"Grey-Box-Modell:\n{string.Join("\n", Parameters.Select(p => "  " + p))}\n\n  Fit: {Script.Num(Fit)} %";
    }

    public static partial class Script
    {
        // ================= Polynommodelle =================

        /// <summary>
        /// ARX-Modell A(q)·y = B(q)·u(t − nk) + e mit kleinsten Quadraten (wie arx(data, [na nb nk])): na Pole, nb Zählerkoeffizienten,
        /// nk Takte Totzeit (Vorgabe 1). Schnell und eindeutig, aber bei farbigem Rauschen verzerrt.
        /// </summary>
        public static IdPoly Arx(IdData data, int na, int nb, int nk = 1)
        {
            CheckOrders("Arx", (na, "na"), (nb, "nb"));
            if (nb < 1) throw new ArgumentException("Arx: nb muss ≥ 1 sein");
            if (nk < 0) throw new ArgumentException("Arx: nk muss ≥ 0 sein");
            var segs = Segments(data, "Arx");
            var th = ArxLs(segs, na, nb, nk, out var gram);
            return Build(data, segs, new Orders(na, nb, 0, 0, 0, nk), th, "ARX", gram, Math.Max(na, nb + nk - 1));
        }

        /// <summary>
        /// ARMAX-Modell A·y = B·u(t − nk) + C·e (wie armax(data, [na nb nc nk])): Rauschen mit eigener Dynamik C.
        /// Start aus Arx und erweiterten kleinsten Quadraten, dann Vorhersagefehler minimiert.
        /// </summary>
        public static IdPoly Armax(IdData data, int na, int nb, int nc, int nk = 1)
        {
            CheckOrders("Armax", (na, "na"), (nb, "nb"), (nc, "nc"));
            if (nb < 1 || nc < 1) throw new ArgumentException("Armax: nb und nc müssen ≥ 1 sein");
            var segs = Segments(data, "Armax");
            var o = new Orders(na, nb, nc, 0, 0, nk);
            var start = ElsStart(segs, na, nb, nc, nk);
            return Pem(data, segs, o, start, "ARMAX");
        }

        /// <summary>
        /// Output-Error-Modell y = B/F·u(t − nk) + e (wie oe(data, [nb nf nk])): nur die Übertragung vom Eingang, Rauschen weiß am Ausgang.
        /// Passt die Simulation an die Messung an. Start nach Steiglitz-McBride.
        /// </summary>
        public static IdPoly Oe(IdData data, int nb, int nf, int nk = 1)
        {
            CheckOrders("Oe", (nb, "nb"), (nf, "nf"));
            if (nb < 1) throw new ArgumentException("Oe: nb muss ≥ 1 sein");
            var segs = Segments(data, "Oe");
            var (b, f) = SteiglitzMcBride(segs, nb, nf, nk);
            return Pem(data, segs, new Orders(0, nb, 0, 0, nf, nk), b.Concat(f.Skip(1)).ToArray(), "OE");
        }

        /// <summary>
        /// Box-Jenkins-Modell y = B/F·u(t − nk) + C/D·e (wie bj(data, [nb nc nd nf nk])): Übertragung und Rauschen mit getrennter Dynamik.
        /// Start aus Oe und einem ARMA-Modell der Residuen.
        /// </summary>
        public static IdPoly Bj(IdData data, int nb, int nc, int nd, int nf, int nk = 1)
        {
            CheckOrders("Bj", (nb, "nb"), (nc, "nc"), (nd, "nd"), (nf, "nf"));
            if (nb < 1) throw new ArgumentException("Bj: nb muss ≥ 1 sein");
            var segs = Segments(data, "Bj");
            var (b, f) = SteiglitzMcBride(segs, nb, nf, nk);
            var bp = new double[nk].Concat(b).ToArray();
            // Residuen der Übertragung als ARMA-Prozess D·w = C·e
            var w = segs.Select(s => { var ys = Filter(bp, f, s.U); return (s.Y.Select((v, i) => v - ys[i]).ToArray(), new double[s.Y.Length]); }).ToArray();
            var (cs, ds) = ArmaStart(w, nc, nd);
            var o = new Orders(0, nb, nc, nd, nf, nk);
            return Pem(data, segs, o, b.Concat(cs.Skip(1)).Concat(ds.Skip(1)).Concat(f.Skip(1)).ToArray(), "BJ");
        }

        /// <summary>
        /// Impulsantwort aus Daten als FIR-Modell mit n Koeffizienten (wie impulseest(data, n, nk) ohne Regularisierung):
        /// y(t) = Σ g(k)·u(t − nk − k) + e, kleinste Quadrate. Impulse(m) zeichnet sie, m.B sind die Werte g(k).
        /// </summary>
        public static IdPoly Impulseest(IdData data, int n = 30, int nk = 0)
        {
            if (n < 1 || n > 500) throw new ArgumentException("Impulseest: 1 bis 500 Koeffizienten");
            if (nk < 0) throw new ArgumentException("Impulseest: nk muss ≥ 0 sein");
            var segs = Segments(data, "Impulseest");
            var th = ArxLs(segs, 0, n, nk, out var gram);
            return Build(data, segs, new Orders(0, n, 0, 0, 0, nk), th, "FIR", gram, n + nk - 1);
        }

        // ================= Zustandsraum =================

        /// <summary>
        /// Zeitdiskretes Zustandsraummodell der Ordnung nx mit einem Unterraumverfahren (wie n4sid(data, nx), hier PO-MOESP):
        /// ohne Iteration, eindeutig, gut als Start. horizon: Zahl der Blockzeilen (Vorgabe max(2·nx + 2, 10)). Ohne Durchgriff (D = 0).
        /// </summary>
        public static IdSs N4sid(IdData data, int nx, int horizon = 0)
        {
            if (nx < 1 || nx > 20) throw new ArgumentException("N4sid: Ordnung 1 bis 20");
            var segs = Segments(data, "N4sid");
            if (segs.Length > 1) throw new ArgumentException("N4sid: nur ein Versuch (GetExp(i) oder vorher nicht zusammenfassen)");
            double ts = UniformTs(data, "N4sid");
            var ss = Moesp(segs[0].Y, segs[0].U, nx, horizon > 0 ? horizon : Math.Max(2 * nx + 2, 10), ts);
            var sim = Filter(Pad(ss.ToTf()).Num, Pad(ss.ToTf()).Den, segs[0].U);
            double mse = segs[0].Y.Select((v, i) => (v - sim[i]) * (v - sim[i])).Average();
            int npar = nx * nx + 2 * nx;
            return new IdSs(ss, FitPercent(segs[0].Y, sim), mse) { N = segs[0].Y.Length, Npar = npar };
        }

        /// <summary>
        /// Zustandsraummodell der Ordnung nx mit Vorhersagefehler-Methode (wie ssest(data, nx)): Start aus N4sid, dann der
        /// Ausgangsfehler minimiert. Vorgabe zeitkontinuierlich (Start über D2c), mit discrete = true zeitdiskret mit der Abtastzeit der Daten.
        /// </summary>
        public static IdSs Ssest(IdData data, int nx, bool discrete = false)
        {
            if (nx < 1 || nx > 8) throw new ArgumentException("Ssest: Ordnung 1 bis 8");
            var init = N4sid(data, nx);
            var g = init.Ss.ToTf();
            if (discrete)
            {
                var segs = Segments(data, "Ssest");
                var (num, den) = (Pad(g).Num, Pad(g).Den);   // gleich lang, Länge nx + 1, num[0] = 0 ohne Durchgriff
                double a0 = den[0];
                var f = Reflect(den.Select(v => v / a0).ToArray());
                var b = num.Skip(1).Select(v => v / a0).ToArray();
                var (bs, fs) = SteiglitzMcBrideFrom(segs, b, f, 1, 0);
                var m = Pem(data, segs, new Orders(0, nx, 0, 0, nx, 1), bs.Concat(fs.Skip(1)).ToArray(), "OE");
                return new IdSs(m.Sys.ToSs(), m.Fit, m.Mse) { N = m.N, Npar = m.Npar, Parameters = m.Parameters };
            }
            // zeitkontinuierlich: Pole und Nullstellen übertragen, dann wie Tfest verfeinern
            Tf gc;
            try { gc = (Tf)D2c(g); }
            catch (Exception e) when (e is ArgumentException or InvalidOperationException) { gc = null; }
            double[] a0c = null, b0c = null;
            if (gc != null && gc.Den.Length == nx + 1 && Poly.Roots(gc.Den).All(r => r.Real < 0))
            {
                double lead = gc.Den[0];
                a0c = gc.Den.Skip(1).Select(v => v / lead).ToArray();
                var num = new double[nx];
                var gn = gc.Num.Select(v => v / lead).ToArray();
                // nur streng proper: Zählergrad ≤ nx − 1
                int off = nx - gn.Length;
                for (int i = 0; i < gn.Length; i++) if (off + i >= 0) num[off + i] = gn[i];
                b0c = num;
            }
            var tf = TfestFit(data, nx, nx - 1, 0, a0c, b0c);
            return new IdSs(tf.Sys.ToSs(), tf.Fit, tf.Mse) { N = tf.N, Npar = tf.Npar, Parameters = tf.Parameters };
        }

        /// <summary>
        /// Zeitdiskret → zeitkontinuierlich (wie d2c): method "zoh" (Halteglied, Matrixlogarithmus) oder "tustin". Umkehrung von C2d.
        /// Pole auf der negativen reellen Achse haben keine zoh-Entsprechung.
        /// </summary>
        public static Lti D2c(Lti sys, string method = "zoh")
        {
            if (!sys.IsDiscrete) throw new ArgumentException("D2c: das System ist schon zeitkontinuierlich");
            double ts = sys.Ts;
            var s = sys.ToSs();
            int n = s.Order;
            Ss r;
            switch ((method ?? "zoh").ToLowerInvariant())
            {
                case "zoh":
                {
                    foreach (var p in s.A.Eig())
                        if (Math.Abs(p.Imaginary) <= 1e-12 * Math.Max(1, Complex.Abs(p)) && p.Real <= 0)
                            throw new ArgumentException($"D2c: Pol bei z = {Num(p.Real)} auf der negativen reellen Achse hat keine zoh-Entsprechung (method \"tustin\" geht)");
                    var m = new Matrix(n + 1, n + 1);
                    m.SetSub(0, 0, s.A); m.SetSub(0, n, s.B); m[n, n] = 1;
                    var l = Logm(m) / ts;
                    r = new Ss(l.Sub(0, 0, n, n), l.Sub(0, n, n, 1), s.C, s.D);
                    break;
                }
                case "tustin":
                {
                    // A = 2/T·(Ad + I)⁻¹(Ad − I), B = 2/T·(Ad + I)⁻¹·Bd·…, über die Übertragungsfunktion: z = (1 + sT/2)/(1 − sT/2)
                    var g = sys.ToTf();
                    var (num, den) = (Pad(g).Num, Pad(g).Den);
                    int deg = num.Length - 1;
                    double[] Sub(double[] p)
                    {
                        // Σ p_k z^(deg−k) mit z = (1 + sT/2)/(1 − sT/2), mal (1 − sT/2)^deg
                        var res = new double[] { 0 };
                        for (int k = 0; k <= deg; k++)
                        {
                            var term = new[] { p[k] };
                            for (int i = 0; i < deg - k; i++) term = Poly.Mul(term, new[] { ts / 2, 1 });
                            for (int i = 0; i < k; i++) term = Poly.Mul(term, new[] { -ts / 2, 1 });
                            res = Poly.Add(res, term);
                        }
                        return res;
                    }
                    var gc = new Tf(Sub(num), Sub(den));
                    return sys is Ss ? (Lti)gc.ToSs() : gc;
                }
                default: throw new ArgumentException($"D2c: Verfahren \"{method}\" gibt es nicht, nur \"zoh\" oder \"tustin\"");
            }
            return sys is Ss ? (Lti)r : r.ToTf();
        }

        /// <summary>
        /// Grey-Box-Schätzung (wie greyest, vereinfacht): model(p) baut aus den Parametern p ein System (Tf oder Ss, auch zeitdiskret),
        /// p0 sind die Startwerte. Angepasst wird der Ausgangsfehler. names: Namen der Parameter für Present.
        /// </summary>
        public static GreyModel Greyest(IdData data, Func<double[], Lti> model, double[] p0, string[] names = null)
        {
            if (model == null || p0 == null || p0.Length == 0) throw new ArgumentException("Greyest: Modellfunktion und Startwerte angeben");
            if (names != null && names.Length != p0.Length) throw new ArgumentException($"Greyest: {p0.Length} Startwerte, aber {names.Length} Namen");
            var (t, y, u) = Increments(data);
            var (best, mse) = FitBest(new List<double[]> { (double[])p0.Clone() }, model, t, y, u);
            var g = model(best);
            var cov = ParamCov(OeResidual(model, t, y, u, null), best, mse * y.Length / Math.Max(1, y.Length - best.Length));
            names ??= Enumerable.Range(1, p0.Length).Select(i => $"p{i}").ToArray();
            return new GreyModel(g, FitPercent(y, Simulate(g, t, u)), mse)
            { N = y.Length, Npar = best.Length, Parameters = IdParams(names, p => p, best, cov) };
        }

        // ================= intern: Polynommodelle =================

        internal sealed record Orders(int Na, int Nb, int Nc, int Nd, int Nf, int Nk)
        {
            public int Count => Na + Nb + Nc + Nd + Nf;
        }

        /// <summary>Produkt zweier q⁻¹-Polynome (Faltung) ohne Kürzen führender Nullen: die zählen hier als Verzögerung.</summary>
        internal static double[] QMul(double[] p, double[] q)
        {
            var r = new double[p.Length + q.Length - 1];
            for (int i = 0; i < p.Length; i++) for (int j = 0; j < q.Length; j++) r[i + j] += p[i] * q[j];
            return r;
        }

        /// <summary>q⁻¹-Polynome num/den als Übertragungsfunktion in z (beide auf gleiche Länge, also mal z^(L−1)).</summary>
        internal static Tf QTf(double[] num, double[] den, double ts)
        {
            int l = Math.Max(num.Length, den.Length);
            var n = new double[l]; var d = new double[l];
            num.CopyTo(n, 0); den.CopyTo(d, 0);
            return new Tf(n, d, ts);
        }

        /// <summary>Zähler und Nenner einer zeitdiskreten Tf als gleich lange q⁻¹-Polynome (Nenner mit führendem Koeffizienten ≠ 0).</summary>
        private static (double[] Num, double[] Den) Pad(Tf g)
        {
            int l = Math.Max(g.Num.Length, g.Den.Length);
            var n = new double[l]; var d = new double[l];
            Array.Copy(g.Num, 0, n, l - g.Num.Length, g.Num.Length);
            Array.Copy(g.Den, 0, d, l - g.Den.Length, g.Den.Length);
            // führende Nullen im Nenner (Zählergrad > Nennergrad) gibt es bei zeitdiskreten Modellen hier nicht
            return (n, d);
        }

        private static void CheckOrders(string who, params (int V, string Name)[] orders)
        {
            foreach (var (v, name) in orders)
                if (v < 0 || v > 50) throw new ArgumentException($"{who}: {name} muss zwischen 0 und 50 liegen");
        }

        private static (double[] A, double[] B, double[] C, double[] D, double[] F) Unpack(double[] th, Orders o)
        {
            int i = 0;
            double[] Mon(int n) { var p = new double[n + 1]; p[0] = 1; for (int k = 1; k <= n; k++) p[k] = th[i++]; return p; }
            var a = Mon(o.Na);
            var b = new double[o.Nk + o.Nb];
            for (int k = 0; k < o.Nb; k++) b[o.Nk + k] = th[i++];
            var c = Mon(o.Nc); var d = Mon(o.Nd); var f = Mon(o.Nf);
            return (a, b, c, d, f);
        }

        /// <summary>Vorhersagefehler e = D/C·(A·y − B/F·u) je Versuch, aneinandergehängt.</summary>
        private static double[] PredictionErrors((double[] Y, double[] U)[] segs, double[] a, double[] b, double[] c, double[] d, double[] f)
        {
            var r = new List<double>();
            foreach (var (y, u) in segs)
            {
                var ay = Filter(a, new[] { 1.0 }, y);
                var bu = b.Length > 0 ? Filter(b, f, u) : new double[y.Length];
                var v = ay.Select((x, i) => x - bu[i]).ToArray();
                r.AddRange(c.Length == 1 && d.Length == 1 ? v : Filter(d, c, v));
            }
            return r.ToArray();
        }

        private static bool InsideUnitCircle(double[] p) => p.Length <= 1 || Poly.Roots(p).All(z => Complex.Abs(z) < 1);

        /// <summary>Wurzeln außerhalb des Einheitskreises an ihm spiegeln (z → 1/z̄), damit Filter und Vorhersage stabil sind.</summary>
        private static double[] Reflect(double[] p)
        {
            if (p.Length <= 1 || InsideUnitCircle(p)) return p;
            var roots = Poly.Roots(p).Select(z => Complex.Abs(z) < 1 ? z : Complex.Abs(z) == 1 ? 0.99 * z : 1 / Complex.Conjugate(z)).ToArray();
            return Poly.FromRoots(roots);
        }

        /// <summary>
        /// Kleinste Quadrate für A·y = B·u(t − nk) + e über alle Versuche. Wie MATLAB nur die Zeilen, für die alle Regressoren in den Daten
        /// liegen (ab t = max(na, nb + nk − 1) je Versuch). gram: (ΦᵀΦ)⁻¹ für die Kovarianz.
        /// </summary>
        private static double[] ArxLs((double[] Y, double[] U)[] segs, int na, int nb, int nk, out double[,] gram)
        {
            int np = na + nb, n0 = Math.Max(na, nb + nk - 1), rows = segs.Sum(s => Math.Max(0, s.Y.Length - n0));
            if (rows <= np) throw new ArgumentException($"Identifikation: {rows} Messwerte sind zu wenig für {np} Parameter");
            var phi = new double[rows, np]; var rhs = new double[rows];
            int r = 0;
            foreach (var (y, u) in segs)
                for (int t = n0; t < y.Length; t++, r++)
                {
                    for (int k = 1; k <= na; k++) phi[r, k - 1] = t - k >= 0 ? -y[t - k] : 0;
                    for (int k = 0; k < nb; k++) { int j = t - nk - k; phi[r, na + k] = j >= 0 ? u[j] : 0; }
                    rhs[r] = y[t];
                }
            var th = Poly.LeastSquaresQr((double[,])phi.Clone(), (double[])rhs.Clone());
            gram = InvGram(phi, 1);
            return th;
        }

        /// <summary>v·(ΦᵀΦ)⁻¹; null, wenn singulär.</summary>
        private static double[,] InvGram(double[,] phi, double v)
        {
            int rows = phi.GetLength(0), np = phi.GetLength(1);
            if (np == 0) return new double[0, 0];
            var g = new Matrix(np, np);
            for (int a = 0; a < np; a++)
                for (int b = a; b < np; b++) { double s = 0; for (int i = 0; i < rows; i++) s += phi[i, a] * phi[i, b]; g[a, b] = s; g[b, a] = s; }
            try
            {
                if (g.Rcond() < 1e-14) return null;
                var inv = g.Inv();
                var r = new double[np, np];
                for (int a = 0; a < np; a++) for (int b = 0; b < np; b++) r[a, b] = inv[a, b] * v;
                return r;
            }
            catch (Exception e) when (e is ArgumentException or InvalidOperationException) { return null; }
        }

        /// <summary>Start für Armax: Residuen eines Arx höherer Ordnung als Ersatz für e, dann kleinste Quadrate mit C-Regressoren.</summary>
        private static double[] ElsStart((double[] Y, double[] U)[] segs, int na, int nb, int nc, int nk)
        {
            int nh = Math.Max(na + nc, 4);
            var thh = ArxLs(segs, nh, Math.Max(nb + nc, 4), nk, out _);
            var (ah, bh, _, _, _) = Unpack(thh, new Orders(nh, Math.Max(nb + nc, 4), 0, 0, 0, nk));
            var res = segs.Select(s => { var e = PredictionErrors(new[] { s }, ah, bh, new[] { 1.0 }, new[] { 1.0 }, new[] { 1.0 }); return e; }).ToArray();
            int np = na + nb + nc, rows = segs.Sum(s => s.Y.Length);
            var phi = new double[rows, np]; var rhs = new double[rows];
            int r = 0;
            for (int si = 0; si < segs.Length; si++)
            {
                var (y, u) = segs[si]; var e = res[si];
                for (int t = 0; t < y.Length; t++, r++)
                {
                    for (int k = 1; k <= na; k++) phi[r, k - 1] = t - k >= 0 ? -y[t - k] : 0;
                    for (int k = 0; k < nb; k++) { int j = t - nk - k; phi[r, na + k] = j >= 0 ? u[j] : 0; }
                    for (int k = 1; k <= nc; k++) phi[r, na + nb + k - 1] = t - k >= 0 ? e[t - k] : 0;
                    rhs[r] = y[t];
                }
            }
            var th = Poly.LeastSquaresQr(phi, rhs);
            var c = Reflect(new[] { 1.0 }.Concat(th.Skip(na + nb)).ToArray());
            return th.Take(na + nb).Concat(c.Skip(1)).ToArray();
        }

        /// <summary>ARMA-Start D·w = C·e: AR hoher Ordnung liefert ê, dann kleinste Quadrate in d und c.</summary>
        private static (double[] C, double[] D) ArmaStart((double[] Y, double[] U)[] w, int nc, int nd)
        {
            if (nc == 0 && nd == 0) return (new[] { 1.0 }, new[] { 1.0 });
            int nh = Math.Max(nc + nd + 2, 6);
            var ar = ArLs(w, nh);
            var e = w.Select(s => Filter(ar, new[] { 1.0 }, s.Y)).ToArray();
            int np = nd + nc, rows = w.Sum(s => s.Y.Length);
            var phi = new double[rows, np]; var rhs = new double[rows];
            int r = 0;
            for (int si = 0; si < w.Length; si++)
            {
                var y = w[si].Y;
                for (int t = 0; t < y.Length; t++, r++)
                {
                    for (int k = 1; k <= nd; k++) phi[r, k - 1] = t - k >= 0 ? -y[t - k] : 0;
                    for (int k = 1; k <= nc; k++) phi[r, nd + k - 1] = t - k >= 0 ? e[si][t - k] : 0;
                    rhs[r] = y[t];
                }
            }
            var th = Poly.LeastSquaresQr(phi, rhs);
            var d = Reflect(new[] { 1.0 }.Concat(th.Take(nd)).ToArray());
            var c = Reflect(new[] { 1.0 }.Concat(th.Skip(nd)).ToArray());
            return (c, d);
        }

        /// <summary>AR-Polynom {1, a1, …, an} eines Signals mit kleinsten Quadraten.</summary>
        private static double[] ArLs((double[] Y, double[] U)[] w, int n)
        {
            var th = ArxLsNoInput(w, n);
            return new[] { 1.0 }.Concat(th).ToArray();
        }

        private static double[] ArxLsNoInput((double[] Y, double[] U)[] w, int n)
        {
            int rows = w.Sum(s => s.Y.Length);
            var phi = new double[rows, n]; var rhs = new double[rows];
            int r = 0;
            foreach (var (y, _) in w)
                for (int t = 0; t < y.Length; t++, r++)
                {
                    for (int k = 1; k <= n; k++) phi[r, k - 1] = t - k >= 0 ? -y[t - k] : 0;
                    rhs[r] = y[t];
                }
            return Poly.LeastSquaresQr(phi, rhs);
        }

        /// <summary>Start für Output-Error: Arx, dann Steiglitz-McBride (Daten mit 1/F vorfiltern, neu schätzen). Liefert b (ohne die nk Nullen) und F.</summary>
        private static (double[] B, double[] F) SteiglitzMcBride((double[] Y, double[] U)[] segs, int nb, int nf, int nk)
        {
            var th = ArxLs(segs, nf, nb, nk, out _);
            var f = Reflect(new[] { 1.0 }.Concat(th.Take(nf)).ToArray());
            return SteiglitzMcBrideFrom(segs, th.Skip(nf).ToArray(), f, nk, 8);
        }

        private static (double[] B, double[] F) SteiglitzMcBrideFrom((double[] Y, double[] U)[] segs, double[] b, double[] f, int nk, int iterations)
        {
            int nf = f.Length - 1, nb = b.Length;
            double best = OeCost(segs, b, f, nk);
            for (int it = 0; it < iterations && nf > 0; it++)
            {
                var fl = segs.Select(s => (Filter(new[] { 1.0 }, f, s.Y), Filter(new[] { 1.0 }, f, s.U))).ToArray();
                var th = ArxLs(fl, nf, nb, nk, out _);
                var f2 = Reflect(new[] { 1.0 }.Concat(th.Take(nf)).ToArray());
                var b2 = th.Skip(nf).ToArray();
                double c = OeCost(segs, b2, f2, nk);
                if (!(c < best)) break;
                best = c; b = b2; f = f2;
            }
            return (b, f);
        }

        private static double OeCost((double[] Y, double[] U)[] segs, double[] b, double[] f, int nk)
        {
            var bp = new double[nk].Concat(b).ToArray();
            var e = PredictionErrors(segs, new[] { 1.0 }, bp, new[] { 1.0 }, new[] { 1.0 }, f);
            double s = SumSq(e);
            return double.IsFinite(s) ? s : double.PositiveInfinity;
        }

        /// <summary>Vorhersagefehler minimieren (Levenberg-Marquardt), Ergebnis mit Kovarianz und Fit.</summary>
        private static IdPoly Pem(IdData data, (double[] Y, double[] U)[] segs, Orders o, double[] start, string structure)
        {
            double[] Res(double[] th)
            {
                var (a, b, c, d, f) = Unpack(th, o);
                if (!InsideUnitCircle(c) || !InsideUnitCircle(f)) return null;
                var e = PredictionErrors(segs, a, b, c, d, f);
                foreach (var v in e) if (!double.IsFinite(v)) return null;
                return e;
            }
            var (best, cost) = LevenbergMarquardt(Res, start, 400);
            if (!double.IsFinite(cost))
                throw new InvalidOperationException($"{structure}: der Start ist instabil, so lässt sich nichts schätzen (andere Ordnungen versuchen)");
            int n = segs.Sum(s => s.Y.Length);
            var gram = ParamCov(Res, best, 1);
            return Build(data, segs, o, best, structure, gram, 0);
        }

        /// <summary>
        /// Modell mit Gütemaßen. skip: Zahl der Anfangswerte je Versuch, die Arx aus den Daten nimmt (deren Fehler zählen als 0, wie in
        /// MATLAB). gram: (JᵀJ)⁻¹ bzw. (ΦᵀΦ)⁻¹, mal NoiseVariance ergibt die Kovarianz der Parameter.
        /// </summary>
        private static IdPoly Build(IdData data, (double[] Y, double[] U)[] segs, Orders o, double[] th, string structure, double[,] gram, int skip)
        {
            var (a, b, c, d, f) = Unpack(th, o);
            var e = new List<double>();
            foreach (var s in segs)
            {
                var es = PredictionErrors(new[] { s }, a, b, c, d, f);
                for (int i = 0; i < Math.Min(skip, es.Length); i++) es[i] = 0;
                e.AddRange(es);
            }
            var y = segs.SelectMany(s => s.Y).ToArray();
            double mse = e.Sum(v => v * v) / e.Count;
            var yh = y.Select((v, i) => v - e[i]).ToArray();
            int nx0 = skip * segs.Length;
            double nv = mse * e.Count / Math.Max(1, e.Count - o.Count - nx0);
            var names = new List<string>();
            for (int k = 1; k <= o.Na; k++) names.Add($"a{k}");
            for (int k = 0; k < o.Nb; k++) names.Add($"b{o.Nk + k}");
            for (int k = 1; k <= o.Nc; k++) names.Add($"c{k}");
            for (int k = 1; k <= o.Nd; k++) names.Add($"d{k}");
            for (int k = 1; k <= o.Nf; k++) names.Add($"f{k}");
            return new IdPoly(structure, a, b, c, d, f, o.Nk, UniformTs(data, structure), FitPercent(y, yh), mse)
            {
                N = e.Count, Npar = o.Count, Nx0 = nx0,
                Parameters = names.Select((nm, i) => new IdParam(nm, th[i], gram == null ? double.NaN : Math.Sqrt(Math.Max(0, gram[i, i] * nv)))).ToArray(),
            };
        }

        // ================= intern: Kovarianz =================

        /// <summary>Kovarianz der Parameter v·(JᵀJ)⁻¹ mit der Jacobi-Matrix J der Residuen (zentrale Differenzen); null, wenn singulär.</summary>
        internal static double[,] ParamCov(Func<double[], double[]> residual, double[] p, double v)
        {
            int n = p.Length;
            var r0 = residual(p);
            if (r0 == null) return null;
            var J = new double[r0.Length, n];
            for (int k = 0; k < n; k++)
            {
                double h = 1e-6 * Math.Max(Math.Abs(p[k]), 1e-3);
                var q1 = (double[])p.Clone(); q1[k] += h;
                var q2 = (double[])p.Clone(); q2[k] -= h;
                var r1 = residual(q1); var r2 = residual(q2);
                if (r1 == null && r2 == null) return null;
                for (int i = 0; i < r0.Length; i++)
                    J[i, k] = r1 != null && r2 != null ? (r1[i] - r2[i]) / (2 * h) : r1 != null ? (r1[i] - r0[i]) / h : (r0[i] - r2[i]) / h;
            }
            return InvGram(J, v);
        }

        /// <summary>Parameter über eine Abbildung phys(p) mit Standardabweichung nach Gauß (Fehlerfortpflanzung mit numerischer Ableitung).</summary>
        internal static IdParam[] IdParams(IList<string> names, Func<double[], double[]> phys, double[] p, double[,] cov)
        {
            var v = phys(p);
            var std = new double[v.Length];
            if (cov == null) Array.Fill(std, double.NaN);
            else
            {
                int n = p.Length;
                var G = new double[v.Length, n];
                for (int k = 0; k < n; k++)
                {
                    double h = 1e-6 * Math.Max(Math.Abs(p[k]), 1e-3);
                    var q = (double[])p.Clone(); q[k] += h;
                    var vq = phys(q);
                    for (int i = 0; i < v.Length; i++) G[i, k] = (vq[i] - v[i]) / h;
                }
                for (int i = 0; i < v.Length; i++)
                {
                    double s = 0;
                    for (int a = 0; a < n; a++) for (int b = 0; b < n; b++) s += G[i, a] * cov[a, b] * G[i, b];
                    std[i] = Math.Sqrt(Math.Max(0, s));
                }
            }
            return names.Select((nm, i) => new IdParam(nm, v[i], std[i])).ToArray();
        }

        // ================= intern: Unterraumverfahren und Matrixlogarithmus =================

        /// <summary>PO-MOESP: LQ-Zerlegung der Hankel-Matrizen, SVD, A und C aus der Beobachtbarkeitsmatrix, B (und x0) mit kleinsten Quadraten.</summary>
        private static Ss Moesp(double[] y, double[] u, int nx, int i, double ts)
        {
            int n = y.Length, j = n - 2 * i + 1;
            if (j < 4 * i) throw new ArgumentException($"N4sid: {n} Messwerte sind zu wenig für Ordnung {nx} (Horizont {i})");
            // H = [Uf; Up; Yp; Yf], je i Blockzeilen der Länge j
            var h = MathNet.Numerics.LinearAlgebra.Matrix<double>.Build.Dense(j, 4 * i);
            for (int k = 0; k < i; k++)
                for (int c = 0; c < j; c++)
                {
                    h[c, k] = u[i + k + c];           // Uf
                    h[c, i + k] = u[k + c];           // Up
                    h[c, 2 * i + k] = y[k + c];       // Yp
                    h[c, 3 * i + k] = y[i + k + c];   // Yf
                }
            var qr = h.QR(MathNet.Numerics.LinearAlgebra.Factorization.QRMethod.Thin);
            var L = qr.R.Transpose();   // H' = Q R → H = R' Q'
            var l32 = L.SubMatrix(3 * i, i, i, 2 * i);
            var svd = l32.Svd(true);
            if (svd.S[nx - 1] <= 1e-12 * svd.S[0]) throw new ArgumentException($"N4sid: die Daten tragen keine Ordnung {nx} (Singulärwerte {string.Join(", ", svd.S.Take(nx + 1).Select(v => Num(v)))})");
            var gamma = svd.U.SubMatrix(0, i, 0, nx) * MathNet.Numerics.LinearAlgebra.Matrix<double>.Build.DenseOfDiagonalArray(svd.S.Take(nx).Select(Math.Sqrt).ToArray());
            var g1 = gamma.SubMatrix(0, i - 1, 0, nx); var g2 = gamma.SubMatrix(1, i - 1, 0, nx);
            Matrix A = g1.PseudoInverse() * g2;
            Matrix C = gamma.SubMatrix(0, 1, 0, nx);
            // y(t) = C·A^t·x0 + Σ C·A^(t−1−k)·B·u(k): linear in x0 und B
            var phi = new double[n, 2 * nx];
            var W = Matrix.Eye(nx); var Z = new Matrix(nx, nx);
            for (int t = 0; t < n; t++)
            {
                var cw = C * W; var cz = C * Z;
                for (int k = 0; k < nx; k++) { phi[t, k] = cw[0, k]; phi[t, nx + k] = cz[0, k]; }
                W = A * W;
                Z = A * Z; for (int k = 0; k < nx; k++) Z[k, k] += u[t];
            }
            var th = Poly.LeastSquaresQr(phi, (double[])y.Clone());
            var B = Matrix.Column(th.Skip(nx).ToArray());
            return new Ss(A, B, C, Matrix.Zeros(1, 1), ts);
        }

        /// <summary>Matrixlogarithmus: Quadratwurzeln (Denman-Beavers), bis nahe I, dann Reihe von log(I + E), mal 2^k.</summary>
        private static Matrix Logm(Matrix m)
        {
            int n = m.Rows, k = 0;
            var x = m.Clone();
            var I = Matrix.Eye(n);
            while ((x - I).Norm1() > 0.25 && k < 50) { x = Sqrtm(x); k++; }
            var e = x - I;
            var sum = new Matrix(n, n); var pw = I.Clone();
            for (int j = 1; j <= 40; j++)
            {
                pw = pw * e;
                sum = sum + (j % 2 == 1 ? 1.0 : -1.0) / j * pw;
            }
            return Math.Pow(2, k) * sum;
        }

        private static Matrix Sqrtm(Matrix a)
        {
            var y = a.Clone(); var z = Matrix.Eye(a.Rows);
            for (int it = 0; it < 100; it++)
            {
                var yi = y.Inv(); var zi = z.Inv();
                var y2 = 0.5 * (y + zi); var z2 = 0.5 * (z + yi);
                bool done = (y2 - y).Norm1() <= 1e-15 * y2.Norm1();
                y = y2; z = z2;
                if (done) break;
            }
            return y;
        }
    }
}
