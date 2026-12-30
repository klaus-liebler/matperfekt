# LaTeX-Editor (App „LaTeX“)

LaTeX-Dokumente in MatPerfekt schreiben, fast wie in einer Textverarbeitung, und im Browser mit pdfLaTeX übersetzen. Das
Ergebnis sind gewöhnliche LaTeX-Dateien im Projektordner: Sie lassen sich genauso mit TeXstudio, Overleaf oder einer
lokalen TeX-Installation weiterbearbeiten und so einreichen, wie Tagungen es verlangen. Erstes Vorlagenprofil: die
**23. AALE-Konferenz 2027** (Fulda). Konzept und Entscheidungen: [latex-editor-konzept.md](latex-editor-konzept.md).

## Neues Dokument

1. Einen Ordner öffnen (Start ▸ Ordner öffnen).
2. **Apps ▸ LaTeX ▸ „Neues Dokument aus Vorlage …“** (oder Start ▸ Datei ▸ LaTeX).
3. Beim ersten Mal fragt MatPerfekt nach der Vorlage der Tagung: `Latex_Template_2027.zip` von
   <https://www.vfaale.de/AALE/Hinweise-fuer-Autoren-und-Gutachter/> herunterladen und wählen. MatPerfekt liefert die
   Vorlage nicht mit; die ZIP bleibt nur in diesem Browser (neu laden: Dokument ▸ Vorlage laden).
4. Einen Ordnernamen wählen (Vorgabe „Paper“) und den Anfang: **Gerüst** (Titel, Zusammenfassung, Stichwörter,
   Einleitung, Literatur mit BibTeX) oder **Beispiel der Vorlage** (die `template.tex` der Tagung).

Im Ordner entstehen `paper.tex`, `literatur.bib`, die Dateien der Vorlage (`aale.sty`, `logo.eps`, `Logos_Lizenz/`,
`Readme.txt`), die Logos zusätzlich als PDF (pdfLaTeX kann kein EPS) und `paper.mppaper.json` (Vorlagenprofil, Lizenz).
Das Beispiel der Vorlage bindet ein Bild `warn` ein, das nicht in der ZIP liegt: Dafür legt MatPerfekt einen Platzhalter
`warn.pdf` an. Vorhandene `.tex`-Dateien öffnet ein Doppelklick in der Dateiliste.

## Drei Ansichten

Die Reiter bei einem LaTeX-Dokument: **Start · Apps · Ansicht · Dokument · Formatierung**. „Dokument“ (Ansicht,
Übersetzen, Literatur, Ausgabe, Vorlage) und „Formatierung“ (Schrift, Absatz, Einfügen …) gehören nur zu LaTeX und stehen
darum rechts; beim Öffnen ist „Dokument“ gewählt.

Umschalten im Reiter **Dokument ▸ Ansicht**:

- **Bearbeiten** (Vorgabe): das Dokument wie gesetzt, mit nummerierten Abschnitten, Formeln (KaTeX), Bildern, Zitaten
  „[schlüssel]“ und Querverweisen „→ label“. Die Titelei (Titel, Untertitel, Autoren, Institutionen) ist ein Formular;
  die ganze Präambel klappt darunter als Quelltext auf. **Alles, was sich nicht darstellen lässt** (eigene Befehle,
  `\begin{…}`-Umgebungen, Seitenumbrüche …), steht als grau umrandeter **LaTeX-Block** an seiner Stelle und
  wird dort direkt als Quelltext bearbeitet; Pfeil hoch/runter am Rand oder Esc verlässt den Block. Ein Klick auf eine
  Formel öffnet ihren Quelltext darunter; Doppelklick auf Zitat, Verweis, Fußnote oder Formel im Text bearbeitet sie.
- **Tabellen** (`table` mit `tabular`) erscheinen als echte Tabelle: Zellen direkt bearbeiten (mit Fett, Kursiv,
  Zitaten, Formeln), Tab/Umschalt+Tab wechselt die Zelle, Unterschrift und Label darüber bzw. darunter, Spaltenformat
  (z. B. `p{0.21\linewidth}p{0.22\linewidth}p{0.51\linewidth}`) als Feld. Spaltenbreiten `p{x\linewidth}` und
  Ausrichtung `l`/`c`/`r` sind in der Darstellung sichtbar, ebenso die Linien `\toprule`, `\midrule`, `\bottomrule`
  (booktabs) und `\hline`; Abstände wie `\\[2pt]` bleiben erhalten. Eine Schriftgröße in der Umgebung (`\small`,
  `\footnotesize` …) gilt auch in der Darstellung; `>{\raggedright\arraybackslash}p{…}` ist linksbündig, `p{…}` sonst
  Blocksatz. Befehle in Zellen, die der Editor nicht kennt (`\textsuperscript{2}`, `\-` …), stehen dort als kleine
  LaTeX-Marke. Eine **Legende unter der `tabular`** (etwa `\vspace{2pt}\raggedright\footnotesize\textsuperscript{a} …`)
  steht gesetzt unter der Tabelle; ein Klick öffnet ihren LaTeX-Text, die Satzbefehle davor bleiben erhalten.
  Tabellen mit `\multicolumn`, `\multirow`, Kommentaren, `tabularx` oder weiterem Inhalt in der Umgebung
  bleiben LaTeX-Block; der Grund steht im Tooltip des Blocks („LaTeX ⓘ“). Alle Tabellen der AALE-Paper in
  factory_in_a_box erscheinen als Tabelle (Testfälle: `web/test/fixtures/aale-tabellen/`).
- **Anführungszeichen** `\glqq … \grqq{}` (ebenso `\glq`, `\grq`, `\flqq`, `\frqq`, `\flq`, `\frq`) erscheinen als Zeichen „…“;
  im Quelltext bleibt der Befehl. Wie im PDF verschluckt ein Befehl ohne `{}` das Leerzeichen dahinter.
- **Quelltext**: `paper.tex` und `literatur.bib` im Code-Editor (Hervorhebung für LaTeX und BibTeX). Autovervollständigung
  (Strg+Leertaste oder von selbst): Labels nach `\ref{`/`\eqref{`, Literatur nach `\cite{` (Schlüssel und Titel, auch
  nach Komma), Bilder nach `\includegraphics{`, `.tex`-Dateien nach `\input{`, Umgebungen nach `\begin{`, häufige Befehle
  und die Werte aus `werte.tex` nach `\`.
- **PDF-Vorschau**: das übersetzte PDF, alle Seiten.

**Zoom** (50 bis 400 %) für „Bearbeiten“ und „PDF-Vorschau“, für jede Ansicht getrennt und im Browser gemerkt: Strg+Mausrad
oder Zwei-Finger-Zoom (die Stelle unter der Maus bleibt stehen), Strg+Plus/Minus, das Feld unten rechts (− / Prozent / + /
Seitenbreite; Klick auf die Prozentzahl: 100 %) oder **Dokument ▸ Zoom**. Strg+0 stellt in der PDF-Vorschau 100 % ein; in
„Bearbeiten“ macht es wie bisher einen Absatz. In „Bearbeiten“ wächst das Blatt als Ganzes, der Zeilenumbruch bleibt; die
PDF-Seiten werden beim Zoomen scharf neu gezeichnet.

Unveränderte Absätze und Blöcke schreibt der Editor zeichengenau zurück; nur was man in „Bearbeiten“ ändert, wird neu
geschrieben (ein geänderter Absatz steht danach in einer Zeile).

## Gliederung und Textstatistik

- **Gliederung** (wie „File outline“ in Overleaf): unter dem Dateibaum im Projekt-Explorer stehen die Abschnitte des
  vorderen LaTeX-Dokuments. Ein Klick springt in der aktiven Ansicht hin (Bearbeiten: zur Überschrift, Quelltext: zur
  Zeile, PDF-Vorschau: zur Seite mit dem Abschnitt, gesucht mit seiner Nummer). Der Abschnitt an der Schreibmarke bzw.
  oben in der PDF-Vorschau ist hervorgehoben. „Gliederung“ klappt die Liste ein und aus.
- **Textstatistik** (wie „Word Count“): Die Statusleiste zeigt die Wörter und vor dem ersten Übersetzen geschätzte
  Seiten. **Formatierung ▸ Text ▸ Statistik** zeigt Seiten (genau aus dem letzten PDF, sonst geschätzt), Absätze, Abschnitte,
  Bilder, Tabellen, Formeln, Zitate sowie Wörter und Buchstaben getrennt nach Haupttext, Überschriften (mit Titel),
  Bild- und Tabellenunterschriften und Fußnoten. Nicht gezählt werden Befehle, Kommentare, Formeln, Zitate, Verweise und
  das Literaturverzeichnis.

## Formatieren: Reiter „Formatierung“ (ganz rechts)

| Gruppe | Befehle | Tasten |
|---|---|---|
| Schrift | Fett `\textbf`, Kursiv `\emph`, Unterstrichen, Kapitälchen `\textsc`, Schreibmaschine `\texttt`, Hoch-/Tiefgestellt | Strg+B, Strg+I, Strg+U |
| Absatz | Text, Abschnitt, Unterabschnitt, Unterunterabschnitt, Paragraph, Aufzählung, Nummerierung, Einrücken, Ausrücken | Strg+0…3, Tab, Umschalt+Tab |
| Einfügen | Formel (`equation`), Formel im Text (`$…$`), Bild, Tabelle, Fußnote, Link (`\url`), LaTeX-Block, Zeilenumbruch | Umschalt+Enter |
| Tabelle | Zeile einfügen (mit dem Abstand der aktuellen Zeile), Spalte einfügen (Typ `l`), Zeile löschen, Spalte löschen, Tabelle löschen | Tab, Umschalt+Tab |
| Text | Statistik (Dialog Textstatistik) | |
| Verweise | Zitieren (`\cite` aus der Literatur), Querverweis (`\ref` auf Labels von Bildern, Formeln, Abschnitten) | |

In der Quelltext-Ansicht fügen dieselben Befehle das LaTeX ein bzw. rahmen die Auswahl ein.

## Tastenkürzel

| Kürzel | Bearbeiten | Quelltext (`paper.tex`) |
|---|---|---|
| Strg+B / Strg+I / Strg+U | fett / kursiv / unterstrichen | `\textbf{…}` / `\textit{…}` um die Auswahl / – |
| Strg+Umschalt+E | – | `\emph{…}` |
| Strg+Umschalt+4 (wie „$“) | – | Formel im Text `$…$` |
| Strg+0 … Strg+3 | Text, Abschnitt, Unter-, Unterunterabschnitt | – |
| Tab / Umschalt+Tab | Liste ein-/ausrücken, in Tabellen nächste/vorige Zelle | Einrücken |
| Strg+Leertaste | – | Vorschläge (`\ref`, `\cite`, Bilder, Befehle) |
| Strg+Enter oder F5 | übersetzen | übersetzen |
| Strg+Umschalt+F | Abschnitt im PDF zeigen | Zeile im PDF zeigen (markiert) |
| Strg+Umschalt+X | Kommentar hinter der Auswahl, Sprechblase am Rand | `\todo[author={…}]{…}` um die Auswahl |
| Strg+S | `paper.tex` und `literatur.bib` speichern | ebenso |
| Strg+Z / Strg+Y | rückgängig / wiederholen | ebenso |

Keine Kürzel aus Strg+Alt+Buchstabe/Ziffer/Zeichen: Unter Windows ist Strg+Alt dasselbe wie AltGr, auf deutschen
Tastaturen tippt AltGr+M „µ“, AltGr+Q „@“, AltGr+E „€“, AltGr+7…0 „{ [ ] }“ (17.12.2026; `test/shortcuts.test.ts` verbietet
sie). Die neuen Kürzel belegen weder Edge noch Chrome (Strg+Umschalt+K wäre in Edge „Tab duplizieren“, +C/+I/+J die
Entwicklertools, +M der Profilwechsel) noch Monaco. Die Formel im Quelltext lag bis 17.12.2026 auf Strg+Umschalt+M
(in Edge und Chrome: Profil wechseln) und liegt jetzt auf Strg+Umschalt+4 – die Taste mit dem „$“. Der Test verbietet
auch die bekannten Browser-Kürzel Strg+Umschalt+M/N/T/W/Q/B/O/I/J/C/K/Entf.

## Zwischenablage

Ausschneiden, Kopieren und Einfügen in „Bearbeiten“ sind verlustfrei, innerhalb eines Papers und zwischen zwei Papern
(auch in zwei Fenstern): Auszeichnungen (fett, kursiv, unterstrichen, Schreibmaschine, Kapitälchen, hoch/tief),
Überschriften mit Label, Listen, Formeln im Text und abgesetzt, Abbildungen (Datei, Breite, Unterschrift, Label),
Tabellen (Spaltenformat, Linien, `\small`), `\cite`, `\ref`/`\eqref`, Fußnoten, URLs, Kommentare (`\todo` mit allen
Optionen), Werte-Makros, LaTeX-Blöcke, Inline-LaTeX und Kommentarzeilen (`%`). Eingefügte unveränderte Blöcke stehen
im Quelltext zeichengleich wie im Original (`src/paper/clipboard.ts`, Test `test/paper-clipboard.test.ts`).

- **In die Zwischenablage** kommen zwei Formen: `text/html` mit jedem Element und allen seinen Angaben (für „Bearbeiten“,
  zugleich lesbar für Word und Mailprogramme) und `text/plain` mit dem **LaTeX-Quelltext** des Ausschnitts. Einfügen im
  Quelltext, in Overleaf oder einem Texteditor ergibt darum das echte LaTeX.
- **Text, der wie LaTeX aussieht** (Befehle wie `\textbf{…}`, Umgebungen, `$…$`), fügt „Bearbeiten“ über den Parser ein:
  bekannte Elemente werden zu Formatierung, Formeln, Tabellen …, Unbekanntes zu LaTeX-Blöcken. Anderer Text bleibt Text,
  Sonderzeichen (`% & _ $ …`) maskiert der Editor beim Schreiben. **Strg+Umschalt+V** fügt immer als reinen Text ein.
- **Aus Word, Google Docs und Browsern** kommen fett, kursiv, unterstrichen, hoch/tief, Überschriften, Listen und Tabellen
  (Spalten `l`) mit, der Rest als Text. **Bilder** aus der Zwischenablage (Bildschirmfoto, „Bild kopieren“, Bilder in
  Word-HTML) legt der Editor wie beim Hochladen unter `bilder/` ab und fügt eine Abbildung an der Schreibmarke ein.
- **Ausschneiden** ist ein Rückgängig-Schritt (Strg+Z holt alles zurück). Bilddateien in `bilder/` bleiben dabei erhalten,
  auch wenn ihre Abbildung ausgeschnitten wird.

## Quelle ⇄ PDF (SyncTeX)

Wie in Overleaf: **Doppelklick ins PDF** springt im Quelltext an die Zeile von `paper.tex`, die die Stelle erzeugt hat.
**Formatierung ▸ Im PDF zeigen** (Strg+Umschalt+F) zeigt die Zeile der Schreibmarke in der PDF-Vorschau und markiert sie kurz; aus
„Bearbeiten“ den Abschnitt an der Schreibmarke. Ist das PDF älter als der Text, wird vorher übersetzt (beim Doppelklick
nur ein Hinweis). pdfLaTeX schreibt die Zuordnung bei jedem Lauf mit (`--synctex=-1`); gelesen wird sie in
`web/src/paper/synctex.ts`. Stellen aus der Vorlage oder dem Literaturverzeichnis (`.bbl`) haben keine Zeile in
`paper.tex`.

## Übersetzen

**Dokument ▸ Übersetzen** (F5) übersetzt mit pdfLaTeX und BibTeX im Browser. TeX Live lädt der Browser schon beim Öffnen
eines LaTeX-Dokuments im Hintergrund (mit niedriger Priorität; Wasm, Bündel und die Pakete dieses Dokuments, für die
AALE-Vorlage ≈ 100 MB). Statusleiste und PDF-Ansicht zeigen den Fortschritt („TeX Live wird geladen … 23 / 60 MB“ mit
Balken; die Gesamtgröße wächst, sobald weitere Dateien angefragt werden), danach „TeX Live bereit (offline verfügbar)“.
Liegt TeX Live schon im Browser, steht sofort „bereit“ da.

Vorhandene Paper ohne `paper.mppaper.json` (z. B. aus einem anderen Repo geöffnet): Liegt die `.sty` einer Vorlage im
Ordner und bindet das Dokument sie ein (`\usepackage{aale}`), gelten die TeX-Live-Pakete dieser Vorlage. Sprachen für
babel (ngerman, english, french …) liest MatPerfekt aus den Optionen von Klasse, babel und den `.sty` (aale.sty setzt
ngerman in die Klassenoptionen) und lädt das passende Paket vorab; sonst bricht babel mit „Unknown option 'ngerman'“ ab.
EPS-Bilder ohne PDF daneben wandelt MatPerfekt beim Übersetzen (`logo.pdf`, `logo-eps-converted-to.pdf`). Doppelte
Einträge in einer `.bib` übergeht es wie BibTeX (der erste gilt) und meldet sie als Hinweis; BibTeX-Warnungen (z. B. „empty
year“) brechen nicht mehr ab (Siglum wertete jeden Exitcode ≠ 0 als Fehler; der Worker wird beim Laden korrigiert).
Test: `web/test/e2e-paper-fcu.mjs` übersetzt das FCU-Paper aus factory_in_a_box in einem frischen Browserprofil. Schlägt das Laden fehl, nennt die Meldung den Grund, mit
**Erneut versuchen**. „Übersetzen“ während des Ladens wartet und startet danach von selbst. Danach geht es ohne Netz in
wenigen Sekunden; braucht ein Dokument später ein neues Paket, lädt es nach (wieder mit Fortschritt). Nach dem ersten
Übersetzen übersetzt **Automatisch** 2 s nach jeder Änderung neu. Gibt es Fehler, bleibt das letzte gute PDF stehen.

Die Leiste unter der Ansicht zeigt Fehler und Hinweise; ein Klick springt zur Stelle (in „Bearbeiten“ zum Block, im
Quelltext zur Zeile). **Protokoll** zeigt die ganze Ausgabe von LaTeX. **Prüfen** meldet zusätzlich:

- mehr Seiten als erlaubt (AALE: 10; die Seitenzahl steht auch in der Statusleiste),
- fehlende Zusammenfassung oder Stichwörter,
- Zitate ohne Eintrag in der Literatur (bzw. ohne `\bibitem`, wenn das Dokument die Literatur von Hand führt), Literatur,
  die nirgends zitiert wird,
- Verweise auf Labels, die es nicht gibt, Bilder ohne Unterschrift oder Label, fehlende Bilddateien,
- Bilder unter 200 dpi bei der eingestellten Breite (empfohlen sind 300 dpi).

Silbentrennung: Das pdfLaTeX im Browser trennt Deutsch wie TeX Live (`\usepackage[ngerman]{babel}`, die AALE-Vorlage
setzt `ngerman` selbst; auch `german` für alte Rechtschreibung und `swissgerman`). Das Format von Siglum kennt nur
Englisch; `npm run fetch:tex` baut es deshalb mit den Trennmustern aus `hyphen-german` (hyph-de-1996 u. a.) neu, mit
derselben `busytex.wasm` wie im Browser (`web/scripts/tex-format.mjs`, Angaben unter `format` in `tex-runtime.json`). Weitere
Sprachen: Paket unter `packages` mit `"formatOnly": true`, Zeilen für `language.dat` unter `format`, dann
`npm run fetch:tex -- --pin` (neue Kennung des Laufzeit-Ordners).

## Literatur (BibTeX)

**Dokument ▸ Literatur einfügen** nimmt fertige BibTeX-Einträge entgegen (z. B. aus Google Scholar „Zitieren ▸ BibTeX“,
IEEE Xplore, Springer Link, Zotero) und hängt sie an `literatur.bib` an; Einträge mit schon vorhandenem Schlüssel werden
übersprungen. **Formatierung ▸ Zitieren** wählt eine Quelle aus der Liste; ein zweites Zitieren direkt dahinter kommt in
dasselbe `\cite{a,b}`. Das Gerüst nutzt den BibTeX-Stil `gerunsrt` (Klaus, 17.12.2026): Nummern in Zitierreihenfolge wie
im Beispiel der Vorlage, deutsche Wörter („und“, „Hrsg.“). Die AALE-Vorlage bringt keinen Stil mit; ihr Beispiel führt die
Literatur von Hand (`thebibliography`, [1], [2] …).

**Literaturstil** (Reiter Formatierung) setzt `\bibliographystyle`:

| Gruppe | Stile |
|---|---|
| Deutsch (germbib) | `gerunsrt` (Vorgabe AALE), `gerplain`, `geralpha`, `gerabbrv` |
| DIN 1505 (din1505, dinat) | `unsrtdin`, `plaindin`, `alphadin`, `abbrvdin`, `natdin`, `dinat` |
| IEEE | `IEEEtran`, `ieeetr` |
| Standard | `unsrt`, `plain`, `alpha`, `abbrv`, `apalike`, `unsrtnat`, `plainnat` |

`natdin`, `dinat`, `unsrtnat` und `plainnat` brauchen natbib; die Auswahl ergänzt dann `\usepackage{natbib}` (natbib setzt
das Literaturverzeichnis selbst, nicht in der kleinen Schrift von `aale.sty`). Im Bündel von Siglum liegen nur die
Standardstile und `ieeetr`; die übrigen `.bst` legt `npm run fetch:tex` unverändert aus TeX Live nach `tex/<Kennung>/bst/`
(Pakete mit `"bst": true` in `tex-runtime.json`; Lizenzen: LPPL bzw. „unverändert kopieren erlaubt“), und das Übersetzen
nimmt den genannten Stil mit (`web/src/paper/bib-styles.ts`). Eine eigene `.bst` im Paper-Ordner hat Vorrang.

## Bilder

**Formatierung ▸ Bild** (oder Ziehen ins Dokument, Einfügen aus der Zwischenablage) übernimmt PNG, JPG, PDF und SVG nach
`bilder/` im Ordner des Dokuments (Dateinamen ohne Leerzeichen und Umlaute) und fügt eine Abbildung mit Unterschrift,
Breite (`0.8\textwidth`) und Label ein. SVG wird als PNG (2400 px breit) übernommen; für Vektorgrafik das Bild besser
als PDF speichern. Die Vorlage nennt Abbildungen „Bild“.

Dateien nur ablegen, ohne sie einzufügen: in der Dateiliste auf einen Ordner ziehen (z. B. `bilder`) – sie landen dort;
auf eine Datei gezogen in deren Ordner, sonst im gezeigten Ordner. Danach bietet `\includegraphics{` sie im Quelltext an.

### Eingebundene Bilder (`\input`, TikZ)

Bindet das Dokument eine Datei mit einem Bild ein (`\input{fig_aufbau}`, darin `tikzpicture`, `\includegraphics` oder eine
ganze `figure`), zeigt „Bearbeiten“ ein Vorschaubild mit der Unterschrift aus der Datei; **LaTeX** klappt den Quelltext des
Blocks auf. Auch `\input` in einer `figure` geht, dann sind Unterschrift und Label wie bei jedem Bild Felder.

MatPerfekt zeichnet TikZ in „Bearbeiten“ nicht selbst. Es nimmt das Bild, das die Datei einbindet, sonst ein PDF, PNG oder JPG
**gleichen Namens** (`fig_aufbau.pdf`): zuerst neben der Datei, dann in `bilder/`, dann in den übrigen Ordnern des Papers. Fehlt
es, steht dort ein Hinweis. Nach Änderungen am TikZ muss das Vorschaubild neu erzeugt werden; das PDF des Papers stimmt immer.
`\input` auf Dateien ohne Bild (Werte, Tabellen) bleibt LaTeX-Block. „Prüfen“ kennt die Labels aus eingebundenen Dateien.
Code: `web/src/paper/input-figure.ts`, Test: `node test/e2e-paper-input.mjs --dev`.

### Ziffern über einem Foto (TikZ)

Abbildungen, die mit TikZ Ziffern und Pfeile über ein Foto legen, zeigt „Bearbeiten“ als Bild mit Ziffern und Pfeilen:

```latex
\node[anchor=south west, inner sep=0] (foto) {\includegraphics[width=0.8\textwidth]{bilder/foto.jpg}};
\begin{scope}[x={(foto.south east)}, y={(foto.north west)}]
  \marke{1}{0.35,0.68}{0.44,0.55}  % Roboter
\end{scope}
```

Der Markenbefehl darf beliebig heißen, seine Argumente sind Ziffer, Lage `x,y` und Zielpunkt `x,y` (leer: ohne Pfeil).

- **Verschieben:** Ziffer oder Pfeilspitze mit der Maus ziehen, fein mit den Pfeiltasten (mit Umschalt in größeren Schritten).
  Die neuen Koordinaten stehen sofort im Quelltext, alles andere bleibt zeichengenau. Strg+Z nimmt es zurück.
- **+ Ziffer**, **Pfeil** (an/aus), **Löschen** (Entf); Ziffer und Beschreibung (der Kommentar hinter dem Befehl) als Felder.
- **LaTeX** klappt den Quelltext auf; was man dort ändert, erscheint sofort im Bild.

Die Voransicht zeichnet weiße Kreise und schwarze Pfeile in der Größe `minimum size` des Markenbefehls; wie der Befehl
wirklich aussieht und weitere TikZ-Befehle zeigt das PDF. Andere TikZ-Abbildungen bleiben LaTeX-Block.
Code: `web/src/paper/photo-marks.ts`, Test: `node test/e2e-photo-marks.mjs --dev`.

### MatPerfekt-Grafiken

**Formatierung ▸ MatPerfekt-Grafik** holt ein Bild direkt aus dem Projekt, als PDF-Vektorgrafik in `bilder/`:

| Quelle | Was entsteht |
|---|---|
| Skript (`.cs`) | Das Skript läuft (wie „Ausführen“), bei mehreren Figures wählt man eine. 560 × 300 Pixel je Teilbild, bei `0.8\textwidth` etwa Originalgröße (Schrift ≈ 8 pt). |
| Blockschaltbild (`.mpm.json`) | Das Modell wie im Versuchsfenster gezeichnet: ohne Griffe, Werte und Markierung, auf seine Ausdehnung zugeschnitten. |
| Schaltplan (`.mpsch`) | Das ganze Blatt wie beim SVG-Export. |

Die Verknüpfung steht in `paper.mppaper.json` (`graphics`: PDF-Datei und Quelle). **Formatierung ▸ Grafiken aktualisieren**
erzeugt alle verknüpften Grafiken neu (jedes Skript läuft dabei einmal, auch wenn mehrere seiner Figures im Paper
stehen); Fehler einzelner Quellen meldet ein Dialog, die übrigen werden trotzdem geschrieben.

Die PDFs schreibt MatPerfekt selbst (`ui/pdf-context.ts`, keine Bibliothek): Linien und Flächen als Vektoren, Text in den
PDF-Standardschriften Helvetica, Times und Courier (Maße wie Arial im Browser), griechische Buchstaben und einige
Zeichen (∞, ≤, ≥, →) aus der Schrift Symbol; nichts wird eingebettet. Diagramme, Scope und Signalansicht haben dafür
neben PNG und SVG auch einen Knopf **PDF**, und `Exportgraphics("bilder/x.pdf")` schreibt eine Figure aus dem Skript
als PDF.

## Werte und Tabellen aus dem Workspace

Skripte schreiben Ergebnisse mit `Paper.Value`, `Paper.Table` und `Paper.Figure` ins offene Paper (docs/script-api.md):
Werte als `\newcommand` in `werte.tex` (im Text `\Name{}`, in Formeln `\Name`), Tabellen nach `tabellen/<label>.tex`,
Diagramme als PDF nach `bilder/`. **Formatierung ▸ Wert** setzt einen vorhandenen Wert ein, **Aktualisieren** lässt die
verknüpften Skripte noch einmal laufen.

Ohne Code: **Rechtsklick auf eine Variable im Workspace ▸ Ins Paper …** (auch Menütaste oder Umschalt+F10). Der Dialog
fragt je nach Typ

| Typ | Als | Felder | Im Paper |
|---|---|---|---|
| `double`, `int` | Zahl | Makroname (nur Buchstaben, vorgeschlagen aus dem Variablennamen), Format (`%.2f`), Einheit | `\Name{}` |
| `Matrix`, `DataTable`, `double[]` | Tabelle | Label, Format, Unterschrift | `\input{tabellen/<label>}` |
| `Tf`, `Ss`, `Matrix`, `double[]` | Formel | Makroname, Format | `$\Name$` |

und führt den passenden Befehl im Command Window aus, z. B. `Paper.Value("Tsoll", Tsoll, null, "s");` – so sieht man,
was im Skript dafür stünde. Ging er durch, steht der Text an der Schreibmarke (in „Bearbeiten“ als LaTeX-Marke, im
Quelltext als Text; aus der PDF-Vorschau oder bei einem Paper im Hintergrund in der Zwischenablage). Werte aus dem
Command Window sind mit keinem Skript verknüpft; „Aktualisieren“ ändert sie nicht.

### Wertliste

**Formatierung ▸ Wertliste** öffnet unten eine Liste aller Makros aus `werte.tex`: Makro, Wert, Quelle (Skript), Stand und wie
oft das Makro im Text steht („nicht benutzt“, wenn gar nicht; Kommentare zählen nicht). Ein Klick setzt `\Name{}` an der
Schreibmarke ein. Der Stand:

| Anzeige | Bedeutung |
|---|---|
| Datum, Uhrzeit | aktuell: das Skript ist noch so, wie es beim Lauf war, der den Wert schrieb |
| **veraltet** | das Skript hat sich seitdem geändert (auch ungespeichert im Editor) – **Aktualisieren** lässt es neu laufen |
| unbekannt | Wert aus der Zeit vor der Wertliste; nach dem nächsten Lauf aktuell |
| Skript fehlt | die Datei des Skripts gibt es nicht mehr |
| ohne Skript | aus dem Command Window („Ins Paper …“) oder von Hand |

Dafür merkt sich `paper.mppaper.json` je Skript Zeitpunkt und Prüfsumme des Texts beim letzten Lauf (`runs`).

## Kommentare (todonotes)

Kommentare, Bearbeitungshinweise und Randnotizen zu Textstellen – wie Kommentare in Word oder in PDF-Programmen. Sie
stehen als `\todo` des Pakets [todonotes](https://ctan.org/pkg/todonotes) (LPPL, TeX Live) im Quelltext und sind damit
in Git, Overleaf und jedem anderen LaTeX lesbar und übersetzbar:

```latex
Die Regelgüte\todo[author={Klaus, 17.12.2026}]{Quelle für die Kennwerte fehlt} steigt deutlich.
Erledigt\todo[author={Klaus, 17.12.2026},color=green!20]{Abbildung neu exportieren}.
\todo[inline,author={Klaus, 17.12.2026}]{Dieser Abschnitt ist zu lang.}
```

| Option | Bedeutung |
|---|---|
| `author={Name, TT.MM.JJJJ}` | Autor und (optional) Datum; todonotes setzt beides als erste Zeile in die Notiz |
| `color=green!20` | **erledigt** – diese Farbe ist dafür reserviert; ohne sie ist der Kommentar offen |
| `inline` | Kommentar als Kasten im Text statt am Rand |

Andere Optionen von todonotes (`size=…`, `noline`, eigene Farben …) bleiben unverändert stehen. Das Datum steckt im
Autor, weil todonotes keine Option `date` kennt (eine unbekannte Option bräche das Übersetzen ab).

- **Anlegen:** Text auswählen (oder Schreibmarke setzen), dann **Dokument ▸ Kommentare ▸ Kommentar** oder Strg+Umschalt+X.
  Der Kommentar kommt hinter die Auswahl; in „Bearbeiten“ öffnet sich seine Sprechblase am rechten Rand, im Quelltext
  steht `\todo[…]{` um die Auswahl. Beim ersten Kommentar fragt MatPerfekt nach dem Namen (**Mein Name**, gilt in
  diesem Browser) und setzt todonotes in die Präambel.
- **Bearbeiten:** Die Sprechblase zeigt Autor, Datum und Text (LaTeX); dort schreiben, **erledigt** abhaken oder mit ✕
  löschen (Strg+Z holt ihn zurück). Klick auf die Marke im Text öffnet die Blase, Esc springt zurück in den Text.
- **Alle Kommentare** listet offene und erledigte mit Autor, Datum und Zeile; die Auswahl springt hin.
- **Quelltext:** `\todo` ist farbig hinterlegt (offen orange, erledigt grün), Strg+Leertaste schlägt `\todo` und
  seine Optionen vor.
- **Kommentare im PDF** schaltet die Option `disable` von todonotes: ohne sie stehen die Kommentare im PDF am Rand,
  mit ihr nicht (so sieht die Endfassung aus).
- **Prüfen** und die Leiste unten melden „N offene Kommentare“. **Einreichung (ZIP)** ist die Endfassung ohne
  Kommentare: In der ZIP steht `paper.tex` ohne `\todo` und ohne todonotes, das PDF ist ohne sie übersetzt; das
  Dokument im Projekt behält sie.

**Rand der AALE-Vorlage** (geprüft 17.12.2026 mit pdfLaTeX): `aale.sty` setzt 170 mm Satzspiegel auf 210 mm Papier,
rechts bleiben 20 mm. Die Vorgabe von article (`\marginparwidth` 65 pt + `\marginparsep` 11 pt ≈ 27 mm) ragt über das
Blatt hinaus, Randnotizen wären abgeschnitten. Darum setzt MatPerfekt bei AALE-Dokumenten (Profil `todoMargin`)

```latex
\usepackage[textsize=tiny]{todonotes}% Kommentare (MatPerfekt); [disable,textsize=tiny]: nicht im PDF
\setlength{\marginparwidth}{16mm}\setlength{\marginparsep}{2mm}% Randnotizen im schmalen Rand der Vorlage
```

Damit passen die Notizen (klein, aber lesbar); für lange Hinweise ist `inline` besser. Andere Vorlagen bekommen nur
die erste Zeile.

TeX Live: todonotes lädt TikZ (Paket `pgf`) und `xcolor`. Alle drei liegen unter `tex/<Kennung>/api/texlive/`
(`scripts/tex-runtime.json`) und werden vorab geladen, sobald die Präambel todonotes lädt – auch ohne Vorlagenprofil
(`todoPackages` in `src/paper/tex-engine.ts`).

### Kommentare als Aufträge an Claude

Kommentare eignen sich als Arbeitsliste für Claude (oder jeden anderen Helfer, der die Dateien liest): Klaus schreibt
z. B. `\todo[author={Klaus, 17.12.2026}]{Claude: Absatz kürzen, Kernaussage behalten}` und bittet Claude, „die offenen
Kommentare in paper.tex abzuarbeiten“. Abmachung dafür:

- Claude sucht die `\todo` ohne `color=green!20`, ändert den Text an der Stelle und hakt den Kommentar danach ab
  (`color=green!20` ergänzen), statt ihn zu löschen – so sieht Klaus, was erledigt ist, und löscht ihn selbst.
- Rückfragen schreibt Claude als eigenen Kommentar daneben: `\todo[author={Claude, TT.MM.JJJJ}]{Frage: …}`.
- Der Editor lädt die geänderte Datei neu (siehe unten) und zeigt die Sprechblasen sofort.

## Gemeinsam mit anderen Programmen (z. B. Claude)

Ändert ein anderes Programm `paper.tex`, `literatur.bib`, `werte.tex` oder Bilder im Ordner, lädt der Editor sie neu
(ohne ungespeicherte Änderungen sofort, sonst mit Rückfrage und Vergleich) und übersetzt das PDF neu. Einzelheiten:
[dateien-von-aussen.md](dateien-von-aussen.md).

## Ausgabe und Einreichen

- **PDF speichern** legt das zuletzt übersetzte PDF als `paper.pdf` neben das Dokument.
- **Einreichung (ZIP)** speichert und übersetzt bei Bedarf und lädt eine ZIP mit allen Quellen, Bildern und dem PDF
  herunter (ohne `paper.mppaper.json`, ohne Kommentare – siehe „Kommentare“). Die unterschriebenen Einverständniserklärungen kommen von Hand dazu
  (Readme der Vorlage).
- **Lizenz** wählt das Creative-Commons-Logo der Fußzeile (Vorgabe CC BY 4.0, wie die Readme empfiehlt). Achtung:
  `aale.sty` v0.26 schreibt in der Fußzeile immer „Creative Commons Attribution 4.0“, nur das Logo wechselt.

## Was MatPerfekt an der AALE-Vorlage ändert

Nur eines, und zwar sichtbar in `aale.sty` selbst (Klaus, 17.12.2026: Stildatei korrigieren, nichts verstecken): Beim
Anlegen eines Papers ersetzt MatPerfekt in der kopierten `aale.sty` die Zeilen 434–437 durch eine kommentierte Korrektur
(`% MatPerfekt-Korrektur …`, das Original bleibt auskommentiert stehen). Der Dialog nach dem Anlegen meldet das, und
**Prüfen** zeigt es als Hinweis, solange die Korrektur in der Datei steht. `paper.tex` bleibt wie `template.tex`.
Profil: `styFix` in `web/src/paper/templates/aale-2027.json`, Umsetzung `fixStyle` in `web/src/paper/profile.ts`.
Ist die Stelle in einer künftigen Vorlage behoben, ändert MatPerfekt nichts und sagt das.

Papers, die vor dem 17.12.2026 mit MatPerfekt angelegt wurden, haben stattdessen zwei Zeilen um `\usepackage{aale}`
(„MatPerfekt: Tabellen-Korrektur“); sie funktionieren weiter und können nach dem Korrigieren der `aale.sty` entfallen.

### Meldung an die AALE (beirat@vfaale.de)

> **Betreff:** aale.sty v0.26 (Vorlage 2027): Tabellen brechen mit aktuellem LaTeX ab
>
> In `aale.sty` v0.26 vom 20.11.2025 (Latex_Template_2027.zip) definieren die Zeilen 434–437 `\@tabular` neu:
>
> ```latex
> \def\@tabular{\leavevmode
>   \hbox \bgroup\tablefont $\col@sep\tabcolsep \let\d@llarbegin\begingroup%$
>                                     \let\d@llarend\endgroup
>   \@tabarray}
> ```
>
> Das ist die Definition aus einer älteren `array.sty`, ergänzt um `\tablefont`. Seit dem LaTeX-Release 2024 (Umbau von
> `array.sty` für Tagged PDF) schließt `\endtabular` eine Gruppe mehr, als diese alte Definition öffnet. Jede
> `tabular`-Umgebung bricht deshalb mit „! Extra }, or forgotten $.“ ab – nachvollziehbar mit MiKTeX 26.5 und TeX Live
> 2026 schon am Beispiel einer einzigen Tabelle.
>
> Vorschlag: die vier Zeilen ersetzen durch
>
> ```latex
> \let\aale@arraytabular\@tabular
> \def\@tabular{\tablefont\aale@arraytabular}
> ```
>
> Damit bleibt die aktuelle Definition aus `array.sty` erhalten, und `\tablefont` (`\scriptsize`) gilt wie bisher nur
> innerhalb der Tabellenumgebung. Getestet mit MiKTeX 26.5 (pdfLaTeX) und TeX Live 2026: Beispiel der Vorlage und ein
> Beitrag mit fünf Tabellen übersetzen fehlerfrei; die Tabellen stehen weiter in `\tablefont`.

## Server

Wie die TeX-Laufzeit und der optionale Paketproxy auf den Server kommen: [deploy/server/README.md](../deploy/server/README.md).
Für die Entwicklung: `npm run fetch:tex` im Ordner `web` (einmal, ≈ 220 MB Download), Test: `node test/e2e-paper.mjs --dev`.
