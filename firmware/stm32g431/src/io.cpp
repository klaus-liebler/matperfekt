// MatPerfekt – Ein- und Ausgänge des STM32G431 für das Protokoll (mt_io_driver_t, common/mt_protocol.h): GPIO,
// ADC1/ADC2 (12 Bit, einzeln gewandelt), PWM und Servos über die Timer. Welche Pins was können, steht in board.hpp.
//
// Die Pins wechseln ihre Funktion zur Laufzeit (IO_CONFIG, MODEL_RUN), die PWM-Frequenz kommt vom Browser. Darum
// schreibt dieser Treiber Modus, Pull und Alternate Function der Pins selbst (über den GPIO-Kern von rto5s) und den
// Vorteiler der Timer (PSC); alles andere machen die Treiber von rto5s. AF-Nummern, ADC-Kanäle und Timer-Kanäle hat
// board.hpp beim Übersetzen aus ST's Pin-Datenbank geholt.
//
// Ohne Funktion stehen die Pins auf analog (Reset-Zustand, kein Querstrom), Pins vor einem Treiberbaustein auf low.
// Ein Inkrementalgeber, ein Pulszähler oder eine RGB-LED fehlen noch (siehe firmware/README.md).
#include <cstdint>
#include <cstdlib>
#include <cstring>

#include "board.hpp"
#include "io.hpp"
#include "mt_protocol.h"
#include "rtos/port/cortex_m/registers.hpp"
#include "rtos/port/stm32g4/adc.hpp"
#include "rtos/port/stm32g4/rcc.hpp"
#include "rtos/port/stm32g4/timer.hpp"

namespace {

namespace g4 = rtos::port::stm32g4;
namespace gpio = g4::gpio;
using gpio::Mode, gpio::Pull;

// ---- Pins ------------------------------------------------------------------------------------------------------
constexpr std::size_t n_pins = board::pins.size();

constexpr auto pin_table = [] {
    std::array<mt_pin_t, n_pins> t{};
    for (std::size_t i = 0; i < n_pins; ++i) {
        t[i] = {board::pins[i].number(), board::pins[i].caps,
                board::pins[i].pwm.timer != 0 ? board::pins[i].pwm.timer : static_cast<std::uint8_t>(MT_PWM_FREE)};
    }
    return t;
}();

const board::PinDef* find(std::uint8_t number) {
    for (const auto& d : board::pins) {
        if (d.number() == number) {
            return &d;
        }
    }
    return nullptr;
}

/// Modus, Pull und Alternate Function eines Pins (RM0440 GPIOx_MODER/OTYPER/PUPDR/AFRx: der GPIO-Kern von rto5s).
/// Erst AF und Pull, dann der Modus: kein Zwischenzustand am Pin.
void set_pin(gpio::Pin p, Mode mode, Pull pull = Pull::None, std::uint8_t af = 0) {
    using namespace rtos::port::stm32::gpio::detail;
    const unsigned n = p.number, two = 2 * n, four = 4 * (n % 8);
    if (mode == Mode::Alternate) {
        merge<gpio::hw>(p.port, n < 8 ? afrl : afrh, 0xFu << four, static_cast<std::uint32_t>(af) << four);
    }
    merge<gpio::hw>(p.port, otyper, 1u << n, 0);
    merge<gpio::hw>(p.port, pupdr, 3u << two, static_cast<std::uint32_t>(pull) << two);
    merge<gpio::hw>(p.port, moder, 3u << two, static_cast<std::uint32_t>(mode) << two);
}

void idle(const board::PinDef& d) {
    if (d.output_only) {
        gpio::write(d.pin, false);
        set_pin(d.pin, Mode::Output);
    } else {
        set_pin(d.pin, Mode::Analog);
    }
}

// ---- ADC: ein Kanal nach dem anderen, umgeschaltet über SQR1 --------------------------------------------------
// rto5s' Adc wandelt einen festen Kanal (Template-Argument); hier wird der Kanal je Messung in SQR1 (RM0440, Offset 0x30)
// gewählt, die Abtastzeit in SMPR1/SMPR2 (0x14/0x18). 47,5 ADC-Takte: genug für Quellen bis etwa 10 kΩ.
constexpr g4::AdcSample sample_time = g4::AdcSample::Cycles47_5;

template <g4::AdcId Id>
struct AdcUnit {
    using Adc = g4::Adc<Id, {.kernel_hz = board::clocks.sysclk_hz(), .cpu_hz = board::clocks.sysclk_hz(), .channel = 1,
                             .sample = sample_time}>;
    static constexpr std::uintptr_t base = g4::adc_hw(Id).base;
    using SMPR1 = rtos::port::cortex_m::Reg<base + 0x14>;
    using SMPR2 = rtos::port::cortex_m::Reg<base + 0x18>;
    using SQR1 = rtos::port::cortex_m::Reg<base + 0x30>;
    static inline bool ready = false;

    static bool init() {
        if (!ready) {
            ready = Adc::init();
        }
        return ready;
    }
    static std::uint16_t read(std::uint8_t ch) {
        const unsigned shift = 3u * (ch % 10u), smp = static_cast<unsigned>(sample_time) << shift;
        if (ch < 10) {
            SMPR1::write((SMPR1::read() & ~(7u << shift)) | smp);
        } else {
            SMPR2::write((SMPR2::read() & ~(7u << shift)) | smp);
        }
        SQR1::write(static_cast<std::uint32_t>(ch) << 6);  // L = 0: eine Wandlung, SQ1 = ch
        std::uint16_t v = 0;
        (void)Adc::convert(v);
        return v;
    }
};
using Adc1 = AdcUnit<g4::AdcId::Adc1>;
using Adc2 = AdcUnit<g4::AdcId::Adc2>;

bool adc_init(const board::PinDef& d) { return d.adc.adc == 1 ? Adc1::init() : Adc2::init(); }
std::uint16_t adc_read(const board::PinDef& d) { return d.adc.adc == 1 ? Adc1::read(d.adc.channel) : Adc2::read(d.adc.channel); }

// ---- Timer: PWM mit 12 Bit und Servos ---------------------------------------------------------------------------
// Je Timer eine Frequenz (die PWM-Gruppe im Protokoll = Nummer des Timers). Zähltakt 170 MHz / (PSC + 1); die Periode
// bleibt unter 65536 Takten, damit CCR = Periode (dauernd an) in die 16-Bit-Register passt.
struct TimerOps {
    std::uint8_t number;
    std::uint32_t kernel_hz;
    void (*init)();
    void (*timebase)(std::uint32_t psc, std::uint32_t period);
    std::uint32_t (*period)();
    void (*pwm)(unsigned ch);
    void (*compare)(unsigned ch, std::uint32_t value);
    void (*stop)();
};

template <g4::TimerId Id, std::uint8_t Number, std::uint32_t KernelHz>
constexpr TimerOps timer_ops() {
    using T = g4::Timer<Id, {.kernel_hz = KernelHz, .tick_hz = KernelHz}>;
    constexpr unsigned channels = g4::timer_hw(Id).channels;
    return {
        Number, KernelHz, [] { T::init(); },
        [](std::uint32_t psc, std::uint32_t period) {
            rtos::port::cortex_m::Reg<T::base + 0x28>::write(psc);  // TIMx_PSC (RM0440)
            T::set_period(period);
            T::generate_update();  // PSC und ARR sofort
            T::start();
        },
        [] { return T::period(); },
        [](unsigned ch) {
            if (ch == 1) T::template configure_pwm<1>();
            if constexpr (channels >= 2) { if (ch == 2) T::template configure_pwm<2>(); }
            if constexpr (channels >= 3) { if (ch == 3) T::template configure_pwm<3>(); }
            if constexpr (channels >= 4) { if (ch == 4) T::template configure_pwm<4>(); }
        },
        [](unsigned ch, std::uint32_t v) {
            if (ch == 1) T::template set_compare<1>(v);
            if constexpr (channels >= 2) { if (ch == 2) T::template set_compare<2>(v); }
            if constexpr (channels >= 3) { if (ch == 3) T::template set_compare<3>(v); }
            if constexpr (channels >= 4) { if (ch == 4) T::template set_compare<4>(v); }
        },
        [] { T::stop(); },
    };
}

constexpr std::uint32_t apb1 = board::clocks.timer1_hz(), apb2 = board::clocks.timer2_hz();
constexpr std::array timers{
    timer_ops<g4::TimerId::Tim1, 1, apb2>(),   timer_ops<g4::TimerId::Tim2, 2, apb1>(),
    timer_ops<g4::TimerId::Tim3, 3, apb1>(),   timer_ops<g4::TimerId::Tim4, 4, apb1>(),
    timer_ops<g4::TimerId::Tim8, 8, apb2>(),   timer_ops<g4::TimerId::Tim15, 15, apb2>(),
    timer_ops<g4::TimerId::Tim16, 16, apb2>(), timer_ops<g4::TimerId::Tim17, 17, apb2>(),
};
/// Belegung eines Timers: 0 frei, sonst PWM-Frequenz in Hz, SERVO für 50 Hz mit 1-µs-Takt
constexpr std::uint32_t servo_key = 0xFFFF'FFFFu;
std::array<std::uint32_t, timers.size()> timer_use{};

consteval bool all_timers_known() {
    for (const auto& d : board::pins) {
        bool known = d.pwm.timer == 0;
        for (const auto& t : timers) {
            known = known || t.number == d.pwm.timer;
        }
        if (!known) {
            return false;
        }
    }
    return true;
}
static_assert(all_timers_known(), "board.hpp nutzt einen Timer, den io.cpp nicht kennt");

std::size_t timer_index(std::uint8_t number) {
    for (std::size_t i = 0; i < timers.size(); ++i) {
        if (timers[i].number == number) {
            return i;
        }
    }
    return 0;
}

/// Timer `k` auf PWM mit freq Hz (bzw. Servo) einrichten, falls frei; false: läuft schon mit anderer Frequenz
const char* timer_claim(std::size_t k, std::uint32_t key) {
    if (timer_use[k] == key) {
        return nullptr;
    }
    if (timer_use[k] != 0) {
        return key == servo_key || timer_use[k] == servo_key ? "Servo und PWM-Ausgang am selben Timer: Pins dieser Gruppe haben dieselbe Frequenz"
                                                              : "Pins am selben Timer brauchen dieselbe PWM-Frequenz";
    }
    const TimerOps& t = timers[k];
    t.init();
    if (key == servo_key) {
        t.timebase(t.kernel_hz / 1'000'000 - 1, 20'000);  // 1 µs je Takt, 20 ms Periode
    } else {
        const std::uint32_t total = (t.kernel_hz + key / 2) / key;  // Takte je Periode ohne Vorteiler
        const std::uint32_t psc = (total - 1) / 65'535;
        const std::uint32_t period = (total + psc / 2) / (psc + 1);
        t.timebase(psc, period);
    }
    timer_use[k] = key;
    return nullptr;
}

// ---- Konfiguration ----------------------------------------------------------------------------------------------
constexpr std::uint32_t pwm_min_hz = 1, pwm_max_hz = 40'000;  // 40 kHz: noch 4250 Schritte

struct Slot {
    const board::PinDef* def;
    std::uint8_t mode;
    std::uint32_t conf;  // Servo: Pulsbreiten (mt_servo_us)
};
Slot conf[MT_MAX_IO];
std::uint8_t n_conf;

void release() {
    for (std::uint8_t i = 0; i < n_conf; ++i) {
        idle(*conf[i].def);
    }
    for (std::size_t k = 0; k < timers.size(); ++k) {
        if (timer_use[k] != 0) {
            timers[k].stop();
            timer_use[k] = 0;
        }
    }
    n_conf = 0;
}

const char* setup(const mt_io_t* list, std::uint8_t n) {
    static constexpr std::uint8_t need[] = {0, MT_CAP_DI, MT_CAP_DO, MT_CAP_AI, MT_CAP_PWM, MT_CAP_DI, MT_CAP_DI,
                                            MT_CAP_RGB, MT_CAP_RGB, MT_CAP_RGB, MT_CAP_ENC, MT_CAP_ENC, MT_CAP_SERVO,
                                            MT_CAP_CNT};
    if (n > MT_MAX_IO) {
        return "Zu viele Pins";
    }
    for (std::uint8_t i = 0; i < n; ++i) {
        const board::PinDef* d = find(list[i].pin);
        if (d == nullptr) {
            return "Pin gibt es nicht";
        }
        const std::uint8_t mode = list[i].mode;
        if (mode >= sizeof need || (d->caps & need[mode]) == 0) {
            return "Pin kann diese Funktion nicht";
        }
        for (std::uint8_t k = 0; k < i; ++k) {
            if (list[k].pin == list[i].pin) {
                return "Pin doppelt belegt";
            }
        }
        conf[i] = {d, mode, list[i].freq_hz};
        n_conf = static_cast<std::uint8_t>(i + 1);
        switch (mode) {
            case MT_IO_DO:
                gpio::write(d->pin, false);
                set_pin(d->pin, Mode::Output);
                break;
            case MT_IO_AI:
                set_pin(d->pin, Mode::Analog);
                if (!adc_init(*d)) {
                    return "ADC startet nicht";
                }
                break;
            case MT_IO_PWM:
            case MT_IO_SERVO: {
                const bool servo = mode == MT_IO_SERVO;
                if (servo) {
                    const std::uint32_t lo = list[i].freq_hz & 0xFFFF, hi = list[i].freq_hz >> 16;
                    if (lo < 400 || lo > 2600 || hi < 400 || hi > 2600) {
                        return "Servo: Pulsbreiten zwischen 400 und 2600 µs";
                    }
                } else if (list[i].freq_hz < pwm_min_hz || list[i].freq_hz > pwm_max_hz) {
                    return "PWM-Frequenz zwischen 1 und 40000 Hz";
                }
                const std::size_t k = timer_index(d->pwm.timer);
                if (const char* e = timer_claim(k, servo ? servo_key : list[i].freq_hz)) {
                    return e;
                }
                timers[k].pwm(d->pwm.channel);
                timers[k].compare(d->pwm.channel, 0);
                set_pin(d->pin, Mode::Alternate, Pull::None, d->pwm.af);
                break;
            }
            default:  // digitale Eingänge
                set_pin(d->pin, Mode::Input, mode == MT_IO_DI_PULLUP ? Pull::Up : mode == MT_IO_DI_PULLDOWN ? Pull::Down : Pull::None);
        }
    }
    return nullptr;
}

const char* configure(const mt_io_t* list, std::uint8_t n) {
    release();
    const char* error = setup(list, n);
    if (error != nullptr) {
        release();
    }
    return error;
}

std::uint16_t read_pin(std::uint8_t i) {
    const Slot& s = conf[i];
    return s.mode == MT_IO_AI ? adc_read(*s.def) : gpio::read(s.def->pin) ? 1 : 0;
}

void write_pin(std::uint8_t i, std::uint16_t v) {
    const Slot& s = conf[i];
    if (s.mode == MT_IO_DO) {
        gpio::write(s.def->pin, v != 0);
        return;
    }
    const TimerOps& t = timers[timer_index(s.def->pwm.timer)];
    if (s.mode == MT_IO_SERVO) {  // Takt 1 µs; MT_SERVO_OFF: keine Pulse
        t.compare(s.def->pwm.channel, v == MT_SERVO_OFF ? 0 : mt_servo_us(s.conf, v));
        return;
    }
    if (s.mode == MT_IO_PWM) {  // 0 … 4095, 4095 = dauernd an (CCR = Periode)
        const std::uint32_t period = t.period();
        t.compare(s.def->pwm.channel, v >= 4095 ? period : static_cast<std::uint32_t>((std::uint64_t{v} * period + 2047) / 4095));
    }
}

// ---- Aufzeichnen: im Takt der Regelschleife (1 kHz), wie beim Arduino Mega ---------------------------------------
// Der Speicher kommt aus dem Heap (heap.cpp), den sich das Aufzeichnen mit geladenen Modellen teilt.
constexpr std::uint32_t cap_max = MP_CAPTURE_VALUES;
std::uint16_t* cap;
const board::PinDef* cap_def[8];
std::uint8_t cap_n;
std::uint16_t cap_div, cap_phase;
std::uint32_t cap_samples, cap_count;
bool cap_ring, cap_on;

const char* capture(const std::uint8_t* list, std::uint8_t n, std::uint32_t rate, std::uint32_t samples, bool ring) {
    cap_on = false;
    std::free(cap);
    cap = nullptr;
    if (n == 0) {
        return nullptr;
    }
    if (n > 8) {
        return "Höchstens 8 analoge Eingänge";
    }
    if (rate == 0 || rate > 1000 || 1000 % rate != 0) {
        return "Abtastrate muss 1000 Hz geteilt durch eine ganze Zahl sein (1000, 500, 250, 200, 100 …)";
    }
    if (ring && samples < 2) {
        return "Ringpuffer: mindestens 2 Werte je Pin";
    }
    if (samples == 0 || samples > cap_max / n) {
        return "Zu viele Messwerte für den Speicher des Geräts";
    }
    for (std::uint8_t i = 0; i < n; ++i) {
        const board::PinDef* d = find(list[i]);
        if (d == nullptr || (d->caps & MT_CAP_AI) == 0) {
            return "Pin misst nicht analog";
        }
        set_pin(d->pin, Mode::Analog);
        if (!adc_init(*d)) {
            return "ADC startet nicht";
        }
        cap_def[i] = d;
    }
    cap = static_cast<std::uint16_t*>(std::malloc(samples * n * sizeof *cap));
    if (cap == nullptr) {
        return "Zu wenig Speicher für so viele Messwerte";
    }
    cap_n = n;
    cap_samples = samples;
    cap_ring = ring;
    cap_div = static_cast<std::uint16_t>(1000 / rate);
    cap_phase = 0;
    cap_count = 0;
    cap_on = true;
    return nullptr;
}

/** Zeilen (je cap_n Werte) im Bereich [a, b) umdrehen */
void reverse_rows(std::uint32_t a, std::uint32_t b) {
    for (; a + 1 < b; a++, b--) {
        for (std::uint8_t k = 0; k < cap_n; k++) {
            const std::uint16_t t = cap[a * cap_n + k];
            cap[a * cap_n + k] = cap[(b - 1) * cap_n + k];
            cap[(b - 1) * cap_n + k] = t;
        }
    }
}

const std::uint16_t* captured(bool end, std::uint32_t* samples) {
    if (!cap_on) {
        return nullptr;
    }
    const bool full = !cap_ring && cap_count >= cap_samples;
    if (!full && !end) {
        if (cap_phase++ % cap_div == 0) {
            const std::uint32_t row = cap_ring ? cap_count % cap_samples : cap_count;
            for (std::uint8_t k = 0; k < cap_n; k++) {
                cap[row * cap_n + k] = adc_read(*cap_def[k]);
            }
            cap_count++;
        }
        if (cap_ring || cap_count < cap_samples) {
            return nullptr;
        }
    }
    cap_on = false;
    const std::uint32_t kept = cap_count < cap_samples ? cap_count : cap_samples;
    if (cap_ring && cap_count > cap_samples) {  // älteste zuerst
        const std::uint32_t start = cap_count % cap_samples;
        reverse_rows(0, start);
        reverse_rows(start, cap_samples);
        reverse_rows(0, cap_samples);
    }
    *samples = kept;
    return cap;
}

}  // namespace

void board::init() noexcept {
    g4::rcc::configure_clocks<clocks>();
    for (GpioPort p : {GpioPort::A, GpioPort::B, GpioPort::C, GpioPort::F}) {
        g4::rcc::enable(p);
    }
#if defined(MP_BOARD_MINI)
    // Datenleitung der RGB-LEDs (PC6) auf low: offen schaltet der 74AHCT125 Zufallsmuster auf die LEDs
    gpio::write({GpioPort::C, 6}, false);
    set_pin({GpioPort::C, 6}, Mode::Output);
#else
    // PB4/PB6 als normale Pins: die Dead-Battery-Pull-downs der UCPD (Rd, Reset-Zustand) abschalten (PWR_CR3.UCPD1_DBDIS).
    // Das HSOS_MiniG431 braucht sie: Seine USB-PD-Buchse bekommt damit ohne Firmware 5 V.
    g4::pwr::enable_clock();
    g4::pwr::CR3::write(g4::pwr::CR3::read() | (1u << g4::pwr::cr3_ucpd1_dbdis_bit));
#endif
    for (const auto& d : pins) {
        idle(d);
    }
}

namespace io {

void adc_taken() noexcept {
    Adc1::ready = false;
    Adc2::ready = false;
}

void set_analog(gpio::Pin p) noexcept { set_pin(p, Mode::Analog); }

bool pin_used(std::uint8_t number) noexcept {
    for (std::uint8_t i = 0; i < n_conf; ++i) {
        if (conf[i].def->number() == number) {
            return true;
        }
    }
    return false;
}

}  // namespace io

extern "C" const mt_io_driver_t io_driver = {
    .pins = pin_table.data(),
    .n_pins = static_cast<std::uint8_t>(n_pins),
    .pwm_timers = board::timer_count(board::pins),
    .pwm_channels = board::pwm_count(board::pins),
    .pwm_min_hz = pwm_min_hz,
    .pwm_max_hz = pwm_max_hz,
    .configure = configure,
    .read = read_pin,
    .write = write_pin,
    .capture = capture,
    .captured = captured,
    .servo_group = 0,  // Servos belegen den Timer ihres Pins (50 Hz), wie eine PWM-Frequenz
};
