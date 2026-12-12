# CAN in C#-Skripten

Ein Skript kann die offene CAN-Messung benutzen: Botschaften senden und empfangen, CANopen-Objekte lesen, ein Fahrzeug über
OBD-2 oder UDS abfragen, Geräte am ISOBUS lesen. Die Messung braucht dafür ein offenes Dokument *.mpcan.json.

**Bisher nur an virtuellen Kanälen geprüft, nicht an einem echten Bus.** Die Beispiele hier laufen im Test an einer virtuellen
Messung mit den Kanälen `can0` (mit einer DBC) und `can1`, der virtuellen FCU am Knoten 20h, dem virtuellen Fahrzeug und der
virtuellen Feldspritze.

## Senden und Empfangen

```csharp test
var bus = Can.Bus("can0");              // ohne Namen: der erste Kanal
var other = Can.Bus("can1");

other.OnReceive(0x123, f => Print($"empfangen: {f}"));
bus.Send(0x123, 0xDE, 0xAD);
await Can.Wait(50);
```

```text
empfangen: 123#DEAD
```

- `Send` kehrt sofort zurück. An Kanälen mit „nur mithören“ oder „Senden gesperrt“ und bei gestoppter Messung gibt es einen Fehler.
- `OnReceive(f => …)` bekommt alles, `OnReceive(0x123, …)` eine Kennung (ab 0x800 eine erweiterte), `OnReceive(0x700, 0x780, …)`
  Kennung und Maske. Selbst gesendete Botschaften kommen nicht zurück. So entsteht bei einem Gateway keine Schleife.
- Ein `CanFrame` hat `Id`, `Extended`, `Data`, `T`, `Channel`, `Fd`, `Brs`, `Remote`. CAN FD: `new CanFrame(0x123, daten) { Fd = true, Brs = true }`.

Mit der DBC des Kanals geht es mit Namen und physikalischen Werten:

```csharp test
var a = Can.Bus("can0");
a.OnReceive("Motor", s => Print($"{s["Drehzahl"]} 1/min, {s["Temperatur"]} °C"));

var db = a.Databases[0];
Can.Bus("can1").Send(db.Encode("Motor", new { Drehzahl = 1500, Temperatur = 80 }));
await Can.Wait(50);
Print(await Can.Signal("Motor.Drehzahl"));   // letzter Wert, wie im Modus Signale
```

```text
1500 1/min, 80 °C
1500
```

## Warten und zyklisch arbeiten

Antworten vom Bus brauchen Zeit. Darum steht vor allem, was wartet, ein `await`. Währenddessen laufen die Rückrufe weiter.

```csharp test
var bus = Can.Bus("can0");
var n = 0;
var takt = bus.Every(10, () => bus.Send(0x100, (byte)n++));   // alle 10 ms

while (n < 5) await Can.Wait(10);
takt.Stop();
Print("gestoppt");
```

```text
gestoppt
```

- `await` geht nur mit den Aufrufen dieser Seite. Statt `Pause(…)` und `Task.Delay(…)` gehört hier `await Can.Wait(ms)` hin:
  `Pause` hält auch den Empfang an.
- Den Takt gibt der Browser mit einigen Millisekunden Schwankung. Verpasste Takte fallen aus. Harte Zykluszeiten gehören in ein
  Modell auf dem Gerät.
- Rückrufe dürfen selbst warten: `bus.OnReceive(0x123, async f => { await Can.Wait(5); … })`.

**Wann ist ein Skript zu Ende?** Nach der letzten Zeile, wenn kein Rückruf mehr angemeldet ist. Sonst läuft es weiter, bis die
Messung stoppt oder man **Stopp** (Umschalt+F5) drückt; die Messung läuft dann weiter. Ein Fehler in einem Rückruf beendet das
Skript.

Im Command Window geht nebenbei zum Beispiel `Can.Bus("can0").Send(0x123, 1)` oder `n`. Befehle sehen die aktuellen Werte der
Variablen. Eine Zuweisung dort ändert den Workspace, aber nicht das laufende Skript.

## Messung steuern, Mitschnitt speichern

| Aufruf | Wirkung |
|---|---|
| `await Can.Start()`, `await Can.Stop()` | Messung starten, stoppen. `Stop` beendet auch die Rückrufe |
| `Can.Running`, `Can.Channels` | Zustand und Kanäle |
| `await Can.Trace()` | Botschaften im Puffer als `CanFrame[]`, auch gesendete (`Sent`) |
| `await Can.ClearTrace()` | Puffer und Trace leeren |
| `await Can.SaveTrace("fahrt.asc")` | Mitschnitt ins Projekt: `.asc` (Vector) oder `.log` (candump) |
| `CanLog.Load("fahrt.asc")` | Mitschnitt lesen, ohne Messung. Kanäle heißen bei ASC `1`, `2` … |

Im Reiter **Trace** gibt es dazu „Mitschnitt speichern“ und „Als ASC speichern“ (beide mit dem Filter). Verläufe als CSV kommen
aus dem Daten-Inspektor, dort landet jeder Lauf nach dem Stopp ([can-signale.md](can-signale.md)).

**Autostart:** Unter der Kanalliste der Messung steht „Skript beim Start“. Das gewählte Skript läuft bei jedem **Start** los
(Feld `autostart` in der Datei), mit dem Stand aus dem Editor, wenn es offen ist. Startet ein Skript die Messung mit
`Can.Start()`, gilt das nicht.

## CANopen

```csharp test
var net = CanOpen.Connect("can0", allowWrite: true);
var fcu = net.Node(0x20);
await fcu.LoadEds("FCU");               // oder eine .eds im Projekt

net.OnHeartbeat(s => Print(s));
await fcu.Nmt(Nmt.Start);
await fcu.Sdo.Write(0x1017, 0, 100);    // Heartbeat alle 100 ms
double ms = await fcu.Sdo.Read(0x1017);
Print($"{ms} ms");
await Can.Wait(300);

var eds = await Eds.Load("FCU");
Print(eds[0x1017]);
```

```text
100 ms
Knoten 32: Operational
1017h:00h Heartbeat-Abstand in ms (0 = aus) (UNSIGNED16, rw) = 1000
```

- `Sdo.Read` liefert einen `SdoValue`: als `double`, als `Text`, als `Bytes`. Ohne EDS gibt es nur die Bytes.
- `Sdo.Write` nimmt eine Zahl oder einen Text (Datentyp aus der EDS) oder Bytes wie auf dem Bus.
- `OnPdo(p => p["Name"])` zerlegt PDOs nach der EDS, `OnEmcy` meldet Emergency-Botschaften, `OnHeartbeat` Boot-up und
  Zustandswechsel. Dazu `net.Sync()`, `net.Nodes()` und `net.Nmt(Nmt.Stop)` an alle.

`Sdo.Write`, NMT und SYNC brauchen `allowWrite: true` und fragen nach. Lesen und Rückrufe gehen ohne.

- **`Sdo.Write` fragt je Objekt einmal**, mit Knoten, Index, Subindex und erstem Wert. Danach schreibt das Skript dieses Objekt bis zu
  seinem Ende ohne weitere Rückfrage, auch mit anderen Werten. Eine Rampe fragt also einmal. Ein anderes Objekt, ein anderer
  Knoten und der nächste Lauf fragen wieder, ebenso nach einem Stopp der Messung. Jeder Schreibvorgang steht in den Meldungen.
- Befehle im Command Window, während das Skript läuft, gehören zum selben Lauf.
- NMT und SYNC fragen jedes Mal, wie in der Ansicht ([canopen.md](canopen.md)).

`bus.Send` fragt nicht nach: Wer damit selbst PDOs oder NMT-Befehle schickt, muss wissen, was die Maschine tut.

## OBD-2 und UDS

```csharp test
var auto = await Obd.Connect();
Print(auto.Vin.Length);
foreach (var e in auto.Ecus) Print(e);
var v = await auto.Read("Motordrehzahl");       // oder Read(0x0C)
Print(v.Unit);
foreach (var d in await auto.Dtcs()) Print(d);

foreach (var bild in await auto.FreezeFrames()) Print($"{bild.Code}: {bild["Motordrehzahl"]}");   // Momentaufnahme zum Fehler
foreach (var m in await auto.MonitorTests()) if (!m.Passed) Print(m);   // Überwachung außerhalb der Grenzen

var log = await auto.Log(["Motordrehzahl", "Geschwindigkeit"], 0.5);   // je Wert eine TimeSeries
Print(log.Count);

var komfort = Uds.Connect("can0", 0x710, 0x77A);
Print(await komfort.ReadText(0xF197));
```

```text
17
7E8h
1/min
P0301 Zündung oder Fehlzündungen (gespeichert, 7E8h)
P0420 zusätzliche Abgasreinigung (permanent, 7E8h)
P0301: 2400
Fehlzündungen Zylinder 1, Fehlzündungen, letzte oder laufende Fahrt: 37 (0 … 20) Zählwerte, außerhalb
2
KOMFORT VIRTUELL
```

Es gilt der Kanal, der in der Ansicht OBD-2 eingestellt ist.

**Schreiben** geht nur mit `allowWrite: true` beim Verbinden, und jede Änderung fragt mit Gerät, Dienst und Wert nach:

- `auto.ClearDtcs()` löscht den Fehlerspeicher.
- `komfort.Write(0x0600, [0x12, 0x00, 0x40])` schreibt eine Kennung: alten Wert lesen, nachfragen, schreiben, zurücklesen. Das geht
  nur an Steuergeräten, die in der gewählten Fahrzeugvorlage stehen und dort nicht gesperrt sind. Airbag, Bremse, Lenkung und
  andere sicherheitsrelevante Geräte sind immer gesperrt, ebenso Fahrzeuge mit „nur lesen“.
- Freie Diagnoseanfragen und eine Freischaltung (Dienste 27 und 29) gibt es nicht.

Mehr dazu in [can-obd.md](can-obd.md).

## ISOBUS

```csharp test
var bus = await Isobus.Join();
foreach (var m in await bus.Members())
{
    if (m.Self) continue;
    Print(m);
    foreach (var f in await m.ActiveFaults()) Print(f);
}
```

```text
80h Pflanzenschutzspritze, Mengenregelung, MatPerfekt virtuell
SPN 520192, FMI 3, 1-mal
SPN 520193, FMI 4, 2-mal
```

Mit `await bus.StartTaskController()` meldet sich MatPerfekt als Task Controller. Danach liefert `await bus.Devices()` die Geräte
mit ihren Werten, `bus.OnValue(v => …)` jeden gemeldeten Wert und `geraet.SetValue(element, ddi, wert)` einen Sollwert. Sollwerte
und `ClearFaults()` brauchen `Isobus.Join(allowWrite: true)` und fragen nach. An einem echten Adapter fragen auch `Join` und
`StartTaskController` nach.

Teilbreiten stehen in `geraet.Booms`: `Auto`, `Sections` (Nummer, Name, Breite in m, Zustand). Nach `await b.SetAuto(true)` folgt das
Gestänge dem Task Controller, `await b.Switch(false, 1, 2)` schaltet Abschnitte aus, ohne Nummern alle. Beides fragt nach. Ein Gerät
zeigt den Stand beim Aufruf von `Devices()`, danach also neu holen:

```csharp test
var bus = await Isobus.Join();
await bus.StartTaskController();
while ((await bus.Devices()).Length == 0) await Can.Wait(200);
Print((await bus.Devices())[0].Booms[0]);
```

```text
Gestänge (Hand): 1 an, 2 an, 3 an, 4 an, 5 an, 6 an
```

Mit `await bus.StartTerminal()` wird MatPerfekt zum Virtual Terminal. `Screens()` liefert, was die Geräte gerade zeigen: `Text` und
`Controls` (Nummer, Art, Text, Wert). `maske["Menge +10"]` oder `maske[5001]` ist ein Bedienelement; `Press()` drückt eine Taste,
`Enter(…)` füllt ein Feld. Beides braucht `allowWrite: true` und fragt je Bedienelement einmal pro Skriptlauf nach. Auch eine Maske ist der
Stand beim Aufruf:

```csharp test
var bus = await Isobus.Join();
await bus.StartTerminal();
while ((await bus.Screens()).Length == 0) await Can.Wait(200);
foreach (var c in (await bus.Screens())[0].Controls) Print(c);
```

```text
Zahl 10010: 200,0
Taste 5000: Haupt ein/aus
Taste 5001: Menge +10
Taste 5002: Menge -10
Taste 5003: Teil- breiten
```

Kanal und Adresse stehen in der Ansicht ISOBUS ([can-isobus.md](can-isobus.md)).

## Aufbau

- C#: `dotnet/MatPerfekt.Compiler/Api/CanBus.cs` (Aufrufe) und `CanLink.cs` (Verbindung), Läufer in `ScriptRunner.cs`
- App: `web/src/can/script-link.ts` führt die Aufträge aus, `web/src/can/asc.ts` schreibt ASC
- Das Skript läuft in einem Worker ohne Threads. Es schickt Aufträge, und Antworten, Botschaften und Takte kommen gebündelt
  zurück. Höchstens ein Bündel ist unterwegs. Warten mehr als 20 000 Botschaften, fallen weitere weg, und das Log sagt es
- Tests: `dotnet/MatPerfekt.Tests/CanScriptTests.cs`, `web/test/can-script.test.ts`, e2e `web/test/e2e-can-script.mjs`; der Aufbau
  der ASC-Zeilen folgt der Beschreibung in python-can (`can/io/asc.py`), eigener Code
