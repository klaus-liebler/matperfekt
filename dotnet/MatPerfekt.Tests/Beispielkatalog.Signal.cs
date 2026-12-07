using System.Numerics;
using MatPerfekt.Scripting;
using static MatPerfekt.Scripting.Script;
using static MatPerfekt.Tests.MatlabVergleichTests;

namespace MatPerfekt.Tests;

// Signalverarbeitung und Statistik (Recherche: tests/beispielkatalog/recherche/signal_statistik.md).
// Fehlende MATLAB-Funktionen (conv 'same', cconv, movmean, fftshift, hilbert, rms, cov, corrcoef ...) werden hier nur
// nachgebildet, wenn das mit vorhandenen Funktionen in einer Zeile geht; das m-File nutzt die echte MATLAB-Funktion.
public partial class BeispielkatalogTests
{
    private const string UFilter = "https://www.mathworks.com/help/matlab/ref/filter.html",
        URosettaDf2t = "https://rosettacode.org/wiki/Apply_a_digital_filter_(direct_form_II_transposed)",
        UNyu = "https://eeweb.engineering.nyu.edu/iselesni/EE3054/lab/MatlabDemo_filter_1/html/MatlabDemo_filter_1.html",
        UAuburn = "https://www.eng.auburn.edu/~sjreeves/Classes/ELEC6410/html/lab2.html",
        UConv = "https://www.mathworks.com/help/matlab/ref/conv.html",
        UPolimi = "https://marconlab.deib.polimi.it/courses/MMSP/Laboratories/01_discreteSignals.pdf",
        UKu = "https://people.eecs.ku.edu/~perrins/class/F14_360/lab/labnotes4.pdf",
        UDeconv = "https://www.mathworks.com/help/matlab/ref/deconv.html",
        UCconv = "https://www.mathworks.com/help/signal/ref/cconv.html",
        UXcorr = "https://www.mathworks.com/help/signal/ref/xcorr.html",
        UXcov = "https://www.mathworks.com/help/signal/ref/xcov.html",
        UMovmean = "https://www.mathworks.com/help/matlab/ref/movmean.html",
        URosettaFft = "https://rosettacode.org/wiki/FFT",
        UIfft = "https://www.mathworks.com/help/matlab/ref/ifft.html",
        UFftshift = "https://www.mathworks.com/help/matlab/ref/fftshift.html",
        UHilbert = "https://www.mathworks.com/help/signal/ref/hilbert.html",
        UPeriodogram = "https://www.mathworks.com/help/signal/ref/periodogram.html",
        URms = "https://www.mathworks.com/help/matlab/ref/rms.html",
        UDownsample = "https://www.mathworks.com/help/signal/ref/downsample.html",
        UDetrend = "https://www.mathworks.com/help/matlab/ref/detrend.html",
        UResiduez = "https://www.mathworks.com/help/signal/ref/residuez.html",
        UTf2zp = "https://www.mathworks.com/help/signal/ref/tf2zp.html",
        UCov = "https://www.mathworks.com/help/matlab/ref/cov.html",
        UCorrcoef = "https://www.mathworks.com/help/matlab/ref/corrcoef.html",
        UNorris = "https://itl.nist.gov/div898/strd/lls/data/LINKS/v-Norris.shtml",
        UPontius = "https://itl.nist.gov/div898/strd/lls/data/LINKS/v-Pontius.shtml",
        UFilip = "https://itl.nist.gov/div898/strd/lls/data/LINKS/v-Filip.shtml",
        ULongley = "https://itl.nist.gov/div898/strd/lls/data/LINKS/v-Longley.shtml",
        UMichelson = "https://itl.nist.gov/div898/strd/univ/certvalues/michelso.html",
        UNumAcc1 = "https://itl.nist.gov/div898/strd/univ/certvalues/numacc1.html",
        URosettaPolyreg = "https://rosettacode.org/wiki/Polynomial_regression",
        UWikiRegression = "https://en.wikipedia.org/wiki/Simple_linear_regression";

    // filter-Doku: gleitender Mittelwert über 3 Werte
    private static readonly double[] MaB = [1.0 / 3, 1.0 / 3, 1.0 / 3], MaX = [2, 1, 6, 2, 4, 3];
    private static double[] MaZf { get { Filter(MaB, [1], [1, 3], null, out var zf); return zf; } }

    // Rosetta: Butterworth 3. Ordnung, Direktform II transponiert, 20 Eingangswerte
    private static readonly double[] RcA = [1.00000000, -2.77555756e-16, 3.33333333e-01, -1.85037171e-17],
        RcB = [0.16666667, 0.5, 0.5, 0.16666667],
        RcX = [-0.917843918645, 0.141984778794, 1.20536903482, 0.190286794412, -0.662370894973, -1.00700480494, -0.404707073677,
            0.800482325044, 0.743500089861, 1.01090520172, 0.741527555207, 0.277841675195, 0.400833448236, -0.2085993586,
            -0.172842103641, -0.134316096293, 0.0259303398477, 0.490105989562, 0.549391221511, 0.9047198589];

    // Auburn: Puls der Länge 9, auf 100 Werte aufgefüllt; h = Impulsantwort (100 Werte)
    private static readonly double[] AuB = [0.1, 0.8, 0.8], AuA = [1, -0.5];
    private static double[] AuPuls => Ones(9).Concat(Zeros(91)).ToArray();
    private static double[] AuH => Filter(AuB, AuA, Impuls(100));

    private static double[] Impuls(int n) { var d = new double[n]; d[0] = 1; return d; }
    private static double[] Teil(double[] x, int von, int anzahl) => x.Skip(von).Take(anzahl).ToArray();
    private static double[] Re(Complex[] z) => z.Select(v => v.Real).ToArray();
    private static double MaxAbs(double[] x, double[] y) => x.Zip(y, (p, q) => Math.Abs(p - q)).Max();

    // conv(u, v, "same"): mittlerer Teil der vollen Faltung, Länge von u
    private static double[] ConvSame(double[] u, double[] v) => Teil(Conv(u, v), v.Length / 2, u.Length);
    // cconv(a, b, n) für n ≥ Länge: ifft(fft(a,n).*fft(b,n))
    private static double[] CconvFft(double[] a, double[] b, int n) => Re(Ifft(Fft(a, n).Zip(Fft(b, n), (p, q) => p * q).ToArray()));
    // cconv für n < Länge: volle Faltung modulo n aufsummiert
    private static double[] CconvFalten(double[] a, double[] b, int n)
    { var c = Conv(a, b); var r = new double[n]; for (int i = 0; i < c.Length; i++) r[i % n] += c[i]; return r; }
    private static double[] Circshift(double[] x, int k) => x.Select((_, i) => x[((i - k) % x.Length + x.Length) % x.Length]).ToArray();
    private static int LagMax(XcorrResult r) => r.Lags[Array.IndexOf(r.R, r.R.Max())];
    private static double[] NichtPositiv(XcorrResult r) => r.R.Where((_, i) => r.Lags[i] <= 0).ToArray();

    // movmean mit kürzerem Fenster am Rand: Summe im Fenster / Anzahl im Fenster (beides per conv)
    private static readonly double[] MmA = [4, 8, 6, -1, -2, -3, -1, 3, 4, 5];
    private static double[] Movmean3(double[] x, int von) =>
        Map(Teil(Conv(x, Ones(3)), von, x.Length), Teil(Conv(Ones(x.Length), Ones(3)), von, x.Length), (s, n) => s / n);

    // hilbert über fft: Gewichte 1, 2, …, 2, 1, 0, … (gerade Länge)
    private static Complex[] Hilbert4(double[] x) => Ifft(Fft(x).Zip(new double[] { 1, 2, 1, 0 }, (p, q) => p * q).ToArray());

    // periodogram (power, Hamming, nfft = N): 2·|fft(x.*w)|² / sum(w)², einseitig
    private static double[] PerioPower(double[] x)
    { var w = Hamming(x.Length); double s = w.Sum(); return Abs(Fft(Map(x, w, (p, q) => p * q))).Take(x.Length / 2 + 1).Select((v, k) => (k == 0 || k == x.Length / 2 ? 1 : 2) * v * v / (s * s)).ToArray(); }
    private static double[] PerioX => Arange(0, 999).Select(k => 1.8 * Math.Cos(2 * Math.PI * 100 * k / 1000)).ToArray();

    // rms = sqrt(mean(x.^2))
    private static double[] Rms(Matrix a, int dim, string nan = "includenan") => Mean(a.Map(v => v * v), dim, nan).Select(Math.Sqrt).ToArray();

    // cov über zentrierte Spalten; w = 1: durch n statt n − 1
    private static Matrix Kov(Matrix x, int w = 0)
    { var xc = x - Ones(x.Rows, 1) * Matrix.Row(Mean(x, 1)); return xc.T * xc / (x.Rows - 1 + w); }
    private static double[] SpaltenWeise(Matrix a) => Enumerable.Range(0, a.Cols).SelectMany(a.GetColumn).ToArray();
    private static Matrix Spalten(params double[][] s) => Matrix.FromRows(s).T;
    // corrcoef aus cov: C(i,j)/sqrt(C(i,i) C(j,j))
    private static Matrix Korr(Matrix x)
    { var c = Kov(x); var r = new Matrix(c.Rows, c.Cols); for (int i = 0; i < c.Rows; i++) for (int j = 0; j < c.Cols; j++) r[i, j] = c[i, j] / Math.Sqrt(c[i, i] * c[j, j]); return r; }
    private static readonly Matrix CcA = M("0.5377 -1.3077 NaN; 1.8339 -0.4336 3.0349; -2.2588 NaN 0.7254; 0.8622 3.5784 -0.0631; 0.3188 2.7694 0.7147");
    private static Matrix OhneNanZeilen(Matrix x) => Matrix.FromRows(Enumerable.Range(0, x.Rows).Select(x.GetRow).Where(r => !r.Any(double.IsNaN)).ToArray());
    private static Matrix KorrPaarweise(Matrix x)
    {
        var r = new Matrix(x.Cols, x.Cols);
        for (int i = 0; i < x.Cols; i++) for (int j = 0; j < x.Cols; j++)
            r[i, j] = i == j ? 1 : Korr(OhneNanZeilen(Spalten(x.GetColumn(i), x.GetColumn(j))))[0, 1];
        return r;
    }

    // Kennwerte der Regression: Rest-Standardabweichung und R² (NIST-Definition mit Konstante)
    private static double RestSd(double[] y, double[] yh, int p) => Math.Sqrt(Map(y, yh, (a, b) => (a - b) * (a - b)).Sum() / (y.Length - p));
    private static double R2(double[] y, double[] yh)
    { double m = Mean(y); return 1 - Map(y, yh, (a, b) => (a - b) * (a - b)).Sum() / y.Sum(v => (v - m) * (v - m)); }
    // Autokorrelation Lag 1 nach NIST: Σ (y_i − ȳ)(y_{i+1} − ȳ) / Σ (y_i − ȳ)²
    private static double R1(double[] y) { var r = Xcorr(y.Map(v => v - Mean(y)), null, 1); return r.R[2] / r.R[1]; }
    private static Matrix LongleyX => Spalten(Ones(16), LongleyX1, LongleyX2, LongleyX3, LongleyX4, LongleyX5, LongleyX6);

    private static readonly double[] WikiX = [1.47, 1.50, 1.52, 1.55, 1.57, 1.60, 1.63, 1.65, 1.68, 1.70, 1.73, 1.75, 1.78, 1.80, 1.83],
        WikiY = [52.21, 53.12, 54.48, 55.84, 57.20, 58.57, 59.93, 61.29, 63.11, 64.47, 66.28, 68.10, 69.92, 72.19, 74.46];

    private static double[] ResB => Conv([0.05634], Conv([1, 1], [1, -1.0166, 1]));
    private static double[] ResA => Conv([1, -0.683], [1, -1.4461, 0.7957]);

    private static Fall[] FaelleSignal =>
    [
        // ---- Filter ----
        new("sig.filter.ma3.y", UFilter, () => Filter(MaB, [1], MaX), Soll: new[] { 0.6667, 1, 3, 3, 4, 3 }, Tol: 5e-4),
        new("sig.filter.ma3.vorlauf", UFilter, () => Filter(MaB, [1], [1, 3]), Soll: new[] { 0.3333, 1.3333 }, Tol: 5e-4),
        new("sig.filter.ma3.zf", UFilter, () => MaZf, Soll: new[] { 1.3333, 1 }, Tol: 5e-4),
        new("sig.filter.ma3.zi", UFilter, () => Filter(MaB, [1], MaX, MaZf), Soll: new[] { 2.0, 2, 3, 3, 4, 3 }, Tol: 5e-4),
        // abschnittsweise = am Stück; feste Folge statt randn
        new("sig.filter.abschnitte", UFilter, () =>
        {
            var x = Arange(1, 1000).Map(k => Math.Sin(0.7 * k) + Math.Cos(0.13 * k * k));
            var y1 = Filter([2, 3], [1, 0.2], x[..500], null, out var zf);
            return MaxAbs(Filter([2, 3], [1, 0.2], x), y1.Concat(Filter([2, 3], [1, 0.2], x[500..], zf)).ToArray());
        }, Soll: 0.0, Tol: 1e-12),
        // Seite rundet auf 3 Stellen (teils um 1 daneben); Sollwerte mit voller Eingabe nachgerechnet
        new("sig.rosetta.df2t.butter3", URosettaDf2t, () => Filter(RcB, RcA, RcX),
            Soll: new[] { -0.153, -0.435, -0.136, 0.698, 0.656, -0.435, -1.089, -0.538, 0.517, 1.052, 0.962, 0.696, 0.424, 0.196, -0.028, -0.212, -0.175, 0.069, 0.385, 0.652 },
            Von: Herkunft.Nachgerechnet, Tol: 6e-4),
        new("sig.nyu.iir2.pole", UNyu, () => Roots(1, 0.5, 0.25), Soll: new[] { new Complex(-0.25, 0.4330), new Complex(-0.25, -0.4330) }, Art: Art.Menge, Tol: 2e-4, Boden: 0),
        new("sig.nyu.iir2.h", UNyu, () => Filter([1], [1, 0.5, 0.25], Impuls(8)),
            Soll: new[] { 1, -0.5, 0, 0.125, -0.0625, 0, 0.015625, -0.0078125 }, Von: Herkunft.Nachgerechnet, Tol: 1e-12),
        // geschlossene Formel h(n) = 0.5^n sin((n+1)·2π/3)/sin(2π/3); Differenz zu filter ≈ 0
        new("sig.nyu.iir2.formel", UNyu, () => MaxAbs(Filter([1], [1, 0.5, 0.25], Impuls(30)),
            Arange(0, 29).Map(n => Math.Pow(0.5, n) * Math.Sin((n + 1) * 2 * Math.PI / 3) / Math.Sin(2 * Math.PI / 3))), Soll: 0.0, Tol: 1e-12),
        new("sig.nyu.iir2.y5", UNyu, () => Filter([1], [1, 0.5, 0.25], [5, 2, 3, 1, 9]),
            Soll: new[] { 5, -0.5, 2, 0.125, 8.4375 }, Von: Herkunft.Nachgerechnet, Tol: 1e-12),
        new("sig.auburn.h", UAuburn, () => AuH[..6], Soll: new[] { 0.1, 0.85, 1.225, 0.6125, 0.30625, 0.153125 }, Von: Herkunft.Nachgerechnet, Tol: 1e-12),
        // filter(b,a,Puls) = conv(Puls,h)(1:100), solange h nicht abgeschnitten wirkt
        new("sig.auburn.filter_conv", UAuburn, () => MaxAbs(Filter(AuB, AuA, AuPuls), Conv(AuPuls, AuH)[..100]), Soll: 0.0, Tol: 1e-12),

        // ---- Faltung ----
        new("sig.conv.poly", UConv, () => Conv([1, 0, 1], [2, 7]), Soll: new[] { 2.0, 7, 2, 7 }, Tol: 1e-12),
        new("sig.conv.vektor", UConv, () => Conv([1, 1, 1], [1, 1, 0, 0, 0, 1, 1]), Soll: new[] { 1.0, 2, 2, 1, 0, 1, 2, 2, 1 }, Tol: 1e-12),
        new("sig.conv.same", UConv, () => ConvSame([-1, 2, 3, -2, 0, 1, 2], [2, 4, -1, 1]), Soll: new[] { 15.0, 5, -9, 7, 6, 7, -1 }, Tol: 1e-12),
        new("sig.conv.zeile_spalte", UConv, () => Conv([1, 0, 1], [2, 7, 4]), Soll: new[] { 2.0, 7, 6, 7, 4 }, Tol: 1e-12),
        new("sig.polimi.conv.y", UPolimi, () => Conv([3, 11, 7, 0, -1, 4, 2], [2, 3, 0, -5, 2, 1]),
            Soll: new[] { 6.0, 31, 47, 6, -51, -5, 41, 18, -22, -3, 8, 2 }, Von: Herkunft.Nachgerechnet, Tol: 1e-12),
        // Indexachse: Start nx0+nh0, Ende nx1+nh1
        new("sig.polimi.conv.n", UPolimi, () => new[] { -3.0 + -1, 3 + 4 }, Soll: new[] { -4.0, 7 }, Von: Herkunft.Nachgerechnet, Tol: 0),
        new("sig.ku.conv.y", UKu, () => Conv(Ones(5), Ones(5)), Soll: new[] { 1.0, 2, 3, 4, 5, 4, 3, 2, 1 }, Tol: 1e-12),
        new("sig.ku.conv.n", UKu, () => new[] { 0.0 + -2, 4 + 2 }, Soll: new[] { -2.0, 6 }, Tol: 0),
        // deconv wie in MATLAB über filter: q = filter(y, h, [1 0 …])
        new("sig.deconv.q", UDeconv, () => Filter([2, 7, 4, 9], [1, 0, 1], Impuls(2)), Soll: new[] { 2.0, 7 }, Tol: 1e-12),
        new("sig.deconv.r", UDeconv, () => Map([2, 7, 4, 9], Conv([1, 0, 1], Filter([2, 7, 4, 9], [1, 0, 1], Impuls(2))), (p, q) => p - q),
            Soll: new[] { 0.0, 0, 2, 2 }, Tol: 1e-12),
        new("sig.cconv.n4", UCconv, () => CconvFft([2, 1, 2, 1], [1, 2, 3, 4], 4), Soll: new[] { 14.0, 16, 14, 16 }, Tol: 1e-12),
        new("sig.cconv.x1", UCconv, () => Conv([1, 1, 1], [1, 1, 1]), Soll: new[] { 1.0, 2, 3, 2, 1 }, Tol: 1e-12),
        new("sig.cconv.n6", UCconv, () => CconvFft([1, 2, 3, 2, 1], [-1, 1], 6), Soll: new[] { -1.0, -1, -1, 1, 1, 1 }, Tol: 1e-12),
        new("sig.cconv.n2", UCconv, () => CconvFalten([1, 2, 3, 2, 1], [-1, 1], 2), Soll: new[] { -1.0, 1 }, Tol: 1e-12),
        new("sig.cconv.n3", UCconv, () => CconvFalten([1, 2, 3, 2, 1], [-1, 1], 3), Soll: new[] { 0.0, 0, 0 }, Tol: 1e-12),
        new("sig.cconv.n5", UCconv, () => CconvFft([1, 2, 3, 2, 1], [-1, 1], 5), Soll: new[] { 0.0, -1, -1, 1, 1 }, Tol: 1e-12),
        new("sig.cconv.n13", UCconv, () => CconvFft([1, 2, 3, 2, 1], [-1, 1], 13), Soll: new[] { -1.0, -1, -1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0 }, Tol: 1e-12),
        new("sig.cconv.gleich_conv", UCconv, () => MaxAbs(CconvFft([1, 2, -1, 1], [1, 1, 2, 1, 2, 2, 1, 1], 11), Conv([1, 2, -1, 1], [1, 1, 2, 1, 2, 2, 1, 1])),
            Soll: 0.0, Tol: 1e-12),

        // ---- Korrelation ----
        new("sig.xcorr.nichtpositiv", UXcorr, () => NichtPositiv(Xcorr([1, 0, 0, 0, 0], [0, 0, 0, 1, 0])), Soll: new[] { 0.0, 1, 0, 0, 0 }, Tol: 1e-12),
        new("sig.xcorr.delay", UXcorr, () => (double)LagMax(Xcorr([1, 0, 0, 0, 0], [0, 0, 0, 1, 0])), Soll: -3.0, Tol: 0),
        new("sig.xcorr.circshift.lag", UXcorr, () => (double)LagMax(Xcorr(Arange(0, 15).Map(k => Math.Pow(0.84, k)), Circshift(Arange(0, 15).Map(k => Math.Pow(0.84, k)), 5))),
            Soll: -5.0, Tol: 0),
        new("sig.xcorr.auto.lag", UXcorr, () => (double)LagMax(Xcorr(Arange(0, 15).Map(k => Math.Pow(0.84, k)))), Soll: 0.0, Tol: 0),
        new("sig.xcorr.maxlag10.norm", UXcorr, () => Xcorr(Arange(0, 15).Map(k => Math.Pow(0.84, k)), Circshift(Arange(0, 15).Map(k => Math.Pow(0.84, k)), 5), 10, "normalized").R),
        new("sig.xcorr.maxlag10.lag", UXcorr, () => (double)LagMax(Xcorr(Arange(0, 15).Map(k => Math.Pow(0.84, k)), Circshift(Arange(0, 15).Map(k => Math.Pow(0.84, k)), 5), 10, "normalized")),
            Soll: -5.0, Tol: 0),
        // xcov = xcorr der mittelwertbereinigten Folgen
        new("sig.xcov.c", UXcov, () => NichtPositiv(Xcorr(new double[] { 11, 10, 10, 10, 10 }.Map(v => v - 10.2), new double[] { 2, 2, 2, 3, 2 }.Map(v => v - 2.2))),
            Soll: new[] { -0.16, 0.68, -0.28, -0.24, -0.20 }, Tol: 1e-9, Boden: 0),
        new("sig.xcov.delay", UXcov, () => (double)LagMax(Xcorr(new double[] { 11, 10, 10, 10, 10 }.Map(v => v - 10.2), new double[] { 2, 2, 2, 3, 2 }.Map(v => v - 2.2))), Soll: -3.0, Tol: 0),
        new("sig.movmean.zentriert", UMovmean, () => Movmean3(MmA, 1), Soll: new[] { 6, 6, 4.3333, 1, -2, -2, -0.3333, 2, 4, 4.5 }, Tol: 5e-4),
        new("sig.movmean.nachlaufend", UMovmean, () => Movmean3(MmA, 0), Soll: new[] { 4, 6, 6, 4.3333, 1, -2, -2, -0.3333, 2, 4 }, Tol: 5e-4),
        new("sig.movmean.discard", UMovmean, () => Filter([1.0 / 3, 1.0 / 3, 1.0 / 3], [1], MmA)[2..], Soll: new[] { 6, 4.3333, 1, -2, -2, -0.3333, 2, 4 }, Tol: 5e-4),

        // ---- Spektrum ----
        new("sig.rosetta.fft8", URosettaFft, () => Fft([1.0, 1, 1, 1, 0, 0, 0, 0]),
            Soll: new[] { new Complex(4, 0), new(1, -2.41421), 0, new(1, -0.41421), 0, new(1, 0.41421), 0, new(1, 2.41421) }, Tol: 1e-5),
        new("sig.ifft.fft5", UIfft, () => Fft([1.0, 2, 3, 4, 5]),
            Soll: new[] { new Complex(15, 0), new(-2.5, 3.4410), new(-2.5, 0.8123), new(-2.5, -0.8123), new(-2.5, -3.4410) }, Tol: 5e-5),
        new("sig.ifft.rueck", UIfft, () => Re(Ifft(Fft([1.0, 2, 3, 4, 5]))), Soll: new[] { 1.0, 2, 3, 4, 5 }, Tol: 1e-12),
        new("sig.ifft.symmetrisch", UIfft, () => Re(Ifft(new double[] { 1, 2, 3, 4, 4, 3, 2 }.Select(v => new Complex(v, 0)).ToArray())),
            Soll: new[] { 2.7143, -0.7213, -0.0440, -0.0919, -0.0919, -0.0440, -0.7213 }, Tol: 5e-5),
        new("sig.fftshift.gerade", UFftshift, () => Circshift(Arange(1, 6), 3), Soll: new[] { 4.0, 5, 6, 1, 2, 3 }, Tol: 0),
        new("sig.fftshift.ungerade", UFftshift, () => Circshift(Arange(1, 7), 3), Soll: new[] { 5.0, 6, 7, 1, 2, 3, 4 }, Tol: 0),
        new("sig.hilbert.x", UHilbert, () => Hilbert4([1, 2, 3, 4]), Soll: new[] { new Complex(1, 1), new(2, -1), new(3, -1), new(4, 1) }, Tol: 1e-12),
        new("sig.hilbert.fft", UHilbert, () => Fft(Hilbert4([1, 2, 3, 4])), Soll: new[] { new Complex(10, 0), new(-4, 4), new(-2, 0), 0 }, Tol: 1e-12),
        new("sig.periodogram.leistung", UPeriodogram, () => PerioPower(PerioX).Max(), Soll: 1.62, Tol: 3e-3),
        new("sig.periodogram.f", UPeriodogram, () => (double)Array.IndexOf(PerioPower(PerioX), PerioPower(PerioX).Max()), Soll: 100.0, Tol: 0),
        new("sig.rms.kosinus", URms, () => Rms(Matrix.Row(PerioX.Map(v => v / 1.8)), 2)[0], Soll: 0.7071, Tol: 5e-5, Boden: 0),
        new("sig.rms.spalten", URms, () => Rms(M("4 -5 1; 2 3 5; -9 1 7"), 1), Soll: new[] { 5.8023, 3.4157, 5.0000 }, Tol: 2e-5),
        new("sig.rms.zeilen", URms, () => Rms(M("6 4 23 -3; 9 -10 4 11; 2 8 -5 1"), 2), Soll: new[] { 12.1450, 8.9163, 4.8477 }, Tol: 2e-5),
        new("sig.rms.omitnan", URms, () => Rms(M("1.77 -0.005 NaN -2.95; NaN 0.34 NaN 0.19"), 1, "omitnan"),
            Soll: new[] { 1.7700, 0.2404, double.NaN, 2.0903 }, Tol: 5e-4, Boden: 0),
        new("sig.downsample.3", UDownsample, () => Arange(1, 10).Where((_, i) => i % 3 == 0).ToArray(), Soll: new[] { 1.0, 4, 7, 10 }, Tol: 0),
        new("sig.downsample.phase2", UDownsample, () => Arange(1, 10).Where((_, i) => i % 3 == 2).ToArray(), Soll: new[] { 3.0, 6, 9 }, Tol: 0),
        new("sig.downsample.matrix", UDownsample, () => Matrix.FromRows(M("1 2 3;4 5 6;7 8 9;10 11 12").GetRow(0), M("1 2 3;4 5 6;7 8 9;10 11 12").GetRow(3)),
            Soll: M("1 2 3; 10 11 12"), Tol: 0),
        // detrend(x, 2, SamplePoints = t) = x − polyval(polyfit(t, x, 2), t)
        new("sig.detrend.quadratisch", UDetrend, () =>
        {
            var t = Arange(-4, 4); double[] s = [0, 1, -2, 1, 0, 1, -2, 1, 0];
            var x = Map(s, t.Map(v => v * v + 4 * v + 3), (p, q) => p + q);
            return Map(x, Polyval(Polyfit(t, x, 2), t), (p, q) => p - q);
        }, Soll: new[] { -0.12121, 0.9697, -1.9654, 1.0736, 0.08658, 1.0736, -1.9654, 0.9697, -0.12121 }, Tol: 1e-4, Boden: 0),

        // ---- z-Transformation ----
        new("sig.residuez.pole", UResiduez, () => Roots(ResA), Soll: new[] { new Complex(0.7230, 0.5224), new(0.7230, -0.5224), new(0.6830, 0) },
            Art: Art.Menge, Tol: 1e-4),
        new("sig.residuez.b", UResiduez, () => ResB, Soll: new[] { 0.0563, -0.0009, -0.0009, 0.0563 }, Tol: 1e-4),
        new("sig.residuez.a", UResiduez, () => ResA, Soll: new[] { 1, -2.1291, 1.7834, -0.5435 }, Tol: 5e-5),
        // eqtflength hängt an b eine 0 an → zusätzliche Nullstelle 0
        new("sig.tf2zp.z", UTf2zp, () => Zero(Tf([2, 3, 0], [1, 1 / Math.Sqrt(2), 0.25])), Soll: new[] { 0.0, -1.5 }, Art: Art.Menge, Tol: 1e-12),
        new("sig.tf2zp.p", UTf2zp, () => Pole(Tf([2, 3, 0], [1, 1 / Math.Sqrt(2), 0.25])),
            Soll: new[] { new Complex(-0.3536, 0.3536), new(-0.3536, -0.3536) }, Art: Art.Menge, Tol: 2e-4, Boden: 0),
        new("sig.tf2zp.k", UTf2zp, () => Num(Tf([2, 3, 0], [1, 1 / Math.Sqrt(2), 0.25]))[0], Soll: 2.0, Tol: 1e-12),

        // ---- Statistik ----
        new("sig.cov.matrix", UCov, () => Kov(M("5 0 3 7; 1 -5 7 3; 4 9 8 10")),
            Soll: M("4.3333 8.8333 -3 5.6667; 8.8333 50.3333 6.5 24.1667; -3 6.5 7 1; 5.6667 24.1667 1 12.3333"), Tol: 6e-5),
        new("sig.cov.ab", UCov, () => Kov(Spalten([3, 6, 4], [7, 12, -9])), Soll: M("2.3333 6.8333; 6.8333 120.3333"), Tol: 6e-5),
        new("sig.cov.AB", UCov, () => Kov(Spalten(SpaltenWeise(M("2 0 -9;3 4 1")), SpaltenWeise(M("5 2 6;-4 4 9")))),
            Soll: M("22.1667 -6.9333; -6.9333 19.4667"), Tol: 6e-5),
        new("sig.cov.w1", UCov, () => Kov(M("1 3 -7; 3 9 2; -5 4 6"), 1),
            Soll: M("11.5556 5.1111 -10.2222; 5.1111 6.8889 5.2222; -10.2222 5.2222 29.5556"), Tol: 6e-5),
        // Eingabe auf 4 Stellen gerundet abgedruckt → Toleranz 1e-3
        new("sig.corrcoef.complete", UCorrcoef, () => Korr(OhneNanZeilen(CcA)),
            Soll: M("1 -0.8506 0.8222; -0.8506 1 -0.9987; 0.8222 -0.9987 1"), Tol: 1e-3),
        new("sig.corrcoef.pairwise", UCorrcoef, () => KorrPaarweise(CcA),
            Soll: M("1 -0.3388 0.4649; -0.3388 1 -0.9987; 0.4649 -0.9987 1"), Tol: 1e-3),

        // ---- NIST StRD (zertifizierte Werte, 15 Stellen) ----
        new("sig.nist.norris.b", UNorris, () => Polyfit(NorrisX, NorrisY, 1), Soll: new[] { 1.00211681802045, -0.262323073774029 }, Tol: 1e-10, Boden: 0),
        new("sig.nist.norris.sd", UNorris, () => RestSd(NorrisY, Polyval(Polyfit(NorrisX, NorrisY, 1), NorrisX), 2), Soll: 0.884796396144373, Tol: 1e-10, Boden: 0),
        new("sig.nist.norris.r2", UNorris, () => R2(NorrisY, Polyval(Polyfit(NorrisX, NorrisY, 1), NorrisX)), Soll: 0.999993745883712, Tol: 1e-12),
        new("sig.nist.pontius.b", UPontius, () => Polyfit(PontiusX, PontiusY, 2),
            Soll: new[] { -0.316081871345029E-14, 0.732059160401003E-06, 0.673565789473684E-03 }, Tol: 1e-8, Boden: 0),
        new("sig.nist.pontius.r2", UPontius, () => R2(PontiusY, Polyval(Polyfit(PontiusX, PontiusY, 2), PontiusX)), Soll: 0.999999900178537, Tol: 1e-12),
        // Filip: schlecht konditioniert (cond ≈ 1.8e15); MATLAB (QR ohne Rangschnitt) trifft ca. 7 Stellen.
        // ABWEICHUNG: Polyfit löst über Solve → LeastSquares mit Rangschnitt (tol = max(m,n)·eps(|R11|)) und liefert eine
        // ganz andere Basislösung (β10 ≈ 2.9e-6 statt -4.03e-5); NumPy-QR ohne Rangschnitt trifft die NIST-Werte auf 7 Stellen.
        new("sig.nist.filip.b", UFilip, () => Polyfit(FilipX, FilipY, 10),
            Soll: new[] { -4.02962525080404E-05, -0.00246781078275479, -0.0670191154593408, -1.06221498588947, -10.8753180355343, -75.1242017393757,
                -354.478233703349, -1127.97394098372, -2316.37108160893, -2772.17959193342, -1467.48961422980 }, Tol: 1e-6, Boden: 0, TolMatlab: 1e-5, Info: true),
        new("sig.nist.longley.b", ULongley, () => Solve(LongleyX, Col(LongleyY)),
            Soll: new[] { -3482258.63459582, 15.0618722713733, -0.0358191792925910, -2.02022980381683, -1.03322686717359, -0.0511041056535807, 1829.15146461355 },
            Tol: 1e-8, Boden: 0, TolMatlab: 1e-7),
        new("sig.nist.longley.sd", ULongley, () => RestSd(LongleyY, (LongleyX * Solve(LongleyX, Col(LongleyY))).ToArray(), 7), Soll: 304.854073561965, Tol: 1e-8),
        new("sig.nist.michelson.mittel", UMichelson, () => Mean(MichelsoY), Soll: 299.852400000000, Tol: 1e-14),
        new("sig.nist.michelson.std", UMichelson, () => Std(MichelsoY), Soll: 0.0790105478190518, Tol: 1e-12, Boden: 0),
        new("sig.nist.michelson.r1", UMichelson, () => R1(MichelsoY), Soll: 0.535199668621283, Tol: 1e-12, Boden: 0),
        new("sig.nist.numacc1.mittel", UNumAcc1, () => Mean([10000001.0, 10000003, 10000002]), Soll: 10000002.0, Tol: 1e-15),
        new("sig.nist.numacc1.std", UNumAcc1, () => Std([10000001.0, 10000003, 10000002]), Soll: 1.0, Tol: 1e-12),
        new("sig.nist.numacc1.r1", UNumAcc1, () => R1([10000001.0, 10000003, 10000002]), Soll: -0.5, Tol: 1e-12, Boden: 0),

        // ---- Regression ----
        new("sig.rosetta.polyreg", URosettaPolyreg, () => Polyfit(Arange(0, 10), [1, 6, 17, 34, 57, 86, 121, 162, 209, 262, 321], 2), Soll: new[] { 3.0, 2, 1 }, Tol: 1e-12),
        new("sig.wiki.regression.summen", UWikiRegression, () => new[] { Sum(WikiX), Sum(WikiY), Sum(WikiX.Map(v => v * v)), Sum(Map(WikiX, WikiY, (p, q) => p * q)), Sum(WikiY.Map(v => v * v)) },
            Soll: new[] { 24.76, 931.17, 41.0532, 1548.2453, 58498.5439 }, Tol: 1e-10, Boden: 0),
        new("sig.wiki.regression.b", UWikiRegression, () => Polyfit(WikiX, WikiY, 1), Soll: new[] { 61.2722, -39.0620 }, Von: Herkunft.Nachgerechnet, Tol: 2e-6, Boden: 0),
        new("sig.wiki.regression.r", UWikiRegression, () => Korr(Spalten(WikiX, WikiY))[0, 1], Soll: 0.99458, Von: Herkunft.Nachgerechnet, Tol: 1e-5),
    ];

    // NIST-StRD-Daten (gemeinfrei; aus den .dat-Dateien von itl.nist.gov/div898/strd)
    private static readonly double[] NorrisY = [0.1, 338.8, 118.1, 888.0, 9.2, 228.1, 668.5, 998.5, 449.1, 778.9, 559.2, 0.3, 0.1, 778.1, 668.8, 339.3, 448.9, 10.8, 557.7, 228.3, 998.0, 888.8, 119.6, 0.3, 0.6, 557.6, 339.3, 888.0, 998.5, 778.9, 10.2, 117.6, 228.9, 668.4, 449.2, 0.2];
    private static readonly double[] NorrisX = [0.2, 337.4, 118.2, 884.6, 10.1, 226.5, 666.3, 996.3, 448.6, 777.0, 558.2, 0.4, 0.6, 775.5, 666.9, 338.0, 447.5, 11.6, 556.0, 228.1, 995.8, 887.6, 120.2, 0.3, 0.3, 556.8, 339.1, 887.2, 999.0, 779.0, 11.1, 118.3, 229.2, 669.1, 448.9, 0.5];
    private static readonly double[] PontiusY = [.11019, .21956, .32949, .43899, .54803, .65694, .76562, .87487, .98292, 1.09146, 1.20001, 1.30822, 1.41599, 1.52399, 1.63194, 1.73947, 1.84646, 1.95392, 2.06128, 2.16844, .11052, .22018, .32939, .43886, .54798, .65739, .76596, .87474, .98300, 1.09150, 1.20004, 1.30818, 1.41613, 1.52408, 1.63159, 1.73965, 1.84696, 1.95445, 2.06177, 2.16829];
    private static readonly double[] PontiusX = [150000, 300000, 450000, 600000, 750000, 900000, 1050000, 1200000, 1350000, 1500000, 1650000, 1800000, 1950000, 2100000, 2250000, 2400000, 2550000, 2700000, 2850000, 3000000, 150000, 300000, 450000, 600000, 750000, 900000, 1050000, 1200000, 1350000, 1500000, 1650000, 1800000, 1950000, 2100000, 2250000, 2400000, 2550000, 2700000, 2850000, 3000000];
    private static readonly double[] FilipY = [0.8116, 0.9072, 0.9052, 0.9039, 0.8053, 0.8377, 0.8667, 0.8809, 0.7975, 0.8162, 0.8515, 0.8766, 0.8885, 0.8859, 0.8959, 0.8913, 0.8959, 0.8971, 0.9021, 0.909, 0.9139, 0.9199, 0.8692, 0.8872, 0.89, 0.891, 0.8977, 0.9035, 0.9078, 0.7675, 0.7705, 0.7713, 0.7736, 0.7775, 0.7841, 0.7971, 0.8329, 0.8641, 0.8804, 0.7668, 0.7633, 0.7678, 0.7697, 0.77, 0.7749, 0.7796, 0.7897, 0.8131, 0.8498, 0.8741, 0.8061, 0.846, 0.8751, 0.8856, 0.8919, 0.8934, 0.894, 0.8957, 0.9047, 0.9129, 0.9209, 0.9219, 0.7739, 0.7681, 0.7665, 0.7703, 0.7702, 0.7761, 0.7809, 0.7961, 0.8253, 0.8602, 0.8809, 0.8301, 0.8664, 0.8834, 0.8898, 0.8964, 0.8963, 0.9074, 0.9119, 0.9228];
    private static readonly double[] FilipX = [-6.860120914, -4.324130045, -4.358625055, -4.358426747, -6.955852379, -6.661145254, -6.355462942, -6.118102026, -7.115148017, -6.815308569, -6.519993057, -6.204119983, -5.853871964, -6.109523091, -5.79832982, -5.482672118, -5.171791386, -4.851705903, -4.517126416, -4.143573228, -3.709075441, -3.499489089, -6.300769497, -5.953504836, -5.642065153, -5.031376979, -4.680685696, -4.329846955, -3.928486195, -8.56735134, -8.363211311, -8.107682739, -7.823908741, -7.522878745, -7.218819279, -6.920818754, -6.628932138, -6.323946875, -5.991399828, -8.781464495, -8.663140179, -8.473531488, -8.247337057, -7.971428747, -7.676129393, -7.352812702, -7.072065318, -6.774174009, -6.478861916, -6.159517513, -6.835647144, -6.53165267, -6.224098421, -5.910094889, -5.598599459, -5.290645224, -4.974284616, -4.64454848, -4.290560426, -3.885055584, -3.408378962, -3.13200249, -8.726767166, -8.66695597, -8.511026475, -8.165388579, -7.886056648, -7.588043762, -7.283412422, -6.995678626, -6.691862621, -6.392544977, -6.067374056, -6.684029655, -6.378719832, -6.065855188, -5.752272167, -5.132414673, -4.811352704, -4.098269308, -3.66174277, -3.2644011];
    private static readonly double[] LongleyY = [60323, 61122, 60171, 61187, 63221, 63639, 64989, 63761, 66019, 67857, 68169, 66513, 68655, 69564, 69331, 70551];
    private static readonly double[] LongleyX1 = [83.0, 88.5, 88.2, 89.5, 96.2, 98.1, 99.0, 100.0, 101.2, 104.6, 108.4, 110.8, 112.6, 114.2, 115.7, 116.9];
    private static readonly double[] LongleyX2 = [234289, 259426, 258054, 284599, 328975, 346999, 365385, 363112, 397469, 419180, 442769, 444546, 482704, 502601, 518173, 554894];
    private static readonly double[] LongleyX3 = [2356, 2325, 3682, 3351, 2099, 1932, 1870, 3578, 2904, 2822, 2936, 4681, 3813, 3931, 4806, 4007];
    private static readonly double[] LongleyX4 = [1590, 1456, 1616, 1650, 3099, 3594, 3547, 3350, 3048, 2857, 2798, 2637, 2552, 2514, 2572, 2827];
    private static readonly double[] LongleyX5 = [107608, 108632, 109773, 110929, 112075, 113270, 115094, 116219, 117388, 118734, 120445, 121950, 123366, 125368, 127852, 130081];
    private static readonly double[] LongleyX6 = [1947, 1948, 1949, 1950, 1951, 1952, 1953, 1954, 1955, 1956, 1957, 1958, 1959, 1960, 1961, 1962];
    private static readonly double[] MichelsoY = [299.85, 299.74, 299.90, 300.07, 299.93, 299.85, 299.95, 299.98, 299.98, 299.88, 300.00, 299.98, 299.93, 299.65, 299.76, 299.81, 300.00, 300.00, 299.96, 299.96, 299.96, 299.94, 299.96, 299.94, 299.88, 299.80, 299.85, 299.88, 299.90, 299.84, 299.83, 299.79, 299.81, 299.88, 299.88, 299.83, 299.80, 299.79, 299.76, 299.80, 299.88, 299.88, 299.88, 299.86, 299.72, 299.72, 299.62, 299.86, 299.97, 299.95, 299.88, 299.91, 299.85, 299.87, 299.84, 299.84, 299.85, 299.84, 299.84, 299.84, 299.89, 299.81, 299.81, 299.82, 299.80, 299.77, 299.76, 299.74, 299.75, 299.76, 299.91, 299.92, 299.89, 299.86, 299.88, 299.72, 299.84, 299.85, 299.85, 299.78, 299.89, 299.84, 299.78, 299.81, 299.76, 299.81, 299.79, 299.81, 299.82, 299.85, 299.87, 299.87, 299.81, 299.74, 299.81, 299.94, 299.95, 299.80, 299.81, 299.87];
}
