// Regler entwerfen mit Pidtune (wie pidtune in MATLAB): Der offene Kreis bekommt bei der Durchtrittsfrequenz wc die
// gewünschte Phasenreserve (Vorgabe 60°). Ohne wc sucht Pidtune selbst das wc mit dem größten Ki.
//   Pidtune(strecke, "PI" | "PID" | "PIDF" | "P" | "I" | "PD", wc: 0 = automatisch, phaseMargin: 60)
// Ergebnis: Kp, Ki, Kd, Tf (Parallelform), Ti, Td (Normalform), C als Tf, Durchtritt, Phasenreserve.

// 1. Beispiel aus der MATLAB-Doku: Strecke 1/(s+1)³
var G = Tf(new[] { 1.0 }, new[] { 1.0, 3, 3, 1 });
var pi = Pidtune(G, "PI");               // MATLAB: Kp = 1.14, Ki = 0.454, wc = 0.52
Print("PI automatisch:"); Print(pi);
var pi1 = Pidtune(G, "PI", 1.0);         // wc vorgegeben: 60° gehen mit PI nicht, Phasenreserve wird kleiner (MATLAB 44°)
Print("PI mit wc = 1:"); Print(pi1);
var pidf = Pidtune(G, "PIDF", 1.0);
Print("PIDF mit wc = 1:"); Print(pidf);
Figure("Strecke 1/(s+1)³: geschlossene Kreise");
var T1 = Feedback(pi.C * G, 1); T1.Name = "PI automatisch";
var T2 = Feedback(pi1.C * G, 1); T2.Name = "PI, wc = 1";
var T3 = Feedback(pidf.C * G, 1); T3.Name = "PIDF, wc = 1";
Step(T1, T2, T3);

// 2. Strecke mit Totzeit: schneller (größeres wc) heißt bei gleicher Phasenreserve größeres Kp
var Gt = Tf(new[] { 2.0 }, new[] { 5.0, 1 }); Gt.InputDelay = 1;
Figure("PT1 mit Totzeit: verschiedene Phasenreserven");
foreach (var pm in new[] { 45.0, 60, 75 })
{
    var r = Pidtune(Gt, "PI", phaseMargin: pm);
    Print($"PM {pm}°: Kp = {r.Kp:F3}, Ti = {r.Ti:F2} s, wc = {r.CrossoverFrequency:F3} rad/s");
    var T = Feedback(Pade(r.C * Gt, 6), 1);   // geschlossener Kreis mit Totzeit: Padé-Näherung
    var t = Linspace(0, 25, 1001);
    Plot(t, StepResponse(T, t).Y, $"Phasenreserve {pm}°");
}
XLabel("t in s");

// 3. Regler für ein Modell aus dem Projekt (modelle/pid-regelkreis.mpm.json): Strecke linearisieren, PIDF entwerfen,
//    mit den neuen Parametern simulieren. Die Modelldatei bleibt unverändert.
var strecke = Linearize("pid-regelkreis", "Regler", "Strecke", openInput: true);
var neu = Pidtune(strecke, "PIDF", 2.0);
Print("Neuer Regler für pid-regelkreis:"); Print(neu);
var alt = Sim("pid-regelkreis");
var mitNeu = Sim("pid-regelkreis", neu.For("Regler"));
Figure("pid-regelkreis: bisheriger und neuer Regler");
Plot(alt.T, alt["Scope"][1], "bisher (Kp = 2, Ki = 1, Kd = 1.5)");
Plot(mitNeu.T, mitNeu["Scope"][1], $"Pidtune PIDF, wc = 2 rad/s");
XLabel("t in s");
