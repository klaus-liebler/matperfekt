# Numerik – frei auffindbare MATLAB/Octave-Beispiele mit Sollwerten

Stand: 2026-12-07. Fachgebiet: Numerik, lineare Algebra, Nullstellen, Optimierung, Interpolation/Splines, Quadratur, ODEs, Iterationsverfahren.

Vorbemerkungen:
- Alle URLs wurden per Abruf geprüft. Zahlen stammen von den Seiten, außer wo „(eigene Rechnung)“ steht.
- Eignung bezieht sich auf die MatPerfekt-API (Stand des Repos `dotnet/MatPerfekt.Compiler/Api`). Vorhanden u. a.: Interp1 (linear/nearest/previous/next/pchip, **kein** "spline"), Trapz, Cumsum, Kron, Cross, Chol, Polyfit/Polyval, Conv, Roots, Hilb, Logspace, Ode45/Ode23/Ode15s/Ode23s (laut BRIEF). **Fehlen**: Cumtrapz, Polyder, Polyint, Deconv, Spline/Ppval, Fzero, Fminsearch, Fminbnd, Fsolve, Integral/Quad, Deval, Bvp4c, Vander, Rref, Besselj, Humps.
- Überschneidung mit bereits vorhandenen Doku-Beispielen (lu, qr, chol, trapz, interp1, ode45, polyfit, mldivide, cond, norm) ist jeweils vermerkt; die hier gesammelten Fälle stammen aus anderen Quellen und haben andere Eingaben.
- Rosetta Code ließ sich nur über WebFetch (zwischengespeicherte Kopie) lesen, direkter Download (curl) wird vom Proxy blockiert.

---

## A. Nullstellen und Optimierung

### fzero – Doku-Beispiele (MathWorks)
- Quelle: https://www.mathworks.com/help/matlab/ref/fzero.html
- Disziplin: Numerik / Nullstellen
- Inhalt: Mehrere skalare Nullstellenprobleme mit Startpunkt oder Einschlussintervall.
- Funktionen: fzero, optimset
- Lösung: ja – sin, x0=3 → 3.1416; cos, [1 2] → 1.5708; x^3-2x-5, x0=2 → 2.0946; cos(2x), x0=0.1 → 0.7854; sin(cosh(x)), x0=1 → 1.8115; exp(-exp(-x))-x, [0 1] → 0.5671, fval=0, exitflag 1, iterations 5, funcCount 7; cosh(x)-2sinh(x), [-1 1] (double) → 0.5493, fval −2.2204e-16, iterations 7, funcCount 9.
- Lizenz: MathWorks-Copyright – nur Eingaben + Zahlen als Fakten
- Eignung: B – braucht Fzero (Iterations-/funcCount-Werte nur bei Brent-Implementierung wie MATLAB vergleichbar; x-Werte immer)

### fzero – Octave-Testsuite
- Quelle: https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/optimization/fzero.m
- Disziplin: Numerik / Nullstellen
- Inhalt: Kurze Asserts inkl. Randfälle.
- Funktionen: fzero
- Lösung: ja – fzero(@cos,[0 3]) = pi/2 (Tol 10*eps); fzero(@(x) x^(1/3)-1e-8,[0 1]) = 1e-24; fzero(@(x) x, 0) = 0 exakt; fzero(@(x) x+1, 0) = -1; x.^2-4 auf [1 3] → info 1.
- Lizenz: GPLv3 – nur Fakten/Zahlen, kein Code
- Eignung: B – braucht Fzero (gute Randfalltests: Start genau auf Nullstelle, extrem flache Funktion)

### √2 mit Bisektion, Newton, Sekante (Moler NCM Kap. 4)
- Quelle: https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/zeros.pdf
- Disziplin: Numerik / Nullstellen
- Inhalt: x²−2 mit drei Verfahren; Iterierte sind abgedruckt.
- Funktionen: nur Schleifen/Arithmetik (eigene Implementierung im Skript)
- Lösung: ja – Bisektion auf [1,2]: 52 Schritte, Endintervall a=1.414213562373095, b=1.414213562373096. Newton x0=1: 1.5, 1.416666666666667, 1.414215686274510, 1.414213562374690, 1.414213562373095. Sekante (1,2): 1.333333333333333, 1.4, 1.414634146341463, 1.414211438474870, 1.414213562057320, 1.414213562373095.
- Lizenz: Buch © Cleve Moler 2004 (Einzelkopie zur persönlichen Nutzung erlaubt) – nur Fakten
- Eignung: A – reines Skript; idealer Test für den .m→C#-Übersetzer (while-Schleifen, Abbruchkriterien, `format long`)

### fzerotx / fmintx (Moler NCM Kap. 4)
- Quelle: https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/zeros.pdf
- Disziplin: Numerik / Nullstellen, Minimierung
- Inhalt: J0(ξ)=0.5 auf [0,2]; Minimum von −humps auf [−1,2] (tol 1e-4).
- Funktionen: besselj, humps, fzerotx/fmintx (NCM-Toolbox)
- Lösung: teilweise – ξ = 1.5211; fmintx: Endschätzung x = 0.3003756221, f = −96.5014085603 (Start x=0.1458980337, f=−25.2748253202).
- Lizenz: © Moler – nur Fakten
- Eignung: B – braucht Besselj bzw. Humps (Humps ist eine Zeile: 1./((x-.3).^2+.01)+1./((x-.9).^2+.04)-6) + Fminbnd/Fzero

### Newton/Sekante/Newton in R² (Grüne, Skript Uni Bayreuth)
- Quelle: https://num.math.uni-bayreuth.de/de/team/lars-gruene/skripten/num_ing/num_nat_ing_1.pdf
- Disziplin: Numerik / Nullstellen (deutsch)
- Inhalt: Bsp. 4.7 Newton x²−2, x0=2; Bsp. 4.8 Newton f=5x/4−x³/4, x0=1 (Zyklus); Bsp. 4.11 Sekante x0=2, x1=1; Bsp. 4.12 Newton für F(x)=(x1²+x2²−1, x1), x0=(1,1).
- Funktionen: Arithmetik, Backslash (für 2D-Newton)
- Lösung: ja – Newton: 1.5, 17/12, 577/408≈1.4142156862745, 665857/470832≈1.4142135623746. Zyklus: x alterniert −1, 1, −1, … Sekante: 4/3, 10/7≈1.4285714, 41/29≈1.4137931034483, 816/577≈1.4142114384749, 66922/47321≈1.4142135626889. 2D-Newton: (0,1.5), (0,13/12), (0,313/312), (0,195313/195312).
- Lizenz: keine Lizenzangabe – nur Fakten, Aufgabe nachformulieren
- Eignung: A – reines Skript

### fminsearch – Doku-Beispiele (MathWorks)
- Quelle: https://mathworks.com/help/matlab/ref/fminsearch.html
- Disziplin: Optimierung
- Inhalt: Rosenbrock, x0=[-1.2 1]; parametrisierte Rosenbrock (a=3), x0=[-1 1.9]; objectivefcn1 (Summe über k=-10:10), x0=[0.25 -0.25]; −norm(x+x0)²·exp(−norm(x−x0)²+sum(x)), x0=[1 2 3].
- Funktionen: fminsearch, optimset
- Lösung: ja – Rosenbrock → [1 1] (Plot: f=8.17766e-10); a=3 → [3 9]; objectivefcn1 → [-0.1696 -0.5086], fval −13.1310, exitflag 1, 35 Iterationen, 69 funcCount; 3D-Fall → [1.5359 2.5645 3.5932], fval −5.9565e+04.
- Lizenz: MathWorks – nur Fakten
- Eignung: B – braucht Fminsearch (Nelder–Mead mit MATLAB-Startsimplex 5 %, sonst Iterationszahlen abweichend)

### fminsearch – Octave-Testsuite
- Quelle: https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/optimization/fminsearch.m
- Disziplin: Optimierung
- Inhalt: Minimum von sin ab x0=3; Begrenzung MaxIter/MaxFunEvals.
- Funktionen: fminsearch, optimset
- Lösung: ja – fminsearch(@sin,3) ≈ 3π/2 (Tol 1e-4), fval −1, exitflag 1; MaxIter=3 → x=4.8750; MaxFunEvals=18 → x=4.7109; x1²+c·x2² ab [1;1] → [0;0].
- Lizenz: GPLv3 – nur Fakten
- Eignung: B – braucht Fminsearch (die MaxIter/MaxFunEvals-Werte prüfen die exakte Simplex-Logik, sehr wertvoll)

### fminbnd – Doku-Beispiele (MathWorks)
- Quelle: https://www.mathworks.com/help/matlab/ref/fminbnd.html
- Disziplin: Optimierung (1D)
- Inhalt: sin auf (0,2π); sin(x−9/7) auf [1,2π]; Datei-Funktion Σ(k+1)²cos(kx)exp(−k²/2) auf [1,3].
- Funktionen: fminbnd, optimset
- Lösung: ja – 4.7124 (=3π/2), fval −1.0000, exitflag 1, 8 Iterationen, 9 funcCount; Iterationstabelle: x = 2.39996, 3.88322, 4.79993, 5.08984, 4.70582, 4.7118, 4.71239, 4.71236, 4.71242; a=9/7 → 5.9981; Datei-Funktion → 2.0061.
- Lizenz: MathWorks – nur Fakten
- Eignung: B – braucht Fminbnd (Tabelle erlaubt Schritt-für-Schritt-Vergleich Golden-Section/Parabel)

### fsolve – Doku-Beispiele (Optimization Toolbox)
- Quelle: https://www.mathworks.com/help/optim/ug/fsolve.html
- Disziplin: Nichtlineare Gleichungssysteme
- Inhalt: root2d (exp(−exp(−(x1+x2)))=x2(1+x1²), x1cos x2+x2 sin x1=1/2), x0=[0 0]; parametrisiertes System mit c=−1/−2; 2x1−x2=e^−x1, −x1+2x2=e^−x2 ab [−5;−5]; Matrixgleichung X³=[1 2;3 4] ab ones(2).
- Funktionen: fsolve, optimoptions
- Lösung: ja – root2d → [0.3532 0.6061]; c=−1 → [0.1976 0.4255], c=−2 → [0.1788 0.3418]; [0.5671; 0.5671] (10 Iterationen); X = [-0.1291 0.8602; 1.2903 1.1612], 11 Iterationen, 52 funcCount (trust-region-dogleg).
- Lizenz: MathWorks – nur Fakten
- Eignung: B – braucht Fsolve (Lösungswerte prüfbar, Iterationszahlen nur bei gleichem Algorithmus)

---

## B. Lineare Algebra und Ausgleichsrechnung

### LU mit Pivotisierung, 3×3 (Moler NCM Kap. 2)
- Quelle: https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/lu.pdf
- Disziplin: Lineare Algebra
- Inhalt: A=[10 −7 0; −3 2 6; 5 −1 5], b=[7;4;6].
- Funktionen: lu, mldivide (Überschneidung mit vorhandenen lu-/mldivide-Doku-Beispielen, aber andere Matrix)
- Lösung: ja – x=[0;−1;1]; L=[1 0 0; 0.5 1 0; −0.3 −0.04 1], U=[10 −7 0; 0 2.5 5; 0 0 6.2], P=[1 0 0; 0 0 1; 0 1 0]; Pivots 10, 2.5, 6.2.
- Lizenz: © Moler – nur Fakten
- Eignung: A

### Konditionszahl und schlecht gestellte Systeme (Moler NCM Kap. 2)
- Quelle: https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/lu.pdf
- Disziplin: Lineare Algebra
- Inhalt: A=[4.1 2.8; 9.7 6.6], b=[4.1;9.7] und gestörtes b=[4.11;9.70]; Normen von x=(1:4)/5.
- Funktionen: mldivide, norm, cond
- Lösung: ja – x=[1;0], gestört x≈[0.34;0.97]; κ₁(A)=2249.4; norm(x,1)=2.0000, norm(x)=1.0954, norm(x,inf)=0.8000. Zusatz: 100×100 diag(0.1): det=1e-100, cond=1.
- Lizenz: © Moler – nur Fakten
- Eignung: A (cond(A,1) muss die 1-Norm-Variante unterstützen)

### PageRank, 6 Seiten (Moler NCM Kap. 2)
- Quelle: https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/lu.pdf
- Disziplin: Lineare Algebra / Eigenvektoren
- Inhalt: Ranking eines 6-Knoten-Graphen (alpha…sigma), p=0.85, Lösung von (I−pGD)x=e.
- Funktionen: sparse, eye, mldivide (bzw. eig)
- Lösung: teilweise – alpha 0.3210, sigma 0.2007, beta 0.1705, delta 0.1368, gamma 0.1066, rho 0.0643. Kantenliste steht im Buch (Abbildung), muss abgelesen werden.
- Lizenz: © Moler – nur Fakten
- Eignung: A (wenn Sparse durch voll besetzte Matrix ersetzt wird)

### Zensus-Fit mit QR, Rangdefizit, pinv (Moler NCM Kap. 5)
- Quelle: https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/leastsquares.pdf
- Disziplin: Ausgleichsrechnung
- Inhalt: Quadratischer Fit der US-Zensusdaten 1950–2000 mit s=(t−1950)/50; Rangdefizitäre 5×3-Matrix X=[1 2 3; 4 5 6; …; 13 14 15].
- Funktionen: qr, mldivide, pinv, norm
- Lösung: ja – β=[5.7013 121.1341 152.4745], Residuum 5.2219, Prognose 2010 = 306.0453; diag(R) enthält −1.2516, −0.3627, 1.1034. Rangdefizit: X\y=[−7.5 0 7.8333] (Norm 10.8449, Warnung Rang 2), pinv(X)*y=[−7.5556 0.1111 7.7778] (Norm 10.8440). Zensuszahlen 1950–2000 stehen im Buch; y für den 5×3-Fall ebenfalls dort.
- Lizenz: © Moler – nur Fakten
- Eignung: A (Backslash bei Rangdefizit muss wie MATLAB die Basislösung mit Nullen liefern – guter Grenzfalltest)

### Vandermonde-Interpolation (Moler NCM Kap. 3)
- Quelle: https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/interp.pdf
- Disziplin: Interpolation / lineare Algebra
- Inhalt: x=0:3, y=[−5 −6 −1 16]; V=vander(x), c=V\y'.
- Funktionen: vander, mldivide (alternativ polyfit(x,y,3))
- Lösung: ja – V=[0 0 0 1; 1 1 1 1; 8 4 2 1; 27 9 3 1], c=[1 0 −2 −5] (P(x)=x³−2x−5).
- Lizenz: © Moler – nur Fakten
- Eignung: A mit Polyfit; B für vander (fehlt, trivial nachzurüsten)

### Cholesky-Zerlegung (Rosetta Code)
- Quelle: https://rosettacode.org/wiki/Cholesky_decomposition
- Disziplin: Lineare Algebra
- Inhalt: Zwei SPD-Matrizen, untere Dreiecksmatrix L.
- Funktionen: chol(A,'lower') (Überschneidung mit vorhandenem chol-Doku-Beispiel, andere Matrizen)
- Lösung: ja – A=[25 15 −5; 15 18 0; −5 0 11] → L=[5 0 0; 3 3 0; −1 1 3]. A=[18 22 54 42; 22 70 86 62; 54 86 174 134; 42 62 134 106] → L=[4.24264 0 0 0; 5.18545 6.56591 0 0; 12.72792 3.04604 1.64974 0; 9.89949 1.62455 1.84971 1.39262].
- Lizenz: GFDL 1.3 – Code übernehmbar mit Namensnennung/gleicher Lizenz (für EUPL-Repo besser nur Fakten)
- Eignung: A

### LU-Zerlegung (Rosetta Code)
- Quelle: https://rosettacode.org/wiki/LU_decomposition
- Disziplin: Lineare Algebra
- Inhalt: [L,U,P]=lu(A) für 3×3 und 4×4.
- Funktionen: lu
- Lösung: ja – A=[1 3 5; 2 4 7; 1 1 0]: L=[1 0 0; 0.5 1 0; 0.5 −1 1], U=[2 4 7; 0 1 1.5; 0 0 −2], P=[0 1 0; 1 0 0; 0 0 1]. A=[11 9 24 2; 1 5 2 6; 3 17 18 1; 2 5 7 1]: L=[1 0 0 0; 0.27273 1 0 0; 0.09091 0.28750 1 0; 0.18182 0.23125 0.00360 1], U=[11 9 24 2; 0 14.54545 11.45455 0.45455; 0 0 −3.47500 5.68750; 0 0 0 0.51079], P=[1 0 0 0; 0 0 1 0; 0 1 0 0; 0 0 0 1].
- Lizenz: GFDL 1.3 – nur Fakten empfohlen
- Eignung: A

### QR-Zerlegung und Polynom-Regression (Rosetta Code)
- Quelle: https://rosettacode.org/wiki/QR_decomposition
- Disziplin: Lineare Algebra
- Inhalt: A=[12 −51 4; 6 167 −68; −4 24 −41]; Regression x=0:10, y=[1 6 17 34 57 86 121 162 209 262 321].
- Funktionen: qr, mldivide
- Lösung: ja – R=[14 21 −14; 0 175 −70; 0 0 35], Q=[0.857143 −0.394286 −0.331429; 0.428571 0.902857 0.034286; −0.285714 0.171429 −0.942857]; Regression → [1 2 3] (y=3x²+2x+1). Achtung: MATLAB-qr (Householder) liefert R(1,1)=−14 usw.; Vorzeichen spaltenweise normieren.
- Lizenz: GFDL 1.3 – nur Fakten
- Eignung: A

### Polynom-Regression mit polyfit (Rosetta Code)
- Quelle: https://rosettacode.org/wiki/Polynomial_regression
- Disziplin: Ausgleichsrechnung
- Inhalt: Gleiche Daten wie oben, polyfit(x,y,2).
- Funktionen: polyfit (Überschneidung mit vorhandenem polyfit-Beispiel)
- Lösung: ja – [2.999999999999998 2.000000000000019 0.999999999999956] (MATLAB-Ausgabe), exakt [3 2 1].
- Lizenz: GFDL 1.3 – nur Fakten
- Eignung: A (Toleranz ~1e-12)

### Gauß-Elimination 6×6 (Rosetta Code)
- Quelle: https://rosettacode.org/wiki/Gaussian_elimination
- Disziplin: Lineare Algebra
- Inhalt: Vandermonde-artige 6×6-Matrix (Zeilen 1, 0.63, 0.39, …), b=[−0.01 0.61 0.91 0.99 0.60 0.02].
- Funktionen: mldivide
- Lösung: ja – x≈[−0.01 1.60279 −1.6132 1.24549 −0.49099 0.0657607].
- Lizenz: GFDL 1.3 – nur Fakten (keine MATLAB-Lösung auf der Seite)
- Eignung: A

### Cramersche Regel 4×4 (Rosetta Code)
- Quelle: https://rosettacode.org/wiki/Cramer%27s_rule
- Disziplin: Lineare Algebra
- Inhalt: A=[2 −1 5 1; 3 2 2 −6; 1 3 3 −1; 5 −2 −3 3], b=[−3 −32 −47 49].
- Funktionen: det, mldivide
- Lösung: ja – x=[2 −12 −4 1] (ganzzahlig, ideal für exakte Prüfung det(Ai)/det(A)).
- Lizenz: GFDL 1.3 – nur Fakten
- Eignung: A

### Gauß-Elimination und Jacobi-Iteration (Grüne, Uni Bayreuth)
- Quelle: https://num.math.uni-bayreuth.de/de/team/lars-gruene/skripten/num_ing/num_nat_ing_1.pdf
- Disziplin: Lineare Algebra / Iterationsverfahren (deutsch)
- Inhalt: Bsp. 1.1 A=[1 5 6; 7 9 6; 2 3 4], b=[29;43;20]; Bsp. 1.9 Jacobi A=[15 3 4; 2 17 3; 2 3 21], b=[33;45;71], x0=0.
- Funktionen: mldivide, diag, Schleife
- Lösung: ja – Gauß: x=[1;2;3]. Jacobi (4 Stellen): x1=(2.2000, 2.6471, 3.3810), x2=(0.7690, 1.7916, 2.7933), x3=(1.0968, 2.0637, 3.0518), x4=(0.9735, 1.9795, 2.9817), x5=(1.0090, 2.0064, 3.0055), …, x10=(1.0000, 2.0000, 3.0000).
- Lizenz: keine Angabe – nur Fakten, nachformulieren
- Eignung: A

### kron – Doku-Beispiele (MathWorks)
- Quelle: https://www.mathworks.com/help/matlab/ref/kron.html
- Disziplin: Lineare Algebra
- Inhalt: kron(eye(4),[1 −1; −1 1]); kron([1 2 3; 4 5 6], ones(2)); 2D-Laplace kron(D,I)+kron(I,D) für n=5.
- Funktionen: kron, eye, ones (speye/sparse/spy für Bsp. 3)
- Lösung: ja – 8×8 Blockdiagonale aus [1 −1; −1 1]; [1 1 2 2 3 3; 1 1 2 2 3 3; 4 4 5 5 6 6; 4 4 5 5 6 6]; Laplace 25×25 mit nnz=105.
- Lizenz: MathWorks – nur Fakten
- Eignung: A (Bsp. 3: A mit voller Matrix + Zählen der Nichtnullen)

### cross – Doku-Beispiele (MathWorks)
- Quelle: https://www.mathworks.com/help/matlab/ref/cross.html
- Disziplin: Lineare Algebra
- Inhalt: cross([4 −2 1],[1 −1 3]); spaltenweise für 3×5-Matrizen (Eingaben abgedruckt).
- Funktionen: cross, dot
- Lösung: ja – [−5 −11 −2], dot-Probe = 0; Matrixfall: A=[13 14 5 15 15; 14 10 9 3 8; 2 2 15 15 13], B=[4 20 1 17 10; 11 24 22 19 17; 23 17 24 19 5] → C=[300 122 −114 −228 −181; −291 −198 −105 −30 55; 87 136 101 234 175]. (3D-Beispiel: Eingaben randi, nicht abgedruckt – ungeeignet.)
- Lizenz: MathWorks – nur Fakten
- Eignung: A (Matrixvariante nur, falls Cross spaltenweise arbeitet)

---

## C. Interpolation und Splines

### Spline-Extrapolation Zensus (MathWorks spline-Doku)
- Quelle: https://www.mathworks.com/help/matlab/ref/spline.html
- Disziplin: Interpolation
- Inhalt: t=1900:10:1990, p=[75.995 91.972 105.711 123.203 131.669 150.697 179.323 203.212 226.505 249.633], spline(t,p,2000).
- Funktionen: spline
- Lösung: ja – 270.6060. (Übrige Beispiele der Seite nur mit Plots.)
- Lizenz: MathWorks – nur Fakten
- Eignung: B – braucht Spline bzw. Interp1(…,"spline") (not-a-knot)

### spline/pchip – Octave-Testsuite
- Quelle: https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/polynomial/spline.m und https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/polynomial/pchip.m
- Disziplin: Interpolation
- Inhalt: Spline mit vorgegebenen Endsteigungen (y hat 2 Werte mehr als x), Prüfung der pp-Koeffizienten; pchip an Stützstellen.
- Funktionen: spline, pchip, ppval
- Lösung: ja – spline([1 2],[1 2 3 4]).coefs=[3 −3 1 2]; spline([2 1],[1 2 3 4]) → [7 −9 1 3]; x=[0 1 2], y=[0 0 1 0 0] → coefs [−2 3 0 0; 2 −3 0 1]; x=[0 1 2 3], y=[0 0 1 1 0 0] → [−1 2 0 0; 0 −1 1 1; 1 −1 −1 1] (Tol 1e-14). pchip(0:8,[1 1 1 1 0.5 0 0 0 0],x)=y; pchip auf (0:8)π/4 für [sin;cos]: Wert bei π = [0 −1] usw.
- Lizenz: GPLv3 – nur Fakten
- Eignung: B – braucht Spline/Ppval; pchip-Teil A über Interp1(…,"pchip")

### Diskrete Quadratur: Trapez vs. Spline vs. pchip (Moler NCM Kap. 6)
- Quelle: https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/quad.pdf
- Disziplin: Quadratur / Interpolation
- Inhalt: x=1:6, y=[6 8 11 7 5 2]; Integral über Trapez, Spline- und pchip-Interpolant.
- Funktionen: trapz, spline/pchip + Integration (z. B. polyint über pp oder feines Gitter)
- Lösung: ja – trapz 35.00, Spline 35.25, pchip 35.41667.
- Lizenz: © Moler – nur Fakten
- Eignung: A für trapz und pchip (Interp1 pchip + sehr feines Trapz oder exakte Hermite-Integration), B für Spline

### pchip-Steigungen (Moler NCM Kap. 3)
- Quelle: https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/interp.pdf
- Disziplin: Interpolation
- Inhalt: x=1:6, y=[16 18 21 17 15 12] mit polyinterp, piecelin, pchiptx, splinetx (nur Plots im Buch).
- Funktionen: interp1 (pchip), spline
- Lösung: nein (nur Abbildungen) – eigene Rechnung nach Buchformeln: δ=[2 3 −4 −2 −3], pchip-Steigungen d≈[1.5 2.4 0 −2.667 −2.4 −3.5]
- Lizenz: © Moler – nur Fakten
- Eignung: A für interne Prüfung von PchipSlopes (Werte erst gegen MATLAB/Octave bestätigen)

---

## D. Quadratur

### integral – Doku-Beispiele (MathWorks)
- Quelle: https://www.mathworks.com/help/matlab/ref/integral.html
- Disziplin: Quadratur
- Inhalt: uneigentliche, singuläre, komplexe und vektorwertige Integrale.
- Funktionen: integral (Waypoints, ArrayValued, AbsTol/RelTol)
- Lösung: ja – ∫₀^∞ e^(−x²)(ln x)² = 1.9475; ∫₀² 1/(x³−2x−5) = −0.4605; ∫₀¹ ln x: Default −1.000000010959678, mit AbsTol 1e-12/RelTol 0 → −1.000000000000010; Kontur 1/(2z−1) über 0→1+i→1−i→0 = −3.1416i; ∫₀¹[sin x … sin 5x] = [0.4597 0.7081 0.6633 0.4134 0.1433]; ∫₀¹ 2x−x² = 0.6667; ∫₀^∞ x⁵e^(−x) sin x = −14.999999999998360.
- Lizenz: MathWorks – nur Fakten
- Eignung: B – braucht Integral (die 16-stelligen Werte nur mit identischem Gauss-Kronrod-(7,15)-Verfahren reproduzierbar; sonst Toleranz 1e-6)

### integral – Octave-Testsuite
- Quelle: https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/general/integral.m
- Disziplin: Quadratur
- Inhalt: Asserts mit exakten Sollwerten.
- Funktionen: integral
- Lösung: ja – ∫sin auf [−π,π]=0, [0,π]=2; ∫₀^∞ 1/(√x(x+1)) = π (rel 1e-6); ∫e^(−x²) über R = √π, über (−∞,0] = √π/2; ∫₀²|1−x²| mit Waypoint 1 = 2; ∮log z (Waypoints) = iπ; ArrayValued [sin, sin 2x] auf [0,π] = [2 0]; Matrix [x … exp(x)] auf [0,1] → 0.5 bzw. e−1.
- Lizenz: GPLv3 – nur Fakten
- Eignung: B – braucht Integral

### quadtx auf humps (Moler NCM Kap. 6)
- Quelle: https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/quad.pdf
- Disziplin: Quadratur (adaptive Simpson)
- Inhalt: ∫₀¹ humps(x) dx für Toleranzen 1e-1 … 1e-12.
- Funktionen: humps, quadtx (NCM) bzw. quad/integral
- Lösung: ja – exakt 29.858325395498674; tol 1e-4: 29.85832444437543 (93 Auswertungen); 1e-6: 29.85832540194041 (265); 1e-8: 29.85832539552631 (605); 1e-12: 29.85832539549867 (4245). Midpoint/Trapez auf ∫x²: M=1/4, T=1/2.
- Lizenz: © Moler – nur Fakten
- Eignung: B – braucht Quad/Integral + Humps; als Skript mit eigener adaptiver Simpson-Routine A (Auswertungszahlen dann exakt prüfbar)

### Rechteck/Trapez/Simpson (Rosetta Code)
- Quelle: https://rosettacode.org/wiki/Numerical_integration
- Disziplin: Quadratur
- Inhalt: x³ auf [0,1] n=100; 1/x auf [1,100] n=1000; x auf [0,5000] n=5e6; x auf [0,6000] n=6e6.
- Funktionen: Schleife/sum, trapz
- Lösung: ja – x³: links 0.245025, Mitte 0.2499875, rechts 0.255025, Trapez 0.250025, Simpson 0.25; 1/x: 4.654991 / 4.604763 / 4.556981 / 4.605986 / 4.605170; x: Trapez/Simpson exakt 12500000 bzw. 18000000.
- Lizenz: GFDL 1.3 – nur Fakten
- Eignung: A (Trapz mit Linspace; große n testen Performance)

### Gauß-Legendre 5 Punkte (Rosetta Code)
- Quelle: https://rosettacode.org/wiki/Numerical_integration/Gauss-Legendre_Quadrature
- Disziplin: Quadratur
- Inhalt: ∫₋₃³ eˣ dx mit n=5; Knoten als Nullstellen von P5.
- Funktionen: roots (Legendre-Polynom) oder eig (Golub–Welsch), Arithmetik
- Lösung: ja – Knoten ±0.90618, ±0.53847, 0; Gewichte 0.23693, 0.47863, 0.56889; Ergebnis 20.035577718 (exakt 20.035749855).
- Lizenz: GFDL 1.3 (MATLAB-Lösung GLGD_int vorhanden, aber abgeschnitten) – nur Fakten
- Eignung: A (Roots/Eig + Polyval vorhanden)

### Adaptive Simpson (Rosetta Code)
- Quelle: https://rosettacode.org/wiki/Numerical_integration/Adaptive_Simpson%27s_method
- Disziplin: Quadratur
- Inhalt: ∫₀¹ sin x dx, tol 1e-9.
- Funktionen: rekursive Funktion
- Lösung: ja – 0.459697694 (exakt 1−cos 1 = 0.45969769413186023).
- Lizenz: GFDL 1.3 – nur Fakten
- Eignung: A (prüft Rekursion im Übersetzer)

### cumtrapz – Doku-Beispiele (MathWorks)
- Quelle: https://www.mathworks.com/help/matlab/ref/cumtrapz.html
- Disziplin: Quadratur
- Inhalt: Einheitsabstand, π/5-Gitter, nichtuniforme Matrix entlang Dim 2, Doppelintegral.
- Funktionen: cumtrapz, meshgrid
- Lösung: ja – cumtrapz([1 4 9 16 25]) = [0 2.5 9 21.5 42]; X=0:π/5:π, sin → [0 0.1847 0.6681 1.2657 1.7491 1.9338]; X=[1 2.5 7 10], Y=[5.2 7.7 9.6 13.2; 4.8 7.0 10.5 14.5; 4.9 6.5 10.2 13.8] → [0 9.675 48.6 82.8; 0 8.85 48.225 85.725; 0 8.55 46.125 82.125]; Doppelintegral 10x²+20y² auf [−2,2]² → I(end)=642.4.
- Lizenz: MathWorks – nur Fakten
- Eignung: B – braucht Cumtrapz (einfach nachzurüsten; Cumsum vorhanden)

---

## E. Polynome

### polyder – Doku-Beispiele (MathWorks)
- Quelle: https://www.mathworks.com/help/matlab/ref/polyder.html
- Disziplin: Polynome
- Inhalt: Ableitung, Produkt- und Quotientenregel.
- Funktionen: polyder
- Lösung: ja – polyder([3 0 −2 0 1 5]) = [15 0 −6 0 1]; polyder([1 −2 0 0 11],[1 −10 15]) = [6 −60 140 −90 22 −110]; [q,d]=polyder([1 0 −3 0 −1],[1 4]) → q=[3 16 −3 −24 1], d=[1 8 16].
- Lizenz: MathWorks – nur Fakten
- Eignung: B – braucht Polyder (Produktregel auch per Conv testbar)

### polyint – Doku-Beispiele (MathWorks)
- Quelle: https://www.mathworks.com/help/matlab/ref/polyint.html
- Disziplin: Polynome
- Inhalt: Stammfunktion von [3 0 −4 10 −25]; von conv([1 0 −1 0 0 1],[1 0 1]) mit k=3.
- Funktionen: polyint, polyval, conv
- Lösung: ja – [0.6 0 −1.3333 5 −25 0], bestimmtes Integral −1..3 = 49.0667; [0.125 0 0 0 −0.25 0.3333 0 1 3], Integral 0..2 = 32.6667.
- Lizenz: MathWorks – nur Fakten
- Eignung: B – braucht Polyint

### Polynomdivision (Rosetta Code)
- Quelle: https://rosettacode.org/wiki/Polynomial_long_division
- Disziplin: Polynome
- Inhalt: (x³−12x²−42)/(x−3).
- Funktionen: deconv
- Lösung: ja – Quotient [1 −9 −27], Rest −123.
- Lizenz: GFDL 1.3 (Octave-Lösung poly_long_div vorhanden) – Code mit GFDL-Hinweis, für EUPL-Repo nur Fakten
- Eignung: B – braucht Deconv (oder Skript mit Schleife: A)

### Interpolation nach Lagrange/Newton (Grüne, Uni Bayreuth)
- Quelle: https://num.math.uni-bayreuth.de/de/team/lars-gruene/skripten/num_ing/num_nat_ing_1.pdf
- Disziplin: Interpolation (deutsch)
- Inhalt: Stützpunkte (3,68), (2,16), (5,352); dividierte Differenzen.
- Funktionen: polyfit(x,y,2) oder eigenes Schema
- Lösung: ja – f[x0]=68, f[x0,x1]=52, f[x0,x1,x2]=30; P(x)=68+52(x−3)+30(x−3)(x−2) = 30x²−98x+92 (ausmultipliziert: eigene Rechnung).
- Lizenz: keine Angabe – nur Fakten
- Eignung: A

---

## F. Gewöhnliche Differentialgleichungen

### Runge-Kutta 4 (Rosetta Code)
- Quelle: https://rosettacode.org/wiki/Runge-Kutta_method
- Disziplin: ODE (nichtsteif, fester Schritt)
- Inhalt: y'=t√y, y(0)=1, h=0.1 auf [0,10]; exakt y=(t²+4)²/16.
- Funktionen: Schleife (MATLAB-Lösung nutzt eigenes RK4 und ode4 aus File Exchange)
- Lösung: ja – y(1)=1.56250 (Fehler 1.457e-7), y(2)=4.00000 (9.195e-7), y(5)=52.56249 (1.082e-5), y(10)=675.99995 (5.098e-5).
- Lizenz: GFDL 1.3 – nur Fakten
- Eignung: A (feste Fehlerwerte → strenger Test eines RK4-Kerns)

### Euler-Verfahren, Newtonsche Abkühlung (Rosetta Code)
- Quelle: https://rosettacode.org/wiki/Euler_method
- Disziplin: ODE
- Inhalt: dT/dt=−0.07(T−20), T(0)=100, h=2/5/10 bis t=100.
- Funktionen: Schleife, exp
- Lösung: ja – T(100): h=2 ≈20.042, h=5 ≈20.0145, h=10 ≈20.0005; analytisch 20.073; h=10, t=10: 44.0 (analytisch 59.73).
- Lizenz: GFDL 1.3 (MATLAB-Lösung vorhanden) – nur Fakten
- Eignung: A

### Van der Pol μ=1 – Referenzlösung (Octave ode45/ode15s-Tests)
- Quelle: https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/ode/ode45.m und https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/ode/ode15s.m
- Disziplin: ODE (nichtsteif)
- Inhalt: y1'=y2, y2'=(1−y1²)y2−y1, y0=[2 0], tspan [0 2]; rückwärts [0 −2]; Event-Test.
- Funktionen: ode45, ode15s, odeset (Events, AbsTol/RelTol, NormControl)
- Lösung: ja – y(2) = [0.32331666704577, −1.83297456798624]; y(−2) = [−1.205364552835178, 0.951542399860817]; Event: [ie xe y] = [2.0, 2.496110, −0.830550, −2.677589] (Tol 2e-3). Toleranzen: Default 1e-2, AbsTol 1e-5 → 1e-3, RelTol 1e-8 → 1e-5.
- Lizenz: GPLv3 – nur Fakten
- Eignung: A für Ode45/Ode15s ohne Events (Überschneidung mit ode45-Doku-Beispielen, aber andere Sollwerte); B für Events/Rückwärtsintegration, falls nicht unterstützt

### Robertson-Problem (Octave ode15s-Tests + Bari-Testset)
- Quelle: https://raw.githubusercontent.com/gnu-octave/octave/default/scripts/ode/ode15s.m und https://archimede.uniba.it/~testset/report/rober.pdf
- Disziplin: ODE (steif, Chemie)
- Inhalt: y1'=−0.04y1+1e4 y2y3, y2'=0.04y1−1e4 y2y3−3e7 y2², y3'=3e7 y2², y0=[1 0 0].
- Funktionen: ode15s/ode23s (bzw. ode15i/DAE in Octave)
- Lösung: ja – Octave: y(100) = [0.617234887614937, 0.000006153591397, 0.382758958793666] (Tol 1e-3). Bari: y(1e11) = [0.2083340149701255e-7, 0.8333360770334713e-13, 0.9999999791665050].
- Lizenz: Octave GPLv3 – nur Fakten; Bari-Testset ohne Lizenzangabe – Zahlen als Fakten
- Eignung: A mit Ode15s/Ode23s (t=1e11 ist Härtetest für AbsTol bei y2)

### ode15s – Doku-Beispiele (MathWorks)
- Quelle: https://mathworks.com/help/matlab/ref/ode15s.html
- Disziplin: ODE (steif)
- Inhalt: y'=−λy mit λ=1e9 auf [0 0.5], y0=1, Jacobian=−λ, Stats on; vdp1000 auf [0 3000]; Robertson als DAE mit Massenmatrix diag(1,1,0).
- Funktionen: ode15s, ode23s, ode23t, ode23tb, odeset, deval, odextend
- Lösung: teilweise – Stats λ=1e9: ode15s 104 Schritte/1 Fehlversuch/212 f-Auswertungen/21 LU; ode23s 63/0/191/63 LU; ode23t 95/0/125/28 LU; ode23tb 71/0/167/23 LU. vdp1000: sol.x hat 592 Punkte. Sonst nur Plots.
- Lizenz: MathWorks – nur Fakten
- Eignung: A für Ode15s/Ode23s (Schrittzahlen nur als grobe Plausibilität, ±20 %); B für ode23t/ode23tb, Massenmatrix-DAE, deval/odextend

### Flammenmodell y'=y²−y³ (Moler NCM Kap. 7 + Blog)
- Quelle: https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/odes.pdf und https://blogs.mathworks.com/cleve/2014/06/09/ordinary-differential-equations-stiffness/
- Disziplin: ODE (Steifigkeit)
- Inhalt: y(0)=δ, t∈[0, 2/δ], RelTol 1e-4; Vergleich ode45 vs. ode23s vs. ode15s.
- Funktionen: ode45, ode23s, ode15s, odeset('Stats','on')
- Lösung: ja – ode45: 3040 Schritte, 20179 f-Auswertungen; ode23s: 99 Schritte, 7 Fehlversuche, 412 f-Auswertungen, 106 LU; ode15s: 140 Schritte, 39 Fehlversuche, 347 f-Auswertungen, 53 LU. Achtung: Buch nennt δ=1e-5, Blog δ=1e-4 bei identischen Zahlen – vor Testaufnahme klären. Lösung: y→1 nach t≈1/δ.
- Lizenz: © Moler/MathWorks – nur Fakten
- Eignung: A (Endwert y(2/δ)=1; Schrittzahlen als Steifigkeitsindikator)

### Zweikörperproblem mit Events (Moler NCM Kap. 7)
- Quelle: https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/odes.pdf
- Disziplin: ODE (Ereigniserkennung)
- Inhalt: y0=[1;0;0;0.3], tspan [0 2π], ode45 mit Event „Rückkehr zum Start“, reltol 2e-3 bzw. 1e-6.
- Funktionen: ode45, odeset('Events', …)
- Lösung: ja – orbit(2e-3): tfinal=2.350871977619482, yfinal≈(0.981076599, −0.000125191); orbit(1e-6): tfinal=2.380258461717980, yfinal≈(0.999985939, 3.22e-10). Fallender Körper: tfinal=1.6585.
- Lizenz: © Moler – nur Fakten
- Eignung: B – braucht Events in Ode45 (tfinal hängt stark vom Schrittweitenregler ab; nur 1e-6-Fall mit Toleranz ~1e-4 sinnvoll)

### bvp4c – Doku-Beispiele (MathWorks)
- Quelle: https://www.mathworks.com/help/matlab/ref/bvp4c.html
- Disziplin: Randwertprobleme
- Inhalt: y''+y=0, y(0)=0, y(π/2)=2; y''+(2/x)y'+y/x⁴=0 auf [1/(3π),1], y(1)=sin 1.
- Funktionen: bvp4c, bvpinit, deval, bvpset
- Lösung: teilweise – Bsp. 1 nur Plot, analytisch y=2 sin x (eigene Rechnung); Bsp. 2 analytisch sin(1/x), Stats: bvp4c 9 Gitterpunkte, max. Residuum 9.794e-02, 157 ODE-Aufrufe; bvp5c 11 Punkte, 244 Aufrufe.
- Lizenz: MathWorks – nur Fakten
- Eignung: B – braucht Bvp4c/Deval (Ersatz für Tests: Schießverfahren mit Ode45 + Nullstellensuche)

### Lorenz-Attraktor (Moler NCM Kap. 7)
- Quelle: https://www.mathworks.com/content/dam/mathworks/mathworks-dot-com/moler/odes.pdf
- Disziplin: ODE (chaotisch)
- Inhalt: σ=10, ρ=28, β=8/3; Start y0=yc+[0;0;3] mit yc=[ρ−1; η; η]; ode45, RelTol 1e-6.
- Funktionen: ode45, odeset, plot3
- Lösung: teilweise – nur Plots; Fixpunkte η=±√(β(ρ−1)) = ±8.4853 (eigene Rechnung) → yc=[27; ±8.4853; ±8.4853]. Prüfbar: f(yc)=0, Eigenwerte der Jacobi-Matrix in yc.
- Lizenz: © Moler – nur Fakten
- Eignung: A für Fixpunkt/Eig-Test; Trajektorie selbst nicht vergleichbar (Chaos), nur qualitativ (Lyapunov-Divergenz)

---

## Weitere Fundstellen
- https://www.mathworks.com/moler/chapters.html – Alle 12 NCM-Kapitel als PDF; Übungen in eigs.pdf (Eigenwerte/SVD) und fourier.pdf noch nicht ausgewertet.
- https://www.mathworks.com/matlabcentral/fileexchange/37976 – NCM-Toolbox (fzerotx, ode23tx, splinetx, pchiptx, quadtx, lutx, bslashtx) von Moler; Lizenzdatei (license.txt) dort prüfen, vermutlich BSD → dann als Referenzimplementierung und Übersetzer-Testkorpus übernehmbar.
- https://www.mathworks.com/moler/exm – „Experiments with MATLAB“ (Fibonacci, Goldener Schnitt, Kalender, Matrizen, Lorenz, Pendel) mit exm-Toolbox; viele kleine Skripte mit deterministischer Ausgabe.
- https://people.sc.fsu.edu/~jburkardt/m_src/ncm/ncm.html – Burkardt-Spiegel der NCM-Dateien; Burkardts übrige m_src-Bibliotheken (LGPL) enthalten *_test-Skripte mit abgedruckter Ausgabe (z. B. asa006_test für Cholesky).
- https://archimede.uniba.it/~testset/ – Bari-Testset für IVP-Löser (Rober, HIRES, Van der Pol, Pollution, Andrews …) mit hochgenauen Referenzlösungen; ideal für Ode15s/Ode23s.
- https://github.com/gnu-octave/octave/tree/default/scripts – weitere %!assert-Blöcke: scripts/general/quadgk.m, interp1.m, cumtrapz.m, polynomial/polyder.m, polyint.m, deconv.m, optimization/fminbnd.m, linear-algebra/cross.m (nur Fakten, GPL).
- https://rosettacode.org/wiki/Category:MATLAB – Weitere Aufgaben mit Sollausgabe: Reduced row echelon form, Matrix-exponentiation, Jacobi/Gauss-Seidel, Determinant and permanent, Arithmetic-geometric mean, Horner's rule.
- https://www.mathworks.com/matlabcentral/cody – Cody-Aufgaben haben Test-Suiten mit Sollwerten (z. B. Problem 1846 Chapra-Fallschirmspringer, m=68.1 kg, cd=0.25), teils nur nach Login sichtbar.
- https://www.mathworks.com/help/matlab/math/choose-an-ode-solver.html – Übersicht MATLAB-ODE-Beispiele (ballode, orbitode, batonode, hb1dae) – meist nur Plots, aber Event-Zeiten abgedruckt.
