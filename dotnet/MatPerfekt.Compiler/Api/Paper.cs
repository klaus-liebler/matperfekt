// Ergebnisse ins LaTeX-Paper (App „LaTeX“, docs/latex-editor.md, Konzept §10.2): Latex(x) macht aus Zahl, Matrix,
// Übertragungsfunktion oder Zustandsmodell LaTeX-Formeltext (wie latex in MATLAB, aber mit Dezimalkomma);
// Paper.Value, Paper.Table und Paper.Figure schreiben Werte (werte.tex), Tabellen (tabellen/<label>.tex) und Diagramme
// (bilder/<label>.pdf) in das offene Paper; Paper.Compile übersetzt es nach dem Lauf. Geschrieben wird im Browser
// (web/src/paper/paper-link.ts), hier entsteht nur der Text.
#nullable disable
using System;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace MatPerfekt.Scripting
{
    public static partial class Script
    {
        /// <summary>
        /// Zahl als LaTeX-Formeltext mit Dezimalkomma: 2.5 → 2{,}5, 1.5e-5 → 1{,}5 \cdot 10^{-5}. format wie Sprintf
        /// ("%.2f"), ohne: 5 signifikante Stellen wie format short.
        /// </summary>
        public static string Latex(double x, string format = null) => LatexNumber(x, format);

        /// <summary>
        /// Matrix als LaTeX wie latex(sym(A)) in MATLAB: \left(\begin{array}{cc} 1 & 2\\ 3 & 4 \end{array}\right)
        /// (Zahlen mit Dezimalkomma; Spaltenvektor und Zeilenvektor ebenso, 1×1 als Zahl).
        /// </summary>
        public static string Latex(Matrix m, string format = null)
        {
            if (m.Rows == 1 && m.Cols == 1) return LatexNumber(m[0, 0], format);
            var sb = new StringBuilder(@"\left(\begin{array}{").Append('c', m.Cols).Append("} ");
            for (int i = 0; i < m.Rows; i++)
            {
                if (i > 0) sb.Append(@"\\ ");
                for (int j = 0; j < m.Cols; j++) { if (j > 0) sb.Append(" & "); sb.Append(LatexNumber(m[i, j], format)); }
            }
            return sb.Append(@" \end{array}\right)").ToString();
        }

        /// <summary>Vektor als Spaltenvektor (wie latex(sym(v(:))))</summary>
        public static string Latex(double[] v, string format = null) => Latex(Matrix.Column(v), format);

        /// <summary>
        /// Übertragungsfunktion als Bruch: \frac{2}{s^{2}+0{,}8\,s+1}, Totzeit als \mathrm{e}^{-T\,s}, zeitdiskret in z.
        /// </summary>
        public static string Latex(Tf g, string format = null)
        {
            string v = g.Var, num = LatexPoly(g.Num, v, format), den = LatexPoly(g.Den, v, format);
            string body = g.Den.Length == 1 && g.Den[0] == 1 ? num : $@"\frac{{{num}}}{{{den}}}";
            return g.InputDelay > 0 ? $@"{body}\,\mathrm{{e}}^{{-{LatexNumber(g.InputDelay, format)}\,{v}}}" : body;
        }

        /// <summary>Zustandsmodell als A = …,\quad B = …,\quad C = …,\quad D = …</summary>
        public static string Latex(Ss sys, string format = null) =>
            $@"A = {Latex(sys.A, format)},\quad B = {Latex(sys.B, format)},\quad C = {Latex(sys.C, format)},\quad D = {Latex(sys.D, format)}";

        internal static string LatexNumber(double x, string format = null)
        {
            if (double.IsNaN(x)) return @"\mathrm{NaN}";
            if (double.IsInfinity(x)) return x > 0 ? @"\infty" : @"-\infty";
            string s = format == null ? (x == 0 ? "0" : x.ToString("G5", CultureInfo.InvariantCulture)) : Sprintf(format, x).Trim();
            // Exponent: 1.5E-05, 1.5e+03 → 1{,}5 \cdot 10^{-5}
            var m = Regex.Match(s, @"^([-+]?[\d.]+)[eE]([-+]?)0*(\d+)$");
            string exp = null;
            if (m.Success) { s = m.Groups[1].Value; exp = (m.Groups[2].Value == "-" ? "-" : "") + m.Groups[3].Value; }
            s = s.Replace(".", "{,}");
            if (exp != null) s = s == "1" ? $"10^{{{exp}}}" : s == "-1" ? $"-10^{{{exp}}}" : $@"{s} \cdot 10^{{{exp}}}";
            return s;
        }

        /// <summary>Polynom in v, höchste Potenz zuerst: 1, -1 und 0 wie von Hand geschrieben</summary>
        internal static string LatexPoly(double[] p, string v, string format = null)
        {
            var sb = new StringBuilder();
            int n = p.Length - 1;
            for (int i = 0; i <= n; i++)
            {
                double c = p[i];
                int k = n - i;
                if (c == 0) continue;
                string pow = k == 0 ? "" : k == 1 ? v : $"{v}^{{{k}}}";
                string abs = LatexNumber(Math.Abs(c), format);
                string term = k == 0 ? abs : abs == "1" ? pow : $@"{abs}\,{pow}";
                sb.Append(c < 0 ? "-" : sb.Length > 0 ? "+" : "").Append(term);
            }
            return sb.Length == 0 ? "0" : sb.ToString();
        }
    }

    /// <summary>
    /// Ergebnisse in das offene LaTeX-Paper schreiben (App „LaTeX“). Das Skript wird mit dem Paper verknüpft:
    /// „Aktualisieren“ im Reiter Formatierung lässt es noch einmal laufen.
    /// </summary>
    public static class Paper
    {
        private static readonly Regex MacroName = new(@"^[A-Za-z]+$");
        private static readonly Regex LabelName = new(@"^[A-Za-z0-9_:-]+$");

        /// <summary>
        /// Wert als LaTeX-Makro \name in werte.tex (\newcommand), im Text mit \name{} benutzen. format wie Sprintf
        /// ("%.2f"), ohne: 5 signifikante Stellen wie format short; unit: Einheit mit schmalem Abstand (2{,}5\,\textnormal{s}).
        /// </summary>
        public static void Value(string name, double value, string format = null, string unit = null)
        {
            string num = Script.LatexNumber(value, format);
            // Minus und Zehnerpotenz brauchen den Mathematikmodus, auch wenn der Wert im Fließtext steht
            string tex = Regex.IsMatch(num, @"[-\\]") ? $@"\ensuremath{{{num}}}" : num;
            if (!string.IsNullOrWhiteSpace(unit)) tex += $@"\,\textnormal{{{EscapeText(unit.Trim())}}}";
            Send(name, tex, double.IsFinite(value) ? value : null);
        }

        /// <summary>Text als Makro \name (unverändert, also LaTeX), etwa ein Formelteil aus Script.Latex(G)</summary>
        public static void Value(string name, string tex) => Send(name, tex ?? "", null);

        private static void Send(string name, string tex, double? value)
        {
            if (name == null || !MacroName.IsMatch(name))
                throw new ArgumentException($"Paper.Value: \"{name}\" geht nicht als Makroname, nur Buchstaben a–z und A–Z (LaTeX)");
            if (Reserved.Contains(name)) throw new ArgumentException($"Paper.Value: \\{name} gibt es in LaTeX schon, bitte einen anderen Namen wählen");
            Reply(Script.Ask("paper", w => { w.WriteString("op", "value"); w.WriteString("name", name); w.WriteString("tex", tex); if (value is double v) w.WriteNumber("value", v); }), "Paper.Value");
        }

        /// <summary>
        /// Matrix als Tabelle (table mit tabular, \hline-Linien) in tabellen/&lt;label&gt;.tex; im Paper mit
        /// \input{tabellen/&lt;label&gt;} einbinden, Querverweis \ref{tab:&lt;label&gt;}. header: Spaltenköpfe.
        /// </summary>
        public static void Table(string label, Matrix data, string[] header = null, string caption = null, string format = null)
        {
            if (header != null && header.Length != data.Cols) throw new ArgumentException($"Paper.Table: {header.Length} Spaltenköpfe für {data.Cols} Spalten");
            Reply(Script.Ask("paper", w => { w.WriteString("op", "table"); w.WriteString("label", CheckLabel(label, "Paper.Table")); w.WriteString("tex", TableTex(label, data, header, caption, format)); }), "Paper.Table");
        }

        /// <summary>Tabelle aus Readtable mit ihren Spaltennamen als Köpfe</summary>
        public static void Table(string label, DataTable t, string caption = null, string format = null) => Table(label, t.Data, t.Names, caption, format);

        /// <summary>LaTeX-Text der Tabelle (ohne Schreiben), z. B. für eigene Dateien</summary>
        public static string TableTex(string label, Matrix data, string[] header = null, string caption = null, string format = null)
        {
            var sb = new StringBuilder();
            sb.Append("\\begin{table}[htbp]\n  \\centering\n");
            sb.Append($"  \\caption{{{caption ?? label}}}\n  \\label{{tab:{label}}}\n");
            sb.Append($"  \\begin{{tabular}}{{{new string('r', data.Cols)}}}\n    \\hline\n");
            if (header != null) sb.Append("    ").Append(string.Join(" & ", header.Select(h => EscapeText(h ?? "")))).Append(" \\\\\n    \\hline\n");
            for (int i = 0; i < data.Rows; i++)
                sb.Append("    ").Append(string.Join(" & ", Enumerable.Range(0, data.Cols).Select(j => Cell(data[i, j], format)))).Append(" \\\\\n");
            sb.Append("    \\hline\n  \\end{tabular}\n\\end{table}\n");
            return sb.ToString();
        }

        private static string Cell(double v, string format) { var s = Script.LatexNumber(v, format); return Regex.IsMatch(s, @"[-\\]") ? $"${s}$" : s; }

        /// <summary>
        /// Diagramm als PDF-Vektorgrafik in bilder/&lt;label&gt;.pdf (Figure nr ab 1, 0: aktuelle Figure) mit Verknüpfung;
        /// im Paper als Bild einfügen (Reiter Formatierung ▸ Bild oder \includegraphics), Querverweis \ref{fig:&lt;label&gt;}.
        /// width: Breite in Pixeln, cellHeight: Höhe eines Teilbilds.
        /// </summary>
        public static void Figure(int nr, string label, int width = 560, int cellHeight = 300)
        {
            if (nr < 0) throw new ArgumentException("Paper.Figure: Nummer ab 1 (0: aktuelle Figure)");
            if (width < 100 || cellHeight < 80) throw new ArgumentException("Paper.Figure: mindestens 100 × 80 Pixel");
            Reply(Script.Ask("paper", w => { w.WriteString("op", "figure"); w.WriteNumber("figure", nr); w.WriteString("label", CheckLabel(label, "Paper.Figure")); w.WriteNumber("width", width); w.WriteNumber("height", cellHeight); }), "Paper.Figure");
        }

        /// <summary>Aktuelle Figure, label als Name</summary>
        public static void Figure(string label, int width = 560, int cellHeight = 300) => Figure(0, label, width, cellHeight);

        /// <summary>Das Paper nach dem Lauf übersetzen (Fehler und Seitenzahl im Command Window)</summary>
        public static void Compile() => Reply(Script.Ask("paper", w => w.WriteString("op", "compile")), "Paper.Compile");

        private static string CheckLabel(string label, string fn)
        {
            if (label == null || !LabelName.IsMatch(label)) throw new ArgumentException($"{fn}: \"{label}\" geht nicht als Name, nur Buchstaben, Ziffern, _ : - (wird Dateiname und Label)");
            return label;
        }

        private static void Reply(string reply, string fn)
        {
            if (reply == null || !reply.Contains("\"error\"")) return;
            using var d = System.Text.Json.JsonDocument.Parse(reply);
            throw new InvalidOperationException($"{fn}: {d.RootElement.GetProperty("error").GetString()}");
        }

        /// <summary>Sonderzeichen für den Textmodus (Einheiten, Spaltenköpfe); $…$ bleibt Formel</summary>
        internal static string EscapeText(string s)
        {
            if (s.Contains('$') || s.Contains('\\')) return s;
            return Regex.Replace(s, @"[%&#_{}~^]", m => m.Value switch { "~" => @"\textasciitilde{}", "^" => @"\textasciicircum{}", _ => "\\" + m.Value });
        }

        /// <summary>Häufige LaTeX-Befehle, die ein Wert nicht überschreiben darf (\newcommand bräche sonst ab)</summary>
        private static readonly string[] Reserved = ["section", "label", "ref", "cite", "text", "textbf", "emph", "frac", "sqrt", "alpha", "beta", "gamma", "delta", "omega", "pi", "sum", "int", "log", "ln", "exp", "sin", "cos", "tan", "max", "min", "left", "right", "begin", "end", "item", "caption", "input", "include", "newcommand", "renewcommand", "title", "author", "date", "today", "par", "and", "or", "not", "to", "in", "cdot", "times", "dot", "ddot", "hat", "bar", "vec", "mathrm", "mathbf", "quad", "qquad", "L", "P", "S", "H", "O", "AA", "aa", "ae", "AE", "o", "i", "j", "l", "b", "c", "d", "k", "r", "t", "u", "v"];
    }
}
