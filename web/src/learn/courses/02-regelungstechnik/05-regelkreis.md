Den geschlossenen Regelkreis mit Regler C und Strecke P bei Rückführung 1 berechnet `Feedback`:

```cs
var T = Feedback(C * P, 1);     // T = C·P / (1 + C·P)
```

Reihenschaltung ist `*`, Parallelschaltung `+`. Ein PI-Regler ist C(s) = K_p + K_i / s, also `var C = 2 + 1 / s;`.

Ohne I-Anteil bleibt bei einer Strecke mit Ausgleich eine **bleibende Regelabweichung**: Der Endwert ist
K·P(0) / (1 + K·P(0)). Der I-Anteil integriert die Abweichung auf, bis sie verschwindet.
