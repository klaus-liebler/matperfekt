% Offener Kreis, Bode-Diagramm und Reserven
s = tf('s');
G0 = 10 / (s * (1 + 0.5*s) * (1 + 0.1*s));
figure; bode(G0); grid on;
[Gm, Pm, Wcg, Wcp] = margin(G0);
fprintf('Amplitudenreserve %.2f dB, Phasenreserve %.1f Grad\n', 20*log10(Gm), Pm);
margin(G0);
if Pm < 30
    disp('Phasenreserve zu klein');
else
    disp('Phasenreserve ausreichend');
end
