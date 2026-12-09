// Modelle aus dem Projekt um einen Arbeitspunkt linearisieren (wie linearize in MATLAB). Ergebnis ist ein Ss mit
// minimaler Ordnung; Tf(G), Bode, Margin, Step und Pole gehen damit wie gewohnt.
//   Linearize(modell, eingang, ausgang, t: Arbeitspunkt, openInput: Kreis am Eingang aufschneiden, pade: Ordnung)
// Eingang ist ein Signal, auf das eine Störung addiert wird ("Block" oder "Block:1" für Ausgang 1), Ausgang ein
// gemessenes Signal. Blöcke in Submodellen heißen "Submodell/Block".

// 1. Tank (modelle/tank.mpm.json): h' = c1·u − c2·√h ist nichtlinear. Linearisiert wird nach dem Einschwingen,
//    analytisch gilt G(s) = c1 / (s + c2 / (2·√h0)) mit h0 = (c1·u0/c2)².
var u0 = 1.0; var c1 = 0.5; var c2 = 0.25;
foreach (var zulauf in new[] { 0.5, 1.0, 2.0 })
{
    var G = Linearize("tank", "Zulauf", "Füllstand", t: 400, parameters: new { u0 = zulauf, StopTime = 400 });
    double h0 = Math.Pow(c1 * zulauf / c2, 2);
    Print($"u0 = {zulauf}: Pol {Pole(G)[0].Real:F4} (analytisch {-c2 / (2 * Math.Sqrt(h0)):F4}), Zeitkonstante {-1 / Pole(G)[0].Real:F1} s");
}

// 2. PID-Regelkreis (modelle/pid-regelkreis.mpm.json): Strecke, offener und geschlossener Kreis
var strecke = Linearize("pid-regelkreis", "Regler", "Strecke", openInput: true);
var kreis = Linearize("pid-regelkreis", "Differenz", "Strecke", openInput: true);   // Regler · Strecke
var T = Linearize("pid-regelkreis", "Sollwert", "Strecke");
Print("Strecke:"); Print(Tf(strecke));
Print("Stabilitätsreserven des offenen Kreises:"); Print(Margin(kreis));
var sim = Sim("pid-regelkreis");
var lin = StepResponse(T, sim.T);
Figure("PID-Regelkreis: Simulation und linearisiertes Modell");
Plot(sim.T, sim["Scope"][1], "Simulation");
Plot(sim.T.Select(t => t + 1).ToArray(), lin.Y, "StepResponse(Linearize(…)), Sprung bei 1 s");
XLabel("t in s");

// 3. Schwebekörper (schwebekörper/schwebekoerper.mpm.json): Totzeit der Küpfmüller-Näherung bleibt exakt (InputDelay),
//    im geschlossenen Kreis nähert Padé die Totzeit des PTn-Glieds (mit Hinweis).
var kuepf = Linearize("schwebekoerper", "Lüfter", "Küpfmüller/PT1");
Print("Küpfmüller-Näherung:"); Print(Tf(kuepf));
var offen = Linearize("schwebekoerper", "Regelabweichung", "Strecke/PTn", t: 20, openInput: true);
Print($"Schwebekörper-Regelkreis: {Margin(offen)}");
var geschlossen = Linearize("schwebekoerper", "Sollwert", "Strecke/PTn", t: 20);
Print($"Pole des geschlossenen Kreises: {Format(Pole(geschlossen).Where(p => p.Real > -10).ToArray())}");
Figure("Schwebekörper: Bode des offenen Kreises");
Bode(offen);
