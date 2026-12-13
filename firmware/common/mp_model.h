// MatPerfekt – rechnet ein Blockmodell, das der Browser als Binärbild schickt (Format: docs/protocol.md).
#pragma once
#include "mt_protocol.h"

// Kleine Geräte (STM32G431, 32 KB RAM) setzen kleinere Grenzen beim Übersetzen; das Bildformat bleibt gleich
#ifndef MP_MAX_IMAGE
#define MP_MAX_IMAGE 65535
#endif
#ifndef MP_MAX_MEMORY
#define MP_MAX_MEMORY 150000
#endif

typedef struct {
    uint16_t step_ms;
    const mt_signal_t *signals; uint8_t n_signals;
    const mt_param_t *params; uint8_t n_params;
    const mt_io_t *io; uint8_t n_io;
    /** Sensoren an I2C und 1-Wire (Blocktyp 61 liest sie über mp_sensor_value) */
    const mt_sensor_cfg_t *sensors; uint8_t n_sensors;
    /** Grund, warum mp_step false liefert, wenn nicht Instabilität */
    const char *error;
} mp_model_t;

extern mp_model_t mp_model;
/** Liefert Wert k des Sensors slot (setzt mt_protocol.c); NULL: 0 */
extern float (*mp_sensor_value)(uint8_t slot, uint8_t k);

/** Prüft das Bild und baut das Modell auf. Ergebnis: NULL oder Fehlermeldung, dann ist kein Modell geladen. */
const char *mp_load(const uint8_t *image, size_t len);
void mp_free(void);
/** Ein Zeitschritt. in und out in der Reihenfolge von mp_model.io. false: Das Modell ist instabil. */
bool mp_step(const uint16_t *in, uint16_t *out);
