// Host-Harness für common/mt_sensor.c (web/test/sensors.test.ts): nachgebildete Sensoren an zwei I2C-Bussen und an
// 1-Wire (am Pin 26 = PB10 und hinter einem DS2482). Aufruf: sensor_harness <ms> <chip:bus:addr:index> …
// Ausgabe: erste Zeile das Ergebnis von mt_sensor_check (oder „ok“), dann je Sensor eine Zeile „status k v0 v1 …“.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "mt_sensor.h"

static uint32_t clock_ms, calls;
static uint32_t millis(void) { return clock_ms + calls++ / 64; }   // die Uhr läuft auch während eines Schritts

// ---- 1-Wire-Geräte (DS18B20) auf Bitebene ------------------------------------------------------------------------
enum { OW_ROM, OW_SEARCH, OW_MATCH, OW_FUNC, OW_SEND, OW_OFF };
typedef struct { uint8_t rom[8], pad[9]; int16_t raw; int state, bit, sub; uint8_t acc; } ow_dev_t;
typedef struct { ow_dev_t dev[3]; int n; } ow_net_t;
static ow_net_t gpio_net, ds2482_net;

static void ow_make(ow_dev_t *d, uint8_t serial, int16_t raw) {
    memset(d, 0, sizeof *d);
    d->rom[0] = 0x28;
    for (int i = 1; i < 7; i++) d->rom[i] = (uint8_t)(serial * (i + 3));
    d->rom[7] = mt_crc8(d->rom, 7);
    d->raw = raw;
    d->state = OW_OFF;
}
static void ow_net_reset(ow_net_t *n) { for (int i = 0; i < n->n; i++) { n->dev[i].state = OW_ROM; n->dev[i].bit = 0; n->dev[i].acc = 0; } }
static bool ow_net_present(ow_net_t *n) { return n->n > 0; }
/** Was das Gerät in diesem Schlitz treibt (1 = nichts) */
static uint8_t ow_drive(ow_dev_t *d) {
    if (d->state == OW_SEARCH && d->sub < 2) { uint8_t b = (d->rom[d->bit / 8] >> (d->bit % 8)) & 1; return d->sub ? !b : b; }
    if (d->state == OW_SEND) return (d->pad[d->bit / 8] >> (d->bit % 8)) & 1;
    return 1;
}
static void ow_take(ow_dev_t *d, uint8_t line) {
    switch (d->state) {
    case OW_ROM:
    case OW_FUNC:
        d->acc |= (uint8_t)(line << d->bit);
        if (++d->bit < 8) return;
        d->bit = 0;
        if (d->state == OW_ROM) d->state = d->acc == 0xF0 ? OW_SEARCH : d->acc == 0x55 ? OW_MATCH : OW_OFF;
        else if (d->acc == 0x44) {   // Wandlung: sofort fertig
            d->pad[0] = (uint8_t)d->raw; d->pad[1] = (uint8_t)(d->raw >> 8); d->pad[2] = 0x4B; d->pad[3] = 0x46; d->pad[4] = 0x7F;
            d->pad[5] = 0xFF; d->pad[6] = 0x0C; d->pad[7] = 0x10; d->pad[8] = mt_crc8(d->pad, 8);
            d->state = OW_OFF;
        } else d->state = d->acc == 0xBE ? OW_SEND : OW_OFF;
        d->acc = 0;
        return;
    case OW_SEARCH:
        if (d->sub < 2) { d->sub++; return; }
        d->sub = 0;
        if (line != ((d->rom[d->bit / 8] >> (d->bit % 8)) & 1)) { d->state = OW_OFF; return; }
        if (++d->bit == 64) d->state = OW_OFF;
        return;
    case OW_MATCH:
        if (line != ((d->rom[d->bit / 8] >> (d->bit % 8)) & 1)) { d->state = OW_OFF; return; }
        if (++d->bit == 64) { d->state = OW_FUNC; d->bit = 0; d->acc = 0; }
        return;
    case OW_SEND:
        if (++d->bit == 72) d->state = OW_OFF;
        return;
    default: return;
    }
}
static uint8_t ow_net_bit(ow_net_t *n, uint8_t bit) {
    uint8_t line = bit;
    for (int i = 0; i < n->n; i++) line &= ow_drive(&n->dev[i]);
    for (int i = 0; i < n->n; i++) ow_take(&n->dev[i], line);
    return line;
}
static bool gpio_reset(uint8_t pin) { if (pin != 26) return false; ow_net_reset(&gpio_net); return ow_net_present(&gpio_net); }
static uint8_t gpio_bit(uint8_t pin, uint8_t bit) { return pin == 26 ? ow_net_bit(&gpio_net, bit) : 1; }

// ---- I2C-Geräte ---------------------------------------------------------------------------------------------------
typedef struct { uint8_t bus, addr, chip, ptr; uint8_t reg[256]; uint16_t ads_conf; } dev_t;
static dev_t devs[20];
static int n_devs;
static uint8_t ds_status, ds_ptr, ds_data;

static dev_t *add(uint8_t bus, uint8_t addr, uint8_t chip) { dev_t *d = &devs[n_devs++]; memset(d, 0, sizeof *d); d->bus = bus; d->addr = addr; d->chip = chip; return d; }
static void put16(uint8_t *p, int v, bool little) { if (little) { p[0] = (uint8_t)v; p[1] = (uint8_t)(v >> 8); } else { p[0] = (uint8_t)(v >> 8); p[1] = (uint8_t)v; } }

static void ds2482_cmd(const uint8_t *tx, uint8_t ntx) {
    switch (tx[0]) {
    case 0xF0: ds_status = 0x10; ds_ptr = 0xF0; break;
    case 0xD2: ds_ptr = 0xC3; break;
    case 0xE1: ds_ptr = ntx > 1 ? tx[1] : 0xF0; break;
    case 0xB4: ow_net_reset(&ds2482_net); ds_status = ow_net_present(&ds2482_net) ? 0x02 : 0; ds_ptr = 0xF0; break;
    case 0xA5: for (int i = 0; i < 8; i++) ow_net_bit(&ds2482_net, (tx[1] >> i) & 1); ds_status = 0; ds_ptr = 0xF0; break;
    case 0x96: ds_data = 0; for (int i = 0; i < 8; i++) ds_data |= (uint8_t)(ow_net_bit(&ds2482_net, 1) << i); ds_status = 0; ds_ptr = 0xF0; break;
    case 0x78: {
        uint8_t id = ow_net_bit(&ds2482_net, 1), cmp = ow_net_bit(&ds2482_net, 1), dir = id != cmp ? id : tx[1] >> 7;
        if (!(id && cmp)) ow_net_bit(&ds2482_net, dir);
        ds_status = (uint8_t)(id << 5 | cmp << 6 | dir << 7);
        ds_ptr = 0xF0;
        break;
    }
    }
}

static int i2c(uint8_t bus, uint8_t addr, const uint8_t *tx, uint8_t ntx, uint8_t *rx, uint8_t nrx) {
    dev_t *d = NULL;
    for (int i = 0; i < n_devs; i++) if (devs[i].bus == bus && devs[i].addr == addr) d = &devs[i];
    if (!d) return 1;
    switch (d->chip) {
    case MT_CHIP_DS2482:
        if (ntx) ds2482_cmd(tx, ntx);
        for (uint8_t i = 0; i < nrx; i++) rx[i] = ds_ptr == 0xE1 ? ds_data : ds_ptr == 0xF0 ? ds_status : 0x01;
        return 0;
    case MT_CHIP_AHT20:   // Status kalibriert, Feuchte 50 %, Temperatur 25 °C
        if (nrx) { const uint8_t r[6] = {0x08 | 0x10, 0x80, 0x00, 0x06, 0x00, 0x00}; memcpy(rx, r, nrx > 6 ? 6 : nrx); }
        return 0;
    case MT_CHIP_BH1750:   // 480 → 400 lx
        if (nrx) { rx[0] = 0x01; rx[1] = 0xE0; }
        return 0;
    case MT_CHIP_HDC1080:
        if (ntx) d->ptr = tx[0];
        if (nrx == 2 && d->ptr == 0xFF) put16(rx, 0x1050, false);
        if (nrx == 4) { put16(rx, 0x6666, false); put16(rx + 2, 0x8000, false); }
        return 0;
    case MT_CHIP_MS4525DO:   // Druck 8192 (knapp über der Mitte), Temperatur 767
        if (nrx) { const uint8_t r[4] = {0x20, 0x00, 767 >> 3, (767 & 7) << 5}; memcpy(rx, r, 4); }
        return 0;
    case MT_CHIP_ADS1115:
        if (ntx >= 3 && tx[0] == 1) d->ads_conf = (uint16_t)(tx[1] << 8 | tx[2]);
        if (ntx) d->ptr = tx[0];
        if (nrx == 2) {
            static const int16_t in[4] = {8000, 16384, 0, 32000};
            if (d->ptr == 0) put16(rx, in[(d->ads_conf >> 12 & 7) - 4], false); else put16(rx, d->ads_conf, false);
        }
        return 0;
    default: {   // Registergerät mit Zeiger, der weiterzählt
        uint8_t mask = d->chip == MT_CHIP_TCS34725 ? 0x1F : 0xFF;
        if (ntx) {
            d->ptr = tx[0] & mask;
            for (uint8_t i = 1; i < ntx; i++) d->reg[d->ptr++ & mask] = tx[i];
            if (d->chip == MT_CHIP_CCS811 && tx[0] == 0xF4 && ntx == 1) d->reg[0] |= 0x80;   // Anwendung läuft
            if (d->chip == MT_CHIP_TCS34725) d->ptr = tx[0] & mask;
        }
        for (uint8_t i = 0; i < nrx; i++) {
            uint8_t r = d->reg[d->ptr++ & mask];
            if (d->chip == MT_CHIP_VL53L0X && (uint8_t)(d->ptr - 1) == 0x83) r |= 0x10;
            rx[i] = r;
        }
        if (d->chip == MT_CHIP_VL53L0X) d->reg[0x13] = 0x07;
        return 0;
    }
    }
}

static void world(void) {
    dev_t *d;
    // BME280 mit den Werten des Rechenbeispiels aus dem Datenblatt des BMP280 (Abschnitt 3.12): 25,08 °C, 1006,53 hPa
    d = add(1, 0x76, MT_CHIP_BME280);
    d->reg[0xD0] = 0x60;
    static const int16_t cal[12] = {27504, 26435, -1000, (int16_t)36477, -10685, 3024, 2855, 140, -7, 15500, -14600, 6000};
    for (int i = 0; i < 12; i++) put16(&d->reg[0x88 + 2 * i], cal[i], true);
    d->reg[0xA1] = 75;   // H1
    put16(&d->reg[0xE1], 370, true); d->reg[0xE3] = 0; d->reg[0xE4] = 0x13; d->reg[0xE5] = 0x0B; d->reg[0xE6] = 0x03; d->reg[0xE7] = 30;
    const int32_t adc_p = 415148, adc_t = 519888, adc_h = 30000;
    uint8_t *r = &d->reg[0xF7];
    r[0] = (uint8_t)(adc_p >> 12); r[1] = (uint8_t)(adc_p >> 4); r[2] = (uint8_t)(adc_p << 4);
    r[3] = (uint8_t)(adc_t >> 12); r[4] = (uint8_t)(adc_t >> 4); r[5] = (uint8_t)(adc_t << 4);
    r[6] = (uint8_t)(adc_h >> 8); r[7] = (uint8_t)adc_h;
    // BMP280 (ohne Feuchte) am Bus 2
    d = add(2, 0x77, MT_CHIP_BME280);
    memcpy(d->reg, devs[0].reg, 256);
    d->reg[0xD0] = 0x58;
    // BME680: Kennwerte wie bei einem echten Chip
    d = add(1, 0x77, MT_CHIP_BME680);
    d->reg[0xD0] = 0x61;
    uint8_t *c = &d->reg[0x89], *e = &d->reg[0xE1];
    put16(c + 1, 26271, true); c[3] = 3;                                   // T2, T3
    put16(c + 5, 36616, true); put16(c + 7, -10411, true); c[9] = 88;      // P1 … P3
    put16(c + 11, 7006, true); put16(c + 13, -200, true); c[15] = 55; c[16] = 30;   // P4, P5, P7, P6
    put16(c + 19, -2918, true); put16(c + 21, -2014, true); c[23] = 30;    // P8 … P10
    e[0] = 1018 >> 4; e[1] = (uint8_t)((1018 & 0x0F) << 4 | (760 & 0x0F)); e[2] = 760 >> 4;   // H2, H1
    e[3] = 0; e[4] = 45; e[5] = 20; e[6] = 120; e[7] = (uint8_t)-100;      // H3 … H7
    put16(e + 8, 25891, true);                                             // T1
    put16(e + 10, -11766, true); e[12] = (uint8_t)-42; e[13] = 18;         // GH2, GH1, GH3
    d->reg[0x02] = 0x10; d->reg[0x00] = 40; d->reg[0x04] = 0x10;
    uint8_t *f = &d->reg[0x1D];
    const int32_t t680 = 494080, p680 = 300000, h680 = 25000;
    f[0] = 0x80;
    f[2] = (uint8_t)(p680 >> 12); f[3] = (uint8_t)(p680 >> 4); f[4] = (uint8_t)(p680 << 4);
    f[5] = (uint8_t)(t680 >> 12); f[6] = (uint8_t)(t680 >> 4); f[7] = (uint8_t)(t680 << 4);
    f[8] = (uint8_t)(h680 >> 8); f[9] = (uint8_t)h680;
    f[13] = 600 >> 2; f[14] = (uint8_t)((600 & 3) << 6 | 0x30 | 5);       // Gas: ADC 600, Bereich 5
    add(1, 0x38, MT_CHIP_AHT20);
    add(2, 0x38, MT_CHIP_AHT20);   // als AHT10
    add(1, 0x23, MT_CHIP_BH1750);
    d = add(1, 0x5A, MT_CHIP_CCS811);   // 400 ppm, 12 ppb
    d->reg[0x20] = 0x81; d->reg[0x00] = 0x10 | 0x08;
    put16(&d->reg[0x02], 400, false); put16(&d->reg[0x04], 12, false);
    add(1, 0x40, MT_CHIP_HDC1080);
    d = add(1, 0x6A, MT_CHIP_LSM6DS3);   // 25 °C, Drehrate x 571 → 9,99 °/s, Beschleunigung z 8197 → 1 g
    d->reg[0x0F] = 0x69;
    put16(&d->reg[0x22], 571, true); put16(&d->reg[0x2C], 8197, true);
    d = add(1, 0x68, MT_CHIP_MPU6050);   // z 1 g, 35 °C, x 10 °/s, y −10 °/s
    d->reg[0x75] = 0x68;
    put16(&d->reg[0x3F], 8192, false); put16(&d->reg[0x41], -521, false); put16(&d->reg[0x43], 655, false); put16(&d->reg[0x45], -655, false);
    add(1, 0x28, MT_CHIP_MS4525DO);
    d = add(1, 0x29, MT_CHIP_VL53L0X);   // 500 mm
    d->reg[0xC0] = 0xEE; d->reg[0x92] = 0x85; d->reg[0x13] = 0x07;
    put16(&d->reg[0x1E], 500, false);
    add(1, 0x48, MT_CHIP_ADS1115);
    d = add(2, 0x29, MT_CHIP_TCS34725);   // C R G B
    d->reg[0x12] = 0x44;
    put16(&d->reg[0x14], 1000, true); put16(&d->reg[0x16], 400, true); put16(&d->reg[0x18], 350, true); put16(&d->reg[0x1A], 250, true);
    add(1, 0x18, MT_CHIP_DS2482);
    // 1-Wire: zwei Fühler am Pin, einer hinter dem DS2482
    gpio_net.n = 2;
    ow_make(&gpio_net.dev[0], 0x11, 344);     // 21,5 °C
    ow_make(&gpio_net.dev[1], 0x22, -162);    // −10,125 °C
    ds2482_net.n = 1;
    ow_make(&ds2482_net.dev[0], 0x33, 481);   // 30,0625 °C
}

int main(int argc, char **argv) {
    world();
    static const mt_sensor_bus_t bus = {i2c, gpio_reset, gpio_bit, millis};
    mt_sensor_init(&bus);
    mt_sensor_cfg_t list[MT_MAX_SENSORS + 2];
    uint8_t n = 0;
    for (int i = 2; i < argc && n < MT_MAX_SENSORS + 2; i++) {
        int a, b, c, d;
        if (sscanf(argv[i], "%i:%i:%i:%i", &a, &b, &c, &d) == 4) list[n++] = (mt_sensor_cfg_t){(uint8_t)a, (uint8_t)b, (uint8_t)c, (uint8_t)d};
    }
    const char *err = mt_sensor_check(list, n);
    printf("%s\n", err ? err : "ok");
    if (err) return 0;
    mt_sensor_start(list, n);
    uint32_t end = argc > 1 ? (uint32_t)atoi(argv[1]) : 3000, next = 0;
    for (clock_ms = 0; clock_ms < end; clock_ms++) {
        calls = 0;
        if (clock_ms >= next) next = clock_ms + mt_sensor_service();
    }
    for (uint8_t i = 0; i < n; i++) {
        float v[MT_SENSOR_MAX_VALUES];
        uint8_t k, st = mt_sensor_read(i, v, &k);
        printf("%u %u", st, k);
        for (uint8_t j = 0; j < k; j++) printf(" %.4f", (double)v[j]);
        printf("\n");
    }
    printf("fresh %u\n", (unsigned)mt_sensor_fresh());
    return 0;
}
