# Konzept: Modelle auf dem Gerät ausführen (ESP32-S3, STM32G431)

Stand: Weg A ist gebaut (Schritte 1 und 2 der Reihenfolge unten), dazu die VM für eigene C#-Blöcke (Schritt 4). Interpreter
und VM (`firmware/common`) laufen in der Firmware des ESP32-S3 und des STM32G431; der Arduino Mega rechnet keine Modelle
([arduino-mega.md](arduino-mega.md)). Geprüft im Vergleichstest auf dem PC; am ESP32-S3 prüft `npm run test:hw` ein Modell
und einen eigenen C#-Block (Prüfungen `model` und `vm`, [firmware/README.md](../firmware/README.md)). Am STM32G431 ist ein
Modell auf dem Gerät noch nicht geprüft. Der Konzepttext unten ist zur ESP32-Planung entstanden.

## Ziel

Das Modell läuft auf dem ESP32, nicht im Browser. Der Regeltakt ist damit fest und hängt nicht mehr von USB und Browser ab.
Der Browser zeigt nur die Signale aus **To Workspace** live an und verstellt Parameter.

Die Firmware wird einmal geflasht und bleibt dann gleich. Ein Modell zu laden dauert Sekundenbruchteile und braucht weder Compiler noch Server.

## Empfehlung

1. **Zuerst der Block-Interpreter (A)** für alle eingebauten Blöcke.
2. **Danach die VM (B), aber nur für eigene C#-Blöcke.** Sie wird ein weiterer Blocktyp im Interpreter.

So laufen die eingebauten Blöcke schnell als C-Code, und der aufwendige Teil kommt erst, wenn eigene Blöcke auf dem Gerät gebraucht werden.

## Die beiden Wege

**A. Block-Interpreter:** Die Firmware enthält jeden Blocktyp als C-Funktion. Der Browser schickt eine Liste: Blocktyp, Parameter, Verbindungen, schon in der richtigen Reihenfolge. Der ESP32 ruft die Funktionen der Reihe nach auf.

**B. Bytecode und VM:** Der Browser übersetzt das ganze Modell in einfache Befehle („lade, multipliziere, speichere“). Der ESP32 führt sie einzeln aus, wie die SPS der Factory Control Unit.

| | A. Block-Interpreter | B. Bytecode und VM |
|---|---|---|
| Rechenzeit je Schritt, 30 Blöcke, Runge-Kutta | etwa 50 µs | etwa 150 µs |
| Auslastung bei 1 kHz | etwa 5 % | etwa 15 % |
| Aufwand | klein bis mittel | groß |
| Eigene C#-Blöcke | nein | ja, mit Einschränkungen |
| Parameter live verstellen | ja | ja |
| Fehlersuche | jedes Signal einzeln ansehbar | zusätzlich Haltepunkte möglich |
| Neuer eingebauter Block | C-Funktion schreiben, Firmware neu flashen | nur im Browser ergänzen |
| Aus rto5s nutzbar | Prüfsumme und sicheres Speichern im Flash als Vorlage | VM, Befehlssatz, Prüfung beim Laden, Test-VM in TypeScript |

Die Zeiten sind Schätzungen für 240 MHz, auf dem ESP32 ist noch nichts gemessen. Für B gelten 20 bis 40 Takte je Befehl, wie in der Spezifikation der Factory Control Unit geschätzt. Die Firmware taktet heute mit 160 MHz und 1 kHz. Mehr als 1 kHz braucht einen Hardware-Timer, und die analogen Eingänge kosten zusätzlich Zeit.

## Was das Vorbild aus rto5s kann

- Der Compiler läuft im Browser (TypeScript), das Gerät bekommt nur fertigen Bytecode.
- Stack-VM mit 155 Befehlen, etwa 750 Zeilen C++, ohne dynamischen Speicher. Je Task braucht sie rund 1 KB für Stacks, dazu Code und Daten.
- Beim Laden prüft sie den ganzen Code, zur Laufzeit jeden Speicherzugriff. Eine Obergrenze an Befehlen je Zyklus fängt Endlosschleifen ab.
- Dieselbe VM gibt es in TypeScript. Tests vergleichen beide.

Für den ESP32 ist etwas Anpassung nötig: Die VM nutzt C++26-Contracts, die der Compiler der ESP-IDF (GCC 15) nicht kennt, und Sinus, Logarithmus usw. gibt es nur mit 64 Bit. Das ist auf dem ESP32-S3 langsam, weil er nur 32-Bit-Gleitkommazahlen in Hardware rechnet. Der vorhandene Compiler übersetzt Strukturierten Text, kein C#.

## Eigene C#-Blöcke auf dem ESP32

Auf dem ESP32 läuft kein .NET. Roslyn erzeugt im Browser aber schon Zwischencode (IL), und der ist ebenfalls für eine Stack-Maschine gemacht. Er lässt sich in den Bytecode der VM übersetzen.

- **Geht:** Zahlen und `bool`, Felder als Speicher zwischen den Aufrufen, `if`, `switch`, Schleifen, `const` und `static readonly`,
  eigene Methoden des Blocks und die Funktionen aus `Math`, also typische Regler und Filter. Eigene Methoden setzt der Übersetzer
  an der Aufrufstelle ein; rekursive und überschreibbare (`virtual`) gehen deshalb nicht.
- **Geht nicht:** Texte, Arrays, Listen, LINQ, neue Objekte, `try`. Solche Blöcke laufen weiter im Browser, beim Laden aufs Gerät
  nennt die Meldung den Grund.
- Höchstens 3 Eingänge und ein Ausgang, wie bei den eingebauten Blöcken des Interpreters.

So ist es gebaut:

| Teil | Datei |
|---|---|
| Übersetzer IL → Bytecode, beim Kompilieren im Browser | `dotnet/MatPerfekt.Compiler/DeviceCode.cs` |
| VM, 29 Befehle, Blocktyp 39 im Interpreter | `firmware/common/mp_vm.c`, `mp_vm.h` (Format) |
| Gerätebild | `web/src/engine/device-model.ts` |
| Tests | `DeviceCodeTests.cs` rechnet mit den echten C#-Blöcken Sollwerte nach `web/test/fixtures/cs-device.json`, `web/test/vm.test.ts` vergleicht die VM damit, `device-model.test.ts` ganze Modelle |

Wie in rto5s ist es eine Stack-VM, die den Code beim Laden prüft (Befehle, Sprungziele, Speicherplätze) und je Aufruf
höchstens 20000 Befehle ausführt. Anders als dort: Sie rechnet nur mit 32-Bit-Gleitkommazahlen (auch ganze Zahlen), kennt keine
Tasks und keine SPS-Befehle und ist C statt C++26, damit die ESP-IDF sie übersetzt (die STM32G431-Firmware bindet dieselbe C-Datei ein). Felder, Parameter, Ein- und Ausgänge sind
Speicherplätze; `ldarg.0` (das Blockobjekt) entfällt, `ldfld`/`stfld` werden zu Lade- und Speicherbefehlen. Eine eigene Methode
bekommt Plätze für Argumente und lokale Variablen hinter denen des Aufrufers, `ret` springt hinter ihren Code.

## Ablauf und Protokoll

- Neue Nachrichten im vorhandenen Binärprotokoll: Modell laden, starten, stoppen. Ältere Nachrichten bleiben unverändert.
- To Workspace und Variable Value erscheinen wie bisher in Monitor & Tune.
- Auf Wunsch speichert das Gerät das Modell und startet es nach dem Einschalten selbst, ohne Browser.
- Ein Test rechnet jedes Beispielmodell im Simulator und mit dem C-Code und vergleicht die Ergebnisse.

## Reihenfolge

1. Interpreter in C mit allen eingebauten Blöcken und dem Vergleichstest
2. Modell über WebUSB laden, Anzeige im Browser
3. Modell im Gerät speichern und selbst starten
4. VM für eigene C#-Blöcke, falls gewünscht
