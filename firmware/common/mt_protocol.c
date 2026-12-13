#ifdef MT_NO_MODELS   // kleine Geräte: nur Ein- und Ausgänge für Modelle im Browser
#include "mt_protocol.h"
#else
#include "mp_model.h"
#endif
#include <stdlib.h>
#include <string.h>

static const mt_config_t *cfg;    // gilt gerade: das eigene oder das geladene Modell
static const mt_config_t *own;

// ---- Senden -----------------------------------------------------------------
static uint8_t tx[4 + MT_MAX_PAYLOAD + 2];   // + CRC bei MT_CRC
static size_t tx_len;

static void tx_begin(uint8_t type) { tx[0] = MT_SYNC; tx[1] = type; tx_len = 4; }
static void put_u8(uint8_t v) { if (tx_len < 4 + MT_MAX_PAYLOAD) tx[tx_len++] = v; }
static void put_u16(uint16_t v) { put_u8(v & 0xFF); put_u8(v >> 8); }
static void put_u32(uint32_t v) { put_u16(v & 0xFFFF); put_u16(v >> 16); }
static void put_f32(float f) { uint32_t u; memcpy(&u, &f, 4); put_u32(u); }
static void put_str(const char *s) {
    size_t n = strlen(s); if (n > 255) n = 255;
    put_u8((uint8_t)n);
    for (size_t i = 0; i < n; i++) put_u8((uint8_t)s[i]);
}
uint16_t mt_crc16(const uint8_t *p, size_t n) {
    uint16_t c = 0xFFFF;
    while (n--) {
        c ^= (uint16_t)*p++ << 8;
        for (uint8_t k = 0; k < 8; k++) c = c & 0x8000 ? (uint16_t)(c << 1) ^ 0x1021 : (uint16_t)(c << 1);
    }
    return c;
}

static bool tx_end(void) {
    uint16_t n = (uint16_t)(tx_len - 4);
    tx[2] = n & 0xFF; tx[3] = n >> 8;
#ifdef MT_CRC   // serielle Leitung: CRC-16 hinter dem Rahmen (docs/protocol.md)
    uint16_t c = mt_crc16(tx, tx_len);
    tx[tx_len] = c & 0xFF; tx[tx_len + 1] = c >> 8;
    return cfg->write(tx, tx_len + 2, cfg->ctx);
#else
    return cfg->write(tx, tx_len, cfg->ctx);
#endif
}
static void send_error(uint8_t code, const char *msg) { tx_begin(MT_ERROR); put_u8(code); put_str(msg); tx_end(); }

static uint16_t get_u16(const uint8_t *p) { return (uint16_t)(p[0] | (uint16_t)p[1] << 8); }   // int kann 16 Bit haben (AVR)
static uint32_t get_u32(const uint8_t *p) { return get_u16(p) | (uint32_t)get_u16(p + 2) << 16; }

// ---- Streaming-Zustand -------------------------------------------------------
static bool streaming;
static uint16_t decimation = 1, dec_count, seq;
static uint8_t sel[MT_MAX_SIGNALS], n_sel, batch_max, batch_n;
static uint32_t batch_tick, dropped;
static float batch[MT_MAX_PAYLOAD / 4];

static void start(uint16_t dec, uint32_t mask) {
    n_sel = 0;
    for (uint8_t i = 0; i < cfg->n_signals && i < MT_MAX_SIGNALS; i++)
        if (mask & ((uint32_t)1 << i)) sel[n_sel++] = i;
    if (!n_sel || !dec) { send_error(MT_ERR_ARG, "Maske leer oder Dezimierung 0"); return; }
    decimation = dec;
    // So viele Samples pro Rahmen, dass er <= 512 Byte bleibt und höchstens ~20 ms Latenz entstehen.
    uint32_t by_size = ((MT_MAX_PAYLOAD < 512 ? MT_MAX_PAYLOAD + 4 : 512) - 4 - 8) / (4u * n_sel);
    uint32_t by_time = cfg->base_rate_hz / ((uint32_t)dec * 50u);
    uint32_t m = by_size < by_time ? by_size : by_time;
    batch_max = (uint8_t)(m < 1 ? 1 : m > 255 ? 255 : m);
    batch_n = 0; dec_count = 0; seq = 0;
    streaming = true;
}

static void io_tick(uint32_t tick);

static void daq_tick(void);
static void sensor_tick(uint32_t tick);

void mt_sample(uint32_t tick) {
    if (!cfg) return;   // noch kein mt_init
    if (cfg->io) io_tick(tick);
    if (cfg->daq) daq_tick();
    if (cfg->sensors) sensor_tick(tick);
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

// ---- Ein- und Ausgänge ---------------------------------------------------------
static mt_io_t io[MT_MAX_IO];
static uint8_t n_io, n_out;
static uint16_t io_period, io_timeout_ms;
static uint32_t io_count, io_silent;
static bool io_safe;

static bool is_output(uint8_t mode) { return mt_io_output(mode); }

static void io_release(void) {
    if (n_io) cfg->io->configure(io, 0);
    n_io = n_out = 0;
}

static void io_send(uint32_t tick) {
    tx_begin(MT_IO_VALUES); put_u32(tick); put_u8(n_io - n_out);
    for (uint8_t i = 0; i < n_io; i++) if (!is_output(io[i].mode)) put_u16(cfg->io->read(i));
    tx_end();
}

static void io_outputs_off(void) {
    for (uint8_t i = 0; i < n_io; i++) if (is_output(io[i].mode)) cfg->io->write(i, io[i].mode == MT_IO_SERVO ? MT_SERVO_OFF : 0);
}

static void io_config(const uint8_t *p, uint16_t n) {
    if (n < 5 || n != 5 + 6 * p[4]) { send_error(MT_ERR_LENGTH, "IO_CONFIG: falsche Länge"); return; }
    if (p[4] > MT_MAX_IO || !get_u16(p)) { send_error(MT_ERR_ARG, "IO_CONFIG: zu viele Pins oder Periode 0"); return; }
    io_release();
    uint8_t count = p[4], outputs = 0;
    for (uint8_t i = 0; i < count; i++) {
        const uint8_t *q = p + 5 + 6 * i;
        io[i] = (mt_io_t){q[0], q[1], get_u32(q + 2)};
        outputs += is_output(q[1]);
    }
    const char *error = count ? cfg->io->configure(io, count) : NULL;
    if (error) { send_error(MT_ERR_IO, error); return; }
    n_io = count; n_out = outputs;
    io_period = get_u16(p); io_timeout_ms = get_u16(p + 2);
    io_count = io_silent = 0; io_safe = false;
    io_send(0);   // Bestätigung
}

static void io_write(const uint8_t *p, uint16_t n) {
    if (!n || n != 1 + 2 * p[0]) { send_error(MT_ERR_LENGTH, "IO_WRITE: falsche Länge"); return; }
    if (p[0] != n_out) { send_error(MT_ERR_ARG, "IO_WRITE: Anzahl passt nicht zu IO_CONFIG"); return; }
    p++;
    for (uint8_t i = 0; i < n_io; i++) if (is_output(io[i].mode)) {
        uint16_t v = get_u16(p), max = mt_io_max(io[i].mode);
        cfg->io->write(i, v > max ? max : v);
        p += 2;
    }
    io_silent = 0; io_safe = false;
}

static bool cap_on, cap_end, cap_ready;
static uint8_t cap_pins;
static uint32_t cap_total, cap_sent;
static const uint16_t *cap_data;

/** Werte je CAPTURE_DATA-Rahmen */
#define CAP_CHUNK ((MT_MAX_PAYLOAD - 8) / 2 < 240 ? (MT_MAX_PAYLOAD - 8) / 2 : 240)

static void capture_stop(void) {
    if (cap_on) cfg->io->capture(NULL, 0, 0, 0, false);
    cap_on = cap_ready = false;
}

static void capture(const uint8_t *p, uint16_t n) {
    // Am Ende darf ein Byte mit Schaltern stehen: Bit 0 Ringpuffer
    if (n < 9 || (n != 9 + p[8] && n != 10 + p[8])) { send_error(MT_ERR_LENGTH, "CAPTURE: falsche Länge"); return; }
    bool ring = n == 10 + p[8] && (p[9 + p[8]] & 1);
    capture_stop();
    io_release();
    if (!p[8]) return;
    const char *error = cfg->io->capture(p + 9, p[8], get_u32(p), get_u32(p + 4), ring);
    if (error) { send_error(MT_ERR_IO, error); return; }
    cap_on = true; cap_end = cap_ready = false; cap_pins = p[8]; cap_sent = 0;
}

static void capture_tick(void) {
    if (!cap_ready) {
        uint32_t samples;
        if (!(cap_data = cfg->io->captured(cap_end, &samples))) return;
        cap_ready = true; cap_total = samples * cap_pins; cap_sent = 0;
        if (!cap_total) {   // noch nichts gemessen: leere Antwort, damit der Browser nicht wartet
            tx_begin(MT_CAPTURE_DATA); put_u32(0); put_u32(0);
            if (tx_end()) capture_stop(); else cap_ready = false;
            return;
        }
    }
    const uint16_t *d = cap_data;
    // Was nicht in den Sendepuffer passt, kommt im nächsten Takt noch einmal.
    for (uint8_t k = 0; k < 4 && cap_sent < cap_total; k++) {
        uint32_t m = cap_total - cap_sent < CAP_CHUNK ? cap_total - cap_sent : CAP_CHUNK;
        tx_begin(MT_CAPTURE_DATA); put_u32(cap_total); put_u32(cap_sent);
        for (uint32_t i = 0; i < m; i++) put_u16(d[cap_sent + i]);
        if (!tx_end()) return;
        cap_sent += m;
    }
    if (cap_sent == cap_total) capture_stop();
}

static void io_tick(uint32_t tick) {
    if (cap_on) capture_tick();
    if (!n_io) return;
    // Kommt nichts mehr vom Browser (Kabel, Absturz), gehen die Ausgänge auf 0.
    if (n_out && io_timeout_ms && !io_safe && ++io_silent > (uint64_t)io_timeout_ms * cfg->base_rate_hz / 1000) { io_outputs_off(); io_safe = true; }
    if (++io_count >= io_period) { io_count = 0; io_send(tick); }
}

// ---- Messkarte ---------------------------------------------------------------------
static bool daq_on;            // eingerichtet (bereit oder läuft)
static uint32_t daq_count;

static void daq_state(void) {
    mt_daq_state_t s = {0};
    own->daq->state(&s);
    tx_begin(MT_DAQ_STATE);
    put_u8(s.state); put_f32(s.rate_hz); put_u32((uint32_t)s.clock_ppm); put_u32(s.pairs); put_u16(s.fill_permille);
    tx_end();
}

/** Hält die Messkarte an (vor Modell, IO-Monitor, Aufzeichnen und beim Trennen) */
static void daq_release(void) {
    if (!daq_on) return;
    own->daq->stop();
    daq_on = false;
}

static void sensor_release(void);

static void daq_config(const uint8_t *p, uint16_t n) {
    if (n != 13) { send_error(MT_ERR_LENGTH, "DAQ_CONFIG erwartet 13 Byte"); return; }
    daq_release();
    if (own->sensors) sensor_release();
    if (own->io) { io_release(); capture_stop(); }
    mt_daq_config_t c = { get_u32(p), p[4], p[5], p[6], get_u32(p + 7), p[11], p[12] };
    const char *error = own->daq->configure(&c);
    if (error) { send_error(MT_ERR_ARG, error); return; }
    daq_on = true; daq_count = 0;
    daq_state();
}

static void daq_tick(void) {
    if (!daq_on) return;
    if (++daq_count >= cfg->base_rate_hz / 5) { daq_count = 0; daq_state(); }   // etwa alle 200 ms
}

// ---- Sensoren an I2C und 1-Wire (für Echtzeit im Browser; ein Modell auf dem Gerät richtet sie selbst ein) ----------
static uint8_t n_sens;
static uint32_t sens_seen, sens_count;

static void sensor_release(void) {
    if (n_sens) own->sensors->configure(NULL, 0);
    n_sens = 0;
}

static void sensor_send(uint32_t tick) {
    tx_begin(MT_SENSOR_VALUES); put_u32(tick); put_u8(n_sens);
    for (uint8_t i = 0; i < n_sens; i++) {
        float v[MT_SENSOR_MAX_VALUES];
        uint8_t k, st = own->sensors->read(i, v, &k);
        put_u8(st); put_u8(k);
        for (uint8_t j = 0; j < k; j++) put_f32(v[j]);
    }
    tx_end();
}

static void sensor_config(const uint8_t *p, uint16_t n) {
    if (!n || n != 1 + 4 * p[0]) { send_error(MT_ERR_LENGTH, "SENSOR_CONFIG: falsche Länge"); return; }
    if (p[0] > MT_MAX_SENSORS) { send_error(MT_ERR_ARG, "SENSOR_CONFIG: zu viele Sensoren"); return; }
    sensor_release();
    mt_sensor_cfg_t list[MT_MAX_SENSORS];
    for (uint8_t i = 0; i < p[0]; i++) list[i] = (mt_sensor_cfg_t){p[1 + 4 * i], p[2 + 4 * i], p[3 + 4 * i], p[4 + 4 * i]};
    const char *error = p[0] ? own->sensors->configure(list, p[0]) : NULL;
    if (error) { send_error(MT_ERR_IO, error); return; }
    n_sens = p[0];
    sens_seen = own->sensors->fresh(); sens_count = 0;
    sensor_send(0);   // Bestätigung
}

/** Neue Messwerte höchstens alle 10 ms, sonst alle 200 ms (zeigt auch Fehler) */
static void sensor_tick(uint32_t tick) {
    if (!n_sens) return;
    uint32_t f = own->sensors->fresh(), ms = ++sens_count * 1000 / cfg->base_rate_hz;
    if ((f != sens_seen && ms >= 10) || ms >= 200) { sens_seen = f; sens_count = 0; sensor_send(tick); }
}

// ---- Modelle vom Browser ---------------------------------------------------------
#ifndef MT_NO_MODELS
static uint8_t *image;
static uint32_t image_size, image_len;
static mt_config_t loaded;
static bool running;
static uint32_t run_timeout, run_silent, run_ms, run_tick, run_us;
static uint8_t overruns;

static void model_state(const char *msg) {
    tx_begin(MT_MODEL_STATE);
    put_u8(running); put_u32(run_tick); put_u32(run_us); put_str(msg);
    tx_end();
    run_us = 0;
}

/** Hält das Modell an. Es bleibt geladen, seine Ausgänge stehen auf 0. */
static void model_halt(const char *msg) {
    if (running && mp_model.n_io) own->io->configure(mp_model.io, 0);
    if (running && mp_model.n_sensors) own->sensors->configure(NULL, 0);
    if (running && msg) { running = false; model_state(msg); }
    running = false;
}

static void model_unload(void) {
    model_halt(NULL);
    free(image);
    image = NULL; image_size = image_len = 0;
    if (cfg == own) return;
    cfg = own;
    streaming = false;
    mp_free();
}

static void model_load(const uint8_t *p, uint16_t n) {
    if (n < 8) { send_error(MT_ERR_LENGTH, "MODEL_LOAD: falsche Länge"); return; }
    uint32_t total = get_u32(p), offset = get_u32(p + 4);
    n -= 8;
    if (!offset) {
        model_unload();
        daq_release();
        if (own->io) { io_release(); capture_stop(); }
        if (own->sensors) sensor_release();
        if (!total) { model_state(""); return; }
        if (total > MP_MAX_IMAGE || !(image = malloc(total))) { send_error(MT_ERR_MODEL, "Modell ist zu groß für das Gerät"); return; }
        image_size = total;
    }
    if (!image || total != image_size || offset != image_len || n > image_size - image_len) { send_error(MT_ERR_MODEL, "Modell kam unvollständig an"); return; }
    memcpy(image + image_len, p + 8, n);
    image_len += n;
    if (image_len < image_size) return;
    const char *error = mp_load(image, image_size);
    if (!error && mp_model.n_io && !own->io) error = "Gerät hat keine Ein- und Ausgänge";
    if (!error && mp_model.n_sensors && !own->sensors) error = "Dieses Gerät hat keine Sensor-Anschlüsse (I2C, 1-Wire)";
    free(image);
    image = NULL;
    if (error) { mp_free(); send_error(MT_ERR_MODEL, error); return; }
    loaded = *own;
    loaded.base_rate_hz = 1000 / mp_model.step_ms;
    loaded.signals = mp_model.signals; loaded.n_signals = mp_model.n_signals;
    loaded.params = mp_model.params; loaded.n_params = mp_model.n_params;
    cfg = &loaded;
    streaming = false;
    run_tick = run_us = 0;
    model_state("");
}

static float model_sensor(uint8_t slot, uint8_t k) {
    float v[MT_SENSOR_MAX_VALUES];
    uint8_t n;
    own->sensors->read(slot, v, &n);
    return k < n ? v[k] : 0;
}

/** Text für MODEL_STATE: der erste Sensor mit Fehler, sonst "" */
static const char *sensor_problem(void) {
    static const char *const why[] = {"", "", "antwortet nicht", "ist ein anderer Chip", "Busfehler", "Prüfsumme falsch"};
    static char msg[40];
    for (uint8_t i = 0; i < mp_model.n_sensors; i++) {
        float v[MT_SENSOR_MAX_VALUES];
        uint8_t n, st = own->sensors->read(i, v, &n);
        if (st < MT_SENSOR_ABSENT || st > MT_SENSOR_CRC) continue;
        const char *w = why[st];
        size_t len = 0;
        for (const char *q = "Sensor "; *q;) msg[len++] = *q++;
        msg[len++] = (char)('1' + i);
        msg[len++] = ' ';
        while (*w && len < sizeof msg - 1) msg[len++] = *w++;
        msg[len] = 0;
        return msg;
    }
    return "";
}

static void model_run(const uint8_t *p, uint16_t n) {
    if (n != 2) { send_error(MT_ERR_LENGTH, "MODEL_RUN erwartet 2 Byte"); return; }
    if (cfg == own) { send_error(MT_ERR_MODEL, "Kein Modell geladen"); return; }
    run_timeout = get_u16(p); run_silent = 0;
    if (running) return;   // Lebenszeichen
    if (run_tick) { send_error(MT_ERR_MODEL, "Modell ist beendet und muss neu geladen werden"); return; }
    const char *error = mp_model.n_io ? own->io->configure(mp_model.io, mp_model.n_io) : NULL;
    if (error) { send_error(MT_ERR_IO, error); return; }
    error = mp_model.n_sensors ? own->sensors->configure(mp_model.sensors, mp_model.n_sensors) : NULL;
    if (error) { if (mp_model.n_io) own->io->configure(mp_model.io, 0); send_error(MT_ERR_IO, error); return; }
    mp_sensor_value = model_sensor;
    run_ms = 0; overruns = 0;
    running = true;
    model_state("");
}

bool mt_model_tick(void) {
    if (cfg == own) return false;   // auch vor mt_init (beide NULL): dann rechnet das eigene Modell, mt_sample tut nichts
    if (!running) return true;
    if (run_timeout && ++run_silent > run_timeout) { model_halt("Der Browser meldet sich nicht mehr"); return true; }
    if (run_ms++ % mp_model.step_ms) return true;
    uint16_t in[MT_MAX_IO] = {0}, out[MT_MAX_IO];
    uint32_t start = cfg->micros ? cfg->micros() : 0;
    for (uint8_t i = 0; i < mp_model.n_io; i++) if (!is_output(mp_model.io[i].mode)) in[i] = own->io->read(i);
    bool stable = mp_step(in, out);
    for (uint8_t i = 0; i < mp_model.n_io; i++) if (is_output(mp_model.io[i].mode)) own->io->write(i, out[i]);
    uint32_t us = cfg->micros ? cfg->micros() - start : 0;
    if (us > run_us) run_us = us;
    mt_sample(run_tick++);
    // Dauernd zu langsam: lieber anhalten, als mit falschem Takt zu regeln
    overruns = us > mp_model.step_ms * 900ul ? overruns + 1 : 0;
    if (!stable) model_halt(mp_model.error ? mp_model.error : "Modell ist instabil (Schrittweite zu groß?)");
    else if (overruns >= 20) model_halt("Modell rechnet zu lange für diese Schrittweite");
    else if ((run_ms - 1) / 200 != (run_ms - 1 + mp_model.step_ms) / 200) model_state(mp_model.n_sensors ? sensor_problem() : "");
    return true;
}
#else
static void model_unload(void) {}
bool mt_model_tick(void) { return false; }
#endif

// ---- Empfangen ---------------------------------------------------------------
static uint8_t rx[4 + MT_MAX_PAYLOAD + 2];
static size_t rx_len;

static float get_f32(const uint8_t *p) { uint32_t u = get_u32(p); float f; memcpy(&f, &u, 4); return f; }

static void handle(uint8_t type, const uint8_t *p, uint16_t n) {
    switch (type) {
    case MT_HELLO:
        tx_begin(MT_INFO);
        put_u8(MT_PROTOCOL_VERSION); put_u32(cfg->base_rate_hz);
        put_u8(cfg->n_signals); put_u8(cfg->n_params); put_str(cfg->device_name);
        put_str(own->firmware ? own->firmware : "");
        put_str(own->board ? own->board : "");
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
    case MT_IO_LIST: case MT_IO_CONFIG: case MT_IO_WRITE: case MT_CAPTURE: case MT_CAPTURE_END:
        if (cfg != own) { send_error(MT_ERR_IO, "Auf dem Gerät ist ein Modell geladen"); break; }
        if (!cfg->io) { send_error(MT_ERR_IO, "Gerät hat keine Ein- und Ausgänge"); break; }
        if (type == MT_CAPTURE || type == MT_IO_CONFIG) { if (own->sensors) sensor_release(); }
        if (type == MT_CAPTURE) { daq_release(); capture(p, n); break; }
        if (type == MT_CAPTURE_END) { cap_end = true; break; }
        if (type == MT_IO_CONFIG) { daq_release(); capture_stop(); io_config(p, n); break; }
        if (type == MT_IO_WRITE) { io_write(p, n); break; }
        tx_begin(MT_IO_PINS);
        put_u8(cfg->io->pwm_timers); put_u8(cfg->io->pwm_channels);
        put_u32(cfg->io->pwm_min_hz); put_u32(cfg->io->pwm_max_hz); put_u8(cfg->io->n_pins);
        for (uint8_t i = 0; i < cfg->io->n_pins; i++) { put_u8(cfg->io->pins[i].pin); put_u8(cfg->io->pins[i].caps); put_u8(cfg->io->pins[i].pwm_group); }
        put_u8(cfg->io->servo_group);
        tx_end();
        break;
    case MT_SENSOR_CONFIG:
        if (!own->sensors) { send_error(MT_ERR_ARG, "Dieses Gerät hat keine Sensor-Anschlüsse (I2C, 1-Wire)"); break; }
        if (cfg != own) { send_error(MT_ERR_IO, "Auf dem Gerät ist ein Modell geladen"); break; }
        daq_release();
        sensor_config(p, n);
        break;
    case MT_DAQ_CONFIG: case MT_DAQ_START: case MT_DAQ_STOP:
        if (!own->daq) { send_error(MT_ERR_ARG, "Dieses Gerät hat keine Messkarte"); break; }
        if (cfg != own) { send_error(MT_ERR_IO, "Auf dem Gerät ist ein Modell geladen"); break; }
        if (type == MT_DAQ_CONFIG) { daq_config(p, n); break; }
        if (type == MT_DAQ_STOP) { daq_release(); daq_state(); break; }
        if (n != 1) { send_error(MT_ERR_LENGTH, "DAQ_START erwartet 1 Byte"); break; }
        if (!daq_on) { send_error(MT_ERR_ARG, "Messkarte erst mit DAQ_CONFIG einrichten"); break; }
        { const char *error = own->daq->start(p[0]); if (error) send_error(MT_ERR_ARG, error); else daq_state(); }
        break;
#ifndef MT_NO_MODELS
    case MT_MODEL_LOAD: model_load(p, n); break;
    case MT_MODEL_RUN: model_run(p, n); break;
#else
    case MT_MODEL_LOAD: case MT_MODEL_RUN: send_error(MT_ERR_MODEL, "Dieses Gerät rechnet keine Modelle: bitte Echtzeit (Modell im Browser) verwenden"); break;
#endif
    case MT_BOOTLOADER:
        if (!own->bootloader) { send_error(MT_ERR_ARG, "Dieses Gerät kann nicht selbst in den Bootloader wechseln"); break; }
        own->bootloader();
        break;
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
#ifdef MT_CRC   // falscher CRC: Rahmen verwerfen, ab dem nächsten SYNC neu
        if (rx_len >= 4 && rx_len == 6u + get_u16(rx + 2)) {
            uint16_t n = get_u16(rx + 2);
            if (mt_crc16(rx, 4u + n) == get_u16(rx + 4 + n)) handle(rx[1], rx + 4, n);
            rx_len = 0;
        }
#else
        if (rx_len >= 4 && rx_len == 4u + get_u16(rx + 2)) {
            handle(rx[1], rx + 4, get_u16(rx + 2));
            rx_len = 0;
        }
#endif
    }
}

void mt_rx_idle(void) { rx_len = 0; }

void mt_announce(void) { handle(MT_HELLO, NULL, 0); }

void mt_init(const mt_config_t *c) {
    daq_release();
    if (own && own->sensors) sensor_release();
    if (cfg) model_unload();
    if (cfg && cfg->io) { io_release(); capture_stop(); }   // USB getrennt: Ausgänge aus
    cfg = own = c;
    streaming = false; rx_len = 0; dropped = 0;
}
