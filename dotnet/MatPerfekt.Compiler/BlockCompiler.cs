using System.Diagnostics;
using System.Reflection;
using Basic.Reference.Assemblies;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;

namespace MatPerfekt.Compiler;

/// <summary>Kompiliert Benutzerblöcke mit Roslyn und lädt sie. Läuft im Browser (WASM) und auf dem Desktop.</summary>
public sealed class BlockCompiler
{
    public const string UserFile = "Benutzer.cs";

    private static readonly string ApiSource = ReadResource("MatPerfekt.BlockApi.cs");

    private const string GlobalUsings = """
        global using System;
        global using System.Collections.Generic;
        global using System.Linq;
        global using MatPerfekt.Blocks;
        global using static System.Math;
        """;

    private static readonly CSharpParseOptions ParseOptions = new(LanguageVersion.Latest);
    private static IReadOnlyList<MetadataReference>? references;
    private int generation;

    /// <summary>Typen des zuletzt erfolgreich kompilierten Codes, nach BlockInfo.Type.</summary>
    public Dictionary<string, BlockType> Types { get; } = new();

    public CompileResult Compile(string source)
    {
        var sw = Stopwatch.StartNew();
        references ??= Net100.References.All.Cast<MetadataReference>().ToArray();

        var trees = new[]
        {
            CSharpSyntaxTree.ParseText(source, ParseOptions, UserFile),
            CSharpSyntaxTree.ParseText(ApiSource, ParseOptions, "BlockApi.cs"),
            CSharpSyntaxTree.ParseText(GlobalUsings, ParseOptions, "GlobalUsings.cs"),
        };
        var compilation = CSharpCompilation.Create(
            $"MatPerfekt.User{++generation}",
            trees,
            references,
            new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary,
                optimizationLevel: OptimizationLevel.Release,
                nullableContextOptions: NullableContextOptions.Disable,
                concurrentBuild: false)); // keine Threads im Browser

        using var pe = new MemoryStream();
        var emit = compilation.Emit(pe);
        var diagnostics = emit.Diagnostics
            .Where(d => d.Severity >= DiagnosticSeverity.Warning)
            .Select(ToDiagnostic)
            .ToArray();
        if (!emit.Success)
            return new CompileResult(false, diagnostics, [], sw.Elapsed.TotalMilliseconds);

        var asm = Assembly.Load(pe.ToArray());
        var blocks = new List<BlockInfo>();
        var errors = new List<Diagnostic>(diagnostics);
        Types.Clear();
        foreach (var t in asm.GetTypes())
        {
            if (t.IsAbstract || t.Namespace == "MatPerfekt.Blocks") continue;
            if (!IsBlock(t)) continue;
            try
            {
                var bt = BlockType.FromType(t);
                Types[bt.Info.Type] = bt;
                blocks.Add(bt.Info);
            }
            catch (BlockDefinitionException ex)
            {
                errors.Add(new Diagnostic("error", "MP0001", ex.Message, 0, 0, 0, 0));
            }
        }
        var ok = errors.All(d => d.Severity != "error");
        return new CompileResult(ok, errors.ToArray(), blocks.ToArray(), sw.Elapsed.TotalMilliseconds);
    }

    private static bool IsBlock(Type t)
    {
        for (var b = t.BaseType; b != null; b = b.BaseType)
            if (b.FullName == "MatPerfekt.Blocks.Block") return true;
        return false;
    }

    private static Diagnostic ToDiagnostic(Microsoft.CodeAnalysis.Diagnostic d)
    {
        var span = d.Location.IsInSource && d.Location.SourceTree?.FilePath == UserFile
            ? d.Location.GetLineSpan()
            : default;
        return new Diagnostic(
            d.Severity == DiagnosticSeverity.Error ? "error" : "warning",
            d.Id,
            d.GetMessage(System.Globalization.CultureInfo.InvariantCulture),
            span.StartLinePosition.Line, span.StartLinePosition.Character,
            span.EndLinePosition.Line, span.EndLinePosition.Character);
    }

    private static string ReadResource(string name)
    {
        using var s = typeof(BlockCompiler).Assembly.GetManifestResourceStream(name)
            ?? throw new InvalidOperationException($"Ressource {name} fehlt");
        return new StreamReader(s).ReadToEnd();
    }
}

public sealed class BlockDefinitionException(string message) : Exception(message);
