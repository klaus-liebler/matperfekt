// Kaskadenregelung: Raumtemperatur mit unterlagertem Zuluftregler gegen einen einfachen Regelkreis.
var was = Choice("Ereignis", "Vorlauf wird kälter", "Fenster geht auf", "Sollwert steigt");
var KF = Slider("Folgeregler K_P", 0.5, 10, 6, "", 1);
var KR = Slider("Führungsregler K_P", 0.5, 8, 4, "", 1);
var einfach = Slider("Einfacher Regler K_P", 0.5, 8, 3, "", 1);
var t = Linspace(0, 120, 1500);

Interact(() => {
    var s = Tf("s");
    var luft = 1 / ((2 * s + 1) * (0.5 * s + 1));
    var raum = 1 / ((20 * s + 1) * (2 * s + 1));
    // regler: vom Regelfehler bis zum Heizregister; heizung: von dort bis zur Zuluft. Liefert Raum und Zuluft.
    (double[] X, double[] L) Kreis(Tf regler, Tf heizung) {
        var zuluft = regler * heizung;
        var (x, l, fx, fl) = was.Value[0] switch {
            'V' => (Feedback(heizung * raum, regler), Feedback(heizung, regler * raum), -5.0, -5.0),
            'F' => (Feedback(raum, zuluft), Feedback(raum * zuluft, 1), -5.0, 5.0),
            _ => (Feedback(zuluft * raum, 1), Feedback(zuluft, raum), 1.0, 1.0),
        };
        return (StepResponse(x, t).Y.Map(q => fx * q), StepResponse(l, t).Y.Map(q => fl * q));
    }
    var (x1, l1) = Kreis(Pidstd(einfach, 20), luft);
    Tf folge = KF.Value;
    var (x2, l2) = Kreis(Pidstd(KR, 20) * folge, Feedback(luft, folge));
    Subplot(2, 1, 1);
    Plot(t, x1, "einfacher Regelkreis", null, "#d96a00");
    Plot(t, x2, "Kaskade", null, "#0082c8");
    Title("Änderung der Raumtemperatur in K");
    Subplot(2, 1, 2);
    Plot(t, l1, "einfacher Regelkreis", null, "#d96a00");
    Plot(t, l2, "Kaskade", null, "#0082c8");
    Title("Änderung der Zulufttemperatur in K"); XLabel("t in min");
    bool sprung = was.Value.StartsWith("S");
    double Max(double[] v) => v.Max(q => Math.Abs(q - (sprung ? 1 : 0)));
    if (sprung) { Readout("Überschwingen einfach", x1.Max() - 1, "K", 2); Readout("Überschwingen Kaskade", x2.Max() - 1, "K", 2); }
    else { Readout("Größte Abweichung einfach", Max(x1), "K", 2); Readout("Größte Abweichung Kaskade", Max(x2), "K", 2); }
});
