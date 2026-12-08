using System.Text.Json;
using MatPerfekt.Compiler;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>Plotstyle("…") (Api/Graphics.cs): schickt den Namen an die Oberfläche, Fehler von dort werden zur Ausnahme im Skript.</summary>
public class PlotstyleTests
{
    [Fact]
    public void SchicktDenNamenUndGiltBisZumNaechsten()
    {
        var calls = new List<(string Op, string Name)>();
        var r = new ScriptRunner().Run("""
            Plotstyle("stile/bericht.mpstyle.json");
            Plot(new[] { 0.0, 1 }, new[] { 0.0, 1 }, "a", "r--o");
            Plotstyle(null);
            """, (op, json) =>
        {
            if (op == "plotstyle") calls.Add((op, JsonDocument.Parse(json).RootElement.GetProperty("name").GetString()!));
            return "null";
        });
        Assert.True(r.Success, r.Error);
        Assert.Equal(new[] { "stile/bericht.mpstyle.json", "standard" }, calls.Select(c => c.Name));
    }

    [Fact]
    public void FehlerDerOberflaecheWirdZurAusnahme()
    {
        var r = new ScriptRunner().Run("""Plotstyle("fehlt");""", (op, json) =>
            op == "plotstyle" ? JsonSerializer.Serialize(new { error = "Datei \"fehlt.mpstyle.json\" gibt es im Projekt nicht." }) : "null");
        Assert.False(r.Success);
        Assert.Contains("Plotstyle: Datei \"fehlt.mpstyle.json\" gibt es im Projekt nicht.", r.Error);
    }
}
