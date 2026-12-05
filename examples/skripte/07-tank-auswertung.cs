// Vorher 06-tank-parameter ausführen und modelle/tank.mpm.json öffnen.
// Der Block "Export" (To Workspace) legt den Füllstand als Variable h ab.
var ende = h.Y.Last();
var t95 = h.T[Array.FindIndex(h.Y, y => y >= 0.95 * ende)];
Print($"Endwert {ende:F2}, 95 % nach {t95:F1} s");

Figure("Füllstand");
Plot(h, "h");
YLabel("h");
