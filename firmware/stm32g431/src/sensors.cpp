// MatPerfekt – Sensoren an I2C und 1-Wire für den STM32G431 (mt_sensor_driver_t, Abfrage in common/mt_sensor.c).
//
// I2C1 an PA15 (SCL) / PB7 (SDA) auf beiden Boards, I2C2 (Grove) an PC4 (SCL) / PA8 (SDA) nur am HSOS MiniG431: beide
// mit dem I2C-Treiber von rto5s, 100 kHz, abgefragt (polled). 1-Wire an einem beliebigen Ein-/Ausgangs-Pin (Standard PB10)
// als Open-Drain, die Zeitschlitze am Zyklenzähler (Maxim AN126, Standardgeschwindigkeit). Nur in den kurzen Abschnitten,
// in denen der Zeitpunkt zählt (ein Schlitz, das Fenster für den Presence-Puls), sind Interrupts gesperrt: höchstens 70 µs.
//
// Die Abfrage läuft im Thread „sensor“ (main.cpp, niedrigste Priorität): sensors::service(). Eingerichtet wird aus dem
// Regel-Thread (configure): Er hält die Abfrage an, wartet, bis ein laufender Schritt fertig ist, und tauscht die Liste.
#include <cstddef>
#include <cstdint>
#include <span>

#include "board.hpp"
#include "io.hpp"
#include "mt_sensor.h"
#include "rtos/port/cortex_m/cycle_counter.hpp"
#include "rtos/port/stm32g4/gpio.hpp"
#include "rtos/port/stm32g4/i2c.hpp"
#include "sensors.hpp"

namespace {

namespace g4 = rtos::port::stm32g4;
namespace gpio = g4::gpio;
using gpio::Pin, gpio::GpioPort, gpio::Mode, gpio::Pull;
using Cycles = rtos::port::cortex_m::CycleCounter;

constexpr std::uint32_t cycles_per_us = board::clocks.sysclk_hz() / 1'000'000;
constexpr std::uint32_t timeout_us = 20'000;

using I2c1 = g4::I2cMaster<g4::I2cId::I2c1, {.kernel_hz = board::clocks.pclk1_hz(), .cpu_hz = board::clocks.sysclk_hz(), .bus_hz = 100'000}>;
#if defined(MP_BOARD_MINI)
using I2c2 = g4::I2cMaster<g4::I2cId::I2c2, {.kernel_hz = board::clocks.pclk1_hz(), .cpu_hz = board::clocks.sysclk_hz(), .bus_hz = 100'000}>;
constexpr std::uint8_t n_buses = 2;
#else
constexpr std::uint8_t n_buses = 1;
#endif

struct Bus {
    Pin scl, sda;
    std::uint8_t af_scl, af_sda;
};
constexpr Bus buses[2] = {
    {{GpioPort::A, 15}, {GpioPort::B, 7}, static_cast<std::uint8_t>(gpio::function_af({GpioPort::A, 15}, g4::gpio::Signal::I2C1_SCL)),
     static_cast<std::uint8_t>(gpio::function_af({GpioPort::B, 7}, g4::gpio::Signal::I2C1_SDA))},
    {{GpioPort::C, 4}, {GpioPort::A, 8}, static_cast<std::uint8_t>(gpio::function_af({GpioPort::C, 4}, g4::gpio::Signal::I2C2_SCL)),
     static_cast<std::uint8_t>(gpio::function_af({GpioPort::A, 8}, g4::gpio::Signal::I2C2_SDA))},
};
static_assert(buses[0].af_scl == 4 && buses[0].af_sda == 4 && buses[1].af_scl == 4 && buses[1].af_sda == 4);

constexpr std::uint8_t number(Pin p) { return static_cast<std::uint8_t>(static_cast<unsigned>(p.port) * 16 + p.number); }

/// Pin als Open-Drain (RM0440 GPIOx_MODER/OTYPER/PUPDR/AFRx), mit internem Pull-up zusätzlich zum externen
void open_drain(Pin p, Mode mode, std::uint8_t af = 0) {
    using namespace rtos::port::stm32::gpio::detail;
    const unsigned n = p.number, two = 2 * n, four = 4 * (n % 8);
    if (mode == Mode::Alternate) {
        merge<gpio::hw>(p.port, n < 8 ? afrl : afrh, 0xFu << four, static_cast<std::uint32_t>(af) << four);
    }
    gpio::write(p, true);
    merge<gpio::hw>(p.port, otyper, 1u << n, 1u << n);
    merge<gpio::hw>(p.port, pupdr, 3u << two, static_cast<std::uint32_t>(Pull::Up) << two);
    merge<gpio::hw>(p.port, moder, 3u << two, static_cast<std::uint32_t>(mode) << two);
}
/// Zurück in den Ruhezustand des IO-Treibers: analog, ohne Pull, Push-Pull
void release(Pin p) {
    using namespace rtos::port::stm32::gpio::detail;
    const unsigned n = p.number;
    merge<gpio::hw>(p.port, otyper, 1u << n, 0);
    merge<gpio::hw>(p.port, pupdr, 3u << (2 * n), 0);
    merge<gpio::hw>(p.port, moder, 3u << (2 * n), 3u << (2 * n));
}

void wait_us(std::uint32_t start, std::uint32_t us) {
    while (Cycles::now() - start < us * cycles_per_us) {
    }
}

/// Ein hängender Slave hält SDA auf low: neun Takte an SCL, dann ein Stopp (NXP UM10204, 3.1.16)
void clear_bus(const Bus& b) {
    open_drain(b.scl, Mode::Output);
    open_drain(b.sda, Mode::Output);
    for (int i = 0; i < 9 && !gpio::read(b.sda); ++i) {
        gpio::write(b.scl, false);
        wait_us(Cycles::now(), 5);
        gpio::write(b.scl, true);
        wait_us(Cycles::now(), 5);
    }
    gpio::write(b.sda, false);
    wait_us(Cycles::now(), 5);
    gpio::write(b.sda, true);  // Stopp: SDA steigt, während SCL high ist
    wait_us(Cycles::now(), 5);
}

// ---- Bus-Funktionen für mt_sensor.c -------------------------------------------------------------------------------
int i2c(std::uint8_t bus, std::uint8_t addr, const std::uint8_t* tx, std::uint8_t ntx, std::uint8_t* rx, std::uint8_t nrx) {
    const auto t = std::as_bytes(std::span(tx, ntx));
    const auto r = std::as_writable_bytes(std::span(rx, nrx));
    g4::I2cResult res;
    if (bus == 1) {
        res = I2c1::write_read(addr, t, r, timeout_us);
        if (res != g4::I2cResult::Ok && res != g4::I2cResult::Nack) {
            I2c1::recover();
        }
    } else {
#if defined(MP_BOARD_MINI)
        res = I2c2::write_read(addr, t, r, timeout_us);
        if (res != g4::I2cResult::Ok && res != g4::I2cResult::Nack) {
            I2c2::recover();
        }
#else
        return 2;
#endif
    }
    return res == g4::I2cResult::Ok ? 0 : res == g4::I2cResult::Nack ? 1 : 2;
}

Pin ow_pin(std::uint8_t number) { return {static_cast<GpioPort>(number / 16), static_cast<std::uint8_t>(number % 16)}; }

std::uint32_t irq_off() {
    std::uint32_t primask;
    __asm volatile("mrs %0, primask\n cpsid i" : "=r"(primask)::"memory");
    return primask;
}
void irq_restore(std::uint32_t primask) { __asm volatile("msr primask, %0" ::"r"(primask) : "memory"); }

/// Reset: 480 µs low, dann innerhalb von 60…240 µs der Presence-Puls des Geräts
bool ow_reset(std::uint8_t number) {
    const Pin p = ow_pin(number);
    if (!gpio::read(p)) {
        return false;  // Leitung hängt auf low (kein Pull-up, Kurzschluss)
    }
    gpio::write(p, false);
    wait_us(Cycles::now(), 480);
    const std::uint32_t s = irq_off();
    gpio::write(p, true);
    const std::uint32_t t0 = Cycles::now();
    wait_us(t0, 70);
    const bool present = !gpio::read(p);
    irq_restore(s);
    wait_us(t0, 410);
    return present && gpio::read(p);
}

/// Ein Zeitschlitz von 70 µs: 0 schreiben = 60 µs low; 1 schreiben/lesen = 2 µs low, bei 12 µs abtasten
std::uint8_t ow_bit(std::uint8_t number, std::uint8_t bit) {
    const Pin p = ow_pin(number);
    const std::uint32_t s = irq_off();
    const std::uint32_t t0 = Cycles::now();
    gpio::write(p, false);
    wait_us(t0, bit ? 2 : 60);
    gpio::write(p, true);
    wait_us(t0, 12);
    const std::uint8_t level = gpio::read(p) ? 1 : 0;
    irq_restore(s);
    wait_us(t0, 70);
    return bit ? level : 0;
}

std::uint32_t (*clock_ms)();
void (*sleep_ms)(std::uint32_t);
std::uint32_t millis() { return clock_ms(); }

const mt_sensor_bus_t sensor_bus = {i2c, ow_reset, ow_bit, millis};

// ---- Einrichten ---------------------------------------------------------------------------------------------------
volatile bool run, busy;
std::uint8_t used_buses;                  // Bit 0: I2C1, Bit 1: I2C2
mt_sensor_cfg_t ow_list[MT_MAX_SENSORS];  // belegte 1-Wire-Pins
std::uint8_t n_ow;

bool board_pin(std::uint8_t n) {
    for (const auto& d : board::pins) {
        if (d.number() == n) {
            return (d.caps & (MT_CAP_DI | MT_CAP_DO)) == (MT_CAP_DI | MT_CAP_DO) && !d.output_only;
        }
    }
    return false;
}

void stop() {
    run = false;
    while (busy) {
        sleep_ms(1);
    }
    for (std::uint8_t b = 0; b < 2; ++b) {
        if (used_buses & (1u << b)) {
            release(buses[b].scl);
            release(buses[b].sda);
        }
    }
    for (std::uint8_t i = 0; i < n_ow; ++i) {
        release(ow_pin(ow_list[i].bus));
    }
    used_buses = 0;
    n_ow = 0;
    mt_sensor_start(nullptr, 0);
}

const char* configure(const mt_sensor_cfg_t* list, std::uint8_t n) {
    stop();
    if (n == 0) {
        return nullptr;
    }
    if (const char* e = mt_sensor_check(list, n)) {
        return e;
    }
    std::uint8_t want = 0;
    for (std::uint8_t i = 0; i < n; ++i) {
        if (list[i].chip != MT_CHIP_DS18B20) {
            if (list[i].bus > n_buses) {
                return "I2C2 (Grove) gibt es nur am HSOS MiniG431";
            }
            want |= static_cast<std::uint8_t>(1u << (list[i].bus - 1));
        }
    }
    for (std::uint8_t b = 0; b < 2; ++b) {
        if ((want & (1u << b)) && (io::pin_used(number(buses[b].scl)) || io::pin_used(number(buses[b].sda)))) {
            return b ? "Pins von I2C2 (PC4, PA8) sind als Ein- oder Ausgang belegt" : "Pins von I2C1 (PA15, PB7) sind als Ein- oder Ausgang belegt";
        }
    }
    for (std::uint8_t i = 0; i < n; ++i) {
        if (list[i].chip != MT_CHIP_DS18B20) {
            continue;
        }
        const std::uint8_t pin = list[i].bus;
        if (!board_pin(pin)) {
            return "DS18B20: Dieser Pin kann kein 1-Wire";
        }
        if (io::pin_used(pin)) {
            return "DS18B20: Pin ist als Ein- oder Ausgang belegt";
        }
        for (std::uint8_t b = 0; b < 2; ++b) {
            if ((want & (1u << b)) && (pin == number(buses[b].scl) || pin == number(buses[b].sda))) {
                return "DS18B20: Pin gehört zu einem I2C-Bus, der gerade benutzt wird";
            }
        }
    }
    // Pins übernehmen
    for (std::uint8_t b = 0; b < n_buses; ++b) {
        if (!(want & (1u << b))) {
            continue;
        }
        clear_bus(buses[b]);
        open_drain(buses[b].scl, Mode::Alternate, buses[b].af_scl);
        open_drain(buses[b].sda, Mode::Alternate, buses[b].af_sda);
        if (b == 0) {
            I2c1::init();
        }
#if defined(MP_BOARD_MINI)
        else {
            I2c2::init();
        }
#endif
    }
    used_buses = want;
    for (std::uint8_t i = 0; i < n; ++i) {
        if (list[i].chip == MT_CHIP_DS18B20) {
            open_drain(ow_pin(list[i].bus), Mode::Output);
            ow_list[n_ow++] = list[i];
        }
    }
    mt_sensor_start(list, n);
    run = true;
    return nullptr;
}

}  // namespace

namespace sensors {

void init(std::uint32_t (*millis_fn)(), void (*sleep_fn)(std::uint32_t)) noexcept {
    clock_ms = millis_fn;
    sleep_ms = sleep_fn;
    mt_sensor_init(&sensor_bus);
}

std::uint32_t service() noexcept {
    busy = true;
    std::uint32_t ms = 20;
    if (run) {
        ms = mt_sensor_service();
    }
    busy = false;
    return ms;
}

}  // namespace sensors

extern "C" const mt_sensor_driver_t sensor_driver = {configure, mt_sensor_read, mt_sensor_fresh};
