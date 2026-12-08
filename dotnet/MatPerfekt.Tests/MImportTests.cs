using System.Text.Json;
using MatPerfekt.Compiler;
using MatPerfekt.Compiler.MImport;
using Xunit;
using Xunit.Abstractions;

namespace MatPerfekt.Tests;

/// <summary>.m-Import: MATLAB-Lehrskripte nach C# übersetzen, mit Roslyn kompilieren und ausführen.
/// Unsichere Stellen → #warning (Compilerwarnung), nicht übersetzbare → #error mit dem Original als Kommentar.</summary>
public class MImportTests(ITestOutputHelper log)
{
    private sealed record Lauf(MImportResult Import, ScriptResult Result, List<string> Printed, List<string> Ops);

    private Lauf Run(string m)
    {
        var imp = MTranslator.Translate(m.Replace("\r\n", "\n"), "test.m");
        log.WriteLine(imp.Code);
        var printed = new List<string>(); var ops = new List<string>();
        var result = new ScriptRunner().Run(imp.Code, (op, json) =>
        {
            ops.Add(op);
            if (op == "print") printed.AddRange(JsonSerializer.Deserialize<string>(json)!.Split('\n'));
            return "null";
        });
        foreach (var d in result.Diagnostics) log.WriteLine($"{d.Severity} {d.Line}: {d.Message}");
        if (result.Error != null) log.WriteLine("Fehler: " + result.Error);
        return new(imp, result, printed, ops);
    }

    [Fact]
    public void Lehrskript_PT2_Regelkreis()
    {
        var r = Run("""
            % PT2-Strecke mit P-Regler
            clc; clear all; close all;
            K = 2; T1 = 1; T2 = 0.5;
            G = tf(K, conv([T1 1], [T2 1]));
            Kp = 1.5;
            Gw = feedback(Kp*G, 1);
            info = stepinfo(Gw);
            fprintf('Endwert: %.4f\n', dcgain(Gw));
            fprintf('Überschwingen: %.1f %%\n', info.Overshoot);
            figure; step(Gw); grid on; title('Führungssprung');
            """);
        Assert.True(r.Result.Success, r.Result.Error);
        Assert.DoesNotContain(r.Import.Notes, n => n.Severity == "error");
        Assert.Equal("Endwert: 0.7500", r.Printed[0]);
        Assert.StartsWith("Überschwingen: ", r.Printed[1]);
        Assert.Contains("figure", r.Ops);
    }

    [Fact]
    public void Schleifen_Vektoren_und_Ausgabe()
    {
        var r = Run("""
            t = 0:0.5:2;
            y = zeros(1, length(t));
            for k = 1:length(t)
                y(k) = 1 - exp(-t(k));
            end
            s = 0;
            n = 0;
            while s < 10
                n = n + 1;
                s = s + n;
            end
            if n > 3 && s >= 10
                disp('mehr als drei');
            elseif n == 3
                disp('drei');
            else
                disp('weniger');
            end
            fprintf('%d %d\n', n, s);
            fprintf('%.3f ', y); fprintf('\n');
            m = max(y)
            A = [1 2; 3 4];
            d = det(A);
            disp(['det = ', num2str(d)]);
            """);
        Assert.True(r.Result.Success, r.Result.Error);
        Assert.Equal(["mehr als drei", "4 10", "0.000 0.393 0.632 0.777 0.865 ", "m = 0.86466", "det = -2"], r.Printed.Take(5));
    }

    [Fact]
    public void Funktionen_in_der_Datei_und_anonyme_Funktionen()
    {
        var r = Run("""
            f = @(x) x.^2 + 1;
            [a, b] = grenzen([3 1 4 1 5]);
            fprintf('%g %g %g\n', a, b, f(2));
            fprintf('%g\n', quadrat(3));

            function [lo, hi] = grenzen(v)
                lo = min(v);
                hi = max(v);
            end
            function y = quadrat(x)
                y = x * x;
            end
            """);
        Assert.True(r.Result.Success, r.Result.Error);
        Assert.Equal(["1 5 5", "9"], r.Printed.Take(2));
    }

    [Fact]
    public void Zustandsraum_und_Polvorgabe()
    {
        var r = Run("""
            A = [0 1; -2 -3]; B = [0; 1]; C = [1 0]; D = 0;
            sys = ss(A, B, C, D);
            K = place(A, B, [-4 -5]);
            fprintf('K = [%.4f %.4f]\n', K(1,1), K(1,2));
            p = pole(sys);
            sysd = c2d(sys, 0.1);
            fprintf('%.4f\n', sysd.A(1,1));
            """);
        Assert.True(r.Result.Success, r.Result.Error);
        Assert.Equal("K = [18.0000 6.0000]", r.Printed[0]);
        Assert.Equal("0.9909", r.Printed[1]);
    }

    [Theory]
    [InlineData("x = rand(3);", "rand")]
    [InlineData("tic; x = 1; toc", "tic")]
    [InlineData("s.a = 1;", "Strukturen")]
    [InlineData("c = {1, 'a'};", "Zellenfelder")]
    [InlineData("x = [1 2 3]; y = x(x > 1);", "Vergleich")]
    [InlineData("syms s; G = 1/(s+1);", "syms")]
    [InlineData("z = 3 + 2i;", "komplexe")]
    [InlineData("x = 1; x = 'text';", "wechselt den Typ")]
    [InlineData("eval('x = 1');", "eval")]
    [InlineData("global K", "global")]
    public void Nicht_uebersetzbar_wird_error_mit_Original(string m, string grund)
    {
        var r = Run(m);
        var err = r.Import.Notes.First(n => n.Severity == "error");
        Assert.Contains(grund, err.Message, StringComparison.OrdinalIgnoreCase);
        Assert.Contains($"#error MATLAB-Import, Zeile {err.Line}", r.Import.Code);
        // Original als Kommentar darunter, nichts weggelassen
        Assert.Contains("// MATLAB: " + m.Split('\n')[err.Line - 1].Trim(), r.Import.Code);
        // C#-Compiler bricht ab
        Assert.False(r.Result.Success);
        Assert.Contains(r.Result.Diagnostics, d => d.Severity == "error" && d.Message.Contains("MATLAB-Import"));
    }

    [Fact]
    public void Unsicheres_wird_Compilerwarnung()
    {
        var r = Run("""
            x = [1 2 3];
            y = x';
            format long
            plot(x, y, 'LineWidth', 2);
            """);
        Assert.True(r.Result.Success, r.Result.Error);
        Assert.NotEmpty(r.Import.Notes);
        Assert.All(r.Import.Notes, n => Assert.Equal("warning", n.Severity));
        Assert.Contains(r.Result.Diagnostics, d => d.Severity == "warning" && d.Message.Contains("Transponieren"));
        Assert.Contains(r.Result.Diagnostics, d => d.Severity == "warning" && d.Message.Contains("LineWidth"));
    }

    [Fact]
    public void Syntaxfehler_bleibt_als_Original_erhalten()
    {
        var r = Run("x = [1 2;\ny = 3");
        Assert.Contains(r.Import.Notes, n => n.Severity == "error");
        Assert.Contains("// MATLAB: x = [1 2;", r.Import.Code);
        Assert.Contains("// MATLAB: y = 3", r.Import.Code);
        Assert.False(r.Result.Success);
    }
    /// <summary>Korpus tests/m-import: typische Lehrskripte. Ohne #error übersetzt, läuft, Ausgabe enthält die Zeilen aus *.erwartet.txt
    /// (Werte von Hand nachgerechnet); die übersetzten Skripte stehen als *.cs daneben (Beispiele für docs/m-import.md).</summary>
    public static TheoryData<string> Korpus() => new(Directory.GetFiles(KorpusOrdner(), "*.m").Select(Path.GetFileNameWithoutExtension).Order()!);

    private static string KorpusOrdner()
    {
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d != null; d = d.Parent)
        {
            var p = Path.Combine(d.FullName, "tests", "m-import");
            if (Directory.Exists(p)) return p;
        }
        throw new DirectoryNotFoundException("tests/m-import");
    }

    [Theory]
    [MemberData(nameof(Korpus))]
    public void Korpus_Lehrskripte(string name)
    {
        var dir = KorpusOrdner();
        var r = Run(File.ReadAllText(Path.Combine(dir, name + ".m")));
        Assert.DoesNotContain(r.Import.Notes, n => n.Severity == "error");
        Assert.True(r.Result.Success, r.Result.Error + string.Join("\n", r.Result.Diagnostics.Select(d => d.Message)));
        var erwartet = File.ReadAllLines(Path.Combine(dir, name + ".erwartet.txt")).Where(l => l.Length > 0);
        foreach (var zeile in erwartet) Assert.Contains(zeile, r.Printed);
        // Übersetzung zum Nachlesen ablegen (ohne Datum, damit sie nur bei echten Änderungen wechselt)
        TestFiles.WriteIfChanged(Path.Combine(dir, name + ".cs"), string.Join("\n", r.Import.Code.Split('\n').Where(l => !l.StartsWith("// Aus MATLAB übersetzt:"))));
    }
    /// <summary>docs/m-import.md: Jeder Block ```matlab wird übersetzt; der nächste Block ```csharp muss genau diese Übersetzung
    /// zeigen (ohne die beiden Kopfzeilen). Mit MIMPORT_DOC_UPDATE=1 trägt der Test die Übersetzung ein.</summary>
    [Fact]
    public void Doku_Beispiele()
    {
        var path = Path.Combine(Path.GetDirectoryName(KorpusOrdner())!, "..", "docs", "m-import.md");
        var lines = File.ReadAllText(path).Replace("\r\n", "\n").Split('\n').ToList();
        bool update = Environment.GetEnvironmentVariable("MIMPORT_DOC_UPDATE") == "1";
        int count = 0;
        for (int i = 0; i < lines.Count; i++)
        {
            if (lines[i] != "```matlab") continue;
            int end = lines.FindIndex(i + 1, l => l == "```");
            var m = string.Join("\n", lines.Skip(i + 1).Take(end - i - 1));
            var code = string.Join("\n", MTranslator.Translate(m, "beispiel.m").Code.TrimEnd('\n').Split('\n').Skip(2));
            int cs = lines.FindIndex(end, l => l.StartsWith("```csharp"));
            int csEnd = lines.FindIndex(cs + 1, l => l == "```");
            var shown = string.Join("\n", lines.Skip(cs + 1).Take(csEnd - cs - 1));
            if (update) { lines.RemoveRange(cs + 1, csEnd - cs - 1); lines.InsertRange(cs + 1, code.Split('\n')); }
            else Assert.Equal(code, shown);
            count++;
            i = cs;
        }
        if (update) File.WriteAllText(path, string.Join("\n", lines));
        Assert.True(count >= 3, $"nur {count} Beispiele");
    }
}
