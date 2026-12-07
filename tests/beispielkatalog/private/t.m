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
