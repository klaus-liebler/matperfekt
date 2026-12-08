// Interaktive Versuche (wie ipywidgets "interact" bzw. die Versuche aus rt_labor): Bedienelemente, Neuberechnung bei
// jeder Änderung, ein Takt für laufende Versuche, Messwerte, Linienschreiber und Animationsflächen.
//
//   var K = Slider("K_P", 0.1, 10, 1);
//   var art = Choice("Regler", "P", "PI");
//   Interact(() => {
//       var R = art == "PI" ? Pid(K, K / 5) : Pid(K);
//       Step(Feedback(R * Tf(1, new[] { 2.0, 3, 1 }), 1));
//       Readout("K_P", K.Value);
//   });
//
// Die Gegenseite in der Web-App: web/src/script/host.ts (Operationen control, interact, live, readout, strip, scene,
// signal) und web/src/tutorial/experiment.ts. Aufrufe aus der Oberfläche kommen über Ui.Dispatch.
#nullable disable
using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;

namespace MatPerfekt.Scripting
{
    /// <summary>Ein Bedienelement im Eingabebereich. Name ist zugleich die Beschriftung.</summary>
    public abstract class Control
    {
        /// <summary>Abgeleitete Klassen melden sich am Ende ihres Konstruktors mit Ui.Register an (dann sind ihre Felder gesetzt).</summary>
        protected Control(string name) { Name = name; }
        public string Name { get; }
        internal abstract string Kind { get; }
        internal abstract void Describe(Utf8JsonWriter w);
        internal abstract void Take(JsonElement v);
        /// <summary>Grau und nicht bedienbar (z. B. „Ihr Ruder“ nur im Handbetrieb).</summary>
        public bool Enabled { get => enabled; set { if (enabled != value) { enabled = value; Ui.Send("enable", w => { w.WriteString("name", Name); w.WriteBoolean("on", value); }); } } }
        private bool enabled = true;
    }

    /// <summary>Schieberegler mit Zahlenfeld. Wird wie eine Zahl benutzt: K * 2.</summary>
    public sealed class Slider : Control
    {
        internal Slider(string name, double min, double max, double value, string unit, int digits, bool log) : base(name)
        {
            if (!(min < max)) throw new ArgumentException($"Slider {name}: min muss kleiner als max sein");
            if (log && min <= 0) throw new ArgumentException($"Slider {name}: logarithmisch geht nur mit min > 0");
            (Min, Max, Unit, Digits, Log) = (min, max, unit ?? "", digits, log);
            this.value = Math.Clamp(value, min, max);
            Ui.Register(this);
        }
        public double Min { get; private set; }
        public double Max { get; private set; }
        public string Unit { get; private set; }
        public int Digits { get; }
        public bool Log { get; }
        private double value;
        /// <summary>Setzen aus dem Skript verschiebt auch den Regler.</summary>
        public double Value { get => value; set { this.value = Math.Clamp(value, Min, Max); Ui.Send("value", w => { w.WriteString("name", Name); w.WriteNumber("value", this.value); }); } }
        public static implicit operator double(Slider s) => s.value;
        /// <summary>Neuer Bereich (und Einheit); der Regler bleibt an derselben relativen Stelle.</summary>
        public void SetRange(double min, double max, string unit = null)
        {
            if (!(min < max)) throw new ArgumentException($"Slider {Name}: min muss kleiner als max sein");
            double a = (value - Min) / (Max - Min);
            (Min, Max) = (min, max);
            if (unit != null) Unit = unit;
            value = Math.Clamp(Math.Round(min + a * (max - min), Math.Clamp(Digits, 0, 15)), min, max);
            Ui.Register(this);
        }
        internal override string Kind => "slider";
        internal override void Describe(Utf8JsonWriter w)
        {
            w.WriteNumber("min", Min); w.WriteNumber("max", Max); w.WriteNumber("value", value);
            w.WriteString("unit", Unit); w.WriteNumber("digits", Digits); w.WriteBoolean("log", Log);
        }
        internal override void Take(JsonElement v) => value = Math.Clamp(v.GetDouble(), Min, Max);
        /// <summary>Der Wert, wie bei einer Zahl ($"{K}")</summary>
        public override string ToString() => Script.Num(value);
    }

    /// <summary>Auswahlliste. Wird wie ein Text benutzt: art == "PI".</summary>
    public sealed class Choice : Control
    {
        internal Choice(string name, string[] options, string value) : base(name)
        {
            if (options == null || options.Length == 0) throw new ArgumentException($"Choice {name}: keine Auswahl angegeben");
            Options = options;
            this.value = value ?? options[0];
            if (!options.Contains(this.value)) throw new ArgumentException($"Choice {name}: {value} steht nicht in der Auswahl");
            Ui.Register(this);
        }
        public string[] Options { get; }
        private string value;
        public string Value { get => value; set { if (!Options.Contains(value)) throw new ArgumentException($"{value} steht nicht in der Auswahl"); this.value = value; Ui.Send("value", w => { w.WriteString("name", Name); w.WriteString("value", value); }); } }
        public int Index => Array.IndexOf(Options, value);
        public static implicit operator string(Choice c) => c.value;
        internal override string Kind => "choice";
        internal override void Describe(Utf8JsonWriter w)
        {
            w.WriteStartArray("options"); foreach (var o in Options) w.WriteStringValue(o); w.WriteEndArray();
            w.WriteString("value", value);
        }
        internal override void Take(JsonElement v) { var s = v.GetString(); if (Options.Contains(s)) value = s; }
        /// <summary>Der Wert, wie bei einem Text ($"{art}")</summary>
        public override string ToString() => value;
    }

    /// <summary>Schalter (Kästchen). Wird wie ein bool benutzt: if (wind) …</summary>
    public sealed class Toggle : Control
    {
        internal Toggle(string name, bool value) : base(name) { this.value = value; Ui.Register(this); }
        private bool value;
        public bool Value { get => value; set { this.value = value; Ui.Send("value", w => { w.WriteString("name", Name); w.WriteBoolean("value", value); }); } }
        public static implicit operator bool(Toggle t) => t.value;
        internal override string Kind => "toggle";
        internal override void Describe(Utf8JsonWriter w) => w.WriteBoolean("value", value);
        internal override void Take(JsonElement v) => value = v.ValueKind == JsonValueKind.True;
        public override string ToString() => value.ToString();
    }

    /// <summary>Taster: führt die Aktion aus, danach rechnet Interact neu.</summary>
    public sealed class Button : Control
    {
        internal Button(string name, Action action) : base(name) { Action = action ?? (() => { }); Ui.Register(this); }
        public Action Action { get; }
        internal override string Kind => "button";
        internal override void Describe(Utf8JsonWriter w) { }
        internal override void Take(JsonElement v) { }
    }

    /// <summary>Ziehbarer Punkt in einem Diagramm. Draw(h) zeigt ihn im aktuellen Diagramm; Ziehen rechnet Interact neu.</summary>
    public sealed class Handle : Control
    {
        internal Handle(string name, double x, double y, string color) : base(name) { (X, Y, Color) = (x, y, color); Ui.Register(this); }
        public double X { get; set; }
        public double Y { get; set; }
        public string Color { get; }
        /// <summary>Grenzen beim Ziehen; NaN: keine</summary>
        public double XMin { get; set; } = double.NaN;
        public double XMax { get; set; } = double.NaN;
        public double YMin { get; set; } = double.NaN;
        public double YMax { get; set; } = double.NaN;
        internal override string Kind => "handle";
        internal override void Describe(Utf8JsonWriter w) { }
        internal override void Take(JsonElement v)
        {
            double Clamp(double a, double lo, double hi) => Math.Min(double.IsNaN(hi) ? a : hi, Math.Max(double.IsNaN(lo) ? a : lo, a));
            X = Clamp(v[0].GetDouble(), XMin, XMax);
            Y = Clamp(v[1].GetDouble(), YMin, YMax);
        }
        public override string ToString() => $"{Name} = ({Script.Num(X)}, {Script.Num(Y)})";
    }

    /// <summary>Linienschreiber für laufende Versuche: gleitendes Zeitfenster, Punkte kommen mit Add(t, …) dazu.</summary>
    public sealed class Strip
    {
        private static int next;
        internal Strip(string title, double window, string[] names, string[] colors, double ymin, double ymax, string xlabel, string[] styles)
        {
            Id = ++next;
            Names = names;
            Ui.Send("strip", w =>
            {
                w.WriteNumber("id", Id); w.WriteString("title", title ?? ""); w.WriteNumber("window", window); w.WriteString("xlabel", xlabel ?? "t in s");
                w.WriteStartArray("names"); foreach (var n in names) w.WriteStringValue(n); w.WriteEndArray();
                w.WriteStartArray("colors"); foreach (var c in colors ?? Array.Empty<string>()) w.WriteStringValue(c ?? ""); w.WriteEndArray();
                w.WriteStartArray("styles"); foreach (var s in styles ?? Array.Empty<string>()) w.WriteStringValue(s ?? ""); w.WriteEndArray();
                Script.WriteNumbers(w, "ylim", new[] { ymin, ymax });
            });
        }
        public int Id { get; }
        public string[] Names { get; }
        /// <summary>Ein Zeitpunkt mit je einem Wert für jede Linie (in der Reihenfolge der Namen).</summary>
        public void Add(double t, params double[] values)
        {
            if (values.Length != Names.Length) throw new ArgumentException($"Strip: {Names.Length} Werte erwartet, nicht {values.Length}");
            Ui.Send("strip-add", w => { w.WriteNumber("id", Id); w.WriteNumber("t", t); Script.WriteNumbers(w, "v", values); });
        }
        public void Clear() => Ui.Send("strip-clear", w => w.WriteNumber("id", Id));
        /// <summary>Bänder (z. B. Toleranzband um den Sollwert) und Hilfslinien</summary>
        public void Band(double y0, double y1, string color = null) => Ui.Send("strip-band", w => { w.WriteNumber("id", Id); w.WriteNumber("y0", y0); w.WriteNumber("y1", y1); if (color != null) w.WriteString("color", color); });
    }

    /// <summary>Animationsfläche: Grafikobjekte mit Formeln über Signale (Format: web/src/anim/scene.ts).</summary>
    public sealed class Scene
    {
        private static int next;
        internal Scene(string json) { Id = ++next; Json = json; }
        public int Id { get; }
        public string Json { get; }
        /// <summary>Zeigt die Fläche im Experimentierbereich (Gewicht: Anteil an der Höhe)</summary>
        public Scene Show(double weight = 1)
        {
            Ui.Send("scene", w => { w.WriteNumber("id", Id); w.WriteNumber("weight", weight); w.WritePropertyName("scene"); w.WriteRawValue(Json); });
            return this;
        }
        /// <summary>Spuren leeren, Signale auf Anfangswerte</summary>
        public void Reset() => Ui.Send("scene-reset", w => w.WriteNumber("id", Id));
    }

    public static class Ui
    {
        internal static readonly List<Control> Controls = new();
        private static Action interact;
        private static Action<double> live;
        private static Action<string> click;
        /// <summary>Während einer Antwort auf die Oberfläche werden Meldungen gesammelt und auf einmal geschickt.</summary>
        private static List<string> batch;

        internal static void Register(Control c)
        {
            var old = Controls.FindIndex(x => x.Name == c.Name);
            if (old >= 0 && !ReferenceEquals(Controls[old], c)) throw new ArgumentException($"Ein Bedienelement \"{c.Name}\" gibt es schon (Namen müssen eindeutig sein)");
            if (old >= 0) Controls.RemoveAt(old);
            Controls.Add(c);
            Send("control", w =>
            {
                w.WriteString("kind", c.Kind); w.WriteString("name", c.Name);
                c.Describe(w);
            });
        }

        internal static void Send(string op, Action<Utf8JsonWriter> body)
        {
            var ms = new MemoryStream();
            using (var w = new Utf8JsonWriter(ms))
            {
                w.WriteStartObject();
                w.WriteString("op", op);
                body(w);
                w.WriteEndObject();
            }
            var json = Encoding.UTF8.GetString(ms.ToArray());
            if (batch != null) batch.Add(json);
            else Host.Call("ui", "[" + json + "]");
        }

        /// <summary>Neuer Versuch: alle Bedienelemente und Rückrufe vergessen (beim Start eines Skripts).</summary>
        public static void Reset()
        {
            Controls.Clear();
            interact = null;
            live = null;
            click = null;
            batch = null;
        }

        internal static void SetInteract(Action f)
        {
            interact = f ?? throw new ArgumentNullException(nameof(f));
            Send("interact", w => { });
            Redraw();
        }

        internal static void SetLive(Action<double> f)
        {
            live = f ?? throw new ArgumentNullException(nameof(f));
            Send("live", w => { });
        }

        internal static void SetClick(Action<string> f) => click = f ?? throw new ArgumentNullException(nameof(f));

        private static void Redraw()
        {
            if (interact == null) return;
            // Diagramme von vorn (direkt, Plot-Aufrufe gehen nicht über die Sammelmeldung), Messwerte von vorn (in der Sammelmeldung)
            Host.Call("redraw", "{}");
            Send("redraw", w => { });
            interact();
        }

        /// <summary>
        /// Aufruf aus der Oberfläche (Interop.UiDispatch): {"values": {name: wert}, "press": name, "click": id, "tick": dt}.
        /// Erst die Werte der Bedienelemente übernehmen, dann Taster, Takt bzw. Neuberechnung. Antwort: null oder Fehlertext.
        /// </summary>
        public static string Dispatch(string json)
        {
            batch = new List<string>();
            try
            {
                using var doc = JsonDocument.Parse(json);
                var r = doc.RootElement;
                var changed = false;
                if (r.TryGetProperty("values", out var values))
                    foreach (var v in values.EnumerateObject())
                    {
                        var c = Controls.FirstOrDefault(x => x.Name == v.Name);
                        if (c == null) continue;
                        c.Take(v.Value);
                        changed = true;
                    }
                if (r.TryGetProperty("press", out var press))
                {
                    var b = Controls.OfType<Button>().FirstOrDefault(x => x.Name == press.GetString());
                    if (b != null) { b.Action(); changed = true; }
                }
                if (r.TryGetProperty("click", out var id) && click != null) { click(id.GetString()); changed = true; }
                if (r.TryGetProperty("tick", out var tick) && live != null) live(tick.GetDouble());
                else if (changed || r.TryGetProperty("redraw", out _)) Redraw();
                return null;
            }
            catch (Exception e) { return $"{e.GetType().Name}: {e.Message}"; }
            finally
            {
                var list = batch;
                batch = null;
                if (list.Count > 0) Host.Call("ui", "[" + string.Join(",", list) + "]");
            }
        }

        // ---- Anonyme Objekte als JSON (Scene(new { … })) ----
        internal static string ToJson(object value)
        {
            var ms = new MemoryStream();
            using (var w = new Utf8JsonWriter(ms)) Write(w, value);
            return Encoding.UTF8.GetString(ms.ToArray());
        }

        private static void Write(Utf8JsonWriter w, object v)
        {
            switch (v)
            {
                case null: w.WriteNullValue(); break;
                case string s: w.WriteStringValue(s); break;
                case bool b: w.WriteBooleanValue(b); break;
                case double d: if (double.IsFinite(d)) w.WriteNumberValue(d); else w.WriteNullValue(); break;
                case float f: w.WriteNumberValue(f); break;
                case int i: w.WriteNumberValue(i); break;
                case long l: w.WriteNumberValue(l); break;
                case decimal m: w.WriteNumberValue(m); break;
                case IDictionary dict:
                    w.WriteStartObject();
                    foreach (DictionaryEntry e in dict) { w.WritePropertyName(Convert.ToString(e.Key, CultureInfo.InvariantCulture)); Write(w, e.Value); }
                    w.WriteEndObject();
                    break;
                case IEnumerable list:
                    w.WriteStartArray();
                    foreach (var e in list) Write(w, e);
                    w.WriteEndArray();
                    break;
                default:
                    w.WriteStartObject();
                    foreach (var p in v.GetType().GetProperties()) { w.WritePropertyName(p.Name); Write(w, p.GetValue(v)); }
                    w.WriteEndObject();
                    break;
            }
        }
    }

    public static partial class Script
    {
        internal static void WriteNumbers(Utf8JsonWriter w, string name, IEnumerable<double> v) => WriteArray(w, name, v);

        /// <summary>Schieberegler im Eingabebereich. log: logarithmische Teilung (min > 0).</summary>
        public static Slider Slider(string name, double min, double max, double value, string unit = "", int digits = 2, bool log = false) =>
            new(name, min, max, value, unit, digits, log);

        /// <summary>Auswahlliste, z. B. Choice("Regler", "P", "PI", "PID"). Die erste Option ist gewählt.</summary>
        public static Choice Choice(string name, params string[] options) => new(name, options, null);

        /// <summary>Auswahlliste mit vorgewählter Option.</summary>
        public static Choice Choice(string name, string[] options, string value) => new(name, options, value);

        public static Toggle Toggle(string name, bool value = false) => new(name, value);

        public static Button Button(string name, Action action) => new(name, action);

        /// <summary>Ziehbarer Punkt; im Diagramm mit Draw(h) zeigen.</summary>
        public static Handle Handle(string name, double x, double y, string color = null) => new(name, x, y, color);

        /// <summary>Rechnet f jetzt und nach jeder Änderung an einem Bedienelement neu (Diagramme und Messwerte werden ersetzt).</summary>
        public static void Interact(Action f) => Ui.SetInteract(f);

        /// <summary>Laufender Versuch: f(dt) je Bild (dt in Sekunden, höchstens 0,1), solange der Versuch sichtbar ist.</summary>
        public static void Live(Action<double> f) => Ui.SetLive(f);

        /// <summary>Wechselt im Tutorial zum Versuch mit dieser id (z. B. am Ende eines Wegweisers).</summary>
        public static void OpenExperiment(string id) => Ui.Send("open", w => w.WriteString("id", id));

        /// <summary>Klick auf ein Objekt einer Animationsfläche, das onClick hat: f(id des Objekts). Danach wird neu gerechnet (Interact).</summary>
        public static void OnClick(Action<string> f) => Ui.SetClick(f);

        /// <summary>Messwert unter dem Experimentierbereich. ok färbt grün (true) oder rot (false).</summary>
        public static void Readout(string name, double value, string unit = "", int digits = 2, bool? ok = null) =>
            Readout(name, Decimal(value, digits) + (unit == "" ? "" : " " + unit), ok);

        /// <summary>Zahl mit Dezimalkomma und echtem Minuszeichen, ohne „−0“; NaN: „—“, unendlich: „∞“.</summary>
        public static string Decimal(double value, int digits = 2)
        {
            if (double.IsNaN(value)) return "—";
            if (double.IsInfinity(value)) return value > 0 ? "∞" : "−∞";
            var text = value.ToString("F" + Math.Clamp(digits, 0, 10), CultureInfo.InvariantCulture);
            if (text.TrimStart('-').All(ch => ch == '0' || ch == '.')) text = text.TrimStart('-');
            return text.Replace('.', ',').Replace('-', '−');
        }

        public static void Readout(string name, string text, bool? ok = null) =>
            Ui.Send("readout", w => { w.WriteString("name", name); w.WriteString("text", text ?? ""); if (ok is bool b) w.WriteBoolean("ok", b); });

        /// <summary>Linienschreiber mit Zeitfenster window (s), je Name eine Linie. Farben und Stile ("dash") optional; ymin/ymax NaN: automatisch.</summary>
        public static Strip Strip(string title, double window, string[] names, string[] colors = null, double ymin = double.NaN, double ymax = double.NaN, string xlabel = "t in s", string[] styles = null) =>
            new(title, window, names, colors, ymin, ymax, xlabel, styles);

        /// <summary>Animationsfläche aus JSON (Format: Dokumentation „Animation“).</summary>
        public static Scene Scene(string json)
        {
            using var _ = JsonDocument.Parse(json); // früh melden, wenn das JSON kaputt ist
            return new Scene(json);
        }

        /// <summary>Animationsfläche aus einem anonymen Objekt: new { width = 800, height = 400, objects = new object[] { … } }.</summary>
        public static Scene Scene(object scene) => new(Ui.ToJson(scene));

        /// <summary>Setzt Signale für alle Animationsflächen, z. B. Signal("psi", psi).</summary>
        public static void Signal(string name, double value) => Ui.Send("signal", w => { w.WriteString("name", name); if (double.IsFinite(value)) w.WriteNumber("value", value); else w.WriteNull("value"); });

        public static void Signal(string name, string value) => Ui.Send("signal", w => { w.WriteString("name", name); w.WriteString("value", value); });

        // ---- Zusätze für Diagramme ----
        /// <summary>Waagrechte Hilfslinie mit Beschriftung.</summary>
        public static void YLine(double y, string text = null, string color = null) => Ask("guide", w => { w.WriteNumber("y", y); if (text != null) w.WriteString("text", text); if (color != null) w.WriteString("color", color); });
        /// <summary>Senkrechte Hilfslinie mit Beschriftung.</summary>
        public static void XLine(double x, string text = null, string color = null) => Ask("guide", w => { w.WriteNumber("x", x); if (text != null) w.WriteString("text", text); if (color != null) w.WriteString("color", color); });
        /// <summary>Waagrechtes Band zwischen y0 und y1 (Toleranzband).</summary>
        public static void Band(double y0, double y1, string color = null) => Ask("band", w => { WriteArray(w, "y", new[] { y0, y1 }); if (color != null) w.WriteString("color", color); });
        /// <summary>Senkrechtes Band zwischen x0 und x1.</summary>
        public static void XBand(double x0, double x1, string color = null) => Ask("band", w => { WriteArray(w, "x", new[] { x0, x1 }); if (color != null) w.WriteString("color", color); });
        /// <summary>Gefüllte Fläche zwischen y0 und y1 über x.</summary>
        public static void Fill(double[] x, double[] y0, double[] y1, string color = null) => Ask("fill", w => { WriteArray(w, "x", x); WriteArray(w, "y0", y0); WriteArray(w, "y1", y1); if (color != null) w.WriteString("color", color); });
        public static void Fill(double[] x, double y0, double[] y1, string color = null) => Fill(x, x.Select(_ => y0).ToArray(), y1, color);
        /// <summary>Beschrifteter Punkt; marker: "o", "x" oder "s"; label: Eintrag in der Legende.</summary>
        public static void Point(double x, double y, string text = null, string color = null, string marker = "o", string label = null) =>
            PointAt(x, y, text, color, marker, label, null);
        private static void PointAt(double x, double y, string text, string color, string marker, string label, string interpreter) =>
            Ask("point", w => { w.WriteNumber("x", x); w.WriteNumber("y", y); if (text != null) w.WriteString("text", text); if (color != null) w.WriteString("color", color); w.WriteString("marker", marker ?? "o"); if (label != null) w.WriteString("label", label); if (interpreter != null) w.WriteString("interpreter", interpreter); });
        /// <summary>Gleicher Maßstab auf beiden Achsen (s-Ebene, Ortskurve).</summary>
        public static void AxisEqual() => Ask("labels", w => w.WriteBoolean("equal", true));
        /// <summary>Zeigt einen ziehbaren Punkt im aktuellen Diagramm.</summary>
        public static void Draw(Handle h, string label = null) =>
            Ask("handle", w => { w.WriteString("id", h.Name); w.WriteNumber("x", h.X); w.WriteNumber("y", h.Y); if (h.Color != null) w.WriteString("color", h.Color); if (label != null) w.WriteString("label", label); });
        /// <summary>Linie mit fester Farbe und Breite; ohne Name ohne Legende.</summary>
        public static void Plot(double[] x, double[] y, string label, string style, string color, double width = 2)
        {
            if (x.Length != y.Length) throw new ArgumentException($"Plot: x hat {x.Length}, y hat {y.Length} Werte");
            Ask("plot", w => { WriteArray(w, "x", x); WriteArray(w, "y", y); w.WriteString("label", label ?? ""); if (label == null) w.WriteBoolean("nolegend", true); if (style != null) w.WriteString("style", style); if (color != null) w.WriteString("color", color); w.WriteNumber("width", width); });
        }
    }
}
