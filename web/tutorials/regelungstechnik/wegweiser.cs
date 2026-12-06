// Wegweiser: Wie komme ich zum Modell? Ein Entscheidungsbaum, am Ende ein passender Versuch.
var baum = new Dictionary<string, (string Frage, (string Text, string Ziel)[] Antworten)> {
    ["start"] = ("Ist das Glied im Vergleich zu den übrigen Gliedern schnell?", new[] { ("Ja", "kennlinie"), ("Nein", "ansatz") }),
    ["kennlinie"] = ("Statische Betrachtung reicht. Was liegt schon vor?", new[] { ("Eine Kennlinie", "pGlied"), ("Eine algebraische Gleichung", "pGlied"), ("Nichts davon", "messen") }),
    ["ansatz"] = ("Dynamische Betrachtung ist nötig. Welchen Ansatz wählen Sie?", new[] { ("Mathematisch", "dgl"), ("Experimentell", "ausgleich") }),
    ["dgl"] = ("Ist die Differenzialgleichung linear mit konstanten Koeffizienten?", new[] { ("Ja", "laplace"), ("Nein", "nurSim") }),
    ["nurSim"] = ("Genügt Ihnen eine Simulation?", new[] { ("Ja", "simulation"), ("Nein, ich will damit rechnen", "linear") }),
    ["ausgleich"] = ("Hat das Glied Ausgleich?", new[] { ("Ja", "form"), ("Nein", "ohne") }),
    ["form"] = ("Fahren Sie einen Sprungversuch im linearen Bereich. Wie sieht die Antwort aus?", new[] { ("Ohne Wendepunkt", "fit"), ("Mit Wendepunkt", "tangente") }),
};
var ergebnisse = new Dictionary<string, (string Titel, string Text, string Versuch)> {
    ["pGlied"] = ("P-Glied", "Linearisieren Sie bei Bedarf um den Arbeitspunkt. Die Steigung ist K_P.", "kennfeld"),
    ["messen"] = ("Kennlinie selbst aufnehmen", "Danach um den Arbeitspunkt linearisieren. Das Ergebnis ist ein P-Glied.", "kennlinie"),
    ["laplace"] = ("Übertragungsfunktion", "Überführen Sie die DGL in eine Übertragungsfunktion und nutzen Sie den Laplace-Werkzeugkasten.", "pole"),
    ["simulation"] = ("Numerische Simulation", "Auch nichtlineare Modelle lassen sich direkt simulieren, etwa mit MatPerfekt.", "fuellstand"),
    ["linear"] = ("Linearisieren", "Das Modell gilt danach nur in der Nähe des Arbeitspunkts. Dafür steht der Laplace-Werkzeugkasten offen.", "fuellstand"),
    ["ohne"] = ("Andere Testsignale", "Nutzen Sie Impuls- oder Rampenantwort, den Schwingversuch oder den Frequenzgang.", "schwingversuch"),
    ["fit"] = ("P oder P-T1: Parameter ablesen", "K_P folgt aus den Endwerten, T liegt bei 63 % der Bewegung.", "sprungauswertung"),
    ["tangente"] = ("P-Tn: Wendetangente", "Sie liefert K_P, T_E und T_B. Damit arbeiten die Einstellregeln für PID-Regler.", "sprungauswertung"),
};

const int Pfad = 5;
var objekte = new List<object>();
for (int i = 0; i < Pfad; i++)
    objekte.Add(new { type = "text", x = 30, y = 36 + 26 * i, text = "{p" + i + "}", size = 15, fill = "#5f6b76" });
objekte.Add(new { type = "text", x = 30, y = 205, text = "{titel}", size = 24, bold = true, fill = "#1d252c" });
objekte.Add(new { type = "text", x = 30, y = 250, text = "{text}", size = 17, fill = "#1d252c" });
for (int i = 0; i < 3; i++)
    objekte.Add(new { type = "group", visible = $"n > {i}", children = new object[] {
        new { type = "rect", id = "a" + i, x = 30 + 300 * i, y = 290, w = 280, h = 60, r = 6, fill = "#0082c8", stroke = "none", onClick = new { } },
        new { type = "text", x = 170 + 300 * i, y = 320, w = 266, text = "{a" + i + "}", size = 17, fill = "white", align = "center" } } });
Scene(new { width = 940, height = 380, background = "white", objects = objekte }).Show();

var weg = new List<(string Frage, string Antwort)>();
string hier = "start";
Button("Von vorn beginnen", () => { weg.Clear(); hier = "start"; });

OnClick(id => {
    int i = id[1] - '0';
    if (baum.TryGetValue(hier, out var q)) {
        if (i >= q.Antworten.Length) return;
        weg.Add((q.Frage, q.Antworten[i].Text));
        hier = q.Antworten[i].Ziel;
    } else OpenExperiment(ergebnisse[hier].Versuch);
});

Interact(() => {
    var zeilen = weg.Skip(Math.Max(0, weg.Count - Pfad)).Select(w => $"{w.Frage} → {w.Antwort}").ToList();
    for (int i = 0; i < Pfad; i++) Signal("p" + i, i < zeilen.Count ? zeilen[i] : "");
    string[] knoepfe;
    if (baum.TryGetValue(hier, out var q)) {
        Signal("titel", q.Frage);
        Signal("text", "");
        knoepfe = q.Antworten.Select(a => a.Text).ToArray();
    } else {
        var e = ergebnisse[hier];
        Signal("titel", e.Titel);
        Signal("text", e.Text);
        knoepfe = new[] { "Passenden Versuch öffnen" };
    }
    Signal("n", knoepfe.Length);
    for (int i = 0; i < 3; i++) Signal("a" + i, i < knoepfe.Length ? knoepfe[i] : "");
});
