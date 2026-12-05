Ein zeitkontinuierliches System ist stabil, wenn **alle Pole einen negativen Realteil** haben.
`Pole(G)` gibt die Pole als komplexe Zahlen zurück (`p.Real`, `p.Imaginary`), `IsStable(G)` prüft die Bedingung.

Für ein Nennerpolynom dritter Ordnung s³ + a₂s² + a₁s + a₀ mit positiven Koeffizienten sagt das **Hurwitz-Kriterium**:
stabil genau dann, wenn a₂ · a₁ > a₀.

`Pzmap(G)` zeichnet Pole (×) und Nullstellen (○) in die komplexe Ebene, `Damp(G)` listet Dämpfung und Eigenfrequenz je Pol.
