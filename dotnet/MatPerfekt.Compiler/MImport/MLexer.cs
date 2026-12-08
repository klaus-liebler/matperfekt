// .m-Import: Zerlegung von MATLAB-Quelltext in Token. Eigenheiten von MATLAB, die hier entschieden werden:
// ' ist nach einem Wert die Transposition, sonst ein Text; Leerzeichen vor einem Token zählt in [ ] und { } als Trenner;
// ... setzt die Zeile fort; % und %{ … %} sind Kommentare; Zeilennummern bleiben für die Meldungen erhalten.
using System.Globalization;
using System.Text;

namespace MatPerfekt.Compiler.MImport;

public enum Tk { Num, Str, Id, Kw, Op, Newline, Comment, Eof }

/// <summary>Ein Token. Space: Leerraum davor (in Matrizen ein Trenner). Line: 1-basierte Zeile im .m-Text.</summary>
public sealed record Token(Tk Kind, string Text, int Line, bool Space, bool DoubleQuoted = false)
{
    public bool Is(string op) => (Kind == Tk.Op || Kind == Tk.Kw) && Text == op;
    public override string ToString() => $"{Kind} '{Text}' (Zeile {Line})";
}

public static class MLexer
{
    public static readonly HashSet<string> Keywords = ["if", "elseif", "else", "end", "for", "while", "switch", "case", "otherwise", "break", "continue",
        "return", "function", "try", "catch", "global", "persistent", "parfor", "classdef", "do", "until", "unwind_protect"];

    private static readonly string[] Ops = ["...", ".*", "./", ".\\", ".^", ".'", "==", "~=", "!=", "<=", ">=", "&&", "||",
        "+", "-", "*", "/", "\\", "^", "'", "<", ">", "&", "|", "~", "!", "=", "(", ")", "[", "]", "{", "}", ",", ";", ":", ".", "@"];

    public static List<Token> Lex(string src)
    {
        var t = new List<Token>();
        int i = 0, line = 1, depth = 0; // depth: in [ ] oder { }
        bool space = false;
        src = src.Replace("\r\n", "\n").Replace('\r', '\n');
        bool AtLineStart(int k) { while (k > 0 && src[k - 1] is ' ' or '\t') k--; return k == 0 || src[k - 1] == '\n'; }
        while (i < src.Length)
        {
            char c = src[i];
            if (c is ' ' or '\t') { i++; space = true; continue; }
            if (c == '\n')
            {
                // in Klammern zählt ein Zeilenende wie ;
                t.Add(depth > 0 ? new Token(Tk.Op, ";", line, true) : new Token(Tk.Newline, "\n", line, space));
                line++; i++; space = false; continue;
            }
            // Blockkommentar %{ … %} (je auf eigener Zeile)
            if (c == '%' && i + 1 < src.Length && src[i + 1] == '{' && AtLineStart(i) && RestBlank(src, i + 2))
            {
                int start = line, j = i;
                var text = new StringBuilder();
                while (j < src.Length)
                {
                    int e = src.IndexOf('\n', j); if (e < 0) e = src.Length;
                    var l = src[j..e].Trim();
                    if (j != i) { if (l == "%}") { j = e; break; } text.AppendLine(src[j..e]); }
                    if (e < src.Length) line++;
                    j = e + 1;
                }
                t.Add(new Token(Tk.Comment, text.ToString().TrimEnd('\n'), start, true));
                i = Math.Min(j, src.Length); space = false; continue;
            }
            if (c is '%' || (c == '#' && depth == 0))
            {
                int e = src.IndexOf('\n', i); if (e < 0) e = src.Length;
                t.Add(new Token(Tk.Comment, src[(i + 1)..e], line, space));
                i = e; continue;
            }
            if (c == '.' && i + 2 < src.Length && src[i + 1] == '.' && src[i + 2] == '.')
            {
                // Fortsetzung: Rest der Zeile ist Kommentar, die nächste Zeile gehört dazu
                int e = src.IndexOf('\n', i); if (e < 0) e = src.Length;
                var rest = src[(i + 3)..e].Trim();
                if (rest.Length > 0) t.Add(new Token(Tk.Comment, rest.TrimStart('%'), line, true));
                i = Math.Min(e + 1, src.Length); line++; space = true; continue;
            }
            if (char.IsDigit(c) || (c == '.' && i + 1 < src.Length && char.IsDigit(src[i + 1])))
            {
                int j = i;
                while (j < src.Length && char.IsDigit(src[j])) j++;
                if (j < src.Length && src[j] == '.' && !(j + 1 < src.Length && src[j + 1] is '*' or '/' or '^' or '\\' or '\'')) { j++; while (j < src.Length && char.IsDigit(src[j])) j++; }
                if (j < src.Length && src[j] is 'e' or 'E' && j + 1 < src.Length && (char.IsDigit(src[j + 1]) || (src[j + 1] is '+' or '-' && j + 2 < src.Length && char.IsDigit(src[j + 2]))))
                {
                    j += 2; while (j < src.Length && char.IsDigit(src[j])) j++;
                }
                var num = src[i..j];
                // 3i, 2j: imaginäre Zahl
                if (j < src.Length && src[j] is 'i' or 'j' && !(j + 1 < src.Length && (char.IsLetterOrDigit(src[j + 1]) || src[j + 1] == '_'))) { num += src[j]; j++; }
                t.Add(new Token(Tk.Num, num, line, space)); i = j; space = false; continue;
            }
            if (char.IsLetter(c) || c == '_')
            {
                int j = i;
                while (j < src.Length && (char.IsLetterOrDigit(src[j]) || src[j] == '_')) j++;
                var w = src[i..j];
                t.Add(new Token(Keywords.Contains(w) ? Tk.Kw : Tk.Id, w, line, space)); i = j; space = false; continue;
            }
            if (c == '"' || (c == '\'' && !Transpose(t, space)))
            {
                var sb = new StringBuilder();
                int j = i + 1;
                while (j < src.Length && src[j] != '\n')
                {
                    if (src[j] == c) { if (j + 1 < src.Length && src[j + 1] == c) { sb.Append(c); j += 2; continue; } break; }
                    sb.Append(src[j]); j++;
                }
                if (j >= src.Length || src[j] != c) throw new MSyntaxError(line, "Text ohne schließendes Anführungszeichen");
                t.Add(new Token(Tk.Str, sb.ToString(), line, space, c == '"')); i = j + 1; space = false; continue;
            }
            var op = Ops.FirstOrDefault(o => string.CompareOrdinal(src, i, o, 0, o.Length) == 0);
            if (op == null) throw new MSyntaxError(line, $"Unerwartetes Zeichen '{c}'");
            if (op is "[" or "{") depth++;
            if (op is "]" or "}") depth = Math.Max(0, depth - 1);
            t.Add(new Token(Tk.Op, op, line, space)); i += op.Length; space = false;
        }
        t.Add(new Token(Tk.Newline, "\n", line, false));
        t.Add(new Token(Tk.Eof, "", line, false));
        return t;
    }

    private static bool RestBlank(string s, int i) { while (i < s.Length && s[i] != '\n') { if (!char.IsWhiteSpace(s[i])) return false; i++; } return true; }

    /// <summary>' nach einem Wert (ohne Leerraum davor) ist die Transposition</summary>
    private static bool Transpose(List<Token> t, bool space)
    {
        if (t.Count == 0 || space) return false;
        var p = t[^1];
        return p.Kind is Tk.Num or Tk.Id or Tk.Str || p.Is(")") || p.Is("]") || p.Is("}") || p.Is("'") || p.Is(".'") || (p.Kind == Tk.Kw && p.Text == "end");
    }

    public static double Number(string s) => double.Parse(s.TrimEnd('i', 'j'), NumberStyles.Float, CultureInfo.InvariantCulture);
}

public sealed class MSyntaxError(int line, string message) : Exception(message)
{
    public int Line { get; } = line;
}
