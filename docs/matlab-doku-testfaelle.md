# Beispiele aus der MATLAB-Doku als Testfälle

Die Rechnungen der Skript-API und die Blöcke im Diagramm werden mit Beispielen aus der MATLAB-Dokumentation geprüft.
Die Doku zeigt meist 4 Stellen, die Toleranz ist dann etwa 5e-5 (relativ bei großen Zahlen). Singulär- und Q-Vektoren sind
nur bis aufs Vorzeichen der Spalte eindeutig.

| Wo | Was |
|---|---|
| `dotnet/MatPerfekt.Tests/MatlabDocTests.cs` | inv, det, mldivide, rank, eig, roots, expm, polyfit/polyval/conv, feedback, margin, stepinfo, step/impulse/lsim, damp, pole/zero/dcgain, ss/tf, minreal, c2d, bode, acker/ctrb/obsv |
| `dotnet/MatPerfekt.Tests/MatlabDocTests2.cs` | alles in diesem Katalog, je Test die Doku-Seite im Kommentar |
| `tests/beispielkatalog/` | 462 Beispiele aus dem Netz (CTMS, Moler, NIST, Rosetta Code, Hochschulübungen …) aus fünf Fachgebieten, siehe [katalog.md](../tests/beispielkatalog/katalog.md) |
| `tests/matlab-vergleich/`, `dotnet/MatPerfekt.Tests/MatlabVergleichTests*.cs` | Aufgaben, die mit dem lokalen MATLAB R2025b nachgerechnet wurden (`matlab_ergebnisse.json`), siehe [README.md](../tests/matlab-vergleich/README.md) |
| `web/test/doc-examples.test.ts` | Beispiele ` ```csharp test ` in `docs/*.md` mit ihrem Ausgabeblock (`npm run test:docs`) |
| `web/test/lehrbloecke.test.ts` | FFT-Senke mit dem fft-Beispiel aus der Doku |
| `web/test/control.test.ts` | Blöcke im Diagramm gegen step, lsim, feedback, stepinfo und c2d (Sollwerte: `web/test/fixtures/control.json`, erzeugt von `MatlabDocTests2.cs`) |

## Katalog

### svd (ref/double.svd)
- [1 0 1; -1 -2 0; 0 1 -1]: s = [2.4605; 1.6996; 0.2391]
- [1 2; 3 4; 5 6; 7 8]: S = diag(14.2691, 0.6268); V = [-0.6414 0.7672; -0.7672 -0.6414]; U(:,1:2) = [-0.1525 -0.8226; -0.3499 -0.4214; -0.5474 -0.0201; -0.7448 0.3812]; U·S·V' = A
- magic(6): s = [111; 50.6802; 34.3839; 10.1449; 5.5985; 0]
- [2 0 2; 0 1 0; 0 0 0]: s = [2.8284; 1; 0], Rang 2, Nullraum [0.7071; 0; -0.7071]

### qr (ref/qr)
- magic(5): 1. Zeile von R = [-32.4808 -26.6311 -21.3973 -23.7063 -25.8615], diag(R) = [-32.4808 19.8943 -24.3985 -20.0982 -16.0005]; Q(:,1) = [-0.5234 -0.7081 -0.1231 -0.3079 -0.3387]; norm(A − Q·R) < 1e-13 (Vorzeichen: |R| vergleichen)
- magic(10)(:,1:5), b = sum(A,2): Lösung im Sinne kleinster Quadrate = ones(5,1)

### chol
- [1 0 1; 0 2 0; 1 0 3]: R = [1 0 1; 0 1.4142 0; 0 0 1.4142]; b = sum(A,2) → x = ones(3,1)
- pascal(5) mit A(5,5) − 1: nicht positiv definit (Fehler)

### lu
- [10 -7 0; -3 2 6; 5 -1 5]: U = [10 -7 0; 0 2.5 5; 0 0 6.2]; L = [1 0 0; 0.5 1 0; -0.3 -0.04 1]; P = [1 0 0; 0 0 1; 0 1 0]

### pinv
- magic(8)(:,1:6) (Rang 3), b = 260·ones(8,1): pinv(A)·b = [1.1538 1.4615 1.3846 1.3846 1.4615 1.1538]', Norm 3.2817

### null
- ones(3): 2 Spalten, A·N ≈ 0, N'·N = I
- hilb(7): null(H) leer; null(H, 1e-4) 3 Spalten, norm(H·Z) ≈ 2.9386e-05
- [1 8 15 67; 7 14 16 3], b = ones(2,1): A\b = [0 0 0.0623 0.0010]' (Basislösung), A·(x0 + N·[1; -2]) = b

### orth
- [1 0 1; -1 -2 0; 0 1 -1]: Q = [-0.1200 -0.8097 0.5744; 0.9018 0.1531 0.4042; -0.4153 0.5665 0.7118]
- [1 0 1; 0 1 0; 1 0 1]: Q = [-0.7071 0; 0 1; -0.7071 0]
- orth(hilb(7), 1e-4): 4 Spalten

### norm, cond
- norm([1 -2 3]) = 3.7417; norm([-2 3 -1], 1) = 6; norm([-2 1] − [0 3]) = 2.8284; norm([2 0 1; -1 1 0; -3 3 0]) = 4.7234
- cond([4.1 2.8; 9.7 6.6]) = 1.6230e3, inv = [-66 28; 97 -41]; inv([4.1 2.8; 9.671 6.608]) = [472 -200; -690.7857 292.8571]; cond([1 0 -2; 3 4 6; -1 5 7], 1) = 18

### std, var, median, mean
- std([4 -5 1; 2 3 5; -9 1 7]) = [7 4.1633 3.0551], mean = [-1 -0.3333 4.3333]
- std([6 4 23 -3; 9 -10 4 11; 2 8 -5 1], 0, 2) = [11.0303; 9.4692; 5.3229]
- std([1 5; 3 7; -9 2], [1 1 0.5]) = [4.4900 1.8330], gewichteter Mittelwert [-0.2 5.2]
- var([4 -7 3; 1 4 -2; 10 7 9]) = [21 54.3333 30.3333], mean = [5 1.3333 3.3333]
- var([5 -4 6; 2 3 9; -1 1 2], [0.5 0.25 0.25]) = [6.1875 9.5 6.1875]; var([4 -2 1; 9 5 7], 0, 2) = [9; 4]
- median([0 1 1; 2 3 2; 1 3 2; 4 2 2]) = [1.5 2.5 2]; median([0 1 1; 2 3 2], 2) = [1; 2]
- A = [1.77 -0.005 NaN -2.95; NaN 0.34 NaN 0.19]: std "omitmissing" = [0 0.2440 NaN 2.2203]; median "omitmissing" = [1.77 0.1675 NaN -1.38]; var "omitnan" = [0 0.0595 NaN 4.9298]

### trapz, interp1
- trapz([1 4 9 16 25]) = 42; trapz(0:π/100:π, sin) = 1.9998
- trapz([1 2.5 7 10], [5.2 7.7 9.6 13.2; 4.8 7.0 10.5 14.5; 4.9 6.5 10.2 13.8], 2) = [82.8; 85.725; 82.125]
- x = -3:0.1:3, y = -5:0.1:5, F = X.² + Y.²: trapz(y, trapz(x, F, 2)) = 680.2
- interp1([1 2 3 4 5], [12 16 31 10 6], [0 0.5 1.5 5.5 6]): linear = [NaN NaN 14 NaN NaN]; linear "extrap" = [8 10 14 4 2]; pchip = [19.3684 13.6316 13.2105 7.48 12.56]
- interp1(-3:3, 3x², [-4 -2.5 -0.5 0.5 2.5 4], "pchip", 27) = [27 18.6562 0.9375 0.9375 18.6562 27]

### fft
- Fs = 1000, L = 1500, S = 0.8 + 0.7 sin(2π·50t) + sin(2π·120t): einseitig P1 genau 0.8 bei 0 Hz, 0.7 bei 50 Hz, 1.0 bei 120 Hz (Skript-API und FFT-Senke)
- Fs = 100, t = 0:0.01:0.99, x = cos(2π·15t − π/4) + cos(2π·40t + π/2): Phase −π/4 bei 15 Hz, +π/2 bei 40 Hz
- Fs = 80, L = 65, 3cos(2π·2t) + 2cos(2π·4t) + sin(2π·6t), aufgefüllt auf 128: Auflösung 0.625 Hz, Spitzen der Größe nach 3/2/1 bei 2/4/6 Hz (ungefähr, die Spitzen verschmieren)
- ifft(fft(x)) = x

### ode45
- y' = 2t auf [0 5], y0 = 0 → y = t²
- van der Pol μ = 1 auf [0 20], [2; 0]: erste Schritte t = 0, 1.0048e-04, 6.0285e-04, 0.0031, 0.0157, 0.0785, 0.2844, 0.5407, 0.8788, 1.4032 (Dormand-Prince mit der Schrittweitensteuerung von MATLAB)
- y' = −2y + 2cos(t)sin(2t), y0 = −5 … 5 auf [0 3]: alle Lösungen laufen auf dieselbe Kurve zu (Abstand fällt mit e^(−2t))

### lsim
- 1/s mit Rampe u = t: mit "foh" genau t²/2, mit "zoh" die Rechtecksumme; bei Sprüngen im Eingang nimmt "auto" zoh

### Blöcke
- Diagramm-Simulation (Transfer Fcn, PT1, PT2, PT1T2, DT1, Integrator, diskreter Integrator) gegen step/c2d der Skript-API, PT2 mit Sinus gegen lsim
- PID-Regelkreis (parallel, Kp = 2, Ki = 1.5, Kd = 0.3, N = 20, Strecke PT2) gegen feedback(C·G, 1), Überschwingen und Spitzenzeit gegen stepinfo
- Nicht als Diagramm: Regelkreis aus der Doku zu feedback (G und H haben beide Durchgriff, das ergibt eine algebraische Schleife)

## Was dabei aufgefallen ist

- `Norm(A)` rechnete bei Matrizen die Frobenius-Norm. Jetzt wie MATLAB die 2-Norm (größter Singulärwert), Frobenius mit `Norm(A, "fro")`.
- `Solve(A, b)` ging nur mit quadratischen Matrizen. Jetzt wie MATLAB: kleinste Quadrate bzw. Basislösung über QR mit Spaltentausch.
- `Lsim` hielt den Eingang immer je Schritt fest (zoh). Bei glatten Eingängen verschob das die Antwort um einen halben Schritt
  (beim PT2 mit 0,5 Hz und 0,5 ms Schritt etwa 0,002). Jetzt wie MATLAB foh, außer der Eingang springt.
- `Ode45` vergrößerte nach einem verworfenen Schritt gleich wieder die Schrittweite und verkleinerte beim ersten Fehlschlag nur
  auf ein Fünftel. Jetzt wie MATLAB; die ersten zehn Schritte beim van-der-Pol-Beispiel stimmen auf 4 Stellen.
- Die FFT-Senke füllte auf eine Zweierpotenz auf. Dann liegen 50 Hz und 120 Hz nicht auf Frequenzstützen, und die Amplituden
  stimmen nicht. Jetzt rechnet sie mit genau so vielen Werten wie aufgezeichnet (DFT jeder Länge), wie `fft(x)` in MATLAB.
- Neu in der Skript-API: `Lu`, `Cond`, `SingularValues`, `Norm(A, p)`, `Trapz`, `Interp1` (linear, nearest, previous, next,
  pchip, Extrapolation), `Std`/`Var`/`Median`/`Mean` für Matrizen mit dim, Gewichten und "omitnan", `Fft(x, n)`, `Angle`,
  `Magic`, `Hilb`, `Pascal`, `Eps`, `Null`/`Orth` mit Toleranz.
