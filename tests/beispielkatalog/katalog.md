# Beispielkatalog: MATLAB-Beispiele aus dem Netz als Testfälle

Gesammelt am 7.12.2026: frei auffindbare MATLAB-Beispiele aus fünf Fachgebieten, möglichst mit Referenzlösung. Sie prüfen
die Skript-API gegen fremde, unabhängige Zahlen und dienen dem .m→C#-Übersetzer als Korpus typischer Lehrskripte.

| Datei | Inhalt |
|---|---|
| `katalog.md` | diese Übersicht: je Beispiel Quelle, Funktionen, Lösung, Lizenz, Eignung, Zahl der Testfälle |
| `recherche/*.md` | die Einträge im Detail: Aufgabe, Eingaben, Sollwerte der Quelle, Lizenzbewertung, weitere Fundstellen |
| `dotnet/MatPerfekt.Tests/BeispielkatalogTests.cs` | Gerüst: Vergleich gegen den Sollwert der Quelle und gegen MATLAB, Bericht |
| `dotnet/MatPerfekt.Tests/Beispielkatalog.<Gebiet>.cs` | die Fälle (Kennung, Quelle, Rechnung in MatPerfekt, Sollwert, Toleranz) |
| `bk_<gebiet>.m`, `beispielkatalog.m` | dieselben Kennungen in MATLAB; `beispielkatalog` schreibt `matlab_ergebnisse.json` |
| `private/` | Hilfsfunktionen für die m-Files (aus `tests/matlab-vergleich/matlab_vergleich.m`) |

## Ablauf

1. `dotnet test dotnet/MatPerfekt.Tests --filter BeispielkatalogTests` prüft jeden Fall gegen den Sollwert seiner Quelle
   (`GleichWieQuelle`). Toleranz nach den abgedruckten Stellen, meist 4 bis 5 Stellen.
2. In MATLAB mit Control System Toolbox in diesen Ordner wechseln und `beispielkatalog` ausführen. Dann prüft
   `GleichWieMatlab` zusätzlich gegen MATLAB in voller Genauigkeit (ohne die Datei bestehen diese Fälle ohne Prüfung).
3. `Bericht` schreibt `bericht.md`: je Fall das Ergebnis gegen Quelle und gegen MATLAB.

Ein Sollwert mit „nachgerechnet“ (`Herkunft.Nachgerechnet`) steht nicht auf der Quellseite, sondern wurde mit NumPy,
SciPy oder python-control gerechnet, weil die Quelle nur ein Bild oder eine qualitative Aussage zeigt. Diese Werte ersetzt
der MATLAB-Lauf als eigentliche Referenz. Fälle mit `Info: true` werden nur berichtet (proprietäre Verfahren wie
`pidtune`, bekannte Abweichungen unten).

## Lizenz

Das Repository steht unter EUPL-1.2. Übernommen sind deshalb nur **Fakten**: Eingabedaten und Zahlenergebnisse, die
Rechnungen sind in C# und MATLAB neu geschrieben. Kein Code aus MathWorks-Doku, Octave (GPLv3), Rosetta Code (GFDL 1.2),
MIT OCW (CC BY-NC-SA) oder Hochschulskripten (meist ohne Lizenz) ist kopiert. Die NIST-StRD-Daten sind gemeinfrei.
Als Code übernehmbar wären (noch nicht ausgewertet, siehe `recherche/sammlungen.md`): Sable/matlab-tests (Apache-2.0),
TheAlgorithms/MATLAB-Octave (MIT), Software-Carpentry matlab-novice-inflammation (MIT/CC BY 4.0),
aras-labs/Modern_Control (MIT). MATLAB Cody ist laut Nutzungsbedingungen ausgeschlossen.

## Stand

- 462 Fälle: Regelungstechnik 147, Numerik 96, Signal/Statistik 89, Mechanik/E-Technik 80, Grundkurse 50.
  Davon haben 460 einen Sollwert, gut 60 % direkt von der Quelle.
- Alle Fälle bestehen gegen die Quelle.
- MATLAB R2025b Update 4 (Control, Signal, Optimization, System Identification) hat alle 462 Aufgaben gerechnet
  (`matlab_ergebnisse.json`, 8.12.2026): 446 gleich, 16 nur Info. Die Info-Fälle sind die Abweichungen unten, MATLAB bestätigt
  dort jeweils den Sollwert der Quelle (z. B. Überschwingen 8.0966 % statt 7.39 %, Ausregelzeit 0.65 s an Abtastzeitpunkten).
  margin/allmargin vergleichen gegen MATLAB mit 1e-3, weil MATLAB selbst nur auf etwa 1e-4 genau rechnet.
- Gegenprobe mit GNU Octave 8.4 (control 3.6, signal): `octave_ergebnisse.json`. Von 462 Aufgaben rechnet Octave 415
  (es fehlen stepinfo, pidtune, allmargin, InputDelay, count u. a.), davon stimmen 404 mit MatPerfekt überein. Die übrigen
  11 sind Octave-Eigenheiten: `rlocus(sys, k)` gibt in Octave die ganze Kurve zurück, `cov(a, b)` rechnet dort anders,
  `margin` gibt die Phasenreserve modulo 360°, `\` liefert bei Rangdefizit die Minimum-Norm-Lösung statt der Basislösung,
  `periodogram` skaliert anders (1.62 statt 1.1879 laut MATLAB-Doku).
- 203 Fundstellen im Katalog: 152 sofort testbar (A), 48 brauchen eine fehlende Funktion (B), 3 ungeeignet (C).

### Gefundene Abweichungen in MatPerfekt (als `Info` markiert, Kommentar `ABWEICHUNG` im Code)

| Kennung | Befund | Einschätzung |
|---|---|---|
| `sig.nist.filip.b` | `Polyfit` 10. Grades auf NIST Filip liefert eine ganz andere Lösung (β10 ≈ 2.9e-6 statt −4.03e-5) | Fehler: `LeastSquares` schneidet bei cond ≈ 1.8e15 den Rang ab; MATLAB (QR ohne Rangschnitt) trifft 7 Stellen |
| `rt.ctm.digital.c2d.F/G`, `rt.tuwien.ue2.phi/gamma` | `C2d` auf ein `Ss` gibt ein `Tf` zurück, die Zustandskoordinaten gehen verloren | Fehler: `sys is Ss ? d : d.ToTf()` hat den Typ `Tf` |
| `rt.ctm.motor2.ss.k` | `Place` meldet „nicht steuerbar“ beim steifen Gleichstrommotor (R/L ≈ 1.45e6) | Robustheit: Steuerbarkeitstest zu streng bei schlechter Skalierung |
| `rt.ctm.motor.pid.pid_100_1_1.stepinfo` | Überschwingen 7.39 % statt 8.10 % | Zeitraster bei langer Simulationsdauer (166 s) zu grob für die frühe Spitze |
| `rt.ctm.digital.stepinfo` | diskrete Ausregelzeit 0.612 statt 0.65 s | Konvention: MatPerfekt interpoliert zwischen Abtastwerten |
| `rt.mw.pidtune.*` | PIDF: Tf 0.066 statt 0.00875, PI leicht anders | eigenes Verfahren, MATLAB legt seins nicht offen; Tf fest Td/10 |
| `num.ncm.flamme.ode15s.schritte` | 187 statt 140 Schritte | Schrittweitensteuerung, Endwert stimmt |

### Fehlende Funktionen (Beispiele, die deshalb weggelassen sind)

| Funktion | Beispiele |
|---|---|
| ode45/ode23 mit Events | 5 |
| spline/ppval | 3 |
| fzero | 3 |
| fminsearch, fminbnd, integral | je 2 |
| tinv | 2 |
| fsolve, cumtrapz, polyder, polyint, eig(K,M), bvp4c/bvp5c, butter, freqz/filtfilt, conv2, residuez, mode, quantile/prctile, histcounts, normpdf/normcdf/erf, regress, skewness + MATLAB-kompatibles randn, c2d mit gebrochener Totzeit, Thiran, PID2 in pidtune | je 1 |

Ersatzweise nachgebildet (in C# aus vorhandenen Funktionen, im m-File die echte MATLAB-Funktion): conv 'same', deconv,
cconv, movmean, fftshift, hilbert, periodogram, rms, downsample, detrend, cov, corrcoef, xcov, vander, kalman (über Lqe),
Fixpunkt-/Lehrverfahren (Bisektion, Newton, Sekante, Jacobi, RK4, Simpson, quadtx, Hailstone, Horner, Project Euler).

## Übersicht

Spalte „Testfälle“: Zahl der Kennungen mit dieser Quelle („–“: keine prüfbaren Zahlen oder Funktion fehlt).

### Regelungstechnik

Details: [recherche/regelungstechnik.md](recherche/regelungstechnik.md)

| Beispiel | Quelle | Funktionen | Lösung | Lizenz | Eignung | Testfälle |
|---|---|---|---|---|---|---|
| CTM Cruise Control – PI-Regler | [ece.ualberta.ca](https://www.ece.ualberta.ca/~tchen/ctm/examples/cruise/ccPID.html) | Tf, Feedback, Step, StepInfo, Dcgain | teilweise | nur Fakten | A | 2 |
| CTM Cruise Control – Zustandsregler mit Vorfilter | [ece.ualberta.ca](https://www.ece.ualberta.ca/~tchen/ctm/examples/cruise/ccSS.html) | Ss, Place, Step | teilweise | nur Fakten | A | 2 |
| CTM Cruise Control – digitaler Entwurf (c2d) | [ece.ualberta.ca](https://www.ece.ualberta.ca/~tchen/ctm/examples/cruise/digCCRL.html) | C2d, Rlocus | ja | nur Fakten | A | 2 |
| CTM DC-Motor Drehzahl – PID-Entwurf | [ece.ualberta.ca](https://www.ece.ualberta.ca/~tchen/ctm/examples/motor/PID2.html) | Tf, Feedback, Step, StepInfo | teilweise | nur Fakten | A | 5 |
| CTM DC-Motor Drehzahl – Wurzelortskurve und Lag-Glied | [ece.ualberta.ca](https://www.ece.ualberta.ca/~tchen/ctm/examples/motor/rlocus2.html) | Rlocus, Feedback, Step, StepInfo | ja | nur Fakten | A | 4 |
| CTM DC-Motor Drehzahl – Frequenzgangentwurf | [ece.ualberta.ca](https://www.ece.ualberta.ca/~tchen/ctm/examples/motor/freq2.html) | Bode, Margin, Feedback, StepInfo | teilweise | nur Fakten | A | 4 |
| CTM DC-Motor Drehzahl – Zustandsregler | [ece.ualberta.ca](https://www.ece.ualberta.ca/~tchen/ctm/examples/motor/ss2.html) | Ss, Place, Step | nein | nur Fakten | A | 1 |
| CTM DC-Motor Drehzahl – digitale PID-Regelung (c2d) | [ece.ualberta.ca](https://www.ece.ualberta.ca/~tchen/ctm/examples/motor/digital.html) | C2d, Feedback, Step | ja | nur Fakten | A | 2 |
| CTM DC-Motor Position – digitaler Entwurf T=1 ms | [ece.ualberta.ca](https://www.ece.ualberta.ca/~tchen/ctm/examples/motor2/digital.html) | C2d, Rlocus, Feedback, StepInfo | ja | nur Fakten | A | 2 |
| CTM DC-Motor Position – Zustandsregler (steif) | [ece.ualberta.ca](https://www.ece.ualberta.ca/~tchen/ctm/examples/motor2/ss2.html) | Place, Ss, Step | nein | nur Fakten | A | 1 |
| CTM Inverses Pendel – LQR und Beobachter | [ece.ualberta.ca](https://www.ece.ualberta.ca/~tchen/ctm/examples/pend/invSS.html) | Ss, Eig, Lqr, Place, Step | ja | nur Fakten | A | 6 |
| CTM Ball & Beam – Polvorgabe | [ece.ualberta.ca](https://www.ece.ualberta.ca/~tchen/ctm/examples/ball/bbSS.html) | Place, Ss, Step | ja | nur Fakten | A | 2 |
| CTM Flugzeug-Nickwinkel – LQR mit Vorfilter | [ece.ualberta.ca](https://www.ece.ualberta.ca/~tchen/ctm/examples/pitch/SSpitch.html) | Lqr, Ctrb/Obsv (Rang 3), Step, StepInfo | teilweise | nur Fakten | A | 6 |
| CTM PID-Tutorial – Feder-Masse-Dämpfer | [ece.ualberta.ca](https://www.ece.ualberta.ca/~tchen/ctm/PID/PID.html) | Tf, Feedback, Step, StepInfo | teilweise | nur Fakten | A | 6 |
| CTM Digital-Tutorial – c2d Übertragungsfunktion und Zustandsraum | [ece.ualberta.ca](https://www.ece.ualberta.ca/~tchen/ctm/digital/digital.html) | C2d, Ss, Step (diskret), Pzmap/Damp, Rlocus | ja | nur Fakten | A | 7 |
| CTM Zustandsraum-Tutorial – Magnetschwebekugel | [ece.ualberta.ca](https://www.ece.ualberta.ca/~tchen/ctm/state/state.html) | Eig, Place, Ss, Lsim (mit Anfangswert) | teilweise | nur Fakten | A | 6 |
| CTM Frequenzgang-Tutorial – Phasenreserve, Bandbreite | [ece.ualberta.ca](https://www.ece.ualberta.ca/~tchen/ctm/freq/freq.html) | Bode, Margin, Bandwidth (fehlt ggf.) | teilweise | nur Fakten | A | 3 |
| lqr – Wagen-Pendel-Modell | [mathworks.com](https://www.mathworks.com/help/control/ref/lti.lqr.html) | Lqr | ja | nur Fakten | A | 3 |
| care – Riccati-Gleichung | [mathworks.com](https://www.mathworks.com/help/control/ref/care.html) | Care | ja | nur Fakten | A | 3 |
| place – Beispiele inkl. komplexer Pole und Beobachter | [mathworks.com](https://www.mathworks.com/help/control/ref/place.html) | Place, Ss, StepInfo | teilweise | nur Fakten | A | 6 |
| pidtune – Strecke 1/(s+1)³ | [mathworks.com](https://www.mathworks.com/help/control/ug/pid-controller-design-at-the-command-line.html) | Pidtune, Zpk, Margin | ja | nur Fakten | A | 5 |
| allmargin – Totzeitreserve | [mathworks.com](https://www.mathworks.com/help/control/ref/dynamicsystem.allmargin.html) | Allmargin, Margin | ja | nur Fakten | A | 2 |
| pade – Padé-Approximation der Totzeit | [mathworks.com](https://www.mathworks.com/help/control/ref/dynamicsystem.pade.html) | Pade, Tf | ja | nur Fakten | A | 6 |
| Totzeit im geschlossenen Kreis (Padé) | [mathworks.com](https://www.mathworks.com/help/control/ug/time-delay-approximation-in-continuous-time-closed-loop-model.html) | Pade, Feedback, Step, Bode, Pole | teilweise | nur Fakten | A | 2 |
| Smith-Prädiktor (lange Totzeit) | [mathworks.com](https://www.mathworks.com/help/control/ug/control-of-processes-with-long-dead-time-the-smith-predictor.html) | Pidtune, Feedback (mit Totzeit), Step, Pade | teilweise | nur Fakten | B | 2 |
| kalman – stationäres Kalman-Filter (diskret) | [mathworks.com](https://www.mathworks.com/help/control/ref/kalman.html) | Kalman, Dare | ja | nur Fakten | B | 2 |
| rlocus – Pole und Verstärkungen | [mathworks.com](https://www.mathworks.com/help/control/ref/dynamicsystem.rlocus.html) | Rlocus, Roots | teilweise | nur Fakten | A | 4 |
| zpk – Darstellung und Konversion | [mathworks.com](https://www.mathworks.com/help/control/ref/zpk.html) | Zpk, Tf | ja | nur Fakten | A | 4 |
| c2d mit gebrochener Totzeit | [mathworks.com](https://www.mathworks.com/help/control/ref/dynamicsystem.c2d.html) | C2d (mit Totzeit), Tf | ja | nur Fakten | B | 1 |
| UVic ELEC 360 – Lead-Kompensator per Bode (MATLAB-Sitzungsprotokoll) | [ece.uvic.ca](https://www.ece.uvic.ca/~panagath/ELEC360/compensat/lead_c.out) | Tf, Margin, Feedback, Pole, Damp | ja | nur Fakten | A | 7 |
| UVic ELEC 360 – Lag-Kompensator per Bode | [ece.uvic.ca](https://www.ece.uvic.ca/~panagath/ELEC360/compensat/lag_c.out) | Margin, Feedback, Pole | ja | nur Fakten | A | 4 |
| MIT OCW 16.30 – LQR von Hand und mit lqr | [ocw.mit.edu](https://ocw.mit.edu/courses/16-30-feedback-control-systems-fall-2010/c2c336c787d150d55873a98dfbd75e0f_MIT16_30F10_rec07.pdf) | Lqr, Care, Ctrb, Obsv, Rank | ja | nur Fakten | A | 4 |
| TU Wien Automatisierung – Klausurlösung Zustandsregler | [acin.tuwien.ac.at](https://www.acin.tuwien.ac.at/file/teaching/bachelor/automatisierung/klausuren/201106_Loesungen.pdf) | Place, Obsv, Rank, Dcgain | ja | nur Fakten | A | 4 |
| TU Graz Skriptum RT2 – Polvorgabe per Diophantischer Gleichung | [tugraz.at](https://www.tugraz.at/fileadmin/user_upload/Institute/IRT/Aufgabensammlung/Regelungstechnik_II/Regelungstechnik_2_SS2023.pdf) | Conv, Mldivide, Feedback, Pole | ja | nur Fakten | A | 4 |
| TU Graz Skriptum RT2 – Frequenzkennlinienverfahren mit Lead-Glied | [tugraz.at](https://www.tugraz.at/fileadmin/user_upload/Institute/IRT/Aufgabensammlung/Regelungstechnik_II/Regelungstechnik_2_SS2023.pdf) | Margin, Feedback, StepInfo | ja | nur Fakten | A | 4 |
| Uni Freiburg Systemtheorie – Übung 11, Wagen-Pendel mit place | [imtek.uni-freiburg.de](https://www.imtek.uni-freiburg.de/data/lehrstuehle/systemtheorie/dokumente/lehre/systemtheorie-und-regelungstechnik/exercise11.pdf) | Ctrb, Rank, Place, Lsim mit Anfangswert, (Simulink) | nein | nur Fakten | A | 2 |
| TU Wien Fachvertiefung UE2 – Euler vs. ode45 vs. step vs. c2d | [acin.tuwien.ac.at](https://www.acin.tuwien.ac.at/file/teaching/bachelor/fachvertiefung/Uebung/SS22/FachvertiefungUE2_Systemanalyse_mit_MatlabSimulink.pdf) | Ode45, Step, C2d, Conv, Roots, Poly | nein | nur Fakten | A | 4 |
| Hiroshima Univ. (Saeki) – Modern Control mit MATLAB | [home.hiroshima-u.ac.jp](https://home.hiroshima-u.ac.jp/saeki/Appendix/ModernControl_Matlab.pdf) | Place, Lqr, Kalman/Lqe, Lsim | teilweise | nur Fakten | A | 5 |
| TU Ilmenau – Übungsklausur Digitale Regelung | [tu-ilmenau.de](https://www.tu-ilmenau.de/fileadmin/Bereiche/IA/regelungstechnik/lehre/Digitale_Regelung/UK/dr-uebungsklausur-01.pdf) | Place/Acker (Pole bei 0), Ss, Tf2ss | nein | nur Fakten | A | 2 |
| Octave margin – kontinuierlich und diskret | [raw.githubusercontent.com](https://raw.githubusercontent.com/gnu-octave/pkg-control/main/inst/margin.m) | Margin, C2d | ja | nur Fakten | A | 2 |
| Octave care/dare – Riccati-Referenzwerte | [raw.githubusercontent.com](https://raw.githubusercontent.com/gnu-octave/pkg-control/main/inst/care.m) | Care, Dare | ja | nur Fakten | A | 6 |
| Octave place / kalman – Kurztests | [raw.githubusercontent.com](https://raw.githubusercontent.com/gnu-octave/pkg-control/main/inst/place.m) | Place, Kalman | ja | nur Fakten | A | 2 |

### Numerik und lineare Algebra

Details: [recherche/numerik.md](recherche/numerik.md)

| Beispiel | Quelle | Funktionen | Lösung | Lizenz | Eignung | Testfälle |
|---|---|---|---|---|---|---|
| fzero – Doku-Beispiele (MathWorks) | [mathworks.com](https://www.mathworks.com/help/matlab/ref/fzero.html) | fzero, optimset | ja | nur Fakten | B | – |
| fzero – Octave-Testsuite | [raw.githubusercontent.com](https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/optimization/fzero.m) | fzero | ja | nur Fakten | B | – |
| √2 mit Bisektion, Newton, Sekante (Moler NCM Kap. 4) | [mathworks.com](https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/zeros.pdf) | nur Schleifen/Arithmetik (eigene Implementierung im Skript) | ja | nur Fakten | A | 4 |
| fzerotx / fmintx (Moler NCM Kap. 4) | [mathworks.com](https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/zeros.pdf) | besselj, humps, fzerotx/fmintx (NCM-Toolbox) | teilweise | nur Fakten | B | 4 |
| Newton/Sekante/Newton in R² (Grüne, Skript Uni Bayreuth) | [num.math.uni-bayreuth.de](https://num.math.uni-bayreuth.de/de/team/lars-gruene/skripten/num_ing/num_nat_ing_1.pdf) | Arithmetik, Backslash (für 2D-Newton) | ja | nur Fakten | A | 9 |
| fminsearch – Doku-Beispiele (MathWorks) | [mathworks.com](https://mathworks.com/help/matlab/ref/fminsearch.html) | fminsearch, optimset | ja | nur Fakten | B | – |
| fminsearch – Octave-Testsuite | [raw.githubusercontent.com](https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/optimization/fminsearch.m) | fminsearch, optimset | ja | nur Fakten | B | – |
| fminbnd – Doku-Beispiele (MathWorks) | [mathworks.com](https://www.mathworks.com/help/matlab/ref/fminbnd.html) | fminbnd, optimset | ja | nur Fakten | B | – |
| fsolve – Doku-Beispiele (Optimization Toolbox) | [mathworks.com](https://www.mathworks.com/help/optim/ug/fsolve.html) | fsolve, optimoptions | ja | nur Fakten | B | – |
| LU mit Pivotisierung, 3×3 (Moler NCM Kap. 2) | [mathworks.com](https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/lu.pdf) | lu, mldivide (Überschneidung mit vorhandenen lu-/mldivide-Doku-Beispie… | ja | nur Fakten | A | 11 |
| Konditionszahl und schlecht gestellte Systeme (Moler NCM Kap. 2) | [mathworks.com](https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/lu.pdf) | mldivide, norm, cond | ja | nur Fakten | A | 11 |
| PageRank, 6 Seiten (Moler NCM Kap. 2) | [mathworks.com](https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/lu.pdf) | sparse, eye, mldivide (bzw. eig) | teilweise | nur Fakten | A | 11 |
| Zensus-Fit mit QR, Rangdefizit, pinv (Moler NCM Kap. 5) | [mathworks.com](https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/leastsquares.pdf) | qr, mldivide, pinv, norm | ja | nur Fakten | A | 7 |
| Vandermonde-Interpolation (Moler NCM Kap. 3) | [mathworks.com](https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/interp.pdf) | vander, mldivide (alternativ polyfit(x,y,3)) | ja | nur Fakten | A | 3 |
| Cholesky-Zerlegung (Rosetta Code) | [rosettacode.org](https://rosettacode.org/wiki/Cholesky_decomposition) | chol(A,'lower') (Überschneidung mit vorhandenem chol-Doku-Beispiel, an… | ja | nur Fakten | A | – |
| LU-Zerlegung (Rosetta Code) | [rosettacode.org](https://rosettacode.org/wiki/LU_decomposition) | lu | ja | nur Fakten | A | – |
| QR-Zerlegung und Polynom-Regression (Rosetta Code) | [rosettacode.org](https://rosettacode.org/wiki/QR_decomposition) | qr, mldivide | ja | nur Fakten | A | – |
| Polynom-Regression mit polyfit (Rosetta Code) | [rosettacode.org](https://rosettacode.org/wiki/Polynomial_regression) | polyfit (Überschneidung mit vorhandenem polyfit-Beispiel) | ja | nur Fakten | A | 1 |
| Gauß-Elimination 6×6 (Rosetta Code) | [rosettacode.org](https://rosettacode.org/wiki/Gaussian_elimination) | mldivide | ja | nur Fakten | A | 2 |
| Cramersche Regel 4×4 (Rosetta Code) | [rosettacode.org](https://rosettacode.org/wiki/Cramer%27s_rule) | det, mldivide | ja | nur Fakten | A | – |
| Gauß-Elimination und Jacobi-Iteration (Grüne, Uni Bayreuth) | [num.math.uni-bayreuth.de](https://num.math.uni-bayreuth.de/de/team/lars-gruene/skripten/num_ing/num_nat_ing_1.pdf) | mldivide, diag, Schleife | ja | nur Fakten | A | 9 |
| kron – Doku-Beispiele (MathWorks) | [mathworks.com](https://www.mathworks.com/help/matlab/ref/kron.html) | kron, eye, ones (speye/sparse/spy für Bsp. 3) | ja | nur Fakten | A | 3 |
| cross – Doku-Beispiele (MathWorks) | [mathworks.com](https://www.mathworks.com/help/matlab/ref/cross.html) | cross, dot | ja | nur Fakten | A | 3 |
| Spline-Extrapolation Zensus (MathWorks spline-Doku) | [mathworks.com](https://www.mathworks.com/help/matlab/ref/spline.html) | spline | ja | nur Fakten | B | – |
| spline/pchip – Octave-Testsuite | [raw.githubusercontent.com](https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/polynomial/spline.m) | spline, pchip, ppval | ja | nur Fakten | B | 2 |
| Diskrete Quadratur: Trapez vs. Spline vs. pchip (Moler NCM Kap. 6) | [mathworks.com](https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/quad.pdf) | trapz, spline/pchip + Integration (z. B. polyint über pp oder feines G… | ja | nur Fakten | A | 6 |
| pchip-Steigungen (Moler NCM Kap. 3) | [mathworks.com](https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/interp.pdf) | interp1 (pchip), spline | nein | nur Fakten | A | 3 |
| integral – Doku-Beispiele (MathWorks) | [mathworks.com](https://www.mathworks.com/help/matlab/ref/integral.html) | integral (Waypoints, ArrayValued, AbsTol/RelTol) | ja | nur Fakten | B | – |
| integral – Octave-Testsuite | [raw.githubusercontent.com](https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/general/integral.m) | integral | ja | nur Fakten | B | – |
| quadtx auf humps (Moler NCM Kap. 6) | [mathworks.com](https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/quad.pdf) | humps, quadtx (NCM) bzw. quad/integral | ja | nur Fakten | B | 6 |
| Rechteck/Trapez/Simpson (Rosetta Code) | [rosettacode.org](https://rosettacode.org/wiki/Numerical_integration) | Schleife/sum, trapz | ja | nur Fakten | A | 3 |
| Gauß-Legendre 5 Punkte (Rosetta Code) | [rosettacode.org](https://rosettacode.org/wiki/Numerical_integration/Gauss-Legendre_Quadrature) | roots (Legendre-Polynom) oder eig (Golub–Welsch), Arithmetik | ja | nur Fakten | A | 3 |
| Adaptive Simpson (Rosetta Code) | [rosettacode.org](https://rosettacode.org/wiki/Numerical_integration/Adaptive_Simpson%27s_method) | rekursive Funktion | ja | nur Fakten | A | 3 |
| cumtrapz – Doku-Beispiele (MathWorks) | [mathworks.com](https://www.mathworks.com/help/matlab/ref/cumtrapz.html) | cumtrapz, meshgrid | ja | nur Fakten | B | – |
| polyder – Doku-Beispiele (MathWorks) | [mathworks.com](https://www.mathworks.com/help/matlab/ref/polyder.html) | polyder | ja | nur Fakten | B | – |
| polyint – Doku-Beispiele (MathWorks) | [mathworks.com](https://www.mathworks.com/help/matlab/ref/polyint.html) | polyint, polyval, conv | ja | nur Fakten | B | – |
| Polynomdivision (Rosetta Code) | [rosettacode.org](https://rosettacode.org/wiki/Polynomial_long_division) | deconv | ja | nur Fakten | B | – |
| Interpolation nach Lagrange/Newton (Grüne, Uni Bayreuth) | [num.math.uni-bayreuth.de](https://num.math.uni-bayreuth.de/de/team/lars-gruene/skripten/num_ing/num_nat_ing_1.pdf) | polyfit(x,y,2) oder eigenes Schema | ja | nur Fakten | A | 9 |
| Runge-Kutta 4 (Rosetta Code) | [rosettacode.org](https://rosettacode.org/wiki/Runge-Kutta_method) | Schleife (MATLAB-Lösung nutzt eigenes RK4 und ode4 aus File Exchange) | ja | nur Fakten | A | – |
| Euler-Verfahren, Newtonsche Abkühlung (Rosetta Code) | [rosettacode.org](https://rosettacode.org/wiki/Euler_method) | Schleife, exp | ja | nur Fakten | A | – |
| Van der Pol μ=1 – Referenzlösung (Octave ode45/ode15s-Tests) | [raw.githubusercontent.com](https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/ode/ode45.m) | ode45, ode15s, odeset (Events, AbsTol/RelTol, NormControl) | ja | nur Fakten | A | 6 |
| Robertson-Problem (Octave ode15s-Tests + Bari-Testset) | [raw.githubusercontent.com](https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/ode/ode15s.m) | ode15s/ode23s (bzw. ode15i/DAE in Octave) | ja | nur Fakten | A | 5 |
| ode15s – Doku-Beispiele (MathWorks) | [mathworks.com](https://mathworks.com/help/matlab/ref/ode15s.html) | ode15s, ode23s, ode23t, ode23tb, odeset, deval, odextend | teilweise | nur Fakten | A | 2 |
| Flammenmodell y'=y²−y³ (Moler NCM Kap. 7 + Blog) | [mathworks.com](https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/odes.pdf) | ode45, ode23s, ode15s, odeset('Stats','on') | ja | nur Fakten | A | 9 |
| Zweikörperproblem mit Events (Moler NCM Kap. 7) | [mathworks.com](https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/odes.pdf) | ode45, odeset('Events', …) | ja | nur Fakten | B | 3 |
| bvp4c – Doku-Beispiele (MathWorks) | [mathworks.com](https://www.mathworks.com/help/matlab/ref/bvp4c.html) | bvp4c, bvpinit, deval, bvpset | teilweise | nur Fakten | B | 2 |
| Lorenz-Attraktor (Moler NCM Kap. 7) | [mathworks.com](https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/odes.pdf) | ode45, odeset, plot3 | teilweise | nur Fakten | A | 3 |

### Signalverarbeitung und Statistik

Details: [recherche/signal_statistik.md](recherche/signal_statistik.md)

| Beispiel | Quelle | Funktionen | Lösung | Lizenz | Eignung | Testfälle |
|---|---|---|---|---|---|---|
| filter: gleitender Mittelwert mit Anfangszuständen | [mathworks.com](https://www.mathworks.com/help/matlab/ref/filter.html) | filter (mit zi, zf) | ja | nur Fakten | A | 5 |
| filter: abschnittsweise Filterung = Filterung am Stück | [mathworks.com](https://www.mathworks.com/help/matlab/ref/filter.html) | filter, randn | ja | nur Fakten | A | 5 |
| Rosetta Code: Direktform II transponiert (Butterworth 3. Ordnung) | [rosettacode.org](https://rosettacode.org/wiki/Apply_a_digital_filter_(direct_form_II_transposed) | filter | ja | Code | A | 1 |
| Impulsantwort eines IIR 2. Ordnung (NYU, Selesnick) | [eeweb.engineering.nyu.edu](https://eeweb.engineering.nyu.edu/iselesni/EE3054/lab/MatlabDemo_filter_1/html/MatlabDemo_filter_1.html) | filter, roots, abs/angle | teilweise | nur Fakten | A | 4 |
| Pulsantwort FIR/IIR: filter vs. conv (Auburn ELEC 6410) | [eng.auburn.edu](https://www.eng.auburn.edu/~sjreeves/Classes/ELEC6410/html/lab2.html) | filter, conv | teilweise | nur Fakten | A | 2 |
| conv: Polynommultiplikation und Vektorfaltung | [mathworks.com](https://www.mathworks.com/help/matlab/ref/conv.html) | conv | ja | nur Fakten | A | 4 |
| Faltung mit Zeitindex (Ingle/Proakis-Beispiel, Polimi-Labor) | [marconlab.deib.polimi.it](https://marconlab.deib.polimi.it/courses/MMSP/Laboratories/01_discreteSignals.pdf) | conv (+ Indexrechnung) | nein | nur Fakten | A | 2 |
| Faltung zweier Rechteckpulse mit Indexachse (KU EECS 360) | [people.eecs.ku.edu](https://people.eecs.ku.edu/~perrins/class/F14_360/lab/labnotes4.pdf) | conv, stem | ja | nur Fakten | A | 2 |
| deconv: Polynomdivision und LS-Entfaltung | [mathworks.com](https://www.mathworks.com/help/matlab/ref/deconv.html) | deconv (Method="least-squares"), conv | ja | nur Fakten | B | 2 |
| cconv: zirkulare Faltung | [mathworks.com](https://www.mathworks.com/help/signal/ref/cconv.html) | cconv (ersatzweise ifft(fft(a,N).*fft(b,N))) | ja | nur Fakten | B | 8 |
| conv2: Kantenfilter (Sobel-artig) auf Rechteck | [mathworks.com](https://www.mathworks.com/help/matlab/ref/conv2.html) | conv2 (separable Form) | teilweise | nur Fakten | B | – |
| xcorr: Verzögerung schätzen, nur nichtpositive Lags | [mathworks.com](https://www.mathworks.com/help/signal/ref/xcorr.html) | xcorr, circshift, max | ja | nur Fakten | A | 6 |
| xcov: Kreuzkovarianz, Verzögerung | [mathworks.com](https://www.mathworks.com/help/signal/ref/xcov.html) | xcov (= xcorr der mittelwertbereinigten Folgen) | ja | nur Fakten | A | 2 |
| movmean: gleitender Mittelwert (zentriert, nachlaufend, NaN) | [mathworks.com](https://www.mathworks.com/help/matlab/ref/movmean.html) | movmean | ja | nur Fakten | B | 3 |
| Rosetta Code: FFT von [1 1 1 1 0 0 0 0] | [rosettacode.org](https://rosettacode.org/wiki/FFT) | fft | ja | nur Fakten | A | 1 |
| ifft: Hin- und Rücktransformation, konjugiert-symmetrisches Spektrum | [mathworks.com](https://www.mathworks.com/help/matlab/ref/ifft.html) | fft, ifft | ja | nur Fakten | A | 3 |
| fftshift | [mathworks.com](https://www.mathworks.com/help/matlab/ref/fftshift.html) | fftshift | ja | nur Fakten | B | 2 |
| hilbert: analytisches Signal | [mathworks.com](https://www.mathworks.com/help/signal/ref/hilbert.html) | hilbert (über fft/ifft realisierbar) | ja | nur Fakten | B | 2 |
| periodogram: Leistung einer Kosinusschwingung | [mathworks.com](https://www.mathworks.com/help/signal/ref/periodogram.html) | periodogram, hamming | ja | nur Fakten | B | 2 |
| rms | [mathworks.com](https://www.mathworks.com/help/matlab/ref/rms.html) | rms | ja | nur Fakten | B | 4 |
| downsample | [mathworks.com](https://www.mathworks.com/help/signal/ref/downsample.html) | downsample | ja | nur Fakten | B | 3 |
| detrend: quadratischer Trend | [mathworks.com](https://www.mathworks.com/help/matlab/ref/detrend.html) | detrend (≈ x - polyval(polyfit(t,x,2),t)) | ja | nur Fakten | A | 1 |
| residuez: Partialbruchzerlegung in z | [mathworks.com](https://www.mathworks.com/help/signal/ref/residuez.html) | residuez, conv, roots | ja | nur Fakten | B | 3 |
| tf2zp: Nullstellen, Pole, Verstärkung | [mathworks.com](https://www.mathworks.com/help/signal/ref/tf2zp.html) | tf2zp (≈ Zpk(Tf(...))) | ja | nur Fakten | A | 3 |
| butter: Hochpass 9. Ordnung in Kaskadenform | [mathworks.com](https://www.mathworks.com/help/signal/ref/butter.html) | butter | ja | nur Fakten | B | – |
| freqz/filtfilt: IIR-Tiefpass aus Teilpolynomen | [mathworks.com](https://www.mathworks.com/help/signal/ref/freqz.html) | freqz, filtfilt, butter, conv | nein | nur Fakten | B | – |
| cov: Kovarianzmatrizen | [mathworks.com](https://www.mathworks.com/help/matlab/ref/cov.html) | cov | ja | nur Fakten | B | 4 |
| corrcoef: Korrelation mit NaN (Rows complete/pairwise) | [mathworks.com](https://www.mathworks.com/help/matlab/ref/corrcoef.html) | corrcoef | ja | nur Fakten | B | 2 |
| mode: Modalwert mit Häufigkeit | [mathworks.com](https://www.mathworks.com/help/matlab/ref/double.mode.html) | mode | ja | nur Fakten | B | – |
| quantile: Methoden und Quartile | [mathworks.com](https://www.mathworks.com/help/matlab/ref/quantile.html) | quantile (prctile = analog) | ja | nur Fakten | B | – |
| histcounts: Klassenbildung | [mathworks.com](https://www.mathworks.com/help/matlab/ref/histcounts.html) | histcounts, primes | ja | nur Fakten | B | – |
| skewness (mit abgedruckten randn-Werten) | [mathworks.com](https://www.mathworks.com/help/stats/skewness.html) | skewness, randn | ja | nur Fakten | B | – |
| normpdf / normcdf / norminv | [mathworks.com](https://www.mathworks.com/help/stats/normpdf.html) | normpdf, normcdf, norminv (erf/erfinv) | ja | nur Fakten | B | – |
| tinv und Konfidenzintervall des Mittelwerts | [mathworks.com](https://www.mathworks.com/help/stats/tinv.html) | tinv, mean, std, normrnd | ja | nur Fakten | B | – |
| binopdf: Ausschussplatinen | [mathworks.com](https://www.mathworks.com/help/stats/binopdf.html) | binopdf, max | ja | nur Fakten | B | – |
| NIST StRD Norris: lineare Regression (zertifiziert) | [itl.nist.gov](https://itl.nist.gov/div898/strd/lls/data/Norris.shtml) | polyfit (bzw. mldivide/regress) | ja | nur Fakten | A | 3 |
| NIST StRD Pontius: quadratische Regression | [itl.nist.gov](https://itl.nist.gov/div898/strd/lls/data/LINKS/v-Pontius.shtml) | polyfit | ja | nur Fakten | A | 2 |
| NIST StRD Filip: Polynom 10. Grades (Stresstest) | [itl.nist.gov](https://itl.nist.gov/div898/strd/lls/data/LINKS/v-Filip.shtml) | polyfit (QR-basiert) | ja | nur Fakten | A | 1 |
| NIST StRD Longley: multiple Regression | [itl.nist.gov](https://itl.nist.gov/div898/strd/lls/data/LINKS/v-Longley.shtml) | mldivide bzw. regress | ja | nur Fakten | A | 2 |
| NIST StRD Michelson / NumAcc1: Mittelwert, Std., Autokorrelation | [itl.nist.gov](https://itl.nist.gov/div898/strd/univ/certvalues/michelso.html) | mean, std, (Autokorrelation Lag 1 – xcorr/eigene Formel) | ja | nur Fakten | A | 6 |
| Rosetta Code: Polynomregression | [rosettacode.org](https://rosettacode.org/wiki/Polynomial_regression) | polyfit | ja | nur Fakten | A | 1 |
| Wikipedia: einfache lineare Regression Größe/Masse | [en.wikipedia.org](https://en.wikipedia.org/wiki/Simple_linear_regression) | polyfit, corrcoef, tinv | teilweise | nur Fakten | A | 3 |
| regress (hald-Datensatz) | [mathworks.com](https://www.mathworks.com/help/stats/regress.html) | regress | teilweise | nur Fakten | B | – |
| ttest (Datensatz-basiert) | [mathworks.com](https://www.mathworks.com/help/stats/ttest.html) | ttest, tcdf | ja | nur Fakten | C | – |

### Mechanik, Elektrotechnik, Physik

Details: [recherche/mechanik_etechnik.md](recherche/mechanik_etechnik.md)

| Beispiel | Quelle | Funktionen | Lösung | Lizenz | Eignung | Testfälle |
|---|---|---|---|---|---|---|
| Gleichstrommotor – Drehzahlmodell (CTMS „Motor Speed“) | [ctms.engin.umich.edu](https://ctms.engin.umich.edu/CTMS/index.php?example=MotorSpeed&section=SystemAnalysis) | Tf, Ss, Step, Pole, Dcgain, StepInfo | ja | nur Fakten | A | 4 |
| Gleichstrommotor – Positionsregelung (CTMS „Motor Position“) | [ctms.engin.umich.edu](https://ctms.engin.umich.edu/CTMS/index.php?example=MotorPosition&section=SystemAnalysis) | Tf, Feedback, Pole, Damp, Step | ja | nur Fakten | A | 4 |
| Inverses Pendel auf Wagen (CTMS „Inverted Pendulum“) | [ctms.engin.umich.edu](https://ctms.engin.umich.edu/CTMS/index.php?example=InvertedPendulum&section=SystemAnalysis) | Tf, Zpk, Pole, Zero, Impulse | ja | nur Fakten | A | 4 |
| Busfederung, Viertelfahrzeug mit 2 Massen (CTMS „Suspension“) | [ctms.engin.umich.edu](https://ctms.engin.umich.edu/CTMS/index.php?example=Suspension&section=SystemModeling) | Tf, Ss, Step, Pole | teilweise | nur Fakten | A | 3 |
| Systeme 1. und 2. Ordnung (CTMS „Introduction: System Analysis“) | [ctms.engin.umich.edu](https://ctms.engin.umich.edu/CTMS/index.php?example=Introduction&section=SystemAnalysis) | Tf, Step, Pole, Bode, Damp | ja | nur Fakten | A | 5 |
| Zwei-Massen-Schwinger, Eigenvektoren (Swarthmore, Cheever) | [lpsa.swarthmore.edu](https://lpsa.swarthmore.edu/MtrxVibe/EigApp/EigVib.html) | Eig, Inv, Sqrt, Diag, Plot | ja | nur Fakten | A | 4 |
| Zwei- und Vier-Massen-Schwinger (MIT 2.003J, MATLAB-Session 5) | [live.ocw.mit.edu](https://live.ocw.mit.edu/courses/2-003j-dynamics-and-control-i-fall-2007/e5dc255f7d9af9f0110d6ec569e0d2e1_matlab5.pdf) | Eig (auch verallgemeinert Eig(K,M)) | ja | nur Fakten | A | 3 |
| 2-FHG-System, Eigenfrequenzen und Moden (Penn State ME370) | [me.psu.edu](https://www.me.psu.edu/chang/me370/freqs_modeshapes.pdf) | Inv, Eig, Sort, Sqrt | ja | nur Fakten | A | 2 |
| Gedämpfter Einmassenschwinger mit ζ-Variation (MathWorks Academia „spring-mass-damper“) | [se.mathworks.com](https://se.mathworks.com/content/dam/mathworks/mathworks-dot-com/academia/matlab-examples/docs/spring-mass-damper-publish.pdf) | Ode45, Eig, Plot | teilweise | nur Fakten | A | 5 |
| Federpendel mit Dämpfung, Fehlerordnung (Uni Freiburg, Praktikum NDGL Blatt P2) | [aam.uni-freiburg.de](https://aam.uni-freiburg.de/agba/lehre/ss21/ndgln/blattP2.pdf) | Ode45 (bzw. eigene Einschrittverfahren), Exp, Sin | ja | nur Fakten | A | 3 |
| Mathematisches Pendel, linear/nichtlinear und Doppelpendel (TU Graz, Numerische Methoden in der Physik, Übung 4) | [itp.tugraz.at](https://itp.tugraz.at/LV/sormann/NumPhysik/4_anfangswertprobleme/matlab/UebungsbeschreibungNEU.pdf) | Ode45, Odeset; für die Periode ellipke (fehlt, per AGM-Schleife nachba… | teilweise | nur Fakten | A | 3 |
| Ebenes Fachwerk mit Pendelstützen und 15-Stab-Fachwerk (Uni Stuttgart ITM, TM I, Lösungen S5) | [itm.uni-stuttgart.de](https://www.itm.uni-stuttgart.de/lehre/lehrveranstaltungen/technische_mechanik_I/pdffiles/Uebungen/S5_Loesungen.pdf) | Mldivide/Inv, Sind/Cosd | ja | nur Fakten | A | – |
| Fachwerk mit 6 Stäben, Steifigkeitsmethode (MIT 3.11, Modul „Trusses“) | [web.mit.edu](https://web.mit.edu/course/3/3.11/www/modules/truss.pdf) | Mldivide, Zeros (Assemblierung) | ja | nur Fakten | A | – |
| Fachwerk mit 13 Stäben (NYU, Overton, Numerical Computing HW) | [cs.nyu.edu](https://cs.nyu.edu/overton/NumericalComputing/hw/truss.pdf) | Mldivide, Lu | teilweise | nur Fakten | A | – |
| Dreifach gelagerter Balken mit Streckenlast (MIT 3.11, Modul „Beam Displacements“) | [web.mit.edu](https://web.mit.edu/course/3/3.11/www/modules/bdisp.pdf) | Mldivide, Polyval/Polyint, Roots (Extremum) | ja | nur Fakten | A | 3 |
| Knoten- und Maschenanalyse, Kapitel-3-Lösungen (Portland State, ECE 241, Tymerski) | [web.cecs.pdx.edu](https://web.cecs.pdx.edu/%7Etymerski/ece241/Examples_Node_Mesh.pdf) | Mldivide/Inv | ja | nur Fakten | A | 1 |
| Knotenpotential- und Maschenstromverfahren mit Octave (Scholz, „Grundlagen der Elektrotechnik“, Lösungen Kap. 6) | [www1.fh-dortmund.de](https://www1.fh-dortmund.de/personen/Reinhard-Scholz/get-lsg-06.pdf) | Mldivide, komplexe Arithmetik, Bode/Nyquist bzw. Plot über Frequenz, L… | ja | nur Fakten | A | – |
| Knotenanalyse DC, Admittanzmatrix (ZČU Plzeň, OTH Seminar 1) | [edison.fel.zcu.cz](https://edison.fel.zcu.cz/OTH/study_materials/1_seminar/nodal_analysis_DC.pdf) | Inv/Mldivide | ja | nur Fakten | A | 1 |
| Knotenanalyse Wechselstrom (ZČU Plzeň, OTH Seminar 1) | [edison.fel.zcu.cz](https://edison.fel.zcu.cz/OTH/study_materials/1_seminar/nodal_analysis_AC.pdf) | Inv/Mldivide, Abs, Angle, Exp (komplex) | ja | nur Fakten | A | 3 |
| Maschenanalyse Wechselstrom (ZČU Plzeň, OTH Seminar 1) | [edison.fel.zcu.cz](https://edison.fel.zcu.cz/OTH/study_materials/1_seminar/loop_analysis_AC.pdf) | Inv/Mldivide, Abs, Angle | ja | nur Fakten | A | 3 |
| Zeigerbeispiele RLC (University of Utah, ECE 2210, Notes PhasorEx) | [my.ece.utah.edu](https://my.ece.utah.edu/~ece2210/Notes_PhasorEx_.pdf) | komplexe Arithmetik, Abs, Angle | ja | nur Fakten | A | 3 |
| Reihen-RLC, Wechselstrom (Doing Physics with MATLAB, I. Cooper, Cac-Skripte) | [barionleg.github.io](https://barionleg.github.io/Doing-Physics-With-Matlab/mpDocs/Cac1.pdf) | komplexe Arithmetik, Abs, Angle, Linspace, Plot | ja | nur Fakten | A | 3 |
| Drehstrom Y-Y symmetrisch mit Blindleistungskompensation (ASEE 2005, Al-Olimat u. a.) | [strategy.asee.org](https://strategy.asee.org/calculation-of-electric-quantities-in-three-phase-circuits-using-matlab.pdf) | komplexe Arithmetik, Abs, Angle, Conj | ja | nur Fakten | A | 2 |
| Drehstrom unsymmetrisch mit Leitungsimpedanz und Kompensation (Yang & Lee, „Circuit Systems with MATLAB and PSpice“, Wiley 2007, Kap. 7, Leseprobe) | [catalogimages.wiley.com](https://catalogimages.wiley.com/images/db/pdf/0470822325.c07.pdf) | komplexe Arithmetik, Mldivide (Knotengleichung Sternpunkt) | ja | nur Fakten | A | 4 |
| RLC-Reihenkreis, erzwungene Schwingung (Purdue MA 266 Projekt) | [math.purdue.edu](https://math.purdue.edu/~brown00/ma266-s02-RLC.pdf) | Ode45, Max, Plot (alternativ Tf+Lsim) | nein | nur Fakten | A | 2 |
| RC-Ladekurve (Brown University AM33, Dobrushkin) | [cfm.brown.edu](https://www.cfm.brown.edu/people/dobrush/am33/Matlab/ch2/RC.html) | Ode45, Exp, Plot | teilweise | nur Fakten | A | 1 |
| Schwingkreis mit Tunneldiode und weitere ODE-Aufgaben (UniBw München, Praktikum Numerische Simulation „Dynamische Systeme“) | [unibw.de](https://www.unibw.de/eit_mathematik/lehre/praktikum_numerische-simulation/dynamischesysteme.pdf/@@download/file/DynamischeSysteme.pdf) | Ode45 mit Events, Odeset, Eig, Plot3 | teilweise | nur Fakten | A | 1 |
| Wurf mit Luftwiderstand, drei Modelle (MathWorks-Doku „Compare Air Resistance Models for Projectile Motion“) | [mathworks.com](https://www.mathworks.com/help/matlab/data_analysis/compare-air-resistance-models-for-projectile-motion.html) | Ode45 mit Events, Sind/Cosd, Max | teilweise | nur Fakten | B | – |
| Freier Fall mit quadratischem Luftwiderstand (Chapra, Bsp. 1.1, über MATLAB Cody 1846) | [mathworks.com](https://www.mathworks.com/matlabcentral/cody/problems/1846-free-fall-analytical-solution-chapra-2012-textbook-example-1-1) | Tanh, Sqrt, Ode45 (Vergleich) | ja | nur Fakten | A | 2 |
| Satellitenbahn mit ode45, Energie (Doing Physics with MATLAB, „Satellite Orbits“) | [d-arora.github.io](https://d-arora.github.io/Doing-Physics-With-Matlab/mpDocs/mecSatelliteA.htm) | Ode45, Odeset, Linspace, Sqrt | teilweise | nur Fakten | A | 2 |
| Modifiziertes Kepler-Problem, Energieerhaltung (Cornell CS 3220, HW 7, Bindel) | [cs.cornell.edu](https://www.cs.cornell.edu/%7Ebindel/class/cs3220-s11/hw/hw7.pdf) | Ode45, Ode15s, (Ode113 fehlt), Norm | teilweise | nur Fakten | A | 2 |
| Orbit-Labor: Geostationär, Kepler 3, Dreikörper (MIT 16.07 Lab I) | [ocw.mit.edu](https://ocw.mit.edu/courses/16-07-dynamics-fall-2009/ceb788d2ba280dfd34f890510c93b947_MIT16_07F09_lab1.pdf) | Ode45, Odeset | teilweise | nur Fakten | A | 1 |
| Instationäre 1D-Wärmeleitung, explizites FD-Verfahren (J. Burkardt, Math 1091, heat_1d) | [people.sc.fsu.edu](https://people.sc.fsu.edu/~jburkardt/classes/math1091_2020/heat_1d/heat_1d.pdf) | Linspace, Schleifen/Matrixmultiplikation, Max, Plot | ja | nur Fakten | A | 1 |
| Stationäre 1D-Wärmeleitung als Randwertproblem (Kitchin, „Matlab in Chemical Engineering at CMU“) | [matlab.cheme.cmu.edu](https://matlab.cheme.cmu.edu/2011/08/11/boundary-value-problem-in-heat-conduction) | Bvp5c (fehlt) bzw. Mldivide und Diag für FD | ja | nur Fakten | B | 1 |
| Linearisiertes CSTR-Modell (MathWorks MPC-Doku „CSTR Model“) | [mathworks.com](https://www.mathworks.com/help/mpc/gs/cstr-model.html) | Ss, Eig/Pole, Step, Ode45 (nichtlineares Modell) | teilweise | nur Fakten | A | 1 |
| Reversible Reaktion A⇌B im Batch-Reaktor (Kitchin, CMU) | [matlab.cheme.cmu.edu](https://matlab.cheme.cmu.edu/2011/08/07/first-order-reversible-reaction-in-batch-reactor) | Ode45 | nein | nur Fakten | A | 1 |
| CSTR mit P-Regler für die Austrittskonzentration (Kitchin, CMU) | [matlab.cheme.cmu.edu](https://matlab.cheme.cmu.edu/2011/11/13/control_cstr-m) | Ode45, Min/Max, Subplot | nein | nur Fakten | A | 1 |
| Tankentleerung nach Torricelli (MATLAB Cody 57844) | [mathworks.com](https://www.mathworks.com/matlabcentral/cody/problems/57844-solve-an-ode-draining-tank) | Ode45 (Event) oder analytisch: t = (A/(Cd·Ao))·sqrt(2/g)·(sqrt(h0)−sqr… | nein | nur Fakten | A | 1 |

### Sammlungen und Grundkurse

Details: [recherche/sammlungen.md](recherche/sammlungen.md)

| Beispiel | Quelle | Funktionen | Lösung | Lizenz | Eignung | Testfälle |
|---|---|---|---|---|---|---|
| MATLAB Cody (MathWorks) | [mathworks.com](https://www.mathworks.com/matlabcentral/cody/problems/1-times-2-start-here) | alles Mögliche, Schwerpunkt Vektoren, Indizierung, Strings, Logik | teilweise | nein | C | – |
| Rosetta Code – Kategorien MATLAB und Octave | [rosettacode.org](https://rosettacode.org/wiki/MATLAB) | gemischt (Schleifen, Rekursion, Strings, `kron`, `polyval`, `findstr`,… | ja | nur Fakten | A | – |
| Octave – eingebaute Selbsttests (`%!assert`) und Handbuch-Beispiele | [wiki.octave.org](https://wiki.octave.org/Tests) | praktisch alle Kernfunktionen (`mean`, `std`, `cumsum`, `interp1`, `po… | ja | nur Fakten | A | 8 |
| Sable/McLab „matlab-tests“ | [github.com](https://github.com/Sable/matlab-tests) | `zeros`/`ones`, arithmetische und logische Operatoren, Indizierung, Ty… | ja | Code | A | – |
| TheAlgorithms/MATLAB-Octave | [github.com](https://github.com/TheAlgorithms/MATLAB-Octave) | Schleifen, Indizierung, `mod`, `floor`, Rekursion | teilweise | Code | A | – |
| Software Carpentry „Programming with MATLAB“ (matlab-novice-inflammation) | [swcarpentry.github.io](https://swcarpentry.github.io/matlab-novice-inflammation/aio.html) | `readmatrix`, `mean`/`max`/`min`/`std`, Indizierung, `for`, `if`, `plo… | ja | Code | A | 3 |
| MIT OpenCourseWare 6.057 „Introduction to MATLAB“ (IAP 2019) | [ocw.mit.edu](https://ocw.mit.edu/courses/6-057-introduction-to-matlab-january-iap-2019/) | `linspace`, Doppelpunkt-Operator, `rand`/`randi`, `plot`, `sum`, `cums… | teilweise | nur Fakten | A | 2 |
| MIT OCW 18.S997 „Introduction to MATLAB Programming“ (Fall 2011) | [ocw.mit.edu](https://ocw.mit.edu/courses/18-s997-introduction-to-matlab-programming-fall-2011/pages/syllabus/) | Schleifen, Logik, Plots, Vektorisierung | nein | nur Fakten | A/B | – |
| „Programming for Computations – MATLAB/Octave“ (Linge & Langtangen, Springer 2016) | [library.oapen.org](https://library.oapen.org/handle/20.500.12657/27998) | Grundsprache, `fprintf`, Schleifen, Funktionshandles; teils `ode45` | ja | nur Fakten | A | 2 |
| Allen Downey – „Physical Modeling in MATLAB“ | [greenteapress.com](https://greenteapress.com/matlab/html/index.html) | Schleifen, Vektoren, `ode45`, `fzero`, `fminsearch` | nein | nur Fakten | A | – |
| LibreTexts – „Matlab and Octave Programming for STEM Applications“ (Carey Smith) | [eng.libretexts.org](https://eng.libretexts.org/Courses/Oxnard_College/Matlab_and_Octave_Programming_for_STEM_Applications_(Smith)/zz%3A_Back_Matter/01%3A_Detailed_Licensing) | Grundsprache, `\`, `interp1`, Plots | ? | nur Fakten | A | – |
| Wikibooks „MATLAB Programming“ | [en.wikibooks.org](https://en.wikibooks.org/wiki/MATLAB_Programming) | Grundsprache, `cell`, `struct`, `plot`, `bode`/`nyquist` | ? | nur Fakten | B/C | – |
| Exercism – MATLAB-Track | [exercism.org](https://exercism.org/tracks/matlab) | – | ? | nur Fakten | C | – |
| Project Euler (Aufgaben 1–10) und Cody-Gruppe „Project Euler I“ | [projecteuler.net](https://projecteuler.net/copyright) | `mod`, `sum`, `isprime`/`primes`, `factor`, `num2str`/`fliplr`, `lcm` | ja | nur Fakten | A | 10 |
| John Burkardt – MATLAB-Quellbibliothek (m_src) | [people.math.sc.edu](https://people.math.sc.edu/burkardt/m_src/m_src.html) | breit; überwiegend Schleifen und Grundoperationen, also gut übersetzba… | ja | nur Fakten | A | – |
| Cleve Moler – „Experiments with MATLAB“ (EXM) | [au.mathworks.com](https://au.mathworks.com/moler/exm/chapters.html) | Grundsprache, `magic`, `eig`, `ode45`, Grafik | teilweise | nur Fakten | A/B | – |
| Deutsche Hochschul-Einführungen (Münster, Tübingen, TUM) | [uni-muenster.de](https://www.uni-muenster.de/AMM/num/Vorlesungen/MATLAB-Kurs_SS12/Skript/matlab-einfuehrung.pdf) | Grundsprache, `roots`, `poly`, `magic`, `sind`, `floor`/`fix` | ja | nur Fakten | A | 7 |
| Hailstone/Collatz-Folge | [rosettacode.org](https://rosettacode.org/wiki/Hailstone_sequence) | `while`, `mod`, Vektor-Anhängen `h(end+1)=…`, `numel` | ja | nur Fakten | A | 4 |
| Horner-Schema | [rosettacode.org](https://rosettacode.org/wiki/Horner%27s_rule_for_polynomial_evaluation) | `for` mit Schritt −1, `polyval`, `fliplr` | ja | nur Fakten | A | 2 |
| Kronecker-Produkt | [rosettacode.org](https://rosettacode.org/wiki/Kronecker_product) | `kron` (oder Doppelschleife mit Blockzuweisung) | ja | nur Fakten | B | 3 |
| Teilstring-Vorkommen zählen | [rosettacode.org](https://rosettacode.org/wiki/Count_occurrences_of_a_substring) | Octave-Lösung nutzt `findstr(s,t,overlap)`. In MATLAB `strfind` (zählt… | ja | nur Fakten | B | 3 |
| Gauß-Elimination (6×6) | [rosettacode.org](https://rosettacode.org/wiki/Gaussian_elimination) | `\` bzw. eigene Elimination mit Pivotsuche (Schleifen) | ja | nur Fakten | A | 2 |
| Numerische Integration (Rosetta-Testfälle) | [rosettacode.org](https://rosettacode.org/wiki/Numerical_integration) | Schleifen bzw. `trapz`, `linspace` | ja | nur Fakten | A | 3 |
| Indizierungs-Semantik (Octave-Handbuch) | [docs.octave.org](https://docs.octave.org/latest/Index-Expressions.html) | `reshape`, `end`, lineare und logische Indizierung, `(:)` | ja | nur Fakten | A | 8 |
| Software Carpentry – Statistik eines Datensatzes und magic(8) | [swcarpentry.github.io](https://swcarpentry.github.io/matlab-novice-inflammation/aio.html) | `readmatrix`, `mean`, `max`, `min`, `std`, `magic`, `for`, `if` | ja | Code | A | 3 |
| Project Euler 1–10 | [mathworks.com](https://www.mathworks.com/matlabcentral/cody/groups/48) | `mod`, `sum`, `while`, `num2str`, `fliplr`, `primes`/`isprime`, `lcm` | ja | nur Fakten | A | 10 |
| Reihen: geometrische Reihe und p-Reihe (MIT 6.057 HW1, Optional 2) | [ocw.mit.edu](https://ocw.mit.edu/courses/6-057-introduction-to-matlab-january-iap-2019/423579f5ea43458ac6be3be78432870e_MIT6_057IAP19_hw1.pdf) | Doppelpunkt, `.^`, `cumsum`, `sum`, `plot` | teilweise | nur Fakten | A | 2 |
| Summe einer Reihe (Rosetta „Sum of a series“) | [rosettacode.org](https://rosettacode.org/wiki/Sum_of_a_series) | `sum`, `.^`, Schleife | ? | nur Fakten | A | 1 |
| Ballhöhe und formatierte Ausgabe (Linge/Langtangen) | [library.oapen.org](https://library.oapen.org/bitstream/20.500.12657/27998/1/1001999.pdf) | Arithmetik, `fprintf` mit `%g`, `%.2f`, `%.3f`, `%.3e`, `%5d` | ja | nur Fakten | A | 2 |
| Polynome und Indizierung (Münster-Skript) | [uni-muenster.de](https://www.uni-muenster.de/AMM/num/Vorlesungen/MATLAB-Kurs_SS12/Skript/matlab-einfuehrung.pdf) | `roots`, `poly`, `end`, negativer Schritt | ja | nur Fakten | A | 4 |
| Geometrische Folge mit Schleife (Tübingen) | [math.uni-tuebingen.de](https://www.math.uni-tuebingen.de/user/stke/archiv/lehre/ws-2011-12/m1bgg/exercises/matlab_einfuehrung.pdf) | `for`, Vektorwachstum, `bar`, `plot`, `.^` | ? | nur Fakten | A | 2 |
| Grundrechnen und Winkelfunktionen (TUM, Aufgaben mit Lösungen) | [math.cit.tum.de](https://www.math.cit.tum.de/fileadmin/w00ccg/algebra/people/karpfinger/Aufgabensammlung1.pdf) | `sind`/`sin(42*pi/180)`, `cos`, `atan`, `magic`, `floor`/`fix` | ja | nur Fakten | A | 1 |
