// Regelungstechnik wie mit der Control System Toolbox: margin, step, bode, rlocus

var s = Tf("s");
var G = 1 / (s * (s + 1) * (s + 1));
G.Name = "Strecke";
Print("Strecke:"); Print(G);

// Stabilitätsreserven des offenen Kreises: Gm = 2, Pm = 21.4°
Print(Margin(G));

// Geschlossener Kreis mit zwei Verstärkungen
var T1 = Feedback(0.25 * G, 1); T1.Name = "Kp = 0.25";
var T2 = Feedback(0.5 * G, 1);  T2.Name = "Kp = 0.5";
Print("Kennwerte für Kp = 0.5:"); Print(StepInfo(T2));

Figure("Regelkreis");
Subplot(2, 2, 1); Step(T1, T2);
Subplot(2, 2, 2); Pzmap(T2);
Subplot(2, 2, new[] { 3, 4 }); Rlocus(G);

Figure("Bode-Diagramm"); Bode(G);
Figure("Stabilitätsreserven"); MarginPlot(G);
