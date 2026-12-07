# Recherche: Technische Mechanik, Elektrotechnik, Physik, Verfahrenstechnik, Antriebe

Stand: 2026-12-07. Alle URLs wurden per WebFetch abgerufen.
Mit **[nachgerechnet]** markierte Werte wurden zusätzlich mit numpy/scipy unabhängig nachgerechnet und stimmen mit der Quelle überein,
oder sie wurden aus den Angaben der Quelle abgeleitet, wenn die Quelle selbst keine Zahl nennt. Abgeleitete Werte sind als solche gekennzeichnet.
Überschneidungen mit dem Bestand (Doku-Beispiele zu ode45, step, stepinfo, eig, damp, ss/tf, inv/mldivide) sind jeweils vermerkt. Die Inhalte
(physikalische Systeme, Zahlen) sind trotzdem neu.

---

## A. Antriebe / Regelstrecken (Control Tutorials for MATLAB & Simulink, CTMS)

### Gleichstrommotor – Drehzahlmodell (CTMS „Motor Speed“)
- Quelle: https://ctms.engin.umich.edu/CTMS/index.php?example=MotorSpeed&section=SystemAnalysis (ältere Spiegelung mit Zustandsraumform: https://www.ece.ualberta.ca/~tchen/ctm/examples/motor/motor.html)
- Disziplin: Mechatronik/Antriebe
- Inhalt: Gleichstrommotor mit J=0.01, b=0.1, K=0.01, R=1, L=0.5. Übertragungsfunktion ω/U = K/((Js+b)(Ls+R)+K²). Zustandsraum A=[-10 1; -0.02 -2], B=[0;2], C=[1 0], D=0. Sprungantwort für 1 V.
- Funktionen: Tf, Ss, Step, Pole, Dcgain, StepInfo
- Lösung: ja – Pole ≈ −2 und −10 (exakt −2.0025 und −9.9975 [nachgerechnet]), stationäre Drehzahl 0.1 rad/s pro V (DC-Gain 0.0999 [nachgerechnet]), Einschwingzeit (2 %) 2.07 s laut Seite (2.065 s [nachgerechnet]), kein Überschwingen. Anstiegszeit 10–90 % ≈ 1.13 s [abgeleitet].
- Lizenz: CTMS © University of Michigan / Carnegie Mellon / Detroit Mercy, keine freie Lizenz → nur Fakten
- Eignung: A (Überschneidung: Typ wie step/stepinfo-Doku, aber neues System)

### Gleichstrommotor – Positionsregelung (CTMS „Motor Position“)
- Quelle: https://ctms.engin.umich.edu/CTMS/index.php?example=MotorPosition&section=SystemAnalysis
- Disziplin: Mechatronik/Antriebe
- Inhalt: J=3.2284e-6, b=3.5077e-6, K=0.0274, R=4, L=2.75e-6. P(s)=K/(s((Js+b)(Ls+R)+K²)), geschlossen mit Einheitsrückführung.
- Funktionen: Tf, Feedback, Pole, Damp, Step
- Lösung: ja – Nenner geschlossen 8.878e-12 s³ + 1.291e-5 s² + 7.648e-4 s + 0.0274. Pole −1.45e6 und −29.6 ± 35.3j. Damp: ζ=0.643, ωn=46.1 rad/s, Zeitkonstante 3.38e-2 s. Offene Pole 0, −59.2, −1.454e6 [nachgerechnet]. Gutes Steifheitsbeispiel (Pole über 4 Dekaden).
- Lizenz: nur Fakten
- Eignung: A

### Inverses Pendel auf Wagen (CTMS „Inverted Pendulum“)
- Quelle: https://ctms.engin.umich.edu/CTMS/index.php?example=InvertedPendulum&section=SystemAnalysis
- Disziplin: Technische Mechanik/Regelung
- Inhalt: M=0.5, m=0.2, b=0.1, I=0.006, l=0.3, g=9.8. Übertragungsfunktionen Winkel/Kraft und Position/Kraft, Pol-Nullstellen-Analyse.
- Funktionen: Tf, Zpk, Pole, Zero, Impulse
- Lösung: ja – q=0.0132. P_pend = 4.5455 s/(s³+0.1818 s²−31.18 s−4.4545). Pole 5.5651 (instabil, auf der Seite genannt), −5.6041, −0.1428 [nachgerechnet]. P_cart hat zusätzlich einen Pol bei 0.
- Lizenz: nur Fakten
- Eignung: A

### Busfederung, Viertelfahrzeug mit 2 Massen (CTMS „Suspension“)
- Quelle: https://ctms.engin.umich.edu/CTMS/index.php?example=Suspension&section=SystemModeling
- Disziplin: Technische Mechanik (Zwei-Massen-Schwinger)
- Inhalt: m1=2500, m2=320, k1=80000, k2=500000, b1=350, b2=15020. Übertragungsfunktionen G1 = U→X1−X2 und G2 = W→X1−X2.
- Funktionen: Tf, Ss, Step, Pole
- Lösung: teilweise (die Seite nennt nur Modellgleichungen) – Nenner [nachgerechnet]: 8e5 s⁴ + 3.8537e7 s³ + 1.480857e9 s² + 1.3766e9 s + 4e10. Pole −23.976 ± 35.187j und −0.1098 ± 5.2505j. G1-Zähler 2820 s² + 15020 s + 5e5.
- Lizenz: nur Fakten
- Eignung: A

### Systeme 1. und 2. Ordnung (CTMS „Introduction: System Analysis“)
- Quelle: https://ctms.engin.umich.edu/CTMS/index.php?example=Introduction&section=SystemAnalysis
- Disziplin: Mechanik/Elektrotechnik allgemein (Feder-Masse-Dämpfer, RLC)
- Inhalt: G=5/(10s+1) (k_dc=5, Tc=10). Zweite Ordnung mit k_dc=1, ωn=10 und ζ=0.2/1/1.2/0. Zusätzlich 1/(s²+2s+5).
- Funktionen: Tf, Step, Pole, Bode, Damp
- Lösung: ja (Formeln) – Pol −0.1. Pole −1±2i. ζ=0.2: Pole −2 ± 9.798j [nachgerechnet], Ts ≈ 4.6/(ζωn)=2.3 s, Überschwingen ≈ 52.7 %.
- Lizenz: nur Fakten
- Eignung: A (starke Überschneidung mit step/damp-Doku, nur als Ergänzung)

---

## B. Technische Mechanik: Schwingungen und Eigenfrequenzen

### Zwei-Massen-Schwinger, Eigenvektoren (Swarthmore, Cheever)
- Quelle: https://lpsa.swarthmore.edu/MtrxVibe/EigApp/EigVib.html
- Disziplin: Technische Mechanik (Schwingungen)
- Inhalt: 2 Massen, 3 Federn, k=m=1 → A=[-2 1; 1 -2]. [v,d]=eig(A), ω=sqrt(-diag(d)), Modalkoordinaten für x0=[1;0], freie Schwingung für t=0:0.2:20. Auskommentierte Varianten für 3–5 Massen.
- Funktionen: Eig, Inv, Sqrt, Diag, Plot
- Lösung: ja – Eigenwerte −3 und −1, ω = 1 und √3 ≈ 1.732. Moden [0.7071; ±0.7071]. γ = inv(v)*x0 ≈ [0.71; 0.71].
- Lizenz: keine Lizenz angegeben (© Erik Cheever) → nur Fakten
- Eignung: A

### Zwei- und Vier-Massen-Schwinger (MIT 2.003J, MATLAB-Session 5)
- Quelle: https://live.ocw.mit.edu/courses/2-003j-dynamics-and-control-i-fall-2007/e5dc255f7d9af9f0110d6ec569e0d2e1_matlab5.pdf
- Disziplin: Technische Mechanik
- Inhalt: (1) m=1, k1=1, k2=2 mit A=[3 −2; −2 3]. (2) Vier Massen m=1,2,3,4 und sechs Federn k=1…6 mit A=[8 −2 −5 0; −1 5.5 −1.5 −3; −1.6667 −1 4 −1.3333; 0 −1.5 −1 2.5]. (3) Vierstöckiges Gebäude mit eig(K,M).
- Funktionen: Eig (auch verallgemeinert Eig(K,M))
- Lösung: ja – (1) λ=1 und 5, also ω=1 und √5. (2) λ = 0.0878, 3.4858, 6.6702, 9.7562 [nachgerechnet], also ω = 0.2963, 1.8670, 2.5827, 3.1235. (3) Zahlen im PDF schlecht lesbar.
- Lizenz: MIT OCW CC BY-NC-SA 4.0 → NC/SA nicht EUPL-kompatibel, nur Fakten
- Eignung: A (für (3) prüfen, ob Eig(K,M) verallgemeinert unterstützt wird, sonst B)

### 2-FHG-System, Eigenfrequenzen und Moden (Penn State ME370)
- Quelle: https://www.me.psu.edu/chang/me370/freqs_modeshapes.pdf
- Disziplin: Technische Mechanik
- Inhalt: M=diag(11,22), K=[1000 −500; −500 2000]. A=inv(M)*K, Eigenwerte sortieren, ω=sqrt(λ).
- Funktionen: Inv, Eig, Sort, Sqrt
- Lösung: ja – ω1 = 7.6660, ω2 = 11.0928 rad/s [nachgerechnet]. Moden [0.8165; 0.5774] und [0.8165; −0.5774].
- Lizenz: keine Angabe → nur Fakten
- Eignung: A

### Gedämpfter Einmassenschwinger mit ζ-Variation (MathWorks Academia „spring-mass-damper“)
- Quelle: https://se.mathworks.com/content/dam/mathworks/mathworks-dot-com/academia/matlab-examples/docs/spring-mass-damper-publish.pdf
- Disziplin: Technische Mechanik
- Inhalt: m=1, k=1 (ωn=1), x0=1, v0=0, t bis 24 s, dt=0.006. ζ = 0, 1/√2, 1, 1.5, ζ-Sweep 0:0.01:1.5. Systemmatrix [0 1; −ωn² −2ζωn], Wurzeln per eig.
- Funktionen: Ode45, Eig, Plot
- Lösung: teilweise – Wurzeln: ±j; −0.707 ± 0.707j; −1 (doppelt); −0.382 und −2.618. Analytisch vergleichbar mit x(t) (z. B. ζ=0: x=cos t).
- Lizenz: MathWorks → nur Fakten
- Eignung: A

### Federpendel mit Dämpfung, Fehlerordnung (Uni Freiburg, Praktikum NDGL Blatt P2)
- Quelle: https://aam.uni-freiburg.de/agba/lehre/ss21/ndgln/blattP2.pdf
- Disziplin: Technische Mechanik / Numerik
- Inhalt: y'' + r y' + D(y−ℓ) = 0 mit r=0.1, D=1, y0=ℓ=0, v0=1. Exakte Lösung y=(v0/ω)e^(−rt/2) sin(ωt), ω=sqrt(D−r²/4). Fehler bei tK=100 für τ=2^-s (s=1…7), dazu explizites/implizites Euler. Projekt 1: Zweikörperproblem mit ode45.
- Funktionen: Ode45 (bzw. eigene Einschrittverfahren), Exp, Sin
- Lösung: ja (analytisch) – ω = 0.998749, y(10) = −0.32398, y(100) = −0.0041152 [abgeleitet].
- Lizenz: keine Angabe → nur Fakten, Aufgabe nachformulieren
- Eignung: A

### Mathematisches Pendel, linear/nichtlinear und Doppelpendel (TU Graz, Numerische Methoden in der Physik, Übung 4)
- Quelle: https://itp.tugraz.at/LV/sormann/NumPhysik/4_anfangswertprobleme/matlab/UebungsbeschreibungNEU.pdf
- Disziplin: Physik / Technische Mechanik
- Inhalt: φ'' + ω² sin φ = 0 mit ω=1.2 1/s, φ0 = 5…179.5°, 0–40 s, RelTol 1e-9. Periode über elliptisches Integral (AGM). Kritische Anstoßgeschwindigkeit. Doppelpendel (α, β, ω) mit Schwebung und Chaos. Van der Pol mit drei Parametersätzen.
- Funktionen: Ode45, Odeset; für die Periode ellipke (fehlt, per AGM-Schleife nachbaubar)
- Lösung: teilweise (nur Formeln) – abgeleitete Sollwerte T=4/ω·K(sin(φ0/2)): T_lin = 5.23599 s. T(10°)=5.24597, T(45°)=5.44529, T(90°)=6.18025, T(150°)=9.22688, T(170°)=12.77247 s. Kritische Anstoßgeschwindigkeit 2ω = 2.4 rad/s (137.5°/s) [abgeleitet].
- Lizenz: keine Angabe → nur Fakten
- Eignung: A (Periode aus ode45 per Nulldurchgang oder Interp1). B, falls Ellipke direkt gewünscht ist.

---

## C. Technische Mechanik: Fachwerke und Balken

### Ebenes Fachwerk mit Pendelstützen und 15-Stab-Fachwerk (Uni Stuttgart ITM, TM I, Lösungen S5)
- Quelle: https://www.itm.uni-stuttgart.de/lehre/lehrveranstaltungen/technische_mechanik_I/pdffiles/Uebungen/S5_Loesungen.pdf
- Disziplin: Technische Mechanik (Statik)
- Inhalt: Aufgabe 4.1: Fachwerk mit 7 Stäben, 3 Pendelstützen, F=6000 N, Winkel 60°/45°, Maß 4 m. Aufgabe 4.4: 15 Stäbe, 3 Felder à 4 m, F1=8000 N, F2=F3=5000 N. Knotengleichgewicht als lineares Gleichungssystem A·S=b aufstellbar.
- Funktionen: Mldivide/Inv, Sind/Cosd
- Lösung: ja – 4.1: FA=3000, FB=3348, FC=1848 N. S1=−4735, S2=3348, S3=4735, S4=−3696, S5=2614, S6=−2614, S7=1848 N. 4.4: A=B=9000 N. S1=−8875, S2=−5290, S3=−1882, S4=946, S5=−2002, S6=5667, S7=0, S8=5667 N.
- Lizenz: keine Angabe → nur Fakten. Geometrie muss aus der Skizze in Knotenkoordinaten übertragen werden.
- Eignung: A (Aufwand: Koordinaten aus Skizze ablesen)

### Fachwerk mit 6 Stäben, Steifigkeitsmethode (MIT 3.11, Modul „Trusses“)
- Quelle: https://web.mit.edu/course/3/3.11/www/modules/truss.pdf
- Disziplin: Technische Mechanik (Statik, FEM)
- Inhalt: Beispiel 3/7: Fachwerk mit 6 Stäben, P=1000 lb, L=100 in, E=30 Mpsi, A=0.5 in². Beispiel 6: 2 Stäbe mit direkter Steifigkeitsmethode, E=10 Mpsi, A=0.1 in². Knotenkoordinaten in Bsp. 7 gegeben.
- Funktionen: Mldivide, Zeros (Assemblierung)
- Lösung: ja – Bsp. 3: Stabkräfte 2P, P, √2P, P, √2P, P (Vorzeichen laut FE: 4000, 2000, −2828.4, 2000, −2828.4, −2000 psi Spannung). Vertikalverschiebung Knoten 3: 12.7PL/AE = 0.0844 in. Bsp. 6: u4 = −0.01155 in, f1 = −500 lb.
- Lizenz: MIT-Kursmaterial, keine freie Lizenz angegeben → nur Fakten
- Eignung: A

### Fachwerk mit 13 Stäben (NYU, Overton, Numerical Computing HW)
- Quelle: https://cs.nyu.edu/overton/NumericalComputing/hw/truss.pdf
- Disziplin: Technische Mechanik / Numerik
- Inhalt: Ebenes Fachwerk mit Knoten A–G und 13 Stäben, Lasten 10/15/10 t, α=√2/2. 13×13-System Ax=b, teilweise Gleichungen angegeben (z. B. x3=10, x7=0). Klassiker aus Cheney/Kincaid.
- Funktionen: Mldivide, Lu
- Lösung: teilweise – nur x3=10 und x7=0 direkt. Die restlichen Kräfte müsste man selbst berechnen (Gleichungen für D/E/F stehen nur in der Skizze).
- Lizenz: keine Angabe → nur Fakten
- Eignung: A (für Sollwerte selbst lösen und gegen eine zweite Quelle prüfen)

### Dreifach gelagerter Balken mit Streckenlast (MIT 3.11, Modul „Beam Displacements“)
- Quelle: https://web.mit.edu/course/3/3.11/www/modules/bdisp.pdf
- Disziplin: Technische Mechanik (Balkenbiegung, statisch unbestimmt)
- Inhalt: Beispiel 2: Balken L=15 mit drei Auflagern (Mitte), w=−10. Doppelte Integration der Biegelinie, Lager-/Randbedingungen als lineares Gleichungssystem (im Original mit Maple).
- Funktionen: Mldivide, Polyval/Polyint, Roots (Extremum)
- Lösung: ja – Ra = 28.11, Rb = 93.78, Rc = 28.11. c1 = −87.82, c2 = 0. Maximale Durchbiegung bei x=15/4: EI·y = −164.7.
- Lizenz: nur Fakten (Code ist Maple, nicht übernehmbar)
- Eignung: A (als lineares Gleichungssystem und Polynom formulierbar). B, falls symbolisch gerechnet werden soll.

---

## D. Elektrotechnik: Netzwerkanalyse (Gleichstrom)

### Knoten- und Maschenanalyse, Kapitel-3-Lösungen (Portland State, ECE 241, Tymerski)
- Quelle: https://web.cecs.pdx.edu/%7Etymerski/ece241/Examples_Node_Mesh.pdf
- Disziplin: Elektrotechnik (Netzwerkanalyse)
- Inhalt: Mehrere Aufgaben mit fertiger Matrixgleichung R·x=V bzw. G·v=I, darunter mit gesteuerten Quellen. Matrizen stehen vollständig im PDF.
- Funktionen: Mldivide/Inv
- Lösung: ja [nachgerechnet] – P2: R=[1/3 −3/20 7/30; −1/12 3/20 −1/15; 1 0 −1], I=[36 −18 36] → v=[57.6, −78.4, 21.6] V. P4 (6×6): i=[12, 6.2655, −29.7345, −24, 14.1770, −39.7876] A. P6 (4×4): i=[1.9384, 0.1268, 0.0475, 0.7923] A. P10: [80, 23.75] V. P16 (5×5): v=[12, 13.0411, 20.6027, −22.8676, −8.4018] V.
- Lizenz: keine Angabe → nur Fakten
- Eignung: A (sehr gut: fertige Matrizen, mehrere Größen)

### Knotenpotential- und Maschenstromverfahren mit Octave (Scholz, „Grundlagen der Elektrotechnik“, Lösungen Kap. 6)
- Quelle: https://www1.fh-dortmund.de/personen/Reinhard-Scholz/get-lsg-06.pdf
- Disziplin: Elektrotechnik
- Inhalt: 6.1: DC-Netz mit sechs 10-Ω-Widerständen und Quellen 10/15/20 V, Maschen- und Knotenverfahren. 6.4/6.6: Wechselstromnetze. 6.5: Wien-Robinson-Brücke (R=1592 Ω, C=100 nF). 6.7–6.9: Bandpass, Bandsperre, Allpass mit Bode/Nyquist. Lösungen mit GNU-Octave-Code inklusive eigener Funktion kpv.m (Netzliste → Knotenpotentiale).
- Funktionen: Mldivide, komplexe Arithmetik, Bode/Nyquist bzw. Plot über Frequenz, Logspace
- Lösung: ja – 6.1: I4=0.625 A, I5=−1.25 A, I6=0.125 A. U1=3.75 V, U2=10 V, U3=11.25 V. 6.3: U5=−2.5 V. 6.4: U3≈0.889 V, Ersatzquelle U0≈1.918−j0.987 V, Z0≈1603 Ω∠−43.8°. 6.5: Brückenabgleich bei 1 kHz. 6.6: U1≈1.213 V∠−90°. 6.9: |U2|=6.25 V frequenzunabhängig, I1=−6.25 mA.
- Lizenz: Begleitmaterial zum Lehrbuch, keine Lizenz → nur Fakten. Octave-Code nicht kopieren.
- Eignung: A (Netzliste muss aus Schaltbild abgelesen werden). Sehr gute deutschsprachige Quelle.

### Knotenanalyse DC, Admittanzmatrix (ZČU Plzeň, OTH Seminar 1)
- Quelle: https://edison.fel.zcu.cz/OTH/study_materials/1_seminar/nodal_analysis_DC.pdf
- Disziplin: Elektrotechnik
- Inhalt: 3-Knoten-Netz mit Leitwerten 0.1/0.05/0.02/0.025 S und Stromquellen 5 A und 2 A, U = inv(Y)*I in MATLAB.
- Funktionen: Inv/Mldivide
- Lösung: ja – U1 ≈ 404.2857 V, U2 = 350.0000 V, U3 ≈ 412.8571 V (genaue Y-Belegung aus Schaltbild/PDF übernehmen).
- Lizenz: keine Angabe → nur Fakten
- Eignung: A

---

## E. Elektrotechnik: Wechselstrom mit komplexen Zahlen

### Knotenanalyse Wechselstrom (ZČU Plzeň, OTH Seminar 1)
- Quelle: https://edison.fel.zcu.cz/OTH/study_materials/1_seminar/nodal_analysis_AC.pdf
- Disziplin: Elektrotechnik
- Inhalt: R1=20, R2=100, R3=50 Ω, L1=4 H, L2=8 H, C=250 µF, u=8cos(10t+15°). Y=[0.05−0.0225j, 0.025j, −0.0025j; 0.025j, 0.01−0.0375j, 0.0125j; −0.0025j, 0.0125j, 0.02−0.01j], I=[0.4∠15°; 0; 0].
- Funktionen: Inv/Mldivide, Abs, Angle, Exp (komplex)
- Lösung: ja [nachgerechnet] – U3 = 1.8504 V ∠−72.4533°. Zusätzlich [abgeleitet]: U1 = 7.1454 V∠22.80°, U2 = 4.5867 V∠0.437°.
- Lizenz: keine Angabe → nur Fakten
- Eignung: A

### Maschenanalyse Wechselstrom (ZČU Plzeň, OTH Seminar 1)
- Quelle: https://edison.fel.zcu.cz/OTH/study_materials/1_seminar/loop_analysis_AC.pdf
- Disziplin: Elektrotechnik
- Inhalt: Z=[10−7.5j, −6+5j; −6+5j, 16+3j], U=[5; −2∠75°], ω=1000. Gesucht I1 und die Kondensatorspannung Uc=−10j(I1−I2).
- Funktionen: Inv/Mldivide, Abs, Angle
- Lösung: ja [nachgerechnet] – I1 = 0.38771 A∠15.019°, Uc = 4.2183 V∠−40.862°. Zusätzlich [abgeleitet]: I2 = 0.23972 A∠−65.741°.
- Lizenz: keine Angabe → nur Fakten
- Eignung: A

### Zeigerbeispiele RLC (University of Utah, ECE 2210, Notes PhasorEx)
- Quelle: https://my.ece.utah.edu/~ece2210/Notes_PhasorEx_.pdf
- Disziplin: Elektrotechnik
- Inhalt: 8 durchgerechnete Zeigerbeispiele ohne MATLAB. Bsp. 1: Reihen-RLC mit f=2 kHz, R=500 Ω, L=80 mH, C=0.4 µF, Us=6 V∠0°. Bsp. 2: gemischtes LC-Netz mit 2.5 kHz und 12 V∠20°. Bsp. 7: Phasenschieber-Auslegung für 1 kHz und R=400 Ω.
- Funktionen: komplexe Arithmetik, Abs, Angle
- Lösung: ja – Bsp. 1: I = 6.326 mA∠−58.2° [nachgerechnet: 6.3238 mA∠−58.198°], UR=3.163 V, UL=6.358 V∠31.8°, UC=1.259 V∠−148.2°. Bsp. 2: Zeq=42.23 Ω∠−64.05°, IL1=284 mA∠84.04°. Bsp. 7: L≈75.9 mH (+40°), C≈0.145 µF (−20°). Bsp. 8: UO≈6.53 V∠14.2°.
- Lizenz: keine Angabe → nur Fakten
- Eignung: A (Bsp. 7 braucht Umstellen nach L/C, geht analytisch)

### Reihen-RLC, Wechselstrom (Doing Physics with MATLAB, I. Cooper, Cac-Skripte)
- Quelle: https://barionleg.github.io/Doing-Physics-With-Matlab/mpDocs/Cac1.pdf
- Disziplin: Elektrotechnik/Physik
- Inhalt: Reihen-RLC mit Û=10 V, f=10 kHz, R=1 kΩ, C=10 nF, L=10 mH. Dazu Lehrbuchaufgaben (R=100 Ω, C=10 µF, L=100 mH, 60 Hz u. a.).
- Funktionen: komplexe Arithmetik, Abs, Angle, Linspace, Plot
- Lösung: ja [nachgerechnet] – Î=7.20 mA, ÛR=7.20 V, ÛC=11.46 V, ÛL=4.53 V. Strom eilt um 0.244π vor. f0=15915.49 Hz. Lehrbuch 1: 0.40 A eff, 40.2 V und 91.5 V. Aufgabe 2: 0.5 A, 75 W.
- Lizenz: keine Lizenz angegeben → nur Fakten
- Eignung: A

### Drehstrom Y-Y symmetrisch mit Blindleistungskompensation (ASEE 2005, Al-Olimat u. a.)
- Quelle: https://strategy.asee.org/calculation-of-electric-quantities-in-three-phase-circuits-using-matlab.pdf
- Disziplin: Elektrotechnik (Drehstrom)
- Inhalt: Uan=110∠0° V, Leitung 5−2j Ω, Last 10+8j Ω (Y), Ziel cos φ=0.8 ind. MATLAB-Programm für Y-Y, Y-Δ, Δ-Y, Δ-Δ.
- Funktionen: komplexe Arithmetik, Abs, Angle, Conj
- Lösung: ja [nachgerechnet] – Leiterstrom 6.809 A∠−21.80°, Spannung an der Leitung 36.667 V∠−43.60°, Lastspannung 87.196 V∠16.858°. Last 3-phasig 1781.1 VA∠38.66° (pro Phase 593.70 VA). Gesamt 2246.9 VA∠21.80°. Last-cos φ 0.781, Kompensations-C 15.245 µF.
- Lizenz: © ASEE → nur Fakten
- Eignung: A

### Drehstrom unsymmetrisch mit Leitungsimpedanz und Kompensation (Yang & Lee, „Circuit Systems with MATLAB and PSpice“, Wiley 2007, Kap. 7, Leseprobe)
- Quelle: https://catalogimages.wiley.com/images/db/pdf/0470822325.c07.pdf
- Disziplin: Elektrotechnik (Drehstrom)
- Inhalt: Beispiel 7.1: 120 V eff, 60 Hz. Leitung R=0.6 Ω, L=3.1835 mH. Ungleiche Lasten A: 16 Ω/29.18 mH, B: 14 Ω/23.87 mH, C: 17 Ω/21.22 mH. Δ-Kompensation C_AB=29.62, C_BC=23.48, C_CA=21.34 µF.
- Funktionen: komplexe Arithmetik, Mldivide (Knotengleichung Sternpunkt)
- Lösung: ja – vor Kompensation: VA≈112.87∠−2.15°, Ia≈6.23∠−33.05°, Ib≈6.16∠−153.19°, Ic≈6.18∠87.43° A. Nach Kompensation: Ia≈5.21∠−2.40° A, Last-S≈1917.3+j1143.9 VA, Kompensation −j1143.9 → cos φ=1. (Vorzeichen aus PDF-Extraktion, vor Übernahme am Original prüfen.)
- Lizenz: © Wiley → nur Fakten
- Eignung: A

---

## F. Elektrotechnik: Einschwingvorgänge

### RLC-Reihenkreis, erzwungene Schwingung (Purdue MA 266 Projekt)
- Quelle: https://math.purdue.edu/~brown00/ma266-s02-RLC.pdf
- Disziplin: Elektrotechnik
- Inhalt: L Q'' + R Q' + Q/C = 10 cos(ωt) mit L=1, C=1/4, R=2, Q(0)=Q'(0)=0, t∈[0,30]. Maximum |Q| auf [10,30] für ω=1, 2, 4, 10, 20.
- Funktionen: Ode45, Max, Plot (alternativ Tf+Lsim)
- Lösung: nein (Tabelle leer) – Amplitude des eingeschwungenen Zustands [abgeleitet] 10/sqrt((4−ω²)²+4ω²): ω=1: 2.7735, ω=2: 2.5, ω=4: 0.69338, ω=10: 0.10198, ω=20: 0.025125. Einschwinganteil klingt mit e^(−t) ab, bei t≥10 vernachlässigbar.
- Lizenz: keine Angabe → nur Fakten
- Eignung: A

### RC-Ladekurve (Brown University AM33, Dobrushkin)
- Quelle: https://www.cfm.brown.edu/people/dobrush/am33/Matlab/ch2/RC.html
- Disziplin: Elektrotechnik
- Inhalt: RC-Kreis mit Konstantquelle, Pulsquelle (6 V an/aus) und periodischer Quelle. Skript RC1 mit C=0.1, R=6, V=12.
- Funktionen: Ode45, Exp, Plot
- Lösung: teilweise (Formeln) – τ=0.6 s. u_C(t)=12(1−e^(−t/0.6)), u_C(0.6)=7.585 V [abgeleitet].
- Lizenz: Seite: frei nutzbar und verbreitbar bei Namensnennung (informell) → Code mit Quellenangabe wohl übernehmbar, zur Sicherheit nur Fakten
- Eignung: A

### Schwingkreis mit Tunneldiode und weitere ODE-Aufgaben (UniBw München, Praktikum Numerische Simulation „Dynamische Systeme“)
- Quelle: https://www.unibw.de/eit_mathematik/lehre/praktikum_numerische-simulation/dynamischesysteme.pdf/@@download/file/DynamischeSysteme.pdf
- Disziplin: Elektrotechnik / Numerik
- Inhalt: Aufgabe 8: C U' = I − g(U), L I' = E − R I − U mit g(u)=2u³−u²+0.13u, R=10 Ω, C=100 µF, L=0.1 H, E=0.22 V, U(0)=0.2, I(0)=0.002 (Grenzzyklus). Aufgabe 1/2: x'=−10√x, x(0)=4, Event bei x=0. Lorenz mit eig der Gleichgewichte.
- Funktionen: Ode45 mit Events, Odeset, Eig, Plot3
- Lösung: teilweise – Aufgabe 1: x(t)=(2−5t)². Event-Zeit T=0.4. Aufgabe 3: Erhaltungsgröße c=0.6²−1/32. Für den Tunneldioden-Kreis nur eine Abbildung.
- Lizenz: keine Angabe → nur Fakten
- Eignung: A (falls Ode45 Events unterstützt, sonst B – braucht Events)

---

## G. Physik

### Wurf mit Luftwiderstand, drei Modelle (MathWorks-Doku „Compare Air Resistance Models for Projectile Motion“)
- Quelle: https://www.mathworks.com/help/matlab/data_analysis/compare-air-resistance-models-for-projectile-motion.html
- Disziplin: Physik
- Inhalt: v0=300, μ=0.02, g=9.81. Modelle: ohne Reibung, Stokes (∝v), Newton (∝v²). Winkel 15–75°, Event-Funktionen für Scheitel und Aufprall, Verfeinerung auf 15:30°.
- Funktionen: Ode45 mit Events, Sind/Cosd, Max
- Lösung: teilweise – optimaler Winkel: ohne Reibung 45°, Newton ≈ 24°, Stokes ≈ 39°. Reichweiten und Flugzeiten nur als Tabellenbild.
- Lizenz: MathWorks → nur Fakten
- Eignung: B – braucht Ode45-Events (sonst über feines Zeitgitter und Interp1 lösbar → A)

### Freier Fall mit quadratischem Luftwiderstand (Chapra, Bsp. 1.1, über MATLAB Cody 1846)
- Quelle: https://www.mathworks.com/matlabcentral/cody/problems/1846-free-fall-analytical-solution-chapra-2012-textbook-example-1-1
- Disziplin: Physik
- Inhalt: Bungee-Springer mit m=68.1 kg, c_d=0.25 kg/m, analytische Lösung v=sqrt(gm/c_d)·tanh(sqrt(g c_d/m)·t) für 0–12 s. Gut als Referenz für Ode45 und Euler.
- Funktionen: Tanh, Sqrt, Ode45 (Vergleich)
- Lösung: ja (Werte aus Chapra bekannt, hier [nachgerechnet] mit g=9.81) – v(2)=18.7292, v(4)=33.1118, v(6)=42.0762, v(8)=46.9575, v(10)=49.4214, v(12)=50.6175 m/s. v_term=51.6938 m/s.
- Lizenz: Cody-Aufgabentext MathWorks bzw. Lehrbuch Chapra → nur Fakten
- Eignung: A

### Satellitenbahn mit ode45, Energie (Doing Physics with MATLAB, „Satellite Orbits“)
- Quelle: https://d-arora.github.io/Doing-Physics-With-Matlab/mpDocs/mecSatelliteA.htm
- Disziplin: Physik (Planetenbahnen)
- Inhalt: GM=1, x0=1, y0=0, vx0=0, vy0=1.5 (Flucht), Variante vy0=1.1 (gebunden) mit Präzession bei geändertem Kraftgesetz. RelTol 1e-6.
- Funktionen: Ode45, Odeset, Linspace, Sqrt
- Lösung: teilweise [abgeleitet] – Kreisbahngeschwindigkeit 1, Umlaufzeit 2π. Fluchtgeschwindigkeit √2. vy0=1.5: E=+0.125 (ungebunden). vy0=1.1: E=−0.395, große Halbachse a=−1/(2E)=1.2658, T=2π·a^1.5=8.948 [abgeleitet]. Testbar über Energieerhaltung.
- Lizenz: keine Angabe → nur Fakten
- Eignung: A

### Modifiziertes Kepler-Problem, Energieerhaltung (Cornell CS 3220, HW 7, Bindel)
- Quelle: https://www.cs.cornell.edu/%7Ebindel/class/cs3220-s11/hw/hw7.pdf
- Disziplin: Physik / Numerik
- Inhalt: V(q)=−1/r−α/(2r³), α=0.01, q(0)=(0.4, 0), p(0)=(0, 2) (β=0.6), T=100 und 500 mit ode45, ode113 und Leapfrog. Aufgabe 1: steifes y'=λ(y−sin t)+cos t mit λ=−1e4, exakte Lösung sin t.
- Funktionen: Ode45, Ode15s, (Ode113 fehlt), Norm
- Lösung: teilweise – H0 = −0.578125 [abgeleitet], soll erhalten bleiben. Aufgabe 1: exakte Lösung y=sin(t).
- Lizenz: keine Angabe → nur Fakten
- Eignung: A (Ode113-Teil: B)

### Orbit-Labor: Geostationär, Kepler 3, Dreikörper (MIT 16.07 Lab I)
- Quelle: https://ocw.mit.edu/courses/16-07-dynamics-fall-2009/ceb788d2ba280dfd34f890510c93b947_MIT16_07F09_lab1.pdf
- Disziplin: Physik / Raumfahrtmechanik
- Inhalt: Dimensionslos (Erdradius, Tag), μ_Erde=11472, μ_Mond=141.3. Geostationäre Bahn (r≈42042 km, T=23 h 56 min 4 s). Objekt A: (10,0)/(0,20). Objekt B: (20,0)/(0,20). Dreikörper aus der Ruhe. RelTol/AbsTol 1e-6, MaxStep 0.001.
- Funktionen: Ode45, Odeset
- Lösung: teilweise – Sollrelation T²/a³ = 4π²/μ. Für Objekt A [abgeleitet]: E = 200 − 1147.2 = −947.2, a = μ/(−2E) = 6.0557, T = 2π·sqrt(a³/μ) = 0.8742 Tage.
- Lizenz: MIT OCW CC BY-NC-SA → nur Fakten
- Eignung: A

### Instationäre 1D-Wärmeleitung, explizites FD-Verfahren (J. Burkardt, Math 1091, heat_1d)
- Quelle: https://people.sc.fsu.edu/~jburkardt/classes/math1091_2020/heat_1d/heat_1d.pdf
- Disziplin: Physik (Wärmeleitung 1D)
- Inhalt: u_t = k u_xx. Hausaufgabe: k=1/9, x∈[0,3], t∈[0,1], nx=21, u(0)=u(3)=0, u(x,0)=3 sin(3x), CFL k·dt/dx²<1/2. Weitere Übungen: Stabilitätsgrenze, isolierter Stab (Neumann, Energie konstant), Ring (periodisch).
- Funktionen: Linspace, Schleifen/Matrixmultiplikation, Max, Plot
- Lösung: ja (analytisch) – g(x,t)=3 sin(3x) e^(−t), also Amplitude bei t=1: 3/e = 1.1036. Instabilität für CFL>0.5.
- Lizenz: Kurs-PDF ohne Lizenz (Burkardts m_src-Code ist meist LGPL) → nur Fakten
- Eignung: A

### Stationäre 1D-Wärmeleitung als Randwertproblem (Kitchin, „Matlab in Chemical Engineering at CMU“)
- Quelle: https://matlab.cheme.cmu.edu/2011/08/11/boundary-value-problem-in-heat-conduction
- Disziplin: Physik / Verfahrenstechnik
- Inhalt: T''=0 auf [0,5], T(0)=100, T(5)=200. Gelöst mit bvp5c, Vergleich mit analytischer Lösung. Alternative als tridiagonales FD-System.
- Funktionen: Bvp5c (fehlt) bzw. Mldivide und Diag für FD
- Lösung: ja – T(x)=100+20x (linear). bvp5c: 10 Gitterpunkte, maxerr 9.8e-16.
- Lizenz: © 2013 John Kitchin → nur Fakten
- Eignung: B – braucht bvp5c. Als FD-Gleichungssystem sofort A.

---

## H. Verfahrenstechnik: Tanks und Reaktoren

### Linearisiertes CSTR-Modell (MathWorks MPC-Doku „CSTR Model“)
- Quelle: https://www.mathworks.com/help/mpc/gs/cstr-model.html
- Disziplin: Verfahrenstechnik
- Inhalt: Exotherme Reaktion im CSTR, Arbeitspunkt CA=2 kmol/m³, T=373 K. A=[−5 −0.3427; 47.68 2.785], B=[0 1; 0.3 0], C=flipud(eye(2)), D=0. Parameter des nichtlinearen Modells (k0=34930800 1/h, E=11843, ΔH=−5960, ρCp=500, UA=150) gegeben.
- Funktionen: Ss, Eig/Pole, Step, Ode45 (nichtlineares Modell)
- Lösung: teilweise – Matrizen gegeben. Eigenwerte −1.1075 ± 1.0901j [abgeleitet], also stabil und schwingend.
- Lizenz: MathWorks → nur Fakten
- Eignung: A

### Reversible Reaktion A⇌B im Batch-Reaktor (Kitchin, CMU)
- Quelle: https://matlab.cheme.cmu.edu/2011/08/07/first-order-reversible-reaction-in-batch-reactor
- Disziplin: Verfahrenstechnik
- Inhalt: k1=1/min, k−1=0.5/min, C(0)=[1 0] mol/L, t∈[0,5] min, ode45.
- Funktionen: Ode45
- Lösung: nein (nur Plot) – analytisch [abgeleitet]: CA(t)=1/3+(2/3)e^(−1.5t), CA(5)=0.33370, Gleichgewicht CA=1/3, CB=2/3.
- Lizenz: © Kitchin → nur Fakten
- Eignung: A

### CSTR mit P-Regler für die Austrittskonzentration (Kitchin, CMU)
- Quelle: https://matlab.cheme.cmu.edu/2011/11/13/control_cstr-m
- Disziplin: Verfahrenstechnik / Regelung
- Inhalt: V=100, v0=20, CA,in=2, r=−0.1·CA. Abschnitte 0–20 ungeregelt, 20–40 P-Regler (Kp=0.5, Sollwert 0.5, Flussgrenzen 0.001…40), 40–60 mit k=0.05. Nicht glatte rechte Seite (Begrenzung).
- Funktionen: Ode45, Min/Max, Subplot
- Lösung: nein (nur Plots) – stationär ungeregelt [abgeleitet]: CA = v0·CA,in/(v0+kV) = 1.3333 mol/L.
- Lizenz: © Kitchin → nur Fakten
- Eignung: A

### Tankentleerung nach Torricelli (MATLAB Cody 57844)
- Quelle: https://www.mathworks.com/matlabcentral/cody/problems/57844-solve-an-ode-draining-tank
- Disziplin: Verfahrenstechnik / Strömung
- Inhalt: Zylindertank mit Durchmesser D, Bodenöffnung Do, Q=Cd·Ao·sqrt(2gh), g=9.81. Gesucht die Zeit von h0 bis h.
- Funktionen: Ode45 (Event) oder analytisch: t = (A/(Cd·Ao))·sqrt(2/g)·(sqrt(h0)−sqrt(h))
- Lösung: nein (Testsuite auf der Seite nicht sichtbar) – analytische Formel als Referenz.
- Lizenz: MathWorks Cody → nur Fakten
- Eignung: A (Sollwerte selbst analytisch erzeugen)

---

## Weitere Fundstellen
- https://ctms.engin.umich.edu/CTMS/ – Control Tutorials (Michigan/CMU). Weitere Systeme mit Zahlen: Tempomat, Kugel auf Balken, Flugzeug-Nickwinkel, Aircraft Pitch, Suspension-Regler, jeweils Modeling/Analysis/PID/RootLocus/Frequency/StateSpace/Digital. Sehr ergiebig für Tf/Step/Rlocus/Bode/Place/Lqr-Sollwerte (nur Fakten).
- https://matlab.cheme.cmu.edu/ – Kitchin-Blog mit über 100 kurzen MATLAB-Beispielen (Reaktoren, PFR, Dampfdruck, Regression, BVP). Viele Lösungen mit gedruckten Zahlen.
- https://edison.fel.zcu.cz/OTH/study_materials/1_seminar/ – ZČU Plzeň: kurze PDFs zu Knoten- und Maschenanalyse DC/AC und Zeigerdiagrammen, jeweils mit MATLAB-Skript und Ergebnis.
- https://www1.fh-dortmund.de/personen/Reinhard-Scholz/ – Lösungs-PDFs zu allen Kapiteln von Scholz „Grundlagen der Elektrotechnik“ mit Octave-Code (deutsch). Hier nur Kap. 6 ausgewertet.
- https://ocw.mit.edu/courses/2-003j-dynamics-and-control-i-fall-2007/ – MIT 2.003J MATLAB-Sessions (springender Ball, Feder-Masse-Dämpfer, Eigenwerte, Gebäudeschwingung) mit Lösungs-PDFs (CC BY-NC-SA, nur Fakten).
- https://www.brown.edu/Departments/Engineering/Courses/En4/Tutorials/MATLAB_tutorial_2019.pdf – Brown EN4 „Dynamics and Vibrations MATLAB tutorial“: ode45 mit Events, Wurf mit Luftwiderstand, Satellitenbahn, Starrkörper (wenige Zahlen).
- https://web.cecs.pdx.edu/~tymerski/ece241/ – Tymerski, Portland State: weitere Lösungen zur Netzwerkanalyse mit fertigen Matrizen.
- https://my.ece.utah.edu/~ece2210/ und https://my.ece.utah.edu/~ece3600/ – Utah ECE: Wochen-Notizen mit vielen Zahlenbeispielen zu Zeigern, Leistung, Drehstrom (ECE3600 Power).
- https://d-arora.github.io/Doing-Physics-With-Matlab/ – Cooper „Doing Physics with MATLAB“: hunderte Physikskripte (Schwingungen, Wärmeleitung, Elektrotechnik, Orbits), z. T. mit Zahlenergebnissen. Lizenz ungeklärt.
- https://www.github.com/vibrationtoolbox/ovtoolbox – Engineering Vibration Toolbox (Octave/MATLAB, Slater). Lizenz im Repo prüfen. Funktionen für SDOF/MDOF-Antworten als Referenz.
- https://people.sc.fsu.edu/~jburkardt/m_src/ – Burkardt-Bibliothek (fd1d_heat_steady, fd1d_heat_explicit, Truss etc.), meist LGPL, mit Testausgaben (*.txt). Gut als Testkorpus, aber LGPL-Code nicht ungeprüft ins EUPL-Repo kopieren.
- https://faculty.washington.edu/finlayso/ebook/ – Finlayson „Introduction to Chemical Engineering Computing“: Reaktor-, Tank- und Wärmeleitungsbeispiele, z. T. mit MATLAB-Code.
