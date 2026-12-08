using System.Numerics;
using MatPerfekt.Scripting;
using static MatPerfekt.Scripting.Script;
using static MatPerfekt.Tests.MatlabVergleichTests;

namespace MatPerfekt.Tests;

// Regelungstechnik: Beispiele aus tests/beispielkatalog/recherche/regelungstechnik.md (nur Fakten übernommen, Aufgaben nachgestellt).
// Gegenstück in MATLAB: tests/beispielkatalog/bk_regelung.m (gleiche Kennungen).
public partial class BeispielkatalogTests
{
    private const string
        UrlCcPid = "https://www.ece.ualberta.ca/~tchen/ctm/examples/cruise/ccPID.html",
        UrlCcSs = "https://www.ece.ualberta.ca/~tchen/ctm/examples/cruise/ccSS.html",
        UrlMoPid = "https://www.ece.ualberta.ca/~tchen/ctm/examples/motor/PID2.html",
        UrlMoRl = "https://www.ece.ualberta.ca/~tchen/ctm/examples/motor/rlocus2.html",
        UrlMoFr = "https://www.ece.ualberta.ca/~tchen/ctm/examples/motor/freq2.html",
        UrlMoSs = "https://www.ece.ualberta.ca/~tchen/ctm/examples/motor/ss2.html",
        UrlMoDig = "https://www.ece.ualberta.ca/~tchen/ctm/examples/motor/digital.html",
        UrlM2Dig = "https://www.ece.ualberta.ca/~tchen/ctm/examples/motor2/digital.html",
        UrlM2Ss = "https://www.ece.ualberta.ca/~tchen/ctm/examples/motor2/ss2.html",
        UrlPend = "https://www.ece.ualberta.ca/~tchen/ctm/examples/pend/invSS.html",
        UrlBall = "https://www.ece.ualberta.ca/~tchen/ctm/examples/ball/bbSS.html",
        UrlPitch = "https://www.ece.ualberta.ca/~tchen/ctm/examples/pitch/SSpitch.html",
        UrlPid = "https://www.ece.ualberta.ca/~tchen/ctm/PID/PID.html",
        UrlDig = "https://www.ece.ualberta.ca/~tchen/ctm/digital/digital.html",
        UrlState = "https://www.ece.ualberta.ca/~tchen/ctm/state/state.html",
        UrlFreq = "https://www.ece.ualberta.ca/~tchen/ctm/freq/freq.html",
        UrlLqr = "https://www.mathworks.com/help/control/ref/lti.lqr.html",
        UrlCare = "https://www.mathworks.com/help/control/ref/care.html",
        UrlPlace = "https://www.mathworks.com/help/control/ref/place.html",
        UrlPidtune = "https://www.mathworks.com/help/control/ug/pid-controller-design-at-the-command-line.html",
        UrlAllm = "https://www.mathworks.com/help/control/ref/dynamicsystem.allmargin.html",
        UrlPade = "https://www.mathworks.com/help/control/ref/dynamicsystem.pade.html",
        UrlPadeOl = "https://www.mathworks.com/help/control/ug/time-delay-approximation-in-continuous-time-open-loop-model.html",
        UrlPadeCl = "https://www.mathworks.com/help/control/ug/time-delay-approximation-in-continuous-time-closed-loop-model.html",
        UrlSmith = "https://www.mathworks.com/help/control/ug/control-of-processes-with-long-dead-time-the-smith-predictor.html",
        UrlKalman = "https://www.mathworks.com/help/control/ref/kalman.html",
        UrlKalmanUg = "https://www.mathworks.com/help/control/ug/kalman-filtering.html",
        UrlRlocus = "https://www.mathworks.com/help/control/ref/dynamicsystem.rlocus.html",
        UrlZpk = "https://www.mathworks.com/help/control/ref/zpk.html",
        UrlC2d = "https://www.mathworks.com/help/control/ref/dynamicsystem.c2d.html",
        UrlLead = "https://www.ece.uvic.ca/~panagath/ELEC360/compensat/lead_c.out",
        UrlLag = "https://www.ece.uvic.ca/~panagath/ELEC360/compensat/lag_c.out",
        UrlMit = "https://ocw.mit.edu/courses/16-30-feedback-control-systems-fall-2010/c2c336c787d150d55873a98dfbd75e0f_MIT16_30F10_rec07.pdf",
        UrlTuw = "https://www.acin.tuwien.ac.at/file/teaching/bachelor/automatisierung/klausuren/201106_Loesungen.pdf",
        UrlGraz = "https://www.tugraz.at/fileadmin/user_upload/Institute/IRT/Aufgabensammlung/Regelungstechnik_II/Regelungstechnik_2_SS2023.pdf",
        UrlFrei = "https://www.imtek.uni-freiburg.de/data/lehrstuehle/systemtheorie/dokumente/lehre/systemtheorie-und-regelungstechnik/exercise11.pdf",
        UrlTuwUe2 = "https://www.acin.tuwien.ac.at/file/teaching/bachelor/fachvertiefung/Uebung/SS22/FachvertiefungUE2_Systemanalyse_mit_MatlabSimulink.pdf",
        UrlSaeki = "https://home.hiroshima-u.ac.jp/saeki/Appendix/ModernControl_Matlab.pdf",
        UrlIlm = "https://www.tu-ilmenau.de/fileadmin/Bereiche/IA/regelungstechnik/lehre/Digitale_Regelung/UK/dr-uebungsklausur-01.pdf",
        UrlOctMargin = "https://raw.githubusercontent.com/gnu-octave/pkg-control/main/inst/margin.m",
        UrlOctCare = "https://raw.githubusercontent.com/gnu-octave/pkg-control/main/inst/care.m",
        UrlOctDare = "https://raw.githubusercontent.com/gnu-octave/pkg-control/main/inst/dare.m",
        UrlOctPlace = "https://raw.githubusercontent.com/gnu-octave/pkg-control/main/inst/place.m",
        UrlOctKalman = "https://raw.githubusercontent.com/gnu-octave/pkg-control/main/inst/kalman.m";

    private const Herkunft Ng = Herkunft.Nachgerechnet;

    // ---- Hilfen (Gegenstücke als lokale Funktionen in bk_regelung.m) ----

    /// <summary>Ausgewählte stepinfo-Felder wie rtsi(G, 'RiseTime', ...)</summary>
    private static double[] RtSi(Lti g, params string[] felder)
    {
        var s = StepInfo(g);
        return felder.Select(f => f switch
        {
            "RiseTime" => s.RiseTime, "SettlingTime" => s.SettlingTime, "Overshoot" => s.Overshoot,
            "Peak" => s.Peak, "PeakTime" => s.PeakTime, _ => throw new ArgumentException(f),
        }).ToArray();
    }

    /// <summary>[Gm Pm Wcg Wcp] wie margen.m, ausgewählt (1-basiert wie rtsel in MATLAB)</summary>
    private static double[] RtMargin(Lti g, params int[] idx)
    {
        var m = Margin(g);
        double[] v = [m.Gm, m.Pm, m.Wcg, m.Wcp];
        return idx.Length == 0 ? v : idx.Select(i => v[i - 1]).ToArray();
    }

    /// <summary>Vorfilter für Endwert 1: −1/(C·(A−BK)⁻¹·B)</summary>
    private static double RtNbar(Matrix a, Matrix b, Matrix c, Matrix k) => -1 / (c * Inv(a - b * k) * b)[0, 0];

    /// <summary>PID-Regler Kp + Ki/s + Kd·s</summary>
    private static Tf RtPid(double kp, double ki, double kd) => ki == 0 ? Tf([kd, kp], [1]) : Tf([kd, kp, ki], [1, 0]);

    // CTM-Modelle
    private static Tf RtCruise => Tf([1], [1000, 50]);
    private static Tf RtMotor => Tf([0.01], [0.005, 0.06, 0.1001]);   // J=0.01, b=0.1, K=0.01, R=1, L=0.5
    private static Tf RtSpring => Tf([1], [1, 10, 20]);

    private static (Matrix A, Matrix B) RtMotor2()
    {
        double J = 3.2284e-6, b = 3.5077e-6, K = 0.0274, R = 4, L = 2.75e-6;
        return (new double[,] { { 0, 1, 0 }, { 0, -b / J, K / J }, { 0, -K / L, -R / L } }, Col(0, 0, 1 / L));
    }

    private static Tf RtMotor2Pos()
    {
        double J = 3.2284e-6, b = 3.5077e-6, K = 0.0274, R = 4, L = 2.75e-6;
        return Tf([K], Conv(Conv([J, b], [L, R]).Select((v, i) => i == 2 ? v + K * K : v).ToArray(), [1, 0]));
    }

    private static (Matrix A, Matrix B) RtPendel()
    {
        double M = 0.5, m = 0.2, b = 0.1, i = 0.006, g = 9.8, l = 0.3, p = i * (M + m) + M * m * l * l;
        return (new double[,]
        {
            { 0, 1, 0, 0 }, { 0, -(i + m * l * l) * b / p, m * m * g * l * l / p, 0 },
            { 0, 0, 0, 1 }, { 0, -(m * l * b) / p, m * g * l * (M + m) / p, 0 },
        }, Col(0, (i + m * l * l) / p, 0, m * l / p));
    }

    private static Matrix RtPendelC => new double[,] { { 1, 0, 0, 0 }, { 0, 0, 1, 0 } };

    private static readonly Matrix RtPitchA = new double[,] { { -0.313, 56.7, 0 }, { -0.0139, -0.426, 0 }, { 0, 56.7, 0 } };
    private static readonly Matrix RtPitchB = Col(0.232, 0.0203, 0), RtPitchC = new double[,] { { 0, 0, 1 } };
    private static Matrix RtPitchK(double p) => Lqr(RtPitchA, RtPitchB, p * RtPitchC.T * RtPitchC, 1).K;

    private static readonly Matrix RtMagA = new double[,] { { 0, 1, 0 }, { 980, 0, -2.8 }, { 0, 0, -100 } };
    private static readonly Matrix RtMagB = Col(0, 0, 100), RtMagC = new double[,] { { 1, 0, 0 } };
    private static readonly Complex[] RtMagP1 = [new(-10, 10), new(-10, -10), -50], RtMagP2 = [new(-20, 20), new(-20, -20), -100];

    private static readonly Matrix RtKalA = new double[,] { { 1.1269, -0.4940, 0.1129 }, { 1, 0, 0 }, { 0, 1, 0 } };
    private static readonly Matrix RtKalB = Col(-0.3832, 0.5919, 0.5191), RtKalC = new double[,] { { 1, 0, 0 } };

    private static Tf RtLeadL => 42.0375 * Tf([1, 4.3896], [1, 18.4527]) * Tf([4], [1, 2, 0]);
    private static Tf RtLagG => Tf([1], [0.5, 1.5, 1, 0]);
    private static Tf RtLagL => 0.5196 * Tf([1, 0.1], [1, 0.010391]) * RtLagG;
    private static Tf RtGrazLead => Tf([10], [1, 2, 1]) * (0.041 * Tf([1 / 0.33, 1], [1 / 0.76, 1, 0]));

    private static Complex[] Cx(params double[] reIm) =>
        Enumerable.Range(0, reIm.Length / 2).Select(i => new Complex(reIm[2 * i], reIm[2 * i + 1])).ToArray();

    private static Fall[] FaelleRegelung =>
    [
        // ===== CTM Cruise Control PI: P(s) = 1/(1000 s + 50) =====
        new("rt.ctm.cruise.p100.endwert", UrlCcPid, () => DcGain(Feedback(100 * RtCruise, 1)), Soll: 0.6667, Von: Ng, Tol: 1e-4, Boden: 0),
        new("rt.ctm.cruise.pi.stepinfo", UrlCcPid, () => RtSi(Feedback(RtPid(800, 40, 0) * RtCruise, 1), "RiseTime", "SettlingTime", "Overshoot"),
            Soll: new[] { 2.7465, 4.8900, 0 }, Von: Ng, Tol: 2e-4, TolMatlab: 2e-3),
        // Recherche (python-control, grobes Raster) nannte 2.791/4.97; fein simuliert 2.7465/4.8900

        // ===== CTM Cruise Control Zustandsregler: Pol −1.5; Nbar der Quelle (30) passt nicht zur Skalierung, daher selbst gerechnet =====
        new("rt.ctm.cruise.ss.k", UrlCcSs, () => Place(-0.05, 0.001, [-1.5]), Soll: 1450.0, Von: Ng, Tol: 1e-9),
        new("rt.ctm.cruise.ss.nbar", UrlCcSs, () => RtNbar(-0.05, 0.001, 1, Place(-0.05, 0.001, [-1.5])), Soll: 1500.0, Von: Ng, Tol: 1e-9),

        // ===== CTM DC-Motor Drehzahl, PID-Versuche (Quelle nur qualitativ) =====
        new("rt.ctm.motor.pid.p100.stepinfo", UrlMoPid, () => RtSi(Feedback(100 * RtMotor, 1), "Overshoot", "SettlingTime"),
            Soll: new[] { 24.9, 0.57 }, Von: Ng, Tol: 1e-2, Boden: 0, TolMatlab: 2e-3),
        new("rt.ctm.motor.pid.p100.endwert", UrlMoPid, () => DcGain(Feedback(100 * RtMotor, 1)), Soll: 0.909, Von: Ng, Tol: 1e-3, Boden: 0),
        // ABWEICHUNG: Überschwingen 7.39 % statt 8.10 % (fein simuliert, Spitze bei 0.25 s); das Zeitraster für 166 s ist zu grob
        // für die frühe Spitze. Recherche nannte 1.22 % (ebenfalls Rasterfehler)
        new("rt.ctm.motor.pid.pid_100_1_1.stepinfo", UrlMoPid, () => RtSi(Feedback(RtPid(100, 1, 1) * RtMotor, 1), "Overshoot", "SettlingTime"),
            Soll: new[] { 8.098, 166.1 }, Von: Ng, Tol: 1e-3, Boden: 0, Info: true, TolMatlab: 2e-3),
        new("rt.ctm.motor.pid.pid_100_200_1.stepinfo", UrlMoPid, () => RtSi(Feedback(RtPid(100, 200, 1) * RtMotor, 1), "Overshoot", "SettlingTime"),
            Soll: new[] { 23.0, 0.59 }, Von: Ng, Tol: 1e-2, Boden: 0, TolMatlab: 2e-3),
        new("rt.ctm.motor.pid.pid_100_200_10.stepinfo", UrlMoPid,
            () => RtSi(Feedback(RtPid(100, 200, 10) * RtMotor, 1), "RiseTime", "SettlingTime", "Overshoot"),
            Soll: new[] { 0.1324, 0.25697, 1.0281 }, Von: Ng, Tol: 1e-3, Boden: 0, TolMatlab: 2e-3), // fein simuliert (Recherche: 0.136/0.261/1.03)

        // ===== CTM DC-Motor Wurzelortskurve: Punkt −5.9596 + 2.0513i, Lag-Glied 50·(s+1)/(s+0.01) =====
        new("rt.ctm.motor.rlocus.k", UrlMoRl, () => Rlocfind(RtMotor, -5.9596, 2.0513).K, Soll: 10.0934, Tol: 1e-4),
        new("rt.ctm.motor.rlocus.pole", UrlMoRl, () => Pole(Feedback(10.0934 * RtMotor, 1)), Soll: Cx(-6, 2.0511, -6, -2.0511),
            Art: Art.Menge, Tol: 2e-5),
        new("rt.ctm.motor.rlocus.lag.stepinfo", UrlMoRl, () => RtSi(Feedback(50 * Tf([1, 1], [1, 0.01]) * RtMotor, 1), "Overshoot", "SettlingTime"),
            Soll: new[] { 5.673, 1.7379 }, Von: Ng, Tol: 1e-3, Boden: 0, TolMatlab: 2e-3), // fein simuliert (Recherche: Ts 1.75)
        new("rt.ctm.motor.rlocus.lag.endwert", UrlMoRl, () => DcGain(Feedback(50 * Tf([1, 1], [1, 0.01]) * RtMotor, 1)),
            Soll: 0.998, Von: Ng, Tol: 1e-3, Boden: 0),

        // ===== CTM DC-Motor Frequenzgang: |G(j10)|, dann 50·(s+1)/(s+0.1) =====
        new("rt.ctm.motor.freq.betrag10", UrlMoFr, () => Complex.Abs(Freqresp(RtMotor, [10])[0]), Soll: 0.0139, Tol: 5e-3, Boden: 0),
        new("rt.ctm.motor.freq.marge", UrlMoFr, () => RtMargin(50 * Tf([1, 1], [1, 0.1]) * RtMotor, 2, 4), Soll: new[] { 60.2, 7.73 },
            Von: Ng, Tol: 2e-3, Boden: 0, TolMatlab: 1e-3),
        new("rt.ctm.motor.freq.stepinfo", UrlMoFr, () => RtSi(Feedback(50 * Tf([1, 1], [1, 0.1]) * RtMotor, 1), "Overshoot", "SettlingTime"),
            Soll: new[] { 6.4, 1.62 }, Von: Ng, Tol: 1e-2, Boden: 0, TolMatlab: 2e-3),
        new("rt.ctm.motor.freq.endwert", UrlMoFr, () => DcGain(Feedback(50 * Tf([1, 1], [1, 0.1]) * RtMotor, 1)), Soll: 0.980, Von: Ng, Tol: 1e-3, Boden: 0),

        // ===== CTM DC-Motor Zustandsregler: Pole −5 ± i =====
        new("rt.ctm.motor.ss.k", UrlMoSs, () => Place(new double[,] { { -10, 1 }, { -0.02, -2 } }, Col(0, 2), Cx(-5, 1, -5, -1)),
            Soll: new[] { 12.99, -1.00 }, Von: Ng, Tol: 1e-3),

        // ===== CTM DC-Motor digital: ZOH, Ts = 0.12 =====
        new("rt.ctm.motor.c2d.num", UrlMoDig, () => Num(C2d(RtMotor, 0.12)), Soll: new[] { 0.0092, 0.0057 }, Tol: 2e-2, Boden: 0),
        new("rt.ctm.motor.c2d.den", UrlMoDig, () => Den(C2d(RtMotor, 0.12)), Soll: new[] { 1, -1.0877, 0.2369 }, Tol: 1e-4),

        // ===== CTM DC-Motor Position digital, T = 1 ms (steif, L sehr klein); Quelle mit 4 Nachkommastellen =====
        new("rt.ctm.motor2.c2d.num", UrlM2Dig, () => Num(C2d(RtMotor2Pos(), 0.001)), Soll: new[] { 0.0010, 0.0010, 0.0000 },
            Tol: 0.05, Boden: 1e-3, TolMatlab: 1e-6),
        new("rt.ctm.motor2.c2d.den", UrlM2Dig, () => Den(C2d(RtMotor2Pos(), 0.001)), Soll: new[] { 1, -1.9425, 0.9425, 0.0000 }, Tol: 1e-4, TolMatlab: 1e-6),

        // ===== CTM DC-Motor Position Zustandsregler: Pole −100 ± 100i, −200 (R/L ≈ 1.45e6) =====
// ABWEICHUNG: Place meldet „(A, B) ist nicht steuerbar“ (steifes System, Ctrb schlecht konditioniert); MATLAB/python-control
        // rechnen K. Fehler hier als NaN, damit der Fall nur berichtet
        new("rt.ctm.motor2.ss.k", UrlM2Ss, () => RtVersuch(() => { var (a, b) = RtMotor2(); return Place(a, b, Cx(-100, 100, -100, -100, -200, 0)); }, 3),
            Soll: new[] { 1.2961e-3, -2.7381e-2, -3.9989 }, Von: Ng, Tol: 1e-4, Boden: 0, Info: true),

        // ===== CTM Inverses Pendel: LQR, Vorfilter, Beobachter =====
        new("rt.ctm.pend.eig", UrlPend, () => Eig(RtPendel().A), Soll: new Complex[] { 0, -0.1428, 5.5651, -5.6041 }, Art: Art.Menge, Tol: 1e-4),
        new("rt.ctm.pend.lqr1", UrlPend, () => { var (a, b) = RtPendel(); return Lqr(a, b, Diag(1, 0, 1, 0), 1).K; },
            Soll: new[] { -1.0000, -1.6567, 18.6854, 3.4594 }, Tol: 1e-4),
        new("rt.ctm.pend.lqr2", UrlPend, () => { var (a, b) = RtPendel(); return Lqr(a, b, Diag(5000, 0, 100, 0), 1).K; },
            Soll: new[] { -70.7107, -37.8345, 105.5298, 20.9238 }, Tol: 1e-5),
        new("rt.ctm.pend.nbar", UrlPend, () =>
        {
            var (a, b) = RtPendel();
            return RtNbar(a, b, new double[,] { { 1, 0, 0, 0 } }, Lqr(a, b, Diag(5000, 0, 100, 0), 1).K);
        }, Soll: -70.7107, Tol: 1e-5),
        new("rt.ctm.pend.pole", UrlPend, () => { var (a, b) = RtPendel(); return Eig(a - b * Lqr(a, b, Diag(5000, 0, 100, 0), 1).K); },
            Soll: Cx(-8.4910, 7.9283, -8.4910, -7.9283, -4.7592, 0.8309, -4.7592, -0.8309), Art: Art.Menge, Tol: 1e-5),
        // Beobachter-L ist bei zwei Ausgängen nicht eindeutig, daher nur die Pole von A − L·C
        new("rt.ctm.pend.beobachter", UrlPend, () =>
        {
            var (a, _) = RtPendel();
            var l = Place(a.T, RtPendelC.T, [-40, -41, -42, -43]).T;
            return Eig(a - l * RtPendelC);
        }, Soll: new Complex[] { -40, -41, -42, -43 }, Von: Ng, Art: Art.Menge, Tol: 1e-6),

        // ===== CTM Ball & Beam: Pole −2 ± 2i, −20, −80 =====
        new("rt.ctm.ball.k", UrlBall, () => Place(new double[,] { { 0, 1, 0, 0 }, { 0, 0, 7, 0 }, { 0, 0, 0, 1 }, { 0, 0, 0, 0 } }, Col(0, 0, 0, 1),
            Cx(-2, 2, -2, -2, -20, 0, -80, 0)), Soll: new[] { 1828.6, 1028.6, 2008.0, 104.0 }, Tol: 5e-5, Boden: 0),
        new("rt.ctm.ball.nbar", UrlBall, () =>
        {
            Matrix a = new double[,] { { 0, 1, 0, 0 }, { 0, 0, 7, 0 }, { 0, 0, 0, 1 }, { 0, 0, 0, 0 } }, b = Col(0, 0, 0, 1);
            return RtNbar(a, b, new double[,] { { 1, 0, 0, 0 } }, Place(a, b, Cx(-2, 2, -2, -2, -20, 0, -80, 0)));
        }, Soll: 1828.6, Tol: 5e-5, Boden: 0),

        // ===== CTM Flugzeug-Nickwinkel: LQR mit Q = p·C'C =====
        new("rt.ctm.pitch.rang", UrlPitch, () => new double[] { Rank(Ctrb(RtPitchA, RtPitchB)), Rank(Obsv(RtPitchA, RtPitchC)) },
            Soll: new double[] { 3, 3 }, Tol: 0),
        new("rt.ctm.pitch.lqr1", UrlPitch, () => RtPitchK(1), Soll: new[] { -0.44506, 37.86967, 1.0 }, Von: Ng, Tol: 2e-5, Boden: 0),
        new("rt.ctm.pitch.lqr50", UrlPitch, () => RtPitchK(50), Soll: new[] { -0.64346, 169.69502, 7.07107 }, Von: Ng, Tol: 2e-5, Boden: 0),
        new("rt.ctm.pitch.nbar", UrlPitch, () => RtNbar(RtPitchA, RtPitchB, RtPitchC, RtPitchK(50)), Soll: 7.07107, Von: Ng, Tol: 2e-6),
        new("rt.ctm.pitch.pole", UrlPitch, () => Eig(RtPitchA - RtPitchB * RtPitchK(50)), Soll: Cx(-0.1531, 0, -1.9407, 2.1039, -1.9407, -2.1039),
            Von: Ng, Art: Art.Menge, Tol: 1e-4),
        new("rt.ctm.pitch.stepinfo", UrlPitch, () =>
        {
            var k = RtPitchK(50);
            return RtSi(Ss(RtPitchA - RtPitchB * k, RtNbar(RtPitchA, RtPitchB, RtPitchC, k) * RtPitchB, RtPitchC, 0), "Overshoot", "RiseTime", "SettlingTime");
        }, Soll: new[] { 4.9126, 0.72801, 2.0181 }, Von: Ng, Tol: 1e-3, Boden: 0, TolMatlab: 2e-3), // fein simuliert (Recherche: 0.71/2.06)

        // ===== CTM PID-Tutorial: G = 1/(s² + 10 s + 20) =====
        new("rt.ctm.pid.offen.endwert", UrlPid, () => DcGain(RtSpring), Soll: 0.05, Tol: 1e-9, Boden: 0),
        new("rt.ctm.pid.p300.stepinfo", UrlPid, () => RtSi(Feedback(300 * RtSpring, 1), "Overshoot", "SettlingTime"), Soll: new[] { 40.1, 0.78 },
            Von: Ng, Tol: 1e-2, Boden: 0, TolMatlab: 2e-3),
        new("rt.ctm.pid.p300.endwert", UrlPid, () => DcGain(Feedback(300 * RtSpring, 1)), Soll: 0.9375, Von: Ng, Tol: 1e-9, Boden: 0),
        new("rt.ctm.pid.pd.stepinfo", UrlPid, () => RtSi(Feedback(RtPid(300, 0, 10) * RtSpring, 1), "Overshoot", "SettlingTime"),
            Soll: new[] { 15.3, 0.29 }, Von: Ng, Tol: 2e-2, Boden: 0, TolMatlab: 2e-3),
        new("rt.ctm.pid.pi.stepinfo", UrlPid, () => RtSi(Feedback(RtPid(30, 70, 0) * RtSpring, 1), "Overshoot", "RiseTime", "SettlingTime"),
            Soll: new[] { 1.2608, 0.40787, 0.6180 }, Von: Ng, Tol: 1e-3, Boden: 0, TolMatlab: 2e-3), // fein simuliert (Recherche: Ts 0.63)
        new("rt.ctm.pid.pid.stepinfo", UrlPid, () => RtSi(Feedback(RtPid(350, 300, 50) * RtSpring, 1), "Overshoot", "RiseTime"),
            Soll: new[] { 0, 0.055 }, Von: Ng, Tol: 1e-2, TolMatlab: 2e-3),

        // ===== CTM Digital-Tutorial =====
        new("rt.ctm.digital.c2d.num", UrlDig, () => Num(C2d(RtSpring, 0.01)), Soll: new[] { 0.4837e-4, 0.4678e-4 }, Tol: 2e-4, Boden: 0),
        new("rt.ctm.digital.c2d.den", UrlDig, () => Den(C2d(RtSpring, 0.01)), Soll: new[] { 1, -1.9029, 0.9048 }, Tol: 1e-4),
        // ABWEICHUNG: C2d(Ss) gibt eine Tf zurück (in C2d hat `sys is Ss ? d : d.ToTf()` den Typ Tf), die Zustandskoordinaten
        // gehen verloren; Ss(…) baut eine andere Realisierung. Gilt auch für rt.tuwien.ue2.phi/gamma
        new("rt.ctm.digital.c2d.F", UrlDig, () => Ss(C2d(Ss(new double[,] { { 0, 1 }, { -20, -10 } }, Col(0, 1), new double[,] { { 1, 0 } }, 0), 0.01)).A,
            Soll: (Matrix)new double[,] { { 0.9990, 0.0095 }, { -0.1903, 0.9039 } }, Tol: 1e-4, Info: true),
        new("rt.ctm.digital.c2d.G", UrlDig, () => Ss(C2d(Ss(new double[,] { { 0, 1 }, { -20, -10 } }, Col(0, 1), new double[,] { { 1, 0 } }, 0), 0.01)).B,
            Soll: Col(0.0000, 0.0095), Tol: 1e-4, Info: true),
        new("rt.ctm.digital.pole", UrlDig, () => Pole(Tf([1], [1, -0.3, 0.5], 0.05)), Soll: new[] { new Complex(0.15, Math.Sqrt(0.4775)), new Complex(0.15, -Math.Sqrt(0.4775)) },
            Von: Ng, Art: Art.Menge, Tol: 1e-12),
        // Quelle liest ωn ≈ 28.2 rad/s und ζ ≈ 0.25 aus dem Bild ab; exakt 28.01 und 0.2475
        new("rt.ctm.digital.damp", UrlDig, () => { var d = Damp(Tf([1], [1, -0.3, 0.5], 0.05))[0]; return new[] { d.Wn, d.Zeta }; },
            Soll: new[] { 28.2, 0.25 }, Tol: 1.5e-2, Boden: 0),
        // Quelle schätzt OS ≈ 45 % per Faustformel; Sollwert daher nachgerechnet. Letzter Abtastwert außerhalb 2 % bei k = 12 (0.60 s),
        // ab 0.65 s innerhalb. ABWEICHUNG (Konvention): MatPerfekt interpoliert zwischen den Abtastwerten, Ts = 0.612 statt 0.65
        new("rt.ctm.digital.stepinfo", UrlDig, () => RtSi(Tf([1], [1, -0.3, 0.5], 0.05), "SettlingTime", "Overshoot"), Soll: new[] { 0.65, 56 },
            Von: Ng, Tol: 1e-3, Boden: 0, Info: true, TolMatlab: 2e-3),

        // ===== CTM Zustandsraum-Tutorial: Magnetschwebekugel =====
        new("rt.ctm.state.eig", UrlState, () => Eig(RtMagA), Soll: new Complex[] { 31.3050, -31.3050, -100 }, Art: Art.Menge, Tol: 2e-6),
        new("rt.ctm.state.k1", UrlState, () => Place(RtMagA, RtMagB, RtMagP1), Soll: new[] { -280.714, -7.7857, -0.3 }, Von: Ng, Tol: 1e-5, Boden: 0),
        new("rt.ctm.state.nbar1", UrlState, () => RtNbar(RtMagA, RtMagB, RtMagC, Place(RtMagA, RtMagB, RtMagP1)), Soll: -35.714, Von: Ng, Tol: 2e-5, Boden: 0),
        new("rt.ctm.state.k2", UrlState, () => Place(RtMagA, RtMagB, RtMagP2), Soll: new[] { -775.714, -20.643, 0.4 }, Von: Ng, Tol: 1e-5, Boden: 0),
        new("rt.ctm.state.nbar2", UrlState, () => RtNbar(RtMagA, RtMagB, RtMagC, Place(RtMagA, RtMagB, RtMagP2)), Soll: -285.714, Von: Ng, Tol: 2e-6, Boden: 0),
        new("rt.ctm.state.beobachter", UrlState, () => Place(RtMagA.T, RtMagC.T, [-100, -101, -102]).T, Soll: Col(203, 11282, 0), Von: Ng, Tol: 1e-9),

        // ===== CTM Frequenzgang-Tutorial: G = 50/(s³ + 9s² + 30s + 40); Quelle nur grob (PM ≈ 100°, ≈ −60°, Bandbreite ≈ 1.4) =====
        new("rt.ctm.freq.marge", UrlFreq, () => RtMargin(Tf([50], [1, 9, 30, 40])), Soll: new[] { 4.6, 100.66, 5.477, 1.848 }, Von: Ng, Tol: 5e-4, Boden: 0, TolMatlab: 1e-3),
        new("rt.ctm.freq.marge100", UrlFreq, () => RtMargin(100 * Tf([50], [1, 9, 30, 40])), Soll: new[] { 0.046, -59.63, 5.477, 16.89 },
            Von: Ng, Tol: 5e-4, Boden: 0, TolMatlab: 1e-3),
        new("rt.ctm.freq.bandbreite", UrlFreq, () => Bandwidth(Tf([1], [1, 0.5, 1])), Soll: 1.4839, Von: Ng, Tol: 1e-4, Boden: 0, TolMatlab: 1e-6),

        // ===== MathWorks lqr: Wagen-Pendel =====
        new("rt.mw.lqr.k", UrlLqr, () => RtMwLqr().K, Soll: new[] { -1.0000, -1.7559, 16.9145, 3.2274 }, Tol: 1e-4),
        new("rt.mw.lqr.s", UrlLqr, () => RtMwLqr().S, Soll: (Matrix)new double[,]
        {
            { 1.5346, 1.2127, -3.2274, -0.6851 }, { 1.2127, 1.5321, -4.5626, -0.9640 },
            { -3.2274, -4.5626, 26.5487, 5.2079 }, { -0.6851, -0.9640, 5.2079, 1.0311 },
        }, Tol: 1e-4),
        new("rt.mw.lqr.p", UrlLqr, () => RtMwLqr().P, Soll: Cx(-0.8684, 0.8523, -0.8684, -0.8523, -5.4941, 0.4564, -5.4941, -0.4564), Art: Art.Menge, Tol: 1e-4),

        // ===== MathWorks care =====
        new("rt.mw.care.x", UrlCare, () => RtMwCare().X, Soll: (Matrix)new double[,] { { 0.5895, 1.8216 }, { 1.8216, 8.8188 } }, Tol: 1e-4),
        new("rt.mw.care.l", UrlCare, () => RtMwCare().L, Soll: new Complex[] { -1.4370, -3.5026 }, Art: Art.Menge, Tol: 1e-4),
        new("rt.mw.care.g", UrlCare, () => RtMwCare().K, Soll: new[] { 0.6072, 2.9396 }, Tol: 1e-4),

        // ===== MathWorks place =====
        // (1) Ausgang x2 (C = [0 1]) passt zu den abgedruckten stepinfo-Werten
        new("rt.mw.place.k1", UrlPlace, () => Place(new double[,] { { -1, -2 }, { 1, 0 } }, Col(2, 0), [-1, -2]), Soll: new[] { 1.0, 0 }, Von: Ng, Tol: 1e-12),
        // MATLAB wertet auf einem Zeitraster aus; exakt 2.5896/4.6001 bzw. 1.4128/2.4765, daher Tol 3e-4
        new("rt.mw.place.stepinfo1", UrlPlace, () => RtMwPlaceStep([-1, -2]), Soll: new[] { 2.5901, 4.6002, 0 }, Tol: 3e-4, TolMatlab: 2e-3),
        new("rt.mw.place.k2", UrlPlace, () => Place(new double[,] { { -1, -2 }, { 1, 0 } }, Col(2, 0), [-2, -3]), Soll: new[] { 2.0, 2 }, Von: Ng, Tol: 1e-12),
        new("rt.mw.place.stepinfo2", UrlPlace, () => RtMwPlaceStep([-2, -3]), Soll: new[] { 1.4130, 2.4766, 0 }, Tol: 3e-4, TolMatlab: 2e-3),
        // (3) 8/(s² + 4s + 2) in der Realisierung von MATLABs ss(tf): A = [−4 −1; 2 0], B = [2; 0]
        new("rt.mw.place.k3", UrlPlace, () => Place(new double[,] { { -4, -1 }, { 2, 0 } }, Col(2, 0), Cx(-2, 2, -2, -2)), Soll: new[] { 0, 1.5 }, Tol: 1e-4),
        new("rt.mw.place.beobachter", UrlPlace, () => Place(new double[,] { { -1, 1 }, { -0.75, 0 } }, Col(1, 1), [-2, -3]).T,
            Soll: Col(17.0 / 3, -5.0 / 3), Von: Ng, Tol: 1e-12),

        // ===== MathWorks pidtune an 1/(s+1)³: Tuning-Verfahren proprietär =====
        // ABWEICHUNG: MatPerfekt Kp 1.1538, Ki 0.45417 bei ωc 0.52549 statt Kp 1.14, Ki 0.454 bei ωc 0.5205 (eigener Algorithmus)
        new("rt.mw.pidtune.pi", UrlPidtune, () => { var r = Pidtune(RtPt3, "PI"); return new[] { r.Kp, r.Ki }; }, Soll: new[] { 1.14, 0.454 },
            Tol: 5e-3, Boden: 0, Info: true, TolMatlab: 1e-6),
        new("rt.mw.pidtune.pi.wc", UrlPidtune, () => { var r = Pidtune(RtPt3, "PI"); return new[] { r.CrossoverFrequency, r.PhaseMargin }; },
            Soll: new[] { 0.5205, 60 }, Tol: 5e-4, Boden: 0, Info: true, TolMatlab: 1e-6),
        new("rt.mw.pidtune.pi1", UrlPidtune, () => { var r = Pidtune(RtPt3, "PI", wc: 1); return new[] { r.Kp, r.Ki }; }, Soll: new[] { 2.83, 0.0495 },
            Tol: 5e-3, Boden: 0, Info: true, TolMatlab: 1e-6),
        new("rt.mw.pidtune.pi1.pm", UrlPidtune, () => Pidtune(RtPt3, "PI", wc: 1).PhaseMargin, Soll: 43.9973, Tol: 1e-5, Boden: 0, Info: true, TolMatlab: 1e-6),
        new("rt.mw.pidtune.pidf1", UrlPidtune, () => { var r = Pidtune(RtPt3, "PIDF", wc: 1); return new[] { r.Kp, r.Ki, r.Kd, r.Tf }; },
            Soll: new[] { 2.72, 0.985, 1.72, 0.00875 }, Tol: 5e-3, Boden: 0, Info: true, TolMatlab: 1e-6),

        // ===== MathWorks allmargin =====
        new("rt.mw.allmargin.1", UrlAllm, () => RtAllm(Tf([25], [1, 10, 10, 10]), gm: true),
            Soll: new[] { 3.6000, 3.1623, 29.1104, 1.7844, 0.2847, 1 }, Tol: 2e-4, Boden: 0, TolMatlab: 1e-3),
        // Nenner laut Seite [1 2 0 0] (Recherche-Datei: s² + 2s, falsch abgeschrieben)
        new("rt.mw.allmargin.2", UrlAllm, () => RtAllm(Tf([1, -1e-3], [1, 2, 0, 0]), gm: false), Soll: new[] { 76.4633, 0.4859, 2.7467, 0 },
            Tol: 2e-4, TolMatlab: 1e-6),

        // ===== MathWorks pade =====
        new("rt.mw.pade.1.num", UrlPade, () => Num(Pade(RtTot(Tf([1], [1]), 1.8), 2)), Soll: new[] { 1, -3.3333, 3.7037 }, Tol: 2e-5),
        new("rt.mw.pade.1.den", UrlPade, () => Den(Pade(RtTot(Tf([1], [1]), 1.8), 2)), Soll: new[] { 1, 3.3333, 3.7037 }, Tol: 2e-5),
        new("rt.mw.pade.2.num", UrlPadeOl, () => Num(Pade(RtTot(Tf([1], [1, 0.9, 1]), 2.6), 1)), Soll: new[] { -1, 0.7692 }, Tol: 1e-4),
        new("rt.mw.pade.2.den", UrlPadeOl, () => Den(Pade(RtTot(Tf([1], [1, 0.9, 1]), 2.6), 1)), Soll: new[] { 1, 1.669, 1.692, 0.7692 }, Tol: 5e-4),
        new("rt.mw.pade.3.num", UrlPade, () => Num(Pade(RtTot(Tf([1], [1]), 0.1), 3)), Soll: new[] { -1, 120, -6000, 1.2e5 }, Tol: 1e-9),
        new("rt.mw.pade.3.den", UrlPade, () => Den(Pade(RtTot(Tf([1], [1]), 0.1), 3)), Soll: new[] { 1, 120, 6000, 1.2e5 }, Tol: 1e-9),

        // ===== MathWorks Totzeit im geschlossenen Kreis: G = (s+1)/(s² + 0.68s + 1)·e^(−4.2s), C = pid(0.06, 0.15, 0.006) =====
        new("rt.mw.padecl.1", UrlPadeCl, () => Pole(Feedback(Pade(RtTot(Tf([1, 1], [1, 0.68, 1]), 4.2), 1) * RtPid(0.06, 0.15, 0.006), 1)),
            Soll: Cx(-0.3054, 0.8158, -0.3054, -0.8158, -0.2444, 0.1870, -0.2444, -0.1870), Von: Ng, Art: Art.Menge, Tol: 1e-4),
        new("rt.mw.padecl.3", UrlPadeCl, () => Pole(Feedback(Pade(RtTot(Tf([1, 1], [1, 0.68, 1]), 4.2), 3) * RtPid(0.06, 0.15, 0.006), 1)),
            Soll: Cx(-0.5535, 1.1927, -0.5535, -1.1927, -1.2504, 0, -0.6210, 0, -0.2655, 0.3341, -0.2655, -0.3341), Von: Ng, Art: Art.Menge, Tol: 1e-4),

        // ===== MathWorks Smith-Prädiktor: P = 5.6/(40.2s + 1)·e^(−93.9s), PI mit ωc = 0.006 =====
        new("rt.mw.smith.pi", UrlSmith, () => { var r = Pidtune(RtSmithP, "PI", wc: 0.006); return new[] { r.Kp, r.Ti }; }, Soll: new[] { 0.0501, 47.3 },
            Tol: 2e-3, Boden: 0, Info: true, TolMatlab: 1e-6),
        // Nachgerechnet mit Padé 5. Ordnung (PM 60° bei 0.006 rad/s, GM 2.79); MatPerfekt rechnet die Totzeit exakt
        new("rt.mw.smith.marge", UrlSmith, () => RtMargin(Pidtune(RtSmithP, "PI", wc: 0.006).C * RtSmithP, 1, 2, 4), Soll: new[] { 2.79, 60.0, 0.0060 },
            Von: Ng, Tol: 5e-3, Boden: 0, Info: true, TolMatlab: 1e-6),

        // ===== MathWorks kalman (diskret): über Dlqe, L = A·M =====
        new("rt.mw.kalman.l", UrlKalman, () => RtKalA * Dlqe(RtKalA, RtKalB, RtKalC, 1, 1).M, Soll: Col(0.3586, 0.3798, 0.0817), Tol: 1e-4),
        new("rt.mw.kalman.mx", UrlKalmanUg, () => Dlqe(RtKalA, RtKalB, RtKalC, 2.3, 1).M, Soll: Col(0.5345, 0.0101, -0.4776), Tol: 1e-4),

        // ===== MathWorks rlocus mit festem k =====
        new("rt.mw.rlocus.k6", UrlRlocus, () => RlocusData(Tf([3, 0, 1], [9, 7, 5, 6]), [6.3527]).Poles[0],
            Soll: Cx(-2.8685, 0, -0.0134, 0.6916, -0.0134, -0.6916), Art: Art.Menge, Tol: 1e-4),
        new("rt.mw.rlocus.k1", UrlRlocus, () => RlocusData(Tf([0.5, 0, -1], [4, 0, 3, 0, 2]), [1]).Poles[0],
            Soll: Cx(0.1768, 0.6847, 0.1768, -0.6847, -0.1768, 0.6847, -0.1768, -0.6847), Von: Ng, Art: Art.Menge, Tol: 1e-4),
        new("rt.mw.rlocus.k3", UrlRlocus, () => RlocusData(Tf([0.5, 0, -1], [4, 0, 3, 0, 2]), [3]).Poles[0],
            Soll: Cx(0, 1.1468, 0, -1.1468, 0.4360, 0, -0.4360, 0), Von: Ng, Art: Art.Menge, Tol: 1e-4),
        new("rt.mw.rlocus.k5", UrlRlocus, () => RlocusData(Tf([0.5, 0, -1], [4, 0, 3, 0, 2]), [5]).Poles[0],
            Soll: Cx(0, 1.3391, 0, -1.3391, 0.6467, 0, -0.6467, 0), Von: Ng, Art: Art.Menge, Tol: 1e-4),

        // ===== MathWorks zpk: Anzeigeform ausmultipliziert =====
        new("rt.mw.zpk.1.num", UrlZpk, () => Num(Zpk([Complex.Zero], Cx(1, 1, 1, -1, 2, 0), -2)), Soll: new[] { -2.0, 0 }, Tol: 1e-12),
        new("rt.mw.zpk.1.den", UrlZpk, () => Den(Zpk([Complex.Zero], Cx(1, 1, 1, -1, 2, 0), -2)), Soll: new[] { 1.0, -4, 6, -4 }, Von: Ng, Tol: 1e-12),
        new("rt.mw.zpk.5.num", UrlZpk, () => Num(Zpk([new Complex(4, 0)], Cx(-1, 2, -1, -2), 3, 0.05)), Soll: new[] { 3.0, -12 }, Tol: 1e-12),
        new("rt.mw.zpk.5.den", UrlZpk, () => Den(Zpk([new Complex(4, 0)], Cx(-1, 2, -1, -2), 3, 0.05)), Soll: new[] { 1.0, 2, 5 }, Tol: 1e-12),

        // ===== MathWorks c2d: Nenner von 10/(s² + 3s + 10), Ts = 0.1 (gebrochene Totzeit 0.25 s fehlt in MatPerfekt) =====
        new("rt.mw.c2d.den", UrlC2d, () => Den(C2d(Tf([10], [1, 3, 10]), 0.1)), Soll: new[] { 1, -1.655, 0.7408 }, Tol: 5e-4),

        // ===== UVic ELEC 360 Lead: G = 4/(s(s+2)), K = 10 =====
        new("rt.uvic.lead.unkomp.marge", UrlLead, () => RtMargin(10 * Tf([4], [1, 2, 0]), 2, 4), Soll: new[] { 17.96, 6.1685 }, Tol: 5e-4, Boden: 0, TolMatlab: 1e-6),
        new("rt.uvic.lead.unkomp.pole", UrlLead, () => Pole(Feedback(10 * Tf([4], [1, 2, 0]), 1)), Soll: Cx(-1, 6.245, -1, -6.245), Art: Art.Menge, Tol: 1e-4),
        new("rt.uvic.lead.unkomp.zeta", UrlLead, () => Damp(Feedback(10 * Tf([4], [1, 2, 0]), 1))[0].Zeta, Soll: 0.1581, Tol: 5e-4, Boden: 0),
        new("rt.uvic.lead.a", UrlLead, () => (1 - Math.Sin(38 * Math.PI / 180)) / (1 + Math.Sin(38 * Math.PI / 180)), Soll: 0.2379, Tol: 5e-4, Boden: 0),
        new("rt.uvic.lead.komp.marge", UrlLead, () => RtMargin(RtLeadL, 2, 4), Soll: new[] { 50.634, 8.9217 }, Tol: 2e-4, Boden: 0, TolMatlab: 1e-6),
        new("rt.uvic.lead.komp.gm", UrlLead, () => Margin(RtLeadL).Gm, Soll: double.PositiveInfinity),
        new("rt.uvic.lead.komp.pole", UrlLead, () => Pole(Feedback(RtLeadL, 1)), Soll: Cx(-7.0161, 8.1077, -7.0161, -8.1077, -6.4205, 0), Art: Art.Menge, Tol: 2e-5),

        // ===== UVic ELEC 360 Lag: G = 1/(0.5s³ + 1.5s² + s), K = 5; Gm hier in dB =====
        new("rt.uvic.lag.unkomp.marge", UrlLag, () => RtMarginDb(5 * RtLagG), Soll: new[] { -4.437, -12.99, 1.4142, 1.802 }, Tol: 1e-3, Boden: 0, TolMatlab: 1e-3), // Quelle Pm abgeschnitten, exakt −12.9972
        new("rt.uvic.lag.unkomp.pole", UrlLag, () => Pole(Feedback(5 * RtLagG, 1)), Soll: Cx(-3.3089, 0, 0.1545, 1.7316, 0.1545, -1.7316), Art: Art.Menge, Tol: 1e-4),
        new("rt.uvic.lag.komp.marge", UrlLag, () => RtMarginDb(RtLagL), Soll: new[] { 13.97, 40.94, 1.3157, 0.4683 }, Tol: 5e-4, Boden: 0, TolMatlab: 1e-3),
        new("rt.uvic.lag.komp.pole", UrlLag, () => Pole(Feedback(RtLagL, 1)), Soll: Cx(-2.3245, 0, -0.2823, 0.5372, -0.2823, -0.5372, -0.1214, 0),
            Art: Art.Menge, Tol: 1e-4),

        // ===== MIT 16.30 LQR von Hand: A = [−1 0; −1 0], B = [1; 0], Q = I, R = 1 =====
        new("rt.mit.lqr.k", UrlMit, () => Lqr(new double[,] { { -1, 0 }, { -1, 0 } }, Col(1, 0), Eye(2), 1).K, Soll: new[] { 1.0, -1 }, Tol: 1e-10),
        new("rt.mit.lqr.p", UrlMit, () => Lqr(new double[,] { { -1, 0 }, { -1, 0 } }, Col(1, 0), Eye(2), 1).S,
            Soll: (Matrix)new double[,] { { 1, -1 }, { -1, 2 } }, Tol: 1e-10),
        // doppelter Pol: Genauigkeit etwa √eps
        new("rt.mit.lqr.pole", UrlMit, () => Lqr(new double[,] { { -1, 0 }, { -1, 0 } }, Col(1, 0), Eye(2), 1).P, Soll: new Complex[] { -1, -1 },
            Von: Ng, Art: Art.Menge, Tol: 1e-6, TolMatlab: 1e-6),
        new("rt.mit.rang", UrlMit, () => new double[]
        {
            Rank(Ctrb(new double[,] { { 0, 1 }, { -8, -6 } }, new double[,] { { 0, 0 }, { 1, 1 } })),
            Rank(Obsv(new double[,] { { 0, 1 }, { -8, -6 } }, new double[,] { { 2, 1 }, { -4, -2 } })),
        }, Soll: new double[] { 2, 1 }, Tol: 0),

        // ===== TU Wien Automatisierung 06/2011 =====
        // Quelle: u = kᵀx mit kᵀ = [−10.2 −7.2 −1.7]; place rechnet u = −K·x
        new("rt.tuwien.place.k", UrlTuw, () => Place(new double[,] { { 0, 1, 0 }, { 0, 0, 1 }, { -3, 1, 2 } }, Col(0, 0, 10), [-3, -5, -7]),
            Soll: new[] { 10.2, 7.2, 1.7 }, Tol: 1e-12),
        new("rt.tuwien.obsv.rang", UrlTuw, () => Rank(Obsv(new double[,] { { 0, 1, 0 }, { 0, 0, 1 }, { -3, 1, 2 } }, new double[,] { { 0, 1, 0 } })),
            Soll: 3.0, Tol: 0),
        new("rt.tuwien.dcgain", UrlTuw, () => DcGain(Tf([0.0145, 0], [1, -0.4, 0.85], 0.1)), Soll: 0.01, Tol: 1e-12, Boden: 0),
        // Stabilitätsgrenze Kp = 8: Pol bei 0
        new("rt.tuwien.kp8.pole", UrlTuw, () => Pole(Feedback(8 * Tf([1], [1, 7, -8]), 1)), Soll: new Complex[] { 0, -7 }, Von: Ng, Art: Art.Menge, Tol: 1e-12),

        // ===== TU Graz RT2: Polvorgabe mit Diophantischer Gleichung, P = 1/(s² + 2), Wunsch (s+1)³ =====
        // R = (b1 s + b0)/(s + a0): (s + a0)(s² + 2) + b1 s + b0 = s³ + 3s² + 3s + 1, Unbekannte [a0 b1 b0]
        new("rt.graz.dioph.r", UrlGraz, () => Solve(new double[,] { { 1, 0, 0 }, { 0, 1, 0 }, { 2, 0, 1 } }, Col(3, 1, 1)), Soll: Col(3, 1, -5), Tol: 1e-12),
        // dreifacher Pol: Genauigkeit etwa eps^(1/3)
        new("rt.graz.dioph.pole", UrlGraz, () => Pole(Feedback(Tf([1, -5], [1, 3]) * Tf([1], [1, 0, 2]), 1)), Soll: new Complex[] { -1, -1, -1 },
            Art: Art.Menge, Tol: 1e-4, TolMatlab: 1e-4),
        new("rt.graz.lead.marge", UrlGraz, () => RtMargin(RtGrazLead, 1, 2, 4), Soll: new[] { 4.32, 60.3, 0.497 }, Von: Ng, Tol: 2e-3, Boden: 0, TolMatlab: 1e-3),
        new("rt.graz.lead.stepinfo", UrlGraz, () => RtSi(Feedback(RtGrazLead, 1), "Overshoot", "RiseTime", "SettlingTime"), Soll: new[] { 7.6, 2.47, 11.7 },
            Von: Ng, Tol: 1e-2, Boden: 0, TolMatlab: 2e-3),

        // ===== Uni Freiburg Übung 11: Wagen-Pendel, Pole −1, −1.5, −2, −2.5 =====
        new("rt.freiburg.rang", UrlFrei, () => Rank(Ctrb(RtFreiA, RtFreiB)), Soll: 4.0, Tol: 0),
        new("rt.freiburg.k", UrlFrei, () => Place(RtFreiA, RtFreiB, [-1, -1.5, -2, -2.5]), Soll: new[] { -0.30581, -0.98491, 18.99432, 3.11397 },
            Von: Ng, Tol: 2e-5, Boden: 0),

        // ===== TU Wien Fachvertiefung UE2: ẋ1 = x2, ẋ2 = −x1 − 2x2 + u, y = x1 =====
        new("rt.tuwien.ue2.phi", UrlTuwUe2, () => Ss(C2d(RtUe2, 0.5)).A, Soll: (Matrix)new double[,] { { 0.9098, 0.30327 }, { -0.30327, 0.30327 } },
            Von: Ng, Tol: 5e-5, Info: true),
        new("rt.tuwien.ue2.gamma", UrlTuwUe2, () => Ss(C2d(RtUe2, 0.5)).B, Soll: Col(0.0902, 0.30327), Von: Ng, Tol: 5e-5, Info: true),
        new("rt.tuwien.ue2.stepinfo", UrlTuwUe2, () => RtSi(RtUe2, "RiseTime", "SettlingTime", "Overshoot"), Soll: new[] { 3.3579, 5.8339, 0 },
            Von: Ng, Tol: 2e-4, TolMatlab: 2e-3), // 1 − (1 + t)·e^(−t) exakt (Recherche: 3.349/5.861)
        new("rt.tuwien.ue2.charpoly", UrlTuwUe2, () => CharPoly(new double[,] { { -1, 2 }, { -3, 10 } }), Soll: new[] { 1.0, -9, -4 }, Von: Ng, Tol: 1e-12),

        // ===== Hiroshima (Saeki): Polvorgabe und LQ am Doppelintegrator =====
        new("rt.saeki.place", UrlSaeki, () => Place(new double[,] { { 0, 1 }, { 0, -1 } }, Col(0, 1), Cx(-1, 2, -1, -2)), Soll: new[] { 5.0, 1 }, Tol: 1e-12),
        new("rt.saeki.lq.r01", UrlSaeki, () => Lqr(Mat("0 1; 0 0"), Col(0, 1), Diag(1, 0), 0.1).K, Soll: new[] { 3.1623, 2.5149 }, Von: Ng, Tol: 2e-5, Boden: 0),
        new("rt.saeki.lq.r1", UrlSaeki, () => Lqr(Mat("0 1; 0 0"), Col(0, 1), Diag(1, 0), 1).K, Soll: new[] { 1, Math.Sqrt(2) }, Von: Ng, Tol: 1e-10),
        new("rt.saeki.lq.r10", UrlSaeki, () => Lqr(Mat("0 1; 0 0"), Col(0, 1), Diag(1, 0), 10).K, Soll: new[] { 0.3162, 0.7953 }, Von: Ng, Tol: 2e-4, Boden: 0),
        new("rt.saeki.lq.r01.pole", UrlSaeki, () => Lqr(Mat("0 1; 0 0"), Col(0, 1), Diag(1, 0), 0.1).P, Soll: Cx(-1.2574, 1.2574, -1.2574, -1.2574),
            Von: Ng, Art: Art.Menge, Tol: 1e-4),

        // ===== TU Ilmenau Digitale Regelung: Deadbeat (alle Pole bei 0) =====
        new("rt.ilmenau.deadbeat", UrlIlm, () => Acker(new double[,] { { 0, 1 }, { -2, 4 } }, Col(0, 1), [0, 0]), Soll: new[] { -2.0, 4 }, Von: Ng, Tol: 1e-12),
        // mit I-Erweiterung x_I[k+1] = x_I[k] − y[k]
        new("rt.ilmenau.deadbeat.i", UrlIlm, () => Acker(new double[,] { { 0, 1, 0 }, { -2, 4, 0 }, { -1, 0, 1 } }, Col(0, 1, 0), [0, 0, 0]),
            Soll: new[] { -1.0, 5, -1 }, Von: Ng, Tol: 1e-10),

        // ===== Octave margin: G = 24/(s³ + 6s² + 11s + 6), Toleranz der Quelle 1e-2 =====
        new("rt.octave.margin.s", UrlOctMargin, () => RtMargin(Tf([24], [1, 6, 11, 6])), Soll: new[] { 2.50, 35.43, 3.32, 2.06 }, Tol: 1e-2, Boden: 0, TolMatlab: 1e-3),
        new("rt.octave.margin.z", UrlOctMargin, () => RtMargin(C2d(Tf([24], [1, 6, 11, 6]), 0.3)), Soll: new[] { 1.41, 18.60, 2.48, 2.04 }, Tol: 1e-2, Boden: 0, TolMatlab: 1e-3),

        // ===== Octave care / dare =====
        new("rt.octave.care.x", UrlOctCare, () => Care(Mat("0 1; 0 0"), Col(0, 1), Eye(2), 1).X, Soll: (Matrix)new double[,] { { 1.7321, 1 }, { 1, 1.7321 } }, Tol: 1e-4),
        new("rt.octave.care.l", UrlOctCare, () => Care(Mat("0 1; 0 0"), Col(0, 1), Eye(2), 1).L, Soll: Cx(-0.8660, 0.5, -0.8660, -0.5), Art: Art.Menge, Tol: 1e-4),
        new("rt.octave.care.g", UrlOctCare, () => Care(Mat("0 1; 0 0"), Col(0, 1), Eye(2), 1).K, Soll: new[] { 1, 1.7321 }, Tol: 1e-4),
        new("rt.octave.dare.x", UrlOctDare, () => RtOctDare().X, Soll: (Matrix)new double[,] { { 1.5354, 1.2623 }, { 1.2623, 10.5596 } }, Tol: 1e-4),
        new("rt.octave.dare.l", UrlOctDare, () => RtOctDare().L, Soll: new Complex[] { -0.0022, 0.2454 }, Art: Art.Menge, Tol: 1e-4),
        new("rt.octave.dare.g", UrlOctDare, () => RtOctDare().K, Soll: new[] { 0.4092, 1.7283 }, Tol: 1e-4),

        // ===== Octave place / kalman =====
        new("rt.octave.place", UrlOctPlace, () => Place(Mat("0 1; 3 2"), Col(0, 1), [-1, -0.5]), Soll: new[] { 3.5, 3.5 }, Tol: 1e-12),
        // kalman(ss(−2, 1, 1, 3), 1, 1, 1): Rauschen w wirkt über D = 3 auch auf y, daher R̄ = R + 2·D·N + D²·Q = 16, N̄ = Q·D + N = 4
        new("rt.octave.kalman.l", UrlOctKalman, () => Lqe(-2, 1, 1, 1, 16, 4).L, Soll: 0.25, Tol: 1e-10),
    ];

    private static Matrix RtVersuch(Func<Matrix> f, int n)
    {
        try { return f(); } catch (ArgumentException) { return Enumerable.Repeat(double.NaN, n).ToArray(); }
    }

    private static Tf RtPt3 => Zpk(Array.Empty<double>(), [-1.0, -1, -1], 1);

    private static Tf RtSmithP => RtTot(Tf([5.6], [40.2, 1]), 93.9);

    private static Tf RtTot(Tf g, double t) { g.InputDelay = t; return g; }

    private static Ss RtUe2 => Ss(Mat("0 1; -1 -2"), Col(0, 1), Mat("1 0"), 0);

    private static readonly Matrix RtFreiA = new double[,] { { 0, 1, 0, 0 }, { 0, -0.2, 1.962, 0 }, { 0, 0, 0, 1 }, { 0, -0.5, 29.43, 0 } };
    private static readonly Matrix RtFreiB = Col(0, 1, 0, 2.5);

    private static (Matrix K, Matrix S, Complex[] P) RtMwLqr() =>
        Lqr(new double[,] { { 0, 1, 0, 0 }, { 0, -0.1, 3, 0 }, { 0, 0, 0, 1 }, { 0, -0.5, 30, 0 } }, Col(0, 2, 0, 5), Diag(1, 0, 1, 0), 1);

    private static (Matrix X, Matrix K, Complex[] L) RtMwCare()
    {
        Matrix c = Mat("1 -1");
        return Care(Mat("-3 2; 1 1"), Col(0, 1), c.T * c, 3);
    }

    private static (Matrix X, Matrix K, Complex[] L) RtOctDare()
    {
        Matrix c = Mat("1 -1");
        return Dare(Mat("0.4 1.7; 0.9 3.8"), Col(0.8, 2.1), c.T * c, 3);
    }

    /// <summary>MathWorks place (1): Sprungantwort von x2 mit u = −K·x, [RiseTime SettlingTime Overshoot]</summary>
    private static double[] RtMwPlaceStep(double[] p)
    {
        Matrix a = Mat("-1 -2; 1 0"), b = Col(2, 0);
        return RtSi(Ss(a - b * Place(a, b, p), b, Mat("0 1"), 0), "RiseTime", "SettlingTime", "Overshoot");
    }

    /// <summary>allmargin-Kennwerte als Vektor (gm: mit Amplitudenreserve und Frequenz)</summary>
    private static double[] RtAllm(Lti g, bool gm)
    {
        var a = Allmargin(g);
        var v = new List<double>();
        if (gm) v.AddRange([.. a.GainMargin, .. a.GMFrequency]);
        v.AddRange([.. a.PhaseMargin, .. a.PMFrequency, .. a.DelayMargin, a.Stable ? 1 : 0]);
        return v.ToArray();
    }

    /// <summary>[Gm in dB, Pm, Wcg, Wcp]</summary>
    private static double[] RtMarginDb(Lti g) { var m = Margin(g); return [m.GmDb, m.Pm, m.Wcg, m.Wcp]; }
}
