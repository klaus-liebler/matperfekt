Jeder Block hat Parameter. Beim **Sprung** sind das der Zeitpunkt (`Zeit`), der Wert davor (`Anfangswert`) und der Wert danach (`Endwert`).

Klickst du ins leere Diagramm, zeigt das Eigenschaften-Panel die **Simulationseinstellungen**: Stoppzeit, Schrittweite und Solver.
Die feste Schrittweite reicht für Lehrmodelle meist aus. Für das Gerät (ESP32) muss sie ein ganzzahliger Teiler einer Sekunde in Millisekunden sein.

> Parameter dürfen auch Ausdrücke mit Workspace-Variablen sein: Steht im Workspace `K = 3`, kannst du bei der Verstärkung `K` oder `2*K` eintragen.
