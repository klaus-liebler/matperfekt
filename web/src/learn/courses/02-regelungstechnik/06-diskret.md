Ein Mikrocontroller rechnet in festen **Abtastschritten**. `C2d(G, Ts)` wandelt ein kontinuierliches System in ein
zeitdiskretes mit Abtastzeit T_s um, standardmäßig mit Halteglied (`"zoh"`), alternativ mit `"tustin"`.

```cs
var Gd = C2d(G, 0.1);            // MATLAB: c2d(G, 0.1)
var Gt = C2d(G, 0.1, "tustin");
```

Zeitdiskrete Systeme sind stabil, wenn alle Pole **im Einheitskreis** liegen (|z| < 1). Ein Pol s des kontinuierlichen
Systems wird beim Halteglied zu z = e^(s·T_s).
