using System.Text;
using MatPerfekt.Scripting;
using Xunit;
using Xunit.Abstractions;
using static MatPerfekt.Tests.MatlabVergleichTests;

namespace MatPerfekt.Tests;

/// <summary>
/// Beispiele aus dem Netz (tests/beispielkatalog/katalog.md) als Testfälle. Jeder Fall hat eine Kennung, eine Rechnung in
/// MatPerfekt und, wenn die Quelle Zahlen nennt, den Sollwert der Quelle mit passender Toleranz (meist 4 bis 5 Stellen,
/// so wie sie auf der Seite stehen). Zusätzlich rechnet tests/beispielkatalog/beispielkatalog.m dieselben Kennungen in MATLAB;
/// liegt matlab_ergebnisse.json vor, wird auch dagegen geprüft (Toleranz <see cref="Fall.TolMatlab"/>).
/// Die Fälle stehen nach Fachgebiet in Beispielkatalog.*.cs. Vergleichsarten wie in <see cref="MatlabVergleichTests"/>.
/// </summary>
[Collection("Host")]
public partial class BeispielkatalogTests
{
    private readonly ITestOutputHelper output;
    public BeispielkatalogTests(ITestOutputHelper output) { this.output = output; Host.Call = (op, json) => "null"; }

    /// <summary>Woher der Sollwert stammt</summary>
    public enum Herkunft
    {
        /// <summary>steht so auf der Quellseite</summary>
        Quelle,
        /// <summary>von Hand oder mit NumPy/python-control nachgerechnet, weil die Quelle keine Zahl nennt</summary>
        Nachgerechnet,
    }

    /// <param name="Id">Kennung, gleich im m-File; Präfix = Fachgebiet (rt, num, sig, mech, kurs)</param>
    /// <param name="Quelle">URL der Quelle (Katalogeintrag)</param>
    /// <param name="Soll">Sollwert der Quelle (double, double[], Matrix, Complex[]) oder null, wenn nur MATLAB vergleicht</param>
    /// <param name="Tol">zulässige Abweichung vom Sollwert relativ zu max(Boden, |Soll|)</param>
    /// <param name="TolMatlab">zulässige Abweichung von MATLAB (dort volle Genauigkeit)</param>
    /// <param name="Info">nur berichten, nie fehlschlagen (z. B. Verfahren, die MATLAB nicht offenlegt)</param>
    public sealed record Fall(string Id, string Quelle, Func<object> Rechnung, object? Soll = null, Herkunft Von = Herkunft.Quelle,
        Art Art = Art.Werte, double Tol = 1e-4, double TolMatlab = 1e-8, double Boden = 1, bool Info = false)
    {
        public Aufgabe AlsAufgabe(double tol) => new(Id, Rechnung, Art, tol, Boden, Info);
    }

    /// <summary>Alle Fälle aus den Teildateien. Ein Teil trägt sich ein, indem er eine statische Eigenschaft
    /// <c>Fall[] Faelle&lt;Gebiet&gt;</c> anlegt; sie wird hier per Reflexion eingesammelt.</summary>
    public static readonly Fall[] Alle = typeof(BeispielkatalogTests)
        .GetProperties(System.Reflection.BindingFlags.Static | System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Public)
        .Where(p => p.Name.StartsWith("Faelle") && p.PropertyType == typeof(Fall[]))
        .OrderBy(p => p.Name, StringComparer.Ordinal)
        .SelectMany(p => (Fall[])p.GetValue(null)!).ToArray();

    public static IEnumerable<object[]> Kennungen => Alle.Select(a => new object[] { a.Id });
    public static IEnumerable<object[]> KennungenMitSoll => Alle.Where(a => a.Soll != null).Select(a => new object[] { a.Id });

    // ================= Tests =================

    [Fact]
    public void KennungenEindeutig()
    {
        var doppelt = Alle.GroupBy(a => a.Id).Where(g => g.Count() > 1).Select(g => g.Key).ToList();
        Assert.True(doppelt.Count == 0, "doppelt: " + string.Join(", ", doppelt));
        Assert.NotEmpty(Alle);
    }

    [Fact] // jede Kennung steht auch in einem bk_*.m, sonst fehlt der MATLAB-Vergleich still
    public void KennungenImMFile()
    {
        var m = string.Concat(Directory.GetFiles(Ordner(), "bk_*.m").Select(File.ReadAllText));
        var fehlt = Alle.Select(a => a.Id).Where(id => !m.Contains($"'{id}'")).ToList();
        Assert.True(fehlt.Count == 0, "nicht im m-File: " + string.Join(", ", fehlt));
    }

    [Fact] // jede Quelle steht im Katalog
    public void QuellenImKatalog()
    {
        var k = File.ReadAllText(Path.Combine(Ordner(), "katalog.md")) +
                string.Concat(Directory.GetFiles(Path.Combine(Ordner(), "recherche"), "*.md").Select(File.ReadAllText));
        var fehlt = Alle.Where(a => !k.Contains(a.Quelle)).Select(a => $"{a.Id} ({a.Quelle})").ToList();
        Assert.True(fehlt.Count == 0, "Quelle nicht im Katalog: " + string.Join(", ", fehlt));
    }

    [Theory]
    [MemberData(nameof(KennungenMitSoll))]
    public void GleichWieQuelle(string id)
    {
        var f = Alle.Single(x => x.Id == id);
        var q = new Quelle("Quelle", "", "", "", new() { [id] = new Eintrag(Umwandeln(f.Soll!), null) });
        var e = Vergleiche(f.AlsAufgabe(f.Tol), q);
        output.WriteLine($"{f.Quelle} ({f.Von}): {e.Text}");
        Assert.True(e.Status != Status.Abweichung && e.Status != Status.Fehler, $"{id}: {e.Text}");
    }

    [Theory]
    [MemberData(nameof(Kennungen))]
    public void GleichWieMatlab(string id)
    {
        var q = Matlab();
        if (q == null) { output.WriteLine("tests/beispielkatalog/matlab_ergebnisse.json fehlt: beispielkatalog.m in MATLAB ausführen"); return; }
        var f = Alle.Single(x => x.Id == id);
        var e = Vergleiche(f.AlsAufgabe(f.TolMatlab), q);
        output.WriteLine(e.Text);
        Assert.True(e.Status != Status.Abweichung, $"{id}: {e.Text}");
    }

    [Fact] // schreibt bericht.md: je Fall Quelle, Ergebnis gegen Sollwert und gegen MATLAB; schlägt nie fehl
    public void Bericht()
    {
        var q = Matlab();
        var sb = new StringBuilder();
        sb.AppendLine("# Beispielkatalog: Ergebnis der Testfälle\n");
        sb.AppendLine("Erzeugt von `BeispielkatalogTests.Bericht`. " + (q == null ? "Ohne MATLAB-Ergebnisse." : $"MATLAB: {q.Name} {q.Version}, {q.Toolbox}, gerechnet {q.Zeit}.") + "\n");
        var zeilen = Alle.Select(f =>
        {
            Ergebnis? s = null, m = null;
            if (f.Soll != null)
                s = Vergleiche(f.AlsAufgabe(f.Tol), new Quelle("Quelle", "", "", "", new() { [f.Id] = new Eintrag(Umwandeln(f.Soll), null) }));
            if (q != null) m = Vergleiche(f.AlsAufgabe(f.TolMatlab), q);
            return (f, s, m);
        }).ToList();
        sb.AppendLine($"- Fälle: {zeilen.Count}, davon mit Sollwert der Quelle: {zeilen.Count(z => z.s != null)}");
        foreach (var g in zeilen.Where(z => z.s != null).GroupBy(z => z.s!.Status).OrderBy(g => g.Key))
            sb.AppendLine($"- gegen Quelle {Kurz(g.Key)}: {g.Count()}");
        if (q != null)
            foreach (var g in zeilen.GroupBy(z => z.m!.Status).OrderBy(g => g.Key))
                sb.AppendLine($"- gegen MATLAB {Kurz(g.Key)}: {g.Count()}");
        sb.AppendLine("\n| Kennung | Quelle | gegen Quelle | gegen MATLAB | Hinweis |\n|---|---|---|---|---|");
        foreach (var (f, s, m) in zeilen.OrderBy(z => z.f.Id, StringComparer.Ordinal))
        {
            string hinweis = string.Join("; ", new[] { s?.Text, m?.Text }.Where(t => !string.IsNullOrEmpty(t))).Replace("|", "\\|").Replace("\n", " ");
            sb.AppendLine($"| `{f.Id}` | [{Host(f.Quelle)}]({f.Quelle}) | {(s == null ? "–" : Kurz(s.Status) + (f.Von == Herkunft.Nachgerechnet ? " (nachgerechnet)" : ""))} | {(m == null ? "–" : Kurz(m.Status))} | {hinweis} |");
        }
        TestFiles.WriteIfChanged(Path.Combine(Ordner(), "bericht.md"), sb.ToString());
        output.WriteLine(sb.ToString());

        static string Host(string url) => Uri.TryCreate(url, UriKind.Absolute, out var u) ? u.Host.Replace("www.", "") : url;
        static string Kurz(Status s) => s switch
        {
            Status.Gleich => "gleich", Status.Abweichung => "**Abweichung**", Status.Info => "nur Info", Status.Fehler => "**Fehler**",
            Status.NichtGerechnet => "dort nicht gerechnet", _ => "fehlt",
        };
    }

    // ================= Hilfen für die Teildateien =================

    protected static Matrix Col(params double[] v) => Matrix.Column(v);
    protected static Matrix M(string s) => Script.Mat(s);

    /// <summary>Wie tfnum/tfden im m-File: führende Nullen weg, Nenner mit führendem Koeffizienten 1</summary>
    protected static double[] Num(Lti sys) => Normiert(sys).Num;
    protected static double[] Den(Lti sys) => Normiert(sys).Den;
    private static (double[] Num, double[] Den) Normiert(Lti sys)
    {
        var g = sys.ToTf();
        static double[] Kuerzen(double[] p)
        {
            double m = p.Length == 0 ? 0 : p.Max(Math.Abs);
            int k = Array.FindIndex(p, v => Math.Abs(v) > 1e-12 * m);
            return k < 0 ? [0] : p[k..];
        }
        var den = Kuerzen(g.Den);
        return (Kuerzen(g.Num).Select(v => v / den[0]).ToArray(), den.Select(v => v / den[0]).ToArray());
    }

    // ================= Datei =================

    private static Quelle? matlab;
    private static bool geladen;
    private static Quelle? Matlab()
    {
        lock (typeof(BeispielkatalogTests))
        {
            if (!geladen)
            {
                var p = Path.Combine(Ordner(), "matlab_ergebnisse.json");
                matlab = File.Exists(p) ? Lesen(File.ReadAllText(p)) : null;
                geladen = true;
            }
            return matlab;
        }
    }

    /// <summary>tests/beispielkatalog im Repository, gesucht vom Ausgabeordner aufwärts</summary>
    private static string Ordner()
    {
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d != null; d = d.Parent)
        {
            var p = Path.Combine(d.FullName, "tests", "beispielkatalog");
            if (Directory.Exists(p)) return p;
        }
        throw new DirectoryNotFoundException("tests/beispielkatalog nicht gefunden");
    }
}
