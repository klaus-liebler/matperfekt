# Mitgelieferte Bibliotheken

| Bibliothek | Wofür | Lizenz |
|---|---|---|
| [Math.NET Numerics](https://numerics.mathdotnet.com) 5.0, Copyright Math.NET Project | Matrizen, FFT, Statistik | MIT |
| [Roslyn](https://github.com/dotnet/roslyn) und [.NET](https://github.com/dotnet/runtime) | C#-Compiler und Laufzeit im Browser | MIT |
| [Basic.Reference.Assemblies](https://github.com/jaredpar/basic-reference-assemblies) | Verweise für den C#-Compiler | MIT |
| [SpiceSharp](https://github.com/SpiceSharp/SpiceSharp) (fcdb729), [SpiceSharpBehavioral](https://github.com/SpiceSharp/SpiceSharpBehavioral) (37cefa9), [SpiceSharpParser](https://github.com/SpiceSharp/SpiceSharpParser) (d8fb6dc), Copyright Sven Boulanger und andere | Schaltungssimulator, B-Quellen, Netzlisten-Parser; als Quelltext in `dotnet/third_party/SpiceSharp`, von uns geändert (README dort) | MIT |
| [Monaco Editor](https://github.com/microsoft/monaco-editor) | Code-Editor | MIT |
| [Lit](https://lit.dev) | Oberfläche | BSD-3-Clause |
| [three.js](https://threejs.org) 0.188, Copyright three.js authors | 3D-Spektrum im Oszilloskop | MIT |
| [@klaus-liebler/ui-shell](https://github.com/klaus-liebler) (eigenes Paket, eigenes Repository) | Ribbon, Fenster, Dialoge | MIT |

## LaTeX-Editor (App „LaTeX“)

| Bibliothek | Wofür | Lizenz |
|---|---|---|
| [Siglum](https://github.com/SiglumProject/siglum) `@siglum/engine` 0.2.2, `@siglum/filesystem` 0.3.1, Copyright Siglum Project | LaTeX im Browser: Worker, Bündel, Paketabruf | MIT |
| [xzwasm](https://github.com/SteveSanderson/xzwasm) 0.1.2 | Entpacken der TeX-Live-Pakete (.tar.xz) | MIT |
| [ProseMirror](https://prosemirror.net) (model, state, view, commands, keymap, history, schema-list) 1.x, Copyright Marijn Haverbeke und andere | Editor der Ansicht „Bearbeiten“ | MIT |
| [KaTeX](https://katex.org) 0.19, Copyright Khan Academy und andere | Formeln in der Ansicht „Bearbeiten“ (mit KaTeX-Schriften) | MIT |
| [PDF.js](https://mozilla.github.io/pdf.js/) `pdfjs-dist` 6.5, Copyright Mozilla | PDF-Vorschau, Vorschaubilder von PDF-Grafiken | Apache-2.0 |

**TeX-Laufzeit (nicht im Repository):** `npm run fetch:tex` lädt die Laufzeit von Siglum (Release v0.2.2, TeX Live 2026,
Prüfsummen in `web/scripts/tex-runtime.json`) und einzelne Pakete aus dem TeX-Live-Archiv (CTAN-Spiegel) nach
`web/public/tex/`; der Build liefert sie mit aus. Sie enthält die TeX-Programme aus [busytex](https://github.com/busytex/busytex)
als WebAssembly (pdfTeX, BibTeX u. a.; pdfTeX GPL-2.0-or-later, BibTeX und Knuths TeX unter ihren eigenen freien Lizenzen),
die Formate und Makropakete aus [TeX Live](https://tug.org/texlive/) (überwiegend LPPL-1.3c) und Schriften (u. a. Noto und
Noto Math: OFL-1.1; newtx, Inconsolata: LPPL/OFL; Latin Modern: GUST Font License). Quelltexte: TeX Live 2026
(<https://tug.org/texlive/>, Archiv auf jedem CTAN-Spiegel unter `systems/texlive/`) und busytex. Die Laufzeit ist ein
eigenständiges Programm in einem eigenen Web Worker; MatPerfekt ruft sie nur auf.

**Vorlagen von Tagungen** (zuerst `Latex_Template_2027.zip` der AALE) liefert MatPerfekt nicht mit: Ihre Readme erlaubt die
Weitergabe nicht ausdrücklich. Man lädt die ZIP im Editor hoch, sie bleibt nur im eigenen Browser; ins Projekt kommen die
Dateien, die zum Übersetzen nötig sind.

## Firmware

| Bibliothek | Wofür | Lizenz |
|---|---|---|
| [ESP-IDF](https://github.com/espressif/esp-idf) mit [TinyUSB](https://github.com/hathach/tinyusb) (`espressif/esp_tinyusb`) | Firmware ESP32-S3 | Apache-2.0, MIT |
| [ArduinoCore-avr](https://github.com/arduino/ArduinoCore-avr) über PlatformIO | Firmware Arduino Mega 2560 (`firmware/mega2560`) | LGPL-2.1-or-later |
| [rto5s](https://github.com/klaus-liebler/rto5s) (eigenes Projekt, Git-Submodul `firmware/stm32g431/rto5s`) | Firmware STM32G431: RTOS, USB, Chip-Paket | MIT |

rto5s holt beim Konfigurieren auch wolfSSL (GPLv3 oder kommerziell). Die MatPerfekt-Firmware linkt es nicht (SSH aus,
`EXCLUDE_FROM_ALL` in `firmware/stm32g431/CMakeLists.txt`); im Firmware-Bild steckt kein wolfSSL.

## Werkzeuge

| Bibliothek | Wofür | Lizenz |
|---|---|---|
| [libwdi](https://github.com/pbatard/libwdi) 1.5.1, Copyright Pete Batard und andere | G431-Treiberhelfer (`tools/g431-treiber`, `web/public/tools/matperfekt-g431-treiber.exe`): WinUSB für den Bootloader 0483:DF11; ebenso der Helfer für den Logikanalysator 0925:3881 (`matperfekt-la-treiber.exe`) | LGPL-3.0-or-later |

libwdi ist statisch in den Treiberhelfer gelinkt und leicht geändert (WinUSB ohne WDK und ohne Microsoft-Coinstaller,
`tools/g431-treiber/patch.ps1`, `winusb.inf.in`). Der Treiberhelfer selbst steht ebenfalls unter LGPL-3.0-or-later; der
vollständige Quelltext liegt in `tools/g431-treiber`, `build.ps1` baut ihn mit den unveränderten libwdi-Quellen neu.

Der Arduino-Kern wird statisch in die Mega-Firmware gelinkt. Die LGPL verlangt, dass man die Firmware mit einem geänderten
Kern neu bauen kann: Der vollständige Quelltext der Firmware liegt in `firmware/mega2560` und baut mit `pio run`.


## Übernommene Algorithmen und Testdaten

| Quelle | Wo | Lizenz |
|---|---|---|
| [JAMA](https://math.nist.gov/javanumerics/jama/) (orthes/hqr2), NIST/MathWorks | Schur-Zerlegung in `dotnet/MatPerfekt.Compiler/Api/LinAlg.cs` | gemeinfrei |
| [SciPy](https://scipy.org) Testsuite: CAREX/DAREX-Fälle (`test_solvers.py`, `carex_*_data.npz`), Matrixexponential-Fälle (`test_matfuncs.py`), Copyright SciPy Developers | `dotnet/MatPerfekt.Tests/AreBenchmarkData.cs`, `LinAlgReferenceTests.cs`, `LinAlgExtensionTests.cs` | BSD-3-Clause |
| [AgIsoStack++](https://github.com/Open-Agriculture/AgIsoStack-plus-plus) | Vorlage für PGN-Nummern, Zeitgrenzen, NAME-Felder und Adressvergabe in `web/src/hw/diag/j1939.ts`, Gerätebeschreibung in `ddop.ts`, Task Controller in `web/src/can/isobus.ts`, Tabelle `web/src/can/diag-tables/isobus.json` (Zahlenwerte und Abläufe, kein Code) | MIT |
| [VL53L0X API](https://www.st.com/en/embedded-software/stsw-img005.html), Copyright STMicroelectronics, in der Fassung von [vl53l0x-arduino](https://github.com/pololu/vl53l0x-arduino), Copyright Pololu | Einschalt- und Abgleichfolge (Registerwerte und Reihenfolge) des VL53L0X in `firmware/common/mt_sensor.c`, in C neu geschrieben | BSD-3-Clause, MIT |
| Datenblätter von Bosch (BME280, BMP280, BME680), Sensirion/Aosong (AHT10/20), TI (HDC1080, ADS1115), ams (TCS34725, CCS811), Maxim (DS18B20, DS2482) u. a. | Ausgleichsformeln und Registerfolgen der Sensoren in `firmware/common/mt_sensor.c`; Prüfwerte in `firmware/test/sensor_harness.c` | Datenblatt, kein Code übernommen |

## Verträglichkeit mit der EUPL-1.2

MatPerfekt steht unter der EUPL-1.2. MIT, BSD-3-Clause und Apache-2.0 sind freizügig: Diese Teile dürfen in einem Werk unter der
EUPL stehen, ihre Hinweise bleiben erhalten (diese Datei). Die LGPL-2.1 des Arduino-Kerns gilt nur für den Kern selbst und
steht ausdrücklich in der Liste verträglicher Lizenzen im Anhang der EUPL (LGPL v. 2.1, v. 3); MatPerfekts eigener Firmware-Code bleibt EUPL.
