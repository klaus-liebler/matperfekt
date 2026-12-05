Längere Rechnungen schreibst du in ein **Skript** (`.cs`). Die Lektion hat dir eine Datei angelegt und geöffnet.
**F5** führt das ganze Skript aus. Die Variablen landen danach im Workspace, wie bei einem MATLAB-Skript.

Im Skript gilt C# streng: Jede Anweisung endet mit `;`, und eine neue Variable braucht einen Typ (`double`, `int`, `string`)
oder `var`, wenn sich der Typ aus dem Wert ergibt.

```cs
double r = 0.5;          // Kommazahl
int n = 3;               // ganze Zahl
var name = "Regler";     // Typ ergibt sich: string
```

Mathematische Funktionen und Konstanten wie `Sin`, `Sqrt`, `Exp` und `PI` stehen ohne Vorsilbe zur Verfügung.
`Print(...)` gibt etwas im Command Window aus, wie `disp` in MATLAB.
