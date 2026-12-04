#include "mt_protocol.h"
#include <string.h>

static const mt_config_t *cfg;

// ---- Senden -----------------------------------------------------------------
static uint8_t tx[4 + MT_MAX_PAYLOAD];
static size_t tx_len;

static void tx_begin(uint8_t type) { tx[0] = MT_SYNC; tx[1] = type; tx_len = 4; }
static void put_u8(uint8_t v) { if (tx_len < sizeof tx) tx[tx_len++] = v; }
static void put_u16(uint16_t v) { put_u8(v & 0xFF); put_u8(v >> 8); }
static void put_u32(uint32_t v) { put_u16(v & 0xFFFF); put_u16(v >> 16); }
static void put_f32(float f) { uint32_t u; memcpy(&u, &f, 4); put_u32(u); }
static void put_str(const char *s) {
    size_t n = strlen(s); if (n > 255) n = 255;
    put_u8((uint8_t)n);
    for (size_t i = 0; i < n; i++) put_u8((uint8_t)s[i]);
}
static bool tx_end(void) {
    uint16_t n = (uint16_t)(tx_len - 4);
    tx[2] = n & 0xFF; tx[3] = n >> 8;
    return cfg->write(tx, tx_len, cfg->ctx);
}
static void send_error(uint8_t code, const char *msg) { tx_begin(MT_ERROR); put_u8(code); put_str(msg); tx_end(); }

// ---- Streaming-Zustand -------------------------------------------------------
static bool streaming;
static uint16_t decimation = 1, dec_count, seq;
static uint8_t sel[MT_MAX_SIGNALS], n_sel, batch_max, batch_n;
static uint32_t batch_tick, dropped;
static float batch[MT_MAX_PAYLOAD / 4];

static void start(uint16_t dec, uint32_t mask) {
    n_sel = 0;
    for (uint8_t i = 0; i < cfg->n_signals && i < MT_MAX_SIGNALS; i++)
        if (mask & (1u << i)) sel[n_sel++] = i;
    if (!n_sel || !dec) { send_error(MT_ERR_ARG, "Maske leer oder Dezimierung 0"); return; }
    decimation = dec;
    // So viele Samples pro Rahmen, dass er <= 512 Byte bleibt und höchstens ~20 ms Latenz entstehen.
    uint32_t by_size = (512 - 4 - 8) / (4u * n_sel);
    uint32_t by_time = cfg->base_rate_hz / (dec * 50u);
    uint32_t m = by_size < by_time ? by_size : by_time;
    batch_max = (uint8_t)(m < 1 ? 1 : m > 255 ? 255 : m);
    batch_n = 0; dec_count = 0; seq = 0;
    streaming = true;
}

void mt_sample(uint32_t tick) {
    if (!streaming) return;
    if (dec_count++ % decimation) return;
    if (batch_n == 0) batch_tick = tick;
    for (uint8_t i = 0; i < n_sel; i++) batch[batch_n * n_sel + i] = *cfg->signals[sel[i]].value;
    if (++batch_n < batch_max) return;
    tx_begin(MT_DATA);
    put_u16(seq++); put_u32(batch_tick); put_u8(n_sel); put_u8(batch_n);
    for (uint32_t i = 0; i < (uint32_t)batch_n * n_sel; i++) put_f32(batch[i]);
    if (!tx_end()) dropped++;
    batch_n = 0;
}

bool mt_streaming(void) { return streaming; }
uint32_t mt_dropped_frames(void) { return dropped; }

// ---- Empfangen ---------------------------------------------------------------
static uint8_t rx[4 + MT_MAX_PAYLOAD];
static size_t rx_len;

static uint16_t get_u16(const uint8_t *p) { return (uint16_t)(p[0] | p[1] << 8); }
static uint32_t get_u32(const uint8_t *p) { return get_u16(p) | (uint32_t)get_u16(p + 2) << 16; }
static float get_f32(const uint8_t *p) { uint32_t u = get_u32(p); float f; memcpy(&f, &u, 4); return f; }

static void handle(uint8_t type, const uint8_t *p, uint16_t n) {
    switch (type) {
    case MT_HELLO:
        tx_begin(MT_INFO);
        put_u8(MT_PROTOCOL_VERSION); put_u32(cfg->base_rate_hz);
        put_u8(cfg->n_signals); put_u8(cfg->n_params); put_str(cfg->device_name);
        tx_end();
        break;
    case MT_LIST:
        tx_begin(MT_SIGNALS); put_u8(cfg->n_signals);
        for (uint8_t i = 0; i < cfg->n_signals; i++) { put_u8(i); put_str(cfg->signals[i].name); }
        tx_end();
        tx_begin(MT_PARAMS); put_u8(cfg->n_params);
        for (uint8_t i = 0; i < cfg->n_params; i++) {
            const mt_param_t *q = &cfg->params[i];
            put_u8(i); put_f32(*q->value); put_f32(q->min); put_f32(q->max); put_str(q->name);
        }
        tx_end();
        break;
    case MT_START:
        if (n != 6) { send_error(MT_ERR_LENGTH, "START erwartet 6 Byte"); break; }
        start(get_u16(p), get_u32(p + 2));
        break;
    case MT_STOP:
        streaming = false; batch_n = 0;
        break;
    case MT_SET_PARAM: {
        if (n != 5) { send_error(MT_ERR_LENGTH, "SET_PARAM erwartet 5 Byte"); break; }
        if (p[0] >= cfg->n_params) { send_error(MT_ERR_PARAM_ID, "Unbekannte Parameter-ID"); break; }
        const mt_param_t *q = &cfg->params[p[0]];
        float v = get_f32(p + 1);
        if (v != v) { send_error(MT_ERR_ARG, "NaN"); break; }
        if (v < q->min) v = q->min;
        if (v > q->max) v = q->max;
        *q->value = v;
        tx_begin(MT_PARAM_VALUE); put_u8(p[0]); put_f32(v); tx_end();
        break;
    }
    default:
        send_error(MT_ERR_UNKNOWN_TYPE, "Unbekannter Nachrichtentyp");
    }
}

void mt_rx(const uint8_t *data, size_t len) {
    for (size_t i = 0; i < len; i++) {
        uint8_t b = data[i];
        if (rx_len == 0 && b != MT_SYNC) continue;          // resynchronisieren
        rx[rx_len++] = b;
        if (rx_len == 4 && get_u16(rx + 2) > MT_MAX_PAYLOAD) { rx_len = 0; continue; }
        if (rx_len >= 4 && rx_len == 4u + get_u16(rx + 2)) {
            handle(rx[1], rx + 4, get_u16(rx + 2));
            rx_len = 0;
        }
    }
}

void mt_init(const mt_config_t *c) { cfg = c; streaming = false; rx_len = 0; dropped = 0; }
