// Host-Harness: führt firmware/common/mt_protocol.c auf dem PC aus.
// stdin  = Bytes vom Host (werden in zufällig großen Stücken eingespeist)
// stdout = Rahmen des Geräts
// Danach werden <ticks> Basistakte simuliert; Signal i hat den Wert tick*10 + i.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "mt_protocol.h"

static volatile float sig[4], par[3] = {1.0f, 2.0f, 3.0f};
static const mt_signal_t signals[] = {{"a", &sig[0]}, {"b", &sig[1]}, {"c", &sig[2]}, {"d", &sig[3]}};
static const mt_param_t params[] = {{"Kp", &par[0], 0, 10}, {"Ki", &par[1], -5, 5}, {"T", &par[2], 0.1f, 1}};

static bool wr(const uint8_t *f, size_t n, void *ctx) { (void)ctx; return fwrite(f, 1, n, stdout) == n; }

static uint16_t level[MT_MAX_IO];
static mt_io_t conf[MT_MAX_IO];
static const char *configure(const mt_io_t *l, uint8_t n) {
    for (uint8_t i = 0; i < n; i++) { if (l[i].pin > 3) return "Pin gibt es nicht"; conf[i] = l[i]; }
    for (int i = 0; i < MT_MAX_IO; i++) level[i] = 0;
    return NULL;
}
static uint16_t rd(uint8_t i) { return (uint16_t)(conf[i].mode == MT_IO_AI ? 1000 * conf[i].pin + level[0] : 1); }
// Servo: gespeichert wird die Pulsbreite in µs (0: keine Pulse), so prüft der Test mt_servo_us
static void set(uint8_t i, uint16_t v) { level[i] = conf[i].mode != MT_IO_SERVO ? v : v == MT_SERVO_OFF ? 0 : mt_servo_us(conf[i].freq_hz, v); }
static uint16_t cap[5000];
static uint32_t cap_n, cap_s;
static bool cap_ring;
static const char *capture(const uint8_t *p, uint8_t n, uint32_t rate, uint32_t samples, bool ring) {
    (void)p; (void)rate;
    if (n * samples > 5000) return "Zu viele Messwerte";
    cap_n = n; cap_s = samples; cap_ring = ring;
    for (uint32_t i = 0; i < n * samples; i++) cap[i] = (uint16_t)i;
    return NULL;
}
// Ringpuffer: tut so, als wären schon 250 Werte je Pin gemessen. Wie io.c bleibt einer frei, die ältesten kommen zuerst.
static const uint16_t *captured(bool end, uint32_t *samples) {
    if (!cap_ring) { *samples = cap_s; return cap; }
    if (!end) return NULL;
    uint32_t written = 250, kept = written > cap_s ? cap_s - 1 : written;
    for (uint32_t r = 0; r < kept; r++) for (uint32_t k = 0; k < cap_n; k++) cap[r * cap_n + k] = (uint16_t)((written - kept + r) * cap_n + k);
    *samples = kept;
    return cap;
}
static const mt_pin_t pins[] = {{1, 15, MT_PWM_FREE}, {2, 3, 0}, {3, 8, 1}};
#ifdef MT_NO_MODELS   // wie ein kleines Gerät (Arduino Mega): Servos am Timer der Gruppe 1
static const mt_io_driver_t io = {pins, 3, 4, 8, 20, 19531, configure, rd, set, capture, captured, 1};
#else
static const mt_io_driver_t io = {pins, 3, 4, 8, 20, 19531, configure, rd, set, capture, captured, 0};
#endif

#ifndef MT_NO_MODELS
// Messkarte: merkt sich die Einrichtung, zählt beim Laufen je Meldung 168 Wertepaare (ein Block)
static mt_daq_config_t daq_conf;
static uint8_t daq_st;
static uint32_t daq_pairs;
static const char *daq_configure(const mt_daq_config_t *c) {
    if (c->mode != MT_DAQ_TEST) return "Bisher nur das Testmuster";
    if (c->inputs & ~3u) return "Eingang gibt es nicht";
    daq_conf = *c; daq_st = MT_DAQ_READY; daq_pairs = 0;
    return NULL;
}
static const char *daq_start(uint8_t flags) { (void)flags; daq_st = MT_DAQ_RUNNING; return NULL; }
static void daq_stop(void) { daq_st = MT_DAQ_OFF; }
static void daq_state(mt_daq_state_t *s) {
    if (daq_st == MT_DAQ_RUNNING) daq_pairs += 168;
    s->state = daq_st; s->rate_hz = (float)daq_conf.rate_hz; s->clock_ppm = -1234; s->pairs = daq_pairs; s->fill_permille = 250;
}
static const mt_daq_driver_t daq = {daq_configure, daq_start, daq_stop, daq_state};
#endif

#ifndef MT_NO_MODELS
// Sensoren: nachgebildet; Chip 99 gibt es nicht. Werte: chip · 10 + Nummer des Werts, drei je Sensor
static mt_sensor_cfg_t sens[MT_MAX_SENSORS];
static uint8_t n_sens_cfg;
static const char *sens_configure(const mt_sensor_cfg_t *list, uint8_t n) {
    for (uint8_t i = 0; i < n; i++) if (list[i].chip == 99) return "Unbekannter Sensor-Chip";
    memcpy(sens, list, n * sizeof *list);
    n_sens_cfg = n;
    return NULL;
}
static uint8_t sens_read(uint8_t i, float *v, uint8_t *k) {
    *k = 3;
    for (uint8_t j = 0; j < 3; j++) v[j] = i < n_sens_cfg ? sens[i].chip * 10.0f + j : 0;
    return i < n_sens_cfg ? MT_SENSOR_OK : MT_SENSOR_ABSENT;
}
static uint32_t sens_fresh(void) { return 0; }
static const mt_sensor_driver_t sensors = {sens_configure, sens_read, sens_fresh};
#endif

int main(int argc, char **argv) {
    int ticks = argc > 1 ? atoi(argv[1]) : 1000;
#ifdef MT_NO_MODELS   // meldet ein Board
    mt_config_t cfg = {"Host-Test", 1000, signals, 4, params, 3, wr, NULL, &io, NULL, NULL, NULL, "klein", NULL, NULL};
#else
    mt_config_t cfg = {"Host-Test", 1000, signals, 4, params, 3, wr, NULL, &io, NULL, NULL, NULL, NULL, &daq, &sensors};
#endif
    mt_init(&cfg);
    static uint8_t in[65536];
    size_t n = fread(in, 1, sizeof in, stdin), i = 0;
    srand(42);
    while (i < n) { size_t k = 1 + rand() % 7; if (i + k > n) k = n - i; mt_rx(in + i, k); i += k; }
    for (int t = 0; t < ticks; t++) {
        if (mt_model_tick()) continue;
        for (int s = 0; s < 4; s++) sig[s] = (float)(t * 10 + s);
        mt_sample((uint32_t)t);
    }
    return 0;
}
