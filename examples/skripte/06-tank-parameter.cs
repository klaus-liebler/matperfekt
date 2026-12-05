// Parameter für modelle/tank.mpm.json: h' = c1·u − c2·√h
// Ohne diese Variablen sind die Blöcke im Modell rot umrandet.
var u0 = 1.0;    // Zulauf
var c1 = 0.5;    // Pumpe
var c2 = 0.25;   // Ablauf
Print($"Endwert des Füllstands: {Pow(c1 * u0 / c2, 2):F2}");
