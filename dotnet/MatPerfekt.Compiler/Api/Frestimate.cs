// MatPerfekt Skript-API: Frequenzgang eines Modells durch Sinus-Anregung messen (wie frestimate mit sinestream in
// Simulink Control Design; „Bode-Plotter“ in BORIS). Gerechnet wird im Simulationskern, die Fourier-Auswertung steht
// in web/src/engine/frestimate.ts. Ergebnis ist ein Frd wie bei Spa/Etfe, Bode(frd, G) zeichnet beides.
#nullable disable
using System;
using System.Linq;
using System.Numerics;
using System.Text.Json;

namespace MatPerfekt.Scripting
{
    public static partial class Script
    {
        /// <summary>
        /// Frequenzgang durch Sinus-Anregung: auf das Signal input ("Block" oder "Block:1" für Ausgang 1) wird je Kreisfrequenz
        /// w[k] ein Sinus der Amplitude amplitude addiert, nach dem Einschwingen (settle Sekunden, Vorgabe Stoppzeit des
        /// Modells, mindestens 3 Perioden) misst eine Fourier-Analyse über periods Perioden Betrag und Phase am Signal output.
        /// Bei linearen Modellen gleich Bode(Linearize(…)); bei Nichtlinearitäten die Beschreibungsfunktion für diese Amplitude.
        ///   var H = Frestimate("pid-regelkreis", "Sollwert", "Strecke", Logspace(-1, 1, 20));  Bode(H, Linearize(…));
        /// </summary>
        public static Frd Frestimate(string model, string input, string output, double[] w, double amplitude = 1, int periods = 4, double settle = double.NaN, object parameters = null) =>
            FrRequest(m => m.WriteString("name", model ?? throw new ArgumentNullException(nameof(model))), input, output, w, amplitude, periods, settle, parameters);

        /// <summary>Wie Frestimate mit Dateinamen, für ein Modell aus dem Skript.</summary>
        public static Frd Frestimate(Model model, string input, string output, double[] w, double amplitude = 1, int periods = 4, double settle = double.NaN, object parameters = null) =>
            FrRequest(m => { m.WritePropertyName("model"); m.WriteRawValue((model ?? throw new ArgumentNullException(nameof(model))).ToJson()); }, input, output, w, amplitude, periods, settle, parameters);

        private static Frd FrRequest(Action<Utf8JsonWriter> model, string input, string output, double[] w, double amplitude, int periods, double settle, object parameters)
        {
            if (w == null || w.Length == 0 || w.Any(x => !(x > 0) || double.IsInfinity(x))) throw new ArgumentException("Frestimate: Frequenzen müssen endlich und größer als 0 sein");
            if (!(amplitude > 0) || double.IsInfinity(amplitude)) throw new ArgumentException("Frestimate: amplitude muss größer als 0 sein");
            if (periods < 1) throw new ArgumentException("Frestimate: mindestens eine Periode auswerten");
            static (string Block, int Port) Point(string s, string what)
            {
                if (string.IsNullOrWhiteSpace(s)) throw new ArgumentException($"Frestimate: {what} fehlt");
                var colon = s.LastIndexOf(':');
                return colon > 0 && int.TryParse(s.Substring(colon + 1), out var port) ? (s.Substring(0, colon).Trim(), port) : (s.Trim(), 0);
            }
            var (ib, ip) = Point(input, "Eingang");
            var (ob, op) = Point(output, "Ausgang");
            return SimRequest("frestimate", model, Pairs(parameters), reply =>
            {
                using var doc = JsonDocument.Parse(reply);
                var r = doc.RootElement;
                double[] Arr(string n) => r.GetProperty(n).EnumerateArray().Select(e => e.ValueKind == JsonValueKind.Number ? e.GetDouble() : double.NaN).ToArray();
                double[] ws = Arr("w"), re = Arr("re"), im = Arr("im");
                var h = new Complex[ws.Length];
                for (int k = 0; k < ws.Length; k++) h[k] = new Complex(re[k], im[k]);
                return new Frd(ws, h, 0, "frestimate");
            }, j =>
            {
                j.WriteStartObject("input"); j.WriteString("block", ib); j.WriteNumber("port", ip); j.WriteEndObject();
                j.WriteStartObject("output"); j.WriteString("block", ob); j.WriteNumber("port", op); j.WriteEndObject();
                j.WriteStartArray("w"); foreach (var x in w) j.WriteNumberValue(x); j.WriteEndArray();
                j.WriteNumber("amplitude", amplitude);
                j.WriteNumber("periods", periods);
                if (!double.IsNaN(settle)) j.WriteNumber("settle", settle);
            });
        }
    }
}
