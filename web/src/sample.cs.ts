export const sampleCs = `// MatPerfekt – eigener Block in C# (Vorschau der geplanten API)
// Im nächsten Schritt kompiliert Roslyn diesen Code direkt im Browser (WebAssembly)
// und der Block erscheint in der Bibliothek links.
using MatPerfekt.Blocks;

[Block("Sättigung", Category = "Mathematik")]
public sealed class Saturation : Block
{
    [Input]  public double U;
    [Output] public double Y;

    [Param(Tunable = true)] public double Min = -1.0;
    [Param(Tunable = true)] public double Max =  1.0;

    public override void Output(double t) => Y = Math.Clamp(U, Min, Max);
}

// Skript-Ebene (statt MATLAB-Skript): Modell bauen, simulieren, auswerten
var model = Model.Load("Regelkreis");
model["PID3"].Params["Kp"] = 4.0;
var result = model.Simulate(stopTime: 10, step: 0.01);
Plot(result.Time, result["PT14"]);
`;
