MatPerfekt rechnet ein Modell im Browser oder auf einem **ESP32-S3**. Für das Gerät gibt es die Blöcke unter **Hardware**:
digitale und analoge Eingänge, digitale Ausgänge und PWM-Ausgänge, jeweils mit der Pin-Nummer des Boards.

Ohne Board liefern Eingänge ihren **Testwert**. So lässt sich jedes Modell am Schreibtisch aufbauen und prüfen, bevor es
auf das Gerät geht. Der analoge Eingang misst 0 … 4095 (12 Bit) und rechnet das mit `Min` und `Max` in eine physikalische
Größe um, etwa Volt oder Meter.

> Analoge Eingänge gehen am ESP32-S3 an den Pins 1 bis 10. Der Modelleditor markiert Pins, die das Gerät nicht kann.
