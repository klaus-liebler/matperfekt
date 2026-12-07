// Ein- und Ausgänge des ESP32-S3: GPIO, ADC1 (12 Bit), LEDC-PWM (12 Bit), Servos (LEDC, 50 Hz, 14 Bit), die RGB-LED (WS2812 über RMT)
// und Inkrementalgeber über die Pulszähler (PCNT, vierfach ausgewertet).
#include "driver/gpio.h"
#include "driver/ledc.h"
#include "driver/pulse_cnt.h"
#include "driver/rmt_tx.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_adc/adc_continuous.h"
#include "esp_adc/adc_oneshot.h"
#include "soc/soc_caps.h"
#include <stdlib.h>
#include <string.h>
#include "mt_protocol.h"
/** Pulszähler des ESP32-S3: 4 Einheiten (web/src/engine/io.ts erlaubt ebenso höchstens 4 Geber) */
#define MAX_ENC 4

#define LEDC_MODE LEDC_LOW_SPEED_MODE
#define D (MT_CAP_DI | MT_CAP_DO | MT_CAP_PWM | MT_CAP_SERVO | MT_CAP_ENC)
/** Servos: ein eigener LEDC-Timer mit 50 Hz und 14 Bit (1 Schritt = 1,22 µs) für alle Servos; zählt wie eine weitere PWM-Frequenz */
#define SERVO_HZ 50
#define SERVO_BITS LEDC_TIMER_14_BIT
#define A (D | MT_CAP_AI)
#define P(pin, caps) {pin, caps, MT_PWM_FREE}

// Nicht dabei: 45, 46 (Boot), 19, 20 (USB), 26 bis 37 (Flash, PSRAM), 43, 44 (Konsole). GPIO 0 (BOOT-Taster) nur als Eingang, mit Pull-up
static const mt_pin_t pins[] = {
    P(0, MT_CAP_DI),
    P(1, A), P(2, A), P(3, A), P(4, A), P(5, A), P(6, A), P(7, A), P(8, A), P(9, A), P(10, A),
    P(11, D), P(12, D), P(13, D), P(14, D), P(15, D), P(16, D), P(17, D), P(18, D), P(21, D),
    P(38, D | MT_CAP_RGB), P(39, D), P(40, D), P(41, D), P(42, D), P(47, D), P(48, D | MT_CAP_RGB),   // RGB-LED des ESP32-S3-DevKitC: 48 (v1.0) oder 38 (v1.1)
};

static adc_oneshot_unit_handle_t adc;
static mt_io_t conf[MT_MAX_IO];
static uint8_t n_conf, channel[MT_MAX_IO];   // LEDC- oder ADC-Kanal
static uint16_t last[MT_MAX_IO];

// ---- RGB-LED: eine WS2812 an einem Pin, 800 kHz, 24 Bit je Farbe --------------------
static rmt_channel_handle_t rgb_chan;
static rmt_encoder_handle_t rgb_enc;
static uint8_t rgb_value[3], rgb_sent[3] = {1, 1, 1}, rgb_order, rgb_percent;   // value: R, G, B wie vom Modell
static uint8_t rgb_buf[3];

// ---- Inkrementalgeber: ein Pulszähler je Geber, Zählerstand mit Überlauf (accum_count) -------------------
#define ENC_LIMIT 30000
typedef struct { pcnt_unit_handle_t unit; pcnt_channel_handle_t a, b; } encoder_t;
static encoder_t enc[MAX_ENC];
static uint8_t n_enc, enc_of[MT_MAX_IO];   // enc_of: Geber des Eintrags (Spur A)

static void enc_free(void) {
    for (uint8_t i = 0; i < n_enc; i++) {
        encoder_t *e = &enc[i];
        if (!e->unit) continue;
        pcnt_unit_stop(e->unit);
        pcnt_unit_disable(e->unit);
        if (e->a) pcnt_del_channel(e->a);
        if (e->b) pcnt_del_channel(e->b);
        pcnt_unit_remove_watch_point(e->unit, ENC_LIMIT);
        pcnt_unit_remove_watch_point(e->unit, -ENC_LIMIT);
        pcnt_del_unit(e->unit);
        memset(e, 0, sizeof *e);
    }
    n_enc = 0;
}

static const char *enc_setup(gpio_num_t a, gpio_num_t b, uint8_t at) {
    if (n_enc == MAX_ENC) return "Zu viele Inkrementalgeber";
    encoder_t *e = &enc[n_enc++];
    pcnt_unit_config_t u = {.high_limit = ENC_LIMIT, .low_limit = -ENC_LIMIT, .flags.accum_count = 1};
    pcnt_glitch_filter_config_t f = {.max_glitch_ns = 1000};
    pcnt_chan_config_t ca = {.edge_gpio_num = a, .level_gpio_num = b}, cb = {.edge_gpio_num = b, .level_gpio_num = a};
    if (pcnt_new_unit(&u, &e->unit) != ESP_OK) { e->unit = NULL; return "Kein Pulszähler frei"; }
    if (pcnt_unit_set_glitch_filter(e->unit, &f) != ESP_OK || pcnt_new_channel(e->unit, &ca, &e->a) != ESP_OK || pcnt_new_channel(e->unit, &cb, &e->b) != ESP_OK)
        return "Inkrementalgeber lässt sich nicht einrichten";
    // Quadratur vierfach: Flanken beider Spuren zählen, Richtung aus dem Pegel der anderen Spur
    pcnt_channel_set_edge_action(e->a, PCNT_CHANNEL_EDGE_ACTION_DECREASE, PCNT_CHANNEL_EDGE_ACTION_INCREASE);
    pcnt_channel_set_level_action(e->a, PCNT_CHANNEL_LEVEL_ACTION_KEEP, PCNT_CHANNEL_LEVEL_ACTION_INVERSE);
    pcnt_channel_set_edge_action(e->b, PCNT_CHANNEL_EDGE_ACTION_INCREASE, PCNT_CHANNEL_EDGE_ACTION_DECREASE);
    pcnt_channel_set_level_action(e->b, PCNT_CHANNEL_LEVEL_ACTION_KEEP, PCNT_CHANNEL_LEVEL_ACTION_INVERSE);
    // Geber mit offenem Kollektor brauchen Pull-ups; bei Gegentaktausgängen schaden sie nicht
    gpio_set_pull_mode(a, GPIO_PULLUP_ONLY);
    gpio_set_pull_mode(b, GPIO_PULLUP_ONLY);
    if (pcnt_unit_add_watch_point(e->unit, ENC_LIMIT) != ESP_OK || pcnt_unit_add_watch_point(e->unit, -ENC_LIMIT) != ESP_OK
        || pcnt_unit_enable(e->unit) != ESP_OK || pcnt_unit_clear_count(e->unit) != ESP_OK || pcnt_unit_start(e->unit) != ESP_OK)
        return "Inkrementalgeber lässt sich nicht starten";
    enc_of[at] = n_enc - 1;
    return NULL;
}

static void rgb_free(void) {
    if (rgb_chan) { rmt_tx_wait_all_done(rgb_chan, 10); rmt_disable(rgb_chan); rmt_del_channel(rgb_chan); rgb_chan = NULL; }
    if (rgb_enc) { rmt_del_encoder(rgb_enc); rgb_enc = NULL; }
}

static const char *rgb_setup(gpio_num_t pin, uint32_t conf) {
    if (rgb_chan) return NULL;   // die anderen beiden Kanäle derselben LED
    rmt_tx_channel_config_t c = {.gpio_num = pin, .clk_src = RMT_CLK_SRC_DEFAULT, .resolution_hz = 10000000, .mem_block_symbols = 48, .trans_queue_depth = 2};
    // 0: 0,3 µs an, 0,9 µs aus; 1: 0,9 µs an, 0,3 µs aus (Takt 0,1 µs)
    rmt_bytes_encoder_config_t e = {.bit0 = {.level0 = 1, .duration0 = 3, .level1 = 0, .duration1 = 9}, .bit1 = {.level0 = 1, .duration0 = 9, .level1 = 0, .duration1 = 3}, .flags.msb_first = 1};
    if (rmt_new_tx_channel(&c, &rgb_chan) != ESP_OK) { rgb_chan = NULL; return "RGB-LED: kein RMT-Kanal frei"; }
    if (rmt_new_bytes_encoder(&e, &rgb_enc) != ESP_OK || rmt_enable(rgb_chan) != ESP_OK) { rgb_free(); return "RGB-LED lässt sich nicht einrichten"; }
    rgb_order = conf & 0xFF;
    rgb_percent = (conf >> 8) & 0xFF;
    if (rgb_percent > 100) rgb_percent = 100;
    memset(rgb_value, 0, sizeof rgb_value);
    memset(rgb_sent, 1, sizeof rgb_sent);   // erste Ausgabe sicher schicken (LED aus)
    return NULL;
}

/** Schickt die Farbe, wenn sie sich geändert hat */
static void rgb_show(void) {
    if (!rgb_chan || !memcmp(rgb_value, rgb_sent, 3)) return;
    if (rmt_tx_wait_all_done(rgb_chan, 2) != ESP_OK) return;   // vorige Übertragung (30 µs) noch nicht fertig: beim nächsten Mal
    memcpy(rgb_sent, rgb_value, 3);
    uint8_t r = rgb_value[0] * rgb_percent / 100, g = rgb_value[1] * rgb_percent / 100, b = rgb_value[2] * rgb_percent / 100;
    if (rgb_order == 1) { rgb_buf[0] = r; rgb_buf[1] = g; } else { rgb_buf[0] = g; rgb_buf[1] = r; }
    rgb_buf[2] = b;
    rmt_transmit_config_t t = {.loop_count = 0};
    rmt_transmit(rgb_chan, rgb_enc, rgb_buf, sizeof rgb_buf, &t);
}

/** Selbsttest beim Start: schwach rot über GPIO48, dann schwach grün über GPIO38, je 300 ms.
 *  Die Farbe zeigt, an welchem Pin die LED des Boards hängt (rot = 48, grün = 38). */
void io_selftest(void) {
    static const struct { gpio_num_t pin; uint8_t r, g; } test[] = {{48, 255, 0}, {38, 0, 255}};
    for (int i = 0; i < 2; i++) {
        if (rgb_setup(test[i].pin, 10 << 8)) continue;   // GRB, 10 % Helligkeit
        rgb_value[0] = test[i].r; rgb_value[1] = test[i].g; rgb_value[2] = 0;
        rgb_show();
        vTaskDelay(pdMS_TO_TICKS(300));
        memset(rgb_value, 0, sizeof rgb_value);
        rgb_show();
        rmt_tx_wait_all_done(rgb_chan, 10);
        rgb_free();
        gpio_reset_pin(test[i].pin);
    }
}

static const mt_pin_t *find(uint8_t pin) {
    for (size_t i = 0; i < sizeof pins / sizeof pins[0]; i++) if (pins[i].pin == pin) return &pins[i];
    return NULL;
}

static void release(void) {
    if (rgb_chan) { memset(rgb_value, 0, sizeof rgb_value); rgb_show(); }   // LED aus
    rgb_free();
    enc_free();
    for (uint8_t i = 0; i < n_conf; i++) {
        if (conf[i].mode == MT_IO_PWM || conf[i].mode == MT_IO_SERVO) ledc_stop(LEDC_MODE, channel[i], 0);
        if (mt_io_rgb(conf[i].mode)) continue;   // gibt rgb_free() frei
        gpio_reset_pin(conf[i].pin);
        gpio_set_pull_mode(conf[i].pin, GPIO_FLOATING);
    }
    n_conf = 0;
}

static const char *setup(const mt_io_t *list, uint8_t n) {
    static const uint8_t need[] = {0, MT_CAP_DI, MT_CAP_DO, MT_CAP_AI, MT_CAP_PWM, MT_CAP_DI, MT_CAP_DI, MT_CAP_RGB, MT_CAP_RGB, MT_CAP_RGB, MT_CAP_ENC, MT_CAP_ENC, MT_CAP_SERVO};
    uint32_t freq[LEDC_TIMER_MAX];
    uint8_t timers = 0, channels = 0;
    for (uint8_t i = 0; i < n; i++) {
        const mt_pin_t *p = find(list[i].pin);
        if (!p) return "Pin gibt es nicht";
        if (list[i].mode >= sizeof need || !(p->caps & need[list[i].mode])) return "Pin kann diese Funktion nicht";
        for (uint8_t k = 0; k < i; k++)
            if (list[k].pin == list[i].pin && !(mt_io_rgb(list[k].mode) && mt_io_rgb(list[i].mode) && list[k].mode != list[i].mode)) return "Pin doppelt belegt";
            else if (mt_io_rgb(list[k].mode) && mt_io_rgb(list[i].mode) && list[k].pin != list[i].pin) return "Nur eine RGB-LED";
        conf[i] = list[i];
        n_conf = i + 1;
        gpio_num_t pin = list[i].pin;
        switch (list[i].mode) {
        case MT_IO_AI: {
            adc_unit_t unit; adc_channel_t ch;
            adc_oneshot_chan_cfg_t c = {.atten = ADC_ATTEN_DB_12, .bitwidth = ADC_BITWIDTH_12};
            adc_oneshot_unit_init_cfg_t u = {.unit_id = ADC_UNIT_1};
            if (!adc && adc_oneshot_new_unit(&u, &adc) != ESP_OK) return "ADC nicht verfügbar";
            if (adc_oneshot_io_to_channel(pin, &unit, &ch) != ESP_OK || unit != ADC_UNIT_1 || adc_oneshot_config_channel(adc, ch, &c) != ESP_OK) return "ADC-Kanal nicht verfügbar";
            channel[i] = ch;
            last[i] = 0;
            break;
        }
        case MT_IO_PWM: case MT_IO_SERVO: {
            bool servo = list[i].mode == MT_IO_SERVO;
            uint32_t key = servo ? 0 : list[i].freq_hz;   // 0: der Timer der Servos (PWM hat mindestens 20 Hz)
            if (servo) {
                uint16_t lo = list[i].freq_hz & 0xFFFF, hi = list[i].freq_hz >> 16;
                if (lo < 400 || lo > 2600 || hi < 400 || hi > 2600) return "Servo: Pulsbreiten zwischen 400 und 2600 µs";
            }
            uint8_t t = 0;
            while (t < timers && freq[t] != key) t++;
            if (t == LEDC_TIMER_MAX) return servo ? "Kein PWM-Timer frei für die Servos (50 Hz): weniger verschiedene PWM-Frequenzen" : "Zu viele verschiedene PWM-Frequenzen";
            if (channels == LEDC_CHANNEL_MAX) return "Zu viele PWM-Ausgänge und Servos";
            if (t == timers) {
                // alle Timer teilen sich den Takt, deshalb nicht LEDC_AUTO_CLK
                ledc_timer_config_t c = {.speed_mode = LEDC_MODE, .timer_num = t, .duty_resolution = servo ? SERVO_BITS : LEDC_TIMER_12_BIT,
                                         .freq_hz = servo ? SERVO_HZ : list[i].freq_hz, .clk_cfg = LEDC_USE_APB_CLK};
                if (ledc_timer_config(&c) != ESP_OK) return servo ? "Servo-Timer lässt sich nicht einrichten" : "PWM-Frequenz nicht möglich";
                freq[timers++] = key;
            }
            ledc_channel_config_t c = {.gpio_num = pin, .speed_mode = LEDC_MODE, .channel = channels, .timer_sel = t, .duty = 0};
            if (ledc_channel_config(&c) != ESP_OK) return "PWM-Ausgang nicht verfügbar";
            channel[i] = channels++;
            break;
        }
        case MT_IO_ENC_A: gpio_reset_pin(pin); break;   // eingerichtet mit Spur B
        case MT_IO_ENC_B: {
            if (!i || list[i - 1].mode != MT_IO_ENC_A) return "Spur B ohne Spur A";
            gpio_reset_pin(pin);
            const char *e = enc_setup(list[i - 1].pin, pin, i - 1);
            if (e) return e;
            break;
        }
        case MT_IO_RGB_R: case MT_IO_RGB_G: case MT_IO_RGB_B: {
            if (!rgb_chan) gpio_reset_pin(pin);
            const char *e = rgb_setup(pin, list[i].freq_hz);
            if (e) return e;
            break;
        }
        default: {
            bool out = list[i].mode == MT_IO_DO;
            gpio_reset_pin(pin);
            gpio_set_pull_mode(pin, list[i].mode == MT_IO_DI_PULLUP || (pin == 0 && list[i].mode == MT_IO_DI) ? GPIO_PULLUP_ONLY : list[i].mode == MT_IO_DI_PULLDOWN ? GPIO_PULLDOWN_ONLY : GPIO_FLOATING);
            if (out) gpio_set_level(pin, 0);
            gpio_set_direction(pin, out ? GPIO_MODE_OUTPUT : GPIO_MODE_INPUT);
        }
        }
    }
    return NULL;
}

static const char *configure(const mt_io_t *list, uint8_t n) {
    release();
    const char *error = setup(list, n);
    if (error) release();
    return error;
}

static uint16_t read_pin(uint8_t i) {
    if (conf[i].mode == MT_IO_ENC_A) { int c = 0; pcnt_unit_get_count(enc[enc_of[i]].unit, &c); return (uint16_t)c; }
    if (conf[i].mode == MT_IO_ENC_B) return 0;
    if (conf[i].mode != MT_IO_AI) return gpio_get_level(conf[i].pin);
    int raw;
    if (adc_oneshot_read(adc, channel[i], &raw) == ESP_OK) last[i] = raw;
    return last[i];
}

static void write_pin(uint8_t i, uint16_t v) {
    if (conf[i].mode == MT_IO_DO) { gpio_set_level(conf[i].pin, v); return; }
    if (mt_io_rgb(conf[i].mode)) {
        rgb_value[conf[i].mode - MT_IO_RGB_R] = v > 255 ? 255 : v;
        if (conf[i].mode == MT_IO_RGB_B) rgb_show();   // Blau kommt zuletzt (web/src/engine/io.ts)
        return;
    }
    if (conf[i].mode == MT_IO_SERVO) {   // Puls in µs, eine Periode 20000 µs = 16384 Schritte; MT_SERVO_OFF: keine Pulse
        ledc_set_duty(LEDC_MODE, channel[i], v == MT_SERVO_OFF ? 0 : ((uint32_t)mt_servo_us(conf[i].freq_hz, v) * (1u << SERVO_BITS) + 10000) / 20000);
        ledc_update_duty(LEDC_MODE, channel[i]);
        return;
    }
    ledc_set_duty(LEDC_MODE, channel[i], v == 4095 ? 4096 : v);   // 4095 ist dauernd an
    ledc_update_duty(LEDC_MODE, channel[i]);
}

// ---- Aufzeichnen: ADC1 über DMA ----------------------------------------------------
#define CAP_MAX 100000   // Werte zu 2 Byte
static adc_continuous_handle_t dma;
static uint16_t *cap;
static uint32_t cap_samples, cap_count[12];   // Werte je Pin, bisher gemessen (im Ringpuffer: insgesamt)
static uint8_t cap_n, cap_index[SOC_ADC_MAX_CHANNEL_NUM];
static bool cap_ring, cap_done;
static uint32_t cap_kept;

static void dma_stop(void) {
    if (!dma) return;
    adc_continuous_stop(dma);
    adc_continuous_deinit(dma);
    dma = NULL;
}

static const char *capture(const uint8_t *list, uint8_t n, uint32_t rate, uint32_t samples, bool ring) {
    dma_stop();
    free(cap);
    cap = NULL;
    cap_done = false;
    if (!n) return NULL;
    if (ring && samples < 2) return "Ringpuffer: mindestens 2 Werte je Pin";
    uint64_t freq = (uint64_t)rate * n, total = (uint64_t)samples * n;
    if (n > 10) return "Höchstens 10 analoge Eingänge";
    if (!total || total > CAP_MAX) return "Zu viele Messwerte: höchstens 100000, geteilt durch die Zahl der Eingänge";
    if (freq < SOC_ADC_SAMPLE_FREQ_THRES_LOW || freq > SOC_ADC_SAMPLE_FREQ_THRES_HIGH) return "Abtastrate mal Zahl der Eingänge muss zwischen 611 und 83333 Hz liegen";
    if (adc) { adc_oneshot_del_unit(adc); adc = NULL; }   // derselbe Wandler
    adc_digi_pattern_config_t pattern[10];
    for (uint8_t i = 0; i < n; i++) {
        adc_unit_t unit; adc_channel_t ch;
        const mt_pin_t *p = find(list[i]);
        if (!p || !(p->caps & MT_CAP_AI) || adc_continuous_io_to_channel(list[i], &unit, &ch) != ESP_OK || unit != ADC_UNIT_1) return "Pin misst nicht analog";
        pattern[i] = (adc_digi_pattern_config_t){.atten = ADC_ATTEN_DB_12, .channel = ch, .unit = ADC_UNIT_1, .bit_width = ADC_BITWIDTH_12};
        cap_index[ch] = i;
        cap_count[i] = 0;
    }
    if (!(cap = malloc(total * sizeof *cap))) return "Zu wenig Speicher für so viele Messwerte";
    cap_n = n; cap_samples = samples; cap_ring = ring;
    adc_continuous_handle_cfg_t h = {.max_store_buf_size = 16384, .conv_frame_size = 256 * SOC_ADC_DIGI_RESULT_BYTES};
    adc_continuous_config_t c = {.pattern_num = n, .adc_pattern = pattern, .sample_freq_hz = freq, .conv_mode = ADC_CONV_SINGLE_UNIT_1};
    if (adc_continuous_new_handle(&h, &dma) == ESP_OK && adc_continuous_config(dma, &c) == ESP_OK && adc_continuous_start(dma) == ESP_OK) return NULL;
    if (dma) { adc_continuous_deinit(dma); dma = NULL; }
    free(cap);
    cap = NULL;
    return "Messung lässt sich nicht starten";
}

/** Zeilen (je cap_n Werte) im Bereich [a, b) umdrehen */
static void reverse_rows(uint32_t a, uint32_t b) {
    for (; a + 1 < b; a++, b--)
        for (uint8_t k = 0; k < cap_n; k++) { uint16_t t = cap[a * cap_n + k]; cap[a * cap_n + k] = cap[(b - 1) * cap_n + k]; cap[(b - 1) * cap_n + k] = t; }
}

/** Aufhören: Wie viele Werte je Pin gelten, im Ringpuffer die ältesten nach vorn drehen */
static void finish(void) {
    dma_stop();
    uint32_t m = cap_count[0];
    for (uint8_t k = 1; k < cap_n; k++) if (cap_count[k] < m) m = cap_count[k];
    cap_kept = m < cap_samples ? m : cap_samples;
    if (cap_ring && m >= cap_samples) {
        // Pins mit einem Wert mehr haben die Zeile m % S schon neu beschrieben: Sie fällt weg, die älteste ist (m + 1) % S
        uint32_t start = (m + 1) % cap_samples;
        cap_kept = cap_samples - 1;
        reverse_rows(0, start); reverse_rows(start, cap_samples); reverse_rows(0, cap_samples);
    }
    cap_done = true;
}

static const uint16_t *captured(bool end, uint32_t *samples) {
    static uint8_t raw[256 * SOC_ADC_DIGI_RESULT_BYTES];
    uint32_t len;
    while (dma && adc_continuous_read(dma, raw, sizeof raw, &len, 0) == ESP_OK) {
        for (uint32_t i = 0; i < len; i += SOC_ADC_DIGI_RESULT_BYTES) {
            const adc_digi_output_data_t *d = (const void *)&raw[i];
            if (d->type2.channel >= SOC_ADC_MAX_CHANNEL_NUM) continue;
            uint8_t k = cap_index[d->type2.channel];
            if (k >= cap_n) continue;
            if (cap_ring) cap[cap_count[k]++ % cap_samples * cap_n + k] = d->type2.data;
            else if (cap_count[k] < cap_samples) cap[cap_count[k]++ * cap_n + k] = d->type2.data;
        }
        bool full = !cap_ring;
        for (uint8_t k = 0; k < cap_n; k++) full &= cap_count[k] == cap_samples;
        if (full) finish();
    }
    if (end && !cap_done && cap) finish();
    if (!cap_done) return NULL;
    *samples = cap_kept;
    return cap;
}

const mt_io_driver_t io_driver = {
    .pins = pins, .n_pins = sizeof pins / sizeof pins[0],
    .pwm_timers = LEDC_TIMER_MAX, .pwm_channels = LEDC_CHANNEL_MAX,
    .pwm_min_hz = 20, .pwm_max_hz = 19531,   // 80 MHz / 4096
    .configure = configure, .read = read_pin, .write = write_pin,
    .capture = capture, .captured = captured,
};
