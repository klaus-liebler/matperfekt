# Kennlinie erstellen

Misst die statische Kennlinie y(u) einer realen Strecke, z. B. Lüfter-PWM → Höhe beim Schwebekörper. Der Stellwert u steigt stufenweise. Je Stufe misst die App den Beharrungswert von y (Mittelwert und Streuung).

> **HW-Test ausstehend:** Bisher ist das nur gegen eine simulierte Strecke geprüft (Tests unten), noch nicht an einem Board.

## Bedienung

1. Im Modell den Block **Kennlinie messen** (Bibliothek ▸ Hardware) zwischen Messglied und Stellglied setzen:
   - Eingang **y** kommt vom Messglied, z. B. *Analoger Eingang*.
   - Ausgang **u** geht ans Stellglied, z. B. *PWM-Ausgang*.

   Beispiele: `examples/schwebekörper/kennlinie-luefter` (u in % → Höhe h in cm, Klappe fest) und `kennlinie-klappe` (Klappenwinkel → h, Ventilator fest), Pins und Umrechnungen wie `DFRS_Strecke_26a.slx` (Ventilator D5 mit Relais D4, Klappe D9, Höhe an A0); älter: `kennlinie-schwebekoerper` (PWM 0…4095 → A0 in %).
2. Gerät verbinden (**Hardware ▸ Verbinden**, das Board unter „Zielhardware“).
3. **Doppelklick** auf den Block, oder **Apps ▸ Kennlinie erstellen**. Fehlt der Block, fügt die App ihn ein.
4. Links einstellen:

   | Feld | Bedeutung |
   |---|---|
   | u Start, u Ende, Schrittweite | Stufen. Die letzte Stufe ist immer genau u Ende |
   | Rückweg | Danach in denselben Stufen wieder hinunter (Hysterese) |
   | T_Σ geschätzt | Summenzeitkonstante der Strecke. Ohne intelligenten Modus wartet jede Stufe 5·T_Σ |
   | Mittelung | Messwert einer Stufe: Mittelwert über die letzten … s |
   | Intelligenter Modus | Lernt die Wartezeit aus den ersten Stufen (siehe unten) |
   | y Min, y Max | Grenzen des Messwerts. Leer heißt keine Grenze |
   | Abstand zur Grenze | So nah an eine Grenze wird u nicht weiter erhöht |
   | Sicherer Stellwert | Liegt am Ausgang, solange nicht gemessen wird, und sofort bei Stopp, Abbruch oder Grenzverletzung |

5. **Start** schaltet im Hintergrund die Echtzeit ein. Die Stoppzeit des Modells gilt dabei nicht. Das Fenster zeigt:
   - y(t) und u(t),
   - die Kennlinie y(u) mit Streubalken,
   - die laufende Stufe, die geltende Wartezeit und die geschätzte Restzeit.
6. Am Ende geht u auf den sicheren Wert und die Echtzeit aus, damit die Ausgänge des Geräts aus sind. Danach gibt es:
   - eine Tabelle (u, y, Streuung, Wartezeit, Richtung),
   - **CSV speichern** (in den Projektordner),
   - **In den Workspace** (`kennlinie_u`, `kennlinie_y`, für den Rückweg zusätzlich `_ab`),
   - **Als Block „Kennlinie“** (Lookup mit u → y; Hin- und Rückweg gemittelt),
   - **Umkehrkennlinie als Block** (y → u, nur bei streng monotoner Kennlinie; linearisiert vor dem Stellglied),
   - **Skript kopieren** (C# mit den Punkten und dem Diagramm).

**Stopp** und **Schließen** setzen sofort den sicheren Stellwert. Ebenso jedes andere Ende der Echtzeit: Ribbon-Stopp, verlorene Verbindung, eine Modelländerung.

## Sicherheit

- **Grenze überschritten:** Liegen zwei Messwerte nacheinander über y Max (oder unter y Min), geht u sofort auf den sicheren Wert und die Messung endet. Das gilt auch mitten in einer Stufe.
- **Grenze nahe:** Nach jeder Stufe prüft die App:
  - ob y schon innerhalb des Abstands an der Grenze liegt;
  - ob die nächste Stufe dorthin käme. Dafür nimmt sie an, dass sich y bei der nächsten Stufe um ebenso viel ändert wie bei der letzten (vorsichtig bei abflachenden Kennlinien).

  Trifft eins zu, wird u nicht weiter erhöht. Mit Rückweg geht es von dort aus zurück, sonst endet die Messung.
- Die Grenzen prüft die App bei jedem Schritt der Echtzeit, nicht über einen Zeitgeber des Fensters. So greifen sie auch, wenn MatPerfekt im Hintergrund liegt.

## Intelligenter Modus

- Eine Stufe, deren u gleich dem vorigen ist (meist die erste, wenn u Start der sichere Wert ist), wartet nur, bis y ruht.
- Die ersten beiden Stufen mit Sprung **lernen**. Sie gehen weiter, sobald drei Dinge zutreffen, spätestens nach 5·T_Σ:
  - y hat sichtbar umgestellt (mehr als das 10-Fache des Rauschens);
  - y ruht im Mittelungsfenster: Die Steigung der Ausgleichsgeraden über das Fenster liegt im Rauschen oder unter 2 % der Änderung der Stufe;
  - seit dem Sprung ist mindestens das Dreifache der Einschwingzeit vergangen. Die Einschwingzeit liest die App im Nachhinein ab: ab wann y, geglättet über 5 Werte, im Band um den Endwert blieb (Band: 4 Streuungen oder 2 % der Änderung).
- Danach wartet jede Stufe 1,2 · Einschwingzeit + Mittelung. Maßgeblich ist die langsamste der letzten drei Stufen.
- Ruht y dann noch nicht, wartet die Stufe weiter, höchstens 10·T_Σ. Ist y dann immer noch nicht eingeschwungen, steht die Zeile orange in der Tabelle.

Beispiel aus dem Test: T_Σ ist auf 10 s geschätzt, die Strecke hat T1 + T2 = 0,9 s. Die Messung braucht 26 s statt 250 s, bei 0,1 % Abweichung.

## Tests (zugleich Beispiele)

- `web/test/characteristic.test.ts` (Vitest), mit simulierter Strecke K(u) = 10·(1 − e^(−u/1500)), dahinter PT2 mit Totzeit und Rauschen:
  - Stufenplan, Einstellungen, Grenzen leer oder mit Komma;
  - Ruheerkennung und Einschwingzeit (PT1: 3,9 s im 2-%-Band);
  - feste Wartezeit; intelligenter Modus mit zu großem und zu kleinem T_Σ;
  - obere Grenze (Vorhersage, mit Rückweg), überschritten mitten in der Stufe; untere Grenze bei fallender Kennlinie;
  - Stopp; Lookup, Umkehrkennlinie, CSV, Skript;
  - das Beispielmodell.
- `web/test/e2e-characteristic.mjs` (Browser, ohne Board). Die Strecke ist im Modell gebaut: Block „Kennlinie“ (statisch) → PT2 → zurück an y. Geprüft wird:
  - Doppelklick öffnet das Fenster, die Eigenschaften gehen zu;
  - Start in Echtzeit, die 5 Stufen stimmen auf 0,007;
  - danach ist die Echtzeit aus;
  - Ergebnis als Block;
  - zweiter Lauf mit y Max = 8: u wird nicht weiter erhöht;
  - Stopp mitten im Lauf;
  - Apps ▸ Kennlinie erstellen.

So sieht der Ablauf im Test aus (gekürzt aus `characteristic.test.ts`):

```ts
const sw = new Sweep({ uStart: 0, uEnd: 4000, step: 1000, back: false, tSum: 10, average: 0.5, margin: 0, uSafe: 0, smart: true });
let u = sw.start(0), t = 0;
while (sw.running) { t += 0.01; u = sw.feed(t, plant(u, 0.01)); }
// sw.points: [{ u: 0, y: 0, … }, { u: 1000, y: 4,87, … }, …], sw.learned ≈ 2,7 s, t ≈ 26 s
```

## Aufbau

- `web/src/engine/characteristic.ts`: Ablauf als reine Logik ohne Uhr und Oberfläche. `feed(t, y)` liefert den geltenden Stellwert.
- `web/src/ui/characteristic-window.ts`: das Fenster.
- `model-app.ts`, `openCharacteristic`: Anbindung an die Echtzeit.
  - Der Stellwert geht über den einstellbaren Parameter `Startwert` (wie bei Variable Value, ohne Neustart).
  - y kommt aus der Aufzeichnung des Blocks.
- C#-Kern (`Library.cs`, `CharacteristicSweep`): gibt `Startwert` aus und zeichnet y auf.
  - Er hat keinen Direktdurchgriff, deshalb ist ein Kreis über eine simulierte Strecke erlaubt.
- Auf dem Gerät (**Auf Gerät**) läuft der Block nicht, nur in **Echtzeit** im Browser.
