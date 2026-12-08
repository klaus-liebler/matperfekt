using System.Text.Json;
using MatPerfekt.Compiler;
using Xunit;

namespace MatPerfekt.Tests;

public class ScriptRunnerTests
{
    /// <summary>Host-Attrappe: merkt sich alle Aufrufe, "simulate" liefert ein festes Ergebnis.</summary>
    private sealed class FakeHost
    {
        public readonly List<(string Op, string Json)> Calls = new();
        public string Current = """{"stopTime":5,"step":0.1,"blocks":[{"id":"G","type":"Gain","x":10,"y":20,"params":{"K":3}},{"id":"S","type":"Scope","x":0,"y":0,"params":{"Eingaenge":1}}],"lines":[{"from":{"block":"G","port":0},"to":{"block":"S","port":0}}]}""";
        public string Call(string op, string json)
        {
            Calls.Add((op, json));
            return op switch
            {
                "simulate" => """{"t":[0,0.5,1],"scopes":{"Scope3":[[0,0.4,0.6],[1,1,1]]}}""",
                "current" => Current,
                _ => "null",
            };
        }
        public IEnumerable<string> Printed => Calls.Where(c => c.Op == "print").Select(c => JsonSerializer.Deserialize<string>(c.Json)!);
    }

    private static (ScriptResult, FakeHost) Run(string src)
    {
        var host = new FakeHost();
        return (new ScriptRunner().Run(src, host.Call), host);
    }

    [Fact]
    public void EmptyScriptIsNoError()
    {
        foreach (var src in new[] { "", "// nur Kommentar" }) Assert.True(Run(src).Item1.Success);
    }

    [Fact]
    public void EvaluatesBlockParametersInWorkspace()
    {
        var runner = new ScriptRunner();
        var host = new FakeHost();
        Assert.True(runner.Command("w0 = 3; n = 2; K = new[] { 4.0, 5 }; A = [[0, 1], [2, 3]];", host.Call).Success);
        string Show(string e) => runner.Evaluate([e])[0] is var v && v.Error != null ? v.Error : (v.Scalar ? "" : "v") + string.Join(" ", v.Value!.Select(x => x.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture)));
        Assert.Equal("6", Show("2*w0"));
        Assert.Equal("18", Show("2*w0^2"));
        Assert.Equal("0.5", Show("1/2"));
        Assert.Equal("1.5", Show("w0/2"));
        Assert.Equal("v1 6 9", Show("[1 2*w0 w0^2]"));
        Assert.Equal("v1 -2 -1 3", Show("[1 -2 1 - 2, w0]"));
        Assert.Equal("v4 5", Show("K"));
        Assert.Equal("25", Show("K[1]^n"));
        Assert.Equal("0.25", Show("Abs(-2)^-n"));
        Assert.Equal("v0 1 2 3", Show("A"));
        Assert.Equal("Variable c1 ist nicht definiert", Show("2*c1"));
        Assert.NotEqual("", Show("2*"));
        Assert.Contains("Zahl", Show("\"text\""));

        var several = runner.Evaluate(["c1", "w0", "K[7]", "n"]);
        Assert.Equal([null, 3.0, null, 2.0], several.Select(v => v.Value?[0]));
        runner.Command("w0 = 4", host.Call);
        Assert.Equal(4, runner.Evaluate(["w0"])[0].Value![0]);
    }

    [Fact]
    public void SeriesFromSimulationAreVariables()
    {
        var runner = new ScriptRunner();
        var host = new FakeHost();
        runner.SetSeries("h", [0, 1], [2, 3]);
        Assert.Equal([0, 2, 1, 3], runner.Evaluate(["h"])[0].Value!);
        Assert.True(runner.Run("Print(h.Y[1]); var k = 7; Workspace.Assign(\"h\", new TimeSeries(new[] { 0.0 }, new[] { 9.0 })); Print(h.Y[0]);", host.Call).Success);
        Assert.Equal(["3", "9"], host.Printed);
        Assert.True(runner.Run("Print(h.Y[0] + k);", host.Call).Success);
        Assert.Equal("16", host.Printed.Last());
    }

    [Fact]
    public void BuildsModelSimulatesAndPlots()
    {
        var (r, host) = Run("""
            var m = new Model(stopTime: 1, step: 0.5);
            var u = m.Add("Step", new { Zeit = 0.2, Endwert = 1 });
            var g = m.Add("TransferFcn", new { Zaehler = new[] { 1.0 }, Nenner = new[] { 0.5, 1 } });
            var s = m.Add("Scope", new { Eingaenge = 2 });
            m.Chain(u, g).Connect(g, s.In(0)).Connect(u, s.In(1));
            var res = Simulate(m);
            Plot(res);
            Print($"Ende {res[s][0].Last():F2}");
            """);
        Assert.True(r.Success, r.Error + string.Join("\n", r.Diagnostics.Select(d => d.Message)));

        var sim = host.Calls.Single(c => c.Op == "simulate").Json;
        using var doc = JsonDocument.Parse(sim);
        var blocks = doc.RootElement.GetProperty("blocks");
        Assert.Equal(new[] { "Step1", "TransferFcn2", "Scope3" }, blocks.EnumerateArray().Select(b => b.GetProperty("id").GetString()));
        Assert.Equal(0.5, blocks[1].GetProperty("params").GetProperty("Nenner")[0].GetDouble());
        Assert.False(blocks[0].TryGetProperty("x", out _)); // Web-App ordnet an
        Assert.Equal(3, doc.RootElement.GetProperty("lines").GetArrayLength());

        Assert.Equal(2, host.Calls.Count(c => c.Op == "plot"));
        Assert.Equal(new[] { "Ende 0.60" }, host.Printed);
    }

    [Fact]
    public void SubplotsAndLabels()
    {
        var (r, host) = Run("""
            Figure("F");
            Subplot(2, 2, 1, "a"); Plot(new[] { 1.0, 2 }); XLabel("x"); YLabel("y");
            Subplot(2, 2, new[] { 3, 4 }); Plot(Sin, 0, 1, "sin"); Axis(0, 1);
            """);
        Assert.True(r.Success, r.Error + string.Join("\n", r.Diagnostics.Select(d => d.Message)));
        Assert.Equal(new[] { "figure", "subplot", "plot", "labels", "labels", "subplot", "plot", "labels" }, host.Calls.Select(c => c.Op));
        Assert.Equal("""{"rows":2,"cols":2,"span":[3,4]}""", host.Calls[5].Json);
        Assert.Equal("""{"xlim":[0,1],"ylim":[null,null]}""", host.Calls[7].Json);
    }

    [Fact]
    public void ControlToolboxScript()
    {
        var (r, host) = Run("""
            var s = Tf("s");
            Tf G = 4 / (s*s + 2*s + 10);
            Print(G);
            Figure("Sprung"); Step(G, Feedback(2 * G, 1));
            Figure("Bode"); var m = MarginPlot(G / s);
            Print(m);
            Print(StepInfo(G));
            var A = Mat("0 1; -10 -2");
            Print(Eig(A));
            Print(Inv(A));
            var Gd = C2d(G, 0.1, "tustin");
            Print(Pole(Gd));
            Ss sys = Ss(A, Mat("0; 1"), Mat("4 0"), 0);
            Print(Tf(sys));
            """);
        Assert.True(r.Success, r.Error + string.Join("\n", r.Diagnostics.Select(d => $"{d.Line + 1}: {d.Message}")));
        var printed = string.Join("\n", host.Printed);
        Assert.Contains("s^2 + 2 s + 10", printed);
        Assert.Contains("-1 + 3i", printed);
        Assert.Contains("Overshoot:    35.09", printed);
        Assert.Contains(host.Calls, c => c.Op == "labels" && c.Json.Contains("\"xscale\":\"log\""));
    }

    [Fact]
    public void SubplotRejectsInvalidCell()
    {
        var (r, _) = Run("Subplot(2, 2, 5);");
        Assert.False(r.Success);
        Assert.Contains("Feld 5 gibt es bei 2 × 2 nicht", r.Error);
    }

    [Fact]
    public void ConsoleOutputAndVectors()
    {
        var (r, host) = Run("""
            Console.WriteLine("Hallo");
            Print(Linspace(0, 1, 5));
            Print(Arange(0, 1, 0.25).Map(x => x * 2));
            Print(Round(Interp(new[] { 0.0, 1 }, new[] { 0.0, 10 }, 0.25), 3));
            """);
        Assert.True(r.Success, r.Error + string.Join("\n", r.Diagnostics.Select(d => d.Message)));
        Assert.Equal(new[] { "Hallo", "[0 0.25 0.5 0.75 1]", "[0 0.5 1 1.5 2]", "2.5" }, host.Printed);
    }

    [Fact]
    public void ReadsAndWritesCurrentModel()
    {
        var (r, host) = Run("""
            var m = CurrentModel();
            m["G"]["K"] = 5;
            Show(m);
            """);
        Assert.True(r.Success, r.Error);
        using var doc = JsonDocument.Parse(host.Calls.Single(c => c.Op == "show").Json);
        var g = doc.RootElement.GetProperty("blocks")[0];
        Assert.Equal(5, g.GetProperty("params").GetProperty("K").GetDouble());
        Assert.Equal(10, g.GetProperty("x").GetDouble());
        Assert.Equal(1, doc.RootElement.GetProperty("lines").GetArrayLength());
    }

    private static Dictionary<string, JsonElement> Vars(FakeHost host) =>
        JsonDocument.Parse(host.Calls.Single(c => c.Op == "vars").Json).RootElement.GetProperty("vars").EnumerateArray().ToDictionary(v => v.GetProperty("name").GetString()!);

    [Fact]
    public void ReportsVariables()
    {
        var (r, host) = Run("""
            var A = Mat("1 2; 3 4");
            double x;
            x = 1;
            for (int i = 0; i < 3; i++) { var innen = i; x += innen; }
            var (p, q) = (1.5, "Text");
            int.TryParse("42", out var n);
            var v = new[] { 1.0, 2, 3 };
            v[0] = 7;
            var G = 4 / (Tf("s") + 2);
            var @event = new { K = 1 };
            var endlos = Enumerable.Repeat(1, int.MaxValue).Select(e => e);
            Span<double> span = v;
            ref double r = ref v[1];
            Func<double, double> f = z => z * x;
            double nie;
            """);
        Assert.True(r.Success, r.Error + string.Join("\n", r.Diagnostics.Select(d => d.Message)));
        var vars = Vars(host);
        Assert.Equal(new[] { "A", "x", "p", "q", "n", "v", "G", "event", "endlos", "f" }, vars.Keys);
        string Of(string name, string prop) => vars[name].GetProperty(prop).GetString()!;
        Assert.Equal(("Matrix", "2×2", "[1 2; 3 4]"), (Of("A", "type"), Of("A", "size"), Of("A", "value")));
        Assert.Equal("4", vars["A"].GetProperty("cells")[1][1].GetString());
        Assert.Equal("4", Of("x", "value")); // Endwert, nicht der Wert bei der Deklaration
        Assert.Equal("42", Of("n", "value"));
        Assert.Equal(("double[]", "3", "[7 2 3]"), (Of("v", "type"), Of("v", "size"), Of("v", "value")));
        Assert.Equal("(4) / (s + 2)", Of("G", "value"));
        Assert.Contains("s + 2", Of("G", "text"));
    }

    [Fact]
    public void ReportsVariablesAfterRuntimeError()
    {
        var (r, host) = Run("var k = 0;\nwhile (true) { k++; if (k == 5) throw new Exception(\"Stopp\"); }");
        Assert.False(r.Success);
        Assert.Equal(1, r.ErrorLine);
        Assert.Equal("5", Vars(host)["k"].GetProperty("value").GetString());
    }

    /// <summary>Befehle und Skripte (mit "!" davor) nacheinander in einem Workspace; liefert alle Ausgaben.</summary>
    private static string Session(params string[] inputs)
    {
        var (runner, host) = (new ScriptRunner(), new FakeHost());
        foreach (var s in inputs)
        {
            var r = s[0] == '!' ? runner.Run(s[1..], host.Call) : runner.Command(s, host.Call);
            foreach (var d in r.Diagnostics.Where(d => d.Severity == "error")) host.Calls.Add(("print", JsonSerializer.Serialize(d.Id)));
            if (r.Error != null) host.Calls.Add(("print", JsonSerializer.Serialize(r.Error)));
        }
        return string.Join("|", host.Printed);
    }

    [Theory]
    [InlineData("x = 5|x = 6|ans = 12|ans = 13", "x = 5", "x = x + 1", "x * 2", "ans + 1")]
    [InlineData("x = 5|x = 5.5|x = a", "x = 5", "x = x + 0.5", "x = \"a\"")] // anderer Typ, wie in MATLAB
    [InlineData("b = 3", "a = 1; b = a + 2")]
    [InlineData("", "a = 1;", "a * 2;", "Subplot(1, 1, 1)")]
    [InlineData("a = 3|b = 4", "(a, b) = (3, 4);", "a", "b")]
    [InlineData("y = 2|y = 3|y = 5", "var y = 2", "y++", "y += 2 // Kommentar")]
    [InlineData("0|1|s = 1", "var s = 0;", "for (int i = 0; i < 2; i++) { Print(i); s = i; }", "s")]
    [InlineData("CS0103", "gibtsnicht + 1")]
    [InlineData("CS0103|k = 2", "k = 1", "clear k", "k", "k = 2")]
    [InlineData("Variablen: c  d  e", "a = 1;", "b = 2;", "c = 3;", "clear a b", "d = 4;", "e = 5;", "who")]
    public void Commands(string expected, params string[] inputs)
    {
        if (expected.StartsWith("CS0103|k")) expected = "k = 1|" + expected;
        Assert.Equal(expected, Session(inputs));
    }

    [Theory] // Befehlsform wie in MATLAB: Wörter nach dem Befehl sind Texte
    [InlineData("hold on", "hold", """{"on":true}""")]
    [InlineData("hold off;", "hold", """{"on":false}""")]
    [InlineData("hold", "hold", """{"on":true}""")]
    [InlineData("grid off", "labels", """{"grid":false}""")]
    [InlineData("axis tight", "labels", """{"tight":true}""")]
    [InlineData("axis equal", "labels", """{"equal":true}""")]
    [InlineData("legend off", "legend", """{"show":false}""")]
    [InlineData("yyaxis right", "yyaxis", """{"side":"right"}""")]
    [InlineData("xlabel Zeit", "labels", """{"xlabel":"Zeit"}""")]
    [InlineData("figure", "figure", null)]
    public void CommandSyntax(string command, string op, string? json)
    {
        var (runner, host) = (new ScriptRunner(), new FakeHost());
        var r = runner.Command(command, host.Call);
        Assert.True(r.Success, r.Error + string.Join("\n", r.Diagnostics.Select(d => d.Message)));
        var call = host.Calls.Last(c => c.Op == op);
        if (json != null) Assert.Equal(json, call.Json);
    }

    [Fact]
    public void FormatLongShort()
    {
        try
        {
            Assert.Equal("ans = 3.1416|ans = 3.14159265358979|ans = 3.1416", Session("PI", "format long", "PI", "format short", "PI"));
            Assert.Equal("ans = 0.33333333333333", Session("format long", "1.0 / 3").Replace("0.333333333333333", "0.33333333333333"));
        }
        finally { Session("format short"); }
    }

    [Fact] // eine Variable gleichen Namens geht vor, dann ist es ein Ausdruck
    public void CommandSyntaxNotForVariables() =>
        Assert.Equal("grid = 2|ans = 1", Session("grid = 2", "grid - 1"));

    [Fact]
    public void MatrixProductIsNoPointerDeclaration()
    {
        Assert.Equal("ans =|   7  10|  15  22", Session("A = [[1, 2], [3, 4]];", "B = A;", "A * B"));
        Assert.Equal("ans =|   7  10|  15  22", Session("A = Mat(\"1 2; 3 4\");", "A * A")); // alte Schreibweise geht weiter
    }

    private const string Solution = "V_inv =|   1   0|  -1   1|A_snake =|  -2   0|   0  -1";

    [Fact]
    public void MatrixLiteralsInCommands()
    {
        string[] lines = ["A=[[-2, 0], [-1, -1]]", "V=[[1, 0], [1, 1]]", "V_inv=inv(V)", "A_snake=(V_inv*A)*V"];
        Assert.EndsWith(Solution, Session(lines));
        Assert.EndsWith(Solution, Session(string.Join("\n", lines))); // alle Zeilen auf einmal eingefügt
        Assert.Equal("x = [1 2 3]|ans = 6", Session("x = [1, 2, 3]", "Sum(x)").Replace("x =|  1  2  3", "x = [1 2 3]"));
        Assert.Equal("ans = 3|ans = 1", Session("v = [[1], [2], [3]];", "v.Rows", "v.Cols")); // Spaltenvektor
        Assert.Equal("inv = 3|ans = 4", Session("inv = 3", "inv + 1")); // eigene Variablen gehen vor
        Assert.Equal("CS0103", Session("gibtsnicht(1)"));
    }

    [Theory]
    [InlineData("[1, 2, 3]", "[1 2 3]")]
    [InlineData("[[1], [2]]", "[1; 2]")]
    [InlineData("[[1, 2.5], [n, n / 2.0]]", "[1 2.5; 5 2.5]")]
    [InlineData("[x, x]", "[7 8; 7 8]")]
    [InlineData("[]", "[]")]
    [InlineData("inv([[2, 0], [0, 4]]) * pi / PI", "[0.5 0; 0 0.25]")]
    public void MatrixLiteralsInScripts(string literal, string expected)
    {
        var (r, host) = Run($"double[] x = [7, 8];\nvar n = 5;\nMatrix r = {literal};\nforeach (var row in r) Print(row.Length);");
        Assert.True(r.Success, r.Error + string.Join("\n", r.Diagnostics.Select(d => d.Message)));
        Assert.Equal(expected, Vars(host)["r"].GetProperty("value").GetString());
    }

    [Fact]
    public void NumericsWithMathNet()
    {
        var (r, host) = Run("""
            Matrix A = [[4, 2], [2, 3]], B = [[1, 2], [2, 4], [3, 6]];
            void Same(Matrix x, Matrix y) => Print((x - y).Norm() < 1e-9);
            var (U, S, V) = Svd(B); Same(U * S * V.T, B);
            var (Q, R) = Qr(B); Same(Q * R, B);
            Same(Chol(A).T * Chol(A), A);
            Same(B * Pinv(B) * B, B);
            Same(B * Null(B), Zeros(3, 1));
            Print((Orth(B).Cols, Rank(B)));
            Print(Abs(Fft([1, 2, 3, 4]))[0]); Print(Ifft(Fft([1, 2, 3, 4]))[2].Real);
            Print((Median([1, 5, 2]), Var([1, 2, 3, 4, 5]), Std([2, 4])  > 1.41));
            var (t, y) = Ode45((t, y) => [y[1], -y[0]], [0, 10], [1, 0], 1e-8, 1e-10);
            Print(Abs(y[y.Rows - 1, 0] - Cos(10)) < 1e-6);
            var (t1, y1) = Ode45((t, y) => -y, [0, 1], 1); Print(Abs(y1[^1] - Exp(-1)) < 1e-3 && t1[^1] == 1);
            Print(A.ToMathNet().Trace() + MathNet.Numerics.SpecialFunctions.Gamma(3));
            """);
        Assert.True(r.Success, r.Error + string.Join("\n", r.Diagnostics.Select(d => d.Message)));
        Assert.Equal(["True", "True", "True", "True", "True", "(1, 1)", "10", "3", "(2, 2.5, True)", "True", "True", "9"], host.Printed);
    }

    [Fact]
    public void ScriptsAndCommandsShareVariables()
    {
        Assert.Equal("K = 7|8|f = Funktion|ans = 14|21", Session(
            "!var K = 7;", "K", "!K++; Print(K);", "!K = 7; Func<double, double> f = u => 2 * u;", "f", "f(K)",
            "!double K = 21; Print(K);")); // neu deklarieren geht immer
        // Variablen mit dem Namen einer Funktion verdecken sie nicht
        Assert.Equal("ans = 1", Session("!var Cos = 3;", "Cos(0)"));
        // Nach einem Laufzeitfehler bleibt, was bis dahin berechnet war
        Assert.Equal("Exception: Stopp|q = 2", Session("!var q = 2; if (q > 1) throw new Exception(\"Stopp\");", "q"));
    }

    [Fact]
    public void TypesOfAScriptStayVisibleOnly() =>
        Assert.Equal("CS0103|a", Session("!var p = new P(); class P { }", "p", "who").Replace("Variablen: p", "a"));

    [Fact]
    public void ProfileReportsTimePerLine()
    {
        var host = new FakeHost();
        var r = new ScriptRunner().Profile("var x = 0;\nfor (int i = 0; i < 3; i++)\n{\n    x += i;\n}\nSystem.Threading.Thread.Sleep(30);", host.Call);
        Assert.True(r.Success, r.Error + string.Join("\n", r.Diagnostics.Select(d => d.Message)));
        var lines = JsonDocument.Parse(host.Calls.Single(c => c.Op == "profile").Json).RootElement.EnumerateArray().ToDictionary(p => p[0].GetInt32());
        Assert.Equal(new[] { 0, 1, 3, 5 }, lines.Keys);
        Assert.Equal(3, lines[3][1].GetInt32());
        Assert.InRange(lines[5][2].GetDouble(), 25, 5000);
    }

    [Fact]
    public void RuntimeErrorLineInBodyWithoutBraces()
    {
        var (r, _) = Run("for (int i = 0; i < 3; i++)\n    if (i < 2)\n        Print(i);\n    else\n        throw new Exception(\"x\");");
        Assert.Equal((false, 4), (r.Success, r.ErrorLine));
    }

    [Fact]
    public void CheckOnlyAnalyses()
    {
        var runner = new ScriptRunner();
        runner.Command("K = 3;", new FakeHost().Call);
        Assert.Empty(runner.Check("Print(K);").Diagnostics); // kennt den Workspace
        Assert.Empty(runner.Check("// nur ein Kommentar").Diagnostics);
        Assert.Equal((false, 1), (runner.Check("var a = 1;\nb = 2;").Success, runner.Check("var a = 1;\nb = 2;").Diagnostics.Single(d => d.Severity == "error").Line));
    }

    [Fact]
    public void ClearReportsEmptyWorkspace()
    {
        var (runner, host) = (new ScriptRunner(), new FakeHost());
        runner.Command("a = 1;", host.Call);
        runner.Command("clear", host.Call);
        Assert.Equal("{\"vars\":[]}", host.Calls.Last(c => c.Op == "vars").Json);
    }

    [Fact]
    public void CompileErrorHasScriptPosition()
    {
        var (r, _) = Run("var a = 1;\nint b = \"x\";");
        Assert.False(r.Success);
        var d = Assert.Single(r.Diagnostics, d => d.Severity == "error");
        Assert.Equal(1, d.Line);
    }

    [Fact]
    public void RuntimeErrorReportsLine()
    {
        var (r, host) = Run("Print(\"vorher\");\nvar m = new Model();\nm.Add(\"Gain\", new { K = new object() });");
        Assert.False(r.Success);
        Assert.Contains("Zahl oder double[] erwartet", r.Error);
        Assert.Equal(2, r.ErrorLine);
        Assert.Equal(new[] { "vorher" }, host.Printed);
    }
}
