using System.Reflection;
using System.Text.Json;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;

namespace MatPerfekt.Compiler;

/// <summary>Wert eines Blockparameters: Zahl (ein Element, Scalar) oder Vektor, sonst Error.</summary>
public sealed record ParameterValue(double[]? Value, bool Scalar, string? Error);

// Ausdrücke in Blockparametern ("c1", "2*K", "[1 2*w0 w0^2]"), berechnet mit den Variablen des Workspace.
public sealed partial class ScriptRunner
{
    /// <summary>Während eines Laufs: überträgt den aktuellen Stand der Variablen in den Workspace.</summary>
    private Action? sync;
    /// <summary>Während eines Laufs: Variable, die das Skript gerade benutzt, neu setzen.</summary>
    private Action<string>? assigned;
    private (string Key, Type? Type, string?[] Errors) compiled = ("", null, []);

    public ParameterValue[] Evaluate(string[] expressions)
    {
        sync?.Invoke();
        var trees = expressions.Select((e, i) => CSharpSyntaxTree.ParseText(
            $"partial class Parameter {{ public static object V{i}() => (\n{Translate(e)}\n); }}", ParseOptions, $"{i}")).ToArray();
        // Sim("modell", ("Kp", 3)): Variablen, die nur für diesen Lauf gelten (Script.SimVariables)
        var overrides = Api().Asm.GetType("MatPerfekt.Scripting.Script")!.GetField("SimVariables", BindingFlags.NonPublic | BindingFlags.Static)!.GetValue(null) as Dictionary<string, object>;
        Variable? Lookup(string n) => overrides != null && overrides.TryGetValue(n, out var o) && o != null ? new Variable("", CodeOf(o.GetType()), o)
            : variables.TryGetValue(n, out var v) && v.Code != null ? v : null;
        var names = trees.SelectMany(t => Identifiers(t)).Distinct().Where(n => Lookup(n) != null).ToArray();
        var fields = $"partial class Parameter {{ {string.Join(" ", names.Select(n => $"public static {Lookup(n)!.Code} @{n};"))} }}";

        // Gleiche Ausdrücke mit anderen Werten (Parameterstudie): nicht noch einmal übersetzen
        var key = fields + string.Join("\n", expressions);
        if (compiled.Key != key)
        {
            var errors = new string?[expressions.Length];
            for (int i = 0; i < trees.Length; i++)
                if (trees[i].GetDiagnostics().FirstOrDefault(d => d.Severity == DiagnosticSeverity.Error) is { } d) errors[i] = d.GetMessage();
            CSharpCompilation Compile() => CSharpCompilation.Create($"MatPerfekt.Parameter{++generation}",
                [GlobalUsingsTree, CSharpSyntaxTree.ParseText(fields, ParseOptions), .. trees.Where((_, i) => errors[i] == null)],
                [.. BlockCompiler.References, .. Api().Refs],
                new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary, nullableContextOptions: NullableContextOptions.Disable, concurrentBuild: false));
            foreach (var d in Compile().GetDiagnostics().Where(d => d.Severity == DiagnosticSeverity.Error))
                if (int.TryParse(d.Location.SourceTree?.FilePath, out var i)) errors[i] ??= d.Id == "CS0103" ? $"Variable {d.Location.SourceTree!.GetText().ToString(d.Location.SourceSpan)} ist nicht definiert" : d.GetMessage();
            var pe = new MemoryStream();
            var emit = Compile().Emit(pe);
            if (!emit.Success) throw new InvalidOperationException(string.Join("; ", emit.Diagnostics.Select(d => d.ToString())));
            compiled = (key, Assembly.Load(pe.ToArray()).GetType("Parameter")!, errors);
        }

        var type = compiled.Type!;
        foreach (var n in names) type.GetField(n)!.SetValue(null, Lookup(n)!.Value);
        var convert = Api().Asm.GetType("MatPerfekt.Scripting.Workspace")!.GetMethod("Numbers")!;
        return [.. expressions.Select((_, i) =>
        {
            if (compiled.Errors[i] is { } error) return new ParameterValue(null, false, error);
            try
            {
                var v = convert.Invoke(null, [type.GetMethod($"V{i}")!.Invoke(null, null)]);
                double[] a = v is double d ? [d] : (double[])v!;
                if (a.Length == 0) return new ParameterValue(null, false, "ist ein leerer Vektor");
                return a.Any(double.IsNaN) ? new ParameterValue(null, false, "ergibt keine Zahl (NaN)") : new ParameterValue(a, v is double, null);
            }
            catch (TargetInvocationException e) { return new ParameterValue(null, false, e.InnerException!.Message); }
        })];
    }

    /// <summary>Typname im Quelltext für den Wert einer Variablen nur für einen Lauf</summary>
    private static string CodeOf(Type t) =>
        t.IsArray && t.GetArrayRank() == 1 ? CodeOf(t.GetElementType()!) + "[]"
        : t.IsGenericType || t.IsArray || t.FullName == null || !t.IsPublic && !t.IsNestedPublic ? "object"
        : "global::" + t.FullName.Replace('+', '.');

    private static IEnumerable<string> Identifiers(SyntaxTree t) =>
        t.GetRoot().DescendantTokens().Where(x => x.IsKind(SyntaxKind.IdentifierToken)).Select(x => x.ValueText);

    /// <summary>Signal aus der Simulation (Block "To Workspace") als Zeitreihe speichern.</summary>
    public void SetSeries(string name, double[] t, double[] y)
    {
        var type = Api().Asm.GetType("MatPerfekt.Scripting.TimeSeries")!;
        Assign(name, Activator.CreateInstance(type, t, y)!);
    }

    /// <summary>
    /// Variablen aus einem Tutorial übernehmen (JSON von CompiledScript.Conserve, web/src/tutorial/handover.ts).
    /// Gleichnamige Variablen werden ersetzt. Antwort: die Namen.
    /// </summary>
    public string[] Restore(string json)
    {
        var list = (List<(string Name, string Type, string Code, object Value)>)Api().Asm.GetType("MatPerfekt.Scripting.Workspace")!.GetMethod("Restore")!.Invoke(null, [json])!;
        foreach (var (name, type, code, value) in list) variables[name] = new Variable(type, code, value);
        return [.. list.Select(v => v.Name)];
    }

    /// <summary>Variable aus der API setzen (To Workspace, Apps, Load): Typ zur Anzeige wie im Quelltext, für den nächsten Lauf als Code</summary>
    private void Assign(string name, object value)
    {
        if (value == null) return;
        var type = (string)Api().Asm.GetType("MatPerfekt.Scripting.Workspace")!.GetMethod("TypeName", [typeof(object)])!.Invoke(null, [value])!;
        variables[name] = new Variable(type, CodeOf(value.GetType()), value);
        assigned?.Invoke(name);
    }

    /// <summary>Endzustand einer Simulation (SimState als JSON) als Variable speichern.</summary>
    public void SetState(string name, string json) =>
        Assign(name, Activator.CreateInstance(Api().Asm.GetType("MatPerfekt.Scripting.SimState")!, json)!);

    /// <summary>JSON eines SimState aus dem Workspace (Anfangszustand eines Modells).</summary>
    public string GetState(string name)
    {
        if (!variables.TryGetValue(name, out var v) || v.Value == null) throw new ArgumentException($"Anfangszustand: Variable {name} gibt es im Workspace nicht. Erst einen Lauf mit „Endzustand speichern“ rechnen.");
        if (v.Value.GetType().FullName != "MatPerfekt.Scripting.SimState") throw new ArgumentException($"Anfangszustand: {name} ist kein Simulationszustand (SimState), sondern {v.Value.GetType().Name}");
        return (string)v.Value.GetType().GetProperty("Json")!.GetValue(v.Value)!;
    }

    /// <summary>MATLAB-Schreibweisen in C#: Vektoren "[1 2*w0]", Potenz "w0^2". Und 1/2 ist 0.5.</summary>
    private static string Translate(string text)
    {
        var tokens = SyntaxFactory.ParseTokens(text).Where(t => !t.IsKind(SyntaxKind.EndOfFileToken)).ToList();
        var words = tokens.Select(t => t.Text).ToList();
        if (words.Count == 0 || words[0] != "[" || Partner(words, 0) != words.Count - 1) return Formula(words);

        var items = new List<List<string>> { new() };
        int depth = 0;
        for (int i = 1; i < words.Count - 1; i++)
        {
            var w = words[i];
            if (depth == 0 && w is "," or ";") { items.Add([]); continue; }
            bool space = i > 1 && (tokens[i - 1].HasTrailingTrivia || tokens[i].HasLeadingTrivia);
            // "[1 -2]" sind zwei Werte, "[1 - 2]" und "[1-2]" einer
            bool starts = Operand(w) || w == "(" || (w is "+" or "-" && !tokens[i].HasTrailingTrivia);
            if (depth == 0 && space && starts && (Operand(words[i - 1]) || words[i - 1] is ")" or "]")) items.Add([]);
            depth += w is "(" or "[" ? 1 : w is ")" or "]" ? -1 : 0;
            items[^1].Add(w);
        }
        return $"new double[] {{ {string.Join(", ", items.Where(x => x.Count > 0).Select(Formula))} }}";
    }

    private static bool Operand(string w) => char.IsLetterOrDigit(w[0]) || w[0] is '_' or '@' or '.' && w.Length > 1;

    /// <summary>Stelle der zugehörigen Klammer, sonst -1.</summary>
    private static int Partner(List<string> w, int i)
    {
        int step = w[i] is "(" or "[" ? 1 : -1, depth = 0;
        for (; i >= 0 && i < w.Count; i += step)
        {
            depth += w[i] is "(" or "[" ? step : w[i] is ")" or "]" ? -step : 0;
            if (depth == 0) return i;
        }
        return -1;
    }

    private static string Formula(List<string> w)
    {
        w = [.. w];
        for (int i = 1; i < w.Count - 1; i++)
            if (w[i] == "/")
                foreach (var k in new[] { i - 1, i + 1 }) if (w[k].All(char.IsAsciiDigit)) w[k] += "d";

        for (int i; (i = w.IndexOf("^")) >= 0;)
        {
            int a = i - 1, b = i + 1;
            while (b < w.Count && w[b] is "-" or "+") b++;
            if (a < 0 || b >= w.Count) break;
            // Basis: Name, Zahl, Klammer, Aufruf f(x), Zugriff a.b oder a[0]
            for (; ; )
            {
                if (w[a] is ")" or "]")
                {
                    if ((a = Partner(w, a)) < 0) return string.Join(" ", w);
                    if (a == 0 || !(Operand(w[a - 1]) || w[a - 1] is ")" or "]")) break;
                    a--;
                }
                else if (a > 1 && w[a - 1] == ".") a -= 2;
                else break;
            }
            if (w[b] == "(" && (b = Partner(w, b)) < 0) return string.Join(" ", w);
            while (b + 1 < w.Count)
            {
                if (w[b + 1] is "(" or "[") { if ((b = Partner(w, b + 1)) < 0) return string.Join(" ", w); }
                else if (w[b + 1] == "." && b + 2 < w.Count) b += 2;
                else break;
            }
            var power = $"Pow({string.Join(" ", w[a..i])}, {string.Join(" ", w[(i + 1)..(b + 1)])})";
            w.RemoveRange(a, b + 1 - a);
            w.Insert(a, power);
        }
        return string.Join(" ", w);
    }
}
