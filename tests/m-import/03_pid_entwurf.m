% PID-Entwurf für eine PT3-Strecke
Gs = tf(1, [1 3 3 1]);
C = pidtune(Gs, 'PID');
Gw = feedback(C * Gs, 1);
info = stepinfo(Gw);
fprintf('Anregelzeit %.2f s, Überschwingen %.1f %%\n', info.RiseTime, info.Overshoot);
subplot(2, 1, 1); step(Gw); title('Führungsverhalten');
subplot(2, 1, 2); step(feedback(Gs, C)); title('Störverhalten');
