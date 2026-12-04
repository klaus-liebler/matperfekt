# MatPerfekt Monitor & Tune – Binärprotokoll (Version 1)

Transport: USB Vendor-Klasse (WebUSB), je ein Bulk-OUT- und Bulk-IN-Endpunkt, Full Speed (64 Byte Pakete).
Weil USB-Bulk Pakete aneinanderhängen oder aufteilen kann, ist jede Nachricht gerahmt.
Alle Zahlen sind **Little Endian**, Gleitkommawerte **IEEE-754 float32**.

## Rahmen

| Offset | Typ | Inhalt |
|---|---|---|
| 0 | u8 | Sync `0xA5` |
| 1 | u8 | Nachrichtentyp |
| 2 | u16 | Länge `n` der Nutzdaten (max. 1024) |
| 4 | n Byte | Nutzdaten |

Ein Empfänger, der nicht auf `0xA5` steht, verwirft Bytes bis zum nächsten `0xA5` (Resynchronisation).
USB sichert die Pakete bereits per CRC ab, daher hat der Rahmen keine eigene Prüfsumme.

`str` = u8 Länge + UTF-8-Bytes (ohne Nullterminator).

## Host → Gerät

| Typ | Name | Nutzdaten |
|---|---|---|
| `0x01` | HELLO | – |
| `0x02` | LIST | – |
| `0x03` | START | u16 Dezimierung (≥ 1), u32 Signalmaske (Bit i = Signal i) |
| `0x04` | STOP | – |
| `0x05` | SET_PARAM | u8 Parameter-ID, f32 Wert |

## Gerät → Host

| Typ | Name | Nutzdaten |
|---|---|---|
| `0x81` | INFO | u8 Protokollversion (=1), u32 Basisrate in Hz, u8 Anzahl Signale, u8 Anzahl Parameter, str Gerätename |
| `0x82` | SIGNALS | u8 Anzahl, dann je: u8 ID, str Name |
| `0x83` | PARAMS | u8 Anzahl, dann je: u8 ID, f32 Wert, f32 Min, f32 Max, str Name |
| `0x85` | DATA | u16 Sequenznummer, u32 Tick des ersten Samples (in Basisrate), u8 Anzahl Signale k, u8 Anzahl Samples m, dann m × k f32 (Sample-major) |
| `0x86` | PARAM_VALUE | u8 Parameter-ID, f32 tatsächlich gesetzter Wert (nach Begrenzung) |
| `0xEE` | ERROR | u8 Fehlercode, str Meldung |

Antworten: HELLO → INFO. LIST → SIGNALS, dann PARAMS. SET_PARAM → PARAM_VALUE.
Nach START sendet das Gerät fortlaufend DATA-Rahmen, bis STOP kommt.
Die Signale in DATA stehen in aufsteigender ID-Reihenfolge der gesetzten Maskenbits.
Lücken in der Sequenznummer zeigen verlorene Rahmen an (z. B. bei vollem Sendepuffer).

Zeitstempel eines Samples j: `(tick + j · Dezimierung) / Basisrate` Sekunden.

## Fehlercodes

| Code | Bedeutung |
|---|---|
| 1 | Unbekannter Nachrichtentyp |
| 2 | Falsche Nutzdatenlänge |
| 3 | Unbekannte Parameter-ID |
| 4 | Ungültiges Argument |

## USB-Deskriptoren

- `bcdUSB = 0x0210`, damit der Browser den BOS-Deskriptor abfragt.
- BOS enthält die WebUSB Platform Capability und einen Microsoft OS 2.0 Deskriptor (WinUSB),
  damit Windows ohne Treiberinstallation funktioniert.
- Unter Linux braucht der Benutzer Zugriff auf das Gerät (udev-Regel, siehe `firmware/README.md`).
