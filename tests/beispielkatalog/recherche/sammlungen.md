# Sammlungen und Grundkurs-Beispiele als Testkorpus (.m → C#)

Stand der Recherche: 07.12.2026. Alle URLs wurden bei der Recherche aufgerufen, soweit nicht anders vermerkt.
Die Sollwerte in Teil B stammen von den Quellseiten. Zusätzlich wurden sie in Python/NumPy nachgerechnet
(kein Octave/MATLAB in der Umgebung). Wo ein Wert nur nachgerechnet und nicht auf der Seite abgelesen ist, steht „(nachgerechnet)“.

Lizenz-Kurzregel für das EUPL-1.2-Repo:
- **MIT, BSD oder Apache-2.0:** Code übernehmbar, mit Lizenzhinweis.
- **CC BY 4.0:** übernehmbar mit Namensnennung.
- **GFDL, GPL/LGPL, CC BY-NC(-SA) und MathWorks-Inhalte:** Code nicht kopieren. Aufgabe nachformulieren, nur Eingaben und Zahlen übernehmen.

---

## Teil A – Sammlungen (Bewertung)

### MATLAB Cody (MathWorks)
- Quelle: https://www.mathworks.com/matlabcentral/cody/problems/1-times-2-start-here ; Nutzungsbedingungen: https://mathworks.com/matlabcentral/termsofuse.html
- Disziplin: Programmier-Grundlagen, Mathematik; dazu Themengruppen (z. B. „Conditionals“, „String Logic“, „Sum of series“, „Project Euler I“ = Gruppe 48 mit PE 1–10)
- Inhalt: Sehr viele Kurzaufgaben (genaue Zahl nicht ermittelt; Übersicht zeigt zahlreiche Gruppen à 10–50 Aufgaben) mit Funktionssignatur und Testsuite aus `assert`-Aufrufen. Öffentlich sichtbar sind ohne Anmeldung nur Aufgabentext und 1–2 Beispiele (z. B. Problem 1: x=2 → y=4, x=17 → y=34). Die Testsuite wurde beim Abruf ohne Login nicht angezeigt.
- Funktionen: alles Mögliche, Schwerpunkt Vektoren, Indizierung, Strings, Logik
- Lösung: teilweise – Beispiel-Ein-/Ausgaben im Aufgabentext; Testsuiten mit Login einsehbar
- Lizenz: **nicht frei.** Die MATLAB Central Terms of Use, Abschnitt 4.3, erlauben Cody-Inhalte nur „as necessary to use Cody“ sowie die Nutzung in MATLAB Grader. CC BY-SA 3.0 gilt nur für Answers und Discussions, nicht für Cody. Weder Code noch Testsuiten kopieren. Höchstens die Aufgabenidee selbst nachformulieren und die Werte selbst nachrechnen.
- Eignung: C als Korpusquelle (rechtlich). Als Ideenpool für Grundkurs-Themen brauchbar.

### Rosetta Code – Kategorien MATLAB und Octave
- Quelle: https://rosettacode.org/wiki/MATLAB (Kategorie: 410 Seiten), https://rosettacode.org/wiki/Category:Octave (326 Seiten), Lizenz: https://rosettacode.org/wiki/Rosetta_Code:Copyrights
- Disziplin: Algorithmen, Strings, Zahlentheorie, Numerik
- Inhalt: Rund 410 Aufgaben mit MATLAB-Lösung und rund 326 mit Octave-Lösung. Die Aufgabenstellung nennt oft feste Sollwerte, z. B. Hailstone(27) hat 112 Glieder, Horner-Wert 128, Kronecker-Produkt-Matrizen. Ausgaben stehen oft auch in anderen Sprach-Abschnitten.
- Funktionen: gemischt (Schleifen, Rekursion, Strings, `kron`, `polyval`, `findstr`, …)
- Lösung: ja (in der Aufgabe bzw. in den Lösungsausgaben)
- Lizenz: **GFDL 1.2** laut Copyrights-Seite. Die Vorgabe im Brief nennt 1.3 bzw. CC BY-SA, die Seite selbst sagt 1.2. Die GFDL ist mit Softwarelizenzen inkompatibel, also Code nicht übernehmen. Aufgabenstellung plus Zahlenwerte sind als Fakten verwendbar, der Code wird selbst geschrieben.
- Eignung: A für viele Aufgaben (Schleifen, Indizierung, Polynome). Bei einigen B (`kron`, `findstr`/`strfind`, `regexp`).

### Octave – eingebaute Selbsttests (`%!assert`) und Handbuch-Beispiele
- Quelle: https://wiki.octave.org/Tests , https://docs.octave.org/latest/Test-Functions.html , https://docs.octave.org/latest/Index-Expressions.html
- Disziplin: Sprachsemantik und Kernfunktionen
- Inhalt: Jede `.m`- bzw. C++-Datei enthält am Ende `%!assert`-, `%!test`- und `%!error`-Blöcke. Das Wiki nennt für einen Gesamtlauf „PASS 11556, FAIL 3, XFAIL 6, SKIPPED 38“, für `mean` allein 17 Tests. Das Handbuch enthält viele kleine Beispiele mit angezeigter Ausgabe, z. B. das Kapitel zur Indizierung.
- Funktionen: praktisch alle Kernfunktionen (`mean`, `std`, `cumsum`, `interp1`, `polyfit`, `strsplit`, `cellfun`, …). Sehr wertvoll für Randfälle: leere Matrizen, NaN, Dimensionsargumente.
- Lösung: ja (Sollwerte stehen direkt im `assert`)
- Lizenz: Octave-Quellen GPLv3. Code nicht ins EUPL-Repo kopieren, nur Eingabe→Sollwert-Paare als Fakten nachbauen. Achtung: Octave weicht in Details von MATLAB ab (z. B. `"..."`-Strings, `!=`, `++`). Vor Übernahme prüfen, ob ein Wert MATLAB-konform ist.
- Eignung: A (für vorhandene Funktionen), sonst B. Beste Quelle für **Randfall**-Tests.

### Sable/McLab „matlab-tests“
- Quelle: https://github.com/Sable/matlab-tests (Lizenz: Apache-2.0, LICENSE-Datei geprüft)
- Disziplin: Compilerbau (MATLAB→JavaScript, Matjuice)
- Inhalt: Selbstprüfende MATLAB-Testfunktionen. Beispiel `tests/zeros_test.m`: `assert(isequal(size(zeros(2,4,3)),[2,4,3]))`, `size(zeros(-1))` ist `[0,0]`. Ein Teil wurde laut README per Skript **gegen echtes MATLAB** generiert (Binär- und Unäroperatoren über viele Typen). Genau dieselbe Problemklasse wie beim .m→C#-Übersetzer.
- Funktionen: `zeros`/`ones`, arithmetische und logische Operatoren, Indizierung, Typen
- Lösung: ja (asserts mit Sollwerten, aus MATLAB erzeugt)
- Lizenz: Apache-2.0. Code übernehmbar, Lizenz- und NOTICE-Hinweis beibehalten. Am besten als eigener Ordner mit eigener LICENSE. Die Dateiliste konnte nicht abgerufen werden (GitHub-API und Baumansicht gesperrt), der Umfang ist daher unbekannt.
- Eignung: **A – Top-Kandidat** für den Übersetzer-Korpus (Operator-Semantik, Größenregeln).

### TheAlgorithms/MATLAB-Octave
- Quelle: https://github.com/TheAlgorithms/MATLAB-Octave (LICENSE: MIT, geprüft)
- Disziplin: Algorithmen und Datenstrukturen, Project-Euler-Lösungen
- Inhalt: Sortier- und Suchverfahren, Zahlentheorie, einfache Numerik, dazu Lösungen zu Project-Euler-Aufgaben. Code ist MATLAB- und Octave-portabel.
- Funktionen: Schleifen, Indizierung, `mod`, `floor`, Rekursion
- Lösung: teilweise. Keine formale Testsuite, die Project-Euler-Ergebnisse sind aber bekannt (siehe Teil B).
- Lizenz: MIT. Code übernehmbar mit Copyright-Hinweis.
- Eignung: A (Kontrollfluss-lastig, ideal für den Übersetzer)

### Software Carpentry „Programming with MATLAB“ (matlab-novice-inflammation)
- Quelle: https://swcarpentry.github.io/matlab-novice-inflammation/aio.html ; Lizenz: https://github.com/swcarpentry/matlab-novice-inflammation (LICENSE.md)
- Disziplin: Grundkurs (Variablen, Arrays, Plotten, Skripte, Schleifen, Verzweigungen, Funktionen, defensives Programmieren)
- Inhalt: Typischer Einführungskurs mit CSV-Datensatz („inflammation“). Jede Episode zeigt Code mit Ausgabe.
- Funktionen: `readmatrix`, `mean`/`max`/`min`/`std`, Indizierung, `for`, `if`, `plot`, `num2str`, `disp`, `magic`
- Lösung: ja (Ausgaben im Text, z. B. `mean(patient_data(:))` → 6.1487, `std(...)` → 4.6148, `max` 20, `min` 0)
- Lizenz: **Lehrtext CC BY 4.0, Beispielcode MIT.** Übernehmbar mit Namensnennung („Copyright (c) The Carpentries“).
- Eignung: A (braucht `readmatrix`/`csvread` für den Datensatz bzw. eingebettete Daten)

### MIT OpenCourseWare 6.057 „Introduction to MATLAB“ (IAP 2019)
- Quelle: https://ocw.mit.edu/courses/6-057-introduction-to-matlab-january-iap-2019/ , HW1: https://ocw.mit.edu/courses/6-057-introduction-to-matlab-january-iap-2019/423579f5ea43458ac6be3be78432870e_MIT6_057IAP19_hw1.pdf
- Disziplin: Grundkurs (4 Hausaufgaben: Skalare, Vektoren, Matrizen, Indizierung, Plots, Funktionen, Zellen und Structs, Ballwurf, Reihen)
- Inhalt: Klassische Übungsblätter, HW2–HW4 als Zip mit Material. Musterlösungen wurden auf der Ressourcenseite nicht gefunden.
- Funktionen: `linspace`, Doppelpunkt-Operator, `rand`/`randi`, `plot`, `sum`, `cumsum`, `cell`, Structs
- Lösung: teilweise. Nur Zielwerte aus Achsen/Grenzwerten ablesbar (geometrische Reihe → 100), Rest selbst nachrechnen.
- Lizenz: MIT OCW; das PDF verweist nur auf ocw.mit.edu/terms. OCW-Kurse stehen regulär unter CC BY-NC-SA 4.0 (für 18.S997 auf der Kursseite bestätigt). NC ist nicht EUPL-kompatibel, daher nur Fakten und nachformulierte Aufgaben.
- Eignung: A

### MIT OCW 18.S997 „Introduction to MATLAB Programming“ (Fall 2011)
- Quelle: https://ocw.mit.edu/courses/18-s997-introduction-to-matlab-programming-fall-2011/pages/syllabus/
- Disziplin: Grundkurs, projektbasiert (Grundlagen, Nullstellen, Plotten, Vektorisierung, Fraktale, Debugging, Game of Life)
- Inhalt: Übungen, Hausaufgaben, Projekte
- Funktionen: Schleifen, Logik, Plots, Vektorisierung
- Lösung: nein bzw. unklar
- Lizenz: CC BY-NC-SA 4.0. Nur Fakten.
- Eignung: A/B (Nullstellensuche braucht ggf. `fzero`)

### „Programming for Computations – MATLAB/Octave“ (Linge & Langtangen, Springer 2016)
- Quelle: https://library.oapen.org/handle/20.500.12657/27998 (PDF: https://library.oapen.org/bitstream/20.500.12657/27998/1/1001999.pdf)
- Disziplin: Numerik-Einführung (Formeln, Schleifen, Integration Trapez/Mittelpunkt, ODE Euler/RK, Nullstellen Newton/Bisektion)
- Inhalt: Lehrbuch mit vollständigen Programmen und gedruckten Ausgaben, z. B. Ballhöhe v0=5, g=9.81, t=0.6 → 1.2342.
- Funktionen: Grundsprache, `fprintf`, Schleifen, Funktionshandles; teils `ode45`
- Lösung: ja (Ausgaben im Text)
- Lizenz: Open Access, **CC BY-NC 4.0** (Copyright-Seite). Nur Fakten, Code selbst schreiben.
- Eignung: A (sehr gut für `fprintf`-Formatierung und Schleifen)

### Allen Downey – „Physical Modeling in MATLAB“
- Quelle: https://greenteapress.com/matlab/html/index.html
- Disziplin: Grundkurs plus Modellierung (Variablen, Skripte, Schleifen, Vektoren, Funktionen, Nullstellen, ODE, Optimierung)
- Inhalt: Frei lesbares Lehrbuch mit Übungen (Fibonacci, Auto-Update, Freier Fall, Lotka-Volterra, Golden-Section-Suche)
- Funktionen: Schleifen, Vektoren, `ode45`, `fzero`, `fminsearch`
- Lösung: nein (keine Sollwerte im Inhaltsverzeichnis, Übungen ohne Lösung)
- Lizenz: CC BY-NC 3.0. Nur Fakten.
- Eignung: A (Kapitel 1–5, 7–10), B (Kap. 6, 11: `fzero`, `fminsearch`)

### LibreTexts – „Matlab and Octave Programming for STEM Applications“ (Carey Smith)
- Quelle: https://eng.libretexts.org/Courses/Oxnard_College/Matlab_and_Octave_Programming_for_STEM_Applications_(Smith)/zz%3A_Back_Matter/01%3A_Detailed_Licensing
- Disziplin: Grundkurs (Community College) mit Übungen pro Kapitel, Problem Sets (Gleichungssysteme, Interpolation)
- Inhalt: Umfangreiches OER-Buch, Übungen und Problem Sets
- Funktionen: Grundsprache, `\`, `interp1`, Plots
- Lösung: unklar (Lizenzseite nennt nur Übungen)
- Lizenz: gemischt pro Seite, überwiegend CC BY-NC 4.0 bzw. BY-NC-SA, einzelne Seiten CC BY 4.0. Nur Fakten, außer bei Seiten mit CC BY.
- Eignung: A

### Wikibooks „MATLAB Programming“
- Quelle: https://en.wikibooks.org/wiki/MATLAB_Programming
- Disziplin: Grundkurs (Operatoren, Vektoren/Matrizen, Struct- und Cell-Arrays, Plotten, Kontrollfluss, Fehlerbehandlung, Octave-Unterschiede)
- Inhalt: Gliederung mit vielen unvollständigen Kapiteln. Unterseiten (z. B. Cell Arrays) waren unter der geratenen URL nicht abrufbar.
- Funktionen: Grundsprache, `cell`, `struct`, `plot`, `bode`/`nyquist`
- Lösung: kaum (Beispiele ohne systematische Ausgaben)
- Lizenz: Wikibooks-Standard CC BY-SA (der Footer wurde im Abruf nicht angezeigt, also vor Übernahme prüfen). CC BY-SA ist nicht EUPL-kompatibel für Code, daher nur Fakten.
- Eignung: B/C (geringer Mehrwert, lückenhaft)

### Exercism – MATLAB-Track
- Quelle: https://exercism.org/tracks/matlab (Abruf scheiterte mit Client-Fehler); die Repos `exercism/matlab` und `exercism/octave` liefern 404
- Disziplin: –
- Inhalt: Kein aktiver MATLAB- oder Octave-Track auffindbar. Die Annahme „MIT-lizenzierte Testsuites“ trifft hier nicht zu. Alternative: die sprachneutralen `canonical-data.json` aus `exercism/problem-specifications` (MIT) als Aufgaben plus Sollwerte nutzen. Diese wurden nicht im Einzelnen geprüft.
- Funktionen: –
- Lösung: –
- Lizenz: –
- Eignung: C (nicht vorhanden). Die Problem-Specifications sind ein möglicher Ersatz.

### Project Euler (Aufgaben 1–10) und Cody-Gruppe „Project Euler I“
- Quelle: https://projecteuler.net/copyright , https://www.mathworks.com/matlabcentral/cody/groups/48
- Disziplin: Zahlentheorie, Schleifen
- Inhalt: Klassische Schleifen- und Vektorisierungsaufgaben mit eindeutigem Ganzzahlergebnis
- Funktionen: `mod`, `sum`, `isprime`/`primes`, `factor`, `num2str`/`fliplr`, `lcm`
- Lösung: ja (Ergebnisse siehe Teil B, nachgerechnet)
- Lizenz: Aufgabentexte CC BY-NC-SA 4.0. Ergebnisse sind Fakten, Aufgaben selbst formulieren. Zum Veröffentlichen von Lösungen sagt die Copyright-Seite nichts; die Ergebnisse von 1–10 sind ohnehin weit verbreitet.
- Eignung: A (B, falls `isprime`/`primes`/`factor` fehlen)

### John Burkardt – MATLAB-Quellbibliothek (m_src)
- Quelle: https://people.math.sc.edu/burkardt/m_src/m_src.html , Beispiel: https://people.math.sc.edu/burkardt/m_src/r8lib_test/r8lib_test.html
- Disziplin: Numerik (Quadratur, Interpolation, lineare Algebra, ODE/PDE, Zufallszahlen)
- Inhalt: Mehrere hundert Pakete (Liste läuft bis über Eintrag 577). Fast jedes Paket hat ein `*_test`-Verzeichnis mit Testskript **und Ausgabedatei** (`*_test.txt`), z. B. r8lib_test mit ~300 Einzeltests.
- Funktionen: breit; überwiegend Schleifen und Grundoperationen, also gut übersetzbar
- Lösung: ja (Ausgabedateien von echten MATLAB-Läufen)
- Lizenz: **GNU LGPL v3** (laut Paketseiten). Nicht in das EUPL-Repo kopieren (LGPL ist zwar in der EUPL-Kompatibilitätsliste, aber nur für Weiterlizenzierung abgeleiteter Werke; besser rechtlich prüfen lassen). Ein-/Ausgabepaare als Fakten nutzbar.
- Eignung: A (größter Korpus mit echten Sollausgaben)

### Cleve Moler – „Experiments with MATLAB“ (EXM)
- Quelle: https://au.mathworks.com/moler/exm/chapters.html , Code: https://www.mathworks.com/matlabcentral/fileexchange/37977-experiments-with-matlab
- Disziplin: Einführung (Iteration, Fibonacci, Matrizen, lineare Gleichungen, PageRank, Magische Quadrate, Game of Life, ODE)
- Inhalt: 20 Kapitel mit Übungen, frei als PDF
- Funktionen: Grundsprache, `magic`, `eig`, `ode45`, Grafik
- Lösung: teilweise (Zahlen im Text)
- Lizenz: Buch © MathWorks, also nur Fakten. Die Lizenz der File-Exchange-Toolbox ist auf der Seite nicht genannt (meist BSD, vor Übernahme `license.txt` prüfen).
- Eignung: A/B

### Deutsche Hochschul-Einführungen (Münster, Tübingen, TUM)
- Quelle: https://www.uni-muenster.de/AMM/num/Vorlesungen/MATLAB-Kurs_SS12/Skript/matlab-einfuehrung.pdf (Rave/Smetana), https://www.math.uni-tuebingen.de/user/stke/archiv/lehre/ws-2011-12/m1bgg/exercises/matlab_einfuehrung.pdf (Keppeler), https://www.math.cit.tum.de/fileadmin/w00ccg/algebra/people/karpfinger/Aufgabensammlung1.pdf (Karpfinger u. a., „Aufgaben und Lösungen“, nur Kapitel 1)
- Disziplin: Grundkurs (Münster: einwöchiger Kompaktkurs mit Matrizen, Funktionen, Schleifen, Grafik, Optimierung)
- Inhalt: Skripte mit Kommandofenster-Ausgaben. TUM liefert 8 Aufgaben mit ausführlichen Lösungen.
- Funktionen: Grundsprache, `roots`, `poly`, `magic`, `sind`, `floor`/`fix`
- Lösung: ja bzw. teilweise (siehe Teil B)
- Lizenz: keine Lizenz angegeben. Nur Fakten, Aufgaben nachformulieren.
- Eignung: A

---

## Teil B – Konkrete Einzelbeispiele mit Sollwerten

### Hailstone/Collatz-Folge
- Quelle: https://rosettacode.org/wiki/Hailstone_sequence
- Disziplin: Programmier-Grundlagen (while, if, mod)
- Inhalt: Folge für 27 erzeugen. Dann die Startzahl < 100000 mit der längsten Folge finden.
- Funktionen: `while`, `mod`, Vektor-Anhängen `h(end+1)=…`, `numel`
- Lösung: ja – Länge(27) = 112, Beginn 27, 82, 41, 124, Ende 8, 4, 2, 1; längste Folge unter 100000: Start 77031, Länge 351 (nachgerechnet)
- Lizenz: Rosetta (GFDL 1.2), Aufgabe und Zahlen als Fakten
- Eignung: A

### Horner-Schema
- Quelle: https://rosettacode.org/wiki/Horner%27s_rule_for_polynomial_evaluation
- Disziplin: Numerik-Grundlagen
- Inhalt: 6x³ − 4x² + 7x − 19 an x = 3, Koeffizienten aufsteigend `[-19 7 -4 6]`. Schleife rückwärts. Gegenprobe mit `polyval(fliplr(c),3)`.
- Funktionen: `for` mit Schritt −1, `polyval`, `fliplr`
- Lösung: ja – 128 (MATLAB-Abschnitt der Seite)
- Lizenz: GFDL 1.2, nur Fakten
- Eignung: A

### Kronecker-Produkt
- Quelle: https://rosettacode.org/wiki/Kronecker_product
- Disziplin: Lineare Algebra
- Inhalt: kron([1 2;3 4],[0 5;6 7]) sowie ein 3×3- mit einem 3×4-Muster
- Funktionen: `kron` (oder Doppelschleife mit Blockzuweisung)
- Lösung: ja – `[0 5 0 10; 6 7 12 14; 0 15 0 20; 18 21 24 28]`; zweites Ergebnis 9×12 („Kreuz“ aus Rahmenmustern, vollständig auf der Seite)
- Lizenz: GFDL 1.2, nur Fakten
- Eignung: B – braucht `kron` (oder als Schleifen-Variante A)

### Teilstring-Vorkommen zählen
- Quelle: https://rosettacode.org/wiki/Count_occurrences_of_a_substring
- Disziplin: Strings
- Inhalt: Zählen ohne bzw. mit Überlappung
- Funktionen: Octave-Lösung nutzt `findstr(s,t,overlap)`. In MATLAB `strfind` (zählt überlappend) bzw. `count` (nicht überlappend).
- Lösung: ja – "the three truths"/"th" → 3; "ababababab"/"abab" → 2 (ohne Überlappung), 4 (mit Überlappung)
- Lizenz: GFDL 1.2, nur Fakten
- Eignung: B – braucht `strfind`/`count`

### Gauß-Elimination (6×6)
- Quelle: https://rosettacode.org/wiki/Gaussian_elimination
- Disziplin: Lineare Algebra
- Inhalt: A = [1 0 0 0 0 0; 1 .63 .39 .25 .16 .10; 1 1.26 1.58 1.98 2.49 3.13; 1 1.88 3.55 6.70 12.62 23.80; 1 2.51 6.32 15.88 39.90 100.28; 1 3.14 9.87 31.01 97.41 306.02], b = [-.01 .61 .91 .99 .60 .02]'
- Funktionen: `\` bzw. eigene Elimination mit Pivotsuche (Schleifen)
- Lösung: ja – x = [-0.01, 1.602790394502114, -1.6132030599055613, 1.24549, -0.49099, 0.0657607] (nachgerechnet: 1.24549412, -0.49098972)
- Lizenz: GFDL 1.2, nur Fakten
- Eignung: A (Überschneidung mit vorhandenem mldivide-Beispiel; Mehrwert ist die Schleifen-Variante für den Übersetzer)

### Numerische Integration (Rosetta-Testfälle)
- Quelle: https://rosettacode.org/wiki/Numerical_integration
- Disziplin: Numerik
- Inhalt: x³ auf [0,1] mit n=100; 1/x auf [1,100] mit n=1000; x auf [0,5000] mit n=5·10⁶; x auf [0,6000] mit n=6·10⁶
- Funktionen: Schleifen bzw. `trapz`, `linspace`
- Lösung: ja – exakt 0.25; ln(100) = 4.605170; 12 500 000; 18 000 000. Trapezregel nachgerechnet: 0.250025 bzw. 4.605986
- Lizenz: GFDL 1.2, nur Fakten
- Eignung: A (Überschneidung mit trapz-Doku)

### Indizierungs-Semantik (Octave-Handbuch)
- Quelle: https://docs.octave.org/latest/Index-Expressions.html
- Disziplin: Sprachkern
- Inhalt: `A = reshape(1:8,2,2,2)`; A(2,1,2) → 6. Mit `A=[1 2 3;4 5 6;7 8 9]`: A(4) → 2, A(3:5) → [7 2 5], A([1 2 2 1]) → [1 4 4 1]. Mit `A=[1 2 3 4]`: A(1:end/2) → [1 2], A(end:-1:1) → [4 3 2 1]. Logisch: data=[1 2;3 4], data(data<=2) → [1;2]. Für `data=[1 2 3;4 5 6]` und idx=[true false false true]: data(idx) → [1 5].
- Funktionen: `reshape`, `end`, lineare und logische Indizierung, `(:)`
- Lösung: ja (s. o.)
- Lizenz: Octave-Handbuch; Werte als Fakten (identisch zu MATLAB-Semantik)
- Eignung: A (wichtig für Übersetzer: 1-basiert, spaltenweise, `end`-Arithmetik, Zeilen/Spalten-Orientierung)

### Software Carpentry – Statistik eines Datensatzes und magic(8)
- Quelle: https://swcarpentry.github.io/matlab-novice-inflammation/aio.html
- Disziplin: Grundkurs
- Inhalt: CSV `inflammation-01.csv` (60×40) laden, Kennzahlen über alle Werte. Indizierung `M = magic(8); M(5,6)`. Summe positiver/negativer Werte von `[-5 3 2 -1 9 6]` mit Schleife und if.
- Funktionen: `readmatrix`, `mean`, `max`, `min`, `std`, `magic`, `for`, `if`
- Lösung: ja – mean 6.1487, max 20, min 0, std 4.6148; M(5,6) = 38 (nachgerechnet, Spaltensumme 260); positiv 20, negativ −6; Gewichtsumrechnung 55 kg · 2.2 → „Weight in pounds: 121“
- Lizenz: CC BY 4.0 / Code MIT, übernehmbar mit Namensnennung
- Eignung: A (CSV-Laden ggf. B: `readmatrix`)

### Project Euler 1–10
- Quelle: https://www.mathworks.com/matlabcentral/cody/groups/48 (Aufgabenliste), https://projecteuler.net/copyright
- Disziplin: Zahlentheorie, Schleifen
- Inhalt: PE1 Vielfache von 3 oder 5 unter 1000; PE2 gerade Fibonacci ≤ 4·10⁶; PE3 größter Primfaktor von 600851475143; PE4 größtes Palindrom aus zwei 3-stelligen Faktoren; PE5 kgV(1..20); PE6 Quadrat der Summe minus Summe der Quadrate (1..100); PE7 10001. Primzahl; PE9 pythagoreisches Tripel mit a+b+c=1000; PE10 Summe der Primzahlen < 2·10⁶
- Funktionen: `mod`, `sum`, `while`, `num2str`, `fliplr`, `primes`/`isprime`, `lcm`
- Lösung: ja (nachgerechnet) – PE1 233168; PE2 4613732; PE3 6857; PE4 906609; PE5 232792560; PE6 25164150; PE7 104743; PE9 (200,375,425) → 31875000; PE10 142913828922. Das Beispiel im Cody-Aufgabentext: Vielfache unter 10 → 23.
- Lizenz: Ergebnisse sind Fakten, Aufgaben selbst formulieren (PE-Text CC BY-NC-SA)
- Eignung: A (PE3 braucht 64-Bit-Ganzzahl-Genauigkeit, 600851475143 < 2⁵³, also in double ok; PE7/PE10 B, falls `primes` fehlt)

### Reihen: geometrische Reihe und p-Reihe (MIT 6.057 HW1, Optional 2)
- Quelle: https://ocw.mit.edu/courses/6-057-introduction-to-matlab-january-iap-2019/423579f5ea43458ac6be3be78432870e_MIT6_057IAP19_hw1.pdf
- Disziplin: Grundkurs (Vektorisierung, `cumsum`, Plot)
- Inhalt: Σ p^k für p=0.99, k=0..1000 (Grenzwert 100) als `cumsum` geplottet; Σ 1/n² für n=1..500 (Grenzwert π²/6)
- Funktionen: Doppelpunkt, `.^`, `cumsum`, `sum`, `plot`
- Lösung: teilweise – Grenzwert 100 aus dem Blatt; nachgerechnet: Teilsumme 99.99572604650625 bzw. 1.6429360655148941
- Lizenz: CC BY-NC-SA, nur Fakten
- Eignung: A

### Summe einer Reihe (Rosetta „Sum of a series“)
- Quelle: https://rosettacode.org/wiki/Sum_of_a_series (beim Abruf Client-Fehler; Aufgabe laut Kategorie-Listing vorhanden)
- Disziplin: Grundkurs
- Inhalt: Σ_{k=1}^{1000} 1/k²
- Funktionen: `sum`, `.^`, Schleife
- Lösung: nachgerechnet – 1.6439345666815597 (Seite nicht gelesen; Wert vor Übernahme gegen die Seite prüfen)
- Lizenz: GFDL, nur Fakten
- Eignung: A

### Ballhöhe und formatierte Ausgabe (Linge/Langtangen)
- Quelle: https://library.oapen.org/bitstream/20.500.12657/27998/1/1001999.pdf (Kap. 1.2, 1.5.4)
- Disziplin: Grundkurs (Formeln, `fprintf`)
- Inhalt: y = v0·t − ½·g·t² mit v0=5, g=9.81, t=0.6. Tabelle t·sin(t) für t = 2, 2.55, 3.1 mit Formatangaben.
- Funktionen: Arithmetik, `fprintf` mit `%g`, `%.2f`, `%.3f`, `%.3e`, `%5d`
- Lösung: ja – 1.2342; Tabelle „2.00 1.819 / 2.55 1.422 / 3.10 0.129“; Formatbeispiel „real=12.896, integer=42, string=some message“ bzw. „real=1.290e+01, integer= 42“
- Lizenz: CC BY-NC 4.0, nur Fakten
- Eignung: A (gut zum Testen der `fprintf`-Übersetzung)

### Polynome und Indizierung (Münster-Skript)
- Quelle: https://www.uni-muenster.de/AMM/num/Vorlesungen/MATLAB-Kurs_SS12/Skript/matlab-einfuehrung.pdf
- Disziplin: Grundkurs
- Inhalt: `roots([1 0 -15 -4])`, `poly([2 5 1])`; Indizierung mit `x = [9 2 4 8 2 0 1 4 6 3 7]` und `x(end-2:-3:1)`; Rundungseffekt `1/1111101 * 1/3`
- Funktionen: `roots`, `poly`, `end`, negativer Schritt
- Lösung: ja – Wurzeln 4.0000, −3.7321, −0.2679; p = [1 −8 17 −10]; x(end-2:-3:1) = [6 0 4]; 3.000027300248433e-07 (format short: 3.0000e-07)
- Lizenz: keine Angabe, nur Fakten
- Eignung: A (B für `poly`, falls nicht vorhanden; Überschneidung mit roots-Doku)

### Geometrische Folge mit Schleife (Tübingen)
- Quelle: https://www.math.uni-tuebingen.de/user/stke/archiv/lehre/ws-2011-12/m1bgg/exercises/matlab_einfuehrung.pdf
- Disziplin: Grundkurs
- Inhalt: A(1)=5, A(n+1)=4·A(n), for-Schleife bis 10, `bar(A(1:10))`. Dazu `x = 0:0.1:10; fx = x.^2`.
- Funktionen: `for`, Vektorwachstum, `bar`, `plot`, `.^`
- Lösung: nachgerechnet – A = 5, 20, 80, …, A(10) = 1310720; `numel(0:0.1:10)` = 101 (laut Skript)
- Lizenz: keine Angabe, nur Fakten
- Eignung: A

### Grundrechnen und Winkelfunktionen (TUM, Aufgaben mit Lösungen)
- Quelle: https://www.math.cit.tum.de/fileadmin/w00ccg/algebra/people/karpfinger/Aufgabensammlung1.pdf
- Disziplin: Grundkurs Maschinenbau, 1. Semester
- Inhalt: sin 42°, cos(π/7), atan(1); Exponentialschreibweise 7.2e8 und 0,0054 → 5.4e-3; magic(n)
- Funktionen: `sind`/`sin(42*pi/180)`, `cos`, `atan`, `magic`, `floor`/`fix`
- Lösung: ja – 0.6691, 0.9010, 0.7854; 7.2e8 = 720000000. Eine verschachtelte Aufgabe mit x=2, y=3, z=−4 ergibt 2.1579 (Ausdruck im PDF nachlesen).
- Lizenz: keine Angabe, nur Fakten
- Eignung: A (B, falls `sind` fehlt)

---

## Fazit für den Testkorpus

1. **Direkt als Code übernehmbar:**
   - Sable/matlab-tests (Apache-2.0, asserts aus echtem MATLAB)
   - TheAlgorithms/MATLAB-Octave (MIT)
   - Software Carpentry (MIT/CC BY)
   - jedekoru/Introduction-to-Programming-in-MATLAB (BSD-3, aber `.mlx`-Live-Scripts, d. h. Binär/ZIP, schlechter geeignet)
2. **Größte Sollwert-Quellen, nur als Fakten:** Octave-Selbsttests (~11 500 asserts, GPL), Burkardt m_src (Hunderte Pakete mit Ausgabedateien, LGPL), Rosetta Code (~410 MATLAB-Aufgaben, GFDL).
3. **Ausschließen:** Cody (Nutzungsbedingungen), Exercism (kein MATLAB-Track gefunden).

## Weitere Fundstellen

- https://github.com/Sable/matlab-tests-ipynb – Jupyter-Generator zu matlab-tests; enthält vermutlich die gegen MATLAB erzeugten Operator-Testtabellen (Lizenz prüfen).
- https://relatedrepos.com/gh/Sable/mcbench-benchmarks – Kopie der McLab-Benchmarks (mittelgroße reale MATLAB-Programme). Gut als Übersetzer-Stresstest; Lizenz im GitHub-Repo prüfen.
- https://github.com/jedekoru/Introduction-to-Programming-in-MATLAB – BSD-3-Kurs in 7 Wochen (Fundamentals bis Funktionen/Grafik), 21 Live-Scripts (.mlx).
- https://people.math.sc.edu/burkardt/m_src/exm/exm.html – Burkardts Spiegel der Moler-EXM-Programme mit Testausgaben.
- https://www.mathworks.com/moler/exm – Moler „Experiments with MATLAB“ und „Numerical Computing with MATLAB“: viele Zahlenbeispiele (Fibonacci, PageRank, Magische Quadrate), nur Fakten.
- https://www.uni-muenster.de/AMM/num/Vorlesungen/MATLAB-Kurs_WS15/ – neuere Fassungen des Münsteraner Kompaktkurses (weitere Jahrgänge: WS09, WS10, SS09).
- https://www.math.uni-hamburg.de/home/hinze/Psfiles/Behrens_Iske_matlab.pdf – Hamburger MATLAB-Einführung (Behrens/Iske), deutschsprachige Beispiele.
- https://www.staff.uni-oldenburg.de/cora.kohlmeier/scripts/Matlab2020.pdf – Oldenburger Kursskript 2020.
- https://ocw.mit.edu/courses/6-057-introduction-to-matlab-january-iap-2019/resources/mit6_057iap19_hw4/ – weitere 6.057-Blätter (HW2–4 mit Zip-Material: Zellen/Structs, ODE, Bildverarbeitung).
- https://dspace.mit.edu/bitstream/handle/1721.1/58528/6-094-january-iap-2009/contents/assignments/index.htm – Archiv von MIT 6.094 (2009/2010), soll Lösungen enthalten. Der Abruf scheiterte, daher nicht verifiziert.
- https://docs.octave.org/latest/Test-Functions.html – Doku zum `%!`-Testformat, nützlich für einen eigenen Extraktor (Eingabe/Sollwert-Paare aus Octave-Quellen ziehen, ohne Code zu übernehmen).
