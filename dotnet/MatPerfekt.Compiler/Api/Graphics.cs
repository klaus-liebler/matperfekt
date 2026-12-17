// Weitere Diagrammbefehle wie in MATLAB: hold, legend, grid, xlim/ylim, yyaxis, errorbar, bar, text, exportgraphics.
// Gezeichnet wird im Browser (web/src/ui/scope.ts, drawPlotOn); Exportgraphics schreibt die aktuelle Figure als SVG oder PDF
// in den Projektordner (web/src/ui/figure-render.ts).
#nullable disable
using System;
using System.Linq;
using System.Text.Json;

namespace MatPerfekt.Scripting
{
    public static partial class Script
    {
        /// <summary>
        /// Hold(false): der nächste Plot ersetzt die Linien des aktuellen Diagramms (wie hold off); Hold(true) oder Hold():
        /// Plot ergänzt (wie hold on). Anders als in MATLAB ist ergänzen die Vorgabe.
        /// </summary>
        public static void Hold(bool on = true) => Ask("hold", w => w.WriteBoolean("on", on));
        /// <summary>Hold("on") oder Hold("off") wie in MATLAB</summary>
        public static void Hold(string onOff) => Hold(OnOff(onOff, "Hold"));

        /// <summary>
        /// Namen der Linien in der Reihenfolge, in der sie gezeichnet wurden (wie legend("a", "b")); "" lässt eine Linie
        /// aus der Legende. Legend("off") blendet die Legende aus.
        /// </summary>
        public static void Legend(params string[] names)
        {
            if (names is { Length: 1 } && names[0] is "off" or "hide") { Legend(false); return; }
            if (names is { Length: 1 } && names[0] is "on" or "show") { Legend(true); return; }
            // Wie MATLAB: Legend("a", "$\dot{x}$", "Interpreter", "latex")
            string interpreter = null;
            if (names is { Length: >= 2 } && string.Equals(names[^2], "Interpreter", StringComparison.OrdinalIgnoreCase))
            {
                interpreter = CheckInterpreter(names[^1] ?? "", "Legend");
                names = names[..^2];
            }
            Ask("legend", w =>
            {
                if (names.Length > 0 || interpreter == null) { w.WriteStartArray("names"); foreach (var n in names ?? []) w.WriteStringValue(n ?? ""); w.WriteEndArray(); }
                if (interpreter != null) w.WriteString("interpreter", interpreter);
            });
        }

        /// <summary>Legende ein- oder ausblenden; location: Ecke "ne" (rechts oben, Vorgabe), "nw", "se", "sw"</summary>
        public static void Legend(bool show, string location = null)
        {
            var loc = location?.ToLowerInvariant() switch
            {
                null => null, "ne" or "northeast" => "ne", "nw" or "northwest" => "nw", "se" or "southeast" => "se", "sw" or "southwest" => "sw",
                _ => throw new ArgumentException($"Legend: Ecke \"{location}\" gibt es nicht (ne, nw, se, sw)"),
            };
            Ask("legend", w => { w.WriteBoolean("show", show); if (loc != null) w.WriteString("location", loc); });
        }

        /// <summary>
        /// Plot-Stil für die aktuelle Figure: eine Datei *.mpstyle.json im Projekt (Farben, Linienarten, Achsen, Schrift,
        /// Legende; docs/plot-style.md), z. B. Plotstyle("stile/bericht.mpstyle.json") oder nur "bericht.mpstyle.json", wenn
        /// der Name eindeutig ist. "dunkel" nimmt den dunklen Standard, "standard" (oder null) hebt den Stil wieder auf.
        /// Angaben im Skript (Farbe und Linienart bei Plot, Grid, Legend) gehen dem Stil vor.
        /// </summary>
        public static void Plotstyle(string file)
        {
            var json = Host.Call("plotstyle", JsonSerializer.Serialize(new { name = file ?? "standard" }));
            if (json != null && json.Contains("\"error\""))
            {
                using var doc = JsonDocument.Parse(json);
                throw new ArgumentException($"Plotstyle: {doc.RootElement.GetProperty("error").GetString()}");
            }
        }

        /// <summary>Gitterlinien an (Vorgabe) oder aus; aus: nur Rahmen und Teilstriche</summary>
        public static void Grid(bool on = true) => Ask("labels", w => w.WriteBoolean("grid", on));
        /// <summary>Grid("on") oder Grid("off") wie in MATLAB</summary>
        public static void Grid(string onOff) => Grid(OnOff(onOff, "Grid"));

        /// <summary>Wertebereich der x-Achse; double.NaN lässt eine Grenze automatisch</summary>
        public static void Xlim(double min, double max) => Ask("labels", w => WriteArray(w, "xlim", new[] { min, max }));
        /// <summary>Wertebereich der y-Achse (nach Yyaxis("right") der rechten)</summary>
        public static void Ylim(double min, double max) => Ask("labels", w => WriteArray(w, "ylim", new[] { min, max }));

        /// <summary>
        /// Zweite y-Achse rechts (wie yyaxis): nach Yyaxis("right") zeichnen Plot, YLabel und Ylim an der rechten Achse,
        /// Yyaxis("left") schaltet zurück.
        /// </summary>
        public static void Yyaxis(string side)
        {
            var s = side?.ToLowerInvariant();
            if (s != "left" && s != "right") throw new ArgumentException($"Yyaxis: \"{side}\" geht nicht, nur \"left\" oder \"right\"");
            Ask("yyaxis", w => w.WriteString("side", s));
        }

        /// <summary>Linie mit Fehlerbalken ±err (wie errorbar(x, y, err))</summary>
        public static void Errorbar(double[] x, double[] y, double[] err, string label = null) => Errorbar(x, y, err, err, label);

        /// <summary>Linie mit Fehlerbalken: neg nach unten, pos nach oben (wie errorbar(x, y, neg, pos))</summary>
        public static void Errorbar(double[] x, double[] y, double[] neg, double[] pos, string label = null)
        {
            if (x.Length != y.Length || neg.Length != y.Length || pos.Length != y.Length)
                throw new ArgumentException($"Errorbar: x, y, neg, pos brauchen gleich viele Werte ({x.Length}, {y.Length}, {neg.Length}, {pos.Length})");
            Ask("plot", w =>
            {
                WriteArray(w, "x", x); WriteArray(w, "y", y); WriteArray(w, "neg", neg); WriteArray(w, "pos", pos);
                w.WriteString("label", label ?? ""); w.WriteString("style", "errorbar");
            });
        }

        /// <summary>Balkendiagramm über x (wie bar(x, y)); mehrere Bar-Aufrufe stehen nebeneinander</summary>
        public static void Bar(double[] x, double[] y, string label = null)
        {
            if (x.Length != y.Length) throw new ArgumentException($"Bar: x hat {x.Length}, y hat {y.Length} Werte");
            Plot(x, y, label, "bar");
        }

        /// <summary>Balken bei 1, 2, 3 … (wie bar(y))</summary>
        public static void Bar(double[] y, string label = null) => Bar(Enumerable.Range(1, y.Length).Select(i => (double)i).ToArray(), y, label);

        /// <summary>Text an der Stelle (x, y) des Diagramms, ohne Marker (wie text(x, y, txt))</summary>
        public static void Text(double x, double y, string text, string color = null, string interpreter = null) =>
            PointAt(x, y, text, color, "none", null, interpreter == null ? null : CheckInterpreter(interpreter, "Text"));

        /// <summary>
        /// Die aktuelle Figure als SVG oder PDF (Vektorgrafik, z. B. für LaTeX) in den Projektordner (wie exportgraphics);
        /// width: Breite in Pixeln, cellHeight: Höhe eines Teilbilds. PNG gibt es über den Knopf am Diagramm.
        /// </summary>
        public static void Exportgraphics(string file, int width = 640, int cellHeight = 300)
        {
            if (string.IsNullOrWhiteSpace(file)) throw new ArgumentException("Exportgraphics: Dateiname fehlt");
            if (!file.EndsWith(".svg", StringComparison.OrdinalIgnoreCase) && !file.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException($"Exportgraphics: \"{file}\" geht nicht, nur .svg oder .pdf (PNG über den Knopf am Diagramm)");
            if (width < 100 || cellHeight < 80) throw new ArgumentException("Exportgraphics: mindestens 100 × 80 Pixel");
            var reply = Ask("export", w => { w.WriteString("name", file); w.WriteNumber("width", width); w.WriteNumber("height", cellHeight); });
            if (reply != null && reply.Contains("\"error\""))
            {
                using var d = JsonDocument.Parse(reply);
                throw new InvalidOperationException($"Exportgraphics: {d.RootElement.GetProperty("error").GetString()}");
            }
        }

        private static bool OnOff(string v, string fn) => v?.ToLowerInvariant() switch
        {
            "on" => true, "off" => false,
            _ => throw new ArgumentException($"{fn}: \"{v}\" geht nicht, nur \"on\" oder \"off\""),
        };
    }
}
