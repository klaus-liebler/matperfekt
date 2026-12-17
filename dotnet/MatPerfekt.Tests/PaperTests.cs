using System.Text.Json;
using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>
/// Latex(x) und Paper.Value/Table/Figure/Compile (Api/Paper.cs). Matrix wie latex(sym(A)) in MATLAB (Doku „latex“:
/// latex(sym([1 2; 3 4])) → \left(\begin{array}{cc} 1 &amp; 2\\ 3 &amp; 4 \end{array}\right)), Zahlen mit Dezimalkomma.
/// </summary>
[Collection("Host")]
public class PaperTests
{
    private readonly List<(string Op, JsonElement Q)> asked = new();
    private string reply = "null";

    public PaperTests()
    {
        Host.Call = (op, json) => { asked.Add((op, JsonDocument.Parse(json).RootElement.Clone())); return reply; };
    }

    [Fact]
    public void ZahlenMitDezimalkomma()
    {
        Assert.Equal("2{,}5", Latex(2.5));
        Assert.Equal("-0{,}125", Latex(-0.125));
        Assert.Equal("3", Latex(3.0));
        Assert.Equal("0", Latex(0.0));
        Assert.Equal(@"1{,}5 \cdot 10^{-5}", Latex(1.5e-5));
        Assert.Equal(@"10^{6}", Latex(1e6));
        Assert.Equal("3{,}1416", Latex(Math.PI));
        Assert.Equal("3{,}14", Latex(Math.PI, "%.2f"));
        Assert.Equal(@"\infty", Latex(double.PositiveInfinity));
    }

    [Fact]
    public void MatrixWieMatlab()
    {
        // MATLAB: latex(sym([1 2; 3 4]))
        Assert.Equal(@"\left(\begin{array}{cc} 1 & 2\\ 3 & 4 \end{array}\right)", Latex(new Matrix(new double[,] { { 1, 2 }, { 3, 4 } })));
        Assert.Equal(@"\left(\begin{array}{c} 1{,}5\\ -2 \end{array}\right)", Latex(new[] { 1.5, -2 }));
        Assert.Equal("7", Latex(new Matrix(new double[,] { { 7 } })));
    }

    [Fact]
    public void UebertragungsfunktionUndZustandsmodell()
    {
        var g = new Tf([2], [1, 0.8, 1]);
        Assert.Equal(@"\frac{2}{s^{2}+0{,}8\,s+1}", Latex(g));
        Assert.Equal(@"\frac{s-1}{s^{3}+2\,s}", Latex(new Tf([1, -1], [1, 0, 2, 0])));
        Assert.Equal(@"\frac{1}{s+1}\,\mathrm{e}^{-0{,}5\,s}", Latex(new Tf([1], [1, 1]) { InputDelay = 0.5 }));
        Assert.Equal(@"\frac{0{,}5}{z-0{,}9}", Latex(new Tf([0.5], [1, -0.9], 0.1)));
        Assert.Equal("4", Latex(new Tf([4], [1])));
        var s = new Ss(new Matrix(new double[,] { { 0, 1 }, { -2, -3 } }), Matrix.Column(0, 1), new Matrix(new double[,] { { 1, 0 } }), Matrix.Zeros(1, 1));
        Assert.Equal(@"A = \left(\begin{array}{cc} 0 & 1\\ -2 & -3 \end{array}\right),\quad B = \left(\begin{array}{c} 0\\ 1 \end{array}\right),\quad C = \left(\begin{array}{cc} 1 & 0 \end{array}\right),\quad D = 0", Latex(s));
    }

    [Fact]
    public void ValueSchicktMakro()
    {
        Paper.Value("Kp", 2.5);
        Paper.Value("Tn", 0.0123, "%.1f", "ms");
        Paper.Value("Aw", -1.5e-5, null, "m^2");
        Paper.Value("Gs", Latex(new Tf([1], [1, 1])));
        Assert.All(asked, a => Assert.Equal("paper", a.Op));
        Assert.Equal(["Kp", "Tn", "Aw", "Gs"], asked.Select(a => a.Q.GetProperty("name").GetString()));
        Assert.Equal(["2{,}5", @"0{,}0\,\textnormal{ms}", @"\ensuremath{-1{,}5 \cdot 10^{-5}}\,\textnormal{m\textasciicircum{}2}", @"\frac{1}{s+1}"], asked.Select(a => a.Q.GetProperty("tex").GetString()));
        Assert.Equal(2.5, asked[0].Q.GetProperty("value").GetDouble());
        Assert.Throws<ArgumentException>(() => Paper.Value("K_p", 1));
        Assert.Throws<ArgumentException>(() => Paper.Value("K1", 1));
        Assert.Throws<ArgumentException>(() => Paper.Value("frac", 1));
    }

    [Fact]
    public void TabelleMitKopf()
    {
        var m = new Matrix(new double[,] { { 1, 0.5 }, { 2, -0.25 } });
        string tex = Paper.TableTex("messung", m, ["t in s", "x_1"], "Messwerte");
        Assert.Equal("\\begin{table}[htbp]\n  \\centering\n  \\caption{Messwerte}\n  \\label{tab:messung}\n  \\begin{tabular}{rr}\n    \\hline\n    t in s & x\\_1 \\\\\n    \\hline\n" +
            "    1 & 0{,}5 \\\\\n    2 & $-0{,}25$ \\\\\n    \\hline\n  \\end{tabular}\n\\end{table}\n", tex);
        Paper.Table("messung", m, ["t in s", "x_1"], "Messwerte");
        Assert.Equal("table", asked[0].Q.GetProperty("op").GetString());
        Assert.Equal(tex, asked[0].Q.GetProperty("tex").GetString());
        Assert.Throws<ArgumentException>(() => Paper.Table("a b", m));
        Assert.Throws<ArgumentException>(() => Paper.Table("x", m, ["nur eine"]));
    }

    [Fact]
    public void FigureUndCompile()
    {
        Paper.Figure(2, "sprung", 500, 250);
        Paper.Figure("aktuell");
        Paper.Compile();
        Assert.Equal(["figure", "figure", "compile"], asked.Select(a => a.Q.GetProperty("op").GetString()));
        Assert.Equal(2, asked[0].Q.GetProperty("figure").GetInt32());
        Assert.Equal(0, asked[1].Q.GetProperty("figure").GetInt32());
        Assert.Equal(560, asked[1].Q.GetProperty("width").GetInt32());
        reply = JsonSerializer.Serialize(new { error = "Kein Paper offen" });
        var e = Assert.Throws<InvalidOperationException>(() => Paper.Compile());
        Assert.Contains("Kein Paper offen", e.Message);
    }
}
