Für Matrizen gibt es den Typ `Matrix`. Eine Matrix schreibst du zeilenweise als Liste von Zeilen:

```cs
Matrix A = [[1, 2], [3, 4]];   // MATLAB: A = [1 2; 3 4]
Matrix s = [[1], [2]];         // Spaltenvektor, MATLAB: [1; 2]
```

| MATLAB | MatPerfekt |
|---|---|
| `A'` | `A.T` |
| `A * B`, `A .* B` | `A * B`, `A.Times(B)` |
| `A \ b` | `Solve(A, b)` |
| `inv(A)`, `det(A)`, `eig(A)` | `Inv(A)`, `Det(A)`, `Eig(A)` |
| `A(1, 2)` | `A[0, 1]` |

Gerechnet wird mit der Bibliothek Math.NET Numerics. `Solve` löst auch überbestimmte Systeme, dann im Sinne kleinster Quadrate.
