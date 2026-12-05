Diagramme zeichnest du fast wie in MATLAB. `Plot` hängt eine Kurve an das aktuelle Diagramm an, ein `hold on` braucht es nicht.
Die Diagramme erscheinen unten im Reiter **Diagramme**.

| MATLAB | MatPerfekt |
|---|---|
| `figure` | `Figure()` |
| `plot(t, y, 'DisplayName', 'y')` | `Plot(t, y, "y")` |
| `subplot(2, 1, 1)` | `Subplot(2, 1, 1)` |
| `title`, `xlabel`, `ylabel` | `Title`, `XLabel`, `YLabel` |
| `semilogx` | `Semilogx` |

Texte stehen in C# in doppelten Anführungszeichen: `"Zeit in s"`.
