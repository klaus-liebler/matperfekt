// MatPerfekt Monitor & Tune – Binärprotokoll, Geräteseite (transportunabhängig).
// Spezifikation: docs/protocol.md
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define MT_PROTOCOL_VERSION 1
#define MT_SYNC 0xA5
#define MT_MAX_PAYLOAD 1024
#define MT_MAX_SIGNALS 32

enum {
    MT_HELLO = 0x01, MT_LIST = 0x02, MT_START = 0x03, MT_STOP = 0x04, MT_SET_PARAM = 0x05,
    MT_INFO = 0x81, MT_SIGNALS = 0x82, MT_PARAMS = 0x83, MT_DATA = 0x85, MT_PARAM_VALUE = 0x86, MT_ERROR = 0xEE,
};
enum { MT_ERR_UNKNOWN_TYPE = 1, MT_ERR_LENGTH = 2, MT_ERR_PARAM_ID = 3, MT_ERR_ARG = 4 };

typedef struct { const char *name; volatile float *value; } mt_signal_t;
typedef struct { const char *name; volatile float *value; float min, max; } mt_param_t;

typedef struct {
    const char *device_name;
    uint32_t base_rate_hz;
    const mt_signal_t *signals; uint8_t n_signals;
    const mt_param_t *params; uint8_t n_params;
    /** Schreibt einen kompletten Rahmen. Muss alles oder nichts übernehmen; false = verworfen. */
    bool (*write)(const uint8_t *frame, size_t len, void *ctx);
    void *ctx;
} mt_config_t;

void mt_init(const mt_config_t *cfg);
/** Empfangene Bytes (beliebig zerstückelt) einspeisen. */
void mt_rx(const uint8_t *data, size_t len);
/** Einmal pro Basistakt aus der Regelschleife aufrufen. */
void mt_sample(uint32_t tick);
bool mt_streaming(void);
/** Anzahl wegen vollem Sendepuffer verworfener DATA-Rahmen. */
uint32_t mt_dropped_frames(void);

#ifdef __cplusplus
}
#endif
