// MatPerfekt – Sensoren an I2C und 1-Wire (mt_sensor.h). Jeder Sensor ist ein kleiner Zustandsautomat: Ein Schritt
// macht ein paar Übertragungen und sagt, wann der nächste fällig ist (Wartezeit der Wandlung, eigener Takt). Ein Fehler
// fängt beim Sensor von vorn an (Kennung prüfen, einrichten), die letzten Werte bleiben stehen.
//
// Treiber nach den Datenblättern der Hersteller, eigener Code (EUPL-1.2 wie MatPerfekt). Ausnahme VL53L0X: ST
// veröffentlicht die Register nicht; Einschalt- und Abgleichfolge stammen aus ST's VL53L0X API (BSD-3-Clause) in der
// Fassung der Bibliothek vl53l0x-arduino von Pololu (MIT), siehe THIRD-PARTY.md.
#include "mt_sensor.h"
#include <math.h>
#include <string.h>

typedef struct {
    mt_sensor_cfg_t c;
    uint8_t status, phase, ch, kind;   // kind: Variante des Chips (aus seiner Kennung)
    uint8_t err;                       // 1-Wire über den DS2482: Fehler auf dem I2C-Bus
    uint32_t due;
    float v[MT_SENSOR_MAX_VALUES];
    union { uint8_t cal[44]; uint8_t rom[8]; } d;
} slot_t;

static const mt_sensor_bus_t *bus;
static slot_t slots[MT_MAX_SENSORS];
static uint8_t n_slots;
static volatile uint32_t fresh;

// ---- Chips ------------------------------------------------------------------------------------------------------
static const uint8_t n_values[MT_CHIP_COUNT] = {
    [MT_CHIP_AHT10] = 2, [MT_CHIP_AHT20] = 2, [MT_CHIP_BH1750] = 1, [MT_CHIP_BME280] = 3, [MT_CHIP_BME680] = 4,
    [MT_CHIP_CCS811] = 2, [MT_CHIP_HDC1080] = 2, [MT_CHIP_LSM6DS3] = 7, [MT_CHIP_MPU6050] = 7, [MT_CHIP_MS4525DO] = 2,
    [MT_CHIP_VL53L0X] = 1, [MT_CHIP_ADS1115] = 4, [MT_CHIP_TCS34725] = 4, [MT_CHIP_DS18B20] = 1, [MT_CHIP_DS2482] = 1,
};
static const uint8_t address[MT_CHIP_COUNT] = {
    [MT_CHIP_AHT10] = 0x38, [MT_CHIP_AHT20] = 0x38, [MT_CHIP_BH1750] = 0x23, [MT_CHIP_BME280] = 0x76, [MT_CHIP_BME680] = 0x77,
    [MT_CHIP_CCS811] = 0x5A, [MT_CHIP_HDC1080] = 0x40, [MT_CHIP_LSM6DS3] = 0x6A, [MT_CHIP_MPU6050] = 0x68, [MT_CHIP_MS4525DO] = 0x28,
    [MT_CHIP_VL53L0X] = 0x29, [MT_CHIP_ADS1115] = 0x48, [MT_CHIP_TCS34725] = 0x29, [MT_CHIP_DS18B20] = 0, [MT_CHIP_DS2482] = 0x18,
};
uint8_t mt_sensor_values(uint8_t chip) { return chip < MT_CHIP_COUNT ? n_values[chip] : 0; }
uint8_t mt_sensor_address(uint8_t chip) { return chip < MT_CHIP_COUNT ? address[chip] : 0; }

// ---- Hilfen -------------------------------------------------------------------------------------------------------
#define G 9.80665f
static uint32_t now(void) { return bus->millis(); }
static int xfer(slot_t *s, const uint8_t *tx, uint8_t ntx, uint8_t *rx, uint8_t nrx) { return bus->i2c(s->c.bus, s->c.addr, tx, ntx, rx, nrx); }
static int rd(slot_t *s, uint8_t reg, uint8_t *rx, uint8_t n) { return xfer(s, &reg, 1, rx, n); }
static int w8(slot_t *s, uint8_t reg, uint8_t v) { const uint8_t t[2] = {reg, v}; return xfer(s, t, 2, NULL, 0); }
static int cmd(slot_t *s, uint8_t c) { return xfer(s, &c, 1, NULL, 0); }
static int16_t be16(const uint8_t *p) { return (int16_t)(uint16_t)(p[0] << 8 | p[1]); }
static int16_t le16(const uint8_t *p) { return (int16_t)(uint16_t)(p[1] << 8 | p[0]); }
static uint16_t ule16(const uint8_t *p) { return (uint16_t)(p[1] << 8 | p[0]); }

/** Fehler: in 0,5 s von vorn (Kennung, Einrichtung) */
static uint32_t fail(slot_t *s, uint8_t status) { s->status = status; s->phase = 0; return 500; }
#define TRY(x) do { int e_ = (x); if (e_) return fail(s, e_ == 1 ? MT_SENSOR_ABSENT : MT_SENSOR_BUS); } while (0)
static void publish(slot_t *s) { s->status = MT_SENSOR_OK; fresh++; }

uint8_t mt_crc8(const uint8_t *p, uint8_t n) {
    uint8_t c = 0;
    while (n--) {
        c ^= *p++;
        for (uint8_t k = 0; k < 8; k++) c = c & 1 ? (uint8_t)((c >> 1) ^ 0x8C) : (uint8_t)(c >> 1);
    }
    return c;
}

// ---- AHT10, AHT20 (Aosong, Datenblatt AHT20 V1.1): Temperatur, Feuchte --------------------------------------------
static uint32_t aht(slot_t *s) {
    uint8_t r[6];
    switch (s->phase) {
    case 0: {   // kalibriert? sonst einrichten
        TRY(xfer(s, NULL, 0, r, 1));
        if (!(r[0] & 0x08)) {
            const uint8_t init[3] = {s->c.chip == MT_CHIP_AHT20 ? 0xBE : 0xE1, 0x08, 0x00};
            TRY(xfer(s, init, 3, NULL, 0));
        }
        s->phase = 1;
        return 20;
    }
    case 1: {
        static const uint8_t trigger[3] = {0xAC, 0x33, 0x00};
        TRY(xfer(s, trigger, 3, NULL, 0));
        s->phase = 2;
        return 80;
    }
    default:
        TRY(xfer(s, NULL, 0, r, 6));
        if (r[0] & 0x80) return 10;   // misst noch
        uint32_t h = (uint32_t)r[1] << 12 | (uint32_t)r[2] << 4 | r[3] >> 4, t = (uint32_t)(r[3] & 0x0F) << 16 | (uint32_t)r[4] << 8 | r[5];
        s->v[0] = (float)t * (200.0f / 1048576.0f) - 50.0f;
        s->v[1] = (float)h * (100.0f / 1048576.0f);
        publish(s);
        s->phase = 1;
        return 420;   // alle 0,5 s (Eigenerwärmung)
    }
}

// ---- BH1750 (ROHM): Beleuchtungsstärke in lx, Dauermessung mit 1 lx Auflösung ---------------------------------------
static uint32_t bh1750(slot_t *s) {
    uint8_t r[2];
    if (s->phase == 0) {
        TRY(cmd(s, 0x01));   // Power On
        TRY(cmd(s, 0x10));   // Continuously H-Resolution Mode, 120 ms
        s->phase = 1;
        return 180;
    }
    TRY(xfer(s, NULL, 0, r, 2));
    s->v[0] = (float)(uint16_t)be16(r) / 1.2f;
    publish(s);
    return 150;
}

// ---- BME280, BMP280 (Bosch, Datenblatt BST-BME280-DS002, Formeln Abschnitt 8.1): °C, hPa, % -------------------------
// cal: 0x88…0xA1 (26 Byte) und 0xE1…0xE7 (7 Byte) ab cal[26]
static void bme280_values(slot_t *s, const uint8_t *r) {
    const uint8_t *c = s->d.cal;
    int32_t adc_p = (int32_t)r[0] << 12 | (int32_t)r[1] << 4 | r[2] >> 4, adc_t = (int32_t)r[3] << 12 | (int32_t)r[4] << 4 | r[5] >> 4;
    double t1 = ule16(c), t2 = le16(c + 2), t3 = le16(c + 4);
    double v1 = (adc_t / 16384.0 - t1 / 1024.0) * t2, d = adc_t / 131072.0 - t1 / 8192.0, v2 = d * d * t3, tf = v1 + v2;
    s->v[0] = (float)(tf / 5120.0);
    double p1 = ule16(c + 6), p2 = le16(c + 8), p3 = le16(c + 10), p4 = le16(c + 12), p5 = le16(c + 14), p6 = le16(c + 16),
           p7 = le16(c + 18), p8 = le16(c + 20), p9 = le16(c + 22);
    v1 = tf / 2.0 - 64000.0;
    v2 = v1 * v1 * p6 / 32768.0;
    v2 = v2 + v1 * p5 * 2.0;
    v2 = v2 / 4.0 + p4 * 65536.0;
    v1 = (p3 * v1 * v1 / 524288.0 + p2 * v1) / 524288.0;
    v1 = (1.0 + v1 / 32768.0) * p1;
    double p = 0;
    if (v1 != 0) {
        p = 1048576.0 - adc_p;
        p = (p - v2 / 4096.0) * 6250.0 / v1;
        v1 = p9 * p * p / 2147483648.0;
        v2 = p * p8 / 32768.0;
        p = p + (v1 + v2 + p7) / 16.0;
    }
    s->v[1] = (float)(p / 100.0);
    if (s->kind != 0x60) { s->v[2] = 0; return; }   // BMP280: keine Feuchte
    const uint8_t *e = c + 26;
    int32_t adc_h = (int32_t)r[6] << 8 | r[7];
    double h1 = c[25], h2 = le16(e), h3 = e[2], h4 = (int16_t)((int8_t)e[3] * 16 | (e[4] & 0x0F)),
           h5 = (int16_t)((int8_t)e[5] * 16 | e[4] >> 4), h6 = (int8_t)e[6];
    double h = tf - 76800.0;
    h = (adc_h - (h4 * 64.0 + h5 / 16384.0 * h)) * (h2 / 65536.0 * (1.0 + h6 / 67108864.0 * h * (1.0 + h3 / 67108864.0 * h)));
    h = h * (1.0 - h1 * h / 524288.0);
    s->v[2] = (float)(h > 100 ? 100 : h < 0 ? 0 : h);
}
static uint32_t bme280(slot_t *s) {
    uint8_t r[8];
    if (s->phase == 0) {
        TRY(rd(s, 0xD0, r, 1));
        if (r[0] != 0x60 && r[0] != 0x58) return fail(s, MT_SENSOR_WRONG);
        s->kind = r[0];
        TRY(rd(s, 0x88, s->d.cal, 26));
        if (s->kind == 0x60) TRY(rd(s, 0xE1, s->d.cal + 26, 7));
        TRY(w8(s, 0xF2, 0x01));   // Feuchte ×1 (wirkt erst mit ctrl_meas)
        TRY(w8(s, 0xF5, 0x28));   // Pause 62,5 ms, IIR-Filter 4
        TRY(w8(s, 0xF4, 0x27));   // Temperatur ×1, Druck ×1, Normal Mode
        s->phase = 1;
        return 100;
    }
    TRY(rd(s, 0xF7, r, 8));
    bme280_values(s, r);
    publish(s);
    return 100;
}

// ---- BME680 (Bosch, Datenblatt BST-BME680-DS001, Gleitkomma-Formeln): °C, hPa, %, Gaswiderstand in kΩ -------------------
// cal: 0x89…0xA1 (25 Byte), 0xE1…0xF0 (16 Byte), dann res_heat_range, res_heat_val, range_sw_err
static double bme680_t(const uint8_t *c, int32_t adc, double *tf) {
    double t1 = ule16(c + 33), t2 = le16(c + 1), t3 = (int8_t)c[3];
    double v1 = (adc / 16384.0 - t1 / 1024.0) * t2, d = adc / 131072.0 - t1 / 8192.0;
    *tf = v1 + d * d * (t3 * 16.0);
    return *tf / 5120.0;
}
static void bme680_values(slot_t *s, const uint8_t *r) {
    const uint8_t *c = s->d.cal;
    double tf, t = bme680_t(c, (int32_t)r[5] << 12 | (int32_t)r[6] << 4 | r[7] >> 4, &tf);
    s->v[0] = (float)t;
    double p1 = ule16(c + 5), p2 = le16(c + 7), p3 = (int8_t)c[9], p4 = le16(c + 11), p5 = le16(c + 13), p6 = (int8_t)c[16],
           p7 = (int8_t)c[15], p8 = le16(c + 19), p9 = le16(c + 21), p10 = c[23];
    double v1 = tf / 2.0 - 64000.0, v2 = v1 * v1 * (p6 / 131072.0);
    v2 = v2 + v1 * p5 * 2.0;
    v2 = v2 / 4.0 + p4 * 65536.0;
    v1 = (p3 * v1 * v1 / 16384.0 + p2 * v1) / 524288.0;
    v1 = (1.0 + v1 / 32768.0) * p1;
    double p = 1048576.0 - ((int32_t)r[2] << 12 | (int32_t)r[3] << 4 | r[4] >> 4);
    if (v1 != 0) {
        p = (p - v2 / 4096.0) * 6250.0 / v1;
        v1 = p9 * p * p / 2147483648.0;
        v2 = p * (p8 / 32768.0);
        double v3 = (p / 256.0) * (p / 256.0) * (p / 256.0) * (p10 / 131072.0);
        p = p + (v1 + v2 + v3 + p7 * 128.0) / 16.0;
    } else p = 0;
    s->v[1] = (float)(p / 100.0);
    double h1 = (uint16_t)(c[27] << 4 | (c[26] & 0x0F)), h2 = (uint16_t)(c[25] << 4 | c[26] >> 4), h3 = (int8_t)c[28], h4 = (int8_t)c[29],
           h5 = (int8_t)c[30], h6 = c[31], h7 = (int8_t)c[32];
    double a = ((int32_t)r[8] << 8 | r[9]) - (h1 * 16.0 + h3 / 2.0 * t);
    double b = a * (h2 / 262144.0 * (1.0 + h4 / 16384.0 * t + h5 / 1048576.0 * t * t));
    double h = b + (h6 / 16384.0 + h7 / 2097152.0 * t) * b * b;
    s->v[2] = (float)(h > 100 ? 100 : h < 0 ? 0 : h);
    // Gas: nur gültig mit Heizung stabil (Bit 5 gas_valid, Bit 4 heat_stab)
    if ((r[14] & 0x30) == 0x30) {
        static const double k1[16] = {0, 0, 0, 0, 0, -1, 0, -0.8f, 0, 0, -0.2f, -0.5f, 0, -1, 0, 0};
        static const double k2[16] = {0, 0, 0, 0, 0.1f, 0.7f, 0, -0.8f, -0.1f, 0, 0, 0, 0, 0, 0, 0};
        uint8_t range = r[14] & 0x0F;
        double adc = (uint16_t)(r[13] << 2 | r[14] >> 6), w1 = 1340.0 + 5.0 * (int8_t)c[43], w2 = w1 * (1.0 + k1[range] / 100.0),
               w3 = 1.0 + k2[range] / 100.0;
        s->v[3] = (float)(1.0 / (w3 * 0.000000125 * (double)(1u << range) * ((adc - 512.0) / w2 + 1.0)) / 1000.0);
    }
}
/** Heizwiderstand für 320 °C bei Umgebungstemperatur amb (Register res_heat_0) */
static uint8_t bme680_heat(const uint8_t *c, double amb) {
    double gh1 = (int8_t)c[37], gh2 = le16(c + 35), gh3 = (int8_t)c[38];
    double v1 = gh1 / 16.0 + 49.0, v2 = gh2 / 32768.0 * 0.0005 + 0.00235, v3 = gh3 / 1024.0;
    double v4 = v1 * (1.0 + v2 * 320.0), v5 = v4 + v3 * amb;
    double r = 3.4 * (v5 * (4.0 / (4.0 + c[41])) * (1.0 / (1.0 + (int8_t)c[42] * 0.002)) - 25);
    return (uint8_t)(r < 0 ? 0 : r > 255 ? 255 : r);
}
static uint32_t bme680(slot_t *s) {
    uint8_t r[15];
    switch (s->phase) {
    case 0:
        TRY(rd(s, 0xD0, r, 1));
        if (r[0] != 0x61) return fail(s, MT_SENSOR_WRONG);
        TRY(w8(s, 0xE0, 0xB6));   // Soft-Reset
        s->phase = 1;
        return 10;
    case 1: {
        uint8_t *c = s->d.cal;
        TRY(rd(s, 0x89, c, 25));
        TRY(rd(s, 0xE1, c + 25, 16));
        TRY(rd(s, 0x02, r, 1)); c[41] = (r[0] & 0x30) >> 4;
        TRY(rd(s, 0x00, r, 1)); c[42] = r[0];
        TRY(rd(s, 0x04, r, 1)); c[43] = (uint8_t)((int8_t)(r[0] & 0xF0) / 16);
        TRY(w8(s, 0x72, 0x01));   // Feuchte ×1
        TRY(w8(s, 0x75, 0x00));   // kein Filter
        TRY(w8(s, 0x64, 0x59));   // Heizdauer 25 · 4 = 100 ms
        TRY(w8(s, 0x71, 0x10));   // Gasmessung an, Heizprofil 0
        s->v[0] = 25;
        s->phase = 2;
        return 0;
    }
    case 2:   // eine Messung (Forced Mode): Heizung auf 320 °C, bezogen auf die letzte Temperatur
        TRY(w8(s, 0x5A, bme680_heat(s->d.cal, s->v[0])));
        TRY(w8(s, 0x74, 0x44 | 1));   // Temperatur ×2, Druck ×1, Forced Mode
        s->phase = 3;
        return 160;
    default:
        TRY(rd(s, 0x1D, r, 15));
        if (!(r[0] & 0x80)) return 20;   // noch keine neuen Daten
        bme680_values(s, r);
        publish(s);
        s->phase = 2;
        return 840;   // jede Sekunde (die Heizung braucht Pausen)
    }
}

// ---- CCS811 (ams, Datenblatt DS000459): eCO2 in ppm, TVOC in ppb, Messung jede Sekunde ------------------------------
// WAKE muss auf Masse liegen. Die ersten 20 Minuten (und 48 h beim allerersten Mal) sind die Werte unsicher.
static uint32_t ccs811(slot_t *s) {
    uint8_t r[4];
    switch (s->phase) {
    case 0:
        TRY(rd(s, 0x20, r, 1));
        if (r[0] != 0x81) return fail(s, MT_SENSOR_WRONG);
        TRY(rd(s, 0x00, r, 1));
        if (!(r[0] & 0x10)) return fail(s, MT_SENSOR_WRONG);   // keine gültige Anwendung im Chip
        TRY(cmd(s, 0xF4));   // APP_START
        s->phase = 1;
        return 2;
    case 1:
        TRY(rd(s, 0x00, r, 1));
        if (!(r[0] & 0x80)) return fail(s, MT_SENSOR_WRONG);
        TRY(w8(s, 0x01, 0x10));   // MEAS_MODE: Drive Mode 1 (jede Sekunde)
        s->phase = 2;
        return 1000;
    default:
        TRY(rd(s, 0x00, r, 1));
        if (r[0] & 0x01) return fail(s, MT_SENSOR_BUS);
        if (!(r[0] & 0x08)) return 100;
        TRY(rd(s, 0x02, r, 4));
        s->v[0] = (uint16_t)be16(r);
        s->v[1] = (uint16_t)be16(r + 2);
        publish(s);
        return 900;
    }
}

// ---- HDC1080 (TI, SNAS672): Temperatur und Feuchte, 14 Bit -----------------------------------------------------------
static uint32_t hdc1080(slot_t *s) {
    uint8_t r[4];
    switch (s->phase) {
    case 0: {
        TRY(rd(s, 0xFF, r, 2));
        if ((uint16_t)be16(r) != 0x1050) return fail(s, MT_SENSOR_WRONG);
        static const uint8_t conf[3] = {0x02, 0x10, 0x00};   // beide nacheinander, je 14 Bit
        TRY(xfer(s, conf, 3, NULL, 0));
        s->phase = 1;
        return 15;
    }
    case 1:
        TRY(cmd(s, 0x00));   // Messung starten
        s->phase = 2;
        return 20;
    default:
        TRY(xfer(s, NULL, 0, r, 4));
        s->v[0] = (float)(uint16_t)be16(r) * (165.0f / 65536.0f) - 40.0f;
        s->v[1] = (float)(uint16_t)be16(r + 2) * (100.0f / 65536.0f);
        publish(s);
        s->phase = 1;
        return 180;
    }
}

// ---- LSM6DS3 / LSM6DS3TR-C / LSM6DSL (ST): Beschleunigung in m/s², Drehrate in °/s, Temperatur; 104 Hz, ±4 g, ±500 °/s --
static uint32_t lsm6ds3(slot_t *s) {
    uint8_t r[14];
    if (s->phase == 0) {
        TRY(rd(s, 0x0F, r, 1));
        if (r[0] != 0x69 && r[0] != 0x6A) return fail(s, MT_SENSOR_WRONG);
        s->kind = r[0];
        TRY(w8(s, 0x12, 0x44));   // CTRL3_C: BDU, IF_INC
        TRY(w8(s, 0x10, 0x48));   // CTRL1_XL: 104 Hz, ±4 g
        TRY(w8(s, 0x11, 0x44));   // CTRL2_G: 104 Hz, 500 °/s
        s->phase = 1;
        return 20;
    }
    TRY(rd(s, 0x20, r, 14));   // Temperatur, Drehrate x y z, Beschleunigung x y z (little endian)
    for (int i = 0; i < 3; i++) {
        s->v[i] = le16(r + 8 + 2 * i) * (0.122e-3f * G);
        s->v[3 + i] = le16(r + 2 + 2 * i) * 17.5e-3f;
    }
    s->v[6] = 25.0f + le16(r) / (s->kind == 0x69 ? 16.0f : 256.0f);
    publish(s);
    return 10;
}

// ---- MPU6050 / MPU6500 / MPU9250 (InvenSense): wie LSM6DS3, 100 Hz, Tiefpass 44 Hz ------------------------------------
static uint32_t mpu6050(slot_t *s) {
    uint8_t r[14];
    if (s->phase == 0) {
        TRY(rd(s, 0x75, r, 1));
        if (r[0] != 0x68 && r[0] != 0x70 && r[0] != 0x71 && r[0] != 0x73) return fail(s, MT_SENSOR_WRONG);
        s->kind = r[0];
        TRY(w8(s, 0x6B, 0x01));   // PWR_MGMT_1: wach, Takt vom Kreisel X
        TRY(w8(s, 0x19, 9));      // 1 kHz / 10
        TRY(w8(s, 0x1A, 0x03));   // DLPF 44 Hz
        TRY(w8(s, 0x1B, 0x08));   // ±500 °/s
        TRY(w8(s, 0x1C, 0x08));   // ±4 g
        s->phase = 1;
        return 30;
    }
    TRY(rd(s, 0x3B, r, 14));   // Beschleunigung x y z, Temperatur, Drehrate x y z (big endian)
    for (int i = 0; i < 3; i++) {
        s->v[i] = be16(r + 2 * i) * (G / 8192.0f);
        s->v[3 + i] = be16(r + 8 + 2 * i) / 65.5f;
    }
    s->v[6] = s->kind == 0x68 ? be16(r + 6) / 340.0f + 36.53f : be16(r + 6) / 333.87f + 21.0f;
    publish(s);
    return 10;
}

// ---- MS4525DO (TE): Differenzdruck in Pa, Temperatur; Typ A (10 … 90 %), Bereich ±index psi (Standard 1) --------------
static uint32_t ms4525(slot_t *s) {
    uint8_t r[4];
    if (s->phase == 0) {
        TRY(xfer(s, NULL, 0, NULL, 0));   // Messung anfordern (nur Adresse)
        s->phase = 1;
        return 10;
    }
    TRY(xfer(s, NULL, 0, r, 4));
    uint8_t st = r[0] >> 6;
    if (st == 3) return fail(s, MT_SENSOR_BUS);
    if (st == 0) {
        float range = s->c.index ? s->c.index : 1, raw = (float)((r[0] & 0x3F) << 8 | r[1]);
        s->v[0] = ((raw - 0.1f * 16383) * (2 * range) / (0.8f * 16383) - range) * 6894.757f;
        s->v[1] = (float)((r[2] << 3) | (r[3] >> 5)) * (200.0f / 2047.0f) - 50.0f;
        publish(s);
    }
    s->phase = 0;
    return 10;
}

// ---- VL53L0X (ST): Abstand in mm, Dauermessung (etwa 33 ms je Messung); 8190 und mehr: kein Ziel ----------------------
static int verr;
static void vw(slot_t *s, uint8_t reg, uint8_t v) { if (!verr) verr = w8(s, reg, v); }
static uint8_t vr(slot_t *s, uint8_t reg) { uint8_t v = 0; if (!verr) verr = rd(s, reg, &v, 1); return v; }
/** Wartet, bis done(Register) wahr ist; false: Zeit um */
static bool vwait(slot_t *s, uint8_t reg, uint8_t mask, bool zero) {
    for (uint32_t t0 = now(); !verr && now() - t0 < 100;) if (((vr(s, reg) & mask) == 0) == zero) return true;
    return false;
}
// DefaultTuningSettings (vl53l0x_tuning.h der ST API): Register, Wert
static const uint8_t vl_tuning[] = {
    0xFF, 0x01, 0x00, 0x00, 0xFF, 0x00, 0x09, 0x00, 0x10, 0x00, 0x11, 0x00, 0x24, 0x01, 0x25, 0xFF, 0x75, 0x00, 0xFF, 0x01,
    0x4E, 0x2C, 0x48, 0x00, 0x30, 0x20, 0xFF, 0x00, 0x30, 0x09, 0x54, 0x00, 0x31, 0x04, 0x32, 0x03, 0x40, 0x83, 0x46, 0x25,
    0x60, 0x00, 0x27, 0x00, 0x50, 0x06, 0x51, 0x00, 0x52, 0x96, 0x56, 0x08, 0x57, 0x30, 0x61, 0x00, 0x62, 0x00, 0x64, 0x00,
    0x65, 0x00, 0x66, 0xA0, 0xFF, 0x01, 0x22, 0x32, 0x47, 0x14, 0x49, 0xFF, 0x4A, 0x00, 0xFF, 0x00, 0x7A, 0x0A, 0x7B, 0x00,
    0x78, 0x21, 0xFF, 0x01, 0x23, 0x34, 0x42, 0x00, 0x44, 0xFF, 0x45, 0x26, 0x46, 0x05, 0x40, 0x40, 0x0E, 0x06, 0x20, 0x1A,
    0x43, 0x40, 0xFF, 0x00, 0x34, 0x03, 0x35, 0x44, 0xFF, 0x01, 0x31, 0x04, 0x4B, 0x09, 0x4C, 0x05, 0x4D, 0x04, 0xFF, 0x00,
    0x44, 0x00, 0x45, 0x20, 0x47, 0x08, 0x48, 0x28, 0x67, 0x00, 0x70, 0x04, 0x71, 0x01, 0x72, 0xFE, 0x76, 0x00, 0x77, 0x00,
    0xFF, 0x01, 0x0D, 0x01, 0xFF, 0x00, 0x80, 0x01, 0x01, 0xF8, 0xFF, 0x01, 0x8E, 0x01, 0x00, 0x01, 0xFF, 0x00, 0x80, 0x00,
};
static void vseq(slot_t *s, const uint8_t *p, uint8_t n) { for (uint8_t i = 0; i + 1 < n; i += 2) vw(s, p[i], p[i + 1]); }
/** Abgleich (VHV 0x40, Phase 0x00): eine Einzelmessung */
static bool vcal(slot_t *s, uint8_t sequence, uint8_t start) {
    vw(s, 0x01, sequence);
    vw(s, 0x00, 0x01 | start);
    if (!vwait(s, 0x13, 0x07, false)) return false;
    vw(s, 0x0B, 0x01);
    vw(s, 0x00, 0x00);
    return !verr;
}
static uint32_t vl53l0x(slot_t *s) {
    if (s->phase == 1) {
        uint8_t r[2];
        TRY(rd(s, 0x13, r, 1));
        if (!(r[0] & 0x07)) return 5;   // noch keine Messung fertig
        TRY(rd(s, 0x1E, r, 2));
        TRY(w8(s, 0x0B, 0x01));
        s->v[0] = (uint16_t)be16(r);
        publish(s);
        return 30;
    }
    verr = 0;
    if (vr(s, 0xC0) != 0xEE) return verr ? fail(s, verr == 1 ? MT_SENSOR_ABSENT : MT_SENSOR_BUS) : fail(s, MT_SENSOR_WRONG);
    // DataInit: Pegel 2,8 V, I2C Standard Mode, stop_variable, Grenzwerte
    vw(s, 0x89, vr(s, 0x89) | 0x01);
    vw(s, 0x88, 0x00);
    static const uint8_t open[] = {0x80, 0x01, 0xFF, 0x01, 0x00, 0x00}, shut[] = {0x00, 0x01, 0xFF, 0x00, 0x80, 0x00};
    vseq(s, open, sizeof open);
    uint8_t stop = vr(s, 0x91);
    vseq(s, shut, sizeof shut);
    vw(s, 0x60, vr(s, 0x60) | 0x12);   // MSRC_CONFIG_CONTROL: Grenzen MSRC und Pre-Range aus
    uint8_t lim[3] = {0x44, 0x00, 0x20};   // Mindestrate 0,25 MCPS (Q9.7)
    if (!verr) verr = xfer(s, lim, 3, NULL, 0);
    vw(s, 0x01, 0xFF);
    // StaticInit: Referenz-SPADs aus dem NVM
    vseq(s, open, sizeof open);
    vw(s, 0xFF, 0x06);
    vw(s, 0x83, vr(s, 0x83) | 0x04);
    vw(s, 0xFF, 0x07);
    vw(s, 0x81, 0x01);
    vw(s, 0x80, 0x01);
    vw(s, 0x94, 0x6B);
    vw(s, 0x83, 0x00);
    if (!vwait(s, 0x83, 0xFF, false)) return fail(s, MT_SENSOR_BUS);
    vw(s, 0x83, 0x01);
    uint8_t info = vr(s, 0x92), count = info & 0x7F, aperture = info >> 7;
    vw(s, 0x81, 0x00);
    vw(s, 0xFF, 0x06);
    vw(s, 0x83, vr(s, 0x83) & ~0x04);
    vw(s, 0xFF, 0x01);
    vw(s, 0x00, 0x01);
    vw(s, 0xFF, 0x00);
    vw(s, 0x80, 0x00);
    uint8_t map[7] = {0xB0};
    if (!verr) verr = rd(s, 0xB0, map + 1, 6);
    vw(s, 0xFF, 0x01);
    vw(s, 0x4F, 0x00);
    vw(s, 0x4E, 0x2C);
    vw(s, 0xFF, 0x00);
    vw(s, 0xB6, 0xB4);
    uint8_t first = aperture ? 12 : 0, on = 0;
    for (uint8_t i = 0; i < 48; i++) {
        uint8_t *b = &map[1 + i / 8], bit = (uint8_t)(1u << (i % 8));
        if (i < first || on == count) *b &= (uint8_t)~bit;
        else if (*b & bit) on++;
    }
    if (!verr) verr = xfer(s, map, 7, NULL, 0);
    vseq(s, vl_tuning, sizeof vl_tuning);
    // Interrupt bei neuer Messung, low-aktiv
    vw(s, 0x0A, 0x04);
    vw(s, 0x84, vr(s, 0x84) & ~0x10);
    vw(s, 0x0B, 0x01);
    vw(s, 0x01, 0xE8);   // ohne MSRC und TCC (das Zeitbudget bleibt bei etwa 33 ms)
    if (!vcal(s, 0x01, 0x40) || !vcal(s, 0x02, 0x00)) return fail(s, MT_SENSOR_BUS);
    vw(s, 0x01, 0xE8);
    // Dauermessung (back-to-back)
    vseq(s, open, sizeof open);
    vw(s, 0x91, stop);
    vseq(s, shut, sizeof shut);
    vw(s, 0x00, 0x02);
    if (verr) return fail(s, verr == 1 ? MT_SENSOR_ABSENT : MT_SENSOR_BUS);
    s->phase = 1;
    return 40;
}

// ---- ADS1115 (TI, SBAS444): vier Eingänge gegen Masse in V, ±4,096 V, 860 SPS, einzeln nacheinander ---------------------
static uint32_t ads1115(slot_t *s) {
    uint8_t r[2];
    if (s->phase == 1) {   // Wandlung von Kanal ch fertig
        TRY(rd(s, 0x00, r, 2));
        s->v[s->ch] = be16(r) * (4.096f / 32768.0f);
        if (++s->ch == 4) { s->ch = 0; publish(s); }
    } else {
        TRY(rd(s, 0x01, r, 2));   // Gerät da?
        s->ch = 0;
        s->phase = 1;
    }
    const uint8_t conf[3] = {0x01, (uint8_t)(0x80 | (4 + s->ch) << 4 | 0x02 | 0x01), 0xE3};   // OS, MUX AINx/GND, ±4,096 V, Einzel; 860 SPS, ohne Komparator
    TRY(xfer(s, conf, 3, NULL, 0));
    return 3;
}

// ---- TCS34725 (ams, DS000390): Klar, Rot, Grün, Blau (Zählwerte), 101 ms Integration, Verstärkung 4 ---------------------
static uint32_t tcs34725(slot_t *s) {
    uint8_t r[8];
    switch (s->phase) {
    case 0:
        TRY(rd(s, 0x80 | 0x12, r, 1));
        if (r[0] != 0x44 && r[0] != 0x4D) return fail(s, MT_SENSOR_WRONG);
        TRY(w8(s, 0x80 | 0x01, 0xD6));   // ATIME: 256 − 42 → 101 ms
        TRY(w8(s, 0x80 | 0x0F, 0x01));   // Verstärkung 4
        TRY(w8(s, 0x80 | 0x00, 0x01));   // PON
        s->phase = 1;
        return 3;
    case 1:
        TRY(w8(s, 0x80 | 0x00, 0x03));   // PON | AEN
        s->phase = 2;
        return 110;
    default:
        TRY(rd(s, 0x80 | 0x20 | 0x14, r, 8));
        for (int i = 0; i < 4; i++) s->v[i] = ule16(r + 2 * i);
        publish(s);
        return 105;
    }
}

// ---- 1-Wire: direkt am Pin oder über den DS2482-100 (Maxim, I2C → 1-Wire) ------------------------------------------------
static bool direct(const slot_t *s) { return s->c.chip == MT_CHIP_DS18B20; }
/** DS2482: Befehl, dann warten, bis 1WB im Status weg ist. Ergebnis: Status */
static uint8_t ds_cmd(slot_t *s, const uint8_t *c, uint8_t n) {
    uint8_t st = 0xFF;
    if (s->err || (s->err = (uint8_t)xfer(s, c, n, NULL, 0))) return 0;
    for (int i = 0; i < 50; i++) {
        if ((s->err = (uint8_t)xfer(s, NULL, 0, &st, 1))) return 0;
        if (!(st & 0x01)) return st;
    }
    s->err = 2;
    return 0;
}
static bool ow_reset(slot_t *s) {
    if (direct(s)) return bus->ow_reset(s->c.bus);
    static const uint8_t c = 0xB4;
    return ds_cmd(s, &c, 1) & 0x02;   // PPD
}
static void ow_write(slot_t *s, uint8_t b) {
    if (direct(s)) { for (uint8_t i = 0; i < 8; i++) bus->ow_bit(s->c.bus, (b >> i) & 1); return; }
    const uint8_t c[2] = {0xA5, b};
    ds_cmd(s, c, 2);
}
static uint8_t ow_read(slot_t *s) {
    uint8_t b = 0;
    if (direct(s)) { for (uint8_t i = 0; i < 8; i++) b |= (uint8_t)(bus->ow_bit(s->c.bus, 1) << i); return b; }
    static const uint8_t c = 0x96, ptr[2] = {0xE1, 0xE1};   // lesen, Lesezeiger aufs Datenregister
    ds_cmd(s, &c, 1);
    if (!s->err) s->err = (uint8_t)xfer(s, ptr, 2, &b, 1);
    return b;
}
/** Suchschritt: Bit und Komplement lesen, Richtung schreiben. Ergebnis Bit 0 id, Bit 1 Komplement, Bit 2 genommene Richtung */
static uint8_t ow_triplet(slot_t *s, uint8_t dir) {
    if (!direct(s)) {
        const uint8_t c[2] = {0x78, dir ? 0x80 : 0x00};
        uint8_t st = ds_cmd(s, c, 2);
        return (uint8_t)((st >> 5 & 1) | (st >> 6 & 1) << 1 | (st >> 7 & 1) << 2);
    }
    uint8_t id = bus->ow_bit(s->c.bus, 1), cmp = bus->ow_bit(s->c.bus, 1), take = id != cmp ? id : dir;
    if (!(id && cmp)) bus->ow_bit(s->c.bus, take);
    return (uint8_t)(id | cmp << 1 | take << 2);
}
/** Sucht den index-ten Temperaturfühler (Familie 0x28 DS18B20, 0x22 DS1822, 0x10 DS18S20) in der Reihenfolge der ROM-Suche */
static uint8_t ow_find(slot_t *s, uint8_t index) {
    uint8_t *rom = s->d.rom, found = 0;
    int last = -1;
    memset(rom, 0, 8);
    for (;;) {
        if (!ow_reset(s)) return s->err ? MT_SENSOR_BUS : MT_SENSOR_ABSENT;
        ow_write(s, 0xF0);
        int zero = -1;
        for (int bit = 0; bit < 64; bit++) {
            uint8_t want = bit < last ? (rom[bit / 8] >> (bit % 8)) & 1 : bit == last, t = ow_triplet(s, want);
            if ((t & 3) == 3) return s->err ? MT_SENSOR_BUS : MT_SENSOR_ABSENT;   // keiner antwortet
            if ((t & 3) == 0 && !(t & 4)) zero = bit;
            if (t & 4) rom[bit / 8] |= (uint8_t)(1u << (bit % 8)); else rom[bit / 8] &= (uint8_t)~(1u << (bit % 8));
        }
        if (s->err) return MT_SENSOR_BUS;
        if (mt_crc8(rom, 8)) return MT_SENSOR_CRC;
        if ((rom[0] == 0x28 || rom[0] == 0x22 || rom[0] == 0x10) && found++ == index) return MT_SENSOR_OK;
        if ((last = zero) < 0) return MT_SENSOR_ABSENT;   // alle gesehen
    }
}
static void ow_select(slot_t *s) {
    ow_write(s, 0x55);
    for (int i = 0; i < 8; i++) ow_write(s, s->d.rom[i]);
}
/** DS18B20 (Maxim): Temperatur, 12 Bit, Wandlung 750 ms, Messung jede Sekunde; braucht VDD (keine parasitäre Speisung) */
static uint32_t ds18b20(slot_t *s) {
    s->err = 0;
    if (s->phase == 0) {
        if (!direct(s)) {   // DS2482: Reset, aktiver Pull-up
            static const uint8_t reset = 0xF0, conf[2] = {0xD2, 0xE1};   // Konfiguration: aktiver Pull-up (APU)
            uint8_t back;
            TRY(xfer(s, &reset, 1, NULL, 0));
            TRY(xfer(s, conf, 2, &back, 1));   // danach zeigt der Lesezeiger auf die Konfiguration
            if (back != 0x01) return fail(s, MT_SENSOR_WRONG);
        }
        uint8_t st = ow_find(s, s->c.index);
        if (st != MT_SENSOR_OK) return fail(s, st);
        s->phase = 1;
    }
    if (s->phase == 1) {
        if (!ow_reset(s)) return fail(s, s->err ? MT_SENSOR_BUS : MT_SENSOR_ABSENT);
        ow_select(s);
        ow_write(s, 0x44);   // Convert T
        if (s->err) return fail(s, MT_SENSOR_BUS);
        s->phase = 2;
        return 750;
    }
    uint8_t p[9];
    if (!ow_reset(s)) return fail(s, s->err ? MT_SENSOR_BUS : MT_SENSOR_ABSENT);
    ow_select(s);
    ow_write(s, 0xBE);   // Read Scratchpad
    for (int i = 0; i < 9; i++) p[i] = ow_read(s);
    if (s->err) return fail(s, MT_SENSOR_BUS);
    s->phase = 1;
    if (mt_crc8(p, 9) || (p[4] == 0 && p[0] == 0 && p[1] == 0 && p[8] == 0)) { s->status = MT_SENSOR_CRC; return 250; }
    s->v[0] = s->d.rom[0] == 0x10 ? le16(p) / 2.0f : le16(p) / 16.0f;
    publish(s);
    return 250;
}

// ---- Ablauf -----------------------------------------------------------------------------------------------------------
typedef uint32_t (*step_t)(slot_t *s);
static const step_t steps[MT_CHIP_COUNT] = {
    [MT_CHIP_AHT10] = aht, [MT_CHIP_AHT20] = aht, [MT_CHIP_BH1750] = bh1750, [MT_CHIP_BME280] = bme280, [MT_CHIP_BME680] = bme680,
    [MT_CHIP_CCS811] = ccs811, [MT_CHIP_HDC1080] = hdc1080, [MT_CHIP_LSM6DS3] = lsm6ds3, [MT_CHIP_MPU6050] = mpu6050,
    [MT_CHIP_MS4525DO] = ms4525, [MT_CHIP_VL53L0X] = vl53l0x, [MT_CHIP_ADS1115] = ads1115, [MT_CHIP_TCS34725] = tcs34725,
    [MT_CHIP_DS18B20] = ds18b20, [MT_CHIP_DS2482] = ds18b20,
};

void mt_sensor_init(const mt_sensor_bus_t *b) { bus = b; n_slots = 0; }

const char *mt_sensor_check(const mt_sensor_cfg_t *list, uint8_t n) {
    if (n > MT_MAX_SENSORS) return "Zu viele Sensoren";
    for (uint8_t i = 0; i < n; i++) {
        const mt_sensor_cfg_t *a = &list[i];
        if (!mt_sensor_values(a->chip)) return "Unbekannter Sensor-Chip (Firmware zu alt?)";
        if (a->chip != MT_CHIP_DS18B20 && (a->bus < 1 || a->bus > 2)) return "I2C-Bus muss 1 oder 2 sein";
        uint8_t addr = a->addr ? a->addr : mt_sensor_address(a->chip);
        if (a->chip != MT_CHIP_DS18B20 && (addr < 0x08 || addr > 0x77)) return "I2C-Adresse muss zwischen 0x08 und 0x77 liegen";
        for (uint8_t k = 0; k < i; k++) {
            const mt_sensor_cfg_t *b = &list[k];
            uint8_t ab = b->addr ? b->addr : mt_sensor_address(b->chip);
            bool ow_a = a->chip == MT_CHIP_DS18B20, ow_b = b->chip == MT_CHIP_DS18B20;
            if (ow_a != ow_b || a->bus != b->bus) continue;
            if (ow_a ? a->index == b->index : addr == ab && (a->chip != MT_CHIP_DS2482 || b->chip != MT_CHIP_DS2482 || a->index == b->index))
                return ow_a ? "Zwei Blöcke für denselben DS18B20 (gleicher Pin und gleiche Nummer)" : "Zwei Sensoren an derselben I2C-Adresse";
        }
    }
    return NULL;
}

void mt_sensor_start(const mt_sensor_cfg_t *list, uint8_t n) {
    n_slots = 0;
    uint32_t t = bus ? now() : 0;
    for (uint8_t i = 0; i < n && i < MT_MAX_SENSORS; i++) {
        slot_t *s = &slots[i];
        memset(s, 0, sizeof *s);
        s->c = list[i];
        if (s->c.chip != MT_CHIP_DS18B20 && !s->c.addr) s->c.addr = mt_sensor_address(s->c.chip);
        s->status = MT_SENSOR_WAIT;
        s->due = t + 50;   // Zeit zum Einschalten
    }
    n_slots = n < MT_MAX_SENSORS ? n : MT_MAX_SENSORS;
}

uint32_t mt_sensor_service(void) {
    uint32_t wait = 20;
    for (uint8_t i = 0; i < n_slots; i++) {
        slot_t *s = &slots[i];
        int32_t left = (int32_t)(s->due - now());
        if (left <= 0) {
            uint32_t ms = steps[s->c.chip](s);
            s->due = now() + ms;
            left = (int32_t)ms;
        }
        if ((uint32_t)left < wait) wait = (uint32_t)left;
    }
    return wait;
}

uint8_t mt_sensor_read(uint8_t i, float *v, uint8_t *k) {
    if (i >= n_slots) { *k = 0; return MT_SENSOR_ABSENT; }
    const slot_t *s = &slots[i];
    *k = mt_sensor_values(s->c.chip);
    memcpy(v, s->v, *k * sizeof *v);
    return s->status;
}

uint32_t mt_sensor_fresh(void) { return fresh; }
