# Signalverarbeitung, Nachrichtentechnik, Statistik – Beispielsammlung

Stand: 2026-12-07. Gesammelt per WebFetch. Alle URLs wurden abgerufen; bei den meisten MathWorks-Seiten stammt der
Inhalt aus der Zwischenablage von WebFetch (Stand Sept.–Nov. 2026).
Eignung bezieht sich auf die Script-API in `dotnet/MatPerfekt.Compiler/Api` (vorhanden u. a.: Filter mit zi/zf, Conv (nur „full“),
Xcorr, Fft/Ifft, Cumsum/Cumprod, Hann/Hamming, Mean/Median/Std/Var, Polyfit/Polyval, Pwelch, Roots, Tf/Zpk, Impulse, Max/Min, Sum, Trapz).
**Nicht vorhanden** (laut grep): movmean, cov, corrcoef, mode, histcounts, quantile/prctile, deconv, cconv, fftshift, hilbert, rms,
detrend, downsample, residuez, tf2zp, conv2, normpdf/normcdf/norminv/tinv/binopdf, skewness, butter, freqz, filtfilt, regress,
MATLAB-kompatibles rng/randn.

Hinweis zu Zufallszahlen: Viele MathWorks-Beispiele nutzen `rng default` + `randn`/`rand`. Ohne bitgenaue Nachbildung von
MATLABs Mersenne-Twister + Ziggurat-Verfahren sind sie nicht reproduzierbar. Wo die Seite die erzeugten Zahlen **abdruckt**
(z. B. `randn(1,7)` = 0.5377 1.8339 -2.2588 0.8622 0.3188 -1.3077 -0.4336), kann man diese Zahlen als feste Eingabe nehmen.

Überschneidung mit Bestand: fft, polyfit, std/var/median/mean sind bereits gesammelt; unten nur Ergänzungen dazu
(Rosetta-FFT, NIST-Regression), die andere Fälle abdecken.

Mit „nachgerechnet“ markierte Sollwerte habe ich selbst mit NumPy nachgerechnet; sie stehen so nicht auf der Quelle.

---

## A. Filter, Faltung, Korrelation (Signalverarbeitung)

### filter: gleitender Mittelwert mit Anfangszuständen
- Quelle: https://www.mathworks.com/help/matlab/ref/filter.html (Beispiel „Specify Initial Conditions“)
- Disziplin: Signalverarbeitung / FIR-Filter
- Inhalt: b = ones(1,3)/3, a = 1, x = [2 1 6 2 4 3]. Danach wird ein Vorlauf x_past = [1 3] gefiltert, um zf zu bekommen, und mit diesem zf wird x erneut gefiltert.
- Funktionen: filter (mit zi, zf)
- Lösung: ja – filter(b,a,x) = 0.6667 1.0000 3.0000 3.0000 4.0000 3.0000; filter(b,a,[1 3]) = 0.3333 1.3333, zf = [1.3333; 1.0000]; filter(b,a,x,zf) = 2.0000 2.0000 3.0000 3.0000 4.0000 3.0000
- Lizenz: MathWorks © – nur Eingaben und Zahlenergebnisse als Fakten
- Eignung: A (Filter mit zi/out zf ist vorhanden)

### filter: abschnittsweise Filterung = Filterung am Stück
- Quelle: https://www.mathworks.com/help/matlab/ref/filter.html (Beispiel „Filter Data in Sections“)
- Disziplin: Signalverarbeitung / IIR
- Inhalt: b = [2 3], a = [1 0.2], x = randn(10000,1), in zwei Hälften geteilt; [y1,zf] = filter(b,a,x1); y2 = filter(b,a,x2,zf).
- Funktionen: filter, randn
- Lösung: ja – isequal(y,[y1;y2]) = 1. Das ist eine Eigenschaft und gilt für jede beliebige Eingabe, zufällig oder nicht.
- Lizenz: MathWorks © – nur Fakten
- Eignung: A (randn durch beliebige feste Folge ersetzen)

### Rosetta Code: Direktform II transponiert (Butterworth 3. Ordnung)
- Quelle: https://rosettacode.org/wiki/Apply_a_digital_filter_(direct_form_II_transposed) (Hauptseite war per WebFetch nicht abrufbar; Inhalt aus der Versionsansicht https://rosettacode.org/wiki/Special:MobileDiff/342288 gelesen)
- Disziplin: Signalverarbeitung / IIR
- Inhalt: a = [1.00000000, -2.77555756e-16, 3.33333333e-01, -1.85037171e-17], b = [0.16666667, 0.5, 0.5, 0.16666667] (entspricht butter(3,0.5)). Das Eingangssignal hat 20 Werte und beginnt mit -0.917843918645, 0.141984778794, 1.20536903482, 0.190286794412, -0.662370894973, … ; alle 20 Werte stehen auf der Seite.
- Funktionen: filter
- Lösung: ja – y ≈ -0.153 -0.435 -0.136 0.698 0.656 -0.435 -1.089 -0.538 0.517 1.052 0.962 0.696 0.424 0.196 -0.028 -0.212 -0.175 0.069 0.385 0.652 (nachgerechnet mit voller Eingabegenauigkeit; die gerundeten Werte der Seite weichen in der 3. Nachkommastelle teils um 1 ab).
- Lizenz: GFDL 1.2/1.3 (Rosetta Code) – Daten übernehmbar mit Quellenangabe; Code nicht ins EUPL-Repo kopieren
- Eignung: A (Filter); als Bonus B: der Vergleich mit butter(3,0.5) braucht butter

### Impulsantwort eines IIR 2. Ordnung (NYU, Selesnick)
- Quelle: https://eeweb.engineering.nyu.edu/iselesni/EE3054/lab/MatlabDemo_filter_1/html/MatlabDemo_filter_1.html
- Disziplin: Signale und Systeme
- Inhalt: b = 1, a = [1 1/2 1/4]. Die Impulsantwort wird zweimal berechnet, mit filter und mit der geschlossenen Formel, und verglichen. Die Pole bestimmt die Seite mit roots(a). Zusätzlich wird x = [5 2 3 1 9 0 …] gefiltert (21 Werte).
- Funktionen: filter, roots, abs/angle
- Lösung: teilweise – Pole -0.2500 ± 0.4330i (Seite); h-Tabelle beginnt mit 1, -0.5, …, Differenz zur Formel ≈ 0. Nachgerechnet: h = 1, -0.5, 0, 0.125, -0.0625, 0, 0.015625, -0.0078125; y(1:5) = 5, -0.5, 2, 0.125, 8.4375
- Lizenz: Uni-Lehrseite ohne Lizenz – nur Fakten, Aufgabe nachformulieren
- Eignung: A

### Pulsantwort FIR/IIR: filter vs. conv (Auburn ELEC 6410)
- Quelle: https://www.eng.auburn.edu/~sjreeves/Classes/ELEC6410/html/lab2.html
- Disziplin: Signale und Systeme
- Inhalt: a = [1 -0.5], b = [0.1 0.8 0.8]; Impulsantwort aus 100 Werten; Puls ones(1,9) einmal gefiltert, einmal mit h gefaltet. Laut Seite unterscheiden sich die Ergebnisse nur in der Länge.
- Funktionen: filter, conv
- Lösung: teilweise – Die Seite zeigt nur Plots. Nachgerechnet: h = 0.1, 0.85, 1.225, 0.6125, 0.30625, 0.153125, … (ab n=2 h(n) = 0.5·h(n-1)); prüfbar ist, dass conv(pulse,h)(1:100) gleich filter(b,a,pulse) ist (bis auf das Abschneiden von h)
- Lizenz: ohne Lizenz – nur Fakten
- Eignung: A

### conv: Polynommultiplikation und Vektorfaltung
- Quelle: https://www.mathworks.com/help/matlab/ref/conv.html
- Disziplin: Signalverarbeitung / Polynome
- Inhalt: (1) u = [1 0 1], v = [2 7]; (2) u = [1 1 1], v = [1 1 0 0 0 1 1]; (3) 'same': u = [-1 2 3 -2 0 1 2], v = [2 4 -1 1]; (4) R2026a-Verhalten bei gemischten Zeilen-/Spaltenvektoren.
- Funktionen: conv
- Lösung: ja – (1) 2 7 2 7; (2) 1 2 2 1 0 1 2 2 1; (3) conv(u,v,"same") = 15 5 -9 7 6 7 -1; (4) conv([1 0 1],[2;7;4]) = 2 7 6 7 4. Ab R2026a ist das Ergebnis ein Zeilenvektor, davor war es ein Spaltenvektor.
- Lizenz: MathWorks © – nur Fakten
- Eignung: A für (1),(2); B für (3) – braucht die Option 'same' (Conv kennt nur „full“); (4) Formfrage für den .m-Übersetzer

### Faltung mit Zeitindex (Ingle/Proakis-Beispiel, Polimi-Labor)
- Quelle: https://marconlab.deib.polimi.it/courses/MMSP/Laboratories/01_discreteSignals.pdf (Exercise 6; das Beispiel stammt aus Ingle/Proakis „DSP using MATLAB“)
- Disziplin: Signale und Systeme
- Inhalt: x(n) = [3, 11, 7, 0, -1, 4, 2] für n = -3..3; h(n) = [2, 3, 0, -5, 2, 1] für n = -1..4. Gesucht ist y = x*h mit seiner Indexachse.
- Funktionen: conv (+ Indexrechnung)
- Lösung: nein auf der Seite. Nachgerechnet: y = 6 31 47 6 -51 -5 41 18 -22 -3 8 2, n = -4..7
- Lizenz: Uni-Labor ohne Lizenz – nur Fakten, nachformulieren
- Eignung: A

### Faltung zweier Rechteckpulse mit Indexachse (KU EECS 360)
- Quelle: https://people.eecs.ku.edu/~perrins/class/F14_360/lab/labnotes4.pdf
- Disziplin: Signale und Systeme
- Inhalt: x[n] = 1 für 0 ≤ n ≤ 4, h[n] = 1 für -2 ≤ n ≤ 2. Startindex ist nx0+nh0 = -2, Endindex nx1+nh1 = 6.
- Funktionen: conv, stem
- Lösung: ja – y = 1 2 3 4 5 4 3 2 1 auf n = -2..6
- Lizenz: ohne Lizenz – nur Fakten
- Eignung: A

### deconv: Polynomdivision und LS-Entfaltung
- Quelle: https://www.mathworks.com/help/matlab/ref/deconv.html
- Disziplin: Signalverarbeitung / Polynome
- Inhalt: (1) y = [2 7 4 9], h = [1 0 1]; (2) „same“-LS-Entfaltung von y = [15 5 -9 7 6 7 -1], h = [2 4 -1 1]; (3) „valid“, y = -1, h = [2 5].
- Funktionen: deconv (Method="least-squares"), conv
- Lösung: ja – (1) x = [2 7], r = [0 0 2 2]; (2) x = [-1 2 3 -2 0 1 2], r ≈ 1e-15; (3) x = [-0.1724 -0.0690] (Lösung mit minimaler Norm), conv(x,h) = [-0.3448 -1.0000 -0.3448]
- Lizenz: MathWorks © – nur Fakten
- Eignung: B – braucht deconv (die LS-Varianten zusätzlich pinv/mldivide)

### cconv: zirkulare Faltung
- Quelle: https://www.mathworks.com/help/signal/ref/cconv.html
- Disziplin: Signalverarbeitung / DFT
- Inhalt: (1) a = [2 1 2 1], b = [1 2 3 4], N = 4; (2) x1 = conv([1 1 1],[1 1 1]), x2 = [-1 1] mit N = 2, 3, 5, 6, 13; (3) Vergleich mit conv bei voller Länge.
- Funktionen: cconv (ersatzweise ifft(fft(a,N).*fft(b,N)))
- Lösung: ja – cconv(a,b,4) = 14 16 14 16; x1 = 1 2 3 2 1; cconv(x1,x2) = -1 -1 -1 1 1 1; N=2: -1 1; N=3: 0 0 0; N=5: 0 -1 -1 1 1; N=13: -1 -1 -1 1 1 1 und 7 Nullen; norm(cconv(a,b)-conv(a,b)) ≈ 1e-15 für a=[1 2 -1 1], b=[1 1 2 1 2 2 1 1]
- Lizenz: MathWorks © – nur Fakten
- Eignung: B – braucht cconv. Mit Fft(x,n)/Ifft lässt sich der Test aber sofort als A-Variante formulieren.

### conv2: Kantenfilter (Sobel-artig) auf Rechteck
- Quelle: https://www.mathworks.com/help/matlab/ref/conv2.html
- Disziplin: Bildverarbeitung (numerisch)
- Inhalt: A = zeros(10); A(3:7,3:7) = 1; u = [1 0 -1]', v = [1 2 1]; Ch = conv2(u,v,A), Cv = conv2(v,u,A), Betrag sqrt(Ch.^2+Cv.^2). Ein zweites Beispiel nutzt rand(3)/rand(4); die Ausgabe ist abgedruckt, die Eingabe nicht.
- Funktionen: conv2 (separable Form)
- Lösung: teilweise – nur Plots; aus dem Zufallsbeispiel prüfbar: size(conv2(A,B)) = 6×6 und conv2(A,B,"same") = Cfull(3:5,3:5)
- Lizenz: MathWorks © – nur Fakten
- Eignung: B – braucht conv2

### xcorr: Verzögerung schätzen, nur nichtpositive Lags
- Quelle: https://www.mathworks.com/help/signal/ref/xcorr.html
- Disziplin: Nachrichtentechnik / Korrelation
- Inhalt: (1) x = [1 0 0 0 0], y = [0 0 0 1 0], LagSelection="nonpositive"; (2) x = 0.84.^(0:15), y = circshift(x,5); (3) dieselben x und y mit maxlag 10 und 'normalized'.
- Funktionen: xcorr, circshift, max
- Lösung: ja/teilweise – (1) c = 0 1 0 0 0, lags = -4..0, delay = -3; (2) größte Spitze bei Lag -5 (Text); bei der Autokorrelation liegt sie bei Lag 0
- Lizenz: MathWorks © – nur Fakten
- Eignung: A für (2)/(3) (Xcorr mit maxlag/scale vorhanden); B für (1) – Option LagSelection fehlt, mit Lag-Filter nachbildbar

### xcov: Kreuzkovarianz, Verzögerung
- Quelle: https://www.mathworks.com/help/signal/ref/xcov.html
- Disziplin: Statistik / Korrelation
- Inhalt: x = [11 10 10 10 10], y = [2 2 2 3 2], LagSelection="nonpositive"
- Funktionen: xcov (= xcorr der mittelwertbereinigten Folgen)
- Lösung: ja – c = -0.16 0.68 -0.28 -0.24 -0.20 bei lags = -4..0; delay = -3
- Lizenz: MathWorks © – nur Fakten
- Eignung: A über Xcorr(x-mean(x), y-mean(y)); B, falls xcov als eigene Funktion gewünscht ist

### movmean: gleitender Mittelwert (zentriert, nachlaufend, NaN)
- Quelle: https://www.mathworks.com/help/matlab/ref/movmean.html
- Disziplin: Datenanalyse / Glättung
- Inhalt: A = [4 8 6 -1 -2 -3 -1 3 4 5], Fenster 3 bzw. [2 0]; Matrixfall entlang dim 2; NaN-Behandlung; 'Endpoints','discard'.
- Funktionen: movmean
- Lösung: ja – movmean(A,3) = 6 6 4.3333 1 -2 -2 -0.3333 2 4 4.5; movmean(A,[2 0]) = 4 6 6 4.3333 1 -2 -2 -0.3333 2 4; mit discard: 6 4.3333 1 -2 -2 -0.3333 2 4; A = [4 8 6; -1 -2 -3; -1 3 4], movmean(A,3,2) = [6 6 7; -1.5 -2 -2.5; 1 2 3.5]; omitnan-Fall für [4 8 NaN -1 -2 -3 NaN 3 4 5] = 6 6 3.5 -1.5 -2 -2.5 0 3.5 4 4.5
- Lizenz: MathWorks © – nur Fakten
- Eignung: B – braucht movmean; die nachlaufende Variante ist mit Filter(ones(3)/3) nur im Inneren gleich, am Rand wird anders gemittelt

## B. Spektrum, DFT, Fenster, Abtastung

### Rosetta Code: FFT von [1 1 1 1 0 0 0 0]
- Quelle: https://rosettacode.org/wiki/FFT (gelesen über die Versionsansicht https://rosettacode.org/wiki/Special:MobileDiff/327529)
- Disziplin: Signalverarbeitung / DFT
- Inhalt: 8-Punkt-FFT eines Rechtecks
- Funktionen: fft
- Lösung: ja – 4, 1-2.41421i, 0, 1-0.41421i, 0, 1+0.41421i, 0, 1+2.41421i (MATLAB-Abschnitt der Seite leer, Werte aus anderen Sprachen; nachgerechnet)
- Lizenz: GFDL/CC BY-SA – Fakten übernehmbar
- Eignung: A (fft-Doku bereits gesammelt; das Beispiel ergänzt eine Eingabe mit gerader Länge und Symmetrie)

### ifft: Hin- und Rücktransformation, konjugiert-symmetrisches Spektrum
- Quelle: https://www.mathworks.com/help/matlab/ref/ifft.html
- Disziplin: Signalverarbeitung / DFT
- Inhalt: X = [1 2 3 4 5] → fft → ifft; Y = [1 2 3 4 4 3 2] (eine 4 mit +eps), ifft und ifft(…,'symmetric').
- Funktionen: fft, ifft
- Lösung: ja – fft([1 2 3 4 5]) = 15, -2.5±3.4410i, -2.5±0.8123i; ifft(Y) = 2.7143 -0.7213 -0.0440 -0.0919 -0.0919 -0.0440 -0.7213
- Lizenz: MathWorks © – nur Fakten
- Eignung: A ('symmetric' → B, ist aber gleich real(ifft(Y)))

### fftshift
- Quelle: https://www.mathworks.com/help/matlab/ref/fftshift.html
- Disziplin: Signalverarbeitung / Spektrumdarstellung
- Inhalt: Vektor gerader und ungerader Länge
- Funktionen: fftshift
- Lösung: ja – fftshift(1:6) = 4 5 6 1 2 3; fftshift(1:7) = 5 6 7 1 2 3 4
- Lizenz: MathWorks © – nur Fakten
- Eignung: B – braucht fftshift (trivial nachzurüsten; wichtig für den Übersetzer)

### hilbert: analytisches Signal
- Quelle: https://www.mathworks.com/help/signal/ref/hilbert.html
- Disziplin: Nachrichtentechnik / Modulation (Hüllkurve)
- Inhalt: xr = [1 2 3 4]'
- Funktionen: hilbert (über fft/ifft realisierbar)
- Lösung: ja – hilbert(xr) = 1+1i, 2-1i, 3-1i, 4+1i; fft(x) = 10, -4+4i, -2, 0
- Lizenz: MathWorks © – nur Fakten
- Eignung: B – braucht hilbert; mit Fft/Ifft sofort nachbaubar (Testfall für den Übersetzer)

### periodogram: Leistung einer Kosinusschwingung
- Quelle: https://www.mathworks.com/help/signal/ref/periodogram.html
- Disziplin: Signalverarbeitung / Spektralschätzung
- Inhalt: 100-Hz-Kosinus, Amplitude 1.8, fs = 1 kHz, 1 s lang, Hamming-Fenster, Skalierung "power".
- Funktionen: periodogram, hamming
- Lösung: ja – Spitze bei 100.0 Hz, Leistung 1.62 (= 1.8²/2). Die Beispiele mit Rauschen (pxx = 0.2647/0.2313) hängen von rng ab.
- Lizenz: MathWorks © – nur Fakten
- Eignung: B – braucht periodogram (deterministischer Teil mit Fft+Hamming nachrechenbar; Pwelch vorhanden, ggf. als Gegenprobe)

### rms
- Quelle: https://www.mathworks.com/help/matlab/ref/rms.html
- Disziplin: Signalverarbeitung / Kennwerte
- Inhalt: Kosinus mit 100 Hz bei fs = 1 kHz über 1 s; Spalten-RMS von [4 -5 1; 2 3 5; -9 1 7]; Zeilen-RMS von [6 4 23 -3; 9 -10 4 11; 2 8 -5 1]; omitnan.
- Funktionen: rms
- Lösung: ja – 0.7071; [5.8023 3.4157 5.0000]; [12.1450; 8.9163; 4.8477]; omitnan [1.7700 0.2404 NaN 2.0903] für [1.77 -0.005 NaN -2.95; NaN 0.34 NaN 0.19]
- Lizenz: MathWorks © – nur Fakten
- Eignung: B – braucht rms (oder sqrt(mean(x.^2)) → A)

### downsample
- Quelle: https://www.mathworks.com/help/signal/ref/downsample.html
- Disziplin: Abtastratenwandlung
- Inhalt: x = 1:10, Faktor 3, Phase 0 bzw. 2; Matrix [1 2 3;4 5 6;7 8 9;10 11 12]
- Funktionen: downsample
- Lösung: ja – 1 4 7 10; 3 6 9; [1 2 3; 10 11 12]
- Lizenz: MathWorks © – nur Fakten
- Eignung: B – braucht downsample (Indizierung x(1:3:end) → A für den Übersetzer)

### detrend: quadratischer Trend
- Quelle: https://www.mathworks.com/help/matlab/ref/detrend.html
- Disziplin: Datenanalyse
- Inhalt: t = (-4:4)', trend = t.^2+4t+3, sig = [0 1 -2 1 0 1 -2 1 0]', x = sig+trend; detrend(x,2) mit SamplePoints t
- Funktionen: detrend (≈ x - polyval(polyfit(t,x,2),t))
- Lösung: ja – -0.12121 0.9697 -1.9654 1.0736 0.08658 1.0736 -1.9654 0.9697 -0.12121
- Lizenz: MathWorks © – nur Fakten
- Eignung: A über Polyfit/Polyval; B, falls detrend als eigene Funktion gewünscht ist

## C. z-Transformation, Filterentwurf

### residuez: Partialbruchzerlegung in z
- Quelle: https://www.mathworks.com/help/signal/ref/residuez.html
- Disziplin: Signale und Systeme / z-Transformation
- Inhalt: b = 0.05634*conv([1 1],[1 -1.0166 1]), a = conv([1 -0.683],[1 -1.4461 0.7957]); [r,p,k] = residuez(b,a), danach Rückrechnung
- Funktionen: residuez, conv, roots
- Lösung: ja – r = -0.1153∓0.0182i, 0.3905; p = 0.7230±0.5224i, 0.6830; k = -0.1037; b = 0.0563 -0.0009 -0.0009 0.0563; a = 1 -2.1291 1.7834 -0.5435
- Lizenz: MathWorks © – nur Fakten
- Eignung: B – braucht residuez (Pole sind schon mit Roots prüfbar → Teil A)

### tf2zp: Nullstellen, Pole, Verstärkung
- Quelle: https://www.mathworks.com/help/signal/ref/tf2zp.html
- Disziplin: Systemtheorie
- Inhalt: b = [2 3], a = [1 1/sqrt(2) 1/4], vorher mit eqtflength auf gleiche Länge gebracht
- Funktionen: tf2zp (≈ Zpk(Tf(...)))
- Lösung: ja – z = 0, -1.5; p = -0.3536±0.3536i; k = 2
- Lizenz: MathWorks © – nur Fakten
- Eignung: A über Tf→Zpk bzw. Roots; das Detail „Nullstelle 0 durch eqtflength“ ist Übersetzerthema

### butter: Hochpass 9. Ordnung in Kaskadenform
- Quelle: https://www.mathworks.com/help/signal/ref/butter.html
- Disziplin: Filterentwurf
- Inhalt: Wn = 300/500, [B,A] = butter(9,Wn,"high","ctf")
- Funktionen: butter
- Lösung: ja – B-Zeilen: [0.2544 -0.2544 0], 4× [0.2544 -0.5088 0.2544]; A-Zeilen: [1 0.1584 0], [1 0.3264 0.0561], [1 0.3575 0.1570], [1 0.4189 0.3554], [1 0.5304 0.7165]. Die übrigen Beispiele der Seite (butter(6,0.6), Bandsperre [0.2 0.6]) zeigen nur Plots.
- Lizenz: MathWorks © – nur Fakten
- Eignung: B – braucht butter (ctf-Ausgabe). Die Pole kann man mit Roots über die A-Zeilen gegen den analogen Entwurf prüfen.

### freqz/filtfilt: IIR-Tiefpass aus Teilpolynomen
- Quelle: https://www.mathworks.com/help/signal/ref/freqz.html und https://www.mathworks.com/help/signal/ref/filtfilt.html
- Disziplin: Filterentwurf / Frequenzgang
- Inhalt: dasselbe Filter wie bei residuez (b0 = 0.05634, …), [h,w] = freqz(b,a,"whole",2001). filtfilt-Beispiele mit butter(3,[0.15 0.85],"stop") u. a.
- Funktionen: freqz, filtfilt, butter, conv
- Lösung: nein – nur Plots. Testbar ist eine Eigenschaft: |H(e^{j0})| = sum(b)/sum(a) (für die DC-Verstärkung nachrechnen).
- Lizenz: MathWorks © – nur Fakten
- Eignung: B – braucht freqz/filtfilt; eher als Plot-/Übersetzertest geeignet

## D. Statistik und Datenanalyse

### cov: Kovarianzmatrizen
- Quelle: https://www.mathworks.com/help/matlab/ref/cov.html
- Disziplin: Statistik
- Inhalt: A = [5 0 3 7; 1 -5 7 3; 4 9 8 10]; cov([3 6 4],[7 12 -9]); cov(A,B) für 2×3-Matrizen; Gewicht 1 für [1 3 -7; 3 9 2; -5 4 6]; omitrows
- Funktionen: cov
- Lösung: ja – cov(A) = [4.3333 8.8333 -3 5.6667; 8.8333 50.3333 6.5 24.1667; -3 6.5 7 1; 5.6667 24.1667 1 12.3333]; cov(a,b) = [2.3333 6.8333; 6.8333 120.3333]; cov([2 0 -9;3 4 1],[5 2 6;-4 4 9]) = [22.1667 -6.9333; -6.9333 19.4667]; cov(…,1) = [11.5556 5.1111 -10.2222; 5.1111 6.8889 5.2222; -10.2222 5.2222 29.5556]; omitrows-Fall: [0.2964 0.0751 -1.1435; 0.0751 0.0190 -0.2896; -1.1435 -0.2896 4.4104]
- Lizenz: MathWorks © – nur Fakten
- Eignung: B – braucht cov

### corrcoef: Korrelation mit NaN (Rows complete/pairwise)
- Quelle: https://www.mathworks.com/help/matlab/ref/corrcoef.html
- Disziplin: Statistik
- Inhalt: Die 5×3-Matrix ist abgedruckt: [0.5377 -1.3077 NaN; 1.8339 -0.4336 3.0349; -2.2588 NaN 0.7254; 0.8622 3.5784 -0.0631; 0.3188 2.7694 0.7147]
- Funktionen: corrcoef
- Lösung: ja – 'complete': [1 -0.8506 0.8222; -0.8506 1 -0.9987; 0.8222 -0.9987 1]; 'pairwise': [1 -0.3388 0.4649; -0.3388 1 -0.9987; 0.4649 -0.9987 1]; 'all' → NaN außer R(1,1)=1. Weitere Beispiele (p-Werte, Konfidenzgrenzen RL/RU) beruhen auf randn ohne abgedruckte Eingabe.
- Lizenz: MathWorks © – nur Fakten
- Eignung: B – braucht corrcoef (+ NaN-Optionen). Die Eingabe ist bei 4 Nachkommastellen gerundet, daher Toleranz ca. 1e-3.

### mode: Modalwert mit Häufigkeit
- Quelle: https://www.mathworks.com/help/matlab/ref/double.mode.html
- Disziplin: Statistik
- Inhalt: A = [3 3 1 4; 0 0 1 1; 0 1 2 4]; spaltenweise und zeilenweise, dazu [M,F,C]
- Funktionen: mode
- Lösung: ja – mode(A) = 0 0 1 4, F = 2 1 2 2; mode(A,2) = [3;0;0], F = [2;2;1], C = {3; [0;1]; [0;1;2;4]}. Bei Gleichstand gewinnt der kleinste Wert.
- Lizenz: MathWorks © – nur Fakten
- Eignung: B – braucht mode

### quantile: Methoden und Quartile
- Quelle: https://www.mathworks.com/help/matlab/ref/quantile.html
- Disziplin: Statistik
- Inhalt: A = [2 5 6 10 11 13] (gerade Anzahl), A = [2 4 6 8 10 12 14] (ungerade Anzahl), A = 0.5377 1.8339 -2.2588 0.8622 0.3188 -1.3077 -0.4336 (abgedruckt), Methodenvergleich mit 1:5 und [6 3 2 10 1]
- Funktionen: quantile (prctile = analog)
- Lösung: ja – [2 5 6 10 11 13]: Quartile 5 8 11; [2 4 … 14]: 4.5 8 11.5; quantile(A,0.3) = -0.7832; quantile(A,[0.025 .25 .5 .75 .975]) = -2.2588 -1.0892 0.3188 0.7810 1.8339; quantile(A,4) = -1.4028 -0.2079 0.4720 0.9593; quantile(1:5,0.25): midpoint 1.75 / inclusive 2 / exclusive 1.5; quantile([6 3 2 10 1],0.4): 2.5 / 2.6 / 2.4; reshape(1:30,[3 5 2]), p=[.25 .75], "all" → 8; 23
- Lizenz: MathWorks © – nur Fakten
- Eignung: B – braucht quantile/prctile (prctile-Seite war nicht abrufbar)

### histcounts: Klassenbildung
- Quelle: https://www.mathworks.com/help/matlab/ref/histcounts.html
- Disziplin: Statistik / Histogramm
- Inhalt: X = [2 3 5 7 11 13 17 19 23 29] mit 6 Klassen; X = primes(100) mit 'probability'
- Funktionen: histcounts, primes
- Lösung: ja – N = 2 2 2 2 1 1, edges = 0 4.9 9.8 14.7 19.6 24.5 29.4; primes(100): N = 0.40 0.28 0.28 0.04, edges = 0 30 60 90 120. Gut für die Regeln zur automatischen Klassenbreite.
- Lizenz: MathWorks © – nur Fakten
- Eignung: B – braucht histcounts (+ primes)

### skewness (mit abgedruckten randn-Werten)
- Quelle: https://www.mathworks.com/help/stats/skewness.html
- Disziplin: Statistik
- Inhalt: rng default; x = randn(10,1); verzerrte vs. bias-korrigierte Schiefe
- Funktionen: skewness, randn
- Lösung: ja – skewness(x) = 0.1061, skewness(x,0) = 0.1258 (die x-Werte selbst sind auf der Seite nicht abgedruckt; die ersten 7 sind aus der quantile-Seite bekannt: 0.5377 1.8339 -2.2588 0.8622 0.3188 -1.3077 -0.4336)
- Lizenz: MathWorks © – nur Fakten
- Eignung: B – braucht skewness und MATLAB-kompatibles randn

### normpdf / normcdf / norminv
- Quelle: https://www.mathworks.com/help/stats/normpdf.html, https://www.mathworks.com/help/stats/normcdf.html, https://www.mathworks.com/help/stats/norminv.html
- Disziplin: Statistik / Verteilungen
- Inhalt: x = -2:2 (Standardnormalverteilung und μ=2); Wahrscheinlichkeit auf [-1,1]; obere Flanke bei 10; Quantile
- Funktionen: normpdf, normcdf, norminv (erf/erfinv)
- Lösung: ja – normpdf(-2:2) = 0.0540 0.2420 0.3989 0.2420 0.0540; normpdf(-2:2,2,1) = 0.0001 0.0044 0.0540 0.2420 0.3989; normcdf(1)-normcdf(-1) = 0.6827; normcdf(-2:2,2,1) = 0.0000 0.0013 0.0228 0.1587 0.5000; normcdf(10,'upper') = 7.6199e-24; norminv([0.025 0.975]) = ±1.9600; norminv([0.01 0.96]) = -2.3263 1.7507; norminv(0:.25:1,2,1) = -Inf 1.3255 2 2.6745 Inf
- Lizenz: MathWorks © – nur Fakten
- Eignung: B – braucht normpdf/normcdf/norminv (Statistik-Toolbox fehlt)

### tinv und Konfidenzintervall des Mittelwerts
- Quelle: https://www.mathworks.com/help/stats/tinv.html
- Disziplin: Statistik / Konfidenzintervalle
- Inhalt: tinv(0.95,50); tinv(0.99,1:6); KI für den Mittelwert von normrnd(10,2,100,1) mit rng default
- Funktionen: tinv, mean, std, normrnd
- Lösung: ja – tinv(0.95,50) = 1.6759; tinv(0.99,1:6) = 31.8205 6.9646 4.5407 3.7469 3.3649 3.1427; KI = [9.7849, 10.7075] (stimmt mit ttest überein)
- Lizenz: MathWorks © – nur Fakten
- Eignung: B – braucht tinv; der KI-Teil braucht zusätzlich MATLAB-kompatibles randn

### binopdf: Ausschussplatinen
- Quelle: https://www.mathworks.com/help/stats/binopdf.html
- Disziplin: Statistik / Qualitätskontrolle
- Inhalt: n = 200 Platinen, p = 0.02 defekt
- Funktionen: binopdf, max
- Lösung: ja – P(0 defekt) = 0.0176; wahrscheinlichste Anzahl = 4
- Lizenz: MathWorks © – nur Fakten
- Eignung: B – braucht binopdf (mit nchoosek/gammaln leicht nachzubauen)

### NIST StRD Norris: lineare Regression (zertifiziert)
- Quelle: https://itl.nist.gov/div898/strd/lls/data/Norris.shtml, Sollwerte: https://itl.nist.gov/div898/strd/lls/data/LINKS/v-Norris.shtml
- Disziplin: Statistik / Regression
- Inhalt: 36 Wertepaare (x, y), Modell y = β0 + β1·x. Daten in Norris.dat; die Datei muss noch heruntergeladen werden, WebFetch liefert sie nur als binär.
- Funktionen: polyfit (bzw. mldivide/regress)
- Lösung: ja – β0 = -0.262323073774029 (sd 0.232818234301152), β1 = 1.00211681802045 (sd 4.29796848199937E-04), Rest-SD = 0.884796396144373, R² = 0.999993745883712
- Lizenz: NIST, US-Regierungswerk (gemeinfrei) – Daten und Werte übernehmbar
- Eignung: A (Polyfit); die Standardabweichungen der Schätzer brauchen S aus polyfit oder regress → teils B

### NIST StRD Pontius: quadratische Regression
- Quelle: https://itl.nist.gov/div898/strd/lls/data/LINKS/v-Pontius.shtml
- Disziplin: Statistik / Regression
- Inhalt: 40 Beobachtungen, y = β0 + β1x + β2x² (Kalibrierung einer Lastzelle; große x-Werte → schlechte Kondition)
- Funktionen: polyfit
- Lösung: ja – β0 = 0.673565789473684E-03, β1 = 0.732059160401003E-06, β2 = -0.316081871345029E-14; Rest-SD 0.205177424076185E-03; R² = 0.999999900178537
- Lizenz: gemeinfrei (NIST)
- Eignung: A (Daten-Download nötig)

### NIST StRD Filip: Polynom 10. Grades (Stresstest)
- Quelle: https://itl.nist.gov/div898/strd/lls/data/LINKS/v-Filip.shtml
- Disziplin: Numerik / Regression
- Inhalt: 82 Beobachtungen, Polynom 10. Grades. Gilt als härtester linearer StRD-Test; die Normalgleichungen versagen hier.
- Funktionen: polyfit (QR-basiert)
- Lösung: ja – β0 = -1467.48961422980, β1 = -2772.17959193342, β2 = -2316.37108160893, β3 = -1127.97394098372, β4 = -354.478233703349, β5 = -75.1242017393757, β6 = -10.8753180355343, β7 = -1.06221498588947, β8 = -0.0670191154593408, β9 = -0.00246781078275479, β10 = -4.02962525080404E-05; Rest-SD 0.334801051324544E-02; R² = 0.996727416185620
- Lizenz: gemeinfrei (NIST)
- Eignung: A (zeigt, ob Polyfit numerisch robust ist; MATLAB selbst warnt hier und trifft nur ca. 7 Stellen)

### NIST StRD Longley: multiple Regression
- Quelle: https://itl.nist.gov/div898/strd/lls/data/LINKS/v-Longley.shtml
- Disziplin: Statistik / multiple Regression
- Inhalt: 16 Beobachtungen, 6 Regressoren + Konstante (stark kollinear)
- Funktionen: mldivide bzw. regress
- Lösung: ja – β0 = -3482258.63459582, β1 = 15.0618722713733, β2 = -0.0358191792925910, β3 = -2.02022980381683, β4 = -1.03322686717359, β5 = -0.0511041056535807, β6 = 1829.15146461355; Rest-SD 304.854073561965; R² = 0.995479004577296
- Lizenz: gemeinfrei (NIST)
- Eignung: A (X\y; regress → B)

### NIST StRD Michelson / NumAcc1: Mittelwert, Std., Autokorrelation
- Quelle: https://itl.nist.gov/div898/strd/univ/certvalues/michelso.html, https://itl.nist.gov/div898/strd/univ/certvalues/numacc1.html
- Disziplin: Statistik / Kennwerte, numerische Genauigkeit
- Inhalt: Michelson-Lichtgeschwindigkeitsdaten (n=100); NumAcc1 = drei Werte um 1e7 (laut Datensatz 10000001, 10000003, 10000002; Datei prüfen)
- Funktionen: mean, std, (Autokorrelation Lag 1 – xcorr/eigene Formel)
- Lösung: ja – Michelson: μ = 299.852400000000, σ = 0.0790105478190518, ρ1 = 0.535199668621283; NumAcc1: μ = 10000002, σ = 1, ρ1 = -0.5 (exakt). NumAcc2–4 (n=1001, Werte bis 1e13) testen die Auslöschung bei Std.
- Lizenz: gemeinfrei (NIST)
- Eignung: A (Mean/Std vorhanden; Daten-Download nötig)

### Rosetta Code: Polynomregression
- Quelle: https://rosettacode.org/wiki/Polynomial_regression
- Disziplin: Regression
- Inhalt: x = 0:10, y = [1 6 17 34 57 86 121 162 209 262 321], Grad 2
- Funktionen: polyfit
- Lösung: ja – [3 2 1]; die MATLAB-Ausgabe auf der Seite lautet 2.999999999999998, 2.000000000000019, 0.999999999999956
- Lizenz: GFDL/CC BY-SA – Fakten übernehmbar
- Eignung: A (Überschneidung mit der polyfit-Doku, aber andere Daten)

### Wikipedia: einfache lineare Regression Größe/Masse
- Quelle: https://en.wikipedia.org/wiki/Simple_linear_regression (Abschnitt „Numerical example“)
- Disziplin: Statistik / Regression, Konfidenzintervalle
- Inhalt: 15 Wertepaare: Größe 1.47…1.83 m, Masse 52.21…74.46 kg (alle Werte stehen auf der Seite); Summen Σx = 24.76, Σy = 931.17, Σx² = 41.0532, Σxy = 1548.2453, Σy² = 58498.5439; t*(0.975,13) = 2.1604
- Funktionen: polyfit, corrcoef, tinv
- Lösung: teilweise – Summen und t-Quantil stehen auf der Seite; Steigung und Achsenabschnitt fehlen in der abgerufenen Fassung. Nachgerechnet: β = 61.2722, α = -39.0620, r = 0.99458
- Lizenz: CC BY-SA 4.0 – Daten übernehmbar mit Namensnennung
- Eignung: A (Polyfit, Sum); KI-Teil B (tinv)

### regress (hald-Datensatz)
- Quelle: https://www.mathworks.com/help/stats/regress.html
- Disziplin: Statistik / Regression
- Inhalt: hald-Daten (Zement, 13 Beobachtungen, 4 Bestandteile); X = [ones ingredients], y = heat
- Funktionen: regress
- Lösung: teilweise – stats = R² 0.9824, F 111.4792, p 0.0000, Fehlervarianz 5.9830. Beim carsmall-Beispiel gibt die Seite b = 60.7104 -0.0102 -0.1882 0.0000 an.
- Lizenz: MathWorks ©; die hald-Daten stammen aus Draper/Smith bzw. Hald (1952) und sind öffentlich verbreitet
- Eignung: B – braucht regress und die Datensätze (hald ließe sich aus der Literatur abtippen)

### ttest (Datensatz-basiert)
- Quelle: https://www.mathworks.com/help/stats/ttest.html
- Disziplin: Statistik / Hypothesentests
- Inhalt: stockreturns(:,3) gegen den Mittelwert 0; examgrades als gepaarter Test
- Funktionen: ttest, tcdf
- Lösung: ja – stockreturns: h=1, p=0.0106, ci=[-0.7357,-0.0997], t=-2.6065, df=99, sd=1.6027; examgrades gepaart: p=0.9805; einseitig gegen 65: t=12.5726, df=119, sd=8.7202
- Lizenz: MathWorks © – nur Fakten
- Eignung: C – Datensätze (stockreturns.mat, examgrades.mat) nicht frei verfügbar; zudem fehlt ttest. Ersatz: das Wikipedia-Beispiel unter https://en.wikipedia.org/wiki/Student%27s_t-test (Welch t ≈ 1.959, p = 0.09077; gleiche Varianzen p = 0.07857). Die Rohdaten A1/A2 waren im Abruf nicht enthalten und müssen von der Seite übernommen werden.

---

## Weitere Fundstellen

- https://itl.nist.gov/div898/strd/ – NIST Statistical Reference Datasets: Regression (11 lineare, 27 nichtlineare), ANOVA, Univariat. Alles mit zertifizierten Werten auf 15 Stellen und gemeinfrei. Die beste Quelle für Statistik-Sollwerte; nichtlineare Fälle (Misra1a, Thurber …) eignen sich für ein künftiges lsqcurvefit/fminsearch.
- https://www.stata.com/support/cert/nist/ – Stata-Protokolle zu allen StRD-Datensätzen. Darin stehen die Daten als Text; nützlich, falls die .dat-Dateien nicht ladbar sind.
- https://github.com/WuYingzheng/digital_signal_processing_using_matlab – Begleitcode zu Ingle/Proakis „DSP using MATLAB“ (Kap. 2–8, Funktionen wie conv_m, sigshift). Keine Lizenzdatei erkennbar, „User Contributed Routines“ → nur Fakten. Viele Lehrbuchbeispiele mit bekannten Zahlen.
- https://www.mathworks.com/matlabcentral/fileexchange/2189-digital-signal-processing-using-matlab – dieselben Routinen im File Exchange (Lizenz dort prüfen, oft BSD).
- https://www.cl.cam.ac.uk/teaching/1617/DSP/dsp-exercises.pdf – Cambridge-DSP-Übungen (Markus Kuhn) mit konkreten Eingaben (Faltung (-3,2,1), DTMF-DFT-Indizes, z-Transformationen) ohne Lösungen. Gut nachrechenbar; Lizenz unklar → nur Aufgabenidee.
- https://ocw.mit.edu/courses/res-6-007-signals-and-systems-spring-2011/ – MIT OCW Signals & Systems, Hausaufgaben mit Lösungen (CC BY-NC-SA → nur Fakten).
- https://ocw.mit.edu/courses/2-161-signal-processing-continuous-and-discrete-fall-2008/resources/ – MIT 2.161: Problemsätze mit MATLAB-Lösungen (ps1soln usw.), CC BY-NC-SA.
- https://www.tugraz.at/fileadmin/user_upload/Institute/IRT/Aufgabensammlung/Signaltransformationen/Ergebnisse_ueberpruefen_mit_Matlab.pdf – TU Graz: Laplace/z-Ergebnisse mit MATLAB prüfen (tf, impulse, lsim; z-Transformation von sin(iωTd)). Passt sehr gut zum vorhandenen Funktionsumfang, ohne Lizenz.
- https://www.tu-ilmenau.de/fileadmin/Bereiche/EI/nt/pdfs/Signale_Systeme_Uebungen.pdf – TU Ilmenau, Aufgabensammlung „Signale und Systeme“ mit Lösungen (Kreß/Kaufhold). Vollständig auszuwerten; im Abruf war nur das Vorwort lesbar.
- https://www.mb.uni-siegen.de/mrt/lehre/sv/sv_uebung.pdf – Uni Siegen, Übung Signalverarbeitung (deutsch), noch nicht ausgewertet.
- https://www.tu-braunschweig.de/fileadmin/Redaktionsgruppen/Institute_Fakultaet_5/IFN/praktikum/nt/Skripte/DigitaleFilter.pdf – TU Braunschweig, Praktikumsskript Digitale Filter (deutsch), noch nicht ausgewertet.
- https://hti.ovgu.de/iesk_media/Bilder/ks/digitale_signalverarbeitung/ueb04_deu.pdf – OVGU Magdeburg, DSV-Übung 4 (PN-Schema, Laurentreihe), ohne Lösungen.
- https://rosettacode.org/wiki/Category:MATLAB – Rosetta-Aufgaben: Statistics/Basic, Averages/Simple moving average, Multiple regression, Standard deviation, Statistics/Normal distribution, Cumulative standard deviation. Die Seiten waren per WebFetch meist nicht abrufbar („client_error“), über die Versionsansicht Special:MobileDiff/<id> teils schon.
- https://www.mathworks.com/help/signal/ref/goertzel.html, …/ammod.html, …/resample.html, …/upsample.html – noch nicht abgerufen: DTMF-Erkennung, AM-Modulation, Abtastratenwandlung.
