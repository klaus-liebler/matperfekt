using MatPerfekt.Scripting;
using Xunit;
using static MatPerfekt.Scripting.Script;

namespace MatPerfekt.Tests;

/// <summary>Filter, Xcorr, Pwelch, Fenster an Beispielen mit bekannten Werten.</summary>
[Collection("Host")]
public class SignalTests
{
    public SignalTests() { Host.Call = (op, json) => "null"; }

    private static void Near(double[] want, double[] got, double tol = 1e-12)
    {
        Assert.Equal(want.Length, got.Length);
        for (int i = 0; i < want.Length; i++) Assert.True(Math.Abs(want[i] - got[i]) <= tol * Math.Max(1, Math.Abs(want[i])), $"[{i}] {want[i]} ≠ {got[i]}");
    }

    [Fact]
    public void FilterRekursiv()
    {
        // y(n) = x(n) + 0,2·y(n−1)
        Near([2, 1.4, 6.28, 3.256, 4.6512, 3.93024], Filter([1], [1, -0.2], [2, 1, 6, 2, 4, 3]));
        // gleitender Mittelwert über 3
        Near([1.0 / 3, 1, 2, 3], Filter([1.0 / 3, 1.0 / 3, 1.0 / 3], [1], [1, 2, 3, 4]));
        // a[0] ≠ 1 wird normiert
        Near(Filter([1], [1, -0.5], [1, 0, 0, 0]), Filter([2], [2, -1], [1, 0, 0, 0]));
        Near([1, 0.5, 0.25, 0.125], Filter([1], [1, -0.5], [1, 0, 0, 0]));
    }

    [Fact]
    public void FilterBlockweiseGleichGanz()
    {
        double[] b = [0.2, 0.3], a = [1, -1.1, 0.3];
        var x = Enumerable.Range(0, 20).Select(i => Math.Sin(0.3 * i)).ToArray();
        var whole = Filter(b, a, x);
        var y1 = Filter(b, a, x[..8], null, out var z);
        var y2 = Filter(b, a, x[8..], z, out _);
        Near(whole, y1.Concat(y2).ToArray(), 1e-12);
        Assert.Throws<ArgumentException>(() => Filter(b, a, x, [1.0]));
        Assert.Throws<ArgumentException>(() => Filter(b, [0, 1], x));
    }

    [Fact]
    public void FilterGleichSprungantwortDerUebertragungsfunktion()
    {
        // Tf in Potenzen von z: (0,1 z + 0,05)/(z² − 1,2 z + 0,45), als Filter in z⁻¹: b = [0 0,1 0,05]
        double[] b = [0.1, 0.05], a = [1, -1.2, 0.45];
        var r = StepResponse(Script.Tf(b, a, 1), 20);
        var y = Filter([0, 0.1, 0.05], a, Enumerable.Repeat(1.0, r.Y.Length).ToArray());
        Near(r.Y, y, 1e-9);
    }

    [Fact]
    public void XcorrWieMatlab()
    {
        var r = Xcorr([1, 2, 3]);
        Near([3, 8, 14, 8, 3], r.R);
        Assert.Equal([-2, -1, 0, 1, 2], r.Lags);
        Near([0, 1, 2, 3, 0], Xcorr([1, 2, 3], [0, 1, 0]).R);
        Near([1, 8.0 / 14, 3.0 / 14], Xcorr([1, 2, 3], null, 2, "coeff").R[2..]);
        Near([14.0 / 3, 8.0 / 2, 3.0 / 1], Xcorr([1, 2, 3], null, -1, "unbiased").R[2..]);
        Near([14.0 / 3, 8.0 / 3], Xcorr([1, 2, 3], null, 1, "biased").R[1..]);
        Assert.Throws<ArgumentException>(() => Xcorr([1, 2, 3], null, 5));
    }

    [Fact]
    public void XcorrFindetVerzoegerung()
    {
        var x = Enumerable.Range(0, 100).Select(i => Math.Sin(0.2 * i) + Math.Cos(0.05 * i * i)).ToArray();
        var y = new double[3].Concat(x[..97]).ToArray(); // y um 3 Schritte verzögert
        var r = Xcorr(x, y);
        int best = Array.IndexOf(r.R, r.R.Max());
        Assert.Equal(-3, r.Lags[best]);
    }

    [Fact]
    public void FensterWieMatlab()
    {
        Near([0.08, 0.54, 1, 0.54, 0.08], Hamming(5), 1e-12);
        Near([0, 0.5, 1, 0.5, 0], Hann(5), 1e-12);
        Near([1], Hamming(1));
    }

    [Fact]
    public void PwelchSinusLeistungUndFrequenz()
    {
        // 2·sin(2π·100 t) bei fs = 1000 Hz: Leistung A²/2 = 2, Spitze bei 100 Hz
        double fs = 1000;
        var x = Enumerable.Range(0, 4000).Select(i => 2 * Math.Sin(2 * Math.PI * 100 * i / fs)).ToArray();
        var p = Pwelch(x, fs: fs);
        Assert.Equal(p.F.Length, p.Pxx.Length);
        Assert.Equal(0, p.F[0]);
        Assert.Equal(fs / 2, p.F[^1], 9);
        int peak = Array.IndexOf(p.Pxx, p.Pxx.Max());
        Assert.True(Math.Abs(p.F[peak] - 100) <= fs / 1024 + 1e-9, $"Spitze bei {p.F[peak]} Hz");
        double df = p.F[1] - p.F[0];
        Assert.Equal(2, p.Pxx.Sum() * df, 1);
    }

    [Fact]
    public void PwelchWeissesRauschenFlach()
    {
        // Gleichverteiltes Rauschen (fester Startwert) mit Varianz 1/12: einseitige PSD ≈ 2σ²/fs
        var rnd = new Random(7);
        var x = Enumerable.Range(0, 20000).Select(_ => rnd.NextDouble() - 0.5).ToArray();
        var p = Pwelch(x, fs: 100);
        double level = 2 * (1.0 / 12) / 100;
        double mean = p.Pxx.Skip(5).Take(p.Pxx.Length - 10).Average();
        Assert.Equal(level, mean, 3);
        Assert.Equal(1.0 / 12, p.Pxx.Sum() * (p.F[1] - p.F[0]), 2);
        // ohne fs: F in rad/Abtastschritt bis π
        var q = Pwelch(x);
        Assert.Equal(Math.PI, q.F[^1], 9);
        Assert.Throws<ArgumentException>(() => Pwelch(x, noverlap: 10_000, windowLength: 100));
    }
}
