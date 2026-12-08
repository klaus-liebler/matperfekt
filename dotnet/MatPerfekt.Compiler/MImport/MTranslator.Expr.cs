// .m-Import: Ausdrücke und die Zuordnung der MATLAB-Funktionen zur Skript-API.
// Jeder Ausdruck wird mit seinem Typ übersetzt; die Operatoren richten sich nach den Typen (Zahl, Vektor, Matrix, Tf).
using System.Globalization;

namespace MatPerfekt.Compiler.MImport;

public sealed partial class MTranslator
{
    private static NotTranslatable NT(string reason) => new(reason);

    private R Ex(Expr e, bool statement = false)
    {
        if (statement) plotCall = false;
        switch (e)
        {
            case NumE n: return NumLit(n.Text);
            case StrE s: return new R(Quote(s.Value), MT.Str);
            case IdE id: return Ident(id, statement);
            case EndE: return endValue != null ? new R(endValue, MT.Num) : throw NT("end außerhalb eines Index");
            case ColonAllE: throw NT("':' außerhalb eines Index");
            case UnE u: return Unary(u);
            case PostE p: return Transpose(p);
            case BinE b: return Binary(b);
            case RangeE r: return Range(r);
            case CallE c: return Call(c, statement);
            case CellIndexE: throw NT("Zellenfelder (c{i}) werden nicht übersetzt");
            case FieldE f: return Field(f);
            case MatrixE m: return MatrixLit(m);
            case LambdaE l: return Lambda(l);
            case FuncRefE f: return FuncRef(f.Name);
        }
        throw NT($"Ausdruck {e.GetType().Name}");
    }

    // ---- Literale und Namen ----
    private static R NumLit(string text)
    {
        if (text.EndsWith('i') || text.EndsWith('j')) throw NT("komplexe Zahlen werden nicht übersetzt");
        var v = MLexer.Number(text);
        if (IsInt(text) && Math.Abs(v) < int.MaxValue) return new R(((long)v).ToString(CultureInfo.InvariantCulture), MT.Num, IntLit: true);
        return new R(v.ToString("R", CultureInfo.InvariantCulture), MT.Num);
    }

    private static string Quote(string s) => "\"" + s.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\n", "\\n") + "\"";

    private R Ident(IdE id, bool statement)
    {
        var n = id.Name;
        if (scope.Get(n) is { } t) return new R(Id(n), t, Arity: FindArity(n));
        if (failed.TryGetValue(n, out var fl)) throw NT($"{n} kommt aus Zeile {fl}, die nicht übersetzt ist");
        switch (n)
        {
            case "pi": return new R("PI", MT.Num);
            case "Inf" or "inf": return new R("double.PositiveInfinity", MT.Num);
            case "NaN" or "nan": return new R("double.NaN", MT.Num);
            case "eps": return new R("Eps()", MT.Num);
            case "true": return new R("true", MT.Bool);
            case "false": return new R("false", MT.Bool);
            case "i" or "j": throw NT($"{n} als imaginäre Einheit (komplexe Zahlen werden nicht übersetzt)");
        }
        // Aufruf ohne Klammern: figure, clc, rand …
        return Call(new CallE(id.Line, id, []), statement);
    }

    private int FindArity(string n) { for (var s = scope; s != null; s = s.Outer) if (s.Arity.TryGetValue(n, out var a)) return a; return 1; }

    // ---- Typumwandlungen für Argumente ----
    /// <summary>Als double</summary>
    private string Num(R r) => r.T switch
    {
        MT.Num => r.C,
        MT.Bool => $"({r.C} ? 1.0 : 0.0)",
        MT.Mat => Warned($"Scalar({r.C})", "Matrixergebnis als Zahl verwendet (muss 1×1 sein)"),
        MT.Unknown => Warned($"(double)({r.C})", "Typ nicht sicher, als Zahl angenommen"),
        _ => throw NT($"Zahl erwartet, gefunden {Cs(r.T)}"),
    };
    /// <summary>Als int (Größen, Indizes von subplot)</summary>
    private string Int(R r) => r.IntLit ? r.C : $"(int)({Num(r)})";
    private string Vec(R r) => r.T switch
    {
        MT.Vec => r.C,
        MT.Mat => $"((double[]){r.C})",
        MT.Num => $"new double[] {{ {r.C} }}",
        MT.Unknown => Warned(r.C, "Typ nicht sicher, als Vektor angenommen"),
        _ => throw NT($"Vektor erwartet, gefunden {Cs(r.T)}"),
    };
    private string Mat(R r) => r.T switch
    {
        MT.Mat => r.C,
        MT.Vec or MT.Num => $"((Matrix){r.C})",
        MT.Unknown => Warned(r.C, "Typ nicht sicher, als Matrix angenommen"),
        _ => throw NT($"Matrix erwartet, gefunden {Cs(r.T)}"),
    };
    /// <summary>Als System (Lti-Parameter): Tf und Ss direkt, Zahl und PID-Ergebnis als Tf</summary>
    private string Lti(R r) => r.T switch
    {
        MT.Tf or MT.Ss => r.C,
        MT.Num or MT.Pid => $"((Tf)({r.C}))",
        _ => throw NT($"System (tf/ss) erwartet, gefunden {Cs(r.T)}"),
    };
    private string Str(R r) => r.T switch
    {
        MT.Str => r.C,
        MT.Num => $"Num({r.C})",
        _ => throw NT($"Text erwartet, gefunden {Cs(r.T)}"),
    };
    /// <summary>Zeitargument von step/impulse: Endzeit oder Zeitvektor</summary>
    private string TimeArg(R r) => r.T == MT.Num ? r.C : r.T is MT.Vec or MT.Mat ? Vec(r) : throw NT("Zeitargument");
    private string Bool(R r) => r.T switch
    {
        MT.Bool => r.C,
        MT.Num => $"({r.C} != 0)",
        _ => throw NT($"Wahrheitswert erwartet, gefunden {Cs(r.T)}"),
    };
    private string Warned(string code, string w) { Warn(w); return code; }

    private string Arg(R r, MT to) => to switch
    {
        MT.Num => Num(r), MT.Vec => Vec(r), MT.Mat => Mat(r), MT.Tf => Lti(r) is var l && r.T == MT.Ss ? $"Tf({l})" : Lti(r),
        MT.Bool => Bool(r), MT.Str => Str(r), _ => r.T == to ? r.C : throw NT($"Argument {Cs(to)} erwartet, gefunden {Cs(r.T)}"),
    };

    // ---- Operatoren ----
    private R Unary(UnE u)
    {
        var x = Ex(u.X);
        switch (u.Op)
        {
            case "+": return x;
            case "-":
                return x.T switch
                {
                    MT.Num => new R($"-{Paren(x.C)}", MT.Num, x.IntLit),
                    MT.Vec => new R($"Neg({x.C})", MT.Vec),
                    MT.Mat or MT.Tf => new R($"-{Paren(x.C)}", x.T),
                    MT.Ss => new R($"-Tf({x.C})", MT.Tf),
                    _ => throw NT($"Minus vor {Cs(x.T)}"),
                };
            case "~" or "!":
                return x.T switch
                {
                    MT.Bool => new R($"!{Paren(x.C)}", MT.Bool),
                    MT.Num => new R($"({x.C} == 0)", MT.Bool),
                    _ => throw NT($"Verneinung von {Cs(x.T)} (elementweise)"),
                };
        }
        throw NT($"Operator {u.Op}");
    }

    private static string Paren(string c) => Atomic(c) ? c : $"({c})";

    /// <summary>Name, Zahl, Aufruf f(…), Index x[…] oder schon geklammert: braucht keine Klammern als Operand</summary>
    private static bool Atomic(string c)
    {
        if (c.Length == 0) return false;
        int i = 0;
        while (i < c.Length && (char.IsLetterOrDigit(c[i]) || c[i] is '_' or '.')) i++;
        if (i == 0 && c[0] != '(') return false;
        // Rest: nur geschlossene Gruppen ( … ) oder [ … ], gefolgt höchstens von .Name
        while (i < c.Length)
        {
            if (c[i] is '(' or '[')
            {
                int depth = 0; bool str = false;
                for (; i < c.Length; i++)
                {
                    if (c[i] == '"' && (i == 0 || c[i - 1] != '\\')) str = !str;
                    if (str) continue;
                    if (c[i] is '(' or '[' or '{') depth++;
                    else if (c[i] is ')' or ']' or '}' && --depth == 0) { i++; break; }
                }
                if (depth != 0) return false;
            }
            else if (c[i] == '.' || char.IsLetterOrDigit(c[i]) || c[i] == '_') i++;
            else return false;
        }
        return true;
    }

    private R Transpose(PostE p)
    {
        var x = Ex(p.X);
        switch (x.T)
        {
            case MT.Mat: return new R($"{Paren(x.C)}.T", MT.Mat);
            case MT.Num: return x;
            case MT.Vec: Warn("Transponieren eines Vektors entfällt (double[] hat keine Zeilen-/Spaltenform)"); return x;
        }
        throw NT($"Transponieren von {Cs(x.T)}");
    }

    private static readonly Dictionary<string, string> Compare = new() { ["=="] = "==", ["~="] = "!=", ["!="] = "!=", ["<"] = "<", [">"] = ">", ["<="] = "<=", [">="] = ">=" };

    private R Binary(BinE b)
    {
        var l = Ex(b.L); var r = Ex(b.R);
        // Die Klammern des MATLAB-Textes stehen nicht im Syntaxbaum: zusammengesetzte Operanden immer klammern
        l = l with { C = Paren(l.C) }; r = r with { C = Paren(r.C) };
        var op = b.Op;
        if (op is "&&" or "||" or "&" or "|")
        {
            if (l.T is MT.Vec or MT.Mat || r.T is MT.Vec or MT.Mat) throw NT($"Elementweises {op} auf Vektoren");
            var cop = op is "&&" or "&" ? "&&" : "||";
            return new R($"{Paren(Bool(l))} {cop} {Paren(Bool(r))}", MT.Bool);
        }
        if (Compare.TryGetValue(op, out var cmp))
        {
            if (l.T == MT.Str && r.T == MT.Str)
            {
                if (cmp is "==" or "!=") { Warn("Textvergleich mit == (in MATLAB zeichenweise; strcmp ist sicherer)"); return new R($"{l.C} {cmp} {r.C}", MT.Bool); }
                throw NT("Text mit < oder > vergleichen");
            }
            if (l.T is MT.Vec or MT.Mat || r.T is MT.Vec or MT.Mat) throw NT("Elementweiser Vergleich von Vektoren (logische Felder werden nicht übersetzt)");
            if (l.T == MT.Bool && r.T == MT.Bool) return new R($"{l.C} {cmp} {r.C}", MT.Bool);
            return new R($"{Paren(Num(l))} {cmp} {Paren(Num(r))}", MT.Bool);
        }
        // Systeme: Tf-Operatoren (Ss läuft über Tf)
        if (l.T is MT.Tf or MT.Ss or MT.Pid || r.T is MT.Tf or MT.Ss or MT.Pid)
        {
            string Sys(R x) => x.T switch
            {
                MT.Tf => x.C, MT.Ss => Warned($"Tf({x.C})", "Rechnen mit ss-Modellen über Übertragungsfunktionen (Zustände gehen verloren)"),
                MT.Pid => $"((Tf)({x.C}))", MT.Num => Paren(x.C), _ => throw NT($"{Cs(x.T)} mit einem System verknüpfen"),
            };
            switch (op)
            {
                case "+" or "-" or "*" or "/":
                    {
                        var ls = Sys(l); var rs = Sys(r);
                        // Zahl op Zahl ist hier ausgeschlossen; eine Seite ist Tf, die Zahl wird implizit zu Tf
                        if (l.T == MT.Num && r.T == MT.Num) break;
                        if (l.T == MT.Num && op is "/" or "-" or "+") ls = $"(Tf){ls}";
                        return new R($"{ls} {op} {rs}", MT.Tf);
                    }
                case "^":
                    if (r.T != MT.Num) throw NT("Potenz mit nicht ganzzahligem Exponenten");
                    return new R($"Power({Sys(l)}, {Int(r)})", MT.Tf);
            }
            throw NT($"Operator {op} für Systeme");
        }
        if (l.T == MT.Str || r.T == MT.Str) throw NT($"Operator {op} mit Text (in MATLAB Zeichencodes)");
        if (l.T == MT.Bool) l = new R($"({l.C} ? 1.0 : 0.0)", MT.Num);
        if (r.T == MT.Bool) r = new R($"({r.C} ? 1.0 : 0.0)", MT.Num);
        // Zahlen
        if (l.T == MT.Num && r.T == MT.Num)
        {
            bool ints = l.IntLit && r.IntLit;
            switch (op)
            {
                case "+" or "-" or "*" or ".*": return new R($"{l.C} {op.TrimStart('.')} {Paren(r.C)}", MT.Num, ints);
                case "/" or "./": return new R(ints ? $"(double){l.C} / {r.C}" : $"{Paren(l.C)} / {Paren(r.C)}", MT.Num);
                case "\\" or ".\\": return new R($"{Paren(r.C)} / {Paren(l.C)}", MT.Num);
                case "^" or ".^": return r.C == "2" ? new R($"{Paren(l.C)} * {Paren(l.C)}", MT.Num) : new R($"Pow({l.C}, {r.C})", MT.Num);
            }
        }
        // Matrizen
        if (l.T == MT.Mat || r.T == MT.Mat)
        {
            switch (op)
            {
                case "+" or "-":
                    if (l.T == MT.Num) return new R($"{Paren(r.C)}.Map(v => {Paren(l.C)} {op} v)", MT.Mat);
                    if (r.T == MT.Num) return new R($"{Paren(l.C)}.Map(v => v {op} {Paren(r.C)})", MT.Mat);
                    return new R($"{Mat(l)} {op} {Mat(r)}", MT.Mat);
                case "*":
                    if (l.T == MT.Num || r.T == MT.Num) return new R($"{Paren(l.C)} * {Paren(r.C)}", MT.Mat);
                    if (l.T == MT.Vec || r.T == MT.Vec) Warn("Matrix mal Vektor: Vektor als Zeile (double[]) bzw. mit Matrix.Column als Spalte; Ausrichtung prüfen");
                    return new R($"{Mat(l)} * {Mat(r)}", MT.Mat);
                case ".*": return new R($"{Mat(l)}.Times({Mat(r)})", MT.Mat);
                case "./": return new R($"{Mat(l)}.Over({Mat(r)})", MT.Mat);
                case "/" when r.T == MT.Num: return new R($"{Paren(l.C)} / {Paren(r.C)}", MT.Mat);
                case "/" when l.T == MT.Num: return new R($"{Paren(l.C)} / {Num(r)}", MT.Num);
                case "\\": return new R($"{Mat(l)}.Solve({Mat(r)})", MT.Mat);
                case "^" when r.T == MT.Num: return new R($"{Paren(l.C)}.Pow({Int(r)})", MT.Mat);
                case ".^" when r.T == MT.Num: return new R($"{Paren(l.C)}.Map(v => Pow(v, {r.C}))", MT.Mat);
            }
            throw NT($"Operator {op} für {Cs(l.T)} und {Cs(r.T)}");
        }
        // Vektoren (double[]): elementweise über Hilfsfunktionen
        if (l.T == MT.Vec || r.T == MT.Vec)
        {
            if (l.T is not (MT.Vec or MT.Num) || r.T is not (MT.Vec or MT.Num)) throw NT($"Operator {op} für {Cs(l.T)} und {Cs(r.T)}");
            string fn = op switch
            {
                "+" => "Plus", "-" => "Minus", ".*" => "Times", "./" => "Rdivide", ".^" => "Power",
                "*" when l.T == MT.Num || r.T == MT.Num => "Times",
                "/" when r.T == MT.Num => "Rdivide",
                "^" => throw NT("Vektor ^ (Matrixpotenz); gemeint ist meist .^"),
                "*" => throw NT("Vektor * Vektor (Matrixprodukt, Ausrichtung unbekannt); gemeint ist meist .* oder Dot"),
                _ => throw NT($"Operator {op} für Vektoren"),
            };
            return new R($"{fn}({l.C}, {r.C})", MT.Vec);
        }
        if (l.T == MT.Unknown || r.T == MT.Unknown) { Warn("Typen nicht sicher, Operator wie für Zahlen"); return new R($"{Paren(l.C)} {op.TrimStart('.')} {Paren(r.C)}", MT.Unknown); }
        throw NT($"Operator {op} für {Cs(l.T)} und {Cs(r.T)}");
    }

    private R Range(RangeE r)
    {
        var a = Num(Ex(r.From)); var b = Num(Ex(r.To));
        return r.Step == null ? new R($"Arange({a}, {b})", MT.Vec) : new R($"Arange({a}, {b}, {Num(Ex(r.Step))})", MT.Vec);
    }

    private R Field(FieldE f)
    {
        // nur die Felder der Ergebnisobjekte (stepinfo, margin, …), keine Strukturen
        var x = Ex(f.Target);
        string? m = (x.T, f.Field) switch
        {
            (MT.StepInfo, "RiseTime") => "RiseTime", (MT.StepInfo, "SettlingTime") => "SettlingTime", (MT.StepInfo, "Overshoot") => "Overshoot",
            (MT.StepInfo, "Peak") => "Peak", (MT.StepInfo, "PeakTime") => "PeakTime", (MT.StepInfo, "Undershoot") => "Undershoot",
            (MT.StepInfo, "SettlingMin") => "SettlingMin", (MT.StepInfo, "SettlingMax") => "SettlingMax",
            (MT.Tf, "Ts") or (MT.Ss, "Ts") => "Ts", (MT.Ss, "A") => "A", (MT.Ss, "B") => "B", (MT.Ss, "C") => "C", (MT.Ss, "D") => "D",
            (MT.Pid, "Kp") => "Kp", (MT.Pid, "Ki") => "Ki", (MT.Pid, "Kd") => "Kd",
            _ => null,
        };
        if (m == null) throw NT($"Feld .{f.Field} (Strukturen werden nicht übersetzt)");
        var t = (x.T, m) switch { (MT.Ss, "A" or "B" or "C" or "D") => MT.Mat, _ => MT.Num };
        return new R($"{Paren(x.C)}.{m}", t);
    }

    private R MatrixLit(MatrixE m)
    {
        var rows = m.Rows.Where(r => r.Count > 0).ToList();
        if (m.Cell)
        {
            var all = rows.SelectMany(r => r).ToList();
            if (all.All(e => e is StrE)) return new R($"new[] {{ {string.Join(", ", all.Select(e => Ex(e).C))} }}", MT.StrArr);
            throw NT("Zellenfelder mit anderen Inhalten als Texten");
        }
        if (rows.Count == 0) return new R("new double[0]", MT.Vec);
        var items = rows.Select(r => r.Select(e => Ex(e)).ToList()).ToList();
        if (items.Count == 1)
        {
            var row = items[0];
            if (row.Count == 1 && row[0].T is not MT.Num) return row[0];
            if (row.All(x => x.T == MT.Str)) return new R(string.Join(" + ", row.Select(x => x.C)), MT.Str);
            if (row.Any(x => x.T == MT.Str)) throw NT("Text und Zahlen in [ ] (in MATLAB Zeichencodes); num2str verwenden");
            if (row.All(x => x.T is MT.Num or MT.Bool)) return new R($"new double[] {{ {string.Join(", ", row.Select(Num))} }}", MT.Vec);
            if (row.All(x => x.T is MT.Num or MT.Vec or MT.Bool)) return new R($"Cat({string.Join(", ", row.Select(x => x.T == MT.Bool ? Num(x) : x.C))})", MT.Vec);
            if (row.All(x => x.T == MT.Tf || x.T == MT.Ss)) throw NT("Systeme in [ ] (MIMO) werden nicht übersetzt");
            throw NT("Zeile aus " + string.Join(", ", row.Select(x => Cs(x.T))));
        }
        if (items.All(r => r.All(x => x.T is MT.Num or MT.Bool)))
        {
            int cols = items[0].Count;
            if (items.Any(r => r.Count != cols)) throw new NotTranslatable("Zeilen verschieden lang");
            if (cols == 1) return new R($"Matrix.Column({string.Join(", ", items.Select(r => Num(r[0])))})", MT.Mat);
            return new R($"Matrix.FromRows({string.Join(", ", items.Select(r => $"new double[] {{ {string.Join(", ", r.Select(Num))} }}"))})", MT.Mat);
        }
        if (items.All(r => r.Count == 1 && r[0].T is MT.Vec))
            return new R($"Matrix.FromRows({string.Join(", ", items.Select(r => r[0].C))})", MT.Mat);
        if (items.All(r => r.All(x => x.T is MT.Num or MT.Vec)))
            return new R($"Matrix.FromRows({string.Join(", ", items.Select(r => r.Count == 1 && r[0].T == MT.Vec ? r[0].C : $"Cat({string.Join(", ", r.Select(x => x.C))})"))})", MT.Mat);
        throw NT("Matrix aus Blöcken (Matrizen in [ ; ])");
    }

    private R Lambda(LambdaE l)
    {
        var saved = scope;
        scope = new Scope(scope);
        try
        {
            foreach (var p in l.Params) scope.Vars[p] = MT.Num;
            var body = Ex(l.Body);
            if (body.T == MT.Bool) body = new R($"({body.C} ? 1.0 : 0.0)", MT.Num);
            if (body.T != MT.Num) throw NT("Anonyme Funktion, die keine Zahl liefert (Vektor oder System)");
            return new R($"({string.Join(", ", l.Params.Select(p => "double " + Id(p)))}) => {body.C}", MT.Func, Arity: l.Params.Count);
        }
        finally { scope = saved; }
    }

    private R FuncRef(string name)
    {
        if (functions.TryGetValue(name, out var sig))
        {
            if (sig.Outputs.Count != 1 || sig.Outputs[0].T != MT.Num || sig.Params.Any(p => p.T != MT.Num)) throw NT($"@{name}: nur Funktionen mit Zahlen als Ein- und Ausgabe");
            return new R(Id(name), MT.Func, Arity: sig.Params.Count);
        }
        string? m = name switch { "sin" => "Sin", "cos" => "Cos", "tan" => "Tan", "exp" => "Exp", "log" => "Log", "sqrt" => "Sqrt", "abs" => "Abs", "atan" => "Atan", _ => null };
        if (m == null) throw NT($"Funktionsverweis @{name}");
        return new R($"(double x) => Math.{m}(x)", MT.Func);
    }

    // ---- Aufrufe und Indizes ----
    private R Call(CallE c, bool statement)
    {
        if (c.Target is FieldE fe)
        {
            // sys.A(1, 1): Feld eines Ergebnisobjekts indizieren
            var f = Field(fe);
            var tmp = $"_f{++temp}";
            return IndexOrCall(tmp, f.T, c.Args, f.C);
        }
        if (c.Target is not IdE { Name: var name }) throw NT("Aufruf eines Ausdrucks");
        if (failed.TryGetValue(name, out var fl)) throw NT($"{name} kommt aus Zeile {fl}, die nicht übersetzt ist");
        if (scope.Get(name) is { } vt) return IndexOrCall(name, vt, c.Args);
        if (c.Args.Any(a => a is ColonAllE or EndE)) throw NT($"{name}: ':' oder end außerhalb eines Index");
        if (functions.TryGetValue(name, out var sig))
        {
            var x = c.Args.Select(a => Ex(a)).ToList();
            if (sig.Outputs.Count > 1) { Warn($"{name} hat mehrere Ausgaben, genommen wird die erste"); return new R($"{LocalCall(sig, x)}.Item1", sig.Outputs[0].T); }
            return new R(LocalCall(sig, x), sig.Outputs.Count == 0 ? MT.Void : sig.Outputs[0].T);
        }
        return Builtin(name, c.Args, statement);
    }

    private string LocalCall(Signature sig, List<R> x)
    {
        if (x.Count != sig.Params.Count) throw NT($"{sig.Name} mit {x.Count} statt {sig.Params.Count} Argumenten (nargin wird nicht übersetzt)");
        return $"{Id(sig.Name)}({string.Join(", ", x.Select((a, i) => Arg(a, sig.Params[i].T)))})";
    }

    private R IndexOrCall(string name, MT t, List<Expr> args, string? code = null)
    {
        var v = code != null ? Paren(code) : Id(name);
        switch (t)
        {
            case MT.Func:
                {
                    var x = args.Select(a => Num(Ex(a))).ToList();
                    return new R($"{v}({string.Join(", ", x)})", MT.Num);
                }
            case MT.Vec when args.Count == 1:
                {
                    var a = args[0];
                    if (a is ColonAllE) return new R(v, MT.Vec);
                    if (a is RangeE { Step: null } rg)
                    {
                        var from = Index(rg.From, $"{v}.Length");
                        var savedEnd = endValue; endValue = $"{v}.Length";
                        try
                        {
                            var to = rg.To is EndE ? "" : Num(Ex(rg.To)) is var tc && IsIntText(tc) ? tc : $"(int)({Num(Ex(rg.To))})";
                            return new R($"{v}[{from}..{to}]", MT.Vec);
                        }
                        finally { endValue = savedEnd; }
                    }
                    var savedE = endValue; endValue = $"{v}.Length";
                    R idx;
                    try { idx = Ex(a); } finally { endValue = savedE; }
                    if (idx.T == MT.Vec) return new R($"Pick({v}, {idx.C})", MT.Vec);
                    return new R($"{v}[{Index(a, $"{v}.Length")}]", MT.Num);
                }
            case MT.Vec when args.Count == 2:
                // x(1, k) bei Zeilenvektoren
                if (args[0] is NumE { Text: "1" }) return IndexOrCall(name, t, [args[1]], code);
                if (args[1] is NumE { Text: "1" }) { Warn($"{name}(k, 1): Vektor als Spalte angenommen"); return IndexOrCall(name, t, [args[0]], code); }
                throw NT($"{name} hat zwei Indizes, ist aber ein Vektor");
            case MT.Mat when args.Count == 2:
                {
                    if (args[0] is ColonAllE && args[1] is not ColonAllE) return new R($"{v}.GetColumn({Index(args[1], $"{v}.Cols")})", MT.Vec);
                    if (args[1] is ColonAllE && args[0] is not ColonAllE) return new R($"{v}.GetRow({Index(args[0], $"{v}.Rows")})", MT.Vec);
                    if (args.Any(a => a is RangeE or ColonAllE)) throw NT("Teilmatrix mit Bereichen");
                    return new R($"{v}[{Index(args[0], $"{v}.Rows")}, {Index(args[1], $"{v}.Cols")}]", MT.Num);
                }
            case MT.Mat when args.Count == 1:
                if (args[0] is ColonAllE) return new R($"((double[]){v})", MT.Vec);
                Warn("Lineare Indizierung: MATLAB zählt spaltenweise, Matrix zeilenweise (bei Vektoren gleich)");
                return new R($"{v}[{Index(args[0], $"{v}.Length")}]", MT.Num);
            case MT.Str:
                throw NT($"Zeichen aus Text {name}(…)");
        }
        throw NT($"{name}(…): {Cs(t)} mit {args.Count} Index(en)");
    }

    private static bool IsIntText(string s) => s.All(char.IsDigit);

    /// <summary>Befehlssyntax: hold on, grid on, close all …</summary>
    private string Command(string name, List<string> args)
    {
        string a0 = args.Count > 0 ? args[0] : "";
        switch (name)
        {
            case "hold" when a0 is "on" or "off" or "": return $"Hold({(a0 == "off" ? "false" : "true")});";
            case "grid" when a0 is "on" or "off" or "": return $"Grid({(a0 == "off" ? "false" : "true")});";
            case "grid" when a0 == "minor": return "Grid(true);";
            case "clc" or "close" or "clear" or "clearvars" or "more" or "clf" or "shg" or "box": return $"// {name} {string.Join(" ", args)}".TrimEnd() + " (in MatPerfekt nicht nötig)";
            case "format":
                Warn($"format {a0}: die Ausgabe von MatPerfekt zeigt Zahlen anders (Num, Format)");
                return $"// format {a0}";
            case "warning" when a0 is "off" or "on": return $"// warning {string.Join(" ", args)} (keine Warnungsschalter in MatPerfekt)";
            case "pkg": return $"// pkg {string.Join(" ", args)} (Octave-Paket; MatPerfekt hat die Funktionen eingebaut)";
            case "figure": return "Figure();";
            case "drawnow": return "Drawnow();";
            case "disp": return $"Print({Quote(string.Join(" ", args))});";
            case "axis" when a0 == "equal": return "AxisEqual();";
            case "axis" when a0 is "tight" or "auto": Warn($"axis {a0}: MatPerfekt skaliert die Achsen selbst"); return $"// axis {a0}";
        }
        throw NT($"Befehl {name} {string.Join(" ", args)}".TrimEnd());
    }

    // ---- MATLAB-Funktionen ----
    private static readonly HashSet<string> Unsupported = ["rand", "randn", "randi", "tic", "toc", "input", "keyboard", "global", "persistent", "eval", "evalin", "assignin",
        "cellfun", "arrayfun", "struct", "fieldnames", "isfield", "load", "save", "exist", "inputname", "nargin", "nargout", "varargin", "varargout",
        "syms", "sym", "solve", "dsolve", "simplify", "subs", "simulink", "sim", "open_system", "set_param", "get_param", "uicontrol", "pause", "waitbar", "datestr", "now", "clock"];

    private static readonly Dictionary<string, string> ElementFns = new()
    {
        ["sin"] = "Sin", ["cos"] = "Cos", ["tan"] = "Tan", ["atan"] = "Atan", ["exp"] = "Exp", ["log"] = "Log", ["log10"] = "Log10",
        ["sqrt"] = "Sqrt", ["abs"] = "Abs", ["floor"] = "Floor", ["ceil"] = "Ceil", ["sign"] = "Sign",
    };

    private R Builtin(string name, List<Expr> args, bool statement)
    {
        if (Unsupported.Contains(name)) throw NT(name switch
        {
            "rand" or "randn" or "randi" => $"{name}: Zufallszahlen (MATLAB-Folge nicht reproduzierbar); new Random(…) von Hand",
            "syms" or "sym" or "solve" or "dsolve" or "simplify" or "subs" => $"{name}: symbolisches Rechnen gibt es in MatPerfekt nicht",
            "sim" or "open_system" or "set_param" or "get_param" or "simulink" => $"{name}: Simulink-Modelle über Sim(\"modell\", …) in MatPerfekt",
            _ => $"{name} wird nicht übersetzt",
        });
        var x = args.Select(a => Ex(a)).ToList();
        int n = x.Count;
        R Plot(string code) { if (statement) plotCall = true; return new R(code, MT.Void); }
        string A(int i) => x[i].C;
        switch (name)
        {
            // Erzeugen
            case "zeros" or "ones":
                {
                    var f = name == "zeros" ? "Zeros" : "Ones";
                    if (n == 1) return new R($"{f}({Int(x[0])}, {Int(x[0])})", MT.Mat);
                    if (n == 2 && (x[0].C == "1" || x[1].C == "1")) return new R($"{f}({Int(x[x[0].C == "1" ? 1 : 0])})", MT.Vec);
                    if (n == 2) return new R($"{f}({Int(x[0])}, {Int(x[1])})", MT.Mat);
                    break;
                }
            case "eye" when n == 1: return new R($"Eye({Int(x[0])})", MT.Mat);
            case "linspace" when n is 2 or 3: return new R($"Linspace({Num(x[0])}, {Num(x[1])}{(n == 3 ? ", " + Int(x[2]) : "")})", MT.Vec);
            case "logspace" when n is 2 or 3: return new R($"Logspace({Num(x[0])}, {Num(x[1])}{(n == 3 ? ", " + Int(x[2]) : "")})", MT.Vec);
            case "diag" when n == 1 && x[0].T is MT.Vec: return new R($"Diag({A(0)})", MT.Mat);
            // Ausgabe
            case "disp" when n == 1: return new R($"Print({A(0)})", MT.Void);
            case "fprintf" when n >= 1:
                if (x[0].T != MT.Str) throw NT("fprintf in eine Datei (fid)");
                return new R($"Fprintf({string.Join(", ", x.Select(v => v.C))})", MT.Void);
            case "sprintf" when n >= 1: return new R($"Sprintf({string.Join(", ", x.Select(v => v.C))})", MT.Str);
            case "num2str" when n == 1:
                return x[0].T == MT.Num ? new R($"Num({A(0)})", MT.Str) : x[0].T == MT.Vec ? new R($"string.Join(\"  \", {A(0)}.Select(Num))", MT.Str) : throw NT("num2str");
            case "num2str" when n == 2 && x[1].T == MT.Num: return new R($"Sprintf(\"%.{x[1].C}g\", {Num(x[0])})", MT.Str);
            case "num2str" when n == 2 && x[1].T == MT.Str: return new R($"Sprintf({A(1)}, {Num(x[0])})", MT.Str);
            case "int2str" when n == 1: return new R($"Num(Math.Round({Num(x[0])}))", MT.Str);
            case "mat2str" when n == 1: return new R($"Format({A(0)})", MT.Str);
            case "strcat": return new R($"string.Concat({string.Join(", ", x.Select(Str))})", MT.Str);
            case "strcmp" when n == 2: return new R($"{Str(x[0])} == {Str(x[1])}", MT.Bool);
            case "upper" when n == 1: return new R($"{Str(x[0])}.ToUpperInvariant()", MT.Str);
            case "lower" when n == 1: return new R($"{Str(x[0])}.ToLowerInvariant()", MT.Str);
            case "error" when n >= 1: return new R($"throw new Exception({(n == 1 ? Str(x[0]) : $"Sprintf({string.Join(", ", x.Select(v => v.C))})")})", MT.Void);
            case "warning" when n >= 1 && x[0].T == MT.Str: return new R($"Print(\"Warnung: \" + {(n == 1 ? A(0) : $"Sprintf({string.Join(", ", x.Select(v => v.C))})")})", MT.Void);
            // Größen
            case "length" when n == 1:
                return x[0].T switch
                {
                    MT.Vec => new R($"{Paren(A(0))}.Length", MT.Num), MT.Mat => new R($"Math.Max({Paren(A(0))}.Rows, {Paren(A(0))}.Cols)", MT.Num),
                    MT.Str => new R($"{Paren(A(0))}.Length", MT.Num), MT.Num => new R("1", MT.Num, true), _ => throw NT("length"),
                };
            case "numel" when n == 1:
                return x[0].T is MT.Vec or MT.Mat or MT.Str ? new R($"{Paren(A(0))}.Length", MT.Num) : x[0].T == MT.Num ? new R("1", MT.Num, true) : throw NT("numel");
            case "size" when n == 2 && x[0].T == MT.Mat && x[1].C is "1" or "2": return new R($"{Paren(A(0))}.{(x[1].C == "1" ? "Rows" : "Cols")}", MT.Num);
            case "size" when n == 2 && x[0].T == MT.Vec && x[1].C is "1" or "2":
                Warn("size eines Vektors: als Zeilenvektor angenommen");
                return x[1].C == "1" ? new R("1", MT.Num, true) : new R($"{Paren(A(0))}.Length", MT.Num);
            case "isempty" when n == 1: return new R($"Isempty({A(0)})", MT.Bool);
            // Rechnen
            case "mod" or "rem" when n == 2:
                return x[0].T == MT.Vec && name == "mod" ? new R($"Mod({A(0)}, {Num(x[1])})", MT.Vec) : new R($"{(name == "mod" ? "Mod" : "Rem")}({Num(x[0])}, {Num(x[1])})", MT.Num);
            case "round" when n == 1:
                return x[0].T == MT.Vec ? new R($"Round({A(0)})", MT.Vec) : new R($"Math.Round({Num(x[0])}, MidpointRounding.AwayFromZero)", MT.Num);
            case "fix" when n == 1: return new R($"Math.Truncate({Num(x[0])})", MT.Num);
            case "atan2" when n == 2: return new R($"Atan2({Num(x[0])}, {Num(x[1])})", MT.Num);
            case "power" when n == 2: return Binary(new BinE(args[0].Line, ".^", args[0], args[1]));
            case "hypot" when n == 2: return new R($"Math.Sqrt({Paren(Num(x[0]))} * {Paren(Num(x[0]))} + {Paren(Num(x[1]))} * {Paren(Num(x[1]))})", MT.Num);
            case "exp" when n == 1 && x[0].T == MT.Tf: return new R($"Exp({A(0)})", MT.Tf);
            case var f when ElementFns.TryGetValue(f, out var fn) && n == 1:
                if (x[0].T == MT.Cplx && f == "abs") return new R($"Abs({A(0)})", MT.Vec);
                return x[0].T switch
                {
                    MT.Num => new R($"{fn}({A(0)})", MT.Num),
                    MT.Bool => new R($"{fn}({Num(x[0])})", MT.Num),
                    MT.Vec => new R($"{fn}({A(0)})", MT.Vec),
                    MT.Mat => new R($"{Paren(A(0))}.Map(v => Math.{(fn == "Ceil" ? "Ceiling" : fn)}(v))", MT.Mat),
                    _ => throw NT($"{f} von {Cs(x[0].T)}"),
                };
            case "real" or "imag" when n == 1 && x[0].T == MT.Cplx: return new R($"{A(0)}.Select(z => z.{(name == "real" ? "Real" : "Imaginary")}).ToArray()", MT.Vec);
            case "sum" or "mean" or "prod" or "std" or "median" or "cumsum" or "cumprod" or "trapz" when n == 1 && x[0].T == MT.Vec:
                {
                    var fn2 = char.ToUpperInvariant(name[0]) + name[1..];
                    return new R($"{fn2}({A(0)})", name is "cumsum" or "cumprod" ? MT.Vec : MT.Num);
                }
            case "trapz" when n == 2 && x[0].T == MT.Vec && x[1].T == MT.Vec: return new R($"Trapz({A(0)}, {A(1)})", MT.Num);
            case "max" or "min" when n == 1 && x[0].T == MT.Vec: return new R($"{(name == "max" ? "Max" : "Min")}({A(0)})", MT.Num);
            case "max" or "min" when n == 2 && x[0].T == MT.Num && x[1].T == MT.Num: return new R($"Math.{(name == "max" ? "Max" : "Min")}({A(0)}, {A(1)})", MT.Num);
            case "max" or "min" when n == 2 && (x[0].T == MT.Vec || x[1].T == MT.Vec) && x[0].T is MT.Num or MT.Vec && x[1].T is MT.Num or MT.Vec:
                {
                    var (vv, s) = x[0].T == MT.Vec ? (x[0], x[1]) : (x[1], x[0]);
                    if (s.T == MT.Vec) throw NT($"{name} zweier Vektoren");
                    return new R($"{vv.C}.Select(v => Math.{(name == "max" ? "Max" : "Min")}(v, {s.C})).ToArray()", MT.Vec);
                }
            case "diff" when n == 1 && x[0].T == MT.Vec: return new R($"{Paren(A(0))}.Zip({Paren(A(0))}.Skip(1), (a, b) => b - a).ToArray()", MT.Vec);
            case "sort" when n == 1 && x[0].T == MT.Vec: return new R($"{Paren(A(0))}.OrderBy(v => v).ToArray()", MT.Vec);
            case "fliplr" or "flip" when n == 1 && x[0].T == MT.Vec: return new R($"{Paren(A(0))}.Reverse().ToArray()", MT.Vec);
            case "any" or "all" when n == 1 && x[0].T == MT.Vec: return new R($"{Paren(A(0))}.{(name == "any" ? "Any" : "All")}(v => v != 0)", MT.Bool);
            case "dot" when n == 2: return new R($"Dot({Vec(x[0])}, {Vec(x[1])})", MT.Num);
            case "norm" when n == 1: return new R(x[0].T == MT.Vec ? $"Norm({A(0)})" : $"Norm({Mat(x[0])})", MT.Num);
            case "interp1" when n is 3 or 4:
                return new R($"Interp1({Vec(x[0])}, {Vec(x[1])}, {(x[2].T == MT.Num ? x[2].C : Vec(x[2]))}{(n == 4 ? ", " + Str(x[3]) : "")})", x[2].T == MT.Num ? MT.Num : MT.Vec);
            // Lineare Algebra
            case "inv" when n == 1: return new R($"Inv({Mat(x[0])})", MT.Mat);
            case "det" when n == 1: return new R($"Det({Mat(x[0])})", MT.Num);
            case "rank" when n == 1: return new R($"Rank({Mat(x[0])})", MT.Num);
            case "trace" when n == 1: return new R($"Trace({Mat(x[0])})", MT.Num);
            case "eig" when n == 1: return new R($"Eig({Mat(x[0])})", MT.Cplx);
            case "expm" when n == 1: return new R($"Expm({Mat(x[0])})", MT.Mat);
            case "transpose" when n == 1: return Transpose(new PostE(args[0].Line, "'", args[0]));
            // Polynome
            case "roots" when n == 1: return new R($"Roots({Vec(x[0])})", MT.Cplx);
            case "poly" when n == 1 && x[0].T == MT.Mat: return new R($"CharPoly({A(0)})", MT.Vec);
            case "polyval" when n == 2: return new R($"Polyval({Vec(x[0])}, {(x[1].T == MT.Num ? x[1].C : Vec(x[1]))})", x[1].T == MT.Num ? MT.Num : MT.Vec);
            case "polyfit" when n == 3: return new R($"Polyfit({Vec(x[0])}, {Vec(x[1])}, {Int(x[2])})", MT.Vec);
            case "conv" when n == 2: return new R($"Conv({Vec(x[0])}, {Vec(x[1])})", MT.Vec);
            // Systeme
            case "tf" when n == 1 && x[0].T == MT.Str: return new R($"Tf({A(0)})", MT.Tf);
            case "tf" when n == 1: return new R($"Tf({Lti(x[0])})", MT.Tf);
            case "tf" when n is 2 or 3: return new R($"Tf({Vec(x[0])}, {Vec(x[1])}{(n == 3 ? ", " + Num(x[2]) : "")})", MT.Tf);
            case "zpk" when n is 3 or 4:
                if (args[0] is MatrixE { Rows.Count: 0 } || x[0].C == "new double[0]") return new R($"Zpk(new double[0], {Vec(x[1])}, {Num(x[2])}{(n == 4 ? ", " + Num(x[3]) : "")})", MT.Tf);
                return new R($"Zpk({Vec(x[0])}, {Vec(x[1])}, {Num(x[2])}{(n == 4 ? ", " + Num(x[3]) : "")})", MT.Tf);
            case "ss" when n == 1: return new R($"Ss({Lti(x[0])})", MT.Ss);
            case "ss" when n is 4 or 5: return new R($"Ss({Mat(x[0])}, {Mat(x[1])}, {Mat(x[2])}, {Mat(x[3])}{(n == 5 ? ", " + Num(x[4]) : "")})", MT.Ss);
            case "feedback" when n is 1 or 2 or 3:
                {
                    var h = n >= 2 ? (x[1].T == MT.Num ? x[1].C : Lti(x[1])) : "1";
                    return new R($"Feedback({Lti(x[0])}, {h}{(n == 3 ? ", " + Int(x[2]) : "")})", MT.Tf);
                }
            case "series" when n == 2: return new R($"Series({Lti(x[0])}, {Lti(x[1])})", MT.Tf);
            case "parallel" when n == 2: return new R($"Parallel({Lti(x[0])}, {Lti(x[1])})", MT.Tf);
            case "minreal" when n == 1: return new R($"Minreal({Lti(x[0])})", MT.Tf);
            case "c2d" when n is 2 or 3:
                {
                    var c2d = $"C2d({Lti(x[0])}, {Num(x[1])}{(n == 3 ? ", " + Str(x[2]) : "")})";
                    return x[0].T == MT.Ss ? new R($"((Ss){c2d})", MT.Ss) : new R($"Tf({c2d})", MT.Tf);
                }
            case "pade" when n == 2: return new R($"Pade({Num(x[0])}, {Int(x[1])})", MT.Tf);
            case "pole" when n == 1: return new R($"Pole({Lti(x[0])})", MT.Cplx);
            case "zero" when n == 1: return new R($"Zero({Lti(x[0])})", MT.Cplx);
            case "dcgain" when n == 1: return new R($"DcGain({Lti(x[0])})", MT.Num);
            case "isstable" when n == 1: return new R($"IsStable({Lti(x[0])})", MT.Bool);
            case "stepinfo" when n == 1: return new R($"StepInfo({Lti(x[0])})", MT.StepInfo);
            case "pidtune" when n is 2 or 3:
                return new R($"Pidtune({Lti(x[0])}, {Str(x[1])}{(n == 3 ? ", wc: " + Num(x[2]) : "")})", MT.Pid);
            case "pid" when n is >= 1 and <= 3:
                {
                    var kp = Num(x[0]); var ki = n > 1 ? Num(x[1]) : "0"; var kd = n > 2 ? Num(x[2]) : "0";
                    Warn("pid(Kp, Ki, Kd) als idealer PID-Regler Kp + Ki/s + Kd·s (ohne Filter)");
                    return new R($"(Tf)({kp}) + {Paren(ki)} * Tf(new[] {{ 1.0 }}, new[] {{ 1.0, 0 }}) + {Paren(kd)} * Tf(new[] {{ 1.0, 0 }}, new[] {{ 1.0 }})", MT.Tf);
                }
            case "ctrb" or "obsv" when n == 2: return new R($"{(name == "ctrb" ? "Ctrb" : "Obsv")}({Mat(x[0])}, {Mat(x[1])})", MT.Mat);
            case "place" or "acker" when n == 3: return new R($"{(name == "place" ? "Place" : "Acker")}({Mat(x[0])}, {Mat(x[1])}, {Vec(x[2])})", MT.Mat);
            case "lqr" when n is 3 or 4: return new R($"Lqr({string.Join(", ", x.Select(Mat))}).K", MT.Mat);
            case "lyap" when n == 2: return new R($"Lyap({Mat(x[0])}, {Mat(x[1])})", MT.Mat);
            // Antworten und Diagramme
            case "step" or "impulse" when n == 1: return Plot($"{(name == "step" ? "Step" : "Impulse")}({Lti(x[0])})");
            case "step" when n == 2 && x[1].T == MT.Num: return Plot($"Step({Num(x[1])}, {Lti(x[0])})");
            case "step" when n == 2 && x[1].T == MT.Vec: Warn("step mit Zeitvektor: gezeichnet bis zum letzten Zeitpunkt"); return Plot($"Step({x[1].C}[^1], {Lti(x[0])})");
            case "step" or "impulse" when n > 1 && x.All(v => v.T is MT.Tf or MT.Ss or MT.Pid): return Plot($"{(name == "step" ? "Step" : "Impulse")}({string.Join(", ", x.Select(Lti))})");
            case "bode" when x.All(v => v.T is MT.Tf or MT.Ss or MT.Pid): return Plot($"Bode({string.Join(", ", x.Select(Lti))})");
            case "bode" when n == 2 && x[1].T == MT.Vec: return Plot($"Bode({A(1)}, {Lti(x[0])})");
            case "nyquist" or "pzmap" when x.All(v => v.T is MT.Tf or MT.Ss or MT.Pid):
                return Plot($"{(name == "nyquist" ? "Nyquist" : "Pzmap")}({string.Join(", ", x.Select(Lti))})");
            case "rlocus" when n == 1: return Plot($"Rlocus({Lti(x[0])})");
            case "margin" when n == 1: return statement ? Plot($"MarginPlot({Lti(x[0])})") : new R($"Margin({Lti(x[0])})", MT.Margin);
            case "lsim" when n == 3: return Plot($"Lsim({Lti(x[0])}, {Vec(x[1])}, {Vec(x[2])})");
            case "plot" or "semilogx": return Plot(PlotCall(name, x));
            case "fplot" when n == 2 && x[0].T == MT.Func && args[1] is MatrixE { Rows: [{ Count: 2 } lim] }:
                return Plot($"Plot({A(0)}, {Num(Ex(lim[0]))}, {Num(Ex(lim[1]))})");
            case "figure": if (n > 0) Warn("figure(n): Nummer wird nicht übernommen, jede figure ist ein neues Fenster"); return Plot("Figure()");
            case "subplot" when n == 3: return Plot($"Subplot({Int(x[0])}, {Int(x[1])}, {Int(x[2])})");
            case "title" or "xlabel" or "ylabel" when n >= 1:
                if (n > 1) Warn($"{name}: weitere Angaben (Schrift, Interpreter) entfallen");
                return Plot($"{name switch { "title" => "Title", "xlabel" => "XLabel", _ => "YLabel" }}({Str(x[0])})");
            case "legend" when n >= 1:
                if (x[0].T == MT.StrArr) return Plot($"Legend({A(0)})");
                if (x.Any(v => v.T != MT.Str)) throw NT("legend mit anderen Angaben als Texten");
                var names = x.TakeWhile(v => !(v.C is "\"Location\"" or "\"location\"")).ToList();
                if (names.Count < n) Warn("legend: Location entfällt");
                return Plot($"Legend({string.Join(", ", names.Select(v => v.C))})");
            case "hold" or "grid" when n == 1 && x[0].T == MT.Str: return Plot($"{(name == "hold" ? "Hold" : "Grid")}({A(0)})");
            case "hold" or "grid" when n == 0: return Plot($"{(name == "hold" ? "Hold" : "Grid")}(true)");
            case "axis" when n == 1 && args[0] is MatrixE { Rows: [{ Count: 4 } lim4] }:
                return Plot($"Axis({string.Join(", ", lim4.Select(e => Num(Ex(e))))})");
            case "xlim" or "ylim" when n == 1 && args[0] is MatrixE { Rows: [{ Count: 2 } lim2] }:
                return Plot($"{(name == "xlim" ? "Xlim" : "Ylim")}({Num(Ex(lim2[0]))}, {Num(Ex(lim2[1]))})");
            case "close" or "clc" or "clear" or "clf" or "clearvars": return new R(Command(name, args.OfType<StrE>().Select(a => a.Value).ToList()), MT.Void);
            case "drawnow": return Plot("Drawnow()");
            case "ode45" or "ode23" or "ode15s" when n == 3 && x[0].T == MT.Func && x[0].Arity == 2 && x[2].T == MT.Num:
                throw NT($"{name} mit Rückgabe in eine Variable: [t, y] = {name}(…) verwenden");
        }
        throw NT($"{name}({string.Join(", ", x.Select(v => Cs(v.T)))}) hat keine Entsprechung in MatPerfekt");
    }

    /// <summary>plot(x, y), plot(y), plot(x, y, 'r--'), plot(x1, y1, x2, y2), Name-Wert-Paare</summary>
    private string PlotCall(string name, List<R> x)
    {
        var fn = name == "semilogx" ? "Semilogx" : "Plot";
        var series = new List<string>();
        int i = 0;
        while (i < x.Count)
        {
            if (x[i].T == MT.Str)
            {
                // Name-Wert-Paare (LineWidth, DisplayName …) bis zum Ende
                var dropped = new List<string>();
                for (int k = i; k < x.Count; k += 2) dropped.Add(x[k].C.Trim('"'));
                Warn($"{name}: Angaben {string.Join(", ", dropped)} entfallen");
                break;
            }
            if (i + 1 < x.Count && x[i + 1].T is MT.Vec or MT.Mat)
            {
                var style = i + 2 < x.Count && x[i + 2].T == MT.Str && LooksLikeStyle(x[i + 2].C) ? x[i + 2].C : null;
                series.Add(fn == "Semilogx" ? $"Semilogx({Vec(x[i])}, {Vec(x[i + 1])})" : $"Plot({Vec(x[i])}, {Vec(x[i + 1])}{(style != null ? ", null, " + style : "")})");
                if (style != null && fn == "Semilogx") Warn("semilogx: Linienstil entfällt");
                i += style != null ? 3 : 2;
            }
            else if (x[i].T is MT.Vec or MT.Mat)
            {
                var style = i + 1 < x.Count && x[i + 1].T == MT.Str && LooksLikeStyle(x[i + 1].C) ? x[i + 1].C : null;
                series.Add(style != null ? $"Plot({Vec(x[i])}, null, {style})" : $"Plot({Vec(x[i])})");
                i += style != null ? 2 : 1;
            }
            else throw NT($"{name} mit {Cs(x[i].T)}");
        }
        if (series.Count == 0) throw NT($"{name} ohne Daten");
        if (series.Count == 1) return series[0];
        Warn($"{name} mit mehreren Kurven: als einzelne Aufrufe mit Hold");
        return string.Join("; ", series.Select((s, k) => k == 1 ? "Hold(true); " + s : s)) + "; Hold(false)";
    }

    private static bool LooksLikeStyle(string quoted)
    {
        var s = quoted.Trim('"');
        return s.Length is > 0 and <= 4 && s.All(c => "rgbcmykw-:.o+*xsd^v<>ph".Contains(c));
    }
}
