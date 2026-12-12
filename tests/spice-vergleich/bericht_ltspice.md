# Schaltungsvergleich mit LTspice 26.2.1.3

Erzeugt von `SpiceVergleichTests`. Abweichung: Kurven bezogen auf den Wertebereich, ac in dB bzw. Grad, op und .meas relativ.

| Schaltung | Größe | Abweichung | Toleranz | Ergebnis | Hinweis |
|---|---|---|---|---|---|
| bjt-ac | ac V(b) Betrag | 9.46E-06 | 0.1 | gleich | in dB |
| bjt-ac | ac V(b) Phase | 3.21E-05 | 1 | gleich | in Grad |
| bjt-ac | ac V(c) Betrag | 0.000377 | 0.1 | gleich | in dB |
| bjt-ac | ac V(c) Phase | 0.00122 | 1 | gleich | in Grad |
| bjt-ac | ac V(e) Betrag | 0.000377 | 0.1 | gleich | in dB |
| bjt-ac | ac V(e) Phase | 0.00122 | 1 | gleich | in Grad |
| bjt-ac | ac V(in) Betrag | 0 | 0.1 | gleich | in dB |
| bjt-ac | ac V(in) Phase | 0 | 1 | gleich | in Grad |
| bjt-ac | ac V(out) Betrag | 0.000377 | 0.1 | gleich | in dB |
| bjt-ac | ac V(out) Phase | 0.00122 | 1 | gleich | in Grad |
| bjt-ac | ac V(vcc) | 0 | 1E-12 | gleich | beide ohne Wechselanteil |
| bjt-ac | ac I(VCC) Betrag | 0.000377 | 0.1 | gleich | in dB |
| bjt-ac | ac I(VCC) Phase | 0.00122 | 1 | gleich | in Grad |
| bjt-ac | ac I(VIN) Betrag | 0.0004 | 0.1 | gleich | in dB |
| bjt-ac | ac I(VIN) Phase | 0.00116 | 1 | gleich | in Grad |
| bjt-dc | dc V(b) | 2.94E-05 | 0.005 | gleich | größte bei V1 = 2 |
| bjt-dc | dc V(c) | 6.15E-05 | 0.005 | gleich | größte bei V1 = 0.85 |
| bjt-dc | dc V(in) | 0 | 0.005 | gleich |  |
| bjt-dc | dc V(vcc) | 0 | 0.005 | gleich |  |
| bjt-dc | dc I(V1) | 1.6E-05 | 0.005 | gleich | größte bei V1 = 2 |
| bjt-dc | dc I(VCC) | 6.16E-05 | 0.005 | gleich | größte bei V1 = 0.86 |
| bquelle-tran | tran V(in) | 5.98E-05 | 0.01 | gleich | größte bei t = 0.0007264 |
| bquelle-tran | tran V(lim) | 0.00372 | 0.01 | gleich | größte bei t = 0.001416 |
| bquelle-tran | tran V(sq) | 0.000485 | 0.01 | gleich | größte bei t = 0.0006264 |
| bquelle-tran | tran I(V1) | 0 | 0.01 | gleich |  |
| diode-dc | dc V(a) | 0 | 0.005 | gleich |  |
| diode-dc | dc V(k) | 5.36E-05 | 0.005 | gleich | größte bei V1 = 0.76 |
| diode-dc | dc I(V1) | 2E-05 | 0.005 | gleich | größte bei V1 = 2 |
| gleichrichter-tran | tran V(in) | 1.93E-06 | 0.01 | gleich | größte bei t = 0.01501 |
| gleichrichter-tran | tran V(out) | 5.68E-05 | 0.01 | gleich | größte bei t = 0.0003056 |
| gleichrichter-tran | tran I(V1) | 0.00307 | 0.01 | gleich | größte bei t = 0.0002456 |
| gleichrichter-tran | .meas vmax | 2.79E-07 | 0.005 | gleich | 9.27381 statt 9.27381 |
| gleichrichter-tran | .meas vmin | 9.03E-06 | 0.005 | gleich | 7.76462 statt 7.76469 |
| integrator-ac | ac V(in) Betrag | 0 | 0.1 | gleich | in dB |
| integrator-ac | ac V(in) Phase | 0 | 1 | gleich | in Grad |
| integrator-ac | ac V(m) Betrag | 8.68E-15 | 0.1 | gleich | in dB |
| integrator-ac | ac V(m) Phase | 1.91E-14 | 1 | gleich | in Grad |
| integrator-ac | ac V(out) Betrag | 9.64E-15 | 0.1 | gleich | in dB |
| integrator-ac | ac V(out) Phase | 2.54E-14 | 1 | gleich | in Grad |
| integrator-ac | ac I(V1) Betrag | 0 | 0.1 | gleich | in dB |
| integrator-ac | ac I(V1) Phase | 0 | 1 | gleich | in Grad |
| mos-dc | dc V(d) | 0 | 0.005 | gleich |  |
| mos-dc | dc V(g) | 0 | 0.005 | gleich |  |
| mos-dc | dc I(VD) | 2.27E-09 | 0.005 | gleich | größte bei VD = 5 |
| mos-dc | dc I(VG) | 0 | 0.005 | gleich |  |
| mos-tran | tran V(in) | 1.32E-14 | 0.02 | gleich | größte bei t = 8.4E-08 |
| mos-tran | tran V(out) | 0.0149 | 0.02 | gleich | größte bei t = 1.115E-08 |
| mos-tran | tran V(vdd) | 0 | 0.02 | gleich |  |
| rc-ac | ac V(in) Betrag | 0 | 0.1 | gleich | in dB |
| rc-ac | ac V(in) Phase | 0 | 1 | gleich | in Grad |
| rc-ac | ac V(out) Betrag | 3.86E-15 | 0.1 | gleich | in dB |
| rc-ac | ac V(out) Phase | 1.27E-14 | 1 | gleich | in Grad |
| rc-ac | ac I(V1) Betrag | 5.79E-15 | 0.1 | gleich | in dB |
| rc-ac | ac I(V1) Phase | 2.54E-14 | 1 | gleich | in Grad |
| rc-step | tran [1] V(in) | 0 | 0.01 | gleich |  |
| rc-step | tran [1] V(out) | 1.72E-05 | 0.01 | gleich | größte bei t = 4.577E-07 |
| rc-step | tran [1] I(V1) | 1.72E-05 | 0.01 | gleich | größte bei t = 4.577E-07 |
| rc-step | tran [2] V(in) | 1.11E-16 | 0.01 | gleich | größte bei t = 8.893E-07 |
| rc-step | tran [2] V(out) | 8.64E-06 | 0.01 | gleich | größte bei t = 4.577E-07 |
| rc-step | tran [2] I(V1) | 8.59E-06 | 0.01 | gleich | größte bei t = 4.577E-07 |
| rc-step | tran [3] V(in) | 0 | 0.01 | gleich |  |
| rc-step | tran [3] V(out) | 4.68E-06 | 0.01 | gleich | größte bei t = 4.577E-07 |
| rc-step | tran [3] I(V1) | 4.29E-06 | 0.01 | gleich | größte bei t = 4.577E-07 |
| rc-tran | tran V(in) | 1.11E-16 | 0.01 | gleich | größte bei t = 8.893E-07 |
| rc-tran | tran V(out) | 8.64E-06 | 0.01 | gleich | größte bei t = 4.577E-07 |
| rc-tran | tran I(V1) | 8.59E-06 | 0.01 | gleich | größte bei t = 4.577E-07 |
| rc-tran | .meas vend | 6.29E-10 | 0.005 | gleich | 0.993259 statt 0.993259 |
| rc-tran | .meas t50 | 1.46E-06 | 0.005 | gleich | 0.000693648 statt 0.000693649 |
| rlc-ac | ac V(a) Betrag | 8.68E-05 | 0.1 | gleich | in dB |
| rlc-ac | ac V(a) Phase | 0.000286 | 1 | gleich | in Grad |
| rlc-ac | ac V(in) Betrag | 0 | 0.1 | gleich | in dB |
| rlc-ac | ac V(in) Phase | 0 | 1 | gleich | in Grad |
| rlc-ac | ac V(out) Betrag | 8.68E-05 | 0.1 | gleich | in dB |
| rlc-ac | ac V(out) Phase | 0.000286 | 1 | gleich | in Grad |
| rlc-ac | ac I(V1) Betrag | 8.68E-05 | 0.1 | gleich | in dB |
| rlc-ac | ac I(V1) Phase | 0.000286 | 1 | gleich | in Grad |
| rlc-tran | tran V(a) | 4.72E-05 | 0.01 | gleich | größte bei t = 8.793E-07 |
| rlc-tran | tran V(in) | 5.55E-17 | 0.01 | gleich | größte bei t = 2.56E-07 |
| rlc-tran | tran V(out) | 0.000104 | 0.01 | gleich | größte bei t = 3.747E-06 |
| rlc-tran | tran I(V1) | 0.000134 | 0.01 | gleich | größte bei t = 8.793E-07 |
| rlc-tran | .meas vmax | 1.87E-05 | 0.005 | gleich | 1.60474 statt 1.60477 |
| rlc-tran | .meas tmax | 3.98E-05 | 0.005 | gleich | 5.59086E-05 statt 5.59108E-05 |
| teiler-op | op V(a) | 0 | 0.0001 | gleich | 10 statt 10 |
| teiler-op | op V(b) | 2.14E-07 | 0.0001 | gleich | 6.29629 statt 6.2963 |
| teiler-op | op V(c) | 3.25E-06 | 0.0001 | gleich | 3.5185 statt 3.51851 |
| teiler-op | op V(d) | 3.06E-06 | 0.0001 | gleich | 2.83643 statt 2.83643 |
| teiler-op | op I(V1) | 8.8E-07 | 0.0001 | gleich | -0.00586421 statt -0.0058642 |

87 gleich, 0 abweichend, 0 ohne Referenz.
