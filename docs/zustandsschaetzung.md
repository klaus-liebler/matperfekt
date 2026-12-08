# Zustandsschätzung und Sensorfusion

Beobachter, Kalman-Filter und Lageschätzung, nachgebaut nach den Schätzern der Control System Toolbox (`kalman`, `estim`,
`lqg`, `extendedKalmanFilter`, `unscentedKalmanFilter`) und dem Lehrkern der Sensor Fusion and Tracking Toolbox
(Komplementärfilter, Lage aus IMU-Daten; ohne Radar und Mehrziel-Tracking). Code: `dotnet/MatPerfekt.Compiler/Api/Estimation.cs`
und `Filters.cs`. Tests: `EstimationTests.cs` und der MATLAB-Vergleich `MatlabVergleichTests.Schaetzung.cs` (26 Aufgaben,
MATLAB R2025b). Die Beispiele hier laufen als Test (`npm run test:docs`) und stehen als Hilfe im Editor.

| MATLAB | MatPerfekt |
|---|---|
| `ss(A,B,C,D)` mit mehreren Ein-/Ausgängen, `sys(i,j)` | `new Ss(A, B, C, D)`, `sys.Nu`, `sys.Ny`, `sys[i, j]` (ab 0) wählt einen Kanal für `Tf`, `Bode`, `Step` |
| `lsim(sys,u,t,x0)` mit mehreren Eingängen | `Lsim(sys, Columns(u1, u2), t, x0)`: `r.Out(i)`, `r.State(i)` |
| `[kest,L,P] = kalman(sys,Qn,Rn,Nn)` | `var k = Kalman(sys, Qn, Rn, Nn)`: `k.Kest`, `k.L`, `k.P`, zeitdiskret auch `k.M`, `k.Z`; Typ `"current"` (Standard) oder `"delayed"` |
| `lqe`, `dlqe` | `Lqe`, `Dlqe` (gab es schon) |
| `est = estim(sys,L,sensors,known)` | `Estim(sys, L, sensors, known)` (Indizes ab 0) |
| `reg = lqg(sys,QXU,QWV)` | `Lqg(sys, QXU, QWV)`, anschließen mit `Feedback(sys, reg, +1)` |
| `trackingKF` (eigene Matrizen) | `new KalmanFilter(A, C, Q, R, x0, P0, B, D)` oder `new KalmanFilter(sysDiskret, Q, R)`: `Predict(u)`, `Correct(y)` |
| `extendedKalmanFilter(f,h,x0)` | `new ExtendedKalmanFilter((x, u) => …, x => …, x0, P0, Q, R)`, Jacobi-Matrizen optional |
| `unscentedKalmanFilter(f,h,x0)` | `new UnscentedKalmanFilter(…)` mit `Alpha`, `Beta`, `Kappa` |
| `complementaryFilter` (einachsig gedacht) | `new ComplementaryFilter(Ts, T)`: `Step(winkelAusBeschleunigung, drehrate)` |
| `imufilter`, `quaternion`, `eulerd` | `new ImuFilter(fs, gain)`: `Step(acc, gyro)`, `Orientation`, `Euler`; `Quaternion.FromEuler`, `q.Euler()` |

## Kalman-Filter

Die Strecke bekommt das Prozessrauschen w als zusätzliche Eingänge: `sys` hat die Eingänge [u; w], die letzten `Qn.Rows`
davon sind Rauschen. Der Schätzer `Kest` hat die Eingänge [u; y] und die Ausgänge [ŷ; x̂] und lässt sich mit `Lsim` auf
Messdaten anwenden.

```csharp test
// Füllstand x[k+1] = 0,95·x + 0,05·u + w, gemessen mit Rauschen (Varianz 1); Kalman glättet ohne Verzug
var sys = new Ss(Mat("0.95"), Mat("0.05 1"), Mat("1"), Mat("0 0"), 0.1);   // Eingänge [u w]
var k = Kalman(sys, Mat("0.01"), Mat("1"));
Print($"M = {Num(Math.Round(k.M[0, 0], 4))}, Fehlervarianz nach der Messung Z = {Num(Math.Round(k.Z[0, 0], 4))}");
Rng(4);
int n = 1000;
var t = Linspace(0, (n - 1) * 0.1, n);
var u = t.Select(z => z % 20 < 10 ? 1.0 : -1.0).ToArray();
var w = Randn(n); var v = Randn(n);
var x = new double[n]; var y = new double[n];
for (int i = 0; i < n; i++) { if (i > 0) x[i] = 0.95 * x[i - 1] + 0.05 * u[i - 1] + 0.1 * w[i - 1]; y[i] = x[i] + v[i]; }
var xh = Lsim(k.Kest, Columns(u, y), t).Out(1);    // Ausgang 1 = x̂
double Rms(double[] a) => Math.Sqrt(a.Skip(100).Zip(x.Skip(100), (p, q) => (p - q) * (p - q)).Average());
Print($"Fehler der Messung {Num(Math.Round(Rms(y), 2))}, des Kalman-Filters {Num(Math.Round(Rms(xh), 2))}");
Plot(t, y, "Messung");
Plot(t, x, "wahr");
Plot(t, xh, "Kalman");
```

```text
M = 0.0614, Fehlervarianz nach der Messung Z = 0.0614
Fehler der Messung 0.98, des Kalman-Filters 0.27
```

## Beobachter

`Estim` baut den Luenberger-Beobachter zu einer beliebigen Verstärkung L, etwa aus der Polvorgabe am dualen System:
`L = Place(A', C', pole)'`. Bekannte Eingänge (`known`) gehen in den Beobachter ein, gemessene Ausgänge (`sensors`) korrigieren.

```csharp test
// Strecke startet bei x = [1; −1], der Beobachter bei 0: der Schätzfehler klingt mit den Polen 0,2 und 0,3 ab
var g = new Ss(Mat("0.9 0.1; 0 0.8"), Mat("0; 1"), Mat("1 0"), Mat("0"), 0.1);
var L = Place(g.A.T, g.C.T, new[] { 0.2, 0.3 }).T;
var est = Estim(g, L, known: [0]);
var t = Linspace(0, 2.9, 30);
var u = t.Select(Math.Sin).ToArray();
var wahr = Lsim(g, Columns(u), t, Mat("1; -1"));
var xh = Lsim(est, Columns(u, wahr.Out(0)), t);
Print($"x2 bei k = 0: wahr {Num(wahr.State(1)[0])}, geschätzt {Num(xh.Out(2)[0])}");
Print($"Fehler nach 10 Schritten: {Num(Math.Round(Math.Abs(wahr.State(1)[10] - xh.Out(2)[10]), 6))}");
```

```text
x2 bei k = 0: wahr -1, geschätzt 0
Fehler nach 10 Schritten: 0.000209
```

## LQG-Regler

`Lqg` setzt Zustandsrückführung (Lqr) und Kalman-Filter zusammen. Nach dem Separationsprinzip sind die Pole des Regelkreises
die der Rückführung und die des Beobachters.

```csharp test
var sys = new Ss(Mat("-1 1; 0 -2"), Mat("0; 1"), Mat("1 0"), Mat("0"));
var reg = Lqg(sys, Diag(1, 1, 1), Diag(1, 1, 0.1));
var kreis = Feedback(sys, reg, +1);
Print(string.Join(", ", Pole(kreis).Select(p => Num(Math.Round(p.Real, 3)) + (Math.Abs(p.Imaginary) > 1e-9 ? $" ± {Num(Math.Round(Math.Abs(p.Imaginary), 3))}j" : "")).Distinct()));
```

```text
-3, -2.449, -2.175, -1.126
```

## Filterobjekte

`KalmanFilter`, `ExtendedKalmanFilter` und `UnscentedKalmanFilter` arbeiten Schritt für Schritt: `Predict` rechnet mit dem
Modell weiter, `Correct` nimmt eine Messung auf. Das passt zu Messwerten, die einzeln kommen, etwa in `Live` oder vom Gerät.
EKF und UKF rechnen wie MATLAB (additives Rauschen, beim UKF die Gewichte der Wurzelform von R2025b).

```csharp test
// Pendel φ'' = −sin φ, gemessen wird nur sin φ mit Rauschen: der EKF findet auch die Winkelgeschwindigkeit
double dt = 0.05;
Func<double[], double[]> f = x => [x[0] + dt * x[1], x[1] - dt * Math.Sin(x[0])];
Func<double[], double[]> h = x => [Math.Sin(x[0])];
var ekf = new ExtendedKalmanFilter(f, h, [0, 0], Eye(2), Eye(2) * 1e-5, Mat("0.01"));
Rng(7);
double[] wahr = [1.0, 0];
for (int k = 0; k < 400; k++)
{
    wahr = f(wahr);
    ekf.Predict();
    ekf.Correct(Math.Sin(wahr[0]) + 0.1 * Randn());
}
Print($"wahr φ = {Num(Math.Round(wahr[0], 2))}, ω = {Num(Math.Round(wahr[1], 2))}; EKF φ = {Num(Math.Round(ekf.State[0], 2))}, ω = {Num(Math.Round(ekf.State[1], 2))}");
```

```text
wahr φ = 1.04, ω = 1.01; EKF φ = 1.06, ω = 1
```

## Komplementärfilter und Lage aus IMU-Daten

Der Kreisel misst schnelle Drehungen gut, driftet beim Integrieren aber weg; der Beschleunigungssensor zeigt die Neigung ohne
Drift, aber verrauscht und gestört durch Bewegung. Der Komplementärfilter mischt beide: unterhalb der Zeitkonstante T zählt der
Kreisel, darüber die Beschleunigung. `ImuFilter` macht dasselbe dreidimensional mit Quaternionen (Mahony-Filter); ohne
Magnetometer bleibt der Gierwinkel frei.

```csharp test
// Kreisel mit Offset 0,05 rad/s: integriert driftet der Winkel weg, der Komplementärfilter bleibt nahe 0,3 rad
var cf = new ComplementaryFilter(0.01, 1);
Rng(2);
double nurKreisel = 0;
for (int k = 0; k < 3000; k++) { cf.Step(0.3 + 0.05 * Randn(), 0.05); nurKreisel += 0.05 * 0.01; }
Print($"Komplementärfilter {Num(Math.Round(cf.Angle, 2))} rad, nur Kreisel {Num(Math.Round(nurKreisel, 2))} rad");
// Sensor 30° um x geneigt und in Ruhe: Roll 30°, Pitch 0°
var imu = new ImuFilter(100, gain: 2);
for (int k = 0; k < 1000; k++) imu.Step([0, Math.Sin(Math.PI / 6), Math.Cos(Math.PI / 6)], [0, 0, 0]);
Print($"Roll {Num(Math.Round(imu.Euler[0] * 180 / Math.PI, 1))}°, Pitch {Num(Math.Round(imu.Euler[1] * 180 / Math.PI, 1))}°");
```

```text
Komplementärfilter 0.35 rad, nur Kreisel 1.5 rad
Roll 30°, Pitch 0°
```

## Blöcke im Modell

Zwei Blöcke bringen das ins Blockschaltbild: **Kalman-Filter** (Bibliothek „Diskret“, wie „Kalman Filter“ mit aktueller
Messung) und **Beobachter (Luenberger)** (Bibliothek „Kontinuierlich“, wie „State Estimator“). Beide haben die Eingänge u und
die Messung y und geben x̂ als Vektor aus (mit Demux auftrennen), das Kalman-Filter zusätzlich ŷ. Das Kalman-Filter rechnet
zeitvariant mit P0 (wie `KalmanFilter` im Skript) oder stationär mit der Verstärkung von `Kalman`. Auf dem Gerät laufen sie
noch nicht (Vektorsignale).

```csharp test
// Doppelintegrator: nur die Position wird verrauscht gemessen, das Kalman-Filter schätzt auch die Geschwindigkeit
var m = new Model(10, 0.1);
var u = m.Add("Sine", new { Amplitude = 1, Frequenz_Hz = 0.2 }, "u");
var g = m.Add("DiscreteStateSpace", new { A = new[] { 1, 0.1, 0, 1 }, B = new[] { 0.005, 0.1 }, C = new[] { 1.0, 0 }, D = new[] { 0.0 }, Abtastzeit = 0.1 }, "Strecke");
var g2 = m.Add("DiscreteStateSpace", new { A = new[] { 1, 0.1, 0, 1 }, B = new[] { 0.005, 0.1 }, C = new[] { 0.0, 1 }, D = new[] { 0.0 }, Abtastzeit = 0.1 }, "v wahr");
var wahr = m.Add("SubOut", null, "v");
var v = m.Add("Noise", new { Standardabweichung = 0.3, Abtastzeit = 0.1, Startwert_Zufall = 5 }, "Rauschen");
var s = m.Add("Sum", null, "Messung");
var kf = m.Add("KalmanFilter", new { A = new[] { 1, 0.1, 0, 1 }, B = new[] { 0.005, 0.1 }, C = new[] { 1.0, 0 }, Q = new[] { 1e-4 }, R = 0.09, Abtastzeit = 0.1 }, "Kalman");
var dm = m.Add("Demux", new { Ausgaenge = 2 });
var pos = m.Add("SubOut", null, "Position");
var vel = m.Add("SubOut", null, "Geschwindigkeit");
var mess = m.Add("SubOut", null, "y");
m.Connect(u, g).Connect(g, s.In(0)).Connect(v, s.In(1)).Connect(u, kf.In(0)).Connect(s, kf.In(1))
 .Connect(kf, dm).Connect(dm.Out(0), pos).Connect(dm.Out(1), vel).Connect(s, mess).Connect(u, g2).Connect(g2, wahr);
var r = Sim(m);
Print($"Geschwindigkeit am Ende: wahr {Num(Math.Round(r.Out["v"].Y[^1], 2))}, geschätzt {Num(Math.Round(r.Out["Geschwindigkeit"].Y[^1], 2))}");
Plot(r.Out["y"].T, r.Out["y"].Y, "Messung");
Plot(r.Out["Position"].T, r.Out["Position"].Y, "Kalman");
```

```text
Geschwindigkeit am Ende: wahr 0, geschätzt 0.02
```

## MATLAB-Vergleich

`tests/matlab-vergleich/matlab_vergleich.m` rechnet dieselben Aufgaben in MATLAB (Kennungen `est.*`). Die Schätzer werden mit
ihren Matrizen verglichen; MatPerfekt baut dieselbe Realisierung wie MATLAB, auch für „current“ mit Rauschen am Ausgang
(dann enthält ŷ[n|n] die Schätzung des Prozessrauschens). Abweichungen:

- `extendedKalmanFilter` ohne Jacobi-Matrizen: MatPerfekt nimmt zentrale Differenzen, MATLAB eine eigene Schrittweite (1e-6 genau).
- `unscentedKalmanFilter`: MATLAB rechnet in Wurzelform und lässt dabei den Beta-Anteil im Gewicht des mittleren Sigma-Punkts
  weg. MatPerfekt macht es standardmäßig genauso (`MatlabCompatible = true`), mit `false` nach dem Lehrbuch (Wan/van der Merwe).
