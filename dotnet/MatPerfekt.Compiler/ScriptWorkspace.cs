using System.Reflection;
using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace MatPerfekt.Compiler;

// Gemeinsamer Workspace von Skripten und Command Window, wie in MATLAB: Variablen bleiben nach dem Lauf erhalten.
// Der nächste Lauf sieht sie als statische Felder der Klasse Program. Eigene Deklarationen des Skripts verdecken
// sie einfach, und die Positionen in Fehlermeldungen bleiben richtig.
public sealed partial class ScriptRunner
{
    /// <summary>Code: Typname für den nächsten Lauf; null, wenn der Typ im Skript selbst steht oder anonym ist (dann nur Anzeige).</summary>
    private sealed record Variable(string Type, string? Code, object? Value);
    private readonly Dictionary<string, Variable> variables = [];

    /// <summary>Vorsilbe für neue Werte eines Befehls: so darf "x = x + 0.5" den alten Wert lesen und den Typ ändern.</summary>
    private const string New = "__neu_";
    private static string PlainName(string name) => name.StartsWith(New) ? name[New.Length..] : name;

    /// <summary>Felder für alle Variablen des Workspace, die im Skript vorkommen. all: für alle.</summary>
    private (string[] Names, SyntaxTree Tree) WorkspaceFields(SyntaxTree script, bool all = false)
    {
        var names = (all ? variables.Keys : Identifiers(script).Distinct())
            .Where(n => n != "Program" && variables.TryGetValue(n, out var v) && v.Code != null).ToArray();
        var code = names.Length == 0 ? "" : $"{(all ? "global using static Program; " : "")}partial class Program {{ {string.Join(" ", names.Select(n => $"public static {variables[n].Code} @{n};"))} }}";
        return (names, CSharpSyntaxTree.ParseText(code, ParseOptions, "Workspace.cs"));
    }

    /// <summary>Der Typ ist auch im nächsten Skript bekannt.</summary>
    private static bool Reusable(ITypeSymbol t, IAssemblySymbol script) => t switch
    {
        IArrayTypeSymbol a => Reusable(a.ElementType, script),
        INamedTypeSymbol n => !n.IsAnonymousType && !SymbolEqualityComparer.Default.Equals(n.ContainingAssembly, script)
            && n.TypeArguments.All(a => Reusable(a, script)) && (n.ContainingType == null || Reusable(n.ContainingType, script)),
        _ => t.TypeKind == TypeKind.Dynamic,
    };

    /// <summary>
    /// Load("datei"[, "a", "b"]) mit Text als Dateiname: Namen und Typen der Datei vorab als Variablen ohne Wert eintragen,
    /// damit das Skript sie gleich nutzen kann (als Felder wie der übrige Workspace). Antwort: eingetragene Namen mit dem
    /// alten Eintrag (null: gab es nicht). Fehlt die Datei, passiert nichts; dann meldet Load im Lauf den Fehler.
    /// </summary>
    private Dictionary<string, Variable?> DeclareLoads(string source, Func<string, string, string> host)
    {
        var result = new Dictionary<string, Variable?>();
        if (!source.Contains("Load", StringComparison.Ordinal)) return result;
        var calls = CSharpSyntaxTree.ParseText(source, ParseOptions).GetRoot().DescendantNodes().OfType<InvocationExpressionSyntax>()
            .Where(c => c.Expression is IdentifierNameSyntax { Identifier.ValueText: "Load" } or MemberAccessExpressionSyntax { Name.Identifier.ValueText: "Load", Expression: IdentifierNameSyntax { Identifier.ValueText: "Script" } }
                && c.ArgumentList.Arguments.Count > 0 && c.ArgumentList.Arguments.All(a => a.Expression is LiteralExpressionSyntax { RawKind: (int)SyntaxKind.StringLiteralExpression }))
            .Select(c => c.ArgumentList.Arguments.Select(a => ((LiteralExpressionSyntax)a.Expression).Token.ValueText).ToArray()).ToArray();
        if (calls.Length == 0) return result;
        var api = Api().Asm;
        api.GetType("MatPerfekt.Scripting.Host")!.GetField("Call")!.SetValue(null, host);
        var peek = api.GetType("MatPerfekt.Scripting.Script")!.GetMethod("LoadPeek")!;
        foreach (var args in calls)
        {
            List<(string Name, string Type, string Code)> list;
            try { list = (List<(string, string, string)>)peek.Invoke(null, [args[0], args[1..]])!; }
            catch (TargetInvocationException) { continue; }
            foreach (var (name, type, code) in list)
            {
                if (SyntaxFacts.GetKeywordKind(name) != SyntaxKind.None || !SyntaxFacts.IsValidIdentifier(name)) continue;
                if (variables.TryGetValue(name, out var old) && old.Code == code) continue; // gleicher Typ: das Feld gibt es schon
                if (!result.ContainsKey(name)) result[name] = old;
                variables[name] = new Variable(type, code, null);
            }
        }
        return result;
    }

    /// <summary>Nach dem Lauf: vorab eingetragene Variablen, die Load nicht gesetzt hat (Fehler davor), wieder wie vorher.</summary>
    private void ForgetUnloaded(Dictionary<string, Variable?> pending, Func<string, string, string> host)
    {
        bool changed = false;
        foreach (var (name, old) in pending)
        {
            if (!variables.TryGetValue(name, out var v) || v.Value != null) continue;
            if (old == null) variables.Remove(name); else variables[name] = old;
            changed = true;
        }
        if (changed) Report(host);
    }

    /// <summary>Meldet alle Variablen an die Web-App.</summary>
    public void Report(Func<string, string, string> host)
    {
        Api().Asm.GetType("MatPerfekt.Scripting.Host")!.GetField("Call")!.SetValue(null, host);
        List<(string, string, object?)> list = [.. variables.Select(v => (v.Key, v.Value.Type, v.Value.Value))];
        if (list.Count == 0 && !reported) return;
        reported = true;
        try { Api().Asm.GetType("MatPerfekt.Scripting.Workspace")!.GetMethod("Report")!.Invoke(null, [list]); }
        catch (TargetInvocationException e) { Print(host, $"Workspace: {e.InnerException?.Message}"); }
    }
    private bool reported;

    private static void Print(Func<string, string, string> host, string text) =>
        host("print", System.Text.Json.JsonSerializer.Serialize(text, ScriptJson.Default.String));

    /// <summary>
    /// Befehl aus dem Command Window: C#-Anweisungen oder ein Ausdruck. Ohne Semikolon am Ende erscheint der Wert
    /// ("ans = …"). Neue Variablen brauchen kein "var". Dazu clear, who und whos wie in MATLAB.
    /// </summary>
    public ScriptResult Command(string source, Func<string, string, string> host)
    {
        var text = source.Trim();
        if (BuiltIn(text, host)) return new ScriptResult(true, [], null, -1, 0, 0);
        if (CommandSyntax(text) is { } call) return Command(call, host);

        // Erst als Ausdruck lesen: als Anweisung wäre "A * B;" die Deklaration eines Zeigers
        var expression = SyntaxFactory.ParseExpression(text.TrimEnd(';', ' ', '\t', '\r', '\n'), options: ParseOptions);
        if (!expression.ContainsDiagnostics) return Evaluate("", expression, text.EndsWith(';'), host);

        // Mehrere Anweisungen: nur die letzte kann ohne Semikolon stehen. Mit Semikolon folgt hier eine leere Anweisung.
        var closed = text + "\n;";
        var root = CSharpSyntaxTree.ParseText(closed, ParseOptions).GetCompilationUnitRoot();
        if (root.ContainsDiagnostics && Lines(text) is { Length: > 1 } lines)
        {
            var r = Command(lines[0], host);
            foreach (var line in lines.Skip(1)) if (r.Success) r = Command(line, host);
            return r;
        }
        var last = root.Members.LastOrDefault() as GlobalStatementSyntax;
        return last?.Statement switch
        {
            ExpressionStatementSyntax s => Evaluate(text[..s.SpanStart], s.Expression, false, host),
            LocalDeclarationStatementSyntax d => Run(Declare(closed), host, [.. d.Declaration.Variables.Select(v => v.Identifier.ValueText)]),
            _ => Run(Declare(text), host),
        };
    }

    private ScriptResult Evaluate(string before, ExpressionSyntax e, bool quiet, Func<string, string, string> host)
    {
        ScriptResult Go(string code, params string[] echo) => Run(Declare(before) + code, host, quiet ? [] : echo);
        switch (e)
        {
            case AssignmentExpressionSyntax { RawKind: (int)SyntaxKind.SimpleAssignmentExpression, Left: IdentifierNameSyntax x } a when before == "":
                return Go($"{TypeFor(a.Right)} {New}{x.Identifier.ValueText} = {a.Right};", x.Identifier.ValueText);
            case AssignmentExpressionSyntax a:
                return Run(Declare($"{before}{e};"), host, quiet ? [] : Targets(a.Left));
            case PostfixUnaryExpressionSyntax { Operand: IdentifierNameSyntax x, RawKind: not (int)SyntaxKind.SuppressNullableWarningExpression }:
                return Go($"{e};", x.Identifier.ValueText);
            case IdentifierNameSyntax x when variables.TryGetValue(x.Identifier.ValueText, out var v) && v.Code != null:
                return Go("{ }", x.Identifier.ValueText); // nur ausgeben
        }
        // save und load wie in MATLAB ohne ans
        if (e is InvocationExpressionSyntax { Expression: IdentifierNameSyntax { Identifier.ValueText: "Save" or "Load" } }) return Go($"{e};");
        var r = Go($"{TypeFor(e)} {New}ans = {e};", "ans");
        // CS0815: liefert nichts (Plot, Print …), also nur ausführen
        return r.Diagnostics.Any(d => d.Id == "CS0815") ? Go($"{e};") : r;
    }

    /// <summary>"A = [[1, 2], [3, 4]]" ist ohne Typangabe eine Matrix.</summary>
    private static string TypeFor(ExpressionSyntax value) => value is CollectionExpressionSyntax ? "Matrix" : "var";

    /// <summary>Befehle ohne Semikolon, einer je Zeile. Offene Klammern halten Zeilen zusammen.</summary>
    private static string[] Lines(string text)
    {
        var parts = new List<string>();
        int depth = 0, from = 0, end = 0;
        foreach (var t in SyntaxFactory.ParseTokens(text).TakeWhile(t => !t.IsKind(SyntaxKind.EndOfFileToken)))
        {
            if (depth == 0 && end > from && text.AsSpan(end, t.SpanStart - end).Contains('\n')) { parts.Add(text[from..end]); from = t.SpanStart; }
            depth += t.Text is "(" or "[" or "{" ? 1 : t.Text is ")" or "]" or "}" ? -1 : 0;
            end = t.Span.End;
        }
        return [.. parts, text[from..]];
    }

    private static string[] Targets(ExpressionSyntax left) => left switch
    {
        IdentifierNameSyntax x => [x.Identifier.ValueText],
        TupleExpressionSyntax t when t.Arguments.All(a => a.Expression is IdentifierNameSyntax) => [.. t.Arguments.SelectMany(a => Targets(a.Expression))],
        _ => [],
    };

    /// <summary>Setzt "var" vor Zuweisungen, deren Ziele vorher nicht vorkommen.</summary>
    private static string Declare(string text)
    {
        var root = CSharpSyntaxTree.ParseText(text, ParseOptions).GetCompilationUnitRoot();
        foreach (var s in root.Members.OfType<GlobalStatementSyntax>().Select(g => g.Statement).OfType<ExpressionStatementSyntax>().Reverse())
        {
            if (s.Expression is not AssignmentExpressionSyntax { RawKind: (int)SyntaxKind.SimpleAssignmentExpression } a) continue;
            var names = Targets(a.Left);
            var used = root.DescendantTokens().TakeWhile(t => t.SpanStart < s.SpanStart).Concat(a.Right.DescendantTokens()).Select(t => t.ValueText);
            if (names.Length > 0 && !used.Intersect(names).Any()) text = text.Insert(s.SpanStart, TypeFor(a.Right) + " ");
        }
        return text;
    }

    [GeneratedRegex(@"^(clear|clearvars|who|whos)((?:\s+\w+)*)\s*;?$")]
    private static partial Regex BuiltInCommand();

    private bool BuiltIn(string text, Func<string, string, string> host)
    {
        var m = BuiltInCommand().Match(text);
        if (!m.Success) return false;
        var args = m.Groups[2].Value.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        if (m.Groups[1].Value.StartsWith("clear"))
        {
            if (args is [] or ["all"]) variables.Clear();
            else
            {
                // Neu aufbauen: Sonst setzt das Dictionary spätere Variablen auf die freien Plätze, und die Reihenfolge stimmt nicht mehr
                KeyValuePair<string, Variable>[] keep = [.. variables.Where(v => !args.Contains(v.Key))];
                variables.Clear();
                foreach (var (name, v) in keep) variables[name] = v;
            }
            Report(host);
        }
        else
        {
            var shown = variables.Where(v => args.Length == 0 || args.Contains(v.Key)).ToArray();
            if (shown.Length == 0) Print(host, "Keine Variablen");
            else if (m.Groups[1].Value == "who") Print(host, "Variablen: " + string.Join("  ", shown.Select(v => v.Key)));
            else foreach (var v in shown) Print(host, $"{v.Key.PadRight(shown.Max(x => x.Key.Length))}  {v.Value.Type}");
        }
        return true;
    }

    [GeneratedRegex(@"^([A-Za-z]\w*)((?:[ \t]+[A-Za-z0-9_.\-]+)*)[ \t]*;?$")]
    private static partial Regex CommandForm();

    /// <summary>Befehle ohne Argument, die in MATLAB meist so geschrieben werden</summary>
    private static bool ParamsOfText(ParameterInfo q) => q.ParameterType == typeof(string[]) && q.GetCustomAttributes(typeof(ParamArrayAttribute), false).Length > 0;

    private static readonly Dictionary<string, string> Bare = new()
    {
        ["hold"] = "Hold();", ["grid"] = "Grid();", ["figure"] = "Figure();", ["format"] = "NumberFormat();", ["legend"] = "Legend(true);",
    };

    /// <summary>
    /// Befehlsform wie in MATLAB: "hold on", "axis tight", "format long", "xlabel Zeit" wird zu Hold("on"), Axis("tight") …
    /// Die Wörter nach dem Befehl sind Texte. Gilt nur, wenn das erste Wort keine Variable ist, die Skript-API eine Funktion
    /// dieses Namens (Groß-/Kleinschreibung egal) mit so vielen Text-Parametern hat und ein Argument mit einem Buchstaben,
    /// einer Ziffer oder "-" beginnt; "x - 1" bleibt also ein Ausdruck, wenn x eine Variable ist.
    /// </summary>
    private string? CommandSyntax(string text)
    {
        var m = CommandForm().Match(text);
        if (!m.Success) return null;
        string word = m.Groups[1].Value;
        if (variables.ContainsKey(word)) return null;
        var args = m.Groups[2].Value.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        if (args.Length == 0) return Bare.TryGetValue(word, out var bare) ? bare : null;
        string name = word.ToLowerInvariant() switch { "format" => "NumberFormat", _ => word };
        var script = Api().Asm.GetType("MatPerfekt.Scripting.Script");
        var fits = script?.GetMethods(BindingFlags.Public | BindingFlags.Static).Where(x => string.Equals(x.Name, name, StringComparison.OrdinalIgnoreCase)
            && x.GetParameters() is var p && (p.Length >= args.Length && p.Take(args.Length).All(q => q.ParameterType == typeof(string)) && p.Skip(args.Length).All(q => q.IsOptional || ParamsOfText(q))
                || p is [{ ParameterType: var t }] && t == typeof(string[])
                // "load dryer u2 y2": Load(string file, params string[] names)
                || p.Length >= 1 && ParamsOfText(p[^1]) && args.Length >= p.Length - 1 && p[..^1].All(q => q.ParameterType == typeof(string)))).ToArray();
        if (fits is not { Length: > 0 }) return null;
        return $"{fits[0].Name}({string.Join(", ", args.Select(a => SymbolDisplay.FormatLiteral(a, true)))});";
    }
}
