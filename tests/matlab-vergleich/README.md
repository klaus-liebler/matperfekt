# MatPerfekt gegen MATLAB

`matlab_vergleich.m` rechnet 485 Aufgaben quer durch die Skript-API in MATLAB und schreibt die Ergebnisse nach
`matlab_ergebnisse.json`. `dotnet/MatPerfekt.Tests/MatlabVergleichTests.cs` rechnet dieselben Aufgaben (gleiche Kennungen)
in MatPerfekt und vergleicht mit Toleranzen.

## Ablauf

1. In MATLAB (mit Control System Toolbox) in diesen Ordner wechseln und `matlab_vergleich` ausführen.
   Es entsteht `matlab_ergebnisse.json` (MATLAB-Version und Toolbox stehen mit drin).
2. `dotnet test dotnet/MatPerfekt.Tests --filter MatlabVergleich`
   - `GleichWieMatlab(id)`: ein Testfall je Aufgabe, schlägt bei einer Abweichung fehl. Ohne `matlab_ergebnisse.json`
     bestehen die Fälle ohne Prüfung.
   - `Bericht`: schreibt zu jeder `*_ergebnisse.json` hier einen Bericht `bericht_*.md` (Tabelle mit Abweichung,
     Toleranz und den Werten beider Seiten). Schlägt nie fehl.
3. `matlab_ergebnisse.json` und `bericht_matlab.md` einchecken. Dann prüft jeder Testlauf (auch in GitHub Actions) gegen MATLAB.

## Vergleichsarten

| Art | Wofür |
|---|---|
| Werte | elementweise, \|ist − soll\| ≤ Tol · max(Boden, \|soll\|), Boden meist 1; Vektoren dürfen Zeile oder Spalte sein |
| Menge | Reihenfolge egal: Eigenwerte, Wurzeln, Pole, Nullstellen |
| Spalten / Zeilen | bis aufs Vorzeichen je Spalte bzw. Zeile: Eigen- und Singulärvektoren, Q und R |
| Unterraum | gleicher Spaltenraum (Projektoren Q·Qᴴ): null, orth |
| Phase | Grad, bis auf Vielfache von 360° |

Übertragungsfunktionen werden als normierte Polynome verglichen (führende Nullen weg, Nenner mit führendem Koeffizienten 1),
Zustandsraummodelle über ihre Übertragungsfunktion. Aufgaben mit „Info“ (pidtune, ode45 mit Standardtoleranz) werden nur
berichtet: MATLAB legt das Verfahren von pidtune nicht offen, und ode45 gibt bei Standardtoleranz zusätzliche Zwischenpunkte aus.

## Neue Aufgabe

Im m-File `R = t(R, 'kennung', @() ausdruck);`, in `MatlabVergleichTests.Alle` `new("kennung", () => ausdruck, Art, Tol)`.
Mehrere Ausgaben: `nth(k, n, @f, …)` liefert die k-te von n Ausgaben. Der Test `KennungenImMFile` passt auf, dass beide
Listen zusammenpassen.

## Vorabvergleich mit GNU Octave

`octave_ergebnisse.json` kommt aus Octave 8.4 mit dem Paket control 4.0 (`octave --eval matlab_vergleich('octave_ergebnisse.json')`),
Bericht in `bericht_octave.md`. Octave kennt einige Funktionen nicht (pidtune, stepinfo, pade, InputDelay, `'omitnan'`)
und rechnet einige anders als MATLAB; die verbleibenden Abweichungen sind Octave-Eigenheiten:

- `interp.pchip`: MATLAB extrapoliert bei pchip ohne Angabe (Doku-Beispiel 19.3684 bei x = 0), Octave liefert NaN.
- `la.mldivide.wide`: MATLAB liefert bei unterbestimmten Systemen die Basislösung [0 0 0.0623 0.0010]' (Doku mldivide), Octave die mit kleinster Norm.
- `margin.g1`: ohne Durchtritt durch 0 dB gibt MATLAB Pm = Inf, Octave 180.
- `lsim.rechteck`: Octaves lsim weicht nach dem ersten Sprung vom reinen Halteglied ab; hier entscheidet der MATLAB-Lauf.

## Ergebnis des MATLAB-Laufs (R2025b, Control System Toolbox 25.2, 6.12.2026)

226 Aufgaben, alle in MATLAB gerechnet: 219 gleich, 7 nur Info, keine Abweichung. Befunde:

- **margin, stepinfo**: MatPerfekt ist genauer als MATLAB. MATLAB wertet auf einem Raster aus (margin etwa 1e-4 genau,
  stepinfo PeakTime 1.0592 statt π/3 = 1.0472 bei 4/(s²+2s+10)). Die Toleranzen decken MATLABs Fehler ab, die genauen Werte stehen im Test.
- **minreal**: MATLAB kürzt bei (s+1)(s+2)/((s+1)²(s+2)) nur (s+2), weil die doppelte Polstelle numerisch zerfällt; MatPerfekt kürzt bis 1/(s+1). Gewollt.
- **margin ohne Phasendurchgang** (offen): MATLAB gibt Wcg = Inf, wenn die Phase −180° erst für ω → ∞ erreicht, MatPerfekt NaN.
- **ode45-Ausgabe** (offen): MATLAB gibt mit Refine = 4 je Schritt vier Punkte aus (van der Pol: 237 statt 60), die Schritte selbst stimmen überein.
- **pidtune** (Info): Kp weicht 5 bis 8 % ab, Ki unter 1 %; MATLAB legt sein Verfahren nicht offen.

## Zweiter Lauf (6.12.2026, 280 Aufgaben)

Neu: ode23, ode23s, ode15s (Robertson, van der Pol μ = 10), place (auch mehrere Eingänge), lqe, dlqe, gram, allmargin, bandwidth.
Ergebnis: 274 gleich, 6 nur Info, keine Abweichung. ode23 trifft sogar MATLABs Schrittfolge genau, place mit zwei Eingängen dasselbe K.

- **allmargin mit Totzeit**: Es gibt unendlich viele Phasendurchgänge; MATLAB meldet die 9 bis etwa 104 rad/s, MatPerfekt 80. Verglichen werden die ersten 9.
- **ode15s** (Info): Robertson mit Standardtoleranz braucht in MatPerfekt 269 Ausgabepunkte, in MATLAB 51; die Lösung stimmt. MATLABs ode15s wählt größere Schritte.
- **ode23s** (Info): 23 statt 22 Punkte.
- nichols und sigma sind nur Darstellungen des Frequenzgangs (bode/freqresp sind geprüft) und haben keine eigene Aufgabe.

## Dritter Lauf (8.12.2026, 377 Aufgaben)

Neu (seit dem zweiten Lauf auch Systemidentifikation, Schätzung und quadprog): Zustandsraum-Werkzeuge (ss2ss, canon modal und
companion, minreal für ss, balreal, hsvd, balred matchdc und truncate, initial) und c2d mit foh, matched, prewarp sowie d2d.
Ergebnis: 369 gleich, 8 nur Info, keine Abweichung.

- **c2d matched mit Integrator**: MATLAB gleicht die Verstärkung bei s = 0 ab und rechnet Pole bei s = 0 als (z − 1)/T heraus;
  MatPerfekt hat das übernommen (vorher Abgleich bei einer kleinen Frequenz, 2e-8 daneben).
- **balred**: Vorgabe ist wie in MATLAB `matchdc` (statische Verstärkung bleibt), `"truncate"` schneidet ab.
- canon und balreal sind nur bis auf Basis und Vorzeichen eindeutig; verglichen werden die sortierten Einträge von A, die
  Übertragungsfunktion, die Hankel-Singulärwerte und die Diagonalen der Gramschen.

## Vierter Lauf (8.12.2026, 420 Aufgaben)

Neu: Mehrgrößensysteme (append, series/parallel/feedback für ss, connect mit sumblk, ss aus einer Matrix von Systemen) und
Numerik (fzero, fminbnd, fminsearch, integral, cumtrapz, diff, gradient, spline, interp1 mit "spline").
Ergebnis: 412 gleich, 8 nur Info, keine Abweichung.

- **fzero, fminbnd, fminsearch** rechnen dieselben Schritte wie MATLAB (Intervallsuche mit √2-Schritten, Brent-Dekker,
  Brents Minimumsuche, Nelder-Mead nach Lagarias mit 5 % Startsimplex) und treffen MATLABs Ergebnis bis aufs letzte Bit,
  obwohl sie nur auf 1e-4 genau abbrechen.
- **integral**: Gauß-Kronrod 7-15 wie MATLAB, aber eigene Unterteilung; Abweichung höchstens 7e-11 (auch über ±∞ und mit
  der Singularität 1/√x am Rand).

## Fünfter Lauf (8.12.2026, 448 Aufgaben)

Neu: Statistik (histcounts mit automatischer Einteilung, ganzen Zahlen, fast konstanten Daten, nbins, Kanten, BinWidth und
Normierungen; cov, corrcoef, prctile, quantile, mode). Ergebnis: 440 gleich, 8 nur Info, keine Abweichung.

- **histcounts** wählt die Kanten wie MATLABs binpicker (Breite 1, 2, 3, 5 · 10^k, bei nbins auf die nächste Stelle
  aufgerundet); Kanten und Zählungen stimmen genau, auch an den Klassengrenzen.
- **prctile/quantile** nach MATLABs Regel (Stützstellen bei (i − 0,5)/n, außen Minimum und Maximum).
