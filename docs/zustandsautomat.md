# Block „Zustandsautomat“ (Stateflow-Teilmenge)

Für Ablaufsteuerungen wie mit Stateflow: Zustände, Übergänge mit Bedingungen und Zeitbedingungen, Aktionen beim Betreten,
im Zustand und beim Verlassen (Bibliothek „Logik“). Der Automat steht als Text im Block (Parameter „Diagramm“).
Aktionen und Bedingungen sind C#, so wie Stateflow die Aktionssprache von MATLAB bzw. C nimmt. Der Kern übersetzt den
ganzen Automaten beim Start der Simulation einmal mit Roslyn.

- Code: `dotnet/MatPerfekt.Compiler/Simulation/StateChart.cs`
- Tests: `StateChartTests.cs`
- Beispielmodell: `examples/modelle/heizung-zustandsautomat.mpm.json`

Die Beispiele hier laufen als Test (`npm run test:docs`).

## Text des Automaten

```
// Zweipunktregler mit Mindestlaufzeit: u Temperatur in °C, y Heizung (0/1)
var schaltungen = 0;                // Daten des Automaten mit Anfangswert
Aus:                                // Zustand; der erste ist der Anfangszustand
  entry: y = 0;                     // beim Betreten
Ein:
  entry: y = 1; schaltungen = schaltungen + 1;
  during: …                         // in jedem Schritt, in dem kein Übergang schaltet
  exit: …                           // beim Verlassen
Aus -> Ein [u < 19]                 // Übergang mit Bedingung
Ein -> Aus [u > 21 && after(5)]     // after(s): mindestens s Sekunden im Zustand
```

| Stateflow | Zustandsautomat |
|---|---|
| Zustand mit `entry:`/`en:`, `during:`/`du:`, `exit:`/`ex:` | `Name:` in einer eigenen Zeile, darunter `entry: …` usw.; weitere eingerückte Zeilen setzen eine Aktion fort |
| Default Transition | der erste Zustand im Text |
| Übergang `[Bedingung]{Bedingungsaktion}` | `A -> B [Bedingung] { Aktion; }` (beides darf fehlen; ohne Bedingung schaltet der Übergang immer) |
| Ausführungsreihenfolge der Übergänge (1, 2, …) | Reihenfolge der Zeilen im Text |
| `after(n, sec)`, `before(n, sec)`, `elapsed(this)` | `after(s)`, `before(s)`, `et` (Zeit im Zustand in s); `t` ist die Simulationszeit |
| Data mit Scope „Local“ | `var n = 0;` (Zahl, Anfangswert als C#-Ausdruck) |
| Eingänge, Ausgänge | `u` (bei mehreren `u1`, `u2` …), `y` (`y1`, `y2` …); Ausgänge halten ihren Wert bis zur nächsten Zuweisung |
| aktiver Zustand als Ausgang (`Create output for monitoring`) | „Zustand_ausgeben“: letzter Ausgang mit der Nummer des aktiven Zustands (1 = erster) |

Ablauf je Grundschritt (wie Stateflow mit „inherited“ Abtastzeit):

1. Im ersten Schritt wird der Anfangszustand betreten, seine `entry`-Aktion läuft, sonst nichts.
2. Danach werden die Übergänge des aktiven Zustands der Reihe nach geprüft. Der erste, dessen Bedingung gilt, schaltet:
   erst `exit` des alten Zustands, dann die Übergangsaktion, dann `entry` des neuen. Gilt keiner, läuft `during`.
3. Je Schritt schaltet höchstens ein Übergang. Ein Übergang auf sich selbst (`A -> A`) verlässt den Zustand und betritt
   ihn neu, `et` beginnt wieder bei 0.

Die Ausgänge folgen den Eingängen im selben Schritt (Durchgriff). Die Zwischenstufen des Solvers (rk4, ode45) ändern am
Automaten nichts, er rechnet nur in den Hauptschritten.

Fehler erscheinen am Block mit der Zeile im Text, etwa „Zustandsautomat, Zeile 3: Den Zustand „X“ gibt es nicht“ oder
„Zustandsautomat, Zeile 2: The name 'z' does not exist in the current context“.

## Nicht enthalten

Zur Teilmenge gehören keine Hierarchie (Unterzustände), keine parallelen Zustände (AND) und keine Ereignisse
(`send`, Eingangsereignisse). Ebenso fehlen Verbindungspunkte (Junctions), History und eine grafische Bearbeitung.
Abläufe mit parallelen Teilen lassen sich mit mehreren Blöcken „Zustandsautomat“ bauen, die über Signale verbunden sind.
Auf dem Gerät läuft der Block noch nicht.

## Beispiel: Heizung mit Zweipunktregler

```csharp test
// Raum als PT1 (T = 20 s, Heizleistung hebt um 15 K), Außentemperatur 10 °C; Heizung mit Mindestlaufzeit 5 s
var m = new Model(200, 0.1);
var aussen = m.Add("Constant", new { Wert = 10 }, "Außen");
var raum = m.Add("PT1", new { K = 15, T = 20 }, "Raum");
var summe = m.Add("Sum", new { Vorzeichen2 = 1 }, "Temperatur");
var regler = m.Add("StateChart", new { Diagramm = """
    var schaltungen = 0;
    Aus:
      entry: y1 = 0;
    Ein:
      entry: y1 = 1; schaltungen = schaltungen + 1;
      during: y2 = schaltungen;
    Aus -> Ein [u < 19]
    Ein -> Aus [u > 21 && after(5)]
    """, Ausgaenge = 2, Zustand_ausgeben = 1 }, "Regler");
var theta = m.Add("SubOut", null, "theta");
var zahl = m.Add("SubOut", null, "schaltungen");
var zustand = m.Add("SubOut", null, "zustand");
m.Connect(regler.Out(0), raum).Connect(raum, summe).Connect(aussen, summe.In(1)).Connect(summe, regler)
 .Connect(summe, theta).Connect(regler.Out(1), zahl).Connect(regler.Out(2), zustand);
var r = Sim(m);
var th = r.Out["theta"].Y.Skip(1000).ToArray();   // eingeschwungen (ab 100 s)
Print($"Temperatur zwischen {Num(Math.Round(th.Min(), 1))} und {Num(Math.Round(th.Max(), 1))} °C");
Print($"Schaltungen bis 200 s: {r.Out["schaltungen"].Y.Max()}, zuletzt im Zustand {r.Out["zustand"].Y[^1]}");
Plot(r.Out["theta"].T, r.Out["theta"].Y, "θ in °C");
```

```text
Temperatur zwischen 19 und 21 °C
Schaltungen bis 200 s: 15, zuletzt im Zustand 1
```
