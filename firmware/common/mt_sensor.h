// MatPerfekt – Sensoren an I2C und 1-Wire: fragt sie im Hintergrund ab, jeden in seinem eigenen Takt.
// Unabhängig vom Prozessor: Der Bus kommt als Funktionen (mt_sensor_bus_t) vom Board (STM32G431: stm32g431/src/sensors.cpp),
// im Host-Test von firmware/test/sensor_harness.c. Chips und Werte: docs/protocol.md, Abschnitt „Sensoren“.
//
// Ablauf: mt_sensor_start() aus dem Steuer-Thread, solange mt_sensor_service() nicht läuft (das Board sorgt dafür);
// mt_sensor_service() im eigenen Thread niedriger Priorität, es arbeitet die fälligen Schritte ab und sagt, wie lange
// es schlafen darf. mt_sensor_read() darf jederzeit lesen (ein Wert ist ein float, gelesen am Stück).
#pragma once
#include "mt_protocol.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
    /** I2C: tx schreiben, dann (Repeated Start) rx lesen; eins davon darf leer sein, beide leer: nur Adresse.
        bus 1 oder 2, addr 7 Bit. Ergebnis 0 gut, 1 keine Antwort (NACK), 2 anderer Fehler (Bus hängt, Zeit um) */
    int (*i2c)(uint8_t bus, uint8_t addr, const uint8_t *tx, uint8_t ntx, uint8_t *rx, uint8_t nrx);
    /** 1-Wire am Pin: Reset-Puls, true = ein Gerät hat sich gemeldet */
    bool (*ow_reset)(uint8_t pin);
    /** 1-Wire: ein Zeitschlitz; bit 1 ist zugleich ein Leseschlitz. Ergebnis: Pegel beim Abtasten */
    uint8_t (*ow_bit)(uint8_t pin, uint8_t bit);
    /** Uhr in ms */
    uint32_t (*millis)(void);
} mt_sensor_bus_t;

void mt_sensor_init(const mt_sensor_bus_t *bus);
/** Chips und Adressen prüfen (nicht die Pins, das macht das Board). NULL: geht */
const char *mt_sensor_check(const mt_sensor_cfg_t *list, uint8_t n);
/** Sensoren übernehmen (n = 0: keine); alle fangen neu an */
void mt_sensor_start(const mt_sensor_cfg_t *list, uint8_t n);
/** Fällige Schritte abarbeiten; Ergebnis: ms bis zum nächsten (höchstens 20) */
uint32_t mt_sensor_service(void);
uint8_t mt_sensor_read(uint8_t i, float *v, uint8_t *k);
uint32_t mt_sensor_fresh(void);
/** Werte je Messung des Chips, 0: unbekannter Chip */
uint8_t mt_sensor_values(uint8_t chip);
/** Standardadresse des Chips (DS18B20: 0) */
uint8_t mt_sensor_address(uint8_t chip);
/** CRC-8 von Maxim (1-Wire: ROM und Scratchpad), Polynom x^8 + x^5 + x^4 + 1 */
uint8_t mt_crc8(const uint8_t *p, uint8_t n);

#ifdef __cplusplus
}
#endif
