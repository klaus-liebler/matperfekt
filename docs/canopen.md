# CANopen

CANopen (CiA 301) im Browser: Netz beobachten, Knoten steuern, Objektverzeichnis per SDO lesen und schreiben, PDOs
dekodieren, Fehler (EMCY) im Klartext. Ohne Hardware mit einem virtuellen Knoten, mit Hardware über jeden Kanal der
CAN-Messung (candleLight, slcan). Ausgerichtet an der **Factory Control Unit (FCU v3)**: dieselbe Node-ID, Bitrate,
Indizes und dasselbe Verhalten wie im Konzept der FCU (siehe unten).

- Code: `web/src/can/canopen/` – `protocol.ts` (Kennungen, NMT, EMCY, Datentypen, Trace-Text), `sdo.ts` (SDO-Client und
  -Server), `eds.ts` (EDS/DCF lesen und schreiben), `pdo.ts` (PDO-Abbildung), `node.ts` (virtueller Knoten),
  `fcu.ts` (Factory Control Unit), `master.ts` (Netz aus Sicht des Testers), `network.ts` (Netz einer CAN-Messung);
  Ansicht `web/src/workspaces/canopen-view.ts`
- Tests: `web/test/canopen.test.ts` (alles gegen den virtuellen Knoten, ohne Browser), e2e `web/test/e2e-canopen.mjs`,
  Blöcke `dotnet/MatPerfekt.Tests/CanopenBlockTests.cs`
- Quellen: Wikipedia „CANopen“, Doku und Quelltext von CANopenNode (Apache-2.0) und python-canopen (MIT), in eigenen
  Worten; keine Texte aus den CiA-Normen. Abbruchcodes und EMCY-Gruppen mit Quelle im Code.

## Modus „CANopen“ der CAN-Messung

Eine CAN-Messung (`*.mpcan.json`, Start ▸ Neu ▸ CAN-Messung oder Doppelklick im Projekt-Explorer) öffnen; **CAN ▸ Modus ▸ CANopen** schaltet auf die Netzansicht.
Dann hängt ganz rechts der grüne Kontextreiter **CANopen** an (Netz, NMT an alle, gewählter Knoten mit NMT und DCF,
SYNC). Das Netz steht im Abschnitt `canopen` der Messung:

```json
"canopen": {
  "kanal": "virtuell0",
  "syncMs": 0,
  "knoten": [
    { "id": 32, "name": "FCU", "eds": "FCU", "virtuell": true, "ueberwachungMs": 1500 }
  ]
}
```

| Feld | Bedeutung |
|---|---|
| `kanal` | Kanal der Messung, an dem das Netz hängt (leer oder nicht vorhanden: der erste, mit Hinweis im Protokoll); in der Ansicht CANopen oben unter „Kanal des Netzes“ wählbar |
| `syncMs` | SYNC-Zyklus beim Start der Messung in ms (0: keine SYNC) |
| `knoten[].id` | Node-ID 1 … 127 |
| `knoten[].eds` | EDS oder DCF im Projekt (Pfad), `FCU` für die mitgelieferte EDS der Factory Control Unit, leer: ohne |
| `knoten[].virtuell` | Knoten am virtuellen Bus des Kanals simulieren. Nur bei virtuellen Kanälen; an einem echten Adapter läuft er nicht (sonst gäbe es den Knoten zweimal am Bus), die Knotenzeile zeigt „virtuell aus“ |
| `knoten[].ueberwachungMs` | Ausfall melden, wenn so lange kein Heartbeat kam (0: nicht überwachen) |

**Kontextreiter CANopen ▸ Virtuelle FCU** trägt eine virtuelle Factory Control Unit ein; **CAN ▸ Messung ▸ Start** schaltet sie ein.

Die Ansicht zeigt:

- **Knotenliste**: jeder Knoten, der Boot-up oder Heartbeat sendet oder in der Messung steht, mit Zustand
  (Pre-Operational, Operational, Stopped, „ausgefallen“ nach der Überwachungszeit), gemessenem Heartbeat-Abstand,
  Zahl der EMCY und NMT-Knöpfen je Knoten.
- **Objektverzeichnis** des gewählten Knotens aus seiner EDS: Index, Subindex, Name, Datentyp, Zugriff, PDO-fähig,
  Standardwert und aktueller Wert. **lesen** holt den Wert per SDO, **schreiben** fragt nach dem Wert und dann noch
  einmal, ob gesendet werden soll. Gelesene und geschriebene Werte sind markiert; **DCF speichern** schreibt sie als DCF
  ins Projekt (mit Node-ID und Bitrate unter `[DeviceComissioning]`).
- SDO-Übertragung wählbar: beschleunigt/segmentiert (je nach Länge, wie der Knoten antwortet), immer segmentiert
  oder Block (mit CRC).
- **PDOs** des Knotens mit den letzten Werten, zerlegt nach der Abbildung (1600h/1A00h …) der EDS.
- **EMCY** aller Knoten: Fehlercode mit Gruppe im Klartext, Fehlerregister (1001h) in Bits, Herstellerdaten.

Ribbon **CANopen**: NMT an alle (Start, Pre-Operational, Stopp, Reset), **SYNC** an/aus. NMT und SDO-Schreiben fragen
vorher nach und stehen im Protokoll. Ein Kanal mit **nur mithören** sperrt alles, was sendet (auch SDO-Lesen, das
eine Anfrage schickt); Knotenliste, Heartbeat-Überwachung, EMCY und PDO-Werte laufen weiter.

Im **Trace** (Ansicht Trace) erscheint bei einem CANopen-Netz die Spalte **CANopen**: NMT-Befehl, SYNC, Boot-up und
Heartbeat mit Zustand, EMCY mit Klartext, SDO-Anfrage und -Antwort mit Index:Subindex und Abbruch, PDOs mit Namen und
Werten aus der EDS.

## Blöcke

Drei Blöcke unter **Hardware** bringen CANopen ins Modell. Sie laufen wie „CAN empfangen/senden“ auf dem Bus des Laufs:
ohne Adapter im Modell selbst, in **Echtzeit** über den Kanal des CAN-Hubs (Parameter Kanal), auch gegen den virtuellen
Knoten einer offenen CAN-Messung. Auf dem Gerät laufen sie nicht.

| Block | Ports | Parameter |
|---|---|---|
| **CANopen PDO empfangen** | je Eintrag der Abbildung ein Ausgang (Wert des neuesten TPDO), wahlweise Zähler | Knoten, PDO (1 … 4), COB_ID (0: vorbelegt, 180h + 100h·(PDO−1) + Knoten), Abbildung, Kanal, Anfangswert |
| **CANopen PDO senden** | je Eintrag ein Eingang | Knoten, PDO (RPDO 1 … 4: 200h + 100h·(PDO−1) + Knoten), COB_ID, Abbildung, Kanal, Periode |
| **CANopen SDO lesen** | Wert, Fehler (0 oder Abbruchcode) | Knoten, Objekt (`1018:02`), Datentyp, Periode, Kanal, Anfangswert |

Die **Abbildung** steht als Text im Block, eine Zeile je Eintrag in der Reihenfolge im PDO: `Index:Subindex Datentyp
Name` (Index und Subindex hex, `#` leitet einen Kommentar ein), zusammen höchstens 8 Byte. Vorgabe ist TPDO 3 bzw.
RPDO 3 der Factory Control Unit:

```
6032:01 UNSIGNED32 CAN_TX_COUNT
6032:02 UNSIGNED32 CAN_RX_COUNT
```

In der App CANopen kopiert **Abbildung kopieren** neben jedem PDO den Text aus der EDS des Knotens. Ganzzahlige Typen
werden beim Senden gerundet und auf ihren Bereich begrenzt. Der Knoten übernimmt RPDOs nur in OPERATIONAL (NMT Start).

**SDO lesen** fragt alle Periode s an (beschleunigte Übertragung, bis 4 Byte) und gibt den Wert und den Fehler aus:
0 in Ordnung, sonst der Abbruchcode des Knotens (z. B. 06020000h „Objekt gibt es nicht“) oder 05040000h, wenn bis
zur nächsten Anfrage keine Antwort kam. Bietet der Knoten eine segmentierte Antwort an (mehr als 4 Byte), bricht der
Block sie mit 06070012h ab. Der Wert bleibt bei Fehlern stehen.

- Code: `dotnet/MatPerfekt.Compiler/Simulation/CanopenBlocks.cs`, Tests `dotnet/MatPerfekt.Tests/CanopenBlockTests.cs`

## Virtueller Knoten

Ein virtueller Knoten verhält sich wie ein CANopen-Slave nach CiA 301:

| Dienst | Verhalten |
|---|---|
| Boot-up, NMT | Boot-up (700h + Node, Byte 00) beim Einschalten und nach Reset, dann PRE-OPERATIONAL; Start, Stopp, Pre-Operational, Reset Knoten (alle Werte auf Standard oder Gespeichertes), Reset Kommunikation (nur 1000h–1FFFh) |
| Heartbeat | alle 1017h ms den Zustand; Node Guarding (RTR auf 700h + Node) mit wechselndem Toggle-Bit |
| SDO-Server | beschleunigt, segmentiert, Block; prüft Objekt, Subindex, Zugriff, Länge und Grenzen (LowLimit/HighLimit) und antwortet sonst mit dem passenden Abbruchcode; in STOPPED keine Antwort |
| PDO | TPDOs synchron (Übertragungsart 1–240: jede n-te SYNC, 0: bei der nächsten SYNC nach einer Änderung), ereignisgesteuert (254/255: bei Änderung, mit Sperrzeit 1800h:03, und spätestens nach dem Ereignis-Timer 1800h:05), auf Anfrage (RTR); RPDOs nur in OPERATIONAL, zu kurze RPDO → EMCY 8210h |
| Abbildung | 1600h/1A00h lassen sich nur ändern, solange das PDO ungültig ist (Bit 31 der COB-ID gesetzt) |
| EMCY | Fehlerregister 1001h, Fehlerhistorie 1003h (neuester Eintrag in Subindex 1), COB-ID aus 1014h |
| Heartbeat-Verbraucher | 1016h: bleibt der Heartbeat eines überwachten Knotens aus → EMCY 8130h, Ausgänge auf 0, Verhalten nach 1029h:01 (0: nach PRE-OPERATIONAL, 1: bleiben, 2: STOPPED) |
| Speichern | 1010h:01 = „save“ (65766173h) merkt alle Werte, 1011h:01 = „load“ (64616F6Ch) verwirft sie; wirksam beim nächsten Reset |

Vereinfachung: Synchrone RPDOs (Übertragungsart 0–240) werden sofort übernommen, nicht erst mit der nächsten SYNC.

## Factory Control Unit

Grundlage ist das Konzept der FCU (`factory_in_a_box/firmware_factory_control_unit/docs/canopen-konzept.md`, Stand
11.12.2026; dort gibt es noch keinen CANopen-Code) und ihr CoE-Objektverzeichnis für EtherCAT. Übernommen:

| Was | Wert | Herkunft |
|---|---|---|
| Node-ID | 20h (32) | Konzept 3.1 |
| Bitrate | 500 kbit/s, klassisches CAN (kein FD: Transceiver SIT3051) | Konzept 1, Entscheidung vom 11.12.2026 |
| Identität 1018h | Hersteller 0, Produkt 00464355h („FCU“), Revision 1 | `register_map_ethercat.hpp` (wie ESI) |
| 1000h, 1008h | Gerätetyp 0 (kein Profil), „Factory Control Unit“ | Konzept 3.2, CoE-Verzeichnis |
| Anwendungsbereich | 2000h–8FFFh mit denselben Indizes wie bei EtherCAT: 2xxxh Befehle, 6xxxh Eingänge, 7xxxh Ausgänge, 8xxxh Parameter | Konzept 3.2, Entscheidung vom 11.12.2026 |
| PDOs | Regionen als 8-Byte-Häppchen (größere an Registergrenzen geteilt), 4 TPDO und 4 RPDO gültig, weitere mit Bit 31 | Konzept 3.3 |
| Ausgänge | wirken nur in OPERATIONAL; Verlassen von OPERATIONAL und Heartbeat-Ausfall des Masters setzen sie auf 0 | Konzept 3.1 |

Die EDS `examples/canopen/FactoryControlUnit.eds` ist die der FCU selbst: Ihr Builder erzeugt sie (`CanOpenGenerator`)
nach `factory_in_a_box/firmware_factory_control_unit/generated/FactoryControlUnit.eds`; MatPerfekt hat eine Kopie (Stand
FCU-Commit e9cd96d5, Generator 1202585, 11.12.2026). Die Namen der Kommunikationsobjekte sind deutsch (z. B. „RPDO 3
Kommunikation: Motor-PWM“, „Wert 1: CONVEYOR_PWM“), Indizes und Werte wie CiA 301. Nach einer Änderung des Registerplans der FCU die Datei dort neu erzeugen und hierher
kopieren; die erste Kommentarzeile nennt Quelle und Stand.

Die virtuelle FCU simuliert nur Werte mit feststehender Bedeutung: Firmware-Version 0.1.0 (6000h:03…05), den Zähler
TIMER_TICK (6000h:06, hier alle 100 ms) und die Zähler CAN_TX_COUNT/CAN_RX_COUNT (6032h:01/02) aus den eigenen
Botschaften. Alle anderen Werte bleiben, bis sie per SDO oder RPDO geschrieben werden.
