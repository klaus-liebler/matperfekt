# Vergleich MatPerfekt gegen Octave

Quelle: `octave_ergebnisse.json`, Octave 8.4.0, control 4.0.1, gerechnet 2026-12-06 17:30:11. Erzeugt von `MatlabVergleichTests.Bericht`.

- **Abweichung**: 7
- gleich: 197
- dort nicht gerechnet: 22
- fehlt in der Datei: 259

| Kennung | Ergebnis | Abweichung | Toleranz | Hinweis |
|---|---|---|---|---|
| `interp.pchip` | **Abweichung** | Infinity | 1E-09 | zu weit weg; erwartet 1×6 [NaN, NaN, 13.211, 29.031, NaN, NaN], erhalten 1×6 [19.368, 13.632, 13.211, 29.031, 7.48, 12.56] |
| `la.mldivide.wide` | **Abweichung** | 3.09e-2 | 1E-09 | zu weit weg; erwartet 4×1 [0.013883, 0.027625, 0.031433, 0.0043825], erhalten 4×1 [0, 0, 0.062317, 0.00097371] |
| `lsim.rechteck` | **Abweichung** | 2.17e-2 | 1E-07 | zu weit weg; erwartet 61×1 [0, 0.0048258, 0.018558, 0.040005, 0.06793, 0.1011, 0.13834, 0.17854, …], erhalten 1×61 [0, 0.0048258, 0.018558, 0.040005, 0.06793, 0.1011, 0.13834, 0.17854, …] |
| `margin.g1` | **Abweichung** | Infinity | 1E-06 | zu weit weg; erwartet 1×4 [Inf, 180, NaN, NaN], erhalten 1×4 [Inf, Inf, Inf, NaN] |
| `ode.vdp.standard.anzahl` | **Abweichung** | 1.79e-1 | 1E-09 | zu weit weg; erwartet 1×1 [201], erhalten 1×1 [237] |
| `ode.vdp.standard.ende` | **Abweichung** | 1.12e-1 | 1E-06 | zu weit weg; erwartet 1×2 [2.0074, -0.071766], erhalten 1×2 [2.0172, 0.040393] |
| `ode.vdp.standard.t10` | **Abweichung** | 2.07e-1 | 1E-06 | zu weit weg; erwartet 1×10 [0, 0.017032, 0.034065, 0.051097, 0.068129, 0.093678, 0.11923, 0.14477, …], erhalten 1×10 [0, 2.5119E-05, 5.0238E-05, 7.5357E-05, 0.00010048, 0.00022607, 0.00035166, 0.00047726, …] |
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
| `fft.betrag` | gleich | 8.9e-16 | 1E-09 |  |
| `fft.gerade` | gleich | 1.92e-15 | 1E-09 |  |
| `fft.ifft` | gleich | 2.41e-15 | 1E-09 |  |
| `fft.ungerade` | gleich | 1.36e-15 | 1E-09 |  |
| `fft.winkel` | gleich | 1.45e-15 | 1E-09 |  |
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
| `lsim.sinus` | gleich | 6.66e-16 | 1E-07 |  |
| `margin.g4` | gleich | 1.33e-15 | 0.001 |  |
| `margin.g5` | gleich | 7.72e-16 | 0.001 |  |
| `ode.skalar.ende` | gleich | 1.99e-12 | 1E-07 |  |
| `ode.vdp.ende` | gleich | 1.69e-11 | 1E-06 |  |
| `poly.conv` | gleich | 0e+0 | 1E-09 |  |
| `poly.poly.a3` | gleich | 2.59e-15 | 1E-09 |  |
| `poly.poly.wurzeln` | gleich | 0e+0 | 1E-09 |  |
| `poly.polyfit` | gleich | 1.33e-15 | 1E-09 |  |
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
| `ric.dlqr.k` | gleich | 5.55e-17 | 1E-08 |  |
| `ric.dlqr.s` | gleich | 3.52e-16 | 1E-08 |  |
| `ric.dlyap` | gleich | 1.89e-16 | 1E-09 |  |
| `ric.lqr.k` | gleich | 4.44e-16 | 1E-08 |  |
| `ric.lqr.n` | gleich | 2.95e-16 | 1E-08 |  |
| `ric.lqr.p` | gleich | 6.47e-16 | 1E-08 |  |
| `ric.lqr.s` | gleich | 7.69e-16 | 1E-08 |  |
| `ric.lqr.sys` | gleich | 1.33e-15 | 1E-08 |  |
| `ric.lyap` | gleich | 3.33e-16 | 1E-09 |  |
| `ric.lyap.sylvester` | gleich | 2.22e-16 | 1E-09 |  |
| `ric.obsv` | gleich | 0e+0 | 1E-09 |  |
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
| `bode.totzeit.betrag` | dort nicht gerechnet |  | 1E-09 | bode: require at least one LTI model |
| `bode.totzeit.phase` | dort nicht gerechnet |  | 1E-08 | bode: require at least one LTI model |
| `lsim.rampe.zoh` | dort nicht gerechnet |  | 1E-09 | Invalid call to lsim.  Correct usage is: |
| `margin.totzeit` | dort nicht gerechnet |  | 0.001 | margin: argument sys must be an LTI system |
| `pidtune.g2.pi` | dort nicht gerechnet |  | 0.05 | 'pidtune' undefined near line 303, column 40 |
| `pidtune.g2.pi.wc` | dort nicht gerechnet |  | 0.05 | 'pidtune' undefined near line 304, column 43 |
| `pidtune.g5.pid` | dort nicht gerechnet |  | 0.05 | 'pidtune' undefined near line 305, column 41 |
| `pidtune.g5.pidf` | dort nicht gerechnet |  | 0.05 | 'pidtune' undefined near line 306, column 42 |
| `stat.median.omitnan` | dort nicht gerechnet |  | 1E-09 | median: DIM must be an integer and a valid dimension |
| `stat.std.omitnan` | dort nicht gerechnet |  | 1E-09 | var: W must be 0, 1, or a vector of positive integers |
| `stat.sum.omitnan` | dort nicht gerechnet |  | 1E-09 | sum: unrecognized type argument 'omitnan' |
| `step.totzeit` | dort nicht gerechnet |  | 1E-08 | step: require at least one LTI model |
| `stepinfo.g1.overshoot` | dort nicht gerechnet |  | 0.001 | 'stepinfo' undefined near line 279, column 48 |
| `stepinfo.g1.peak` | dort nicht gerechnet |  | 0.0005 | 'stepinfo' undefined near line 280, column 43 |
| `stepinfo.g1.peaktime` | dort nicht gerechnet |  | 0.02 | 'stepinfo' undefined near line 281, column 47 |
| `stepinfo.g1.risetime` | dort nicht gerechnet |  | 0.005 | 'stepinfo' undefined near line 277, column 47 |
| `stepinfo.g1.settlingtime` | dort nicht gerechnet |  | 0.001 | 'stepinfo' undefined near line 278, column 51 |
| `stepinfo.g3.overshoot` | dort nicht gerechnet |  | 0.001 | 'stepinfo' undefined near line 284, column 48 |
| `stepinfo.g3.risetime` | dort nicht gerechnet |  | 0.001 | 'stepinfo' undefined near line 282, column 47 |
| `stepinfo.g3.settlingtime` | dort nicht gerechnet |  | 0.001 | 'stepinfo' undefined near line 283, column 51 |
| `tf.pade.den` | dort nicht gerechnet |  | 1E-09 | 'pade' undefined near line 248, column 35 |
| `tf.pade.num` | dort nicht gerechnet |  | 1E-09 | 'pade' undefined near line 247, column 35 |
| `allmargin.g4.delaymargin` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.g4.gainmargin` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.g4.gmfrequency` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.g4.phasemargin` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.g4.pmfrequency` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.g4.stable` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.g5.delaymargin` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.g5.gainmargin` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.g5.gmfrequency` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.g5.phasemargin` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.g5.pmfrequency` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.g5.stable` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.mehrfach.delaymargin` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.mehrfach.gainmargin` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.mehrfach.gmfrequency` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.mehrfach.phasemargin` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.mehrfach.pmfrequency` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.mehrfach.stable` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.totzeit.delaymargin` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.totzeit.gainmargin` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.totzeit.gmfrequency` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.totzeit.phasemargin` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.totzeit.pmfrequency` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `allmargin.totzeit.stable` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `bandwidth.6db` | fehlt in der Datei |  | 1E-06 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `bandwidth.diskret` | fehlt in der Datei |  | 1E-06 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `bandwidth.g1` | fehlt in der Datei |  | 1E-06 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `bandwidth.g3` | fehlt in der Datei |  | 1E-06 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `bandwidth.integrator` | fehlt in der Datei |  | 1E-06 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `bandwidth.pt1` | fehlt in der Datei |  | 1E-06 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `c2d.foh.den` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `c2d.foh.num` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `c2d.foh.ss.den` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `c2d.foh.ss.num` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `c2d.matched.den` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `c2d.matched.int.den` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `c2d.matched.int.num` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `c2d.matched.num` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `c2d.prewarp.den` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `c2d.prewarp.num` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `d2d.tustin.den` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `d2d.tustin.num` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `d2d.zoh.den` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `d2d.zoh.num` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.ekf.jacobi` | fehlt in der Datei |  | 1E-10 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.ekf.numerisch` | fehlt in der Datei |  | 1E-06 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.estim.disk` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.estim.known` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.estim.kont` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.kalman.disk.delayed` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.kalman.disk.kest` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.kalman.disk.l` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.kalman.disk.m` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.kalman.disk.nh.kest` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.kalman.disk.nh.l` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.kalman.disk.nh.m` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.kalman.disk.nh.z` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.kalman.disk.p` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.kalman.disk.z` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.kalman.kont.kest` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.kalman.kont.l` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.kalman.kont.nh.kest` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.kalman.kont.nh.l` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.kalman.kont.p` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.kalman.mimo.l` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.lqg.disk` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.lqg.disk.current` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.lqg.kont` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.lsim.mimo` | fehlt in der Datei |  | 1E-10 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `est.ukf` | fehlt in der Datei |  | 1E-06 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `graf.contourc.1.linien` | fehlt in der Datei |  | 0 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `graf.contourc.1.n` | fehlt in der Datei |  | 0 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `graf.contourc.1.x` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `graf.contourc.1.y` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `graf.contourc.m2.x` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `graf.contourc.m2.y` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `graf.contourc.n5.hoehen` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `graf.meshgrid.x` | fehlt in der Datei |  | 0 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `graf.meshgrid.y` | fehlt in der Datei |  | 0 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `graf.peaks` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `graf.peaks.xy` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.armax.2221` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.armax.2221.fit` | fehlt in der Datei |  | 0.0001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.armax.2221.std` | fehlt in der Datei |  | 0.02 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.arx.221` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.arx.221.aic` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.arx.221.fit` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.arx.221.fpe` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.arx.221.mse` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.arx.221.noisevariance` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.arx.221.std` | fehlt in der Datei |  | 1E-06 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.bj.21121` | fehlt in der Datei |  | 0.005 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.bj.21121.mse` | fehlt in der Datei |  | 0.0001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.compare.armax.1` | fehlt in der Datei |  | 0.0001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.compare.oe` | fehlt in der Datei |  | 0.0001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.d2c.ss` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.d2c.tustin` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.d2c.zoh` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.impulseest.20` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.n4sid.2` | fehlt in der Datei |  | 0.1 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.oe.221` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.oe.221.fit` | fehlt in der Datei |  | 0.0001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.predict.armax.5` | fehlt in der Datei |  | 0.003 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.procest.p2u` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.rarx.221` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.spa.30` | fehlt in der Datei |  | 0.03 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.ssest.kont.pole` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `id.tfest.kont` | fehlt in der Datei |  | 0.001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `mimo.append.dcgain` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `mimo.connect.u.den` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `mimo.connect.u.num` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `mimo.connect.y.den` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `mimo.connect.y.num` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `mimo.feedback.den` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `mimo.feedback.num` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `mimo.feedback2.dcgain` | fehlt in der Datei |  | 1E-10 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `mimo.feedback2.k21.den` | fehlt in der Datei |  | 1E-07 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `mimo.feedback2.k21.num` | fehlt in der Datei |  | 1E-07 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `mimo.parallel.den` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `mimo.parallel.num` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `mimo.series.den` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `mimo.series.num` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `mimo.ss.dcgain` | fehlt in der Datei |  | 1E-10 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `mimo.ss.k12.den` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `mimo.ss.k12.num` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `mimo.ss.ordnung` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `mimo.sumblk.d` | fehlt in der Datei |  | 0 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.cumtrapz` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.cumtrapz.x` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.diff.2` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.diff.dim2` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.diff.matrix` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.fminbnd.cos` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.fminbnd.kubisch` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.fminsearch.rosen` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.fminsearch.skalar` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.fminsearch.tol` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.fzero.cos` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.fzero.intervall` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.fzero.start0` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.gradient` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.gradient.x` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.integral.gauss` | fehlt in der Datei |  | 1E-10 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.integral.halb` | fehlt in der Datei |  | 1E-10 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.integral.osz` | fehlt in der Datei |  | 1E-10 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.integral.sin` | fehlt in der Datei |  | 1E-10 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.integral.wurzel` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.interp1.spline` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.spline` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.spline.drei` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `num.spline.eingespannt` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ode15s.robertson.ende` | fehlt in der Datei |  | 0.0001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ode15s.robertson.standard.anzahl` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ode15s.vdp10.ende` | fehlt in der Datei |  | 0.0001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ode23.skalar.ende` | fehlt in der Datei |  | 1E-07 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ode23.vdp.ende` | fehlt in der Datei |  | 1E-06 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ode23.vdp.standard.anzahl` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ode23.vdp.standard.t10` | fehlt in der Datei |  | 1E-06 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ode23s.robertson.ende` | fehlt in der Datei |  | 0.0001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ode23s.robertson.standard.anzahl` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ode23s.vdp10.ende` | fehlt in der Datei |  | 0.0001 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `qp.acht` | fehlt in der Datei |  | 1E-07 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `qp.frei` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `qp.fval` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `qp.gleich.lambda` | fehlt in der Datei |  | 1E-07 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `qp.gleich.schranken` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `qp.schranken.lambda` | fehlt in der Datei |  | 1E-07 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `qp.ungleich` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `qp.ungleich.lambda` | fehlt in der Datei |  | 1E-07 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `qp.unzulaessig` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ric.dlqe.e` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ric.dlqe.m` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ric.dlqe.p` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ric.dlqe.z` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ric.gram.c` | fehlt in der Datei |  | 1E-10 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ric.gram.diskret` | fehlt in der Datei |  | 1E-10 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ric.gram.o` | fehlt in der Datei |  | 1E-10 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ric.lqe.e` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ric.lqe.l` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ric.lqe.p` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ric.place.komplex` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ric.place.mimo.k` | fehlt in der Datei |  | 1E-06 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ric.place.mimo.pole` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ric.place.siso` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.h2.diskret` | fehlt in der Datei |  | 1E-10 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.h2.durchgriff` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.h2.g` | fehlt in der Datei |  | 1E-10 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.h2.instabil` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.h2.mimo` | fehlt in der Datei |  | 1E-10 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.h2.resonanz` | fehlt in der Datei |  | 1E-10 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.hinf.diskret` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.hinf.diskret.f` | fehlt in der Datei |  | 1E-05 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.hinf.g` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.hinf.g.f` | fehlt in der Datei |  | 1E-05 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.hinf.hochpass` | fehlt in der Datei |  | 1E-10 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.hinf.instabil` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.hinf.mimo` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.hinf.mimo.f` | fehlt in der Datei |  | 1E-05 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.hinf.resonanz` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.hinf.resonanz.f` | fehlt in der Datei |  | 1E-05 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.loopsens.cso` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.loopsens.instabil` | fehlt in der Datei |  | 0 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.loopsens.mimo.so` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.loopsens.mimo.stabil` | fehlt in der Datei |  | 0 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.loopsens.mimo.ti` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.loopsens.ms` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.loopsens.mt` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.loopsens.pole` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.loopsens.psi` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `rob.loopsens.stabil` | fehlt in der Datei |  | 0 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `sig.butter.3.06.high` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `sig.butter.4.03` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `sig.filtfilt` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ssw.balreal.g` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ssw.balreal.wc` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ssw.balreal.wo` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ssw.balred.matchdc.den` | fehlt in der Datei |  | 1E-07 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ssw.balred.matchdc.num` | fehlt in der Datei |  | 1E-07 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ssw.balred.truncate.den` | fehlt in der Datei |  | 1E-07 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ssw.balred.truncate.num` | fehlt in der Datei |  | 1E-07 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ssw.canon.companion` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ssw.canon.modal.a` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ssw.canon.modal.den` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ssw.canon.modal.num` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ssw.hsvd` | fehlt in der Datei |  | 1E-08 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ssw.initial.disk` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ssw.initial.kont` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ssw.minreal.den` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ssw.minreal.num` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ssw.minreal.ordnung` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `ssw.ss2ss` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.corrcoef` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.corrcoef.matrix` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.cov.matrix` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.cov.x` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.cov.xy` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.cov.xy.w1` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.hist.auto.edges` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.hist.auto.n` | fehlt in der Datei |  | 0 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.hist.breite.edges` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.hist.breite.n` | fehlt in der Datei |  | 0 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.hist.cdf` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.hist.eng.edges` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.hist.eng.n` | fehlt in der Datei |  | 0 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.hist.int.edges` | fehlt in der Datei |  | 0 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.hist.int.n` | fehlt in der Datei |  | 0 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.hist.kanten` | fehlt in der Datei |  | 0 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.hist.konst.edges` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.hist.n25.edges` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.hist.n25.n` | fehlt in der Datei |  | 0 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.hist.n7.edges` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.hist.n7.n` | fehlt in der Datei |  | 0 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.hist.pdf` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.hist.probability` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.mode` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.mode.gleich` | fehlt in der Datei |  | 1E-09 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.prctile` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.prctile.klein` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
| `stat.quantile` | fehlt in der Datei |  | 1E-12 | in der Datei nicht vorhanden (m-File neu laufen lassen) |
