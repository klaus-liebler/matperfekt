# C#-Skript-API: MATLAB-Entsprechungen

Skripte (`.cs`) sind C#-Top-Level-Anweisungen. Alle Funktionen unten sowie `System.Math` (`Sin`, `Exp`, `PI` …) sind ohne Präfix nutzbar. Quelltext: `dotnet/MatPerfekt.Compiler/Api/`.

## Command Window, Workspace und Abschnitte

Skripte und Befehle teilen sich die Variablen, sie bleiben nach dem Lauf erhalten. Stopp leert den Workspace.

| MATLAB | MatPerfekt |
|---|---|
| `x = 3`, `x*2` im Command Window | ebenso; ohne `;` erscheint das Ergebnis (`ans = 6`) |
| `clear`, `clear x`, `who`, `whos`, `clc`, `close all` | ebenso, nur im Command Window |
| `%%` trennt Abschnitte | `//%%` trennt Abschnitte, Strg+Enter führt den aktuellen aus |

Klassen und lokale Funktionen gelten nur im Skript oder Abschnitt, in dem sie stehen. Für andere Abschnitte eine Variable nehmen: `Func<double, double> f = x => x * x;`.

## Modelle und Workspace

| Simulink | MatPerfekt |
|---|---|
| Variable im Blockparameter | `m["Gain1"]["K"] = "2*c1"` oder im Eigenschaftenfeld |
| `out = sim(mdl)` | `var r = Simulate(CurrentModel());` |
| `out.h` (To Workspace) | `r.Out["h"].T`, `r.Out["h"].Y`, ab dem nächsten Lauf auch `h.T`, `h.Y` |
| Solver wählen | `m.Solver = "rk4"`, `"heun"` oder `"euler"` |

## Matrizen und lineare Algebra

| MATLAB | MatPerfekt |
|---|---|
| `A = [1 2; 3 4]` im Command Window | `A = [[1, 2], [3, 4]]` |
| `A = [1 2; 3 4]` im Skript | `Matrix A = [[1, 2], [3, 4]];` oder `var A = Mat("1 2; 3 4");` |
| `v = [1 2 3]`, `v = [1; 2; 3]` | `Matrix v = [1, 2, 3];`, `Matrix v = [[1], [2], [3]];` |
| `eye(n)`, `zeros(r,c)`, `ones(r,c)`, `diag(v)` | `Eye(n)`, `Zeros(r, c)`, `Ones(r, c)`, `Diag(1, 2, 3)` |
| `A'`, `A*B`, `A.*B`, `A./B`, `A^n` | `A.T`, `A * B`, `A.Times(B)`, `A.Over(B)`, `A.Pow(n)` |
| `A\b`, `inv(A)`, `det(A)` | `Solve(A, b)` bzw. `A.Solve(b)`, `Inv(A)`, `Det(A)` |
| `eig(A)`, `expm(A)`, `rank(A)`, `trace(A)`, `norm(A)` | `Eig(A)`, `Expm(A)`, `Rank(A)`, `Trace(A)`, `Norm(A)` |
| `[U,S,V] = svd(A)`, `[Q,R] = qr(A)`, `chol(A)` | `var (U, S, V) = Svd(A);`, `var (Q, R) = Qr(A);`, `Chol(A)` |
| `pinv(A)`, `null(A)`, `orth(A)` | `Pinv(A)`, `Null(A)`, `Orth(A)` |
| `[A B; C D]` | `Matrix.Block(new[,] { { A, B }, { C, D } })` |
| `A(i,j)` (1-basiert) | `A[i, j]` (0-basiert) |

Funktionen gehen auch klein geschrieben: `inv(A)`, `sin(x)`, `pi`. Hat eine Variable denselben Namen, gilt die Variable.

Gerechnet wird mit [Math.NET Numerics](https://numerics.mathdotnet.com). Alles daraus ist in Skripten verfügbar, zum Beispiel `A.ToMathNet().ConditionNumber()` oder `MathNet.Numerics.SpecialFunctions.Gamma(3)`.

## Polynome und Vektoren

| MATLAB | MatPerfekt |
|---|---|
| `roots(p)`, `poly(r)`, `poly(A)` | `Roots(p)`, `PolyFromRoots(r)`, `CharPoly(A)` |
| `polyval(p,x)`, `polyfit(x,y,n)`, `conv(p,q)` | `Polyval(p, x)`, `Polyfit(x, y, n)`, `Conv(p, q)` |
| `linspace`, `logspace`, `a:h:b` | `Linspace(a, b, n)`, `Logspace(a, b, n)`, `Arange(a, b, h)` |
| `interp1(t,y,x)` | `Interp(t, y, x)` |
| `mean`, `median`, `std`, `var` | `Mean(x)`, `Median(x)`, `Std(x)`, `Var(x)` |
| `fft(x)`, `ifft(X)`, `abs(fft(x))` | `Fft(x)`, `Ifft(X)`, `Abs(Fft(x))` |
| `[t,y] = ode45(@(t,y) [y(2); -y(1)], [0 10], [1; 0])` | `var (t, y) = Ode45((t, y) => [y[1], -y[0]], [0, 10], [1, 0]);` |
| `plot(t, y(:,1))` | `Plot(t, y.GetColumn(0))` |

## Systeme (Control System Toolbox, SISO)

| MATLAB | MatPerfekt |
|---|---|
| `s = tf('s'); G = 4/(s^2+2*s+10)` | `var s = Tf("s"); var G = 4 / (s*s + 2*s + 10);` |
| `tf(num,den)`, `tf(num,den,Ts)`, `zpk(z,p,k)`, `ss(A,B,C,D)` | `Tf(num, den)`, `Tf(num, den, Ts)`, `Zpk(z, p, k)`, `Ss(A, B, C, D)` |
| `tf(sys)`, `ss(sys)`, `minreal(G)` | `Tf(sys)`, `Ss(sys)`, `Minreal(G)` |
| `series`, `parallel`, `feedback(G,H)` | `Series(a, b)` bzw. `a * b`, `Parallel(a, b)` bzw. `a + b`, `Feedback(G, H)` |
| `pole`, `zero`, `dcgain`, `damp`, `isstable` | `Pole(G)`, `Zero(G)`, `DcGain(G)`, `Damp(G)`, `IsStable(G)` |
| `c2d(G,Ts,'zoh')`, `c2d(G,Ts,'tustin')` | `C2d(G, Ts)`, `C2d(G, Ts, "tustin")` |
| `ctrb`, `obsv`, `acker` | `Ctrb(A, B)`, `Obsv(A, C)`, `Acker(A, B, pole)` |

## Antworten und Diagramme

Funktionen ohne `Response` im Namen zeichnen in das aktuelle Diagramm und geben die Daten zurück; die `…Response`-Varianten rechnen nur.

| MATLAB | MatPerfekt |
|---|---|
| `step(G1,G2)`, `[y,t] = step(G)` | `Step(G1, G2)`, `var r = StepResponse(G); r.T, r.Y` |
| `impulse`, `lsim(G,u,t)` | `Impulse(G)`, `Lsim(G, u, t)` |
| `stepinfo(G)` | `StepInfo(G)` (RiseTime, SettlingTime, Overshoot, Peak, PeakTime …) |
| `bode(G)`, `[mag,phase,w] = bode(G)` | `Bode(G)`, `BodeResponse(G)` |
| `margin(G)`, `[Gm,Pm,Wcg,Wcp] = margin(G)` | `MarginPlot(G)`, `var m = Margin(G); m.Gm, m.Pm, m.Wcg, m.Wcp` |
| `nyquist`, `pzmap`, `rlocus` | `Nyquist(G)`, `Pzmap(G)`, `Rlocus(G)` |
| `figure`, `subplot(m,n,p)`, `plot`, `semilogx` | `Figure()`, `Subplot(m, n, p)`, `Plot(x, y, "Name")`, `Semilogx(x, y)` |
| `title`, `xlabel`, `ylabel`, `axis` | `Title`, `XLabel`, `YLabel`, `Axis(xmin, xmax, ymin, ymax)` |
| `stairs`, `plot(x,y,'x')` | `Plot(x, y, "Name", "stairs")`, `Plot(x, y, "Name", "x")` |

## Tests

`dotnet/MatPerfekt.Tests/MatlabDocTests.cs` prüft die Funktionen an Beispielen aus der MATLAB-Dokumentation (z. B. `margin(tf(1,[1 2 1 0]))`, `feedback(G,H)`, `inv`, `expm`, `rank(magic(4))`) und an analytisch bekannten Lösungen.
