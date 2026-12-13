using System.Globalization;
using System.Numerics;
using System.Text;
using System.Text.RegularExpressions;
using MatPerfekt.Scripting;
using Xunit;
using Xunit.Abstractions;

namespace MatPerfekt.Tests;

/// <summary>
/// Vergleich der Schaltungssimulation (Spice, Api/Circuit.cs) mit LTspice und ngspice: tests/spice-vergleich/schaltungen
/// enthält die Netzlisten, referenz/&lt;quelle&gt; die Kurven (ASCII-Rawdateien) und .meas-Werte der Referenz, erzeugt mit
/// ltspice-referenz.ps1 bzw. ngspice-referenz.sh. Fehlt eine Referenz, wird die Schaltung übersprungen. Verglichen werden
/// alle Knotenspannungen und Quellenströme, die beide haben: Zeit- und Kennlinien bezogen auf den Wertebereich, Frequenzgänge
/// in dB und Grad, Arbeitspunkte relativ, dazu die .meas-Werte. Toleranzen in der Netzliste: „* vergleich: tran=0.02“, nur für eine Quelle „* vergleich ltspice: …“.
/// Ergebnis je Quelle in tests/spice-vergleich/bericht_&lt;quelle&gt;.md.
/// </summary>
[Collection("Host")]
public class SpiceVergleichTests
{
    private readonly ITestOutputHelper output;
    public SpiceVergleichTests(ITestOutputHelper output) { this.output = output; }

    /// <summary>Vorgaben: Kurven bezogen auf den Wertebereich, ac in dB und Grad, op und .meas relativ</summary>
    private static readonly Dictionary<string, double> Vorgabe = new()
    {
        ["tran"] = 0.01, ["dc"] = 0.005, ["ac_db"] = 0.1, ["ac_grad"] = 1, ["op"] = 1e-4, ["meas"] = 5e-3,
    };

    public static IEnumerable<object[]> Quellen() => [["ltspice"], ["ngspice"]];

    [Theory]
    [MemberData(nameof(Quellen))]
    public void GleichWieReferenz(string quelle)
    {
        string dir = Ordner(), refDir = Path.Combine(dir, "referenz", quelle);
        var zeilen = new List<Zeile>();
        foreach (var cir in Directory.GetFiles(Path.Combine(dir, "schaltungen"), "*.cir").Order(StringComparer.Ordinal))
        {
            var name = Path.GetFileNameWithoutExtension(cir);
            var raw = Path.Combine(refDir, name + ".raw");
            if (!File.Exists(raw)) { zeilen.Add(new(name, "–", double.NaN, double.NaN, "keine Referenz")); continue; }
            var text = File.ReadAllText(cir);
            var (tol, ohne) = Toleranzen(text, quelle);
            SpiceResult r;
            try { r = SpiceEngine.Run(text, "", null); }
            catch (Exception e) { zeilen.Add(new(name, "Lauf", double.NaN, 0, e.Message.Split('\n')[0])); continue; }
            zeilen.AddRange(Vergleiche(name, r, LeseRaw(raw), tol, ohne));
            var meas = Path.Combine(refDir, name + ".meas");
            if (File.Exists(meas))
                foreach (var (m, soll) in File.ReadAllLines(meas).Select(l => l.Split('=')).Where(p => p.Length == 2)
                             .Select(p => (p[0].Trim(), double.Parse(p[1], CultureInfo.InvariantCulture))))
                {
                    var ist = r.Meas.TryGetValue(m, out var v) ? v : double.NaN;
                    zeilen.Add(new(name, $".meas {m}", Math.Abs(ist - soll) / Math.Max(Math.Abs(soll), 1e-12), tol["meas"], string.Create(CultureInfo.InvariantCulture, $"{ist:G6} statt {soll:G6}")));
                }
        }
        if (!Directory.Exists(refDir)) { output.WriteLine($"Keine Referenzen unter {refDir}: {(quelle == "ltspice" ? "ltspice-referenz.ps1" : "ngspice-referenz.sh")} ausführen"); return; }

        var version = File.Exists(Path.Combine(refDir, "VERSION")) ? File.ReadAllText(Path.Combine(refDir, "VERSION")).Trim() : "";
        var titel = quelle == "ltspice" ? $"LTspice {version}" : version.StartsWith("ngspice") ? version.Replace('-', ' ') : $"{quelle} {version}";
        var sb = new StringBuilder($"# Schaltungsvergleich mit {titel.Trim()}\n\nErzeugt von `SpiceVergleichTests`. Abweichung: Kurven bezogen auf den Wertebereich, ac in dB bzw. Grad, op und .meas relativ.\n\n| Schaltung | Größe | Abweichung | Toleranz | Ergebnis | Hinweis |\n|---|---|---|---|---|---|\n");
        foreach (var z in zeilen)
            sb.Append($"| {z.Schaltung} | {z.Groesse} | {Zahl(z.Abweichung)} | {Zahl(z.Toleranz)} | {(z.Ok ? "gleich" : z.Uebersprungen ? "–" : "**abweichend**")} | {z.Hinweis.Replace("|", "/")} |\n");
        var bad = zeilen.Where(z => !z.Ok && !z.Uebersprungen).ToList();
        sb.Append($"\n{zeilen.Count(z => z.Ok)} gleich, {bad.Count} abweichend, {zeilen.Count(z => z.Uebersprungen)} ohne Referenz.\n");
        File.WriteAllText(Path.Combine(dir, $"bericht_{quelle}.md"), sb.ToString());
        foreach (var z in bad) output.WriteLine($"{z.Schaltung} {z.Groesse}: {z.Abweichung:G3} > {z.Toleranz:G3} {z.Hinweis}");
        Assert.True(bad.Count == 0, $"{bad.Count} Abweichungen, siehe tests/spice-vergleich/bericht_{quelle}.md:\n" + string.Join("\n", bad.Select(z => $"{z.Schaltung} {z.Groesse}: {z.Abweichung:G3} > {z.Toleranz:G3} {z.Hinweis}")));
    }

    [Fact]
    public void RawdateiLesen()
    {
        var path = Path.GetTempFileName();
        File.WriteAllText(path, "Title: t\nPlotname: AC Analysis\nFlags: complex\nNo. Variables: 2\nNo. Points: 2\nVariables:\n\t0\tfrequency\tfrequency\n\t1\tV(out)\tvoltage\nValues:\n0\t1.0,0.0\n\t0.5,-0.5\n1\t10.0,0.0\n\t0.1,-0.3\n");
        var p = Assert.Single(LeseRaw(path));
        Assert.Equal(["frequency", "v(out)"], p.Namen);
        Assert.Equal(new Complex(0.1, -0.3), p.Werte[1][1]);
        File.WriteAllText(path, "Title: t\nPlotname: Transient Analysis\nFlags: real forward stepped\nNo. Variables: 2\nNo. Points: 4\nVariables:\n\t0\ttime\ttime\n\t1\tI(V1)\tdevice_current\nValues:\n0\t0\n\t1\n1\t1e-3\n\t2\n2\t0\n\t3\n3\t1e-3\n\t4\n");
        var steps = LeseRaw(path);
        Assert.Equal(2, steps.Count);
        Assert.Equal("i(v1)", steps[1].Namen[1]);
        Assert.Equal(4, steps[1].Werte[1][1].Real);
        File.Delete(path);
    }

    private sealed record Zeile(string Schaltung, string Groesse, double Abweichung, double Toleranz, string Hinweis)
    {
        public bool Uebersprungen => double.IsNaN(Toleranz);
        public bool Ok => !Uebersprungen && Abweichung <= Toleranz;
    }

    /// <summary>Ein Plot einer Rawdatei: Namen klein, ngspice-„v1#branch“ als „i(v1)“; Werte[Variable][Punkt]</summary>
    private sealed record Plot(string Art, List<string> Namen, List<Complex>[] Werte);

    private static IEnumerable<Zeile> Vergleiche(string name, SpiceResult r, List<Plot> refs, Dictionary<string, double> tol, HashSet<string> ohne)
    {
        var mine = r.Analyses.ToList();
        if (refs.Count != mine.Count) yield return new(name, "Analysen", Math.Abs(refs.Count - mine.Count), 0, $"{mine.Count} statt {refs.Count}");
        for (int k = 0; k < Math.Min(refs.Count, mine.Count); k++)
        {
            var (p, a) = (refs[k], mine[k]);
            var schritt = refs.Count > 1 ? $" [{k + 1}]" : "";
            var namen = a.Names.Where(n => p.Namen.Contains(n.ToLowerInvariant()) && !ohne.Contains(n)).ToList();
            if (namen.Count == 0) { yield return new(name, a.Kind + schritt, 1, 0, $"keine gemeinsamen Signale: {string.Join(", ", p.Namen)}"); continue; }
            foreach (var n in namen)
            {
                var soll = p.Werte[p.Namen.IndexOf(n.ToLowerInvariant())];
                var x = p.Werte[0].Select(c => c.Real).ToArray();
                switch (a.Kind)
                {
                    case "op":
                    {
                        double s = soll[0].Real, ist = a.Value(n);
                        yield return new(name, $"op {n}", Math.Abs(ist - s) / Math.Max(Math.Abs(s), 1e-6), tol["op"], string.Create(CultureInfo.InvariantCulture, $"{ist:G6} statt {s:G6}"));
                        break;
                    }
                    case "ac":
                    {
                        var ist = a.ComplexOf(n);
                        double max = soll.Max(c => c.Magnitude), db = 0, grad = 0;
                        if (max < 1e-15) // Knoten ohne Wechselanteil (z. B. Versorgung): beide null
                        {
                            yield return new(name, $"ac {n}", ist.Max(c => c.Magnitude), 1e-12, "beide ohne Wechselanteil");
                            break;
                        }
                        for (int i = 0; i < a.X.Length; i++)
                        {
                            var s = Interp(x, soll, a.X[i], log: true);
                            if (s is not { } sv || sv.Magnitude < 1e-6 * max) continue;
                            db = Math.Max(db, Math.Abs(20 * Math.Log10(ist[i].Magnitude / sv.Magnitude)));
                            grad = Math.Max(grad, Math.Abs(Math.IEEERemainder((ist[i].Phase - sv.Phase) * 180 / Math.PI, 360)));
                        }
                        yield return new(name, $"ac {n} Betrag", db, tol["ac_db"], "in dB");
                        yield return new(name, $"ac {n} Phase", grad, tol["ac_grad"], "in Grad");
                        break;
                    }
                    default:
                    {
                        var ist = a[n];
                        double lo = soll.Min(c => c.Real), hi = soll.Max(c => c.Real), skala = Math.Max(Math.Max(hi - lo, Math.Max(Math.Abs(hi), Math.Abs(lo))), 1e-9), fehler = 0;
                        int bei = 0;
                        for (int i = 0; i < a.X.Length; i++)
                            if (Interp(x, soll, a.X[i]) is { } sv && Math.Abs(ist[i] - sv.Real) / skala is var e && e > fehler) (fehler, bei) = (e, i);
                        yield return new(name, $"{a.Kind}{schritt} {n}", fehler, tol[a.Kind == "tran" ? "tran" : "dc"], fehler > 0 ? string.Create(CultureInfo.InvariantCulture, $"größte bei {a.XName.Split(' ')[0]} = {a.X[bei]:G4}") : "");
                        break;
                    }
                }
            }
        }
    }

    /// <summary>Lineare Interpolation (bei log über log x); außerhalb der Referenz null</summary>
    private static Complex? Interp(double[] x, List<Complex> y, double at, bool log = false)
    {
        if (x.Length == 0 || at < x[0] * (1 - 1e-12) || at > x[^1] * (1 + 1e-12)) return null;
        int j = Array.BinarySearch(x, at);
        if (j >= 0) return y[j];
        j = ~j;
        if (j == 0) return y[0];
        if (j >= x.Length) return y[^1];
        double t = log ? Math.Log(at / x[j - 1]) / Math.Log(x[j] / x[j - 1]) : (at - x[j - 1]) / (x[j] - x[j - 1]);
        return y[j - 1] + t * (y[j] - y[j - 1]);
    }

    /// <summary>ASCII-Rawdatei (LTspice -ascii, auch UTF-16, oder ngspice mit SPICE_ASCIIRAWFILE=1); gestufte Läufe einzeln</summary>
    private static List<Plot> LeseRaw(string path)
    {
        var bytes = File.ReadAllBytes(path);
        var text = bytes.Length > 1 && bytes[1] == 0 ? Encoding.Unicode.GetString(bytes) : Encoding.UTF8.GetString(bytes);
        var lines = text.Replace("\r", "").Split('\n');
        var plots = new List<Plot>();
        int i = 0;
        while (i < lines.Length)
        {
            string art = "", flags = ""; int nv = 0, np = 0;
            for (; i < lines.Length && !lines[i].StartsWith("Variables:"); i++)
            {
                var l = lines[i];
                if (l.StartsWith("Plotname:")) art = l[9..].Trim();
                else if (l.StartsWith("Flags:")) flags = l[6..].Trim();
                else if (l.StartsWith("No. Variables:")) nv = int.Parse(l[14..].Trim());
                else if (l.StartsWith("No. Points:")) np = int.Parse(l[11..].Trim());
            }
            if (i >= lines.Length) break;
            i++;
            var namen = new List<string>();
            for (int k = 0; k < nv; k++, i++)
            {
                var n = lines[i].Split('\t', StringSplitOptions.RemoveEmptyEntries)[1].ToLowerInvariant();
                namen.Add(n.EndsWith("#branch") ? $"i({n[..^7]})" : n);
            }
            while (!lines[i].StartsWith("Values:")) i++;
            i++;
            var werte = Enumerable.Range(0, nv).Select(_ => new List<Complex>()).ToArray();
            var zahlen = new List<string>();
            for (int k = 0; k < np && i < lines.Length; k++)
            {
                // je Punkt: „Index<Tab>x“, dann eine Zeile je weitere Variable
                for (int v = 0; v < nv; v++, i++)
                {
                    var parts = lines[i].Split('\t', StringSplitOptions.RemoveEmptyEntries);
                    werte[v].Add(Wert(parts[^1]));
                }
            }
            // gestufte Läufe: x beginnt von vorn
            var x = werte[0].Select(c => c.Real).ToList();
            int start = 0;
            for (int k = 1; k <= x.Count; k++)
                if (k == x.Count || (flags.Contains("stepped") && x[k] < x[k - 1]))
                {
                    int s = start, len = k - start;
                    plots.Add(new(art, namen, werte.Select(w => w.GetRange(s, len)).ToArray()));
                    start = k;
                }
        }
        return plots;
    }

    private static Complex Wert(string s)
    {
        var p = s.Split(',');
        double re = double.Parse(p[0], CultureInfo.InvariantCulture);
        return p.Length > 1 ? new Complex(re, double.Parse(p[1], CultureInfo.InvariantCulture)) : new Complex(re, 0);
    }

    /// <summary>Vorgaben, überschrieben von „* vergleich: tran=0.02 meas=1e-2“ in der Netzliste</summary>
    /// <summary>„* vergleich ltspice: …“ gilt nur für diese Quelle. ohne=I(VIN),I(VDD) lässt Signale weg.</summary>
    private static (Dictionary<string, double> Tol, HashSet<string> Ohne) Toleranzen(string netlist, string quelle)
    {
        var tol = new Dictionary<string, double>(Vorgabe);
        var ohne = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (Match m in Regex.Matches(netlist, @"^\*\s*vergleich(?:\s+(\w+))?:(.*)$", RegexOptions.Multiline | RegexOptions.IgnoreCase))
        {
            if (m.Groups[1].Success && !m.Groups[1].Value.Equals(quelle, StringComparison.OrdinalIgnoreCase)) continue;
            foreach (Match kv in Regex.Matches(m.Groups[2].Value, @"(\w+)=([-+0-9.eE]+)(?=\s|$)"))
                tol[kv.Groups[1].Value.ToLowerInvariant()] = double.Parse(kv.Groups[2].Value, CultureInfo.InvariantCulture);
            foreach (Match o in Regex.Matches(m.Groups[2].Value, @"ohne=(\S+)"))
                ohne.UnionWith(o.Groups[1].Value.Split(','));
        }
        return (tol, ohne);
    }

    private static string Zahl(double v) => double.IsNaN(v) ? "–" : v.ToString("G3", CultureInfo.InvariantCulture);

    /// <summary>tests/spice-vergleich im Repository, gesucht vom Ausgabeordner aufwärts</summary>
    private static string Ordner()
    {
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d != null; d = d.Parent)
        {
            var p = Path.Combine(d.FullName, "tests", "spice-vergleich");
            if (Directory.Exists(p)) return p;
        }
        throw new DirectoryNotFoundException("tests/spice-vergleich nicht gefunden");
    }
}
