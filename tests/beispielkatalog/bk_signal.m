function R = bk_signal(R)
% Signalverarbeitung und Statistik: gleiche Kennungen wie Beispielkatalog.Signal.cs
% Benötigt zum Teil die Signal Processing Toolbox (cconv, xcov, hilbert, periodogram, downsample, tf2zp).

% ---- Filter ----
b = ones(1, 3) / 3; x = [2 1 6 2 4 3];
R = t(R, 'sig.filter.ma3.y', @() filter(b, 1, x));
R = t(R, 'sig.filter.ma3.vorlauf', @() filter(b, 1, [1 3]));
R = t(R, 'sig.filter.ma3.zf', @() nth(2, 2, @filter, b, 1, [1 3]));
R = t(R, 'sig.filter.ma3.zi', @() filter(b, 1, x, nth(2, 2, @filter, b, 1, [1 3])));
R = t(R, 'sig.filter.abschnitte', @() abschnitte());
rcA = [1.00000000, -2.77555756e-16, 3.33333333e-01, -1.85037171e-17];
rcB = [0.16666667, 0.5, 0.5, 0.16666667];
rcX = [-0.917843918645, 0.141984778794, 1.20536903482, 0.190286794412, -0.662370894973, -1.00700480494, -0.404707073677, ...
    0.800482325044, 0.743500089861, 1.01090520172, 0.741527555207, 0.277841675195, 0.400833448236, -0.2085993586, ...
    -0.172842103641, -0.134316096293, 0.0259303398477, 0.490105989562, 0.549391221511, 0.9047198589];
R = t(R, 'sig.rosetta.df2t.butter3', @() filter(rcB, rcA, rcX));
R = t(R, 'sig.nyu.iir2.pole', @() roots([1 1/2 1/4]));
R = t(R, 'sig.nyu.iir2.h', @() filter(1, [1 1/2 1/4], [1 zeros(1, 7)]));
n = 0:29;
R = t(R, 'sig.nyu.iir2.formel', @() max(abs(filter(1, [1 1/2 1/4], [1 zeros(1, 29)]) - 0.5.^n .* sin((n + 1) * 2 * pi / 3) / sin(2 * pi / 3))));
R = t(R, 'sig.nyu.iir2.y5', @() filter(1, [1 1/2 1/4], [5 2 3 1 9]));
auB = [0.1 0.8 0.8]; auA = [1 -0.5];
h = filter(auB, auA, [1 zeros(1, 99)]);
puls = [ones(1, 9) zeros(1, 91)];
R = t(R, 'sig.auburn.h', @() h(1:6));
R = t(R, 'sig.auburn.filter_conv', @() max(abs(filter(auB, auA, puls) - erste(conv(puls, h), 100))));

% ---- Faltung ----
R = t(R, 'sig.conv.poly', @() conv([1 0 1], [2 7]));
R = t(R, 'sig.conv.vektor', @() conv([1 1 1], [1 1 0 0 0 1 1]));
R = t(R, 'sig.conv.same', @() conv([-1 2 3 -2 0 1 2], [2 4 -1 1], 'same'));
R = t(R, 'sig.conv.zeile_spalte', @() conv([1 0 1], [2; 7; 4]));
R = t(R, 'sig.polimi.conv.y', @() conv([3 11 7 0 -1 4 2], [2 3 0 -5 2 1]));
R = t(R, 'sig.polimi.conv.n', @() [-3 + -1, 3 + 4]);
R = t(R, 'sig.ku.conv.y', @() conv(ones(1, 5), ones(1, 5)));
R = t(R, 'sig.ku.conv.n', @() [0 + -2, 4 + 2]);
R = t(R, 'sig.deconv.q', @() deconv([2 7 4 9], [1 0 1]));
R = t(R, 'sig.deconv.r', @() nth(2, 2, @deconv, [2 7 4 9], [1 0 1]));
R = t(R, 'sig.cconv.n4', @() cconv([2 1 2 1], [1 2 3 4], 4));
R = t(R, 'sig.cconv.x1', @() conv([1 1 1], [1 1 1]));
x1 = [1 2 3 2 1]; x2 = [-1 1];
R = t(R, 'sig.cconv.n6', @() cconv(x1, x2));
R = t(R, 'sig.cconv.n2', @() cconv(x1, x2, 2));
R = t(R, 'sig.cconv.n3', @() cconv(x1, x2, 3));
R = t(R, 'sig.cconv.n5', @() cconv(x1, x2, 5));
R = t(R, 'sig.cconv.n13', @() cconv(x1, x2, 13));
R = t(R, 'sig.cconv.gleich_conv', @() max(abs(cconv([1 2 -1 1], [1 1 2 1 2 2 1 1]) - conv([1 2 -1 1], [1 1 2 1 2 2 1 1]))));

% ---- Korrelation ----
R = t(R, 'sig.xcorr.nichtpositiv', @() nichtpositiv(@xcorr, [1 0 0 0 0], [0 0 0 1 0]));
R = t(R, 'sig.xcorr.delay', @() lagmax(@xcorr, [1 0 0 0 0], [0 0 0 1 0]));
xe = 0.84 .^ (0:15); ye = circshift(xe, 5);
R = t(R, 'sig.xcorr.circshift.lag', @() lagmax(@xcorr, xe, ye));
R = t(R, 'sig.xcorr.auto.lag', @() lagmax(@xcorr, xe));
R = t(R, 'sig.xcorr.maxlag10.norm', @() xcorr(xe, ye, 10, 'normalized'));
R = t(R, 'sig.xcorr.maxlag10.lag', @() lagmax(@xcorr, xe, ye, 10, 'normalized'));
R = t(R, 'sig.xcov.c', @() nichtpositiv(@xcov, [11 10 10 10 10], [2 2 2 3 2]));
R = t(R, 'sig.xcov.delay', @() lagmax(@xcov, [11 10 10 10 10], [2 2 2 3 2]));
A = [4 8 6 -1 -2 -3 -1 3 4 5];
R = t(R, 'sig.movmean.zentriert', @() movmean(A, 3));
R = t(R, 'sig.movmean.nachlaufend', @() movmean(A, [2 0]));
R = t(R, 'sig.movmean.discard', @() movmean(A, 3, 'Endpoints', 'discard'));

% ---- Spektrum ----
R = t(R, 'sig.rosetta.fft8', @() fft([1 1 1 1 0 0 0 0]));
R = t(R, 'sig.ifft.fft5', @() fft([1 2 3 4 5]));
R = t(R, 'sig.ifft.rueck', @() ifft(fft([1 2 3 4 5])));
R = t(R, 'sig.ifft.symmetrisch', @() ifft([1 2 3 4 4 3 2], 'symmetric'));
R = t(R, 'sig.fftshift.gerade', @() fftshift(1:6));
R = t(R, 'sig.fftshift.ungerade', @() fftshift(1:7));
R = t(R, 'sig.hilbert.x', @() hilbert([1 2 3 4]'));
R = t(R, 'sig.hilbert.fft', @() fft(hilbert([1 2 3 4]')));
fs = 1000; tt = 0:1/fs:1-1/fs; xc = 1.8 * cos(2 * pi * 100 * tt);
R = t(R, 'sig.periodogram.leistung', @() max(periodogram(xc, hamming(length(xc)), length(xc), fs, 'power')));
R = t(R, 'sig.periodogram.f', @() periodogramspitze(xc, fs));
R = t(R, 'sig.rms.kosinus', @() rms(cos(2 * pi * 100 * tt)));
R = t(R, 'sig.rms.spalten', @() rms([4 -5 1; 2 3 5; -9 1 7]));
R = t(R, 'sig.rms.zeilen', @() rms([6 4 23 -3; 9 -10 4 11; 2 8 -5 1], 2));
R = t(R, 'sig.rms.omitnan', @() rms([1.77 -0.005 NaN -2.95; NaN 0.34 NaN 0.19], 'omitnan'));
R = t(R, 'sig.downsample.3', @() downsample(1:10, 3));
R = t(R, 'sig.downsample.phase2', @() downsample(1:10, 3, 2));
R = t(R, 'sig.downsample.matrix', @() downsample([1 2 3; 4 5 6; 7 8 9; 10 11 12], 3));
td = (-4:4)'; xd = [0 1 -2 1 0 1 -2 1 0]' + td.^2 + 4 * td + 3;
R = t(R, 'sig.detrend.quadratisch', @() detrend(xd, 2, 'SamplePoints', td));

% ---- z-Transformation ----
rb = 0.05634 * conv([1 1], [1 -1.0166 1]);
ra = conv([1 -0.683], [1 -1.4461 0.7957]);
R = t(R, 'sig.residuez.pole', @() nth(2, 3, @residuez, rb, ra));
R = t(R, 'sig.residuez.b', @() rb);
R = t(R, 'sig.residuez.a', @() ra);
zb = [2 3 0]; za = [1 1/sqrt(2) 1/4];   % wie eqtflength([2 3], [1 1/sqrt(2) 1/4])
R = t(R, 'sig.tf2zp.z', @() nth(1, 3, @tf2zp, zb, za));
R = t(R, 'sig.tf2zp.p', @() nth(2, 3, @tf2zp, zb, za));
R = t(R, 'sig.tf2zp.k', @() nth(3, 3, @tf2zp, zb, za));

% ---- Statistik ----
R = t(R, 'sig.cov.matrix', @() cov([5 0 3 7; 1 -5 7 3; 4 9 8 10]));
R = t(R, 'sig.cov.ab', @() cov([3 6 4], [7 12 -9]));
R = t(R, 'sig.cov.AB', @() cov([2 0 -9; 3 4 1], [5 2 6; -4 4 9]));
R = t(R, 'sig.cov.w1', @() cov([1 3 -7; 3 9 2; -5 4 6], 1));
Ac = [0.5377 -1.3077 NaN; 1.8339 -0.4336 3.0349; -2.2588 NaN 0.7254; 0.8622 3.5784 -0.0631; 0.3188 2.7694 0.7147];
R = t(R, 'sig.corrcoef.complete', @() corrcoef(Ac, 'Rows', 'complete'));
R = t(R, 'sig.corrcoef.pairwise', @() corrcoef(Ac, 'Rows', 'pairwise'));

% ---- NIST StRD ----
[ny, nx] = datennorris();
R = t(R, 'sig.nist.norris.b', @() polyfit(nx, ny, 1));
R = t(R, 'sig.nist.norris.sd', @() restsd(ny, polyval(polyfit(nx, ny, 1), nx), 2));
R = t(R, 'sig.nist.norris.r2', @() rquadrat(ny, polyval(polyfit(nx, ny, 1), nx)));
[py, px] = datenpontius();
R = t(R, 'sig.nist.pontius.b', @() polyfit(px, py, 2));
R = t(R, 'sig.nist.pontius.r2', @() rquadrat(py, polyval(polyfit(px, py, 2), px)));
[fy, fx] = datenfilip();
R = t(R, 'sig.nist.filip.b', @() polyfit(fx, fy, 10));
[ly, l1, l2, l3, l4, l5, l6] = datenlongley();
lX = [ones(16, 1) l1 l2 l3 l4 l5 l6];
R = t(R, 'sig.nist.longley.b', @() lX \ ly);
R = t(R, 'sig.nist.longley.sd', @() restsd(ly, lX * (lX \ ly), 7));
my = datenmichelso();
R = t(R, 'sig.nist.michelson.mittel', @() mean(my));
R = t(R, 'sig.nist.michelson.std', @() std(my));
R = t(R, 'sig.nist.michelson.r1', @() r1(my));
na = [10000001; 10000003; 10000002];
R = t(R, 'sig.nist.numacc1.mittel', @() mean(na));
R = t(R, 'sig.nist.numacc1.std', @() std(na));
R = t(R, 'sig.nist.numacc1.r1', @() r1(na));

% ---- Regression ----
R = t(R, 'sig.rosetta.polyreg', @() polyfit(0:10, [1 6 17 34 57 86 121 162 209 262 321], 2));
wx = [1.47 1.50 1.52 1.55 1.57 1.60 1.63 1.65 1.68 1.70 1.73 1.75 1.78 1.80 1.83];
wy = [52.21 53.12 54.48 55.84 57.20 58.57 59.93 61.29 63.11 64.47 66.28 68.10 69.92 72.19 74.46];
R = t(R, 'sig.wiki.regression.summen', @() [sum(wx) sum(wy) sum(wx.^2) sum(wx .* wy) sum(wy.^2)]);
R = t(R, 'sig.wiki.regression.b', @() polyfit(wx, wy, 1));
R = t(R, 'sig.wiki.regression.r', @() element(corrcoef(wx, wy), 1, 2));
end

% ================= lokale Hilfen =================

function d = abschnitte()
% filter abschnittsweise mit zf = filter am Stück (feste Folge statt randn)
k = 1:1000;
x = sin(0.7 * k) + cos(0.13 * k .* k);
[y1, zf] = filter([2 3], [1 0.2], x(1:500));
y2 = filter([2 3], [1 0.2], x(501:end), zf);
d = max(abs(filter([2 3], [1 0.2], x) - [y1 y2]));
end

function v = erste(x, n)
v = x(1:n);
end

function v = element(A, i, j)
v = A(i, j);
end

function c = nichtpositiv(f, varargin)
[r, lags] = f(varargin{:});
c = r(lags <= 0);
end

function d = lagmax(f, varargin)
[r, lags] = f(varargin{:});
[~, i] = max(r);
d = lags(i);
end

function f0 = periodogramspitze(x, fs)
[p, f] = periodogram(x, hamming(length(x)), length(x), fs, 'power');
[~, i] = max(p);
f0 = f(i);
end

function s = restsd(y, yh, p)
s = sqrt(sum((y - yh).^2) / (numel(y) - p));
end

function r = rquadrat(y, yh)
r = 1 - sum((y - yh).^2) / sum((y - mean(y)).^2);
end

function r = r1(y)
% Autokorrelation Lag 1 nach NIST
d = y(:) - mean(y);
r = sum(d(1:end-1) .* d(2:end)) / sum(d.^2);
end

% ================= NIST-StRD-Daten (gemeinfrei, itl.nist.gov/div898/strd) =================

function [y,x] = datennorris()
% NIST StRD Norris
D = [
    0.1 0.2
    338.8 337.4
    118.1 118.2
    888.0 884.6
    9.2 10.1
    228.1 226.5
    668.5 666.3
    998.5 996.3
    449.1 448.6
    778.9 777.0
    559.2 558.2
    0.3 0.4
    0.1 0.6
    778.1 775.5
    668.8 666.9
    339.3 338.0
    448.9 447.5
    10.8 11.6
    557.7 556.0
    228.3 228.1
    998.0 995.8
    888.8 887.6
    119.6 120.2
    0.3 0.3
    0.6 0.3
    557.6 556.8
    339.3 339.1
    888.0 887.2
    998.5 999.0
    778.9 779.0
    10.2 11.1
    117.6 118.3
    228.9 229.2
    668.4 669.1
    449.2 448.9
    0.2 0.5];
y = D(:, 1);
x = D(:, 2);
end

function [y,x] = datenpontius()
% NIST StRD Pontius
D = [
    .11019 150000
    .21956 300000
    .32949 450000
    .43899 600000
    .54803 750000
    .65694 900000
    .76562 1050000
    .87487 1200000
    .98292 1350000
    1.09146 1500000
    1.20001 1650000
    1.30822 1800000
    1.41599 1950000
    1.52399 2100000
    1.63194 2250000
    1.73947 2400000
    1.84646 2550000
    1.95392 2700000
    2.06128 2850000
    2.16844 3000000
    .11052 150000
    .22018 300000
    .32939 450000
    .43886 600000
    .54798 750000
    .65739 900000
    .76596 1050000
    .87474 1200000
    .98300 1350000
    1.09150 1500000
    1.20004 1650000
    1.30818 1800000
    1.41613 1950000
    1.52408 2100000
    1.63159 2250000
    1.73965 2400000
    1.84696 2550000
    1.95445 2700000
    2.06177 2850000
    2.16829 3000000];
y = D(:, 1);
x = D(:, 2);
end

function [y,x] = datenfilip()
% NIST StRD Filip
D = [
    0.8116 -6.860120914
    0.9072 -4.324130045
    0.9052 -4.358625055
    0.9039 -4.358426747
    0.8053 -6.955852379
    0.8377 -6.661145254
    0.8667 -6.355462942
    0.8809 -6.118102026
    0.7975 -7.115148017
    0.8162 -6.815308569
    0.8515 -6.519993057
    0.8766 -6.204119983
    0.8885 -5.853871964
    0.8859 -6.109523091
    0.8959 -5.79832982
    0.8913 -5.482672118
    0.8959 -5.171791386
    0.8971 -4.851705903
    0.9021 -4.517126416
    0.909 -4.143573228
    0.9139 -3.709075441
    0.9199 -3.499489089
    0.8692 -6.300769497
    0.8872 -5.953504836
    0.89 -5.642065153
    0.891 -5.031376979
    0.8977 -4.680685696
    0.9035 -4.329846955
    0.9078 -3.928486195
    0.7675 -8.56735134
    0.7705 -8.363211311
    0.7713 -8.107682739
    0.7736 -7.823908741
    0.7775 -7.522878745
    0.7841 -7.218819279
    0.7971 -6.920818754
    0.8329 -6.628932138
    0.8641 -6.323946875
    0.8804 -5.991399828
    0.7668 -8.781464495
    0.7633 -8.663140179
    0.7678 -8.473531488
    0.7697 -8.247337057
    0.77 -7.971428747
    0.7749 -7.676129393
    0.7796 -7.352812702
    0.7897 -7.072065318
    0.8131 -6.774174009
    0.8498 -6.478861916
    0.8741 -6.159517513
    0.8061 -6.835647144
    0.846 -6.53165267
    0.8751 -6.224098421
    0.8856 -5.910094889
    0.8919 -5.598599459
    0.8934 -5.290645224
    0.894 -4.974284616
    0.8957 -4.64454848
    0.9047 -4.290560426
    0.9129 -3.885055584
    0.9209 -3.408378962
    0.9219 -3.13200249
    0.7739 -8.726767166
    0.7681 -8.66695597
    0.7665 -8.511026475
    0.7703 -8.165388579
    0.7702 -7.886056648
    0.7761 -7.588043762
    0.7809 -7.283412422
    0.7961 -6.995678626
    0.8253 -6.691862621
    0.8602 -6.392544977
    0.8809 -6.067374056
    0.8301 -6.684029655
    0.8664 -6.378719832
    0.8834 -6.065855188
    0.8898 -5.752272167
    0.8964 -5.132414673
    0.8963 -4.811352704
    0.9074 -4.098269308
    0.9119 -3.66174277
    0.9228 -3.2644011];
y = D(:, 1);
x = D(:, 2);
end

function [y,x1,x2,x3,x4,x5,x6] = datenlongley()
% NIST StRD Longley
D = [
    60323 83.0 234289 2356 1590 107608 1947
    61122 88.5 259426 2325 1456 108632 1948
    60171 88.2 258054 3682 1616 109773 1949
    61187 89.5 284599 3351 1650 110929 1950
    63221 96.2 328975 2099 3099 112075 1951
    63639 98.1 346999 1932 3594 113270 1952
    64989 99.0 365385 1870 3547 115094 1953
    63761 100.0 363112 3578 3350 116219 1954
    66019 101.2 397469 2904 3048 117388 1955
    67857 104.6 419180 2822 2857 118734 1956
    68169 108.4 442769 2936 2798 120445 1957
    66513 110.8 444546 4681 2637 121950 1958
    68655 112.6 482704 3813 2552 123366 1959
    69564 114.2 502601 3931 2514 125368 1960
    69331 115.7 518173 4806 2572 127852 1961
    70551 116.9 554894 4007 2827 130081 1962];
y = D(:, 1);
x1 = D(:, 2);
x2 = D(:, 3);
x3 = D(:, 4);
x4 = D(:, 5);
x5 = D(:, 6);
x6 = D(:, 7);
end

function [y] = datenmichelso()
% NIST StRD Michelso
D = [
    299.85
    299.74
    299.90
    300.07
    299.93
    299.85
    299.95
    299.98
    299.98
    299.88
    300.00
    299.98
    299.93
    299.65
    299.76
    299.81
    300.00
    300.00
    299.96
    299.96
    299.96
    299.94
    299.96
    299.94
    299.88
    299.80
    299.85
    299.88
    299.90
    299.84
    299.83
    299.79
    299.81
    299.88
    299.88
    299.83
    299.80
    299.79
    299.76
    299.80
    299.88
    299.88
    299.88
    299.86
    299.72
    299.72
    299.62
    299.86
    299.97
    299.95
    299.88
    299.91
    299.85
    299.87
    299.84
    299.84
    299.85
    299.84
    299.84
    299.84
    299.89
    299.81
    299.81
    299.82
    299.80
    299.77
    299.76
    299.74
    299.75
    299.76
    299.91
    299.92
    299.89
    299.86
    299.88
    299.72
    299.84
    299.85
    299.85
    299.78
    299.89
    299.84
    299.78
    299.81
    299.76
    299.81
    299.79
    299.81
    299.82
    299.85
    299.87
    299.87
    299.81
    299.74
    299.81
    299.94
    299.95
    299.80
    299.81
    299.87];
y = D(:, 1);
end
