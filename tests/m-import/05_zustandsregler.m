% Zustandsregler für einen Doppelintegrator
A = [0 1; 0 0];
B = [0; 1];
C = [1 0];
D = 0;
Co = ctrb(A, B);
if rank(Co) == 2
    disp('steuerbar');
end
p = [-2 -3];
K = place(A, B, p);
Ag = A - B * K;
sys = ss(Ag, B, C, D);
V = -1 / (C * inv(Ag) * B);
fprintf('K = [%g %g], V = %g\n', K(1, 1), K(1, 2), V);
step(V * sys);
