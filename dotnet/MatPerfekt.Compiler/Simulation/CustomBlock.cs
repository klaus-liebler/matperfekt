// Eigene C#-Blöcke ("cs:" + Typname) rechnen direkt im Simulationskern, ohne Umweg über JavaScript.
using MatPerfekt.Compiler;

namespace MatPerfekt.Simulation;

public sealed class CustomBlock(Compiler.BlockType type) : SimBlock
{
    public const string Prefix = "cs:";
    private BlockInstance? inst;
    private double[] u = [], x = [];

    /// <summary>Löst "cs:Typ" mit den zuletzt kompilierten Blöcken auf.</summary>
    public static Func<string, SimBlock?> Resolver(BlockCompiler compiler) => name =>
        name.StartsWith(Prefix) && compiler.Types.TryGetValue(name[Prefix.Length..], out var t) ? new CustomBlock(t) : null;

    public override int Inputs(Resolved r) => type.Info.Inputs.Length;
    public override int Outputs(Resolved r) => type.Info.Outputs.Length;
    public override int States(Resolved r) => type.Info.States;
    public override bool Feedthrough(Resolved r) => type.Info.DirectFeedthrough;

    public override void Init(Ctx c)
    {
        inst = new BlockInstance(type);
        foreach (var q in type.Info.Params) inst.SetParam(q.Name, c.R.TryGet(q.Name, out var v) ? v : q.Default);
        var x0 = inst.Init();
        for (var i = 0; i < x0.Length && i < c.X.Length; i++) c.X[i] = x0[i];
        u = new double[c.U.Length];
        x = new double[c.X.Length];
    }

    /// <summary>Neue Parameterwerte (herausgeführter Parameter am Eingang, Tune)</summary>
    public override void Bind(Resolved r)
    {
        if (inst is null) return;
        foreach (var q in type.Info.Params) if (r.TryGet(q.Name, out var v)) inst.SetParam(q.Name, v);
    }

    private void Load(Ctx c)
    {
        c.U.CopyTo(u, 0);
        c.X.CopyTo(x);
    }

    public override void Output(Ctx c)
    {
        Load(c);
        var y = inst!.Output(c.T, u, x);
        for (var i = 0; i < c.Y.Length && i < y.Length; i++) c.Y[i] = y[i];
    }

    public override void Derivative(Ctx c)
    {
        if (x.Length == 0) return;
        Load(c);
        var dx = inst!.Derivative(c.T, u, x);
        var d = c.Dx;
        for (var i = 0; i < d.Length && i < dx.Length; i++) d[i] = dx[i];
    }
}
