Im Labor gibt es zwei Lehrstrecken. Die erste ist der **Schwebekörper**: Ein Gebläse bläst Luft von unten in ein Rohr,
ein leichter Körper schwebt darin. Stellgröße ist die Gebläseleistung, Regelgröße die Höhe des Körpers.

Die Sprungantwort zeigt **PTn-Verhalten**: Sie beginnt flach, hat einen Wendepunkt und läuft dann auf den Endwert.
Legt man die Wendetangente an, liest man zwei Zeiten ab:

- **Ersatztotzeit** T_E: von 0 bis zum Schnittpunkt der Tangente mit der Nulllinie,
- **Ausgleichszeit** T_B: von dort bis zum Schnittpunkt mit dem Endwert.

**Küpfmüller** nähert so eine Strecke als Totzeit T_E und PT1 mit T = T_B. Genauer bildet das **PTn-Glied** die Kurve nach,
das sich direkt aus T_E und T_B einstellen lässt.

> Die Zahlen in diesem Kurs (T_E = 0,3 s, T_B = 2 s) sind Beispielwerte. Für die eigene Strecke im Labor misst du sie selbst.

**Von Hand im Diagramm:** Im Scope-Fenster und über jedem Skript-Diagramm gibt es die Werkzeuge **Gerade**, **Tangente** und
**Wendepunkt**. Zieh Waagerechte durch Anfangs- und Endwert (Umschalt hält sie waagerecht) und lege mit **Wendepunkt** die Tangente an.
Der runde Griff ist der Berührpunkt auf der Kurve. Bei einer verrauschten Messung ziehst du die zwei Leisten oben am blassen Band
auseinander, bis die Tangente ruhig liegt: Ihre Steigung wird dann über die Werte in diesem Fenster ausgeglichen. Die Schnittpunkte stehen mit Koordinaten im Bild; das Δ auf der Tangente ist T_B.
Im Skript rechnet `InflectionTangent(y, t, window: 1)` genauso.
