function v = margen(G)
[Gm, Pm, Wcg, Wcp] = margin(G);
v = [Gm Pm Wcg Wcp];
end
