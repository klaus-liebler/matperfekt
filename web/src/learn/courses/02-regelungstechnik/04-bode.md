Das **Bode-Diagramm** zeigt Betrag (in dB) und Phase des Frequenzgangs über der logarithmischen Frequenzachse.
Am offenen Kreis L(s) liest man die Stabilitätsreserven des geschlossenen Kreises ab:

- **Amplitudenreserve** G_m: um diesen Faktor darf die Verstärkung wachsen, bis die Phase bei −180° den Betrag 1 erreicht.
- **Phasenreserve** φ_R: Abstand der Phase zu −180° bei der Durchtrittsfrequenz (Betrag 1).

| MATLAB | MatPerfekt |
|---|---|
| `bode(L)` | `Bode(L)` |
| `[Gm, Pm, Wcg, Wcp] = margin(L)` | `var m = Margin(L);` mit `m.Gm`, `m.Pm`, `m.Wcg`, `m.Wcp` |
| `margin(L)` (Bild) | `MarginPlot(L)` |
| `nyquist(L)` | `Nyquist(L)` |

Faustregel für gutes Führungsverhalten: Phasenreserve 40° bis 60°.
