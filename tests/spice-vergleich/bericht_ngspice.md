# Schaltungsvergleich mit ngspice 42

Erzeugt von `SpiceVergleichTests`. Abweichung: Kurven bezogen auf den Wertebereich, ac in dB bzw. Grad, op und .meas relativ.

| Schaltung | Größe | Abweichung | Toleranz | Ergebnis | Hinweis |
|---|---|---|---|---|---|
| bjt-ac | ac V(b) Betrag | 0.000305 | 0.1 | gleich | in dB |
| bjt-ac | ac V(b) Phase | 0.00104 | 1 | gleich | in Grad |
| bjt-ac | ac V(c) Betrag | 0.012 | 0.1 | gleich | in dB |
| bjt-ac | ac V(c) Phase | 0.0388 | 1 | gleich | in Grad |
| bjt-ac | ac V(e) Betrag | 0.012 | 0.1 | gleich | in dB |
| bjt-ac | ac V(e) Phase | 0.0388 | 1 | gleich | in Grad |
| bjt-ac | ac V(in) Betrag | 0 | 0.1 | gleich | in dB |
| bjt-ac | ac V(in) Phase | 0 | 1 | gleich | in Grad |
| bjt-ac | ac V(out) Betrag | 0.012 | 0.1 | gleich | in dB |
| bjt-ac | ac V(out) Phase | 0.0388 | 1 | gleich | in Grad |
| bjt-ac | ac V(vcc) | 0 | 1E-12 | gleich | beide ohne Wechselanteil |
| bjt-ac | ac I(VCC) Betrag | 0.012 | 0.1 | gleich | in dB |
| bjt-ac | ac I(VCC) Phase | 0.0388 | 1 | gleich | in Grad |
| bjt-ac | ac I(VIN) Betrag | 0.0113 | 0.1 | gleich | in dB |
| bjt-ac | ac I(VIN) Phase | 0.0369 | 1 | gleich | in Grad |
| bjt-dc | dc V(b) | 2.8E-05 | 0.005 | gleich | größte bei V1 = 1.02 |
| bjt-dc | dc V(c) | 5.86E-05 | 0.005 | gleich | größte bei V1 = 0.85 |
| bjt-dc | dc V(in) | 0 | 0.005 | gleich |  |
| bjt-dc | dc V(vcc) | 0 | 0.005 | gleich |  |
| bjt-dc | dc I(V1) | 1.53E-05 | 0.005 | gleich | größte bei V1 = 1.02 |
| bjt-dc | dc I(VCC) | 5.9E-05 | 0.005 | gleich | größte bei V1 = 0.85 |
| bquelle-tran | tran V(in) | 2.26E-15 | 0.01 | gleich | größte bei t = 0.001491 |
| bquelle-tran | tran V(lim) | 4.52E-15 | 0.01 | gleich | größte bei t = 0.001491 |
| bquelle-tran | tran V(sq) | 0.0005 | 0.01 | gleich | größte bei t = 0.0001264 |
| bquelle-tran | tran I(V1) | 0 | 0.01 | gleich |  |
| diode-dc | dc V(a) | 0 | 0.005 | gleich |  |
| diode-dc | dc V(k) | 5.3E-05 | 0.005 | gleich | größte bei V1 = 0.76 |
| diode-dc | dc I(V1) | 4.1E-05 | 0.005 | gleich | größte bei V1 = 0.76 |
| gleichrichter-tran | tran V(in) | 2.86E-15 | 0.01 | gleich | größte bei t = 0.05977 |
| gleichrichter-tran | tran V(out) | 4.01E-06 | 0.01 | gleich | größte bei t = 0.04339 |
| gleichrichter-tran | tran I(V1) | 0.000416 | 0.01 | gleich | größte bei t = 0.0003456 |
| gleichrichter-tran | .meas vmax | 5.73E-07 | 0.005 | gleich | 9.27381 statt 9.27381 |
| gleichrichter-tran | .meas vmin | 1E-06 | 0.005 | gleich | 7.76462 statt 7.76461 |
| integrator-ac | ac V(in) Betrag | 0 | 0.1 | gleich | in dB |
| integrator-ac | ac V(in) Phase | 0 | 1 | gleich | in Grad |
| integrator-ac | ac V(m) Betrag | 5.79E-15 | 0.1 | gleich | in dB |
| integrator-ac | ac V(m) Phase | 1.27E-14 | 1 | gleich | in Grad |
| integrator-ac | ac V(out) Betrag | 5.79E-15 | 0.1 | gleich | in dB |
| integrator-ac | ac V(out) Phase | 2.54E-14 | 1 | gleich | in Grad |
| integrator-ac | ac I(V1) Betrag | 0 | 0.1 | gleich | in dB |
| integrator-ac | ac I(V1) Phase | 0 | 1 | gleich | in Grad |
| mos-dc | dc V(d) | 1.95E-15 | 0.005 | gleich | größte bei VD = 5 |
| mos-dc | dc V(g) | 0 | 0.005 | gleich |  |
| mos-dc | dc I(VD) | 7.89E-16 | 0.005 | gleich | größte bei VD = 2.5 |
| mos-dc | dc I(VG) | 0 | 0.005 | gleich |  |
| mos-tran | tran V(in) | 6.62E-15 | 0.01 | gleich | größte bei t = 8.4E-08 |
| mos-tran | tran V(out) | 0.00011 | 0.01 | gleich | größte bei t = 1.135E-08 |
| mos-tran | tran V(vdd) | 0 | 0.01 | gleich |  |
| mos-tran | tran I(VDD) | 7.21E-05 | 0.01 | gleich | größte bei t = 8.353E-08 |
| mos-tran | tran I(VIN) | 9.24E-05 | 0.01 | gleich | größte bei t = 6.144E-08 |
| rc-ac | ac V(in) Betrag | 0 | 0.1 | gleich | in dB |
| rc-ac | ac V(in) Phase | 0 | 1 | gleich | in Grad |
| rc-ac | ac V(out) Betrag | 3.86E-15 | 0.1 | gleich | in dB |
| rc-ac | ac V(out) Phase | 1.27E-14 | 1 | gleich | in Grad |
| rc-ac | ac I(V1) Betrag | 3.86E-15 | 0.1 | gleich | in dB |
| rc-ac | ac I(V1) Phase | 2.54E-14 | 1 | gleich | in Grad |
| rc-step | – | – | – | – | keine Referenz |
| rc-tran | tran V(in) | 1.11E-16 | 0.01 | gleich | größte bei t = 2.419E-07 |
| rc-tran | tran V(out) | 3.76E-06 | 0.01 | gleich | größte bei t = 4.577E-07 |
| rc-tran | tran I(V1) | 3.74E-06 | 0.01 | gleich | größte bei t = 4.577E-07 |
| rc-tran | .meas vend | 3.66E-08 | 0.005 | gleich | 0.993259 statt 0.993259 |
| rc-tran | .meas t50 | 8.24E-07 | 0.005 | gleich | 0.000693648 statt 0.000693649 |
| rlc-ac | ac V(a) Betrag | 9.64E-15 | 0.1 | gleich | in dB |
| rlc-ac | ac V(a) Phase | 1.53E-13 | 1 | gleich | in Grad |
| rlc-ac | ac V(in) Betrag | 0 | 0.1 | gleich | in dB |
| rlc-ac | ac V(in) Phase | 0 | 1 | gleich | in Grad |
| rlc-ac | ac V(out) Betrag | 9.64E-15 | 0.1 | gleich | in dB |
| rlc-ac | ac V(out) Phase | 6.36E-14 | 1 | gleich | in Grad |
| rlc-ac | ac I(V1) Betrag | 2.51E-12 | 0.1 | gleich | in dB |
| rlc-ac | ac I(V1) Phase | 1.53E-13 | 1 | gleich | in Grad |
| rlc-tran | tran V(a) | 9.09E-05 | 0.01 | gleich | größte bei t = 8.793E-07 |
| rlc-tran | tran V(in) | 5.55E-17 | 0.01 | gleich | größte bei t = 3.906E-07 |
| rlc-tran | tran V(out) | 0.000157 | 0.01 | gleich | größte bei t = 5.747E-06 |
| rlc-tran | tran I(V1) | 0.000259 | 0.01 | gleich | größte bei t = 8.793E-07 |
| rlc-tran | .meas vmax | 9.14E-05 | 0.005 | gleich | 1.60474 statt 1.60459 |
| rlc-tran | .meas tmax | 3.08E-06 | 0.005 | gleich | 5.59086E-05 statt 5.59084E-05 |
| teiler-op | op V(a) | 0 | 0.0001 | gleich | 10 statt 10 |
| teiler-op | op V(b) | 7.41E-07 | 0.0001 | gleich | 6.29629 statt 6.2963 |
| teiler-op | op V(c) | 1.13E-05 | 0.0001 | gleich | 3.5185 statt 3.51854 |
| teiler-op | op V(d) | 1.06E-05 | 0.0001 | gleich | 2.83643 statt 2.8364 |
| teiler-op | op I(V1) | 3.05E-06 | 0.0001 | gleich | -0.00586421 statt -0.00586419 |

80 gleich, 0 abweichend, 1 ohne Referenz.
