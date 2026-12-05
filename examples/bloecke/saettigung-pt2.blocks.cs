// Eigene Blöcke in C#. "Kompilieren" (Strg+B) übersetzt sie im Browser,
// danach stehen sie in der Blockpalette jedes Modells.

[Block("Sättigung", Category = "Mathematik")]
public sealed class Saettigung : Block
{
    [Input]  public double U;
    [Output] public double Y;

    [Param(Tunable = true)] public double Min = -1;
    [Param(Tunable = true)] public double Max = 1;

    public override void Output(double t) => Y = Clamp(U, Min, Max);
}

// K·w0² / (s² + 2·D·w0·s + w0²)
[Block("PT2", Category = "Kontinuierlich", DirectFeedthrough = false)]
public sealed class Pt2 : Block
{
    [Input]  public double U;
    [Output] public double Y;

    [State] public double X1, X2;
    [Derivative] public double DX1, DX2;

    [Param(Tunable = true)] public double K = 1, D = 0.3, W0 = 2;

    public override void Output(double t) => Y = X1;

    public override void Derivative(double t)
    {
        DX1 = X2;
        DX2 = W0 * W0 * (K * U - X1) - 2 * D * W0 * X2;
    }
}
