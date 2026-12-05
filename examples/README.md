# Beispiele

In MatPerfekt **Start ▸ Ordner öffnen** wählen und diesen Ordner (`examples`) öffnen. Ein Doppelklick im Projekt-Explorer öffnet eine Datei.

## Modelle (`modelle/`)

Ein Modell simuliert sofort nach dem Öffnen. Parameter lassen sich rechts ändern, wenn ein Block markiert ist. Ein Doppelklick auf ein Scope öffnet sein Anzeigefenster.

| Datei | Inhalt |
|---|---|
| `pid-regelkreis` | PID-Regler an einer schwingenden Strecke (PT2) |
| `sinus-rauschen-filter` | Verrauschter Sinus, mit PT1 geglättet |
| `digitaler-regler` | Abgetasteter PI-Regler mit Halteglied, Strecke mit Totzeit |
| `zweipunktregler` | Heizung mit Relais und Hysterese |
| `tank` | Tank mit Ablauf. Die Blöcke benutzen die Variablen `u0`, `c1` und `c2`: erst `skripte/06-tank-parameter` ausführen |
| `esp32-regelkreis` | Regler im Browser, Strecke am ESP32-S3: PWM an GPIO 2, 10 kΩ zu GPIO 1, dort 10 µF gegen GND. **Gerät verbinden**, dann **Echtzeit**. Sollwert mit ↑ und ↓, Kp mit + und − oder am Slider |
| `eigener-csharp-block` | Regelkreis mit Sättigung und PT2 aus eigenem C#-Code |

## Skripte (`skripte/`)

Mit F5 ausführen.

| Datei | Inhalt |
|---|---|
| `01-matrizen` | Gleichungssysteme, Eigenwerte, `Expm` |
| `02-ausgleichspolynom` | `Polyfit` an Messwerten |
| `03-regelungstechnik` | `Margin`, `Step`, `Bode`, `Rlocus` |
| `04-parameterstudie` | Modell im Skript bauen, mehrfach simulieren, Subplots |
| `05-offenes-modell-simulieren` | Das geöffnete Modell aus dem Skript heraus verändern |
| `06-tank-parameter` | Variablen für das Modell `tank` |
| `07-tank-auswertung` | Auswertung des Signals, das `tank` in den Workspace schreibt |

## C#-Blöcke (`bloecke/`)

`saettigung-pt2`: Quelltext der Blöcke aus `eigener-csharp-block`. Nach dem Kompilieren stehen sie in der Bibliothek.
