// Block „C#-Funktion“ (wie MATLAB Function): ein paar Zeilen C# direkt im Block, ohne eigene Datei. Eingänge heißen u
// (bei mehreren u1, u2, …), Ausgänge y (y1, y2, …), die Zeit t; Math steht ohne Präfix bereit (Sin(t), Abs(u)). Der Code
// wird beim Start der Simulation mit Roslyn übersetzt (je Quelltext einmal, dann aus dem Zwischenspeicher); Fehler
// erscheinen am Block mit der Zeile im Code. Gedächtnis zwischen Schritten gibt es nicht (dafür Speicherblöcke oder
// eine eigene Blockdatei mit [State]).
using System.Reflection;
using System.Text;
using MatPerfekt.Compiler;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;

namespace MatPerfekt.Simulation;

internal sealed class FunctionBlock : SimBlock
{
    public const int MaxPorts = 8;
    private Action<double, double[], double[]>? run;
    private double[] u = [], y = [];

    internal static int Count(Resolved r, string name, int min)
    {
        var v = r[name];
        if (double.IsNaN(v)) v = 1;
        var n = (int)Math.Round(v);
        if (n < min || n > MaxPorts) throw new Exception($"{name}: {min} bis {MaxPorts}");
        return n;
    }
    public override int Inputs(Resolved r) => Count(r, "Eingaenge", 0);
    public override int Outputs(Resolved r) => Count(r, "Ausgaenge", 1);
    public override bool Feedthrough(Resolved r) => Count(r, "Eingaenge", 0) > 0;

    public override void Init(Ctx c)
    {
        run = FunctionCompiler.Get(c.S("Code"), c.U.Length, c.Y.Length);
        u = new double[c.U.Length]; y = new double[c.Y.Length];
    }

    public override void Output(Ctx c)
    {
        c.U.CopyTo(u, 0);
        try { run!(c.T, u, y); }
        catch (Exception e) { throw new Exception($"C#-Funktion bei t = {c.T.ToString("G6", System.Globalization.CultureInfo.InvariantCulture)}: {e.Message}"); }
        y.CopyTo(c.Y, 0);
    }
}

/// <summary>Übersetzt den Code einer C#-Funktion in eine Methode Run(t, u[], y[]) und merkt sich das Ergebnis.</summary>
public static class FunctionCompiler
{
    private const string File = "Funktion";
    private static readonly Dictionary<string, Action<double, double[], double[]>> Cache = new();
    private static readonly CSharpParseOptions Options = new(LanguageVersion.Latest);

    internal static string Names(string letter, int n, int i) => n == 1 ? letter : $"{letter}{i + 1}";

    /// <summary>Quelltext der erzeugten Klasse; der Code des Benutzers beginnt mit Zeile 1 der Datei „Funktion“.</summary>
    public static string Source(string code, int nu, int ny)
    {
        var s = new StringBuilder();
        s.AppendLine("using System; using System.Linq; using static System.Math;");
        s.AppendLine("public static class MatPerfektFunktion {");
        s.AppendLine("public static void Run(double t, double[] __u, double[] __y) {");
        for (int i = 0; i < nu; i++) s.AppendLine($"double {Names("u", nu, i)} = __u[{i}];");
        for (int i = 0; i < ny; i++) s.AppendLine($"double {Names("y", ny, i)} = 0;");
        s.AppendLine("try {");
        s.AppendLine($"#line 1 \"{File}\"");
        s.AppendLine(code);
        s.AppendLine("#line hidden");
        s.Append("} finally {");
        for (int i = 0; i < ny; i++) s.Append($" __y[{i}] = {Names("y", ny, i)};");
        s.AppendLine(" }");
        s.AppendLine("}}");
        return s.ToString();
    }

    public static Action<double, double[], double[]> Get(string code, int nu, int ny)
    {
        if (string.IsNullOrWhiteSpace(code)) throw new Exception("C#-Funktion: Der Code ist leer (z. B. y = 2 * u;)");
        var key = $"{nu}|{ny}|{code}";
        lock (Cache) if (Cache.TryGetValue(key, out var hit)) return hit;
        var compilation = CSharpCompilation.Create($"MatPerfekt.Funktion{Cache.Count + 1}",
            [CSharpSyntaxTree.ParseText(Source(code, nu, ny), Options, "Erzeugt.cs")], BlockCompiler.References,
            new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary, optimizationLevel: OptimizationLevel.Release, concurrentBuild: false));
        using var pe = new MemoryStream();
        var emit = compilation.Emit(pe);
        if (!emit.Success)
        {
            var e = emit.Diagnostics.Where(d => d.Severity == DiagnosticSeverity.Error)
                .OrderBy(d => d.Location.GetMappedLineSpan().Path == File ? 0 : 1).First();
            var span = e.Location.GetMappedLineSpan();
            var where = span.Path == File ? $"Zeile {span.StartLinePosition.Line + 1}" : "Code";
            throw new Exception($"C#-Funktion, {where}: {e.GetMessage(System.Globalization.CultureInfo.InvariantCulture)}");
        }
        var run = Assembly.Load(pe.ToArray()).GetType("MatPerfektFunktion")!.GetMethod("Run")!
            .CreateDelegate<Action<double, double[], double[]>>();
        lock (Cache) Cache[key] = run;
        return run;
    }
}
