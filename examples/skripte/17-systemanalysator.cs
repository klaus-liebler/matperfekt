// System-Analysator (wie linearSystemAnalyzer in MATLAB): mehrere Systeme in bis zu vier Diagrammen nebeneinander.
//  - „Feld 1“ bis „Feld 4“ wählen die Diagrammart (Sprung, Impuls, Bode, Nyquist, Nichols, Pol-Nullstellen, „—“ für leer).
//  - Die Schalter mit den Systemnamen blenden Systeme ein und aus.
//  - Unter den Diagrammen: Anstiegszeit, Ausregelzeit, Überschwingen, Endwert und die Stabilitätsreserven.

// PT2 mit drei Dämpfungen und dieselbe Strecke zeitdiskret
var s = Tf("s");
Lti PT2(double d) { var g = 1 / (s * s + 2 * d * s + 1); g.Name = $"D = {d}"; return g; }
var gd = C2d(PT2(0.5), 0.5); gd.Name = "D = 0.5, Ta = 0,5 s";
LinearSystemAnalyzer(["Sprungantwort", "Bode-Betrag", "Pol-Nullstellen", "Nyquist"], PT2(0.2), PT2(0.5), PT2(1), gd);
