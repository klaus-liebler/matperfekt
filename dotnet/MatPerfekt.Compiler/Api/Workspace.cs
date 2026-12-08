// Workspace-Explorer: Variablen mit Typ, Größe und Wert. Der Skript-Runner setzt nach jeder Deklaration
// "Workspace.Watched.Add((name, () => variable));", hebt die Werte auf und ruft nach dem Lauf Report() auf.
#nullable disable
using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Numerics;

namespace MatPerfekt.Scripting
{
    public static partial class Workspace
    {
        private const int MaxRows = 1000, MaxCols = 50, MaxText = 20000;
        public static readonly List<(string Name, Func<object> Get)> Watched = new();
        /// <summary>Setzt eine Variable im gemeinsamen Workspace (Block "To Workspace").</summary>
        public static Action<string, object> Assign = (_, _) => { };
        /// <summary>Wert eines Blockparameters: double oder double[].</summary>
        public static object Numbers(object v) => v is string ? throw new ArgumentException("Zahl oder double[] erwartet, nicht String") : Script.CheckParam(null, null, v);

        /// <summary>Gibt eine Variable aus wie MATLAB nach einem Befehl ohne Semikolon.</summary>
        public static void Echo(string name, object value)
        {
            var text = value == null ? "null" : value is Delegate ? "Funktion" : Script.Format(value);
            Script.Print(text.Contains('\n') ? $"{name} =\n{text}" : $"{name} = {text}");
        }

        /// <summary>Meldet alle Variablen mit ihrem aktuellen Wert an die Web-App.</summary>
        public static void Report(List<(string Name, string Type, object Value)> vars)
        {
            Script.Ask("vars", w =>
            {
                w.WriteStartArray("vars");
                foreach (var (name, type, v) in vars)
                {
                    // Erst beschreiben, dann schreiben: wirft ein ToString() des Benutzers, bleibt das JSON gültig
                    string size = "", value, text = null;
                    Grid grid = null;
                    try
                    {
                        grid = Grid.Of(v);
                        size = v is string s ? s.Length.ToString() : v is ICollection c && grid == null ? c.Count.ToString() : grid?.Size ?? "1";
                        value = Short(v, grid);
                        if (grid == null) text = Cut(v is string t ? t : v is IEnumerable ? value : v?.ToString() ?? "null", MaxText);
                    }
                    catch (Exception e) { value = text = $"({e.GetType().Name}: {e.Message})"; grid = null; }
                    w.WriteStartObject();
                    w.WriteString("name", name); w.WriteString("type", type); w.WriteString("size", size); w.WriteString("value", Cut(value, 120));
                    if (grid == null) w.WriteString("text", text);
                    else
                    {
                        int rows = Math.Min(grid.Rows, MaxRows), cols = Math.Min(grid.Cols, MaxCols);
                        w.WriteBoolean("truncated", rows < grid.Rows || cols < grid.Cols);
                        if (grid.Head != null) { w.WriteStartArray("head"); foreach (var h in grid.Head.Take(cols)) w.WriteStringValue(h); w.WriteEndArray(); }
                        w.WriteStartArray("cells");
                        for (int i = 0; i < rows; i++)
                        {
                            w.WriteStartArray();
                            for (int j = 0; j < cols; j++) w.WriteStringValue(Cell(grid.At(i, j)));
                            w.WriteEndArray();
                        }
                        w.WriteEndArray();
                    }
                    w.WriteEndObject();
                }
                w.WriteEndArray();
            });
        }

        private static string Cut(string s, int n) => s.Length <= n ? s : s.Substring(0, n) + " …";

        private static string Cell(object v)
        {
            try { return Cut(v is double d ? d.ToString("G15", CultureInfo.InvariantCulture) : v is string s ? s : Short(v, Grid.Of(v)), 200); }
            catch (Exception e) { return $"({e.GetType().Name})"; }
        }

        private static string Short(object v, Grid g, int depth = 0)
        {
            switch (v)
            {
                case null: return "null";
                case string s: return "\"" + Cut(s.Replace("\n", " "), 100) + "\"";
                case double d: return Script.Num(d);
                case Complex z: return Script.Num(z);
                case SimResult r: return $"{r.T.Length} Zeitpunkte, {string.Join(", ", r.Scopes.Keys)}";
                case Model m: return $"{m.Blocks.Count} Blöcke";
                case Tf t: return $"({Script.PolyString(t.Num, t.Var)}) / ({Script.PolyString(t.Den, t.Var)})" + (t.IsDiscrete ? $", Ts = {Script.Num(t.Ts)}" : "");
                case Ss s: return $"Ordnung {s.Order}" + (s.IsSiso ? "" : $", {s.Ny} Ausgänge × {s.Nu} Eingänge") + (s.IsDiscrete ? $", Ts = {Script.Num(s.Ts)}" : "");
                case Delegate: return "Funktion";
            }
            if (g != null)
            {
                if (depth > 1) return "[…]";
                int rows = Math.Min(g.Rows, g.Cols == 1 ? 8 : 4), cols = Math.Min(g.Cols, 8);
                var lines = Enumerable.Range(0, rows).Select(i => string.Join(" ", Enumerable.Range(0, cols).Select(j => { var e = g.At(i, j); return Short(e, Grid.Of(e), depth + 1); })) + (cols < g.Cols ? " …" : ""));
                return "[" + string.Join(g.List ? " " : "; ", lines) + (rows < g.Rows ? " …" : "") + "]";
            }
            if (v is ICollection c) return $"{c.Count} Einträge";
            if (v is IEnumerable) return "(wird erst bei Bedarf berechnet)"; // nicht durchlaufen: kann endlos sein
            return (v is IFormattable f ? f.ToString(null, CultureInfo.InvariantCulture) : v.ToString() ?? "").Replace("\n", " ").Trim();
        }

        /// <summary>Tabellensicht auf Matrizen, Felder, Listen und Simulationsergebnisse.</summary>
        private sealed class Grid
        {
            public int Rows, Cols = 1;
            public bool List;
            public string[] Head;
            public Func<int, int, object> At;
            public string Size => List ? Rows.ToString() : $"{Rows}×{Cols}";

            private static Grid Columns(params (string Head, double[] V)[] c) => new()
            {
                Rows = c[0].V.Length, Cols = c.Length, Head = c.Select(x => x.Head).ToArray(), At = (i, j) => i < c[j].V.Length ? c[j].V[i] : "",
            };

            public static Grid Of(object v) => v switch
            {
                Matrix m => new Grid { Rows = m.Rows, Cols = m.Cols, At = (i, j) => m[i, j] },
                double[,] a => new Grid { Rows = a.GetLength(0), Cols = a.GetLength(1), At = (i, j) => a[i, j] },
                double[][] a when a.All(r => r != null) => new Grid { Rows = a.Length, Cols = a.Select(r => r.Length).DefaultIfEmpty(0).Max(), At = (i, j) => j < a[i].Length ? a[i][j] : "" },
                SimResult r => Columns(r.Scopes.SelectMany(s => s.Value.Select((y, i) => ($"{s.Key}[{i}]", y))).Prepend(("t", r.T)).ToArray()),
                Response r => Columns(("t", r.T), ("y", r.Y)),
                TimeSeries s => Columns(("t", s.T), ("y", s.Y)),
                FreqResponse f => Columns(("w", f.W), ("Betrag", f.Mag), ("Phase in °", f.PhaseDeg)),
                Array { Rank: > 1 } => null,
                IList l => new Grid { Rows = l.Count, List = true, At = (i, _) => l[i] },
                _ => null,
            };
        }
    }
}
