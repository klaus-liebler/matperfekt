export const sampleCs = `// MatPerfekt – eigene Blöcke in C#
// "Kompilieren" übersetzt diesen Code mit Roslyn direkt im Browser (WebAssembly).
// Jede Klasse mit [Block] erscheint danach links in der Bibliothek und ist im Diagramm nutzbar.
//
//   [Input] / [Output]   Ports (double, in Deklarationsreihenfolge)
//   [Param]              Parameter, Initialwert = Standardwert, Tunable = im Betrieb verstellbar
//   [State] / [Derivative]  kontinuierlicher Zustand und seine Ableitung (paarweise)
// System.Math ist statisch importiert: Sin, Clamp, Exp, PI …

[Block("Sättigung", Category = "Mathematik")]
public sealed class Saturation : Block
{
    [Input]  public double U;
    [Output] public double Y;

    [Param(Tunable = true)] public double Min = -0.5;
    [Param(Tunable = true)] public double Max =  0.5;

    public override void Output(double t) => Y = Clamp(U, Min, Max);
}

[Block("PT2", Category = "Kontinuierlich", DirectFeedthrough = false)]
public sealed class Pt2 : Block
{
    [Input]  public double U;
    [Output] public double Y;

    [State] public double X1, X2;
    [Derivative] public double DX1, DX2;

    [Param(Tunable = true)] public double K = 1, D = 0.3, W0 = 6.28;

    public override void Output(double t) => Y = X1;

    public override void Derivative(double t)
    {
        DX1 = X2;
        DX2 = W0 * W0 * (K * U - X1) - 2 * D * W0 * X2;
    }
}
`;
