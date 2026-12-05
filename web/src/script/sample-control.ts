export const sampleControl = `// MatPerfekt – Regelungstechnik wie mit der MATLAB Control System Toolbox
// Ausführen mit F5. Funktionen: Tf, Zpk, Ss, Feedback, Series, Parallel, Minreal, C2d,
// Pole, Zero, DcGain, Damp, StepInfo, Margin, Step, Impulse, Lsim, Bode, MarginPlot, Nyquist, Pzmap, Rlocus,
// Matrizen: Matrix A = [[1, 2], [3, 4]], Inv, Det, Eig, Expm, Rank, Ctrb, Obsv, Acker, Roots, Polyfit …

var s = Tf("s");
var G = 1 / (s * (s + 1) * (s + 1));          // Strecke: Integrator mit zwei Verzögerungen
G.Name = "G";
Print("Strecke:"); Print(G);

// Stabilitätsreserven des offenen Kreises (MATLAB-Doku: Gm = 2, Pm = 21.4°)
var m = Margin(G);
Print(m);

// Regelkreis mit P-Regler, Kennwerte der Sprungantwort
var T = Feedback(0.5 * G, 1);
T.Name = "Kp = 0.5";
var T2 = Feedback(0.25 * G, 1);
T2.Name = "Kp = 0.25";
Print(StepInfo(T));
Print("Pole des Regelkreises:"); Print(Pole(T));

Figure("Regelkreis");
Subplot(2, 2, 1); Step(T, T2);
Subplot(2, 2, 2); Pzmap(T);
Subplot(2, 2, new[] { 3, 4 }); Rlocus(G);

Figure("Offener Kreis"); MarginPlot(G);
Figure("Nyquist"); Nyquist(G);

// Zeitdiskret mit 0.5 s Abtastzeit (Halteglied)
var Td = C2d(T, 0.5);
Figure("Zeitdiskret"); Step(T, Td);

// Zustandsraum: Pole platzieren
Matrix A = [[0, 1], [-2, -3]], B = [[0], [1]];
var K = Acker(A, B, new[] { -4.0, -5 });
Print("K ="); Print(K);
Print("Eigenwerte A − BK:"); Print(Eig(A - B * K));
`;
