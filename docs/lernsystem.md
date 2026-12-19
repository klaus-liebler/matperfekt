# Lernsystem: Kurse mit automatischer Prüfung

MatPerfekt hat ein eingebautes Lernsystem. Gelernt wird am echten Werkzeug: Die Lektion steht rechts im **Lernpanel**,
gearbeitet wird im Skript-Editor, im Command Window und im Modelleditor. **Prüfen** sieht nach, ob die Aufgabe gelöst ist,
und sagt bei Fehlern genau, was noch fehlt. Dazu gibt es je Aufgabe einen **Hinweis** und eine **Musterlösung**, die sich
auch übernehmen und ausführen lässt.

- App **Lernen** (Reiter Apps, Gruppe Lernen; seit 17.12.2026 statt eines eigenen Reiters): Kursübersicht, die Kurse
  mit Fortschritt, Regelungstechnik- und Automatisierungstechnik-Labor, Lernpanel ein/aus, eigene Kurse neu laden, Fortschritt exportieren und
  importieren. Das Startfenster bietet die Labore und die Lernprogramme weiterhin direkt an.
- Der Fortschritt steht im Browser (`localStorage`, Schlüssel `matperfekt.lernen`). Der Export (`lernfortschritt.json`)
  dient zum Rechnerwechsel oder als Nachweis.
- Lektionen mit Arbeitsdatei legen sie im offenen Projekt unter `Lernen/<kurs>/<lektion>.cs` bzw. `.mpm.json` an.
  Dafür muss ein Ordner offen sein. Eine vorhandene Datei wird nur geöffnet, nicht überschrieben.

Quelltext: `web/src/learn/` (Prüfungen in `checks.ts`, Kursformat in `course.ts`, Panel in `learn-panel.ts`).
Eingebaute Kurse: `web/src/learn/courses/`. Tests: `web/test/learn.test.ts` (Prüfungen, Format, Markdown) und
`web/test/e2e-learn.mjs`, das jede Lektion jedes Kurses mit der Musterlösung löst und alle Prüfungen grün erwartet.

## Eingebaute Kurse

| Kurs | Inhalt |
|---|---|
| C# für MATLAB-Umsteiger | Command Window, Skripte, Vektoren (Index ab 0), Matrizen, Schleifen, Lambdas, Diagramme |
| Regelungstechnik im Skript | Übertragungsfunktionen, Sprungantwort und StepInfo, Pole und Hurwitz, Bode und Margin, Regelkreis mit P- und PI-Regler, Diskretisierung mit C2d |
| Einstieg Modelleditor | Blöcke einfügen und verbinden, Parameter und Stoppzeit, PT1 und Zeitkonstante, To Workspace, erster Regelkreis, Übertragungsfunktion, Begrenzung |
| Regelkreis & PID mit Lehrstrecken | Schwebekörper (Küpfmüller: Totzeit + PT1, PTn aus T_E/T_B), P-Regler und Stabilitätsgrenze, PI-Regler nach Chien/Hrones/Reswick mit Workspace-Variablen, Stellgrößenbegrenzung und Anti-Windup, Füllstand mit Kennlinie und Füllstandsregelung |
| ESP32: Modelle auf dem Gerät | Hardware-Blöcke mit Testwerten, Blinken, Regler mit Sensor und PWM-Ausgang, Schrittweite fürs Gerät; Schritte am Board und Monitor & Tune freiwillig |

## Eigene Kurse

Lehrende legen im Projektordner `kurse/<name>/kurs.json` an, die Texte als Markdown daneben. Nach **Lernen → Kurse neu
laden** erscheint der Kurs in der Übersicht. Fehler im Kurs (fehlende Datei, doppelte ID, Aufgabe ohne Prüfung) stehen
mit Ort in der Kursübersicht.

```json
{
  "id": "pt1-labor",
  "title": "Labor: PT1-Strecke",
  "description": "Kurzbeschreibung für die Übersicht",
  "order": 10,
  "lessons": [
    {
      "id": "sprung",
      "title": "Sprungantwort",
      "text": "01-sprung.md",
      "start": { "kind": "model", "from": "start.json" },
      "tasks": [
        {
          "id": "aufbau",
          "text": "Verbinde einen Sprung mit einem PT1 (K = 2, T = 0.5) und einem Scope.",
          "hint": "Blöcke aus der Bibliothek ziehen, Ausgang auf Eingang ziehen.",
          "solution": { "model": { "blocks": [
            { "id": "Sprung", "type": "Step", "params": { "Zeit": 0 } },
            { "id": "PT1", "type": "PT1", "params": { "K": 2, "T": 0.5 } },
            { "id": "Scope", "type": "Scope", "params": {} } ],
            "lines": [ { "from": { "block": "Sprung", "port": 0 }, "to": { "block": "PT1", "port": 0 } },
                       { "from": { "block": "PT1", "port": 0 }, "to": { "block": "Scope", "port": 0 } } ] } },
          "checks": [
            { "block": "PT1", "params": { "K": 2, "T": 0.5 } },
            { "line": { "from": "Step", "to": "PT1" } },
            { "signal": "PT1", "final": 2, "tol": 0.01, "message": "Der Endwert sollte K = 2 sein." }
          ]
        }
      ]
    }
  ]
}
```

- `text`: Dateiname einer `.md`-Datei des Kurses oder der Text selbst. Markdown: Überschriften, Absätze, Listen, Tabellen,
  Code (```` ``` ````), Hinweise (`>`), **fett**, *kursiv*, `Code`, Links mit `https://`. HTML bleibt Text.
- `start` (optional): Arbeitsdatei, `kind` ist `script` oder `model`; Inhalt aus `content` (Text bzw. Modell-Objekt mit
  `blocks`, `lines`, `stopTime`, `step`) oder aus der Kursdatei `from`.
- `solution`: `command` (Befehle im Command Window, eine Zeile je Befehl), `script` (ersetzt den Text der Arbeitsdatei und
  führt das Skript aus) oder `model` (ersetzt den Inhalt des offenen Modells; Blöcke ohne `x`/`y` werden angeordnet).
  Die Ports in `lines` zählen hier ab 0 wie in der Modelldatei.
- `optional: true`: Aufgabe zählt nicht für den Abschluss (z. B. Schritte am echten Board). Sie braucht keine Musterlösung.
- `message` an jeder Prüfung ersetzt die eingebaute Fehlermeldung.

### Prüfungen

Zahlen vergleichen relativ: |ist − soll| ≤ tol · max(1, |soll|), Standard `tol` 1e-6 (bei Signalen 1e-3).
Blöcke werden über ihren Namen, ihren Typ (`PT1`) oder den Namen in der Bibliothek (`Sprung`) gefunden.
Ein- und Ausgänge zählen in Prüfungen ab 1, wie im Editor angezeigt.

| Prüfung | Bedeutung |
|---|---|
| `{ "var": "x", "value": 3, "size": "2×2", "type": "Matrix", "tol": 1e-6 }` | Variable im Workspace, optional mit Wert (Zahl oder Vektor), Größe und Typ wie in der Workspace-Tabelle |
| `{ "expr": "Norm(A * x - b)", "max": 1e-9 }` | Beliebiger C#-Ausdruck im Workspace; `value`, `min`, `max`. `bool` zählt als 1/0. Wie in Blockparametern ist `^` die Potenz: statt `v[^1]` also `v[v.Length - 1]`. Für Sonderfälle: `"expr": "((Func<bool>)(() => { … }))()"` |
| `{ "output": "Fläche:" }`, `{ "outputMatch": "^x = 3$" }` | Command Window enthält den Text bzw. eine Zeile passt zum regulären Ausdruck |
| `{ "source": "\\bfor\\s*\\(" }`, `"absent": true` | Das offene Skript enthält (nicht) den regulären Ausdruck |
| `{ "figure": { "subplots": 2, "series": 2, "title": "*", "xlabel": "t", "ylabel": "*", "xscale": "log" } }` | Ein Diagrammfenster mit mindestens so vielen Teildiagrammen und Kurven; Beschriftung enthält den Text, `"*"`: irgendeine |
| `{ "block": "PID", "count": 1, "params": { "Kp": 2 } }` | Block im Modell (mindestens `count`), Parameter berechnet (auch Ausdrücke mit Workspace-Variablen) |
| `{ "line": { "from": "PT1", "to": "Summe", "input": 2, "output": 1 } }` | Leitung zwischen zwei Blöcken |
| `{ "connected": true }` | Kein Eingang offen (Scopes ausgenommen) |
| `{ "setting": "stopTime", "value": 5 }` | Simulationseinstellung `stopTime`, `step` oder `solver` |
| `{ "signal": "PT1", "port": 1, "at": 2, "value": 0.86, "final": 1, "overshoot": { "max": 10 }, "min": 0, "max": 1.2, "tol": 0.01 }` | Signal am Ausgang des Blocks nach der Simulation (bei Senken wie Scope: das Signal am Eingang 1). Überschwingen in % bezogen auf den Endwert oder `overshoot.reference` |
| `{ "device": true }` | Das Modell lässt sich für das ESP32-Gerät übersetzen (ohne Board prüfbar) |
| `{ "board": true }` | Ein Board ist über WebUSB verbunden. Nur für freiwillige Aufgaben (`"optional": true`) gedacht |
