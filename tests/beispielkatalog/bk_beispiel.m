function R = bk_beispiel(R)
% Vorlage: gleiche Kennungen wie Beispielkatalog.Beispiel.cs
R = t(R, 'rt.ctm.cruise.c2d.num', @() tfnum(c2d(tf(1, [1000 50]), 0.02)));
R = t(R, 'rt.ctm.cruise.c2d.den', @() tfden(c2d(tf(1, [1000 50]), 0.02)));
end
