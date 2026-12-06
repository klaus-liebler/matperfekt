Jeder Block hat Parameter. Beim **Sprung** sind das der Zeitpunkt (`Zeit`), der Wert davor (`Anfangswert`) und der Wert danach (`Endwert`).

Klickst du ins leere Diagramm, zeigt das Eigenschaften-Panel die **Simulationseinstellungen**: Stoppzeit, Schrittweite und Solver.
Die feste Schrittweite reicht für Lehrmodelle meist aus. Für das Gerät (ESP32) muss sie ein ganzzahliger Teiler einer Sekunde in Millisekunden sein.

> Parameter dürfen auch Ausdrücke mit Workspace-Variablen sein: Steht im Workspace `K = 3`, kannst du bei der Verstärkung `K` oder `2*K` eintragen.

### Drei Arten von Werten

- **Eingänge** sind Signale, die fast immer verbunden werden (beim Sprung keiner, bei der Verstärkung `u`).
- **Im Betrieb einstellbare Parameter** (grünes Symbol) lassen sich ändern, während die Simulation oder das Gerät läuft (Monitor & Tune).
- **Feste Parameter** gelten für den ganzen Lauf, etwa die Totzeit.

Ein einstellbarer Parameter lässt sich auch **als Eingang herausführen**: Knopf ⇥ rechts neben dem Feld. Der Block bekommt einen
zusätzlichen Eingang mit dem Namen des Parameters, davor hängt eine Konstante mit dem bisherigen Wert; das Feld ist dann gesperrt.
Jetzt kann ein beliebiges Signal den Parameter steuern, z. B. eine Rampe die Verstärkung. Nochmal ⇥ nimmt es zurück: Der Wert der
Konstante wird wieder der Parameter. Beispiel: `modelle/parameter-als-eingang` (Hüllkurve als K, wachsende Grenze als Max).
