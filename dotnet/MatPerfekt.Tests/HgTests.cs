using System.Text.Json;
using MatPerfekt.Compiler;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>Grafikobjekte (Api/Hg.cs): Makehgtform, Meldungen von Patch, Hgtransform, Animatedline an die Oberfläche.</summary>
public class HgTests
{
    private static (List<(string Op, JsonElement Json)> Calls, ScriptResult Result) Run(string src)
    {
        var calls = new List<(string, JsonElement)>();
        var r = new ScriptRunner().Run(src, (op, json) => { calls.Add((op, JsonDocument.Parse(json).RootElement.Clone())); return "null"; });
        return (calls, r);
    }

    [Fact]
    public void MakehgtformMultipliziertDerReiheNach()
    {
        var m = MatPerfekt.Scripting.Script.Makehgtform("translate", new[] { 1.0, 2, 3 }, "zrotate", Math.PI / 2);
        // Punkt (1|0|0) erst gedreht (0|1|0), dann verschoben (1|3|3)
        Assert.Equal(1, m[0, 0] * 1 + m[0, 3], 9);
        Assert.Equal(3, m[1, 0] * 1 + m[1, 3], 9);
        Assert.Equal(3, m[2, 3], 9);
        var s = MatPerfekt.Scripting.Script.Makehgtform("scale", new[] { 2.0, 3, 4 });
        Assert.Equal(new[] { 2.0, 3, 4, 1 }, new[] { s[0, 0], s[1, 1], s[2, 2], s[3, 3] });
        Assert.Throws<ArgumentException>(() => MatPerfekt.Scripting.Script.Makehgtform("translate"));
        Assert.Throws<ArgumentException>(() => MatPerfekt.Scripting.Script.Makehgtform("translate", new[] { 1.0 }));
    }

    [Fact]
    public void ObjekteMeldenSichMitKennung()
    {
        var (calls, r) = Run("""
            var t = Hgtransform();
            var p = Patch(t, new[] { 0.0, 1, 0 }, new[] { 0.0, 0, 1 }, "red", alpha: 0.4);
            var a = Animatedline("#888", maxPoints: 10);
            a.AddPoints(new[] { 1.0, 2 }, new[] { 3.0, 4 });
            a.ClearPoints();
            t.Matrix = Makehgtform("xrotate", 0.0);
            t.Visible = false;
            Drawnow(); Pause(0.1);
            """);
        Assert.True(r.Success, r.Error);
        Assert.Equal(new[] { "hgtransform", "patch", "plot", "al-add", "al-clear", "hg-set", "hg-set", "drawnow", "pause" }, calls.Select(c => c.Op).Where(o => o != "vars"));
        var id = calls[0].Json.GetProperty("id").GetString();
        Assert.Equal(16, calls[0].Json.GetProperty("matrix").GetArrayLength());
        Assert.Equal(id, calls[1].Json.GetProperty("parent").GetString());
        Assert.Equal(0.4, calls[1].Json.GetProperty("alpha").GetDouble());
        Assert.Equal(10, calls[2].Json.GetProperty("max").GetInt32());
        Assert.Equal(calls[2].Json.GetProperty("id").GetString(), calls[3].Json.GetProperty("id").GetString());
        Assert.False(calls[6].Json.GetProperty("visible").GetBoolean());
    }

    [Fact]
    public void FalscheAngabenWerdenGemeldet()
    {
        Assert.False(Run("Patch(new[] { 0.0, 1 }, new[] { 0.0 });").Result.Success);
        Assert.False(Run("Patch(new[] { 0.0, 1 }, new[] { 0.0, 1 }, alpha: 2);").Result.Success);
        Assert.False(Run("var t = Hgtransform(); t.Matrix = Eye(3);").Result.Success);
        Assert.False(Run("Animatedline(maxPoints: 0);").Result.Success);
    }
}
