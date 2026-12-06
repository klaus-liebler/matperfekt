using System.Text.Json;
using MatPerfekt.Compiler;
using Xunit;

namespace MatPerfekt.Tests;

/// <summary>
/// Jeder Versuch aus web/tutorials/*/*.cs lässt sich übersetzen, läuft ohne Fehler an, rechnet nach einer Änderung neu
/// und übersteht einige Takte (laufende Versuche). Die Darstellung prüft der Browsertest.
/// </summary>
public class TutorialScriptTests
{
    private static readonly string Root = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../../web/tutorials"));

    public static IEnumerable<object[]> Scripts() =>
        Directory.EnumerateFiles(Root, "*.cs", SearchOption.AllDirectories).Order().Select(f => new object[] { Path.GetRelativePath(Root, f).Replace('\\', '/') });

    private sealed class Host
    {
        public readonly List<(string Op, string Json)> Calls = new();
        public string Call(string op, string json) { Calls.Add((op, json)); return "null"; }
        public List<JsonElement> Ui => Calls.Where(c => c.Op == "ui").SelectMany(c => JsonDocument.Parse(c.Json).RootElement.EnumerateArray().Select(e => e.Clone())).ToList();
    }

    [Theory]
    [MemberData(nameof(Scripts))]
    public void ExperimentRuns(string file)
    {
        var runner = new ScriptRunner();
        runner.ResetUi();
        var host = new Host();
        var r = runner.Run(File.ReadAllText(Path.Combine(Root, file)), host.Call);
        Assert.True(r.Success, $"{file}: {r.Error} {string.Join("; ", (r.Diagnostics ?? []).Where(d => d.Severity == "error").Select(d => $"Zeile {d.Line}: {d.Message}"))}");
        var ui = host.Ui;
        bool live = ui.Any(u => u.GetProperty("op").GetString() == "live"), interact = ui.Any(u => u.GetProperty("op").GetString() == "interact");
        Assert.True(live || interact, $"{file}: weder Interact noch Live");
        // Jedes Bedienelement einmal verstellen (Mitte bzw. zweite Option), Taster drücken
        foreach (var c in ui.Where(u => u.GetProperty("op").GetString() == "control"))
        {
            string name = c.GetProperty("name").GetString()!;
            object? value = c.GetProperty("kind").GetString() switch
            {
                "slider" => (c.GetProperty("min").GetDouble() + c.GetProperty("max").GetDouble()) / 2,
                "choice" => c.GetProperty("options")[Math.Min(1, c.GetProperty("options").GetArrayLength() - 1)].GetString(),
                "toggle" => true,
                _ => null,
            };
            string? json = c.GetProperty("kind").GetString() == "button" ? JsonSerializer.Serialize(new { press = name })
                : value == null ? null : JsonSerializer.Serialize(new { values = new Dictionary<string, object> { [name] = value } });
            if (json == null) continue;
            Ok(runner.Dispatch(json, host.Call), json);
            if (live) for (int i = 0; i < 5; i++) Ok(runner.Dispatch("""{"tick":0.05}""", host.Call), "Takt");
        }
        if (live) for (int i = 0; i < 40; i++) Ok(runner.Dispatch("""{"tick":0.1}""", host.Call), "Takt");
        void Ok(string? error, string after) => Assert.True(error == null, $"{file}, nach {after}: {error}");
    }
}
