function R = bk_regelung(R)
% Regelungstechnik: gleiche Kennungen wie dotnet/MatPerfekt.Tests/Beispielkatalog.Regelung.cs
% Quellen in tests/beispielkatalog/recherche/regelungstechnik.md (nur Fakten übernommen, Aufgaben nachgestellt)

Gc = tf(1, [1000 50]);                      % CTM Cruise Control
Gm = tf(0.01, [0.005 0.06 0.1001]);         % CTM DC-Motor Drehzahl
Gf = tf(1, [1 10 20]);                      % CTM PID-Tutorial

% ===== CTM Cruise Control =====
R = t(R, 'rt.ctm.cruise.p100.endwert', @() dcgain(feedback(100 * Gc, 1)));
R = t(R, 'rt.ctm.cruise.pi.stepinfo', @() rtsi(feedback(rtpid(800, 40, 0) * Gc, 1), 'RiseTime', 'SettlingTime', 'Overshoot'));
R = t(R, 'rt.ctm.cruise.ss.k', @() place(-0.05, 0.001, -1.5));
R = t(R, 'rt.ctm.cruise.ss.nbar', @() rtnbar(-0.05, 0.001, 1, place(-0.05, 0.001, -1.5)));

% ===== CTM DC-Motor Drehzahl PID =====
R = t(R, 'rt.ctm.motor.pid.p100.stepinfo', @() rtsi(feedback(100 * Gm, 1), 'Overshoot', 'SettlingTime'));
R = t(R, 'rt.ctm.motor.pid.p100.endwert', @() dcgain(feedback(100 * Gm, 1)));
R = t(R, 'rt.ctm.motor.pid.pid_100_1_1.stepinfo', @() rtsi(feedback(rtpid(100, 1, 1) * Gm, 1), 'Overshoot', 'SettlingTime'));
R = t(R, 'rt.ctm.motor.pid.pid_100_200_1.stepinfo', @() rtsi(feedback(rtpid(100, 200, 1) * Gm, 1), 'Overshoot', 'SettlingTime'));
R = t(R, 'rt.ctm.motor.pid.pid_100_200_10.stepinfo', @() rtsi(feedback(rtpid(100, 200, 10) * Gm, 1), 'RiseTime', 'SettlingTime', 'Overshoot'));

% ===== CTM DC-Motor Wurzelortskurve =====
R = t(R, 'rt.ctm.motor.rlocus.k', @() rlocfind(Gm, -5.9596 + 2.0513i));
R = t(R, 'rt.ctm.motor.rlocus.pole', @() pole(feedback(10.0934 * Gm, 1)));
R = t(R, 'rt.ctm.motor.rlocus.lag.stepinfo', @() rtsi(feedback(50 * tf([1 1], [1 0.01]) * Gm, 1), 'Overshoot', 'SettlingTime'));
R = t(R, 'rt.ctm.motor.rlocus.lag.endwert', @() dcgain(feedback(50 * tf([1 1], [1 0.01]) * Gm, 1)));

% ===== CTM DC-Motor Frequenzgang =====
R = t(R, 'rt.ctm.motor.freq.betrag10', @() abs(freqresp(Gm, 10)));
R = t(R, 'rt.ctm.motor.freq.marge', @() rtsel(margen(50 * tf([1 1], [1 0.1]) * Gm), [2 4]));
R = t(R, 'rt.ctm.motor.freq.stepinfo', @() rtsi(feedback(50 * tf([1 1], [1 0.1]) * Gm, 1), 'Overshoot', 'SettlingTime'));
R = t(R, 'rt.ctm.motor.freq.endwert', @() dcgain(feedback(50 * tf([1 1], [1 0.1]) * Gm, 1)));

% ===== CTM DC-Motor Zustandsregler und digital =====
R = t(R, 'rt.ctm.motor.ss.k', @() place([-10 1; -0.02 -2], [0; 2], [-5+1i -5-1i]));
R = t(R, 'rt.ctm.motor.c2d.num', @() tfnum(c2d(Gm, 0.12)));
R = t(R, 'rt.ctm.motor.c2d.den', @() tfden(c2d(Gm, 0.12)));

% ===== CTM DC-Motor Position (steif) =====
R = t(R, 'rt.ctm.motor2.c2d.num', @() tfnum(c2d(rtmotor2pos(), 0.001)));
R = t(R, 'rt.ctm.motor2.c2d.den', @() tfden(c2d(rtmotor2pos(), 0.001)));
R = t(R, 'rt.ctm.motor2.ss.k', @() rtmotor2k());

% ===== CTM Inverses Pendel =====
[Ap, Bp] = rtpendel();
Cp = [1 0 0 0; 0 0 1 0];
Kp2 = lqr(Ap, Bp, diag([5000 0 100 0]), 1);
R = t(R, 'rt.ctm.pend.eig', @() eig(Ap));
R = t(R, 'rt.ctm.pend.lqr1', @() lqr(Ap, Bp, diag([1 0 1 0]), 1));
R = t(R, 'rt.ctm.pend.lqr2', @() lqr(Ap, Bp, diag([5000 0 100 0]), 1));
R = t(R, 'rt.ctm.pend.nbar', @() rtnbar(Ap, Bp, [1 0 0 0], Kp2));
R = t(R, 'rt.ctm.pend.pole', @() eig(Ap - Bp * Kp2));
R = t(R, 'rt.ctm.pend.beobachter', @() eig(Ap - place(Ap', Cp', [-40 -41 -42 -43])' * Cp));

% ===== CTM Ball & Beam =====
Ab = [0 1 0 0; 0 0 7 0; 0 0 0 1; 0 0 0 0]; Bb = [0; 0; 0; 1];
pb = [-2+2i -2-2i -20 -80];
R = t(R, 'rt.ctm.ball.k', @() place(Ab, Bb, pb));
R = t(R, 'rt.ctm.ball.nbar', @() rtnbar(Ab, Bb, [1 0 0 0], place(Ab, Bb, pb)));

% ===== CTM Flugzeug-Nickwinkel =====
Aq = [-0.313 56.7 0; -0.0139 -0.426 0; 0 56.7 0]; Bq = [0.232; 0.0203; 0]; Cq = [0 0 1];
Kq = lqr(Aq, Bq, 50 * (Cq' * Cq), 1);
R = t(R, 'rt.ctm.pitch.rang', @() [rank(ctrb(Aq, Bq)) rank(obsv(Aq, Cq))]);
R = t(R, 'rt.ctm.pitch.lqr1', @() lqr(Aq, Bq, Cq' * Cq, 1));
R = t(R, 'rt.ctm.pitch.lqr50', @() lqr(Aq, Bq, 50 * (Cq' * Cq), 1));
R = t(R, 'rt.ctm.pitch.nbar', @() rtnbar(Aq, Bq, Cq, Kq));
R = t(R, 'rt.ctm.pitch.pole', @() eig(Aq - Bq * Kq));
R = t(R, 'rt.ctm.pitch.stepinfo', @() rtsi(ss(Aq - Bq * Kq, rtnbar(Aq, Bq, Cq, Kq) * Bq, Cq, 0), 'Overshoot', 'RiseTime', 'SettlingTime'));

% ===== CTM PID-Tutorial =====
R = t(R, 'rt.ctm.pid.offen.endwert', @() dcgain(Gf));
R = t(R, 'rt.ctm.pid.p300.stepinfo', @() rtsi(feedback(300 * Gf, 1), 'Overshoot', 'SettlingTime'));
R = t(R, 'rt.ctm.pid.p300.endwert', @() dcgain(feedback(300 * Gf, 1)));
R = t(R, 'rt.ctm.pid.pd.stepinfo', @() rtsi(feedback(rtpid(300, 0, 10) * Gf, 1), 'Overshoot', 'SettlingTime'));
R = t(R, 'rt.ctm.pid.pi.stepinfo', @() rtsi(feedback(rtpid(30, 70, 0) * Gf, 1), 'Overshoot', 'RiseTime', 'SettlingTime'));
R = t(R, 'rt.ctm.pid.pid.stepinfo', @() rtsi(feedback(rtpid(350, 300, 50) * Gf, 1), 'Overshoot', 'RiseTime'));

% ===== CTM Digital-Tutorial =====
Sd = ss([0 1; -20 -10], [0; 1], [1 0], 0);
Gz = tf(1, [1 -0.3 0.5], 0.05);
R = t(R, 'rt.ctm.digital.c2d.num', @() tfnum(c2d(Gf, 0.01)));
R = t(R, 'rt.ctm.digital.c2d.den', @() tfden(c2d(Gf, 0.01)));
R = t(R, 'rt.ctm.digital.c2d.F', @() get(c2d(Sd, 0.01), 'A'));
R = t(R, 'rt.ctm.digital.c2d.G', @() get(c2d(Sd, 0.01), 'B'));
R = t(R, 'rt.ctm.digital.pole', @() pole(Gz));
R = t(R, 'rt.ctm.digital.damp', @() rtdamp1(Gz));
R = t(R, 'rt.ctm.digital.stepinfo', @() rtsi(Gz, 'SettlingTime', 'Overshoot'));

% ===== CTM Zustandsraum-Tutorial: Magnetschwebekugel =====
Am = [0 1 0; 980 0 -2.8; 0 0 -100]; Bm = [0; 0; 100]; Cm = [1 0 0];
P1 = [-10+10i -10-10i -50]; P2 = [-20+20i -20-20i -100];
R = t(R, 'rt.ctm.state.eig', @() eig(Am));
R = t(R, 'rt.ctm.state.k1', @() place(Am, Bm, P1));
R = t(R, 'rt.ctm.state.nbar1', @() rtnbar(Am, Bm, Cm, place(Am, Bm, P1)));
R = t(R, 'rt.ctm.state.k2', @() place(Am, Bm, P2));
R = t(R, 'rt.ctm.state.nbar2', @() rtnbar(Am, Bm, Cm, place(Am, Bm, P2)));
R = t(R, 'rt.ctm.state.beobachter', @() place(Am', Cm', [-100 -101 -102])');

% ===== CTM Frequenzgang-Tutorial =====
R = t(R, 'rt.ctm.freq.marge', @() margen(tf(50, [1 9 30 40])));
R = t(R, 'rt.ctm.freq.marge100', @() margen(100 * tf(50, [1 9 30 40])));
R = t(R, 'rt.ctm.freq.bandbreite', @() bandwidth(tf(1, [1 0.5 1])));

% ===== MathWorks lqr / care / place =====
Al = [0 1 0 0; 0 -0.1 3 0; 0 0 0 1; 0 -0.5 30 0]; Bl = [0; 2; 0; 5];
R = t(R, 'rt.mw.lqr.k', @() nth(1, 3, @lqr, Al, Bl, diag([1 0 1 0]), 1));
R = t(R, 'rt.mw.lqr.s', @() nth(2, 3, @lqr, Al, Bl, diag([1 0 1 0]), 1));
R = t(R, 'rt.mw.lqr.p', @() nth(3, 3, @lqr, Al, Bl, diag([1 0 1 0]), 1));
Cc = [1 -1];
R = t(R, 'rt.mw.care.x', @() nth(1, 3, @care, [-3 2; 1 1], [0; 1], Cc' * Cc, 3));
R = t(R, 'rt.mw.care.l', @() nth(2, 3, @care, [-3 2; 1 1], [0; 1], Cc' * Cc, 3));
R = t(R, 'rt.mw.care.g', @() nth(3, 3, @care, [-3 2; 1 1], [0; 1], Cc' * Cc, 3));
R = t(R, 'rt.mw.place.k1', @() place([-1 -2; 1 0], [2; 0], [-1 -2]));
R = t(R, 'rt.mw.place.stepinfo1', @() rtplacestep([-1 -2]));
R = t(R, 'rt.mw.place.k2', @() place([-1 -2; 1 0], [2; 0], [-2 -3]));
R = t(R, 'rt.mw.place.stepinfo2', @() rtplacestep([-2 -3]));
R = t(R, 'rt.mw.place.k3', @() place([-4 -1; 2 0], [2; 0], [-2+2i -2-2i]));
R = t(R, 'rt.mw.place.beobachter', @() place([-1 1; -0.75 0], [1; 1], [-2 -3])');

% ===== MathWorks pidtune an 1/(s+1)^3 =====
G3 = zpk([], [-1 -1 -1], 1);
R = t(R, 'rt.mw.pidtune.pi', @() rtpidtune(G3, 'PI', [], {'Kp', 'Ki'}));
R = t(R, 'rt.mw.pidtune.pi.wc', @() rtpidinfo(G3, 'PI', []));
R = t(R, 'rt.mw.pidtune.pi1', @() rtpidtune(G3, 'PI', 1, {'Kp', 'Ki'}));
R = t(R, 'rt.mw.pidtune.pi1.pm', @() rtsel(rtpidinfo(G3, 'PI', 1), 2));
R = t(R, 'rt.mw.pidtune.pidf1', @() rtpidtune(G3, 'PIDF', 1, {'Kp', 'Ki', 'Kd', 'Tf'}));

% ===== MathWorks allmargin =====
R = t(R, 'rt.mw.allmargin.1', @() rtallm(tf(25, [1 10 10 10]), true));
R = t(R, 'rt.mw.allmargin.2', @() rtallm(tf([1 -1e-3], [1 2 0 0]), false));

% ===== MathWorks pade =====
R = t(R, 'rt.mw.pade.1.num', @() tfnum(pade(tf(1, 1, 'InputDelay', 1.8), 2)));
R = t(R, 'rt.mw.pade.1.den', @() tfden(pade(tf(1, 1, 'InputDelay', 1.8), 2)));
R = t(R, 'rt.mw.pade.2.num', @() tfnum(pade(tf(1, [1 0.9 1], 'InputDelay', 2.6), 1)));
R = t(R, 'rt.mw.pade.2.den', @() tfden(pade(tf(1, [1 0.9 1], 'InputDelay', 2.6), 1)));
R = t(R, 'rt.mw.pade.3.num', @() tfnum(pade(tf(1, 1, 'InputDelay', 0.1), 3)));
R = t(R, 'rt.mw.pade.3.den', @() tfden(pade(tf(1, 1, 'InputDelay', 0.1), 3)));

% ===== MathWorks Totzeit im geschlossenen Kreis =====
Gd = @() tf([1 1], [1 0.68 1], 'InputDelay', 4.2);   % Funktion: Octave kennt InputDelay nicht, Fehler bleibt im Fall
Cd = rtpid(0.06, 0.15, 0.006);
R = t(R, 'rt.mw.padecl.1', @() pole(feedback(pade(Gd(), 1) * Cd, 1)));
R = t(R, 'rt.mw.padecl.3', @() pole(feedback(pade(Gd(), 3) * Cd, 1)));

% ===== MathWorks Smith-Prädiktor: einfacher PI mit wc = 0.006 =====
Ps = @() tf(5.6, [40.2 1], 'InputDelay', 93.9);
R = t(R, 'rt.mw.smith.pi', @() rtpidti(pidtune(Ps(), 'PI', 0.006)));
R = t(R, 'rt.mw.smith.marge', @() rtsel(margen(tf(pidtune(Ps(), 'PI', 0.006)) * Ps()), [1 2 4]));

% ===== MathWorks kalman (diskret) über dlqe, L = A*M =====
Ak = [1.1269 -0.4940 0.1129; 1 0 0; 0 1 0]; Bk = [-0.3832; 0.5919; 0.5191]; Ck = [1 0 0];
R = t(R, 'rt.mw.kalman.l', @() Ak * dlqe(Ak, Bk, Ck, 1, 1));
R = t(R, 'rt.mw.kalman.mx', @() dlqe(Ak, Bk, Ck, 2.3, 1));

% ===== MathWorks rlocus mit festem k =====
R = t(R, 'rt.mw.rlocus.k6', @() rlocus(tf([3 0 1], [9 7 5 6]), 6.3527));
R = t(R, 'rt.mw.rlocus.k1', @() rlocus(tf([0.5 0 -1], [4 0 3 0 2]), 1));
R = t(R, 'rt.mw.rlocus.k3', @() rlocus(tf([0.5 0 -1], [4 0 3 0 2]), 3));
R = t(R, 'rt.mw.rlocus.k5', @() rlocus(tf([0.5 0 -1], [4 0 3 0 2]), 5));

% ===== MathWorks zpk / c2d =====
R = t(R, 'rt.mw.zpk.1.num', @() tfnum(zpk(0, [1+1i 1-1i 2], -2)));
R = t(R, 'rt.mw.zpk.1.den', @() tfden(zpk(0, [1+1i 1-1i 2], -2)));
R = t(R, 'rt.mw.zpk.5.num', @() tfnum(zpk(4, [-1+2i -1-2i], 3, 0.05)));
R = t(R, 'rt.mw.zpk.5.den', @() tfden(zpk(4, [-1+2i -1-2i], 3, 0.05)));
R = t(R, 'rt.mw.c2d.den', @() tfden(c2d(tf(10, [1 3 10]), 0.1)));

% ===== UVic ELEC 360 Lead =====
G0 = 10 * tf(4, [1 2 0]);
Llead = 42.0375 * tf([1 4.3896], [1 18.4527]) * tf(4, [1 2 0]);
R = t(R, 'rt.uvic.lead.unkomp.marge', @() rtsel(margen(G0), [2 4]));
R = t(R, 'rt.uvic.lead.unkomp.pole', @() pole(feedback(G0, 1)));
R = t(R, 'rt.uvic.lead.unkomp.zeta', @() rtsel(nth(2, 3, @damp, feedback(G0, 1)), 1));
R = t(R, 'rt.uvic.lead.a', @() (1 - sind(38)) / (1 + sind(38)));
R = t(R, 'rt.uvic.lead.komp.marge', @() rtsel(margen(Llead), [2 4]));
R = t(R, 'rt.uvic.lead.komp.gm', @() rtsel(margen(Llead), 1));
R = t(R, 'rt.uvic.lead.komp.pole', @() pole(feedback(Llead, 1)));

% ===== UVic ELEC 360 Lag (Gm in dB) =====
Glag = tf(1, [0.5 1.5 1 0]);
Llag = 0.5196 * tf([1 0.1], [1 0.010391]) * Glag;
R = t(R, 'rt.uvic.lag.unkomp.marge', @() rtmargendb(5 * Glag));
R = t(R, 'rt.uvic.lag.unkomp.pole', @() pole(feedback(5 * Glag, 1)));
R = t(R, 'rt.uvic.lag.komp.marge', @() rtmargendb(Llag));
R = t(R, 'rt.uvic.lag.komp.pole', @() pole(feedback(Llag, 1)));

% ===== MIT 16.30 =====
Ai = [-1 0; -1 0]; Bi = [1; 0];
R = t(R, 'rt.mit.lqr.k', @() nth(1, 3, @lqr, Ai, Bi, eye(2), 1));
R = t(R, 'rt.mit.lqr.p', @() nth(2, 3, @lqr, Ai, Bi, eye(2), 1));
R = t(R, 'rt.mit.lqr.pole', @() nth(3, 3, @lqr, Ai, Bi, eye(2), 1));
R = t(R, 'rt.mit.rang', @() [rank(ctrb([0 1; -8 -6], [0 0; 1 1])) rank(obsv([0 1; -8 -6], [2 1; -4 -2]))]);

% ===== TU Wien Automatisierung 06/2011 =====
Aw = [0 1 0; 0 0 1; -3 1 2];
R = t(R, 'rt.tuwien.place.k', @() place(Aw, [0; 0; 10], [-3 -5 -7]));
R = t(R, 'rt.tuwien.obsv.rang', @() rank(obsv(Aw, [0 1 0])));
R = t(R, 'rt.tuwien.dcgain', @() dcgain(tf([0.0145 0], [1 -0.4 0.85], 0.1)));
R = t(R, 'rt.tuwien.kp8.pole', @() pole(feedback(8 * tf(1, [1 7 -8]), 1)));

% ===== TU Graz RT2 =====
Lg = tf(10, [1 2 1]) * (0.041 * tf([1/0.33 1], [1/0.76 1 0]));
R = t(R, 'rt.graz.dioph.r', @() [1 0 0; 0 1 0; 2 0 1] \ [3; 1; 1]);
R = t(R, 'rt.graz.dioph.pole', @() pole(feedback(tf([1 -5], [1 3]) * tf(1, [1 0 2]), 1)));
R = t(R, 'rt.graz.lead.marge', @() rtsel(margen(Lg), [1 2 4]));
R = t(R, 'rt.graz.lead.stepinfo', @() rtsi(feedback(Lg, 1), 'Overshoot', 'RiseTime', 'SettlingTime'));

% ===== Uni Freiburg Übung 11 =====
Afr = [0 1 0 0; 0 -0.2 1.962 0; 0 0 0 1; 0 -0.5 29.43 0]; Bfr = [0; 1; 0; 2.5];
R = t(R, 'rt.freiburg.rang', @() rank(ctrb(Afr, Bfr)));
R = t(R, 'rt.freiburg.k', @() place(Afr, Bfr, [-1 -1.5 -2 -2.5]));

% ===== TU Wien Fachvertiefung UE2 =====
Su = ss([0 1; -1 -2], [0; 1], [1 0], 0);
R = t(R, 'rt.tuwien.ue2.phi', @() get(c2d(Su, 0.5), 'A'));
R = t(R, 'rt.tuwien.ue2.gamma', @() get(c2d(Su, 0.5), 'B'));
R = t(R, 'rt.tuwien.ue2.stepinfo', @() rtsi(Su, 'RiseTime', 'SettlingTime', 'Overshoot'));
R = t(R, 'rt.tuwien.ue2.charpoly', @() poly([-1 2; -3 10]));

% ===== Hiroshima (Saeki) =====
A2 = [0 1; 0 0]; B2 = [0; 1];
R = t(R, 'rt.saeki.place', @() place([0 1; 0 -1], [0; 1], [-1+2i -1-2i]));
R = t(R, 'rt.saeki.lq.r01', @() lqr(A2, B2, diag([1 0]), 0.1));
R = t(R, 'rt.saeki.lq.r1', @() lqr(A2, B2, diag([1 0]), 1));
R = t(R, 'rt.saeki.lq.r10', @() lqr(A2, B2, diag([1 0]), 10));
R = t(R, 'rt.saeki.lq.r01.pole', @() nth(3, 3, @lqr, A2, B2, diag([1 0]), 0.1));

% ===== TU Ilmenau Deadbeat =====
R = t(R, 'rt.ilmenau.deadbeat', @() acker([0 1; -2 4], [0; 1], [0 0]));
R = t(R, 'rt.ilmenau.deadbeat.i', @() acker([0 1 0; -2 4 0; -1 0 1], [0; 1; 0], [0 0 0]));

% ===== Octave control: margin, care, dare, place, kalman =====
G24 = tf(24, [1 6 11 6]);
R = t(R, 'rt.octave.margin.s', @() margen(G24));
R = t(R, 'rt.octave.margin.z', @() margen(c2d(G24, 0.3)));
R = t(R, 'rt.octave.care.x', @() nth(1, 3, @care, A2, B2, eye(2), 1));
R = t(R, 'rt.octave.care.l', @() nth(2, 3, @care, A2, B2, eye(2), 1));
R = t(R, 'rt.octave.care.g', @() nth(3, 3, @care, A2, B2, eye(2), 1));
Ao = [0.4 1.7; 0.9 3.8]; Bo = [0.8; 2.1];
R = t(R, 'rt.octave.dare.x', @() nth(1, 3, @dare, Ao, Bo, Cc' * Cc, 3));
R = t(R, 'rt.octave.dare.l', @() nth(2, 3, @dare, Ao, Bo, Cc' * Cc, 3));
R = t(R, 'rt.octave.dare.g', @() nth(3, 3, @dare, Ao, Bo, Cc' * Cc, 3));
R = t(R, 'rt.octave.place', @() place([0 1; 3 2], [0; 1], [-1 -0.5]));
R = t(R, 'rt.octave.kalman.l', @() nth(2, 3, @kalman, ss(-2, 1, 1, 3), 1, 1, 1));
end

% ---------- lokale Hilfsfunktionen ----------

function v = rtsi(G, varargin)
% ausgewählte stepinfo-Felder
S = stepinfo(G);
v = cellfun(@(f) S.(f), varargin);
end

function v = rtsel(x, idx)
v = x(idx);
end

function v = rtnbar(A, B, C, K)
% Vorfilter für Endwert 1
v = -1 / (C / (A - B * K) * B);
end

function C = rtpid(kp, ki, kd)
% Kp + Ki/s + Kd*s (ohne I-Anteil ohne Pol bei 0)
if ki == 0
    C = tf([kd kp], 1);
else
    C = tf([kd kp ki], [1 0]);
end
end

function G = rtmotor2pos()
J = 3.2284e-6; b = 3.5077e-6; K = 0.0274; R = 4; L = 2.75e-6;
G = tf(K, conv(conv([J b], [L R]) + [0 0 K^2], [1 0]));
end

function K = rtmotor2k()
J = 3.2284e-6; b = 3.5077e-6; Km = 0.0274; R = 4; L = 2.75e-6;
A = [0 1 0; 0 -b/J Km/J; 0 -Km/L -R/L]; B = [0; 0; 1/L];
K = place(A, B, [-100+100i -100-100i -200]);
end

function [A, B] = rtpendel()
M = 0.5; m = 0.2; b = 0.1; i = 0.006; g = 9.8; l = 0.3;
p = i * (M + m) + M * m * l^2;
A = [0 1 0 0; 0 -(i + m*l^2)*b/p m^2*g*l^2/p 0; 0 0 0 1; 0 -(m*l*b)/p m*g*l*(M + m)/p 0];
B = [0; (i + m*l^2)/p; 0; m*l/p];
end

function v = rtdamp1(G)
% [wn zeta] des ersten Pols (nach Frequenz sortiert)
[wn, z] = damp(G);
v = [wn(1) z(1)];
end

function v = rtplacestep(p)
% MathWorks place (1): Ausgang x2, u = -K*x
A = [-1 -2; 1 0]; B = [2; 0];
v = rtsi(ss(A - B * place(A, B, p), B, [0 1], 0), 'RiseTime', 'SettlingTime', 'Overshoot');
end

function v = rtpidtune(G, typ, wc, felder)
if isempty(wc)
    C = pidtune(G, typ);
else
    C = pidtune(G, typ, wc);
end
v = cellfun(@(f) C.(f), felder);
end

function v = rtpidinfo(G, typ, wc)
% [Durchtrittsfrequenz Phasenreserve] des Ergebnisses
if isempty(wc)
    [~, info] = pidtune(G, typ);
else
    [~, info] = pidtune(G, typ, wc);
end
v = [info.CrossoverFrequency info.PhaseMargin];
end

function v = rtpidti(C)
% [Kp Ti] in Normalform
v = [C.Kp C.Kp / C.Ki];
end

function v = rtallm(L, gm)
a = allmargin(L);
v = [];
if gm, v = [a.GainMargin a.GMFrequency]; end
v = [v a.PhaseMargin a.PMFrequency a.DelayMargin double(a.Stable)];
end

function v = rtmargendb(G)
[Gm, Pm, Wcg, Wcp] = margin(G);
v = [20 * log10(Gm) Pm Wcg Wcp];
end
