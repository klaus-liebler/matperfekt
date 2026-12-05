// Matrizen, Gleichungssysteme, Eigenwerte, Matrix-Exponentialfunktion

Matrix A = [[0, 1], [-2, -3]];
Matrix b = [[1], [2]];

Print("A ="); Print(A);
Print("Lösung von A*x = b:"); Print(Solve(A, b));
Print($"Determinante: {Det(A)}");
Print("Eigenwerte:"); Print(Eig(A));
Print("Inverse:"); Print(Inv(A));

// expm(A·t) löst x' = A·x. Für t = 1 s:
Print("expm(A) ="); Print(Expm(A));

// Verlauf aus der Anfangslage x0 = [1; 0]
Matrix x0 = [[1], [0]];
var t = Linspace(0, 6, 200);
var lage = t.Map(z => (Expm(A * z) * x0)[0, 0]);
var tempo = t.Map(z => (Expm(A * z) * x0)[1, 0]);
Figure("x' = A·x");
Plot(t, lage, "Lage");
Plot(t, tempo, "Geschwindigkeit");
XLabel("t in s");
