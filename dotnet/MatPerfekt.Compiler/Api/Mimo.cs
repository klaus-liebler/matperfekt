// Mehrgrößensysteme (wie append, series, parallel, feedback, connect, sumblk und tf-Matrizen in MATLAB). Alles läuft über
// eine Verschaltung der aneinandergehängten Systeme: Eingänge U = M·Y + N·w (Y alle Ausgänge, w äußere Eingänge),
// äußere Ausgänge z = P·Y + Q·w. Mit E = (I − D·M)⁻¹ wird daraus
//   x' = (A + B·M·E·C)·x + (B·N + B·M·E·D·N)·w,   z = P·E·C·x + (P·E·D·N + Q)·w.
// Ist I − D·M singulär, gibt es eine algebraische Schleife ohne Lösung.
#nullable disable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;

namespace MatPerfekt.Scripting
{
    public static partial class Script
    {
        /// <summary>Systeme ohne Kopplung untereinander (wie append): Eingänge und Ausgänge hintereinander, A blockdiagonal.</summary>
        public static Ss Append(params Lti[] systems)
        {
            if (systems.Length == 0) throw new ArgumentException("Append: kein System angegeben");
            var ss = systems.Select(x => x.ToSs()).ToArray();
            double ts = CommonTs(ss, "Append");
            int n = ss.Sum(x => x.Order), nu = ss.Sum(x => x.Nu), ny = ss.Sum(x => x.Ny);
            Matrix a = new(n, n), b = new(n, nu), c = new(ny, n), d = new(ny, nu);
            int ox = 0, ou = 0, oy = 0;
            foreach (var x in ss)
            {
                if (x.Order > 0) { a.SetSub(ox, ox, x.A); b.SetSub(ox, ou, x.B); c.SetSub(oy, ox, x.C); }
                d.SetSub(oy, ou, x.D);
                ox += x.Order; ou += x.Nu; oy += x.Ny;
            }
            var named = ss.All(x => x.InputName.Length == x.Nu && x.OutputName.Length == x.Ny);
            return new Ss(a, b, c, d, ts)
            {
                InputName = named ? ss.SelectMany(x => x.InputName).ToArray() : [],
                OutputName = named ? ss.SelectMany(x => x.OutputName).ToArray() : [],
            };
        }

        /// <summary>Reihenschaltung von Zustandsmodellen (wie series(a, b)): erst a, dann b; Ausgänge von a an die Eingänge von b.</summary>
        public static Ss Series(Ss a, Ss b)
        {
            if (a.Ny != b.Nu) throw new ArgumentException($"Series: a hat {a.Ny} Ausgänge, b {b.Nu} Eingänge");
            var s = Append(a, b);
            var m = new Matrix(s.Nu, s.Ny); m.SetSub(a.Nu, 0, Matrix.Eye(a.Ny));
            var n = new Matrix(s.Nu, a.Nu); n.SetSub(0, 0, Matrix.Eye(a.Nu));
            var p = new Matrix(b.Ny, s.Ny); p.SetSub(0, a.Ny, Matrix.Eye(b.Ny));
            return WithNames(Interconnect(s, m, n, p, new Matrix(b.Ny, a.Nu), "Series"), a.InputName, b.OutputName);
        }

        /// <summary>Parallelschaltung (wie parallel(a, b)): gleiche Eingänge, Ausgänge addiert.</summary>
        public static Ss Parallel(Ss a, Ss b)
        {
            if (a.Nu != b.Nu || a.Ny != b.Ny) throw new ArgumentException($"Parallel: a ist {a.Ny}×{a.Nu}, b {b.Ny}×{b.Nu} (Ausgänge × Eingänge)");
            var s = Append(a, b);
            var n = new Matrix(s.Nu, a.Nu); n.SetSub(0, 0, Matrix.Eye(a.Nu)); n.SetSub(a.Nu, 0, Matrix.Eye(a.Nu));
            var p = new Matrix(a.Ny, s.Ny); p.SetSub(0, 0, Matrix.Eye(a.Ny)); p.SetSub(0, a.Ny, Matrix.Eye(a.Ny));
            return WithNames(Interconnect(s, new Matrix(s.Nu, s.Ny), n, p, new Matrix(a.Ny, a.Nu), "Parallel"), a.InputName, a.OutputName);
        }

        /// <summary>Rückführung von Zustandsmodellen (wie feedback(g, h)): u_g = r + sign·y_h, u_h = y_g; Ausgang y_g. sign = −1: Gegenkopplung.</summary>
        public static Ss Feedback(Ss g, Ss h, int sign = -1)
        {
            if (h.Nu != g.Ny || h.Ny != g.Nu) throw new ArgumentException($"Feedback: h muss {g.Nu}×{g.Ny} sein (Ausgänge × Eingänge), ist {h.Ny}×{h.Nu}");
            if (sign != 1 && sign != -1) throw new ArgumentException("Feedback: sign ist −1 (Gegenkopplung) oder +1");
            var s = Append(g, h);
            var m = new Matrix(s.Nu, s.Ny); m.SetSub(0, g.Ny, sign * Matrix.Eye(g.Nu)); m.SetSub(g.Nu, 0, Matrix.Eye(g.Ny));
            var n = new Matrix(s.Nu, g.Nu); n.SetSub(0, 0, Matrix.Eye(g.Nu));
            var p = new Matrix(g.Ny, s.Ny); p.SetSub(0, 0, Matrix.Eye(g.Ny));
            return WithNames(Interconnect(s, m, n, p, new Matrix(g.Ny, g.Nu), "Feedback"), g.InputName, g.OutputName);
        }

        /// <summary>Kopie des Systems mit Namen für Eingänge und Ausgänge (für Connect). Ein Name für mehrere Kanäle wird zu u(1), u(2), …</summary>
        public static Ss Named(Lti sys, string input, string output)
        {
            var s = sys.ToSs();
            return Named(s, Expand(input, s.Nu), Expand(output, s.Ny));
        }
        public static Ss Named(Lti sys, string[] inputs, string[] outputs)
        {
            var s = sys.ToSs();
            if (inputs.Length != s.Nu || outputs.Length != s.Ny) throw new ArgumentException($"Named: das System hat {s.Nu} Eingänge und {s.Ny} Ausgänge, angegeben {inputs.Length} und {outputs.Length} Namen");
            return new Ss(s.A, s.B, s.C, s.D, s.Ts) { Name = sys.Name, InputDelay = sys.InputDelay, InputName = inputs, OutputName = outputs };
        }
        private static string[] Expand(string name, int n) => n == 1 ? [name] : Enumerable.Range(1, n).Select(i => $"{name}({i})").ToArray();

        /// <summary>
        /// Summierstelle als System (wie sumblk): Sumblk("e = r - y") hat die Eingänge r, y und den Ausgang e. width &gt; 1: Vektorsignale
        /// e(1) = r(1) − y(1), …
        /// </summary>
        public static Ss Sumblk(string formula, int width = 1)
        {
            var mt = Regex.Match(formula ?? "", @"^\s*([\p{L}_][\p{L}\p{N}_]*)\s*=\s*(.+)$");
            if (!mt.Success) throw new ArgumentException($"Sumblk: \"{formula}\" ist keine Summe wie \"e = r - y\"");
            var terms = Regex.Matches(mt.Groups[2].Value, @"\s*([+-]?)\s*([\p{L}_][\p{L}\p{N}_]*)\s*");
            if (terms.Sum(t => t.Length) != mt.Groups[2].Value.Length || terms.Count == 0)
                throw new ArgumentException($"Sumblk: \"{mt.Groups[2].Value.Trim()}\" verstehe ich nicht, erlaubt sind Namen mit + und −");
            var names = terms.Select(t => t.Groups[2].Value).ToArray();
            if (names.Distinct().Count() != names.Length) throw new ArgumentException("Sumblk: ein Name kommt zweimal vor");
            var d = new Matrix(width, width * names.Length);
            for (int k = 0; k < names.Length; k++) for (int i = 0; i < width; i++) d[i, k * width + i] = terms[k].Groups[1].Value == "-" ? -1 : 1;
            return new Ss(new Matrix(0, 0), new Matrix(0, width * names.Length), new Matrix(width, 0), d)
            {
                Name = formula.Trim(), InputName = names.SelectMany(x => Expand(x, width)).ToArray(), OutputName = Expand(mt.Groups[1].Value, width),
            };
        }

        /// <summary>
        /// Verschaltet Systeme über die Namen ihrer Ein- und Ausgänge (wie connect): Ein Eingang mit dem Namen eines Ausgangs
        /// hängt an diesem, sonst muss er unter inputs stehen. Ergebnis: von inputs nach outputs.
        /// </summary>
        public static Ss Connect(Lti[] blocks, string[] inputs, string[] outputs)
        {
            var ss = blocks.Select(b => b.ToSs()).ToArray();
            for (int k = 0; k < ss.Length; k++)
                if (ss[k].InputName.Length != ss[k].Nu || ss[k].OutputName.Length != ss[k].Ny)
                    throw new ArgumentException($"Connect: Block {k + 1}{(ss[k].Name != "" ? $" ({ss[k].Name})" : "")} hat keine Namen für Ein- und Ausgänge, z. B. Named(G, \"u\", \"y\")");
            var s = Append(ss);
            var y = s.OutputName; var u = s.InputName;
            var twice = y.GroupBy(x => x).FirstOrDefault(g => g.Count() > 1);
            if (twice != null) throw new ArgumentException($"Connect: Den Ausgang \"{twice.Key}\" haben mehrere Blöcke");
            foreach (var w in inputs) if (y.Contains(w)) throw new ArgumentException($"Connect: \"{w}\" ist der Ausgang eines Blocks und kann nicht zugleich äußerer Eingang sein");
            Matrix m = new(u.Length, y.Length), n = new(u.Length, inputs.Length), p = new(outputs.Length, y.Length), q = new(outputs.Length, inputs.Length);
            for (int i = 0; i < u.Length; i++)
            {
                int j = Array.IndexOf(y, u[i]), k = Array.IndexOf(inputs, u[i]);
                if (j >= 0) m[i, j] = 1;
                else if (k >= 0) n[i, k] = 1;
                else throw new ArgumentException($"Connect: Der Eingang \"{u[i]}\" ist mit nichts verbunden (kein Ausgang dieses Namens, nicht unter den Eingängen)");
            }
            for (int i = 0; i < outputs.Length; i++)
            {
                int j = Array.IndexOf(y, outputs[i]), k = Array.IndexOf(inputs, outputs[i]);
                if (j >= 0) p[i, j] = 1; else if (k >= 0) q[i, k] = 1;
                else throw new ArgumentException($"Connect: Den Ausgang \"{outputs[i]}\" gibt es nicht. Ausgänge: {string.Join(", ", y)}");
            }
            return WithNames(Interconnect(s, m, n, p, q, "Connect"), inputs, outputs);
        }
        public static Ss Connect(Lti[] blocks, string input, string output) => Connect(blocks, [input], [output]);

        /// <summary>Mehrgrößensystem aus einer Matrix von Übertragungsfunktionen (wie tf mit Zellen, dann ss), minimal realisiert.</summary>
        public static Ss Ss(Lti[,] g)
        {
            int p = g.GetLength(0), mIn = g.GetLength(1);
            if (p == 0 || mIn == 0) throw new ArgumentException("Ss: leere Matrix");
            var parts = new List<Lti>();
            for (int i = 0; i < p; i++) for (int j = 0; j < mIn; j++) parts.Add(g[i, j] ?? throw new ArgumentException($"Ss: Element [{i}, {j}] fehlt"));
            var s = Append(parts.Select(x => (Lti)new Ss(x.ToSs().A, x.ToSs().B, x.ToSs().C, x.ToSs().D, x.Ts)).ToArray());
            // Eingang j an alle Elemente der Spalte j, Ausgang i als Summe der Zeile i
            Matrix n = new(p * mIn, mIn), pm = new(p, p * mIn);
            for (int i = 0; i < p; i++) for (int j = 0; j < mIn; j++) { n[i * mIn + j, j] = 1; pm[i, i * mIn + j] = 1; }
            return Minreal(Interconnect(s, new Matrix(p * mIn, p * mIn), n, pm, new Matrix(p, mIn), "Ss"), 1e-9);
        }

        /// <summary>Übertragungsfunktion jedes Kanals (wie tf(sys) bei Mehrgrößensystemen): Element [i, j] von Eingang j nach Ausgang i, gekürzt.</summary>
        public static Tf[,] TfMatrix(Lti sys)
        {
            var s = sys.ToSs();
            var r = new Tf[s.Ny, s.Nu];
            for (int i = 0; i < s.Ny; i++) for (int j = 0; j < s.Nu; j++) r[i, j] = s[i, j].ToTf().Minreal();
            return r;
        }

        /// <summary>Statische Verstärkung aller Kanäle (wie dcgain bei Mehrgrößensystemen): D − C·A⁻¹·B, zeitdiskret D + C·(I − A)⁻¹·B.</summary>
        public static Matrix DcGainMatrix(Lti sys)
        {
            var s = sys.ToSs();
            if (s.Order == 0) return s.D;
            var m = s.IsDiscrete ? Matrix.Eye(s.Order) - s.A : -s.A;
            if (Rank(m) < s.Order) throw new ArgumentException("DcGainMatrix: Pol bei s = 0 (z = 1), die statische Verstärkung ist unendlich");
            return s.D + s.C * m.Solve(s.B);
        }

        private static double CommonTs(IEnumerable<Lti> systems, string who)
        {
            var ts = systems.Select(x => x.Ts).Where(t => t > 0).Distinct().ToArray();
            if (ts.Length > 1) throw new ArgumentException($"{who}: Systeme mit verschiedenen Abtastzeiten ({string.Join(", ", ts.Select(Num))} s)");
            if (ts.Length == 1 && systems.Any(x => x.Ts == 0 && x.ToSs().Order > 0)) throw new ArgumentException($"{who}: zeitkontinuierliche und zeitdiskrete Systeme gemischt");
            return ts.Length == 1 ? ts[0] : 0;
        }

        private static Ss WithNames(Ss s, string[] inputs, string[] outputs) =>
            new(s.A, s.B, s.C, s.D, s.Ts) { InputName = inputs.Length == s.Nu ? inputs : [], OutputName = outputs.Length == s.Ny ? outputs : [] };

        /// <summary>Kern aller Verschaltungen (siehe oben).</summary>
        internal static Ss Interconnect(Ss s, Matrix m, Matrix n, Matrix p, Matrix q, string who)
        {
            int ny = s.Ny, nx = s.Order;
            var i = Matrix.Eye(ny) - s.D * m;
            if (Rank(i) < ny) throw new ArgumentException($"{who}: algebraische Schleife ohne Lösung (I − D·M ist singulär)");
            var e = i.Inv();
            Matrix edn = e * s.D * n;
            Matrix a = nx == 0 ? s.A : s.A + s.B * m * e * s.C;
            Matrix b = nx == 0 ? new Matrix(0, n.Cols) : s.B * n + s.B * m * edn;
            Matrix c = nx == 0 ? new Matrix(p.Rows, 0) : p * e * s.C;
            return new Ss(a, b, c, p * edn + q, s.Ts);
        }
    }
}
