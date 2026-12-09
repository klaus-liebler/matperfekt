// Auswertung zu schwebekörper/schwebekoerper.mpm.json: erst das Modell öffnen, dann F5.
// Misst die Sprungantworten über die Wendetangente aus (Ersatztotzeit T_E, Ausgleichszeit T_B),
// vergleicht PTn nach Strejc mit der Küpfmüller-Näherung (Totzeit + PT1) und bewertet den Regelkreis.
var r = Simulate(CurrentModel());
var ptn = r.Out["h_ptn"];
var kuepf = r.Out["h_kuepf"];
const double sprungZeit = 1;   // Block "Lüfter": 5 V ab t = 1 s

// Wendepunkt = größte Steigung; die Tangente dort schneidet 0 bei T_E und den Endwert bei T_E + T_B
(double TE, double TB, double tw, double steigung, double ende) Wendetangente(TimeSeries s)
{
    var t = s.T; var y = s.Y;
    double best = 0; int at = 1;
    for (int k = 1; k < y.Length - 1; k++)
    {
        var m = (y[k + 1] - y[k - 1]) / (t[k + 1] - t[k - 1]);
        if (m > best) { best = m; at = k; }
    }
    var tNull = t[at] - y[at] / best;
    return (tNull - sprungZeit, y.Last() / best, t[at], best, y.Last());
}

var a = Wendetangente(ptn);
var b = Wendetangente(kuepf);
Print("Sprungantwort     T_E in s   T_B in s   Endwert in m");
Print($"PTn (Strejc)      {a.TE,8:F3}   {a.TB,8:F3}   {a.ende,8:F3}");
Print($"Küpfmüller        {b.TE,8:F3}   {b.TB,8:F3}   {b.ende,8:F3}");
Print($"Verhältnis T_E/T_B = {a.TE / a.TB:F3} (PTn)");

// Wie weit liegen die beiden Näherungen auseinander?
var diff = ptn.Y.Zip(kuepf.Y, (p, k) => Abs(p - k)).ToArray();
int iMax = Array.IndexOf(diff, diff.Max());
Print($"Größte Abweichung {diff[iMax]:F3} m bei t = {ptn.T[iMax]:F2} s ({100 * diff[iMax] / a.ende:F0} % vom Endwert)");

// Regelkreis: Sollwert 0,5 m ab t = 1 s
var h = r.Out["h"]; var u = r.Out["u"];
const double soll = 0.5;
double peak = h.Y.Max();
int t90 = Array.FindIndex(h.Y, y => y >= 0.9 * soll);
int band = Array.FindLastIndex(h.Y, y => Abs(y - soll) > 0.02 * soll);
Print($"Regelkreis: Überschwingen {Max(0, 100 * (peak - soll) / soll):F1} %, 90 % nach {h.T[t90] - sprungZeit:F2} s, im 2-%-Band ab {h.T[band + 1] - sprungZeit:F2} s");
Print($"Stellgröße am Ende {u.Y.Last():F2} V (Begrenzung 0 … 10 V)");

Figure("Schwebekörper");
Subplot(2, 1, 1, "Sprungantworten: PTn nach Strejc und Küpfmüller");
Plot(ptn, "PTn (Strejc)");
Plot(kuepf, "Totzeit + PT1 (Küpfmüller)", "dash");
var t0 = sprungZeit + a.TE;
Plot(new[] { t0, t0 + a.TB }, new[] { 0.0, a.ende }, "Wendetangente", "dash");
YLabel("h in m");
Subplot(2, 1, 2, "Regelkreis");
Plot(r.T, r["Scope"][0], "Sollwert");
Plot(h, "Höhe h");
YLabel("h in m");
