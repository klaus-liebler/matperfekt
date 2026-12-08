// Gemeinsamer Rechenkern der Fuzzy-Regler (Skript-API: Mamfis/Evalfis, Simulationskern: Block „Fuzzy-Regler“), wie das
// Mamdani-System der Fuzzy Logic Toolbox: Eingänge unscharf machen (Zugehörigkeitsfunktionen), Regeln mit UND/ODER
// auswerten, Gewicht, Implikation (min oder prod) auf die Ausgangsfunktion, Aggregation über die Regeln (max, sum,
// probor) und Defuzzifizierung auf 101 Stützstellen (centroid, bisector, mom, som, lom).
// Text-Format (auch Inhalt des Blocks):
//   and min | or max | implication min | aggregation max | defuzz centroid   (je eine Zeile, Vorgaben wie MATLAB)
//   input e [-1 1]
//     N trimf [-1 -1 0]
//   output u [-10 10]
//     ...
//   if e is N and de is not P then u is NB (0.5)
#nullable enable
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace MatPerfekt.Numerics
{
    internal sealed class FuzzyMf
    {
        public string Name = "", Type = "trimf";
        public double[] P = [];

        public static readonly Dictionary<string, int> Arity = new()
        {
            ["trimf"] = 3, ["trapmf"] = 4, ["gaussmf"] = 2, ["gauss2mf"] = 4, ["gbellmf"] = 3, ["sigmf"] = 2, ["dsigmf"] = 4,
            ["psigmf"] = 4, ["zmf"] = 2, ["smf"] = 2, ["pimf"] = 4, ["linsmf"] = 2, ["linzmf"] = 2,
        };

        public double Eval(double x) => Value(Type, P, x);

        /// <summary>Zugehörigkeit von x zur Funktion type mit Parametern p (Formeln wie in der Fuzzy Logic Toolbox)</summary>
        public static double Value(string type, double[] p, double x)
        {
            switch (type)
            {
                case "trimf":
                {
                    double a = p[0], b = p[1], c = p[2];
                    if (x == b) return 1;
                    if (x < b) return a == b || x <= a ? 0 : (x - a) / (b - a);
                    return b == c || x >= c ? 0 : (c - x) / (c - b);
                }
                case "trapmf":
                {
                    double a = p[0], b = p[1], c = p[2], d = p[3];
                    var l = x >= b ? 1 : x <= a || a == b ? 0 : (x - a) / (b - a);
                    var r = x <= c ? 1 : x >= d || c == d ? 0 : (d - x) / (d - c);
                    return Math.Min(l, r);
                }
                case "gaussmf": return Math.Exp(-(x - p[1]) * (x - p[1]) / (2 * p[0] * p[0]));
                case "gauss2mf":
                {
                    var l = x <= p[1] ? Math.Exp(-(x - p[1]) * (x - p[1]) / (2 * p[0] * p[0])) : 1;
                    var r = x >= p[3] ? Math.Exp(-(x - p[3]) * (x - p[3]) / (2 * p[2] * p[2])) : 1;
                    return l * r;
                }
                case "gbellmf": return 1 / (1 + Math.Pow(Math.Abs((x - p[2]) / p[0]), 2 * p[1]));
                case "sigmf": return Sig(p[0], p[1], x);
                case "dsigmf": return Math.Abs(Sig(p[0], p[1], x) - Sig(p[2], p[3], x));
                case "psigmf": return Sig(p[0], p[1], x) * Sig(p[2], p[3], x);
                case "smf": return S(p[0], p[1], x);
                case "zmf": return 1 - S(p[0], p[1], x);
                case "pimf": return S(p[0], p[1], x) * (1 - S(p[2], p[3], x));
                case "linsmf": return x <= p[0] ? 0 : x >= p[1] ? 1 : (x - p[0]) / (p[1] - p[0]);
                case "linzmf": return x <= p[0] ? 1 : x >= p[1] ? 0 : (p[1] - x) / (p[1] - p[0]);
                default: throw new ArgumentException($"Zugehörigkeitsfunktion {type} gibt es nicht ({string.Join(", ", Arity.Keys)})");
            }
        }
        private static double Sig(double a, double c, double x) => 1 / (1 + Math.Exp(-a * (x - c)));
        /// <summary>S-Kurve aus zwei Parabelstücken von a (0) nach b (1)</summary>
        private static double S(double a, double b, double x)
        {
            if (x <= a) return 0;
            if (x >= b) return 1;
            var m = (a + b) / 2;
            return x <= m ? 2 * Math.Pow((x - a) / (b - a), 2) : 1 - 2 * Math.Pow((x - b) / (b - a), 2);
        }
    }

    internal sealed class FuzzyVar
    {
        public string Name = "";
        public double Min, Max;
        public List<FuzzyMf> Mfs = new();
        public int Index(string mf)
        {
            var i = Mfs.FindIndex(m => string.Equals(m.Name, mf, StringComparison.OrdinalIgnoreCase));
            if (i < 0) throw new ArgumentException($"{Name} hat keine Zugehörigkeitsfunktion „{mf}“ ({string.Join(", ", Mfs.Select(m => m.Name))})");
            return i;
        }
    }

    /// <summary>Regel: je Eingang und Ausgang die Nummer der Funktion (1-basiert wie in MATLAB, 0: kommt nicht vor, negativ: „not“)</summary>
    internal sealed class FuzzyRule
    {
        public int[] Antecedent = [], Consequent = [];
        public double Weight = 1;
        public bool Or;
    }

    internal sealed class FuzzySystem
    {
        public string Name = "fis";
        public string And = "min", Or = "max", Implication = "min", Aggregation = "max", Defuzz = "centroid";
        public List<FuzzyVar> Inputs = new(), Outputs = new();
        public List<FuzzyRule> Rules = new();
        /// <summary>Stützstellen je Ausgang zum Defuzzifizieren (wie NumSamplePoints in evalfis)</summary>
        public int Samples = 101;

        public static readonly string[] AndMethods = ["min", "prod"], OrMethods = ["max", "probor"], ImplicationMethods = ["min", "prod"],
            AggregationMethods = ["max", "sum", "probor"], DefuzzMethods = ["centroid", "bisector", "mom", "som", "lom"];

        public FuzzyVar Var(string name, bool output = false)
        {
            var list = output ? Outputs : Inputs;
            return list.Find(v => string.Equals(v.Name, name, StringComparison.OrdinalIgnoreCase))
                ?? throw new ArgumentException($"{(output ? "Ausgang" : "Eingang")} „{name}“ gibt es nicht ({string.Join(", ", list.Select(v => v.Name))})");
        }

        // ---- Regeln als Text --------------------------------------------------------------------------------------
        private static readonly Regex Weight = new(@"\(\s*([0-9.eE+-]+)\s*\)\s*$");

        /// <summary>„if e is N and de is not P then u is NB (0.5)“ oder kurz „e==N & de~=P => u=NB (0.5)“</summary>
        public FuzzyRule ParseRule(string text)
        {
            var s = text.Trim();
            var rule = new FuzzyRule { Antecedent = new int[Inputs.Count], Consequent = new int[Outputs.Count] };
            var w = Weight.Match(s);
            if (w.Success && s.Contains("then", StringComparison.OrdinalIgnoreCase) | s.Contains("=>"))
            {
                // Gewicht nur, wenn hinter dem Folgeteil eine Zahl in Klammern steht (Klammern um Ausdrücke bleiben)
                if (double.TryParse(w.Groups[1].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var wt)) { rule.Weight = wt; s = s[..w.Index].Trim(); }
            }
            if (rule.Weight is < 0 or > 1) throw new ArgumentException($"Regel „{text}“: Gewicht {rule.Weight} muss zwischen 0 und 1 liegen");
            s = Regex.Replace(s, @"^\s*if\s+", "", RegexOptions.IgnoreCase);
            var parts = Regex.Split(s, @"\s+then\s+|=>", RegexOptions.IgnoreCase);
            if (parts.Length != 2) throw new ArgumentException($"Regel „{text}“: erwartet „if … then …“");
            var ands = Regex.IsMatch(parts[0], @"\s+and\s+|&", RegexOptions.IgnoreCase);
            var ors = Regex.IsMatch(parts[0], @"\s+or\s+|\|", RegexOptions.IgnoreCase);
            if (ands && ors) throw new ArgumentException($"Regel „{text}“: „and“ und „or“ in einer Regel geht nicht (wie in MATLAB eine Verknüpfung je Regel)");
            rule.Or = ors;
            void Clauses(string part, bool output)
            {
                foreach (var raw in Regex.Split(part, @"\s+and\s+|\s+or\s+|&|\||,", RegexOptions.IgnoreCase))
                {
                    var c = raw.Trim().Trim('(', ')').Trim();
                    if (c.Length == 0) continue;
                    var m = Regex.Match(c, @"^([\p{L}_][\p{L}\p{N}_]*)\s*(?:(is\s+not|is|==|~=|!=|=)\s*)([\p{L}_][\p{L}\p{N}_]*)$", RegexOptions.IgnoreCase);
                    if (!m.Success) throw new ArgumentException($"Regel „{text}“: „{c}“ verstehe ich nicht (erwartet „Variable is Funktion“)");
                    var v = Var(m.Groups[1].Value, output);
                    var not = Regex.IsMatch(m.Groups[2].Value, @"not|~=|!=", RegexOptions.IgnoreCase);
                    var k = v.Index(m.Groups[3].Value) + 1;
                    var list = output ? rule.Consequent : rule.Antecedent;
                    var i = (output ? Outputs : Inputs).IndexOf(v);
                    if (list[i] != 0) throw new ArgumentException($"Regel „{text}“: {v.Name} kommt zweimal vor");
                    list[i] = not ? -k : k;
                }
            }
            Clauses(parts[0], false);
            Clauses(parts[1], true);
            if (rule.Antecedent.All(a => a == 0)) throw new ArgumentException($"Regel „{text}“: Bedingung fehlt");
            if (rule.Consequent.All(a => a == 0)) throw new ArgumentException($"Regel „{text}“: Folgerung fehlt");
            return rule;
        }

        public string RuleText(FuzzyRule r)
        {
            static string Clause(FuzzyVar v, int k) => $"{v.Name} is {(k < 0 ? "not " : "")}{v.Mfs[Math.Abs(k) - 1].Name}";
            var a = string.Join(r.Or ? " or " : " and ", r.Antecedent.Select((k, i) => (k, i)).Where(p => p.k != 0).Select(p => Clause(Inputs[p.i], p.k)));
            var c = string.Join(", ", r.Consequent.Select((k, i) => (k, i)).Where(p => p.k != 0).Select(p => Clause(Outputs[p.i], p.k)));
            return $"if {a} then {c}{(r.Weight != 1 ? $" ({Num(r.Weight)})" : "")}";
        }

        private static string Num(double v) => v.ToString("R", CultureInfo.InvariantCulture);

        // ---- ganzes System als Text ---------------------------------------------------------------------------------
        public static FuzzySystem Parse(string text)
        {
            var f = new FuzzySystem();
            FuzzyVar? current = null;
            var rules = new List<(int Line, string Text)>();
            var lines = (text ?? "").Replace("\r\n", "\n").Split('\n');
            for (var n = 0; n < lines.Length; n++)
            {
                var line = lines[n];
                var c = line.IndexOf("//", StringComparison.Ordinal);
                if (c >= 0) line = line[..c];
                var s = line.Trim();
                if (s.Length == 0) continue;
                string Where() => $"Fuzzy-Regler, Zeile {n + 1}";
                try
                {
                    var words = s.Split((char[]?)null, 2, StringSplitOptions.RemoveEmptyEntries);
                    var key = words[0].ToLowerInvariant();
                    var rest = words.Length > 1 ? words[1].Trim() : "";
                    switch (key)
                    {
                        case "name": f.Name = rest; continue;
                        case "and": f.And = Method(rest, AndMethods, "and"); continue;
                        case "or": f.Or = Method(rest, OrMethods, "or"); continue;
                        case "implication": f.Implication = Method(rest, ImplicationMethods, "implication"); continue;
                        case "aggregation": f.Aggregation = Method(rest, AggregationMethods, "aggregation"); continue;
                        case "defuzz": case "defuzzification": f.Defuzz = Method(rest, DefuzzMethods, "defuzz"); continue;
                        case "samples":
                            if (!int.TryParse(rest, out f.Samples) || f.Samples < 3) throw new ArgumentException("samples: ganze Zahl ab 3");
                            continue;
                        case "input": case "output":
                        {
                            var m = Regex.Match(rest, @"^([\p{L}_][\p{L}\p{N}_]*)\s*\[?\s*([^\s\],]+)\s*[\s,]\s*([^\s\]]+)\s*\]?$");
                            if (!m.Success) throw new ArgumentException($"{key}: erwartet „{key} Name [min max]“");
                            current = f.AddVar(key == "output", m.Groups[1].Value, Number(m.Groups[2].Value), Number(m.Groups[3].Value));
                            continue;
                        }
                        case "if":
                            rules.Add((n, s)); current = null; continue;
                    }
                    if (current == null) throw new ArgumentException($"„{s}“ verstehe ich nicht. Zugehörigkeitsfunktionen gehören eingerückt unter „input“ oder „output“");
                    var mf = Regex.Match(s, @"^([\p{L}_][\p{L}\p{N}_]*)\s+([a-z0-9]+)\s*\[?([^\]]*)\]?$", RegexOptions.IgnoreCase);
                    if (!mf.Success) throw new ArgumentException($"„{s}“: erwartet „Name trimf [a b c]“");
                    var ps = mf.Groups[3].Value.Split([' ', ',', '\t'], StringSplitOptions.RemoveEmptyEntries).Select(Number).ToArray();
                    AddMf(current, mf.Groups[1].Value, mf.Groups[2].Value.ToLowerInvariant(), ps);
                }
                catch (ArgumentException e) { throw new ArgumentException($"{Where()}: {e.Message}"); }
            }
            if (f.Inputs.Count == 0 || f.Outputs.Count == 0) throw new ArgumentException("Fuzzy-Regler: mindestens ein „input“ und ein „output“ nötig");
            foreach (var v in f.Inputs.Concat(f.Outputs))
                if (v.Mfs.Count == 0) throw new ArgumentException($"Fuzzy-Regler: {v.Name} hat keine Zugehörigkeitsfunktion");
            foreach (var (line, rule) in rules)
            {
                try { f.Rules.Add(f.ParseRule(rule)); }
                catch (ArgumentException e) { throw new ArgumentException($"Fuzzy-Regler, Zeile {line + 1}: {e.Message}"); }
            }
            if (f.Rules.Count == 0) throw new ArgumentException("Fuzzy-Regler: keine Regel („if … then …“)");
            return f;
        }

        public FuzzyVar AddVar(bool output, string name, double min, double max)
        {
            if (!(max > min)) throw new ArgumentException($"{name}: Bereich [{Num(min)} {Num(max)}] ist leer");
            if (Inputs.Concat(Outputs).Any(v => string.Equals(v.Name, name, StringComparison.OrdinalIgnoreCase))) throw new ArgumentException($"{name} gibt es schon");
            var v = new FuzzyVar { Name = name, Min = min, Max = max };
            (output ? Outputs : Inputs).Add(v);
            foreach (var r in Rules)
                if (output) r.Consequent = [.. r.Consequent, 0]; else r.Antecedent = [.. r.Antecedent, 0];
            return v;
        }

        public static FuzzyMf AddMf(FuzzyVar v, string name, string type, double[] p)
        {
            if (!FuzzyMf.Arity.TryGetValue(type, out var n)) throw new ArgumentException($"Zugehörigkeitsfunktion {type} gibt es nicht ({string.Join(", ", FuzzyMf.Arity.Keys)})");
            if (p.Length != n) throw new ArgumentException($"{type} braucht {n} Parameter, nicht {p.Length}");
            if (v.Mfs.Any(m => string.Equals(m.Name, name, StringComparison.OrdinalIgnoreCase))) throw new ArgumentException($"{v.Name}: „{name}“ gibt es schon");
            if (type == "trimf" && !(p[0] <= p[1] && p[1] <= p[2])) throw new ArgumentException($"trimf [{string.Join(" ", p.Select(Num))}]: a ≤ b ≤ c nötig");
            if (type == "trapmf" && !(p[0] <= p[1] && p[1] <= p[2] && p[2] <= p[3])) throw new ArgumentException($"trapmf [{string.Join(" ", p.Select(Num))}]: a ≤ b ≤ c ≤ d nötig");
            var mf = new FuzzyMf { Name = name, Type = type, P = p };
            v.Mfs.Add(mf);
            return mf;
        }

        private static string Method(string s, string[] allowed, string what)
        {
            var m = s.Trim().ToLowerInvariant();
            return allowed.Contains(m) ? m : throw new ArgumentException($"{what} {s}: erlaubt sind {string.Join(", ", allowed)}");
        }
        private static double Number(string s) =>
            double.TryParse(s.Replace(',', '.'), NumberStyles.Float, CultureInfo.InvariantCulture, out var v) ? v : throw new ArgumentException($"„{s}“ ist keine Zahl");

        public string ToText()
        {
            var b = new StringBuilder();
            if (Name != "fis") b.Append("name ").AppendLine(Name);
            if (And != "min") b.Append("and ").AppendLine(And);
            if (Or != "max") b.Append("or ").AppendLine(Or);
            if (Implication != "min") b.Append("implication ").AppendLine(Implication);
            if (Aggregation != "max") b.Append("aggregation ").AppendLine(Aggregation);
            if (Defuzz != "centroid") b.Append("defuzz ").AppendLine(Defuzz);
            if (Samples != 101) b.Append("samples ").AppendLine(Samples.ToString(CultureInfo.InvariantCulture));
            foreach (var (v, kind) in Inputs.Select(v => (v, "input")).Concat(Outputs.Select(v => (v, "output"))))
            {
                b.AppendLine($"{kind} {v.Name} [{Num(v.Min)} {Num(v.Max)}]");
                foreach (var m in v.Mfs) b.AppendLine($"  {m.Name} {m.Type} [{string.Join(" ", m.P.Select(Num))}]");
            }
            foreach (var r in Rules) b.AppendLine(RuleText(r));
            return b.ToString();
        }

        // ---- Auswerten -----------------------------------------------------------------------------------------------
        /// <summary>Stärke jeder Regel für die Eingänge x (schon auf den Bereich begrenzt)</summary>
        public double[] Firing(double[] x)
        {
            var w = new double[Rules.Count];
            for (var r = 0; r < Rules.Count; r++)
            {
                var rule = Rules[r];
                double acc = double.NaN;
                for (var i = 0; i < Inputs.Count; i++)
                {
                    var k = rule.Antecedent[i];
                    if (k == 0) continue;
                    var mu = Inputs[i].Mfs[Math.Abs(k) - 1].Eval(x[i]);
                    if (k < 0) mu = 1 - mu;
                    acc = double.IsNaN(acc) ? mu
                        : rule.Or ? (Or == "max" ? Math.Max(acc, mu) : acc + mu - acc * mu)
                        : (And == "min" ? Math.Min(acc, mu) : acc * mu);
                }
                w[r] = (double.IsNaN(acc) ? 0 : acc) * rule.Weight;
            }
            return w;
        }

        /// <summary>Ausgänge für die Eingänge in; Eingänge außerhalb ihres Bereichs zählen als Bereichsgrenze</summary>
        public double[] Eval(double[] input)
        {
            if (input.Length != Inputs.Count) throw new ArgumentException($"Fuzzy-Regler hat {Inputs.Count} Eingänge, nicht {input.Length}");
            var x = input.Select((v, i) => Math.Clamp(double.IsNaN(v) ? Inputs[i].Min : v, Inputs[i].Min, Inputs[i].Max)).ToArray();
            var w = Firing(x);
            var y = new double[Outputs.Count];
            for (var o = 0; o < Outputs.Count; o++) y[o] = DefuzzOutput(o, w, out _, out _);
            return y;
        }

        /// <summary>Aggregierte Ausgangsfunktion des Ausgangs o auf den Stützstellen und ihr scharfer Wert</summary>
        public double DefuzzOutput(int o, double[] w, out double[] xs, out double[] mu)
        {
            var v = Outputs[o];
            var n = Samples;
            xs = new double[n]; mu = new double[n];
            for (var j = 0; j < n; j++) xs[j] = v.Min + (v.Max - v.Min) * j / (n - 1);
            var first = true;
            for (var r = 0; r < Rules.Count; r++)
            {
                var k = Rules[r].Consequent[o];
                if (k == 0) continue;
                var mf = v.Mfs[Math.Abs(k) - 1];
                for (var j = 0; j < n; j++)
                {
                    var m = mf.Eval(xs[j]);
                    if (k < 0) m = 1 - m;
                    var c = Implication == "min" ? Math.Min(w[r], m) : w[r] * m;
                    mu[j] = first ? c : Aggregation switch { "max" => Math.Max(mu[j], c), "sum" => mu[j] + c, _ => mu[j] + c - mu[j] * c };
                }
                first = false;
            }
            return Defuzzify(xs, mu, Defuzz, (v.Min + v.Max) / 2);
        }

        /// <summary>Scharfer Wert einer Zugehörigkeitsfunktion mu über xs (wie defuzz); ohne Fläche: empty</summary>
        public static double Defuzzify(double[] xs, double[] mu, string method, double empty)
        {
            double total = 0;
            for (var j = 0; j < mu.Length; j++) total += mu[j];
            if (!(total > 0)) return empty;
            switch (method)
            {
                case "centroid":
                {
                    double s = 0;
                    for (var j = 0; j < mu.Length; j++) s += xs[j] * mu[j];
                    return s / total;
                }
                case "bisector":
                {
                    double acc = 0;
                    for (var j = 0; j < mu.Length; j++) { acc += mu[j]; if (acc >= total / 2) return xs[j]; }
                    return xs[^1];
                }
                default:
                {
                    var max = mu.Max();
                    var at = Enumerable.Range(0, mu.Length).Where(j => mu[j] == max).Select(j => xs[j]).ToArray();
                    return method switch
                    {
                        "mom" => at.Average(),
                        // som/lom: kleinster bzw. größter Betrag unter den Stellen des Maximums
                        "som" => at.OrderBy(Math.Abs).First(),
                        "lom" => at.OrderByDescending(Math.Abs).First(),
                        _ => throw new ArgumentException($"Defuzzifizierung {method} gibt es nicht ({string.Join(", ", DefuzzMethods)})"),
                    };
                }
            }
        }
    }
}
