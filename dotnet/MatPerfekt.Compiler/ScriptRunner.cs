using System.Diagnostics;
using System.Collections.Immutable;
using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.Emit;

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
    private static readonly string ApiSource = BlockCompiler.ReadResource("MatPerfekt.ScriptApi.cs");
    private const string GlobalUsings = """
        global using System;
        global using System.Collections.Generic;
        global using System.Linq;
        global using MatPerfekt.Scripting;
        global using static System.Math;
        global using static MatPerfekt.Scripting.Script;
        """;
    private static readonly CSharpParseOptions ParseOptions = new(LanguageVersion.Latest);
    private int generation;

    public ScriptResult Run(string source, Func<string, string, string> host)
    {
        var sw = Stopwatch.StartNew();
        var compilation = CSharpCompilation.Create(
            $"MatPerfekt.Script{++generation}",
            [
                CSharpSyntaxTree.ParseText(source, ParseOptions, ScriptFile, System.Text.Encoding.UTF8),
                CSharpSyntaxTree.ParseText(ApiSource, ParseOptions, "ScriptApi.cs", System.Text.Encoding.UTF8),
                CSharpSyntaxTree.ParseText(GlobalUsings, ParseOptions, "GlobalUsings.cs", System.Text.Encoding.UTF8), // PDB braucht ein Encoding je Datei
            ],
            BlockCompiler.References,
            new CSharpCompilationOptions(OutputKind.ConsoleApplication,
                optimizationLevel: OptimizationLevel.Debug, // Zeilennummern in Laufzeitfehlern
                nullableContextOptions: NullableContextOptions.Disable,
                concurrentBuild: false));

        using var pe = new MemoryStream();
        using var pdb = new MemoryStream();
        var emit = compilation.Emit(pe, pdb, options: new EmitOptions(debugInformationFormat: DebugInformationFormat.PortablePdb));
        // Warnungen der eingebetteten API (z. B. ungenutzte Variablen) nicht anzeigen.
        var diagnostics = emit.Diagnostics
            .Where(d => d.Severity == DiagnosticSeverity.Error || (d.Severity == DiagnosticSeverity.Warning && d.Location.SourceTree?.FilePath == ScriptFile))
            .Select(d => BlockCompiler.ToDiagnostic(d, ScriptFile))
            .ToArray();
        var compileMs = sw.Elapsed.TotalMilliseconds;
        if (!emit.Success) return new ScriptResult(false, diagnostics, null, -1, compileMs, 0);

        var pdbBytes = pdb.ToArray();
        var asm = Assembly.Load(pe.ToArray());
        var hostField = asm.GetType("MatPerfekt.Scripting.Host")!.GetField("Call")!;
        hostField.SetValue(null, host);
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
            return new ScriptResult(false, diagnostics, $"{ex.GetType().Name}: {ex.Message}", ScriptLine(ex, asm, pdbBytes), compileMs, sw.Elapsed.TotalMilliseconds, ex.ToString());
        }
        finally
        {
            Console.SetOut(oldOut);
            System.Globalization.CultureInfo.CurrentCulture = oldCulture;
        }
    }

    /// <summary>
    /// Zeile (0-basiert) im Skript, an der die Ausnahme entstand, oder -1. Liest die Sequenzpunkte selbst aus dem PDB:
    /// StackTrace mit Dateiinfo blockiert im Browser ("Cannot wait on monitors on this runtime").
    /// </summary>
    private static int ScriptLine(Exception ex, Assembly asm, byte[] pdb)
    {
        try
        {
            using var provider = MetadataReaderProvider.FromPortablePdbImage(ImmutableArray.Create(pdb));
            var reader = provider.GetMetadataReader();
            foreach (var frame in new StackTrace(ex, false).GetFrames())
            {
                var method = frame.GetMethod();
                var il = frame.GetILOffset();
                if (method == null || method.Module.Assembly != asm || il < 0) continue;
                var info = reader.GetMethodDebugInformation(MetadataTokens.MethodDebugInformationHandle(method.MetadataToken & 0xFFFFFF));
                SequencePoint? best = null;
                foreach (var sp in info.GetSequencePoints())
                {
                    if (sp.IsHidden) continue;
                    if (sp.Offset > il) break;
                    best = sp;
                }
                if (best is { } b && Path.GetFileName(reader.GetString(reader.GetDocument(b.Document).Name)) == ScriptFile)
                    return b.StartLine - 1;
            }
        }
        catch (Exception)
        {
            // Zeilennummer ist eine Hilfe, kein Muss.
        }
        return -1;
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
