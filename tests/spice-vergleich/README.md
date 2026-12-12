# Schaltungsvergleich mit LTspice und ngspice

Prüft die Schaltungssimulation (`Spice(...)`, `dotnet/MatPerfekt.Compiler/Api/Circuit.cs`, Rechenkern SpiceSharp) gegen
fremde Simulatoren. Test: `dotnet/MatPerfekt.Tests/SpiceVergleichTests.cs`, läuft mit `dotnet test` (ohne Referenz
übersprungen). Ergebnis je Simulator in `bericht_ltspice.md` bzw. `bericht_ngspice.md`.

- `schaltungen/*.cir`: Netzlisten, je eine Analyse (LTspice rechnet nur eine je Datei). Abgedeckt: RC und RLC (Zeit und
  Frequenz), Diode (Kennlinie, Gleichrichter), Bipolartransistor (Kennlinie, Verstärker), MOSFET Level 1 (Kennlinie,
  CMOS-Inverter), idealer Operationsverstärker (E-Quelle), Verhaltensquellen (B), `.step`, `.meas`, Arbeitspunkt.
- `referenz/<simulator>/<name>.raw`: Kurven als ASCII-Rawdatei, `<name>.meas`: `.meas`-Werte als `name=wert`, `VERSION`.
- Toleranzen (Vorgabe im Test): Zeitverläufe 1 % und Kennlinien 0,5 % des Wertebereichs, Frequenzgänge 0,1 dB und 1°,
  Arbeitspunkte 1e-4 relativ, `.meas` 0,5 %. Eine Netzliste kann sie ändern: `* vergleich: tran=0.02 meas=0.01`, nur für einen Simulator
  `* vergleich ltspice: tran=0.02 ohne=I(VIN)` (`ohne` lässt Signale weg).

## Referenzen erzeugen

- LTspice (Windows, PowerShell): `.\ltspice-referenz.ps1` (sucht LTspice an den üblichen Orten, sonst `-LTspice <Pfad>`).
- ngspice (Linux/WSL, `apt install ngspice`): `./ngspice-referenz.sh`. ngspice kennt kein `.step`; diese Netzlisten fehlen dort.

Danach `dotnet test MatPerfekt.Tests --filter SpiceVergleich` im Ordner `dotnet`.

## Stand 12.12.2026

- LTspice 26.2.1.3: 87 Größen gleich, 0 abweichend. Größte Abweichung der Kurven 0,4 % (ohne `mos-tran`), Frequenzgänge
  0,0004 dB. `mos-tran`: LTspice weicht beim Level-1-MOSFET an den Schaltflanken ab (V(out) 1,5 %, Quellenströme bis 33 %),
  ngspice genauso; dort Toleranz 2 % und ohne Quellenströme.
- ngspice 42: 80 gleich, 0 abweichend; Kurven 0,05 %, Frequenzgänge 0,012 dB.
