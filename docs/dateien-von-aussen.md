# Dateien, die andere Programme ändern

Stand 17.12.2026 (Klaus: Papers gemeinsam mit Claude weiterentwickeln, das die `.tex`- und `.bib`-Dateien auf der Platte
ändert). MatPerfekt erkennt Änderungen an Dateien im offenen Projektordner und lädt sie neu, für alle Dokumentarten:
Modell, Skript, C#-Blöcke, Plot-Stil, CAN-Messung, Schaltung, Schaltplan, LaTeX mit Literatur, dazu Bilder und Daten in
der Dateiliste.

## Erkennen

- Chrome und Edge mit `FileSystemObserver`: Der Browser meldet Änderungen im Ordner, MatPerfekt prüft sofort (und zur
  Sicherheit alle 10 s).
- Sonst: alle 2 s, solange der Tab sichtbar ist, Größe und Änderungszeit der offenen Dateien; sofort, wenn das Fenster den
  Fokus zurückbekommt. Die Dateiliste wird dabei mit abgeglichen.
- Eigenes Speichern löst nichts aus: MatPerfekt sperrt die Datei für die Prüfung, solange es selbst schreibt, und merkt sich
  danach den neuen Stand. Ein Inhalt gleich dem zuletzt gelesenen oder geschriebenen gilt ohnehin nicht als Änderung.

## Verhalten

| Lage | Was passiert |
|---|---|
| Datei geändert, im Tab nichts ungespeichert | Neu geladen, Hinweis „Von außen geändert – neu geladen“. Texte (Monaco) als ein Schritt zum Rückgängigmachen, Schreibmarke und Bildlage bleiben; Modelle und Schaltpläne als ein Schritt im Verlauf. Beim LaTeX-Paper bleibt die Bildlage in „Bearbeiten“, und das PDF wird neu übersetzt. |
| Simulation, Echtzeit-/Hardwarelauf oder CAN-Messung mit dem Dokument läuft | Nicht abbrechen: Hinweis „neu laden nach Ende des Laufs“, danach neu geladen. |
| Im Tab gibt es ungespeicherte Änderungen | Leiste unten rechts: **Neu laden** (Datei übernehmen), **Meine Fassung behalten** (Speichern überschreibt dann ohne Rückfrage), **Vergleichen** (im ganzen Arbeitsbereich, siehe unten). |
| Neue oder gelöschte Datei | Die Dateiliste zieht nach (z. B. ein neues Bild). Ist eine offene Datei gelöscht, bleibt der Tab offen; Speichern legt sie neu an. |
| Bild, `werte.tex` oder andere Datei im Ordner eines offenen Papers geändert | Bilder und Werte in „Bearbeiten“ neu, PDF neu übersetzt. |

## Vergleichen

Links steht die Datei, rechts die eigene Fassung; die rechte Seite ist zugleich das Ergebnis und lässt sich bearbeiten.
Unterschiede sind hervorgehoben, gleiche Zeilen stehen auf gleicher Höhe, beide Seiten rollen gemeinsam. Zwischen den
Hälften stehen je Unterschied drei Knöpfe, dieselben für den gewählten Unterschied in der Leiste oben:

- **→ Von links übernehmen**: die Fassung aus der Datei
- **← Von rechts übernehmen**: die eigene Fassung bleibt
- **⇄ Beides übernehmen und anpassen**: erst links, dann rechts, danach rechts markiert zum Bearbeiten

Übernommenes verschwindet aus der Liste der Unterschiede. **Rückgängig** (Strg+Z) nimmt Übernahmen und Eingaben zurück.
**Ergebnis übernehmen** legt die rechte Seite in den Tab, auch wenn noch Unterschiede offen sind; Strg+S übernimmt und
speichert. **Abbrechen** ändert nichts. Der Vergleich gehört zum Tab und wartet, solange ein anderer vorn ist. Ändert sich die
Datei währenddessen erneut, steht links der neue Stand, die rechte Seite bleibt.

Von Hand: **Neu laden** im Reiter Start oder ⟳ an der offenen Datei in der Dateiliste liest die Datei neu (fragt bei
ungespeicherten Änderungen).

## Umsetzung und Tests

`web/src/project/watch.ts` (Wächter), `web/src/project/external-bar.ts` (Leiste),
`web/src/project/compare-view.ts` und `compare-text.ts` (Vergleich), Anbindung in `web/src/app.ts`
und den Apps (`reloaded`, `busyWith`). Tests: `web/test/file-watch.test.ts` und `compare-text.test.ts` (Vitest), `web/test/e2e-reload.mjs` (Skript,
Modell, Schaltplan, Dateiliste mit echten Dateiänderungen) und die letzten Schritte in `web/test/e2e-paper.mjs`
(`paper.tex`, `literatur.bib`, neues Bild).
