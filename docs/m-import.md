# MATLAB-Skripte übertragen (`.m`-Import)

MatPerfekt rechnet mit C#. Vorhandene MATLAB-Lehrskripte lassen sich trotzdem weiterverwenden: Der `.m`-Import übersetzt
ein Skript **einmal** nach C# (kein MATLAB-Interpreter). Das Ergebnis ist ein normales C#-Skript im Projekt, das man danach
weiterbearbeitet.

## Bedienung

- **Projekt-Explorer:** Knopf „.m-Datei importieren“ (Symbol Import) oder `.m`-Dateien auf die Dateiliste ziehen.
- **Reiter Start ▸ Importieren ▸ .m-Import:** dieselbe Dateiauswahl.

Je `.m`-Datei entsteht im aktuellen Ordner `<name>.cs` (ist der Name vergeben: `<name> 2.cs`), das Skript öffnet sich im
Editor. Das Command Window listet je Datei die Hinweise mit Zeilennummer.

## Was übersetzt wird

Gedacht für typische Lehrskripte: Zahlen, Vektoren und Matrizen, Schleifen (`for`, `while`), `if`/`elseif`/`else`,
`switch` (auch mit `{…}`-Fällen), `try`/`catch`, lokale Funktionen am Dateiende (auch mit mehreren Rückgaben),
anonyme Funktionen `@(x) …`, `fprintf`/`sprintf`/`disp`/`num2str`, Grafik (`figure`, `plot`, `subplot`, `title`, `xlabel`,
`legend`, `grid`, `hold`, `axis`, `xlim`), Systeme (`tf`, `tf('s')`, `zpk`, `ss`, `feedback`, `series`, `c2d`, `pade`),
Analyse (`step`, `impulse`, `bode`, `margin`, `nyquist`, `pzmap`, `rlocus`, `stepinfo`, `pole`, `dcgain`, `pidtune`),
Zustandsraum (`ctrb`, `obsv`, `place`, `acker`, `lqr`, `lyap`) und die üblichen Rechenfunktionen.

Weil jede C#-Variable einen festen Typ hat, leitet der Übersetzer die Typen ab: Zahl (`double`), Zeilen-/Spaltenvektor
(`double[]`), Matrix (`Matrix`), Übertragungsfunktion (`Tf`), Zustandsmodell (`Ss`), Text (`string`). MATLAB-Indizes
beginnen bei 1, C# bei 0: `x(k)` wird zu `x[(int)(k) - 1]`, `x(end)` zu `x[x.Length - 1]`. Ein Feld, das in MATLAB durch
Zuweisung wächst (`y(k) = …` ohne `zeros` vorab), wächst auch in C# (`SetAt`).

## Unsichere und nicht übersetzte Stellen

Nichts wird stillschweigend weggelassen:

- **Unsicher** (Typ geschätzt, Angabe entfällt, Vektor-Ausrichtung): `#warning MATLAB-Import, Zeile n: …` über der
  Anweisung. Der C#-Compiler zeigt das als Warnung im Editor; das Skript läuft.
- **Nicht übersetzbar** (Zufallszahlen, Strukturen, Zellenfelder, logische Indizierung, symbolisches Rechnen,
  `eval`, `global`, komplexe Zahlen, eine Variable wechselt den Typ …): `#error MATLAB-Import, Zeile n: nicht übersetzt: …`,
  darunter der MATLAB-Text als Kommentar `// MATLAB: …`. Das Skript **kompiliert absichtlich nicht**, bis die Stelle von
  Hand übersetzt ist. Zeilen, die eine solche Variable später benutzen, bekommen ebenfalls `#error` mit Verweis auf die
  Ursprungszeile.

## Beispiele

Die Beispiele prüft `MImportTests.Doku_Beispiele` (Übersetzung wie hier gezeigt); die Blöcke `csharp test` laufen
außerdem wie alle Beispiele der Doku (`npm run test:docs`). Weitere Lehrskripte mit nachgerechneter Ausgabe stehen in
`tests/m-import/` (`*.m`, Übersetzung als `*.cs`).

### PT2-Regelkreis

```matlab
% PT2-Strecke mit P-Regler
K = 2; T1 = 1; T2 = 0.5;
G = tf(K, conv([T1 1], [T2 1]));
Kp = 1.5;
Gw = feedback(Kp*G, 1);
fprintf('Endwert: %.4f\n', dcgain(Gw));
for k = 1:3
    fprintf('Kp = %g: Endwert %.3f\n', k, dcgain(feedback(k*G, 1)));
end
```

```csharp test
// PT2-Strecke mit P-Regler
double K = 2;
double T1 = 1;
double T2 = 0.5;
Tf G = Tf(new double[] { K }, Conv(new double[] { T1, 1 }, new double[] { T2, 1 }));
double Kp = 1.5;
Tf Gw = Feedback(Kp * G, 1);
Fprintf("Endwert: %.4f\\n", DcGain(Gw));
double k = 0;
for (k = 1; k <= 3; k++)
{
    Fprintf("Kp = %g: Endwert %.3f\\n", k, DcGain(Feedback(k * G, 1)));
}
```

```text
Endwert: 0.7500
Kp = 1: Endwert 0.667
Kp = 2: Endwert 0.800
Kp = 3: Endwert 0.857
```

### Unsichere Stelle: Warnung

```matlab
x = [1 2 3];
y = x';
plot(x, y, 'LineWidth', 2);
disp(sum(y))
```

```csharp test
double[] x = new double[] { 1, 2, 3 };
#warning MATLAB-Import, Zeile 2: Transponieren eines Vektors entfällt (double[] hat keine Zeilen-/Spaltenform)
double[] y = x;
#warning MATLAB-Import, Zeile 3: plot: Angaben LineWidth entfallen
Plot(x, y);
Print(Sum(y));
```

```text
6
```

### Nicht übersetzbar: Fehler mit Original

```matlab
n = 5;
x = rand(1, n);
m = mean(x);
fprintf('%g\n', n);
```

```csharp
double n = 5;
#error MATLAB-Import, Zeile 2: nicht übersetzt: rand: Zufallszahlen (MATLAB-Folge nicht reproduzierbar); new Random(…) von Hand
// MATLAB: x = rand(1, n);
#error MATLAB-Import, Zeile 3: nicht übersetzt: x kommt aus Zeile 2, die nicht übersetzt ist
// MATLAB: m = mean(x);
Fprintf("%g\\n", n);
```

## Grenzen

Kein MATLAB-Interpreter: übersetzt wird eine Teilmenge, die für Lehrskripte reicht. Nicht übersetzt werden u. a.
Strukturen und Zellenfelder, logische Indizierung und elementweise Vergleiche von Vektoren, `cellfun`/`arrayfun`,
Klassen (`classdef`), symbolisches Rechnen (`syms`), Simulink-Aufrufe (`sim`, `set_param`: in MatPerfekt `Sim("modell", …)`),
Zufallszahlen (die MATLAB-Folge ist nicht reproduzierbar), `nargin`/`varargin`, Dateien (`load`, `save`: in MatPerfekt
`Readmatrix`/`Writematrix`) und komplexe Zahlen. `.mat`-Dateien werden nicht gelesen (CSV genügt, Entscheidung 5.12.2026).
