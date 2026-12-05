// Messwerte mit Rauschen durch ein Polynom annähern (Polyfit, Polyval)

var zufall = new Random(1);
var x = Linspace(0, 5, 40);
var messung = x.Map(v => 0.5 * v * v - 2 * v + 1 + 0.4 * (zufall.NextDouble() - 0.5));

var p = Polyfit(x, messung, 2);
Print("Koeffizienten (erwartet etwa 0.5, -2, 1):"); Print(p);
Print("Nullstellen:"); Print(Roots(p));

Figure("Ausgleichspolynom");
Plot(x, messung, "Messung", "x");
Plot(x, x.Map(v => Polyval(p, v)), "Polynom 2. Grades");
XLabel("x"); YLabel("y");
