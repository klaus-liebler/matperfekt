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
