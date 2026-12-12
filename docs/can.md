# CAN und DBC

Wie die Vehicle Network Toolbox (`canDatabase`, `canMessage`, `pack`/`unpack`, `canSignalTimetable`, Blöcke „CAN Pack“,
„CAN Unpack“, „CAN Receive“, „CAN Transmit“): CAN-Datenbanken im DBC-Format lesen, Botschaften kodieren und
dekodieren, Mitschnitte auswerten und mit einem USB-CAN-Adapter (CANable) im Monitor senden und empfangen.

- Code: `dotnet/MatPerfekt.Compiler/Shared/DbcCore.cs` (DBC lesen, Bits packen), `Api/Can.cs` (Skript), `Simulation/CanBlocks.cs` (Blöcke)
- Tests: `DbcTests.cs`, `CanBlockTests.cs`, `web/test/data-files.test.ts` (DBC und Mitschnitt aus dem Projekt), `web/test/can.test.ts`
- Klassisches CAN mit bis zu 8 Byte; CAN FD (bis 64 Byte) im Trace und mit slcan-Adaptern, die FD können (WeAct USB2CANFD).

Die Beispiele hier laufen als Test (`npm run test:docs`).

## DBC-Datei

DBC ist das Textformat von Vector für CAN-Datenbanken. Ausgewertet werden:

| Eintrag | Bedeutung |
|---|---|
| `BO_ 256 Motor: 8 Motor` | Botschaft: Kennung (dezimal; Bit 31 gesetzt = 29-Bit-Kennung), Name, Länge in Byte, Sender |
| `SG_ Drehzahl : 0\|16@1+ (0.25,0) [0\|16383.75] "1/min" Anzeige` | Signal: Startbit\|Länge, `@1` Intel / `@0` Motorola, `+`/`-` ohne/mit Vorzeichen, (Faktor, Offset), [Min\|Max], Einheit, Empfänger |
| `SG_ Seite M : …`, `SG_ Strom m1 : …` | Multiplexer und Signale, die nur bei diesem Multiplexer-Wert gelten |
| `CM_ BO_ …`, `CM_ SG_ …` | Kommentare (auch über mehrere Zeilen) |
| `VAL_ 256 Gang 0 "Leerlauf" 1 "Erster" ;` | Wertetabelle |
| `BA_ "GenMsgCycleTime" BO_ 256 20;` | Zykluszeit in ms |
| `SIG_VALTYPE_ 768 Wert : 1;` | IEEE-Float (1: 32 Bit, 2: 64 Bit) |

Physikalischer Wert = Rohwert · Faktor + Offset. Beim Kodieren wird gerundet und auf den darstellbaren Rohwert begrenzt.
Bei **Intel** zählt das Startbit das niederwertigste Bit, die Bits laufen aufwärts. Bei **Motorola** zählt das Startbit
das höchstwertige Bit; im Byte geht es abwärts, danach ins nächste Byte (Byte 0 kommt zuerst auf den Bus).
Erweitertes Multiplexing (`SG_MUL_VAL_`) wird nur gemeldet (`db.Warnings`).

| Vehicle Network Toolbox | MatPerfekt |
|---|---|
| `db = canDatabase("fahrzeug.dbc")` | `var db = Dbc.Load("fahrzeug");` (Datei im Projekt) oder `Dbc.Parse(text)` |
| `db.Messages`, `messageInfo(db, "Motor")` | `db.Messages`, `db["Motor"]`, `db[0x100u]` |
| `msg = canMessage(db, "Motor"); msg.Signals.Drehzahl = 1000` | `var f = db.Encode("Motor", new { Drehzahl = 1000 });` |
| `pack`/`unpack` | `db.Encode(...)`, `db.Decode(frame)` |
| `canSignalTimetable(log)` | `db.Signals(CanLog.Load("fahrt.log"))` → Zeitreihe je „Botschaft.Signal“ |

## Kodieren und dekodieren

```csharp test
var db = Dbc.Parse("""
    BU_: Motor Anzeige
    BO_ 256 Motor: 8 Motor
     SG_ Drehzahl : 0|16@1+ (0.25,0) [0|16383.75] "1/min" Anzeige
     SG_ Temp : 16|8@1- (1,-40) [-168|87] "°C" Anzeige
     SG_ Gang : 24|4@1+ (1,0) [0|15] "" Anzeige
    BO_ 512 Lenkung: 8 Motor
     SG_ Winkel : 7|16@0- (0.1,0) [-3276.8|3276.7] "°" Anzeige
    BA_ "GenMsgCycleTime" BO_ 256 20;
    VAL_ 256 Gang 0 "Leerlauf" 1 "Erster" 2 "Zweiter" 3 "Dritter" ;
    """);
Print(db);
Print(db["Motor"]);
Print(db["Motor"]["Temp"]);
var f = db.Encode("Motor", new { Drehzahl = 1000, Temp = 25, Gang = 3 });
Print(f);                       // wie candump: Kennung#Daten
Print(db.Describe(f));
var l = db.Encode("Lenkung", new { Winkel = -12.3 });
Print(l);                       // Motorola: höchstwertiges Byte zuerst
Print(db.Decode(l)["Winkel"]);
```

```text
DBC mit 2 Botschaften, 4 Signalen
Motor (0x100, 8 Byte, alle 20 ms): Drehzahl, Temp, Gang
Temp: 16|8@Intel signed ×1 + -40 °C
100#A00F410300000000
Motor: Drehzahl = 1000 1/min, Temp = 25 °C, Gang = 3 (Dritter)
200#FF85000000000000
-12.3
```

## Mitschnitt auswerten

`CanLog.Load` liest Mitschnitte im Format von `candump -l` (`(Zeit) can0 123#DEADBEEF`), auch ohne Zeit und
Schnittstelle; 29-Bit-Kennungen haben 8 Hex-Ziffern. Die Zeit beginnt bei der ersten Botschaft mit 0.

```csharp test
var db = Dbc.Parse("""
    BO_ 256 Motor: 8 Motor
     SG_ Drehzahl : 0|16@1+ (0.25,0) [0|16383.75] "1/min" Anzeige
    """);
var log = new List<CanFrame>();
for (int k = 0; k <= 50; k++)
    log.Add(db.Encode("Motor", new { Drehzahl = 3000 * (1 - Math.Exp(-k * 0.02 / 0.3)) }, 1700000000 + k * 0.02));
var text = string.Join("\n", log.Select(f => $"({f.T:F6}) can0 {f}"));
Print(text.Split('\n')[1]);
var n = db.Signals(CanLog.Parse(text))["Motor.Drehzahl"];
Print($"{n.T.Length} Werte, letzter {n.Y[^1]:F2} 1/min bei t = {n.T[^1]:F2} s");
Plot(n.T, n.Y);
Title("Hochlauf aus dem Mitschnitt");
Xlabel("t in s"); Ylabel("n in 1/min");
```

```text
(1700000000.020000) can0 100#0603000000000000
51 Werte, letzter 2893.00 1/min bei t = 1.00 s
```

## Blöcke „CAN empfangen“ und „CAN senden“

In der Gruppe **Hardware**. Beide tragen die DBC als Text (Parameter **DBC**, eine `.dbc`-Datei im Texteditor öffnen
und den Inhalt einfügen) und den Namen einer **Botschaft** (leer: die erste). Je Signal der Botschaft ein Port, in der
Reihenfolge der `SG_`-Zeilen; die Beschriftung unter dem Block nennt sie.

| Block | wie | Ports | Parameter |
|---|---|---|---|
| CAN empfangen | CAN Receive + CAN Unpack | je Signal ein Ausgang (physikalischer Wert der neuesten Botschaft); bei Multiplexern behalten die Signale der anderen Seiten ihren Wert | Anfangswert bis zur ersten Botschaft; Zähler ausgeben (zusätzlicher Ausgang: Zahl der empfangenen Botschaften) |
| CAN senden | CAN Pack + CAN Transmit | je Signal ein Eingang; gerundet, auf den Rohwert begrenzt; beim Multiplexer zählt die Seite am Multiplexer-Eingang | Periode in s; 0: Zykluszeit aus der DBC (`GenMsgCycleTime`), ohne die jeder Schritt |

Gesendet wird nach dem Rechnen eines Schritts. Empfangen ist eine Quelle ohne Eingang und kommt in der Reihenfolge vor
dem Senden: Was ein Block im Schritt k sendet, sehen die Empfänger ab Schritt k + 1 (wie auf dem Bus).

**Ohne Adapter** kommt beim Empfangen an, was im selben Modell gesendet wird (Rückschleife). So lässt sich ein Netz aus
Steuergeräten ganz in der Simulation prüfen:

```csharp test
// Motor sendet Drehzahl (Rampe) und Temperatur alle 20 ms (Zykluszeit aus der DBC), die Anzeige empfängt sie
var dbc = """
    BO_ 256 Motor: 8 Motor
     SG_ Drehzahl : 0|16@1+ (0.25,0) [0|16383.75] "1/min" Anzeige
     SG_ Temp : 16|8@1- (1,-40) [-168|87] "°C" Anzeige
    BA_ "GenMsgCycleTime" BO_ 256 20;
    """;
var m = new Model(0.1, 0.001);
var tx = m.Add("CanSend", new { DBC = dbc, Botschaft = "Motor" }, "TX");
m.Connect(m.Add("Ramp", new { Steigung = 10000 }, "n").Out(), tx.In(0));
m.Connect(m.Add("Constant", new { Wert = 25 }, "T").Out(), tx.In(1));
var rx = m.Add("CanReceive", new { DBC = dbc, Botschaft = "Motor", Zaehler_ausgeben = 1 }, "RX");
var sc = m.Add("Scope", new { Eingaenge = 3 }, "Scope");
for (int i = 0; i < 3; i++) m.Connect(rx.Out(i), sc.In(i));
var r = Simulate(m);
Print($"Ende: {Num(r["Scope"][0][^1])} 1/min, {Num(r["Scope"][1][^1])} °C, {Num(r["Scope"][2][^1])} Botschaften");
Print($"bei t = 0,03 s: {Num(r["Scope"][0][30])} 1/min (gesendet bei 0,02 s)");
```

```text
Ende: 800 1/min, 25 °C, 5 Botschaften
bei t = 0,03 s: 200 1/min (gesendet bei 0,02 s)
```

**In Echtzeit** (Hardware ▸ Echtzeit) mit verbundenem CAN-Adapter kommen die Botschaften vom Bus herein, und was die
Blöcke senden, geht auf den Bus. Die eigenen Botschaften (Echo des Adapters) gehen nicht noch einmal in den Lauf.

**Kanal:** Beide Blöcke haben einen Parameter **Kanal** (`can0`, `can1`, `virtuell0` …, leer: der erste Kanal). Ein
Empfangen-Block hört nur Botschaften seines Kanals, ein Senden-Block sendet auf seinem Kanal; auch die Rückschleife ohne
Adapter ist je Kanal getrennt. Hängt an einem Kanal kein Adapter, bleibt, was dorthin gesendet wird, in der Simulation.
So kann ein Modell z. B. an einem Bus mithören und auf einem zweiten (oder einem virtuellen) Botschaften erzeugen.

Auf dem Gerät (ESP32-S3, STM32G431) laufen die CAN-Blöcke nicht: Das Modell rechnet im Browser. Beispiel: `can-netz`.

## CAN-Adapter: CANable, WeAct USB2CANFD

Im Tab **Gerät**, Gruppe **CAN** (Chrome oder Edge):

| Firmware | Befehl | Weg | Hinweis |
|---|---|---|---|
| candleLight (gs_usb) | CANable (candleLight) | WebUSB, 1d50:606f (auch 1209:2323) | CANable 1.0 (STM32F042, 48 MHz) und 2.0 (STM32G431); erkannt am CAN-Takt. Echo der gesendeten Botschaften vom Adapter |
| slcan (Lawicel) | CANable (slcan) | Web Serial | Bitraten 10 k … 1 Mbit/s (S0 … S8); das Echo bildet der Treiber nach |
| slcan mit CAN FD | CANable (slcan) | Web Serial, 0483:5740 | WeAct USB2CANFD V1 (STM32G0B1) mit Werks-Firmware: Datenbitrate 1 … 5 Mbit/s (Y1 … Y5), FD-Botschaften bis 64 Byte |

Bitrate und „nur mithören“ (keine Bestätigung auf dem Bus, sicher an einem fremden Bus) stehen über dem Trace; eine
Änderung startet den Adapter neu. Die Bitzeit für candleLight rechnet MatPerfekt aus dem CAN-Takt des Adapters
(Abtastpunkt möglichst nah an 87,5 %).

**CAN FD:** Neben der Bitrate „klassisch“ oder eine Datenbitrate (FD 1 … 5 Mbit/s) wählen; das geht nur mit slcan-Adaptern,
die FD können (WeAct USB2CANFD, CANable 2.0 mit FD-Firmware). Botschaften mit mehr als 8 Byte gehen als FD hinaus, mit
Umschaltung auf die Datenbitrate (BRS), wenn eine eingestellt ist. Erlaubte Längen: 0 … 8, 12, 16, 20, 24, 32, 48, 64 Byte.
Eingabe wie candump: `123##1` + Daten (Ziffer nach `##`: 1 = mit BRS, 0 = ohne). Im Trace stehen FD-Botschaften mit
„(FD)“ bzw. „(FD, BRS)“; der Mitschnitt schreibt sie als `123##1…`, was `CanLog.Load` liest.

**WeAct USB2CANFD:** meldet sich als „USB2CANV1 ComPort“ (Werks-Firmware, slcan). „Nur mithören“ schaltet er mit `M1`
statt `L`; der Treiber nimmt das von selbst. Ohne Bus (oder ohne zweites Gerät, das bestätigt) meldet er jede gesendete
Botschaft als Fehler; das erscheint als „Senden gescheitert“ im Protokoll.

- Code: `web/src/hw/can.ts` (gemeinsame Schnittstelle), `can-hub.ts` (Kanäle), `slcan.ts` (auch CAN FD), `gs-usb.ts` (nur klassisch), `ui/can-trace.ts`, `hw/dbc-view.ts`
- Tests: `web/test/can.test.ts` (nachgebildete Adapter, Echtzeitlauf, Trace), `CanBlockTests.cs` (Blöcke im Kern)

## CAN-Hub: Kanäle

Alle Adapter hängen an einem **CAN-Hub** (`web/src/hw/can-hub.ts`) mit benannten Kanälen. Jede Botschaft trägt den Namen
ihres Kanals und landet im Ringpuffer der Messung (Standard 100 000 Botschaften, die ältesten fallen heraus); Trace,
Echtzeitlauf und später Diagnose und Skripte hören über den Hub mit, wahlweise mit Filter (Kanal, Kennung und Maske,
11/29 Bit, mit oder ohne Echo). Gesendet wird über den Hub; ein Kanal mit **nur mithören** oder **Senden gesperrt** lehnt
jedes Senden ab.

**Virtueller Kanal:** Rückschleife ohne Hardware. Mehrere virtuelle Kanäle können an einem virtuellen Bus hängen: Was
einer sendet, hören die anderen, der Absender bekommt sein Echo. Daran hängen auch virtuelle Steuergeräte für
Tests und Lehre ([docs/can-diagnose.md](can-diagnose.md)).

Der Adapter aus dem Tab **Gerät** ist der erste Kanal (`can0`).

- Tests: `web/test/can-hub.test.ts` (Ringpuffer, Filter, virtueller Bus, Sendesperren), Kanäle im Echtzeitlauf in
  `web/test/can.test.ts`, im Kern `CanBlockTests.KanaeleSindGetrennt`

## CAN-Messung: Trace und Mitschnitt

Die **CAN-Messung** ist ein Dateityp wie ein Modell (`*.mpcan.json` im Projekt): anlegen mit **Start ▸ Neu ▸
CAN-Messung**, öffnen per Doppelklick im Projekt-Explorer. Die Datei hält die ganze Messkonfiguration und wird wie
Modelle gespeichert (Strg+S, Rückgängig):

```json
{
  "format": "matperfekt-can/1",
  "kanaele": [
    { "name": "virtuell0", "adapter": "virtuell", "bitrate": 500000, "datenbitrate": 0,
      "nurMithoeren": false, "sendenGesperrt": false, "dbc": ["motor.dbc"] },
    { "name": "can0", "adapter": "gs_usb", "bitrate": 500000, "datenbitrate": 0,
      "nurMithoeren": true, "sendenGesperrt": false, "dbc": [] }
  ],
  "filter": { "text": "", "kanal": "", "richtung": "alle" },
  "trace": { "modus": "kennung", "zeit": "relativ", "geaenderteBytes": true, "protokoll": "ohne" },
  "puffer": 100000
}
```

- **Ribbon**: Der Reiter **CAN** hat die Gruppen Messung, Neuer Kanal und **Modus** (Trace, Senden,
  Signale, CANopen, OBD-2, ISOBUS). Je nach Modus hängt ganz rechts ein farbiger **Kontextreiter** an, wie „Tabellenentwurf“ in Word: **Trace**
  (blau: Darstellung, Zeit, geänderte Bytes, Mitschnitt), **CANopen** (grün: Knoten, NMT, SYNC, DCF),
  **OBD-2** (orange: Suche, Fehlerspeicher, Live-Daten, Fahrzeugscan; [docs/can-obd.md](can-obd.md)) oder **ISOBUS**
  (violett: Teilnehmer, Fehler, Task Controller, Virtual Terminal; [docs/can-isobus.md](can-isobus.md)).
- **Kanäle** (Reiter CAN ▸ Neuer Kanal): slcan (Web Serial), candleLight (gs_usb, WebUSB) oder virtuell. Echte Adapter
  verbindet „Verbinden“ in der Kanalliste (Auswahl des Browsers). Je Kanal Bitrate, CAN FD, „nur mithören“, „Senden
  gesperrt“ und eine DBC aus dem Projekt. Virtuelle Kanäle mit gleichem `bus` (Standard: alle) hören einander. Der
  Adapter aus dem Tab Gerät ist `can0`: Steht `can0` in der Messung, nutzt sie ihn.
- **Start/Stopp** startet die Kanäle mit ihren Einstellungen; **Anzeige anhalten** friert den Trace ein, die Messung
  läuft weiter. **Leeren** leert Trace und Puffer.
- **Trace je Kennung**: eine Zeile je Kanal und Kennung mit Zeit, Richtung (↑ gesendet, ↓ empfangen), Name aus der DBC,
  Anzahl, mittlerem Abstand, Länge, Daten (geänderte Bytes hervorgehoben) und Bedeutung im Klartext (wie `db.Describe`).
- **Trace fortlaufend**: jede Botschaft eine Zeile, direkt über dem Ringpuffer der Messung (Größe `puffer`); auch
  viele tausend Botschaften je Sekunde bleiben flüssig, weil nur die sichtbaren Zeilen gezeichnet werden.
- **Zeit**: absolut (Zeitstempel des Kanals), relativ zur ersten Botschaft der Messung oder Abstand zur vorigen
  Botschaft gleicher Kennung.
- **Filter**: `123` (Kennung, hex), `100-1FF` (Bereich), `18DAF100/1FFFFF00` (Kennung/Maske), `Motor` (Name aus der
  DBC, Teil genügt), mehrere mit Komma, `!` davor schließt aus, `=` davor erzwingt einen Namen (`=Dead`). Dazu Kanal und
  Richtung.
- **Senden**: Kanal wählen, Botschaft wie bei candump eingeben (`123#DEADBEEF`, 29 Bit mit 8 Ziffern, `123#R` für eine
  Anfrage, CAN FD `123##1…`), Enter.
- **Mitschnitt speichern** legt die Botschaften der Messung (mit Filter) als `can-….log` (candump-Format, Kanalname je
  Zeile) ins Projekt; im Skript liest sie `CanLog.Load` (Abschnitt oben). **Als ASC speichern** schreibt dasselbe im Format
  Vector ASC, auch das liest `CanLog.Load`.
- **C#-Skripte** an der laufenden Messung, auch mit Autostart: [docs/can-skripte.md](can-skripte.md).
- **Sendeliste und Signale** (Verläufe, Buslast): [docs/can-signale.md](can-signale.md).
- **Protokoll**: ISO-TP oder J1939 deuten und lange Botschaften zusammensetzen, dazu virtuelle Steuergeräte:
  [docs/can-diagnose.md](can-diagnose.md).
- **CANopen**: Mit einem Abschnitt `canopen` in der Messung zeigt der Trace die Spalte CANopen, und **CAN ▸ Modus ▸
  CANopen** schaltet auf die Netzansicht (Knoten, NMT, SDO, PDOs, EMCY): [docs/canopen.md](canopen.md).

Im Tab **Gerät** bleibt nur das Verbinden des Adapters mit Bitrate, FD und „nur mithören“.

- Code: `web/src/can/measurement.ts` (Datei), `can/trace.ts` (Trace, Filter), `can/session.ts` (laufende Messung),
  `workspaces/can-app.ts` (Ansicht)
- Tests: `web/test/can-trace.test.ts`, e2e `web/test/e2e-can.mjs` (Messung anlegen, virtuelle Kanäle, Senden, Trace,
  Filter, Mitschnitt)
