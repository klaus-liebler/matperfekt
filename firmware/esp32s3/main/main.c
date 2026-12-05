// MatPerfekt – Firmware für ESP32-S3 (z. B. ESP32-S3 SuperMini).
// Rechnet Modelle, die der Browser schickt (common/mp_model.c). Signale und Parameter sind über WebUSB
// sichtbar bzw. live einstellbar (Protokoll: docs/protocol.md). Solange keines geladen ist, regelt zur
// Demonstration ein PI-Regler eine simulierte PT1-Strecke mit 1 kHz.
// Daneben stehen die Pins als Ein- und Ausgänge für Modelle bereit, die im Browser laufen (io.c).
#include <stdio.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_log.h"
#include "esp_mac.h"
#include "esp_timer.h"
#include "tinyusb.h"
#include "tinyusb_default_config.h"
#include "tusb.h"
#include "usb_descriptors.h"
#include "mt_protocol.h"

extern const mt_io_driver_t io_driver;   // io.c

static const char *TAG = "matperfekt";
#define BASE_RATE_HZ 1000

// ---- Demo-Modell ---------------------------------------------------------------
static volatile float w, y, u, e;                                    // Signale
static volatile float amp = 1.0f, period = 4.0f, kp = 2.0f, ki = 1.0f, t_plant = 0.5f;  // Parameter
static float integ;

static const mt_signal_t signals[] = {
    {"Sollwert", &w}, {"Istwert", &y}, {"Stellgroesse", &u}, {"Regelabweichung", &e},
};
static const mt_param_t params[] = {
    {"Amplitude", &amp, 0.0f, 10.0f},
    {"Periode_s", &period, 0.2f, 60.0f},
    {"Kp", &kp, 0.0f, 50.0f},
    {"Ki", &ki, 0.0f, 50.0f},
    {"T_Strecke", &t_plant, 0.01f, 10.0f},
};

static void model_step(uint32_t tick) {
    const float h = 1.0f / BASE_RATE_HZ;
    float t = tick * h;
    float phase = t - period * (int)(t / period);
    w = phase < period / 2 ? amp : 0.0f;          // Rechteck-Sollwert
    e = w - y;
    integ += e * h;
    u = kp * e + ki * integ;
    y += h * (u - y) / t_plant;                   // PT1-Strecke, explizites Euler
}

// ---- USB-Transport ---------------------------------------------------------------
static bool usb_write(const uint8_t *frame, size_t len, void *ctx) {
    if (!tud_mounted() || tud_vendor_write_available() < len) return false;   // alles oder nichts
    tud_vendor_write(frame, len);
    tud_vendor_write_flush();
    return true;
}

static uint32_t micros(void) { return (uint32_t)esp_timer_get_time(); }

static const mt_config_t mt_cfg = {
    .device_name = "ESP32-S3 PI-Regelkreis (Demo)",
    .base_rate_hz = BASE_RATE_HZ,
    .signals = signals, .n_signals = sizeof signals / sizeof signals[0],
    .params = params, .n_params = sizeof params / sizeof params[0],
    .write = usb_write,
    .io = &io_driver,
    .micros = micros,
};

static void control_task(void *arg) {
    TickType_t last = xTaskGetTickCount();
    uint32_t tick = 0;
    bool was_mounted = false;
    uint8_t buf[64];
    for (;;) {
        bool mounted = tud_mounted();
        if (mounted != was_mounted) { mt_init(&mt_cfg); was_mounted = mounted; ESP_LOGI(TAG, "%s", mounted ? "USB verbunden" : "USB getrennt"); }
        while (tud_vendor_available()) {
            uint32_t n = tud_vendor_read(buf, sizeof buf);
            mt_rx(buf, n);
        }
        if (!mt_model_tick()) {
            model_step(tick);
            mt_sample(tick);
            tick++;
        }
        vTaskDelayUntil(&last, 1);                // 1 Tick = 1 ms (CONFIG_FREERTOS_HZ=1000)
    }
}

void app_main(void) {
    static char serial[13];
    uint8_t mac[6];
    esp_read_mac(mac, ESP_MAC_WIFI_STA);
    snprintf(serial, sizeof serial, "%02X%02X%02X%02X%02X%02X", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
    mp_string_descriptors[3] = serial;

    tinyusb_config_t cfg = TINYUSB_DEFAULT_CONFIG();
    cfg.descriptor.device = &mp_device_descriptor;
    cfg.descriptor.full_speed_config = mp_config_descriptor;
    cfg.descriptor.string = mp_string_descriptors;
    cfg.descriptor.string_count = MP_STRING_COUNT;
    ESP_ERROR_CHECK(tinyusb_driver_install(&cfg));
    ESP_LOGI(TAG, "WebUSB bereit (VID %04X, PID %04X)", MP_USB_VID, MP_USB_PID);

    xTaskCreatePinnedToCore(control_task, "control", 8192, NULL, configMAX_PRIORITIES - 2, NULL, 1);
}
