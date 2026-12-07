function R = bk_mechanik(R)
% Technische Mechanik, Elektrotechnik, Physik, Verfahrenstechnik: gleiche Kennungen wie Beispielkatalog.Mechanik.cs
o = odeset('RelTol', 1e-10, 'AbsTol', 1e-12);

% ---- A. Antriebe (CTMS) ----
Gs = tf(0.01, conv([0.01 0.1], [0.5 1]) + [0 0 1e-4]);
R = t(R, 'mech.ctms.motorspeed.pole', @() pole(Gs));
R = t(R, 'mech.ctms.motorspeed.dcgain', @() dcgain(Gs));
R = t(R, 'mech.ctms.motorspeed.settling', @() feld(stepinfo(Gs), 'SettlingTime'));
R = t(R, 'mech.ctms.motorspeed.rise', @() feld(stepinfo(Gs), 'RiseTime'));
Pm = motorpos();
R = t(R, 'mech.ctms.motorpos.cl.den', @() tfden(feedback(Pm, 1)));
R = t(R, 'mech.ctms.motorpos.cl.pole', @() pole(feedback(Pm, 1)));
R = t(R, 'mech.ctms.motorpos.cl.damp', @() dampslow(feedback(Pm, 1)));
R = t(R, 'mech.ctms.motorpos.ol.pole', @() pole(Pm));
[Pp, Pc] = pendel();
R = t(R, 'mech.ctms.pendel.num', @() tfnum(Pp));
R = t(R, 'mech.ctms.pendel.den', @() tfden(Pp));
R = t(R, 'mech.ctms.pendel.pole', @() pole(Pp));
R = t(R, 'mech.ctms.pendel.cart.pole', @() pole(Pc));
G1 = federung();
R = t(R, 'mech.ctms.federung.den', @() tfden(G1));
R = t(R, 'mech.ctms.federung.num', @() tfnum(G1));
R = t(R, 'mech.ctms.federung.pole', @() pole(G1));
R = t(R, 'mech.ctms.intro.pt1.pole', @() pole(tf(5, [10 1])));
R = t(R, 'mech.ctms.intro.pt1.dcgain', @() dcgain(tf(5, [10 1])));
R = t(R, 'mech.ctms.intro.pt2.pole', @() pole(tf(1, [1 2 5])));
R = t(R, 'mech.ctms.intro.zeta02.pole', @() pole(tf(100, [1 4 100])));
R = t(R, 'mech.ctms.intro.zeta02.overshoot', @() feld(stepinfo(tf(100, [1 4 100])), 'Overshoot'));

% ---- B. Schwingungen ----
As = [-2 1; 1 -2];
R = t(R, 'mech.swat.eig', @() eig(As));
R = t(R, 'mech.swat.omega', @() sort(sqrt(-eig(As))));
R = t(R, 'mech.swat.moden', @() nth(1, 2, @eig, As));
R = t(R, 'mech.swat.gamma', @() abs(nth(1, 2, @eig, As) \ [1; 0]));
R = t(R, 'mech.mit2003.zwei.eig', @() eig([3 -2; -2 3]));
A4 = [8 -2 -5 0; -1 5.5 -1.5 -3; -5/3 -1 4 -4/3; 0 -1.5 -1 2.5];
R = t(R, 'mech.mit2003.vier.eig', @() eig(A4));
R = t(R, 'mech.mit2003.vier.omega', @() sort(sqrt(real(eig(A4)))));
Ap = inv(diag([11 22])) * [1000 -500; -500 2000];
R = t(R, 'mech.psu.omega', @() sort(sqrt(real(eig(Ap)))));
R = t(R, 'mech.psu.moden', @() modensort(Ap));
smd = @(z) [0 1; -1 -2*z];
R = t(R, 'mech.smd.zeta0', @() eig(smd(0)));
R = t(R, 'mech.smd.zeta07', @() eig(smd(1/sqrt(2))));
R = t(R, 'mech.smd.zeta1', @() eig(smd(1)));
R = t(R, 'mech.smd.zeta15', @() eig(smd(1.5)));
R = t(R, 'mech.smd.ode.x24', @() ende1(@(t, y) [y(2); -y(1)], [0 24], [1; 0], o));
R = t(R, 'mech.freiburg.omega', @() sqrt(1 - 0.1^2/4));
R = t(R, 'mech.freiburg.y10', @() nth(1, 2, @federpendel, o));
R = t(R, 'mech.freiburg.y100', @() nth(2, 2, @federpendel, o));
R = t(R, 'mech.graz.periode.lin', @() 2*pi/1.2);
R = t(R, 'mech.graz.periode.agm', @() arrayfun(@periodeagm, [10 45 90 150 170]));
R = t(R, 'mech.graz.periode.ode45', @() arrayfun(@(g) periodeode(g, o), [45 170]));

% ---- C. Balken ----
R = t(R, 'mech.mitbeam.lager', @() teil(balken(), 1:3));
R = t(R, 'mech.mitbeam.c', @() teil(balken(), 4:5));
R = t(R, 'mech.mitbeam.ymitte', @() balkenmitte());

% ---- D. Gleichstromnetze ----
R = t(R, 'mech.pdx.p2', @() [1/3 -3/20 7/30; -1/12 3/20 -1/15; 1 0 -1] \ [36; -18; 36]);
R = t(R, 'mech.zcu.dc.knoten', @() [0.15 -0.1 -0.05; -0.1 0.145 -0.025; -0.05 -0.025 0.075] \ [5; 0; 2]);

% ---- E. Wechselstrom komplex ----
R = t(R, 'mech.zcu.ac.knoten.u', @() zcuknoten());
R = t(R, 'mech.zcu.ac.knoten.u3.betrag', @() abs(teil(zcuknoten(), 3)));
R = t(R, 'mech.zcu.ac.knoten.u3.phase', @() angle(teil(zcuknoten(), 3)) * 180/pi);
R = t(R, 'mech.zcu.ac.masche.i1', @() teil(zcumasche(), 1));
R = t(R, 'mech.zcu.ac.masche.i2', @() teil(zcumasche(), 2));
R = t(R, 'mech.zcu.ac.masche.uc', @() -10i * [1 -1] * zcumasche());
R = t(R, 'mech.utah.rlc.betrag', @() abs(utahrlc()));
R = t(R, 'mech.utah.rlc.phase', @() angle(utahrlc()) * 180/pi);
R = t(R, 'mech.utah.phasenschieber', @() [400*tand(50)/(2*pi*1000), tand(20)/(2*pi*1000*400)]);
R = t(R, 'mech.cooper.rlc.amplituden', @() cooperrlc());
R = t(R, 'mech.cooper.rlc.phase', @() -angle(cooperz()) / pi);
R = t(R, 'mech.cooper.rlc.f0', @() 1 / (2*pi*sqrt(10e-3 * 10e-9)));
R = t(R, 'mech.asee.yy.spannungen', @() 110/(15+6i) * [1; 5-2i; 10+8i]);
R = t(R, 'mech.asee.yy.leistung', @() aseeleistung());
R = t(R, 'mech.wiley.stroeme', @() nth(1, 4, @drehstrom, false));
R = t(R, 'mech.wiley.va', @() nth(2, 4, @drehstrom, false));
R = t(R, 'mech.wiley.komp.ia', @() teil(nth(1, 4, @drehstrom, true), 1));
R = t(R, 'mech.wiley.komp.s', @() [nth(3, 4, @drehstrom, true), nth(4, 4, @drehstrom, true)]);

% ---- F. Einschwingvorgänge ----
R = t(R, 'mech.purdue.rlc.amplitude', @() arrayfun(@(w) rlcmax(w, o), [1 2 4 10 20]));
R = t(R, 'mech.purdue.rlc.freqresp', @() abs(squeeze(freqresp(tf(10, [1 2 4]), [1 2 4 10 20]))));
R = t(R, 'mech.brown.rc.u06', @() ende1(@(t, u) (12 - u)/0.6, [0 0.6], 0, o));
R = t(R, 'mech.unibw.wurzel', @() ab2(@(t, x) -10*sqrt(x), [0 0.2 0.3], 4, o));

% ---- G. Physik ----
R = t(R, 'mech.chapra.v', @() ab2(@(t, v) 9.81 - 0.25/68.1*v^2, 0:2:12, 0, o));
R = t(R, 'mech.chapra.vterm', @() sqrt(9.81*68.1/0.25));
R = t(R, 'mech.sat.energie', @() teil(orbit(1, 1, 1.1, 10, o), 1));
R = t(R, 'mech.sat.periode', @() teil(orbit(1, 1, 1.1, 10, o), 2));
R = t(R, 'mech.cornell.kepler.h', @() kepler(o));
R = t(R, 'mech.cornell.steif', @() ende1(@(t, y) -1e4*(y - sin(t)) + cos(t), [0 2], 0, odeset('RelTol', 1e-6, 'AbsTol', 1e-9), @ode15s));
R = t(R, 'mech.mit1607.a.periode', @() teil(orbit(11472, 10, 20, 1, o), 2));
R = t(R, 'mech.heat.u15', @() waermeleitung());
R = t(R, 'mech.bvp.fd', @() randwertfd());

% ---- H. Verfahrenstechnik ----
R = t(R, 'mech.cstr.eig', @() eig([-5 -0.3427; 47.68 2.785]));
R = t(R, 'mech.batch.ca5', @() ende1(@(t, c) [-c(1) + 0.5*c(2); c(1) - 0.5*c(2)], [0 5], [1; 0], o));
R = t(R, 'mech.cstrp.stationaer', @() ende1(@(t, c) 20/100*(2 - c) - 0.1*c, [0 100], 0, o));
R = t(R, 'mech.tank.zeit', @() ende1(@(h, tt) -400/(0.6*sqrt(2*9.81*h)), [2 0.5], 0, o));
end

% ================= lokale Hilfsfunktionen =================

function v = feld(s, name)
v = s.(name);
end

function v = teil(x, k)
v = x(k);
end

function v = ende1(f, tspan, y0, o, loeser)
% erste Komponente am Ende der Integration
if nargin < 5, loeser = @ode45; end
[~, y] = loeser(f, tspan, y0, o);
v = y(end, 1);
end

function v = ab2(f, tspan, y0, o)
% Lösung zu den Zeiten tspan(2:end)
[~, y] = ode45(f, tspan, y0, o);
v = y(2:end, 1);
end

function P = motorpos()
J = 3.2284e-6; b = 3.5077e-6; K = 0.0274; Rw = 4; L = 2.75e-6;
d = conv([J b], [L Rw]); d(3) = d(3) + K^2;
P = tf(K, [d 0]);
end

function v = dampslow(G)
% langsamstes Polpaar: [zeta wn Zeitkonstante]
[wn, z] = damp(G);
[wn, i] = sort(wn); z = z(i);
v = [z(1) wn(1) 1/(z(1)*wn(1))];
end

function [Pp, Pc] = pendel()
M = 0.5; m = 0.2; b = 0.1; I = 0.006; g = 9.8; l = 0.3;
q = (M + m)*(I + m*l^2) - (m*l)^2;
Pp = tf([m*l/q 0], [1, b*(I + m*l^2)/q, -(M + m)*m*g*l/q, -b*m*g*l/q]);
Pc = tf([(I + m*l^2)/q, 0, -m*g*l/q], [1, b*(I + m*l^2)/q, -(M + m)*m*g*l/q, -b*m*g*l/q, 0]);
end

function G1 = federung()
m1 = 2500; m2 = 320; k1 = 80000; k2 = 500000; b1 = 350; b2 = 15020;
den = conv([m1 b1 k1], [m2 b1+b2 k1+k2]) - [0 0 conv([b1 k1], [b1 k1])];
G1 = tf([m1+m2 b2 k2], den);
end

function V = modensort(A)
[V, D] = eig(A);
[~, i] = sort(real(diag(D)));
V = real(V(:, i));
end

function [y10, y100] = federpendel(o)
[~, y] = ode45(@(t, y) [y(2); -0.1*y(2) - y(1)], [0 10 100], [0; 1], o);
y10 = y(2, 1); y100 = y(3, 1);
end

function T = periodeagm(grad)
% T = 4/omega*K(k), K = pi/(2*AGM(1, sqrt(1-k^2)))
k = sin(grad*pi/360); a = 1; b = sqrt(1 - k^2);
while abs(a - b) > 1e-15*a
    an = (a + b)/2; b = sqrt(a*b); a = an;
end
T = 4/1.2 * pi/(2*a);
end

function T = periodeode(grad, o)
[tt, y] = ode45(@(t, y) [y(2); -1.44*sin(y(1))], linspace(0, 4, 4001), [grad*pi/180; 0], o);
T = 4*nulldurchgang(tt, y(:, 1), -1, 0);
end

function tn = nulldurchgang(tt, y, richtung, tmin)
% erster Vorzeichenwechsel nach tmin, linear interpoliert
tn = NaN;
for k = 2:numel(tt)
    if tt(k-1) >= tmin && richtung*y(k-1) < 0 && richtung*y(k) >= 0
        tn = tt(k-1) - y(k-1)*(tt(k) - tt(k-1))/(y(k) - y(k-1));
        return
    end
end
end

function x = balken()
% [Ra Rb Rc c1 c2] aus EI*y = Ra x^3/6 + Rb<x-7.5>^3/6 + w x^4/24 + c1 x + c2, w = -10
A = [1 1 1 0 0; 0 7.5 15 0 0; 0 0 0 0 1; 7.5^3/6 0 0 7.5 1; 15^3/6 7.5^3/6 0 15 1];
b = [150; 10*15*7.5; 0; 10*7.5^4/24; 10*15^4/24];
x = A \ b;
end

function v = balkenmitte()
r = balken(); x = 15/4;
v = r(1)*x^3/6 - 10*x^4/24 + r(4)*x + r(5);
end

function U = zcuknoten()
Y = [0.05-0.0225i, 0.025i, -0.0025i; 0.025i, 0.01-0.0375i, 0.0125i; -0.0025i, 0.0125i, 0.02-0.01i];
U = Y \ [0.4*exp(1i*15*pi/180); 0; 0];
end

function I = zcumasche()
Z = [10-7.5i, -6+5i; -6+5i, 16+3i];
I = Z \ [5; -2*exp(1i*75*pi/180)];
end

function v = utahrlc()
% Reihen-RLC 2 kHz: [I UR UL UC]
w = 2*pi*2000; zr = 500; zl = 1i*w*80e-3; zc = -1i/(w*0.4e-6);
i = 6/(zr + zl + zc);
v = [i, i*zr, i*zl, i*zc];
end

function z = cooperz()
w = 2*pi*10e3;
z = 1000 + 1i*(w*10e-3 - 1/(w*10e-9));
end

function v = cooperrlc()
w = 2*pi*10e3; i = 10/abs(cooperz());
v = [i, i*1000, i/(w*10e-9), i*w*10e-3];
end

function v = aseeleistung()
i = 110/(15+6i);
sl = 3*i*(10+8i)*conj(i);
v = [abs(sl), angle(sl)*180/pi, 3*110*abs(conj(i)), cos(angle(sl))];
end

function [I, Va, SL, SC] = drehstrom(komp)
% Knotengleichungen: Lastklemmen a, b, c und freier Sternpunkt; 120 V eff, 60 Hz
w = 2*pi*60;
vp = 120*exp(1i*[0 -120 120]*pi/180);
zl = 0.6 + 1i*w*3.1835e-3;
z = [16 + 1i*w*29.18e-3, 14 + 1i*w*23.87e-3, 17 + 1i*w*21.22e-3];
cp = [1 2 3]; cq = [2 3 1]; cc = [29.62e-6 23.48e-6 21.34e-6];
Y = zeros(4); b = zeros(4, 1);
for k = 1:3
    Y(k, k) = Y(k, k) + 1/zl + 1/z(k); b(k) = vp(k)/zl;
    Y(k, 4) = Y(k, 4) - 1/z(k); Y(4, k) = Y(4, k) - 1/z(k); Y(4, 4) = Y(4, 4) + 1/z(k);
end
if komp
    for m = 1:3
        yc = 1i*w*cc(m); p = cp(m); q = cq(m);
        Y(p, p) = Y(p, p) + yc; Y(q, q) = Y(q, q) + yc; Y(p, q) = Y(p, q) - yc; Y(q, p) = Y(q, p) - yc;
    end
end
v = Y \ b;
I = (vp(:) - v(1:3))/zl;
Va = v(1);
SL = 0; SC = 0;
for k = 1:3
    u = v(k) - v(4); SL = SL + u*conj(u/z(k));
end
if komp
    for m = 1:3
        u = v(cp(m)) - v(cq(m)); SC = SC + u*conj(u*1i*w*cc(m));
    end
end
end

function m = rlcmax(om, o)
[tt, y] = ode45(@(t, q) [q(2); 10*cos(om*t) - 2*q(2) - 4*q(1)], linspace(0, 30, 30001), [0; 0], o);
m = max(abs(y(tt >= 10, 1)));
end

function v = orbit(mu, r0, v0, tende, o)
% [Energie am Ende, Umlaufzeit] einer Kepler-Bahn mit Start (r0, 0), Geschwindigkeit (0, v0)
f = @(t, s) [s(3); s(4); -mu*s(1)/norm(s(1:2))^3; -mu*s(2)/norm(s(1:2))^3];
[tt, y] = ode45(f, linspace(0, tende, 10001), [r0; 0; 0; v0], o);
e = (y(end, 3)^2 + y(end, 4)^2)/2 - mu/norm(y(end, 1:2));
halb = nulldurchgang(tt, y(:, 2), -1, 0);
v = [e, nulldurchgang(tt, y(:, 2), 1, halb)];
end

function H = kepler(o)
al = 0.01;
f = @(t, s) [s(3); s(4); -(1/norm(s(1:2))^3 + 1.5*al/norm(s(1:2))^5)*s(1:2)];
[~, y] = ode45(f, [0 100], [0.4; 0; 0; 2], o);
r = norm(y(end, 1:2));
H = (y(end, 3)^2 + y(end, 4)^2)/2 - 1/r - al/(2*r^3);
end

function v = waermeleitung()
% explizites FD-Verfahren, k = 1/9, nx = 21, dt = 0.01, Ränder aus 3 sin(3x) e^-t
k = 1/9; dt = 0.01;
x = linspace(0, 3, 21); dx = x(2) - x(1);
u = 3*sin(3*x);
for n = 1:100
    neu = u;
    for i = 2:20
        neu(i) = u(i) + k*dt/dx^2*(u(i-1) - 2*u(i) + u(i+1));
    end
    neu(1) = 0; neu(21) = 3*sin(9)*exp(-n*dt);
    u = neu;
end
v = u(11);
end

function T = randwertfd()
n = 8;   % innere Punkte von 10
A = diag(-2*ones(n, 1)) + diag(ones(n-1, 1), 1) + diag(ones(n-1, 1), -1);
b = zeros(n, 1); b(1) = -100; b(n) = -200;
T = [100; A \ b; 200];
end
