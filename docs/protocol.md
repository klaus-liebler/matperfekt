# MatPerfekt Monitor & Tune – Binärprotokoll (Version 3)

Version 2 ergänzt Ein- und Ausgänge (`IO_…`), Version 3 Modelle, die auf dem Gerät rechnen (`MODEL_…`). Alles Ältere gilt unverändert.

Transport: USB Vendor-Klasse (WebUSB), je ein Bulk-OUT- und Bulk-IN-Endpunkt, Full Speed (64 Byte Pakete); beim Arduino Mega
Web Serial mit CRC (Abschnitt [Transport](#transport)).
Geräteseite: `firmware/common/mt_protocol.h`/`.c`, Browserseite: `web/src/hw/protocol.ts`.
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
| `0x06` | IO_LIST | – |
| `0x07` | IO_CONFIG | u16 Periode der Messwerte in Takten, u16 Zeitlimit in ms (0: keines), u8 Anzahl, dann je: u8 Pin, u8 Modus, u32 PWM-Frequenz in Hz |
| `0x08` | IO_WRITE | u8 Anzahl Ausgänge, dann je u16 Wert |
| `0x09` | CAPTURE | u32 Abtastrate in Hz, u32 Werte je Pin, u8 Anzahl Pins, dann je u8 Pin, optional u8 Schalter (Bit 0: Ringpuffer) |
| `0x0A` | MODEL_LOAD | u32 Größe des Bildes, u32 Stelle dieses Stücks, Bytes |
| `0x0B` | MODEL_RUN | u16 Zeitlimit in ms (0: keines) |
| `0x0C` | CAPTURE_END | – |
| `0x0D` | BOOTLOADER | – (Neustart in den ROM-Bootloader zum Flashen: ESP32-S3 als serielle Schnittstelle über USB-Serial/JTAG, STM32G431 als USB-DFU 0483:DF11; keine Antwort, ERROR 4, wenn das Gerät es nicht kann, z. B. Arduino Mega) |
| `0x0E` | DAQ_CONFIG | u32 Rate in Hz (0 beim Testmuster: so schnell wie möglich), u8 Eingänge (Bitmaske), u8 Ausgänge (Bitmaske), u8 Art (0 Strom, 1 Block im RAM, 2 Testmuster), u32 Wertepaare (0: bis DAQ_STOP), u8 Oversampling als Zweierpotenz, u8 Abtastzeit-Stufe (s. „Messkarte“) |
| `0x10` | DAQ_START | u8 Schalter (Bit 0: Ausgabe aus der Kurventabelle) |
| `0x11` | DAQ_STOP | – |
| `0x12` | SENSOR_CONFIG | u8 Anzahl (höchstens 6), dann je: u8 Chip, u8 Bus (I2C 1 oder 2; DS18B20: Pin), u8 Adresse (7 Bit, 0: Standard des Chips), u8 Nummer (s. „Sensoren“) |
| `0x13` | REG_CONFIG | Nur Factory in a Box, s. „Registermodell“: u16 Periode in ms (ab 10), u16 Zeitlimit in ms (ab 100), u8 Bereiche (höchstens 32), dann je: u8 Tabelle (0 Input, 1 Holding), u16 erste Adresse, u8 Anzahl; u8 Ausgänge (höchstens 32), dann je: u16 Adresse, u8 Register (1 oder 2), u8 Schalter (Bit 0: hat einen sicheren Wert, Bit 1: Auftrag), je Register u16 sicherer Wert |
| `0x14` | REG_WRITE | u16 je Register der Ausgänge, in der Reihenfolge von REG_CONFIG |

## Gerät → Host

| Typ | Name | Nutzdaten |
|---|---|---|
| `0x81` | INFO | u8 Protokollversion (=3), u32 Basisrate in Hz, u8 Anzahl Signale, u8 Anzahl Parameter, str Gerätename, optional str Fassung der Firmware („2026.12.6 1a2b3c4d“: Version und eine Kennung aus 4 Byte SHA-256, beim ESP32-S3 über das App-Bild (ELF), beim Mega und STM32G431 über die Quellen; fehlt bei älterer Firmware), optional str Board („esp32s3“, „mega2560“, „stm32g431-mini“, „stm32g431-weact“; fehlt oder leer: ESP32-S3) |
| `0x82` | SIGNALS | u8 Anzahl, dann je: u8 ID, str Name |
| `0x83` | PARAMS | u8 Anzahl, dann je: u8 ID, f32 Wert, f32 Min, f32 Max, str Name |
| `0x85` | DATA | u16 Sequenznummer, u32 Tick des ersten Samples (in Basisrate), u8 Anzahl Signale k, u8 Anzahl Samples m, dann m × k f32 (Sample-major) |
| `0x86` | PARAM_VALUE | u8 Parameter-ID, f32 tatsächlich gesetzter Wert (nach Begrenzung) |
| `0x87` | IO_PINS | u8 PWM-Timer, u8 PWM-Kanäle, u32 kleinste und u32 größte PWM-Frequenz in Hz, u8 Anzahl, dann je: u8 Pin, u8 Fähigkeiten, u8 PWM-Gruppe, optional u8 Servo-Gruppe (s. u.) |
| `0x88` | IO_VALUES | u32 Takt, u8 Anzahl Eingänge, dann je u16 Wert |
| `0x89` | CAPTURE_DATA | u32 Gesamtzahl der Werte, u32 Nummer des ersten Werts, dann u16 Werte (reihum je Pin) |
| `0x8A` | MODEL_STATE | u8 läuft (0/1), u32 Takt, u32 längste Rechenzeit eines Schritts in µs seit der letzten Meldung, str Meldung |
| `0x8B` | DAQ_STATE | u8 Zustand (0 aus, 1 bereit, 2 läuft, 3 Überlauf), f32 Rate in Hz, i32 Abweichung des Gerätetakts in ppm, u32 Wertepaare, u16 höchster Füllstand des Sendepuffers seit der letzten Meldung in Promille |
| `0x8C` | SENSOR_VALUES | u32 Takt, u8 Anzahl Sensoren, dann je: u8 Zustand (0 gut, 1 wartet auf die erste Messung, 2 antwortet nicht, 3 anderer Chip, 4 Busfehler, 5 Prüfsumme falsch), u8 Anzahl Werte k, k × f32 (letzte gute Messung) |
| `0x8D` | REG_VALUES | u32 Zeit in ms, u8 Anzahl Register (höchstens 200), dann je u16 Wert, in der Reihenfolge der Bereiche |
| `0xEE` | ERROR | u8 Fehlercode, str Meldung |

Antworten: HELLO → INFO. LIST → SIGNALS, dann PARAMS. SET_PARAM → PARAM_VALUE.
Nach START sendet das Gerät fortlaufend DATA-Rahmen, bis STOP kommt.
Die Signale in DATA stehen in aufsteigender ID-Reihenfolge der gesetzten Maskenbits.
Lücken in der Sequenznummer zeigen verlorene Rahmen an (z. B. bei vollem Sendepuffer).

Zeitstempel eines Samples j: `(tick + j · Dezimierung) / Basisrate` Sekunden.

## Ein- und Ausgänge

Fähigkeiten (Bits): 1 digitaler Eingang, 2 digitaler Ausgang, 4 analoger Eingang, 8 PWM, 16 RGB-LED (WS2812), 32 Inkrementalgeber, 64 Modellbau-Servo, 128 Pulszähler.
Modus: 1 digitaler Eingang, 2 digitaler Ausgang, 3 analoger Eingang, 4 PWM, 5 Eingang mit Pull-up, 6 Eingang mit Pull-down, 7/8/9 Rot/Grün/Blau einer RGB-LED, 10/11 Spur A/B eines Inkrementalgebers, 12 Modellbau-Servo, 13 Pulszähler.
Digitale Werte sind 0 oder 1, analoge Werte und PWM 0 bis 4095 (12 Bit, PWM 4095 ist dauernd an), RGB-Kanäle 0 bis 255, Servo 0 bis 180 (Grad).

Welches Board was kann: ESP32-S3 digital, analog, PWM, Servo, Inkrementalgeber und RGB-LED; Arduino Mega 2560 digital,
analog, PWM, Servo und Pulszähler; STM32G431 digital, analog, PWM und Servo. Die Pintabellen stehen in `web/src/engine/boards.ts`
und in der Firmware (`firmware/esp32s3/main/io.c`, `firmware/mega2560/src/io.cpp`, `firmware/stm32g431/src/board.hpp`).

**RGB-LED:** Die drei Kanäle stehen als eigene Einträge mit demselben Pin in der Liste, Blau zuletzt: Beim Schreiben von Blau schickt das Gerät die Farbe (nur wenn sie sich geändert hat). Statt der PWM-Frequenz steht im u32: Bit 0…7 Farbfolge (0 GRB wie WS2812, 1 RGB), Bit 8…15 größte Helligkeit in Prozent. Es geht eine RGB-LED je Gerät.

**Inkrementalgeber (ESP32-S3):** Spur A (Modus 10) und gleich danach Spur B (Modus 11) stehen als zwei Einträge in der Liste. Das Gerät zählt mit dem Hardware-Pulszähler (PCNT, vierfach, Pull-ups an, Glitch-Filter 1 µs). Spur A liefert den Zählerstand als u16 (Zweierkomplement, läuft über; das Modell bildet die Differenz), Spur B liefert 0. Höchstens 4 Geber.

**Pulszähler (Arduino Mega):** Modus 13 zählt steigende Flanken (Pull-up an) und liefert den Zählerstand als u16 (läuft
über; die Drehzahl bildet das Modell aus der Differenz). Mega: die Pins mit externem Interrupt (2, 3, 18 … 21).

**Servos an einem Timer (Arduino Mega):** IO_PINS endet optional mit u8 Servo-Gruppe. 0 oder fehlt: Servos teilen sich einen eigenen Timer (ESP32-S3, zählt wie eine PWM-Frequenz). Sonst die PWM-Gruppe, deren Timer die Servos belegen (Mega: 5, Pins 44…46), höchstens 8 Servos.

**Modellbau-Servo:** Wert = Winkel in ganzen Grad 0…180 (größere Werte begrenzt), Puls alle 20 ms (50 Hz). Statt der PWM-Frequenz steht im u32: Bit 0…15 Pulsbreite bei 0° in µs, Bit 16…31 bei 180° (Standard 1000 und 2000, erlaubt 400…2600; kleiner bei 180° dreht die Richtung um). Pulsbreite = lo + ((hi − lo) · Winkel ± 90) / 180 in ganzen µs (`mt_servo_us`). Bis zum ersten IO_WRITE und nach dem Zeitlimit kommen keine Pulse: Das Servo bleibt stehen, statt auf 0° zu fahren. ESP32-S3: alle Servos teilen sich einen eigenen LEDC-Timer (50 Hz, 14 Bit), der wie eine weitere PWM-Frequenz zählt; jedes Servo braucht einen PWM-Kanal.

**PWM-Frequenz:** Pins derselben PWM-Gruppe haben immer dieselbe Frequenz. Gruppe 255 heißt: Das Gerät teilt selbst einen Timer zu.
Es gehen dann so viele verschiedene Frequenzen gleichzeitig, wie es PWM-Timer gibt (ESP32-S3: 4 Timer, 8 Kanäle).

**Ablauf:** IO_CONFIG ersetzt die bisherige Einrichtung vollständig, 0 Pins gibt alle frei. Das Gerät antwortet mit IO_VALUES (Takt 0)
oder ERROR und sendet dann regelmäßig IO_VALUES. Eingänge und Ausgänge stehen jeweils in der Reihenfolge aus IO_CONFIG.

**Sicherheit:** Kommt länger als das Zeitlimit kein IO_WRITE, gehen alle Ausgänge auf 0, bis zum nächsten IO_WRITE. Trennt der Rechner USB, gibt das Gerät die Pins frei.

## Aufzeichnen

CAPTURE gibt alle Pins frei, misst die analogen Pins in den Speicher des Geräts und sendet danach alles als CAPTURE_DATA.
0 Pins bricht ab. CAPTURE_END beendet die Messung vorzeitig, das Gerät schickt, was es bis dahin hat (Gesamtzahl 0: noch nichts).

**Ringpuffer** (Schalter Bit 0): Das Gerät misst weiter und überschreibt die ältesten Werte, bis CAPTURE_END kommt. Dann schickt es die neuesten Werte, die ältesten zuerst; das sind höchstens „Werte je Pin“ minus eins (eine Zeile ist beim Anhalten schon teilweise neu beschrieben).

Grenzen des ESP32-S3: 100000 Werte insgesamt, Abtastrate mal Zahl der Pins zwischen 611 und 83333 Hz.
STM32G431: 6000 Werte, Abtastrate 1000 Hz geteilt durch eine ganze Zahl, höchstens 8 Pins. Arduino Mega: 1500 Werte,
Abtastrate 1000 Hz geteilt durch eine ganze Zahl, Abtastrate mal Zahl der Pins höchstens 4000 Hz.

## Messkarte

Nur STM32G431 (Spezifikation: Claude-Doc „Messkarte über WebUSB“). Zwei Eingänge (PA1 an ADC1, PB2 an ADC2) und zwei
Ausgänge (PA4, PA5 an DAC1), auf beiden Boards gleich; Testbrücke PA4→PA1, PA5→PB2. Gesteuert wird über die Befehle
oben, die Messwerte kommen über einen eigenen Bulk-Endpunkt derselben Schnittstelle (EP2 IN; EP2 OUT für einen
späteren Ausgabestrom). Stand: Schritt 2, Eingänge über den ADC (Art 0 Strom, Art 1 Block) und das Testmuster (Art 2);
Ausgabe, Takt am USB-SOF, Oversampling und Abtastzeit-Stufen folgen (dafür 0 senden).

DAQ_CONFIG richtet ein und gibt vorher alle Pins frei (wie IO_CONFIG), Antwort DAQ_STATE oder ERROR. DAQ_START startet,
DAQ_STOP hält an; beide antworten mit DAQ_STATE. Solange eingerichtet, kommt DAQ_STATE etwa alle 200 ms. IO_CONFIG,
CAPTURE, MODEL_LOAD und Trennen von USB halten die Messkarte an; mit geladenem Modell lehnt das Gerät DAQ_… ab.
Geräte ohne Messkarte antworten mit ERROR 4.

**Strom (EP2 IN):** Blöcke zu höchstens 512 Byte, jeder eine Bulk-Übertragung (`firmware/common/mt_daq.h`,
`web/src/hw/daq.ts`). Kopf 8 Byte: u32 Nummer des ersten Wertepaars seit dem Start, u16 Zahl der Wertepaare, u8
Schalter (Bit 0 letzter Block, Bit 1 davor gingen Werte verloren), u8 Format (0). Dann je Wertepaar 3 Byte: Eingang 1 in
den unteren 12 Bit, Eingang 2 in den oberen 12 Bit (Little Endian); ein voller Block hat 168 Wertepaare. Ein voller Block
endet ohne leeres Paket: Die App liest mit `transferIn(2, 512)` und hält vier solche Übertragungen gleichzeitig offen.

**Abtastung:** TIM6 taktet, ADC1 (PA1) und ADC2 (PB2) wandeln bei jedem Takt gleichzeitig (Doppelbetrieb, 47,5
ADC-Takte Abtastzeit), der DMA schreibt die Paare in einen Ring im Speicher des Geräts (2688 Wertepaare, bei wenig
freiem Speicher kleiner). Die Rate ist eine ganze Zahl in Hz; das Gerät stellt den nächsten Teiler ein und meldet die
tatsächliche Rate in DAQ_STATE. Eingänge 0…3,3 V ohne Vorstufe; die Bitmaske der Eingänge muss 1, 2 oder 3 sein,
gesendet werden immer beide.

**Strom (Art 0):** 1 Hz … 250 kHz (am WeAct G431 trägt USB 274,8 kHz je Kanal, gemessen am 12.12.2026). Wertepaare 0:
bis DAQ_STOP, sonst endet die Messung nach so vielen Paaren mit dem letzten Block (Schalter Bit 0), DAQ_STATE „bereit“.
Holt der Rechner nicht schnell genug ab, springt das Gerät an die neuesten Werte; der nächste Block trägt Schalter
Bit 1 („Werte verloren“), seine Nummer zeigt, wie viele fehlen.

**Block (Art 1):** genau „Wertepaare“ Paare (höchstens die Größe des Rings) mit 1 Hz … 472 kHz in den Speicher, gesendet
wird, sobald Blöcke voll sind; nichts geht verloren. Der letzte Block trägt Schalter Bit 0.

Im Gerätemonitor misst „Messen“ beide Eingänge mit Rate und Dauer und zeigt Mittelwert, Minimum und Maximum je Eingang.

**Testmuster:** Wertepaar n hat Eingang 1 = n mod 4096 und Eingang 2 = 4095 − Eingang 1. Bei Rate 0 füllt das Gerät
Blöcke, so schnell der Rechner sie abholt; bei Rate > 0 hält es die Rate am Zyklenzähler ein und meldet Überlauf, wenn
mehr als vier Blöcke im Rückstand sind. Die App misst damit im Tab „Gerät“ unter „Messkarte“ den Durchsatz.

## Sensoren

Nur STM32G431 (beide Boards). Sensoren an I2C und 1-Wire liefern Messwerte ins Modell, in Echtzeit (Modell im Browser)
wie auf dem Gerät. Die Firmware fragt sie in einem eigenen Thread niedriger Priorität ab, jeden in seinem Takt
(`firmware/common/mt_sensor.c`); das Modell liest in jedem Schritt die letzte Messung.

**Anschlüsse:** I2C1 an PA15 (SCL) und PB7 (SDA), 100 kHz, beide Boards; I2C2 (Grove) an PC4 (SCL) und PA8 (SDA), nur
HSOS MiniG431 (dort 2,2 kΩ Pull-ups auf der Platine). Am WeAct G431 braucht I2C1 Pull-ups von 4,7 kΩ nach 3,3 V (die
meisten Breakout-Platinen haben sie). 1-Wire direkt an einem Pin (Standard PB10; am MiniG431 4,7 kΩ auf der Platine,
sonst extern 4,7 kΩ nach 3,3 V) oder über einen DS2482-100 an I2C. Ein Pin für 1-Wire oder I2C darf nicht zugleich als
Ein- oder Ausgang eingerichtet sein.

SENSOR_CONFIG richtet ein (Anzahl 0: alle aus, Pins frei), Antwort SENSOR_VALUES mit Takt 0 oder ERROR. Danach kommt
SENSOR_VALUES nach jeder neuen Messung (höchstens alle 10 ms), sonst alle 200 ms. IO_CONFIG, CAPTURE, DAQ_CONFIG,
MODEL_LOAD und Trennen von USB halten die Sensoren an; die App schickt deshalb erst IO_CONFIG, dann SENSOR_CONFIG.
Geräte ohne Sensor-Anschlüsse antworten mit ERROR 4. Ein Sensor, der nicht antwortet, wird alle 0,5 s neu eingerichtet.

| Chip | Nr. | Adresse | Werte (Einheit) | Takt |
|---|---|---|---|---|
| AHT10 | 1 | 0x38 | Temperatur (°C), Feuchte (%) | 0,5 s |
| AHT20 / AHT21 | 2 | 0x38 | Temperatur (°C), Feuchte (%) | 0,5 s |
| BH1750 | 3 | 0x23 (0x5C) | Beleuchtungsstärke (lx) | 150 ms |
| BME280 / BMP280 | 4 | 0x76 (0x77) | Temperatur (°C), Druck (hPa), Feuchte (%; BMP280: 0) | 100 ms |
| BME680 | 5 | 0x77 (0x76) | Temperatur (°C), Druck (hPa), Feuchte (%), Gaswiderstand (kΩ) | 1 s |
| CCS811 | 6 | 0x5A (0x5B) | eCO2 (ppm), TVOC (ppb); WAKE an GND | 1 s |
| HDC1080 | 7 | 0x40 | Temperatur (°C), Feuchte (%) | 200 ms |
| LSM6DS3 / LSM6DSL | 8 | 0x6A (0x6B) | ax ay az (m/s², ±4 g), gx gy gz (°/s, ±500), Temperatur (°C) | 10 ms |
| MPU6050 / MPU6500 / MPU9250 | 9 | 0x68 (0x69) | wie LSM6DS3 | 10 ms |
| MS4525DO (Typ A) | 10 | 0x28 | Differenzdruck (Pa), Temperatur (°C); Nummer = Messbereich in psi (0: 1 psi) | 10 ms |
| VL53L0X | 11 | 0x29 | Abstand (mm; 8190 und mehr: kein Ziel) | 33 ms |
| ADS1115 | 12 | 0x48 (…0x4B) | AIN0…AIN3 gegen GND (V, ±4,096 V) | 12 ms |
| TCS34725 | 13 | 0x29 | Klar, Rot, Grün, Blau (Zählwerte, 101 ms, Verstärkung 4) | 105 ms |
| DS18B20 am Pin | 14 | – (Bus = Pin) | Temperatur (°C); Nummer = Fühler am Bus (0: erster) | 1 s |
| DS18B20 über DS2482-100 | 15 | 0x18 (…0x1B) | Temperatur (°C); Nummer = Fühler am Bus | 1 s |

Mehrere DS18B20 am selben Pin sind in der Reihenfolge der ROM-Suche nummeriert (aufsteigend nach Seriennummer, vom
niederwertigen Bit an). Sie brauchen VDD an 3,3 V (keine parasitäre Speisung). VL53L0X und TCS34725 haben beide
0x29 und passen nur an verschiedene Busse. Werte im Browser: Blöcke „I2C-Sensor“ und „DS18B20“ (Bibliothek Hardware);
ohne Gerät liefern sie ihre Testwerte. Geprüft mit nachgebildeten Chips in `firmware/test/sensor_harness.c`
(`web/test/sensors.test.ts`).

## Registermodell (Factory in a Box)

Die Factory Control Unit (Board „fcu“) hat keine Pins, Signale oder Modelle: Sie kennt nur HELLO, STOP, REG_CONFIG und
REG_WRITE, auf alles andere antwortet sie mit ERROR 1. Die Register sind die ihrer Modbus-Tabellen; 32-Bit-Werte stehen in
zwei Registern, das hohe Wort zuerst. Blöcke dazu: [fiab.md](fiab.md). Geräteseite: `src/usb_registers.hpp` in factory_in_a_box
(dort `docs/webusb.md`).

REG_CONFIG ersetzt die bisherige Einrichtung, Antwort REG_VALUES oder ERROR; danach kommt REG_VALUES jede Periode.
REG_WRITE hat keine Antwort, außer das SPS-Programm der FCU hat die Ausgänge (ERROR 5, einmal).

- Geschrieben wird ein Register nur, wenn sich sein Wert in REG_WRITE ändert; das erste REG_WRITE schreibt alle.
- Bleibt REG_WRITE länger als das Zeitlimit aus, kommt STOP oder ein neues REG_CONFIG, oder fällt USB weg, dann bekommt jeder
  schon geschriebene Ausgang seinen sicheren Wert. Nach dem Zeitlimit schreibt das nächste REG_WRITE wieder alles.
- Ein Auftrag (Referenzfahrt, Mission) wird nur geschrieben, wenn sein Wert auf etwas anderes als 0 wechselt.

## Modelle auf dem Gerät

1. MODEL_LOAD schickt das Bild in Stücken, der Reihe nach. Das erste Stück entfernt das bisherige Modell und gibt alle Pins frei. Nach dem letzten antwortet das Gerät mit MODEL_STATE oder ERROR.
2. HELLO und LIST liefern jetzt Takt, Signale und Parameter des geladenen Modells. START und SET_PARAM wirken darauf.
3. MODEL_RUN richtet die Pins ein und startet. Jedes weitere MODEL_RUN ist ein Lebenszeichen.

Während des Laufs kommt etwa alle 200 ms MODEL_STATE. Das Modell hält an und schaltet seine Ausgänge ab, wenn das Lebenszeichen länger als das Zeitlimit ausbleibt, die Zustände ins Unendliche laufen oder die Rechenzeit nicht reicht. Dann muss es neu geladen werden.
MODEL_LOAD mit Größe 0 entfernt das Modell, Trennen von USB auch. Solange eines geladen ist, lehnt das Gerät IO_… und CAPTURE ab.

### IO-Monitor im Tab „Gerät“

Ohne Modell lassen sich einzelne Pins beobachten und schalten (`web/src/ui/io-watch.ts`): Pin und Betriebsart wählen
(Analog ein, Digital ein mit Pull-up, Digital aus, PWM), „Hinzufügen“, dann „Start“. Die App schickt IO_CONFIG mit
etwa 200 Hz für die Eingänge und alle 100 ms IO_WRITE (Schalter bzw. Schieber 0…4095 und Frequenz). Eingänge laufen links als
Verlauf, analog mit Rohwert und Spannung (3,3 V, Mega 5 V). Die Liste wird je Board gespeichert. Läuft ein Modell in
Echtzeit, zeigt der Bereich stattdessen dessen Ein- und Ausgänge; „Stopp“ gibt die Pins frei. Abgetastet wird mit 200 Hz:
Eine PWM mit 100 Hz oder mehr erscheint am Eingang als Zufallsmuster (Abtasttheorem), dann über ein RC-Glied den
Mittelwert messen. Geprüft in `web/test/monitor-panel.test.ts` und `web/test/e2e-hardware.mjs`, am WeAct G431 am 8.12.2026.

### Monitor & Tune in der App („Auf Gerät“)

- **Bedienelemente:** Die Blöcke „Variable Value“ (Slider) und „Schalter (Toggle)“ sind auf dem Gerät Konstanten (Typ 4), deren Wert in PARAMS steht.
  Ziehen am Slider, ein Klick auf den Schalter oder seine Taste schicken nur SET_PARAM, das Modell läuft ohne neuen Start weiter.
  Der Schalter meldet als Grenzen seine Werte für Aus und Ein. Andere Änderungen am Modell brauchen einen neuen Start.
- **Taskzeit:** MODEL_STATE meldet die längste Rechenzeit eines Schritts seit der letzten Meldung. Die Statuszeile zeigt sie, dazu das Maximum des
  ganzen Laufs als Anteil der Schrittweite (z. B. „höchstens 42 µs, 0.4 % der Schrittweite“ bei 10 ms). Beim Stopp steht das Maximum im Log.
  Braucht ein Schritt 20-mal hintereinander über 90 % der Schrittweite, hält das Gerät an („Modell rechnet zu lange für diese Schrittweite“).
- **Messwerte im Workspace:** Die Signale der Blöcke „To Workspace“ stehen nach dem Stopp als Variablen im Workspace, wie nach einer Simulation
  (`simout.T`, `simout.Y`), und lassen sich direkt weiterverarbeiten, etwa mit `Procest`, `Tfest` oder `Writematrix`.

Geprüft in `web/test/device-model.test.ts` (Schalter im C-Interpreter, Umschalten über `tune`, Auslastung), `web/test/e2e-hardware.mjs`
(nachgebildetes Gerät: Klick und Taste, Workspace nach dem Stopp, Taskzeit im Log) und am Board mit `npm run test:hw` (Prüfung `toggle`).

### Bild

| Typ | Inhalt |
|---|---|
| u8, u8, u16 | Format (=1), Solver (0 Runge-Kutta, 1 Heun, 2 Euler), Schrittweite in ms |
| u16, u8 | Anzahl Blöcke, Anzahl Pins |
| je Pin | u8 Pin, u8 Modus, u32 PWM-Frequenz, u16 Quelle (nur Ausgänge) |
| je Block | u8 Typ, u16 Quelle je Eingang, f64 je Parameter; Blöcke mit Zahlenfeld: u16 Anzahl, f32 Werte |
| C#-Block (Typ 39) | u8 Typ, drei u16 Quellen, u8 Anzahl Parameter, f64 je Parameter, u16 Länge, Bytecode (`firmware/common/mp_vm.h`) |
| u8, je Signal | u16 Quelle, str Name |
| u8, je Parameter | u16 Block, u8 Nummer im Block, f32 Min, f32 Max, str Name |
| optional: u8, je Verknüpfung | Parameter als Eingang, nach Blöcken geordnet: u16 Block, u8 Nummer im Block, u16 Quelle. Vor jedem Rechnen des Blocks gilt Parameter = Signal der Quelle. Fehlt der Abschnitt, endet das Bild nach den Parametern (ältere Firmware lehnt Bilder mit dem Abschnitt als beschädigt ab) |
| optional: u8, je Sensor | nur nach den Verknüpfungen (dann ggf. mit Anzahl 0): u8 Chip, u8 Bus, u8 Adresse, u8 Nummer wie SENSOR_CONFIG. MODEL_RUN richtet sie ein; Blocktyp 61 (Parameter: Sensor, Wert) liest Wert k des Sensors. Meldet ein Sensor einen Fehler, steht er im Text von MODEL_STATE („Sensor 2 antwortet nicht“) |

Die Blöcke stehen in der Reihenfolge der Ausführung. Eine Quelle ist die Nummer eines Blocks, `0xFFFF` heißt nicht verbunden.
Typen und Parameter stehen in `firmware/common/mp_model.c` und `web/src/engine/device-model.ts`.

## Fehlercodes

| Code | Bedeutung |
|---|---|
| 1 | Unbekannter Nachrichtentyp |
| 2 | Falsche Nutzdatenlänge |
| 3 | Unbekannte Parameter-ID |
| 4 | Ungültiges Argument |
| 5 | Ein- oder Ausgang nicht möglich (Meldung nennt den Grund) |
| 6 | Modell lässt sich nicht laden oder starten (Meldung nennt den Grund) |

## USB-Deskriptoren

- `bcdUSB = 0x0210`, damit der Browser den BOS-Deskriptor abfragt.
- BOS enthält die WebUSB Platform Capability und einen Microsoft OS 2.0 Deskriptor (WinUSB),
  damit Windows ohne Treiberinstallation funktioniert.
- Unter Linux braucht der Benutzer Zugriff auf das Gerät (udev-Regel, siehe [firmware/README.md](../firmware/README.md)).
- STM32G431: Die Vendor-Schnittstelle hat zwei Bulk-Paare, EP1 für das Protokoll und EP2 für den Strom der Messkarte
  (release 1.01 im Gerätedeskriptor). Die App nimmt das Paar mit der kleineren Nummer für das Protokoll.
- USB-IDs (`web/src/hw/webusb.ts`): ESP32-S3 `303A:8150` (Test-PID unter der Espressif-VID), STM32G431 `1209:0001`
  (Test-PID von pid.codes). Der ROM-Bootloader des STM32G431 meldet sich als `0483:DF11` (DfuSe, `web/src/hw/dfuse.ts`).

## Transport

| Weg | Board | Rahmen |
|---|---|---|
| WebUSB (Vendor-Interface, Bulk) | ESP32-S3, STM32G431 | wie oben; USB prüft jedes Paket selbst |
| Web Serial, 500000 Baud, 8N1 | Arduino Mega 2560 | wie oben, dahinter **CRC-16** (CCITT-FALSE: Polynom 0x1021, Start 0xFFFF, über SYNC bis Ende der Nutzdaten, little endian). Die Länge zählt den CRC nicht mit |

Seriell gilt: Der Empfänger wirft Bytes weg, bis SYNC kommt, liest Typ und Länge (zu groß: ab dem nächsten Byte neu suchen),
sammelt die Nutzdaten und prüft den CRC. Falscher CRC: Rahmen verwerfen; der Browser sucht in den schon empfangenen Bytes
ab dem Byte nach dem falschen SYNC weiter, das Gerät verwirft. Kommt mitten im Rahmen 20 ms nichts, verwirft das Gerät
den angefangenen Rahmen (verstümmelte Länge). Nutzdaten bis 240 Byte (Sendepuffer des Mega), Aufzeichnung daher in
Stücken zu 116 Werten. Öffnen der Schnittstelle startet den Mega neu (DTR). Danach läuft knapp 1 s der Arduino-Bootloader,
und jedes Byte in dieser Zeit hält ihn fest: Die Firmware startet dann nie. Darum sendet der Browser nach dem Öffnen
nichts, und die Firmware meldet sich nach dem Start **ungefragt mit INFO** (ab 4cb58021, gut 0,9 s nach dem Öffnen).
Kommt 2 s lang nichts (ältere Firmware, Board ohne Reset beim Öffnen), ist der Bootloader sicher vorbei: Dann fragt der
Browser mit HELLO, jede Sekunde wieder, und gibt nach 5 s auf (`MtLink.greet`, `src/hw/link.ts`).
MODEL_LOAD/MODEL_RUN beantwortet der Mega mit ERROR 6 (keine Modelle auf dem Gerät).
