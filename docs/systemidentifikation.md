# Systemidentifikation

Modelle aus Messdaten, nachgebaut nach dem Lehrkern der System Identification Toolbox. Code: `dotnet/MatPerfekt.Compiler/Api/Ident*.cs`.
Tests: `IdentTests.cs` und `IdentDiscreteTests.cs` (bekannte Systeme aus simulierten Daten zurückgewinnen) sowie der
MATLAB-Vergleich `MatlabVergleichTests.Ident.cs` (dieselben Messdaten in MATLAB R2025b, siehe unten). Die Beispiele hier laufen
als Test (`npm run test:docs`) und stehen als Hilfe im Editor.

Der Ablauf ist immer gleich:

1. **Daten** aufnehmen und aufbereiten: `IdData`, `Detrend`, `Idfilt`, `Resample`, Ausschnitte `d[..500]`, `Merge`.
2. **Anregung** planen: `Idinput` erzeugt PRBS, Zufalls- und Sinussignale.
3. **Nichtparametrisch** schauen, was drin ist: `Impulseest`, `Cra`, `Spa`, `Etfe`.
4. **Modellstruktur** wählen und schätzen: `Arx`, `Armax`, `Oe`, `Bj`, `N4sid`, `Ssest`, `Tfest`, `Procest`, `Greyest`.
5. **Prüfen** mit Daten, die nicht zum Schätzen dienten: `Compare`, `Predict`, `Resid`, `Aic`, `Fpe`, `Present`.

Die Modelle beschreiben Abweichungen vom Arbeitspunkt `Y0`, `U0` der Daten (Vorgabe: die ersten Messwerte). Nach `Detrend`
ist der Arbeitspunkt 0; das ist bei Daten ohne Ruhelage am Anfang der richtige Weg, und dann rechnet MatPerfekt genau wie MATLAB.

## Daten und Testsignale

| MATLAB | MatPerfekt |
|---|---|
| `data = iddata(y,u,Ts)` | `new IdData(y, u, ts)`, `new IdData(t, y, u)`, `new IdData(yWs, uWs)` aus „To Workspace“; Namen und Einheiten: `{ OutputName = "h", OutputUnit = "cm" }`; `d.Ts` (NaN bei ungleichmäßiger Abtastung) |
| `data(1:500)` | `d[..500]`, `d[500..]` (0-basiert, Arbeitspunkt bleibt) |
| `plot(data)` | `Plot(d)`: Ausgang oben, Eingang unten |
| `[d2,T] = detrend(data,1)`, `retrend(d2,T)` | `var d2 = Detrend(d, 1)` (0: Mittelwert, 1: Gerade), `d2.Trend`, `Retrend(d2)` |
| `idfilt(data,N,Wn)` | `Idfilt(d, order, wLow, wHigh)` Butterworth (Tief-, Hoch-, Bandpass), `Idfilt(d, b, a)` beliebiges Filter |
| `resample(data,P,Q)` | `Resample(d, p, q)` oder `Resample(d, ts)`; beim Ausdünnen vorher Tiefpass |
| `merge(d1,d2)`, `getexp(d,i)` | `Merge(d1, d2)`, `d.GetExp(i)`, `d.Experiments`; nur für die zeitdiskreten Verfahren |
| `idinput(N,type,band,levels)` | `Idinput(n, "rbs" \| "prbs" \| "rgs" \| "sine", band, levels)`, wiederholbar mit `Rng(seed)` |
| `rng`, `rand`, `randn`, `randi` | `Rng(seed)`, `Rand(n)`, `Randn(n)`, `Randi(max, n)`, auch als Matrix `Randn(rows, cols)` (eigene Folge, nicht die von MATLAB) |
| `[b,a] = butter(n,Wn)`, `filtfilt` | `var (b, a) = Butter(n, wn, "low" \| "high")`, `Filtfilt(b, a, x)` |

```csharp test
// Testsignale: zufälliges Binärsignal, langsam (Band bis 0,2 · Nyquist), und eine PRBS maximaler Länge
Rng(1);
var rbs = Idinput(1000, "rbs", new[] { 0, 0.2 }, new[] { 0.0, 5 });
var prbs = Idinput(63, "prbs");
Print($"RBS: Werte {string.Join(" und ", rbs.Distinct().OrderBy(v => v))}, Mittel {Num(Math.Round(rbs.Average(), 2))}");
Print($"PRBS der Länge 63: {prbs.Count(v => v > 0)} mal +1, {prbs.Count(v => v < 0)} mal −1");
```

```text
RBS: Werte 0 und 5, Mittel 2.33
PRBS der Länge 63: 32 mal +1, 31 mal −1
```

```csharp test
// Offset und Drift entfernen, Daten teilen: erste Hälfte zum Schätzen, zweite zum Prüfen
var t = Linspace(0, 99.9, 1000);
Rng(2);
var u = Idinput(1000, "rbs", new[] { 0, 0.1 });
var y = Lsim(Tf(new[] { 1.5 }, new[] { 4.0, 1 }), u, t).Y.Select((v, i) => v + 20 + 0.01 * t[i]).ToArray();
var d = Detrend(new IdData(y, u, 0.1), 1);
Print(d.Trend);
var (ze, zv) = (d[..500], d[500..]);
Print($"Schätzdaten: {ze}");
Print($"Prüfdaten: {zv}");
```

```text
Ausgang: 20.227 + 0.0049422·t, Eingang: 0.17333 − 0.0040708·t
Schätzdaten: 500 Messwerte, t = 0 … 49.9 s, Ts = 0.1 s
Prüfdaten: 500 Messwerte, t = 50 … 99.9 s, Ts = 0.1 s
```

## Nichtparametrische Schätzung

| MATLAB | MatPerfekt |
|---|---|
| `impulseest(data,n,nk)` | `Impulseest(d, n, nk)`: FIR-Modell mit kleinsten Quadraten (ohne Regularisierung, wie `'RegularizationKernel','none','PW',0`), `Impulse(m)` zeichnet |
| `cra(data,M,na)` | `Cra(d, M, na)`: Korrelationsanalyse mit vorgefiltertem (weiß gemachtem) Eingang, zeichnet mit 99-%-Grenze |
| `spa(data,M,w)` | `Spa(d, M, w)`: Blackman-Tukey mit Hann-Fenster, Ergebnis `Frd` mit `W`, `H`, `Mag`, `PhaseDeg` |
| `etfe(data,M)` | `Etfe(d, M)`: Y(ω)/U(ω), mit M &gt; 0 geglättet |
| `bode(g,m)` | `Bode(frd, m1, m2)`: Daten und Modelle auf denselben Frequenzen |
| `xcorr` | `Xcorr(x, y, maxlag, scale)` |

```csharp test
// Impulsantwort aus Daten: die Strecke 0,5 z^-1 + 0,3 z^-2 + 0,1 z^-3 hat genau drei Werte ungleich null
Rng(3);
var u = Idinput(500, "rgs");
var y = Filter(new[] { 0, 0.5, 0.3, 0.1 }, new[] { 1.0 }, u).Select(v => v + 0.01 * Randn()).ToArray();
var g = Impulseest(new IdData(y, u, 1) { Y0 = 0, U0 = 0 }, 6);
Print(string.Join("  ", g.B.Select(v => Num(Math.Round(v, 2)))));
Impulse(g);
```

```text
0  0.5  0.3  0.1  0  0
```

## Parametrische Modelle

Zeitdiskrete Polynommodelle haben die allgemeine Form A(q)·y(t) = B(q)/F(q)·u(t) + C(q)/D(q)·e(t) mit dem Verzögerungsoperator
q⁻¹ (ein Takt). Die Polynome stehen als Koeffizienten in Potenzen von q⁻¹: `m.A = {1, a1, a2}`, `m.B` beginnt mit nk Nullen.

| Struktur | MATLAB | MatPerfekt | Wann |
|---|---|---|---|
| ARX | `arx(data,[na nb nk])` | `Arx(d, na, nb, nk)` | schnell, eindeutig (kleinste Quadrate); bei farbigem Rauschen verzerrt |
| ARMAX | `armax(data,[na nb nc nk])` | `Armax(d, na, nb, nc, nk)` | Rauschen mit Dynamik, gemeinsame Pole |
| OE | `oe(data,[nb nf nk])` | `Oe(d, nb, nf, nk)` | nur die Übertragung u → y, auch bei farbigem Rauschen unverzerrt |
| BJ | `bj(data,[nb nc nd nf nk])` | `Bj(d, nb, nc, nd, nf, nk)` | Übertragung und Rauschen getrennt |
| Zustandsraum | `n4sid(data,nx)`, `ssest(data,nx)` | `N4sid(d, nx)` (PO-MOESP, ohne Iteration), `Ssest(d, nx)` zeitkontinuierlich, `Ssest(d, nx, discrete: true)` | Ordnung statt Polynomgraden; `m.Ss`, `m.A` … `m.D` |
| Übertragungsfunktion | `tfest(data,np,nz)` | `Tfest(d, np, nz, ioDelay)` | zeitkontinuierlich, auch ungleichmäßig abgetastet |
| Prozessmodell | `procest(data,'P1D')` | `Procest(d, "P1D")` mit `Kp`, `Tp1`, `Td`, … und `TE`, `TB` (Wendetangente des Modells) | Verfahrenstechnik, Reglerentwurf nach Faustformeln |
| Grey-Box | `greyest(data,init_sys)` | `Greyest(d, p => modell, p0, names)` | physikalische Parameter (Masse, Dämpfung) |
| zeitdiskret → kontinuierlich | `d2c(sysd,'zoh')` | `D2c(sysd)`, `D2c(sysd, "tustin")` | Umkehrung von `C2d` |

Geschätzt wird wie in MATLAB der Vorhersagefehler: Arx mit kleinsten Quadraten, die anderen mit Levenberg-Marquardt, gestartet aus
Arx (Armax: erweiterte kleinste Quadrate, Oe und Bj: Steiglitz-McBride, Ssest: N4sid). Jedes Modell hat `Fit` (in %), `Mse`,
`NoiseVariance`, `Fpe`, `Aic` und `Parameters` mit Standardabweichung; `Present(m)` gibt alles aus. Ein Modell geht überall, wo ein
System gebraucht wird (`Bode(m)`, `Step(m)`, `Pidtune(m, "PI")`).

```csharp test
// Das klassische ARMAX-Beispiel nach Ljung: Arx ist bei farbigem Rauschen verzerrt, Armax trifft
Rng(4);
var u = Idinput(2000, "rbs");
var e = Randn(2000).Select(v => 0.5 * v).ToArray();
double[] A = { 1, -1.5, 0.7 }, B = { 0, 1, 0.5 }, C = { 1, -1, 0.2 };
var y = Filter(B, A, u).Zip(Filter(C, A, e), (p, q) => p + q).ToArray();
var d = new IdData(y, u, 1) { Y0 = 0, U0 = 0 };
var arx = Arx(d, 2, 2, 1);
var armax = Armax(d, 2, 2, 2, 1);
Print($"Arx:   a1 = {Num(Math.Round(arx.A[1], 3))}, a2 = {Num(Math.Round(arx.A[2], 3))}");
Print($"Armax: a1 = {Num(Math.Round(armax.A[1], 3))}, a2 = {Num(Math.Round(armax.A[2], 3))}, c1 = {Num(Math.Round(armax.C[1], 3))}");
Print($"FPE Arx {Num(Math.Round(arx.Fpe, 3))}, Armax {Num(Math.Round(armax.Fpe, 3))}");
```

```text
Arx:   a1 = -1.412, a2 = 0.618
Armax: a1 = -1.499, a2 = 0.699, c1 = -1.009
FPE Arx 0.48, Armax 0.244
```

```csharp test
// Zeitkontinuierliches Modell aus einer PRBS-Anregung: Ssest (Zustandsraum) und Procest (schwingfähiges P2)
var t = Linspace(0, 79.9, 800);
Rng(5);
var u = Idinput(800, "prbs", new[] { 0, 0.2 });
var y = Lsim(Tf(new[] { 2.0 }, new[] { 1, 0.8, 1 }), u, t).Y.Select(v => v + 0.02 * Randn()).ToArray();
var d = new IdData(y, u, 0.1) { Y0 = 0, U0 = 0 };
var s = Ssest(d, 2);
Print($"Ssest: Pole {string.Join(", ", Pole(s.Ss).Select(p => $"{Num(Math.Round(p.Real, 2))} {(p.Imaginary < 0 ? "−" : "+")} {Num(Math.Round(Math.Abs(p.Imaginary), 2))}i"))}, Fit {Num(Math.Round(s.Fit, 1))} %");
var p2 = Procest(d, "P2U");
Print($"Procest P2U: Kp = {Num(Math.Round(p2.Kp, 2))}, Tw = {Num(Math.Round(p2.Tw, 2))} s, Zeta = {Num(Math.Round(p2.Zeta, 2))}");
```

```text
Ssest: Pole -0.4 − 0.92i, -0.4 + 0.92i, Fit 98 %
Procest P2U: Kp = 2, Tw = 1 s, Zeta = 0.4
```

```csharp test
// Prozessmodell P1D mit T_E und T_B, dazu Parameter mit Standardabweichung
var t = Linspace(0, 30, 601);
Rng(6);
var g = Tf(new[] { 2.0 }, new[] { 6.0, 5, 1 });
var y = StepResponse(g, t).Y.Select(v => v + 0.01 * Randn()).ToArray();
var p = Procest(IdData.Step(t, y), "P1D");
Print($"T_E = {Num(Math.Round(p.TE, 2))} s, T_B = {Num(Math.Round(p.TB, 2))} s");
foreach (var q in p.Parameters) Print($"{q.Name} = {Num(Math.Round(q.Value, 3))} ± {Num(Math.Round(q.Std, 3))}");
```

```text
T_E = 1.16 s, T_B = 4.13 s
Kp = 2.008 ± 0.002
Tp1 = 4.125 ± 0.024
Td = 1.162 ± 0.014
```

```csharp test
// Grey-Box: Feder-Masse-Dämpfer mit m = 1 kg, gesucht sind Dämpfung c und Federsteife k
Lti Modell(double[] p) => Tf(new[] { 1.0 }, new[] { 1, p[0], p[1] });
var t = Linspace(0, 20, 801);
Rng(7);
var u = Idinput(801, "rbs", new[] { 0, 0.05 });
var y = Lsim(Modell(new[] { 0.6, 4.0 }), u, t).Y.Select(v => v + 0.002 * Randn()).ToArray();
var m = Greyest(new IdData(t, y, u) { Y0 = 0, U0 = 0 }, Modell, new[] { 1.0, 1 }, new[] { "c", "k" });
foreach (var q in m.Parameters) Print($"{q.Name} = {Num(Math.Round(q.Value, 3))}");
```

```text
c = 0.6
k = 4
```

## Prüfen und vergleichen

| MATLAB | MatPerfekt |
|---|---|
| `compare(data,m1,m2)`, `compare(data,m,k)` | `Compare(d, m1, m2)` (Simulation), `Compare(d, k, m1, m2)` (k Schritte voraus); gibt den Fit je Modell in % zurück |
| `predict(m,data,k)` | `Predict(m, d, k)` |
| `resid(data,m)` | `Resid(d, m, maxLag)`: Auto- und Kreuzkorrelation der Residuen mit 99-%-Grenze, `r.IsWhite`, `r.IsIndependent` |
| `aic(m1,m2,'AIC')`, `fpe(m1,m2)` | `Aic(m1, m2)`, `Fpe(m1, m2)`; kleiner ist besser |
| `present(m)` | `Present(m)`: Parameter ± Standardabweichung, N, MSE, FPE, AIC |
| System Identification App | Reiter „Apps“ → „Systemidentifikation“ oder `SystemIdentification(d)` bzw. `SystemIdentification(y, u)` mit zwei Signalen aus „To Workspace“: Struktur und Ordnung wählen, „Schätzen“, Modelle an Prüfdaten vergleichen; „Ins Workspace“, „Als Code“, „Als Block“ |

```csharp test
// Ordnung wählen: FPE fällt bis zur richtigen Ordnung 2 deutlich, danach kaum noch. Prüfen mit den Residuen.
Rng(8);
var u = Idinput(1000, "rbs");
var y = Filter(new[] { 0, 1, 0.5 }, new[] { 1, -1.5, 0.7 }, u).Zip(Filter(new[] { 1.0 }, new[] { 1, -1.5, 0.7 }, Randn(1000)), (p, q) => p + 0.3 * q).ToArray();
var d = new IdData(y, u, 1) { Y0 = 0, U0 = 0 };
var ms = new[] { 1, 2, 3, 4 }.Select(n => Arx(d[..500], n, n, 1)).ToArray();
Print("FPE: " + string.Join("  ", Fpe(ms).Select(v => Num(Math.Round(v, 3)))));
var r = Resid(d[500..], ms[1]);
Print($"ARX(2,2,1) an den Prüfdaten: Fit {Num(Math.Round(Compare(d[500..], ms[1])[0], 1))} %, Residuen weiß: {r.IsWhite}");
```

```text
FPE: 3.029  0.094  0.095  0.096
ARX(2,2,1) an den Prüfdaten: Fit 76.2 %, Residuen weiß: True
```

## Rekursive Schätzung

`RecursiveArx` (wie `recursiveARX`) schätzt bei jedem `Step(y, u)` neu, mit Vergessensfaktor `lambda` auch zeitveränderliche
Strecken; `Rarx(d, na, nb, nk, lambda)` rechnet über ganze Daten und liefert den Parameterverlauf `Theta`. Damit lässt sich etwa
während eines Versuchs auf dem Gerät die Verstärkung verfolgen.

```csharp test
// Die Verstärkung der Strecke springt bei k = 200 von 1 auf 2: mit lambda = 0,95 folgt die Schätzung
var est = new RecursiveArx(1, 1, 1, 0.95);
Rng(9);
var u = Idinput(400, "rbs");
double y = 0, uAlt = 0;
var b = new double[400];
for (int k = 0; k < 400; k++)
{
    y = 0.8 * y + (k < 200 ? 1 : 2) * uAlt;
    b[k] = est.Step(y, u[k])[1];
    uAlt = u[k];
}
Print($"b1 bei k = 150: {Num(Math.Round(b[150], 3))}, bei k = 399: {Num(Math.Round(b[399], 3))}");
Plot(b, "b1");
```

```text
b1 bei k = 150: 1, bei k = 399: 2
```

Im Modell übernimmt das der Block **Online-Identifikation (RLS)** (Bibliothek „Diskret“, wie „Recursive Polynomial Model
Estimator“): Eingänge u und y, Ausgänge θ = [a1 … ana, b1 … bnb] als Vektor (mit Demux auftrennen) und der Vorhersagefehler e.
Er rechnet zur eigenen Abtastzeit genau wie `RecursiveArx`; der Vergessensfaktor lässt sich während des Laufs verstellen.
Auf dem Gerät läuft er noch nicht (Vektorsignale).

```csharp test
// Rauschen an 0,5/(z − 0,8): der Block findet a1 = −0,8 und b1 = 0,5
var m = new Model(20, 0.1);
var u = m.Add("Noise", new { Standardabweichung = 1, Abtastzeit = 0.1, Startwert_Zufall = 3 }, "u");
var g = m.Add("DiscreteTransferFcn", new { Zaehler = new[] { 0.5 }, Nenner = new[] { 1, -0.8 }, Abtastzeit = 0.1 }, "Strecke");
var rls = m.Add("RecursiveArx", new { na = 1, nb = 1, nk = 1, Abtastzeit = 0.1 }, "RLS");
var dm = m.Add("Demux", new { Ausgaenge = 2 });
var a1 = m.Add("SubOut", null, "a1");
var b1 = m.Add("SubOut", null, "b1");
m.Connect(u, g).Connect(u, rls.In(0)).Connect(g, rls.In(1)).Connect(rls, dm).Connect(dm.Out(0), a1).Connect(dm.Out(1), b1);
var r = Sim(m);
Print($"a1 = {Num(Math.Round(r.Out["a1"].Y[^1], 3))}, b1 = {Num(Math.Round(r.Out["b1"].Y[^1], 3))}");
```

```text
a1 = -0.8, b1 = 0.5
```

## MATLAB-Vergleich

`tests/matlab-vergleich/ident_daten.m` erzeugt in MATLAB drei Messreihen (ARMAX-System nach Ljung, Box-Jenkins-System,
zeitkontinuierliche Strecke mit Rauschen), beide Seiten lesen dieselben CSV-Dateien. `matlab_vergleich.m` rechnet die Aufgaben `id.*`
mit `InitialCondition 'zero'` (MatPerfekt rechnet immer mit Anfangszustand null). Ergebnis mit R2025b: Arx, Impulseest, Rarx,
D2c, Butter und Filtfilt stimmen auf 1e-8, Fit, MSE, NoiseVariance, FPE und AIC von Arx genau. Bei den iterativen Verfahren
(Armax, Oe, Bj, Tfest, Ssest, Procest) findet MatPerfekt dasselbe Minimum, teils ein wenig tiefer (Armax: Fehlerquadratsumme
236,71003 statt 236,71026), weil MATLAB nach 20 Iterationen aufhört; die Parameter liegen innerhalb 1e-3, bei Bj 5e-3. `spa` weicht
um etwa 1 % ab (Fensterung nicht offengelegt), `n4sid` nach einem anderen Unterraumverfahren um einige %.

Konventionen wie MATLAB: Arx schätzt nur mit den Zeilen, deren Regressoren alle in den Daten liegen; die ersten max(na, nb + nk − 1)
Werte zählen als geschätzte Anfangswerte mit (Fehler 0, Freiheitsgrade d = Parameter + Anfangswerte). `NoiseVariance` ist die
Fehlerquadratsumme durch N − d, `Fpe` = MSE·(1 + d/N)/(1 − d/N), `Aic` = N·ln MSE + 2d + N·(ln 2π + 1) (in MATLAB `aic(m,'AIC')`).
