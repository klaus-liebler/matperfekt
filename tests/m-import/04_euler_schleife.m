% Explizites Euler-Verfahren für dx/dt = -a x + u
a = 2; u = 1; h = 0.01; tEnd = 3;
N = round(tEnd / h);
x = zeros(1, N + 1);
t = (0:N) * h;
for k = 1:N
    x(k + 1) = x(k) + h * (-a * x(k) + u);
end
xEnd = x(end);
fprintf('x(%g) = %.5f, exakt %.5f\n', tEnd, xEnd, (1 - exp(-a * tEnd)) / a);
plot(t, x, t, (1 - exp(-a * t)) / a, '--');
legend('Euler', 'exakt');
