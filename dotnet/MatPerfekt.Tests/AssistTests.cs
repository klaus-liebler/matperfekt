using MatPerfekt.Compiler;
using Xunit;

// Der Skriptlauf hat statischen Zustand (im Browser gibt es nur einen Thread)
[assembly: CollectionBehavior(DisableTestParallelization = true)]

namespace MatPerfekt.Tests;

public class AssistTests
{
    private static readonly ScriptRunner Runner = new();

    /// <summary>Das Zeichen | markiert die Schreibmarke.</summary>
    private static AssistResult? Ask(string kind, string source, bool blocks = false, ScriptRunner? runner = null) =>
        (runner ?? Runner).Assist(kind, source.Replace("|", ""), source.IndexOf('|'), blocks);
    private static string[] Complete(string source, bool blocks = false, ScriptRunner? runner = null) => [.. (Ask("complete", source, blocks, runner)?.Items ?? []).Select(i => i.Label)];

    [Fact]
    public void CompletesMembers()
    {
        var members = Complete("var A = Eye(2);\nA.|\nvar b = 3;");
        Assert.Contains("Rows", members);
        Assert.DoesNotContain("Eye", members);
        Assert.Contains("Rows", Complete("var A = Eye(2); Print(A.Ro|);"));
        Assert.Contains("Rows", Complete("Mat(\"1 2; 3 4\").|"));
        Assert.Contains("Rows", Complete("inv(Eye(2)).|"));
        Assert.Contains("Select", Complete("double[] x = [1, 2]; var y = x.|"));
        Assert.Contains("Length", Complete("var n = new[] { \"a\" }.Select(s => s.|);"));
        Assert.Contains("PI", Complete("var r = Math.|"));
        Assert.Contains("WriteLine", Complete("System.Console.|"));
    }

    [Fact]
    public void CompletesNames()
    {
        var names = Complete("var kp = 2.0;\n|\nvar later = 1;");
        foreach (var n in new[] { "kp", "Plot", "Sin", "Matrix", "foreach" }) Assert.Contains(n, names);
        Assert.DoesNotContain("later", names);
        Assert.DoesNotContain("Plot", Complete("var A = new |"));
        foreach (var quiet in new[] { "// Text |", "Print(\"Text |\");", "var x|", "var x = 1.|", "Print(\"offen |" }) Assert.Empty(Complete(quiet));
    }

    [Fact]
    public void KnowsWorkspace()
    {
        var runner = new ScriptRunner();
        Assert.True(runner.Command("A = Mat(\"1 2; 3 4\");", (_, _) => "null").Success);
        Assert.Contains("A", Complete("|", runner: runner));
        Assert.Contains("Rows", Complete("A.|", runner: runner));
        Assert.Equal("Matrix A", Ask("hover", "Print(|A);", runner: runner)!.Text);
    }

    [Fact]
    public void ShowsSignatures()
    {
        var s = Ask("signature", "var x = Linspace(0, |")!;
        Assert.Equal("double[] Linspace(double a, double b, int n = 100)", s.Signatures![s.Active].Label);
        Assert.Equal(1, s.Parameter);
        var p = s.Signatures[s.Active].Parameters[1];
        Assert.Equal("double b", s.Signatures[s.Active].Label[p[0]..p[1]]);
        Assert.StartsWith("Matrix Inv(", Ask("signature", "inv(|")!.Signatures![0].Label);
        Assert.Empty(Ask("signature", "var x = Linspace(0, 1);|")!.Signatures!);
        Assert.Contains("Beginnt ein neues Diagrammfenster", Ask("signature", "Figure(|)")!.Signatures![0].Doc);
    }

    [Fact]
    public void DescribesSymbols()
    {
        var h = Ask("hover", "Fi|gure(\"x\");")!;
        Assert.Equal(("void Figure(string title = null)", 0, 6), (h.Text, h.Start, h.Length));
        Assert.StartsWith("Beginnt ein neues Diagrammfenster", h.Doc);
        Assert.Null(Ask("hover", "|= 3")!.Text);
        Assert.Contains("Figure", Complete("Fig|"));
        Assert.StartsWith("Beginnt", Runner.Describe("Figure")!.Doc);
    }

    [Fact]
    public void HelpsWithBlocks()
    {
        const string Head = "[Block(\"X\")] public class X : Block { ";
        Assert.Contains("Output", Complete(Head + "public override | }", blocks: true));
        Assert.Contains("Sin", Complete(Head + "public override void Output(double t) { | } }", blocks: true));
        Assert.DoesNotContain("Plot", Complete(Head + "public override void Output(double t) { | } }", blocks: true));
    }
}
