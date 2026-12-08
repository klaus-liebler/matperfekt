using System.Globalization;
using System.Numerics;
using System.Text;
using System.Text.Json;
using MatPerfekt.Scripting;
using Xunit;
using Xunit.Abstractions;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>
/// Vergleich mit MATLAB: tests/matlab-vergleich/matlab_vergleich.m rechnet dieselben Aufgaben in MATLAB und schreibt
/// matlab_ergebnisse.json. Jede Aufgabe hier hat dieselbe Kennung und eine Vergleichsart mit Toleranz.
/// Ohne matlab_ergebnisse.json bestehen die Vergleiche ohne Prüfung. <see cref="Bericht"/> schreibt zu jeder
/// *_ergebnisse.json im Ordner (auch octave_ergebnisse.json) einen Bericht bericht_*.md, schlägt aber nie fehl.
/// </summary>
[Collection("Host")]
public partial class MatlabVergleichTests
{
    private readonly ITestOutputHelper output;
    public MatlabVergleichTests(ITestOutputHelper output) { this.output = output; Host.Call = (op, json) => "null"; }

    // ================= Aufgaben =================

    /// <summary>Werte: elementweise; Menge: Reihenfolge egal (Eigenwerte, Wurzeln); Spalten/Zeilen: bis aufs Vorzeichen;
    /// Unterraum: gleicher Spaltenraum (orthonormale Basen); Phase: in Grad, bis auf Vielfache von 360°.</summary>
    public enum Art { Werte, Menge, Spalten, Zeilen, Unterraum, Phase }

    /// <param name="Tol">zulässige Abweichung relativ zu max(Boden, |Sollwert|)</param>
    /// <param name="Info">nur berichten, nie fehlschlagen (z. B. pidtune, das MATLAB nicht offenlegt)</param>
    public sealed record Aufgabe(string Id, Func<object> Rechnung, Art Art = Art.Werte, double Tol = 1e-9, double Boden = 1, bool Info = false);

    private static Matrix Column(params double[] v) => Matrix.Column(v);

    private static readonly Matrix A3 = Mat("4 -2 1; 3 6 -4; 2 1 8"), b3 = Column(12, -25, 32), R42 = Mat("1 2; 3 4; 5 6; 7 8"),
        W = Mat("1 8 15 67; 7 14 16 3"), S3 = Mat("4 1 2; 1 5 3; 2 3 6"), N3 = Mat("1 0 1; 0 1 0; 1 0 1"), J3 = Mat("2 1 0; 0 2 1; 0 0 2"),
        Ac = Mat("0 1; -2 -3"), H6 = Hilb(6), M4 = Magic(4), Ad = Mat("0.5 0.1; -0.2 0.3"), Ar = Mat("-3 2; 1 1"), Br = Column(0, 1),
        Cr = Mat("1 -1"), A2 = Mat("0 1; 0 0"), B2 = Column(0, 1), Bd = Column(1, 0.5), Ast = Mat("4 -5 1; 2 3 5; -9 1 7"),
        Anan = Mat("1.77 -0.005 NaN -2.95; NaN 0.34 NaN 0.19"), LuA = Mat("10 -7 0; -3 2 6; 5 -1 5");
    private static readonly double[] xi = [1, 2, 3, 4, 5], yi = [12, 16, 31, 10, 6], xq = [0, 0.5, 1.5, 3.2, 5.5, 6],
        xs = Arange(0, 4, 0.5), ys = xs.Select(x => Math.Exp(-x) * Math.Cos(2 * x)).ToArray(), xf = [1, 2, 3, 4, 5, -1, 0.5],
        tz = Enumerable.Range(0, 61).Select(k => k * 0.1).ToArray(), w = Logspace(-1, 2, 25);

    private static Tf G1 => Tf([4], [1, 2, 10]);
    private static Tf G2 => Tf([1, 3], [1, 4, 6, 4]);
    private static Tf G3 => Zpk([-1.0], [-2.0, -3, -5], 10);
    private static Tf G4 => Tf([1], [1, 2, 1, 0]);
    private static Tf G5 => Tf([50], [1, 9, 30, 40]);
    private static Tf Gt { get { var g = Tf([2], [1, 1]); g.InputDelay = 0.5; return g; } }
    private static Ss P => Ss(Mat("0 1; -5 -2"), Column(0, 1), Mat("1 0"), Mat("0"));
    private static Tf H1 => Tf([1], [1, 1]);

    private static readonly Matrix Ap = Mat("0 1 0; 0 0 1; -6 -11 -6"), Bp = Mat("0 0; 1 0; 0 1");
    private static Func<double, double[], double[]> Robertson => (t, y) =>
        [-0.04 * y[0] + 1e4 * y[1] * y[2], 0.04 * y[0] - 1e4 * y[1] * y[2] - 3e7 * y[1] * y[1], 3e7 * y[1] * y[1]];
    private static Func<double, double[], double[]> Vdp10 => (t, y) => [y[1], 10 * (1 - y[0] * y[0]) * y[1] - y[0]];
    private static Func<double, double[], double[]> Vdp => (t, y) => [y[1], (1 - y[0] * y[0]) * y[1] - y[0]];

    public static readonly Aufgabe[] Alle =
    [
        // ---------- Lineare Algebra ----------
        new("la.inv.a3", () => Inv(A3)),
        new("la.inv.hilb6", () => Inv(H6), Tol: 1e-6),
        new("la.inv.cond", () => Inv(Mat("4.1 2.8; 9.671 6.608")), Tol: 1e-8),
        new("la.det.a3", () => Det(A3)),
        new("la.det.magic4", () => Det(M4), Tol: 1e-9),
        new("la.det.hilb6", () => Det(H6), Tol: 1e-6, Boden: 0),
        new("la.mldivide.a3", () => Solve(A3, b3)),
        new("la.mldivide.lsq", () => Solve(R42, Column(1, 2, 3, 5))),
        new("la.mldivide.wide", () => Solve(W, Column(1, 1))),
        new("la.mldivide.matrix", () => Solve(A3, Eye(3))),
        new("la.mrdivide", () => Solve(A3.T, Column(1, 2, 3)).T),
        new("la.pinv.r42", () => Pinv(R42)),
        new("la.pinv.magic4", () => Pinv(M4), Tol: 1e-8),
        new("la.pinv.magic8", () => Pinv(Magic(8)) * (260 * Ones(8, 1)), Tol: 1e-8),
        new("la.rank.magic4", () => Rank(M4)),
        new("la.rank.magic6", () => Rank(Magic(6))),
        new("la.rank.hilb10", () => Rank(Hilb(10))),
        new("la.rank.tol", () => Rank(Hilb(7), 1e-4)),
        new("la.trace.a3", () => Trace(A3)),
        new("la.norm.2", () => Norm(A3)),
        new("la.norm.1", () => Norm(A3, 1)),
        new("la.norm.inf", () => Norm(A3, double.PositiveInfinity)),
        new("la.norm.fro", () => Norm(A3, "fro")),
        new("la.norm.vec2", () => Norm([1.0, -2, 3])),
        new("la.norm.vec1", () => Norm([1.0, -2, 3], 1)),
        new("la.norm.vecinf", () => Norm([1.0, -2, 3], double.PositiveInfinity)),
        new("la.cond.a3", () => Cond(A3)),
        new("la.cond.1", () => Cond(Mat("1 0 -2; 3 4 6; -1 5 7"), 1)),
        new("la.cond.hilb6", () => Cond(H6), Tol: 1e-6),
        new("la.rcond.a3", () => Rcond(A3), Tol: 1e-6),
        new("la.eig.a3", () => Eig(A3), Art.Menge),
        new("la.eig.magic4", () => Eig(M4), Art.Menge, Tol: 1e-8),
        new("la.eig.rot", () => Eig(Mat("0 -1; 1 0")), Art.Menge),
        new("la.eig.defekt", () => Eig(J3), Art.Menge, Tol: 1e-4),
        new("la.eig.unsym", () => Eig(Mat("1 2 3; 4 5 6; 7 8 10")), Art.Menge),
        new("la.eigsym.werte", () => Diagonale(EigSym(S3).D)),
        new("la.eigsym.vektoren", () => EigSym(S3).V, Art.Spalten),
        new("la.expm.ac", () => Expm(Ac)),
        new("la.expm.defekt", () => Expm(J3)),
        new("la.expm.moler", () => Expm(Mat("-49 24; -64 31")), Tol: 1e-8),
        new("la.expm.gross", () => Expm(10 * A3 / Norm(A3)), Tol: 1e-9),
        new("la.svd.werte", () => SingularValues(R42)),
        new("la.svd.s", () => Svd(R42).S),
        new("la.svd.v", () => Svd(R42).V, Art.Spalten),
        new("la.svd.u12", () => Svd(R42).U.Sub(0, 0, 4, 2), Art.Spalten),
        new("la.svd.magic6", () => SingularValues(Magic(6)), Tol: 1e-9),
        new("la.qr.r", () => Qr(Magic(5)).R, Art.Zeilen),
        new("la.qr.q", () => Qr(Magic(5)).Q, Art.Spalten),
        new("la.chol.s3", () => Chol(S3)),
        new("la.chol.pascal5", () => Chol(Pascal(5))),
        new("la.lu.l", () => Lu(LuA).L),
        new("la.lu.u", () => Lu(LuA).U),
        new("la.lu.p", () => Lu(LuA).P),
        new("la.null.ones3", () => Null(Ones(3, 3)), Art.Unterraum),
        new("la.null.w", () => Null(W), Art.Unterraum),
        new("la.null.hilb7", () => Null(Hilb(7), 1e-4), Art.Unterraum, Tol: 1e-7),
        new("la.orth.n3", () => Orth(N3), Art.Unterraum),
        new("la.orth.a", () => Orth(Mat("1 0 1; -1 -2 0; 0 1 -1")), Art.Unterraum),
        new("la.schur.diag", () => Diagonale(Schur(Mat("1 2 0; 0 3 1; 0 0 5") + 0.1 * Ones(3, 3)).T), Art.Menge),
        new("la.kron", () => Kron(Mat("1 2; 3 4"), Mat("0 1; 1 0"))),
        new("la.dot", () => Dot([1.0, 2, 3], [4.0, -5, 6])),
        new("la.cross", () => Cross([1.0, 2, 3], [4.0, -5, 6])),
        new("la.sum.1", () => Sum(M4, 1)),
        new("la.sum.2", () => Sum(M4, 2)),
        new("la.prod.1", () => Prod(A3, 1)),
        new("la.cumsum.1", () => Cumsum(A3)),
        new("la.cumsum.2", () => Cumsum(A3, 2)),
        new("la.cumprod.1", () => Cumprod(A3)),
        new("la.max.1", () => Max(A3, [], 1)),
        new("la.max.2", () => Max(A3, [], 2)),
        new("la.min.1", () => Min(A3, [], 1)),
        new("la.max.elem", () => Max(A3, 2)),
        new("la.magic5", () => Magic(5)),
        new("la.magic6", () => Magic(6)),
        new("la.hilb4", () => Hilb(4)),
        new("la.pascal5", () => Pascal(5)),
        new("la.eps.1", () => Eps(1), Boden: 0),
        new("la.eps.1000", () => Eps(1000), Boden: 0),

        // ---------- Lyapunov, Riccati, LQR ----------
        new("ric.lyap", () => Lyap(Ac, Eye(2))),
        new("ric.lyap.sylvester", () => Lyap(Ac, Mat("-4 0; 1 -5"), Mat("1 2; 3 4"))),
        new("ric.dlyap", () => Dlyap(Ad, Eye(2))),
        new("ric.care.x", () => Care(Ar, Br, Cr.T * Cr, Mat("3")).X, Tol: 1e-8),
        new("ric.care.k", () => Care(Ar, Br, Cr.T * Cr, Mat("3")).K, Tol: 1e-8),
        new("ric.care.l", () => Care(Ar, Br, Cr.T * Cr, Mat("3")).L, Art.Menge, Tol: 1e-8),
        new("ric.care.s", () => Care(Ar, Br, Eye(2), Mat("1"), Column(0.1, 0.2)).X, Tol: 1e-8),
        new("ric.dare.x", () => Dare(Ad, Bd, Eye(2), Mat("1")).X, Tol: 1e-8),
        new("ric.dare.k", () => Dare(Ad, Bd, Eye(2), Mat("1")).K, Tol: 1e-8),
        new("ric.lqr.k", () => Lqr(A2, B2, Eye(2), Mat("1")).K, Tol: 1e-8),
        new("ric.lqr.s", () => Lqr(A2, B2, Eye(2), Mat("1")).S, Tol: 1e-8),
        new("ric.lqr.p", () => Lqr(A2, B2, Eye(2), Mat("1")).P, Art.Menge, Tol: 1e-8),
        new("ric.lqr.n", () => Lqr(Ar, Br, Eye(2), Mat("1"), Column(0.1, 0.2)).K, Tol: 1e-8),
        new("ric.lqr.sys", () => Lqr(Ss(Ar, Br, Cr, Mat("0")), Diag(2, 1), Mat("0.5")).K, Tol: 1e-8),
        new("ric.dlqr.k", () => Dlqr(Ad, Bd, Eye(2), Mat("1")).K, Tol: 1e-8),
        new("ric.dlqr.s", () => Dlqr(Ad, Bd, Eye(2), Mat("1")).S, Tol: 1e-8),
        new("ric.ctrb", () => Ctrb(Ar, Br)),
        new("ric.obsv", () => Obsv(Ar, Cr)),
        new("ric.acker", () => Acker(Ar, Br, [-2.0, -3])),
        new("ric.place.siso", () => Place(Ar, Br, [-2.0, -3])),
        new("ric.place.komplex", () => Place(Mat("0 1 0; 0 0 1; -1 -2 -3"), Column(0, 0, 1), new Complex[] { new(-1, 1), new(-1, -1), -4 })),
        new("ric.place.mimo.pole", () => Eig(Ap - Bp * Place(Ap, Bp, [-2.0, -3, -4])), Art.Menge, Tol: 1e-8),
        // mit mehreren Eingängen ist K nicht eindeutig (MATLAB: Kautsky/Nichols/Van Dooren), nur berichten
        new("ric.place.mimo.k", () => Place(Ap, Bp, [-2.0, -3, -4]), Tol: 1e-6, Info: true),
        new("ric.lqe.l", () => Lqe(Mat("-1 1; 0 -2"), Eye(2), Mat("1 0"), Diag(1, 2), Mat("0.5")).L, Tol: 1e-8),
        new("ric.lqe.p", () => Lqe(Mat("-1 1; 0 -2"), Eye(2), Mat("1 0"), Diag(1, 2), Mat("0.5")).P, Tol: 1e-8),
        new("ric.lqe.e", () => Lqe(Mat("-1 1; 0 -2"), Eye(2), Mat("1 0"), Diag(1, 2), Mat("0.5")).E, Art.Menge, Tol: 1e-8),
        new("ric.dlqe.m", () => Dlqe(Ad, Eye(2), Mat("1 0"), Eye(2), Mat("1")).M, Tol: 1e-8),
        new("ric.dlqe.p", () => Dlqe(Ad, Eye(2), Mat("1 0"), Eye(2), Mat("1")).P, Tol: 1e-8),
        new("ric.dlqe.z", () => Dlqe(Ad, Eye(2), Mat("1 0"), Eye(2), Mat("1")).Z, Tol: 1e-8),
        new("ric.dlqe.e", () => Dlqe(Ad, Eye(2), Mat("1 0"), Eye(2), Mat("1")).E, Art.Menge, Tol: 1e-8),
        new("ric.gram.c", () => Gram(Ss(Ac, Column(0, 1), Mat("1 0"), Mat("0"))), Tol: 1e-10),
        new("ric.gram.o", () => Gram(Ss(Ac, Column(0, 1), Mat("1 0"), Mat("0")), "o"), Tol: 1e-10),
        new("ric.gram.diskret", () => Gram(Ss(Ad, Bd, Mat("1 0"), Mat("0"), 0.1)), Tol: 1e-10),
        new("ric.acker.komplex", () => Acker(Mat("0 1 0; 0 0 1; -1 -2 -3"), Column(0, 0, 1), new Complex[] { new(-1, 1), new(-1, -1), -4 })),

        // ---------- Polynome, Interpolation, Statistik ----------
        new("poly.roots.3", () => Roots(1, -6, 11, -6), Art.Menge),
        new("poly.roots.komplex", () => Roots(1, 0, 0, 0, -1), Art.Menge),
        new("poly.roots.mehrfach", () => Roots(1, -3, 3, -1), Art.Menge, Tol: 1e-4),
        new("poly.roots.nullen", () => Roots(0, 0, 2, -4, 0, 0), Art.Menge),
        new("poly.poly.a3", () => CharPoly(A3), Tol: 1e-9),
        new("poly.poly.wurzeln", () => PolyFromRoots(1, 2, 3)),
        new("poly.conv", () => Conv([1.0, 2, 3], [1.0, -1, 4, 2])),
        new("poly.polyfit", () => Polyfit(xs, ys, 3), Tol: 1e-9),
        new("poly.polyval", () => Polyval([3.0, -2, 0, 5], [-1.0, 0, 0.5, 2])),
        new("interp.linear", () => Interp1(xi, yi, xq)),
        new("interp.extrap", () => Interp1(xi, yi, xq, "linear", "extrap")),
        new("interp.nearest", () => Interp1(xi, yi, [1.2, 2.5, 3.7, 4.5], "nearest")),
        new("interp.previous", () => Interp1(xi, yi, [0.5, 1.2, 2.5, 5, 5.5], "previous")),
        new("interp.next", () => Interp1(xi, yi, [0.5, 1.2, 2.5, 5, 5.5], "next")),
        new("interp.pchip", () => Interp1(xi, yi, xq, "pchip")),
        new("interp.pchip.aussen", () => Interp1(Arange(-3, 3), Arange(-3, 3).Select(v => 3 * v * v).ToArray(), [-4, -2.5, -0.5, 0.5, 2.5, 4], "pchip", 27)),
        new("stat.trapz", () => Trapz(xs, ys)),
        new("stat.trapz.dim2", () => Trapz([1.0, 2.5, 7, 10], Mat("5.2 7.7 9.6 13.2; 4.8 7.0 10.5 14.5; 4.9 6.5 10.2 13.8"), 2)),
        new("stat.mean", () => Mean(Ast)),
        new("stat.mean.2", () => Mean(Ast, 2)),
        new("stat.median", () => Median(Mat("0 1 1; 2 3 2; 1 3 2; 4 2 2"))),
        new("stat.median.2", () => Median(Mat("0 1 1; 2 3 2"), 2)),
        new("stat.std", () => Std(Ast)),
        new("stat.std.1", () => Std(Ast, 1.0)),
        new("stat.std.dim2", () => Std(Mat("6 4 23 -3; 9 -10 4 11; 2 8 -5 1"), 0, 2)),
        new("stat.std.gewichte", () => Std(Mat("1 5; 3 7; -9 2"), [1.0, 1, 0.5])),
        new("stat.var", () => Var(Mat("4 -7 3; 1 4 -2; 10 7 9"))),
        new("stat.var.gewichte", () => Var(Mat("5 -4 6; 2 3 9; -1 1 2"), [0.5, 0.25, 0.25])),
        new("stat.std.omitnan", () => Std(Anan, "omitnan")),
        new("stat.median.omitnan", () => Median(Anan, "omitnan")),
        new("stat.sum.omitnan", () => Sum(Anan, 1, "omitnan")),

        // ---------- FFT, ode45 ----------
        new("fft.ungerade", () => Fft(xf)),
        new("fft.gerade", () => Fft(xf[..6])),
        new("fft.auffuellen", () => Fft(xf, 8)),
        new("fft.ifft", () => Ifft(Fft(xf).Select((c, k) => c * (k + 1)).ToArray())),
        new("fft.betrag", () => Abs(Fft(xf))),
        new("fft.winkel", () => Angle(Fft(xf[..6]))),
        new("ode.skalar.ende", () => Ode45((t, y) => -2 * y + 2 * Math.Cos(t) * Math.Sin(2 * t), [0, 3], -5, 1e-10, 1e-12).Y[^1], Tol: 1e-7),
        new("ode.vdp.ende", () => LetzteZeile(Ode45(Vdp, [0, 20], [2, 0], 1e-10, 1e-12).Y), Tol: 1e-6),
        new("ode.vdp.standard.ende", () => LetzteZeile(Ode45(Vdp, [0, 20], [2, 0]).Y), Tol: 1e-6),
        // Wie MATLAB mit Refine = 4 je Schritt vier Punkte (237 Werte bei 60 Schritten)
        new("ode.vdp.standard.t10", () => Ode45(Vdp, [0, 20], [2, 0]).T[..10], Tol: 1e-6),
        new("ode.vdp.standard.anzahl", () => Ode45(Vdp, [0, 20], [2, 0]).T.Length),

        // ---------- ode23, ode23s, ode15s (Schrittweitensteuerung wie MATLAB, Refine 1) ----------
        new("ode23.skalar.ende", () => Ode23((t, y) => -2 * y + 2 * Math.Cos(t) * Math.Sin(2 * t), [0, 3], -5, 1e-10, 1e-12).Y[^1], Tol: 1e-7),
        new("ode23.vdp.ende", () => LetzteZeile(Ode23(Vdp, [0, 20], [2, 0], 1e-10, 1e-12).Y), Tol: 1e-6),
        new("ode23.vdp.standard.t10", () => Ode23(Vdp, [0, 20], [2, 0]).T[..10], Tol: 1e-6),
        new("ode23.vdp.standard.anzahl", () => Ode23(Vdp, [0, 20], [2, 0]).T.Length),
        new("ode23s.robertson.ende", () => LetzteZeile(Ode23s(Robertson, [0, 40], [1, 0, 0], 1e-6, 1e-10).Y), Tol: 1e-4, Boden: 1e-5),
        new("ode23s.vdp10.ende", () => LetzteZeile(Ode23s(Vdp10, [0, 20], [2, 0], 1e-6, 1e-10).Y), Tol: 1e-4),
        new("ode23s.robertson.standard.anzahl", () => Ode23s(Robertson, [0, 40], [1, 0, 0]).T.Length, Info: true),
        new("ode15s.robertson.ende", () => LetzteZeile(Ode15s(Robertson, [0, 40], [1, 0, 0], 1e-6, 1e-10).Y), Tol: 1e-4, Boden: 1e-5),
        new("ode15s.vdp10.ende", () => LetzteZeile(Ode15s(Vdp10, [0, 20], [2, 0], 1e-6, 1e-10).Y), Tol: 1e-4),
        new("ode15s.robertson.standard.anzahl", () => Ode15s(Robertson, [0, 40], [1, 0, 0]).T.Length, Info: true),

        // ---------- Übertragungsfunktionen ----------
        .. TfPaar("tf.produkt", () => G1 * G2),
        .. TfPaar("tf.summe", () => G1 + G2),
        .. TfPaar("tf.differenz", () => G1 - H1),
        .. TfPaar("tf.quotient", () => G1 / H1),
        .. TfPaar("tf.s", () => { var s = Tf("s"); return (s + 2) / (s * s + 3 * s + 1); }),
        .. TfPaar("tf.feedback", () => Feedback(G1, 1)),
        .. TfPaar("tf.feedback.h", () => Feedback(G2, H1)),
        .. TfPaar("tf.feedback.mit", () => Feedback(G1, 0.1, +1)),
        .. TfPaar("tf.zpk", () => G3),
        .. TfPaar("tf.ss", () => P),
        new("tf.ss2.pole", () => Eig(Ss(G2).A), Art.Menge),
        // MATLAB kürzt nur (s+2) und lässt (s+1)/(s+1)² stehen, weil die doppelte Polstelle numerisch zerfällt; MatPerfekt kürzt bis 1/(s+1): gewollt besser
        .. TfPaar("tf.minreal", () => Minreal(Tf([1, 3, 2], [1, 4, 5, 2])), 1e-6, info: true),
        new("tf.pole.g2", () => Pole(G2), Art.Menge),
        new("tf.pole.ss", () => Pole(P), Art.Menge),
        new("tf.zero.g2", () => Zero(G2), Art.Menge),
        new("tf.zero.g3", () => Zero(G3), Art.Menge),
        new("tf.zero.ss", () => Zero(Ss(Mat("-1 0; 0 -2"), Column(1, 1), Mat("1 1"), Mat("1"))), Art.Menge),
        new("tf.dcgain.g1", () => DcGain(G1)),
        new("tf.dcgain.g3", () => DcGain(G3)),
        new("tf.dcgain.ss", () => DcGain(P)),
        new("tf.dcgain.diskret", () => DcGain(C2d(G1, 0.1))),
        new("tf.damp.wn", () => Damp(G2).Select(d => d.Wn).ToArray(), Art.Menge),
        new("tf.damp.zeta", () => Damp(G2).Select(d => d.Zeta).ToArray(), Art.Menge),
        new("tf.isstable.g1", () => IsStable(G1)),
        new("tf.isstable.instabil", () => IsStable(Tf([1], [1, -1, 2]))),
        .. TfPaar("tf.pidstd", () => Pidstd(2, 3, 0.5, 10)),
        .. TfPaar("tf.pade", () => Pade(Gt, 3)),

        // ---------- Zeitdiskret ----------
        .. TfPaar("c2d.zoh", () => C2d(G1, 0.1)),
        .. TfPaar("c2d.tustin", () => C2d(G1, 0.1, "tustin")),
        .. TfPaar("c2d.zoh.g2", () => C2d(G2, 0.5)),
        .. TfPaar("c2d.ss", () => C2d(P, 0.2)),
        new("c2d.pole", () => Pole(C2d(G2, 0.5)), Art.Menge),

        // ---------- Zeitantworten ----------
        new("step.g1", () => StepResponse(G1, tz).Y, Tol: 1e-8),
        new("step.g2", () => StepResponse(G2, tz).Y, Tol: 1e-8),
        new("step.g3", () => StepResponse(G3, tz).Y, Tol: 1e-8),
        new("step.ss", () => StepResponse(P, tz).Y, Tol: 1e-8),
        new("step.totzeit", () => StepResponse(Gt, tz).Y, Tol: 1e-8),
        new("step.diskret", () => StepResponse(C2d(G1, 0.1), tz[..31]).Y, Tol: 1e-8),
        new("impulse.g1", () => AufRaster(ImpulseResponse(G1, 6), tz), Tol: 1e-3),
        new("impulse.g2", () => AufRaster(ImpulseResponse(G2, 6), tz), Tol: 1e-3),
        new("lsim.sinus", () => LsimResponse(G1, tz.Select(t => Math.Sin(2 * t)).ToArray(), tz).Y, Tol: 1e-7),
        new("lsim.rechteck", () => LsimResponse(G2, Enumerable.Range(0, 61).Select(k => k % 20 < 10 ? 1.0 : 0).ToArray(), tz).Y, Tol: 1e-7),
        new("lsim.rampe", () => LsimResponse(Tf([1], [1, 0]), tz, tz).Y, Tol: 1e-9),
        new("lsim.rampe.zoh", () => LsimResponse(Tf([1], [1, 0]), tz, tz, "zoh").Y, Tol: 1e-9),
        // MATLABs stepinfo wertet die simulierte Kurve auf einem Raster aus (PeakTime 1.0592), MatPerfekt rechnet genau
        // (PeakTime π/3 = 1.0472, Peak 0.4·(1 + e^(−π/3)) = 0.54037, RiseTime 0.42456). Toleranz deckt MATLABs Rasterfehler ab.
        new("stepinfo.g1.risetime", () => StepInfo(G1).RiseTime, Tol: 5e-3),
        new("stepinfo.g1.settlingtime", () => StepInfo(G1).SettlingTime, Tol: 1e-3),
        new("stepinfo.g1.overshoot", () => StepInfo(G1).Overshoot, Tol: 1e-3),
        new("stepinfo.g1.peak", () => StepInfo(G1).Peak, Tol: 5e-4),
        new("stepinfo.g1.peaktime", () => StepInfo(G1).PeakTime, Tol: 2e-2),
        new("stepinfo.g3.risetime", () => StepInfo(G3).RiseTime, Tol: 1e-3),
        new("stepinfo.g3.settlingtime", () => StepInfo(G3).SettlingTime, Tol: 1e-3),
        new("stepinfo.g3.overshoot", () => StepInfo(G3).Overshoot, Tol: 1e-3),

        // ---------- Frequenzgang und Reserven ----------
        new("bode.g1.betrag", () => BodeResponse(G1, w).Mag),
        new("bode.g1.phase", () => BodeResponse(G1, w).PhaseDeg, Art.Phase, Tol: 1e-8),
        new("bode.g4.betrag", () => BodeResponse(G4, w).Mag),
        new("bode.g4.phase", () => BodeResponse(G4, w).PhaseDeg, Art.Phase, Tol: 1e-8),
        new("bode.g3.phase", () => BodeResponse(G3, w).PhaseDeg, Art.Phase, Tol: 1e-8),
        new("bode.totzeit.betrag", () => BodeResponse(Gt, w).Mag),
        new("bode.totzeit.phase", () => BodeResponse(Gt, w).PhaseDeg, Art.Phase, Tol: 1e-8),
        new("freqresp.g2", () => Freqresp(G2, w)),
        new("freqresp.diskret", () => Freqresp(C2d(G1, 0.1), [0.1, 1, 5, 20])),
        // MATLABs margin ist auf etwa 1e-4 genau (g4: Wcp 0.68231 statt der Wurzel von w³ + w − 1 = 0.682328; g5: Gm 4.6019 statt
        // genau 4.6 bei Wcg = √30), MatPerfekt rechnet die Durchtritte genau. Toleranz deckt MATLABs Fehler ab.
        new("margin.g4", () => Margen(G4), Tol: 1e-3),
        new("margin.g5", () => Margen(G5), Tol: 1e-3),
        new("margin.totzeit", () => Margen(Gt), Tol: 1e-3),
        // Wie MATLAB: Wcg = Inf, wenn die Phase −180° erst bei ω → ∞ erreicht
        new("margin.g1", () => Margen(G1), Tol: 1e-6),

        // ---------- allmargin, bandwidth ----------
        .. AllmarginAufgaben("g4", () => G4),
        .. AllmarginAufgaben("g5", () => G5),
        .. AllmarginAufgaben("totzeit", () => Gt),
        .. AllmarginAufgaben("mehrfach", () => Tf([10, 4], Conv([1, 0.2, 1], [1, 1, 0]))),
        new("bandwidth.pt1", () => Bandwidth(Tf([1], [1, 1])), Tol: 1e-6),
        new("bandwidth.g1", () => Bandwidth(G1), Tol: 1e-6),
        new("bandwidth.g3", () => Bandwidth(G3), Tol: 1e-6),
        new("bandwidth.6db", () => Bandwidth(Tf([1], [1, 0.8, 1]), -6), Tol: 1e-6),
        new("bandwidth.integrator", () => Bandwidth(G4), Tol: 1e-6),
        new("bandwidth.diskret", () => Bandwidth(C2d(G1, 0.1)), Tol: 1e-6),

        // ---------- Reglerentwurf (MATLAB legt das Verfahren nicht offen: nur berichten) ----------
        new("pidtune.g2.pi", () => PidWerte(Pidtune(G2, "PI")), Tol: 0.05, Info: true),
        new("pidtune.g2.pi.wc", () => PidWerte(Pidtune(G2, "PI", 1)), Tol: 0.05, Info: true),
        new("pidtune.g5.pid", () => PidWerte(Pidtune(G5, "PID")), Tol: 0.05, Info: true),
        new("pidtune.g5.pidf", () => PidWerte(Pidtune(G5, "PIDF", 3)), Tol: 0.05, Info: true),

        // ---------- Systemidentifikation (MatlabVergleichTests.Ident.cs) ----------
        .. IdentAufgaben,
        .. SchaetzAufgaben,
        .. QpAufgaben,
        .. ZustandsraumAufgaben,
        .. MimoAufgaben,
        .. NumerikAufgaben,
        .. StatistikAufgaben,
        .. RobustAufgaben,
        .. GrafikAufgaben,
    ];

    // margin rechnet MATLAB auf etwa 1e-4 genau (siehe margin.*), allmargin ebenso. Totzeit: unendlich viele
    // Phasendurchgänge; MatPerfekt sucht bis zur Grenze des Bode-Rasters (100 rad/s, 8 Durchtritte), MATLAB liefert 9 bis
    // 103,7 rad/s nach einer nicht offengelegten Regel (docs/entscheidungen.md), darum nur Info
    private static Aufgabe[] AllmarginAufgaben(string name, Func<Lti> sys) =>
    [
        new($"allmargin.{name}.gainmargin", () => Allmargin(sys()).GainMargin, Tol: 1e-3, Info: name == "totzeit"),
        new($"allmargin.{name}.gmfrequency", () => Allmargin(sys()).GMFrequency, Tol: 1e-3, Info: name == "totzeit"),
        new($"allmargin.{name}.phasemargin", () => Allmargin(sys()).PhaseMargin, Tol: 1e-3),
        new($"allmargin.{name}.pmfrequency", () => Allmargin(sys()).PMFrequency, Tol: 1e-3),
        new($"allmargin.{name}.delaymargin", () => Allmargin(sys()).DelayMargin, Tol: 1e-3),
        new($"allmargin.{name}.stable", () => Allmargin(sys()).Stable),
    ];

    private static Aufgabe[] TfPaar(string id, Func<Lti> sys, double tol = 1e-9, bool info = false) =>
    [
        new($"{id}.num", () => Normiert(sys()).Num, Tol: tol, Info: info),
        new($"{id}.den", () => Normiert(sys()).Den, Tol: tol, Info: info),
    ];

    /// <summary>Wie tfnum/tfden im m-File: führende Nullen weg, Nenner mit führendem Koeffizienten 1</summary>
    private static (double[] Num, double[] Den) Normiert(Lti sys)
    {
        var g = sys.ToTf();
        static double[] Kuerzen(double[] p)
        {
            double m = p.Length == 0 ? 0 : p.Max(Math.Abs);
            int k = Array.FindIndex(p, v => Math.Abs(v) > 1e-12 * m);
            return k < 0 ? [0] : p[k..];
        }
        var den = Kuerzen(g.Den);
        return (Kuerzen(g.Num).Select(v => v / den[0]).ToArray(), den.Select(v => v / den[0]).ToArray());
    }

    private static double[] Diagonale(Matrix m) => Enumerable.Range(0, Math.Min(m.Rows, m.Cols)).Select(i => m[i, i]).ToArray();
    private static double[] LetzteZeile(Matrix m) => m.GetRow(m.Rows - 1);
    private static double[] AufRaster(Response r, double[] t) => Interp1(r.T, r.Y, t, "linear", "extrap");
    private static double[] Margen(Lti g) { var m = Margin(g); return [m.Gm, m.Pm, m.Wcg, m.Wcp]; }
    private static double[] PidWerte(PidTuneResult r) => [r.Kp, r.Ki, r.Kd, r.Tf];

    public static IEnumerable<object[]> Kennungen => Alle.Select(a => new object[] { a.Id });

    // ================= Tests =================

    [Fact]
    public void KennungenEindeutig()
    {
        var doppelt = Alle.GroupBy(a => a.Id).Where(g => g.Count() > 1).Select(g => g.Key).ToList();
        Assert.True(doppelt.Count == 0, "doppelt: " + string.Join(", ", doppelt));
    }

    [Fact] // jede Kennung steht auch im m-File, sonst fehlt der Vergleich still
    public void KennungenImMFile()
    {
        var m = File.ReadAllText(Path.Combine(Ordner(), "matlab_vergleich.m"));
        var fehlt = Alle.Select(a => a.Id).Where(id => !m.Contains($"'{id}'") && !m.Contains($"'{Basis(id)}'")
            && !(id.StartsWith("allmargin.") && m.Contains($"'{id.Split('.')[1]}'"))).ToList();   // allmargin: Schleife im m-File
        Assert.True(fehlt.Count == 0, "nicht im m-File: " + string.Join(", ", fehlt));
        static string Basis(string id) => id.EndsWith(".num") || id.EndsWith(".den") ? id[..^4] : id;
    }

    [Theory]
    [MemberData(nameof(Kennungen))]
    public void GleichWieMatlab(string id)
    {
        var quelle = Laden("matlab_ergebnisse.json");
        if (quelle == null) { output.WriteLine("tests/matlab-vergleich/matlab_ergebnisse.json fehlt: matlab_vergleich.m in MATLAB ausführen"); return; }
        var a = Alle.Single(x => x.Id == id);
        var e = Vergleiche(a, quelle);
        output.WriteLine(e.Text);
        Assert.True(e.Status != Status.Abweichung, $"{id}: {e.Text}");
    }

    [Fact]
    public void Bericht()
    {
        foreach (var datei in Directory.GetFiles(Ordner(), "*_ergebnisse.json"))
        {
            var quelle = Laden(Path.GetFileName(datei))!;
            var zeilen = Alle.Select(a => (a, e: Vergleiche(a, quelle))).ToList();
            var sb = new StringBuilder();
            string name = Path.GetFileNameWithoutExtension(datei).Replace("_ergebnisse", "");
            sb.AppendLine($"# Vergleich MatPerfekt gegen {quelle.Name}\n");
            sb.AppendLine($"Quelle: `{Path.GetFileName(datei)}`, {quelle.Name} {quelle.Version}, {quelle.Toolbox}, gerechnet {quelle.Zeit}. Erzeugt von `MatlabVergleichTests.Bericht`.\n");
            foreach (var g in zeilen.GroupBy(z => z.e.Status).OrderBy(g => g.Key))
                sb.AppendLine($"- {StatusText(g.Key)}: {g.Count()}");
            var nurDort = quelle.Werte.Keys.Except(Alle.Select(a => a.Id)).ToList();
            if (nurDort.Count > 0) sb.AppendLine($"- nur in der Datei, ohne Gegenstück hier: {string.Join(", ", nurDort)}");
            sb.AppendLine("\n| Kennung | Ergebnis | Abweichung | Toleranz | Hinweis |\n|---|---|---|---|---|");
            foreach (var (a, e) in zeilen.OrderBy(z => z.e.Status).ThenBy(z => z.a.Id, StringComparer.Ordinal))
                sb.AppendLine($"| `{a.Id}` | {StatusText(e.Status)} | {(double.IsNaN(e.Abweichung) ? "" : e.Abweichung.ToString("0.##e+0", CultureInfo.InvariantCulture))} | {a.Tol.ToString(CultureInfo.InvariantCulture)} | {e.Text.Replace("|", "\\|").Replace("\n", " ")} |");
            TestFiles.WriteIfChanged(Path.Combine(Ordner(), $"bericht_{name}.md"), sb.ToString());
            output.WriteLine($"{name}: " + string.Join(", ", zeilen.GroupBy(z => z.e.Status).Select(g => $"{StatusText(g.Key)} {g.Count()}")));
            foreach (var (a, e) in zeilen.Where(z => z.e.Status == Status.Abweichung)) output.WriteLine($"  {a.Id}: {e.Text}");
        }
    }

    // ================= Vergleich =================

    public enum Status { Abweichung, Fehler, Info, Gleich, NichtGerechnet, Fehlt }
    private static string StatusText(Status s) => s switch
    {
        Status.Gleich => "gleich", Status.Abweichung => "**Abweichung**", Status.Info => "nur Info", Status.Fehler => "**Fehler in MatPerfekt**",
        Status.NichtGerechnet => "dort nicht gerechnet", _ => "fehlt in der Datei",
    };
    public sealed record Ergebnis(Status Status, double Abweichung, string Text);

    /// <summary>Werte spaltenweise wie MATLABs A(:)</summary>
    public sealed record Wert(int Rows, int Cols, Complex[] V)
    {
        public bool IstVektor => Rows <= 1 || Cols <= 1;
        public Complex this[int i, int j] => V[j * Rows + i];
        public override string ToString()
        {
            var t = string.Join(", ", V.Take(8).Select(z => z.Imaginary == 0 ? Num(z.Real) : Num(z)));
            return $"{Rows}×{Cols} [{t}{(V.Length > 8 ? ", …" : "")}]";
        }
    }

    public static Ergebnis Vergleiche(Aufgabe a, Quelle q)
    {
        if (!q.Werte.TryGetValue(a.Id, out var soll))
            return new(Status.Fehlt, double.NaN, "in der Datei nicht vorhanden (m-File neu laufen lassen)");
        if (soll.Fehler != null) return new(Status.NichtGerechnet, double.NaN, soll.Fehler.Split('\n')[0]);
        Wert ist;
        try { ist = Umwandeln(a.Rechnung()); }
        catch (Exception ex) { return new(Status.Fehler, double.NaN, $"{ex.GetType().Name}: {ex.Message.Split('\n')[0]}"); }
        var (abw, problem) = Abstand(a, soll.Wert!, ist);
        bool ok = problem == null && abw <= a.Tol;
        string text = ok ? "" : $"{problem ?? "zu weit weg"}; erwartet {soll.Wert}, erhalten {ist}";
        return new(ok ? Status.Gleich : a.Info ? Status.Info : Status.Abweichung, abw, text);
    }

    private static (double, string?) Abstand(Aufgabe a, Wert e, Wert x)
    {
        if (e.V.Length != x.V.Length) return (double.PositiveInfinity, $"Anzahl {x.V.Length} statt {e.V.Length}");
        if (!(e.IstVektor && x.IstVektor) && (e.Rows != x.Rows || e.Cols != x.Cols)) return (double.PositiveInfinity, $"Größe {x.Rows}×{x.Cols} statt {e.Rows}×{e.Cols}");
        switch (a.Art)
        {
            case Art.Menge:
                {
                    var frei = x.V.ToList(); double max = 0;
                    foreach (var z in e.V.OrderByDescending(Complex.Abs))
                    {
                        int k = Enumerable.Range(0, frei.Count).MinBy(i => Fehler(z, frei[i], a.Boden));
                        max = Math.Max(max, Fehler(z, frei[k], a.Boden)); frei.RemoveAt(k);
                    }
                    return (max, null);
                }
            case Art.Spalten: return (Werte(e.V, Vorzeichen(e, x, spalten: true).V, a.Boden), null);
            case Art.Zeilen: return (Werte(e.V, Vorzeichen(e, x, spalten: false).V, a.Boden), null);
            case Art.Unterraum:
                if (e.Cols != x.Cols) return (double.PositiveInfinity, $"{x.Cols} statt {e.Cols} Basisvektoren");
                return (Werte(Projektor(e).V, Projektor(x).V, a.Boden), null);
            case Art.Phase:
                return (e.V.Zip(x.V, (p, q) =>
                {
                    double d = q.Real - p.Real; d -= 360 * Math.Round(d / 360);
                    return Math.Abs(d) / Math.Max(a.Boden, Math.Abs(p.Real));
                }).DefaultIfEmpty(0).Max(), null);
            default: return (Werte(e.V, x.V, a.Boden), null);
        }
    }

    private static double Fehler(Complex e, Complex x, double boden)
    {
        if (double.IsNaN(e.Real) || double.IsNaN(e.Imaginary)) return double.IsNaN(x.Real) || double.IsNaN(x.Imaginary) ? 0 : double.PositiveInfinity;
        if (double.IsInfinity(e.Real) || double.IsInfinity(x.Real)) return e.Real == x.Real && e.Imaginary == x.Imaginary ? 0 : double.PositiveInfinity;
        double d = Complex.Abs(e - x);
        if (double.IsNaN(d)) return double.PositiveInfinity;
        double s = Math.Max(boden, Complex.Abs(e));
        return s == 0 ? d == 0 ? 0 : double.PositiveInfinity : d / s;
    }
    private static double Werte(Complex[] e, Complex[] x, double boden) => e.Zip(x, (p, q) => Fehler(p, q, boden)).DefaultIfEmpty(0).Max();

    private static Wert Vorzeichen(Wert e, Wert x, bool spalten)
    {
        var v = (Complex[])x.V.Clone();
        int n = spalten ? x.Cols : x.Rows, m = spalten ? x.Rows : x.Cols;
        for (int j = 0; j < n; j++)
        {
            double dot = 0;
            for (int i = 0; i < m; i++) dot += spalten ? e[i, j].Real * x[i, j].Real : e[j, i].Real * x[j, i].Real;
            if (dot < 0) for (int i = 0; i < m; i++) { int k = spalten ? j * x.Rows + i : i * x.Rows + j; v[k] = -v[k]; }
        }
        return x with { V = v };
    }

    private static Wert Projektor(Wert q)
    {
        var p = new Complex[q.Rows * q.Rows];
        for (int i = 0; i < q.Rows; i++)
            for (int j = 0; j < q.Rows; j++)
            {
                Complex s = 0;
                for (int k = 0; k < q.Cols; k++) s += q[i, k] * Complex.Conjugate(q[j, k]);
                p[j * q.Rows + i] = s;
            }
        return new(q.Rows, q.Rows, p);
    }

    public static Wert Umwandeln(object o) => o switch
    {
        double d => new(1, 1, [d]),
        int i => new(1, 1, [i]),
        bool b => new(1, 1, [b ? 1 : 0]),
        Complex c => new(1, 1, [c]),
        double[] v => new(1, v.Length, v.Select(d => new Complex(d, 0)).ToArray()),
        Complex[] v => new(v.Length, 1, v),
        Matrix m => new(m.Rows, m.Cols, Enumerable.Range(0, m.Cols).SelectMany(j => Enumerable.Range(0, m.Rows).Select(i => new Complex(m[i, j], 0))).ToArray()),
        MathNet.Numerics.LinearAlgebra.Matrix<Complex> m => new(m.RowCount, m.ColumnCount, m.ToColumnMajorArray()),
        _ => throw new ArgumentException($"Ergebnis vom Typ {o?.GetType().Name ?? "null"} kann nicht verglichen werden"),
    };

    // ================= Datei =================

    public sealed record Eintrag(Wert? Wert, string? Fehler);
    public sealed record Quelle(string Name, string Version, string Toolbox, string Zeit, Dictionary<string, Eintrag> Werte);

    private static readonly Dictionary<string, Quelle?> cache = new();

    private static Quelle? Laden(string datei)
    {
        lock (cache)
        {
            if (cache.TryGetValue(datei, out var q)) return q;
            var pfad = Path.Combine(Ordner(), datei);
            cache[datei] = q = File.Exists(pfad) ? Lesen(File.ReadAllText(pfad)) : null;
            return q;
        }
    }

    public static Quelle Lesen(string json)
    {
        using var doc = JsonDocument.Parse(json);
        var r = doc.RootElement;
        string Text(string n) => r.TryGetProperty(n, out var p) ? p.GetString() ?? "" : "";
        var werte = new Dictionary<string, Eintrag>();
        foreach (var e in r.GetProperty("ergebnisse").EnumerateArray())
        {
            var id = e.GetProperty("id").GetString()!;
            if (e.TryGetProperty("fehler", out var f)) { werte[id] = new(null, f.GetString()); continue; }
            var g = e.GetProperty("groesse");
            var re = Zahlen(e.GetProperty("re"));
            var im = e.TryGetProperty("im", out var i) ? Zahlen(i) : new double[re.Length];
            werte[id] = new(new Wert(g[0].GetInt32(), g[1].GetInt32(), re.Zip(im, (a, b) => new Complex(a, b)).ToArray()), null);
        }
        return new(Text("quelle"), Text("version"), Text("toolbox"), Text("zeit"), werte);
    }

    private static double[] Zahlen(JsonElement e) => e.EnumerateArray().Select(z => z.ValueKind == JsonValueKind.String
        ? z.GetString() switch { "NaN" => double.NaN, "Infinity" => double.PositiveInfinity, "-Infinity" => double.NegativeInfinity, var s => double.Parse(s!, CultureInfo.InvariantCulture) }
        : z.GetDouble()).ToArray();

    /// <summary>tests/matlab-vergleich im Repository, gesucht vom Ausgabeordner aufwärts</summary>
    private static string Ordner()
    {
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d != null; d = d.Parent)
        {
            var p = Path.Combine(d.FullName, "tests", "matlab-vergleich");
            if (Directory.Exists(p)) return p;
        }
        throw new DirectoryNotFoundException("tests/matlab-vergleich nicht gefunden");
    }
}
