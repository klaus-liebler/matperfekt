# Vergleich MatPerfekt gegen Octave

Quelle: `octave_ergebnisse.json`, Octave 8.4.0, control 4.0.1, gerechnet 2026-12-06 17:53:44. Erzeugt von `MatlabVergleichTests.Bericht`.

- **Abweichung**: 10
- nur Info: 2
- gleich: 215
- dort nicht gerechnet: 53

| Kennung | Ergebnis | Abweichung | Toleranz | Hinweis |
|---|---|---|---|---|
| `interp.pchip` | **Abweichung** | Infinity | 1E-09 | zu weit weg; erwartet 1×6 [NaN, NaN, 13.211, 29.031, NaN, NaN], erhalten 1×6 [19.368, 13.632, 13.211, 29.031, 7.48, 12.56] |
| `la.mldivide.wide` | **Abweichung** | 3.09e-2 | 1E-09 | zu weit weg; erwartet 4×1 [0.013883, 0.027625, 0.031433, 0.0043825], erhalten 4×1 [0, 0, 0.062317, 0.00097371] |
| `lsim.rechteck` | **Abweichung** | 2.17e-2 | 1E-07 | zu weit weg; erwartet 61×1 [0, 0.0048258, 0.018558, 0.040005, 0.06793, 0.1011, 0.13834, 0.17854, …], erhalten 1×61 [0, 0.0048258, 0.018558, 0.040005, 0.06793, 0.1011, 0.13834, 0.17854, …] |
| `margin.g1` | **Abweichung** | Infinity | 1E-06 | zu weit weg; erwartet 1×4 [Inf, 180, NaN, NaN], erhalten 1×4 [Inf, Inf, Inf, NaN] |
| `ode.vdp.standard.anzahl` | **Abweichung** | 1.79e-1 | 1E-09 | zu weit weg; erwartet 1×1 [201], erhalten 1×1 [237] |
| `ode.vdp.standard.ende` | **Abweichung** | 1.12e-1 | 1E-06 | zu weit weg; erwartet 1×2 [2.0074, -0.071766], erhalten 1×2 [2.0172, 0.040393] |
| `ode.vdp.standard.t10` | **Abweichung** | 2.07e-1 | 1E-06 | zu weit weg; erwartet 1×10 [0, 0.017032, 0.034065, 0.051097, 0.068129, 0.093678, 0.11923, 0.14477, …], erhalten 1×10 [0, 2.5119E-05, 5.0238E-05, 7.5357E-05, 0.00010048, 0.00022607, 0.00035166, 0.00047726, …] |
| `ode23.vdp.standard.anzahl` | **Abweichung** | 5.81e-2 | 1E-09 | zu weit weg; erwartet 1×1 [172], erhalten 1×1 [162] |
| `ode23.vdp.standard.t10` | **Abweichung** | 2.71e-1 | 1E-06 | zu weit weg; erwartet 1×10 [0, 0.017783, 0.044457, 0.084468, 0.13668, 0.19987, 0.27379, 0.35918, …], erhalten 1×10 [0, 4E-05, 0.00024, 0.00124, 0.00624, 0.03124, 0.076825, 0.13808, …] |
| `ric.place.mimo.k` | **Abweichung** | 1.16e+1 | 1E-06 | zu weit weg; erwartet 2×3 [3.4615, 0.69231, 2.8846, 0.57692, 0.57692, 0.11538], erhalten 2×3 [12, -6, 7, -11, 1, -4] |
| `ode15s.robertson.standard.anzahl` | nur Info | 3.34e+0 | 1E-09 | zu weit weg; erwartet 1×1 [62], erhalten 1×1 [269] |
| `ode23s.robertson.standard.anzahl` | nur Info | 2.81e-1 | 1E-09 | zu weit weg; erwartet 1×1 [32], erhalten 1×1 [23] |
| `bode.g1.betrag` | gleich | 1.11e-16 | 1E-09 |  |
| `bode.g1.phase` | gleich | 0e+0 | 1E-08 |  |
| `bode.g3.phase` | gleich | 0e+0 | 1E-08 |  |
| `bode.g4.betrag` | gleich | 2.78e-17 | 1E-09 |  |
| `bode.g4.phase` | gleich | 0e+0 | 1E-08 |  |
| `c2d.pole` | gleich | 4.48e-16 | 1E-09 |  |
| `c2d.ss.den` | gleich | 0e+0 | 1E-09 |  |
| `c2d.ss.num` | gleich | 1.39e-16 | 1E-09 |  |
| `c2d.tustin.den` | gleich | 1.22e-15 | 1E-09 |  |
| `c2d.tustin.num` | gleich | 5.2e-18 | 1E-09 |  |
| `c2d.zoh.den` | gleich | 1.11e-16 | 1E-09 |  |
| `c2d.zoh.g2.den` | gleich | 2.22e-16 | 1E-09 |  |
| `c2d.zoh.g2.num` | gleich | 5.41e-16 | 1E-09 |  |
| `c2d.zoh.num` | gleich | 1.39e-16 | 1E-09 |  |
| `fft.auffuellen` | gleich | 3.06e-16 | 1E-09 |  |
| `fft.betrag` | gleich | 6.67e-16 | 1E-09 |  |
| `fft.gerade` | gleich | 2.03e-15 | 1E-09 |  |
| `fft.ifft` | gleich | 2.61e-15 | 1E-09 |  |
| `fft.ungerade` | gleich | 1.24e-15 | 1E-09 |  |
| `fft.winkel` | gleich | 1.5e-15 | 1E-09 |  |
| `freqresp.diskret` | gleich | 1.98e-15 | 1E-09 |  |
| `freqresp.g2` | gleich | 0e+0 | 1E-09 |  |
| `impulse.g1` | gleich | 1.65e-4 | 0.001 |  |
| `impulse.g2` | gleich | 1.97e-5 | 0.001 |  |
| `interp.extrap` | gleich | 0e+0 | 1E-09 |  |
| `interp.linear` | gleich | 0e+0 | 1E-09 |  |
| `interp.nearest` | gleich | 0e+0 | 1E-09 |  |
| `interp.next` | gleich | 0e+0 | 1E-09 |  |
| `interp.pchip.aussen` | gleich | 0e+0 | 1E-09 |  |
| `interp.previous` | gleich | 0e+0 | 1E-09 |  |
| `la.chol.pascal5` | gleich | 0e+0 | 1E-09 |  |
| `la.chol.s3` | gleich | 0e+0 | 1E-09 |  |
| `la.cond.1` | gleich | 3.95e-16 | 1E-09 |  |
| `la.cond.a3` | gleich | 1.96e-16 | 1E-09 |  |
| `la.cond.hilb6` | gleich | 8.75e-11 | 1E-06 |  |
| `la.cross` | gleich | 0e+0 | 1E-09 |  |
| `la.cumprod.1` | gleich | 0e+0 | 1E-09 |  |
| `la.cumsum.1` | gleich | 0e+0 | 1E-09 |  |
| `la.cumsum.2` | gleich | 0e+0 | 1E-09 |  |
| `la.det.a3` | gleich | 0e+0 | 1E-09 |  |
| `la.det.hilb6` | gleich | 1.23e-10 | 1E-06 |  |
| `la.det.magic4` | gleich | 0e+0 | 1E-09 |  |
| `la.dot` | gleich | 0e+0 | 1E-09 |  |
| `la.eig.a3` | gleich | 1.19e-15 | 1E-09 |  |
| `la.eig.defekt` | gleich | 0e+0 | 0.0001 |  |
| `la.eig.magic4` | gleich | 4.01e-15 | 1E-08 |  |
| `la.eig.rot` | gleich | 0e+0 | 1E-09 |  |
| `la.eig.unsym` | gleich | 8.33e-16 | 1E-09 |  |
| `la.eigsym.vektoren` | gleich | 5e-16 | 1E-09 |  |
| `la.eigsym.werte` | gleich | 1.42e-15 | 1E-09 |  |
| `la.eps.1` | gleich | 0e+0 | 1E-09 |  |
| `la.eps.1000` | gleich | 0e+0 | 1E-09 |  |
| `la.expm.ac` | gleich | 2.22e-16 | 1E-09 |  |
| `la.expm.defekt` | gleich | 0e+0 | 1E-09 |  |
| `la.expm.gross` | gleich | 7.24e-15 | 1E-09 |  |
| `la.expm.moler` | gleich | 8.15e-15 | 1E-08 |  |
| `la.hilb4` | gleich | 0e+0 | 1E-09 |  |
| `la.inv.a3` | gleich | 1.39e-17 | 1E-09 |  |
| `la.inv.cond` | gleich | 0e+0 | 1E-08 |  |
| `la.inv.hilb6` | gleich | 7.69e-11 | 1E-06 |  |
| `la.kron` | gleich | 0e+0 | 1E-09 |  |
| `la.lu.l` | gleich | 1.8e-16 | 1E-09 |  |
| `la.lu.p` | gleich | 0e+0 | 1E-09 |  |
| `la.lu.u` | gleich | 1.43e-16 | 1E-09 |  |
| `la.magic5` | gleich | 0e+0 | 1E-09 |  |
| `la.magic6` | gleich | 0e+0 | 1E-09 |  |
| `la.max.1` | gleich | 0e+0 | 1E-09 |  |
| `la.max.2` | gleich | 0e+0 | 1E-09 |  |
| `la.max.elem` | gleich | 0e+0 | 1E-09 |  |
| `la.min.1` | gleich | 0e+0 | 1E-09 |  |
| `la.mldivide.a3` | gleich | 2.22e-16 | 1E-09 |  |
| `la.mldivide.lsq` | gleich | 1.28e-15 | 1E-09 |  |
| `la.mldivide.matrix` | gleich | 1.39e-17 | 1E-09 |  |
| `la.mrdivide` | gleich | 0e+0 | 1E-09 |  |
| `la.norm.1` | gleich | 0e+0 | 1E-09 |  |
| `la.norm.2` | gleich | 1.89e-16 | 1E-09 |  |
| `la.norm.fro` | gleich | 1.45e-16 | 1E-09 |  |
| `la.norm.inf` | gleich | 0e+0 | 1E-09 |  |
| `la.norm.vec1` | gleich | 0e+0 | 1E-09 |  |
| `la.norm.vec2` | gleich | 0e+0 | 1E-09 |  |
| `la.norm.vecinf` | gleich | 0e+0 | 1E-09 |  |
| `la.null.hilb7` | gleich | 6.66e-15 | 1E-07 |  |
| `la.null.ones3` | gleich | 4.44e-16 | 1E-09 |  |
| `la.null.w` | gleich | 2.15e-16 | 1E-09 |  |
| `la.orth.a` | gleich | 5e-16 | 1E-09 |  |
| `la.orth.n3` | gleich | 2.78e-16 | 1E-09 |  |
| `la.pascal5` | gleich | 0e+0 | 1E-09 |  |
| `la.pinv.magic4` | gleich | 8.33e-17 | 1E-08 |  |
| `la.pinv.magic8` | gleich | 3.11e-15 | 1E-08 |  |
| `la.pinv.r42` | gleich | 2.55e-15 | 1E-09 |  |
| `la.prod.1` | gleich | 0e+0 | 1E-09 |  |
| `la.qr.q` | gleich | 5.55e-16 | 1E-09 |  |
| `la.qr.r` | gleich | 2.85e-15 | 1E-09 |  |
| `la.rank.hilb10` | gleich | 0e+0 | 1E-09 |  |
| `la.rank.magic4` | gleich | 0e+0 | 1E-09 |  |
| `la.rank.magic6` | gleich | 0e+0 | 1E-09 |  |
| `la.rank.tol` | gleich | 0e+0 | 1E-09 |  |
| `la.rcond.a3` | gleich | 5.55e-17 | 1E-06 |  |
| `la.schur.diag` | gleich | 5.74e-16 | 1E-09 |  |
| `la.sum.1` | gleich | 0e+0 | 1E-09 |  |
| `la.sum.2` | gleich | 0e+0 | 1E-09 |  |
| `la.svd.magic6` | gleich | 2.1e-15 | 1E-09 |  |
| `la.svd.s` | gleich | 1.89e-15 | 1E-09 |  |
| `la.svd.u12` | gleich | 9.44e-16 | 1E-09 |  |
| `la.svd.v` | gleich | 1.11e-16 | 1E-09 |  |
| `la.svd.werte` | gleich | 1.89e-15 | 1E-09 |  |
| `la.trace.a3` | gleich | 0e+0 | 1E-09 |  |
| `lsim.rampe` | gleich | 5.66e-16 | 1E-09 |  |
| `lsim.sinus` | gleich | 5.55e-16 | 1E-07 |  |
| `margin.g4` | gleich | 1.33e-15 | 0.001 |  |
| `margin.g5` | gleich | 7.72e-16 | 0.001 |  |
| `ode.skalar.ende` | gleich | 1.99e-12 | 1E-07 |  |
| `ode.vdp.ende` | gleich | 1.69e-11 | 1E-06 |  |
| `ode15s.robertson.ende` | gleich | 1.94e-6 | 0.0001 |  |
| `ode23.skalar.ende` | gleich | 2.25e-11 | 1E-07 |  |
| `ode23.vdp.ende` | gleich | 3e-11 | 1E-06 |  |
| `ode23s.robertson.ende` | gleich | 1.37e-7 | 0.0001 |  |
| `ode23s.vdp10.ende` | gleich | 1.1e-6 | 0.0001 |  |
| `poly.conv` | gleich | 0e+0 | 1E-09 |  |
| `poly.poly.a3` | gleich | 2.59e-15 | 1E-09 |  |
| `poly.poly.wurzeln` | gleich | 0e+0 | 1E-09 |  |
| `poly.polyfit` | gleich | 1.78e-15 | 1E-09 |  |
| `poly.polyval` | gleich | 0e+0 | 1E-09 |  |
| `poly.roots.3` | gleich | 1.22e-15 | 1E-09 |  |
| `poly.roots.komplex` | gleich | 5.39e-16 | 1E-09 |  |
| `poly.roots.mehrfach` | gleich | 3.6e-6 | 0.0001 |  |
| `poly.roots.nullen` | gleich | 0e+0 | 1E-09 |  |
| `ric.acker` | gleich | 0e+0 | 1E-09 |  |
| `ric.acker.komplex` | gleich | 0e+0 | 1E-09 |  |
| `ric.care.k` | gleich | 6.04e-16 | 1E-08 |  |
| `ric.care.l` | gleich | 3.09e-16 | 1E-08 |  |
| `ric.care.s` | gleich | 3.15e-16 | 1E-08 |  |
| `ric.care.x` | gleich | 7.77e-16 | 1E-08 |  |
| `ric.ctrb` | gleich | 0e+0 | 1E-09 |  |
| `ric.dare.k` | gleich | 5.55e-17 | 1E-08 |  |
| `ric.dare.x` | gleich | 3.52e-16 | 1E-08 |  |
| `ric.dlqe.e` | gleich | 6.94e-17 | 1E-08 |  |
| `ric.dlqe.m` | gleich | 1.14e-16 | 1E-08 |  |
| `ric.dlqe.p` | gleich | 3.95e-16 | 1E-08 |  |
| `ric.dlqe.z` | gleich | 3.95e-16 | 1E-08 |  |
| `ric.dlqr.k` | gleich | 5.55e-17 | 1E-08 |  |
| `ric.dlqr.s` | gleich | 3.52e-16 | 1E-08 |  |
| `ric.dlyap` | gleich | 1.89e-16 | 1E-09 |  |
| `ric.gram.c` | gleich | 2.78e-17 | 1E-10 |  |
| `ric.gram.diskret` | gleich | 1.59e-16 | 1E-10 |  |
| `ric.gram.o` | gleich | 1.11e-16 | 1E-10 |  |
| `ric.lqe.e` | gleich | 0e+0 | 1E-08 |  |
| `ric.lqe.l` | gleich | 1.11e-16 | 1E-08 |  |
| `ric.lqe.p` | gleich | 2.22e-16 | 1E-08 |  |
| `ric.lqr.k` | gleich | 4.44e-16 | 1E-08 |  |
| `ric.lqr.n` | gleich | 2.95e-16 | 1E-08 |  |
| `ric.lqr.p` | gleich | 6.47e-16 | 1E-08 |  |
| `ric.lqr.s` | gleich | 7.69e-16 | 1E-08 |  |
| `ric.lqr.sys` | gleich | 1.33e-15 | 1E-08 |  |
| `ric.lyap` | gleich | 3.33e-16 | 1E-09 |  |
| `ric.lyap.sylvester` | gleich | 2.22e-16 | 1E-09 |  |
| `ric.obsv` | gleich | 0e+0 | 1E-09 |  |
| `ric.place.komplex` | gleich | 7.61e-16 | 1E-09 |  |
| `ric.place.mimo.pole` | gleich | 3.89e-15 | 1E-08 |  |
| `ric.place.siso` | gleich | 4.44e-16 | 1E-09 |  |
| `stat.mean` | gleich | 0e+0 | 1E-09 |  |
| `stat.mean.2` | gleich | 0e+0 | 1E-09 |  |
| `stat.median` | gleich | 0e+0 | 1E-09 |  |
| `stat.median.2` | gleich | 0e+0 | 1E-09 |  |
| `stat.std` | gleich | 0e+0 | 1E-09 |  |
| `stat.std.1` | gleich | 0e+0 | 1E-09 |  |
| `stat.std.dim2` | gleich | 0e+0 | 1E-09 |  |
| `stat.std.gewichte` | gleich | 0e+0 | 1E-09 |  |
| `stat.trapz` | gleich | 0e+0 | 1E-09 |  |
| `stat.trapz.dim2` | gleich | 0e+0 | 1E-09 |  |
| `stat.var` | gleich | 0e+0 | 1E-09 |  |
| `stat.var.gewichte` | gleich | 0e+0 | 1E-09 |  |
| `step.diskret` | gleich | 4.44e-15 | 1E-08 |  |
| `step.g1` | gleich | 2.22e-16 | 1E-08 |  |
| `step.g2` | gleich | 2.44e-15 | 1E-08 |  |
| `step.g3` | gleich | 2.78e-16 | 1E-08 |  |
| `step.ss` | gleich | 2.78e-17 | 1E-08 |  |
| `tf.damp.wn` | gleich | 1.73e-15 | 1E-09 |  |
| `tf.damp.zeta` | gleich | 5.55e-16 | 1E-09 |  |
| `tf.dcgain.diskret` | gleich | 1.83e-15 | 1E-09 |  |
| `tf.dcgain.g1` | gleich | 0e+0 | 1E-09 |  |
| `tf.dcgain.g3` | gleich | 0e+0 | 1E-09 |  |
| `tf.dcgain.ss` | gleich | 1.67e-16 | 1E-09 |  |
| `tf.differenz.den` | gleich | 0e+0 | 1E-09 |  |
| `tf.differenz.num` | gleich | 0e+0 | 1E-09 |  |
| `tf.feedback.den` | gleich | 0e+0 | 1E-09 |  |
| `tf.feedback.h.den` | gleich | 0e+0 | 1E-09 |  |
| `tf.feedback.h.num` | gleich | 0e+0 | 1E-09 |  |
| `tf.feedback.mit.den` | gleich | 0e+0 | 1E-09 |  |
| `tf.feedback.mit.num` | gleich | 0e+0 | 1E-09 |  |
| `tf.feedback.num` | gleich | 0e+0 | 1E-09 |  |
| `tf.isstable.g1` | gleich | 0e+0 | 1E-09 |  |
| `tf.isstable.instabil` | gleich | 0e+0 | 1E-09 |  |
| `tf.minreal.den` | gleich | 2.22e-16 | 1E-06 |  |
| `tf.minreal.num` | gleich | 0e+0 | 1E-06 |  |
| `tf.pidstd.den` | gleich | 1.78e-16 | 1E-09 |  |
| `tf.pidstd.num` | gleich | 1.75e-16 | 1E-09 |  |
| `tf.pole.g2` | gleich | 1.79e-15 | 1E-09 |  |
| `tf.pole.ss` | gleich | 0e+0 | 1E-09 |  |
| `tf.produkt.den` | gleich | 0e+0 | 1E-09 |  |
| `tf.produkt.num` | gleich | 0e+0 | 1E-09 |  |
| `tf.quotient.den` | gleich | 0e+0 | 1E-09 |  |
| `tf.quotient.num` | gleich | 0e+0 | 1E-09 |  |
| `tf.s.den` | gleich | 0e+0 | 1E-09 |  |
| `tf.s.num` | gleich | 0e+0 | 1E-09 |  |
| `tf.ss.den` | gleich | 3.55e-16 | 1E-09 |  |
| `tf.ss.num` | gleich | 8.88e-16 | 1E-09 |  |
| `tf.ss2.pole` | gleich | 2.44e-15 | 1E-09 |  |
| `tf.summe.den` | gleich | 0e+0 | 1E-09 |  |
| `tf.summe.num` | gleich | 0e+0 | 1E-09 |  |
| `tf.zero.g2` | gleich | 0e+0 | 1E-09 |  |
| `tf.zero.g3` | gleich | 0e+0 | 1E-09 |  |
| `tf.zero.ss` | gleich | 0e+0 | 1E-09 |  |
| `tf.zpk.den` | gleich | 0e+0 | 1E-09 |  |
| `tf.zpk.num` | gleich | 0e+0 | 1E-09 |  |
| `allmargin.g4.delaymargin` | dort nicht gerechnet |  | 0.001 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.g4.gainmargin` | dort nicht gerechnet |  | 0.001 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.g4.gmfrequency` | dort nicht gerechnet |  | 0.001 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.g4.phasemargin` | dort nicht gerechnet |  | 0.001 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.g4.pmfrequency` | dort nicht gerechnet |  | 0.001 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.g4.stable` | dort nicht gerechnet |  | 1E-09 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.g5.delaymargin` | dort nicht gerechnet |  | 0.001 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.g5.gainmargin` | dort nicht gerechnet |  | 0.001 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.g5.gmfrequency` | dort nicht gerechnet |  | 0.001 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.g5.phasemargin` | dort nicht gerechnet |  | 0.001 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.g5.pmfrequency` | dort nicht gerechnet |  | 0.001 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.g5.stable` | dort nicht gerechnet |  | 1E-09 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.mehrfach.delaymargin` | dort nicht gerechnet |  | 0.001 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.mehrfach.gainmargin` | dort nicht gerechnet |  | 0.001 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.mehrfach.gmfrequency` | dort nicht gerechnet |  | 0.001 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.mehrfach.phasemargin` | dort nicht gerechnet |  | 0.001 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.mehrfach.pmfrequency` | dort nicht gerechnet |  | 0.001 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.mehrfach.stable` | dort nicht gerechnet |  | 1E-09 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.totzeit.delaymargin` | dort nicht gerechnet |  | 0.001 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.totzeit.gainmargin` | dort nicht gerechnet |  | 0.001 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.totzeit.gmfrequency` | dort nicht gerechnet |  | 0.001 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.totzeit.phasemargin` | dort nicht gerechnet |  | 0.001 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.totzeit.pmfrequency` | dort nicht gerechnet |  | 0.001 | 'allmargin' undefined near line 341, column 74 |
| `allmargin.totzeit.stable` | dort nicht gerechnet |  | 1E-09 | 'allmargin' undefined near line 341, column 74 |
| `bandwidth.6db` | dort nicht gerechnet |  | 1E-06 | bandwidth: A must be a 2-D numeric or logical matrix |
| `bandwidth.diskret` | dort nicht gerechnet |  | 1E-06 | bandwidth: A must be a 2-D numeric or logical matrix |
| `bandwidth.g1` | dort nicht gerechnet |  | 1E-06 | bandwidth: A must be a 2-D numeric or logical matrix |
| `bandwidth.g3` | dort nicht gerechnet |  | 1E-06 | bandwidth: A must be a 2-D numeric or logical matrix |
| `bandwidth.integrator` | dort nicht gerechnet |  | 1E-06 | bandwidth: A must be a 2-D numeric or logical matrix |
| `bandwidth.pt1` | dort nicht gerechnet |  | 1E-06 | bandwidth: A must be a 2-D numeric or logical matrix |
| `bode.totzeit.betrag` | dort nicht gerechnet |  | 1E-09 | bode: require at least one LTI model |
| `bode.totzeit.phase` | dort nicht gerechnet |  | 1E-08 | bode: require at least one LTI model |
| `lsim.rampe.zoh` | dort nicht gerechnet |  | 1E-09 | Invalid call to lsim.  Correct usage is: |
| `margin.totzeit` | dort nicht gerechnet |  | 0.001 | margin: argument sys must be an LTI system |
| `ode15s.vdp10.ende` | dort nicht gerechnet |  | 0.0001 | IDASolve failed |
| `pidtune.g2.pi` | dort nicht gerechnet |  | 0.05 | 'pidtune' undefined near line 352, column 40 |
| `pidtune.g2.pi.wc` | dort nicht gerechnet |  | 0.05 | 'pidtune' undefined near line 353, column 43 |
| `pidtune.g5.pid` | dort nicht gerechnet |  | 0.05 | 'pidtune' undefined near line 354, column 41 |
| `pidtune.g5.pidf` | dort nicht gerechnet |  | 0.05 | 'pidtune' undefined near line 355, column 42 |
| `stat.median.omitnan` | dort nicht gerechnet |  | 1E-09 | median: DIM must be an integer and a valid dimension |
| `stat.std.omitnan` | dort nicht gerechnet |  | 1E-09 | var: W must be 0, 1, or a vector of positive integers |
| `stat.sum.omitnan` | dort nicht gerechnet |  | 1E-09 | sum: unrecognized type argument 'omitnan' |
| `step.totzeit` | dort nicht gerechnet |  | 1E-08 | step: require at least one LTI model |
| `stepinfo.g1.overshoot` | dort nicht gerechnet |  | 0.001 | 'stepinfo' undefined near line 309, column 48 |
| `stepinfo.g1.peak` | dort nicht gerechnet |  | 0.0005 | 'stepinfo' undefined near line 310, column 43 |
| `stepinfo.g1.peaktime` | dort nicht gerechnet |  | 0.02 | 'stepinfo' undefined near line 311, column 47 |
| `stepinfo.g1.risetime` | dort nicht gerechnet |  | 0.005 | 'stepinfo' undefined near line 307, column 47 |
| `stepinfo.g1.settlingtime` | dort nicht gerechnet |  | 0.001 | 'stepinfo' undefined near line 308, column 51 |
| `stepinfo.g3.overshoot` | dort nicht gerechnet |  | 0.001 | 'stepinfo' undefined near line 314, column 48 |
| `stepinfo.g3.risetime` | dort nicht gerechnet |  | 0.001 | 'stepinfo' undefined near line 312, column 47 |
| `stepinfo.g3.settlingtime` | dort nicht gerechnet |  | 0.001 | 'stepinfo' undefined near line 313, column 51 |
| `tf.pade.den` | dort nicht gerechnet |  | 1E-09 | 'pade' undefined near line 278, column 35 |
| `tf.pade.num` | dort nicht gerechnet |  | 1E-09 | 'pade' undefined near line 277, column 35 |
