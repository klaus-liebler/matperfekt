# MATLAB-Produkte der Hochschule und ihr Stand in MatPerfekt

Zweck: Übersicht, welche der von der Hochschule Osnabrück lizenzierten MathWorks-Produkte MatPerfekt nachbildet,
was davon für die Lehre in Regelungs- und Automatisierungstechnik zählt und was als Nächstes lohnt. Die Produktliste
stammt von Klaus (Stand 7.12.2026, Reihenfolge wie geliefert); der Status ist am Code und an [roadmap.md](roadmap.md) festgemacht.

**Status:** *weitgehend* oder *abgedeckt*: für die Lehre nutzbar; *teilweise*: Grundfunktionen da, wesentliche Teile fehlen;
*Ersatz*: anderer Weg zum gleichen Ziel; *Roadmap*: geplant (Phase und Priorität in roadmap.md); *Lücke*: lehrrelevant,
aber noch nicht geplant; *nicht geplant*: außerhalb des Ziels. **Lehre RT/AT:** Bedeutung für Regelungs- und
Automatisierungstechnik im Bachelor. **Im Browser:** ob und wie es ohne Server ginge.

| Produkt | Status | In MatPerfekt | Lehre RT/AT | Im Browser |
|---|---|---|---|---|
| MATLAB | teilweise | C#-Skripte statt MATLAB-Sprache, Funktionsnamen in PascalCase (Matrix, lineare Algebra, Ode45, Fft, Interp1, Polyfit, Grafik, CSV); `.m`-Übersetzer für Lehrskripte in Arbeit | hoch | ja (Roslyn und .NET im Browser) |
| Simulink | teilweise | Modelleditor mit rund 60 Blöcken, Submodelle, Workspace-Parameter, RK4/ode45, Echtzeit und Monitor & Tune auf ESP32-S3/Arduino Mega | hoch | ja |
| 5G Toolbox | nicht geplant | – | gering | – |
| AUTOSAR Blockset | nicht geplant | – | gering | – |
| Aerospace Blockset | nicht geplant | – | gering | – |
| Aerospace Toolbox | nicht geplant | – | gering | – |
| Antenna Toolbox | nicht geplant | – | gering | – |
| Audio Toolbox | nicht geplant | – | gering | – |
| Automated Driving Toolbox | nicht geplant | – | gering | – |
| Bioinformatics Toolbox | nicht geplant | – | gering | – |
| Bluetooth Toolbox | nicht geplant | – | gering | – |
| C2000 Microcontroller Blockset | nicht geplant | Ersatz: generische Firmware für ESP32-S3 und Arduino Mega | mittel | nur über eigene Firmware |
| Communications Toolbox | nicht geplant | – | gering | – |
| Computer Vision Toolbox | nicht geplant | – | gering | – |
| Control System Toolbox | weitgehend (SISO) | Tf/Zpk/Ss, Feedback/Series/Parallel, Step/Impulse/Lsim, Bode/Margin/Allmargin/Nyquist/Nichols/Pzmap/Rlocus, StepInfo, Damp, C2d, Pade, Acker/Place, Ctrb/Obsv/Gram, Lyap/Care/Lqr, Pidtune, Pidstd, PID Tuner und SISO-Tool als Fenster, D2c, Kalman/Estim/Lqg, EKF/UKF; Ss mit mehreren Ein-/Ausgängen (Lsim, Kalman), sonst je Kanal. Offen: MIMO-Frequenzgang, `ss2ss`/`canon` | hoch | ja |
| Curve Fitting Toolbox | teilweise | Polyfit/Polyval, Interp1, Kennlinien mit Spline | mittel | ja |
| DDS Blockset | nicht geplant | – | gering | – |
| DSP HDL Toolbox | nicht geplant | – | gering | – |
| DSP System Toolbox | teilweise | FFT-Senke, diskrete Übertragungsfunktion und Zustandsraum, Filter, Fenster (Hann, Hamming), Pwelch | mittel | ja |
| Data Acquisition Toolbox | teilweise | Messen über die eigene Firmware: Analog In, Digital In, Encoder, Pulse In, Aufzeichnen mit Ringpuffer; keine fremden Messkarten | hoch | nur WebUSB/Web Serial |
| Database Toolbox | nicht geplant | – | gering | – |
| Datafeed Toolbox | nicht geplant | – | gering | – |
| Deep Learning HDL Toolbox | nicht geplant | – | gering | – |
| Deep Learning Toolbox | nicht geplant | – | gering | aufwendig |
| Econometrics Toolbox | nicht geplant | – | gering | – |
| Embedded Coder | Ersatz | Keine C-Codegenerierung (bewusst): generische Firmware führt das Modell aus, eigene C#-Blöcke laufen als Bytecode in der VM | mittel | ja, ohne Compiler |
| Financial Instruments Toolbox | nicht geplant | – | gering | – |
| Financial Toolbox | nicht geplant | – | gering | – |
| Fixed-Point Designer | nicht geplant | bewusst nicht geplant (Roadmap) | gering | – |
| Fuzzy Logic Toolbox | Roadmap | Fuzzy-Block (Mamdani), von Klaus bestätigt (Vorgabe 5), Roadmap P3 | mittel | ja |
| GPU Coder | nicht geplant | – | gering | – |
| Gauges Blockset (Discontinued) | abgedeckt | Anzeigen im Modell: Zeigerinstrument, Balken, Lampe, Zahl, Drehknopf, Schalter (BORIS-Dashboard) | mittel | ja |
| Global Optimization Toolbox | nicht geplant | – | gering | – |
| HDL Coder | nicht geplant | – | gering | – |
| HDL Verifier | nicht geplant | – | gering | – |
| Image Acquisition Toolbox | nicht geplant | – | gering | – |
| Image Processing Toolbox | nicht geplant | – | gering | – |
| Industrial Communication Toolbox | nicht geplant | OPC UA/Modbus: keine Feldbusse (Klaus, Vorgabe 5); im Browser nur über ein Gateway | mittel | nur mit Gateway |
| Instrument Control Toolbox | teilweise | Web Serial/WebUSB zur eigenen Firmware; keine VISA-/GPIB-Geräte | mittel | nur WebUSB/Web Serial |
| LTE Toolbox | nicht geplant | – | gering | – |
| MATLAB Coder | Ersatz | wie Embedded Coder: Ausführung statt Codegenerierung | gering | – |
| MATLAB Compiler | Ersatz | MatPerfekt ist selbst eine Web-App; Teilen per Link (Roadmap P2, Vorgabe 7) | gering | ja |
| MATLAB Compiler SDK | nicht geplant | – | gering | – |
| MATLAB Copilot | nicht geplant | – | gering | – |
| MATLAB Report Generator | Roadmap | Export als HTML/PDF-Bericht (`publish`), Live-Skripte `*.mplive.md` (Roadmap P2) | mittel | ja |
| MATLAB Test | Ersatz | Projektintern: Doku-Beispiele sind Tests; für Studierende Aufgaben mit automatischer Prüfung (Roadmap P2) | mittel | ja |
| Mapping Toolbox | nicht geplant | – | gering | – |
| Medical Imaging Toolbox | nicht geplant | – | gering | – |
| Mixed-Signal Blockset | nicht geplant | – | gering | – |
| Model Predictive Control Toolbox | vorhanden (Kern) | MPC mit Beschränkungen (Eingrößenfall), eigener QP-Löser `Quadprog`, Block „MPC-Regler“ und App „MPC Designer“ (8.12.2026, `docs/mpc.md`) | mittel bis hoch (Master) | ja (kleine QP-Löser reichen) |
| Model-Based Calibration Toolbox | nicht geplant | – | gering | – |
| Motor Control Blockset | Roadmap | kausaler Streckenblock DC-Motor (Vorgabe 5), PWM, Encoder, Servo schon vorhanden | mittel | ja |
| Navigation Toolbox | nicht geplant | – | gering | – |
| Optimization Toolbox | Roadmap | `fzero`, `fminsearch`, `integral` (Phase 4, P2); Ident nutzt intern Levenberg-Marquardt | mittel | ja |
| Parallel Computing Toolbox | nicht geplant | Simulation läuft im Web Worker; Parameterstudien nacheinander | gering | eingeschränkt (Worker) |
| Partial Differential Equation Toolbox | nicht geplant | – | gering | – |
| Phased Array System Toolbox | nicht geplant | – | gering | – |
| Point Cloud Toolbox | nicht geplant | – | gering | – |
| Powertrain Blockset | nicht geplant | – | gering | – |
| Predictive Maintenance Toolbox | nicht geplant | – | gering | – |
| RF Blockset | nicht geplant | – | gering | – |
| RF PCB Toolbox | nicht geplant | – | gering | – |
| RF Toolbox | nicht geplant | – | gering | – |
| ROS Toolbox | nicht geplant | – | gering | – |
| Radar Toolbox | nicht geplant | – | gering | – |
| Raspberry Pi Blockset | nicht geplant | Ersatz für Hardware im Labor: ESP32-S3, Arduino Mega, STM32 (Roadmap) | mittel | – |
| Reinforcement Learning Toolbox | nicht geplant | – | gering | aufwendig |
| Requirements Toolbox | nicht geplant | bewusst nicht geplant (Roadmap) | gering | – |
| Risk Management Toolbox | nicht geplant | – | gering | – |
| Robotics System Toolbox | nicht geplant | – | gering | – |
| Robust Control Toolbox | Roadmap | `norm` (H2/H∞), `loopsens`, `ureal`-light (Phase 2, P3); Sigma vorhanden | mittel | ja |
| STM32 Microcontroller Blockset | Roadmap | Firmware für ein STM32G431-Board (HSOS_MiniG431, WeAct G431 Core) über USB-FS, gleiches Protokoll, Flashen aus der App per USB-DFU (Vorgabe 3, Phase 6, P2) | hoch | WebUSB |
| Satellite Communications Toolbox | nicht geplant | – | gering | – |
| Sensor Fusion and Tracking Toolbox | Lehrkern | Seit 8.12.2026: KalmanFilter/EKF/UKF mit Predict/Correct, ComplementaryFilter, ImuFilter (Quaternion), Blöcke „Kalman-Filter“ und „Beobachter (Luenberger)“ (docs/zustandsschaetzung.md); ohne Radar/Mehrziel-Tracking, ohne Magnetometer (AHRS) | mittel | ja |
| SerDes Toolbox | nicht geplant | – | gering | – |
| Signal Integrity Toolbox | nicht geplant | – | gering | – |
| Signal Processing Toolbox | teilweise | Fft/Ifft, Filter, Hann/Hamming, Pwelch, Xcorr, Rauschquelle, Spektrum am Scope | mittel | ja |
| SimBiology | nicht geplant | – | gering | – |
| SimEvents | nicht geplant | – | gering | – |
| Simscape | Roadmap | Phase 8 (8.12.2026): akausaler Kern (DAE, Index-Reduktion, BDF); bis dahin kausale Streckenblöcke (DC-Motor, Feder-Masse-Dämpfer, Wärmestrecke), Tank/Füllstand als Beispiel | hoch (Landmaschinen, Formula Student) | ja |
| Simscape Battery | nicht geplant | – | gering | – |
| Simscape Driveline | teilweise | seit 8.12.2026: Kupplung, Bremse, Schaltgetriebe, Differential, Reifen (Magic Formula), Fahrzeug längs, Verbrennungs- und Elektromotor (`docs/physik.md`) | hoch (Landmaschinen, Formula Student) | ja |
| Simscape Electrical | Roadmap | Phase 8, Grundlagen Elektrik; bis dahin kausale Streckenblöcke (DC-Motor) | mittel | ja |
| Simscape Electronics (Transitioned) | nicht geplant | – | gering | – |
| Simscape Fluids | teilweise | seit 8.12.2026 Hydraulik (isotherm): Pumpe, Motor, Blenden, Leitung, Volumen, DBV, Rückschlag- und 4/3-Wegeventil, Zylinder (`docs/physik.md`); Füllstand-/Tankstrecke als Beispielmodell | hoch (Landmaschinen) | ja |
| Simscape Multibody | teilweise | seit 8.12.2026: Baumstrukturen mit Dreh- und Schubgelenken, Körper, Sensoren, 3D-Ansicht; noch keine geschlossenen Ketten, kein CAD-Import | hoch (Landmaschinen, Formula Student) | aufwendig |
| Simulink 3D Animation | teilweise | 2D-Animationsfläche (`Scene`, Tutorials); 3D-Grafik P3 | gering | ja (Canvas) |
| Simulink Check | nicht geplant | – | gering | – |
| Simulink Code Inspector | nicht geplant | – | gering | – |
| Simulink Coder | Ersatz | generische Firmware statt Codegenerierung | mittel | ja, ohne Compiler |
| Simulink Compiler | nicht geplant | – | gering | – |
| Simulink Control Design | teilweise | Linearize/Linmod am Modell, PID Tuner und SISO-Tool übernehmen Regler in den Block; Bode-Plotter am Modell (Roadmap P2), Arbeitspunkt `trim`/`findop` (P2) | hoch | ja |
| Simulink Copilot | nicht geplant | – | gering | – |
| Simulink Coverage | nicht geplant | – | gering | – |
| Simulink Design Optimization | Roadmap | Parameteroptimierung nach Gütekriterium ISE/ITAE (BORIS, P2), braucht `fminsearch` | mittel | ja |
| Simulink Design Verifier | nicht geplant | – | gering | – |
| Simulink Desktop Real-Time | teilweise | Echtzeit-Modus im Browser und Lauf auf dem Gerät (ESP32-S3, Mega) mit Monitor & Tune | hoch | ja (Gerät über USB) |
| Simulink FMU Builder | nicht geplant | – | gering | – |
| Simulink Fault Analyzer | nicht geplant | – | gering | – |
| Simulink PLC Coder | Lücke | kein IEC-61131-Export | mittel (Automatisierung) | Export als Text möglich |
| Simulink Real-Time | teilweise | Modell läuft auf dem Mikrocontroller (generische Firmware), Monitor & Tune über USB | hoch | ja |
| Simulink Report Generator | Roadmap | wie MATLAB Report Generator | gering | ja |
| Simulink Test | nicht geplant | – | gering | – |
| Simulink Variant Manager | nicht geplant | – | gering | – |
| SoC Blockset | nicht geplant | – | gering | – |
| Spreadsheet Link | teilweise | CSV lesen/schreiben (Readtable, Writetable, Readmatrix), Kennlinien aus Excel einfügen; kein `.xlsx` | gering | ja |
| Stateflow | Roadmap | Zustandsautomaten-Block, auch auf der Firmware (Vorgabe 5, Roadmap P3) | hoch (Automatisierung) | ja |
| Statistics and Machine Learning Toolbox | teilweise | Mean, Median, Std, Var, Statistik der Messlinien | gering | ja |
| Symbolic Math Toolbox | nicht geplant | kein symbolisches Rechnen (Klaus, Vorgabe 5) | mittel | aufwendig |
| System Composer | nicht geplant | – | gering | – |
| System Identification Toolbox | weitgehend | Lehrkern seit 8.12.2026: IdData (Detrend, Idfilt, Resample, Merge), Idinput, Impulseest/Spa/Etfe/Cra, Arx/Armax/Oe/Bj/N4sid/Ssest/Tfest/Procest (T_E/T_B)/Greyest, RecursiveArx, Predict/Compare/Resid/Aic/Fpe/Present, Fenster „Systemidentifikation“; Zahlen wie MATLAB R2025b (docs/systemidentifikation.md). Fehlt: nichtlineare Modelle (nlarx, Hammerstein-Wiener), MIMO | hoch | ja |
| Text Analytics Toolbox | nicht geplant | – | gering | – |
| UAV Toolbox | nicht geplant | – | gering | – |
| Vehicle Dynamics Blockset | nicht geplant | – | gering | – |
| Vehicle Network Toolbox | Roadmap | Phase 8: CAN über CANable (slcan/gs_usb), DBC-Import, Empfangs-/Sendeblöcke, Trace; CAN FD vorgesehen | hoch (Formula Student) | ja (WebUSB/Web Serial) |
| Vision HDL Toolbox | nicht geplant | – | gering | – |
| Visual Inspection Toolbox | nicht geplant | – | gering | – |
| WLAN Toolbox | nicht geplant | – | gering | – |
| Wavelet Toolbox | nicht geplant | – | gering | – |
| Wireless HDL Toolbox | nicht geplant | – | gering | – |
| Wireless Network Toolbox | nicht geplant | – | gering | – |
| Wireless Testbench | nicht geplant | – | gering | – |

Zählung (8.12.2026): nicht geplant 83, Roadmap 16, teilweise 15, Ersatz 5, Lücke 1, weitgehend (SISO) 1, abgedeckt 1.

## Vorschlag: Lücken mit hoher Lehrrelevanz

Vorschlag vom 7.12.2026. Seit 8.12.2026 in der Roadmap: Punkt 1 (erweitert auf den Lehrkern der Toolbox), 2 (als Sensorfusion & Zustandsschätzung) und 5 (MPC); dazu Phase 8 Simscape & CAN.

1. **Systemidentifikation fertigstellen** (vorgezogen, Klaus 7.12.2026): Arx, Ssest und das Fenster „Systemidentifikation“
   mit Messdaten aus Scope/Aufzeichnung oder CSV, Modellvergleich mit Fit in %, Übernahme als Block.
2. **Zustandsbeobachter und Kalman-Filter** (`kalman`, `lqe`, `estim`, Block „Beobachter“): Standard in Regelungstechnik 2,
   passt zu Lqr/Place, die es schon gibt.
3. **Stateflow-Teilmenge** (Zustandsautomaten-Block, auch auf dem Gerät): für Ablaufsteuerungen in der Automatisierungstechnik;
   steht als P3 in der Roadmap, sollte für AT früher kommen.
4. **Optimierung** (`fminsearch`, `fzero`) und darauf **Parameteroptimierung nach ISE/ITAE** (Design Optimization).
5. **Modellprädiktive Regelung light** (lineares MPC mit Beschränkungen, kleiner QP-Löser) für Master-Veranstaltungen.
6. **PLC-Export** (Structured Text nach IEC 61131-3 für einfache Regler und Automaten) als Brücke zur SPS-Praxis.
7. **STM32-Firmware** (STM32G431-Board), schon geplant: zweite Laborplattform neben ESP32-S3 und Arduino Mega.
