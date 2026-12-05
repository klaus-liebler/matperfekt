Die zweite Lehrstrecke ist ein **Wassertank**. Eine Pumpe füllt ihn, unten fließt Wasser durch eine Öffnung ab.
Die Bilanz für den Füllstand h bei Querschnitt A:

```
A · dh/dt = q_zu − q_ab(h)
```

Der Abfluss wächst nach Torricelli mit der Wurzel des Füllstands: q_ab = k · √h. Diesen nichtlinearen Zusammenhang
bildet die **Kennlinie** ab: Stützpunkte X (Füllstand) und Y (Abfluss), dazwischen linear interpoliert.
Bei der echten Strecke misst man die Kennlinie aus und trägt sie als Tabelle ein (auch als CSV-Import).

Ohne Abfluss wäre der Tank ein reiner **Integrator** (Strecke ohne Ausgleich). Mit Abfluss stellt sich ein Gleichgewicht ein.
