function v = tfden(G)
[~, d] = tfdata(tf(G), 'v');
d = kuerzen(d);
v = d / d(1);
end
