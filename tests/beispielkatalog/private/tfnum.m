function v = tfnum(G)
[n, d] = tfdata(tf(G), 'v');
d = kuerzen(d);
v = kuerzen(n) / d(1);
end
