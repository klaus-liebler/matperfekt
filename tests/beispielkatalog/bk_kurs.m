function R = bk_kurs(R)
% Grundkurs-Beispiele: gleiche Kennungen wie Beispielkatalog.Kurs.cs

% ---- Hailstone/Collatz ----
R = t(R, 'kurs.hailstone.27.laenge', @() numel(hailstone(27)));
R = t(R, 'kurs.hailstone.27.anfang', @() teil(hailstone(27), 1:4));
R = t(R, 'kurs.hailstone.27.ende', @() teil(hailstone(27), 109:112));
R = t(R, 'kurs.hailstone.laengste', @() laengstehailstone(100000));

% ---- Horner ----
R = t(R, 'kurs.horner.schleife', @() horner([-19 7 -4 6], 3));
R = t(R, 'kurs.horner.polyval', @() polyval(fliplr([-19 7 -4 6]), 3));

% ---- Kronecker-Produkt ----
R = t(R, 'kurs.kron.2x2', @() kron([1 2; 3 4], [0 5; 6 7]));
R = t(R, 'kurs.kron.2x2.schleife', @() kronschleife([1 2; 3 4], [0 5; 6 7]));
R = t(R, 'kurs.kron.kreuz', @() kron([0 1 0; 1 1 1; 0 1 0], [1 1 1 1; 1 0 0 1; 1 1 1 1]));

% ---- Teilstrings ----
R = t(R, 'kurs.substring.th', @() count('the three truths', 'th'));
R = t(R, 'kurs.substring.abab.ohne', @() count('ababababab', 'abab'));
R = t(R, 'kurs.substring.abab.mit', @() numel(strfind('ababababab', 'abab')));

% ---- Gauß-Elimination ----
A = [1 0 0 0 0 0; 1 .63 .39 .25 .16 .10; 1 1.26 1.58 1.98 2.49 3.13; 1 1.88 3.55 6.70 12.62 23.80; ...
     1 2.51 6.32 15.88 39.90 100.28; 1 3.14 9.87 31.01 97.41 306.02];
b = [-.01 .61 .91 .99 .60 .02]';
R = t(R, 'kurs.gauss.mldivide', @() A \ b);
R = t(R, 'kurs.gauss.schleife', @() gauss(A, b));

% ---- Numerische Integration ----
R = t(R, 'kurs.integration.trapez', @() [trapez(@(x) x.^3, 0, 1, 100), trapez(@(x) 1./x, 1, 100, 1000), ...
    trapez(@(x) x, 0, 5000, 5000000), trapez(@(x) x, 0, 6000, 6000000)]);
R = t(R, 'kurs.integration.simpson', @() [simpson(@(x) x.^3, 0, 1, 100), simpson(@(x) 1./x, 1, 100, 1000)]);
R = t(R, 'kurs.integration.trapz', @() trapz(linspace(0, 1, 101), linspace(0, 1, 101).^3));

% ---- Indizierung ----
M3 = [1 2 3; 4 5 6; 7 8 9];
R = t(R, 'kurs.index.reshape3d', @() index3d());
R = t(R, 'kurs.index.linear', @() teil(M3, 4));
R = t(R, 'kurs.index.bereich', @() teil(M3, 3:5));
R = t(R, 'kurs.index.liste', @() teil(M3, [1 2 2 1]));
R = t(R, 'kurs.index.endhalb', @() endhalb());
R = t(R, 'kurs.index.rueckwaerts', @() rueckwaerts());
R = t(R, 'kurs.index.logisch', @() logisch());
R = t(R, 'kurs.index.logischlinear', @() logischlinear());

% ---- Software Carpentry ----
R = t(R, 'kurs.swc.magic8', @() element(magic(8), 5, 6));
R = t(R, 'kurs.swc.vorzeichensummen', @() vorzeichensummen([-5 3 2 -1 9 6]));
R = t(R, 'kurs.swc.pfund', @() 55 * 2.2);

% ---- Project Euler ----
R = t(R, 'kurs.euler.1.bsp', @() pe1(10));
R = t(R, 'kurs.euler.1', @() pe1(1000));
R = t(R, 'kurs.euler.2', @() pe2());
R = t(R, 'kurs.euler.3', @() pe3(600851475143));
R = t(R, 'kurs.euler.4', @() pe4());
R = t(R, 'kurs.euler.5', @() pe5());
R = t(R, 'kurs.euler.6', @() pe6());
R = t(R, 'kurs.euler.7', @() pe7(10001));
R = t(R, 'kurs.euler.9', @() pe9());
R = t(R, 'kurs.euler.10', @() pe10(2000000));

% ---- Reihen ----
R = t(R, 'kurs.mit6057.geometrisch', @() teil(cumsum(0.99.^(0:1000)), 1001));
R = t(R, 'kurs.mit6057.preihe', @() teil(cumsum(1./(1:500).^2), 500));
R = t(R, 'kurs.reihe.summe', @() reihe(1000));

% ---- Linge/Langtangen ----
R = t(R, 'kurs.linge.ball', @() 5*0.6 - 0.5*9.81*0.6^2);
R = t(R, 'kurs.linge.tabelle', @() [2 2.55 3.1] .* sin([2 2.55 3.1]));

% ---- Münster ----
R = t(R, 'kurs.muenster.roots', @() roots([1 0 -15 -4]));
R = t(R, 'kurs.muenster.poly', @() poly([2 5 1]));
R = t(R, 'kurs.muenster.endeschritt', @() endeschritt());
R = t(R, 'kurs.muenster.rundung', @() 1/1111101 * 1/3);

% ---- Tübingen ----
R = t(R, 'kurs.tueb.folge', @() geomfolge());
R = t(R, 'kurs.tueb.anzahl', @() numel(0:0.1:10));

% ---- TUM ----
R = t(R, 'kurs.tum.winkel', @() [sind(42), cos(pi/7), atan(1)]);
end

% ================= lokale Hilfsfunktionen =================

function v = teil(x, k)
v = x(k);
end

function v = element(A, i, j)
v = A(i, j);
end

function h = hailstone(n)
h = n;
while n ~= 1
    if mod(n, 2) == 0
        n = n/2;
    else
        n = 3*n + 1;
    end
    h(end+1) = n; %#ok<AGROW>
end
end

function v = laengstehailstone(grenze)
best = 1; bestlen = 1;
for s = 1:grenze-1
    n = s; len = 1;
    while n ~= 1
        if mod(n, 2) == 0
            n = n/2;
        else
            n = 3*n + 1;
        end
        len = len + 1;
    end
    if len > bestlen
        bestlen = len; best = s;
    end
end
v = [best bestlen];
end

function a = horner(c, x)
% Koeffizienten aufsteigend, Schleife rückwärts
a = 0;
for i = numel(c):-1:1
    a = a*x + c(i);
end
end

function K = kronschleife(A, B)
[ra, ca] = size(A); [rb, cb] = size(B);
K = zeros(ra*rb, ca*cb);
for i = 1:ra
    for j = 1:ca
        K((i-1)*rb+1:i*rb, (j-1)*cb+1:j*cb) = A(i, j)*B;
    end
end
end

function x = gauss(A, b)
% Elimination mit Spaltenpivotsuche und Rückwärtseinsetzen
n = size(A, 1);
Ab = [A b];
for k = 1:n
    [~, p] = max(abs(Ab(k:n, k)));
    p = p + k - 1;
    Ab([k p], :) = Ab([p k], :);
    for i = k+1:n
        f = Ab(i, k)/Ab(k, k);
        Ab(i, k:end) = Ab(i, k:end) - f*Ab(k, k:end);
    end
end
x = zeros(n, 1);
for i = n:-1:1
    x(i) = (Ab(i, n+1) - Ab(i, i+1:n)*x(i+1:n))/Ab(i, i);
end
end

function s = trapez(f, a, b, n)
h = (b - a)/n;
x = a + (1:n-1)*h;
s = h*((f(a) + f(b))/2 + sum(f(x)));
end

function s = simpson(f, a, b, n)
% je Teilintervall h/6*(f(x) + 4 f(x + h/2) + f(x + h))
h = (b - a)/n; s = 0;
for i = 0:n-1
    x = a + i*h;
    s = s + f(x) + 4*f(x + h/2) + f(x + h);
end
s = s*h/6;
end

function v = index3d()
A = reshape(1:8, 2, 2, 2);
v = A(2, 1, 2);
end

function v = endhalb()
A = [1 2 3 4];
v = A(1:end/2);
end

function v = rueckwaerts()
A = [1 2 3 4];
v = A(end:-1:1);
end

function v = logisch()
data = [1 2; 3 4];
v = data(data <= 2);
end

function v = logischlinear()
data = [1 2 3; 4 5 6];
idx = logical([1 0 0 1]);
v = data(idx);
end

function v = vorzeichensummen(x)
pos = 0; neg = 0;
for k = 1:numel(x)
    if x(k) > 0
        pos = pos + x(k);
    else
        neg = neg + x(k);
    end
end
v = [pos neg];
end

function s = pe1(n)
s = 0;
for i = 1:n-1
    if mod(i, 3) == 0 || mod(i, 5) == 0
        s = s + i;
    end
end
end

function s = pe2()
a = 1; b = 2; s = 0;
while b <= 4e6
    if mod(b, 2) == 0, s = s + b; end
    c = a + b; a = b; b = c;
end
end

function g = pe3(n)
f = 2; g = 1;
while n > 1
    if mod(n, f) == 0
        n = n/f; g = f;
    else
        f = f + 1;
    end
end
end

function best = pe4()
best = 0;
for a = 100:999
    for b = a:999
        p = a*b;
        s = num2str(p);
        if p > best && strcmp(s, fliplr(s))
            best = p;
        end
    end
end
end

function k = pe5()
k = 1;
for i = 2:20
    k = lcm(k, i);
end
end

function v = pe6()
s = 0; q = 0;
for i = 1:100
    s = s + i; q = q + i^2;
end
v = s^2 - q;
end

function z = pe7(n)
anz = 0; z = 1;
while anz < n
    z = z + 1;
    prim = true;
    d = 2;
    while d*d <= z
        if mod(z, d) == 0, prim = false; break; end
        d = d + 1;
    end
    if prim, anz = anz + 1; end
end
end

function v = pe9()
v = NaN;
for a = 1:999
    for b = a+1:999-a
        c = 1000 - a - b;
        if a^2 + b^2 == c^2
            v = a*b*c;
            return
        end
    end
end
end

function s = pe10(n)
% Sieb des Eratosthenes
zus = false(1, n-1);   % zus(i) für die Zahl i
s = 0;
for i = 2:n-1
    if zus(i), continue; end
    s = s + i;
    zus(i*i:i:n-1) = true;
end
end

function s = reihe(n)
s = 0;
for k = 1:n
    s = s + 1/k^2;
end
end

function v = endeschritt()
x = [9 2 4 8 2 0 1 4 6 3 7];
v = x(end-2:-3:1);
end

function v = geomfolge()
A(1) = 5;
for n = 1:9
    A(n+1) = 4*A(n); %#ok<AGROW>
end
v = A(10);
end
