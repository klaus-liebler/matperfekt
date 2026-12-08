using System.Globalization;
using System.Text.RegularExpressions;

namespace MatPerfekt.Tests;

/// <summary>
/// Von Tests erzeugte Dateien im Repo (Fixtures wie web/test/fixtures/control.json, Berichte bericht_*.md): nur schreiben,
/// wenn sich etwas wirklich ändert. Zahlen dürfen um Rundungsrauschen abweichen (1e-9 absolut bzw. relativ), der Text
/// dazwischen und die Zeilenenden zählen nicht. Sonst stünde die Datei nach jedem Testlauf als geändert in git.
/// </summary>
public static partial class TestFiles
{
    [GeneratedRegex(@"[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?")]
    private static partial Regex Number();

    public const double Tolerance = 1e-9;

    /// <summary>Schreibt text nach path, außer der Inhalt dort ist bis auf Rauschen gleich. Antwort: geschrieben?</summary>
    public static bool WriteIfChanged(string path, string text)
    {
        if (File.Exists(path) && Same(File.ReadAllText(path), text)) return false;
        File.WriteAllText(path, text);
        return true;
    }

    /// <summary>Gleich bis auf Zeilenenden und Zahlen, die höchstens um Tolerance (absolut oder relativ) abweichen</summary>
    public static bool Same(string a, string b)
    {
        a = a.Replace("\r\n", "\n"); b = b.Replace("\r\n", "\n");
        if (a == b) return true;
        if (Number().Replace(a, "#") != Number().Replace(b, "#")) return false;
        var x = Number().Matches(a); var y = Number().Matches(b);
        for (int i = 0; i < x.Count; i++)
        {
            if (x[i].Value == y[i].Value) continue;
            if (!double.TryParse(x[i].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var p)
                || !double.TryParse(y[i].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var q)) return false;
            if (Math.Abs(p - q) > Tolerance * Math.Max(1, Math.Max(Math.Abs(p), Math.Abs(q)))) return false;
        }
        return true;
    }
}
