// Reglerentwurf an der Wurzelortskurve (wie sisotool in MATLAB). Neben dem Skript erscheint die Wurzelortskurve des offenen
// Kreises mit Linien gleicher Dämpfung ζ und Eigenfrequenz ωn, Bode mit Reserven und die Sprungantwort.
//  - Den roten Pol des Regelkreises entlang der Kurve ziehen: das setzt die Verstärkung K.
//  - „Nullstelle +“ / „Pol +“ legen Reglernullstellen und -pole an; über der reellen Achse gezogen werden sie zum Paar.
//  - „Überschwingen höchstens“ und „Ausregelzeit höchstens“ schraffieren die verbotenen Bereiche.
//  - Mit offenem Modell modelle/pid-regelkreis.mpm.json: SisoTool("Regler") startet mit dessen PID und übernimmt den Entwurf
//    als PID oder, wenn er keine PID-Form hat, als Transfer Fcn.

// Zahlen zum Nachrechnen (Lehrbuch): G = 1/(s(s+1)(s+2))
var G = Tf(new[] { 1.0 }, new[] { 1.0, 3, 2, 0 });
Print($"Verzweigungspunkt: {Breakaway(G)[0]}");               // s = −0,4226 bei K = 0,3849
Print($"Stabilitätsgrenze: {Rlocfind(G, 0, Math.Sqrt(2))}");    // K = 6 bei s = ±j√2

var m = CurrentModel();
if (m.Blocks.Any(b => b.Id == "Regler" && b.Type == "PID")) SisoTool("Regler");
else SisoTool(G);
