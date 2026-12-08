# CAN und DBC

Wie die Vehicle Network Toolbox (`canDatabase`, `canMessage`, `pack`/`unpack`, `canSignalTimetable`, Blöcke „CAN Pack“,
„CAN Unpack“, „CAN Receive“, „CAN Transmit“): CAN-Datenbanken im DBC-Format lesen, Botschaften kodieren und
dekodieren, Mitschnitte auswerten und mit einem USB-CAN-Adapter (CANable) im Monitor senden und empfangen.

- Code: `dotnet/MatPerfekt.Compiler/Shared/DbcCore.cs` (DBC lesen, Bits packen), `Api/Can.cs` (Skript)
- Tests: `DbcTests.cs` (12), `web/test/data-files.test.ts` (DBC und Mitschnitt aus dem Projekt)
- Klassisches CAN mit bis zu 8 Byte; das Datenmodell erlaubt schon 64 Byte (CAN FD), die Adapter senden es noch nicht.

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
