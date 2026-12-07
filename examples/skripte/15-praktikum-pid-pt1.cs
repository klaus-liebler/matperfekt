// Praktikum: PID-Regler in Parallelform an einer PT1-Strecke (modelle/praktikum-pid-pt1.mpm.json, Nachbau von Modell.slx).
// Das Modell nimmt seine Parameter aus dem Workspace, wie im Praktikum: erst dieses Skript, dann läuft auch das Modell selbst.
// Werte aus dem Praktikum hier eintragen:
var K_ps = 2.0;     // Streckenverstärkung
var T_s = 1.0;      // Zeitkonstante der Strecke in s
var K_pr = 1.0;     // Reglerverstärkung
var T_n = 1.0;      // Nachstellzeit in s
var T_v = 0.1;      // Vorhaltzeit in s
var T_step = 1.0;   // Zeitpunkt des Sollwertsprungs in s
var w_before = 0.0; // Sollwert vor dem Sprung
var w_after = 10.0; // Sollwert nach dem Sprung

var r = Sim("praktikum-pid-pt1");
var x = r.Out["x"];                 // To Workspace „x“
Figure("Praktikum: PID an PT1");
Plot(r.T, r["Scope"][0], "w");
Plot(x.T, x.Y, "x");
XLabel("t in s");

// Gegenprobe mit der Rechnung: geschlossener Kreis K_pr·(1 + 1/(T_n·s) + T_v·s)·K_ps/(T_s·s + 1), Eingang w.
// ab: Abweichung erst ab dieser Zeit zählen
var s = Tf("s");
Func<double, double, double> abweichung = (tv, ab) =>
{
    var lauf = Sim("praktikum-pid-pt1", ("T_v", tv));   // T_v nur für diesen Lauf
    var T = Feedback(K_pr * (1 + 1 / (T_n * s) + tv * s) * K_ps / (T_s * s + 1), 1);
    var rechnung = LsimResponse(T, lauf["Scope"][0], lauf.T).Y;
    return Enumerable.Range(0, lauf.T.Length).Where(i => lauf.T[i] >= ab).Max(i => Math.Abs(lauf.Out["x"].Y[i] - rechnung[i]));
};
Print($"x am Ende: {x.Y.Last():F4} (Sollwert {w_after})");
// PI-Regler: Simulation und Rechnung stimmen bis auf die Toleranz des Solvers überein
Print($"ohne D-Anteil (T_v = 0): größte Abweichung {abweichung(0, 0):E2}");
// Der ideale Differenzierer macht aus dem Sollwertsprung eine Spitze, die die Simulation nur näherungsweise integriert
// (wie in Simulink). Danach klingt der Unterschied mit dem Regelkreis ab; ein DT1-Glied statt Derivative vermeidet ihn.
Print($"mit D-Anteil: größte Abweichung ab {T_step + 1} s: {abweichung(T_v, T_step + 1):E2}");
