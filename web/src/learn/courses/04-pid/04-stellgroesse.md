Jedes Stellglied hat Grenzen: Ein Gebläse kann nicht rückwärts blasen und nicht mehr als volle Leistung geben.
Im Modell bildet das eine **Begrenzung** hinter dem Regler ab.

Solange die Stellgröße an der Grenze klebt, integriert der I-Anteil die Regelabweichung weiter auf (**Windup**).
Ist der Sollwert erreicht, muss dieser Vorrat erst wieder abgebaut werden, und der Kreis schwingt über.
Der PID-Block hat dafür **Anti-Windup**-Verfahren, zum Beispiel *Anhalten an der Stellgrößenbeschränkung*:
Der I-Anteil hält an, solange die Stellgröße u_min oder u_max erreicht.

> Vergleiche ruhig: Schalte Anti-Windup aus und sieh im Scope, wie sich das Überschwingen ändert.

Die Vorlage ist der Regelkreis aus der letzten Lektion. Sie benutzt `Kp` und `Tn` aus dem Workspace. Meldet der Modelleditor,
dass sie fehlen, lege sie wie dort im Command Window an.
