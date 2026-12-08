// Grafikobjekte wie in MATLAB: Patch (gefülltes Vieleck), Hgtransform/Makehgtform (Gruppe mit änderbarer
// Transformationsmatrix für ihre Kinder), Animatedline (Linie, die Punkte dazubekommt) und Drawnow/Pause.
//
//   var t = Hgtransform();
//   Patch(t, new[] { -1.0, 1, 0 }, new[] { 0.0, 0, 2 }, "#2563eb");
//   var spur = Animatedline("#888");
//   for (double phi = 0; phi < 6.3; phi += 0.05)
//   {
//       t.Matrix = Makehgtform("translate", new[] { Math.Cos(phi) * 5, Math.Sin(phi) * 5, 0 }, "zrotate", phi);
//       spur.AddPoints(Math.Cos(phi) * 5, Math.Sin(phi) * 5);
//       Drawnow(); Pause(0.02);
//   }
//
// Gezeichnet wird zweidimensional (x, y); z und Drehungen um x/y wirken nur über die Matrix. Gegenseite:
// web/src/script/host.ts (Operationen patch, hgtransform, hg-set, plot mit id, al-add, al-clear, drawnow, pause),
// Darstellung in web/src/ui/figure-render.ts (Transformationen) und web/src/ui/scope.ts (Patches).
#nullable disable
using System;
using System.Linq;
using System.Text.Json;

namespace MatPerfekt.Scripting
{
    /// <summary>Grafikobjekt mit Kennung (Patch, Hgtransform, Animatedline)</summary>
    public abstract class GraphicsObject
    {
        private static int next;
        protected GraphicsObject() { Id = $"g{++next}"; }
        /// <summary>Kennung, unter der die Oberfläche das Objekt kennt</summary>
        public string Id { get; }
    }

    /// <summary>Gruppe wie hgtransform: Matrix (4×4) wirkt auf alle Kinder (Patch, Plot, Text, weitere Gruppen).</summary>
    public sealed class Hgtransform : GraphicsObject
    {
        private Matrix matrix = Matrix.Eye(4);
        private bool visible = true;
        internal Hgtransform(Hgtransform parent)
        {
            Parent = parent;
            Script.Ask("hgtransform", w => { w.WriteString("id", Id); if (parent != null) w.WriteString("parent", parent.Id); Script.WriteMatrix(w, matrix); });
        }
        public Hgtransform Parent { get; }
        /// <summary>Transformationsmatrix (4×4, wie von Makehgtform); Setzen zeichnet die Kinder neu</summary>
        public Matrix Matrix
        {
            get => matrix;
            set
            {
                if (value == null || value.Rows != 4 || value.Cols != 4) throw new ArgumentException($"Hgtransform.Matrix: 4×4-Matrix erwartet, nicht {value?.Rows}×{value?.Cols}");
                matrix = value;
                Script.Ask("hg-set", w => { w.WriteString("id", Id); Script.WriteMatrix(w, value); });
            }
        }
        /// <summary>Kinder zeigen oder verbergen</summary>
        public bool Visible
        {
            get => visible;
            set { visible = value; Script.Ask("hg-set", w => { w.WriteString("id", Id); w.WriteBoolean("visible", value); }); }
        }
    }

    /// <summary>Gefülltes Vieleck (wie patch)</summary>
    public sealed class Patch : GraphicsObject
    {
        internal Patch(Hgtransform parent, double[] x, double[] y, string color, string edge, double alpha, double width)
        {
            if (x == null || y == null || x.Length != y.Length) throw new ArgumentException($"Patch: x und y brauchen gleich viele Werte ({x?.Length}, {y?.Length})");
            if (x.Length < 2) throw new ArgumentException("Patch: mindestens zwei Punkte");
            if (!(alpha >= 0 && alpha <= 1)) throw new ArgumentException($"Patch: alpha muss zwischen 0 und 1 liegen, nicht {alpha}");
            Parent = parent;
            Script.Ask("patch", w =>
            {
                w.WriteString("id", Id); if (parent != null) w.WriteString("parent", parent.Id);
                Script.WriteNumbers(w, "x", x); Script.WriteNumbers(w, "y", y);
                if (color != null) w.WriteString("color", color);
                if (edge != null) w.WriteString("edge", edge);
                w.WriteNumber("alpha", alpha); w.WriteNumber("width", width);
            });
        }
        public Hgtransform Parent { get; }
    }

    /// <summary>Linie, die mit AddPoints wächst (wie animatedline); maxPoints: nur die letzten Punkte behalten</summary>
    public sealed class Animatedline : GraphicsObject
    {
        internal Animatedline(Hgtransform parent, string color, double width, string style, int maxPoints, string label)
        {
            if (maxPoints < 1) throw new ArgumentException("Animatedline: maxPoints muss mindestens 1 sein");
            Parent = parent;
            MaximumNumPoints = maxPoints;
            Script.Ask("plot", w =>
            {
                w.WriteString("id", Id); if (parent != null) w.WriteString("parent", parent.Id);
                w.WriteStartArray("x"); w.WriteEndArray(); w.WriteStartArray("y"); w.WriteEndArray();
                w.WriteString("label", label ?? ""); if (label == null) w.WriteBoolean("nolegend", true);
                if (style != null) w.WriteString("style", style);
                if (color != null) w.WriteString("color", color);
                w.WriteNumber("width", width); w.WriteNumber("max", maxPoints);
            });
        }
        public Hgtransform Parent { get; }
        public int MaximumNumPoints { get; }
        /// <summary>Ein Punkt dazu (wie addpoints)</summary>
        public void AddPoints(double x, double y) => AddPoints(new[] { x }, new[] { y });
        /// <summary>Mehrere Punkte dazu</summary>
        public void AddPoints(double[] x, double[] y)
        {
            if (x.Length != y.Length) throw new ArgumentException($"AddPoints: x hat {x.Length}, y hat {y.Length} Werte");
            Script.Ask("al-add", w => { w.WriteString("id", Id); Script.WriteNumbers(w, "x", x); Script.WriteNumbers(w, "y", y); });
        }
        /// <summary>Alle Punkte weg (wie clearpoints)</summary>
        public void ClearPoints() => Script.Ask("al-clear", w => w.WriteString("id", Id));
    }

    public static partial class Script
    {
        internal static void WriteMatrix(Utf8JsonWriter w, Matrix m)
        {
            w.WriteStartArray("matrix");
            for (int i = 0; i < 4; i++) for (int j = 0; j < 4; j++) w.WriteNumberValue(double.IsFinite(m[i, j]) ? m[i, j] : 0);
            w.WriteEndArray();
        }

        /// <summary>Gruppe im aktuellen Diagramm (wie hgtransform); parent: übergeordnete Gruppe</summary>
        public static Hgtransform Hgtransform(Hgtransform parent = null) => new(parent);

        /// <summary>
        /// Transformationsmatrix 4×4 (wie makehgtform): Paare aus Art und Wert, z. B. Makehgtform("translate", new[] { x, y, 0 },
        /// "zrotate", phi). Arten: translate [x y z], scale s oder [sx sy sz], xrotate, yrotate, zrotate (Bogenmaß).
        /// Mehrere werden der Reihe nach multipliziert (M = M1 · M2 …): die letzte wirkt zuerst auf die Punkte.
        /// </summary>
        public static Matrix Makehgtform(params object[] spec)
        {
            spec ??= Array.Empty<object>();
            if (spec.Length % 2 != 0) throw new ArgumentException("Makehgtform: Paare aus Art und Wert erwartet, z. B. (\"zrotate\", phi)");
            var m = Matrix.Eye(4);
            for (int k = 0; k < spec.Length; k += 2)
            {
                var kind = (spec[k] as string)?.ToLowerInvariant() ?? throw new ArgumentException($"Makehgtform: an Stelle {k + 1} wird eine Art erwartet (\"translate\" …)");
                double[] v = spec[k + 1] switch
                {
                    double d => new[] { d }, int i => new[] { (double)i }, float f => new[] { (double)f },
                    double[] a => a, int[] a => a.Select(e => (double)e).ToArray(),
                    Matrix mm => mm.ToArray(),
                    _ => throw new ArgumentException($"Makehgtform: Wert für {kind} muss eine Zahl oder ein Vektor sein"),
                };
                var t = Matrix.Eye(4);
                double c, s;
                switch (kind)
                {
                    case "translate":
                        if (v.Length is not (2 or 3)) throw new ArgumentException("Makehgtform: translate braucht [x y z] oder [x y]");
                        t[0, 3] = v[0]; t[1, 3] = v[1]; if (v.Length == 3) t[2, 3] = v[2];
                        break;
                    case "scale":
                        if (v.Length == 1) { t[0, 0] = t[1, 1] = t[2, 2] = v[0]; }
                        else if (v.Length == 3) { t[0, 0] = v[0]; t[1, 1] = v[1]; t[2, 2] = v[2]; }
                        else throw new ArgumentException("Makehgtform: scale braucht eine Zahl oder [sx sy sz]");
                        break;
                    case "xrotate": One(v, kind); (c, s) = (Math.Cos(v[0]), Math.Sin(v[0])); t[1, 1] = c; t[1, 2] = -s; t[2, 1] = s; t[2, 2] = c; break;
                    case "yrotate": One(v, kind); (c, s) = (Math.Cos(v[0]), Math.Sin(v[0])); t[0, 0] = c; t[0, 2] = s; t[2, 0] = -s; t[2, 2] = c; break;
                    case "zrotate": One(v, kind); (c, s) = (Math.Cos(v[0]), Math.Sin(v[0])); t[0, 0] = c; t[0, 1] = -s; t[1, 0] = s; t[1, 1] = c; break;
                    default: throw new ArgumentException($"Makehgtform: \"{spec[k]}\" gibt es nicht (translate, scale, xrotate, yrotate, zrotate)");
                }
                m = m * t;
            }
            return m;

            static void One(double[] v, string kind) { if (v.Length != 1) throw new ArgumentException($"Makehgtform: {kind} braucht einen Winkel"); }
        }

        /// <summary>Gefülltes Vieleck im aktuellen Diagramm (wie patch(x, y, c)); edge: Randfarbe ("none": ohne Rand), alpha: Deckkraft 0…1</summary>
        public static Patch Patch(double[] x, double[] y, string color = null, string edge = null, double alpha = 1, double width = 1) =>
            new(null, x, y, color, edge, alpha, width);

        /// <summary>Gefülltes Vieleck als Kind einer Gruppe (wie patch(…, 'Parent', t))</summary>
        public static Patch Patch(Hgtransform parent, double[] x, double[] y, string color = null, string edge = null, double alpha = 1, double width = 1) =>
            new(parent ?? throw new ArgumentNullException(nameof(parent)), x, y, color, edge, alpha, width);

        /// <summary>Linie als Kind einer Gruppe (wie plot(…, 'Parent', t)); ohne label ohne Legende</summary>
        public static void Plot(Hgtransform parent, double[] x, double[] y, string color = null, double width = 2, string style = null, string label = null)
        {
            if (parent == null) throw new ArgumentNullException(nameof(parent));
            if (x.Length != y.Length) throw new ArgumentException($"Plot: x hat {x.Length}, y hat {y.Length} Werte");
            Ask("plot", w =>
            {
                w.WriteString("parent", parent.Id); WriteArray(w, "x", x); WriteArray(w, "y", y);
                w.WriteString("label", label ?? ""); if (label == null) w.WriteBoolean("nolegend", true);
                if (style != null) w.WriteString("style", style); if (color != null) w.WriteString("color", color); w.WriteNumber("width", width);
            });
        }

        /// <summary>Text als Kind einer Gruppe (wie text(…, 'Parent', t))</summary>
        public static void Text(Hgtransform parent, double x, double y, string text, string color = null)
        {
            if (parent == null) throw new ArgumentNullException(nameof(parent));
            Ask("point", w => { w.WriteString("parent", parent.Id); w.WriteNumber("x", x); w.WriteNumber("y", y); w.WriteString("text", text ?? ""); if (color != null) w.WriteString("color", color); w.WriteString("marker", "none"); });
        }

        /// <summary>Linie im aktuellen Diagramm, die mit AddPoints wächst (wie animatedline)</summary>
        public static Animatedline Animatedline(string color = null, double width = 2, string style = null, int maxPoints = 1_000_000, string label = null) =>
            new(null, color, width, style, maxPoints, label);

        /// <summary>Wachsende Linie als Kind einer Gruppe</summary>
        public static Animatedline Animatedline(Hgtransform parent, string color = null, double width = 2, string style = null, int maxPoints = 1_000_000, string label = null) =>
            new(parent ?? throw new ArgumentNullException(nameof(parent)), color, width, style, maxPoints, label);

        /// <summary>
        /// Zwischenstand der Diagramme an die Oberfläche (wie drawnow): Im Skript-Editor erscheinen die Figuren schon während
        /// des Laufs (höchstens etwa 30 Bilder je Sekunde, häufigere Aufrufe kosten fast nichts). In Rückrufen von Interact
        /// und Live ohne Wirkung: Nach jedem Takt gehen die Diagramme ohnehin an die Oberfläche.
        /// </summary>
        public static void Drawnow() => Host.Call("drawnow", "{}");

        /// <summary>Wartet seconds Sekunden (wie pause, höchstens 10 s je Aufruf); in Rückrufen von Interact und Live ohne Wirkung</summary>
        public static void Pause(double seconds)
        {
            if (!(seconds >= 0)) throw new ArgumentException($"Pause: Sekunden ≥ 0 erwartet, nicht {seconds}");
            Ask("pause", w => w.WriteNumber("seconds", Math.Min(seconds, 10)));
        }
    }
}
