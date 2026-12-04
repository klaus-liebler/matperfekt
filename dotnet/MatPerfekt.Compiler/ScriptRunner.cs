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
public sealed class ScriptRunner
{
    public const string ScriptFile = "Skript.cs";
    private static readonly (string File, string Source)[] ApiSources =
        new[] { "ScriptApi.cs", "Matrix.cs", "Control.cs" }.Select(f => (f, BlockCompiler.ReadResource("MatPerfekt." + f))).ToArray();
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
    /// Die Skript-API (Matrizen, Regelungstechnik, Plots …) wird einmal pro Sitzung übersetzt und geladen.
    /// Skripte referenzieren sie nur noch: so bleibt jede Skript-Kompilierung klein und schnell.
    /// </summary>
    private static (MetadataReference Ref, Assembly Asm)? api;

    private static (MetadataReference Ref, Assembly Asm) Api()
    {
        if (api is { } a) return a;
        var compilation = CSharpCompilation.Create(
            ApiAssemblyName,
            ApiSources.Select(x => CSharpSyntaxTree.ParseText(x.Source, ParseOptions, x.File)),
            BlockCompiler.References,
            new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary,
                optimizationLevel: OptimizationLevel.Release,
                nullableContextOptions: NullableContextOptions.Disable,
                concurrentBuild: false));
        using var pe = new MemoryStream();
        var emit = compilation.Emit(pe);
        if (!emit.Success)
            throw new InvalidOperationException("Skript-API ließ sich nicht übersetzen: " +
                string.Join("; ", emit.Diagnostics.Where(d => d.Severity == DiagnosticSeverity.Error).Select(d => d.ToString())));
        var image = pe.ToArray();
        var asm = Assembly.Load(image);
        // Skript-Assemblies verweisen per Name auf die API: beim Laden auf die schon geladene umleiten.
        AppDomain.CurrentDomain.AssemblyResolve += (_, e) => new AssemblyName(e.Name).Name == ApiAssemblyName ? asm : null;
        api = (MetadataReference.CreateFromImage(image), asm);
        return api.Value;
    }

    private CSharpCompilation CreateCompilation(SyntaxTree script) => CSharpCompilation.Create(
        $"MatPerfekt.Script{++generation}",
        [script, GlobalUsingsTree],
        [.. BlockCompiler.References, Api().Ref],
        new CSharpCompilationOptions(OutputKind.ConsoleApplication,
            optimizationLevel: OptimizationLevel.Release,
            nullableContextOptions: NullableContextOptions.Disable,
            concurrentBuild: false)); // keine Threads im Browser

    public ScriptResult Run(string source, Func<string, string, string> host)
    {
        var sw = Stopwatch.StartNew();
        var tree = CSharpSyntaxTree.ParseText(source, ParseOptions, ScriptFile);
        // Erst das unveränderte Skript prüfen: Meldungen mit den Positionen, die der Benutzer sieht.
        var diagnostics = CreateCompilation(tree).GetDiagnostics()
            .Where(d => d.Severity == DiagnosticSeverity.Error || (d.Severity == DiagnosticSeverity.Warning && d.Location.SourceTree?.FilePath == ScriptFile))
            .Select(d => BlockCompiler.ToDiagnostic(d, ScriptFile))
            .ToArray();
        if (diagnostics.Any(d => d.Severity == "error"))
            return new ScriptResult(false, diagnostics, null, -1, sw.Elapsed.TotalMilliseconds, 0);

        // Dann mit Zeilenmarken übersetzen. Ein PDB ginge auch, aber Roslyn berechnet dafür Prüfsummen in
        // Task.Run und wartet darauf, das blockiert in der single-threaded WebAssembly-Laufzeit.
        var instrumented = tree.WithRootAndOptions(new LineMarker().Visit(tree.GetRoot()), tree.Options);
        using var pe = new MemoryStream();
        var emit = CreateCompilation(instrumented).Emit(pe);
        var compileMs = sw.Elapsed.TotalMilliseconds;
        if (!emit.Success)
        {
            var internalErrors = emit.Diagnostics.Where(d => d.Severity == DiagnosticSeverity.Error).Select(d => d.ToString());
            return new ScriptResult(false, diagnostics, "Interner Fehler beim Übersetzen: " + string.Join("; ", internalErrors), -1, compileMs, 0);
        }

        var asm = Assembly.Load(pe.ToArray());
        var hostType = Api().Asm.GetType("MatPerfekt.Scripting.Host")!;
        hostType.GetField("Call")!.SetValue(null, host);
        var lineField = hostType.GetField("Line")!;
        lineField.SetValue(null, -1);
        var entry = asm.EntryPoint ?? throw new InvalidOperationException("Skript hat keine Anweisungen");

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
            return new ScriptResult(true, diagnostics, null, -1, compileMs, sw.Elapsed.TotalMilliseconds);
        }
        catch (TargetInvocationException tie) when (tie.InnerException is { } ex)
        {
            writer.Flush();
            return new ScriptResult(false, diagnostics, $"{ex.GetType().Name}: {ex.Message}", (int)lineField.GetValue(null)!, compileMs, sw.Elapsed.TotalMilliseconds, ex.ToString());
        }
        finally
        {
            Console.SetOut(oldOut);
            System.Globalization.CultureInfo.CurrentCulture = oldCulture;
        }
    }

    /// <summary>
    /// Setzt vor jede Anweisung des Skripts "Host.Line = zeile;". Bei einer Ausnahme steht dort die Zeile
    /// der zuletzt begonnenen Anweisung.
    /// </summary>
    private sealed class LineMarker : CSharpSyntaxRewriter
    {
        private static StatementSyntax Mark(SyntaxNode s) =>
            SyntaxFactory.ParseStatement($"global::MatPerfekt.Scripting.Host.Line = {s.GetLocation().GetLineSpan().StartLinePosition.Line};");

        private static bool Markable(StatementSyntax s) => s is not LocalFunctionStatementSyntax and not BlockSyntax;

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
