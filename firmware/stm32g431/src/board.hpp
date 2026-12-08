// MatPerfekt – Boards mit STM32G431CBU6 (UFQFPN48): Takt und Pinliste je Board.
//
// Pinnummer im Protokoll (docs/protocol.md, ein Byte): Port · 16 + Nummer, also PA0 = 0, PB0 = 16, PC0 = 32,
// PF0 = 80. web/src/engine/boards.ts hat dieselben Tabellen, test/boards.test.ts vergleicht sie mit dieser Datei.
//
// Jeder Eintrag nennt die Timer- und ADC-Funktion mit ihrem Signalnamen aus ST's Pin-Datenbank (rto5s
// pin_functions.hpp). Die Tabelle wird beim Übersetzen geprüft: Hat der Pin die Funktion im Gehäuse nicht, liegt ein
// Pin doppelt in der Liste oder nutzen zwei Pins denselben Timer-Kanal, übersetzt die Firmware nicht.
//
// Takt: PLL aus HSI16 (170 MHz), USB aus HSI48, nachgeführt von der CRS am Start-of-Frame des Rechners. So hängt
// nichts von einem Quarz ab: Das HSOS_MiniG431 hat keinen (PF0/PF1 gehen an die Stiftleiste), das WeAct-Board hat
// einen 8-MHz-Quarz an PF0/PF1, der hier nicht gebraucht wird.
#pragma once

#include <array>
#include <cstddef>
#include <cstdint>

#include "mt_protocol.h"
#include "rtos/port/stm32g4/clocks.hpp"
#include "rtos/port/stm32g4/gpio.hpp"
#include "rtos/port/stm32g4/timer.hpp"

namespace board {

namespace g4 = rtos::port::stm32g4;
using g4::gpio::GpioPort, g4::gpio::Pin, g4::gpio::Signal;

/// HSI16 / 4 = 4 MHz, · 85 = 340 MHz VCO, R / 2 = 170 MHz (Range 1 Boost, 4 Wartezyklen); HSI48 für USB
inline constexpr g4::rcc::ClockTree clocks{.pll = {.m = 4, .n = 85, .r = 2}, .hsi48 = true};
static_assert(clocks.sysclk_hz() == 170'000'000 && clocks.timer1_hz() == 170'000'000 && clocks.timer2_hz() == 170'000'000);

/// PWM-Kanal eines Pins: Timer 0 = keiner
struct PwmChannel {
    std::uint8_t timer = 0, channel = 0, af = 0;
};
/// Analogeingang eines Pins: ADC 0 = keiner
struct AdcInput {
    std::uint8_t adc = 0, channel = 0;
};
struct PinDef {
    Pin pin;
    std::uint8_t caps;
    PwmChannel pwm;
    AdcInput adc;
    /// Nur Ausgang (Treiber dahinter, z. B. 74AHCT125 vor den Servos): ohne Funktion low statt hochohmig
    bool output_only = false;
    [[nodiscard]] constexpr std::uint8_t number() const noexcept {
        return static_cast<std::uint8_t>(static_cast<unsigned>(pin.port) * 16 + pin.number);
    }
};

void error_pin_has_no_such_timer_channel();  // nie definiert: Aufruf in consteval = Fehler beim Übersetzen
void error_pin_has_no_such_adc_input();

/// Ein Eintrag der Pinliste; die Signale werden in ST's Pin-Datenbank nachgeschlagen
consteval PinDef pin(GpioPort port, std::uint8_t n, std::uint8_t caps, Signal tim, std::uint8_t timer, std::uint8_t ch,
                     Signal adc, std::uint8_t adc_unit, std::uint8_t adc_ch, bool output_only = false) {
    const Pin p{port, n};
    PinDef d{.pin = p, .caps = caps, .pwm = {}, .adc = {}, .output_only = output_only};
    if (timer != 0) {
        const int af = g4::gpio::function_af(p, tim);
        if (af < 0 || af > 15) {
            error_pin_has_no_such_timer_channel();
        }
        d.pwm = {timer, ch, static_cast<std::uint8_t>(af)};
    }
    if (adc_unit != 0) {
        if (g4::gpio::function_af(p, adc) < 0) {
            error_pin_has_no_such_adc_input();
        }
        d.adc = {adc_unit, adc_ch};
    }
    return d;
}

// Signal, Timer und Kanal aus einem Namen: TIM(3, 2) ist Signal::TIM3_CH2 an Timer 3, Kanal 2
#define MP_TIM(t, c) Signal::TIM##t##_CH##c, t, c
#define MP_ADC(a, c) Signal::ADC##a##_IN##c, a, c
#define MP_NO_TIM Signal{}, 0, 0
#define MP_NO_ADC Signal{}, 0, 0

inline constexpr std::uint8_t DI = MT_CAP_DI, DO = MT_CAP_DO, AI = MT_CAP_AI, PWM = MT_CAP_PWM | MT_CAP_SERVO;
using enum GpioPort;

// ---- HSOS_MiniG431 (KiCad: HSOS_MiniG431.kicad_pcb) -----------------------------------------------------------
// Nicht dabei: PA2/PA3 (UART des Debuggers am STDC14), PA9/PA10 und PB4/PB6 (CC-Leitungen der USB-PD-Buchse),
// PA11/PA12 (USB), PA13/PA14 (SWD), PB8/PB9 (CAN mit Transceiver; PB8 ist auch BOOT0), PC6 (Datenleitung der drei
// RGB-LEDs, über 74AHCT125; bleibt low).
inline constexpr std::array mini_pins{
    pin(A, 0, DO | PWM, MP_TIM(2, 1), MP_NO_ADC, true),           // SERVO3, über 74AHCT125 auf 5 V
    pin(A, 1, DI | DO | AI | PWM, MP_TIM(2, 2), MP_ADC(1, 2)),
    pin(A, 4, DI | DO | AI, MP_NO_TIM, MP_ADC(2, 17)),
    pin(A, 5, DI | DO | AI, MP_NO_TIM, MP_ADC(2, 13)),
    pin(A, 6, DI | DO | AI | PWM, MP_TIM(3, 1), MP_ADC(2, 3)),     // Motor 1 FI (RZ7899)
    pin(A, 7, DI | DO | AI | PWM, MP_TIM(3, 2), MP_ADC(2, 4)),     // Motor 1 BI
    pin(A, 8, DI | DO | PWM, MP_TIM(1, 1), MP_NO_ADC),             // I2C2_SDA (Grove), Pull-up 2,2 kΩ
    pin(A, 15, DI | DO | PWM, MP_TIM(8, 1), MP_NO_ADC),            // I2C1_SCL, Pull-up 2,2 kΩ
    pin(B, 0, DI | DO | AI | PWM, MP_TIM(3, 3), MP_ADC(1, 15)),    // Motor 2 FI
    pin(B, 1, DI | DO | AI | PWM, MP_TIM(3, 4), MP_ADC(1, 12)),    // Motor 2 BI
    pin(B, 2, DI | DO | AI, MP_NO_TIM, MP_ADC(2, 12)),
    pin(B, 3, DI | DO, MP_NO_TIM, MP_NO_ADC),
    pin(B, 5, DI | DO | PWM, MP_TIM(17, 1), MP_NO_ADC),
    pin(B, 7, DI | DO | PWM, MP_TIM(4, 2), MP_NO_ADC),             // I2C1_SDA, Pull-up 2,2 kΩ
    pin(B, 10, DI | DO | PWM, MP_TIM(2, 3), MP_NO_ADC),            // 1-Wire, Pull-up 4,7 kΩ
    pin(B, 11, DI | AI, MP_NO_TIM, MP_ADC(1, 14)),                 // VM_SENSE: Motorspannung · 15 / 115
    pin(B, 12, DI | DO | AI, MP_NO_TIM, MP_ADC(1, 11)),
    pin(B, 13, DI | DO, MP_NO_TIM, MP_NO_ADC),
    pin(B, 14, DO | PWM, MP_TIM(15, 1), MP_NO_ADC, true),          // SERVO1, über 74AHCT125
    pin(B, 15, DO | PWM, MP_TIM(15, 2), MP_NO_ADC, true),          // SERVO2, über 74AHCT125
    pin(C, 4, DI | DO | AI, MP_NO_TIM, MP_ADC(2, 5)),              // I2C2_SCL (Grove), Pull-up 2,2 kΩ
    pin(C, 10, DI | DO, MP_NO_TIM, MP_NO_ADC),
    pin(C, 11, DI | DO, MP_NO_TIM, MP_NO_ADC),
    pin(C, 13, DI, MP_NO_TIM, MP_NO_ADC),                          // Taster USER: gedrückt = 1 (Pull-down 10 kΩ)
    pin(C, 14, DI | DO, MP_NO_TIM, MP_NO_ADC),
    pin(C, 15, DI | DO, MP_NO_TIM, MP_NO_ADC),
    pin(F, 0, DI | DO | AI, MP_NO_TIM, MP_ADC(1, 10)),
    pin(F, 1, DI | DO | AI, MP_NO_TIM, MP_ADC(2, 10)),
};

// ---- WeAct STM32G431 Core Board ------------------------------------------------------------------------------
// LED an PC6, Taster KEY an PC13, Taster BOOT0 an PB8 (lesbar), 8-MHz-Quarz an PF0/PF1, 32,768-kHz-Quarz an
// PC14/PC15 (aus dem CubeMX-Projekt des Boards; am Board noch nicht geprüft). Nicht dabei: die Quarzpins,
// PA11/PA12 (USB), PA13/PA14 (SWD). PB4/PB6 gehen erst, wenn die Firmware die Dead-Battery-Pull-downs der
// UCPD abschaltet (init()).
inline constexpr std::array weact_pins{
    pin(A, 0, DI | DO | AI | PWM, MP_TIM(2, 1), MP_ADC(1, 1)),
    pin(A, 1, DI | DO | AI | PWM, MP_TIM(2, 2), MP_ADC(1, 2)),
    pin(A, 2, DI | DO | AI | PWM, MP_TIM(15, 1), MP_ADC(1, 3)),
    pin(A, 3, DI | DO | AI | PWM, MP_TIM(15, 2), MP_ADC(1, 4)),
    pin(A, 4, DI | DO | AI, MP_NO_TIM, MP_ADC(2, 17)),
    pin(A, 5, DI | DO | AI, MP_NO_TIM, MP_ADC(2, 13)),
    pin(A, 6, DI | DO | AI | PWM, MP_TIM(3, 1), MP_ADC(2, 3)),
    pin(A, 7, DI | DO | AI | PWM, MP_TIM(3, 2), MP_ADC(2, 4)),
    pin(A, 8, DI | DO | PWM, MP_TIM(1, 1), MP_NO_ADC),
    pin(A, 9, DI | DO | PWM, MP_TIM(1, 2), MP_NO_ADC),
    pin(A, 10, DI | DO | PWM, MP_TIM(1, 3), MP_NO_ADC),
    pin(A, 15, DI | DO | PWM, MP_TIM(8, 1), MP_NO_ADC),
    pin(B, 0, DI | DO | AI | PWM, MP_TIM(3, 3), MP_ADC(1, 15)),
    pin(B, 1, DI | DO | AI | PWM, MP_TIM(3, 4), MP_ADC(1, 12)),
    pin(B, 2, DI | DO | AI, MP_NO_TIM, MP_ADC(2, 12)),
    pin(B, 3, DI | DO, MP_NO_TIM, MP_NO_ADC),
    pin(B, 4, DI | DO | PWM, MP_TIM(16, 1), MP_NO_ADC),
    pin(B, 5, DI | DO | PWM, MP_TIM(17, 1), MP_NO_ADC),
    pin(B, 6, DI | DO | PWM, MP_TIM(4, 1), MP_NO_ADC),
    pin(B, 7, DI | DO | PWM, MP_TIM(4, 2), MP_NO_ADC),
    pin(B, 8, DI, MP_NO_TIM, MP_NO_ADC),                           // Taster BOOT0
    pin(B, 9, DI | DO | PWM, MP_TIM(4, 4), MP_NO_ADC),
    pin(B, 10, DI | DO | PWM, MP_TIM(2, 3), MP_NO_ADC),
    pin(B, 11, DI | DO | AI | PWM, MP_TIM(2, 4), MP_ADC(1, 14)),
    pin(B, 12, DI | DO | AI, MP_NO_TIM, MP_ADC(1, 11)),
    pin(B, 13, DI | DO, MP_NO_TIM, MP_NO_ADC),
    pin(B, 14, DI | DO | AI, MP_NO_TIM, MP_ADC(1, 5)),
    pin(B, 15, DI | DO | AI, MP_NO_TIM, MP_ADC(2, 15)),
    pin(C, 4, DI | DO | AI, MP_NO_TIM, MP_ADC(2, 5)),
    pin(C, 6, DO, MP_NO_TIM, MP_NO_ADC),                           // LED
    pin(C, 10, DI | DO, MP_NO_TIM, MP_NO_ADC),
    pin(C, 11, DI | DO, MP_NO_TIM, MP_NO_ADC),
    pin(C, 13, DI, MP_NO_TIM, MP_NO_ADC),                          // Taster KEY
};

#undef MP_TIM
#undef MP_ADC
#undef MP_NO_TIM
#undef MP_NO_ADC

// ---- Prüfungen beim Übersetzen ----------------------------------------------------------------------------------
template <std::size_t N>
consteval bool distinct_pins(const std::array<PinDef, N>& t) {
    for (std::size_t i = 0; i < N; ++i) {
        for (std::size_t k = i + 1; k < N; ++k) {
            if (t[i].pin == t[k].pin) {
                return false;
            }
        }
    }
    return true;
}
/// Jeder Timer-Kanal an höchstens einem Pin, und PWM nur mit Kanal, AI nur mit ADC-Eingang
template <std::size_t N>
consteval bool consistent(const std::array<PinDef, N>& t) {
    for (std::size_t i = 0; i < N; ++i) {
        if (((t[i].caps & MT_CAP_PWM) != 0) != (t[i].pwm.timer != 0) || ((t[i].caps & MT_CAP_AI) != 0) != (t[i].adc.adc != 0)) {
            return false;
        }
        for (std::size_t k = i + 1; k < N; ++k) {
            if (t[i].pwm.timer != 0 && t[i].pwm.timer == t[k].pwm.timer && t[i].pwm.channel == t[k].pwm.channel) {
                return false;
            }
        }
    }
    return true;
}
/// Zahl der verschiedenen Timer (= PWM-Frequenzen gleichzeitig)
template <std::size_t N>
consteval std::uint8_t timer_count(const std::array<PinDef, N>& t) {
    std::uint8_t n = 0;
    for (std::size_t i = 0; i < N; ++i) {
        bool first = t[i].pwm.timer != 0;
        for (std::size_t k = 0; k < i && first; ++k) {
            first = t[k].pwm.timer != t[i].pwm.timer;
        }
        n += first ? 1 : 0;
    }
    return n;
}
template <std::size_t N>
consteval std::uint8_t pwm_count(const std::array<PinDef, N>& t) {
    std::uint8_t n = 0;
    for (const auto& d : t) {
        n += d.pwm.timer != 0 ? 1 : 0;
    }
    return n;
}
static_assert(distinct_pins(mini_pins) && distinct_pins(weact_pins), "ein Pin doppelt in der Liste");
static_assert(consistent(mini_pins) && consistent(weact_pins), "Timer-Kanal doppelt, oder Fähigkeit ohne Timer/ADC");
static_assert(mini_pins.size() <= 64 && weact_pins.size() <= 64);

// ---- das Board dieses Abbilds (CMake: MP_BOARD_MINI oder MP_BOARD_WEACT) -------------------------------------------
#if defined(MP_BOARD_MINI)
inline constexpr const auto& pins = mini_pins;
inline constexpr const char* id = "stm32g431-mini";
inline constexpr const char* name = "HSOS MiniG431 MatPerfekt";
#elif defined(MP_BOARD_WEACT)
inline constexpr const auto& pins = weact_pins;
inline constexpr const char* id = "stm32g431-weact";
inline constexpr const char* name = "WeAct G431 MatPerfekt";
#else
#error "MP_BOARD_MINI oder MP_BOARD_WEACT setzen (CMakeLists.txt)"
#endif

/// Takt, Ports, Ruhezustand der Pins
void init() noexcept;

}  // namespace board
