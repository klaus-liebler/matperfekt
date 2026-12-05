`Step(G)` zeichnet die Sprungantwort in das aktuelle Diagramm. Mehrere Systeme gehen in einem Aufruf: `Step(G1, G2)`.
Nur rechnen, ohne zu zeichnen, kann `StepResponse(G)`.

`StepInfo(G)` liefert die Kennwerte der Sprungantwort:

| Feld | Bedeutung |
|---|---|
| `RiseTime` | Anstiegszeit von 10 % auf 90 % |
| `SettlingTime` | Einschwingzeit ins 2-%-Band |
| `Overshoot` | Überschwingen in % des Endwerts |
| `Peak`, `PeakTime` | größter Wert und sein Zeitpunkt |

Für ein schwingfähiges System zweiter Ordnung mit Polen −δ ± jω_d gilt für die Spitzenzeit t_p = π / ω_d.
