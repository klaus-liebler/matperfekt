// Fuzzy-Regler nach Mamdani wie mamfis/evalfis der Fuzzy Logic Toolbox: Eingänge und Ausgänge mit
// Zugehörigkeitsfunktionen, Regeln als Text, Auswerten, Zugehörigkeitsfunktionen und Kennfeld zeichnen.
// Rechenkern FuzzySystem (gemeinsam mit dem Block „Fuzzy-Regler“, dessen Text dasselbe Format hat wie ToText()).
#nullable disable
using System;
using System.Linq;
using MatPerfekt.Numerics;

namespace MatPerfekt.Scripting
{
    /// <summary>
    /// Fuzzy-Regler nach Mamdani, wie mamfis. Aufbau Schritt für Schritt (AddInput, AddMF, AddRule) oder als Text
    /// (Fis.Parse, dasselbe Format wie im Block „Fuzzy-Regler“). Eingänge außerhalb ihres Bereichs zählen als Bereichsgrenze.
    /// </summary>
    public sealed class Fis
    {
        internal readonly FuzzySystem Core;
        private Fis(FuzzySystem core) { Core = core; }

        /// <summary>Leerer Mamdani-Regler (min/max, Implikation min, Aggregation max, Schwerpunkt)</summary>
        public Fis(string name = "fis") : this(new FuzzySystem { Name = string.IsNullOrWhiteSpace(name) ? "fis" : name.Trim() }) { }

        /// <summary>Regler aus Text: Zeilen „input e [-1 1]“, eingerückt „N trimf [-1 -1 0]“, „output …“, „if e is N then u is NB“</summary>
        public static Fis Parse(string text) => new(FuzzySystem.Parse(text));

        /// <summary>Der Regler als Text, so wie ihn Parse und der Block „Fuzzy-Regler“ lesen</summary>
        public string ToText() => Core.ToText();

        public string Name { get => Core.Name; set => Core.Name = string.IsNullOrWhiteSpace(value) ? "fis" : value.Trim(); }
        /// <summary>"min" oder "prod"</summary>
        public string AndMethod { get => Core.And; set => Core.And = Method(value, FuzzySystem.AndMethods, nameof(AndMethod)); }
        /// <summary>"max" oder "probor"</summary>
        public string OrMethod { get => Core.Or; set => Core.Or = Method(value, FuzzySystem.OrMethods, nameof(OrMethod)); }
        /// <summary>"min" (abschneiden) oder "prod" (skalieren)</summary>
        public string ImplicationMethod { get => Core.Implication; set => Core.Implication = Method(value, FuzzySystem.ImplicationMethods, nameof(ImplicationMethod)); }
        /// <summary>"max", "sum" oder "probor"</summary>
        public string AggregationMethod { get => Core.Aggregation; set => Core.Aggregation = Method(value, FuzzySystem.AggregationMethods, nameof(AggregationMethod)); }
        /// <summary>"centroid" (Schwerpunkt), "bisector", "mom", "som" oder "lom"</summary>
        public string DefuzzificationMethod { get => Core.Defuzz; set => Core.Defuzz = Method(value, FuzzySystem.DefuzzMethods, nameof(DefuzzificationMethod)); }
        /// <summary>Stützstellen je Ausgang beim Defuzzifizieren (Vorgabe 101 wie in evalfis)</summary>
        public int NumSamplePoints
        {
            get => Core.Samples;
            set => Core.Samples = value >= 3 ? value : throw new ArgumentException("NumSamplePoints: mindestens 3");
        }

        public string[] Inputs => Core.Inputs.Select(v => v.Name).ToArray();
        public string[] Outputs => Core.Outputs.Select(v => v.Name).ToArray();
        /// <summary>Die Regeln als Text („if e is N and de is P then u is Z“)</summary>
        public string[] Rules => Core.Rules.Select(Core.RuleText).ToArray();
        /// <summary>Namen der Zugehörigkeitsfunktionen eines Ein- oder Ausgangs</summary>
        public string[] MFs(string variable) => Find(variable).Mfs.Select(m => m.Name).ToArray();
        /// <summary>Bereich [min, max] eines Ein- oder Ausgangs</summary>
        public double[] Range(string variable) { var v = Find(variable); return new[] { v.Min, v.Max }; }

        public Fis AddInput(string name, double min, double max) => Do(() => Core.AddVar(false, name, min, max));
        public Fis AddInput(string name, double[] range) => AddInput(name, R(range, 0), R(range, 1));
        public Fis AddOutput(string name, double min, double max) => Do(() => Core.AddVar(true, name, min, max));
        public Fis AddOutput(string name, double[] range) => AddOutput(name, R(range, 0), R(range, 1));

        /// <summary>Zugehörigkeitsfunktion, z. B. AddMF("e", "N", "trimf", -1, -1, 0). Arten: trimf, trapmf, gaussmf, gauss2mf,
        /// gbellmf, sigmf, dsigmf, psigmf, zmf, smf, pimf, linsmf, linzmf</summary>
        public Fis AddMF(string variable, string name, string type, params double[] parameters) =>
            Do(() => FuzzySystem.AddMf(Find(variable), name, (type ?? "").Trim().ToLowerInvariant(), parameters ?? Array.Empty<double>()));

        /// <summary>Regeln als Text: „if e is N and de is not P then u is NB (0.5)“ oder kurz „e==N &amp; de~=P =&gt; u=NB“</summary>
        public Fis AddRule(params string[] rules)
        {
            foreach (var r in rules ?? Array.Empty<string>()) Do(() => Core.Rules.Add(Core.ParseRule(r)));
            return this;
        }

        /// <summary>Wert des ersten Ausgangs für die Eingänge x (wie evalfis)</summary>
        public double Eval(params double[] x) => EvalAll(x)[0];
        /// <summary>Werte aller Ausgänge</summary>
        public double[] EvalAll(params double[] x) => Wrap(() => Core.Eval(x ?? Array.Empty<double>()));
        /// <summary>Eingang je Zeile von x, Ausgang je Zeile des Ergebnisses (wie evalfis mit Matrix)</summary>
        public Matrix Eval(Matrix x)
        {
            var y = new Matrix(x.Rows, Core.Outputs.Count);
            for (var i = 0; i < x.Rows; i++)
            {
                var r = EvalAll(Enumerable.Range(0, x.Cols).Select(j => x[i, j]).ToArray());
                for (var j = 0; j < r.Length; j++) y[i, j] = r[j];
            }
            return y;
        }
        /// <summary>Kennlinie über einem Eingang (nur bei einem Eingang)</summary>
        public double[] Eval(double[] x, string output) => x.Select(v => EvalAll(v)[OutIndex(output)]).ToArray();

        /// <summary>Erfüllungsgrad jeder Regel (mit Gewicht) für die Eingänge x</summary>
        public double[] RuleFiring(params double[] x)
        {
            if (x.Length != Core.Inputs.Count) throw new ArgumentException($"RuleFiring: {Core.Inputs.Count} Eingänge erwartet, nicht {x.Length}");
            return Core.Firing(x.Select((v, i) => Math.Clamp(v, Core.Inputs[i].Min, Core.Inputs[i].Max)).ToArray());
        }

        /// <summary>Zeichnet die Zugehörigkeitsfunktionen eines Ein- oder Ausgangs (wie plotmf)</summary>
        public void Plotmf(string variable)
        {
            var v = Find(variable);
            var x = Script.Linspace(v.Min, v.Max, 401);
            foreach (var m in v.Mfs) Script.Plot(x, x.Select(m.Eval).ToArray(), m.Name);
            Script.XLabel(v.Name); Script.YLabel("Zugehörigkeit");
            Script.Axis(v.Min, v.Max, 0, 1.05);
        }

        /// <summary>Kennlinie (ein Eingang) oder Kennfeld (zwei Eingänge, übrige auf Bereichsmitte) zeichnen, wie gensurf</summary>
        public void Gensurf(int points = 31, string output = null)
        {
            var o = OutIndex(output);
            var ins = Core.Inputs;
            var mid = ins.Select(v => (v.Min + v.Max) / 2).ToArray();
            if (ins.Count == 1)
            {
                var x = Script.Linspace(ins[0].Min, ins[0].Max, Math.Max(points, 2) * 4);
                Script.Plot(x, x.Select(v => Core.Eval([v])[o]).ToArray(), Core.Outputs[o].Name);
                Script.XLabel(ins[0].Name); Script.YLabel(Core.Outputs[o].Name);
                return;
            }
            var xs = Script.Linspace(ins[0].Min, ins[0].Max, Math.Max(points, 2));
            var ys = Script.Linspace(ins[1].Min, ins[1].Max, Math.Max(points, 2));
            var z = new Matrix(ys.Length, xs.Length);
            for (var i = 0; i < ys.Length; i++)
                for (var j = 0; j < xs.Length; j++)
                {
                    var p = (double[])mid.Clone(); p[0] = xs[j]; p[1] = ys[i];
                    z[i, j] = Core.Eval(p)[o];
                }
            Script.Surf(xs, ys, z);
            Script.XLabel(ins[0].Name); Script.YLabel(ins[1].Name); Script.ZLabel(Core.Outputs[o].Name);
        }

        public override string ToString() =>
            $"Fuzzy-Regler {Name}: {string.Join(", ", Core.Inputs.Select(v => $"{v.Name} ({v.Mfs.Count})"))} → " +
            $"{string.Join(", ", Core.Outputs.Select(v => $"{v.Name} ({v.Mfs.Count})"))}, {Core.Rules.Count} Regeln";

        // ---- intern ----
        private FuzzyVar Find(string name)
        {
            var v = Core.Inputs.Concat(Core.Outputs).FirstOrDefault(x => string.Equals(x.Name, name, StringComparison.OrdinalIgnoreCase));
            return v ?? throw new ArgumentException($"„{name}“ gibt es nicht ({string.Join(", ", Core.Inputs.Concat(Core.Outputs).Select(x => x.Name))})");
        }
        private int OutIndex(string output)
        {
            if (Core.Outputs.Count == 0) throw new ArgumentException("Fuzzy-Regler hat keinen Ausgang");
            if (output == null) return 0;
            var i = Core.Outputs.FindIndex(v => string.Equals(v.Name, output, StringComparison.OrdinalIgnoreCase));
            return i >= 0 ? i : throw new ArgumentException($"Ausgang „{output}“ gibt es nicht ({string.Join(", ", Outputs)})");
        }
        private Fis Do(Action a) { Wrap(() => { a(); return 0; }); return this; }
        private static T Wrap<T>(Func<T> f)
        {
            try { return f(); }
            catch (ArgumentException e) when (!e.Message.StartsWith("Fis", StringComparison.Ordinal)) { throw new ArgumentException("Fis: " + e.Message); }
        }
        private static double R(double[] range, int i) =>
            range is { Length: 2 } ? range[i] : throw new ArgumentException("Fis: Bereich als [min, max] angeben");
        private static string Method(string s, string[] allowed, string what)
        {
            var m = (s ?? "").Trim().ToLowerInvariant();
            return allowed.Contains(m) ? m : throw new ArgumentException($"Fis.{what} = \"{s}\": erlaubt sind {string.Join(", ", allowed)}");
        }
    }

    public static partial class Script
    {
        /// <summary>Leerer Mamdani-Fuzzy-Regler, wie mamfis</summary>
        public static Fis Mamfis(string name = "fis") => new(name);

        /// <summary>Zugehörigkeitsgrade einer Funktion an den Stellen x, wie evalmf, z. B. Evalmf(x, "trimf", 0, 1, 2)</summary>
        public static double[] Evalmf(double[] x, string type, params double[] parameters)
        {
            var t = (type ?? "").Trim().ToLowerInvariant();
            if (!FuzzyMf.Arity.TryGetValue(t, out var n)) throw new ArgumentException($"Evalmf: {type} gibt es nicht ({string.Join(", ", FuzzyMf.Arity.Keys)})");
            if (parameters.Length != n) throw new ArgumentException($"Evalmf: {t} braucht {n} Parameter, nicht {parameters.Length}");
            return x.Select(v => FuzzyMf.Value(t, parameters, v)).ToArray();
        }
        public static double[] Trimf(double[] x, double[] abc) => Evalmf(x, "trimf", abc);
        public static double[] Trapmf(double[] x, double[] abcd) => Evalmf(x, "trapmf", abcd);
        public static double[] Gaussmf(double[] x, double[] sigmaC) => Evalmf(x, "gaussmf", sigmaC);

        /// <summary>Scharfer Wert einer Zugehörigkeitsfunktion mf über x, wie defuzz: "centroid", "bisector", "mom", "som", "lom"</summary>
        public static double Defuzz(double[] x, double[] mf, string method = "centroid")
        {
            if (x.Length != mf.Length) throw new ArgumentException($"Defuzz: x hat {x.Length}, mf {mf.Length} Werte");
            var m = (method ?? "").Trim().ToLowerInvariant();
            if (!FuzzySystem.DefuzzMethods.Contains(m)) throw new ArgumentException($"Defuzz: {method} gibt es nicht ({string.Join(", ", FuzzySystem.DefuzzMethods)})");
            if (!mf.Any(v => v > 0)) throw new ArgumentException("Defuzz: Die Fläche ist null");
            return FuzzySystem.Defuzzify(x, mf, m, double.NaN);
        }
    }
}
