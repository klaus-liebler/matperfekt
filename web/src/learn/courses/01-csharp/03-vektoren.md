Ein Vektor ist in C# ein Feld aus Zahlen: `double[]`. Der wichtigste Unterschied zu MATLAB:
**Indizes beginnen bei 0** und stehen in eckigen Klammern.

| MATLAB | MatPerfekt |
|---|---|
| `v = [4 8 15]` | `double[] v = [4, 8, 15];` |
| `v(1)` | `v[0]` |
| `v(end)` | `v[^1]` |
| `numel(v)` | `v.Length` |
| `linspace(0, 1, 11)` | `Linspace(0, 1, 11)` |
| `0:0.1:1` | `Arange(0, 1, 0.1)` |

Die Elemente werden mit Komma getrennt. Ein Leerzeichen allein reicht in C# nicht.
