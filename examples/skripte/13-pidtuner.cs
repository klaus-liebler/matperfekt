// Interaktiver Reglerentwurf (wie pidTuner in MATLAB) für den Block "Regler" in modelle/pid-regelkreis.mpm.json:
// Modell öffnen, dann dieses Skript ausführen (F5). Neben dem Skript erscheinen Schieber für die Durchtrittsfrequenz ω_D
// und die Phasenreserve, Führungs- und Störsprung rechnen sofort nach. „In Block Regler übernehmen“ schreibt Kp, Ki, Kd
// und N in den PID-Block (Rückgängig geht), „Automatisch“ setzt ω_D wie Pidtune.
//   PidTuner("Regler")              Strecke aus dem offenen Modell (Linearize vom Regler bis zur Regelabweichung)
//   PidTuner(G, "PI")               Strecke als Übertragungsfunktion
//   PidTuner(G, "PIDF", "Regler")   dazu der Taster für den Block im offenen Modell
var m = CurrentModel();
if (m.Blocks.Any(b => b.Id == "Regler" && b.Type == "PID")) PidTuner("Regler");
else PidTuner(Tf(new[] { 1.0 }, new[] { 1.0, 3, 3, 1 }), "PIDF");   // ohne passendes Modell: Strecke 1/(s+1)³
