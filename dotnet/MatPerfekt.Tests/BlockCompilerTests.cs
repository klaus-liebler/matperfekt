using MatPerfekt.Compiler;
using Xunit;

namespace MatPerfekt.Tests;

public class BlockCompilerTests
{
    private const string Saturation = """
        [Block("Sättigung", Category = "Mathematik")]
        public sealed class Saturation : Block
        {
            [Input]  public double U;
            [Output] public double Y;
            [Param(Tunable = true)] public double Min = -1.0;
            [Param(Tunable = true)] public double Max =  1.0;
            public override void Output(double t) => Y = Clamp(U, Min, Max);
        }
        """;

    private const string Pt1 = """
        [Block("PT1 (C#)", Category = "Kontinuierlich", DirectFeedthrough = false)]
        public sealed class Pt1 : Block
        {
            [Input] public double U;
            [Output] public double Y;
            [State] public double X;
            [Derivative] public double DX;
            [Param] public double K = 2, T = 0.5, X0 = 0.25;
            public override void Init() => X = X0;
            public override void Output(double t) => Y = X;
            public override void Derivative(double t) => DX = (K * U - X) / T;
        }
        """;

    [Fact]
    public void FindsBlockWithPortsAndParams()
    {
        var c = new BlockCompiler();
        var r = c.Compile(Saturation);
        Assert.True(r.Success, string.Join("\n", r.Diagnostics.Select(d => d.Message)));
        var b = Assert.Single(r.Blocks);
        Assert.Equal("Sättigung", b.Name);
        Assert.Equal("Mathematik", b.Category);
        Assert.True(b.DirectFeedthrough);
        Assert.Equal(new[] { "U" }, b.Inputs);
        Assert.Equal(new[] { "Y" }, b.Outputs);
        Assert.Equal(new[] { new ParamInfo("Min", -1, true), new ParamInfo("Max", 1, true) }, b.Params);
    }

    [Fact]
    public void RunsOutputWithParams()
    {
        var c = new BlockCompiler();
        var b = c.Compile(Saturation).Blocks[0];
        var inst = new BlockInstance(c.Types[b.Type]);
        inst.SetParam("Max", 0.5);
        inst.Init();
        Assert.Equal(new[] { 0.5 }, inst.Output(0, [3.0], []));
        Assert.Equal(new[] { -1.0 }, inst.Output(0, [-7.0], []));
        Assert.Equal(new[] { 0.2 }, inst.Output(0, [0.2], []));
    }

    [Fact]
    public void ContinuousStates()
    {
        var c = new BlockCompiler();
        var r = c.Compile(Pt1);
        Assert.True(r.Success, string.Join("\n", r.Diagnostics.Select(d => d.Message)));
        var b = r.Blocks[0];
        Assert.False(b.DirectFeedthrough);
        Assert.Equal(1, b.States);
        var inst = new BlockInstance(c.Types[b.Type]);
        Assert.Equal(new[] { 0.25 }, inst.Init());
        Assert.Equal(new[] { 0.75 }, inst.Output(0, [1.0], [0.75]));
        Assert.Equal(new[] { (2 * 1.0 - 0.75) / 0.5 }, inst.Derivative(0, [1.0], [0.75]));
    }

    [Fact]
    public void ReportsErrorsWithPosition()
    {
        var r = new BlockCompiler().Compile("""
            [Block("X")]
            public class X : Block
            {
                public override void Output(double t) { int a = "text"; }
            }
            """);
        Assert.False(r.Success);
        var d = Assert.Single(r.Diagnostics, d => d.Severity == "error");
        Assert.Equal("CS0029", d.Id);
        Assert.Equal(3, d.Line);
    }

    [Fact]
    public void RejectsMismatchedStates()
    {
        var r = new BlockCompiler().Compile("""
            [Block("Kaputt")]
            public class K : Block { [State] public double X; public override void Output(double t) { } }
            """);
        Assert.False(r.Success);
        Assert.Contains(r.Diagnostics, d => d.Id == "MP0001");
    }

    [Fact]
    public void RecompileReplacesTypes()
    {
        var c = new BlockCompiler();
        c.Compile(Saturation);
        c.Compile(Pt1);
        Assert.Single(c.Types);
        Assert.Equal("Pt1", c.Types.Values.Single().ClrType.Name);
    }
}
