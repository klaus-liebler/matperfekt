Das „Hallo Welt“ der Hardware ist eine blinkende LED. Ein **Puls** erzeugt das Rechtecksignal, der **digitale Ausgang**
schaltet den Pin.

Bevor ein Modell auf das Gerät geht, übersetzt MatPerfekt es in ein kompaktes Binärbild. Das klappt nur, wenn jeder Block
auch auf dem Gerät läuft und die Schrittweite eine ganze Zahl von Millisekunden ist, die 1000 teilt (1, 2, 4, 5, 10 … ms).
Die Prüfung „Modell passt auf das Gerät“ macht genau diese Übersetzung, ein Board ist dafür nicht nötig.

> Die Aufgabe mit dem Board ist freiwillig und zählt nicht für den Abschluss.
