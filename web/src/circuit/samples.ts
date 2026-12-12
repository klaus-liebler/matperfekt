// Beispielschaltungen für „Neu ▸ Schaltung“ (SPICE-Netzlisten wie in LTspice). Dieselben Netzlisten rechnet
// test/circuit.test.ts und prüft die Ergebnisse gegen die analytische Lösung.

/** Leere Schaltung: Titelzeile, eine Analyse, .end */
export const NEW_CIRCUIT = `* Neue Schaltung (erste Zeile ist der Titel)
V1 in 0 PULSE(0 1 0 1u 1u 5m 10m) AC 1
R1 in out 1k
C1 out 0 1u
.tran 10m
.end
`;

export const CIRCUIT_EXAMPLES: { name: string; text: string }[] = [
  { name: 'RC-Tiefpass', text: `* RC-Tiefpass: Sprungantwort und Frequenzgang (τ = R·C = 1 ms, f_g = 159 Hz)
V1 in 0 PULSE(0 1 0 1u 1u 10m 20m) AC 1
R1 in out 1k
C1 out 0 1u
.tran 10u 5m
.ac dec 20 1 100k
.meas tran t63 WHEN V(out)=0.632 RISE=1
.end
` },
  { name: 'Einweggleichrichter', text: `* Einweggleichrichter mit Glättungskondensator
V1 in 0 SINE(0 10 50)
D1 in out D1N4148
C1 out 0 100u
R1 out 0 1k
.model D1N4148 D(IS=2.52n RS=0.568 N=1.752 CJO=4p M=0.4 TT=20n BV=100)
.tran 0 100m 0 50u
.meas tran ripple PP V(out) FROM=60m TO=100m
.end
` },
  { name: 'Transistorverstärker', text: `* Emitterschaltung: Arbeitspunkt, Frequenzgang und Kennlinie
VCC vcc 0 12
VIN in 0 SINE(0 10m 1k) AC 1
C1 in b 10u
R1 vcc b 47k
R2 b 0 10k
RC vcc c 2.2k
RE e 0 470
CE e 0 100u
Q1 c b e BC547B
.model BC547B NPN(IS=2.39E-14 BF=294.3 VAF=63.2 IKF=0.1357 ISE=3.545E-15 NE=1.6 BR=7.946 VAR=25.9 IKR=0.1144 RB=1 RE=0.1 RC=1 CJE=1.1E-11 CJC=4.5E-12 TF=4.1E-10 TR=6.4E-8)
.op
.ac dec 20 10 10meg
.tran 0 3m
.end
` },
];
