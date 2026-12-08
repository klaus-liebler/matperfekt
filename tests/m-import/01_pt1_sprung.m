% Sprungantwort eines PT1-Glieds, analytisch und mit tf
K = 2;      % Verstärkung
T = 0.5;    % Zeitkonstante in s
t = linspace(0, 3, 301);
y = K * (1 - exp(-t / T));
G = tf(K, [T 1]);
figure;
plot(t, y, 'b-', 'LineWidth', 2);
hold on;
step(G);
grid on;
xlabel('t in s'); ylabel('y'); title('PT1-Sprungantwort');
legend('analytisch', 'tf');
fprintf('y(T) = %.4f (63.2 %% von K)\n', y(51));
