function matlab_vergleich(datei)
% MATLAB_VERGLEICH  Rechnet Vergleichsaufgaben für MatPerfekt und schreibt die Ergebnisse als JSON.
%
%   matlab_vergleich            schreibt matlab_ergebnisse.json neben diese Datei
%   matlab_vergleich(datei)     schreibt in die angegebene Datei
%
% Jede Aufgabe hat eine Kennung (z. B. 'la.inv.a3'). Dieselben Kennungen rechnet MatPerfekt in
% dotnet/MatPerfekt.Tests/MatlabVergleichTests.cs und vergleicht mit Toleranzen. Schlägt eine Aufgabe
% hier fehl (fehlende Toolbox, Fehlermeldung), steht der Fehlertext in der Datei und die Aufgabe wird
% nicht verglichen.
%
% Benötigt: MATLAB mit Control System Toolbox. Läuft auch in GNU Octave mit dem Paket control
% (pkg load control); dort fehlen einige Funktionen (pidtune, stepinfo, ...).
%
% Polynome von Übertragungsfunktionen werden normiert verglichen: führende Nullen weg, Nenner mit
% führendem Koeffizienten 1. Zustandsraummodelle über ihre Übertragungsfunktion, weil die
% Realisierung nicht eindeutig ist.

if nargin < 1
    datei = fullfile(fileparts(mfilename('fullpath')), 'matlab_ergebnisse.json');
end
if exist('OCTAVE_VERSION', 'builtin')
    pkg load control
end

R = cell(0, 3);   % {Kennung, Wert, Fehlertext}

%% ---------------- Lineare Algebra ----------------
A3 = [4 -2 1; 3 6 -4; 2 1 8];
b3 = [12; -25; 32];
R42 = [1 2; 3 4; 5 6; 7 8];
W = [1 8 15 67; 7 14 16 3];
S3 = [4 1 2; 1 5 3; 2 3 6];
N3 = [1 0 1; 0 1 0; 1 0 1];
J3 = [2 1 0; 0 2 1; 0 0 2];
Ac = [0 1; -2 -3];
H6 = hilb(6);
M4 = magic(4);

R = t(R, 'la.inv.a3', @() inv(A3));
R = t(R, 'la.inv.hilb6', @() inv(H6));
R = t(R, 'la.inv.cond', @() inv([4.1 2.8; 9.671 6.608]));
R = t(R, 'la.det.a3', @() det(A3));
R = t(R, 'la.det.magic4', @() det(M4));
R = t(R, 'la.det.hilb6', @() det(H6));
R = t(R, 'la.mldivide.a3', @() A3 \ b3);
R = t(R, 'la.mldivide.lsq', @() R42 \ [1; 2; 3; 5]);
R = t(R, 'la.mldivide.wide', @() W \ [1; 1]);
R = t(R, 'la.mldivide.matrix', @() A3 \ eye(3));
R = t(R, 'la.mrdivide', @() [1 2 3] / A3);
R = t(R, 'la.pinv.r42', @() pinv(R42));
R = t(R, 'la.pinv.magic4', @() pinv(M4));
R = t(R, 'la.pinv.magic8', @() pinv(magic(8)) * (260 * ones(8, 1)));
R = t(R, 'la.rank.magic4', @() rank(M4));
R = t(R, 'la.rank.magic6', @() rank(magic(6)));
R = t(R, 'la.rank.hilb10', @() rank(hilb(10)));
R = t(R, 'la.rank.tol', @() rank(hilb(7), 1e-4));
R = t(R, 'la.trace.a3', @() trace(A3));
R = t(R, 'la.norm.2', @() norm(A3));
R = t(R, 'la.norm.1', @() norm(A3, 1));
R = t(R, 'la.norm.inf', @() norm(A3, Inf));
R = t(R, 'la.norm.fro', @() norm(A3, 'fro'));
R = t(R, 'la.norm.vec2', @() norm([1 -2 3]));
R = t(R, 'la.norm.vec1', @() norm([1 -2 3], 1));
R = t(R, 'la.norm.vecinf', @() norm([1 -2 3], Inf));
R = t(R, 'la.cond.a3', @() cond(A3));
R = t(R, 'la.cond.1', @() cond([1 0 -2; 3 4 6; -1 5 7], 1));
R = t(R, 'la.cond.hilb6', @() cond(H6));
R = t(R, 'la.rcond.a3', @() rcond(A3));
R = t(R, 'la.eig.a3', @() eig(A3));
R = t(R, 'la.eig.magic4', @() eig(M4));
R = t(R, 'la.eig.rot', @() eig([0 -1; 1 0]));
R = t(R, 'la.eig.defekt', @() eig(J3));
R = t(R, 'la.eig.unsym', @() eig([1 2 3; 4 5 6; 7 8 10]));
R = t(R, 'la.eigsym.werte', @() diag(nth(2, 2, @eig, S3)));
R = t(R, 'la.eigsym.vektoren', @() nth(1, 2, @eig, S3));
R = t(R, 'la.expm.ac', @() expm(Ac));
R = t(R, 'la.expm.defekt', @() expm(J3));
R = t(R, 'la.expm.moler', @() expm([-49 24; -64 31]));
R = t(R, 'la.expm.gross', @() expm(10 * A3 / norm(A3)));
R = t(R, 'la.svd.werte', @() svd(R42));
R = t(R, 'la.svd.s', @() nth(2, 3, @svd, R42));
R = t(R, 'la.svd.v', @() nth(3, 3, @svd, R42));
R = t(R, 'la.svd.u12', @() spalten(nth(1, 3, @svd, R42), 1:2));
R = t(R, 'la.svd.magic6', @() svd(magic(6)));
R = t(R, 'la.qr.r', @() nth(2, 2, @qr, magic(5)));
R = t(R, 'la.qr.q', @() nth(1, 2, @qr, magic(5)));
R = t(R, 'la.chol.s3', @() chol(S3));
R = t(R, 'la.chol.pascal5', @() chol(pascal(5)));
R = t(R, 'la.lu.l', @() nth(1, 3, @lu, [10 -7 0; -3 2 6; 5 -1 5]));
R = t(R, 'la.lu.u', @() nth(2, 3, @lu, [10 -7 0; -3 2 6; 5 -1 5]));
R = t(R, 'la.lu.p', @() nth(3, 3, @lu, [10 -7 0; -3 2 6; 5 -1 5]));
R = t(R, 'la.null.ones3', @() null(ones(3)));
R = t(R, 'la.null.w', @() null(W));
R = t(R, 'la.null.hilb7', @() null(hilb(7), 1e-4));
R = t(R, 'la.orth.n3', @() orth(N3));
R = t(R, 'la.orth.a', @() orth([1 0 1; -1 -2 0; 0 1 -1]));
R = t(R, 'la.schur.diag', @() diag(nth(2, 2, @schur, [1 2 0; 0 3 1; 0 0 5] + 0.1 * ones(3))));
R = t(R, 'la.kron', @() kron([1 2; 3 4], [0 1; 1 0]));
R = t(R, 'la.dot', @() dot([1 2 3], [4 -5 6]));
R = t(R, 'la.cross', @() cross([1 2 3], [4 -5 6]));
R = t(R, 'la.sum.1', @() sum(M4, 1));
R = t(R, 'la.sum.2', @() sum(M4, 2));
R = t(R, 'la.prod.1', @() prod(A3, 1));
R = t(R, 'la.cumsum.1', @() cumsum(A3));
R = t(R, 'la.cumsum.2', @() cumsum(A3, 2));
R = t(R, 'la.cumprod.1', @() cumprod(A3));
R = t(R, 'la.max.1', @() max(A3, [], 1));
R = t(R, 'la.max.2', @() max(A3, [], 2));
R = t(R, 'la.min.1', @() min(A3, [], 1));
R = t(R, 'la.max.elem', @() max(A3, 2));
R = t(R, 'la.magic5', @() magic(5));
R = t(R, 'la.magic6', @() magic(6));
R = t(R, 'la.hilb4', @() hilb(4));
R = t(R, 'la.pascal5', @() pascal(5));
R = t(R, 'la.eps.1', @() eps(1));
R = t(R, 'la.eps.1000', @() eps(1000));

%% ---------------- Lyapunov, Riccati, LQR ----------------
Ad = [0.5 0.1; -0.2 0.3];
Ar = [-3 2; 1 1]; Br = [0; 1]; Cr = [1 -1];
A2 = [0 1; 0 0]; B2 = [0; 1];
R = t(R, 'ric.lyap', @() lyap(Ac, eye(2)));
R = t(R, 'ric.lyap.sylvester', @() lyap(Ac, [-4 0; 1 -5], [1 2; 3 4]));
R = t(R, 'ric.dlyap', @() dlyap(Ad, eye(2)));
R = t(R, 'ric.care.x', @() nth(1, 3, @care, Ar, Br, Cr' * Cr, 3));
R = t(R, 'ric.care.k', @() nth(3, 3, @care, Ar, Br, Cr' * Cr, 3));
R = t(R, 'ric.care.l', @() nth(2, 3, @care, Ar, Br, Cr' * Cr, 3));
R = t(R, 'ric.care.s', @() nth(1, 3, @care, Ar, Br, eye(2), 1, [0.1; 0.2]));
R = t(R, 'ric.dare.x', @() nth(1, 3, @dare, Ad, [1; 0.5], eye(2), 1));
R = t(R, 'ric.dare.k', @() nth(3, 3, @dare, Ad, [1; 0.5], eye(2), 1));
R = t(R, 'ric.lqr.k', @() nth(1, 3, @lqr, A2, B2, eye(2), 1));
R = t(R, 'ric.lqr.s', @() nth(2, 3, @lqr, A2, B2, eye(2), 1));
R = t(R, 'ric.lqr.p', @() nth(3, 3, @lqr, A2, B2, eye(2), 1));
R = t(R, 'ric.lqr.n', @() nth(1, 3, @lqr, Ar, Br, eye(2), 1, [0.1; 0.2]));
R = t(R, 'ric.lqr.sys', @() nth(1, 3, @lqr, ss(Ar, Br, Cr, 0), diag([2 1]), 0.5));
R = t(R, 'ric.dlqr.k', @() nth(1, 3, @dlqr, Ad, [1; 0.5], eye(2), 1));
R = t(R, 'ric.dlqr.s', @() nth(2, 3, @dlqr, Ad, [1; 0.5], eye(2), 1));
R = t(R, 'ric.ctrb', @() ctrb(Ar, Br));
R = t(R, 'ric.obsv', @() obsv(Ar, Cr));
R = t(R, 'ric.acker', @() acker(Ar, Br, [-2 -3]));
Ap = [0 1 0; 0 0 1; -6 -11 -6]; Bp = [0 0; 1 0; 0 1];
R = t(R, 'ric.place.siso', @() place(Ar, Br, [-2 -3]));
R = t(R, 'ric.place.komplex', @() place([0 1 0; 0 0 1; -1 -2 -3], [0; 0; 1], [-1+1i -1-1i -4]));
R = t(R, 'ric.place.mimo.pole', @() eig(Ap - Bp * place(Ap, Bp, [-2 -3 -4])));
R = t(R, 'ric.place.mimo.k', @() place(Ap, Bp, [-2 -3 -4]));
R = t(R, 'ric.lqe.l', @() nth(1, 3, @lqe, [-1 1; 0 -2], eye(2), [1 0], diag([1 2]), 0.5));
R = t(R, 'ric.lqe.p', @() nth(2, 3, @lqe, [-1 1; 0 -2], eye(2), [1 0], diag([1 2]), 0.5));
R = t(R, 'ric.lqe.e', @() nth(3, 3, @lqe, [-1 1; 0 -2], eye(2), [1 0], diag([1 2]), 0.5));
R = t(R, 'ric.dlqe.m', @() nth(1, 4, @dlqe, Ad, eye(2), [1 0], eye(2), 1));
R = t(R, 'ric.dlqe.p', @() nth(2, 4, @dlqe, Ad, eye(2), [1 0], eye(2), 1));
R = t(R, 'ric.dlqe.z', @() nth(3, 4, @dlqe, Ad, eye(2), [1 0], eye(2), 1));
R = t(R, 'ric.dlqe.e', @() nth(4, 4, @dlqe, Ad, eye(2), [1 0], eye(2), 1));
R = t(R, 'ric.gram.c', @() gram(ss(Ac, [0; 1], [1 0], 0), 'c'));
R = t(R, 'ric.gram.o', @() gram(ss(Ac, [0; 1], [1 0], 0), 'o'));
R = t(R, 'ric.gram.diskret', @() gram(ss(Ad, [1; 0.5], [1 0], 0, 0.1), 'c'));
R = t(R, 'ric.acker.komplex', @() acker([0 1 0; 0 0 1; -1 -2 -3], [0; 0; 1], [-1+1i -1-1i -4]));

%% ---------------- Polynome, Interpolation, Statistik ----------------
xi = [1 2 3 4 5]; yi = [12 16 31 10 6]; xq = [0 0.5 1.5 3.2 5.5 6];
xs = 0:0.5:4; ys = exp(-xs) .* cos(2 * xs);
Ast = [4 -5 1; 2 3 5; -9 1 7];
Anan = [1.77 -0.005 NaN -2.95; NaN 0.34 NaN 0.19];
R = t(R, 'poly.roots.3', @() roots([1 -6 11 -6]));
R = t(R, 'poly.roots.komplex', @() roots([1 0 0 0 -1]));
R = t(R, 'poly.roots.mehrfach', @() roots([1 -3 3 -1]));
R = t(R, 'poly.roots.nullen', @() roots([0 0 2 -4 0 0]));
R = t(R, 'poly.poly.a3', @() poly(A3));
R = t(R, 'poly.poly.wurzeln', @() poly([1 2 3]));
R = t(R, 'poly.conv', @() conv([1 2 3], [1 -1 4 2]));
R = t(R, 'poly.polyfit', @() polyfit(xs, ys, 3));
R = t(R, 'poly.polyval', @() polyval([3 -2 0 5], [-1 0 0.5 2]));
R = t(R, 'interp.linear', @() interp1(xi, yi, xq));
R = t(R, 'interp.extrap', @() interp1(xi, yi, xq, 'linear', 'extrap'));
R = t(R, 'interp.nearest', @() interp1(xi, yi, [1.2 2.5 3.7 4.5], 'nearest'));
R = t(R, 'interp.previous', @() interp1(xi, yi, [0.5 1.2 2.5 5 5.5], 'previous'));
R = t(R, 'interp.next', @() interp1(xi, yi, [0.5 1.2 2.5 5 5.5], 'next'));
R = t(R, 'interp.pchip', @() interp1(xi, yi, xq, 'pchip'));
R = t(R, 'interp.pchip.aussen', @() interp1(-3:3, 3 * (-3:3).^2, [-4 -2.5 -0.5 0.5 2.5 4], 'pchip', 27));
R = t(R, 'stat.trapz', @() trapz(xs, ys));
R = t(R, 'stat.trapz.dim2', @() trapz([1 2.5 7 10], [5.2 7.7 9.6 13.2; 4.8 7.0 10.5 14.5; 4.9 6.5 10.2 13.8], 2));
R = t(R, 'stat.mean', @() mean(Ast));
R = t(R, 'stat.mean.2', @() mean(Ast, 2));
R = t(R, 'stat.median', @() median([0 1 1; 2 3 2; 1 3 2; 4 2 2]));
R = t(R, 'stat.median.2', @() median([0 1 1; 2 3 2], 2));
R = t(R, 'stat.std', @() std(Ast));
R = t(R, 'stat.std.1', @() std(Ast, 1));
R = t(R, 'stat.std.dim2', @() std([6 4 23 -3; 9 -10 4 11; 2 8 -5 1], 0, 2));
R = t(R, 'stat.std.gewichte', @() std([1 5; 3 7; -9 2], [1 1 0.5]));
R = t(R, 'stat.var', @() var([4 -7 3; 1 4 -2; 10 7 9]));
R = t(R, 'stat.var.gewichte', @() var([5 -4 6; 2 3 9; -1 1 2], [0.5 0.25 0.25]));
R = t(R, 'stat.std.omitnan', @() std(Anan, 'omitnan'));
R = t(R, 'stat.median.omitnan', @() median(Anan, 'omitnan'));
R = t(R, 'stat.sum.omitnan', @() sum(Anan, 1, 'omitnan'));

%% ---------------- FFT, ode45 ----------------
xf = [1 2 3 4 5 -1 0.5];
f1 = @(t, y) -2 * y + 2 * cos(t) .* sin(2 * t);
vdp = @(t, y) [y(2); (1 - y(1)^2) * y(2) - y(1)];
genau = odeset('RelTol', 1e-10, 'AbsTol', 1e-12);
R = t(R, 'fft.ungerade', @() fft(xf));
R = t(R, 'fft.gerade', @() fft(xf(1:6)));
R = t(R, 'fft.auffuellen', @() fft(xf, 8));
R = t(R, 'fft.ifft', @() ifft(fft(xf) .* (1:7)));
R = t(R, 'fft.betrag', @() abs(fft(xf)));
R = t(R, 'fft.winkel', @() angle(fft(xf(1:6))));
R = t(R, 'ode.skalar.ende', @() letzte(nth(2, 2, @ode45, f1, [0 3], -5, genau)));
R = t(R, 'ode.vdp.ende', @() letzte(nth(2, 2, @ode45, vdp, [0 20], [2; 0], genau)));
R = t(R, 'ode.vdp.standard.ende', @() letzte(nth(2, 2, @ode45, vdp, [0 20], [2; 0])));
R = t(R, 'ode.vdp.standard.t10', @() spalten(nth(1, 2, @ode45, vdp, [0 20], [2; 0])', 1:10));
R = t(R, 'ode.vdp.standard.anzahl', @() numel(nth(1, 2, @ode45, vdp, [0 20], [2; 0])));

%% ---------------- ode23, ode23s, ode15s ----------------
rob = @(t, y) [-0.04 * y(1) + 1e4 * y(2) * y(3); 0.04 * y(1) - 1e4 * y(2) * y(3) - 3e7 * y(2)^2; 3e7 * y(2)^2];
vdp10 = @(t, y) [y(2); 10 * (1 - y(1)^2) * y(2) - y(1)];
steif = odeset('RelTol', 1e-6, 'AbsTol', 1e-10);
R = t(R, 'ode23.skalar.ende', @() letzte(nth(2, 2, @ode23, f1, [0 3], -5, genau)));
R = t(R, 'ode23.vdp.ende', @() letzte(nth(2, 2, @ode23, vdp, [0 20], [2; 0], genau)));
R = t(R, 'ode23.vdp.standard.t10', @() spalten(nth(1, 2, @ode23, vdp, [0 20], [2; 0])', 1:10));
R = t(R, 'ode23.vdp.standard.anzahl', @() numel(nth(1, 2, @ode23, vdp, [0 20], [2; 0])));
R = t(R, 'ode23s.robertson.ende', @() letzte(nth(2, 2, @ode23s, rob, [0 40], [1; 0; 0], steif)));
R = t(R, 'ode23s.vdp10.ende', @() letzte(nth(2, 2, @ode23s, vdp10, [0 20], [2; 0], steif)));
R = t(R, 'ode23s.robertson.standard.anzahl', @() numel(nth(1, 2, @ode23s, rob, [0 40], [1; 0; 0])));
R = t(R, 'ode15s.robertson.ende', @() letzte(nth(2, 2, @ode15s, rob, [0 40], [1; 0; 0], steif)));
R = t(R, 'ode15s.vdp10.ende', @() letzte(nth(2, 2, @ode15s, vdp10, [0 20], [2; 0], steif)));
R = t(R, 'ode15s.robertson.standard.anzahl', @() numel(nth(1, 2, @ode15s, rob, [0 40], [1; 0; 0])));

%% ---------------- Übertragungsfunktionen ----------------
s = tf('s');
G1 = tf(4, [1 2 10]);
G2 = tf([1 3], [1 4 6 4]);
G3 = zpk(-1, [-2 -3 -5], 10);
G4 = tf(1, [1 2 1 0]);
G5 = tf(50, [1 9 30 40]);
Gt = mitTotzeit(tf(2, [1 1]), 0.5);   % Octave kennt InputDelay nicht: dann scheitern nur diese Aufgaben
P = ss([0 1; -5 -2], [0; 1], [1 0], 0);
H1 = tf(1, [1 1]);

R = t(R, 'tf.produkt.num', @() tfnum(G1 * G2));
R = t(R, 'tf.produkt.den', @() tfden(G1 * G2));
R = t(R, 'tf.summe.num', @() tfnum(G1 + G2));
R = t(R, 'tf.summe.den', @() tfden(G1 + G2));
R = t(R, 'tf.differenz.num', @() tfnum(G1 - H1));
R = t(R, 'tf.differenz.den', @() tfden(G1 - H1));
R = t(R, 'tf.quotient.num', @() tfnum(G1 / H1));
R = t(R, 'tf.quotient.den', @() tfden(G1 / H1));
R = t(R, 'tf.s.num', @() tfnum((s + 2) / (s^2 + 3 * s + 1)));
R = t(R, 'tf.s.den', @() tfden((s + 2) / (s^2 + 3 * s + 1)));
R = t(R, 'tf.feedback.num', @() tfnum(feedback(G1, 1)));
R = t(R, 'tf.feedback.den', @() tfden(feedback(G1, 1)));
R = t(R, 'tf.feedback.h.num', @() tfnum(feedback(G2, H1)));
R = t(R, 'tf.feedback.h.den', @() tfden(feedback(G2, H1)));
R = t(R, 'tf.feedback.mit.num', @() tfnum(feedback(G1, 0.1, +1)));
R = t(R, 'tf.feedback.mit.den', @() tfden(feedback(G1, 0.1, +1)));
R = t(R, 'tf.zpk.num', @() tfnum(G3));
R = t(R, 'tf.zpk.den', @() tfden(G3));
R = t(R, 'tf.ss.num', @() tfnum(P));
R = t(R, 'tf.ss.den', @() tfden(P));
R = t(R, 'tf.ss2.pole', @() eig(ssA(G2)));
R = t(R, 'tf.minreal.num', @() tfnum(minreal(tf([1 3 2], [1 4 5 2]))));
R = t(R, 'tf.minreal.den', @() tfden(minreal(tf([1 3 2], [1 4 5 2]))));
R = t(R, 'tf.pole.g2', @() pole(G2));
R = t(R, 'tf.pole.ss', @() pole(P));
R = t(R, 'tf.zero.g2', @() zero(G2));
R = t(R, 'tf.zero.g3', @() zero(G3));
R = t(R, 'tf.zero.ss', @() zero(ss([-1 0; 0 -2], [1; 1], [1 1], 1)));
R = t(R, 'tf.dcgain.g1', @() dcgain(G1));
R = t(R, 'tf.dcgain.g3', @() dcgain(G3));
R = t(R, 'tf.dcgain.ss', @() dcgain(P));
R = t(R, 'tf.dcgain.diskret', @() dcgain(c2d(G1, 0.1)));
R = t(R, 'tf.damp.wn', @() nth(1, 2, @damp, G2));
R = t(R, 'tf.damp.zeta', @() nth(2, 2, @damp, G2));
R = t(R, 'tf.isstable.g1', @() isstable(G1));
R = t(R, 'tf.isstable.instabil', @() isstable(tf(1, [1 -1 2])));
R = t(R, 'tf.pidstd.num', @() tfnum(tf(pidstd(2, 3, 0.5, 10))));
R = t(R, 'tf.pidstd.den', @() tfden(tf(pidstd(2, 3, 0.5, 10))));
R = t(R, 'tf.pade.num', @() tfnum(pade(Gt, 3)));
R = t(R, 'tf.pade.den', @() tfden(pade(Gt, 3)));

%% ---------------- Zeitdiskret ----------------
R = t(R, 'c2d.zoh.num', @() tfnum(c2d(G1, 0.1)));
R = t(R, 'c2d.zoh.den', @() tfden(c2d(G1, 0.1)));
R = t(R, 'c2d.tustin.num', @() tfnum(c2d(G1, 0.1, 'tustin')));
R = t(R, 'c2d.tustin.den', @() tfden(c2d(G1, 0.1, 'tustin')));
R = t(R, 'c2d.zoh.g2.num', @() tfnum(c2d(G2, 0.5)));
R = t(R, 'c2d.zoh.g2.den', @() tfden(c2d(G2, 0.5)));
R = t(R, 'c2d.ss.num', @() tfnum(c2d(P, 0.2)));
R = t(R, 'c2d.ss.den', @() tfden(c2d(P, 0.2)));
R = t(R, 'c2d.pole', @() pole(c2d(G2, 0.5)));

%% ---------------- Zeitantworten ----------------
tz = (0:60) * 0.1;   % wie k*0.1 in C#, bitgleich
ul = sin(2 * tz);
ur = double(mod(0:60, 20) < 10);
R = t(R, 'step.g1', @() step(G1, tz));
R = t(R, 'step.g2', @() step(G2, tz));
R = t(R, 'step.g3', @() step(G3, tz));
R = t(R, 'step.ss', @() step(P, tz));
R = t(R, 'step.totzeit', @() step(Gt, tz));
R = t(R, 'step.diskret', @() step(c2d(G1, 0.1), 0:0.1:3));
R = t(R, 'impulse.g1', @() impulse(G1, tz));
R = t(R, 'impulse.g2', @() impulse(G2, tz));
R = t(R, 'lsim.sinus', @() lsim(G1, ul, tz));
R = t(R, 'lsim.rechteck', @() lsim(G2, ur, tz));
R = t(R, 'lsim.rampe', @() lsim(tf(1, [1 0]), tz, tz));
R = t(R, 'lsim.rampe.zoh', @() lsim(tf(1, [1 0]), tz, tz, 'zoh'));
R = t(R, 'stepinfo.g1.risetime', @() getfield(stepinfo(G1), 'RiseTime'));
R = t(R, 'stepinfo.g1.settlingtime', @() getfield(stepinfo(G1), 'SettlingTime'));
R = t(R, 'stepinfo.g1.overshoot', @() getfield(stepinfo(G1), 'Overshoot'));
R = t(R, 'stepinfo.g1.peak', @() getfield(stepinfo(G1), 'Peak'));
R = t(R, 'stepinfo.g1.peaktime', @() getfield(stepinfo(G1), 'PeakTime'));
R = t(R, 'stepinfo.g3.risetime', @() getfield(stepinfo(G3), 'RiseTime'));
R = t(R, 'stepinfo.g3.settlingtime', @() getfield(stepinfo(G3), 'SettlingTime'));
R = t(R, 'stepinfo.g3.overshoot', @() getfield(stepinfo(G3), 'Overshoot'));

%% ---------------- Frequenzgang und Reserven ----------------
w = logspace(-1, 2, 25);
R = t(R, 'bode.g1.betrag', @() nth(1, 2, @bode, G1, w));
R = t(R, 'bode.g1.phase', @() nth(2, 2, @bode, G1, w));
R = t(R, 'bode.g4.betrag', @() nth(1, 2, @bode, G4, w));
R = t(R, 'bode.g4.phase', @() nth(2, 2, @bode, G4, w));
R = t(R, 'bode.g3.phase', @() nth(2, 2, @bode, G3, w));
R = t(R, 'bode.totzeit.betrag', @() nth(1, 2, @bode, Gt, w));
R = t(R, 'bode.totzeit.phase', @() nth(2, 2, @bode, Gt, w));
R = t(R, 'freqresp.g2', @() freqresp(G2, w));
R = t(R, 'freqresp.diskret', @() freqresp(c2d(G1, 0.1), [0.1 1 5 20]));
R = t(R, 'margin.g4', @() margen(G4));
R = t(R, 'margin.g5', @() margen(G5));
R = t(R, 'margin.totzeit', @() margen(Gt));
R = t(R, 'margin.g1', @() margen(G1));

Lm = tf([10 4], conv([1 0.2 1], [1 1 0]));   % mehrere Durchtritte
for name = {'g4', 'g5', 'totzeit', 'mehrfach'}
    switch name{1}
        case 'g4', Gx = G4;
        case 'g5', Gx = G5;
        case 'totzeit', Gx = Gt;
        otherwise, Gx = Lm;
    end
    for f = {'GainMargin', 'GMFrequency', 'PhaseMargin', 'PMFrequency', 'DelayMargin', 'Stable'}
        R = t(R, ['allmargin.' name{1} '.' lower(f{1})], @() getfield(allmargin(Gx), f{1}));
    end
end
R = t(R, 'bandwidth.pt1', @() bandwidth(tf(1, [1 1])));
R = t(R, 'bandwidth.g1', @() bandwidth(G1));
R = t(R, 'bandwidth.g3', @() bandwidth(G3));
R = t(R, 'bandwidth.6db', @() bandwidth(tf(1, [1 0.8 1]), -6));
R = t(R, 'bandwidth.integrator', @() bandwidth(G4));
R = t(R, 'bandwidth.diskret', @() bandwidth(c2d(G1, 0.1)));

%% ---------------- Reglerentwurf ----------------
R = t(R, 'pidtune.g2.pi', @() pidwerte(pidtune(G2, 'PI')));
R = t(R, 'pidtune.g2.pi.wc', @() pidwerte(pidtune(G2, 'PI', 1)));
R = t(R, 'pidtune.g5.pid', @() pidwerte(pidtune(G5, 'PID')));
R = t(R, 'pidtune.g5.pidf', @() pidwerte(pidtune(G5, 'PIDF', 3)));

%% ---------------- Systemidentifikation (System Identification Toolbox) ----------------
% Daten aus ident_daten.m (eingecheckt), Anfangsbedingungen null wie in MatPerfekt
if ~exist('OCTAVE_VERSION', 'builtin')
    ordner = fileparts(mfilename('fullpath'));
    dA = readmatrix(fullfile(ordner, 'ident_armax.csv')); za = iddata(dA(:, 2), dA(:, 1), 1);
    dB = readmatrix(fullfile(ordner, 'ident_bj.csv')); zb = iddata(dB(:, 2), dB(:, 1), 1);
    dK = readmatrix(fullfile(ordner, 'ident_kont.csv')); zk = iddata(dK(:, 3), dK(:, 2), 0.1);
    mArx = arx(za, [2 2 1], arxOptions('InitialCondition', 'zero'));
    R = t(R, 'id.arx.221', @() [mArx.A mArx.B]);
    R = t(R, 'id.arx.221.std', @() sqrt(diag(getcov(mArx)))');
    R = t(R, 'id.arx.221.fit', @() mArx.Report.Fit.FitPercent);
    R = t(R, 'id.arx.221.mse', @() mArx.Report.Fit.MSE);
    R = t(R, 'id.arx.221.fpe', @() fpe(mArx));
    R = t(R, 'id.arx.221.aic', @() aic(mArx, 'AIC'));
    R = t(R, 'id.arx.221.noisevariance', @() mArx.NoiseVariance);
    mArmax = armax(za, [2 2 2 1], armaxOptions('InitialCondition', 'zero'));
    R = t(R, 'id.armax.2221', @() [mArmax.A mArmax.B mArmax.C]);
    R = t(R, 'id.armax.2221.std', @() sqrt(diag(getcov(mArmax)))');
    R = t(R, 'id.armax.2221.fit', @() mArmax.Report.Fit.FitPercent);
    mOe = oe(zb, [2 2 1], oeOptions('InitialCondition', 'zero'));
    R = t(R, 'id.oe.221', @() [mOe.B mOe.F]);
    R = t(R, 'id.oe.221.fit', @() mOe.Report.Fit.FitPercent);
    mBj = bj(zb, [2 1 1 2 1], bjOptions('InitialCondition', 'zero'));
    R = t(R, 'id.bj.21121', @() [mBj.B mBj.C mBj.D mBj.F]);
    R = t(R, 'id.bj.21121.mse', @() mBj.Report.Fit.MSE);
    mFir = impulseest(za, 20, 0, impulseestOptions('RegularizationKernel', 'none', 'PW', 0));
    R = t(R, 'id.impulseest.20', @() mFir.Numerator);
    R = t(R, 'id.spa.30', @() squeeze(freqresp(spa(za, 30, [0.1 0.5 1 2]), [0.1 0.5 1 2])));
    R = t(R, 'id.n4sid.2', @() squeeze(freqresp(n4sid(za, 2, 'Feedthrough', 0), [0.1 0.5 1 2])));
    R = t(R, 'id.predict.armax.5', @() auswahl(getfield(predict(mArmax, za, 5, predictOptions('InitialCondition', 'z')), 'OutputData'), [10 50 100 500 1000]));
    R = t(R, 'id.compare.oe', @() nth(2, 3, @compare, zb, mOe, compareOptions('InitialCondition', 'z')));
    R = t(R, 'id.compare.armax.1', @() nth(2, 3, @compare, za, mArmax, 1, compareOptions('InitialCondition', 'z')));
    R = t(R, 'id.rarx.221', @() rarxEnde(za));
    R = t(R, 'id.tfest.kont', @() tfAlle(tfest(zk, 2, 0, tfestOptions('InitialCondition', 'zero'))));
    R = t(R, 'id.ssest.kont.pole', @() pole(ssest(zk, 2, 'DisturbanceModel', 'none', ssestOptions('InitialState', 'zero'))));
    R = t(R, 'id.procest.p2u', @() pwerte(procest(zk, 'P2U', procestOptions('DisturbanceModel', 'none', 'InitialCondition', 'zero'))));
    R = t(R, 'id.d2c.zoh', @() tfAlle(d2c(tf([0.1 0.05], [1 -1.2 0.4], 0.1))));
    R = t(R, 'id.d2c.tustin', @() tfAlle(d2c(tf([0.1 0.05], [1 -1.2 0.4], 0.1), 'tustin')));
    R = t(R, 'id.d2c.ss', @() tfAlle(d2c(ss([0.9 0.1; -0.2 0.7], [0; 1], [1 0], 0, 0.5))));
end
%% ---------------- Zustandsschätzung: kalman, estim, lqg ----------------
sK = ss([-1 1; 0 -2], [1 0.5; 0 1], [1 0], [0 0]);           % Eingänge [u w]
sKh = ss([-1 1; 0 -2], [1 0.5; 0 1], [1 0], [0 0.2]);        % Rauschen auch am Ausgang (H)
sD = ss([0.9 0.1; 0 0.8], [1 0.5; 0 1], [1 0], [0 0], 0.1);
sDh = ss([0.9 0.1; 0 0.8], [1 0.5; 0 1], [1 0], [0 0.2], 0.1);
s2 = ss([-1 1; 0 -2], [1 0.5; 0 1], [1 0; 0 1], zeros(2));   % zwei Messungen
R = t(R, 'est.kalman.kont.l', @() nth(2, 3, @kalman, sK, 2, 0.5));
R = t(R, 'est.kalman.kont.p', @() nth(3, 3, @kalman, sK, 2, 0.5));
R = t(R, 'est.kalman.kont.kest', @() ssAlle(nth(1, 3, @kalman, sK, 2, 0.5)));
R = t(R, 'est.kalman.kont.nh.l', @() nth(2, 3, @kalman, sKh, 2, 0.5, 0.3));
R = t(R, 'est.kalman.kont.nh.kest', @() ssAlle(nth(1, 3, @kalman, sKh, 2, 0.5, 0.3)));
R = t(R, 'est.kalman.mimo.l', @() nth(2, 3, @kalman, s2, 2, diag([0.5 0.2])));
R = t(R, 'est.kalman.disk.l', @() nth(2, 5, @kalman, sD, 2, 0.5));
R = t(R, 'est.kalman.disk.p', @() nth(3, 5, @kalman, sD, 2, 0.5));
R = t(R, 'est.kalman.disk.m', @() nth(4, 5, @kalman, sD, 2, 0.5));
R = t(R, 'est.kalman.disk.z', @() nth(5, 5, @kalman, sD, 2, 0.5));
R = t(R, 'est.kalman.disk.kest', @() ssAlle(nth(1, 5, @kalman, sD, 2, 0.5)));
R = t(R, 'est.kalman.disk.delayed', @() ssAlle(nth(1, 5, @kalman, sD, 2, 0.5, 0, 'delayed')));
R = t(R, 'est.kalman.disk.nh.l', @() nth(2, 5, @kalman, sDh, 2, 0.5, 0.3));
R = t(R, 'est.kalman.disk.nh.m', @() nth(4, 5, @kalman, sDh, 2, 0.5, 0.3));
R = t(R, 'est.kalman.disk.nh.z', @() nth(5, 5, @kalman, sDh, 2, 0.5, 0.3));
R = t(R, 'est.kalman.disk.nh.kest', @() ssAlle(nth(1, 5, @kalman, sDh, 2, 0.5, 0.3)));
R = t(R, 'est.estim.kont', @() ssAlle(estim(ss([-1 1; 0 -2], [0; 1], [1 0], 0), [3; 2])));
R = t(R, 'est.estim.disk', @() ssAlle(estim(ss([0.9 0.1; 0 0.8], [0; 1], [1 0], 0, 0.1), [0.5; 0.2])));
R = t(R, 'est.estim.known', @() ssAlle(estim(ss([-1 1; 0 -2], [1 0.5; 0 1], [1 0; 0 1], [0 0.1; 0 0]), [2; 1], 1, 1)));
R = t(R, 'est.lqg.kont', @() ssAlle(lqg(ss([-1 1; 0 -2], [0; 1], [1 0], 0), blkdiag(eye(2), 1), blkdiag(eye(2), 0.1))));
R = t(R, 'est.lqg.disk', @() ssAlle(lqg(ss([0.9 0.1; 0 0.8], [0; 1], [1 0], 0, 0.1), blkdiag(eye(2), 1), blkdiag(eye(2), 0.1))));
R = t(R, 'est.lqg.disk.current', @() ssAlle(lqg(ss([0.9 0.1; 0 0.8], [0; 1], [1 0], 0, 0.1), blkdiag(eye(2), 1), blkdiag(eye(2), 0.1), 'current')));
R = t(R, 'est.lsim.mimo', @() auswahl(lsim(ss([0.9 0.1; 0 0.8], [1 0; 0 1], [1 0; 1 1], [0 0; 0 0.5], 0.1), [sin((0:49)' / 4), cos((0:49)' / 7)], (0:49)' * 0.1), [1 2 10 25 50 51 60 75 100]));
R = t(R, 'est.ekf.jacobi', @() filterLauf('ekf', true));
R = t(R, 'est.ekf.numerisch', @() filterLauf('ekf', false));
R = t(R, 'est.ukf', @() filterLauf('ukf', false));
%% ---------------- Zustandsraum-Werkzeuge und Diskretisierung ----------------
% Realisierungen sind nicht eindeutig: Modalform über die sortierten Einträge von A (Blöcke [σ ω; −ω σ] in beliebiger
% Reihenfolge) und die Übertragungsfunktion, balreal über die Hankel-Singulärwerte und die Diagonale der Gramschen
Pz = ss([0 1; -2 -3], [0; 1], [1 0], 0);
Sm = ss([0 1 0; 0 0 1; -6 -8 -5], [0; 0; 1], [3 1 0], 0);
Snm = ss(diag([-1 -2 -3]), [1; 0; 1], [1 1 0], 0);
Gz = tf([1 3], conv(conv([1 1], [1 2]), [1 4]));
Sd = ss([0 1; -1 -0.4], [0; 1], [1 0], 0);
Gw = tf(1, [1 2 1]);
R = t(R, 'ssw.ss2ss', @() ssAlle(ss2ss(Pz, [1 1; 0 2])));
R = t(R, 'ssw.canon.modal.a', @() sort(reshape(ssdata(canon(Sm, 'modal')), 1, [])));
R = t(R, 'ssw.canon.modal.num', @() tfnum(canon(Sm, 'modal')));
R = t(R, 'ssw.canon.modal.den', @() tfden(canon(Sm, 'modal')));
R = t(R, 'ssw.canon.companion', @() ssAlle(canon(Sm, 'companion')));
R = t(R, 'ssw.minreal.ordnung', @() order(minreal(Snm)));
R = t(R, 'ssw.minreal.num', @() tfnum(minreal(Snm)));
R = t(R, 'ssw.minreal.den', @() tfden(minreal(Snm)));
R = t(R, 'ssw.balreal.g', @() nth(2, 2, @balreal, ss(Gz))');
R = t(R, 'ssw.balreal.wc', @() diag(gram(balreal(ss(Gz)), 'c'))');
R = t(R, 'ssw.balreal.wo', @() diag(gram(balreal(ss(Gz)), 'o'))');
R = t(R, 'ssw.hsvd', @() hsvd(Gz)');
R = t(R, 'ssw.balred.matchdc.num', @() tfnum(balred(Gz, 2)));
R = t(R, 'ssw.balred.matchdc.den', @() tfden(balred(Gz, 2)));
R = t(R, 'ssw.balred.truncate.num', @() tfnum(balred(Gz, 2, balredOptions('StateElimMethod', 'Truncate'))));
R = t(R, 'ssw.balred.truncate.den', @() tfden(balred(Gz, 2, balredOptions('StateElimMethod', 'Truncate'))));
R = t(R, 'ssw.initial.kont', @() auswahl(initial(Sd, [1; 0], (0:0.1:10)'), [1 2 11 51 101]));
R = t(R, 'ssw.initial.disk', @() auswahl(initial(c2d(Sd, 0.5), [1; -1], (0:0.5:10)'), [1 2 5 21]));
R = t(R, 'c2d.foh.num', @() tfnum(c2d(Gw, 0.1, 'foh')));
R = t(R, 'c2d.foh.den', @() tfden(c2d(Gw, 0.1, 'foh')));
R = t(R, 'c2d.foh.ss.num', @() tfnum(c2d(Pz, 0.2, 'foh')));
R = t(R, 'c2d.foh.ss.den', @() tfden(c2d(Pz, 0.2, 'foh')));
R = t(R, 'c2d.matched.num', @() tfnum(c2d(Gz, 0.1, 'matched')));
R = t(R, 'c2d.matched.den', @() tfden(c2d(Gz, 0.1, 'matched')));
R = t(R, 'c2d.matched.int.num', @() tfnum(c2d(tf(1, [1 1 0]), 0.1, 'matched')));
R = t(R, 'c2d.matched.int.den', @() tfden(c2d(tf(1, [1 1 0]), 0.1, 'matched')));
R = t(R, 'c2d.prewarp.num', @() tfnum(c2d(Gw, 0.1, c2dOptions('Method', 'tustin', 'PrewarpFrequency', 5))));
R = t(R, 'c2d.prewarp.den', @() tfden(c2d(Gw, 0.1, c2dOptions('Method', 'tustin', 'PrewarpFrequency', 5))));
R = t(R, 'd2d.zoh.num', @() tfnum(d2d(c2d(Gw, 0.1), 0.2)));
R = t(R, 'd2d.zoh.den', @() tfden(d2d(c2d(Gw, 0.1), 0.2)));
R = t(R, 'd2d.tustin.num', @() tfnum(d2d(c2d(Gw, 0.1, 'tustin'), 0.05, 'tustin')));
R = t(R, 'd2d.tustin.den', @() tfden(d2d(c2d(Gw, 0.1, 'tustin'), 0.05, 'tustin')));
%% ---------------- Mehrgrößensysteme ----------------
% Kanäle über minreal(tf(...)) verglichen, Verstärkungen spaltenweise
M1 = tf(2, [1 3]); M2 = tf([1 1], [1 2 5]); MH = tf(1, [0.1 1]);
Mg = [M1 M2; MH 0.5];
Mc = tf([2 1], [1 0]); Mc.InputName = 'e'; Mc.OutputName = 'u';
Mp = M2; Mp.InputName = 'u'; Mp.OutputName = 'y';
Mt = connect(Mc, Mp, sumblk('e = r - y'), 'r', {'y', 'u'});
Sg = ss(Mg);
Mf = feedback(Sg, eye(2));
R = t(R, 'mimo.append.dcgain', @() reshape(dcgain(append(M1, M2)), 1, []));
R = t(R, 'mimo.series.num', @() tfnum(series(ss(M1), ss(M2))));
R = t(R, 'mimo.series.den', @() tfden(series(ss(M1), ss(M2))));
R = t(R, 'mimo.parallel.num', @() tfnum(parallel(ss(M1), ss(M2))));
R = t(R, 'mimo.parallel.den', @() tfden(parallel(ss(M1), ss(M2))));
R = t(R, 'mimo.feedback.num', @() tfnum(feedback(ss(M1), ss(MH))));
R = t(R, 'mimo.feedback.den', @() tfden(feedback(ss(M1), ss(MH))));
R = t(R, 'mimo.connect.y.num', @() tfnum(minreal(tf(Mt(1, 1)))));
R = t(R, 'mimo.connect.y.den', @() tfden(minreal(tf(Mt(1, 1)))));
R = t(R, 'mimo.connect.u.num', @() tfnum(minreal(tf(Mt(2, 1)))));
R = t(R, 'mimo.connect.u.den', @() tfden(minreal(tf(Mt(2, 1)))));
R = t(R, 'mimo.sumblk.d', @() reshape(subsref(ss(sumblk('e = r - y', 2)), struct('type', '.', 'subs', 'D')), 1, []));
R = t(R, 'mimo.ss.ordnung', @() order(minreal(ss(Mg))));
R = t(R, 'mimo.ss.dcgain', @() reshape(dcgain(ss(Mg)), 1, []));
R = t(R, 'mimo.ss.k12.num', @() tfnum(minreal(tf(Sg(1, 2)))));
R = t(R, 'mimo.ss.k12.den', @() tfden(minreal(tf(Sg(1, 2)))));
R = t(R, 'mimo.feedback2.dcgain', @() reshape(dcgain(Mf), 1, []));
R = t(R, 'mimo.feedback2.k21.num', @() tfnum(minreal(tf(Mf(2, 1)))));
R = t(R, 'mimo.feedback2.k21.den', @() tfden(minreal(tf(Mf(2, 1)))));
%% ---------------- Quadratische Programme (Optimization Toolbox) ----------------
if exist('quadprog', 'file')
    qo = optimoptions('quadprog', 'Display', 'off', 'OptimalityTolerance', 1e-12, 'ConstraintTolerance', 1e-12, 'StepTolerance', 1e-14);
    Hq = [2 0.5 0; 0.5 1 0.2; 0 0.2 3]; fq = [-1; -2; 1];
    Aq = [1 1 1; -1 2 0]; bq = [1; 0.5];
    Hb = toeplitz([4 1 0.5 0.2 0.1 0 0 0]); fb = (1:8)' .* cos(1:8)';
    Ab = [ones(1, 8); (-1).^(1:8); 1:8]; bb = [2; 0.3; 5];
    R = t(R, 'qp.frei', @() quadprog(Hq, fq, [], [], [], [], [], [], [], qo)');
    R = t(R, 'qp.ungleich', @() quadprog(Hq, fq, Aq, bq, [], [], [], [], [], qo)');
    R = t(R, 'qp.ungleich.lambda', @() qpLambda(Hq, fq, Aq, bq, [], [], [], [], qo, 'ineqlin'));
    R = t(R, 'qp.gleich.schranken', @() quadprog(Hq, fq, [], [], [1 -1 1], 0.2, [0; 0; -1], [0.5; 1; 1], [], qo)');
    R = t(R, 'qp.gleich.lambda', @() qpLambda(Hq, fq, [], [], [1 -1 1], 0.2, [0; 0; -1], [0.5; 1; 1], qo, 'eqlin'));
    R = t(R, 'qp.schranken.lambda', @() [qpLambda(Hq, fq, [], [], [1 -1 1], 0.2, [0; 0; -1], [0.5; 1; 1], qo, 'lower'); qpLambda(Hq, fq, [], [], [1 -1 1], 0.2, [0; 0; -1], [0.5; 1; 1], qo, 'upper')]);
    R = t(R, 'qp.fval', @() nth(2, 2, @quadprog, Hq, fq, Aq, bq, [], [], [], [], [], qo));
    R = t(R, 'qp.acht', @() quadprog(Hb, fb, Ab, bb, [], [], -ones(8, 1), ones(8, 1), [], qo)');
    R = t(R, 'qp.unzulaessig', @() nth(3, 3, @quadprog, Hq, fq, [1 0 0; -1 0 0], [0; -1], [], [], [], [], [], qo));
end
R = t(R, 'sig.butter.4.03', @() nthAlle(@butter, 2, 4, 0.3));
R = t(R, 'sig.butter.3.06.high', @() nthAlle(@butter, 2, 3, 0.6, 'high'));
R = t(R, 'sig.filtfilt', @() auswahl(filtfilt([0.2 0.3], [1 -0.5], sin((1:50)' / 3) + (1:50)' / 50), [1 10 25 40 50]));

%% ---------------- Numerik ----------------
rosen = @(x) 100 * (x(2) - x(1)^2)^2 + (1 - x(1))^2;
R = t(R, 'num.fzero.cos', @() fzero(@(x) cos(x) - x, 1));
R = t(R, 'num.fzero.intervall', @() fzero(@(x) x.^3 - 2*x - 5, [2 3]));
R = t(R, 'num.fzero.start0', @() fzero(@(x) exp(x) - 2, 0));
R = t(R, 'num.fminbnd.cos', @() fminbnd(@cos, 3, 4));
R = t(R, 'num.fminbnd.kubisch', @() fminbnd(@(x) x.^3 - 2*x - 5, 0, 2));
R = t(R, 'num.fminsearch.rosen', @() fminsearch(rosen, [-1.2 1]));
R = t(R, 'num.fminsearch.skalar', @() fminsearch(@(x) (x - 3)^2 + sin(5*x), 0));
R = t(R, 'num.fminsearch.tol', @() fminsearch(rosen, [-1.2 1], optimset('TolX', 1e-10, 'TolFun', 1e-10)));
R = t(R, 'num.integral.sin', @() integral(@sin, 0, pi));
R = t(R, 'num.integral.gauss', @() integral(@(x) exp(-x.^2), -Inf, Inf));
R = t(R, 'num.integral.halb', @() integral(@(x) 1 ./ (1 + x.^2), 0, Inf));
R = t(R, 'num.integral.wurzel', @() integral(@(x) 1 ./ sqrt(x), 0, 1));
R = t(R, 'num.integral.osz', @() integral(@(x) sin(10*x) .* exp(-x), 0, 5));
R = t(R, 'num.cumtrapz', @() cumtrapz([1 4 9 16 25]));
R = t(R, 'num.cumtrapz.x', @() cumtrapz(0:0.5:2, [1 2 0 3 1]));
R = t(R, 'num.diff.2', @() diff([1 4 9 16 25 36], 2));
R = t(R, 'num.diff.matrix', @() reshape(diff(magic(4)), 1, []));
R = t(R, 'num.diff.dim2', @() reshape(diff(magic(4), 1, 2), 1, []));
R = t(R, 'num.gradient', @() gradient([1 4 9 16 25], 0.5));
R = t(R, 'num.gradient.x', @() gradient([1 4 9 16 25], [0 1 3 4 7]));
R = t(R, 'num.spline', @() spline(0:5, [0 1 0 2 1 3], [0.5 1.7 2.2 4.9 5.5 -0.5]));
R = t(R, 'num.spline.eingespannt', @() spline(0:4, [1 0 1 0 1 0 -1], [0.3 1.5 2.5 3.8]));
R = t(R, 'num.spline.drei', @() spline([0 1 3], [1 2 0], [0.5 2 4]));
R = t(R, 'num.interp1.spline', @() interp1(1:5, [1 4 2 5 3], [0.5 1.5 2.7 4.2 5.5], 'spline'));

%% ---------------- Statistik ----------------
StA = sin(1.3 * (1:200)) .* (1:200).^0.3;
StB = mod((1:60).^2, 13);
StC = 3 + 0.01 * cos(1:40);
StY = 0.7 * StA + cos(0.9 * (1:200));
R = t(R, 'stat.hist.auto.n', @() histcounts(StA));
R = t(R, 'stat.hist.auto.edges', @() nth(2, 2, @histcounts, StA));
R = t(R, 'stat.hist.int.edges', @() nth(2, 2, @histcounts, StB));
R = t(R, 'stat.hist.int.n', @() histcounts(StB));
R = t(R, 'stat.hist.eng.edges', @() nth(2, 2, @histcounts, StC));
R = t(R, 'stat.hist.eng.n', @() histcounts(StC));
R = t(R, 'stat.hist.konst.edges', @() nth(2, 2, @histcounts, [0.5 0.5 0.5], 4));
R = t(R, 'stat.hist.n7.edges', @() nth(2, 2, @histcounts, StA, 7));
R = t(R, 'stat.hist.n7.n', @() histcounts(StA, 7));
R = t(R, 'stat.hist.n25.edges', @() nth(2, 2, @histcounts, StA, 25));
R = t(R, 'stat.hist.n25.n', @() histcounts(StA, 25));
R = t(R, 'stat.hist.kanten', @() histcounts(StA, [-3 -1 0 0.5 4]));
R = t(R, 'stat.hist.breite.edges', @() nth(2, 2, @histcounts, StA, 'BinWidth', 0.75));
R = t(R, 'stat.hist.breite.n', @() histcounts(StA, 'BinWidth', 0.75));
R = t(R, 'stat.hist.pdf', @() histcounts(StA, 7, 'Normalization', 'pdf'));
R = t(R, 'stat.hist.cdf', @() histcounts(StA, 7, 'Normalization', 'cdf'));
R = t(R, 'stat.hist.probability', @() histcounts(StB, 'Normalization', 'probability'));
R = t(R, 'stat.cov.x', @() cov(StA));
R = t(R, 'stat.cov.xy', @() reshape(cov(StA, StY), 1, []));
R = t(R, 'stat.cov.xy.w1', @() reshape(cov(StA, StY, 1), 1, []));
R = t(R, 'stat.cov.matrix', @() reshape(cov(magic(4)), 1, []));
R = t(R, 'stat.corrcoef', @() reshape(corrcoef(StA, StY), 1, []));
R = t(R, 'stat.corrcoef.matrix', @() reshape(corrcoef([1 2 4; 2 1 3; 3 5 1; 4 3 2; 5 6 6]), 1, []));
R = t(R, 'stat.prctile', @() prctile(StA, [0 5 25 50 75 99 100]));
R = t(R, 'stat.prctile.klein', @() prctile([4 1 3], [10 30 50 70 90]));
R = t(R, 'stat.quantile', @() quantile(StB, [0.1 0.5 0.9]));
R = t(R, 'stat.mode', @() mode(StB));
R = t(R, 'stat.mode.gleich', @() mode([3 1 3 1 2]));

%% ---------------- Robustheit: norm, hinfnorm, loopsens ----------------
% hinfnorm und loopsens gehören zur Robust Control Toolbox; hier mit norm(sys, inf, 1e-12) (Control System Toolbox; ohne
% Toleranz rechnet norm nur auf 1 % genau) und den
% Formeln von loopsens nachgebaut
RbR = tf(1, [1 0.2 1]);
RbG = tf([1 2], [1 3 2 1]);
RbD = c2d(RbR, 0.1);
RbM = ss([M1 M2; MH 0]);
RbP = tf(1, [1 2 1]); RbC = tf([2 1], [1 0]);
RbCm = append(tf([1 1], [1 0]), tf(2, [1 0]));
R = t(R, 'rob.h2.resonanz', @() norm(RbR));
R = t(R, 'rob.h2.g', @() norm(RbG));
R = t(R, 'rob.h2.diskret', @() norm(RbD));
R = t(R, 'rob.h2.mimo', @() norm(RbM));
R = t(R, 'rob.h2.durchgriff', @() norm(tf([1 2], [1 3])));
R = t(R, 'rob.h2.instabil', @() norm(tf(1, [1 -1])));
R = t(R, 'rob.hinf.resonanz', @() norm(RbR, inf, 1e-12));
R = t(R, 'rob.hinf.resonanz.f', @() nth(2, 2, @norm, RbR, inf, 1e-12));
R = t(R, 'rob.hinf.g', @() norm(RbG, inf, 1e-12));
R = t(R, 'rob.hinf.g.f', @() nth(2, 2, @norm, RbG, inf, 1e-12));
R = t(R, 'rob.hinf.diskret', @() norm(RbD, inf, 1e-12));
R = t(R, 'rob.hinf.diskret.f', @() nth(2, 2, @norm, RbD, inf, 1e-12));
R = t(R, 'rob.hinf.mimo', @() norm(Sg, inf, 1e-12));
R = t(R, 'rob.hinf.mimo.f', @() nth(2, 2, @norm, Sg, inf, 1e-12));
R = t(R, 'rob.hinf.hochpass', @() norm(tf([2 0], [1 1]), inf, 1e-12));
R = t(R, 'rob.hinf.instabil', @() norm(tf(1, [1 -1]), inf, 1e-12));
R = t(R, 'rob.loopsens.ms', @() lsens(RbP, RbC, 'So'));
R = t(R, 'rob.loopsens.mt', @() lsens(RbP, RbC, 'To'));
R = t(R, 'rob.loopsens.psi', @() lsens(RbP, RbC, 'PSi'));
R = t(R, 'rob.loopsens.cso', @() lsens(RbP, RbC, 'CSo'));
R = t(R, 'rob.loopsens.stabil', @() lsens(RbP, RbC, 'Stable'));
R = t(R, 'rob.loopsens.pole', @() lsens(RbP, RbC, 'Poles'));
R = t(R, 'rob.loopsens.instabil', @() lsens(RbP, tf(20, 1) * RbC * tf(1, [0.1 1]), 'Stable'));
R = t(R, 'rob.loopsens.mimo.so', @() lsens(Sg, RbCm, 'So'));
R = t(R, 'rob.loopsens.mimo.ti', @() lsens(Sg, RbCm, 'Ti'));
R = t(R, 'rob.loopsens.mimo.stabil', @() lsens(Sg, RbCm, 'Stable'));

%% ---------------- 3D-Grafik: meshgrid, peaks, contourc ----------------
[GrX, GrY] = meshgrid(1:4, [10 20 30]);
GrV = linspace(-3, 3, 25);
GrZ = peaks(25);
R = t(R, 'graf.meshgrid.x', @() GrX);
R = t(R, 'graf.meshgrid.y', @() GrY);
R = t(R, 'graf.peaks', @() peaks(5));
R = t(R, 'graf.peaks.xy', @() peaks([0 0.5; 1 -1], [0 0.5; -2 2]));
R = t(R, 'graf.contourc.1.n', @() kontur(GrV, GrV, GrZ, 1, 'n'));
R = t(R, 'graf.contourc.1.x', @() kontur(GrV, GrV, GrZ, 1, 'x'));
R = t(R, 'graf.contourc.1.y', @() kontur(GrV, GrV, GrZ, 1, 'y'));
R = t(R, 'graf.contourc.1.linien', @() kontur(GrV, GrV, GrZ, 1, 'linien'));
R = t(R, 'graf.contourc.m2.x', @() kontur(GrV, GrV, GrZ, -2, 'x'));
R = t(R, 'graf.contourc.m2.y', @() kontur(GrV, GrV, GrZ, -2, 'y'));
R = t(R, 'graf.contourc.n5.hoehen', @() konturHoehen(GrZ, 5));

schreiben(datei, R);
fprintf('%d Aufgaben, %d mit Fehler, geschrieben nach %s\n', size(R, 1), sum(~cellfun(@isempty, R(:, 3))), datei);
end

%% ================= Hilfsfunktionen =================

function R = t(R, id, f)
% Rechnet eine Aufgabe; ein Fehler wird mit seinem Text vermerkt
try
    v = f();
    if islogical(v), v = double(v); end
    if ~isnumeric(v), error('Ergebnis ist keine Zahl (%s)', class(v)); end
    if ndims(v) > 2, v = squeeze(v); end
    R(end + 1, :) = {id, v, ''};
catch e
    R(end + 1, :) = {id, [], e.message};
end
end

function v = filterLauf(typ, jacobi)
% Pendel x = [φ; ω], Messung sin(φ) + 0,5·ω; 20 Schritte Korrektur und Vorhersage; Ergebnis: x̂ und P spaltenweise
f = @(x, u) [x(1) + 0.1 * x(2); x(2) - 0.1 * sin(x(1)) + 0.1 * u];
h = @(x) sin(x(1)) + 0.5 * x(2);
if strcmp(typ, 'ekf')
    obj = extendedKalmanFilter(f, h, [0.5; 0]);
    if jacobi
        obj.StateTransitionJacobianFcn = @(x, u) [1 0.1; -0.1 * cos(x(1)) 1];
        obj.MeasurementJacobianFcn = @(x) [cos(x(1)) 0.5];
    end
else
    obj = unscentedKalmanFilter(f, h, [0.5; 0]);
end
obj.ProcessNoise = 0.01 * eye(2);
obj.MeasurementNoise = 0.1;
for k = 1:20
    correct(obj, 0.4 * cos(0.3 * k));
    predict(obj, 0.2 * sin(0.5 * k));
end
v = [obj.State(:); obj.StateCovariance(:)]';
end

function v = qpLambda(H, f, A, b, Aeq, beq, lb, ub, o, feld)
[~, ~, ~, ~, lam] = quadprog(H, f, A, b, Aeq, beq, lb, ub, [], o);
v = lam.(feld)';
end

function v = ssAlle(sys)
% A, B, C, D spaltenweise hintereinander
v = [sys.A(:); sys.B(:); sys.C(:); sys.D(:)]';
end

function v = nth(k, n, f, varargin)
% k-te von n Ausgaben einer Funktion (n zählt, weil z. B. [Q,R] = qr(A) anders rechnet als R = qr(A))
out = cell(1, n);
[out{:}] = f(varargin{:});
v = out{k};
end

function G = mitTotzeit(G, T)
try
    G.InputDelay = T;
catch
    G = 'InputDelay fehlt';
end
end

function v = spalten(M, idx)
v = M(:, idx);
end

function v = letzte(Y)
v = Y(end, :);
end

function A = ssA(G)
A = ssdata(ss(G));
end

function p = kuerzen(p)
% führende (fast) Nullen weglassen
p = p(:)';
k = find(abs(p) > 1e-12 * max(abs(p)), 1);
if isempty(k), p = 0; else, p = p(k:end); end
end

function v = auswahl(x, idx)
v = x(idx);
v = v(:)';
end

function v = tfAlle(G)
% Zähler und Nenner normiert hintereinander
v = [tfnum(G) tfden(G)];
end

function v = pwerte(m)
v = [m.Kp m.Tw m.Zeta];
end

function v = nthAlle(f, n, varargin)
% alle n Ausgaben als Zeile hintereinander
out = cell(1, n);
[out{:}] = f(varargin{:});
v = cell2mat(cellfun(@(x) x(:)', out, 'UniformOutput', false));
end

function th = rarxEnde(z)
% recursiveARX über alle Daten, Parameter am Ende [a1 a2 b1 b2]
r = recursiveARX([2 2 1]);
for k = 1:size(z.OutputData, 1)
    [A, B] = step(r, z.OutputData(k), z.InputData(k));
end
th = [A(2:end) B(2:end)];
end

function v = tfnum(G)
[n, d] = tfdata(tf(G), 'v');
d = kuerzen(d);
v = kuerzen(n) / d(1);
end

function v = tfden(G)
[~, d] = tfdata(tf(G), 'v');
d = kuerzen(d);
v = d / d(1);
end

function v = margen(G)
[Gm, Pm, Wcg, Wcp] = margin(G);
v = [Gm Pm Wcg Wcp];
end

function v = pidwerte(C)
v = [C.Kp C.Ki C.Kd C.Tf];
end

function v = lsens(P, C, feld)
% wie loopsens(P, C): Übertragungen als H∞-Norm, Stable als 0/1, Poles als Menge
ny = size(P, 1); nu = size(P, 2);
switch feld
    case 'So', v = feedback(eye(ny), P * C);
    case 'To', v = feedback(P * C, eye(ny));
    case 'Si', v = feedback(eye(nu), C * P);
    case 'Ti', v = feedback(C * P, eye(nu));
    case 'PSi', v = feedback(P, C);
    case 'CSo', v = feedback(C, P);
    case 'Stable', v = double(isstable(feedback(P, C)));
    case 'Poles', v = pole(feedback(P, C));
end
if ~isnumeric(v), v = norm(v, inf, 1e-12); end
end

function v = kontur(x, y, Z, h, feld)
% contourc für eine Höhe: Zahl der verschiedenen Punkte, ihre x- bzw. y-Werte (sortiert, gerundet), Zahl der Linienzüge
C = contourc(x, y, Z, [h h]);
P = zeros(0, 2); n = 0; k = 1;
while k < size(C, 2)
    m = C(2, k); P = [P; C(:, k + 1:k + m)']; n = n + 1; k = k + m + 1; %#ok<AGROW>
end
P = unique(round(P * 1e9) / 1e9, 'rows');
switch feld
    case 'n', v = size(P, 1);
    case 'x', v = sort(P(:, 1))';
    case 'y', v = sort(P(:, 2))';
    case 'linien', v = n;
end
end

function v = konturHoehen(Z, n)
% die Höhen, die contourc(Z, n) wählt
C = contourc(Z, n); v = []; k = 1;
while k < size(C, 2), v(end + 1) = C(1, k); k = k + C(2, k) + 1; end %#ok<AGROW>
v = unique(v);
end

function schreiben(datei, R)
if exist('OCTAVE_VERSION', 'builtin')
    quelle = 'Octave';
else
    quelle = 'MATLAB';
end
ctl = '';
try
    v = ver('control');
    ctl = [v(1).Name ' ' v(1).Version];
catch
end
fid = fopen(datei, 'w', 'n', 'UTF-8');
if fid < 0, error('Kann %s nicht schreiben', datei); end
fprintf(fid, '{\n  "quelle": "%s",\n  "version": "%s",\n  "toolbox": "%s",\n  "zeit": "%s",\n  "ergebnisse": [\n', ...
    quelle, esc(version), esc(ctl), datestr(now, 31));
for i = 1:size(R, 1)
    fprintf(fid, '    {"id": "%s"', R{i, 1});
    if ~isempty(R{i, 3})
        fprintf(fid, ', "fehler": "%s"', esc(R{i, 3}));
    else
        v = R{i, 2};
        fprintf(fid, ', "groesse": [%d, %d], "re": %s', size(v, 1), size(v, 2), zahlen(real(v(:))));
        if ~isreal(v)
            fprintf(fid, ', "im": %s', zahlen(imag(v(:))));
        end
    end
    if i < size(R, 1), fprintf(fid, '},\n'); else, fprintf(fid, '}\n'); end
end
fprintf(fid, '  ]\n}\n');
fclose(fid);
end

function s = zahlen(x)
% Spaltenweise (wie x(:)); NaN und Inf als Text, weil JSON sie nicht kennt
c = cell(1, numel(x));
for k = 1:numel(x)
    if isnan(x(k)), c{k} = '"NaN"';
    elseif x(k) == Inf, c{k} = '"Infinity"';
    elseif x(k) == -Inf, c{k} = '"-Infinity"';
    else, c{k} = sprintf('%.17g', x(k));
    end
end
s = ['[' strjoin(c, ', ') ']'];
end

function s = esc(s)
s = strrep(s, '\', '\\');
s = strrep(s, '"', '\"');
s = strrep(s, sprintf('\n'), '\n');
s = strrep(s, sprintf('\r'), '');
s = strrep(s, sprintf('\t'), ' ');
end
