// Block „Fuzzy-Regler“ (Mamdani, wie der Fuzzy Logic Controller aus der Fuzzy Logic Toolbox): Regler als Text im Block,
// dasselbe Format wie Fis.ToText() im Skript. Je „input“-Zeile ein Eingang, je „output“-Zeile ein Ausgang, in der
// Reihenfolge der Zeilen. Ohne Gedächtnis: der Ausgang hängt nur vom aktuellen Eingang ab (Durchgriff).
// Beispiel:
//   input e [-1 1]
//     N trimf [-2 -1 0]
//     Z trimf [-1 0 1]
//     P trimf [0 1 2]
//   output u [-1 1]
//     N trimf [-2 -1 0]
//     Z trimf [-1 0 1]
//     P trimf [0 1 2]
//   if e is N then u is N
//   if e is Z then u is Z
//   if e is P then u is P
using System.Text.RegularExpressions;
using MatPerfekt.Numerics;

namespace MatPerfekt.Simulation;

internal sealed class FuzzyBlock : SimBlock
{
    private const string Key = "Regler";
    private static readonly Dictionary<string, FuzzySystem> Cache = new();
    private FuzzySystem? fis;
    private double[] x = [];

    /// <summary>Übersetzter Regler (je Text einmal); Fehler mit Zeilennummer</summary>
    internal static FuzzySystem Get(string text)
    {
        lock (Cache)
        {
            if (Cache.TryGetValue(text, out var f)) return f;
            try { f = FuzzySystem.Parse(text); }
            catch (ArgumentException e) { throw new Exception(e.Message); }
            if (Cache.Count > 64) Cache.Clear();
            return Cache[text] = f;
        }
    }

    /// <summary>Zahl der „input“- bzw. „output“-Zeilen, auch wenn der übrige Text noch Fehler hat (Ports bleiben stabil)</summary>
    private static int Count(Resolved r, string kind, int min)
    {
        r.S.TryGetValue(Key, out var text);
        var n = Regex.Matches(text ?? "", $@"^\s*{kind}\s+\S", RegexOptions.Multiline | RegexOptions.IgnoreCase).Count;
        return Math.Clamp(n, min, 16);
    }

    public override int Inputs(Resolved r) => Count(r, "input", 1);
    public override int Outputs(Resolved r) => Count(r, "output", 1);
    public override bool Feedthrough(Resolved r) => true;

    public override void Init(Ctx c)
    {
        fis = Get(c.S(Key));
        if (fis.Inputs.Count != c.U.Length || fis.Outputs.Count != c.Y.Length)
            throw new Exception($"Fuzzy-Regler: {fis.Inputs.Count} Eingänge und {fis.Outputs.Count} Ausgänge im Text, der Block hat {c.U.Length} und {c.Y.Length}");
        x = new double[c.U.Length];
    }

    public override void Output(Ctx c)
    {
        Array.Copy(c.U, x, x.Length);
        var y = fis!.Eval(x);
        for (int i = 0; i < y.Length; i++) c.Y[i] = y[i];
    }
}
