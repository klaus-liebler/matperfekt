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
| `sim("mdl", "StopTime", "20")`, `Simulink.SimulationInput` mit `setBlockParameter`/`setVariable` | `var r = Sim("pid-regelkreis", ("Regler.Kp", 3), ("Kp", 2), ("StopTime", 20));` oder `Sim("tank", new { c2 = 0.3 })`. Modell aus dem Projekt (Name mit oder ohne Ordner und Endung; ein offenes Modell in seinem aktuellen Stand) oder aus dem Skript (`Sim(m, …)`). Parameter gelten nur für diesen Lauf: `"Block.Parameter"`, Workspace-Variable, oder `StopTime`, `Step`, `Solver`, `RelTol`, `MaxStep`. Legt keine Variablen an, gut für Schleifen |
| `out.h` (To Workspace) | `r.Out["h"].T`, `r.Out["h"].Y`, ab dem nächsten Lauf auch `h.T`, `h.Y` |
| Modell im Skript bauen | `var m = new Model(10, 0.01); var g = m.Add("PT1", new { K = 2, T = 0.5 }, "Strecke"); m.Connect(a, g);`, `m.Chain(a, b, c)`; Position mit `g.X`, `g.Y` (sonst automatisch) |
| `add_block` mit einer Übertragungsfunktion | `var (ein, aus) = m.Add(G, "Strecke");` (TransferFcn; mit Totzeit davor ein TransportDelay) |
| Modell anzeigen | `Show(m)` (im Tutorial-Versuch: Blockbild im Versuchsbereich) |
| Schrittweise simulieren (Simulation Pacing, Tune) | `var sim = Start(m); sim.Advance(dt); sim["x"], sim.T, sim.Out["x"], sim.Time; sim.Restart()`. Geänderte Parameter (`g["K"] = 3`) gelten ab dem nächsten `Advance` |
| Solver wählen | `m.Solver = "rk4"`, `"heun"` oder `"euler"` (feste Schrittweite), `"ode45"` mit variabler Schrittweite; `m.RelTol = 1e-6` setzt dessen Toleranz, `m.Step` ist dann das Ausgaberaster |
| `linearize(mdl, io, op)` (Simulink Control Design) | `var G = Linearize("pid-regelkreis", "Sollwert", "Strecke");` Ergebnis ist ein `Ss` minimaler Ordnung. Eingang: Signal, auf das eine Störung addiert wird (`"Block"` oder `"Block:1"` für Ausgang 1, in Submodellen `"Submodell/Block"`), Ausgang: gemessenes Signal. `t: 20` linearisiert um den Zustand der Simulation bei 20 s (Vorgabe: Anfangswerte), `openInput: true` schneidet den Kreis am Eingang auf (wie `openinput`), `parameters:` wie bei `Sim`. Totzeiten außerhalb von Schleifen bleiben exakt (`G.InputDelay`), in Schleifen nähert Padé sie (`pade: 3`, mit Hinweis). Diskrete Blöcke bleiben eingefroren (Hinweis) |
| `[A,B,C,D] = linmod(mdl)` | `var lm = Linmod("pid-regelkreis", new[] { "Sollwert" }, new[] { "Strecke", "Regler" });` mit `lm.A`, `lm.B`, `lm.C`, `lm.D`, `lm.States`, `lm.Y0` (Werte im Arbeitspunkt); `lm[1, 0]` ist die Übertragung von Eingang 0 zu Ausgang 1 als `Ss` |

## Matrizen und lineare Algebra

| MATLAB | MatPerfekt |
|---|---|
| `A = [1 2; 3 4]` im Command Window | `A = [[1, 2], [3, 4]]` (ohne Typ wird daraus eine Matrix) |
| `v = [1 2 3]`, `v = [1; 2; 3]` im Command Window | `v = [1, 2, 3]`, `v = [[1], [2], [3]]` |
| `A = [1 2; 3 4]` im Skript | `Matrix A = [[1, 2], [3, 4]];` (dieselbe Schreibweise, im Skript mit Typ) |
| `v = [1 2 3]`, `v = [1; 2; 3]` im Skript | `Matrix v = [1, 2, 3];`, `Matrix v = [[1], [2], [3]];` |
| `eye(n)`, `zeros(r,c)`, `ones(r,c)`, `diag(v)` | `Eye(n)`, `Zeros(r, c)`, `Ones(r, c)`, `Diag(1, 2, 3)` |
| `A'`, `A*B`, `A.*B`, `A./B`, `A^n` | `A.T`, `A * B`, `A.Times(B)`, `A.Over(B)`, `A.Pow(n)` |
| `A\b`, `inv(A)`, `det(A)` | `Solve(A, b)` bzw. `A.Solve(b)`, `Inv(A)`, `Det(A)`. Nicht quadratisch: kleinste Quadrate bzw. Basislösung wie MATLAB |
| `eig(A)`, `expm(A)`, `rank(A)`, `rank(A,tol)`, `trace(A)` | `Eig(A)`, `Expm(A)` (Higham 2005 wie MATLAB), `Rank(A)`, `Rank(A, tol)`, `Trace(A)` |
| `[V,D] = eig(A)` | `var (V, D) = EigVectors(A);` (komplex, Math.NET `Matrix<Complex>`; reell: `V.Real()`); symmetrisch: `var (V, D) = EigSym(A);` (reell) |
| `[U,T] = schur(A)`, `schur(A,'complex')` | `var (U, T) = Schur(A);` (reelle Schur-Form), `SchurComplex(A)` |
| `rcond(A)` | `Rcond(A)`; `A\b` und `inv` warnen wie MATLAB bei (fast) singulären Matrizen und rechnen weiter |
| `kron(A,B)`, `dot(a,b)`, `cross(a,b)` | `Kron(A, B)`, `Dot(a, b)`, `Cross(a, b)` |
| `sum(A,1)`, `sum(A,2)`, `prod(A,1)`, `cumsum(A)`, `cumprod(A)` | `Sum(A, 1)`, `Sum(A, 2)`, `Prod(A, 1)`, `Cumsum(A)`, `Cumprod(A)`; `"omitnan"` als letzter Parameter. Für Vektoren wie bisher `Sum(v)` |
| `max(A,[],1)`, `max(A,[],2)`, `max(A,B)`, `min(…)` | `Max(A, [], 1)`, `Max(A, [], 2)`, `Max(A, B)` (elementweise, auch mit Zahl), ebenso `Min`; NaN wird übergangen |
| `norm(A)`, `norm(A,1)`, `norm(A,Inf)`, `norm(A,"fro")`, `cond(A)`, `cond(A,1)` | `Norm(A)` (Matrix: 2-Norm), `Norm(A, 1)`, `Norm(A, double.PositiveInfinity)`, `Norm(A, "fro")`, `Cond(A)`, `Cond(A, 1)` |
| `[U,S,V] = svd(A)`, `s = svd(A)`, `[Q,R] = qr(A)`, `chol(A)` | `var (U, S, V) = Svd(A);`, `SingularValues(A)`, `var (Q, R) = Qr(A);`, `Chol(A)` |
| `[L,U,P] = lu(A)` | `var (L, U, P) = Lu(A);` (P·A = L·U) |
| `pinv(A)`, `null(A)`, `null(A,tol)`, `orth(A)` | `Pinv(A)`, `Null(A)`, `Null(A, tol)`, `Orth(A)`, `Orth(A, tol)` |
| `magic(n)`, `hilb(n)`, `pascal(n)`, `eps(x)` | `Magic(n)`, `Hilb(n)`, `Pascal(n)`, `Eps(x)` |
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
| `interp1(x,y,xq)`, `interp1(x,y,xq,"pchip")`, `…,"linear","extrap")`, `…,"pchip",27)` | `Interp1(x, y, xq)`, `Interp1(x, y, xq, "pchip")`, `Interp1(x, y, xq, "linear", "extrap")`, `Interp1(x, y, xq, "pchip", 27)`; auch `"nearest"`, `"previous"`, `"next"`. Ein Wert: `Interp(t, y, x)` |
| `trapz(y)`, `trapz(x,y)`, `trapz(x,Y,2)` | `Trapz(y)`, `Trapz(x, y)`, `Trapz(x, Y, 2)` |
| `mean`, `median`, `std`, `var` | `Mean(x)`, `Median(x)`, `Std(x)`, `Var(x)`; Matrix spaltenweise: `Std(A)`, `Std(A, 0, 2)` je Zeile, `Var(A, 1)` geteilt durch n, `Std(A, [1, 1, 0.5])` gewichtet, `Std(A, "omitnan")` ohne NaN |
| `fft(x)`, `fft(x,n)`, `ifft(X)`, `abs(fft(x))`, `angle(X)` | `Fft(x)`, `Fft(x, n)`, `Ifft(X)`, `Abs(Fft(x))`, `Angle(X)` |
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
| `G.InputDelay = 2`, `exp(-2*s)*G`, `pade(G,n)` | `G * Exp(-2 * s)` (Totzeit, in Reihe addiert), `G.InputDelay`, `Pade(G, n)`; Bode, Margin, Step, Lsim rechnen die Totzeit exakt, `Feedback` braucht `Pade` |
| `pidstd(Kp,Ti,Td,N)` | `Pidstd(kp, ti, td, n)`: K<sub>P</sub>·(1 + 1/(T<sub>I</sub>s) + T<sub>D</sub>s/(T<sub>D</sub>/N·s + 1)), ohne ti kein I-Anteil |
| `C = pidtune(G,type,wc)`, `[C,info] = pidtune(…)` | `var r = Pidtune(G, "PI");` mit Typ `"P"`, `"I"`, `"PI"`, `"PD"`, `"PID"`, `"PIDF"` (D-Anteil mit Filter), `wc:` Durchtrittsfrequenz in rad/s (0: automatisch, dann das wc mit dem größten Ki, höchstens etwa bis zur Bandbreite der Strecke), `phaseMargin:` (Vorgabe 60°). Ergebnis: `r.Kp`, `r.Ki`, `r.Kd`, `r.Tf`, Normalform `r.Ti`, `r.Td`, `r.C` als `Tf`, `r.CrossoverFrequency`, `r.PhaseMargin`, `r.Stable`. Bei PID/PIDF gilt T<sub>I</sub> = 4·T<sub>D</sub>, bei PIDF T<sub>f</sub> = T<sub>D</sub>/10. `Sim("modell", r.For("Regler"))` setzt die Werte in einen PID-Block
| `pidTuner(G,type)` | `PidTuner(G, "PIDF")` neben dem Skript: Reglertyp, Durchtrittsfrequenz ω<sub>D</sub> und Phasenreserve einstellen, Führungs- und Störsprung rechnen sofort nach (gestrichelt der Startentwurf), Kennwerte darunter. `PidTuner(G, "PI", "Regler")` oder `PidTuner("Regler")` (Strecke aus dem offenen Modell per `Linearize`) mit Taster „In Block Regler übernehmen“, der die Werte in den PID-Block schreibt (Rückgängig geht) |
| `c2d(G,Ts,'zoh')`, `c2d(G,Ts,'tustin')` | `C2d(G, Ts)`, `C2d(G, Ts, "tustin")` |
| `ctrb`, `obsv`, `acker` | `Ctrb(A, B)`, `Obsv(A, C)`, `Acker(A, B, pole)` |
| `lyap(A,Q)`, `lyap(A,B,C)`, `dlyap(A,Q)`, `dlyap(A,B,C)` | `Lyap(A, Q)` (A·X + X·A' + Q = 0), `Lyap(A, B, C)`, `Dlyap(A, Q)` (A·X·A' − X + Q = 0), `Dlyap(A, B, C)` |
| `[X,K,L] = icare(A,B,Q,R,S)`, `idare(…)` | `var (X, K, L) = Care(A, B, Q, R, S);`, `Dare(…)`; R und S dürfen fehlen. Dare braucht ein reguläres R |
| `[K,S,P] = lqr(A,B,Q,R,N)`, `lqr(sys,Q,R)`, `dlqr(A,B,Q,R,N)` | `var (K, S, P) = Lqr(A, B, Q, R);`, `Lqr(sys, Q, R)` (zeitdiskretes `sys` rechnet wie `dlqr`), `Dlqr(A, B, Q, R)` |

## Antworten und Diagramme

Funktionen ohne `Response` im Namen zeichnen in das aktuelle Diagramm und geben die Daten zurück; die `…Response`-Varianten rechnen nur.

| MATLAB | MatPerfekt |
|---|---|
| `step(G1,G2)`, `[y,t] = step(G)` | `Step(G1, G2)`, `var r = StepResponse(G); r.T, r.Y` |
| `impulse`, `lsim(G,u,t)`, `lsim(G,u,t,"zoh")` | `Impulse(G)`, `Lsim(G, u, t)` (glatte Eingänge linear verbunden wie MATLAB, Sprünge gehalten), `Lsim(G, u, t, "zoh")` |
| `stepinfo(G)` | `StepInfo(G)` (RiseTime, SettlingTime, Overshoot, Peak, PeakTime …) |
| Wendetangente (kein MATLAB-Befehl) | `var w = InflectionTangent(G);` oder `InflectionTangent(y, t, yEnd)`: `w.TE` (Ersatztotzeit T<sub>E</sub>), `w.TB` (Ausgleichszeit T<sub>B</sub>), `w.Ratio`, Wendepunkt `w.Tw`, `w.Yw` |
| `bode(G)`, `[mag,phase,w] = bode(G)` | `Bode(G)`, `BodeResponse(G)` |
| `margin(G)`, `[Gm,Pm,Wcg,Wcp] = margin(G)` | `MarginPlot(G)`, `var m = Margin(G); m.Gm, m.Pm, m.Wcg, m.Wcp` |
| `nyquist`, `pzmap`, `rlocus` | `Nyquist(G)`, `Pzmap(G)`, `Rlocus(G)` |
| `[r,k] = rlocus(G)`, `rlocfind` | `var rl = RlocusData(G)` mit `rl.K[i]` und `rl.Poles[i][ast]` (Äste stetig sortiert), `Rlocfind(G, re, im)` gibt K für einen Pol an der Stelle und die Pole dazu, `Breakaway(G)` die Verzweigungspunkte mit K |
| `controlSystemDesigner(G)`, `sisotool` | `SisoTool(G)`, `SisoTool(G, C, "Regler")` oder `SisoTool("Regler")` neben dem Skript: Wurzelortskurve mit ziehbarem Pol des Regelkreises (setzt K), Reglerpole und -nullstellen zum Hinzufügen und Ziehen (reell oder als Paar), Integrator, schraffierte Vorgaben für Überschwingen und Ausregelzeit, Bode mit Reserven, Sprungantwort. „In Block übernehmen“ als PID (`PidOf(C)` erkennt die Form) oder als Transfer Fcn (`m.Replace(id, "TransferFcn", …)`) |
| `figure`, `subplot(m,n,p)`, `plot`, `semilogx` | `Figure()`, `Subplot(m, n, p)`, `Plot(x, y, "Name")`, `Semilogx(x, y)` |
| `title`, `xlabel`, `ylabel`, `axis` | `Title`, `XLabel`, `YLabel`, `Axis(xmin, xmax, ymin, ymax)` |
| `stairs`, `plot(x,y,'x')` | `Plot(x, y, "Name", "stairs")`, `Plot(x, y, "Name", "x")` |

## Tests

`dotnet/MatPerfekt.Tests/LinAlgReferenceTests.cs` und `LinAlgExtensionTests.cs` prüfen die lineare Algebra an Fällen aus den Testsuiten von numpy und SciPy (Matrixexponential nach Burkardt, CAREX/DAREX-Sammlung für Riccati-Gleichungen), siehe `docs/lineare-algebra-bewertung.md`.

`dotnet/MatPerfekt.Tests/MatlabDocTests.cs` prüft die Funktionen an Beispielen aus der MATLAB-Dokumentation (z. B. `margin(tf(1,[1 2 1 0]))`, `feedback(G,H)`, `inv`, `expm`, `rank(magic(4))`) und an analytisch bekannten Lösungen.
