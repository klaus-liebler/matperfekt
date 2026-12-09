using System.Text.Json;
using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>Readmatrix, Readtable, Readlines, Writematrix, Writetable mit einem Host, der Dateien im Speicher hält.</summary>
[Collection("Host")]
public class FilesTests
{
    private readonly Dictionary<string, string> files = new();

    public FilesTests()
    {
        Host.Call = (op, json) =>
        {
            using var d = JsonDocument.Parse(json);
            var name = d.RootElement.GetProperty("name").GetString()!;
            switch (op)
            {
                case "read-file":
                    return files.TryGetValue(name, out var t) ? JsonSerializer.Serialize(new { path = name, text = t }) : JsonSerializer.Serialize(new { error = $"Datei \"{name}\" gibt es im Projekt nicht." });
                case "write-file":
                    files[name] = d.RootElement.GetProperty("text").GetString()!;
                    return "null";
                default: return "null";
            }
        };
    }

    [Fact]
    public void KommaMitKopfzeile()
    {
        files["m.csv"] = "Zeit,Druck,Temperatur\n0,1.5,20\n0.1,1.75,20.5\n0.2,2,21\n";
        var m = Readmatrix("m.csv");
        Assert.Equal(3, m.Rows); Assert.Equal(3, m.Cols);
        Assert.Equal(1.75, m[1, 1]);
        var t = Readtable("m.csv");
        Assert.Equal(new[] { "Zeit", "Druck", "Temperatur" }, t.Names);
        Assert.Equal(new[] { 20, 20.5, 21 }, t["temperatur"]);
        Assert.Equal(3, t.Height);
        Assert.Throws<KeyNotFoundException>(() => t["Strom"]);
    }

    [Fact]
    public void TextspalteWieKennlinieMessen()
    {
        // CSV aus „Kennlinie messen“: Spalte Richtung mit auf/ab ist Text, wird NaN; die Zeilen bleiben Daten
        files["k.csv"] = "u;y;Streuung;Wartezeit_s;Richtung;eingeschwungen\n0;40;0.2;3;auf;1\n50;30;0.3;3;auf;1\n0;41;0.2;3;ab;1\n";
        var t = Readtable("k.csv");
        Assert.Equal(new[] { "u", "y", "Streuung", "Wartezeit_s", "Richtung", "eingeschwungen" }, t.Names);
        Assert.Equal(new[] { 0.0, 50, 0 }, t["u"]);
        Assert.Equal(new[] { 40.0, 30, 41 }, t["y"]);
        Assert.All(t["Richtung"], v => Assert.True(double.IsNaN(v)));
        // Eine Titelzeile mit Text in einer Zahlenspalte bleibt Kopfzeile
        files["t.csv"] = "Messung vom 3.12.;x\na;b\n1;2\n";
        Assert.Equal(1, Readmatrix("t.csv").Rows);
    }

    [Fact]
    public void DeutschesExcelMitSemikolonUndDezimalkomma()
    {
        files["excel.csv"] = "Messung vom 6.12.2026\nt in s;U in V\n0;1,25\n0,5;2,5\r\n1;-3,75E-1\r\n";
        var t = Readtable("excel.csv");
        Assert.Equal(new[] { "t in s", "U in V" }, t.Names);
        Assert.Equal(new[] { 0, 0.5, 1 }, t[0]);
        Assert.Equal(new[] { 1.25, 2.5, -0.375 }, t["U in V"]);
    }

    [Fact]
    public void TabulatorLeerzeichenLueckenUndNaN()
    {
        files["tab.txt"] = "1\t2\t3\n4\t\t6\n7\t8\n";
        var m = Readmatrix("tab.txt");
        Assert.True(double.IsNaN(m[1, 1]));
        Assert.True(double.IsNaN(m[2, 2]));
        Assert.Equal(new[] { "Var1", "Var2", "Var3" }, Readtable("tab.txt").Names);
        files["ws.dat"] = "  1.5   2e3  NaN\n -1 Inf  0\n";
        var w = Readmatrix("ws.dat");
        Assert.Equal(2000, w[0, 1]);
        Assert.True(double.IsNaN(w[0, 2]));
        Assert.True(double.IsPositiveInfinity(w[1, 1]));
        files["q.csv"] = "\"Name, mit Komma\",x\n1,2\n";
        Assert.Equal(new[] { "Name, mit Komma", "x" }, Readtable("q.csv").Names);
    }

    [Fact]
    public void KopfzeilenUndTrennerErzwingen()
    {
        files["z.csv"] = "1,2\n3,4\n5,6\n";
        Assert.Equal(2, Readmatrix("z.csv", headerLines: 1).Rows);
        Assert.Equal(1, Readmatrix("z.csv", delimiter: ";").Cols); // "1,2" mit ; als Trenner: Dezimalkomma 1.2
        Assert.Equal(1.2, Readmatrix("z.csv", delimiter: ";")[0, 0]);
    }

    [Fact]
    public void SchreibenUndWiederLesen()
    {
        var m = Matrix.FromRows(new[] { 1.0, 0.1 + 0.2 }, new[] { double.NaN, -1e-20 });
        Writematrix(m, "out.csv");
        Assert.Equal("1,0.30000000000000004\nNaN,-1E-20\n", files["out.csv"]);
        var back = Readmatrix("out.csv");
        Assert.Equal(0.1 + 0.2, back[0, 1]);
        Assert.True(double.IsNaN(back[1, 0]));
        Writematrix(m, "de.csv", ";");
        Assert.StartsWith("1;0,30000000000000004", files["de.csv"]);
        Assert.Equal(0.1 + 0.2, Readmatrix("de.csv")[0, 1]);
        Writetable(Table(("t", [0, 1]), ("y", [2, 3])), "tab.csv");
        Assert.Equal("t,y\n0,2\n1,3\n", files["tab.csv"]);
        Assert.Equal(new[] { 2.0, 3 }, Readtable("tab.csv")["y"]);
        Writelines(["a", "b"], "l.txt");
        Assert.Equal(new[] { "a", "b" }, Readlines("l.txt"));
        Writematrix([1.0, 2, 3], "row.csv");
        Assert.Equal("1,2,3\n", files["row.csv"]);
    }

    [Fact]
    public void Fehler()
    {
        Assert.Contains("gibt es im Projekt nicht", Assert.Throws<ArgumentException>(() => Readmatrix("fehlt.csv")).Message);
        files["leer.csv"] = "\n\n";
        Assert.Throws<ArgumentException>(() => Readmatrix("leer.csv"));
        files["text.csv"] = "a,b\nc,d\n";
        Assert.Contains("Keine Zeile mit Zahlen", Assert.Throws<ArgumentException>(() => Readmatrix("text.csv")).Message);
        Assert.Throws<ArgumentException>(() => Table(("a", [1.0]), ("b", [1.0, 2])));
    }
}
