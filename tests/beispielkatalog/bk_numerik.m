function R = bk_numerik(R)
% Numerik und lineare Algebra: gleiche Kennungen wie Beispielkatalog.Numerik.cs
% Lehrverfahren (Bisektion, Newton, Jacobi, RK4, Simpson, quadtx ...) als lokale Funktionen am Dateiende.

% ---------- Nullstellen: sqrt(2) (Moler NCM Kap. 4) ----------
R = t(R, 'num.ncm.sqrt2.bisekt.schritte', @() nth(1, 3, @nk_bisektion, 1, 2));
R = t(R, 'num.ncm.sqrt2.bisekt.ab', @() nk_bisektion_ab(1, 2));
R = t(R, 'num.ncm.sqrt2.newton', @() nk_newton(@(x) x^2 - 2, @(x) 2*x, 1, 5));
R = t(R, 'num.ncm.sqrt2.sekante', @() nk_sekante(@(x) x^2 - 2, 1, 2, 6));

% ---------- Nullstellen (Grüne) ----------
R = t(R, 'num.gruene.newton.sqrt2', @() nk_newton(@(x) x^2 - 2, @(x) 2*x, 2, 4));
R = t(R, 'num.gruene.newton.zyklus', @() nk_newton(@(x) 1.25*x - 0.25*x^3, @(x) 1.25 - 0.75*x^2, 1, 6));
R = t(R, 'num.gruene.sekante.sqrt2', @() nk_sekante(@(x) x^2 - 2, 2, 1, 5));
R = t(R, 'num.gruene.newton2d', @() nk_newton2d(4));

% ---------- LU, Kondition, PageRank (Moler NCM Kap. 2) ----------
A = [10 -7 0; -3 2 6; 5 -1 5];
R = t(R, 'num.ncm.lu.l', @() nth(1, 3, @lu, A));
R = t(R, 'num.ncm.lu.u', @() nth(2, 3, @lu, A));
R = t(R, 'num.ncm.lu.p', @() nth(3, 3, @lu, A));
R = t(R, 'num.ncm.lu.x', @() A \ [7; 4; 6]);
A = [4.1 2.8; 9.7 6.6];
R = t(R, 'num.ncm.cond.x', @() A \ [4.1; 9.7]);
R = t(R, 'num.ncm.cond.xgestoert', @() A \ [4.11; 9.70]);
R = t(R, 'num.ncm.cond.kappa1', @() cond(A, 1));
x = (1:4) / 5;
R = t(R, 'num.ncm.cond.normen', @() [norm(x, 1) norm(x) norm(x, inf)]);
R = t(R, 'num.ncm.cond.diagdet', @() det(0.1 * eye(100)));
R = t(R, 'num.ncm.cond.diagcond', @() cond(0.1 * eye(100)));
R = t(R, 'num.ncm.pagerank', @() nk_pagerank());

% ---------- Ausgleichsrechnung (Moler NCM Kap. 5) ----------
s = (0:5)' / 5;
X = [s.^2 s ones(6, 1)];
y = [150.697; 179.323; 203.212; 226.505; 249.633; 281.422];
R = t(R, 'num.ncm.zensus.beta', @() X \ y);
R = t(R, 'num.ncm.zensus.residuum', @() norm(X * (X \ y) - y));
R = t(R, 'num.ncm.zensus.prognose2010', @() polyval(X \ y, 1.2));
R = t(R, 'num.ncm.zensus.diagr', @() diag(nth(2, 2, @qr, X)));
X = [1 2 3; 4 5 6; 7 8 9; 10 11 12; 13 14 15];
y = (16:20)';
R = t(R, 'num.ncm.rangdefizit.backslash', @() X \ y);
R = t(R, 'num.ncm.rangdefizit.pinv', @() pinv(X) * y);
R = t(R, 'num.ncm.rangdefizit.normen', @() [norm(X \ y) norm(pinv(X) * y)]);

% ---------- Vandermonde (Moler NCM Kap. 3) ----------
R = t(R, 'num.ncm.vander.c', @() vander(0:3) \ [-5; -6; -1; 16]);
R = t(R, 'num.ncm.vander.polyfit', @() polyfit(0:3, [-5 -6 -1 16], 3));

% ---------- Zerlegungen (Rosetta Code) ----------
R = t(R, 'num.rc.chol.3', @() chol([25 15 -5; 15 18 0; -5 0 11], 'lower'));
R = t(R, 'num.rc.chol.4', @() chol([18 22 54 42; 22 70 86 62; 54 86 174 134; 42 62 134 106], 'lower'));
A = [1 3 5; 2 4 7; 1 1 0];
R = t(R, 'num.rc.lu3.l', @() nth(1, 3, @lu, A));
R = t(R, 'num.rc.lu3.u', @() nth(2, 3, @lu, A));
R = t(R, 'num.rc.lu3.p', @() nth(3, 3, @lu, A));
A = [11 9 24 2; 1 5 2 6; 3 17 18 1; 2 5 7 1];
R = t(R, 'num.rc.lu4.l', @() nth(1, 3, @lu, A));
R = t(R, 'num.rc.lu4.u', @() nth(2, 3, @lu, A));
R = t(R, 'num.rc.lu4.p', @() nth(3, 3, @lu, A));
A = [12 -51 4; 6 167 -68; -4 24 -41];
R = t(R, 'num.rc.qr.r', @() nth(2, 2, @nk_qrpositiv, A));
R = t(R, 'num.rc.qr.q', @() nth(1, 2, @nk_qrpositiv, A));
x = (0:10)';
y = [1 6 17 34 57 86 121 162 209 262 321]';
R = t(R, 'num.rc.qr.regression', @() nk_qrregression([ones(11, 1) x x.^2], y));
R = t(R, 'num.rc.polyfit', @() polyfit(x, y, 2));
A = [1.00 0.00 0.00 0.00 0.00 0.00; 1.00 0.63 0.39 0.25 0.16 0.10; 1.00 1.26 1.58 1.98 2.49 3.13; ...
     1.00 1.88 3.55 6.70 12.62 23.80; 1.00 2.51 6.32 15.88 39.90 100.28; 1.00 3.14 9.87 31.01 97.41 306.02];
R = t(R, 'num.rc.gauss6', @() A \ [-0.01; 0.61; 0.91; 0.99; 0.60; 0.02]);
R = t(R, 'num.rc.cramer', @() nk_cramer([2 -1 5 1; 3 2 2 -6; 1 3 3 -1; 5 -2 -3 3], [-3; -32; -47; 49]));

% ---------- Gauß und Jacobi (Grüne) ----------
R = t(R, 'num.gruene.gauss', @() [1 5 6; 7 9 6; 2 3 4] \ [29; 43; 20]);
A = [15 3 4; 2 17 3; 2 3 21];
b = [33; 45; 71];
R = t(R, 'num.gruene.jacobi.x1bis5', @() nk_jacobi(A, b, 5));
R = t(R, 'num.gruene.jacobi.x10', @() nk_spalte(nk_jacobi(A, b, 10), 10));

% ---------- kron, cross (MathWorks-Doku) ----------
R = t(R, 'num.mw.kron.blockdiag', @() kron(eye(4), [1 -1; -1 1]));
R = t(R, 'num.mw.kron.ones', @() kron([1 2 3; 4 5 6], ones(2)));
R = t(R, 'num.mw.kron.laplace.nnz', @() nk_laplace_nnz(5));
R = t(R, 'num.mw.cross.vektor', @() cross([4 -2 1], [1 -1 3]));
R = t(R, 'num.mw.cross.dot', @() dot(cross([4 -2 1], [1 -1 3]), [4 -2 1]));
R = t(R, 'num.mw.cross.matrix', @() cross([13 14 5 15 15; 14 10 9 3 8; 2 2 15 15 13], ...
    [4 20 1 17 10; 11 24 22 19 17; 23 17 24 19 5]));

% ---------- pchip (Octave-Tests, Moler NCM Kap. 3 und 6) ----------
R = t(R, 'num.oct.pchip.knoten', @() interp1(0:8, [1 1 1 1 0.5 0 0 0 0], 0:8, 'pchip'));
x = (0:8) * pi / 4;
R = t(R, 'num.oct.pchip.sincos.pi', @() [interp1(x, sin(x), pi, 'pchip') interp1(x, cos(x), pi, 'pchip')]);
R = t(R, 'num.ncm.diskretquad.trapz', @() trapz(1:6, [6 8 11 7 5 2]));
R = t(R, 'num.ncm.diskretquad.pchip', @() nk_simpson_pchip(1:6, [6 8 11 7 5 2]));
R = t(R, 'num.ncm.pchip.steigungen', @() nk_pchip_steigungen(1:6, [16 18 21 17 15 12]));

% ---------- Quadratur ----------
R = t(R, 'num.rc.integ.x3', @() nk_rosetta(@(x) x^3, 0, 1, 100));
R = t(R, 'num.rc.integ.invx', @() nk_rosetta(@(x) 1/x, 1, 100, 1000));
R = t(R, 'num.rc.integ.x5000', @() nk_trapz_x(5000, 5000001));
R = t(R, 'num.rc.integ.x6000', @() nk_trapz_x(6000, 6000001));
R = t(R, 'num.rc.gausslegendre.knoten', @() nth(1, 2, @nk_gl5));
R = t(R, 'num.rc.gausslegendre.gewichte', @() nth(2, 2, @nk_gl5));
R = t(R, 'num.rc.gausslegendre.exp', @() nk_gl5_exp());
R = t(R, 'num.rc.adaptsimpson', @() nk_adaptsimpson(@sin, 0, 1, 1e-9));
tols = [1e-4 1e-6 1e-8 1e-12];
R = t(R, 'num.ncm.quadtx.q', @() arrayfun(@(e) nth(1, 2, @nk_quadtx, @nk_humps, 0, 1, e), tols));
R = t(R, 'num.ncm.quadtx.fcount', @() arrayfun(@(e) nth(2, 2, @nk_quadtx, @nk_humps, 0, 1, e), tols));
R = t(R, 'num.ncm.quadtx.exakt', @() nth(1, 2, @nk_quadtx, @nk_humps, 0, 1, 1e-12));
R = t(R, 'num.ncm.mittelpunkt.trapez', @() [0.5^2, (0^2 + 1^2) / 2]);

% ---------- Polynome ----------
R = t(R, 'num.gruene.newtoninterp.dd', @() nk_divdiff([3 2 5], [68 16 352]));
R = t(R, 'num.gruene.newtoninterp.poly', @() polyfit([3 2 5], [68 16 352], 2));
R = t(R, 'num.rc.polydiv', @() nk_deconv([1 -12 0 -42], [1 -3]));

% ---------- ODEs mit festem Schritt (Rosetta Code) ----------
R = t(R, 'num.rc.rk4.werte', @() nk_auswahl(nk_rk4(), [11 21 51 101]));
R = t(R, 'num.rc.rk4.fehler', @() nk_rk4_fehler());
R = t(R, 'num.rc.euler.t100', @() [nk_euler(2, 100) nk_euler(5, 100) nk_euler(10, 100)]);
R = t(R, 'num.rc.euler.h10t10', @() nk_euler(10, 10));

% ---------- ODEs mit Schrittweitensteuerung ----------
vdp = @(tt, y) [y(2); (1 - y(1)^2) * y(2) - y(1)];
genau = odeset('RelTol', 1e-10, 'AbsTol', 1e-12);
R = t(R, 'num.oct.vdp.ode45', @() letzte(nth(2, 2, @ode45, vdp, [0 2], [2 0])));
R = t(R, 'num.oct.vdp.ode45.genau', @() letzte(nth(2, 2, @ode45, vdp, [0 2], [2 0], genau)));
R = t(R, 'num.oct.vdp.ode45.rueckwaerts', @() letzte(nth(2, 2, @ode45, vdp, [0 -2], [2 0], genau)));
R = t(R, 'num.oct.vdp.ode15s', @() letzte(nth(2, 2, @ode15s, vdp, [0 2], [2 0])));
rober = @(tt, y) [-0.04*y(1) + 1e4*y(2)*y(3); 0.04*y(1) - 1e4*y(2)*y(3) - 3e7*y(2)^2; 3e7*y(2)^2];
o = odeset('RelTol', 1e-6, 'AbsTol', 1e-10);
R = t(R, 'num.oct.robertson.y13', @() nk_auswahl(letzte(nth(2, 2, @ode15s, rober, [0 100], [1 0 0], o)), [1 3]));
R = t(R, 'num.oct.robertson.y2', @() nk_auswahl(letzte(nth(2, 2, @ode15s, rober, [0 100], [1 0 0], o)), 2));
o = odeset('RelTol', 1e-8, 'AbsTol', 1e-20);
R = t(R, 'num.bari.robertson.ode15s', @() letzte(nth(2, 2, @ode15s, rober, [0 1e11], [1 0 0], o)));
R = t(R, 'num.bari.robertson.ode23s', @() letzte(nth(2, 2, @ode23s, rober, [0 1e11], [1 0 0], o)));
R = t(R, 'num.mw.ode15s.lambda1e9', @() letzte(nth(2, 2, @ode15s, @(tt, y) -1e9 * y, [0 0.5], 1)));
R = t(R, 'num.mw.ode23s.lambda1e9', @() letzte(nth(2, 2, @ode23s, @(tt, y) -1e9 * y, [0 0.5], 1)));
flamme = @(tt, y) y^2 - y^3;
o = odeset('RelTol', 1e-4);
R = t(R, 'num.ncm.flamme.ode45', @() letzte(nth(2, 2, @ode45, flamme, [0 2e4], 1e-4, o)));
R = t(R, 'num.ncm.flamme.ode23s', @() letzte(nth(2, 2, @ode23s, flamme, [0 2e4], 1e-4, o)));
R = t(R, 'num.ncm.flamme.ode15s', @() letzte(nth(2, 2, @ode15s, flamme, [0 2e4], 1e-4, o)));
o = odeset('RelTol', 1e-4, 'Refine', 1);
R = t(R, 'num.ncm.flamme.ode45.schritte', @() numel(nth(1, 2, @ode45, flamme, [0 2e4], 1e-4, o)) - 1);
R = t(R, 'num.ncm.flamme.ode23s.schritte', @() numel(nth(1, 2, @ode23s, flamme, [0 2e4], 1e-4, o)) - 1);
R = t(R, 'num.ncm.flamme.ode15s.schritte', @() numel(nth(1, 2, @ode15s, flamme, [0 2e4], 1e-4, o)) - 1);

% ---------- Lorenz-Fixpunkt (Moler NCM Kap. 7) ----------
eta = sqrt(8/3 * 27);
R = t(R, 'num.ncm.lorenz.eta', @() eta);
R = t(R, 'num.ncm.lorenz.fixpunkt', @() norm(nk_lorenz([27; eta; eta])));
R = t(R, 'num.ncm.lorenz.eig', @() eig([-8/3 eta eta; 0 -10 10; -eta 1 -1]));

% ---------- Randwertprobleme: Schießverfahren statt bvp4c ----------
R = t(R, 'num.mw.bvp.sin.anstieg', @() nk_schiessen1());
R = t(R, 'num.mw.bvp.sin1x.mitte', @() nk_schiessen2());
end

% ================= Lehrverfahren =================

function [k, a, b] = nk_bisektion(a, b)
k = 0;
while b - a > eps
    x = (a + b) / 2;
    if x^2 > 2
        b = x;
    else
        a = x;
    end
    k = k + 1;
end
end

function v = nk_bisektion_ab(a, b)
[~, a, b] = nk_bisektion(a, b);
v = [a b];
end

function r = nk_newton(f, df, x, n)
r = zeros(1, n);
for k = 1:n
    x = x - f(x) / df(x);
    r(k) = x;
end
end

function r = nk_sekante(f, a, b, n)
r = zeros(1, n);
for k = 1:n
    c = b - f(b) * (b - a) / (f(b) - f(a));
    a = b;
    b = c;
    r(k) = c;
end
end

function X = nk_newton2d(n)
% F(x) = (x1^2 + x2^2 - 1, x1), Start (1, 1); Spalten = Iterierte
x = [1; 1];
X = zeros(2, n);
for k = 1:n
    F = [x(1)^2 + x(2)^2 - 1; x(1)];
    J = [2*x(1) 2*x(2); 1 0];
    x = x - J \ F;
    X(:, k) = x;
end
end

function x = nk_pagerank()
% Reihenfolge alpha beta gamma delta rho sigma
i = [2 6 3 4 4 5 6 1 1];
j = [1 1 2 2 3 3 3 4 6];
n = 6;
p = 0.85;
G = zeros(n);
for k = 1:numel(i)
    G(i(k), j(k)) = 1;
end
c = sum(G, 1);
d = zeros(1, n);
d(c ~= 0) = 1 ./ c(c ~= 0);
x = (eye(n) - p * G * diag(d)) \ ones(n, 1);
x = x / sum(x);
end

function [Q, R] = nk_qrpositiv(A)
[Q, R] = qr(A);
D = diag(sign(diag(R)) + (diag(R) == 0));
Q = Q * D;
R = D * R;
end

function c = nk_qrregression(X, y)
[Q, R] = qr(X);
c = R \ (Q' * y);
end

function x = nk_cramer(A, b)
d = det(A);
x = zeros(size(b));
for k = 1:numel(b)
    Ak = A;
    Ak(:, k) = b;
    x(k) = det(Ak) / d;
end
end

function X = nk_jacobi(A, b, n)
% Spalten = x1 ... xn, Start x0 = 0
m = numel(b);
x = zeros(m, 1);
X = zeros(m, n);
for k = 1:n
    neu = zeros(m, 1);
    for i = 1:m
        s = b(i);
        for j = 1:m
            if j ~= i
                s = s - A(i, j) * x(j);
            end
        end
        neu(i) = s / A(i, i);
    end
    x = neu;
    X(:, k) = x;
end
end

function v = nk_spalte(X, k)
v = X(:, k);
end

function v = nk_auswahl(x, k)
v = x(k);
end

function n = nk_laplace_nnz(m)
% 2D-Laplace voll besetzt statt sparse
D = diag(-2 * ones(m, 1)) + diag(ones(m - 1, 1), 1) + diag(ones(m - 1, 1), -1);
I = eye(m);
n = nnz(kron(D, I) + kron(I, D));
end

function s = nk_simpson_pchip(x, y)
% pchip ist stückweise kubisch: Simpson je Intervall ist exakt
xq = x(1):0.5:x(end);
p = interp1(x, y, xq, 'pchip');
s = 0;
for k = 1:2:numel(p) - 2
    s = s + (p(k) + 4 * p(k + 1) + p(k + 2)) / 6;
end
end

function d = nk_pchip_steigungen(x, y)
% Steigungen aus dem kubischen Stück je Intervall
n = numel(x);
d = zeros(1, n);
for k = 1:n - 1
    h = x(k + 1) - x(k);
    s = [0 h/3 2*h/3 h];
    p = polyfit(s, interp1(x, y, x(k) + s, 'pchip'), 3);
    d(k) = p(3);
    if k == n - 1
        d(n) = 3 * p(1) * h^2 + 2 * p(2) * h + p(3);
    end
end
end

function v = nk_rosetta(f, a, b, n)
% links, Mitte, rechts, Trapez, Simpson mit n Teilintervallen
h = (b - a) / n;
l = 0; m = 0; r = 0; inner = 0;
for i = 0:n - 1
    l = l + f(a + i * h);
    m = m + f(a + (i + 0.5) * h);
    r = r + f(a + (i + 1) * h);
end
for i = 1:n - 1
    inner = inner + f(a + i * h);
end
trap = h * ((f(a) + f(b)) / 2 + inner);
simp = h / 6 * (f(a) + f(b) + 4 * m + 2 * inner);
v = [h * l, h * m, h * r, trap, simp];
end

function v = nk_trapz_x(b, n)
x = linspace(0, b, n);
v = trapz(x, x);
end

function [x, w] = nk_gl5()
% Knoten = Nullstellen von P5, Gewichte 2/((1 - x^2) P5'(x)^2)
p5 = [63 0 -70 0 15 0] / 8;
dp5 = [315 0 -210 0 15] / 8;
x = sort(real(roots(p5)))';
w = 2 ./ ((1 - x.^2) .* polyval(dp5, x).^2);
end

function v = nk_gl5_exp()
[x, w] = nk_gl5();
v = 3 * sum(w .* exp(3 * x));
end

function v = nk_adaptsimpson(f, a, b, e)
fa = f(a); fb = f(b); m = (a + b) / 2; fm = f(m);
whole = abs(b - a) / 6 * (fa + 4 * fm + fb);
v = nk_asr(f, a, fa, b, fb, m, fm, whole, e);
end

function v = nk_asr(f, a, fa, b, fb, m, fm, whole, e)
lm = (a + m) / 2; flm = f(lm);
rm = (m + b) / 2; frm = f(rm);
left = abs(m - a) / 6 * (fa + 4 * flm + fm);
right = abs(b - m) / 6 * (fm + 4 * frm + fb);
delta = left + right - whole;
if abs(delta) <= 15 * e
    v = left + right + delta / 15;
else
    v = nk_asr(f, a, fa, m, fm, lm, flm, left, e / 2) + nk_asr(f, m, fm, b, fb, rm, frm, right, e / 2);
end
end

function y = nk_humps(x)
y = 1 ./ ((x - 0.3).^2 + 0.01) + 1 ./ ((x - 0.9).^2 + 0.04) - 6;
end

function [Q, fcount] = nk_quadtx(F, a, b, tol)
% quadtx nach Moler: tol bleibt in der Rekursion gleich
c = (a + b) / 2;
[Q, k] = nk_quadtxstep(F, a, b, tol, F(a), F(c), F(b));
fcount = k + 3;
end

function [Q, fcount] = nk_quadtxstep(F, a, b, tol, fa, fc, fb)
h = b - a;
c = (a + b) / 2;
fd = F((a + c) / 2);
fe = F((c + b) / 2);
Q1 = h / 6 * (fa + 4 * fc + fb);
Q2 = h / 12 * (fa + 4 * fd + 2 * fc + 4 * fe + fb);
if abs(Q2 - Q1) <= tol
    Q = Q2 + (Q2 - Q1) / 15;
    fcount = 2;
else
    [Qa, ka] = nk_quadtxstep(F, a, c, tol, fa, fd, fc);
    [Qb, kb] = nk_quadtxstep(F, c, b, tol, fc, fe, fb);
    Q = Qa + Qb;
    fcount = ka + kb + 2;
end
end

function c = nk_divdiff(x, y)
n = numel(x);
c = y;
for j = 2:n
    for i = n:-1:j
        c(i) = (c(i) - c(i - 1)) / (x(i) - x(i - j + 1));
    end
end
end

function v = nk_deconv(n, d)
% [Quotient, letzter Rest-Koeffizient]
[q, r] = deconv(n, d);
v = [q r(end)];
end

function y = nk_rk4()
% y' = t sqrt(y), y(0) = 1, h = 0.1 bis t = 10; y(k) gehört zu t = (k-1) h
h = 0.1;
f = @(tt, v) tt * sqrt(v);
y = zeros(1, 101);
y(1) = 1;
for k = 1:100
    tt = (k - 1) * h;
    v = y(k);
    k1 = h * f(tt, v);
    k2 = h * f(tt + h/2, v + k1/2);
    k3 = h * f(tt + h/2, v + k2/2);
    k4 = h * f(tt + h, v + k3);
    y(k + 1) = v + (k1 + 2*k2 + 2*k3 + k4) / 6;
end
end

function e = nk_rk4_fehler()
y = nk_rk4();
tt = [1 2 5 10];
e = abs((tt.^2 + 4).^2 / 16 - y(10 * tt + 1));
end

function T = nk_euler(h, tende)
% dT/dt = -0.07 (T - 20), T(0) = 100
T = 100;
for k = 1:round(tende / h)
    T = T + h * (-0.07 * (T - 20));
end
end

function f = nk_lorenz(y)
% Moler: y' = A(y) y mit A = [-beta 0 y2; 0 -sigma sigma; -y2 rho -1]
s = 10; r = 28; b = 8/3;
f = [-b*y(1) + y(2)*y(3); -s*y(2) + s*y(3); -y(2)*y(1) + r*y(2) - y(3)];
end

function v = nk_schiessen1()
% y'' + y = 0, y(0) = 0, y(pi/2) = 2: Schuss mit y'(0) = 1, skaliert -> y'(0)
o = odeset('RelTol', 1e-10, 'AbsTol', 1e-12);
[~, Y] = ode45(@(x, v) [v(2); -v(1)], [0 pi/2], [0 1], o);
v = 2 / Y(end, 1);
end

function v = nk_schiessen2()
% y'' + (2/x) y' + y/x^4 = 0, y(a) = 0, y(1) = sin 1: Schuss mit y'(a) = 1, skaliert; Wert bei x = 1/2
a = 1 / (3 * pi);
o = odeset('RelTol', 1e-10, 'AbsTol', 1e-12);
[~, Y] = ode45(@(x, v) [v(2); -2/x * v(2) - v(1)/x^4], [a 0.5 1], [0 1], o);
v = sin(1) / Y(3, 1) * Y(2, 1);
end
