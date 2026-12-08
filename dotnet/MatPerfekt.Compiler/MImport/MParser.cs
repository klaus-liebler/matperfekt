// .m-Import: Syntaxbaum und Parser (rekursiver Abstieg) für die Teilmenge von MATLAB, die Lehrskripte nutzen.
// Was sich nicht zerlegen lässt, wird zu einer Anweisung Unparsed mit dem Originaltext; der Übersetzer macht daraus #error.
namespace MatPerfekt.Compiler.MImport;

// ---- Ausdrücke ----
public abstract record Expr(int Line);
public sealed record NumE(int Line, string Text) : Expr(Line);
public sealed record StrE(int Line, string Value, bool DoubleQuoted) : Expr(Line);
public sealed record IdE(int Line, string Name) : Expr(Line);
/// <summary>end in einem Index</summary>
public sealed record EndE(int Line) : Expr(Line);
/// <summary>: allein in einem Index</summary>
public sealed record ColonAllE(int Line) : Expr(Line);
public sealed record BinE(int Line, string Op, Expr L, Expr R) : Expr(Line);
public sealed record UnE(int Line, string Op, Expr X) : Expr(Line);
/// <summary>' oder .'</summary>
public sealed record PostE(int Line, string Op, Expr X) : Expr(Line);
public sealed record RangeE(int Line, Expr From, Expr? Step, Expr To) : Expr(Line);
/// <summary>name(args): Aufruf oder Index</summary>
public sealed record CallE(int Line, Expr Target, List<Expr> Args) : Expr(Line);
/// <summary>name{args}</summary>
public sealed record CellIndexE(int Line, Expr Target, List<Expr> Args) : Expr(Line);
public sealed record FieldE(int Line, Expr Target, string Field) : Expr(Line);
/// <summary>[ … ] oder { … }: Zeilen aus Elementen</summary>
public sealed record MatrixE(int Line, List<List<Expr>> Rows, bool Cell) : Expr(Line);
public sealed record LambdaE(int Line, List<string> Params, Expr Body) : Expr(Line);
/// <summary>@name</summary>
public sealed record FuncRefE(int Line, string Name) : Expr(Line);

// ---- Anweisungen ----
public abstract record Stmt(int Line, int EndLine);
public sealed record AssignS(int Line, int EndLine, List<Expr> Targets, Expr Value, bool Show) : Stmt(Line, EndLine);
public sealed record ExprS(int Line, int EndLine, Expr Value, bool Show) : Stmt(Line, EndLine);
/// <summary>Befehlssyntax: hold on, clear all, format long</summary>
public sealed record CommandS(int Line, int EndLine, string Name, List<string> Args) : Stmt(Line, EndLine);
public sealed record IfS(int Line, int EndLine, List<(Expr Cond, List<Stmt> Body)> Branches, List<Stmt>? Else) : Stmt(Line, EndLine);
public sealed record ForS(int Line, int EndLine, string Var, Expr Range, List<Stmt> Body) : Stmt(Line, EndLine);
public sealed record WhileS(int Line, int EndLine, Expr Cond, List<Stmt> Body) : Stmt(Line, EndLine);
public sealed record SwitchS(int Line, int EndLine, Expr Value, List<(Expr Match, List<Stmt> Body)> Cases, List<Stmt>? Otherwise) : Stmt(Line, EndLine);
public sealed record TryS(int Line, int EndLine, List<Stmt> Body, string? CatchVar, List<Stmt> Catch) : Stmt(Line, EndLine);
public sealed record JumpS(int Line, int EndLine, string Kind) : Stmt(Line, EndLine);
public sealed record CommentS(int Line, int EndLine, string Text) : Stmt(Line, EndLine);
public sealed record FunctionS(int Line, int EndLine, string Name, List<string> Params, List<string> Outputs, List<Stmt> Body) : Stmt(Line, EndLine);
/// <summary>Nicht zerlegbar oder nicht unterstützt (global, classdef …): Originaltext und Grund</summary>
public sealed record UnparsedS(int Line, int EndLine, string Reason) : Stmt(Line, EndLine);

public sealed class MParser
{
    private readonly List<Token> t;
    private int p;
    private readonly string[] lines;
    /// <summary>Kommentar am Zeilenende je Zeile</summary>
    public Dictionary<int, string> TrailingComments { get; } = new();

    public static readonly HashSet<string> CommandWords = ["hold", "grid", "close", "clc", "clear", "clearvars", "format", "axis", "warning", "more", "clf", "figure", "box", "pkg", "disp", "load", "save", "drawnow", "shg", "syms", "tic", "toc"];

    public MParser(string src)
    {
        lines = src.Replace("\r\n", "\n").Split('\n');
        t = MLexer.Lex(src);
    }

    public string LineText(int from, int to) => string.Join("\n", lines.Skip(from - 1).Take(Math.Max(1, to - from + 1)));

    private Token Cur => t[p];
    private Token Peek(int k = 1) => t[Math.Min(p + k, t.Count - 1)];
    private Token Next() => t[p++];
    private bool Accept(string op) { if (Cur.Is(op)) { p++; return true; } return false; }
    private Token Expect(string op) => Cur.Is(op) ? Next() : throw new MSyntaxError(Cur.Line, $"'{op}' erwartet, gefunden '{Cur.Text}'");

    public List<Stmt> ParseFile() => Block([]);

    /// <summary>Anweisungen bis zu einem der Endwörter (oder Dateiende)</summary>
    private List<Stmt> Block(string[] enders)
    {
        var list = new List<Stmt>();
        while (true)
        {
            if (Cur.Kind == Tk.Newline || Cur.Is(";") || Cur.Is(",")) { p++; continue; }
            if (Cur.Kind == Tk.Eof) return list;
            if (Cur.Kind == Tk.Kw && enders.Contains(Cur.Text)) return list;
            if (Cur.Kind == Tk.Comment) { var c = Next(); if (c.Space && list.Count > 0 && list[^1].EndLine == c.Line && list[^1] is not CommentS) TrailingComments[c.Line] = c.Text; else list.Add(new CommentS(c.Line, c.Line, c.Text)); continue; }
            int start = p, line = Cur.Line;
            try { list.Add(Statement()); }
            catch (MSyntaxError e)
            {
                // bis zum Zeilenende überspringen; ein angefangener Block (if/for …) reicht bis zu seinem end
                p = start;
                bool block = Cur.Kind == Tk.Kw && Cur.Text is "if" or "for" or "while" or "switch" or "try" or "parfor" or "function";
                int depth = 0, endLine = line;
                while (Cur.Kind != Tk.Eof)
                {
                    if (Cur.Kind == Tk.Kw && Cur.Text is "if" or "for" or "while" or "switch" or "try" or "parfor" or "function") depth++;
                    if (Cur.Kind == Tk.Kw && Cur.Text == "end" && block && !InIndex(start)) { depth--; if (depth <= 0) { endLine = Cur.Line; p++; break; } }
                    if (!block && (Cur.Kind == Tk.Newline || Cur.Is(";") && Cur.Line != line)) break;
                    if (Cur.Kind == Tk.Newline && block) { }
                    endLine = Cur.Line; p++;
                }
                list.Add(new UnparsedS(line, endLine, e.Message));
            }
        }
    }
    /// <summary>Grobe Prüfung beim Überspringen: end in Klammern ist ein Index, kein Blockende</summary>
    private bool InIndex(int from)
    {
        int d = 0;
        for (int k = from; k < p; k++) { if (t[k].Is("(") || t[k].Is("{")) d++; if (t[k].Is(")") || t[k].Is("}")) d--; }
        return d > 0;
    }

    /// <summary>Ende einer Anweisung: ; unterdrückt die Ausgabe</summary>
    private bool EndOfStatement()
    {
        if (Cur.Kind == Tk.Comment) { var c = Next(); TrailingComments[c.Line] = c.Text; }
        if (Cur.Is(";")) { p++; if (Cur.Kind == Tk.Comment) { var c = Next(); TrailingComments[c.Line] = c.Text; } return false; }
        if (Cur.Is(",") || Cur.Kind == Tk.Newline) { p++; return true; }
        if (Cur.Kind == Tk.Eof) return true;
        if (Cur.Kind == Tk.Kw && Cur.Text is "end" or "else" or "elseif" or "case" or "otherwise" or "catch") return true;
        throw new MSyntaxError(Cur.Line, $"Unerwartet: '{Cur.Text}'");
    }

    private int PrevLine => t[Math.Max(0, p - 1)].Line;

    private Stmt Statement()
    {
        var tok = Cur;
        if (tok.Kind == Tk.Kw)
            switch (tok.Text)
            {
                case "if": return If();
                case "for": case "parfor": return For();
                case "while": return While();
                case "switch": return Switch();
                case "try": return Try();
                case "function": return Function();
                case "break": case "continue": case "return": p++; EndOfStatement(); return new JumpS(tok.Line, tok.Line, tok.Text);
                case "global": case "persistent":
                    throw new MSyntaxError(tok.Line, $"{tok.Text}-Variablen gibt es in C#-Skripten nicht");
                case "classdef": throw new MSyntaxError(tok.Line, "Klassen (classdef) werden nicht übersetzt");
                default: throw new MSyntaxError(tok.Line, $"'{tok.Text}' an dieser Stelle unerwartet");
            }
        // Befehlssyntax: hold on, close all, clc
        if (tok.Kind == Tk.Id && CommandWords.Contains(tok.Text) && IsCommand())
        {
            p++;
            var args = new List<string>();
            while (Cur.Kind is Tk.Id or Tk.Num || Cur.Kind == Tk.Str) args.Add(Next().Text);
            EndOfStatement();
            return new CommandS(tok.Line, tok.Line, tok.Text, args);
        }
        // [a, b] = f(...)
        if (tok.Is("[") && MultiAssign())
        {
            p++;
            var targets = new List<Expr>();
            while (!Cur.Is("]"))
            {
                if (Cur.Is(",")) { p++; continue; }
                if (Cur.Is("~")) { p++; targets.Add(new IdE(tok.Line, "~")); continue; }
                targets.Add(Postfix(Primary()));
            }
            Expect("]"); Expect("=");
            var v = Expression();
            return new AssignS(tok.Line, PrevLine, targets, v, EndOfStatement());
        }
        var e = Expression();
        if (Cur.Is("="))
        {
            p++;
            if (e is not (IdE or CallE or FieldE or CellIndexE)) throw new MSyntaxError(tok.Line, "Zuweisung an einen Ausdruck");
            var v = Expression();
            return new AssignS(tok.Line, PrevLine, [e], v, EndOfStatement());
        }
        return new ExprS(tok.Line, PrevLine, e, EndOfStatement());
    }

    private bool IsCommand()
    {
        var n = Peek();
        if (n.Kind is Tk.Newline or Tk.Eof or Tk.Comment || n.Is(";") || n.Is(",")) return true;
        // "hold on" (Wort mit Leerraum davor, danach kein Operator mit Leerraum: "hold = 3" ist eine Zuweisung)
        return n.Space && (n.Kind == Tk.Id || n.Kind == Tk.Num) && !(Peek(2).Is("=") || Peek(2).Is("("));
    }

    private bool MultiAssign()
    {
        int d = 0;
        for (int k = p; k < t.Count && t[k].Kind != Tk.Newline; k++)
        {
            if (t[k].Is("[")) d++;
            if (t[k].Is("]")) { d--; if (d == 0) return t[k + 1].Is("=") && !t[k + 2].Is("="); }
        }
        return false;
    }

    private List<Stmt> Body(params string[] enders) => Block(enders);

    private Stmt If()
    {
        int line = Next().Line;
        var branches = new List<(Expr, List<Stmt>)>();
        var cond = Expression(); Accept(","); Accept(";");
        branches.Add((cond, Body("elseif", "else", "end")));
        List<Stmt>? els = null;
        while (true)
        {
            if (Accept("elseif")) { var c = Expression(); Accept(","); branches.Add((c, Body("elseif", "else", "end"))); continue; }
            if (Accept("else")) { els = Body("end"); }
            int end = Cur.Line; Expect("end"); EndOfStatement();
            return new IfS(line, end, branches, els);
        }
    }

    private Stmt For()
    {
        int line = Next().Line;
        bool paren = Accept("(");
        var v = Cur.Kind == Tk.Id ? Next().Text : throw new MSyntaxError(line, "Schleifenvariable erwartet");
        Expect("=");
        var range = Expression();
        if (paren) Expect(")");
        Accept(","); Accept(";");
        var body = Body("end");
        int end = Cur.Line; Expect("end"); EndOfStatement();
        return new ForS(line, end, v, range, body);
    }

    private Stmt While()
    {
        int line = Next().Line;
        var c = Expression(); Accept(","); Accept(";");
        var body = Body("end");
        int end = Cur.Line; Expect("end"); EndOfStatement();
        return new WhileS(line, end, c, body);
    }

    private Stmt Switch()
    {
        int line = Next().Line;
        var v = Expression(); Accept(","); Accept(";");
        var cases = new List<(Expr, List<Stmt>)>();
        List<Stmt>? other = null;
        while (Cur.Kind is Tk.Newline or Tk.Comment || Cur.Is(";") || Cur.Is(",")) p++;
        while (true)
        {
            if (Accept("case")) { var m = Expression(); Accept(","); cases.Add((m, Body("case", "otherwise", "end"))); continue; }
            if (Accept("otherwise")) { Accept(","); other = Body("case", "otherwise", "end"); continue; }
            int end = Cur.Line; Expect("end"); EndOfStatement();
            return new SwitchS(line, end, v, cases, other);
        }
    }

    private Stmt Try()
    {
        int line = Next().Line;
        Accept(",");
        var body = Body("catch", "end");
        string? var = null;
        var handler = new List<Stmt>();
        if (Accept("catch"))
        {
            if (Cur.Kind == Tk.Id && Peek().Kind is Tk.Newline or Tk.Comment || Cur.Kind == Tk.Id && (Peek().Is(";") || Peek().Is(","))) var = Next().Text;
            handler = Body("end");
        }
        int end = Cur.Line; Expect("end"); EndOfStatement();
        return new TryS(line, end, body, var, handler);
    }

    private Stmt Function()
    {
        int line = Next().Line;
        var outs = new List<string>();
        string name;
        if (Cur.Is("["))
        {
            p++;
            while (!Cur.Is("]")) { if (Cur.Is(",")) { p++; continue; } outs.Add(Next().Text); }
            p++; Expect("=");
            name = Next().Text;
        }
        else
        {
            name = Next().Text;
            if (Accept("=")) { outs.Add(name); name = Next().Text; }
        }
        var pars = new List<string>();
        if (Accept("("))
        {
            while (!Cur.Is(")")) { if (Cur.Is(",")) { p++; continue; } pars.Add(Cur.Is("~") ? (Next().Text == "~" ? "_" : "_") : Next().Text); }
            p++;
        }
        var body = Body("end", "function");
        int end = Cur.Line;
        if (Accept("end")) EndOfStatement(); else end = PrevLine;
        return new FunctionS(line, end, name, pars, outs, body);
    }

    // ---- Ausdrücke, nach MATLAB-Vorrang ----
    /// <summary>In [ ] und { }: Leerraum trennt Elemente</summary>
    private int matrixDepth;

    public Expr Expression() => OrOr();
    private Expr OrOr() { var l = AndAnd(); while (Cur.Is("||")) { var o = Next(); l = new BinE(o.Line, "||", l, AndAnd()); } return l; }
    private Expr AndAnd() { var l = Or(); while (Cur.Is("&&")) { var o = Next(); l = new BinE(o.Line, "&&", l, Or()); } return l; }
    private Expr Or() { var l = And(); while (Cur.Is("|") && !ElementBreak()) { var o = Next(); l = new BinE(o.Line, "|", l, And()); } return l; }
    private Expr And() { var l = Cmp(); while (Cur.Is("&") && !ElementBreak()) { var o = Next(); l = new BinE(o.Line, "&", l, Cmp()); } return l; }
    private Expr Cmp()
    {
        var l = Range();
        while ((Cur.Is("==") || Cur.Is("~=") || Cur.Is("!=") || Cur.Is("<") || Cur.Is("<=") || Cur.Is(">") || Cur.Is(">=")) && !ElementBreak())
        { var o = Next(); l = new BinE(o.Line, o.Text == "!=" ? "~=" : o.Text, l, Range()); }
        return l;
    }
    private Expr Range()
    {
        if (Cur.Is(":") && inIndex > 0 && (Peek().Is(")") || Peek().Is(",") || Peek().Is("}"))) { var c = Next(); return new ColonAllE(c.Line); }
        var a = Add();
        if (!Cur.Is(":") || ElementBreak()) return a;
        var line = Next().Line;
        var b = Add();
        if (Cur.Is(":") && !ElementBreak()) { p++; var c = Add(); return new RangeE(line, a, b, c); }
        return new RangeE(line, a, null, b);
    }
    private Expr Add()
    {
        var l = Mul();
        while ((Cur.Is("+") || Cur.Is("-")) && !ElementBreak()) { var o = Next(); l = new BinE(o.Line, o.Text, l, Mul()); }
        return l;
    }
    private Expr Mul()
    {
        var l = Unary();
        while ((Cur.Is("*") || Cur.Is("/") || Cur.Is(".*") || Cur.Is("./") || Cur.Is("\\") || Cur.Is(".\\")) && !ElementBreak())
        { var o = Next(); l = new BinE(o.Line, o.Text, l, Unary()); }
        return l;
    }
    private Expr Unary()
    {
        if (Cur.Is("-") || Cur.Is("+") || Cur.Is("~") || Cur.Is("!")) { var o = Next(); return new UnE(o.Line, o.Text == "!" ? "~" : o.Text, Unary()); }
        return Power();
    }
    private Expr Power()
    {
        var b = Postfix(Primary());
        while ((Cur.Is("^") || Cur.Is(".^")) && !ElementBreak())
        {
            var o = Next();
            // 2^-1: Vorzeichen direkt hinter ^
            Expr e = Cur.Is("-") || Cur.Is("+") ? new UnE(Cur.Line, Next().Text, Postfix(Primary())) : Postfix(Primary());
            b = new BinE(o.Line, o.Text, b, e);
        }
        return b;
    }

    /// <summary>In einer Matrix: "[1 -2]" sind zwei Elemente, "[1 - 2]" und "[1-2]" eins</summary>
    private bool ElementBreak()
    {
        if (matrixDepth == 0 || inIndex > 0) return false;
        if (!Cur.Space) return false;
        if (Cur.Is("+") || Cur.Is("-")) return !Peek().Space;
        return false;
    }

    private int inIndex;

    private Expr Postfix(Expr e)
    {
        while (true)
        {
            if (Cur.Space && matrixDepth > 0 && inIndex == 0 && (Cur.Is("(") || Cur.Is("{") || Cur.Is("'"))) return e;
            if (Cur.Is("(")) { var l = Next().Line; e = new CallE(l, e, Args(")")); continue; }
            if (Cur.Is("{")) { var l = Next().Line; e = new CellIndexE(l, e, Args("}")); continue; }
            if (Cur.Is(".") && Peek().Kind == Tk.Id) { p++; var f = Next(); e = new FieldE(f.Line, e, f.Text); continue; }
            if (Cur.Is(".") && Peek().Is("(")) throw new MSyntaxError(Cur.Line, "Dynamische Feldnamen s.(name) werden nicht übersetzt");
            if ((Cur.Is("'") || Cur.Is(".'")) && !Cur.Space) { var o = Next(); e = new PostE(o.Line, o.Text, e); continue; }
            return e;
        }
    }

    private List<Expr> Args(string close)
    {
        var args = new List<Expr>();
        int saved = matrixDepth; matrixDepth = 0; inIndex++;
        try
        {
            while (!Cur.Is(close))
            {
                if (Cur.Kind == Tk.Newline) { p++; continue; }
                args.Add(Cur.Is(":") && (Peek().Is(close) || Peek().Is(",")) ? new ColonAllE(Next().Line) : Expression());
                if (!Accept(",") && !Cur.Is(close)) throw new MSyntaxError(Cur.Line, $"',' oder '{close}' erwartet, gefunden '{Cur.Text}'");
            }
            p++;
        }
        finally { matrixDepth = saved; inIndex--; }
        return args;
    }

    private Expr Primary()
    {
        var tok = Cur;
        switch (tok.Kind)
        {
            case Tk.Num: p++; return new NumE(tok.Line, tok.Text);
            case Tk.Str: p++; return new StrE(tok.Line, tok.Text, tok.DoubleQuoted);
            case Tk.Id: p++; return new IdE(tok.Line, tok.Text);
            case Tk.Kw when tok.Text == "end" && inIndex > 0: p++; return new EndE(tok.Line);
        }
        if (tok.Is("(")) { p++; int saved = matrixDepth; matrixDepth = 0; inIndex++; var e = Expression(); inIndex--; matrixDepth = saved; Expect(")"); return e; }
        if (tok.Is("[") || tok.Is("{")) return Matrix();
        if (tok.Is("@"))
        {
            p++;
            if (Cur.Kind == Tk.Id) return new FuncRefE(tok.Line, Next().Text);
            Expect("(");
            var pars = new List<string>();
            while (!Cur.Is(")")) { if (Cur.Is(",")) { p++; continue; } pars.Add(Next().Text); }
            p++;
            int saved = matrixDepth; matrixDepth = 0;
            var body = Expression();
            matrixDepth = saved;
            return new LambdaE(tok.Line, pars, body);
        }
        throw new MSyntaxError(tok.Line, tok.Kind == Tk.Newline || tok.Kind == Tk.Eof ? "Ausdruck unvollständig" : $"Unerwartet: '{tok.Text}'");
    }

    private Expr Matrix()
    {
        var open = Next();
        bool cell = open.Text == "{";
        string close = cell ? "}" : "]";
        var rows = new List<List<Expr>> { new() };
        matrixDepth++; int savedIndex = inIndex; inIndex = 0;
        try
        {
            while (!Cur.Is(close))
            {
                if (Cur.Is(";") || Cur.Kind == Tk.Newline) { p++; if (rows[^1].Count > 0) rows.Add([]); continue; }
                if (Cur.Is(",")) { p++; continue; }
                if (Cur.Kind == Tk.Comment) { p++; continue; }
                if (Cur.Kind == Tk.Eof) throw new MSyntaxError(open.Line, $"'{close}' fehlt");
                rows[^1].Add(Expression());
            }
            p++;
        }
        finally { matrixDepth--; inIndex = savedIndex; }
        if (rows[^1].Count == 0 && rows.Count > 1) rows.RemoveAt(rows.Count - 1);
        return new MatrixE(open.Line, rows, cell);
    }
}
