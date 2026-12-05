Der **PI-Regler** addiert zum P-Anteil das Integral der Regelabweichung. Damit verschwindet die bleibende Abweichung.

Der Block **PID-Regler** rechnet in der Struktur *Parallel* u = Kp · e + Ki · ∫e dt + Kd · ė. In der Struktur *Ideal*
stehen statt Ki und Kd die Nachstellzeit Tn = Kp / Ki und die Vorhaltzeit Tv.

Für Strecken, die durch T_E und T_B beschrieben sind, gibt es **Einstellregeln**. Nach Chien, Hrones und Reswick
(aperiodischer Verlauf, Führungsverhalten) gilt für den PI-Regler:

| | Kp | Tn |
|---|---|---|
| PI, aperiodisch | 0,35 · T_B / (K_S · T_E) | 1,2 · T_B |
| PI, 20 % Überschwingen | 0,6 · T_B / (K_S · T_E) | T_B |

Statt Zahlen kannst du im Block **Ausdrücke mit Workspace-Variablen** eintragen, etwa `Kp` und `Kp/Tn`.
Ändert sich eine Variable, rechnet das Modell beim nächsten Lauf mit dem neuen Wert.
