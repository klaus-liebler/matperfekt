using System.Diagnostics;
using System.Reflection;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace MatPerfekt.Compiler;

/// <summary>Ergebnis eines Skriptlaufs. Ausgaben und Plots laufen während des Laufs über den Host.</summary>
public sealed record ScriptResult(bool Success, Diagnostic[] Diagnostics, string? Error, int ErrorLine, double CompileMs, double RunMs, string? Detail = null);

/// <summary>
/// Übersetzt ein C#-Skript (Top-Level-Anweisungen, wie ein MATLAB-Skript) mit Roslyn und führt es aus.
/// Alle Aufrufe in die Web-App (Simulieren, Plotten, Ausgabe) gehen über host(op, json) → json.
/// </summary>
public sealed partial class ScriptRunner
{
    public const string ScriptFile = "Skript.cs";
    private const string ApiAssemblyName = "MatPerfekt.ScriptApi";
    private const string GlobalUsings = """
        global using System;
        global using System.Collections.Generic;
        global using System.Linq;
        global using System.Numerics;
        global using MatPerfekt.Scripting;
        global using static System.Math;
        global using static MatPerfekt.Scripting.Script;
        """;
    private static readonly CSharpParseOptions ParseOptions = new(LanguageVersion.Latest);
    private static readonly SyntaxTree GlobalUsingsTree = CSharpSyntaxTree.ParseText(GlobalUsings, ParseOptions, "GlobalUsings.cs");
    private int generation;

    /// <summary>
    /// Die Skript-API (Matrizen, Regelungstechnik, Plots …) ist beim Bauen übersetzt (Projekt MatPerfekt.ScriptApi) und hier
    /// eingebettet: einmal pro Sitzung laden. Skripte referenzieren sie nur, so bleibt jede Skript-Kompilierung klein.
    /// Früher übersetzte Roslyn die API beim ersten Skript im Browser, das kostete etwa 11 s.
    /// </summary>
    private static (MetadataReference[] Refs, Assembly Asm)? api;

    private static byte[] Resource(string name)
    {
        using var s = typeof(ScriptRunner).Assembly.GetManifestResourceStream(name) ?? throw new InvalidOperationException($"Ressource {name} fehlt");
        var bytes = new byte[s.Length];
        s.ReadExactly(bytes);
        return bytes;
    }

    private static (MetadataReference[] Refs, Assembly Asm) Api()
    {
        if (api is { } a) return a;
        var mathNet = Resource("MathNet.Numerics.dll");
        var (mathNetAsm, mathNetRef) = (Assembly.Load(mathNet), MetadataReference.CreateFromImage(mathNet));
        mathNetAsm.GetType("MathNet.Numerics.Control")!.GetMethod("UseSingleThread")!.Invoke(null, null); // keine Threads im Browser
        var image = Resource(ApiAssemblyName + ".dll");
        // Skript-Assemblies verweisen per Name auf die API: beim Laden auf die schon geladene umleiten.
        AppDomain.CurrentDomain.AssemblyResolve += (_, e) => new AssemblyName(e.Name).Name switch { ApiAssemblyName => apiAsm, "MathNet.Numerics" => mathNetAsm, _ => null };
        var asm = apiAsm = Assembly.Load(image);
        api = ([MetadataReference.CreateFromImage(image, documentation: new ApiDocs(Resource(ApiAssemblyName + ".xml"))), mathNetRef], asm);
        return api.Value;
    }
    private static Assembly? apiAsm;

    private CSharpCompilation CreateCompilation(SyntaxTree script, SyntaxTree workspace, string? name = null) => CSharpCompilation.Create(
        name ?? $"MatPerfekt.Script{++generation}",
        [script, GlobalUsingsTree, workspace],
        [.. BlockCompiler.References, .. Api().Refs],
        new CSharpCompilationOptions(OutputKind.ConsoleApplication,
            optimizationLevel: OptimizationLevel.Release,
            nullableContextOptions: NullableContextOptions.Disable,
            concurrentBuild: false)); // keine Threads im Browser

    private (SyntaxTree Tree, string[] Fields, SyntaxTree FieldsTree, CSharpCompilation Compilation, Diagnostic[] Diagnostics) Analyze(string source)
    {
        while (true)
        {
            var tree = CSharpSyntaxTree.ParseText(source, ParseOptions, ScriptFile);
            var (fields, fieldsTree) = WorkspaceFields(tree);
            var compilation = CreateCompilation(tree, fieldsTree);
            var found = compilation.GetDiagnostics()
                .Where(d => d.Severity == DiagnosticSeverity.Error || (d.Severity == DiagnosticSeverity.Warning && d.Location.SourceTree?.FilePath == ScriptFile)).ToArray();
            var better = MatlabNames(source, compilation, tree, found);
            if (better == source) return (tree, fields, fieldsTree, compilation, [.. found.Select(d => BlockCompiler.ToDiagnostic(d, ScriptFile))]);
            source = better;
        }
    }

    /// <summary>Unbekannte Funktionen wie inv(A) und sin(x) schreibt C# groß. Die Länge bleibt gleich, also auch jede Position.</summary>
    private static string MatlabNames(string source, CSharpCompilation compilation, SyntaxTree tree, IEnumerable<Microsoft.CodeAnalysis.Diagnostic> found)
    {
        foreach (var d in found.Where(d => d.Id == "CS0103" && d.Location.SourceTree == tree))
        {
            if (tree.GetRoot().FindNode(d.Location.SourceSpan, getInnermostNodeForTie: true) is not IdentifierNameSyntax x) continue;
            var (name, call) = (x.Identifier.Text, x.Parent is InvocationExpressionSyntax i && i.Expression == x);
            var known = new[] { "MatPerfekt.Scripting.Script", "System.Math" }.SelectMany(t => compilation.GetTypeByMetadataName(t)!.GetMembers())
                .FirstOrDefault(s => s.Name.Equals(name, StringComparison.OrdinalIgnoreCase) && (call ? s is IMethodSymbol : s.Name == "PI"));
            if (known != null) source = source.Remove(x.SpanStart, name.Length).Insert(x.SpanStart, known.Name);
        }
        return source;
    }

    private static bool Empty(Diagnostic d) => d.Id is "CS5001" or "CS8937";

    /// <summary>Code-Analyse beim Tippen: nur prüfen, nicht ausführen.</summary>
    /// <summary>Neuer Versuch: Bedienelemente und Rückrufe (Interact, Live) des vorigen Skripts vergessen.</summary>
    public void ResetUi() => Api().Asm.GetType("MatPerfekt.Scripting.Ui")!.GetMethod("Reset")!.Invoke(null, null);

    /// <summary>
    /// Bedienung aus der Oberfläche (Regler, Taster, Takt) an Interact/Live des zuletzt gelaufenen Skripts.
    /// Antwort: null oder Fehlermeldung. Ausgaben (Print) gehen wie bei Skripten an host.
    /// </summary>
    public string? Dispatch(string json, Func<string, string, string> host)
    {
        var hostType = Api().Asm.GetType("MatPerfekt.Scripting.Host")!;
        hostType.GetField("Call")!.SetValue(null, host);
        var oldOut = Console.Out;
        var oldCulture = System.Globalization.CultureInfo.CurrentCulture;
        System.Globalization.CultureInfo.CurrentCulture = System.Globalization.CultureInfo.InvariantCulture;
        using var writer = new HostWriter(host);
        Console.SetOut(writer);
        try { return (string?)Api().Asm.GetType("MatPerfekt.Scripting.Ui")!.GetMethod("Dispatch")!.Invoke(null, [json]); }
        catch (TargetInvocationException tie) when (tie.InnerException is { } ex) { return $"{ex.GetType().Name}: {ex.Message}"; }
        finally
        {
            writer.Flush();
            Console.SetOut(oldOut);
            System.Globalization.CultureInfo.CurrentCulture = oldCulture;
        }
    }

    public ScriptResult Check(string source)
    {
        var sw = Stopwatch.StartNew();
        // Ein Skript nur aus Kommentaren ist kein Fehler (CS5001: kein Einstiegspunkt, CS8937: nur leere Anweisungen)
        var found = Analyze(source).Diagnostics.Where(d => !Empty(d)).ToArray();
        return new ScriptResult(!found.Any(d => d.Severity == "error"), found, null, -1, sw.Elapsed.TotalMilliseconds, 0);
    }

    /// <summary>"Run and Time": führt das Skript aus und meldet über host("profile") die Zeit je Zeile.</summary>
    public ScriptResult Profile(string source, Func<string, string, string> host)
    {
        profiling = true;
        try { return Run(source, host); }
        finally { profiling = false; }
    }
    private bool profiling;

    /// <summary>Führt ein Skript im gemeinsamen Workspace aus. echo: diese Variablen danach ausgeben.</summary>
    public ScriptResult Run(string source, Func<string, string, string> host, params string[] echo)
    {
        var sw = Stopwatch.StartNew();
        // Erst ohne Zeilenmarken prüfen: Meldungen mit den Positionen, die der Benutzer sieht.
        var (tree, fields, fieldsTree, original, diagnostics) = Analyze(source);
        var types = new Dictionary<string, Variable>();
        if (diagnostics.Any(Empty) && diagnostics.All(Empty)) return new ScriptResult(true, [], null, -1, sw.Elapsed.TotalMilliseconds, 0);
        if (diagnostics.Any(d => d.Severity == "error"))
            return new ScriptResult(false, diagnostics, null, -1, sw.Elapsed.TotalMilliseconds, 0);

        // Dann mit Zeilenmarken übersetzen. Ein PDB ginge auch, aber Roslyn berechnet dafür Prüfsummen in
        // Task.Run und wartet darauf, das blockiert in der single-threaded WebAssembly-Laufzeit.
        var pe = new MemoryStream();
        var emit = Emit(WatchableVariables(original.GetSemanticModel(tree), tree, types));
        // Lässt sich eine Variable wider Erwarten nicht beobachten, läuft das Skript ohne Workspace-Anzeige.
        if (!emit.Success) emit = Emit([]);
        Microsoft.CodeAnalysis.Emit.EmitResult Emit(Dictionary<int, List<StatementSyntax>> watches)
        {
            pe = new MemoryStream();
            return CreateCompilation(tree.WithRootAndOptions(new LineMarker(watches, profiling).Visit(tree.GetRoot())!, tree.Options), fieldsTree).Emit(pe);
        }
        var compileMs = sw.Elapsed.TotalMilliseconds;
        if (!emit.Success)
        {
            var internalErrors = emit.Diagnostics.Where(d => d.Severity == DiagnosticSeverity.Error).Select(d => d.ToString());
            return new ScriptResult(false, diagnostics, "Interner Fehler beim Übersetzen: " + string.Join("; ", internalErrors), -1, compileMs, 0);
        }

        return Execute(pe.ToArray(), fields, types, diagnostics, compileMs, host, echo);
    }

    /// <summary>Kennung der eingebetteten Skript-API. Vorübersetzte Skripte passen nur zu genau dieser API.</summary>
    public static string ApiVersion => Api().Asm.ManifestModule.ModuleVersionId.ToString();

    /// <summary>
    /// Übersetzt ein Skript im Voraus (z. B. Tutorial-Versuche beim Bündeln), mit Zeilenmarken für Fehlermeldungen,
    /// ohne Workspace. Ergebnis: Assembly oder null und die Meldungen.
    /// </summary>
    public static (byte[]? Image, Diagnostic[] Diagnostics) Precompile(string source, string name)
    {
        var runner = new ScriptRunner();
        var (tree, _, fieldsTree, _, diagnostics) = runner.Analyze(source);
        if (diagnostics.Any(d => d.Severity == "error")) return (null, diagnostics);
        using var pe = new MemoryStream();
        var emit = runner.CreateCompilation(tree.WithRootAndOptions(new LineMarker([], false).Visit(tree.GetRoot())!, tree.Options), fieldsTree, name).Emit(pe);
        return emit.Success ? (pe.ToArray(), diagnostics)
            : (null, [.. emit.Diagnostics.Where(d => d.Severity == DiagnosticSeverity.Error).Select(d => BlockCompiler.ToDiagnostic(d, ScriptFile))]);
    }

    /// <summary>Führt ein mit Precompile übersetztes Skript aus (ohne Roslyn-Übersetzung, ohne Workspace-Variablen).</summary>
    public ScriptResult RunCompiled(byte[] image, Func<string, string, string> host) => Execute(image, [], [], [], 0, host, []);

    private ScriptResult Execute(byte[] image, string[] fields, Dictionary<string, Variable> types, Diagnostic[] diagnostics, double compileMs, Func<string, string, string> host, string[] echo)
    {
        var sw = Stopwatch.StartNew();
        var asm = Assembly.Load(image);
        var hostType = Api().Asm.GetType("MatPerfekt.Scripting.Host")!;
        hostType.GetField("Call")!.SetValue(null, host);
        var lineField = hostType.GetField("Line")!;
        lineField.SetValue(null, -1);
        var profile = (SortedDictionary<int, (int Count, long Ticks)>)hostType.GetField("Profile")!.GetValue(null)!;
        profile.Clear();
        var workspace = Api().Asm.GetType("MatPerfekt.Scripting.Workspace")!;
        var watched = (List<(string Name, Func<object> Get)>)workspace.GetField("Watched")!.GetValue(null)!;
        watched.Clear();
        var entry = asm.EntryPoint ?? throw new InvalidOperationException("Skript hat keine Anweisungen");
        FieldInfo Field(string name) => entry.DeclaringType!.GetField(name)!;
        foreach (var name in fields) Field(name).SetValue(null, variables[name].Value);

        sync = StoreValues;
        assigned = name =>
        {
            // Benutzt das Skript die Variable schon mit anderem Typ, sieht erst der nächste Lauf den neuen Wert
            if (!fields.Contains(name)) return;
            if (Field(name).FieldType.IsInstanceOfType(variables[name].Value)) Field(name).SetValue(null, variables[name].Value);
            else fields = [.. fields.Where(f => f != name)];
        };
        workspace.GetField("Assign")!.SetValue(null, (Action<string, object>)Assign);

        var oldOut = Console.Out;
        var oldCulture = System.Globalization.CultureInfo.CurrentCulture;
        System.Globalization.CultureInfo.CurrentCulture = System.Globalization.CultureInfo.InvariantCulture; // 0.5 statt 0,5, wie in MATLAB
        using var writer = new HostWriter(host);
        Console.SetOut(writer);
        sw.Restart();
        try
        {
            entry.Invoke(null, entry.GetParameters().Length == 0 ? null : [Array.Empty<string>()]);
            writer.Flush();
            var runMs = sw.Elapsed.TotalMilliseconds;
            KeepVariables();
            foreach (var name in echo) if (variables.TryGetValue(name, out var v)) workspace.GetMethod("Echo")!.Invoke(null, [name, v.Value]);
            writer.Flush();
            return new ScriptResult(true, diagnostics, null, -1, compileMs, runMs);
        }
        catch (TargetInvocationException tie) when (tie.InnerException is { } ex)
        {
            writer.Flush();
            var (runMs, line) = (sw.Elapsed.TotalMilliseconds, (int)lineField.GetValue(null)!);
            KeepVariables(); // Werte zum Zeitpunkt des Fehlers
            return new ScriptResult(false, diagnostics, $"{ex.GetType().Name}: {ex.Message}", line, compileMs, runMs, ex.ToString());
        }
        finally
        {
            sync = null;
            assigned = null;
            Console.SetOut(oldOut);
            System.Globalization.CultureInfo.CurrentCulture = oldCulture;
        }

        void KeepVariables()
        {
            if (profiling)
            {
                hostType.GetMethod("Mark")!.Invoke(null, [-1]);
                host("profile", $"[{string.Join(",", profile.Select(p => FormattableString.Invariant($"[{p.Key},{p.Value.Count},{Stopwatch.GetElapsedTime(0, p.Value.Ticks).TotalMilliseconds}]")))}]");
            }
            StoreValues();
            watched.Clear(); // Werte des Laufs freigeben
            Report(host);
        }

        void StoreValues()
        {
            foreach (var name in fields) variables[name] = variables[name] with { Value = Field(name).GetValue(null) };
            foreach (var (name, get) in watched) variables[PlainName(name)] = types[name] with { Value = get() };
        }
    }

    /// <summary>
    /// Anweisungen "Workspace.Watch(…)" je Top-Level-Anweisung (Index in Members): für jede Variable hinter der
    /// ersten Anweisung, nach der sie sicher einen Wert hat. Die Closure liefert später den aktuellen Wert.
    /// </summary>
    private static Dictionary<int, List<StatementSyntax>> WatchableVariables(SemanticModel model, SyntaxTree tree, Dictionary<string, Variable> types)
    {
        var result = new Dictionary<int, List<StatementSyntax>>();
        var seen = new HashSet<ISymbol>(SymbolEqualityComparer.Default);
        var members = ((CompilationUnitSyntax)tree.GetRoot()).Members;
        for (int i = 0; i < members.Count; i++)
        {
            if (members[i] is not GlobalStatementSyntax { Statement: var s } || s is LocalFunctionStatementSyntax) continue;
            var flow = model.AnalyzeDataFlow(s);
            if (flow is not { Succeeded: true }) continue;
            foreach (var v in flow.AlwaysAssigned.OfType<ILocalSymbol>())
            {
                if (v.IsRef || v.Type.IsRefLikeType || v.Type.TypeKind is TypeKind.Pointer or TypeKind.FunctionPointer || !IsTopLevel(v) || !seen.Add(v)) continue;
                var id = SyntaxFacts.GetKeywordKind(v.Name) == SyntaxKind.None ? v.Name : "@" + v.Name;
                var type = v.Type.IsAnonymousType ? "anonym" : v.Type.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat);
                types[v.Name] = new Variable(type, Reusable(v.Type, model.Compilation.Assembly) ? v.Type.ToDisplayString(SymbolDisplayFormat.FullyQualifiedFormat) : null, null);
                if (!result.TryGetValue(i, out var list)) result[i] = list = [];
                list.Add(SyntaxFactory.ParseStatement($"global::MatPerfekt.Scripting.Workspace.Watched.Add(({SymbolDisplay.FormatLiteral(v.Name, true)}, () => {id}));"));
            }
        }
        return result;
    }

    /// <summary>Im ganzen Skript sichtbar, also nicht in einem Block, einer Schleife oder einem Lambda deklariert.</summary>
    private static bool IsTopLevel(ILocalSymbol v)
    {
        for (var n = v.DeclaringSyntaxReferences.FirstOrDefault()?.GetSyntax(); n != null; n = n.Parent)
        {
            if (n is GlobalStatementSyntax) return true;
            if (n is AnonymousFunctionExpressionSyntax or QueryExpressionSyntax or SwitchExpressionArmSyntax) return false;
            if (n is StatementSyntax and not (LocalDeclarationStatementSyntax or ExpressionStatementSyntax)) return false;
        }
        return false;
    }

    /// <summary>
    /// Setzt vor jede Anweisung des Skripts "Host.Line = zeile;". Bei einer Ausnahme steht dort die Zeile
    /// der zuletzt begonnenen Anweisung.
    /// </summary>
    private sealed class LineMarker(Dictionary<int, List<StatementSyntax>> watches, bool profiling) : CSharpSyntaxRewriter
    {
        private StatementSyntax Mark(SyntaxNode s)
        {
            var line = s.GetLocation().GetLineSpan().StartLinePosition.Line;
            return SyntaxFactory.ParseStatement($"global::MatPerfekt.Scripting.Host.{(profiling ? $"Mark({line})" : $"Line = {line}")};");
        }

        private static bool Markable(StatementSyntax s) => s is not LocalFunctionStatementSyntax and not BlockSyntax;

        /// <summary>Rümpfe ohne geschweifte Klammern: "if (x) f();" wird zu "if (x) { Marke; f(); }".</summary>
        public override SyntaxNode? Visit(SyntaxNode? node)
        {
            var visited = base.Visit(node);
            return node is StatementSyntax s and not BlockSyntax && visited is StatementSyntax v
                && node.Parent is ForStatementSyntax or CommonForEachStatementSyntax or WhileStatementSyntax or DoStatementSyntax
                    or IfStatementSyntax or ElseClauseSyntax or UsingStatementSyntax or LockStatementSyntax
                ? SyntaxFactory.Block(Mark(s), v) : visited;
        }

        public override SyntaxNode? VisitBlock(BlockSyntax node)
        {
            var visited = (BlockSyntax)base.VisitBlock(node)!;
            var list = new List<StatementSyntax>();
            for (int i = 0; i < node.Statements.Count; i++)
            {
                if (Markable(node.Statements[i])) list.Add(Mark(node.Statements[i]));
                list.Add(visited.Statements[i]);
            }
            return visited.WithStatements(SyntaxFactory.List(list));
        }

        public override SyntaxNode? VisitCompilationUnit(CompilationUnitSyntax node)
        {
            var visited = (CompilationUnitSyntax)base.VisitCompilationUnit(node)!;
            var list = new List<MemberDeclarationSyntax>();
            for (int i = 0; i < node.Members.Count; i++)
            {
                if (node.Members[i] is GlobalStatementSyntax g && Markable(g.Statement)) list.Add(SyntaxFactory.GlobalStatement(Mark(g)));
                list.Add(visited.Members[i]);
                if (watches.TryGetValue(i, out var w)) list.AddRange(w.Select(SyntaxFactory.GlobalStatement));
            }
            return visited.WithMembers(SyntaxFactory.List(list));
        }
    }

    /// <summary>Leitet Console.Write zeilenweise als "print" an den Host weiter.</summary>
    private sealed class HostWriter(Func<string, string, string> host) : TextWriter
    {
        private readonly System.Text.StringBuilder line = new();
        public override System.Text.Encoding Encoding => System.Text.Encoding.UTF8;
        public override void Write(char value)
        {
            if (value == '\n') { Send(); return; }
            if (value != '\r') line.Append(value);
        }
        public override void Write(string? value) { if (value != null) foreach (var c in value) Write(c); }
        public override void Flush() { if (line.Length > 0) Send(); }
        private void Send()
        {
            host("print", System.Text.Json.JsonSerializer.Serialize(line.ToString(), ScriptJson.Default.String));
            line.Clear();
        }
    }
}

[System.Text.Json.Serialization.JsonSerializable(typeof(string))]
internal partial class ScriptJson : System.Text.Json.Serialization.JsonSerializerContext { }
