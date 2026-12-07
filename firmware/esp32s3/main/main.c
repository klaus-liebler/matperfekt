// MatPerfekt – Firmware für ESP32-S3 (z. B. ESP32-S3 DevKit).
// Rechnet Modelle, die der Browser schickt (common/mp_model.c). Signale und Parameter sind über WebUSB
// sichtbar bzw. live einstellbar (Protokoll: docs/protocol.md). Ohne Modell rechnet das Gerät nichts.
// Daneben stehen die Pins als Ein- und Ausgänge für Modelle bereit, die im Browser laufen (io.c).
#include <stdio.h>
#include "esp_system.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_log.h"
#include "esp_mac.h"
#include "esp_timer.h"
#include "esp_app_desc.h"
#include "soc/rtc_cntl_reg.h"
#include "tinyusb.h"
#include "tinyusb_default_config.h"
#include "tusb.h"
#include "usb_descriptors.h"
#include "mt_protocol.h"

extern const mt_io_driver_t io_driver;   // io.c
void io_selftest(void);                    // io.c: LED-Blitz rot = GPIO48, grün = GPIO38

static const char *TAG = "matperfekt";
#define BASE_RATE_HZ 1000

// ---- USB-Transport ---------------------------------------------------------------
static bool usb_write(const uint8_t *frame, size_t len, void *ctx) {
    if (!tud_mounted() || tud_vendor_write_available() < len) return false;   // alles oder nichts
    tud_vendor_write(frame, len);
    tud_vendor_write_flush();
    return true;
}

static uint32_t micros(void) { return (uint32_t)esp_timer_get_time(); }

/** Fassung und die ersten 4 Byte des SHA-256 des App-Bilds: Daran erkennt der Browser, ob ein Update da ist */
static char firmware[48];

/** Neustart in den ROM-Bootloader (Flashen aus dem Browser über Web Serial, ohne BOOT-Taste). Die USB-Leitungen gehen
 *  dabei wieder an USB-Serial/JTAG (wie ab Werk), dort meldet sich der Bootloader als serielle Schnittstelle. */
static void reboot_bootloader(void) {
    vTaskDelay(pdMS_TO_TICKS(20));                       // Rahmen davor noch rausschicken
    // Erst sauber vom Bus gehen: Sonst bleibt D+ beim Umschalten des PHY hochgezogen, der Rechner sieht keine
    // Trennung und hält das Gerät weiter für das alte (es antwortet dann nicht mehr)
    tud_disconnect();
    vTaskDelay(pdMS_TO_TICKS(300));
    REG_WRITE(RTC_CNTL_USB_CONF_REG, 0);                 // PHY-Auswahl auf Werkseinstellung (USB-Serial/JTAG)
    REG_WRITE(RTC_CNTL_OPTION1_REG, RTC_CNTL_FORCE_DOWNLOAD_BOOT);
    esp_restart();
}

static const mt_config_t mt_cfg = {
    .device_name = "ESP32-S3 MatPerfekt",
    .base_rate_hz = BASE_RATE_HZ,
    .write = usb_write,
    .io = &io_driver,
    .micros = micros,
    .firmware = firmware,
    .bootloader = reboot_bootloader,
    .board = "esp32s3",
};

static void control_task(void *arg) {
    TickType_t last = xTaskGetTickCount();
    uint32_t tick = 0;
    bool was_mounted = false;
    uint8_t buf[64];
    mt_init(&mt_cfg);                             // vor dem ersten mt_sample: sonst fehlt die Konfiguration (Absturz, Neustart)
    for (;;) {
        bool mounted = tud_mounted();
        if (mounted != was_mounted) { mt_init(&mt_cfg); was_mounted = mounted; ESP_LOGI(TAG, "%s", mounted ? "USB verbunden" : "USB getrennt"); }
        while (tud_vendor_available()) {
            uint32_t n = tud_vendor_read(buf, sizeof buf);
            mt_rx(buf, n);
        }
        if (!mt_model_tick()) {                    // kein Modell geladen: nur die Pins für Modelle im Browser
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
    const esp_app_desc_t *app = esp_app_get_description();
    snprintf(firmware, sizeof firmware, "%s %02x%02x%02x%02x", app->version, app->app_elf_sha256[0], app->app_elf_sha256[1], app->app_elf_sha256[2], app->app_elf_sha256[3]);
    esp_reset_reason_t why = esp_reset_reason();
    ESP_LOGI(TAG, "Start (Grund %d)", why);
    if (why == ESP_RST_POWERON || why == ESP_RST_EXT || why == ESP_RST_UNKNOWN) io_selftest();   // nicht nach Absturz oder Watchdog

    tinyusb_config_t cfg = TINYUSB_DEFAULT_CONFIG();
    cfg.descriptor.device = &mp_device_descriptor;
    cfg.descriptor.full_speed_config = mp_config_descriptor;
    cfg.descriptor.string = mp_string_descriptors;
    cfg.descriptor.string_count = MP_STRING_COUNT;
    ESP_ERROR_CHECK(tinyusb_driver_install(&cfg));
    ESP_LOGI(TAG, "WebUSB bereit (VID %04X, PID %04X)", MP_USB_VID, MP_USB_PID);

    xTaskCreatePinnedToCore(control_task, "control", 8192, NULL, configMAX_PRIORITIES - 2, NULL, 1);
}
