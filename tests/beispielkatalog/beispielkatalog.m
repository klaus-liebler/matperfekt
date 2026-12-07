function beispielkatalog(datei)
% BEISPIELKATALOG  Rechnet die Beispiele aus tests/beispielkatalog/katalog.md in MATLAB und schreibt sie als JSON.
%
%   beispielkatalog            schreibt matlab_ergebnisse.json neben diese Datei
%   beispielkatalog(datei)     schreibt in die angegebene Datei
%
% Die Aufgaben stehen nach Fachgebiet in bk_*.m, jede mit einer Kennung. Dieselben Kennungen rechnet MatPerfekt
% in dotnet/MatPerfekt.Tests/Beispielkatalog*.cs. Die Sollwerte der Quellen stehen dort, MATLAB liefert die
% zweite, genauere Referenz. Hilfsfunktionen (t, tfnum, schreiben, ...) liegen in private/.
%
% Benötigt: MATLAB mit Control System Toolbox. Aufgaben mit fehlender Toolbox werden mit ihrem Fehlertext
% vermerkt und nicht verglichen.

if nargin < 1
    datei = fullfile(fileparts(mfilename('fullpath')), 'matlab_ergebnisse.json');
end
if exist('OCTAVE_VERSION', 'builtin')
    pkg load control
end

R = cell(0, 3);   % {Kennung, Wert, Fehlertext}
teile = dir(fullfile(fileparts(mfilename('fullpath')), 'bk_*.m'));
for k = 1:numel(teile)
    [~, name] = fileparts(teile(k).name);
    try
        R = feval(name, R);
    catch e
        R(end + 1, :) = {name, [], e.message};
    end
end
schreiben(datei, R);
fprintf('%d Aufgaben nach %s geschrieben\n', size(R, 1), datei);
end
