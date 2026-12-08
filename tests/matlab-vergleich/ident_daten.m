function ident_daten
% IDENT_DATEN  Erzeugt die Messdaten für die Identifikationsaufgaben in matlab_vergleich.m (id.*).
%
% Die Daten werden einmal erzeugt und eingecheckt: MatPerfekt (MatlabVergleichTests.Ident.cs) und MATLAB lesen
% dieselben Dateien, so spielt der Zufallsgenerator keine Rolle. Spalten: u, y (ident_kont.csv: t, u, y).

ordner = fileparts(mfilename('fullpath'));
rng(1);

% ARMAX-System nach Ljung: y(t) - 1.5 y(t-1) + 0.7 y(t-2) = u(t-1) + 0.5 u(t-2) + e(t) - e(t-1) + 0.2 e(t-2)
N = 1000;
u = idinput(N, 'rbs');
e = 0.5 * randn(N, 1);
y = filter([0 1 0.5], [1 -1.5 0.7], u) + filter([1 -1 0.2], [1 -1.5 0.7], e);
writematrix([u y], fullfile(ordner, 'ident_armax.csv'));

% Box-Jenkins-System: y = (q^-1 + 0.5 q^-2)/(1 - 1.2 q^-1 + 0.5 q^-2) u + (1 + 0.5 q^-1)/(1 - 0.8 q^-1) e
u = idinput(N, 'rbs', [0 0.5]);
e = 0.3 * randn(N, 1);
y = filter([0 1 0.5], [1 -1.2 0.5], u) + filter([1 0.5], [1 -0.8], e);
writematrix([u y], fullfile(ordner, 'ident_bj.csv'));

% Zeitkontinuierliche Strecke 2/(s^2 + 0.8 s + 1), Ts = 0.1 s, Halteglied, Messrauschen
Ts = 0.1; N = 800;
t = (0:N-1)' * Ts;
u = idinput(N, 'rbs', [0 0.1]);
y = lsim(tf(2, [1 0.8 1]), u, t, 'zoh') + 0.02 * randn(N, 1);
writematrix([t u y], fullfile(ordner, 'ident_kont.csv'));
end
