// MatPerfekt Monitor & Tune – Binärprotokoll, Geräteseite (transportunabhängig).
// Spezifikation: docs/protocol.md
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define MT_PROTOCOL_VERSION 3
#define MT_SYNC 0xA5
// Kleine Geräte (Arduino Mega, 8 KB RAM) setzen kleinere Puffer beim Übersetzen; das Protokoll bleibt gleich
#ifndef MT_MAX_PAYLOAD
#define MT_MAX_PAYLOAD 1024
#endif
#define MT_MAX_SIGNALS 32
#ifndef MT_MAX_IO
#define MT_MAX_IO 32
#endif

enum {
    MT_HELLO = 0x01, MT_LIST = 0x02, MT_START = 0x03, MT_STOP = 0x04, MT_SET_PARAM = 0x05,
    MT_IO_LIST = 0x06, MT_IO_CONFIG = 0x07, MT_IO_WRITE = 0x08, MT_CAPTURE = 0x09,
    MT_MODEL_LOAD = 0x0A, MT_MODEL_RUN = 0x0B, MT_CAPTURE_END = 0x0C, MT_BOOTLOADER = 0x0D,
    MT_DAQ_CONFIG = 0x0E, MT_DAQ_START = 0x10, MT_DAQ_STOP = 0x11, MT_SENSOR_CONFIG = 0x12,
    MT_INFO = 0x81, MT_SIGNALS = 0x82, MT_PARAMS = 0x83, MT_DATA = 0x85, MT_PARAM_VALUE = 0x86,
    MT_IO_PINS = 0x87, MT_IO_VALUES = 0x88, MT_CAPTURE_DATA = 0x89, MT_MODEL_STATE = 0x8A, MT_DAQ_STATE = 0x8B,
    MT_SENSOR_VALUES = 0x8C,
    MT_ERROR = 0xEE,
};
enum { MT_ERR_UNKNOWN_TYPE = 1, MT_ERR_LENGTH = 2, MT_ERR_PARAM_ID = 3, MT_ERR_ARG = 4, MT_ERR_IO = 5, MT_ERR_MODEL = 6 };

typedef struct { const char *name; volatile float *value; } mt_signal_t;
typedef struct { const char *name; volatile float *value; float min, max; } mt_param_t;

// ---- Ein- und Ausgänge (Protokoll v2) ---------------------------------------------
enum { MT_CAP_DI = 1, MT_CAP_DO = 2, MT_CAP_AI = 4, MT_CAP_PWM = 8, MT_CAP_RGB = 16, MT_CAP_ENC = 32, MT_CAP_SERVO = 64, MT_CAP_CNT = 128 };
/** MT_IO_RGB_R/G/B: die drei Kanäle einer adressierbaren LED (WS2812) auf demselben Pin, je 0…255.
    Im Feld freq_hz: Bit 0…7 Farbfolge (0 GRB, 1 RGB), Bit 8…15 größte Helligkeit in Prozent. */
/** MT_IO_ENC_A/B: Spur A und B eines Inkrementalgebers (Quadratur, vierfach ausgewertet), B direkt nach A in der Liste.
    Wert von A: Zählerstand modulo 65536 (das Modell bildet daraus die Differenz), B liefert 0. */
/** MT_IO_COUNT: Pulszähler, zählt steigende Flanken (Pull-up an); gelesen wird der Zählerstand mod 65536 (Drehzahl aus der Differenz).
 *  Fähigkeit MT_CAP_CNT, Arduino Mega: die Pins mit externem Interrupt (2, 3, 18…21). */
/** MT_IO_SERVO: Modellbau-Servo, Wert = Winkel in ganzen Grad 0…180, Puls alle 20 ms (50 Hz).
    Im Feld freq_hz: Bit 0…15 Pulsbreite bei 0° in µs, Bit 16…31 bei 180° (App-Standard 544 und 2400 wie die Arduino-Servo-Bibliothek). Wert 0…180 linear dazwischen. */
enum { MT_IO_DI = 1, MT_IO_DO = 2, MT_IO_AI = 3, MT_IO_PWM = 4, MT_IO_DI_PULLUP = 5, MT_IO_DI_PULLDOWN = 6,
       MT_IO_RGB_R = 7, MT_IO_RGB_G = 8, MT_IO_RGB_B = 9, MT_IO_ENC_A = 10, MT_IO_ENC_B = 11, MT_IO_SERVO = 12, MT_IO_COUNT = 13 };
static inline bool mt_io_rgb(uint8_t mode) { return mode >= MT_IO_RGB_R && mode <= MT_IO_RGB_B; }
static inline bool mt_io_output(uint8_t mode) { return mode == MT_IO_DO || mode == MT_IO_PWM || mode == MT_IO_SERVO || mt_io_rgb(mode); }
/** Größter Wert eines Ausgangs: digital 1, PWM 4095, RGB-Kanal 255, Servo 180 (Grad) */
static inline uint16_t mt_io_max(uint8_t mode) { return mode == MT_IO_DO ? 1 : mt_io_rgb(mode) ? 255 : mode == MT_IO_SERVO ? 180 : 4095; }
/** Pulsbreite des Servos in µs für den Winkel deg (0…180), lo/hi: Pulsbreite bei 0° und 180° (hi < lo dreht die Richtung um) */
static inline uint16_t mt_servo_us(uint32_t conf, uint16_t deg) {
    int32_t lo = conf & 0xFFFF, hi = conf >> 16;
    if (deg > 180) deg = 180;
    return (uint16_t)(lo + ((hi - lo) * (int32_t)deg + (hi >= lo ? 90 : -90)) / 180);
}
/** Wert für write() im sicheren Zustand (Zeitüberschreitung): Servo ohne Pulse, statt auf 0° zu fahren */
#define MT_SERVO_OFF 0xFFFF
#define MT_PWM_FREE 255   // Pin ist an keinen PWM-Timer gebunden

/** pwm_group: Pins derselben Gruppe haben immer dieselbe Frequenz. MT_PWM_FREE: das Gerät teilt selbst einen Timer zu. */
typedef struct { uint8_t pin, caps, pwm_group; } mt_pin_t;
typedef struct { uint8_t pin, mode; uint32_t freq_hz; } mt_io_t;
typedef struct {
    const mt_pin_t *pins; uint8_t n_pins;
    /** So viele Frequenzen gleichzeitig, so viele PWM-Ausgänge, kleinste und größte Frequenz bei 12 Bit */
    uint8_t pwm_timers, pwm_channels; uint32_t pwm_min_hz, pwm_max_hz;
    /** Richtet genau diese Pins ein und gibt alle anderen frei (n = 0: alle). Ausgänge stehen danach auf 0.
        Ergebnis: NULL oder Fehlermeldung, dann ist kein Pin eingerichtet. */
    const char *(*configure)(const mt_io_t *list, uint8_t n);
    /** i: Stelle in der Liste. Digital 0/1, analog 0…4095, RGB-Kanal 0…255 */
    uint16_t (*read)(uint8_t i);
    void (*write)(uint8_t i, uint16_t value);
    /** Analoge Pins schnell in den Speicher messen: samples Werte je Pin mit rate Hz. n = 0: abbrechen, Speicher freigeben.
        ring: immer weiter messen, die ältesten Werte überschreiben, bis captured(true, …). Ergebnis wie configure. */
    const char *(*capture)(const uint8_t *pins, uint8_t n, uint32_t rate, uint32_t samples, bool ring);
    /** Jeden Takt aufgerufen. end: jetzt aufhören. Wenn fertig: die Werte, reihum je Pin, die ältesten zuerst,
        und in *samples, wie viele je Pin. Sonst NULL. */
    const uint16_t *(*captured)(bool end, uint32_t *samples);
    /** 0: Servos teilen sich einen eigenen Timer (zählt wie eine PWM-Frequenz, ESP32-S3).
        Sonst die PWM-Gruppe, deren Timer die Servos belegen (Arduino Mega: Timer 5, Pins 44…46) */
    uint8_t servo_group;
} mt_io_driver_t;

// ---- Messkarte (docs/protocol.md, „Messkarte“) --------------------------------------
/** Art der Messung: Strom über den Strom-Endpunkt, Block in den RAM, Testmuster statt ADC (Durchsatz messen) */
enum { MT_DAQ_STREAM = 0, MT_DAQ_BLOCK = 1, MT_DAQ_TEST = 2 };
enum { MT_DAQ_OFF = 0, MT_DAQ_READY = 1, MT_DAQ_RUNNING = 2, MT_DAQ_OVERFLOW = 3 };
typedef struct {
    uint32_t rate_hz;          // 0 beim Testmuster: so schnell wie möglich
    uint8_t inputs, outputs;   // Bitmasken der Ein- und Ausgänge der Messkarte
    uint8_t mode;              // MT_DAQ_…
    uint32_t pairs;            // Wertepaare insgesamt, 0: bis DAQ_STOP
    uint8_t oversampling;      // Zweierpotenz 0…8
    uint8_t sample_time;       // Stufe der Abtastzeit des ADC
} mt_daq_config_t;
typedef struct {
    uint8_t state;             // MT_DAQ_OFF…
    float rate_hz;             // tatsächliche Rate
    int32_t clock_ppm;         // gemessene Abweichung des eigenen Takts gegen den Rechner
    uint32_t pairs;            // gesendete Wertepaare
    uint16_t fill_permille;    // höchster Füllstand des Sendepuffers seit der letzten Meldung
} mt_daq_state_t;
typedef struct {
    /** Richtet die Messung ein (Pins, Speicher), startet sie noch nicht. Ergebnis: NULL oder Fehlermeldung */
    const char *(*configure)(const mt_daq_config_t *c);
    /** Startet Ein- und Ausgabe; flags Bit 0: Ausgabe aus der Kurventabelle */
    const char *(*start)(uint8_t flags);
    /** Hält an, Ausgänge auf 0, Pins frei */
    void (*stop)(void);
    void (*state)(mt_daq_state_t *s);
} mt_daq_driver_t;

// ---- Sensoren an I2C und 1-Wire (docs/protocol.md, „Sensoren“) ---------------------------
#ifndef MT_MAX_SENSORS
#define MT_MAX_SENSORS 6
#endif
/** So viele Werte liefert ein Sensor höchstens (MPU6050: 3 Beschleunigungen, 3 Drehraten, Temperatur) */
#define MT_SENSOR_MAX_VALUES 7
/** Chips; die Nummern sind Teil des Protokolls (web/src/engine/sensors.ts): nur hinten anfügen */
enum {
    MT_CHIP_AHT10 = 1, MT_CHIP_AHT20 = 2, MT_CHIP_BH1750 = 3, MT_CHIP_BME280 = 4, MT_CHIP_BME680 = 5, MT_CHIP_CCS811 = 6,
    MT_CHIP_HDC1080 = 7, MT_CHIP_LSM6DS3 = 8, MT_CHIP_MPU6050 = 9, MT_CHIP_MS4525DO = 10, MT_CHIP_VL53L0X = 11,
    MT_CHIP_ADS1115 = 12, MT_CHIP_TCS34725 = 13, MT_CHIP_DS18B20 = 14, MT_CHIP_DS2482 = 15, MT_CHIP_COUNT = 16,
};
/** Zustand eines Sensors in SENSOR_VALUES */
enum { MT_SENSOR_OK = 0, MT_SENSOR_WAIT = 1, MT_SENSOR_ABSENT = 2, MT_SENSOR_WRONG = 3, MT_SENSOR_BUS = 4, MT_SENSOR_CRC = 5 };
/** chip: MT_CHIP_…; bus: I2C 1 oder 2, beim DS18B20 der Pin (Port · 16 + Nummer); addr: 7 Bit, 0 = Standard des Chips;
 *  index: DS18B20 und DS2482 die Nummer des Fühlers am 1-Wire-Bus (0 = erster), MS4525DO der Messbereich in psi */
typedef struct { uint8_t chip, bus, addr, index; } mt_sensor_cfg_t;
typedef struct {
    /** Richtet die Sensoren ein (n = 0: alle aus, Pins frei); die Abfrage läuft danach im Hintergrund.
        Ergebnis: NULL oder Fehlermeldung, dann ist keiner eingerichtet. */
    const char *(*configure)(const mt_sensor_cfg_t *list, uint8_t n);
    /** Neueste Werte des Sensors i (Stelle in der Liste) nach v, ihre Zahl nach *k; Ergebnis MT_SENSOR_… */
    uint8_t (*read)(uint8_t i, float *v, uint8_t *k);
    /** Zählt jede neue Messung (für SENSOR_VALUES: nur senden, wenn sich etwas getan hat) */
    uint32_t (*fresh)(void);
} mt_sensor_driver_t;

typedef struct {
    const char *device_name;
    uint32_t base_rate_hz;
    const mt_signal_t *signals; uint8_t n_signals;
    const mt_param_t *params; uint8_t n_params;
    /** Schreibt einen kompletten Rahmen. Muss alles oder nichts übernehmen; false = verworfen. */
    bool (*write)(const uint8_t *frame, size_t len, void *ctx);
    void *ctx;
    const mt_io_driver_t *io;   // NULL: keine Ein- und Ausgänge
    uint32_t (*micros)(void);   // Uhr für die Rechenzeit geladener Modelle, NULL: keine Messung
    const char *firmware;       // Fassung der Firmware für INFO (z. B. "2026.12.6 1a2b3c4d"), NULL: leer
    void (*bootloader)(void);   // Neustart in den Bootloader zum Flashen (kehrt nicht zurück), NULL: geht nicht
    const char *board;          // Kennung des Boards für INFO ("esp32s3", "mega2560"), NULL: leer (gilt als ESP32-S3)
    const mt_daq_driver_t *daq; // Messkarte, NULL: keine
    const mt_sensor_driver_t *sensors; // Sensoren an I2C und 1-Wire, NULL: keine
} mt_config_t;

void mt_init(const mt_config_t *cfg);
/** Empfangene Bytes (beliebig zerstückelt) einspeisen. */
void mt_rx(const uint8_t *data, size_t len);
/** Seit einer Weile nichts empfangen: angefangenen Rahmen verwerfen (serielle Leitung, verstümmelte Länge) */
void mt_rx_idle(void);
/** Meldet sich ungefragt mit INFO (wie die Antwort auf HELLO): Der Arduino Mega ruft das nach dem Start auf, damit der
 *  Browser nach dem Öffnen (Reset über DTR) nichts senden muss, solange der Bootloader läuft */
void mt_announce(void);
/** CRC-16/CCITT-FALSE (Polynom 0x1021, Start 0xFFFF): mit MT_CRC hinter jedem Rahmen, little endian */
uint16_t mt_crc16(const uint8_t *p, size_t n);
/** Einmal pro Basistakt aus der Regelschleife aufrufen. */
void mt_sample(uint32_t tick);
/** Jede Millisekunde aufrufen: rechnet das geladene Modell (mp_model.h). false: keines geladen, dann läuft das eigene. */
bool mt_model_tick(void);
bool mt_streaming(void);
/** Anzahl wegen vollem Sendepuffer verworfener DATA-Rahmen. */
uint32_t mt_dropped_frames(void);

#ifdef __cplusplus
}
#endif
