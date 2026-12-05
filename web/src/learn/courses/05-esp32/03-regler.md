Jetzt läuft ein ganzer Regler auf dem Gerät: Der Sensor misst die Höhe des Schwebekörpers, der PI-Regler rechnet die
Stellgröße, und der **PWM-Ausgang** steuert das Gebläse.

- Der analoge Eingang liefert mit `Min = 0`, `Max = 1` die Höhe normiert auf 0 … 1.
- Die Begrenzung hält die Stellgröße zwischen 0 (aus) und 1 (volle Leistung).
- Der PWM-Ausgang erwartet 0 … 4095. Die Verstärkung 4095 rechnet um.

Die Schrittweite ist auf dem Gerät die **Abtastzeit** des Reglers. Sie sollte deutlich kleiner sein als die
Zeitkonstanten der Strecke.
