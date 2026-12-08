// Modelle aus Skripten analysieren: Linearize (wie linearize in Simulink Control Design) und Linmod (Matrizen, auch
// mehrere Ein- und Ausgänge). Die Jacobi-Matrizen rechnet der Simulationskern (Simulation/Linearize.cs); hier werden
// Totzeiten wieder geschlossen und überzählige Zustände entfernt.
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;

namespace MatPerfekt.Scripting
{
    /// <summary>Linearisiertes Modell x' = A x + B u, y = C x + D u mit Namen der Zustände, Ein- und Ausgänge (Linmod).</summary>
    public sealed class LinearModel
    {
        internal LinearModel(Matrix a, Matrix b, Matrix c, Matrix d, string[] states, string[] inputs, string[] outputs, double time, double[] y0, string[] notes)
        { A = a; B = b; C = c; D = d; States = states; Inputs = inputs; Outputs = outputs; Time = time; Y0 = y0; Notes = notes; }
        public Matrix A { get; } public Matrix B { get; } public Matrix C { get; } public Matrix D { get; }
        /// <summary>Zustände: Block-ID, bei mehreren Zuständen eines Blocks mit Index. Leer, wenn Totzeiten mit Padé genähert sind.</summary>
        public string[] States { get; }
        public string[] Inputs { get; }
        public string[] Outputs { get; }
        /// <summary>Zeit des Arbeitspunkts in s</summary>
        public double Time { get; }
        /// <summary>Ausgänge im Arbeitspunkt</summary>
        public double[] Y0 { get; }
        /// <summary>Hinweise: genäherte Totzeiten, eingefrorene diskrete Blöcke</summary>
        public string[] Notes { get; }

        /// <summary>Übertragung von Eingang i zu Ausgang o als Ss (minimale Realisierung).</summary>
        public Ss this[int output, int input]
        {
            get
            {
                if (output < 0 || output >= Outputs.Length || input < 0 || input >= Inputs.Length)
                    throw new IndexOutOfRangeException($"Linmod: Ausgang 0 bis {Outputs.Length - 1}, Eingang 0 bis {Inputs.Length - 1}");
                return Lin.Minimal(Lin.M(A), Lin.Col(Lin.M(B), input), Lin.Row(Lin.M(C), output), D[output, input]);
            }
        }

        public override string ToString() =>
            $"Arbeitspunkt t = {Script.Num(Time)} s, Eingänge: {string.Join(", ", Inputs)}, Ausgänge: {string.Join(", ", Outputs)}\n" +
            (States.Length > 0 ? $"Zustände: {string.Join(", ", States)}\n" : "") +
            $"\nA =\n{A}\n\nB =\n{B}\n\nC =\n{C}\n\nD =\n{D}" + (Notes.Length > 0 ? "\n\n" + string.Join("\n", Notes) : "");
    }

    public static partial class Script
    {
        /// <summary>
        /// Linearisiert ein Modell um einen Arbeitspunkt (wie linearize in MATLAB), Ergebnis als Ss (minimale Realisierung).
        /// input: Signal, auf das eine Störung addiert wird ("Sollwert", oder "Regler:1" für Ausgang 1 des Blocks), output: gemessenes
        /// Signal. t: Arbeitspunkt ist der Zustand der Simulation zu dieser Zeit (0: Anfangswerte). openInput: die Störung ersetzt
        /// das Signal, die Schleife ist dort aufgeschnitten (offener Kreis). Totzeiten außerhalb von Schleifen bleiben exakt
        /// (InputDelay), sonst Padé-Näherung der Ordnung pade. parameters wie bei Sim, nur für diesen Aufruf.
        ///   var G = Linearize("tank", "Zulauf", "Füllstand", t: 300);  Print(Tf(G));
        /// </summary>
        public static Ss Linearize(string model, string input, string output, double t = 0, bool openInput = false, int pade = 3, object parameters = null, OperatingPoint op = null) =>
            LinearizeSiso(w => w.WriteString("name", model ?? throw new ArgumentNullException(nameof(model))), input, output, t, openInput, pade, parameters, op);

        /// <summary>Linearisiert ein Modell aus dem Skript (wie Linearize mit Dateinamen).</summary>
        public static Ss Linearize(Model model, string input, string output, double t = 0, bool openInput = false, int pade = 3, object parameters = null, OperatingPoint op = null) =>
            LinearizeSiso(ModelBody(model), input, output, t, openInput, pade, parameters, op);

        /// <summary>
        /// Linearisiert mit mehreren Ein- und Ausgängen (wie linmod): Matrizen A, B, C, D, Namen der Zustände, Werte im Arbeitspunkt.
        /// sys[o, i] ist die Übertragung von Eingang i zu Ausgang o. Totzeiten werden mit Padé der Ordnung pade genähert.
        /// </summary>
        public static LinearModel Linmod(string model, string[] inputs, string[] outputs, double t = 0, bool openInput = false, int pade = 3, object parameters = null, OperatingPoint op = null) =>
            LinearizeMimo(w => w.WriteString("name", model ?? throw new ArgumentNullException(nameof(model))), inputs, outputs, t, openInput, pade, parameters, op);

        public static LinearModel Linmod(Model model, string[] inputs, string[] outputs, double t = 0, bool openInput = false, int pade = 3, object parameters = null, OperatingPoint op = null) =>
            LinearizeMimo(ModelBody(model), inputs, outputs, t, openInput, pade, parameters, op);

        private static Action<Utf8JsonWriter> ModelBody(Model model)
        {
            var json = (model ?? throw new ArgumentNullException(nameof(model))).ToJson();
            return w => { w.WritePropertyName("model"); w.WriteRawValue(json); };
        }

        /// <summary>Zuletzt ausgegebene Hinweise (nicht in jeder Runde einer Schleife wiederholen)</summary>
        private static string lastNotes;

        private static Ss LinearizeSiso(Action<Utf8JsonWriter> model, string input, string output, double t, bool open, int pade, object parameters, OperatingPoint op)
        {
            var raw = Request(model, new[] { input }, new[] { output }, t, open, parameters, op);
            var notes = raw.Frozen.Select(Frozen).ToList();
            Ss sys;
            if (raw.Delays.Length == 1 && Lin.ExactDelay(raw, out var exact)) { sys = exact; }
            else
            {
                var (a, b, c, d) = Lin.CloseDelays(raw, pade, notes);
                sys = Lin.Minimal(a, Lin.Col(b, 0), Lin.Row(c, 0), d[0][0]);
            }
            Hint(notes);
            return sys;
        }

        private static LinearModel LinearizeMimo(Action<Utf8JsonWriter> model, string[] inputs, string[] outputs, double t, bool open, int pade, object parameters, OperatingPoint op)
        {
            if (inputs == null || inputs.Length == 0 || outputs == null || outputs.Length == 0) throw new ArgumentException("Linmod: mindestens ein Eingang und ein Ausgang");
            var raw = Request(model, inputs, outputs, t, open, parameters, op);
            var notes = raw.Frozen.Select(Frozen).ToList();
            var (a, b, c, d) = Lin.CloseDelays(raw, pade, notes);
            Hint(notes);
            return new LinearModel(Lin.Mat(a, a.Length), Lin.Mat(b, a.Length, inputs.Length), Lin.Mat(c, outputs.Length, a.Length), Lin.Mat(d, outputs.Length, inputs.Length),
                raw.Delays.Length == 0 ? raw.States : Array.Empty<string>(), inputs, outputs, raw.Time, raw.Y0, notes.ToArray());
        }

        private static string Frozen(string id) => $"Hinweis: {id} rechnet diskret oder mit Speicher und bleibt beim Linearisieren eingefroren";

        private static void Hint(List<string> notes)
        {
            var text = string.Join("\n", notes);
            if (text.Length > 0 && text != lastNotes) Print(text);
            lastNotes = text;
        }

        internal sealed class LinRaw
        {
            public double[][] A, B, C, D;
            public string[] States;
            public (string Block, double Delay)[] Delays;
            public double Time;
            public double[] Y0;
            public string[] Frozen;
            public int Inputs, Outputs;
        }

        private static LinRaw Request(Action<Utf8JsonWriter> model, string[] inputs, string[] outputs, double t, bool open, object parameters, OperatingPoint op)
        {
            if (op != null && op.Time != t && t == 0) t = op.Time;
            if (!(t >= 0) || double.IsInfinity(t)) throw new ArgumentException("Linearize: t muss endlich und ≥ 0 sein");
            static (string Block, int Port) Point(string s, string what)
            {
                if (string.IsNullOrWhiteSpace(s)) throw new ArgumentException($"Linearize: {what} fehlt");
                var colon = s.LastIndexOf(':');
                return colon > 0 && int.TryParse(s.Substring(colon + 1), out var port) ? (s.Substring(0, colon).Trim(), port) : (s.Trim(), 0);
            }
            var ins = inputs.Select(s => Point(s, "Eingang")).ToArray();
            var outs = outputs.Select(s => Point(s, "Ausgang")).ToArray();
            return SimRequest("linearize", model, Pairs(parameters), reply =>
            {
                using var doc = JsonDocument.Parse(reply);
                var r = doc.RootElement;
                static double Num(JsonElement e) => e.ValueKind == JsonValueKind.Number ? e.GetDouble() : double.NaN;
                static double[][] Rows(JsonElement e) => e.EnumerateArray().Select(row => row.EnumerateArray().Select(Num).ToArray()).ToArray();
                return new LinRaw
                {
                    A = Rows(r.GetProperty("a")), B = Rows(r.GetProperty("b")), C = Rows(r.GetProperty("c")), D = Rows(r.GetProperty("d")),
                    States = r.GetProperty("states").EnumerateArray().Select(e => e.GetString()).ToArray(),
                    Delays = r.GetProperty("delays").EnumerateArray().Select(e => (e.GetProperty("block").GetString(), e.GetProperty("delay").GetDouble())).ToArray(),
                    Time = r.GetProperty("time").GetDouble(),
                    Y0 = r.GetProperty("y0").EnumerateArray().Select(Num).ToArray(),
                    Frozen = r.GetProperty("frozen").EnumerateArray().Select(e => e.GetString()).ToArray(),
                    Inputs = ins.Length, Outputs = outs.Length,
                };
            }, w =>
            {
                w.WriteStartArray("inputs");
                foreach (var (b, p) in ins) { w.WriteStartObject(); w.WriteString("block", b); w.WriteNumber("port", p); w.WriteBoolean("open", open); w.WriteEndObject(); }
                w.WriteEndArray();
                w.WriteStartArray("outputs");
                foreach (var (b, p) in outs) { w.WriteStartObject(); w.WriteString("block", b); w.WriteNumber("port", p); w.WriteEndObject(); }
                w.WriteEndArray();
                w.WriteNumber("t", t);
                if (op != null) WriteOp(w, op);
            });
        }
    }

    /// <summary>Kleine lineare Algebra auf double[][] (auch mit 0 Zeilen oder Spalten) für Linearize.</summary>
    internal static class Lin
    {
        public static double[][] Z(int r, int c) => Enumerable.Range(0, r).Select(_ => new double[c]).ToArray();
        public static int Cols(double[][] m, int fallback = 0) => m.Length > 0 ? m[0].Length : fallback;
        public static double[][] Mul(double[][] x, double[][] y, int yCols)
        {
            int n = x.Length, k = y.Length;
            var r = Z(n, yCols);
            for (int i = 0; i < n; i++) for (int l = 0; l < k; l++) { var v = x[i][l]; if (v != 0) for (int j = 0; j < yCols; j++) r[i][j] += v * y[l][j]; }
            return r;
        }
        public static double[][] Add(double[][] x, double[][] y) => x.Select((row, i) => row.Select((v, j) => v + y[i][j]).ToArray()).ToArray();
        public static double[][] Tr(double[][] x, int cols) => Enumerable.Range(0, cols).Select(j => x.Select(row => row[j]).ToArray()).ToArray();
        public static double[] Col(double[][] m, int j) => m.Select(r => r[j]).ToArray();
        public static double[] Row(double[][] m, int i) => m[i];
        public static double[][] M(Matrix m) => Enumerable.Range(0, m.Rows).Select(i => m.GetRow(i)).ToArray();
        public static Matrix Mat(double[][] m, int rows, int cols = -1)
        {
            if (cols < 0) cols = rows;
            var r = new Matrix(rows, cols);
            for (int i = 0; i < rows; i++) for (int j = 0; j < cols; j++) r[i, j] = m[i][j];
            return r;
        }
        /// <summary>(I − X)⁻¹ per Gauß mit Pivotsuche</summary>
        public static double[][] InvIminus(double[][] x)
        {
            int n = x.Length;
            var a = Enumerable.Range(0, n).Select(i => Enumerable.Range(0, 2 * n).Select(j => j < n ? (i == j ? 1 : 0) - x[i][j] : (j - n == i ? 1 : 0)).ToArray()).ToArray();
            for (int c = 0; c < n; c++)
            {
                int p = Enumerable.Range(c, n - c).OrderByDescending(i => Math.Abs(a[i][c])).First();
                if (Math.Abs(a[p][c]) < 1e-12) throw new InvalidOperationException("Linearize: algebraische Schleife über eine Totzeit (Padé-Näherung mit Durchgriff)");
                (a[c], a[p]) = (a[p], a[c]);
                var piv = a[c][c];
                for (int j = 0; j < 2 * n; j++) a[c][j] /= piv;
                for (int i = 0; i < n; i++) if (i != c && a[i][c] != 0) { var f = a[i][c]; for (int j = 0; j < 2 * n; j++) a[i][j] -= f * a[c][j]; }
            }
            return a.Select(r => r.Skip(n).ToArray()).ToArray();
        }

        /// <summary>
        /// Orthonormale Basis des Krylov-Raums span{b, A b, A² b, …} (Arnoldi mit doppelter Orthogonalisierung): der steuerbare
        /// Teil. Bricht ab, sobald ein neuer Vektor im bisherigen Raum liegt.
        /// </summary>
        private static List<double[]> Krylov(double[][] a, double[] b)
        {
            int n = b.Length;
            var basis = new List<double[]>();
            double scale = Math.Max(1, a.SelectMany(r => r).Select(Math.Abs).DefaultIfEmpty(0).Max());
            double bn = Math.Sqrt(b.Sum(v => v * v));
            if (bn < 1e-12) return basis;
            var v0 = b.Select(x => x / bn).ToArray();
            basis.Add(v0);
            while (basis.Count < n)
            {
                var last = basis[^1];
                var w = Enumerable.Range(0, n).Select(i => Enumerable.Range(0, n).Sum(j => a[i][j] * last[j])).ToArray();
                double before = Math.Sqrt(w.Sum(v => v * v));
                for (int pass = 0; pass < 2; pass++)
                    foreach (var q in basis) { var d = q.Zip(w, (x, y) => x * y).Sum(); for (int i = 0; i < n; i++) w[i] -= d * q[i]; }
                double norm = Math.Sqrt(w.Sum(v => v * v));
                // im bisherigen Raum: nach dem Orthogonalisieren bleibt fast nichts übrig (oder A q ist schon fast 0)
                if (norm <= 1e-10 * before || before <= 1e-13 * scale) break;
                basis.Add(w.Select(x => x / norm).ToArray());
            }
            return basis;
        }

        /// <summary>Minimale Realisierung eines SISO-Systems: erst der steuerbare, dann davon der beobachtbare Teil.</summary>
        public static Ss Minimal(double[][] a, double[] b, double[] c, double d)
        {
            (double[][] A, double[] B, double[] C) Project(double[][] am, double[] bm, double[] cm, List<double[]> q)
            {
                int k = q.Count;
                var aq = q.Select(col => Enumerable.Range(0, am.Length).Select(i => Enumerable.Range(0, am.Length).Sum(j => am[i][j] * col[j])).ToArray()).ToList();
                var ar = Z(k, k);
                for (int i = 0; i < k; i++) for (int j = 0; j < k; j++) ar[i][j] = q[i].Zip(aq[j], (x, y) => x * y).Sum();
                return (ar, q.Select(qi => qi.Zip(bm, (x, y) => x * y).Sum()).ToArray(), q.Select(qj => cm.Zip(qj, (x, y) => x * y).Sum()).ToArray());
            }
            var (a1, b1, c1) = Project(a, b, c, Krylov(a, b));
            // Beobachtbar: Krylov-Raum von (Aᵀ, cᵀ)
            var (a2t, c2, b2) = Project(Tr(a1, a1.Length), c1, b1, Krylov(Tr(a1, a1.Length), c1));
            var a2 = Tr(a2t, a2t.Length);
            int n = a2.Length;
            return new Ss(Mat(a2, n), Mat(b2.Select(v => new[] { v }).ToArray(), n, 1), Mat(new[] { c2 }, 1, n), d);
        }

        private static (double[][] A, double[] B, double[] C, double D) Part(Script.LinRaw r, int input, int output)
        {
            var a = r.A; var b = Col(r.B, input); var c = Row(r.C, output);
            return (a, b, c, r.D[output][input]);
        }

        private static bool IsZero(Ss s, double scale) => s.Order == 0 && Math.Abs(s.D[0, 0]) <= 1e-9 * scale;

        /// <summary>
        /// Eine Totzeit, die in keiner Schleife liegt und über die jeder Weg vom Eingang zum Ausgang führt, bleibt exakt:
        /// G(s) = G_yw(s) · G_vu(s) · e^(−T s). Sonst false.
        /// </summary>
        public static bool ExactDelay(Script.LinRaw r, out Ss sys)
        {
            sys = null;
            double scale = Math.Max(1, new[] { r.A, r.B, r.C, r.D }.SelectMany(m => m).SelectMany(x => x).Select(Math.Abs).DefaultIfEmpty(0).Max());
            Ss Sub(int input, int output) { var (a, b, c, d) = Part(r, input, output); return Minimal(a, b, c, d); }
            // Eingänge: 0 = u, 1 = w; Ausgänge: 0 = y, 1 = v
            if (!IsZero(Sub(1, 1), scale) || !IsZero(Sub(0, 0), scale)) return false;
            Ss vu = Sub(0, 1), yw = Sub(1, 0);
            // Reihenschaltung u → v (Totzeit) w → y
            int n1 = vu.Order, n2 = yw.Order, n = n1 + n2;
            var A = new Matrix(n, n); var B = new Matrix(n, 1); var C = new Matrix(1, n);
            for (int i = 0; i < n1; i++) { for (int j = 0; j < n1; j++) A[i, j] = vu.A[i, j]; B[i, 0] = vu.B[i, 0]; }
            for (int i = 0; i < n2; i++)
            {
                for (int j = 0; j < n2; j++) A[n1 + i, n1 + j] = yw.A[i, j];
                for (int j = 0; j < n1; j++) A[n1 + i, j] = yw.B[i, 0] * vu.C[0, j];
                B[n1 + i, 0] = yw.B[i, 0] * vu.D[0, 0];
                C[0, n1 + i] = yw.C[0, i];
            }
            for (int j = 0; j < n1; j++) C[0, j] = yw.D[0, 0] * vu.C[0, j];
            sys = Minimal(M(A), Col(M(B), 0), Row(M(C), 0), yw.D[0, 0] * vu.D[0, 0]);
            sys.InputDelay = r.Delays[0].Delay;
            return true;
        }

        /// <summary>Schließt die aufgeschnittenen Totzeiten mit ihrer Padé-Näherung: Ergebnis (A, B, C, D) von u nach y.</summary>
        public static (double[][] A, double[][] B, double[][] C, double[][] D) CloseDelays(Script.LinRaw r, int order, List<string> notes)
        {
            int n = r.A.Length, nu = r.Inputs, ny = r.Outputs, nd = r.Delays.Length;
            double[][] Block(double[][] m, int r0, int rows, int c0, int cols) => Enumerable.Range(r0, rows).Select(i => m[i].Skip(c0).Take(cols).ToArray()).ToArray();
            var A = r.A; var B1 = Block(r.B, 0, n, 0, nu); var C1 = Block(r.C, 0, ny, 0, n); var D11 = Block(r.D, 0, ny, 0, nu);
            if (nd == 0) return (A, B1, C1, D11);
            var B2 = Block(r.B, 0, n, nu, nd); var C2 = Block(r.C, ny, nd, 0, n);
            var D12 = Block(r.D, 0, ny, nu, nd); var D21 = Block(r.D, ny, nd, 0, nu); var D22 = Block(r.D, ny, nd, nu, nd);
            // Padé je Totzeit, blockdiagonal: z' = Ap z + Bp v, w = Cp z + Dp v
            // Padé der Totzeit 1 s, mit s → s·T skaliert: A/T, B/T (die Begleitform für T selbst hätte Einträge bis 1/T^n)
            var unit = Script.Pade(new Tf(new[] { 1.0 }, new[] { 1.0 }) { InputDelay = 1 }, order).ToSs();
            var pades = r.Delays.Select(x => new Ss(unit.A / x.Delay, unit.B / x.Delay, unit.C, unit.D)).ToArray();
            int np = pades.Sum(p => p.Order);
            var Ap = Z(np, np); var Bp = Z(np, nd); var Cp = Z(nd, np); var Dp = Z(nd, nd);
            for (int k = 0, o = 0; k < nd; o += pades[k].Order, k++)
            {
                var p = pades[k];
                for (int i = 0; i < p.Order; i++) { for (int j = 0; j < p.Order; j++) Ap[o + i][o + j] = p.A[i, j]; Bp[o + i][k] = p.B[i, 0]; Cp[k][o + i] = p.C[0, i]; }
                Dp[k][k] = p.D[0, 0];
                notes.Add($"Hinweis: Totzeit {Script.Num(r.Delays[k].Delay)} s in {r.Delays[k].Block} mit Padé {order}. Ordnung genähert");
            }
            // w = E (Cp z + Dp C2 x + Dp D21 u), E = (I − Dp D22)⁻¹
            var E = InvIminus(Mul(Dp, D22, nd));
            var Wx = Mul(E, Mul(Dp, C2, n), n); var Wz = Mul(E, Cp, np); var Wu = Mul(E, Mul(Dp, D21, nu), nu);
            // v = (C2 + D22 Wx) x + D22 Wz z + (D21 + D22 Wu) u
            var Vx = Add(C2, Mul(D22, Wx, n)); var Vz = Mul(D22, Wz, np); var Vu = Add(D21, Mul(D22, Wu, nu));
            int N = n + np;
            var Ac = Z(N, N); var Bc = Z(N, nu); var Cc = Z(ny, N);
            var axx = Add(A, Mul(B2, Wx, n)); var axz = Mul(B2, Wz, np); var azx = Mul(Bp, Vx, n); var azz = Add(Ap, Mul(Bp, Vz, np));
            var bx = Add(B1, Mul(B2, Wu, nu)); var bz = Mul(Bp, Vu, nu);
            var cx = Add(C1, Mul(D12, Wx, n)); var cz = Mul(D12, Wz, np);
            for (int i = 0; i < n; i++) { Array.Copy(axx[i], 0, Ac[i], 0, n); Array.Copy(axz[i], 0, Ac[i], n, np); Array.Copy(bx[i], Bc[i], nu); }
            for (int i = 0; i < np; i++) { Array.Copy(azx[i], 0, Ac[n + i], 0, n); Array.Copy(azz[i], 0, Ac[n + i], n, np); Array.Copy(bz[i], Bc[n + i], nu); }
            for (int i = 0; i < ny; i++) { Array.Copy(cx[i], 0, Cc[i], 0, n); Array.Copy(cz[i], 0, Cc[i], n, np); }
            var Dc = Add(D11, Mul(D12, Wu, nu));
            return (Ac, Bc, Cc, Dc);
        }
    }
}
