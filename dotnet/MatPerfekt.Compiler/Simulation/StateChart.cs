// Block „Zustandsautomat“ (Teilmenge von Stateflow): flacher Automat als Text im Block. Zustände mit entry-, during- und
// exit-Aktionen, Übergänge mit Bedingung in [ ] und Übergangsaktion in { } wie in Stateflow, Zeitbedingungen after(s) und
// before(s), Daten des Automaten mit var. Aktionen und Bedingungen sind C#; der ganze Automat wird beim Start mit Roslyn
// übersetzt (je Text einmal). Ablauf je Hauptschritt wie Stateflow: beim ersten Mal der Anfangszustand (erster Zustand)
// mit entry; danach die Übergänge des aktiven Zustands in der Reihenfolge ihrer Zeilen, der erste gültige wird genommen
// (exit, Übergangsaktion, entry), sonst die during-Aktion. Höchstens ein Übergang je Schritt. Ausgänge halten ihren Wert.
// Beispiel:
//   var n = 0;
//   Aus:
//     entry: y = 0;
//   Ein:
//     entry: y = 1; n = n + 1;
//   Aus -> Ein [u < 19]
//   Ein -> Aus [u > 21 && after(5)]
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using MatPerfekt.Compiler;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;

namespace MatPerfekt.Simulation;

/// <summary>Zerlegter Automat: Zustände, Übergänge und Daten, jeweils mit der Zeile im Text (ab 1).</summary>
public sealed class ChartDef
{
    public sealed class State
    {
        public string Name = ""; public int Line;
        public readonly List<(string Code, int Line)> Entry = [], During = [], Exit = [];
    }
    public sealed record Transition(string From, string To, string Condition, string Action, int Line);
    public sealed record Data(string Name, string Init, int Line);

    public readonly List<State> States = [];
    public readonly List<Transition> Transitions = [];
    public readonly List<Data> Locals = [];

    private static readonly Regex Ident = new(@"^[A-Za-zÄÖÜäöüß_][A-Za-z0-9ÄÖÜäöüß_]*$");
    private static readonly Regex Header = new(@"^([A-Za-zÄÖÜäöüß_][A-Za-z0-9ÄÖÜäöüß_]*)\s*:$");
    private static readonly Regex ActionLine = new(@"^(entry|en|during|du|exit|ex)\s*:(.*)$");
    private static readonly Regex Var = new(@"^(?:var|double)\s+([A-Za-zÄÖÜäöüß_][A-Za-z0-9ÄÖÜäöüß_]*)\s*=\s*(.+?);?\s*$");
    private static readonly Regex Arrow = new(@"^([A-Za-zÄÖÜäöüß_][A-Za-z0-9ÄÖÜäöüß_]*)\s*->\s*([A-Za-zÄÖÜäöüß_][A-Za-z0-9ÄÖÜäöüß_]*)\s*(.*)$");
    internal static readonly HashSet<string> Reserved = ["t", "et", "after", "before", "u", "y"];

    public static ChartDef Parse(string text)
    {
        var d = new ChartDef();
        State? cur = null;
        List<(string, int)>? lastAction = null;
        var lines = (text ?? "").Replace("\r", "").Split('\n');
        for (int i = 0; i < lines.Length; i++)
        {
            int no = i + 1;
            var raw = lines[i];
            var cut = raw.IndexOf("//", StringComparison.Ordinal);
            var line = (cut >= 0 ? raw[..cut] : raw).Trim();
            if (line.Length == 0) continue;
            Exception Err(string m) => new($"Zustandsautomat, Zeile {no}: {m}");
            Match m;
            if ((m = Var.Match(line)).Success)
            {
                var name = m.Groups[1].Value;
                if (Reserved.Contains(name) || IsPort(name)) throw Err($"„{name}“ ist vergeben (Eingänge u, Ausgänge y, Zeit t, et, after, before)");
                if (d.Locals.Any(x => x.Name == name)) throw Err($"Die Variable „{name}“ gibt es schon");
                d.Locals.Add(new(name, m.Groups[2].Value.Trim(), no));
                lastAction = null;
            }
            else if ((m = ActionLine.Match(line)).Success)
            {
                if (cur == null) throw Err("entry, during und exit gehören unter einen Zustand (Name: in einer eigenen Zeile)");
                lastAction = m.Groups[1].Value[..2] switch { "en" => cur.Entry, "du" => cur.During, _ => cur.Exit };
                if (m.Groups[2].Value.Trim().Length > 0) lastAction.Add((m.Groups[2].Value.Trim(), no));
            }
            else if ((m = Header.Match(line)).Success)
            {
                var name = m.Groups[1].Value;
                if (Reserved.Contains(name) || IsPort(name)) throw Err($"„{name}“ geht nicht als Zustandsname (vergeben)");
                if (d.States.Any(s => s.Name == name)) throw Err($"Den Zustand „{name}“ gibt es schon");
                cur = new State { Name = name, Line = no };
                d.States.Add(cur);
                lastAction = null;
            }
            else if ((m = Arrow.Match(line)).Success)
            {
                var rest = m.Groups[3].Value.Trim();
                string cond = "", act = "";
                if (rest.StartsWith('['))
                {
                    int end = Matching(rest, 0, '[', ']');
                    if (end < 0) throw Err("Die Bedingung in [ ] ist nicht geschlossen");
                    cond = rest[1..end].Trim();
                    rest = rest[(end + 1)..].Trim();
                }
                if (rest.StartsWith('{'))
                {
                    int end = Matching(rest, 0, '{', '}');
                    if (end < 0) throw Err("Die Übergangsaktion in { } ist nicht geschlossen");
                    act = rest[1..end].Trim();
                    rest = rest[(end + 1)..].Trim();
                }
                if (rest.Length > 0) throw Err($"Unerwartet nach dem Übergang: „{rest}“ (Form: A -> B [Bedingung] {{ Aktion; }})");
                d.Transitions.Add(new(m.Groups[1].Value, m.Groups[2].Value, cond, act, no));
                lastAction = null;
            }
            else if (lastAction != null && char.IsWhiteSpace(raw.FirstOrDefault()))
                lastAction.Add((line, no)); // Fortsetzung der Aktion in der nächsten eingerückten Zeile
            else
                throw Err($"Nicht verstanden: „{line}“. Erlaubt: Zustand „Name:“, „entry: …“, „during: …“, „exit: …“, Übergang „A -> B [Bedingung] {{ Aktion; }}“, Daten „var n = 0;“");
        }
        if (d.States.Count == 0) throw new Exception("Zustandsautomat: Es gibt keinen Zustand (eine Zeile „Name:“; der erste ist der Anfangszustand)");
        foreach (var tr in d.Transitions)
            foreach (var s in new[] { tr.From, tr.To })
                if (!d.States.Any(x => x.Name == s)) throw new Exception($"Zustandsautomat, Zeile {tr.Line}: Den Zustand „{s}“ gibt es nicht");
        return d;
    }

    private static bool IsPort(string n) => Regex.IsMatch(n, @"^[uy]\d+$");

    private static int Matching(string s, int open, char a, char b)
    {
        int depth = 0;
        for (int i = open; i < s.Length; i++)
        {
            if (s[i] == a) depth++;
            else if (s[i] == b && --depth == 0) return i;
        }
        return -1;
    }
}

/// <summary>
/// Übersetzter Automat: Speicher m = [aktiver Zustand (−1: noch nicht gestartet), Eintrittszeit, Ausgänge …, Daten …].
/// Step rechnet einen Schritt auf m; Init setzt die Anfangswerte.
/// </summary>
public sealed class CompiledChart
{
    public required ChartDef Def { get; init; }
    public required int Ny { get; init; }
    public required Action<double[]> Init { get; init; }
    public required Action<double, double[], double[]> Step { get; init; }
    public int Memory => 2 + Ny + Def.Locals.Count;
}

public static class ChartCompiler
{
    private const string File = "Automat";
    private static readonly Dictionary<string, CompiledChart> Cache = new();
    private static readonly CSharpParseOptions Options = new(LanguageVersion.Latest);

    /// <summary>Quelltext der erzeugten Klasse; Zeilen der Aktionen und Bedingungen zeigen per #line auf den Text im Block.</summary>
    public static string Source(ChartDef d, int nu, int ny)
    {
        var s = new StringBuilder();
        string Y(int i) => FunctionCompiler.Names("y", ny, i);
        void Code(int line, string code) { s.AppendLine($"#line {line} \"{File}\""); s.AppendLine(code); s.AppendLine("#line hidden"); }
        s.AppendLine("using System; using System.Linq; using static System.Math;");
        s.AppendLine("public static class MatPerfektAutomat {");
        s.AppendLine("public static void Init(double[] __m) {");
        s.AppendLine("__m[0] = -1; __m[1] = 0;");
        for (int k = 0; k < d.Locals.Count; k++)
        {
            // frühere Daten stehen für spätere Anfangswerte bereit
            s.AppendLine("{");
            for (int j = 0; j < k; j++) s.AppendLine($"double {d.Locals[j].Name} = __m[{2 + ny + j}];");
            s.AppendLine($"__m[{2 + ny + k}] = (double)(");
            Code(d.Locals[k].Line, d.Locals[k].Init);
            s.AppendLine(");");
            s.AppendLine("}");
        }
        s.AppendLine("}");
        s.AppendLine("public static void Step(double t, double[] __u, double[] __m) {");
        for (int i = 0; i < nu; i++) s.AppendLine($"double {FunctionCompiler.Names("u", nu, i)} = __u[{i}];");
        for (int i = 0; i < ny; i++) s.AppendLine($"double {Y(i)} = __m[{2 + i}];");
        for (int k = 0; k < d.Locals.Count; k++) s.AppendLine($"double {d.Locals[k].Name} = __m[{2 + ny + k}];");
        s.AppendLine("double __entered = __m[1]; int __s = (int)__m[0];");
        s.AppendLine("double et = t - __entered;");
        s.AppendLine("bool after(double __d) => t - __entered >= __d - 1e-9;");
        s.AppendLine("bool before(double __d) => t - __entered < __d - 1e-9;");
        s.AppendLine("try {");
        void Actions(List<(string Code, int Line)> list) { foreach (var (c, l) in list) Code(l, c); }
        void Enter(int k) { s.AppendLine($"__s = {k}; __entered = t; et = 0;"); Actions(d.States[k].Entry); }
        s.AppendLine("if (__s < 0) {"); Enter(0); s.AppendLine("} else switch (__s) {");
        for (int k = 0; k < d.States.Count; k++)
        {
            var st = d.States[k];
            s.AppendLine($"case {k}: {{");
            foreach (var tr in d.Transitions.Where(x => x.From == st.Name))
            {
                s.Append("if ("); s.AppendLine(); Code(tr.Line, tr.Condition.Length > 0 ? tr.Condition : "true"); s.AppendLine(") {");
                Actions(st.Exit);
                if (tr.Action.Length > 0) Code(tr.Line, tr.Action);
                Enter(d.States.FindIndex(x => x.Name == tr.To));
                s.AppendLine("break; }");
            }
            Actions(st.During);
            s.AppendLine("break; }");
        }
        s.AppendLine("}");
        s.Append("} finally { __m[0] = __s; __m[1] = __entered;");
        for (int i = 0; i < ny; i++) s.Append($" __m[{2 + i}] = {Y(i)};");
        for (int k = 0; k < d.Locals.Count; k++) s.Append($" __m[{2 + ny + k}] = {d.Locals[k].Name};");
        s.AppendLine(" }");
        s.AppendLine("}}");
        return s.ToString();
    }

    public static CompiledChart Get(string text, int nu, int ny)
    {
        var key = $"{nu}|{ny}|{text}";
        lock (Cache) if (Cache.TryGetValue(key, out var hit)) return hit;
        var def = ChartDef.Parse(text);
        var compilation = CSharpCompilation.Create($"MatPerfekt.Automat{Cache.Count + 1}",
            [CSharpSyntaxTree.ParseText(Source(def, nu, ny), Options, "Erzeugt.cs")], BlockCompiler.References,
            new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary, optimizationLevel: OptimizationLevel.Release, concurrentBuild: false));
        using var pe = new MemoryStream();
        var emit = compilation.Emit(pe);
        if (!emit.Success)
        {
            var e = emit.Diagnostics.Where(x => x.Severity == DiagnosticSeverity.Error)
                .OrderBy(x => x.Location.GetMappedLineSpan().Path == File ? 0 : 1).First();
            var span = e.Location.GetMappedLineSpan();
            var where = span.Path == File ? $"Zeile {span.StartLinePosition.Line + 1}" : "Text";
            throw new Exception($"Zustandsautomat, {where}: {e.GetMessage(System.Globalization.CultureInfo.InvariantCulture)}");
        }
        var type = Assembly.Load(pe.ToArray()).GetType("MatPerfektAutomat")!;
        var chart = new CompiledChart
        {
            Def = def, Ny = ny,
            Init = type.GetMethod("Init")!.CreateDelegate<Action<double[]>>(),
            Step = type.GetMethod("Step")!.CreateDelegate<Action<double, double[], double[]>>(),
        };
        lock (Cache) Cache[key] = chart;
        return chart;
    }
}

/// <summary>
/// Der Block: Eingänge u (u1, u2 …), Ausgänge y (y1, y2 …), auf Wunsch dahinter die Nummer des aktiven Zustands (ab 1).
/// Output rechnet den Schritt im Hauptschritt auf einer Kopie des Speichers, Update übernimmt ihn; in Zwischenstufen
/// der Solver bleiben die Ausgänge stehen.
/// </summary>
internal sealed class StateChartBlock : SimBlock
{
    private CompiledChart? chart;
    private double[] mem = [], trial = [];
    private int ny;
    private bool stepped;

    private static bool WithState(Resolved r) => r["Zustand_ausgeben"] > 0;
    public override int Inputs(Resolved r) => FunctionBlock.Count(r, "Eingaenge", 0);
    public override int Outputs(Resolved r) => FunctionBlock.Count(r, "Ausgaenge", 1) + (WithState(r) ? 1 : 0);
    public override bool Feedthrough(Resolved r) => FunctionBlock.Count(r, "Eingaenge", 0) > 0;

    public override void Init(Ctx c)
    {
        ny = FunctionBlock.Count(c.R, "Ausgaenge", 1);
        chart = ChartCompiler.Get(c.S("Diagramm"), c.U.Length, ny);
        mem = new double[chart.Memory];
        trial = new double[chart.Memory];
        stepped = false;
        try { chart.Init(mem); }
        catch (Exception e) { throw new Exception($"Zustandsautomat, Anfangswerte: {e.Message}"); }
    }

    private void Run(Ctx c, double[] m)
    {
        try { chart!.Step(c.T, c.U, m); }
        catch (Exception e) { throw new Exception($"Zustandsautomat bei t = {c.T.ToString("G6", System.Globalization.CultureInfo.InvariantCulture)}: {e.Message}"); }
    }

    public override void Output(Ctx c)
    {
        // Nur im Hauptschritt rechnet der Automat (auf einer Kopie, Update übernimmt sie); in den Zwischenstufen des
        // Solvers halten die Ausgänge den Wert des Hauptschritts wie bei Stateflow mit diskreter Abtastung
        if (c.Major || !stepped) { mem.CopyTo(trial, 0); Run(c, trial); stepped = true; }
        for (int i = 0; i < ny; i++) c.Y[i] = trial[2 + i];
        if (c.Y.Length > ny) c.Y[ny] = trial[0] + 1;
    }

    public override void Update(Ctx c) { mem.CopyTo(trial, 0); Run(c, trial); trial.CopyTo(mem, 0); }
}
