using System.Text.Json;
using MatPerfekt.Compiler;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>
/// Save und Load (Workspace-Datei *.mpws, .mat über die Web-App) mit einem Host, der Projektdateien im Speicher hält.
/// Die Beispiele stehen auch in docs/script-api.md, Abschnitt „Workspace speichern und laden“.
/// </summary>
public class WorkspaceFileTests
{
    private readonly Dictionary<string, string> files = new();
    private readonly List<string> printed = new();

    private string Host(string op, string json)
    {
        switch (op)
        {
            case "print": printed.Add(JsonSerializer.Deserialize<string>(json)!); return "null";
            case "read-file":
            {
                using var d = JsonDocument.Parse(json);
                var name = d.RootElement.GetProperty("name").GetString()!;
                return files.TryGetValue(name, out var t) ? JsonSerializer.Serialize(new { path = name, text = t }) : JsonSerializer.Serialize(new { error = $"Datei \"{name}\" gibt es im Projekt nicht." });
            }
            case "write-file":
            {
                using var d = JsonDocument.Parse(json);
                files[d.RootElement.GetProperty("name").GetString()!] = d.RootElement.GetProperty("text").GetString()!;
                return "null";
            }
            default: return "null";
        }
    }

    private void Ok(ScriptResult r) => Assert.True(r.Success, r.Error + string.Join("; ", r.Diagnostics.Select(d => d.Message)));

    [Fact]
    public void AlleTypenHinUndZurueck()
    {
        var a = new ScriptRunner();
        Ok(a.Run("""
            double k = 2.5;
            int n = -3;
            bool an = true;
            string text = "Grüße \"Welt\"";
            double[] kurz = { 1, double.NaN, double.NegativeInfinity };
            double[] lang = Linspace(0, 1, 1001);
            int[] zahlen = { 1, 2, 3 };
            bool[] bits = { true, false };
            string[] namen = { "u", "y" };
            var A = Matrix.FromRows(new[] { 1.0, 2, 3 }, new[] { 4.0, 5, 6 });
            var z = new Complex(1, -2);
            var G = Tf(new[] { 2.0 }, new[] { 1.0, 3 });
            var S = Ss(G);
            var sig = new TimeSeries(new[] { 0.0, 1 }, new[] { 5.0, 6 });
            Func<double, double> f = x => x;
            Save("alles");
            """, Host));
        var text = files["alles.mpws"];
        Assert.Contains("\"format\": \"MatPerfekt-Workspace\"", text.Replace("\":\"", "\": \""));
        Assert.Contains("\"f64\"", text); // 1001 Zahlen als Base64
        Assert.Contains("nicht gespeichert (Typ nicht übertragbar): f (Func<double, double>)", printed.Single());

        var b = new ScriptRunner();
        Ok(b.Run("""
            Load("alles");
            Print($"{k} {n} {an} {text} {kurz[1]} {kurz[2]} {lang.Length} {lang[500]} {zahlen[2]} {bits[1]} {namen[1]}");
            Print($"{A[1, 2]} {A.Cols} {z.Real} {z.Imaginary} {Dcgain(G)} {S.Order} {sig.Y[1]}");
            """, Host));
        Assert.Equal(["2.5 -3 True Grüße \"Welt\" NaN -Infinity 1001 0.5 3 False y", "6 3 1 -2 0.6666666666666666 1 6"], printed.Skip(1));
        // Nach dem Lauf stehen die Variablen im Workspace
        Assert.Equal(0.5, b.Evaluate(["lang[500]"])[0].Value![0]);
    }

    [Fact]
    public void NurAusgewaehlteVariablenUndStructWieSEqualsLoad()
    {
        var a = new ScriptRunner();
        Ok(a.Run("""double u = 1; double y = 2; double rest = 3; Save("messung", "u", "y");""", Host));
        Assert.DoesNotContain("rest", files["messung.mpws"]);
        var b = new ScriptRunner();
        Ok(b.Run("""
            var s = Load("messung.mpws", "y");
            Print($"{s.Count} {s.Get<double>("y")} {y}");
            """, Host));
        Assert.Equal("1 2 2", printed.Single());
        var fehlt = b.Run("""Load("messung", "w");""", Host);
        Assert.False(fehlt.Success);
        Assert.Contains("enthält w nicht. Vorhanden: u, y", fehlt.Error);
        Assert.Contains("weder gibtsnicht.mpws noch gibtsnicht.mat", b.Run("""Load("gibtsnicht");""", Host).Error);
        Assert.Contains(".mat-Dateien schreibt MatPerfekt nicht", b.Run("""Save("x.mat");""", Host).Error);
    }

    [Fact]
    public void LoadUeberschreibtGleichnamigeVariablenAuchMitAnderemTyp()
    {
        var r = new ScriptRunner();
        Ok(r.Command("y = 5", Host));
        files["d.mpws"] = """{"format":"MatPerfekt-Workspace","version":1,"vars":[{"name":"y","type":"double[]","value":[1,2,3]}],"skipped":[]}""";
        Ok(r.Command("load d", Host));
        Assert.Equal([1, 2, 3], r.Evaluate(["y"])[0].Value!);
    }

    [Fact]
    public void BefehlsformImCommandWindow()
    {
        var r = new ScriptRunner();
        Ok(r.Command("u = 4; y = 7; w = 1;", Host));
        Ok(r.Command("save versuch u y", Host));
        Assert.Contains("\"u\"", files["versuch.mpws"]);
        Assert.DoesNotContain("\"w\"", files["versuch.mpws"]);
        var neu = new ScriptRunner();
        Ok(neu.Command("load versuch", Host));
        Assert.Equal(7, neu.Evaluate(["y"])[0].Value![0]);
        // ohne Semikolon: kein ans
        Ok(neu.Command("Load(\"versuch\", \"u\")", Host));
        Assert.Equal(4, neu.Evaluate(["u"])[0].Value![0]);
    }

    [Fact]
    public void FehlerVorLoadLaesstKeineLeerenVariablenZurueck()
    {
        files["d.mpws"] = """{"format":"MatPerfekt-Workspace","version":1,"vars":[{"name":"neu","type":"double","value":1}],"skipped":[]}""";
        var r = new ScriptRunner();
        Assert.False(r.Run("""throw new Exception("vorher"); Load("d");""", Host).Success);
        Assert.NotNull(r.Evaluate(["neu"])[0].Error);
    }

    /// <summary>So liefert die Web-App eine .mat-Datei (MATLAB v7) an Load: übersetzt in das Workspace-Format.</summary>
    [Fact]
    public void MatDateiAusDerWebApp()
    {
        files["dryer.mat"] = """
            {"format":"MatPerfekt-Workspace","version":1,"vars":[
             {"name":"u2","type":"double[]","value":{"f64":"AAAAAAAA8D8AAAAAAAAAQAAAAAAAAAhAAAAAAAAAEEAAAAAAAAAUQAAAAAAAABhAAAAAAAAAHEAAAAAAAAAgQAAAAAAAACJAAAAAAAAAJEAAAAAAAAAmQAAAAAAAAChAAAAAAAAAKkAAAAAAAAAsQAAAAAAAAC5AAAAAAAAAMEA="}},
             {"name":"M","type":"Matrix","value":{"rows":2,"cols":2,"v":[1,2,3,4]}},
             {"name":"zv","type":"Complex[]","re":[1,2],"im":[0,-1]},
             {"name":"st","type":"Struct","fields":[{"name":"a","type":"double","value":1},{"name":"inner","type":"Struct","fields":[{"name":"txt","type":"string","value":"hallo"}]}]},
             {"name":"sa","type":"Struct[]","items":[{"fields":[{"name":"x","type":"double","value":1}]},{"fields":[{"name":"x","type":"double","value":2}]}]},
             {"name":"ce","type":"object[]","items":[{"type":"double","value":3},{"type":"string","value":"vier"}]}
            ],"skipped":[{"name":"dat","type":"iddata","reason":"MATLAB-Objekt (Klasse iddata) kann MatPerfekt nicht lesen"}]}
            """;
        var r = new ScriptRunner();
        Ok(r.Run("""
            Load("dryer.mat");
            var inner = st.Get<Struct>("inner");
            Print($"{u2.Length} {u2[^1]} {M[1, 0]} {zv[1].Imaginary} {st.Get<double>("a")} {inner.Get<string>("txt")} {sa.Length} {sa[1].Get<double>("x")} {ce[1]}");
            """, Host));
        Assert.Contains("nicht geladen: dat (MATLAB-Objekt (Klasse iddata) kann MatPerfekt nicht lesen)", printed[0]);
        Assert.Equal("16 16 3 -1 1 hallo 2 2 vier", printed[1]);
        // und wieder gespeichert: Struct, Struct[] und object[] bleiben erhalten
        Ok(r.Run("""Save("kopie", "st", "sa", "ce");""", Host));
        var neu = new ScriptRunner();
        printed.Clear();
        Ok(neu.Run("""Load("kopie"); Print($"{st.Get<Struct>("inner").Get<string>("txt")} {sa[0].Get<double>("x")} {ce[0]}");""", Host));
        Assert.Equal("hallo 1 3", printed.Single());
    }
}
