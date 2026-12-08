% Kennwerte einer Messreihe mit lokaler Funktion
messung = [0.1 0.4 0.62 0.75 0.85 0.9 0.94 0.96];
tm = 0:0.5:3.5;
[tau, kEnd] = kennwerte(tm, messung);
fprintf('Endwert %.2f, 63-%%-Zeit %.2f s\n', kEnd, tau);
art = 'pt1';
switch art
    case 'pt1'
        disp('Modell: PT1');
    case {'pt2', 'pt3'}
        disp('Modell: höhere Ordnung');
    otherwise
        disp('unbekannt');
end

function [tau, kEnd] = kennwerte(t, y)
    kEnd = y(end);
    ziel = 0.632 * kEnd;
    tau = t(end);
    for i = 1:length(y)
        if y(i) >= ziel
            tau = t(i);
            break;
        end
    end
end
