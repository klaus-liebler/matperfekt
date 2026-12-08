// .m-Import: übersetzt MATLAB-Lehrskripte in ein C#-Skript auf Basis der Skript-API. Einmalige Übersetzung, kein Interpreter.
// Typen werden beim Übersetzen abgeleitet (Zahl, Vektor double[], Matrix, Übertragungsfunktion, Text …).
// Unsichere Stellen bekommen "#warning MATLAB-Import, Zeile n: …" (der C#-Compiler zeigt sie als Warnung),
// nicht übersetzbare "#error MATLAB-Import, Zeile n: …" mit dem Originaltext als Kommentar: Das Skript kompiliert dann
// absichtlich nicht, bis die Stelle von Hand übersetzt ist. Nichts wird stillschweigend weggelassen.
using System.Globalization;
using System.Text;

namespace MatPerfekt.Compiler.MImport;

/// <summary>Meldung zu einer Zeile des .m-Textes: "warning" (unsicher) oder "error" (nicht übersetzt)</summary>
public sealed record MNote(int Line, string Severity, string Message);
public sealed record MImportResult(string Code, MNote[] Notes);

/// <summary>Typen, die der Übersetzer unterscheidet</summary>
public enum MT { Num, Bool, Vec, Mat, Tf, Ss, Str, StrArr, Resp, Freq, Margin, StepInfo, Pid, Cplx, Func, Lqr, Void, Unknown }

/// <summary>Übersetzter Ausdruck: Code, Typ; IntLit: nur ganze Zahlen ohne Variablen (Vorsicht bei /)</summary>
internal sealed record R(string C, MT T, bool IntLit = false, int Arity = 1);

internal sealed class NotTranslatable(string reason) : Exception(reason);

public sealed partial class MTranslator
{
    public static MImportResult Translate(string source, string fileName = "skript.m")
    {
        var tr = new MTranslator(source, fileName);
        // AppendLine schreibt unter Windows CR LF: einheitlich LF
        return new MImportResult(tr.Run().Replace("\r\n", "\n"), [.. tr.notes.OrderBy(n => n.Line)]);
    }

    private readonly string fileName;
    private readonly MParser parser;
    private readonly List<MNote> notes = [];
    private List<string> pendingWarnings = [];
    private readonly Dictionary<string, Signature> functions = new();
    /// <summary>Variablen, deren Zuweisung nicht übersetzt wurde (Name → Zeile): Folgezeilen nennen die Ursache</summary>
    private readonly Dictionary<string, int> failed = new();
    private Scope scope = new(null);
    private int temp;

    private sealed record Signature(string Name, List<(string Name, MT T)> Params, List<(string Name, MT T)> Outputs);
    private sealed class Scope(Scope? outer)
    {
        public readonly Dictionary<string, MT> Vars = new();
        public readonly Dictionary<string, int> Arity = new();
        public Scope? Outer = outer;
        /// <summary>Deklarationen, die vor die aktuelle Anweisung der obersten Ebene gezogen werden</summary>
        public List<string> Hoisted = [];
        public MT? Get(string n) => Vars.TryGetValue(n, out var t) ? t : Outer?.Get(n);
    }

    private MTranslator(string source, string fileName)
    {
        this.fileName = fileName;
        parser = new MParser(source);
    }

    // ---- Ausgabe ----
    private string Run()
    {
        List<Stmt> stmts;
        var head = new StringBuilder();
        head.AppendLine($"// Aus MATLAB übersetzt: {fileName} ({DateTime.Now:d.M.yyyy})");
        head.AppendLine("// #warning: unsichere Stelle, bitte prüfen. #error: nicht übersetzt, Original steht als Kommentar darunter.");
        try { stmts = parser.ParseFile(); }
        catch (MSyntaxError e)
        {
            notes.Add(new MNote(e.Line, "error", e.Message));
            return head + $"#error MATLAB-Import, Zeile {e.Line}: {e.Message}\n" + string.Join("\n", parser.LineText(1, int.MaxValue).Split('\n').Select(l => "// " + l)) + "\n";
        }
        var funcs = stmts.OfType<FunctionS>().ToList();
        var script = stmts.Where(s => s is not FunctionS).ToList();
        // Signaturen zuerst: Parametertypen aus der Verwendung im Rumpf, Ausgabetypen aus einem Probelauf
        foreach (var f in funcs) functions[f.Name] = new Signature(f.Name, f.Params.Select(p => (p, GuessParam(f, p))).ToList(), f.Outputs.Select(o => (o, MT.Num)).ToList());
        for (int pass = 0; pass < 2; pass++)
            foreach (var f in funcs)
            {
                var saved = notes.Count;
                var sig = functions[f.Name];
                var probe = FunctionBody(f, sig, out var outTypes);
                notes.RemoveRange(saved, notes.Count - saved);
                functions[f.Name] = sig with { Outputs = sig.Outputs.Select((o, i) => (o.Name, outTypes[i])).ToList() };
            }
        var sb = new StringBuilder(head.ToString());
        if (script.All(s => s is CommentS) && funcs.Count > 0)
        {
            Emit(sb, script, 0);
            sb.AppendLine($"// Funktionsdatei: {funcs[0].Name} aufrufen, z. B. {funcs[0].Name}({string.Join(", ", funcs[0].Params)})");
        }
        else Emit(sb, script, 0);
        foreach (var f in funcs)
        {
            sb.AppendLine();
            sb.Append(FunctionText(f));
        }
        return sb.ToString();
    }

    private static string Ind(int depth) => new(' ', 4 * depth);

    /// <summary>Anweisungen einer Ebene; auf der obersten Ebene (depth 0) stehen hochgezogene Deklarationen vor der Anweisung</summary>
    /// <summary>Tiefe der Blöcke (if, for …) innerhalb der aktuellen Ebene; dort erste Zuweisungen hochziehen</summary>
    private int nested;

    private void Emit(StringBuilder sb, List<Stmt> list, int depth, bool top = true)
    {
        if (!top) nested++;
        try { EmitCore(sb, list, depth, top); }
        finally { if (!top) nested--; }
    }

    private void EmitCore(StringBuilder sb, List<Stmt> list, int depth, bool top)
    {
        foreach (var s in list)
        {
            var body = new StringBuilder();
            var savedHoist = scope.Hoisted;
            if (top) scope.Hoisted = [];
            Statement(body, s, depth);
            if (top) { foreach (var h in scope.Hoisted) sb.Append(Ind(depth)).AppendLine(h); scope.Hoisted = savedHoist; }
            sb.Append(body);
        }
    }

    private void Warn(string message) => pendingWarnings.Add(message);

    /// <summary>Eine Anweisung; Fehler werden zu #error mit dem Originaltext</summary>
    private void Statement(StringBuilder sb, Stmt s, int depth)
    {
        var ind = Ind(depth);
        if (s is CommentS c) { foreach (var l in c.Text.Split('\n')) sb.Append(ind).AppendLine(("//" + l).TrimEnd()); return; }
        if (s is UnparsedS u) { Error(sb, s, u.Reason, depth); return; }
        pendingWarnings = [];
        var body = new StringBuilder();
        var snapshot = new Dictionary<string, MT>(scope.Vars);
        var hoistCount = scope.Hoisted.Count;
        try { StatementCore(body, s, depth); }
        catch (NotTranslatable e)
        {
            // halb deklarierte Variablen zurücknehmen
            foreach (var k in scope.Vars.Keys.Except(snapshot.Keys).ToList()) scope.Vars.Remove(k);
            scope.Hoisted.RemoveRange(hoistCount, scope.Hoisted.Count - hoistCount);
            Error(sb, s, e.Message, depth);
            if (s is AssignS fa) foreach (var t in fa.Targets) if (t is IdE { Name: var fn } && scope.Get(fn) == null) failed[fn] = s.Line;
            return;
        }
        foreach (var w in pendingWarnings.Distinct())
        {
            notes.Add(new MNote(s.Line, "warning", w));
            sb.Append($"#warning MATLAB-Import, Zeile {s.Line}: {w}\n");
        }
        sb.Append(body);
    }

    private void Error(StringBuilder sb, Stmt s, string reason, int depth)
    {
        notes.Add(new MNote(s.Line, "error", reason));
        sb.Append($"#error MATLAB-Import, Zeile {s.Line}: nicht übersetzt: {reason}\n");
        foreach (var l in parser.LineText(s.Line, s.EndLine).Split('\n')) sb.Append(Ind(depth)).AppendLine("// MATLAB: " + l.TrimEnd());
    }

    private string Trail(Stmt s) => parser.TrailingComments.TryGetValue(s.EndLine, out var c) ? " //" + c.TrimEnd() : "";

    private void StatementCore(StringBuilder sb, Stmt s, int depth)
    {
        var ind = Ind(depth);
        switch (s)
        {
            case AssignS a when a.Targets.Count == 1:
                foreach (var l in Assign(a.Targets[0], Ex(a.Value), depth, a.Show)) sb.Append(ind).AppendLine(l);
                if (sb.Length > 0 && Trail(s) is { Length: > 0 } tc) { sb.Length -= Environment.NewLine.Length; sb.AppendLine(tc); }
                break;
            case AssignS a:
                foreach (var l in MultiAssign(a, depth)) sb.Append(ind).AppendLine(l);
                break;
            case ExprS e:
                sb.Append(ind).AppendLine(ExprStatement(e) + Trail(s));
                break;
            case CommandS c:
                sb.Append(ind).AppendLine(Command(c.Name, c.Args) + Trail(s));
                break;
            case IfS i:
                for (int k = 0; k < i.Branches.Count; k++)
                {
                    sb.Append(ind).AppendLine($"{(k == 0 ? "if" : "else if")} ({Cond(i.Branches[k].Cond)})");
                    Block(sb, i.Branches[k].Body, depth);
                }
                if (i.Else != null) { sb.Append(ind).AppendLine("else"); Block(sb, i.Else, depth); }
                break;
            case ForS f: For(sb, f, depth); break;
            case WhileS w:
                sb.Append(ind).AppendLine($"while ({Cond(w.Cond)})");
                Block(sb, w.Body, depth);
                break;
            case SwitchS sw: Switch(sb, sw, depth); break;
            case TryS t:
                sb.Append(ind).AppendLine("try");
                Block(sb, t.Body, depth);
                var v = t.CatchVar ?? "err";
                sb.Append(ind).AppendLine($"catch (Exception {Id(v)})");
                var savedT = scope.Get(v);
                scope.Vars[v] = MT.Unknown;
                Block(sb, t.Catch, depth);
                if (savedT == null) scope.Vars.Remove(v); else scope.Vars[v] = savedT.Value;
                break;
            case JumpS j:
                sb.Append(ind).AppendLine(j.Kind == "return" ? ReturnText() : j.Kind + ";");
                break;
            default: throw new NotTranslatable($"Anweisung {s.GetType().Name}");
        }
    }

    private void Block(StringBuilder sb, List<Stmt> body, int depth)
    {
        sb.Append(Ind(depth)).AppendLine("{");
        Emit(sb, body, depth + 1, top: false);
        sb.Append(Ind(depth)).AppendLine("}");
    }

    // ---- Variablen ----
    private static readonly HashSet<string> CsKeywords = ["abstract", "as", "base", "bool", "byte", "char", "checked", "class", "const", "decimal", "default", "delegate",
        "double", "event", "explicit", "extern", "false", "finally", "fixed", "float", "goto", "implicit", "in", "int", "interface", "internal", "is", "lock", "long",
        "namespace", "new", "null", "object", "operator", "out", "override", "params", "private", "protected", "public", "readonly", "ref", "sbyte", "sealed",
        "short", "sizeof", "stackalloc", "static", "string", "struct", "this", "throw", "true", "typeof", "uint", "ulong", "unchecked", "unsafe", "ushort",
        "using", "virtual", "void", "volatile", "var", "record", "value", "yield", "await", "async", "dynamic"];
    private static string Id(string n) => CsKeywords.Contains(n) ? "@" + n : n;

    private static string Cs(MT t, int arity = 1) => t switch
    {
        MT.Num => "double", MT.Bool => "bool", MT.Vec => "double[]", MT.Mat => "Matrix", MT.Tf => "Tf", MT.Ss => "Ss", MT.Str => "string",
        MT.StrArr => "string[]", MT.Resp => "Response", MT.Freq => "FreqResponse", MT.Margin => "MarginResult", MT.StepInfo => "StepInfoResult",
        MT.Pid => "PidTuneResult", MT.Cplx => "Complex[]", MT.Func => $"Func<{string.Join(", ", Enumerable.Repeat("double", arity + 1))}>",
        _ => "var",
    };
    private static string Default(MT t) => t switch { MT.Num => "0", MT.Bool => "false", _ => "null" };

    /// <summary>Zuweisung an x, x(i) oder A(i, j)</summary>
    private List<string> Assign(Expr target, R v, int depth, bool show)
    {
        var lines = new List<string>();
        switch (target)
        {
            case IdE { Name: var n }:
                if (v.T == MT.Void) throw new NotTranslatable("Die Funktion liefert keinen Wert");
                var known = scope.Get(n);
                if (known == null)
                {
                    if (v.T == MT.Unknown && nested > 0) throw new NotTranslatable($"Typ von {n} unbekannt (erste Zuweisung in einem Block)");
                    if (v.T == MT.Unknown) Warn($"Typ von {n} nicht sicher abgeleitet (var)");
                    scope.Vars[n] = v.T;
                    if (v.T == MT.Func) scope.Arity[n] = v.Arity;
                    if (nested > 0) { scope.Hoisted.Add($"{Cs(v.T, v.Arity)} {Id(n)} = {Default(v.T)};"); lines.Add($"{Id(n)} = {v.C};"); }
                    else lines.Add($"{Cs(v.T, v.Arity)} {Id(n)} = {v.C};");
                }
                else lines.Add($"{Id(n)} = {Convert(v, known.Value, n)};");
                if (show) lines.Add($"Workspace.Echo(\"{n}\", {Id(n)});");
                return lines;
            case CallE { Target: IdE { Name: var n }, Args: var args }:
                {
                    var t = scope.Get(n);
                    if (t == null)
                    {
                        // y(k) = … ohne Vorbelegung: Feld, das wächst
                        if (args.Count != 1) throw new NotTranslatable($"{n} ist vorher nicht angelegt (zweidimensional)");
                        t = MT.Vec; scope.Vars[n] = MT.Vec;
                        (nested > 0 ? scope.Hoisted : lines).Add($"double[] {Id(n)} = null;");
                        Warn($"{n} wird ohne Vorbelegung gefüllt (wächst wie in MATLAB, langsamer als zeros vorab)");
                    }
                    var val = Convert(v, MT.Num, n + "(…)");
                    if (t == MT.Vec && args.Count == 1)
                    {
                        if (args[0] is RangeE or ColonAllE || IsVec(args[0], n)) throw new NotTranslatable("Zuweisung an mehrere Elemente (Bereich oder Indexvektor)");
                        lines.Add($"SetAt(ref {Id(n)}, {Index(args[0], $"{Id(n)}?.Length ?? 0")}, {val});");
                    }
                    else if (t == MT.Mat && args.Count == 2)
                    {
                        if (args.Any(a => a is RangeE or ColonAllE)) throw new NotTranslatable("Zuweisung an Zeilen, Spalten oder Bereiche einer Matrix");
                        lines.Add($"{Id(n)}[{Index(args[0], $"{Id(n)}.Rows")}, {Index(args[1], $"{Id(n)}.Cols")}] = {val};");
                    }
                    else if (t == MT.Mat && args.Count == 1)
                    {
                        Warn("Lineare Indizierung: MATLAB zählt spaltenweise, Matrix zeilenweise (bei Vektoren gleich)");
                        lines.Add($"{Id(n)}[{Index(args[0], $"{Id(n)}.Length")}] = {val};");
                    }
                    else throw new NotTranslatable($"Indizierte Zuweisung an {n} ({Cs(t.Value)})");
                    if (show) lines.Add($"Workspace.Echo(\"{n}\", {Id(n)});");
                    return lines;
                }
            case FieldE: throw new NotTranslatable("Strukturen (s.feld = …) werden nicht übersetzt");
            case CellIndexE: throw new NotTranslatable("Zellenfelder (c{i} = …) werden nicht übersetzt");
            default: throw new NotTranslatable("Ziel der Zuweisung");
        }
    }

    private bool IsVec(Expr e, string self) { try { return Ex(e).T == MT.Vec; } catch (NotTranslatable) { return false; } }

    /// <summary>Wert passend zum festen Typ einer Variablen machen</summary>
    private string Convert(R v, MT to, string what)
    {
        if (v.T == to) return v.C;
        switch (to, v.T)
        {
            case (MT.Num, MT.Bool): return $"({v.C} ? 1.0 : 0.0)";
            case (MT.Num, MT.Unknown): Warn($"Typ von {what} unbekannt, als double angenommen"); return $"(double)({v.C})";
            case (MT.Vec, MT.Mat): case (MT.Mat, MT.Vec): case (MT.Tf, MT.Ss): case (MT.Tf, MT.Pid): case (MT.Tf, MT.Num): return v.C;
            case (MT.Vec, MT.Num): Warn($"{what}: Zahl wird zum Vektor mit einem Element"); return $"new double[] {{ {v.C} }}";
            case (MT.Mat, MT.Num): return v.C;
            case (_, MT.Unknown): Warn($"Typ von {what} nicht sicher"); return v.C;
        }
        throw new NotTranslatable($"{what} wechselt den Typ ({Cs(to)} → {Cs(v.T)}); in C# hat jede Variable einen festen Typ");
    }

    /// <summary>0-basierter int-Index aus einem MATLAB-Index; end ist len</summary>
    private string Index(Expr e, string len)
    {
        if (e is NumE n && IsInt(n.Text)) return (MLexer.Number(n.Text) - 1).ToString(CultureInfo.InvariantCulture);
        var savedEnd = endValue; endValue = len;
        try
        {
            var r = Ex(e);
            if (r.T == MT.Bool) throw new NotTranslatable("Logische Indizierung wird nicht übersetzt");
            if (r.T != MT.Num) throw new NotTranslatable($"Index vom Typ {Cs(r.T)}");
            if (e is BinE { Op: "+", R: NumE { Text: "1" } } b) return $"(int)({Ex(b.L).C})";
            return $"(int)({r.C}) - 1";
        }
        finally { endValue = savedEnd; }
    }
    private string? endValue;

    private static bool IsInt(string s) => !s.Contains('.') && !s.Contains('e') && !s.Contains('E') && !s.EndsWith('i') && !s.EndsWith('j');

    private string ExprStatement(ExprS e)
    {
        if (e.Value is IdE { Name: var name } && scope.Get(name) != null) return $"Workspace.Echo(\"{name}\", {Id(name)});";
        var r = Ex(e.Value, statement: true);
        if (r.T == MT.Void) return r.C.StartsWith("//") || r.C.EndsWith(";") ? r.C : r.C + ";";
        if (e.Show && !plotCall) return $"Workspace.Echo(\"ans\", {r.C});";
        if (e.Value is CallE or IdE) return (r.C.StartsWith("Echo(") ? r.C : r.C) + ";";
        return $"_ = {r.C};";
    }
    /// <summary>Der letzte Aufruf zeichnet nur (step(G) ohne Rückgabe): keine Ausgabe ans = …</summary>
    private bool plotCall;

    private string Cond(Expr e)
    {
        var r = Ex(e);
        return r.T switch
        {
            MT.Bool => r.C,
            MT.Num => $"{r.C} != 0",
            MT.Str => throw new NotTranslatable("Text als Bedingung"),
            MT.Vec or MT.Mat => throw new NotTranslatable("Vektor als Bedingung (in MATLAB: alle Elemente ungleich 0); all()/any() von Hand"),
            _ => r.C,
        };
    }

    private void For(StringBuilder sb, ForS f, int depth)
    {
        var ind = Ind(depth);
        var v = Id(f.Var);
        var known = scope.Get(f.Var);
        string decl = "";
        if (known == null)
        {
            scope.Vars[f.Var] = MT.Num;
            // vor der Schleife anlegen: in MATLAB gilt die Schleifenvariable auch danach
            if (nested > 0) scope.Hoisted.Add($"double {v} = 0;"); else sb.Append(ind).AppendLine($"double {v} = 0;");
        }
        else if (known != MT.Num) throw new NotTranslatable($"Schleifenvariable {f.Var} hat vorher einen anderen Typ");
        if (f.Range is RangeE rg)
        {
            var a = Num(Ex(rg.From)); var b = Num(Ex(rg.To));
            if (rg.Step == null) { sb.Append(ind).AppendLine($"for ({decl}{v} = {a}; {v} <= {b}; {v}++)"); }
            else
            {
                var h = Num(Ex(rg.Step));
                bool neg = rg.Step is UnE { Op: "-" } || h.StartsWith('-');
                bool pos = rg.Step is NumE;
                if (!neg && !pos) Warn($"Schrittweite {h} als positiv angenommen");
                // wie MATLAB: Anzahl der Schritte vorab, dann a + k·h (keine Rundungsfehler durch Aufaddieren)
                var k = $"_k{++temp}";
                sb.Append(ind).AppendLine($"for (int {k} = 0, _n{temp} = (int)Math.Floor(({b} - ({a})) / ({h}) + 1e-10); {k} <= _n{temp}; {k}++)");
                sb.Append(ind).AppendLine("{");
                sb.Append(Ind(depth + 1)).AppendLine($"{decl}{v} = {a} + {k} * ({h});");
                Emit(sb, f.Body, depth + 1, top: false);
                sb.Append(ind).AppendLine("}");
                return;
            }
        }
        else
        {
            var r = Ex(f.Range);
            if (r.T is not (MT.Vec)) throw new NotTranslatable(r.T == MT.Mat ? "for über die Spalten einer Matrix" : $"for über {Cs(r.T)}");
            var item = $"_v{++temp}";
            sb.Append(ind).AppendLine($"foreach (var {item} in {r.C})");
            sb.Append(ind).AppendLine("{");
            sb.Append(Ind(depth + 1)).AppendLine($"{decl}{v} = {item};");
            Emit(sb, f.Body, depth + 1, top: false);
            sb.Append(ind).AppendLine("}");
            return;
        }
        Block(sb, f.Body, depth);
    }

    private void Switch(StringBuilder sb, SwitchS s, int depth)
    {
        var ind = Ind(depth);
        var x = Ex(s.Value);
        if (x.T is not (MT.Num or MT.Str or MT.Bool)) throw new NotTranslatable($"switch über {Cs(x.T)}");
        string Match(Expr m)
        {
            if (m is MatrixE { Cell: true } cell) return string.Join(" || ", cell.Rows.SelectMany(r => r).Select(Match));
            var r = Ex(m);
            if (x.T == MT.Str && r.T != MT.Str || x.T != MT.Str && r.T == MT.Str) throw new NotTranslatable("case vergleicht Text mit Zahl");
            return $"{x.C} == {r.C}";
        }
        for (int k = 0; k < s.Cases.Count; k++)
        {
            sb.Append(ind).AppendLine($"{(k == 0 ? "if" : "else if")} ({Match(s.Cases[k].Match)})");
            Block(sb, s.Cases[k].Body, depth);
        }
        if (s.Otherwise != null)
        {
            if (s.Cases.Count == 0) { Emit(sb, s.Otherwise, depth, top: false); return; }
            sb.Append(ind).AppendLine("else");
            Block(sb, s.Otherwise, depth);
        }
    }

    // ---- Funktionen ----
    private Signature? currentFunction;

    private MT GuessParam(FunctionS f, string p)
    {
        // als Vektor benutzt: p(i), length(p), numel(p), p(end)
        bool vec = false;
        void Walk(object? o)
        {
            switch (o)
            {
                case CallE { Target: IdE { Name: var n }, Args: var a } c:
                    if (n == p && a.Count == 1) vec = true;
                    if (n is "length" or "numel" or "sum" or "mean" or "max" or "min" && a.Count == 1 && a[0] is IdE { Name: var q } && q == p) vec = true;
                    Walk(c.Target); a.ForEach(Walk); break;
                case Expr e: foreach (var x in Children(e)) Walk(x); break;
                case Stmt s: foreach (var x in Children(s)) Walk(x); break;
            }
        }
        f.Body.ForEach(Walk);
        return vec ? MT.Vec : MT.Num;
    }

    private static IEnumerable<object> Children(object o) => o switch
    {
        BinE b => [b.L, b.R], UnE u => [u.X], PostE p => [p.X], RangeE r => r.Step == null ? [r.From, r.To] : [r.From, r.Step, r.To],
        CallE c => [c.Target, .. c.Args], CellIndexE c => [c.Target, .. c.Args], FieldE f => [f.Target],
        MatrixE m => m.Rows.SelectMany(x => x).Cast<object>(), LambdaE l => [l.Body],
        AssignS a => [.. a.Targets, a.Value], ExprS e => [e.Value], IfS i => i.Branches.SelectMany(b => new object[] { b.Cond }.Concat(b.Body)).Concat(i.Else ?? []),
        ForS f => [f.Range, .. f.Body], WhileS w => [w.Cond, .. w.Body], SwitchS s => new object[] { s.Value }.Concat(s.Cases.SelectMany(c => new object[] { c.Match }.Concat(c.Body))).Concat(s.Otherwise ?? []),
        TryS t => [.. t.Body, .. t.Catch],
        _ => [],
    };

    private string FunctionBody(FunctionS f, Signature sig, out List<MT> outTypes)
    {
        var savedScope = scope; var savedFn = currentFunction;
        scope = new Scope(null);
        currentFunction = sig;
        try
        {
            foreach (var (n, t) in sig.Params) scope.Vars[n] = t;
            var sb = new StringBuilder();
            // Ausgaben vorab anlegen (return kann früh kommen)
            foreach (var (n, t) in sig.Outputs) if (!sig.Params.Any(p => p.Name == n)) { scope.Vars[n] = t; sb.Append(Ind(1)).AppendLine($"{Cs(t)} {Id(n)} = {Default(t)};"); }
            Emit(sb, f.Body, 1);
            if (sig.Outputs.Count > 0 && f.Body.LastOrDefault() is not JumpS { Kind: "return" }) sb.Append(Ind(1)).AppendLine(ReturnText());
            outTypes = sig.Outputs.Select(o => scope.Vars.TryGetValue(o.Name, out var t) ? t : MT.Num).ToList();
            return sb.ToString();
        }
        finally { scope = savedScope; currentFunction = savedFn; }
    }

    private string ReturnText()
    {
        if (currentFunction == null) throw new NotTranslatable("return im Skript (beendet in MATLAB das Skript)");
        var o = currentFunction.Outputs;
        return o.Count == 0 ? "return;" : o.Count == 1 ? $"return {Id(o[0].Name)};" : $"return ({string.Join(", ", o.Select(x => Id(x.Name)))});";
    }

    private static string ReturnType(Signature s) => s.Outputs.Count == 0 ? "void" : s.Outputs.Count == 1 ? Cs(s.Outputs[0].T) : $"({string.Join(", ", s.Outputs.Select(o => Cs(o.T)))})";

    private string FunctionText(FunctionS f)
    {
        var sig = functions[f.Name];
        var sb = new StringBuilder();
        var guessed = sig.Params.Where(p => p.Name != "_").ToList();
        if (guessed.Count > 0)
        {
            var w = $"Parametertypen von {f.Name} geschätzt: {string.Join(", ", guessed.Select(p => $"{p.Name} {Cs(p.T)}"))}";
            notes.Add(new MNote(f.Line, "warning", w));
            sb.Append($"#warning MATLAB-Import, Zeile {f.Line}: {w}\n");
        }
        if (parser.TrailingComments.TryGetValue(f.Line, out var c)) sb.AppendLine("//" + c);
        var body = FunctionBody(f, sig, out _);
        sb.AppendLine($"static {ReturnType(sig)} {Id(f.Name)}({string.Join(", ", sig.Params.Select((p, i) => $"{Cs(p.T)} {(p.Name == "_" ? "_" + i : Id(p.Name))}"))})");
        sb.AppendLine("{");
        sb.Append(body);
        sb.AppendLine("}");
        return sb.ToString();
    }

    // ---- Mehrfachzuweisung [a, b] = f(…) ----
    private List<string> MultiAssign(AssignS a, int depth)
    {
        if (a.Value is not CallE { Target: IdE { Name: var name }, Args: var args }) throw new NotTranslatable("Mehrfachzuweisung ohne Funktionsaufruf");
        var outs = MultiCall(name, args, a.Targets.Count, out var pre);
        var lines = new List<string>();
        if (pre != null)
        {
            // Hilfsvariable; in Blöcken vorab deklarieren
            lines.Add(pre);
        }
        for (int i = 0; i < a.Targets.Count; i++)
        {
            if (a.Targets[i] is IdE { Name: "~" }) continue;
            lines.AddRange(Assign(a.Targets[i], outs[i], depth, a.Show));
        }
        return lines;
    }

    private List<R> MultiCall(string name, List<Expr> args, int n, out string? pre)
    {
        var x = args.Select(a => Ex(a)).ToList();
        var tmp = $"_r{++temp}";
        pre = null;
        if (functions.TryGetValue(name, out var sig))
        {
            if (sig.Outputs.Count < n) throw new NotTranslatable($"{name} hat nur {sig.Outputs.Count} Ausgaben");
            pre = $"var {tmp} = {LocalCall(sig, x)};";
            return sig.Outputs.Take(n).Select((o, i) => new R(sig.Outputs.Count == 1 ? tmp : $"{tmp}.Item{i + 1}", o.T)).ToList();
        }
        switch (name)
        {
            case "step" or "impulse" when n <= 2:
                pre = $"var {tmp} = {(name == "step" ? "StepResponse" : "ImpulseResponse")}({Lti(x[0])}{(x.Count > 1 ? ", " + TimeArg(x[1]) : "")});";
                return [new($"{tmp}.Y", MT.Vec), new($"{tmp}.T", MT.Vec)];
            case "bode" when n <= 3:
                pre = $"var {tmp} = BodeResponse({Lti(x[0])}{(x.Count > 1 ? ", " + Vec(x[1]) : "")});";
                Warn("bode mit Rückgabe: Betrag absolut, Phase in Grad, als Vektoren");
                return [new($"{tmp}.Mag", MT.Vec), new($"{tmp}.PhaseDeg", MT.Vec), new($"{tmp}.W", MT.Vec)];
            case "margin" when n <= 4:
                pre = $"var {tmp} = Margin({Lti(x[0])});";
                return [new($"{tmp}.Gm", MT.Num), new($"{tmp}.Pm", MT.Num), new($"{tmp}.Wcg", MT.Num), new($"{tmp}.Wcp", MT.Num)];
            case "size" when n == 2:
                if (x[0].T == MT.Mat) return [new($"{x[0].C}.Rows", MT.Num), new($"{x[0].C}.Cols", MT.Num)];
                if (x[0].T == MT.Vec) { Warn("size eines Vektors: als Zeilenvektor angenommen"); return [new("1", MT.Num, true), new($"{x[0].C}.Length", MT.Num)]; }
                break;
            case "max" or "min" when n == 2 && x.Count == 1 && x[0].T == MT.Vec:
                pre = $"var {tmp} = {x[0].C};";
                return [new($"{(name == "max" ? "Max" : "Min")}({tmp})", MT.Num), new($"(Array.IndexOf({tmp}, {(name == "max" ? "Max" : "Min")}({tmp})) + 1)", MT.Num)];
            case "lqr" or "dlqr" when n <= 3:
                pre = $"var {tmp} = Lqr({string.Join(", ", x.Select(a => a.T is MT.Tf or MT.Ss ? a.C : Mat(a)))});";
                return [new($"{tmp}.K", MT.Mat), new($"{tmp}.S", MT.Mat), new($"{tmp}.P", MT.Cplx)];
            case "tfdata" when n == 2:
                pre = $"var {tmp} = Tf({Lti(x[0])});";
                return [new($"{tmp}.Num", MT.Vec), new($"{tmp}.Den", MT.Vec)];
            case "ss2tf" when n == 2 && x.Count >= 4:
                pre = $"var {tmp} = Tf(Ss({Mat(x[0])}, {Mat(x[1])}, {Mat(x[2])}, {Mat(x[3])}));";
                return [new($"{tmp}.Num", MT.Vec), new($"{tmp}.Den", MT.Vec)];
        }
        throw new NotTranslatable($"[{string.Join(", ", Enumerable.Range(1, n).Select(i => "…"))}] = {name}(…) hat keine Entsprechung");
    }
}
