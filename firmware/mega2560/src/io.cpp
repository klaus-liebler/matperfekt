// Ein- und Ausgänge des Arduino Mega 2560 (Gegenstück: MEGA2560 in web/src/engine/boards.ts).
// - digital: D2…D53 und A0…A15 (= Pin 54…69); D0/D1 sind die serielle Verbindung zum Browser
// - analog: A0…A15, 10 Bit, auf 0…4095 hochgerechnet (v·4 + v/256), damit Modelle auf jedem Board gleich rechnen
// - PWM wie analogWrite des Arduino-Kerns (Frequenz 0 = Arduino-Standard): Timer 0 (D4, D13) Fast-PWM 976,6 Hz,
//   Timer 1 (D11, D12), 2 (D9, D10), 3 (D2, D3, D5), 4 (D6, D7, D8), 5 (D44…D46) phasenkorrekt 490,2 Hz, je 8 Bit, Teiler 64.
//   Der Wert 0…4095 wird auf 0…255 gerundet; 0 ist dauernd LOW, 255 dauernd HIGH (wie analogWrite).
//   Andere Frequenz (1 Hz…40 kHz, z. B. 25 kHz für PC-Lüfter): nur die 16-Bit-Timer 1, 3, 4, 5, phasenkorrekt mit TOP = ICR.
//   Pins eines Timers haben dieselbe Frequenz (PWM-Gruppe = Timer). Timer 0 (millis/micros) und 2 bleiben beim Standard.
// - Servo: an jedem digitalen Pin, bis 8 Stück, Pulse nacheinander aus Timer 5 (wie die Arduino-Servo-Bibliothek).
//   Mit Servos gehen 44…46 nicht als PWM.
// - Pulszähler (Drehzahl): D2, D3, D18…D21 über die externen Interrupts, steigende Flanke, Pull-up an
// - Aufzeichnen: bis 1500 Werte im RAM, abgetastet im 1-ms-Takt (Rate = 1000 Hz / ganze Zahl)
#include <Arduino.h>
#include <util/atomic.h>
#include "mt_protocol.h"

#define DIO (MT_CAP_DI | MT_CAP_DO | MT_CAP_SERVO)
#define PWM_PIN(pin, timer) {pin, DIO | MT_CAP_PWM, timer}
#define D(pin) {pin, DIO, MT_PWM_FREE}
#define A(pin) {pin, DIO | MT_CAP_AI, MT_PWM_FREE}
#define CNT MT_CAP_CNT
#define PWM_CNT(pin, timer) {pin, DIO | MT_CAP_PWM | CNT, timer}
#define D_CNT(pin) {pin, DIO | CNT, MT_PWM_FREE}
#define SERVO_TIMER 5
#define MAX_SERVOS 8

static const mt_pin_t pins[] = {
    PWM_CNT(2, 3), PWM_CNT(3, 3), PWM_PIN(4, 0), PWM_PIN(5, 3), PWM_PIN(6, 4), PWM_PIN(7, 4), PWM_PIN(8, 4), PWM_PIN(9, 2), PWM_PIN(10, 2),
    PWM_PIN(11, 1), PWM_PIN(12, 1), PWM_PIN(13, 0), D(14), D(15), D(16), D(17), D_CNT(18), D_CNT(19), D_CNT(20), D_CNT(21),
    D(22), D(23), D(24), D(25), D(26), D(27), D(28), D(29), D(30), D(31), D(32), D(33), D(34), D(35), D(36), D(37),
    D(38), D(39), D(40), D(41), D(42), D(43), PWM_PIN(44, 5), PWM_PIN(45, 5), PWM_PIN(46, 5), D(47), D(48), D(49),
    D(50), D(51), D(52), D(53),
    A(54), A(55), A(56), A(57), A(58), A(59), A(60), A(61), A(62), A(63), A(64), A(65), A(66), A(67), A(68), A(69),
};
static const mt_pin_t *find(uint8_t pin) {
    for (uint8_t i = 0; i < sizeof pins / sizeof pins[0]; i++) if (pins[i].pin == pin) return &pins[i];
    return NULL;
}

/** PWM-Wert 0…4095 auf 8 Bit für analogWrite: gerundet, 0 → 0, 4095 → 255 (pwm8 in web/src/engine/boards.ts) */
static uint8_t mt_pwm8(uint16_t v) { return (uint8_t)(((uint32_t)(v > 4095 ? 4095 : v) * 255 + 2047) / 4095); }

// ---- PWM über die 16-Bit-Timer ---------------------------------------------------
struct timer16 { uint8_t n; volatile uint8_t *tccra, *tccrb; volatile uint16_t *icr, *ocr[3]; };
static const timer16 timers[] = {
    {1, &TCCR1A, &TCCR1B, &ICR1, {&OCR1A, &OCR1B, &OCR1C}},
    {3, &TCCR3A, &TCCR3B, &ICR3, {&OCR3A, &OCR3B, &OCR3C}},
    {4, &TCCR4A, &TCCR4B, &ICR4, {&OCR4A, &OCR4B, &OCR4C}},
    {5, &TCCR5A, &TCCR5B, &ICR5, {&OCR5A, &OCR5B, &OCR5C}},
};
/** Kanal (0 = A, 1 = B, 2 = C) eines PWM-Pins */
static uint8_t channel_of(uint8_t pin) {
    switch (pin) {
    case 11: case 5: case 6: case 46: return 0;
    case 12: case 2: case 7: case 45: return 1;
    default: return 2;   // 3, 8, 44
    }
}
static const timer16 *timer_of(uint8_t group) {
    for (uint8_t i = 0; i < 4; i++) if (timers[i].n == group) return &timers[i];
    return NULL;
}
#define STD_HZ 0xFFFFFFFFul   // Timer läuft wie nach init() des Arduino-Kerns (analogWrite)
static uint32_t timer_freq[6];   // eingestellte Frequenz je Timer, 0: frei, STD_HZ: Arduino-Standard
static uint16_t timer_top[6];

/** Timer für PWM einrichten. hz 0: Arduino-Standard (wie init() in wiring.c: Teiler 64, 8 Bit; Timer 0 Fast-PWM,
 *  die anderen phasenkorrekt). Sonst nur 16-Bit-Timer: phasenkorrekt, TOP = ICR (Modus 10), f = 16 MHz / (2 · Teiler · TOP) */
static const char *pwm_timer(uint8_t n, uint32_t hz) {
    static const uint16_t div[] = {1, 8, 64, 256, 1024};
    static const uint8_t cs[] = {1, 2, 3, 4, 5};
    uint32_t want = hz ? hz : STD_HZ;
    if (timer_freq[n]) return timer_freq[n] == want ? NULL : "Pins desselben Timers brauchen dieselbe PWM-Frequenz";
    const timer16 *t = timer_of(n);
    if (!hz) {
        if (t) { *t->tccra = _BV(WGM10); *t->tccrb = _BV(CS11) | _BV(CS10); }   // Timer 0 und 2 sind seit init() so
        timer_freq[n] = STD_HZ;
        return NULL;
    }
    if (!t) return "Timer 0 und 2 (D4, D13, D9, D10): nur Arduino-Standard (Frequenz 0)";
    if (hz < 1 || hz > 40000) return "PWM-Frequenz muss zwischen 1 und 40000 Hz liegen";
    for (uint8_t k = 0; k < 5; k++) {
        uint32_t top = F_CPU / (2ul * div[k] * hz);
        if (top > 65535) continue;
        *t->tccra = _BV(WGM11);
        *t->tccrb = _BV(WGM13) | cs[k];
        *t->icr = (uint16_t)top;
        timer_freq[t->n] = hz; timer_top[t->n] = (uint16_t)top;
        return NULL;
    }
    return "PWM-Frequenz nicht möglich";
}
static void timer_stop(uint8_t n) {
    const timer16 *t = timer_of(n);
    if (t) { *t->tccra = 0; *t->tccrb = 0; }   // Timer 0 und 2 laufen weiter (millis); ihre Pins schaltet digitalWrite ab
    timer_freq[n] = 0;
}

// ---- Servos: Pulse nacheinander aus Timer 5 (Takt 0,5 µs), Rahmen 20 ms ----------------------------
static volatile uint8_t *sv_port[MAX_SERVOS];
static uint8_t sv_mask[MAX_SERVOS], sv_n;
static volatile uint16_t sv_ticks[MAX_SERVOS];   // Pulsbreite in 0,5 µs, 0: keine Pulse
static volatile int8_t sv_cur = -1;

ISR(TIMER5_COMPA_vect) {
    if (sv_cur < 0) TCNT5 = 0;                                  // Rahmen beginnt
    else if (sv_ticks[sv_cur]) *sv_port[sv_cur] &= ~sv_mask[sv_cur];   // Puls zu Ende
    sv_cur++;
    if (sv_cur < (int8_t)sv_n) {
        uint16_t w = sv_ticks[sv_cur];
        if (w) *sv_port[sv_cur] |= sv_mask[sv_cur];
        OCR5A = TCNT5 + (w ? w : 2000);                         // ohne Pulse: 1 ms Pause im Raster
    } else {
        OCR5A = TCNT5 + 8 < 40000u ? 40000u : TCNT5 + 8;          // Rest des Rahmens von 20 ms
        sv_cur = -1;
    }
}
static void servo_start(void) {
    TCCR5A = 0; TCCR5B = _BV(CS51);   // normaler Modus, Teiler 8: 0,5 µs
    TCNT5 = 0; OCR5A = 100; sv_cur = -1;
    TIFR5 = _BV(OCF5A); TIMSK5 |= _BV(OCIE5A);
}
static void servo_stop(void) {
    TIMSK5 &= ~_BV(OCIE5A);
    TCCR5B = 0;
    for (uint8_t i = 0; i < sv_n; i++) *sv_port[i] &= ~sv_mask[i];
    sv_n = 0;
}

// ---- Pulszähler an den externen Interrupts 0…5 ----------------------------------------
static volatile uint16_t pulses[6];
static void (*const pulse_isr[6])(void) = {[] { pulses[0]++; }, [] { pulses[1]++; }, [] { pulses[2]++; }, [] { pulses[3]++; }, [] { pulses[4]++; }, [] { pulses[5]++; }};

// ---- Liste der eingerichteten Pins ----------------------------------------------------
static mt_io_t conf[MT_MAX_IO];
static uint8_t n_conf, slot[MT_MAX_IO];   // slot: Servo-Nummer bzw. Kanal des Timers

static void release(void) {
    servo_stop();
    for (uint8_t n = 0; n <= 5; n++) timer_stop(n);
    for (uint8_t i = 0; i < n_conf; i++) {
        if (conf[i].mode == MT_IO_COUNT) detachInterrupt(slot[i]);
        digitalWrite(conf[i].pin, LOW); pinMode(conf[i].pin, INPUT);
    }
    n_conf = 0;
}

static const char *setup_pins(const mt_io_t *list, uint8_t n) {
    static const uint8_t need[] = {0, MT_CAP_DI, MT_CAP_DO, MT_CAP_AI, MT_CAP_PWM, MT_CAP_DI, MT_CAP_DI, MT_CAP_RGB, MT_CAP_RGB, MT_CAP_RGB, MT_CAP_ENC, MT_CAP_ENC, MT_CAP_SERVO, MT_CAP_CNT};
    bool servos = false;
    for (uint8_t i = 0; i < n; i++) servos |= list[i].mode == MT_IO_SERVO;
    for (uint8_t i = 0; i < n; i++) {
        const mt_pin_t *p = find(list[i].pin);
        if (!p) return "Pin gibt es nicht (Arduino Mega: 2 bis 69, A0 = 54)";
        if (list[i].mode >= sizeof need || !(p->caps & need[list[i].mode])) return "Pin kann diese Funktion nicht";
        for (uint8_t k = 0; k < i; k++) if (list[k].pin == list[i].pin) return "Pin doppelt belegt";
        conf[i] = list[i];
        n_conf = i + 1;
        uint8_t pin = list[i].pin;
        switch (list[i].mode) {
        case MT_IO_DO: pinMode(pin, OUTPUT); digitalWrite(pin, LOW); break;
        case MT_IO_DI_PULLUP: pinMode(pin, INPUT_PULLUP); break;
        case MT_IO_DI_PULLDOWN: return "Der Arduino Mega hat keine Pull-down-Widerstände: Pull-up nehmen oder außen einen Widerstand";
        case MT_IO_AI: pinMode(pin, INPUT); break;
        case MT_IO_PWM: {
            if (servos && p->pwm_group == SERVO_TIMER) return "Pins 44, 45, 46 hängen an Timer 5: mit Servos nicht als PWM-Ausgang";
            const char *e = pwm_timer(p->pwm_group, list[i].freq_hz);
            if (e) return e;
            if (timer_freq[p->pwm_group] == STD_HZ) { pinMode(pin, OUTPUT); digitalWrite(pin, LOW); break; }   // analogWrite stellt den Rest ein
            slot[i] = channel_of(pin);
            *timer_of(p->pwm_group)->ocr[slot[i]] = 0;
            *timer_of(p->pwm_group)->tccra |= _BV(COM1A1) >> (2 * slot[i]);   // nicht invertierend
            pinMode(pin, OUTPUT);
            break;
        }
        case MT_IO_SERVO: {
            uint16_t lo = list[i].freq_hz & 0xFFFF, hi = list[i].freq_hz >> 16;
            if (lo < 400 || lo > 2600 || hi < 400 || hi > 2600) return "Servo: Pulsbreiten zwischen 400 und 2600 µs";
            if (sv_n == MAX_SERVOS) return "Höchstens 8 Servos";
            if (timer_freq[SERVO_TIMER]) return "Timer 5 ist schon für PWM belegt";
            pinMode(pin, OUTPUT); digitalWrite(pin, LOW);
            slot[i] = sv_n;
            sv_port[sv_n] = portOutputRegister(digitalPinToPort(pin));
            sv_mask[sv_n] = digitalPinToBitMask(pin);
            sv_ticks[sv_n] = 0;   // keine Pulse bis zum ersten Wert
            if (!sv_n++) servo_start();
            break;
        }
        case MT_IO_COUNT: {
            int8_t k = digitalPinToInterrupt(pin);
            if (k < 0 || k > 5) return "Pulse zählen nur D2, D3, D18 bis D21";
            pinMode(pin, INPUT_PULLUP);
            slot[i] = (uint8_t)k;
            ATOMIC_BLOCK(ATOMIC_RESTORESTATE) { pulses[k] = 0; }
            attachInterrupt(k, pulse_isr[k], RISING);
            break;
        }
        default: pinMode(pin, INPUT);   // MT_IO_DI
        }
    }
    return NULL;
}

static const char *configure(const mt_io_t *list, uint8_t n) {
    release();
    const char *e = setup_pins(list, n);
    if (e) release();
    return e;
}

static uint16_t adc(uint8_t pin) { uint16_t v = analogRead(pin); return v << 2 | v >> 8; }

static uint16_t read_pin(uint8_t i) {
    if (conf[i].mode == MT_IO_AI) return adc(conf[i].pin);
    if (conf[i].mode == MT_IO_COUNT) { uint16_t v; ATOMIC_BLOCK(ATOMIC_RESTORESTATE) { v = pulses[slot[i]]; } return v; }
    return digitalRead(conf[i].pin) == HIGH;
}

static void write_pin(uint8_t i, uint16_t v) {
    const mt_io_t *c = &conf[i];
    if (c->mode == MT_IO_DO) { digitalWrite(c->pin, v ? HIGH : LOW); return; }
    if (c->mode == MT_IO_SERVO) {
        uint16_t w = v == MT_SERVO_OFF ? 0 : 2 * mt_servo_us(c->freq_hz, v);
        ATOMIC_BLOCK(ATOMIC_RESTORESTATE) { sv_ticks[slot[i]] = w; }
        return;
    }
    if (c->mode != MT_IO_PWM) return;
    uint8_t g = find(c->pin)->pwm_group;
    if (timer_freq[g] == STD_HZ) { analogWrite(c->pin, mt_pwm8(v)); return; }   // 0: LOW, 255: HIGH wie beim Arduino
    *timer_of(g)->ocr[slot[i]] = (uint16_t)((uint32_t)v * timer_top[g] / 4095);   // 4095: TOP = dauernd an
}

// ---- Aufzeichnen: im 1-ms-Takt in den RAM ------------------------------------------------
#define CAP_MAX 1500
static uint16_t cap[CAP_MAX];
static uint8_t cap_pin[8], cap_n, cap_div, cap_phase;
static uint32_t cap_samples, cap_count;
static bool cap_ring, cap_on;

static const char *capture(const uint8_t *list, uint8_t n, uint32_t rate, uint32_t samples, bool ring) {
    cap_on = false;
    if (!n) return NULL;
    if (n > 8) return "Höchstens 8 analoge Eingänge";
    if (!rate || rate > 1000 || 1000 % rate) return "Abtastrate muss 1000 Hz geteilt durch eine ganze Zahl sein (1000, 500, 250, 200, 100 …)";
    if (rate * n > 4000) return "Abtastrate mal Zahl der Eingänge höchstens 4000 Hz";
    if (ring && samples < 2) return "Ringpuffer: mindestens 2 Werte je Pin";
    if (!samples || samples * n > CAP_MAX) return "Zu viele Messwerte: höchstens 1500, geteilt durch die Zahl der Eingänge";
    for (uint8_t i = 0; i < n; i++) {
        const mt_pin_t *p = find(list[i]);
        if (!p || !(p->caps & MT_CAP_AI)) return "Pin misst nicht analog (A0…A15 = 54…69)";
        cap_pin[i] = list[i];
    }
    cap_n = n; cap_samples = samples; cap_ring = ring; cap_div = 1000 / rate; cap_phase = 0; cap_count = 0;
    cap_on = true;
    return NULL;
}

/** Zeilen (je cap_n Werte) im Bereich [a, b) umdrehen */
static void reverse_rows(uint32_t a, uint32_t b) {
    for (; a + 1 < b; a++, b--)
        for (uint8_t k = 0; k < cap_n; k++) { uint16_t t = cap[a * cap_n + k]; cap[a * cap_n + k] = cap[(b - 1) * cap_n + k]; cap[(b - 1) * cap_n + k] = t; }
}

static const uint16_t *captured(bool end, uint32_t *samples) {
    if (!cap_on) return NULL;
    bool full = !cap_ring && cap_count >= cap_samples;
    if (!full && !end) {
        if (cap_phase++ % cap_div == 0) {
            uint32_t row = cap_ring ? cap_count % cap_samples : cap_count;
            for (uint8_t k = 0; k < cap_n; k++) cap[row * cap_n + k] = adc(cap_pin[k]);
            cap_count++;
        }
        if (cap_ring || cap_count < cap_samples) return NULL;
    }
    cap_on = false;
    uint32_t kept = cap_count < cap_samples ? cap_count : cap_samples;
    if (cap_ring && cap_count > cap_samples) {   // älteste zuerst
        uint32_t start = cap_count % cap_samples;
        reverse_rows(0, start); reverse_rows(start, cap_samples); reverse_rows(0, cap_samples);
    }
    *samples = kept;
    return cap;
}

extern const mt_io_driver_t io_driver = {
    pins, sizeof pins / sizeof pins[0],
    6, 15, 1, 40000,
    configure, read_pin, write_pin, capture, captured,
    SERVO_TIMER,
};
