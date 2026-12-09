// Auswertung Schwebekörper (DFRS-Strecke): Vorlage für die Plots im Praktikumsbericht.
// Läuft sofort mit simulierten Beispieldaten. Mit echten Messdaten:
//   1. „handbetrieb“ in Echtzeit laufen lassen (Lüfter-Sprung von Hand), danach im Command Window:  save messung u phi y
//   2. „kennlinie-luefter“ und „kennlinie-klappe“ messen, im Fenster „Kennlinie“ jeweils „CSV speichern“.
//   3. Dieses Skript mit F5 starten. Fehlt eine Datei, nimmt es dafür simulierte Daten und sagt das.
// Alle Stellen zum Anpassen sind mit  ►ANPASSEN  markiert.

// ►ANPASSEN: Dateinamen (wie gespeichert) und der Zeitpunkt des Lüfter-Sprungs in der Messung
var messung = "messung";                              // save messung u phi y  →  messung.mpws
var csvLuefter = "Kennlinie_Lüfter-kennlinie.csv";    // CSV speichern im Fenster „Kennlinie“ (Block „Kennlinie Lüfter“)
var csvKlappe = "Kennlinie_Klappe-kennlinie.csv";     // dto. für „Kennlinie Klappe“
double tSprung = 5;                                   // s, wann der Lüfter umgeschaltet wurde

// ── 1. Messdaten laden (sonst simulierte Beispieldaten) ──────────────────────────────────────────────────────
TimeSeries u, phi, y;
try
{
    var s = Load(messung);   // Variable statt Text: das Skript übersetzt auch ohne die Datei
    u = s.Get<TimeSeries>("u"); phi = s.Get<TimeSeries>("phi"); y = s.Get<TimeSeries>("y");
    Print($"Messung „{messung}“ geladen: {y.T.Length} Werte, {y.T[^1] - y.T[0]:F1} s");
}
catch (Exception e)
{
    Print($"Keine Messung „{messung}“ ({e.Message.Split('\n')[0]}): simulierte Beispieldaten.");
    // Beispiel: Sprung 30 % → 50 % bei tSprung, Strecke als PT2 mit Totzeit (nur zum Zeigen, keine Messung!)
    var t = Linspace(0, 30, 3001);
    u = new TimeSeries(t, t.Map(x => x < tSprung ? 30.0 : 50.0));
    phi = new TimeSeries(t, t.Map(_ => 0.0));
    var rnd = new Random(1);
    y = new TimeSeries(t, t.Map(x =>
    {
        var tt = Math.Max(0, x - tSprung - 0.4);   // Totzeit 0,4 s
        var sprung = 1 - (1 + tt / 1.2) * Math.Exp(-tt / 1.2);   // PT2, zwei gleiche Zeitkonstanten 1,2 s
        return 40 - 12 * sprung + 0.15 * (rnd.NextDouble() - 0.5);  // Abstand y in cm sinkt, wenn der Körper steigt
    }));
}

// ── 2. Verlauf: Abstand y mit den Stellgrößen ─────────────────────────────────────────────────────────────────
// Stil „bericht“ (stile/bericht.mpstyle.json, schwarz-weiß druckbar) gilt je Figure; fehlt die Datei, bleibt der Standard
void Stil() { try { Plotstyle("bericht"); } catch { } }
Figure("Verlauf"); Stil();
Subplot(2, 1, 1, "Abstand y (UB800 an A0)");
Plot(y, "y");
YLabel("y in cm");
Subplot(2, 1, 2, "Stellgrößen");
Plot(u, "Lüfter u in %");
Plot(phi, "Klappe φ in °", "dash");
XLabel("t in s"); YLabel("u in %, φ in °");

// ── 3. Sprungantwort: Endwert, 63-%-Linie, Wendetangente (T_E, T_B) ──────────────────────────────────────────
// Ausschnitt ab dem Sprung; Anfangs- und Endwert als Mittel über je 1 s (►ANPASSEN bei kurzer Messung)
int k0 = Array.FindIndex(y.T, x => x >= tSprung);
double Mittel(double von, double bis) => y.T.Zip(y.Y).Where(p => p.First >= von && p.First < bis).Average(p => p.Second);
double y0 = Mittel(tSprung - 1, tSprung), yE = Mittel(y.T[^1] - 1, y.T[^1] + 1), dy = yE - y0;
var ts = y.T[k0..].Map(x => x - tSprung); var ys = y.Y[k0..];
// geglättet (gleitendes Mittel über ±0,15 s, ►ANPASSEN bei starkem Rauschen), sonst bestimmt das Rauschen die größte Steigung
int h = Math.Max(1, (int)Math.Round(0.15 / (ts[1] - ts[0])));
var yg = ys.Select((_, i) => ys[Math.Max(0, i - h)..Math.Min(ys.Length, i + h + 1)].Average()).ToArray();
int w = 1; double m = 0;
for (int i = 1; i < yg.Length - 1; i++) { var s = (yg[i + 1] - yg[i - 1]) / (ts[i + 1] - ts[i - 1]); if (Math.Abs(s) > Math.Abs(m)) { m = s; w = i; } }
double TE = ts[w] - (yg[w] - y0) / m;            // Tangente schneidet den Anfangswert: Ersatztotzeit T_E
double TB = dy / m;                               // ... und braucht T_B bis zum Endwert: Ausgleichszeit T_B
int k63 = Array.FindIndex(yg, v => Math.Abs(v - y0) >= 0.63 * Math.Abs(dy));
double K = dy / (u.Y[^1] - u.Y[Math.Max(0, k0 - 1)]);
Print($"Sprungantwort: y0 = {y0:F2} cm, Endwert = {yE:F2} cm, K = {K:F3} cm/%");
Print($"Wendetangente: T_E = {TE:F2} s, T_B = {TB:F2} s, T_E/T_B = {TE / TB:F3}; 63 % nach {ts[k63]:F2} s");

Figure("Sprungantwort"); Stil();
Plot(ts, ys, "y gemessen");
Plot(new[] { 0.0, ts[^1] }, new[] { yE, yE }, "Endwert", "dash");
Plot(new[] { 0.0, ts[^1] }, new[] { y0 + 0.63 * dy, y0 + 0.63 * dy }, "63 %", "dot");
Plot(new[] { TE, TE + TB }, new[] { y0, yE }, "Wendetangente");
Text(TE + TB, y0 + 0.5 * dy, $"T_E = {TE:F2} s, T_B = {TB:F2} s");
XLabel("t − t_{Sprung} in s"); YLabel("y in cm");
Title("Sprungantwort des Lüfters");

// ── 4. Kennlinien mit Streubalken (CSV aus „Kennlinie messen“: u;y;Streuung;…) ────────────────────────────────
(double[] x, double[] y, double[] sd, bool echt) Kennlinie(string datei, double[] stufen, Func<double, double> beispiel)
{
    try
    {
        var T = Readtable(datei);   // Spalten nach der Kopfzeile: u;y;Streuung;Wartezeit_s;Richtung;eingeschwungen
        return (T["u"], T["y"], T["Streuung"], true);
    }
    catch (Exception e)
    {
        Print($"Keine Kennlinie „{datei}“ ({e.Message.Split('\n')[0]}): Beispielwerte."); 
        return (stufen, stufen.Map(beispiel), stufen.Map(_ => 0.3), false);
    }
}
var kl = Kennlinie(csvLuefter, Linspace(0, 100, 11), p => 45 - 25 / (1 + Math.Exp(-(p - 45) / 8)));
var kk = Kennlinie(csvKlappe, new[] { 0.0, 30, 60 }, a => 30 + 0.12 * a);

Figure("Kennlinien"); Stil();
Subplot(1, 2, 1, "Lüfter → Abstand (Klappe 0°)" + (kl.echt ? "" : " – Beispiel"));
Errorbar(kl.x, kl.y, kl.sd, "Messung");
XLabel("u in %"); YLabel("y in cm");
Subplot(1, 2, 2, "Klappe → Abstand (Lüfter 50 %)" + (kk.echt ? "" : " – Beispiel"));
Errorbar(kk.x, kk.y, kk.sd, "Messung");
XLabel("φ in °"); YLabel("y in cm");
