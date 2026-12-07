# Regelungstechnik / Systemtheorie – Beispielsammlung mit Sollwerten

Stand: 2026-12-07. Alle URLs wurden in dieser Sitzung per WebFetch bzw. (Octave-Quellen) per curl abgerufen.

**Legende Lösung:**
- „Quelle:“ heißt: der Wert steht so auf der Seite.
- „Gegenrechnung:“ heißt: selbst nachgerechnet mit python-control 0.10.2 / SciPy 1.18 (nicht von der Quelle). Diese Werte sind als
  Testerwartung brauchbar, aber als eigene Rechnung zu kennzeichnen. Wo beides vorliegt, stimmen sie überein, sofern nicht anders vermerkt.

**Hinweis zu CTMS:** Die Originalseite ctms.engin.umich.edu war aus dieser Umgebung nicht erreichbar (Proxy 403, auch archive.org gesperrt).
Ausgewertet wurde deshalb der ältere CTM-Spiegel (Stand 1997, CMU/UMich) unter www.ece.ualberta.ca/~tchen/ctm/. Die Modelle und Zahlen
entsprechen weitgehend der heutigen CTMS-Fassung, die Spiegelseiten nutzen aber noch alte Befehle (c2dm, cloop, rlocfind). Eine Lizenz
für CTMS ließ sich nicht verifizieren: Auf den Spiegelseiten steht kein Lizenzhinweis, und die MathWorks-Kampagnenseite zu CTMS nennt nur
„© MathWorks“. **Vor jeder Code-Übernahme die Fußzeile der Originalseite manuell prüfen.** Bis dahin gilt: nur Fakten (Parameter und
Zahlenwerte), Aufgaben nachformulieren.

---

## A. Control Tutorials for MATLAB (CTM, Spiegel Uni Alberta)

### CTM Cruise Control – PI-Regler
- Quelle: https://www.ece.ualberta.ca/~tchen/ctm/examples/cruise/ccPID.html
- Disziplin: Regelungstechnik (PID)
- Inhalt: Fahrzeug P(s)=1/(m s + b), m=1000, b=50, Sprung der Höhe 10 (bzw. normiert 1). Probiert werden P Kp=100 und Kp=10000 sowie PI Kp=600/Ki=1 und Kp=800/Ki=40. Anforderungen: Tr<5 s, Überschwingen <10 %, bleibende Regelabweichung <2 %.
- Funktionen: Tf, Feedback, Step, StepInfo, Dcgain
- Lösung: teilweise. Quelle: nur qualitativ („PI 800/40 erfüllt alles“). Gegenrechnung für PI 800/40, Einheitssprung: RiseTime 2.791 s, SettlingTime 4.97 s, Overshoot 0 %, Endwert 1. Für P Kp=100 ist der Endwert 0.6667.
- Lizenz: kein Lizenzhinweis (Seite von 1997, CMU/UM) → nur Fakten
- Eignung: A

### CTM Cruise Control – Zustandsregler mit Vorfilter
- Quelle: https://www.ece.ualberta.ca/~tchen/ctm/examples/cruise/ccSS.html
- Disziplin: Regelungstechnik (Zustandsraum, Polvorgabe)
- Inhalt: A=-b/m=-0.05, B=1/m=0.001, C=1, D=0. Gewünschter Pol -1.5, danach Vorfilter Nbar.
- Funktionen: Ss, Place, Step
- Lösung: teilweise. Quelle: Nbar = 30, wurde „durch Probieren“ gefunden. Rechnerisch: K = 1450 (A-BK = -1.5). Das exakte Nbar für Endwert 1 wäre -1/(C(A-BK)^-1 B) = 1500. Die 30 der Quelle beziehen sich offenbar auf eine andere Skalierung von Eingang/Sollwert im alten m-File. Deshalb nur K und das selbst berechnete Nbar testen, nicht 30.
- Lizenz: wie oben → nur Fakten
- Eignung: A

### CTM Cruise Control – digitaler Entwurf (c2d)
- Quelle: https://www.ece.ualberta.ca/~tchen/ctm/examples/cruise/digCCRL.html
- Disziplin: Regelungstechnik (diskret)
- Inhalt: P(s)=1/(1000 s + 50), ZOH, Ts=0.02 s. Danach WOK-Entwurf mit zeta=0.6 und Wn=0.0072 rad/Sample sowie dem Kompensator (z+0.6)/(z-0.6).
- Funktionen: C2d, Rlocus
- Lösung: ja (c2d). Quelle: numDz = 1.0e-4·[0 0.1999], denDz = [1 -0.9990]. Gegenrechnung identisch (1.999e-5/(z-0.999)). Die Verstärkung gibt die Quelle nur ungefähr an: ≈4500 ohne und ≈1000 mit Kompensator.
- Lizenz: nur Fakten
- Eignung: A (für c2d; die rlocfind-Werte sind nicht testbar)

### CTM DC-Motor Drehzahl – PID-Entwurf
- Quelle: https://www.ece.ualberta.ca/~tchen/ctm/examples/motor/PID2.html
- Disziplin: Regelungstechnik (PID)
- Inhalt: J=0.01, b=0.1, K=0.01, R=1, L=0.5 ergibt G(s)=0.01/(0.005 s²+0.06 s+0.1001). Probiert werden P Kp=100 sowie PID (100,1,1), (100,200,1) und (100,200,10). Anforderungen: Ts<2 s, OS<5 %, bleibende Abweichung <1 %.
- Funktionen: Tf, Feedback, Step, StepInfo
- Lösung: teilweise. Quelle: nur qualitativ. Gegenrechnung (Einheitssprung):
  - P 100: OS 24.9 %, Endwert 0.909, Ts 0.57 s
  - PID 100/1/1: OS 1.22 %, Ts ≈166 s (sehr langsamer I-Anteil)
  - PID 100/200/1: OS 23.0 %, Ts 0.59 s
  - PID 100/200/10: OS 1.03 %, Tr 0.136 s, Ts 0.261 s
- Lizenz: nur Fakten
- Eignung: A. Gut als Testfall für StepInfo mit langsamem Pol.

### CTM DC-Motor Drehzahl – Wurzelortskurve und Lag-Glied
- Quelle: https://www.ece.ualberta.ca/~tchen/ctm/examples/motor/rlocus2.html
- Disziplin: Regelungstechnik (WOK)
- Inhalt: dieselbe Strecke, sgrid(0.8,0) und sigrid(2.3). Zuerst P-Regler per rlocfind, dann das Lag-Glied (s+1)/(s+0.01) mit Verstärkung ≈50.
- Funktionen: Rlocus, Feedback, Step, StepInfo
- Lösung: ja. Quelle: gewählter Punkt -5.9596+2.0513i, k = 10.0934, Pole -6.0000 ± 2.0511i. Gegenrechnung: Pole -6 ± 2.0511i bei k=10.0934. Die charakteristische Gleichung ist s²+12s+20.02+2k. Für das Lag-Glied mit k=50 ergibt die Gegenrechnung OS 5.67 %, Ts 1.75 s, Endwert 0.998.
- Lizenz: nur Fakten
- Eignung: A. Rlocfind ist interaktiv, deshalb den Punkt über Rlocus(sys,k) nachstellen.

### CTM DC-Motor Drehzahl – Frequenzgangentwurf
- Quelle: https://www.ece.ualberta.ca/~tchen/ctm/examples/motor/freq2.html
- Disziplin: Regelungstechnik (Bode)
- Inhalt: dieselbe Strecke. Gesucht ist |G(j10)|, danach eine Verstärkung von ≈70 bzw. 50·(s+1)/(s+0.1).
- Funktionen: Bode, Margin, Feedback, StepInfo
- Lösung: teilweise. Quelle: |G(j10)| = 0.0139. Das Endergebnis hat laut Quelle OS ≈5 %, Ts ≈2 s und eine Abweichung <1 %. Gegenrechnung: |G(j10)| = 0.013869. Mit 50(s+1)/(s+0.1) ergeben sich PM 60.2° bei 7.73 rad/s, OS 6.4 %, Ts 1.62 s und Endwert 0.980 (d. h. 2 % Abweichung, also nicht ganz <1 %).
- Lizenz: nur Fakten
- Eignung: A

### CTM DC-Motor Drehzahl – Zustandsregler
- Quelle: https://www.ece.ualberta.ca/~tchen/ctm/examples/motor/ss2.html
- Disziplin: Regelungstechnik (Polvorgabe)
- Inhalt: A=[-10 1; -0.02 -2], B=[0; 2], C=[1 0], gewünschte Pole -5±i, dazu Nbar per rscale.
- Funktionen: Ss, Place, Step
- Lösung: nein (Quelle zeigt K nicht). Gegenrechnung: K = [12.99 -1.00].
- Lizenz: nur Fakten
- Eignung: A. rscale ist keine MATLAB-Standardfunktion; Nbar = -1/(C·inv(A-BK)·B).

### CTM DC-Motor Drehzahl – digitale PID-Regelung (c2d)
- Quelle: https://www.ece.ualberta.ca/~tchen/ctm/examples/motor/digital.html
- Disziplin: Regelungstechnik (diskret)
- Inhalt: Die Strecke wird mit ZOH bei Ts=0.12 s diskretisiert. Danach PID 100/200/10 und WOK-Verstärkung K=0.2425 per rlocfind.
- Funktionen: C2d, Feedback, Step
- Lösung: ja (c2d). Quelle: numz = [0 0.0092 0.0057], denz = [1 -1.0877 0.2369]. Gegenrechnung: (0.0092 z + 0.00571)/(z² - 1.088 z + 0.2369). Ergebnis laut Quelle: Ts<2 s, OS ≈3 %.
- Lizenz: nur Fakten
- Eignung: A

### CTM DC-Motor Position – digitaler Entwurf T=1 ms
- Quelle: https://www.ece.ualberta.ca/~tchen/ctm/examples/motor2/digital.html
- Disziplin: Regelungstechnik (diskret, WOK)
- Inhalt: J=3.2284e-6, b=3.5077e-6, K=0.0274, R=4, L=2.75e-6, Position = Drehzahl/s, ZOH mit T=0.001 s. Danach Kompensator mit I-Anteil (z-0.95)/(z-1) und Nullstellen bei 0.85 sowie Verstärkung ≈450.
- Funktionen: C2d, Rlocus, Feedback, StepInfo
- Lösung: ja (c2d). Quelle: num = [0 0.0010 0.0010 0.0000], den = [1 -1.9425 0.9425 0.0000]. Gegenrechnung: (0.001039 z² + 0.001021 z + 9.5e-10)/(z³ - 1.942 z² + 0.9425 z). Ergebnis laut Quelle: Ts 0.04 s, OS ≈10 %.
- Lizenz: nur Fakten
- Eignung: A. Schlecht konditioniert (L sehr klein), daher ein guter Robustheitstest.

### CTM DC-Motor Position – Zustandsregler (steif)
- Quelle: https://www.ece.ualberta.ca/~tchen/ctm/examples/motor2/ss2.html
- Disziplin: Regelungstechnik (Polvorgabe, I-Erweiterung)
- Inhalt: A=[0 1 0; 0 -b/J K/J; 0 -K/L -R/L], B=[0;0;1/L], Pole -100±100i und -200. Die I-Erweiterung bekommt einen weiteren Pol bei -300.
- Funktionen: Place, Ss, Step
- Lösung: nein (Quelle zeigt K nicht). Gegenrechnung: K = [1.2961e-3 -2.7381e-2 -3.9989].
- Lizenz: nur Fakten
- Eignung: A. Steifes System (R/L≈1.45e6), testet die numerische Robustheit von Place.

### CTM Inverses Pendel – LQR und Beobachter
- Quelle: https://www.ece.ualberta.ca/~tchen/ctm/examples/pend/invSS.html
- Disziplin: Regelungstechnik (LQR, Beobachter)
- Inhalt: M=0.5, m=0.2, b=0.1, i=0.006, g=9.8, l=0.3, Zustand [x ẋ φ φ̇]. Gerechnet wird LQR mit Q=diag(1,0,1,0) und mit Q=diag(5000,0,100,0), jeweils R=1. Beobachterpole: -40…-43.
- Funktionen: Ss, Eig, Lqr, Place, Step
- Lösung: ja. Quelle:
  - Pole offen: 0, -0.1428, 5.5651, -5.6041
  - K(1,1) = [-1.0000 -1.6567 18.6854 3.4594]
  - K(5000,100) = [-70.7107 -37.8345 105.5298 20.9238]
  - Nbar = -70.7107
  - Pole geschlossen: -8.4910±7.9283i, -4.7592±0.8309i
  - L = 1e3·[0.0826 -0.0010; 1.6992 -0.0402; -0.0014 0.0832; -0.0762 1.7604]
  
  Gegenrechnung: alle K, Pole und eig(A) exakt bestätigt. **L weicht ab**: python-control liefert eine andere Matrix mit denselben Polen. Da Place bei MIMO nicht eindeutig ist, im Test nur eig(A-LC) prüfen, nicht L selbst.
- Lizenz: nur Fakten
- Eignung: A

### CTM Ball & Beam – Polvorgabe
- Quelle: https://www.ece.ualberta.ca/~tchen/ctm/examples/ball/bbSS.html
- Disziplin: Regelungstechnik (Polvorgabe)
- Inhalt: A=[0 1 0 0; 0 0 7 0; 0 0 0 1; 0 0 0 0], B=[0;0;0;1], C=[1 0 0 0], Pole -2±2i, -20, -80.
- Funktionen: Place, Ss, Step
- Lösung: ja. Quelle: K = 1e3·[1.8286 1.0286 2.0080 0.1040], Nbar = 1828.6. Gegenrechnung: K = [1828.571 1028.571 2008 104], identisch.
- Lizenz: nur Fakten
- Eignung: A

### CTM Flugzeug-Nickwinkel – LQR mit Vorfilter
- Quelle: https://www.ece.ualberta.ca/~tchen/ctm/examples/pitch/SSpitch.html
- Disziplin: Regelungstechnik (LQR)
- Inhalt: A=[-0.313 56.7 0; -0.0139 -0.426 0; 0 56.7 0], B=[0.232; 0.0203; 0], C=[0 0 1], R=1, Q=p·C'C mit p=1 bzw. p=50.
- Funktionen: Lqr, Ctrb/Obsv (Rang 3), Step, StepInfo
- Lösung: teilweise. Quelle: Rang Ctrb = Rang Obsv = 3, K selbst ist nicht abgedruckt. Gegenrechnung:
  - p=1: K = [-0.44506 37.86967 1.0]
  - p=50: K = [-0.64346 169.69502 7.07107], Nbar = 7.07107, Pole -0.1531 und -1.9407±2.1039i, OS 4.91 %, Tr 0.71 s, Ts 2.06 s
  
  Dasselbe Modell nutzt die MathWorks-lqr-Seite mit p=2 und p=25 (Gegenrechnung p=25: K=[-0.62725 136.67758 5.0]).
- Lizenz: nur Fakten
- Eignung: A

### CTM PID-Tutorial – Feder-Masse-Dämpfer
- Quelle: https://www.ece.ualberta.ca/~tchen/ctm/PID/PID.html
- Disziplin: Regelungstechnik (PID)
- Inhalt: G(s)=1/(s²+10 s+20). Probiert werden P 300, PD 300/10, PI 30/70 und PID 350/300/50.
- Funktionen: Tf, Feedback, Step, StepInfo
- Lösung: teilweise. Quelle: Endwert offen 0.05 (Abweichung 0.95). Gegenrechnung:
  - P 300: OS 40.1 %, Endwert 0.9375, Ts 0.78 s
  - PD: OS 15.3 %, Ts 0.29 s
  - PI: OS 1.26 %, Tr 0.40 s, Ts 0.63 s
  - PID: OS 0 %, Tr 0.055 s
- Lizenz: nur Fakten
- Eignung: A

### CTM Digital-Tutorial – c2d Übertragungsfunktion und Zustandsraum
- Quelle: https://www.ece.ualberta.ca/~tchen/ctm/digital/digital.html
- Disziplin: Regelungstechnik (diskret)
- Inhalt: (1) 1/(s²+10s+20) mit ZOH bei Ts=0.01. (2) Dasselbe als ss, A=[0 1;-20 -10]. (3) Diskrete Strecke 1/(z²-0.3z+0.5) mit Ts=0.05. (4) WOK von (z-0.3)/(z²-1.6z+0.7).
- Funktionen: C2d, Ss, Step (diskret), Pzmap/Damp, Rlocus
- Lösung: ja.
  - Quelle (1): num = 1e-4·[0 0.4837 0.4678], den = [1 -1.9029 0.9048]
  - Quelle (2): F = [0.9990 0.0095; -0.1903 0.9039], G = [0.0000; 0.0095]
  - Quelle (3): Wn ≈28.2 rad/s, ζ≈0.25, geschätzt Tr 0.06 s, Ts 0.65 s, OS 45 %
  - Gegenrechnung (1) und (2) identisch (G = [4.84e-5; 9.513e-3]). Gegenrechnung (3): Pole 0.15±0.691i mit |z|=0.7071, StepInfo diskret Ts 0.65 s, **OS 56 %**. Die 45 % der Quelle sind eine Faustformel-Schätzung.
- Lizenz: nur Fakten
- Eignung: A

### CTM Zustandsraum-Tutorial – Magnetschwebekugel
- Quelle: https://www.ece.ualberta.ca/~tchen/ctm/state/state.html
- Disziplin: Regelungstechnik (Polvorgabe, Beobachter)
- Inhalt: A=[0 1 0; 980 0 -2.8; 0 0 -100], B=[0;0;100], C=[1 0 0]. Polsätze {-10±10i, -50} und {-20±20i, -100}, Beobachterpole -100, -101, -102.
- Funktionen: Eig, Place, Ss, Lsim (mit Anfangswert)
- Lösung: teilweise. Quelle: eig(A) = 31.3050, -31.3050, -100.0000. Gegenrechnung:
  - K1 = [-280.714 -7.7857 -0.3], Nbar1 = -35.714
  - K2 = [-775.714 -20.643 0.4], Nbar2 = -285.714
  - L = [203; 11282; 0]
- Lizenz: nur Fakten
- Eignung: A

### CTM Frequenzgang-Tutorial – Phasenreserve, Bandbreite
- Quelle: https://www.ece.ualberta.ca/~tchen/ctm/freq/freq.html
- Disziplin: Regelungstechnik (Bode)
- Inhalt: (1) G=50/(s³+9s²+30s+40) und 100·G. (2) Bandbreite von 1/(s²+0.5s+1). (3) PI-Entwurf an 10/(1.25s+1).
- Funktionen: Bode, Margin, Bandwidth (fehlt ggf.)
- Lösung: teilweise. Quelle: PM ≈100°, mit Faktor 100 PM ≈-60°, Bandbreite ≈1.4 rad/s. Gegenrechnung:
  - G: GM 4.6 bei 5.477 rad/s, PM 100.66° bei 1.848 rad/s
  - 100·G: GM 0.046, PM -59.63° bei 16.89 rad/s
  - Bandbreite 1.4839 rad/s
- Lizenz: nur Fakten
- Eignung: A für Margin. B für Bandwidth, falls diese Funktion fehlt (sonst über Bode auswerten).

## B. MathWorks-Dokumentation (Control System Toolbox)
Lizenz für alle Einträge dieses Abschnitts: Copyright MathWorks → nur Eingaben und Zahlenergebnisse als Fakten, Code nicht kopieren.

### lqr – Wagen-Pendel-Modell
- Quelle: https://www.mathworks.com/help/control/ref/lti.lqr.html
- Disziplin: Regelungstechnik (LQR)
- Inhalt: A=[0 1 0 0; 0 -0.1 3 0; 0 0 0 1; 0 -0.5 30 0], B=[0;2;0;5], Q=diag(1,0,1,0), R=1
- Funktionen: Lqr
- Lösung: ja. Quelle: K = [-1.0000 -1.7559 16.9145 3.2274], S = [1.5346 1.2127 -3.2274 -0.6851; 1.2127 1.5321 -4.5626 -0.9640; -3.2274 -4.5626 26.5487 5.2079; -0.6851 -0.9640 5.2079 1.0311], P = -0.8684±0.8523i, -5.4941±0.4564i. Gegenrechnung identisch.
- Lizenz: nur Fakten
- Eignung: A

### care – Riccati-Gleichung
- Quelle: https://www.mathworks.com/help/control/ref/care.html
- Disziplin: Regelungstechnik (Riccati)
- Inhalt: A=[-3 2; 1 1], B=[0;1], Q=C'C mit C=[1 -1], R=3
- Funktionen: Care
- Lösung: ja. Quelle: X = [0.5895 1.8216; 1.8216 8.8188], L = [-1.4370; -3.5026], G = [0.6072 2.9396]. Gegenrechnung identisch. **Achtung:** Der Octave-Test (s. u.) erwartet L in der anderen Reihenfolge [-3.5026; -1.4370], also Eigenwerte sortiert vergleichen.
- Lizenz: nur Fakten
- Eignung: A

### place – Beispiele inkl. komplexer Pole und Beobachter
- Quelle: https://www.mathworks.com/help/control/ref/place.html
- Disziplin: Regelungstechnik (Polvorgabe)
- Inhalt: (1) A=[-1 -2; 1 0], B=[2;0], p=[-1 -2], danach p=[-2 -3]. (3) Strecke 8/(s²+4s+2), p=-2±2i. (4) Beobachter mit A=[-1 -0.75; 1 0], C=[1 1], p=[-2 -3].
- Funktionen: Place, Ss, StepInfo
- Lösung: teilweise. Quelle:
  - (1) StepInfo: RiseTime 2.5901, SettlingTime 4.6002, Overshoot 0, Peak 0.9992, PeakTime 7.7827. Bei p=[-2 -3]: RiseTime 1.4130, SettlingTime 2.4766, Peak 0.3331.
  - (3) K = [0 1.5000]. Das hängt von der ss-Realisierung ab (MATLAB-Kanonikform).
  
  Gegenrechnung (1): K = [1 0] bzw. [2 2].
- Lizenz: nur Fakten
- Eignung: A. StepInfo-Werte hängen von der C-Matrix im Doku-Beispiel ab, also vor der Übernahme nachstellen.

### pidtune – Strecke 1/(s+1)³
- Quelle: https://www.mathworks.com/help/control/ug/pid-controller-design-at-the-command-line.html (dazu https://www.mathworks.com/help/control/ref/dynamicsystem.pidtune.html)
- Disziplin: Regelungstechnik (PID-Tuning)
- Inhalt: sys = zpk([],[-1 -1 -1],1). Gerechnet werden PI ohne Vorgabe, PI mit wc=1 und PIDF mit wc=1. Zusätzlich: pidstd, die diskrete Strecke c2d(tf([1 1],[1 5 6]),0.1) und PID2 an 1/(s²+0.5s+0.1) mit wc=1.5.
- Funktionen: Pidtune, Zpk, Margin
- Lösung: ja. Quelle:
  - PI: Kp 1.14, Ki 0.454, wc 0.5205, PM 60°
  - PI mit wc=1: Kp 2.83, Ki 0.0495, PM 43.9973°
  - PIDF mit wc=1: Kp 2.72, Ki 0.985, Kd 1.72, Tf 0.00875, PM 60°
  - pidstd: Kp 2.18, Ti 2.57, Td 0.642
  - PID2: Kp 1.26, Ki 0.255, Kd 1.38, b 0.665, c 0
- Lizenz: nur Fakten
- Eignung: A mit Vorbehalt. Der Tuning-Algorithmus ist proprietär, daher sind exakte Gains nur annähernd reproduzierbar. Prüfbar sind wc und PM des Ergebnisses (z. B. Margin(C*G) → PM 60° bei 0.5205 rad/s).

### allmargin – Totzeitreserve
- Quelle: https://www.mathworks.com/help/control/ref/dynamicsystem.allmargin.html
- Disziplin: Regelungstechnik (Stabilitätsreserven)
- Inhalt: (1) L = 25/(s³+10s²+10s+10). (2) L = (s-1e-3)/(s²+2s) mit und ohne Focus [1e-3, Inf].
- Funktionen: Allmargin, Margin
- Lösung: ja. Quelle:
  - (1) GM 3.6000 bei 3.1623, PM 29.1104° bei 1.7844, DelayMargin 0.2847 s, Stable 1. Gegenrechnung identisch.
  - (2) PM 76.4633° bei 0.4859, DelayMargin 2.7467, Stable 0 bzw. 1 (mit Focus)
- Lizenz: nur Fakten
- Eignung: A für Margin. Für DelayMargin B, falls Allmargin fehlt (dann DM = PM·π/180/ωc).

### pade – Padé-Approximation der Totzeit
- Quelle: https://www.mathworks.com/help/control/ref/dynamicsystem.pade.html und https://www.mathworks.com/help/control/ug/time-delay-approximation-in-continuous-time-open-loop-model.html
- Disziplin: Regelungstechnik (Totzeit)
- Inhalt: (1) T=1.8, N=2. (2) exp(-2.6s)/(s²+0.9s+1) mit N=1. (3) T=0.1, N=3.
- Funktionen: Pade, Tf
- Lösung: ja. Quelle:
  - (1) num = [1 -3.3333 3.7037], den = [1 3.3333 3.7037]
  - (2) (-s+0.7692)/(s³+1.669s²+1.692s+0.7692)
  - (3) (-s³+120s²-6000s+1.2e5)/(s³+120s²+6000s+1.2e5)
  
  Gegenrechnung identisch.
- Lizenz: nur Fakten
- Eignung: A

### Totzeit im geschlossenen Kreis (Padé)
- Quelle: https://www.mathworks.com/help/control/ug/time-delay-approximation-in-continuous-time-closed-loop-model.html
- Disziplin: Regelungstechnik (Totzeit, PID)
- Inhalt: G=(s+1)/(s²+0.68s+1)·exp(-4.2s), C=pid(0.06,0.15,0.006), T=feedback(G·C,1), dazu Padé-Ordnung 1 und 3.
- Funktionen: Pade, Feedback, Step, Bode, Pole
- Lösung: teilweise. Quelle: InternalDelay = 4.2. Gegenrechnung der Pole von T:
  - N=1: -0.3054±0.8158i, -0.2444±0.1870i
  - N=3: -0.5535±1.1927i, -1.2504, -0.6210, -0.2655±0.3341i
- Lizenz: nur Fakten
- Eignung: A (mit Pade). Eine echte interne Totzeit wäre B.

### Smith-Prädiktor (lange Totzeit)
- Quelle: https://www.mathworks.com/help/control/ug/control-of-processes-with-long-dead-time-the-smith-predictor.html
- Disziplin: Regelungstechnik (Totzeit)
- Inhalt: P = 5.6/(40.2s+1)·exp(-93.9s). Erst PI per pidtune (Bandbreite 0.006), dann Smith-Prädiktor mit Filter F=1/(20s+1) und PI (Bandbreite 0.08, PM 90°). Zum Robustheitstest dienen P1=5/(38s+1)e^{-90s} und P2=6/(42s+1)e^{-100s}.
- Funktionen: Pidtune, Feedback (mit Totzeit), Step, Pade
- Lösung: teilweise. Quelle:
  - PI: Kp 0.0501, Ti 47.3
  - Smith-PI: Kp 0.574, Ti 40.2
  - Störgrößen-Variante: Kp 0.144, Ti 40.2
  - Ts des einfachen PI ≈600 s
  
  Gegenrechnung (Pade 5. Ordnung) für den einfachen PI: PM 60.0° bei 0.0060 rad/s, GM 2.79.
- Lizenz: nur Fakten
- Eignung: B – braucht Totzeit-LTI (exp(-Ts)) bzw. Pidtune mit Totzeit. Mit Pade-Ersatz ist es A.

### kalman – stationäres Kalman-Filter (diskret)
- Quelle: https://www.mathworks.com/help/control/ref/kalman.html und https://www.mathworks.com/help/control/ug/kalman-filtering.html
- Disziplin: Regelungstechnik (Beobachter / Kalman)
- Inhalt: A=[1.1269 -0.4940 0.1129; 1 0 0; 0 1 0], B=[-0.3832; 0.5919; 0.5191], C=[1 0 0], Prozessrauschen über B, R=1. Gerechnet mit Q=1 (Referenzseite) bzw. Q=2.3 (Beispielseite).
- Funktionen: Kalman, Dare
- Lösung: ja. Quelle:
  - Q=1: L = [0.3586; 0.3798; 0.0817]
  - Q=2.3: Mx = [0.5345; 0.0101; -0.4776], Messfehler-Kovarianz 0.9871, Schätzfehler-Kovarianz nach Filter 0.3479 (die beiden Kovarianzen stammen aus einer Zufalls-Simulation, also nicht exakt testbar)
  
  Gegenrechnung von L und Mx über DARE identisch.
- Lizenz: nur Fakten
- Eignung: B – Kalman fehlt in der Liste, über Dare ist der Fall aber sofort testbar (A).

### rlocus – Pole und Verstärkungen
- Quelle: https://www.mathworks.com/help/control/ref/dynamicsystem.rlocus.html
- Disziplin: Regelungstechnik (WOK)
- Inhalt: sys = (3s²+1)/(9s³+7s²+5s+6), [r,k] = rlocus(sys), dazu sys = (0.5s²-1)/(4s⁴+3s²+2) mit k = 1:0.5:5.
- Funktionen: Rlocus, Roots
- Lösung: teilweise. Quelle: k(39) = 6.3527 mit Polen -2.8685, -0.0134±0.6916i. Die Quelle gibt auch die komplette k-Liste (53 Werte) an. Diese ist adaptiv und damit implementierungsabhängig, also nicht 1:1 testen. Gegenrechnung der Pole für k=6.3527 identisch. Zweites System, Gegenrechnung:
  - k=1: ±0.1768±0.6847i
  - k=3: ±1.1468i, ±0.4360
  - k=5: ±1.3391i, ±0.6467
- Lizenz: nur Fakten
- Eignung: A (Rlocus(sys,k) mit fest vorgegebenem k)

### zpk – Darstellung und Konversion
- Quelle: https://www.mathworks.com/help/control/ref/zpk.html
- Disziplin: Systemtheorie (LTI-Darstellung)
- Inhalt: (1) z=0, p=[1±i, 2], k=-2. (2) diskret: z=[1 2 3], p=[6 5 4], k=7, Ts=0.1. (5) z=4, p=-1±2i, k=3, Ts=0.05. Dazu s=zpk('s') und s/(s²+2s+10).
- Funktionen: Zpk, Tf
- Lösung: ja (Anzeigeform). Quelle:
  - (1) -2 s/((s-2)(s²-2s+2))
  - (2) 7(z-1)(z-2)(z-3)/((z-6)(z-5)(z-4))
  - (5) 3(z-4)/(z²+2z+5)
- Lizenz: nur Fakten
- Eignung: A (Test der Display-Formatierung mit komplexen Polpaaren)

### c2d mit gebrochener Totzeit
- Quelle: https://www.mathworks.com/help/control/ref/dynamicsystem.c2d.html
- Disziplin: Regelungstechnik (diskret, Totzeit)
- Inhalt: h = tf(10,[1 3 10],'IODelay',0.25), c2d mit Ts=0.1 (ZOH). Dazu Tustin mit Thiran-Filter für ss(tf([1 2],[1 4 2])) und InputDelay 2.7.
- Funktionen: C2d (mit Totzeit), Tf
- Lösung: ja. Quelle: hd = z^-3·(0.01187z²+0.06408z+0.009721)/(z²-1.655z+0.7408). Tustin ohne Delay-Anteil: A=[-0.4286 -0.5714; 0.2857 0.7143], B=[0.5714; 0.2857], C=[0.2857 0.7143], D=0.2857. Gegenrechnung des Nenners (ohne Totzeit) identisch. Überschneidung mit dem bereits vorhandenen c2d-Material, neu ist nur der Totzeitanteil.
- Lizenz: nur Fakten
- Eignung: B – braucht Totzeit-Unterstützung in C2d. Der Tustin-Teil ist A.

## C. Hochschulmaterial

### UVic ELEC 360 – Lead-Kompensator per Bode (MATLAB-Sitzungsprotokoll)
- Quelle: https://www.ece.uvic.ca/~panagath/ELEC360/compensat/lead_c.out
- Disziplin: Regelungstechnik (Lead-Entwurf)
- Inhalt: G=4/(s(s+2)), Kv=20 gefordert. Lead-Glied mit 38° Phasenanhebung, gewählte Durchtrittsfrequenz 9 rad/s.
- Funktionen: Tf, Margin, Feedback, Pole, Damp
- Lösung: ja. Quelle:
  - Unkompensiert: PM 17.96° bei 6.1685, Pole -1±6.245i, ζ 0.1581
  - a = 0.2379, Kc = 42.0375, C = Kc(s+4.3896)/(s+18.4527)
  - Kompensiert: PM 50.634° bei 8.9217, GM Inf, Pole -7.0161±8.1077i und -6.4205, ζ 0.6544
  
  Gegenrechnung identisch. (Die unkompensierte Angabe gilt für K=10, also Kv=20.)
- Lizenz: kein Lizenzhinweis; Kursmaterial „nicht weiterverbreiten“ → nur Fakten, Aufgabe nachformulieren
- Eignung: A

### UVic ELEC 360 – Lag-Kompensator per Bode
- Quelle: https://www.ece.uvic.ca/~panagath/ELEC360/compensat/lag_c.out
- Disziplin: Regelungstechnik (Lag-Entwurf)
- Inhalt: G=1/(0.5s³+1.5s²+s), Kv=5, gewünschte PM 52°
- Funktionen: Margin, Feedback, Pole
- Lösung: ja. Quelle:
  - Unkompensiert (K=5): instabil, PM -12.99° bei 1.802, GM -4.437 dB bei 1.4142, Pole -3.3089 und 0.1545±1.7316i
  - Lag-Glied (s+0.1)/(s+0.010391) mit Kc=0.5196
  - Kompensiert: PM 40.94° bei 0.4683, GM 13.97 dB bei 1.3157, Pole -2.3245, -0.2823±0.5372i, -0.1214
  
  Gegenrechnung identisch.
- Lizenz: wie oben → nur Fakten
- Eignung: A. Sehr guter Margin-Test inkl. instabilem Kreis und negativer Reserve.

### MIT OCW 16.30 – LQR von Hand und mit lqr
- Quelle: https://ocw.mit.edu/courses/16-30-feedback-control-systems-fall-2010/c2c336c787d150d55873a98dfbd75e0f_MIT16_30F10_rec07.pdf
- Disziplin: Regelungstechnik (LQR, Riccati)
- Inhalt: A=[-1 0; -1 0], B=[1;0], Q=I, R=1, Riccati-Lösung von Hand. Die Matrizen sind im PDF-Text verstümmelt und wurden aus den abgedruckten Skalargleichungen rekonstruiert. Zweites Beispiel: A=[0 1;-8 -6], B=[0 0;1 1], C=[2 1;-4 -2] mit Steuerbarkeit/Beobachtbarkeit.
- Funktionen: Lqr, Care, Ctrb, Obsv, Rank
- Lösung: ja. Quelle: P = [1 -1; -1 2], K = [1 -1]. Zweites Beispiel: Rang Ctrb = 2, Rang Obsv = 1, G(s) = 1/(s+4)·[1 1; -2 -2]. Gegenrechnung von K und P identisch, Pole des geschlossenen Kreises doppelt bei -1.
- Lizenz: MIT OCW CC BY-NC-SA 4.0 → wegen NC nicht EUPL-kompatibel, nur Fakten
- Eignung: A

### TU Wien Automatisierung – Klausurlösung Zustandsregler
- Quelle: https://www.acin.tuwien.ac.at/file/teaching/bachelor/automatisierung/klausuren/201106_Loesungen.pdf
- Disziplin: Regelungstechnik (Polvorgabe, Beobachtbarkeit, Routh)
- Inhalt: (2b) A=[0 1 0; 0 0 1; -3 1 2], b=[0;0;10], Pole -3, -5, -7, Konvention u = kᵀx. (2c) Beobachtbarkeit mit cᵀ=[0 1 0]. (1b) G(z)=0.0145z/(z²-0.4z+0.85), Ta=0.1. (4c) P-Regelung von 1/((s-1)(s+8)).
- Funktionen: Place, Obsv, Rank, Dcgain
- Lösung: ja. Quelle:
  - kᵀ = [-10.2 -7.2 -1.7]; das MATLAB-Place liefert K = +[10.2 7.2 1.7] (Gegenrechnung bestätigt)
  - Die Beobachtbarkeitsmatrix ist gleich A, also voller Rang
  - G(1) = 0.01
  - Stabil für Kp > 8
- Lizenz: © TU Wien ACIN, keine Lizenz → nur Fakten
- Eignung: A. Guter Test der Vorzeichenkonvention.

### TU Graz Skriptum RT2 – Polvorgabe per Diophantischer Gleichung
- Quelle: https://www.tugraz.at/fileadmin/user_upload/Institute/IRT/Aufgabensammlung/Regelungstechnik_II/Regelungstechnik_2_SS2023.pdf
- Disziplin: Regelungstechnik (Polvorgabe im Frequenzbereich)
- Inhalt: Strecke P=1/(s²+2), gewünschter Nenner (s+1)³. Das lineare Gleichungssystem lässt sich laut Skript „z. B. in Matlab“ lösen.
- Funktionen: Conv, Mldivide, Feedback, Pole
- Lösung: ja. Quelle: R(s) = (s-5)/(s+3). Gegenrechnung: Pole von feedback(R·P) dreifach bei -1. Das ist numerisch heikel, Toleranz ≈1e-5 wegen der Mehrfachwurzel.
- Lizenz: © TU Graz IRT → nur Fakten
- Eignung: A

### TU Graz Skriptum RT2 – Frequenzkennlinienverfahren mit Lead-Glied
- Quelle: https://www.tugraz.at/fileadmin/user_upload/Institute/IRT/Aufgabensammlung/Regelungstechnik_II/Regelungstechnik_2_SS2023.pdf
- Disziplin: Regelungstechnik (Bode-Entwurf)
- Inhalt: P=10/(s+1)², Vorgaben tr=3 s, Mp=1.1, e∞=0, daraus ωc=0.5 und φr=60°
- Funktionen: Margin, Feedback, StepInfo
- Lösung: ja. Quelle: R(s) = 0.041·(1+s/0.33)/(s·(1+s/0.76)), m=2.28. Gegenrechnung: PM 60.3° bei 0.497 rad/s, GM 4.32, Sprungantwort OS 7.6 %, Tr 2.47 s, Ts 11.7 s.
- Lizenz: © TU Graz IRT → nur Fakten
- Eignung: A

### Uni Freiburg Systemtheorie – Übung 11, Wagen-Pendel mit place
- Quelle: https://www.imtek.uni-freiburg.de/data/lehrstuehle/systemtheorie/dokumente/lehre/systemtheorie-und-regelungstechnik/exercise11.pdf
- Disziplin: Regelungstechnik (Polvorgabe, Beobachter, PID-Antiwindup)
- Inhalt: A=[0 1 0 0; 0 -0.2 1.962 0; 0 0 0 1; 0 -0.5 29.43 0], B=[0;1;0;2.5]. Pole -1, -1.5, -2, -2.5, danach Beobachter mit C=[1 0 0.4 0]. Teil 1: PID mit KP=2.3523, TI=2.7582, TD=0.6620 in Simulink, mit Sättigung ±0.5.
- Funktionen: Ctrb, Rank, Place, Lsim mit Anfangswert, (Simulink)
- Lösung: nein (nur Aufgaben). Gegenrechnung: Rang Ctrb = 4, K = [-0.30581 -0.98491 18.99432 3.11397].
- Lizenz: keine Angabe → nur Fakten
- Eignung: A (Simulink-Teil B)

### TU Wien Fachvertiefung UE2 – Euler vs. ode45 vs. step vs. c2d
- Quelle: https://www.acin.tuwien.ac.at/file/teaching/bachelor/fachvertiefung/Uebung/SS22/FachvertiefungUE2_Systemanalyse_mit_MatlabSimulink.pdf
- Disziplin: Systemtheorie (Simulation, Diskretisierung)
- Inhalt: ẋ1=x2, ẋ2=-x1-2x2+u, y=x1, simuliert über 0…10 s. Verglichen werden expliziter Euler (Ta=0.5), ode45, step und c2d-ZOH (Ta=0.5). Weitere Teilaufgabe: Polynomaufgabe p1=s³+3s²+4s+9, p2=charpoly([-1 2;-3 10]).
- Funktionen: Ode45, Step, C2d, Conv, Roots, Poly
- Lösung: nein. Gegenrechnung:
  - Φ = [0.9098 0.30327; -0.30327 0.30327], Γ = [0.0902; 0.30327]
  - Kontinuierliche Sprungantwort: Tr 3.349 s, Ts 5.861 s, OS 0 (doppelter Pol -1)
  - p2 = s²-9s-4, nicht Hurwitz
- Lizenz: © A. Kugi, TU Wien → nur Fakten
- Eignung: A (Poly ggf. prüfen)

### Hiroshima Univ. (Saeki) – Modern Control mit MATLAB
- Quelle: https://home.hiroshima-u.ac.jp/saeki/Appendix/ModernControl_Matlab.pdf
- Disziplin: Regelungstechnik (Polvorgabe, LQ, LQG, Servo)
- Inhalt: (5) A=[0 1; 0 -1], B=[0;1], Pole -1±2j. (8) LQ für den Doppelintegrator mit Q=diag(1,0) und R=0.1, 1, 10. (9) LQG mit Q=I, R=1, V=I, W=1.
- Funktionen: Place, Lqr, Kalman/Lqe, Lsim
- Lösung: teilweise. Quelle: F = [5 1] für (5) ist im Text angegeben. Gegenrechnung (8):
  - R=0.1: K = [3.1623 2.5149], Pole -1.2574±1.2574i
  - R=1: K = [1 1.4142]
  - R=10: K = [0.3162 0.7953]
  
  Analytisch gilt K = [r^-1/2, √2·r^-1/4].
- Lizenz: keine Angabe (japanisches Lehrbuch-Begleitmaterial) → nur Fakten
- Eignung: A (LQG-Teil B, wegen Kalman)

### TU Ilmenau – Übungsklausur Digitale Regelung
- Quelle: https://www.tu-ilmenau.de/fileadmin/Bereiche/IA/regelungstechnik/lehre/Digitale_Regelung/UK/dr-uebungsklausur-01.pdf
- Disziplin: Regelungstechnik (diskret, Deadbeat, Realisierung)
- Inhalt: Strecke A=[0 1; -2 4], b=[0;1], cᵀ=[1 0] mit I-Erweiterung und Deadbeat-Zustandsregler (alle Pole bei 0). Zusätzlich die Regelungsnormalform von G(z)=(z-3)/(z⁴+2z²-z+1).
- Funktionen: Place/Acker (Pole bei 0), Ss, Tf2ss
- Lösung: nein. Die Klausur gibt nur den Ersatzwert k̃ᵀ=[1 2 1] vor, ausdrücklich nicht als Lösung. Sie ist für die Rechnung von Hand gedacht.
- Lizenz: keine Angabe → nur Fakten
- Eignung: A (Acker mit Polen bei 0; Place scheitert bei mehrfachen Polen > Rang B, guter Negativtest)

## D. GNU Octave control-Paket (Testblöcke als Referenzwerte)
Lizenz für diesen Abschnitt: Octave-Quellen GPLv3 → Code NICHT übernehmen, nur Eingaben und Sollwerte als Fakten.

### Octave margin – kontinuierlich und diskret
- Quelle: https://raw.githubusercontent.com/gnu-octave/pkg-control/main/inst/margin.m (Testblock am Ende)
- Disziplin: Regelungstechnik (Stabilitätsreserven)
- Inhalt: G = 24/(s³+6s²+11s+6), außerdem c2d(G, 0.3)
- Funktionen: Margin, C2d
- Lösung: ja. Quelle (Toleranz 1e-2):
  - kontinuierlich: GM 2.50 bei 3.32, PM 35.43° bei 2.06
  - diskret: GM 1.41 bei 2.48, PM 18.60° bei 2.04
  
  Gegenrechnung: 2.5/35.425°/3.3166/2.0639 bzw. 1.4121/18.602°/2.4775/2.0437.
- Lizenz: nur Fakten
- Eignung: A

### Octave care/dare – Riccati-Referenzwerte
- Quelle: https://raw.githubusercontent.com/gnu-octave/pkg-control/main/inst/care.m und https://raw.githubusercontent.com/gnu-octave/pkg-control/main/inst/dare.m
- Disziplin: Regelungstechnik (Riccati)
- Inhalt:
  - care: Doppelintegrator mit Q=C'C (C=[I;0]) und R=1
  - dare: a=[0.4 1.7; 0.9 3.8], b=[0.8; 2.1], Q=C'C mit C=[1 -1], R=3
- Funktionen: Care, Dare
- Lösung: ja. Quelle:
  - care: X = [1.7321 1; 1 1.7321], L = -0.8660±0.5i, G = [1 1.7321]
  - dare: X = [1.5354 1.2623; 1.2623 10.5596], L = {-0.0022, 0.2454}, G = [0.4092 1.7283]
  
  Gegenrechnung dare identisch.
- Lizenz: nur Fakten
- Eignung: A

### Octave place / kalman – Kurztests
- Quelle: https://raw.githubusercontent.com/gnu-octave/pkg-control/main/inst/place.m und https://raw.githubusercontent.com/gnu-octave/pkg-control/main/inst/kalman.m
- Disziplin: Regelungstechnik
- Inhalt:
  - place: A=[0 1; 3 2], B=[0;1], P=[-1 -0.5]
  - kalman: sys = ss(-2,1,1,3), Q=R=N=1
- Funktionen: Place, Kalman
- Lösung: ja. Quelle:
  - place: K = [3.5 3.5] (Toleranz 2·eps). Gegenrechnung identisch.
  - kalman: Schätzer-Matrix [a b; c d] = [-2.25 0.25; 1 0; 1 0], Verstärkung 0.25, P = 0
- Lizenz: nur Fakten
- Eignung: A für place. B für kalman (Kalman fehlt).

---

## Weitere Fundstellen
- https://www.ece.ualberta.ca/~tchen/ctm/ – vollständiger CTM-Spiegel (1997). Noch nicht ausgewertet: Bus Suspension (examples/susp/), Pitch-PID/WOK/Bode, Ball&Beam PID/WOK/Bode/digital (bbPID.html, bbRL.html …), Cruise WOK/Bode (ccRL.html, ccFR.html). Die Seiten heißen nicht einheitlich, daher Links über die Indexseiten der Beispiele holen.
- https://github.com/gnu-octave/pkg-control/tree/main/inst – über 100 Funktionen mit `%!assert`-Blöcken (oft SLICOT-Referenzwerte). Lohnend: lyap, dlyap, hinfsyn, h2syn, sigma, norm, balred, zero, pole. Nur Fakten (GPL).
- https://cs400-web.cs.wisc.edu/nchou/s/matlab-2020b/ – Spiegel der MATLAB-R2020b-Doku, falls mathworks.com einzelne Seiten blockiert (z. B. pidtune, lqi, dlqr; die waren hier teils nicht abrufbar).
- https://www.tugraz.at/fileadmin/user_upload/Institute/IRT/Aufgabensammlung/ – Aufgabensammlungen RT1–RT3, Regelungssysteme und Systemdynamik der TU Graz, mit durchgerechneten Beispielen (deutsch).
- https://www.acin.tuwien.ac.at/file/teaching/bachelor/automatisierung/klausuren/ – weitere TU-Wien-Klausuren mit Lösungen (z. B. 200605_Loesungen.pdf), deutsch, mit Zahlenergebnissen.
- https://ocw.mit.edu/courses/16-30-feedback-control-systems-fall-2010/ – Assignments und Recitations mit MATLAB-Lösungen (CC BY-NC-SA, nur Fakten).
- https://github.com/aras-labs/Modern_Control – MATLAB/Simulink-Skripte zu Taghirad „An Introduction to Modern Control“, nach Kapiteln geordnet, **MIT-Lizenz** (Code übernehmbar mit Hinweis). Lohnt eine eigene Auswertung.
- https://www.mathworks.com/campaigns/products/control-tutorials.html – Live-Script-Fassung der CTMS-Tutorials (© MathWorks).
