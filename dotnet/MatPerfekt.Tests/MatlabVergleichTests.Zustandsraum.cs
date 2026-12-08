using MatPerfekt.Scripting;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>
/// Vergleichsaufgaben zu den Zustandsraum-Werkzeugen (ssw.*) und den weiteren Diskretisierungen (c2d.foh/matched/prewarp,
/// d2d.*) gegen die Control System Toolbox. Realisierungen sind nicht eindeutig: Modalform über die sortierten Einträge
/// von A und die Übertragungsfunktion, balreal über Hankel-Singulärwerte und die Diagonalen der Gramschen.
/// </summary>
public partial class MatlabVergleichTests
{
    private static readonly Ss Pz = SsM("0 1; -2 -3", "0; 1", "1 0", "0");
    private static readonly Ss Sm = SsM("0 1 0; 0 0 1; -6 -8 -5", "0; 0; 1", "3 1 0", "0");
    private static readonly Ss Snm = SsM("-1 0 0; 0 -2 0; 0 0 -3", "1; 0; 1", "1 1 0", "0");
    private static readonly Tf Gz = Tf([1, 3], Poly.Mul(Poly.Mul([1, 1], [1, 2]), [1, 4]));
    private static readonly Ss Sd = SsM("0 1; -1 -0.4", "0; 1", "1 0", "0");
    private static readonly Tf Gw = Tf([1], [1, 2, 1]);

    private static double[] Waehle(double[] y, params int[] k) => k.Select(i => y[i - 1]).ToArray();

    private static Aufgabe[] ZustandsraumAufgaben =>
    [
        new("ssw.ss2ss", () => SsAlle(Ss2ss(Pz, Mat("1 1; 0 2"))), Tol: 1e-12),
        new("ssw.canon.modal.a", () => Spaltenweise(Canon(Sm, "modal").A).Order().ToArray(), Tol: 1e-9),
        .. TfPaar("ssw.canon.modal", () => Canon(Sm, "modal"), 1e-9),
        new("ssw.canon.companion", () => SsAlle(Canon(Sm, "companion")), Tol: 1e-9),
        new("ssw.minreal.ordnung", () => (double)Minreal(Snm).Order),
        .. TfPaar("ssw.minreal", () => Minreal(Snm), 1e-9),
        new("ssw.balreal.g", () => Balreal(Gz.ToSs()).G, Tol: 1e-8),
        new("ssw.balreal.wc", () => Diagonale(Gram(Balreal(Gz.ToSs()).Sys, "c")), Tol: 1e-8),
        new("ssw.balreal.wo", () => Diagonale(Gram(Balreal(Gz.ToSs()).Sys, "o")), Tol: 1e-8),
        new("ssw.hsvd", () => Hsvd(Gz), Tol: 1e-8),
        .. TfPaar("ssw.balred.matchdc", () => Balred(Gz, 2), 1e-7),
        .. TfPaar("ssw.balred.truncate", () => Balred(Gz, 2, "truncate"), 1e-7),
        new("ssw.initial.kont", () => Waehle(InitialResponse(Sd, [1, 0], Enumerable.Range(0, 101).Select(k => k * 0.1).ToArray()).Y, 1, 2, 11, 51, 101), Tol: 1e-9),
        new("ssw.initial.disk", () => Waehle(InitialResponse((Ss)C2d(Sd, 0.5), [1, -1], Enumerable.Range(0, 21).Select(k => k * 0.5).ToArray()).Y, 1, 2, 5, 21), Tol: 1e-9),
        .. TfPaar("c2d.foh", () => C2d(Gw, 0.1, "foh"), 1e-9),
        .. TfPaar("c2d.foh.ss", () => C2d(Pz, 0.2, "foh"), 1e-9),
        .. TfPaar("c2d.matched", () => C2d(Gz, 0.1, "matched"), 1e-9),
        .. TfPaar("c2d.matched.int", () => C2d(Tf([1], [1, 1, 0]), 0.1, "matched"), 1e-9),
        .. TfPaar("c2d.prewarp", () => C2d(Gw, 0.1, "prewarp", 5), 1e-9),
        .. TfPaar("d2d.zoh", () => D2d(C2d(Gw, 0.1), 0.2), 1e-8),
        .. TfPaar("d2d.tustin", () => D2d(C2d(Gw, 0.1, "tustin"), 0.05, "tustin"), 1e-8),
    ];

    private static readonly Tf M1 = Tf([2], [1, 3]), M2 = Tf([1, 1], [1, 2, 5]), MH = Tf([1], [0.1, 1]);
    private static Ss Mg => Ss(new Lti[,] { { M1, M2 }, { MH, (Tf)0.5 } });
    private static Ss Mt => Connect([Named(Tf([2, 1], [1, 0]), "e", "u"), Named(M2, "u", "y"), Sumblk("e = r - y")], ["r"], ["y", "u"]);
    private static Ss Mf => Feedback(Mg, Append((Tf)1.0, (Tf)1.0));

    private static Aufgabe[] MimoAufgaben =>
    [
        new("mimo.append.dcgain", () => Spaltenweise(DcGainMatrix(Append(M1, M2))).ToArray(), Tol: 1e-12),
        .. TfPaar("mimo.series", () => Series(M1.ToSs(), M2.ToSs())),
        .. TfPaar("mimo.parallel", () => Parallel(M1.ToSs(), M2.ToSs())),
        .. TfPaar("mimo.feedback", () => Feedback(M1.ToSs(), MH.ToSs())),
        .. TfPaar("mimo.connect.y", () => TfMatrix(Mt)[0, 0], 1e-8),
        .. TfPaar("mimo.connect.u", () => TfMatrix(Mt)[1, 0], 1e-8),
        new("mimo.sumblk.d", () => Spaltenweise(Sumblk("e = r - y", 2).D).ToArray(), Tol: 0),
        new("mimo.ss.ordnung", () => (double)Mg.Order),
        new("mimo.ss.dcgain", () => Spaltenweise(DcGainMatrix(Mg)).ToArray(), Tol: 1e-10),
        .. TfPaar("mimo.ss.k12", () => TfMatrix(Mg)[0, 1], 1e-8),
        new("mimo.feedback2.dcgain", () => Spaltenweise(DcGainMatrix(Mf)).ToArray(), Tol: 1e-10),
        .. TfPaar("mimo.feedback2.k21", () => TfMatrix(Mf)[1, 0], 1e-7),
    ];
}
