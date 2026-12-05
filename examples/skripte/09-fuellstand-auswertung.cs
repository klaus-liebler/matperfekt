// Auswertung zu modelle/fuellstand.mpm.json: erst das Modell öffnen, dann F5.
// Kennwerte der Führungssprungantwort, Arbeitspunkt der Pumpe und Linearisierung der Strecke.
var r = Simulate(CurrentModel());
var h = r.Out["h"]; var u = r.Out["u"]; var qzu = r.Out["q_zu"];
const double soll = 0.5, sprungZeit = 5;   // Block "Sollwert"
const double A = 20, Aab = 0.05, g = 9.81;  // Tank 20 L je m Höhe, Ablauf 0,05 L/s je m/s

double peak = h.Y.Max();
int t10 = Array.FindIndex(h.Y, y => y >= 0.1 * soll), t90 = Array.FindIndex(h.Y, y => y >= 0.9 * soll);
int band = Array.FindLastIndex(h.Y, y => Abs(y - soll) > 0.02 * soll);
Print($"Anstiegszeit 10 → 90 %: {h.T[t90] - h.T[t10]:F1} s");
Print($"Überschwingen:          {Max(0, 100 * (peak - soll) / soll):F1} %");
Print($"Im 2-%-Band ab:         {h.T[band + 1] - sprungZeit:F1} s nach dem Sprung");
Print($"Bleibende Abweichung:   {1000 * (soll - h.Y.Last()):F2} mm");

// Im Gleichgewicht fließt so viel zu wie nach Torricelli ab
double hEnd = h.Y.Last(), qab = Aab * Sqrt(2 * g * hEnd);
Print($"Arbeitspunkt: Pumpe {u.Y.Last():F2} V, Zufluss {qzu.Y.Last():F4} L/s, Abfluss {qab:F4} L/s");

// Linearisiert um den Arbeitspunkt: dq_ab/dh = q_ab/(2h), also PT1 mit T = A·2h/q_ab
double T = A * 2 * hEnd / qab;
Print($"Linearisierte Strecke (Zufluss → Füllstand): K = {2 * hEnd / qab:F2} m/(L/s), T = {T:F0} s");

Figure("Füllstand");
Subplot(3, 1, 1, "Füllstand");
Plot(r.T, r["Scope"][0], "Sollwert");
Plot(h, "h");
YLabel("h in m");
Subplot(3, 1, 2, "Stellgröße");
Plot(u, "Pumpenspannung");
YLabel("u in V");
Subplot(3, 1, 3, "Zu- und Abfluss");
Plot(qzu, "q_zu (Pumpenkennlinie)");
Plot(h.T, h.Y.Select(x => Aab * Sqrt(2 * g * Max(0, x))).ToArray(), "q_ab (Torricelli)", "dash");
YLabel("q in L/s");
