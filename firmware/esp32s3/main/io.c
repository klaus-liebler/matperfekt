// Ein- und Ausgänge des ESP32-S3: GPIO, ADC1 (12 Bit) und LEDC-PWM (12 Bit).
#include "driver/gpio.h"
#include "driver/ledc.h"
#include "esp_adc/adc_continuous.h"
#include "esp_adc/adc_oneshot.h"
#include "soc/soc_caps.h"
#include <stdlib.h>
#include "mt_protocol.h"

#define LEDC_MODE LEDC_LOW_SPEED_MODE
#define D (MT_CAP_DI | MT_CAP_DO | MT_CAP_PWM)
#define A (D | MT_CAP_AI)
#define P(pin, caps) {pin, caps, MT_PWM_FREE}

// Nicht dabei: 0, 45, 46 (Boot), 19, 20 (USB), 26 bis 37 (Flash, PSRAM), 43, 44 (Konsole)
static const mt_pin_t pins[] = {
    P(1, A), P(2, A), P(3, A), P(4, A), P(5, A), P(6, A), P(7, A), P(8, A), P(9, A), P(10, A),
    P(11, D), P(12, D), P(13, D), P(14, D), P(15, D), P(16, D), P(17, D), P(18, D), P(21, D),
    P(38, D), P(39, D), P(40, D), P(41, D), P(42, D), P(47, D), P(48, D),
};

static adc_oneshot_unit_handle_t adc;
static mt_io_t conf[MT_MAX_IO];
static uint8_t n_conf, channel[MT_MAX_IO];   // LEDC- oder ADC-Kanal
static uint16_t last[MT_MAX_IO];

static const mt_pin_t *find(uint8_t pin) {
    for (size_t i = 0; i < sizeof pins / sizeof pins[0]; i++) if (pins[i].pin == pin) return &pins[i];
    return NULL;
}

static void release(void) {
    for (uint8_t i = 0; i < n_conf; i++) {
        if (conf[i].mode == MT_IO_PWM) ledc_stop(LEDC_MODE, channel[i], 0);
        gpio_reset_pin(conf[i].pin);
        gpio_set_pull_mode(conf[i].pin, GPIO_FLOATING);
    }
    n_conf = 0;
}

static const char *setup(const mt_io_t *list, uint8_t n) {
    static const uint8_t need[] = {0, MT_CAP_DI, MT_CAP_DO, MT_CAP_AI, MT_CAP_PWM, MT_CAP_DI, MT_CAP_DI};
    uint32_t freq[LEDC_TIMER_MAX];
    uint8_t timers = 0, channels = 0;
    for (uint8_t i = 0; i < n; i++) {
        const mt_pin_t *p = find(list[i].pin);
        if (!p) return "Pin gibt es nicht";
        if (list[i].mode >= sizeof need || !(p->caps & need[list[i].mode])) return "Pin kann diese Funktion nicht";
        for (uint8_t k = 0; k < i; k++) if (list[k].pin == list[i].pin) return "Pin doppelt belegt";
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
        case MT_IO_PWM: {
            uint8_t t = 0;
            while (t < timers && freq[t] != list[i].freq_hz) t++;
            if (t == LEDC_TIMER_MAX) return "Zu viele verschiedene PWM-Frequenzen";
            if (channels == LEDC_CHANNEL_MAX) return "Zu viele PWM-Ausgänge";
            if (t == timers) {
                // alle Timer teilen sich den Takt, deshalb nicht LEDC_AUTO_CLK
                ledc_timer_config_t c = {.speed_mode = LEDC_MODE, .timer_num = t, .duty_resolution = LEDC_TIMER_12_BIT, .freq_hz = list[i].freq_hz, .clk_cfg = LEDC_USE_APB_CLK};
                if (ledc_timer_config(&c) != ESP_OK) return "PWM-Frequenz nicht möglich";
                freq[timers++] = list[i].freq_hz;
            }
            ledc_channel_config_t c = {.gpio_num = pin, .speed_mode = LEDC_MODE, .channel = channels, .timer_sel = t, .duty = 0};
            if (ledc_channel_config(&c) != ESP_OK) return "PWM-Ausgang nicht verfügbar";
            channel[i] = channels++;
            break;
        }
        default: {
            bool out = list[i].mode == MT_IO_DO;
            gpio_reset_pin(pin);
            gpio_set_pull_mode(pin, list[i].mode == MT_IO_DI_PULLUP ? GPIO_PULLUP_ONLY : list[i].mode == MT_IO_DI_PULLDOWN ? GPIO_PULLDOWN_ONLY : GPIO_FLOATING);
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
    if (conf[i].mode != MT_IO_AI) return gpio_get_level(conf[i].pin);
    int raw;
    if (adc_oneshot_read(adc, channel[i], &raw) == ESP_OK) last[i] = raw;
    return last[i];
}

static void write_pin(uint8_t i, uint16_t v) {
    if (conf[i].mode == MT_IO_DO) { gpio_set_level(conf[i].pin, v); return; }
    ledc_set_duty(LEDC_MODE, channel[i], v == 4095 ? 4096 : v);   // 4095 ist dauernd an
    ledc_update_duty(LEDC_MODE, channel[i]);
}

// ---- Aufzeichnen: ADC1 über DMA ----------------------------------------------------
#define CAP_MAX 100000   // Werte zu 2 Byte
static adc_continuous_handle_t dma;
static uint16_t *cap;
static uint32_t cap_samples, cap_count[12];   // Werte je Pin, bisher gemessen
static uint8_t cap_n, cap_index[SOC_ADC_MAX_CHANNEL_NUM];

static void dma_stop(void) {
    if (!dma) return;
    adc_continuous_stop(dma);
    adc_continuous_deinit(dma);
    dma = NULL;
}

static const char *capture(const uint8_t *list, uint8_t n, uint32_t rate, uint32_t samples) {
    dma_stop();
    free(cap);
    cap = NULL;
    if (!n) return NULL;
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
    cap_n = n; cap_samples = samples;
    adc_continuous_handle_cfg_t h = {.max_store_buf_size = 16384, .conv_frame_size = 256 * SOC_ADC_DIGI_RESULT_BYTES};
    adc_continuous_config_t c = {.pattern_num = n, .adc_pattern = pattern, .sample_freq_hz = freq, .conv_mode = ADC_CONV_SINGLE_UNIT_1};
    if (adc_continuous_new_handle(&h, &dma) == ESP_OK && adc_continuous_config(dma, &c) == ESP_OK && adc_continuous_start(dma) == ESP_OK) return NULL;
    if (dma) { adc_continuous_deinit(dma); dma = NULL; }
    free(cap);
    cap = NULL;
    return "Messung lässt sich nicht starten";
}

static const uint16_t *captured(void) {
    static uint8_t raw[256 * SOC_ADC_DIGI_RESULT_BYTES];
    uint32_t len;
    while (dma && adc_continuous_read(dma, raw, sizeof raw, &len, 0) == ESP_OK) {
        for (uint32_t i = 0; i < len; i += SOC_ADC_DIGI_RESULT_BYTES) {
            const adc_digi_output_data_t *d = (const void *)&raw[i];
            if (d->type2.channel >= SOC_ADC_MAX_CHANNEL_NUM) continue;
            uint8_t k = cap_index[d->type2.channel];
            if (k < cap_n && cap_count[k] < cap_samples) cap[cap_count[k]++ * cap_n + k] = d->type2.data;
        }
        bool full = true;
        for (uint8_t k = 0; k < cap_n; k++) full &= cap_count[k] == cap_samples;
        if (full) dma_stop();
    }
    return dma ? NULL : cap;
}

const mt_io_driver_t io_driver = {
    .pins = pins, .n_pins = sizeof pins / sizeof pins[0],
    .pwm_timers = LEDC_TIMER_MAX, .pwm_channels = LEDC_CHANNEL_MAX,
    .pwm_min_hz = 20, .pwm_max_hz = 19531,   // 80 MHz / 4096
    .configure = configure, .read = read_pin, .write = write_pin,
    .capture = capture, .captured = captured,
};
