// Der Regelkreis als Wirkungsplan: Elemente anklicken, Beispiele wechseln, Steuerkette, Abfrage.
var elemente = new Dictionary<string, (string Name, string Was)> {
    ["w"] = ("Führungsgröße w", "Der Sollwert, dem die Regelgröße folgen soll."),
    ["v"] = ("Vergleichsglied", "Bildet die Differenz aus Führungsgröße und Rückführgröße."),
    ["e"] = ("Regeldifferenz e", "e = w − r. Sie ist null, wenn der Istwert stimmt."),
    ["R"] = ("Regelglied", "Berechnet aus der Regeldifferenz, was zu tun ist. Mit dem Vergleichsglied bildet es den Regler."),
    ["m"] = ("Reglerausgangsgröße m", "Das Signal, das der Regler an den Steller gibt."),
    ["A"] = ("Steller", "Setzt das Reglersignal in eine Verstellung um. Regler und Steller bilden die Regeleinrichtung."),
    ["y"] = ("Stellgröße y", "Die Größe, mit der die Regeleinrichtung auf die Strecke wirkt."),
    ["G"] = ("Stellglied", "Greift in den Energie- oder Massenstrom ein. Steller und Stellglied bilden die Stelleinrichtung."),
    ["z"] = ("Störgröße z", "Wirkt unerwünscht von außen. Ohne Störgrößen bräuchte man oft keine Regelung."),
    ["S"] = ("Regelstrecke", "Das Ding, das geregelt werden soll."),
    ["x"] = ("Regelgröße x", "Der Istwert, der fortlaufend erfasst wird."),
    ["M"] = ("Messglied", "Misst die Regelgröße. Arbeitet es fehlerfrei und ohne Verzögerung, lässt man es weg."),
    ["r"] = ("Rückführgröße r", "Das Messsignal, das zum Vergleichsglied zurückgeführt wird."),
};
// In der Steuerkette heißen einige Elemente anders
var kette = new Dictionary<string, (string Name, string Was)> {
    ["R"] = ("Steuerglied", "Bildet aus der Führungsgröße das Stellsignal, ohne das Ergebnis zu prüfen."),
    ["S"] = ("Steuerstrecke", "Das Ding, das gesteuert werden soll."),
    ["A"] = ("Steller", "Setzt das Signal in eine Verstellung um. Steuerglied und Steller bilden die Steuereinrichtung."),
    ["y"] = ("Stellgröße y", "Die Größe, mit der die Steuereinrichtung auf die Strecke wirkt."),
    ["m"] = ("Ausgangsgröße m des Steuerglieds", "Das Signal, das an den Steller geht."),
    ["z"] = ("Störgröße z", "Wirkt von außen. Die Steuerung bemerkt sie nicht."),
    ["w"] = ("Führungsgröße w", "Der gewünschte Wert."),
};
var nurKreis = new HashSet<string> { "v", "e", "x", "r", "M" };
var beispiele = new Dictionary<string, string[]> {
    // Reihenfolge: w v e R m A y G z S x M r
    ["Raumheizung"] = new[] { "gewünschte 21 °C", "Vergleich im Thermostat", "2 K zu kalt", "Raumregler", "Spannung 0 bis 10 V", "Ventil\u00ADantrieb", "Hub des Ventilstößels", "Heizkörper\u00ADventil", "offenes Fenster, Sonne", "Heizkörper und Raum", "Raumtemperatur", "Temperatur\u00ADsensor", "Sensorsignal" },
    ["Schiff auf Kurs"] = new[] { "Sollkurs 270°", "Blick auf Kompass und Karte", "5° vom Kurs ab", "Steuermann", "Drehung am Steuerrad", "Ruder\u00ADmaschine", "Ruderwinkel", "Ruder", "Wind und Strömung", "Schiff", "tatsächlicher Kurs", "Kompass", "Kompassanzeige" },
    ["Lüftung"] = new[] { "800 ppm CO₂", "Vergleich im Luftgüteregler", "400 ppm zu viel", "Luftgüte\u00ADregler", "Spannung 0 bis 10 V", "Frequenz\u00ADumrichter", "Motordrehzahl", "Ventilator", "Anzahl der Personen", "Raumluft", "CO₂-Konzentration", "Luftgüte\u00ADsensor", "Sensorsignal" },
    ["Tempomat"] = new[] { "eingestellte 120 km/h", "Vergleich im Steuergerät", "4 km/h zu langsam", "PID-Regler im Steuergerät", "Momentenanforderung", "Klappen\u00ADantrieb", "Klappenstellung", "Drossel\u00ADklappe", "Steigung, Gegenwind", "Motor und Fahrzeug", "Geschwindigkeit", "Raddrehzahl\u00ADsensor", "Sensorsignal" },
};
var ids = new[] { "w", "v", "e", "R", "m", "A", "y", "G", "z", "S", "x", "M", "r" };
var bloecke = new (string Id, int X, int Y, int W, int H)[] { ("R", 250, 105, 130, 90), ("A", 450, 105, 112, 90), ("G", 622, 105, 136, 90), ("S", 794, 105, 122, 90), ("M", 438, 265, 136, 80) };
var signale = new (string Id, int X, int Y)[] { ("w", 60, 126), ("e", 212, 126), ("m", 415, 126), ("y", 592, 126), ("x", 960, 126), ("z", 830, 52), ("r", 290, 281) };

const string Linie = "#0082c8", Kasten = "#dcebf4", Wahl = "#ffe3c2", Tinte = "#1d252c";
object Pfeil(params int[] p) => new { type = "arrow", x1 = p[0], y1 = p[1], x2 = p[2], y2 = p[3], stroke = Linie, lineWidth = 4, head = 15 };
object Strich(params int[] p) => new { type = "poly", points = new[] { new[] { p[0], p[1] }, new[] { p[2], p[3] } }, stroke = Linie, lineWidth = 4 };
var objekte = new List<object> {
    Pfeil(20, 150, 250, 150),
    new { type = "group", visible = "kette == 0", children = new object[] {
        Pfeil(170, 150, 250, 150), Strich(938, 150, 938, 305), Pfeil(938, 305, 574, 305), Strich(438, 305, 150, 305), Pfeil(150, 305, 150, 170),
        new { type = "circle", id = "v", x = 150, y = 150, r = 20, fill = "gewaehlt == 'v' ? '#ffe3c2' : 'white'", stroke = Tinte, lineWidth = 2 },
        new { type = "text", x = 168, y = 188, text = "−", size = 24, fill = Tinte, align = "center", middle = true },
        new { type = "circle", id = "v", x = 150, y = 150, r = 28, fill = "none", stroke = "none", onClick = new { } } } },
};
foreach (var (a, e) in new[] { (380, 450), (562, 622), (758, 794), (916, 992) }) objekte.Add(Pfeil(a, 150, e, 150));
objekte.Add(Pfeil(855, 20, 855, 105));
foreach (var b in bloecke)
    objekte.Add(new { type = "group", visible = b.Id == "M" ? "kette == 0" : "1", children = new object[] {
        new { type = "rect", id = b.Id, x = b.X, y = b.Y, w = b.W, h = b.H, fill = $"gewaehlt == '{b.Id}' ? '{Wahl}' : '{Kasten}'", stroke = Tinte, lineWidth = 2, onClick = new { } },
        new { type = "text", x = b.X + b.W / 2, y = b.Y + b.H / 2, w = b.W - 8, text = "{t" + b.Id + "}", size = 16, fill = Tinte, align = "center" } } });
foreach (var s in signale)
    objekte.Add(new { type = "group", visible = s.Id is "e" or "r" ? "kette == 0" : "1", children = new object[] {
        new { type = "circle", x = s.X, y = s.Y, r = 18, fill = Wahl, stroke = "none", visible = $"gewaehlt == '{s.Id}'" },
        new { type = "text", x = s.X, y = s.Y, text = s.Id, size = 28, italic = true, fill = Tinte, align = "center", middle = true },
        new { type = "circle", id = s.Id, x = s.X, y = s.Y, r = 38, fill = "none", stroke = "none", onClick = new { } } } });
Scene(new { width = 1000, height = 370, background = "white", objects = objekte }).Show();

var beispiel = Choice("Beispiel", beispiele.Keys.ToArray());
var modus = Choice("Modus", "Regelkreis erkunden", "Steuerkette erkunden", "Abfragen");
string gewaehlt = "x", frage = null;
int richtig = 0, versuche = 0;
(string Text, bool Ok)? letzte = null;
var zufall = new Random();
bool Kette() => modus.Value.StartsWith("Steuer");
void NeueFrage() { var rest = ids.Where(k => k != frage).ToArray(); frage = rest[zufall.Next(rest.Length)]; gewaehlt = null; }

OnClick(id => {
    if (Kette() && nurKreis.Contains(id)) return;
    if (frage != null) {
        versuche++;
        if (id == frage) { richtig++; letzte = ("richtig", true); NeueFrage(); }
        else letzte = ($"das ist: {elemente[id].Name}", false);
    } else gewaehlt = id;
});

Interact(() => {
    if (modus == "Abfragen") {
        if (frage == null) NeueFrage();
        Readout("Klicken Sie auf", elemente[frage].Name);
        Readout("Richtig", $"{richtig} von {versuche}");
        if (letzte is var (text, ok)) Readout("Letzte Antwort", text, ok);
    } else {
        frage = null; letzte = null; richtig = versuche = 0;
        if (gewaehlt == null || (Kette() && nurKreis.Contains(gewaehlt))) gewaehlt = "S";
        var (name, was) = Kette() && kette.TryGetValue(gewaehlt, out var k) ? k : elemente[gewaehlt];
        Readout(was, $"{name}: {beispiele[beispiel][Array.IndexOf(ids, gewaehlt)]}");
    }
    Signal("gewaehlt", gewaehlt ?? "");
    Signal("kette", Kette() ? 1 : 0);
    foreach (var b in bloecke) Signal("t" + b.Id, frage != null ? "?" : beispiele[beispiel][Array.IndexOf(ids, b.Id)]);
});
