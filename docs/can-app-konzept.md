# Konzept: CAN-Analyse, OBD-2 und ISOBUS in MatPerfekt

Stand 11.12.2026, Umsetzung läuft (B1 CAN-Hub, B2 App CAN-Analyse, B3/B3b CANopen, B4 Diagnoseschicht, B5 OBD-2 fertig). Vorbild ist [CANgaroo](https://github.com/Schildkroet/CANgaroo), ein
quelloffener CAN-Analysator (Qt, Desktop). Ziel: dieselben Funktionen als App in MatPerfekt, im Browser, mit den
Adaptern, die MatPerfekt schon über WebUSB und Web Serial anspricht, und mit C# statt Python als Skriptsprache.
Dazu vollständige Diagnose und Einstellmöglichkeit für **OBD-2** (Fahrzeug) und **ISOBUS** (Landtechnik), beide mit
dem MatPerfekt-Kern gekoppelt (Signale, Skript, Blöcke, Echtzeitlauf).

## 1. Kurzfassung

- **Neue App „CAN-Analyse“** im Reiter Apps (neue Gruppe „Bussysteme“). Sie öffnet ein neues Dokument der Art
  **CAN-Messung** (`*.mpcan.json` im Projekt), das die ganze Messkonfiguration hält: Kanäle, Datenbanken, Filter,
  Sendeliste, Graphen, Aufzeichnung, Skripte. Das entspricht dem „Measurement Setup“ und den Fenstern von CANgaroo.
- **Vieles gibt es schon** (Abschnitt 2): DBC lesen/schreiben in C# und TypeScript, CAN-Blöcke, Treiber für
  candleLight (gs_usb) und slcan inkl. CAN FD (WeAct USB2CANFD), ein einfacher Trace im Tab „Gerät“, Mitschnitt im
  candump-Format, `CanLog` und `Dbc` im Skript. Die App baut darauf auf und ersetzt den Trace im Tab „Gerät“.
- **Die wichtigste Umbaustelle** ist die Busschicht `web/src/hw/can.ts`: Heute gibt es genau einen Adapter für die
  ganze App. CANgaroo braucht mehrere Kanäle (Gateway, Replay auf einen Kanal, mehrkanalige gs_usb-Adapter). Daraus
  wird ein **CAN-Hub** mit benannten Kanälen (`can0`, `can1`, `virtuell0` …), Ringpuffer und Abonnenten.
- **C#-Skripte statt Python** laufen ereignisgesteuert (`bus.OnReceive(...)`, `bus.Every(ms, ...)`), weil Skripte in
  einem Web Worker laufen und dort ohne `SharedArrayBuffer` nicht blockierend auf Botschaften warten können. Das passt
  zum vorhandenen Muster `Live(dt => ...)`. Blockierendes `Receive(timeout)` wie in CANgaroo ginge nur mit
  Cross-Origin-Isolation (Entscheidung 1 in Abschnitt 13: erst ereignisgesteuert).
- **OBD-2 und ISOBUS** (Wunsch von Klaus, 11.12.2026: für die Hochschule fast noch wichtiger) bekommen je eine eigene
  App, **OBD-Diagnose** und **ISOBUS-Diagnose**, auf demselben CAN-Hub. Darunter liegt eine gemeinsame
  **Diagnoseschicht**: Transportprotokolle (ISO-TP, J1939/ISO 11783-TP und -ETP), Adressvergabe, UDS-Dienste, und die
  Inhalte (PIDs, Fehlercodes, DDIs) als Datentabellen, die App, Skript und Blöcke gleich nutzen (Abschnitte 6 bis 8).
  Gekoppelt mit dem Kern heißt: Jeder Messwert ist ein Signal für Graph, Daten-Inspektor, Workspace und Modell; jede
  Diagnose- und Einstellfunktion gibt es auch als C#-Funktion und, wo sinnvoll, als Block.
- **Lizenz:** CANgaroo steht unter GPL-2.0, MatPerfekt unter EUPL-1.2. Es wird **kein Code übernommen**, nur
  Funktionen nachgebaut; Dateiformate nach den öffentlichen Beschreibungen (Abschnitt 11).

## 2. Was es in MatPerfekt schon gibt

| Baustein | Ort | Stand |
|---|---|---|
| DBC lesen, kodieren, dekodieren (Intel/Motorola, Multiplexer, Wertetabellen, Float, Zykluszeit) | `dotnet/MatPerfekt.Compiler/Shared/DbcCore.cs` | fertig, `DbcTests.cs` |
| DBC nur lesen fürs Trace, ohne C#-Laufzeit | `web/src/hw/dbc-view.ts` | fertig, gleiche Testvektoren wie C# (`test/can.test.ts`) |
| Skript: `Dbc.Load/Parse`, `db.Encode/Decode/Describe/Signals`, `CanLog.Load/Parse`, `CanFrame` | `Api/Can.cs`, Doku `docs/can.md` | fertig |
| Blöcke „CAN empfangen“, „CAN senden“ (Pack/Unpack + Receive/Transmit), Rückschleife ohne Adapter | `Simulation/CanBlocks.cs`, `CanBlockTests.cs` | fertig |
| Echtzeitlauf mit CAN: Botschaften vom Bus in den Lauf, gesendete auf den Bus | `web/src/engine/realtime.ts` | fertig |
| Treiber candleLight/gs_usb (WebUSB, klassisch), slcan (Web Serial, auch CAN FD, „nur mithören“ mit `L` oder `M1`) | `web/src/hw/gs-usb.ts`, `slcan.ts`, Schnittstelle `can.ts` | fertig; FD am echten Bus noch nicht geprüft |
| Trace je Kennung (Anzahl, Abstand, letzte Daten, Klartext mit DBC), Senden per candump-Eingabe, Mitschnitt `.log` | `web/src/ui/can-trace.ts`, Tab „Gerät“ in `workspaces/monitor-app.ts` | fertig, einfach |
| Takt ohne Drosselung im Hintergrund-Tab | `web/src/engine/clock-worker.ts` | fertig (für Echtzeit) |
| Diagramme, Anzeigen (Zahl, Balken, Lampe), Scope-Fenster abdockbar in ein Browserfenster | `ui/scope.ts`, `ui/displays.ts`, `ui/scope-window.ts` | fertig |
| Daten-Inspektor (Läufe überlagern, vergleichen, CSV) | `workspaces/data-inspector.ts`, `engine/runs.ts` | fertig |
| App-Liste im Reiter „Apps“, eigenes Ribbon je Ansicht, Dokumente mit Tabs | `workspaces/apps.ts`, `studio-app.ts`, `project/documents.ts` | fertig |
| Firmware-Prüfung an einer Stelle, keine Rückfälle für alte Firmware | `web/src/hw/firmware-check.ts` | gilt auch hier |

## 3. Funktionen von CANgaroo und wo sie in MatPerfekt hinkommen

Stufe: **B** = Basis (erste Ausbaustufe), **E** = Erweiterung, **S** = später/nur auf Wunsch, **–** = nicht vorgesehen.

| CANgaroo | MatPerfekt | Stufe |
|---|---|---|
| Measurement Setup (Netze, Schnittstellen, Datenbanken je Netz) | Dokument **CAN-Messung** `*.mpcan.json`, Bereich „Kanäle“ | B |
| Treiber SocketCAN, PCAN, Kvaser, Vector, TinyCAN, zscanfd | – (im Browser nicht erreichbar: brauchen Kernel- oder Hersteller-DLLs; PCAN entfällt ganz, Klaus 12.12.2026) | – |
| Treiber candleLight/gs_usb (auch mehrkanalig, CAN FD), CANnectivity | `gs-usb.ts`: mehrere Kanäle und FD ergänzen (Abschnitt 4.2) | B/E |
| Treiber SLCAN (CANable, Elmue CANable 2.5, WeAct USB2CAN(FD)) | `slcan.ts`, vorhanden | B |
| CANblaster (UDP) | – (Browser hat kein UDP); ginge nur über WebSocket-Brücke | S |
| Trace-Fenster: „Aggregated“ und „Rolling Log“, Zeit absolut/relativ/Delta, Signale aufklappbar, Farben, Suche | **Trace**-Ansicht der App, Ausbau von `can-trace.ts` | B |
| Live-Filter | Filterleiste im Trace + Filter je Kanal | B |
| DBC laden (mehrere) | mehrere `.dbc` je Kanal aus dem Projekt; `dbc-view.ts` und `DbcCore.cs` | B |
| LDF / LIN, LIN-Steuerung, lin_usb, uLC | – (kein LIN-Adapter in MatPerfekt; erst mit Hardware) | S |
| Raw-TX-Fenster | Senden-Zeile im Trace (vorhanden), mit Kanalwahl | B |
| TX-Generator (zyklisch, Signale aus DBC bearbeiten, Daten zufällig) | **Sendeliste** der App | B |
| Graph: Zeitverlauf, XY, Text, Rundinstrument, Zoom, Tooltip, Buslast als virtuelles Signal | **Signale**-Ansicht: `scope.ts` für Zeit/XY, `displays.ts` für Zahl/Balken/Lampe, neues Rundinstrument | B/E |
| Aufzeichnung, Export ASC, MDF4, candump, PCAP, PCAPng | **Aufzeichnung**: candump (vorhanden), ASC, PCAPng zuerst; MDF4 später | B/E/S |
| Bedingte Aufzeichnung (Signal-Bedingungen, UND/ODER, CSV) | Aufzeichnung mit **Auslöser** (Bedingungen wie beim Scope-Trigger) | E |
| Trace Replay (ASC, candump, PCAP, PCAPng; Tempo, RX/TX-Filter, Kanalzuordnung, Autoplay) | **Wiedergabe** auf einen echten oder virtuellen Kanal | E |
| CAN-Gateway (zwei Schnittstellen, Regeln je Botschaft) | **Gateway**-Regeln im Hub; komplexe Fälle als C#-Skript | E |
| CAN-Status (Buslast, Raten, Fehlerzähler, Bus-off-Erholung) | **Status**-Leiste je Kanal, Buslast als Signal | B (Buslast), E (Fehler) |
| Protokoll-Decoder J1939 (inkl. TP BAM/RTS), UDS | Decoder im Trace und im Skript (Abschnitt 4.7) | E |
| AUTOSAR E2E (CRC Profil 2/4) | Prüfung im Trace und `E2e`-Funktionen im Skript | S |
| Python-Skripting (Editor, Autostart mit der Messung, Beispiele) | **C#-Skripte** mit `Can`-API (Abschnitt 5), Autostart in der CAN-Messung | B |
| GPIO-Steuerung (aio_usb, GrIP) | – in dieser App; für MatPerfekt-Boards gibt es Monitor & Tune | – |
| Netzwerk-Rechte je Netz | je Kanal „nur mithören“ und „Senden gesperrt“ | B |
| Dockbare Oberfläche für mehrere Monitore | Ansichten als Bereiche; Graph und Trace abdockbar wie das Scope-Fenster | E |
| Sprachen | Deutsch wie der Rest von MatPerfekt | – |

## 4. Aufbau

### 4.1 App, Dokument, Ribbon

- **Drei Einträge in `APPS`** (`workspaces/apps.ts`), Gruppe „Bussysteme“: `can` (CAN-Analyse), `obd` (OBD-Diagnose), `isobus` (ISOBUS-Diagnose). Alle drei öffnen eine CAN-Messung, OBD und ISOBUS mit ihrer Ansicht vorne (Abschnitte 7 und 8). Start:
  offene CAN-Messung zeigen oder eine neue anlegen (Dialog mit Liste der `*.mpcan.json` im Projekt, wie beim Signal
  Editor).
- **Neue Dokumentart `can`** in `project/documents.ts` und `project/files.ts` (`EXT.can = '.mpcan.json'`). Anders als
  `DeviceDoc` hat sie eine Datei: Die Messkonfiguration ist Teil des Projekts, mit Speichern, Rückgängig und Autosave
  wie beim Modell. Inhalt (JSON):
  `{ kanaele: [...], datenbanken: {...}, filter: [...], sendeliste: [...], graphen: [...], aufzeichnung: {...},
  gateway: [...], skripte: [...] }`.
- **Eigenes Ribbon** über `setAppRibbon`, wenn eine CAN-Messung vorne ist. Reiter „CAN“ mit den Gruppen:
  - *Messung*: Start, Stopp, Pause der Anzeige (Messung läuft weiter)
  - *Kanäle*: Adapter verbinden (candleLight, slcan, virtuell), Bitrate, FD, nur mithören
  - *Datenbanken*: DBC zuordnen, DBC im Texteditor öffnen
  - *Ansicht*: Trace, Sendeliste, Signale, Status
  - *Aufzeichnung*: Start/Stopp, Format, Auslöser, Wiedergabe
  - *Skripte*: Skript zur Messung hinzufügen, Autostart
- **Oberfläche** in einem Lit-Element `can-app` (wie `model-app`): Mitte Trace, rechts Sendeliste, unten Signale und
  Status. Graphen lassen sich wie das Scope-Fenster in ein eigenes Browserfenster abdocken (mehrere Monitore).
- **Tab „Gerät“**: Die Gruppe CAN dort bleibt nur als Verbindungsbefehl; der einfache Trace zieht in die App um, damit
  es nicht zwei Traces gibt.

### 4.2 Busschicht: vom einen Adapter zum CAN-Hub

Heute (`hw/can.ts`): `canAdapter()` liefert *den* Adapter, `onCanFrame` meldet alle Botschaften. Neu:

```ts
interface CanChannel { name: string /* can0 */; adapter: CanAdapter; index: number /* Kanal am Adapter */;
  bitrate: number; dataBitrate: number; listenOnly: boolean; txLocked: boolean }
interface CanFrame { …bisher…; ch: string /* Kanalname */; err?: boolean }
```

- **Hub** (`hw/can-hub.ts`): Liste der Kanäle, Ringpuffer für die Messung (Struct-of-Arrays: `Float64Array` Zeit,
  `Uint32Array` Kennung/Flags, `Uint8Array` Daten, Größe einstellbar, z. B. 1 Mio. Botschaften), Abonnenten mit
  optionalem Filter. Trace, Graphen, Aufzeichnung, Gateway, Skripte und der Echtzeitlauf hängen alle am Hub.
- `canAdapter()` und `onCanFrame()` bleiben als dünne Hülle für den ersten Kanal, damit Echtzeitlauf und Blöcke
  unverändert weiterlaufen; die Blöcke bekommen einen Parameter **Kanal** (leer = erster Kanal).
- **Virtueller Kanal** (`kind: 'virtual'` gibt es schon in der Schnittstelle): Rückschleife ohne Hardware, Ziel für die
  Wiedergabe, für Tests und für Restbus-Simulation mit Skripten.
- **Mehrkanalige gs_usb-Adapter**: Das gs_usb-Protokoll hat ein Kanalfeld je Botschaft (in `gs-usb.ts` schon gelesen).
  Je Adapterkanal entsteht ein Hub-Kanal. Welche Adapter mehrere Kanäle haben, wird erst mit echtem Gerät eingetragen.
- **CAN FD über gs_usb**: In `gs-usb.ts` heute abgelehnt. Nachrüsten, sobald ein Adapter mit FD-fähiger
  gs_usb-Firmware da ist (z. B. die G431-Platine mit SIT1044, siehe Abschnitt 12); vorher nur gegen nachgebildeten
  Adapter testen.
- **Zeitstempel**: bisher Empfangszeit im Browser. Hardware-Zeitstempel nur dort nutzen, wo die mitgelieferte
  Firmware sie liefert; das prüft die Firmware-Prüfung, es gibt keinen Zweig für Firmware ohne.
- **Fehlerbotschaften und Busstatus**: gs_usb kennzeichnet Fehlerbotschaften im Kennungsfeld (Bit 29, schon im
  Kommentar von `gs-usb.ts`), slcan meldet Fehler über Statusbefehle. Angezeigt wird, was der Adapter meldet;
  Fehlerzähler und Bus-off-Erholung kommen erst in Stufe E und nur, wo der Adapter das nachweislich kann.

### 4.3 Trace

Ausbau von `ui/can-trace.ts` (Logik) und neue Ansicht `ui/can-trace-view.ts` (Zeichnen):

- Zwei Modi wie CANgaroo: **je Kennung** (vorhanden) und **fortlaufend** (jede Botschaft eine Zeile, virtuelle Liste
  über dem Ringpuffer, damit auch 10 000 Botschaften/s flüssig bleiben).
- Zeit **absolut, relativ zum Start, Abstand zur vorigen gleicher Kennung**; Spalten Kanal, Richtung (↑/↓), Kennung,
  Name aus der DBC, Länge, Daten, FD/BRS.
- Zeile aufklappen: Signale mit Wert, Einheit, Wertetabelle (heute nur als Text in „Bedeutung“).
- **Filter**: Kennung oder Bereich, Maske, Name, Kanal, Richtung; als Leiste über dem Trace und gespeichert in der
  CAN-Messung. „Nur geänderte Bytes hervorheben“ wie in gängigen Analysatoren.
- Senden-Zeile wie heute (`123#DEADBEEF`), dazu Kanalwahl.

### 4.4 Sendeliste (TX-Generator)

- Tabelle: Kanal, Kennung oder DBC-Botschaft, Daten oder Signalwerte, Zyklus in ms (0 = nur von Hand), aktiv.
  Signale werden mit `dbc-view.ts` in Bytes gewandelt; dafür bekommt `dbc-view.ts` ein `encode` (heute nur lesen),
  geprüft mit denselben Vektoren wie `DbcCore.Encode`.
- Zufallsdaten, Zähler-Byte und „senden bei Tastendruck“ als Optionen je Zeile.
- **Takt**: über `clock-worker.ts`, damit zyklisches Senden im Hintergrund-Tab nicht auf 1 s gedrosselt wird. Die
  Genauigkeit ist die des Browsers (einige ms Jitter); das steht in der Doku. Für harte Zykluszeiten bleibt das Modell
  auf dem Gerät.

### 4.5 Signale, Graphen, Anzeigen

- Signalwahl aus allen DBCs der Messung (Suchfeld wie CANgaroo „Search signals or messages“).
- **Zeitverlauf und XY** mit `ui/scope.ts` (Messcursor, Zeichenwerkzeuge, Stil, Export als PNG/SVG kommen damit
  gleich mit). **Zahl, Balken, Lampe** aus `ui/displays.ts`; **Rundinstrument** neu (auch als Anzeigeblock im Modell
  nützlich).
- **Buslast** je Kanal als virtuelles Signal (gleitendes Fenster 1 s, Bitzahl je Botschaft mit Stopfbits geschätzt).
- **Daten-Inspektor**: Stopp legt die Signale der Messung als Lauf in `engine/runs.ts` ab. Damit lassen sich zwei
  Messfahrten überlagern und vergleichen, ohne neuen Code im Inspektor.
- **Workspace**: „In den Workspace“ übergibt die Signale als `TimeSeries` (wie `db.Signals(...)` im Skript).

### 4.6 Aufzeichnung, Formate, Wiedergabe

- Formate in einem gemeinsamen Modul (C#, `Shared/CanLogFormats.cs`, damit Skript und App dieselben Leser haben;
  im Browser für die App über den Worker):

  | Format | Lesen | Schreiben | Stufe |
  |---|---|---|---|
  | candump `-l` | vorhanden | vorhanden | B |
  | Vector ASC | neu | neu | B |
  | PCAPng (Wireshark, LINKTYPE_CAN_SOCKETCAN) | neu | neu | E |
  | PCAP | neu | neu | E |
  | CSV (Signale) | – | neu | B |
  | MDF4 | – | später | S |

- Große Aufzeichnungen gehen beim Lauf **stückweise in die Projektdatei** (File System Access API bzw. OPFS hat
  beschreibbare Streams), nicht erst am Ende aus dem Speicher.
- **Auslöser** (bedingte Aufzeichnung): Bedingungen auf Signale (`>`, `<`, `==`, Flanke), UND/ODER, Vor- und Nachlauf
  in s. Dieselbe Idee wie beim Scope-Trigger (`engine/trigger.ts`), angepasst auf Signale aus der DBC.
- **Wiedergabe**: Datei wählen, Tempo (0,1 … 10×, „so schnell wie möglich“), Richtung RX/TX filtern, Kanal der Datei
  einem Kanal der Messung zuordnen, Start mit der Messung. Takt wieder über `clock-worker.ts`.

### 4.7 Gateway und Protokoll-Decoder

- **Gateway**: Regeln `von Kanal → nach Kanal`, je Regel Kennung/Maske, optional umbenennen der Kennung, blockieren.
  Läuft im Hub (Hauptthread), damit die Latenz klein bleibt. Alles, was rechnen muss (Signale umrechnen, Zähler neu
  setzen), ist ein C#-Skript mit `OnReceive` (Abschnitt 5).
- **J1939**: Kennung in Priorität, PGN, Quelladresse, Ziel; Transportprotokoll (BAM, RTS/CTS) zu langen Botschaften
  zusammensetzen. **UDS/ISO-TP**: Einzel-, Erst- und Folgeframes zusammensetzen, Dienst und Antwortcode benennen.
  Im Trace als zusätzliche Spalte bzw. eigene Zeilen für zusammengesetzte Botschaften.
- **Wo der Decoder lebt**: wie bei DBC heute zweimal, in TypeScript fürs sofortige Anzeigen im Trace und in C# fürs
  Skript, mit gemeinsamen Testvektoren (JSON in `web/test/`, gelesen von Vitest und `dotnet test`). Das ist dasselbe
  Muster wie `dbc-view.ts`/`DbcCore.cs` und hält das Trace frei von der C#-Laufzeit.

## 5. Skripte in C# statt Python

### 5.1 Ausführungsmodell

Skripte laufen in einem Web Worker mit eigener .NET-Laufzeit; Aufrufe zum Hauptthread gehen synchron über
`Host.Call`. Botschaften kommen aber im Hauptthread an. Ein Skript, das in einer Schleife auf `Receive` wartet, würde den
Worker blockieren, und die Botschaften kämen nie an (ohne `SharedArrayBuffer`, der Cross-Origin-Isolation braucht,
gibt es keinen Weg, im Worker blockierend zu lesen).

Deshalb **ereignisgesteuert**, wie `Live(dt => ...)` heute: Das Skript meldet Rückrufe an und endet. Solange die Messung
läuft, schickt der Hauptthread die Botschaften gebündelt (etwa alle 10 ms) in den Worker, der die Rückrufe ruft;
`Every`-Rückrufe laufen auf demselben Takt. Gesendetes geht gebündelt zurück an den Hub. Stopp der Messung oder des
Skripts meldet alles ab (wie CANgaroo: „All tasks are automatically stopped when the script stops“).

**Umgesetzt mit B8** ([can-skripte.md](can-skripte.md)). Abweichungen vom Vorschlag: Alles, was auf eine Antwort wartet, steht mit
`await` (`await Can.Wait(100)`, `await knoten.Sdo.Read(…)`), damit braucht es dafür keine Rückrufe. Gebündelt wird nicht im festen
Takt, sondern sobald das Skript das letzte Bündel verarbeitet hat. CANopen schreibt im Skript nur mit
`allowWrite: true` und Rückfrage, bei SDO einmal je Objekt und Skriptlauf (Klaus, 12.12.2026). UDS hat keine freien Anfragen, der eigene ISOBUS-NAME ist fest.

### 5.2 API (Vorschlag)

| CANgaroo (Python) | MatPerfekt (C#) |
|---|---|
| `cangaroo.interfaces()` | `Can.Channels` (Name, Bitrate, FD, nur mithören) |
| `cangaroo.Message()`, `msg.id`, `set_data` | `new CanFrame(0x700, 1)` (gibt es), dazu `Channel`, `Fd`, `Brs` |
| `cangaroo.send(msg, interface_id)` | `Can.Send(frame)` bzw. `Can.Bus("can1").Send(frame)` |
| `send_periodic(msg, interval_ms)`, `stop_periodic(h)` | `var h = bus.Every(100, () => bus.Send(...)); h.Stop();` |
| `receive(timeout)` in einer Schleife | `bus.OnReceive(f => ...)`, `bus.OnReceive(0x10, f => ...)`, `bus.OnReceive("EngineData", s => ...)` (dekodiert) |
| `set_filter(id, mask)`, `clear_filter()` | Filter als Argument von `OnReceive(id, mask, ...)` |
| `encode`, `decode`, `find_message`, `lookup`, `databases` | `Dbc` (gibt es): `db.Encode`, `db.Decode`, `db["Motor"]`; `Can.Databases` liefert die DBCs der Messung |
| `signal_value(name)` | `Can.Signal("Motor.Drehzahl")` (letzter Wert) |
| `start_measurement`, `stop_measurement`, `measurement_running` | `Can.Start()`, `Can.Stop()`, `Can.Running` |
| `get_trace`, `save_trace`, `clear_trace`, `trace_size` | `Can.Trace` (als `CanFrame[]`), `Can.SaveTrace("fahrt.asc")`, `Can.ClearTrace()` |
| `log_info/warning/error` | `Print`, `Warning`, `Error` wie in allen Skripten |
| `recover_bus_off`, `interface_state` | `bus.State`, `bus.Recover()` (Stufe E, nur wo der Adapter es kann) |
| Skript startet mit der Messung | Eintrag „Autostart“ in der CAN-Messung |

Offline bleibt alles wie in `docs/can.md`: `CanLog.Load` + `db.Signals(...)` + `Plot`. Neu dazu: `CanLog.Load` liest
auch ASC und PCAPng.

### 5.3 Beispiele (Gegenstücke zu CANgaroo `examples/`)

```csharp
// Antwort auf 0x10 (wie respond_0x10.py): Byte 0 übernehmen, Byte 1 zählt
var bus = Can.Bus("can0");
byte zaehler = 0;
bus.OnReceive(0x10, f => bus.Send(new CanFrame(0x321, f.Data[0], zaehler++, 0, 0, 0, 0, 0, 0)));
```

```csharp
// Zyklisch senden mit DBC (wie periodic_send.py), Antworten dekodiert ausgeben
var db = Dbc.Load("demo");
var bus = Can.Bus("can0");
bus.Every(100, () => bus.Send(new CanFrame(0x700, 1)));
bus.Every(20, () => bus.Send(db.Encode("EngineData", new { EngineSpeed = 2000, EngineTemp = 85, OilPressure = 3.8 })));
bus.OnReceive(f => { if (db.Knows(f)) Print(db.Describe(f)); });
```

```csharp
// Gateway mit Umrechnung: Drehzahl von can0 als Prozent auf can1
var db = Dbc.Load("fahrzeug");
var ein = Can.Bus("can0"); var aus = Can.Bus("can1");
ein.OnReceive("Motor", s => aus.Send(db.Encode("Anzeige", new { Last = s["Drehzahl"] / 60 })));
```

Die Beispiele laufen als Test gegen einen virtuellen Kanal (`npm run test:docs`), wie die übrigen Beispiele in `docs/`.

### 5.4 Abgrenzung zu den Blöcken

- **Skript**: Bus beobachten, Restbus simulieren, Tests automatisieren, Gateway mit Logik, Auswertung.
- **Modell**: Regelkreise mit CAN (vorhandene Blöcke „CAN empfangen“/„CAN senden“, Echtzeitlauf). Neu nur ein
  Parameter **Kanal** und ein Block **CAN roh** (Kennung/Maske → Bytes, Zähler, Zeit seit letzter Botschaft) für Busse
  ohne DBC.
- Beide hängen am selben Hub, laufen also gleichzeitig: Modell regelt, Skript simuliert die übrigen Steuergeräte, App
  zeigt Trace und Graphen.

## 6. Gemeinsame Diagnoseschicht (OBD-2, UDS, J1939, ISOBUS)

OBD-2 und ISOBUS sind keine eigenen Busse, sondern Protokolle über CAN. Beide brauchen dieselben drei Ebenen; die
werden einmal gebaut und von beiden Apps, vom Skript und von Blöcken benutzt.

| Ebene | Inhalt | Wo | Warum dort |
|---|---|---|---|
| Transport | ISO-TP (ISO 15765-2: Einzel-, Erst-, Folge-, Flusssteuerungs-Frame, STmin, Blockgröße), J1939-21-TP (BAM, RTS/CTS, bis 1785 Byte), ISO 11783-3-ETP (bis 117 MB, für Objektpools und Dateien) | TypeScript am CAN-Hub (`hw/diag/`) | Zeitgrenzen im Bereich 50 … 1000 ms für Flusssteuerung und CTS; der Hauptthread reagiert sofort, der Skript-Worker kann gerade rechnen |
| Netz | J1939-81/ISO 11783-5 Adressvergabe (NAME, Address Claim, Request for Address Claim, Konflikt), Liste der Teilnehmer | TypeScript am Hub | Auf eine Anfrage muss innerhalb fester Zeit geantwortet werden |
| Anwendung | OBD-Dienste, UDS-Dienste, J1939-73-Diagnosebotschaften (DM1 …), ISOBUS-Prozessdaten | C# (`Shared/Diag/`) für Skript und Auswertung, TypeScript für die Anzeige | wie DBC heute |
| Inhalte | OBD-PIDs mit Formel und Einheit, Fehlercode-Texte, SPN/FMI, ISOBUS-DDIs | **Datentabellen (JSON)** in `web/src/can/diag-tables/`, gelesen von TS und C# | Eine Quelle statt doppeltem Code; erweiterbar ohne Programmieren |

- Ein **Diagnose-Kanal** ist ein Kanal des Hubs mit einer Rolle: OBD-Tester, UDS-Tester, J1939-Knoten oder ISOBUS-
  Teilnehmer (mit eigenem NAME und eigener Adresse). Die Sendesperre „nur mithören“ gilt weiter: Dann wird nur
  mitgelesen und dekodiert, nie gefragt.
- **Virtuelle Steuergeräte** für Lehre und Tests: ein OBD-Steuergerät, das PIDs aus einem Modell oder einer Tabelle
  beantwortet und Fehlercodes speichert; ein ISOBUS-Anbaugerät mit Adressvergabe, DM1 und Prozessdaten. Sie laufen auf
  dem virtuellen Kanal (Abschnitt 4.2), so lässt sich alles ohne Fahrzeug oder Traktor im Hörsaal zeigen und testen.
- **Sicherheit beim Schreiben**: Alles, was ein Steuergerät verändert (Fehlerspeicher löschen, Werte schreiben,
  Routinen starten, Speicher beschreiben), fragt vorher mit Gerät, Dienst und Wert nach, wird im Protokoll der Messung
  festgehalten und ist auf einem Kanal mit „nur mithören“ gesperrt. Im Skript geht es nur mit ausdrücklichem
  `allowWrite: true` auf dem Kanal.

## 7. OBD-2: Diagnose und Einstellen

### 7.1 Umfang

OBD-2 über CAN nach ISO 15765-4 (in Pkw ab Modelljahr 2008 in den USA, in der EU über die Abgasvorschriften verbreitet),
250 oder 500 kbit/s, 11- oder 29-Bit-Kennungen. Funktionale Anfrage an alle (11 Bit `7DF`, 29 Bit `18DB33F1`),
Antworten von `7E8` … `7EF` bzw. `18DAF1xx`; physische Anfrage an ein Steuergerät `7E0` … `7E7`.

| Dienst | Inhalt | In der App |
|---|---|---|
| 01 | aktuelle Daten (PIDs) | **Live-Daten**: unterstützte PIDs abfragen (PID 00, 20, 40 …), auswählen, zyklisch lesen, als Signale |
| 02 | Freeze Frame | Momentaufnahme zum Fehlercode |
| 03 / 07 / 0A | gespeicherte, anstehende, permanente Fehlercodes | **Fehlerspeicher** mit Klartext (P/C/B/U-Codes, genormte Texte als Tabelle) |
| 04 | Fehlerspeicher löschen | mit Nachfrage (Abschnitt 6) |
| 06 | Ergebnisse der Bordüberwachung | Tabelle mit Grenzen |
| 08 | Steuerung von Bauteilen | nur wo das Fahrzeug es anbietet, mit Nachfrage |
| 09 | Fahrzeugdaten: VIN, Kalibrierkennungen (CALID, CVN) | **Fahrzeug** |

**Einstellen über OBD-2**: Der genormte Teil kennt nur Löschen (04) und die wenigen Tests von 08. Alles, was man unter
„Einstellen“ versteht (Werte codieren, anlernen, Routinen), läuft herstellerspezifisch über **UDS (ISO 14229)** auf
demselben Stecker. Die App bietet dafür die genormten UDS-Dienste generisch an:

| UDS | Zweck |
|---|---|
| 10 DiagnosticSessionControl, 3E TesterPresent | Sitzung wechseln und halten |
| 22 ReadDataByIdentifier / 2E WriteDataByIdentifier | Werte lesen und schreiben (DID) |
| 19 ReadDTCInformation / 14 ClearDiagnosticInformation | erweiterter Fehlerspeicher |
| 31 RoutineControl | Routinen starten (Anlernen, Tests) |
| 27 SecurityAccess | Freischaltung; der Schlüsselalgorithmus ist Herstellersache und kommt als C#-Funktion vom Nutzer |
| 2F InputOutputControlByIdentifier | Bauteile ansteuern |

Welche DIDs und Routinen es gibt, steht nicht in einer Norm, sondern in Herstellerdaten (ODX/PDX) oder muss bekannt
sein. Die App liest dafür eine eigene **Beschreibungsdatei** (`*.diag.json`: DID, Name, Länge, Umrechnung, Einheit,
lesen/schreiben, nötige Sitzung). Für eigene Steuergeräte (z. B. eine Platine mit MatPerfekt-Firmware) schreibt man sie
selbst; ODX-Import ist Stufe S.

### 7.2 Kopplung mit dem Kern

- **Signale**: Jeder gelesene PID oder DID ist ein Signal der Messung, also Graph, Daten-Inspektor, Workspace
  (`TimeSeries`), Aufzeichnung (die OBD-Botschaften stehen ohnehin im Trace).
- **Skript**:

  ```csharp
  var obd = Obd.Connect("can0");                 // findet Bitrate und 11/29 Bit, listet die Steuergeräte
  Print(obd.Vin);
  foreach (var d in obd.Dtcs()) Print(d);        // z. B. „P0301 Zylinder 1 Fehlzündung (Motor, 7E8)“
  var n = obd.Log(["RPM", "SPEED", "COOLANT_TEMP"], seconds: 30);   // Fahrt aufnehmen → Dictionary<string, TimeSeries>
  Plot(n["SPEED"].T, n["SPEED"].Y);
  var ecu = Uds.Connect("can0", tx: 0x7E0, rx: 0x7E8, allowWrite: true);
  ecu.Session(0x03);
  ecu.Write(0xF190, "WVWZZZ…");                  // DID schreiben, mit Nachfrage im Editor
  ```

  Ablauf wie in Abschnitt 5.1: lange Vorgänge (Log über 30 s) laufen als Messung, das Skript bekommt das Ergebnis
  am Ende bzw. über `OnValue`-Rückrufe.
- **Blöcke**: „OBD-PID lesen“ (Ausgang physikalischer Wert, Parameter PID und Abfragezyklus) und „UDS-DID lesen“ für den
  Echtzeitlauf, z. B. um mit Messwerten aus dem Fahrzeug ein Modell zu vergleichen oder zu identifizieren
  (Systemidentifikation mit Daten vom Fahrzeug).
- **Lehre**: virtuelles OBD-Steuergerät mit einem Fahrzeugmodell aus MatPerfekt (Drehzahl, Geschwindigkeit, Temperatur
  aus der Simulation), Fehler per Schalter einstreuen, Studierende diagnostizieren mit der App oder dem Skript.

### 7.3 Inhalte und Quellen

Die PID-Formeln stehen in SAE J1979 (kostenpflichtig); die gängigen PIDs sind vielfach öffentlich beschrieben. Die
Tabelle `obd-pids.json` wird aus diesen Angaben neu geschrieben (Fakten, keine kopierten Texte); jede Zeile bekommt
einen Test mit einem Beispiel-Antwortframe. Herstellerspezifische Fehlertexte gibt es nicht; die App zeigt dann den
Code und die genormte Kategorie.

### 7.4 Fahrzeugvorlagen (`*.diag.json`)

Je Fahrzeug eine Datei unter `examples/fahrzeuge/`, Format `matperfekt-diag/1`: Fahrzeug und Plattform, Diagnoseweg
(Protokoll, Kennungen, SFD), Steuergeräte (VW-Adresse, Name, Anfrage-/Antwortkennung, Schreibschutz), lesbare Kennungen
(DIDs), Einstellungen (Steuergerät, Art, Byte/Bit oder Kennung, Werte) und eine Liste bekannter Funktionen ohne
technische Angaben. **Jeder Eintrag nennt seine Quelle** und ob er am eigenen Fahrzeug geprüft ist.

| Fahrzeug | Stand der Vorlage |
|---|---|
| SEAT Alhambra 7N (2020), PQ-Plattform wie VW Sharan 7N | 25 Steuergeräte (Adressen aus einem öffentlichen Auto-Scan eines Sharan 7N, Kennungen für Motor, Getriebe, Airbag, Lenkung, Radar aus opendbc), genormte DIDs, 1 Einstellung mit Byte/Bit (Sprechtaste), rund 70 bekannte Funktionen ohne technische Angaben. SFD: am Fahrzeug prüfen |
| VW ID.7 (2027), MEB | 5 Steuergeräte (Kennungen vom ID.4 aus opendbc, am ID.7 zu prüfen), genormte DIDs. **SFD2**: Codierung und Anpassung brauchen die Online-Freischaltung des Herstellers; MatPerfekt liest nur und umgeht den Schutz nicht |

Warum nicht „alle“ Einstellungen: Die vollständigen Codier- und Anpassungstabellen stehen in Herstellerdaten (ODX) und
in den Labeldateien kommerzieller Diagnosewerkzeuge. Beides ist nicht frei und darf nicht in das öffentliche Repo.
Frei verfügbar sind Einzelanleitungen und Funktionslisten; daraus kommt nur, was eine Quelle technisch belegt.

**Fahrzeugscan** (App OBD-Diagnose, Stufe B5) füllt die Vorlage am eigenen Fahrzeug: alle VW-Adressen anfragen,
antwortende Steuergeräte mit genormten DIDs (Teilenummer, Software, Hardware, Systemname, ODX-Name), Fehlerspeicher,
Rohwert der Codierung. Das Ergebnis `<fahrzeug>.scan.diag.json` bleibt im Projekt des Nutzers (enthält die VIN) und geht
nicht ins Repo. Schreiben geht nur auf Einträge in `einstellungen` mit Quelle, nie auf Steuergeräte mit Schreibschutz
(Airbag, Bremse, Lenkung, Fahrerassistenz, Wegfahrsperre), und immer mit Rücksicherung des alten Werts.

## 8. ISOBUS (ISO 11783): Diagnose und Einstellen

### 8.1 Grundlage

ISOBUS baut auf J1939 auf: 250 kbit/s, 29-Bit-Kennungen mit Priorität, PGN, Quell- und Zieladresse. Das Trace zeigt
dafür eine J1939-Ansicht (Abschnitt 4.7): PGN mit Namen, Quelle, Ziel, zusammengesetzte TP-/ETP-Botschaften, und eine
**Teilnehmerliste** aus der Adressvergabe (NAME zerlegt: Hersteller-Code, Gerätefunktion, Geräteklasse, Industriegruppe,
Instanz).

### 8.2 Diagnose (ISO 11783-12, J1939-73)

| Funktion | Botschaft | In der App |
|---|---|---|
| aktive Fehler | DM1 | Fehlerliste je Teilnehmer mit SPN, FMI, Zähler, Lampen |
| frühere Fehler | DM2 | wie oben, getrennt |
| frühere Fehler löschen | DM3 | mit Nachfrage |
| aktive Fehler löschen | DM11 | mit Nachfrage |
| Steuergerät, Software, Produkt | ECU Identification, Software Identification, Product Identification | **Teilnehmer**-Karte |
| Diagnoseprotokoll, Funktionen | Diagnostic Protocol Identification, Control Function Functionalities | Teilnehmer-Karte: was das Gerät kann (VT, TC, Abschnittssteuerung …) |
| Anfrage einer PGN | Request (PGN EA00) | „Abfragen“ in der Teilnehmer-Karte |

SPN-Namen kommen aus einer Tabelle (J1939-71 ist kostenpflichtig; die Tabelle wird mit den Angaben gefüllt, die an der
Hochschule vorliegen oder die Geräte selbst liefern). FMI 0 … 31 ist genormt und klein genug, um sie direkt aufzunehmen.

### 8.3 Einstellen

ISOBUS hat drei Wege, ein Anbaugerät einzustellen; die App bietet sie in dieser Reihenfolge an:

1. **Task Controller (ISO 11783-10)**: Sollwerte und Messwerte als Prozessdaten mit DDI (Data Dictionary Identifier,
   z. B. Ausbringmenge, Arbeitsbreite, Abschnittszustände). MatPerfekt als **Task Controller**: Gerätebeschreibung
   (DDOP) des Anbaugeräts lesen und als Baum zeigen, Prozessdaten lesen und Sollwerte setzen, Werte als Signale.
   Umgekehrt als **Anbaugerät**: ein Modell meldet sich mit DDOP an und liefert/erhält Prozessdaten, für Lehre und um
   einen echten TC (Terminal) zu testen. Die vollständige DDI-Liste (isobus.net) ist lesbar, aber durch die ISO geschützt
   (Nachtrag 12.12.2026); hinein kommt nur eine kleine eigene Tabelle (`isobus.json`), sonst gilt der Name aus der DDOP.
2. **Virtual Terminal (ISO 11783-6)**: Das Anbaugerät bringt seine eigene Bedienoberfläche als Objektpool mit.
   MatPerfekt als **VT**: Objektpool über ETP empfangen, im Browser zeichnen (Masken, Softkeys, Zahlen-, Listen-,
   Balkenobjekte), Eingaben zurückschicken. Damit lässt sich jedes ISOBUS-Gerät so einstellen, wie es der Hersteller
   vorsieht, ohne herstellerspezifisches Wissen. Das ist der größte Baustein (viele Objektarten, Versionen 3 … 6) und
   deshalb eigene Stufe.
3. **Speicherzugriff (J1939-73 DM14/DM15/DM16)** und **herstellerspezifische Botschaften (Proprietary A/B)**: generisch
   lesen und schreiben, Inhalt über eine `*.diag.json`-Beschreibung wie bei UDS. Nur mit Nachfrage und nur, wenn die
   Beschreibung vorliegt.

Dazu die Maschinendaten, die jedes Gerät sieht (ISO 11783-7): Rad- und Bodengeschwindigkeit, Zapfwelle, Hubwerk,
Fahrtrichtung, als Signale.

### 8.4 Kopplung mit dem Kern

- **Signale** wie bei OBD: Prozessdaten, Maschinendaten, DM1-Zähler gehen in Graph, Daten-Inspektor, Workspace.
- **Skript**:

  ```csharp
  var net = Isobus.Join("can0", name: Isobus.Name(function: 130, industryGroup: 2));   // Teilnehmer mit eigenem NAME
  foreach (var cf in net.Members) Print(cf);       // Adresse, NAME zerlegt, Software-Kennung
  var spritze = net["Spritze"];
  foreach (var f in spritze.ActiveFaults()) Print(f);             // DM1: SPN, FMI, Zähler
  var ddop = spritze.DeviceDescription();                         // DDOP als Baum
  spritze.OnProcessData(1, v => Print($"Ausbringmenge {v}"));     // DDI 1 als Beispiel
  spritze.SetValue(element: 2, ddi: 1, value: 200, allowWrite: true);
  ```

- **Blöcke** für den Echtzeitlauf: „ISOBUS-Prozessdaten lesen“, „ISOBUS-Sollwert senden“ (Element, DDI),
  „Maschinendaten“ (Geschwindigkeit, Zapfwelle, Hubwerk). Damit kann ein Modell in MatPerfekt z. B. eine
  Ausbringmengenregelung gegen ein echtes oder virtuelles Anbaugerät fahren.
- **Modell als Anbaugerät**: Ein Teilmodell bekommt Adressvergabe, DDOP und Prozessdaten über einen Block
  „ISOBUS-Anbaugerät“; im Echtzeitlauf ist das Modell ein Teilnehmer am echten Bus. Das ist der Kern für
  Praktika: eigenes Anbaugerät modellieren, am Terminal eines Traktors anmelden, regeln.

### 8.5 Quellen und Lizenz

ISO 11783 und J1939 sind kostenpflichtig; an der Hochschule liegen sie nicht vor (Entscheidung 5), also nur öffentliche Quellen. Als quelloffene
Bezugsimplementierung bietet sich **AgIsoStack++** an (MIT-Lizenz, mit EUPL vereinbar), um Abläufe (Adressvergabe,
TP/ETP, VT, TC) und Testfälle nachzuvollziehen; übernommene Teile kommen mit Herkunft in `THIRD-PARTY.md`. Die
kleine DDI-Tabelle stammt aus AgIsoStack++, nicht aus dem geschützten Datenwörterbuch.

## 9. Ablauf einer Messung

1. App „CAN-Analyse“ → neue CAN-Messung `pruefstand.mpcan.json`.
2. Kanal anlegen: Adapter verbinden (WebUSB- oder Serial-Auswahl des Browsers), Bitrate, FD, nur mithören; DBCs
   zuordnen.
3. Start: Hub öffnet die Kanäle, Trace und Graphen laufen, Autostart-Skripte und Sendeliste starten.
4. Aufzeichnung mit oder ohne Auslöser; Stopp legt den Lauf im Daten-Inspektor ab.
5. Auswertung im Skript mit `CanLog.Load` oder direkt aus dem Workspace.

## 10. Tests

Wie überall in MatPerfekt: jede Funktion mit Test, Beispiele in der Doku laufen als Test.

- **Hub, Trace, Sendeliste, Gateway, Wiedergabe**: Vitest mit nachgebildeten Adaptern (wie heute `test/can.test.ts`)
  und virtuellen Kanälen.
- **Formate**: Rundlauf schreiben → lesen je Format; dazu je eine kleine Referenzdatei, die von einem anderen Werkzeug
  erzeugt wurde (z. B. `candump`/`log2asc` aus can-utils oder Wireshark für PCAPng; Herkunft und Lizenz in
  `THIRD-PARTY.md`). Keine Dateien aus dem CANgaroo-Repo (GPL).
- **Decoder J1939/UDS**: gemeinsame JSON-Vektoren für TypeScript und C#.
- **Diagnoseschicht**: ISO-TP und J1939-TP/ETP mit Zeitgrenzen gegen nachgebildete Gegenstellen (verlorene Frames,
  zu späte Flusssteuerung, Abbruch); Adressvergabe mit Konflikt; OBD-PID-Tabelle je Zeile mit Beispielantwort;
  OBD- und ISOBUS-Apps gegen die virtuellen Steuergeräte. Gegenprobe mit AgIsoStack++ (z. B. dessen Beispiel-Anbaugerät
  auf einem Linux-Rechner an einem echten Bus), sobald Hardware da ist.
- **Skript-API**: `dotnet test` mit virtuellem Bus, die Beispiele aus Abschnitt 5.3 als Doku-Tests.
- **Oberfläche**: ein e2e-Lauf (Messung anlegen, virtueller Kanal, Senden, Trace, Aufzeichnung).
- **Hardware**: „HW-Test ausstehend“ markieren, bis ein Bus mit zweitem Knoten da ist (wie beim WeAct-FD-Test).

## 11. Lizenz

CANgaroo ist GPL-2.0. MatPerfekt ist EUPL-1.2. Code aus CANgaroo in MatPerfekt zu übernehmen, würde MatPerfekt unter die
GPL ziehen. Deshalb:

- Nur **Funktionen** werden nachgebaut, keine Quelltexte, Oberflächen-Dateien, Übersetzungen, Beispieldateien
  (`demo.dbc`, `sample_uds_j1939.asc`) oder Symbole übernommen.
- Dateiformate nach öffentlichen Beschreibungen (Vector ASC-Beschreibung, PCAPng-Spezifikation der IETF,
  `LINKTYPE_CAN_SOCKETCAN` von tcpdump.org, J1939/ISO 15765 nach Norm bzw. Lehrbuch).
- Die Python-API dient nur als Funktionsliste (Abschnitt 5.2), die C#-API ist eigenständig benannt.

## 12. Hardware

Es werden keine neuen Pins oder Geräte erfunden. Bezug:

- **WeAct USB2CANFD V1** (slcan, CAN FD): läuft; FD-Senden/Empfang am echten Bus noch zu prüfen.
- **CANable 1.0/2.0** (candleLight oder slcan): läuft.
- **HSOS-MiniG431** als gs_usb-Adapter: Platine mit SIT1044 (FD bis 5 Mbit/s) geplant; Firmware-Wahl steht noch aus
  (Empfehlung vom 8.12.: CANnectivity). Erst wenn die Firmware feststeht, kommen CAN FD über gs_usb und
  Hardware-Zeitstempel dazu, und zwar nur für die mitgelieferte Fassung (Firmware-Prüfung, keine Rückfälle).
- **Fahrzeug (OBD-2)**: Anschluss über ein Kabel vom Adapter auf den Diagnosestecker nach SAE J1962 (CAN-High Kontakt 6,
  CAN-Low Kontakt 14). Kein Abschluss am Adapter (das Fahrzeug ist abgeschlossen), also Schiebeschalter der
  G431-Platine aus. Testfahrzeuge: VW ID.7 (2027) und SEAT Alhambra (2020), Abschnitt 7.4.
- **Traktor/Anbaugerät (ISOBUS)**: Anschluss über den Kabinenstecker oder den Gerätestecker nach ISO 11783-2. Die
  Belegung wird erst mit Vorlage (Norm oder Datenblatt des Steckers bzw. Kabels) eingetragen. 250 kbit/s, klassisches
  CAN; dafür reichen alle vorhandenen Adapter.
- CANgaroo bringt eine eigene STM32G4-Firmware (TinyUSB, CAN/LIN/Analog) mit; sie ist GPL und wird nicht verwendet.

## 13. Entscheidungen (Klaus, 11.12.2026)

1. Skripte zuerst ereignisgesteuert; Cross-Origin-Isolation für blockierendes `Receive` nur bei Bedarf.
2. Kein LIN.
3. Kein MDF4 (vorerst).
4. Der Trace zieht vom Tab „Gerät“ in die App; Verbinden bleibt im Tab „Gerät“.
5. Die Hochschule hat keine Lizenzen für ISO 11783, SAE J1939, SAE J1979 oder ISO 14229. Alle Tabellen nur aus
   öffentlichen, frei nutzbaren Quellen, jede Zeile mit Quelle.
6. Keine Traktoren verfügbar: ISOBUS-Test am echten Bus wartet; bis dahin virtuelle Teilnehmer. Testfahrzeuge für OBD-2
   und UDS: **VW ID.7 (Modelljahr 2027)** und **SEAT Alhambra (2020)**. Für beide kommen Vorlagendateien mit allen
   verfügbaren Angaben zu Steuergeräten und Einstellmöglichkeiten ins System (Abschnitt 7.4).
7. ISOBUS: Task Controller und Diagnose zuerst, Virtual Terminal danach.
8. Reihenfolge wie in Abschnitt 14: OBD-2 und ISOBUS direkt nach dem Hub.
9. **CANopen** (Nachtrag 11.12.2026): kommt vorgezogen **vor** OBD-2 und ISOBUS, direkt nach Hub und Trace (Abschnitt 15,
   Stufe B3). Klaus setzt CANopen parallel in einem anderen Projekt um: der Factory Control Unit (Abgleich in 15.5).

Entscheidungen bei der Umsetzung (Claude, 11.12.2026; ändern Klaus' Ziel nicht, daher ohne Rückfrage):

10. **Abgleich mit der FCU:** Node-ID 20h, 500 kbit/s, Identität und Anwendungsindizes wie die FCU; die FCU hat noch keine
    EDS, deshalb erzeugte `tools/fcu-eds.mjs` zunächst eine Vorschau aus ihrem CoE-Objektverzeichnis (Abschnitt 15.5).
    Seit 11.12.2026 abends gilt die EDS, die die FCU selbst erzeugt; das Skript ist entfernt.
11. **B3 geteilt:** B3 ist der TypeScript-Teil (Protokoll, SDO, EDS/DCF, PDO, virtueller Knoten, Master, App, Trace-Spalte),
    B3b die Blöcke „CANopen PDO empfangen/senden“ und „CANopen SDO lesen“ im C#-Kern. Die PDO-Abbildung steht als Text
    im Block (`Index:Subindex Datentyp Name`), nicht die ganze EDS (die der FCU hat 160 KB); die App kopiert sie aus der
    EDS. `CanOpen` im Skript (`Eds.Load`, `Sdo.Read/Write`, `OnPdo`, `OnEmcy`, `OnHeartbeat`) kommt geschlossen mit der
    ereignisgesteuerten `Can`-API in B8 (Entscheidung 1), damit es dafür nur einen Mechanismus und einen EDS-Leser
    im Kern gibt.
12. **Kein eigener Dateityp:** Das CANopen-Netz steht im Abschnitt `canopen` der CAN-Messung (Kanal, SYNC-Zyklus, Knoten
    mit EDS, virtuell, Überwachungszeit); die App „CANopen“ ist eine Ansicht der App CAN-Analyse.
13. **SYNC-Erzeuger** über einen Zeitgeber im Hauptthread statt `clock-worker.ts`: Für Beobachten und Lehre reicht die
    Genauigkeit (einige ms Schwankung); für harte Zyklen ist die Hardware zuständig. Bei Bedarf später in den Worker.
14. **Keine App, ein Dateityp mit Modus und Kontextreiter** (Klaus, 11.12.2026): Die CAN-Messung ist wie ein Modell
    ein Dateityp (Start ▸ Neu ▸ CAN-Messung, Doppelklick im Projekt-Explorer); die Einträge CAN-Analyse, CANopen,
    OBD-Diagnose und ISOBUS-Diagnose im Reiter Apps und die Gruppe „Bussysteme“ entfallen. Die Ansicht hat im Reiter
    CAN die Gruppe **Modus** (Trace, CANopen, später OBD-2, ISOBUS). Je Modus hängt ganz rechts ein farbiger Kontextreiter an wie „Tabellenentwurf“ in Word (`contextual` in
    `RibbonTab` der ui-shell); die Einstellungen des Trace stehen nur noch dort. Abschnitte 1, 4, 7, 8 und 15.2 meinen mit
    „App CAN-Analyse“, „App OBD-Diagnose“, „App ISOBUS-Diagnose“ und „App CANopen“ jetzt die CAN-Messung bzw. ihren Modus.

## 14. Ausbaustufen

| Stufe | Inhalt | Ergebnis |
|---|---|---|
| B1 | CAN-Hub mit Kanälen, virtueller Kanal, Blöcke mit Parameter Kanal | Grundlage, alles Vorhandene läuft weiter |
| B2 | Dokument CAN-Messung, App-Eintrag, Ribbon, Trace mit beiden Modi, Filter | erste nutzbare App |
| B3 | **CANopen** (Abschnitt 15): App „CANopen“, NMT, Heartbeat/Node Guarding, EMCY, SYNC, SDO-Client, EDS/DCF, PDOs im Trace und in der Ansicht, virtueller Knoten und virtuelle FCU | CANopen-Netze einrichten und beobachten (fertig) |
| B3b | CANopen in C#: Blöcke „CANopen PDO empfangen/senden“, „CANopen SDO lesen“ | CANopen im Modell und Echtzeitlauf (fertig) |
| B4 | Diagnoseschicht: ISO-TP, J1939-TP, Adressvergabe, J1939-Ansicht im Trace, virtuelle Steuergeräte ([can-diagnose.md](can-diagnose.md)) | Grundlage für OBD und ISOBUS (fertig, ETP seit B6) |
| B5 | Modus OBD-2: Live-Daten (Dienst 01), Fehlerspeicher (03/07/0A/04), Fahrzeugdaten (09), `Obd` im Skript, Block „OBD-PID lesen“ | fertig ([can-obd.md](can-obd.md)); `Obd` im Skript seit B8, Block „OBD-PID lesen“ und Dienste 02 und 06 am 12.12.2026 ergänzt |
| B6 | Modus ISOBUS: Teilnehmerliste, DM1/DM2/DM3/DM11, Identifikation, `Isobus` im Skript, Maschinendaten als Signale | Modus fertig ([can-isobus.md](can-isobus.md)), dazu aus E2 ETP und MatPerfekt als Task Controller, seit 12.12.2026 mit Teilbreiten; Signale seit B7, `Isobus` im Skript seit B8, Test an echter Maschine offen |
| B7 | Sendeliste mit DBC-Signalen, Signale/Graphen, Buslast, Daten-Inspektor | fertig ([can-signale.md](can-signale.md)); zyklisch gesendet wird erst auf Befehl, nicht beim Start. Balken, Lampe, Rundinstrument und eigenes Fenster seit 12.12.2026 |
| B8 | C#-Skripte mit `Can`-API (ereignisgesteuert) und `CanOpen` (Eds, Sdo, OnPdo, OnEmcy), Autostart, Doku-Beispiele; ASC und CSV | fertig ([can-skripte.md](can-skripte.md)), dazu `Obd`, `Uds`, `Isobus`. CSV über den Daten-Inspektor. Offen: `bus.State`/`Recover` (E) |
| E1 | UDS generisch (10, 22, 2E, 19, 14, 31, 27, 2F) mit `*.diag.json` | Einstellen über OBD-Stecker |
| E2 | ISOBUS: MatPerfekt als Anbaugerät (Task Controller und ETP schon mit B6), Blöcke „Prozessdaten“, „ISOBUS-Anbaugerät“ | Einstellen über TC, Modell als Anbaugerät |
| E3 | ISOBUS Virtual Terminal im Browser | Einstellen jedes Geräts über seine eigene Oberfläche; fertig am 12.12.2026 ([can-isobus.md](can-isobus.md)), Test an echter Maschine offen |
| E4 | Wiedergabe, bedingte Aufzeichnung, PCAP/PCAPng, Gateway, mehrkanalige gs_usb, Busstatus | übrige CANgaroo-Funktionen |
| S | DM14–16 und Proprietary mit Beschreibung, ODX-Import, MDF4, E2E, LIN, CANblaster-Brücke | nur auf Wunsch |

## 15. CANopen (CiA 301)

Wunsch von Klaus (11.12.2026): CANopen vorgezogen, vor OBD-2 und ISOBUS (Entscheidung 9). Wie dort: eigene App auf der
CAN-Messung, gemeinsam mit dem Kern (Signale, Skript, Blöcke, Echtzeitlauf), nur öffentliche, frei nutzbare Quellen.

### 15.1 Grundlage

CANopen nutzt 11-Bit-Kennungen; die vorbelegte Zuordnung (Predefined Connection Set) setzt die Kennung aus einem
Funktionscode und der Knotennummer 1 … 127 zusammen:

| Dienst | Kennung | Inhalt |
|---|---|---|
| NMT | `000` | Befehl, Knoten (0 = alle): Start `01`, Stopp `02`, Pre-Operational `80`, Reset Knoten `81`, Reset Kommunikation `82` |
| SYNC | `080` | Takt für synchrone PDOs, optional Zähler |
| EMCY | `080` + Knoten | Fehlercode (16 Bit), Fehlerregister (1000h), 5 Byte herstellerspezifisch |
| TIME | `100` | Uhrzeit |
| TPDO 1 … 4 | `180`, `280`, `380`, `480` + Knoten | Prozessdaten vom Knoten |
| RPDO 1 … 4 | `200`, `300`, `400`, `500` + Knoten | Prozessdaten an den Knoten |
| SDO Antwort / Anfrage | `580` / `600` + Knoten | Zugriff auf das Objektverzeichnis |
| Heartbeat / Boot-up / Node Guarding | `700` + Knoten | Zustand: `00` Boot-up, `04` Stopped, `05` Operational, `7F` Pre-Operational |

Quellen: Wikipedia „CANopen“, Doku und Quelltext von CANopenNode (Apache-2.0) und CanFestival; Fakten in eigenen
Worten, keine CiA-Texte kopiert. Die Kennungen im Trace benennt ein CANopen-Decoder (wie J1939, Abschnitt 4.7).

### 15.2 App „CANopen“

- Eintrag `canopen` in `APPS`, Gruppe „Bussysteme“, öffnet eine CAN-Messung mit der CANopen-Ansicht vorne.
- **Knotenliste** aus Boot-up und Heartbeat (Zustand, letzter Herzschlag, Ausfall nach Zeitgrenze), Node Guarding auf
  Wunsch; Knoten aus der Messung mit zugeordneter EDS.
- **NMT** je Knoten oder für alle; **SYNC-Erzeuger** mit Zyklus (über `clock-worker.ts`); **EMCY** als Liste mit Klartext
  der genormten Fehlercode-Gruppen und des Fehlerregisters.
- **Objektverzeichnis**: EDS/DCF laden (INI-Format nach CiA 306, öffentlich beschrieben), als Baum (Index, Subindex,
  Name, Typ, Zugriff, Standard, Wert); Werte per SDO lesen und schreiben; DCF mit den gelesenen Werten speichern.
- **SDO-Client**: expedited, segmentiert und Block-Transfer, Zeitgrenze, Abbruchcodes im Klartext (Tabelle mit Quelle).
- **PDOs**: Mapping aus EDS/DCF (1600h/1A00h …, Kommunikationsparameter 1400h/1800h) oder per SDO vom Knoten gelesen;
  im Trace dekodiert und als Signale (Graph, Daten-Inspektor, Workspace), wie DBC.
- **Schreiben** (SDO-Download, NMT, RPDO) mit Nachfrage und im Protokoll; ein Kanal mit „nur mithören“ sperrt alles.

### 15.3 Kopplung mit dem Kern

- **Skript** `CanOpen`: `var net = CanOpen.Connect("can0")`, `net.Nmt(Nmt.Start, node)`, `net.Node(5).Sdo.Read(0x1018, 1)`,
  `Sdo.Write(...)`, `OnPdo`, `OnEmcy`, `OnHeartbeat`, `Eds.Load("antrieb")` (ereignisgesteuert wie Abschnitt 5.1).
- **Blöcke** für den Echtzeitlauf: „CANopen PDO empfangen“ / „CANopen PDO senden“ (Knoten, PDO-Nummer, Mapping aus EDS)
  und „CANopen SDO lesen“ (zyklisch).
- **Virtueller CANopen-Knoten** auf dem virtuellen Kanal: Objektverzeichnis aus einer EDS, Boot-up, Heartbeat, NMT-Zustände,
  SDO-Server, TPDO/RPDO; für Tests und Lehre ohne Hardware.

### 15.4 Tests

SDO (alle drei Transferarten, Abbruch, Zeitgrenze), NMT-Zustände, Heartbeat-Ausfall, EDS-Leser mit eigener Beispiel-EDS,
PDO-Mapping und Dekodierung, alles gegen den virtuellen Knoten; C#-API mit `dotnet test` und Doku-Beispielen.

### 15.5 Abgleich mit der Factory Control Unit

Quelle: `factory_in_a_box/firmware_factory_control_unit/docs/canopen-konzept.md` (Stand 11.12.2026, Commit 1554fde4) und
das CoE-Objektverzeichnis `generated/register_map_ethercat.hpp`, nur gelesen. **Nachtrag 11.12.2026 abends:** Die FCU
hat jetzt CANopen in der Firmware (Commit e9cd96d5) und erzeugt ihre EDS selbst (Builder 49ce30e8: Knoten 20h,
500 kbit/s, Heartbeat 1000 ms, 4 + 4 PDOs Übertragungsart 254, 100 ms). MatPerfekt nutzt deren Kopie in
`examples/canopen/`; sie stimmt im Objektverzeichnis mit der früheren Vorschau überein (nur Kopf und Kommentar anders),
die Annahmen unten sind damit bestätigt. Auf Klaus’ Wunsch erzeugt der Generator (universal_register_access 1202585) für die
Kommunikationsobjekte deutsche Namen statt der englischen CiA-Begriffe; MatPerfekt zeigt sie unverändert an. Benutzerdoku: `docs/canopen.md`, Abschnitt „Factory Control Unit“.

**Übernommen (gleiche Namen, gleiches Verhalten):** Node-ID 20h; 500 kbit/s, klassisches CAN (Transceiver SIT3051, kein
FD); Identität 1018h (Hersteller 0, Produkt 00464355h, Revision 1), 1000h = 0, 1008h „Factory Control Unit“, 1009h
Platinenrevision; Anwendungsbereich 2000h–8FFFh mit denselben Indizes und Namen wie bei EtherCAT (2xxxh Befehle, 6xxxh
Eingänge, 7xxxh Ausgänge, 8xxxh Parameter); Kommunikationsbereich nach Konzept 3.2 (1005h, 1006h, 1014h, 1016h, 1017h,
1029h, 1400h/1600h, 1800h/1A00h, 1010h/1011h, 1003h); PDOs als 8-Byte-Häppchen je Region, an Registergrenzen geteilt,
4 + 4 gültig, die übrigen mit Bit 31; SDO beschleunigt und segmentiert; Ausgänge nur in OPERATIONAL, beim Verlassen von
OPERATIONAL und bei Heartbeat-Ausfall des Masters (1016h) auf 0, dazu EMCY; Abbruchcodes wie CoE.

**Annahmen von MatPerfekt** (damals im FCU-Konzept offen; die PDO-Auswahl, Übertragungsart, Ereignis-Timer und Heartbeat
übernimmt die EDS der FCU so):

| Punkt | Annahme hier | Offen bei der FCU |
|---|---|---|
| Welche vier PDOs je Richtung gültig sind | die ersten vier nach Index: TPDO 1/2 Diagnostik (6000h), TPDO 3/4 CAN-Bus (6032h), RPDO 1/2 Pneumatikventile (7014h), RPDO 3 Motor-PWM (7028h), RPDO 4 Stepper (703Ch) | Auswahl über ein neues Schema-Attribut (`[CanOpenPdo]`) |
| Übertragungsart der TPDOs | 254 (ereignisgesteuert), Ereignis-Timer 100 ms, keine Sperrzeit | „synchron und ereignisgesteuert mit Inhibit-/Event-Timer“, ohne Werte |
| Heartbeat 1017h | 1000 ms | kein Wert |
| Größe 1003h / 1016h | 8 Einträge / 4 Einträge | kein Wert |
| EMCY beim Verlassen von OPERATIONAL und bei Bus-off | keine EMCY beim Verlassen per NMT (gewollter Befehl), nur 8130h bei Heartbeat-Ausfall; Bus-off gibt es am virtuellen Bus nicht | „erzeugen EMCY“, ohne Code |
| Takt von TIMER_TICK (6000h:06) | 100 ms in der virtuellen FCU | Bedeutung des Takts steht nicht im Konzept |
| CHIP_ID (6000h:02) | OCTET_STRING ohne Länge, leer | Länge im CoE-Verzeichnis offen |
| Firmware 100Ah | „0.1.0“ (firmware-version.json) | wird aus git erzeugt |

**Unterschiede, die bleiben dürfen:** MatPerfekt kann Block-SDO als Client und im virtuellen Knoten; die FCU erst später
(Schritt 7) – der Client nutzt Block nur auf Wunsch. Die „Feldbus-Hoheit“ (EtherCAT oder CANopen) der FCU bildet die
virtuelle FCU nicht nach. LSS haben beide nicht. Synchrone RPDOs übernimmt der virtuelle Knoten sofort, nicht erst mit
der nächsten SYNC. 6000h–9FFFh ist bei CiA der Bereich der Geräteprofile; die FCU nutzt ihn ohne Profil (Entscheidung
der FCU vom 11.12.2026), die EDS führt die Objekte deshalb unter `[OptionalObjects]`.

**Erledigt 11.12.2026:** die EDS der FCU nach `examples/canopen/` übernommen (Herkunft im Kopf), PDO-Auswahl gleich, die
Tests in `canopen.test.ts` laufen unverändert. Echte FCU am WeAct-Adapter: Boot-up, NMT und Kompressor ein/aus gehen
(Klaus). **Noch offen:** den Test mit einer echten FCU am CANable wiederholen (Boot-up, 1018h, 1008h
segmentiert, Parameter schreiben, PDO-Zyklus, Heartbeat-Ausfall → Ausgänge 0), wie im Testaufbau der FCU beschrieben.
