function p = kuerzen(p)
% führende (fast) Nullen weglassen
p = p(:)';
k = find(abs(p) > 1e-12 * max(abs(p)), 1);
if isempty(k), p = 0; else, p = p(k:end); end
end
