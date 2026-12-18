# Konzept: LaTeX-Editor (App „LaTeX“), erstes Vorlagenprofil AALE 2027

> **Stand der Umsetzung (17.12.2026):** umgesetzt, Benutzerdoku in [latex-editor.md](latex-editor.md). Die App heißt
> „LaTeX“ (Klaus, 16.12.2026); AALE 2027 ist nur das erste Vorlagenprofil. Abweichungen vom ursprünglichen Text sind
> unten jeweils als **Umgesetzt:** vermerkt; die Antworten von Klaus stehen in Abschnitt 12.

Stand 16.12.2026 (Konzept). Anlass: Klaus möchte in MatPerfekt Paper für die AALE-Konferenz
WYSIWYG bearbeiten können, mit den üblichen Formatierungen, BibTeX und Bildern (hochladen und einbinden).

## 1. Kurzfassung

- **Neue App „LaTeX“** (zuerst „Paper (AALE)“ genannt) im Reiter Apps, Gruppe „Veröffentlichen“. Sie öffnet ein neues Dokument der Art
  **Paper** (Ordner `name.mppaper/` im Projekt, Abschnitt 5), das aus normalen LaTeX-Dateien besteht: `paper.tex`,
  `literatur.bib`, `bilder/…` und den Dateien der AALE-Vorlage. Damit lässt sich das Ergebnis ohne MatPerfekt mit jeder
  TeX-Installation oder in Overleaf übersetzen und so, wie die AALE es verlangt, als LaTeX-Quellen einreichen.
- **Bearbeiten wie in Word, Wahrheit ist LaTeX:** Links ein strukturierter Editor (ProseMirror/TipTap, MIT) mit
  Überschriften, Absätzen, Hervorhebungen, Listen, Formeln, Abbildungen, Tabellen, Zitaten und Querverweisen, rechts die
  **echte PDF-Vorschau**, die im Browser mit pdfLaTeX (WebAssembly, TeX Live 2026) aus genau diesen Quellen entsteht.
  Ein dritter Modus zeigt den LaTeX-Quelltext in Monaco (gibt es schon im Projekt).
- **Nur eine Vorlage, darum ein fester Befehlssatz:** Der Editor kennt genau die Umgebungen und Befehle, die die
  AALE-Vorlage vorsieht, und schreibt sauberes, vorhersagbares LaTeX. Alles andere (eigene Makros, TikZ, Sonderfälle)
  bleibt als **„LaTeX-Block“** unverändert erhalten und wird in der Vorschau trotzdem gesetzt. So geht beim Hin- und
  Herwechseln zwischen WYSIWYG und Quelltext nichts verloren.
- **BibTeX:** `.bib`-Datei im Projekt, Literaturliste mit Suche, Einfügen von Zitaten per `\cite` aus einer Auswahlliste,
  Import per DOI/BibTeX-Einfügen, Prüfung auf fehlende Felder. Die Literatur im PDF setzt bibtex8 mit dem Stil aus der
  AALE-Vorlage; im Editor erscheinen Zitate als Marken (z. B. „[3]“) mit Vorschau beim Überfahren.
- **Bilder:** Hochladen per Ziehen, Einfügen aus der Zwischenablage oder Dateiauswahl; Ablage in `bilder/` im
  Projektordner (lokaler Ordner oder Browser-Speicher OPFS, wie alle MatPerfekt-Dateien). PNG/JPG/PDF direkt, SVG wird
  beim Einfügen nach PDF gewandelt. Abbildung = `figure`-Umgebung mit Bildunterschrift und Label, Breite per Regler.
- **Das Besondere an MatPerfekt:** Diagramme aus Skripten (Figure), Scope-Mitschnitte, Simulink-ähnliche Modelle und
  Schaltpläne lassen sich **als Vektorgrafik direkt ins Paper** übernehmen und bleiben mit ihrer Quelle verknüpft
  („Aktualisieren“ nach neuer Simulation), Abschnitt 8.
- **Offene Grundlage:** Die AALE-LaTeX-Vorlage 2027 (`Latex_Template_2027.zip`) liegt auf vfaale.de, ließ sich aus
  dieser Umgebung aber nicht laden. Alle Angaben zu Klasse, Stil und Titelei in diesem Konzept sind darum Platzhalter und
  werden aus der Vorlage übernommen, sobald sie vorliegt (Frage 1). Es werden keine Vorlagendetails erfunden.

## 2. Was über die AALE-Vorgaben bekannt ist (Quellen)

Quelle: [Hinweise für Autoren und Gutachter](https://www.vfaale.de/AALE/Hinweise-fuer-Autoren-und-Gutachter/) mit
`Hinweise_Autoren.pdf`, [Call for Papers AALE 2027](https://www.vfaale.de/AALE/AALE-2027/) (Stand Abruf 16.12.2026).

| Punkt | Vorgabe |
|---|---|
| Konferenz | AALE 2027, 17.–19.03.2027, Hochschule Fulda |
| Fristen | Abstract 27.09.2026, Begutachtung 11.11.2026, **Vollbeitrag 10.01.2027** |
| Umfang | Vortrag und Poster: schriftliche Fassung **bis 10 Seiten**; Abstract zur Begutachtung max. 4 A4-Seiten, ohne Formvorgaben |
| Vorlage | Für die Endfassung **zwingend** Word- oder LaTeX-Vorlage (`Word_Template_2027_1.zip`, `Latex_Template_2027.zip`); eine `Readme.txt` darin erklärt Nutzung und Lizenzkennzeichnung |
| Einreichung | ConfTool (conftool.org/aale2027): PDF **plus alle LaTeX-Quelldateien** plus unterschriebene Einverständniserklärung aller Autoren |
| Lizenz | Veröffentlichung unter Creative Commons, Autoren wählen das Lizenzmodell; Tagungsband digital (2026: Qucosa/HTWK Leipzig, CC BY 4.0) |
| Kategorien | „Forschung und Entwicklung“ oder „Lehre und Didaktik“ |

**Nicht bekannt** (steht vermutlich in der Vorlage): Dokumentklasse und Pakete, ein- oder zweispaltig, Titelei
(Autoren, Affiliation, E-Mail), Abstract/Schlüsselwörter und Sprache(n), Überschriftennummerierung, Bezeichnung und Stil
von Bildunterschriften, Zitierstil und `.bst`-Datei, Form der Lizenzangabe auf der ersten Seite. Für das Konzept ist das
unkritisch, weil alles davon im **Vorlagenprofil** (Abschnitt 4.3) landet und nicht im Editor-Code.

## 3. Wie WYSIWYG mit LaTeX gehen kann (Bewertung)

| Ansatz | Beispiel | Vorteile | Nachteile | Urteil |
|---|---|---|---|---|
| A. Strukturierter Editor (Dokumentmodell), LaTeX wird daraus erzeugt, Import per Parser | LyX (WYSIWYM), Curvenote | echte Bearbeitung wie Word, Tabellen/Bilder per Maus, sicheres LaTeX | Rückweg aus beliebigem LaTeX unvollständig | **gewählt**, mit LaTeX-Blöcken für den Rest |
| B. Quelltext ist führend, Editor blendet Formatierung ein (Dekorationen) | Overleaf „Visual Editor“ | nichts geht verloren | sieht nur halb wie Word aus, Tabellen/Abbildungen bleiben Quelltext; Monaco kann das schlechter als CodeMirror 6 | als Quelltextmodus mit Vorschau ausreichend |
| C. Nur Quelltext + PDF-Vorschau | Overleaf Standard, TeXlyre | einfach | kein WYSIWYG | ist Modus „Quelltext“ von A |
| D. HTML-Satz statt PDF (Paged.js/CSS) | – | schnell | sieht nicht aus wie das AALE-PDF, Seitenzahl falsch | verworfen |

**Entscheidung (Vorschlag):** A für den Inhalt, C als zweite Ansicht, und die Seitenansicht kommt immer aus dem echten
LaTeX-Lauf. Der Editor muss also nicht pixelgenau setzen; er zeigt Inhalt und Struktur „wie Word“, die PDF-Vorschau
zeigt Umbruch, Seitenzahl (10-Seiten-Grenze!) und Literatur exakt.

Damit das Hin und Her verlustfrei ist:
1. Das Dokumentmodell (ProseMirror-Schema) bildet genau die Elemente der Vorlage ab (Abschnitt 4.2).
2. Der Serialisierer erzeugt kanonisches LaTeX (feste Einrückung, eine Zeile je Satz optional, damit Git-Diffs lesbar sind).
3. Der Parser (unified-latex, MIT) liest LaTeX zurück. Was er keinem Element zuordnen kann, wird ein **LaTeX-Block**
   (Inline- oder Absatz-Knoten mit Originaltext), der unverändert zurückgeschrieben wird. Test: `parse(serialize(doc)) == doc`
   und `serialize(parse(tex)) == tex` für alle Beispielpaper (Abschnitt 11).
4. Kommentare `%` bleiben als eigene Knoten erhalten.

## 4. Aufbau

### 4.1 Ansicht

**Umgesetzt (Vorgabe von Klaus, 16.12.2026, ersetzt die Skizze unten):** Ein `.tex`-Dokument hat **drei umschaltbare
Ansichten** statt Spalten nebeneinander: **Bearbeiten** (Near-WYSIWYG, Vorgabe), **Quelltext** (Monaco, `paper.tex` und
`literatur.bib`) und **PDF-Vorschau** (pdf.js). In „Bearbeiten“ steht jeder Absatz, der sich nicht darstellen lässt, als
direkt editierbarer Quelltext an seiner Stelle (LaTeX-Block = eingebettetes Codefeld). Alle Formatierungen stehen im
eigenen Ribbon-Reiter **„LaTeX“ ganz rechts**; der Reiter **„Dokument“** hat Ansicht, Übersetzen (F5, automatisch nach
Änderungen), Literatur, Ausgabe (PDF speichern, Einreichung als ZIP) und Vorlage (Lizenz, Vorlage laden). Fehler und
Prüfhinweise stehen in einer aufklappbaren Leiste unter der Ansicht; ein Klick springt zum Block bzw. zur Zeile.
Gliederung, SyncTeX und eine Literaturliste als Seitenleiste sind nicht umgesetzt.

Ursprüngliche Skizze:

```
┌ Ribbon „Paper“: Absatz ▾ | F K U | Formel | Abbildung | Tabelle | Zitat | Verweis | Fußnote | Übersetzen | PDF ┐
├──────────────┬──────────────────────────────────────┬──────────────────────────────────────────────────────┤
│ Gliederung   │  Editor (WYSIWYG)  ⇄  Quelltext       │  PDF-Vorschau (pdf.js), Seite x/10, Warnungen        │
│ Literatur    │  Titel, Autoren, Abstract, Abschnitte │  Klick ins PDF → Stelle im Editor (SyncTeX)          │
│ Bilder       │                                       │                                                      │
│ Prüfungen    │                                       │                                                      │
└──────────────┴──────────────────────────────────────┴──────────────────────────────────────────────────────┘
```

- **Linke Leiste:** Gliederung (Ziehen verschiebt Abschnitte), Literatur (Abschnitt 6), Bilder (Abschnitt 7),
  Prüfungen: Seitenzahl > 10, fehlende Zitate/Labels, ungenutzte Literatur, Bilder unter 300 dpi, fehlende
  Bildunterschrift, LaTeX-Fehler mit Sprung zur Stelle.
- **Vorschau** übersetzt im Hintergrund 1 s nach der letzten Änderung (Web Worker), zeigt das letzte gute PDF weiter, bis
  das neue fertig ist. Klick ins PDF springt per SyncTeX zur Stelle im Editor und umgekehrt.
- **Ribbon** mit dem vorhandenen `@klaus-liebler/ui-shell` wie die übrigen Apps; Tastenkürzel wie Word (Strg+B/I/U, Strg+1…3
  für Überschriften).

### 4.2 Elemente des Editors („übliche Formatierungen“)

| Element | LaTeX (Platzhalter, endgültig aus der Vorlage) | Bedienung |
|---|---|---|
| Titel, Autoren, Affiliation, E-Mail | Titelei-Befehle der Vorlage | Formular oben im Dokument, Autoren als Liste |
| Abstract, Schlüsselwörter (falls die Vorlage sie hat) | Umgebung/Befehl der Vorlage | eigener Kasten |
| Überschriften 1–3 | `\section`, `\subsection`, `\subsubsection` | Absatzformat, nummeriert wie die Vorlage |
| Absatz, fett, kursiv, unterstrichen, Schreibmaschine | `\textbf`, `\emph`/`\textit`, `\underline`, `\texttt` | Ribbon, Kürzel |
| hoch-/tiefgestellt, Sonderzeichen | `\textsuperscript`, `\textsubscript`, Escape von `% & # _ $ { }` | automatisch beim Tippen |
| Aufzählung, Nummerierung (verschachtelt) | `itemize`, `enumerate` | wie Word |
| Formel im Text / abgesetzt, nummeriert | `$…$`, `equation`, `align` | **MathLive** (MIT) als Formeleditor, Anzeige mit KaTeX (MIT); Quelltext daneben |
| Abbildung | `figure` + `\includegraphics[width=…]` + `\caption` + `\label` | Abschnitt 7 |
| Tabelle | `table` + `tabular` (+ `booktabs`, falls in der Vorlage erlaubt) | Tabelleneditor, Spaltenausrichtung, verbundene Zellen nur als LaTeX-Block |
| Querverweis | `\ref`/`\eqref` auf Labels | Auswahlliste aller Abbildungen, Tabellen, Gleichungen, Abschnitte |
| Zitat | `\cite{key}` (mehrere: `\cite{a,b}`) | Abschnitt 6 |
| Fußnote, URL | `\footnote`, `\url` (falls `url`/`hyperref` in der Vorlage) | Ribbon |
| Quellcode (kurz) | `verbatim` oder `listings`, falls die Vorlage es erlaubt | Block mit Sprache |
| LaTeX-Block | unverändert | für alles andere, mit Syntaxfärbung |

Bewusst **nicht** frei wählbar: Schriftart, Schriftgröße, Seitenränder, Farben, Zeilenabstand. Das legt die Vorlage fest,
und genau dadurch wird das Paper „konform“. Der Editor verhindert so die typischen Fehler, die Tagungsbände
zurückschicken.

### 4.3 Vorlagenprofil

Alles Vorlagenspezifische steht in einer Datei `web/src/paper/templates/aale-2027.json` (plus die Dateien der Vorlage):

- Hauptdatei-Gerüst (Präambel, Titelei, Abstract, Literaturbefehl, Lizenzangabe) mit Platzhaltern,
- erlaubte Pakete und Umgebungen (steuert Ribbon und Parser),
- Seitenlimit (10), Sprache(n), Stil der Bildunterschrift, `.bst`-Datei,
- Prüfregeln (z. B. Pflichtfelder der Titelei, Lizenzfeld laut `Readme.txt`).

Neue Jahrgänge der AALE-Vorlage oder andere Tagungen (z. B. GMA-Kongress, at-Automatisierungstechnik, IFAC) sind dann
nur ein weiteres Profil. Zuerst gibt es nur AALE 2027.

## 5. Dateiformat und Ablage

**Umgesetzt:** ein gewöhnlicher Unterordner (Vorgabe „Paper“), kein `.mppaper`-Ordner; die Vorlagendateien liegen
direkt neben `paper.tex`, weil die Readme der Vorlage `aale.sty` und `logo.eps` neben der `.tex`-Datei verlangt; EPS-Logos
zusätzlich als PDF (pdfLaTeX kann kein EPS). Das PDF entsteht im Speicher; „PDF speichern“ legt `paper.pdf` daneben.
Dateiart `paper` = jede `.tex`-Datei.

Ein Paper ist ein Ordner im Projekt, kein Container-Format, damit Klaus ihn auch mit Git, Overleaf oder TeXstudio
weiterbearbeiten kann:

```
Mein-Beitrag.mppaper/
  paper.tex            ← Hauptdatei (vom Editor geschrieben, von Hand änderbar)
  literatur.bib
  bilder/              ← hochgeladene und aus MatPerfekt übernommene Grafiken
  vorlage/             ← unveränderte Dateien aus Latex_Template_2027.zip (.cls/.sty/.bst/Logos)
  paper.mppaper.json   ← nur Editor-Zustand: Vorlagenprofil, Verknüpfungen von Abbildungen zu Quellen (Abschnitt 8)
  build/paper.pdf      ← letztes Übersetzungsergebnis (nicht ins Git)
```

- Ablage über die vorhandene Projektschicht (`web/src/project/files.ts`): lokaler Ordner per File System Access API
  oder OPFS im Browser. Neuer `FileKind` `'paper'` mit Endung `.mppaper` (Ordner).
- Export: **ZIP für ConfTool** (Quellen + PDF, ohne `build/`-Rest), vorhandenes `project/zip.ts` nutzen.
- Import: bestehendes `.tex`-Projekt oder ZIP (z. B. aus Overleaf) öffnen; was der Parser nicht kennt, wird LaTeX-Block.

## 6. BibTeX

- **Parser:** `@retorquere/bibtex-parser` (ISC; der Parser hinter Better BibTeX für Zotero, sehr robust bei
  Umlauten, `{}`-Schutz, `@string`, Kommentaren). Alternative citation-js (MIT), die auch DOI und CSL kann.
- **Literaturansicht:** Tabelle mit Suche (Autor, Jahr, Titel, Schlüssel), Bearbeiten als Formular je Eintragstyp
  (`@article`, `@inproceedings`, `@book`, `@online`/`@misc` …) mit Pflichtfeldprüfung; Rohansicht in Monaco.
- **Neue Einträge:** BibTeX einfügen (aus Google Scholar, IEEE, Springer, Zotero), **DOI eingeben** →
  Abruf über `https://doi.org/<doi>` mit `Accept: application/x-bibtex` (CORS erlaubt, keine eigene Serverstrecke),
  Schlüssel automatisch `NachnameJahrWort`, Dubletten-Warnung.
- **Zitieren:** `\cite` per Kürzel oder Ribbon → Auswahlliste mit Suche; im Editor als Marke, die nach dem letzten
  LaTeX-Lauf die echte Nummer bzw. Autor/Jahr aus der `.aux`/`.bbl` zeigt; Überfahren zeigt den Eintrag.
- **Literaturverzeichnis:** bibtex8 im WASM-Lauf mit der `.bst` der Vorlage. Biber/biblatex nur, wenn die Vorlage es
  verlangt (texlyre-busytex lädt Biber bei Bedarf nach; bei Siglum zu prüfen).
- **Zotero:** später optional über die lokale Zotero-Schnittstelle (Better BibTeX „Pull Export“ per URL) – im Browser nur,
  wenn Zotero auf demselben Rechner läuft (Frage 6).

## 7. Bilder: Hochladen und Einbinden

1. **Einfügen:** Datei ziehen, Strg+V (Screenshot), Dateiauswahl oder „Aus MatPerfekt“ (Abschnitt 8).
2. **Ablage:** `bilder/<name>.<ext>`, Name aus dem Dateinamen bzw. der Bildunterschrift (ASCII, ohne Leerzeichen, weil
   LaTeX das verlangt). Doppelte Dateien werden per Hash erkannt.
3. **Formate:** PNG, JPG, PDF unverändert (pdfLaTeX kann sie). **SVG** wird beim Einfügen mit svg2pdf.js + jsPDF (MIT)
   in PDF umgewandelt, das SVG bleibt als Quelle liegen. EPS/TIFF/HEIC: Hinweis und Umwandlung über Canvas nach PNG.
4. **Prüfung:** Auflösung bei der gewählten Breite (Warnung unter 300 dpi), sehr große Dateien (> 5 MB) verkleinern
   anbieten, Farbraum CMYK-JPG erkennen.
5. **Im Dokument:** Abbildungsknoten mit Bild, Bildunterschrift, Label, Breite (Schieberegler in Anteilen von
   `\linewidth` bzw. `\textwidth`; bei zweispaltiger Vorlage zusätzlich „über beide Spalten“ = `figure*`), Position
   `[htbp]`. Mehrere Teilbilder (`subcaption`) nur, wenn die Vorlage das Paket erlaubt.
6. **Bildverwaltung** in der linken Leiste: alle Bilder, wo sie verwendet werden, ungenutzte löschen.

## 8. Einbindung in MatPerfekt (Alleinstellungsmerkmal)

| Quelle in MatPerfekt | Was ins Paper kommt | Verknüpfung |
|---|---|---|
| Figure aus C#-Skript (`Plot`, `Subplot`, `Bode` …) | Vektorgrafik als PDF; Beschriftungen in der Schrift des Papers | Skriptpfad + Figure-Nummer; „Aktualisieren“ führt das Skript neu aus |
| Scope / Daten-Inspektor (Messung oder Simulation) | wie oben, gewählter Ausschnitt | Lauf-ID bzw. CSV-Datei |
| Blockschaltbild (Modell) | Ausschnitt oder ganzes Modell als Vektorgrafik | Modellpfad + Teilsystem |
| Schaltplan (`.mpsch`) | Vektorgrafik | Dateipfad |
| Workspace-Werte | Zahl/Tabelle im Text (z. B. Überschwingweite) | Variable; LaTeX-Makro `\mpvalue{…}` wird beim Export eingesetzt |
| C#-Skript | Code-Auflistung | Dateipfad und Zeilen |

**Technik:** Die Diagramme zeichnen heute schon über eine gemeinsame Schnittstelle `Ctx2D`, die es für Canvas und SVG
gibt (`ui/svg-context.ts`, SVG-Export in `workspaces/script-figures.ts`). Vorschlag in zwei Stufen:
1. **SVG → PDF** (svg2pdf.js) – sofort möglich, Schrift ist aber die des Browsers.
2. **Ctx2D → PGF/TikZ** (eine weitere Umsetzung von `Ctx2D`, ähnlich matlab2tikz): Achsen und Beschriftungen werden
   von LaTeX gesetzt, also in Schrift und Größe des Papers, Formeln in Beschriftungen (`Interpreter latex`) gehen 1:1
   durch. Das ist die Variante, die gute Paper haben; Aufwand mittel, weil `mathtext.ts` die Formeln dann nicht selbst
   setzt, sondern als LaTeX durchreicht.

Die Verknüpfung steht in `paper.mppaper.json`; die erzeugte Datei liegt trotzdem in `bilder/`, damit das Paper ohne
MatPerfekt übersetzbar bleibt.

## 9. LaTeX im Browser (Engine)

| Engine | Stand (Dez. 2026) | Lizenz | Bewertung |
|---|---|---|---|
| **@siglum/engine** 0.2.2 | TeX Live 2026, pdfLaTeX + XeLaTeX, Pakete bei Bedarf nachladen und offline zwischenspeichern, Fork von BusyTeX | MIT (Hülle); TeX-Programme GPL/Knuth/LPPL | **Favorit**: passende Lizenz, aktuelles TeX Live, Nachladen |
| texlyre-busytex 1.4.1 | pdfTeX/XeTeX/LuaHBTeX, bibtex8, Biber bei Bedarf, Datenpakete recommended/extra | **AGPL-3.0** | technisch gut, Lizenz unpassend für die EUPL-App (Frage 7) |
| busytex (Original) | TeX Live 2023, pdftex/xetex/luahbtex, bibtex8, makeindex | MIT (Skripte) | Rückfallebene, selbst bauen |
| SwiftLaTeX | TeX Live 2020, eingefroren | AGPL | verworfen |
| Server-Übersetzung (latexmk im Container) | beliebig | – | verworfen: MatPerfekt soll ohne Server laufen |

Punkte für die Umsetzung:
- **Läuft in einem eigenen Web Worker**, wie die C#-Skripte; die Oberfläche bleibt bedienbar.
- **Größe:** Laufzeit + Grundpakete sind erfahrungsgemäß einige zehn MB; werden erst beim ersten Öffnen der App
  geladen und vom Service Worker (`sw-client.ts`) zwischengespeichert, also danach offline. Die AALE-Vorlage braucht nur
  eine kleine Paketmenge; diese wird als **eigenes Bündel** fertig mitgeliefert, damit das erste Übersetzen auch ohne
  Paketserver geht. Paketserver: selbst gehostet auf liebler.iui.hs-osnabrueck.de neben MatPerfekt (Siglum beschreibt
  Self-Hosting), damit keine fremden Server beteiligt sind (Frage 5).
- **Ablauf:** pdflatex → bibtex8 → pdflatex ×2 nur bei Bedarf (geänderte `.aux`/`.bib`), sonst ein Lauf; Zielzeit für
  10 Seiten: unter 3 s je Lauf auf Klaus' Rechner (wird gemessen, nicht versprochen).
- **Fehler:** Log auswerten (`! …`, `l.123`) und auf Editor-Knoten zurückführen; Fehler in LaTeX-Blöcken springen in
  die Quelltextansicht.
- **SyncTeX** für den Sprung PDF ⇄ Editor; bei Siglum zu prüfen, sonst Stufe E.
- **Lizenz:** Die TeX-Programme werden als eigenständige Programme im Worker ausgeführt, nicht in den MatPerfekt-Code
  gelinkt; ihre Lizenztexte kommen in `THIRD-PARTY.md`. Die Lizenz der AALE-Vorlage selbst steht in deren `Readme.txt`
  (Frage 1): ob wir sie mitliefern dürfen oder der Nutzer sie selbst hochlädt.

## 10. Stufen und Aufwand

Stufe: **B** = Basis, **E** = Erweiterung, **S** = später/nur auf Wunsch. Aufwand grob in Arbeitstagen (Claude, inkl. Tests).

| Stufe | Inhalt | Aufwand |
|---|---|---|
| B1 | Engine im Worker, Vorlagenbündel AALE 2027, Quelltextmodus (Monaco) + PDF-Vorschau (pdf.js), Fehlerliste, ZIP-Export | 3–4 |
| B2 | ProseMirror-Schema + Serialisierer + Parser (unified-latex), LaTeX-Blöcke, Rundlauftests | 4–5 |
| B3 | WYSIWYG-Bedienung: Ribbon, Absatzformate, Listen, Formeln (MathLive/KaTeX), Fußnoten, Querverweise | 3–4 |
| B4 | BibTeX: Parser, Literaturansicht, `\cite`-Auswahl, DOI-Import, Prüfungen | 2–3 |
| B5 | Bilder: Hochladen/Einfügen, SVG→PDF, `figure`, Bildverwaltung, dpi-Prüfung | 2 |
| B6 | Prüfleiste (10 Seiten, fehlende Labels/Zitate), Tabelleneditor (umgesetzt 17.12.2026 vorgezogen: `paper/table-io.ts`) | 2–3 |
| E1 | MatPerfekt-Grafiken mit Verknüpfung und „Aktualisieren“ (SVG→PDF) — umgesetzt 17.12.2026: eigener PDF-Zeichenkontext `ui/pdf-context.ts`, `ui/svg-to-pdf.ts`, `paper/mp-graphics.ts` | 2 |
| E2 | Ctx2D → PGF/TikZ für Diagramme in Paperschrift | 3 |
| E3 | SyncTeX-Sprünge, Workspace-Werte im Text | 2 |
| S | weitere Vorlagen, Zotero, gemeinsames Bearbeiten, Rechtschreibprüfung (Browser-eigene reicht zunächst), Word-Export | – |

Basis B1–B6 ≈ 16–21 Tage, mit E1–E3 ≈ 23–28 Tage. B1 allein ist schon nützlich (Overleaf-Ersatz offline mit der Vorlage).

### 10.1 Nachträge von Klaus (17.12.2026)

**Textstatistik und Gliederung (wie Overleaf):** Statistik für `.tex`: Seiten (genau aus dem letzten PDF, sonst
geschätzt), Absätze, Wörter, Buchstaben, ohne Befehle und Kommentare, getrennt nach Haupttext, Überschriften und
Bildunterschriften; in der Statusleiste und als Dialog im Reiter Formatierung. Gliederung der Abschnitte unter dem Dateibaum im
Projekt-Explorer: Klick springt zur Stelle in der aktiven Ansicht, der aktuelle Abschnitt ist hervorgehoben.

**Overleaf als Vorbild – nur Bedienung, kein Code.** Overleaf steht unter AGPL-3.0; MatPerfekt (EUPL-1.2) übernimmt
nur Funktionen und Bedienung, keinen Code (docs/entscheidungen.md, 17.12.2026).

| Overleaf-Funktion | MatPerfekt | Stufe |
|---|---|---|
| Quelltext- und Visual-Editor umschaltbar | Quelltext / Bearbeiten / PDF-Vorschau | umgesetzt |
| Kompilieren, Auto-Compile, letztes gutes PDF bleibt | Übersetzen (F5), Automatisch | umgesetzt |
| Log & Fehlerliste mit Sprung zur Stelle | Problemleiste, Protokoll | umgesetzt |
| Literatur, `\cite`-Auswahl | Literatur einfügen, Zitieren | umgesetzt |
| Tabellen im Visual-Editor | echte Tabelle (table-io.ts) | umgesetzt |
| Word Count | Textstatistik (Statusleiste + Dialog, `paper/stats.ts`) | umgesetzt 17.12.2026 |
| File Outline | Gliederung im Projekt-Explorer, Sprung in allen drei Ansichten | umgesetzt 17.12.2026 |
| Autovervollständigung `\ref`, `\cite`, Befehle im Quelltext | Monaco-Vervollständigung aus Labels, .bib und Befehlsliste (`paper/latex-complete.ts`) | umgesetzt 17.12.2026 |
| Datei-Upload in den Baum | Dateien auf einen Ordner im Projekt-Explorer ziehen | umgesetzt 17.12.2026 |
| Tastenkürzel (Strg+B/I, Strg+Enter übersetzen, Strg+/ Kommentar) | Tabelle in docs/latex-editor.md; Kommentar: Monaco (Strg+#/Strg+/) | umgesetzt 17.12.2026 |
| PDF ⇄ Quelle (SyncTeX) | Doppelklick ins PDF → Quelltext; „Im PDF zeigen“ (Strg+Umschalt+F, bis 17.12.2026 Strg+Alt+J) | umgesetzt 17.12.2026 (E3) |
| Track Changes, Kommentare, gemeinsames Bearbeiten, Verlauf | über Git/Ordner; kein Server-Mehrbenutzerbetrieb | S |
| Rechtschreibprüfung | Browser-eigene | S |

### 10.2 Werte, Tabellen und Bilder aus MatPerfekt (Klaus, 17.12.2026; nach den Bildern/E1, Punkt 3 später)

1. **Workspace-Werte als LaTeX-Makros** (umgesetzt 17.12.2026, „Ins Paper …“ in docs/latex-editor.md): Variable mit Makroname, Format und Einheit verknüpfen (Rechtsklick im
   Workspace „Ins Paper“ oder Reiter Formatierung). MatPerfekt schreibt `werte.tex` mit `\newcommand{\Name}{Wert}` (deutsches
   Dezimalkomma); `paper.tex` bindet sie per `\input` ein, das Paper bleibt also ohne MatPerfekt übersetzbar.
   Bearbeiten zeigt das Makro als Marke mit dem aktuellen Wert; „Werte aktualisieren“ führt das verknüpfte Skript neu
   aus. Ebenso Matrizen/Tabellen (`tabular`) und Figures (Vektor-PDF, E1). Verknüpfungen in der Zustandsdatei des Editors.
2. **C#-Skript-API** (umgesetzt 17.12.2026; dazu die Wertliste mit „veraltet“): `Latex(x)` für Tf/Ss/Matrix/Zahl → LaTeX-Formeltext (wie MATLAB `latex`); `Paper.Value(name,
   wert, format)`, `Paper.Table(label, T)`, `Paper.Figure(nr, label)`, `Paper.Compile()` (Fehler und Seitenzahl ins
   Command Window). Tests nach MATLAB-Doku-Beispielen, wo möglich; docs/script-api.md; Skript-API ⇒ `npm test`.
3. **(später) Berichtsvorlagen:** ein Skript füllt eine `.tex`-Vorlage je Lauf bzw. Gruppe zu einem PDF.

## 11. Tests

- **Rundlauf** LaTeX → Modell → LaTeX für: das Beispielpaper der AALE-Vorlage, eigene Testpaper mit allen Elementen
  aus 4.2, und einen Overleaf-Export (Vitest, schnell, gehört in `test:quick`).
- **Übersetzung** des Beispielpapers mit der WASM-Engine im e2e-Lauf (`test/e2e-paper.mjs`): PDF entsteht, Seitenzahl,
  Literatur aufgelöst, keine Warnungen „undefined reference“. Vergleich mit einer lokalen TeX-Live-Übersetzung (Text per
  `pdftotext` gleich).
- **BibTeX:** Parser gegen schwierige Einträge (Umlaute, `{}`-Schutz, `@string`, Kommentare); DOI-Abruf mit
  aufgezeichneter Antwort, ohne Netz.
- **Bilder:** SVG→PDF ergibt gültiges PDF, das pdfLaTeX einbindet; dpi-Berechnung.
- **Doku-Beispiele** wie bisher als ausführbare Tests (`docs/paper-editor.md`).

## 12. Offene Fragen an Klaus (beantwortet am 16.12.2026)

**Entscheidungen von Klaus (16.12.2026, 23:36)** – sie gehen den Vorschlägen oben vor:

| Nr. | Entscheidung |
|---|---|
| 1 | Die Vorlage `Latex_Template_2027.zip` liegt in `C:\repos\matperfekt` (ungetrackt). Ihre `Readme.txt` erlaubt die Weitergabe nicht ausdrücklich, darum liefert MatPerfekt sie **nicht** mit: Man lädt die ZIP beim ersten Paper selbst (Import-Dialog), der Browser behält sie danach. |
| 2 | Paper zuerst **Deutsch** (`ngerman`, Vorgabe der Vorlage); Englisch später. |
| 3 | **WYSIWYG-Nähe genügt**: Inhalt „wie Word“ links, echte Seiten als PDF rechts; kein eigener Setzer im Editor. |
| 4 | Profilmechanismus, umgesetzt wird **nur AALE 2027**. |
| 5 | Fertiges Paketbündel nur für die AALE-Vorlage (offline), **fehlende Pakete lädt der eigene Server** auf liebler.iui.hs-osnabrueck.de nach (Siglum-Paketproxy hinter nginx; Klaus richtet ihn mit dem Deploy-Skript ein). |
| 6 | **BibTeX vereinfacht:** vorerst nur fertige BibTeX-Einträge einfügen (aus Scholar, IEEE, Zotero …), Zitieren per Auswahlliste. Kein DOI-Import, keine Eingabeformulare. |
| 7 | Engine **Siglum (MIT)**, keine AGPL-Teile. |
| 8 | MatPerfekt-Grafiken als **Vektor-PDF in Browser-Schrift** (E1) genügen; kein PGF/TikZ (E2 entfällt). |
| 9 | Kein gemeinsames Bearbeiten: Austausch über Projektordner, Git oder ZIP. |
| 10 | Reihenfolge: **direkt auf WYSIWYG hinarbeiten.** B1 nur so weit, wie die PDF-Vorschau für den Editor nötig ist, dann B2/B3, danach B4 (vereinfacht), B5, B6, E1. |

Die ursprünglichen Fragen:

1. **AALE-Vorlage:** Die `Latex_Template_2027.zip` ließ sich aus der Cloud-Umgebung nicht laden (vfaale.de gesperrt).
   Kannst du sie in den Projektordner oder nach `C:\repos\matperfekt\` (ungetrackt) legen, oder den Host freigeben? Erst
   damit lassen sich Klasse, Titelei, Zitierstil, Spaltenzahl und die Lizenzangaben der `Readme.txt` festlegen. Darf
   die Vorlage mit MatPerfekt ausgeliefert werden, oder soll man sie beim ersten Paper selbst hochladen?
2. **Sprache der Paper:** Deutsch, Englisch oder beides (Silbentrennung `babel`, Bezeichnungen „Bild“/„Abbildung“/„Fig.“
   kommen aus der Vorlage)?
3. **Umfang WYSIWYG:** Reicht „Inhalt wie Word links, echte Seiten als PDF rechts“ (Vorschlag), oder möchtest du direkt
   in der Seitenansicht tippen (deutlich aufwendiger, wäre ein eigener Setzer)?
4. **Nur AALE oder gleich mehrere Vorlagen?** Vorschlag: Profilmechanismus von Anfang an, aber nur AALE 2027 umsetzen.
5. **Paketserver:** Fertiges Bündel nur für die AALE-Vorlage plus Nachladen fehlender Pakete von einem eigenen Server
   auf liebler.iui.hs-osnabrueck.de – einverstanden? Oder ganz ohne Nachladen (dann nur Pakete aus dem Bündel)?
6. **Literatur:** Nutzt du Zotero/Citavi/JabRef? Dann wäre ein Import von dort sinnvoller als eigene Formulare.
7. **Lizenz der Engine:** Siglum (MIT) als Favorit; texlyre-busytex wäre AGPL-3.0. Einverstanden, AGPL-Teile zu meiden?
8. **MatPerfekt-Grafiken:** Ist dir die Paper-Schrift in Diagrammen (Stufe E2, PGF/TikZ) wichtig, oder reicht
   Vektor-PDF in Browser-Schrift (E1)?
9. **Mehrere Autoren:** Soll ein Paper von mehreren Personen gleichzeitig bearbeitet werden (dann bräuchte es doch einen
   Server oder Git), oder reicht Austausch über Projektordner/Git/ZIP?
10. **Reihenfolge:** Soll B1 (Quelltext + Vorschau, offline) zuerst kommen, damit du schon für die Frist 10.01.2027
    damit arbeiten kannst, oder lieber direkt auf WYSIWYG hinarbeiten?

## Quellen

- VfAALE: [Hinweise für Autoren und Gutachter](https://www.vfaale.de/AALE/Hinweise-fuer-Autoren-und-Gutachter/),
  [AALE 2027](https://www.vfaale.de/AALE/AALE-2027/), [Tagungsband AALE 2026 (Qucosa)](https://htwk-leipzig.qucosa.de/en/recherche/landing-page/https%3A%2F%2Fhtwk-leipzig.qucosa.de%2Fapi%2Fqucosa%253A102371%2Fmets/)
- Engines: [Siglum / @siglum/engine](https://github.com/SiglumProject/siglum), [texlyre-busytex](https://texlyre.github.io/texlyre-busytex),
  [TeXlyre Blog (Engine-Wechsel auf TeX Live 2026)](https://texlyre.github.io/blog), [busytex](https://github.com/busytex/busytex),
  [SwiftLaTeX](https://github.com/SwiftLaTeX/SwiftLaTeX)
- Editor/Bibliotheken (Versionen und Lizenzen laut npm, 16.12.2026): @tiptap/core 3.35 (MIT), prosemirror-model 1.25 (MIT),
  @unified-latex 1.8 (MIT), @retorquere/bibtex-parser 14.0 (ISC), @citation-js/core 0.9 (MIT), mathlive 0.111 (MIT),
  katex 0.19 (MIT), pdfjs-dist 6.5 (Apache-2.0); citeproc-js (CPAL/AGPL) wird nicht gebraucht, da bibtex8 setzt.
