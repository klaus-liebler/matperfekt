% Testdateien für den .mat-Import (web/src/script/mat-file.ts, web/test/mat-file.test.ts).
% Selbst erzeugt, keine Daten von MathWorks. Lauf:
%   matlab -batch "cd('C:/repos/matperfekt/tests/matlab-vergleich'); mat_fixtures"
out = fullfile('..', '..', 'web', 'test', 'fixtures', 'mat');
if ~exist(out, 'dir'), mkdir(out); end

a = 2.5;                         % Skalar
v = [1 2 3 4];                   % Zeilenvektor
c = [1; -2; 3.5];                % Spaltenvektor
M = [1 2 3; 4 5 6];              % 2x3-Matrix (spaltenweise gespeichert)
s32 = single([0.5 1.5]);         % single
i8 = int8([-3 7]);               % Ganzzahlen
u16 = uint16(65535);
i32 = int32([1 2; 3 4]);
u64 = uint64(12345678901);
b = true;                        % logical
bv = logical([1 0 1]);
z = 3 + 4i;                      % komplex
zv = [1+2i, 3-1i];
txt = 'Hallo Welt';              % char
umlaut = 'Größe Ü';              % char mit Umlauten (UTF-16)
chm = ['abc'; 'xyz'];            % char-Matrix
leer = [];                       % leer
t = (0:0.1:0.5)';
st.name = 'Messung';             % struct, geschachtelt
st.k = 3;
st.daten.t = [0 1 2];
st.daten.y = [0 0.5 0.9];
sa(1).x = 1; sa(2).x = 2;        % struct array
ce = {1, 'zwei', [3 4]};         % cell
sp = sparse([1 3], [1 2], [5 6], 3, 2);  % sparse
fh = @(x) x.^2;                  % Funktionshandle (wird übersprungen)
nanv = [NaN Inf -Inf 0];
big = sin(0:0.001:10);           % 10001 Werte

names = {'a','v','c','M','s32','i8','u16','i32','u64','b','bv','z','zv','txt','umlaut','chm','leer','t','st','sa','ce','sp','fh','nanv','big'};
save(fullfile(out, 'typen-v6.mat'), names{:}, '-v6');
save(fullfile(out, 'typen-v7.mat'), names{:}, '-v7');
% Ein Objekt der System Identification Toolbox: MCOS, wird mit Meldung übersprungen
if exist('iddata', 'file')
    u2 = sin((0:99)'/5); y2 = filter(0.3, [1 -0.7], u2);
    dat = iddata(y2, u2, 0.08);
    save(fullfile(out, 'objekt-v7.mat'), 'u2', 'y2', 'dat', '-v7');
end
% v7.3 (HDF5): wird mit Meldung abgelehnt
x73 = [1 2 3];
save(fullfile(out, 'hdf5-v73.mat'), 'x73', '-v7.3');
disp('fertig');
