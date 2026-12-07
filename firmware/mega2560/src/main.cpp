// MatPerfekt – Firmware für den Arduino Mega 2560.
// Das Gerät ist Ein- und Ausgabe für Modelle, die im Browser laufen (Echtzeit) und misst in den Speicher (Aufzeichnen).
// Modelle auf dem Gerät gibt es hier nicht (8 KB RAM, kein FPU: docs/entscheidungen.md, 7.12.2026).
// Verbindung: serielle Schnittstelle des Boards (16U2 oder CH340) mit 500000 Baud (bei 16 MHz exakt), Protokoll docs/protocol.md,
// jeder Rahmen mit CRC-16 dahinter (MT_CRC).
// Beim Öffnen der Schnittstelle startet der Mega neu (DTR). Solange der Bootloader läuft (knapp 1 s), hielte ihn jedes Byte
// vom Browser fest: Darum meldet sich die Firmware nach dem Start selbst mit INFO, und der Browser schweigt bis dahin.
#include <Arduino.h>
#include "mt_protocol.h"

extern const mt_io_driver_t io_driver;   // io.cpp

#ifndef MT_FIRMWARE
#define MT_FIRMWARE ""
#endif
#define BASE_RATE_HZ 1000

/** Ganzer Rahmen oder nichts. Messwerte (DATA, IO_VALUES, CAPTURE_DATA) dürfen warten oder wegfallen; Antworten nicht,
 *  die gehen notfalls wartend hinaus (Serial.write wartet, bis Platz im Puffer ist) */
static bool serial_write(const uint8_t *frame, size_t len, void *) {
    if ((size_t)Serial.availableForWrite() >= len) { Serial.write(frame, len); return true; }
    uint8_t type = frame[1];
    if (type == MT_DATA || type == MT_IO_VALUES || type == MT_CAPTURE_DATA) return false;
    Serial.write(frame, len);
    return true;
}

static uint32_t micros32(void) { return micros(); }

static const mt_config_t mt_cfg = {
    "Arduino Mega 2560 MatPerfekt", BASE_RATE_HZ, NULL, 0, NULL, 0, serial_write, NULL, &io_driver, micros32, MT_FIRMWARE, NULL, "mega2560",
};

static uint32_t tick, last, last_rx;

void setup() {
    Serial.begin(500000);
    mt_init(&mt_cfg);
    mt_announce();
    last = micros();
}

void loop() {
    uint8_t buf[32];
    size_t n = 0;
    while (n < sizeof buf && Serial.available() > 0) buf[n++] = (uint8_t)Serial.read();
    if (n) { mt_rx(buf, n); last_rx = millis(); }
    else if (millis() - last_rx > 20) mt_rx_idle();   // angefangener Rahmen bleibt stecken: verstümmelte Länge
    // Takt 1 ms; hängt die Schleife (langer Rahmen), wird nicht nachgeholt
    uint32_t now = micros();
    if (now - last >= 1000) {
        last = now - last > 20000 ? now : last + 1000;
        mt_sample(tick++);
    }
}
