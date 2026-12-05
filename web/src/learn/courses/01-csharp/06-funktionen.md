Eine anonyme Funktion (`@(x) …` in MATLAB) heißt in C# **Lambda**. Sie wird in einer Variablen mit dem Typ
`Func<Eingang, Ergebnis>` gespeichert:

```cs
Func<double, double> f = x => x * x - 2;        // MATLAB: f = @(x) x.^2 - 2
Func<double, double, double> g = (a, b) => a * b;
double y = f(3);
```

Lambdas kannst du an andere Funktionen übergeben, zum Beispiel an `Map`, das eine Funktion auf jedes Element anwendet:
`t.Map(x => Sin(x))` entspricht `sin(t)` in MATLAB.

> Eine Variable mit `Func` bleibt im Workspace erhalten. Lokale Funktionen (`double F(double x) => …;`) gelten nur in ihrem Skript.
