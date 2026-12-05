Schleifen und Bedingungen sehen in C# etwas anders aus: Die Bedingung steht in runden Klammern, der Block in
geschweiften. Ein einzelner Befehl braucht keine Klammern.

```cs
for (int k = 1; k <= 10; k++)   // MATLAB: for k = 1:10
{
    if (k % 2 == 0)             // MATLAB: if mod(k, 2) == 0
        Print(k);
}
```

| MATLAB | MatPerfekt |
|---|---|
| `~=` | `!=` |
| `&&`, `\|\|`, `~` | `&&`, `\|\|`, `!` |
| `while x > 1 … end` | `while (x > 1) { … }` |
| `s = s + k` | `s += k` |

Für Rechnungen auf ganzen Vektoren ist eine Schleife oft gar nicht nötig: `Sum(v)`, `Max(v)`, `Mean(v)`.
