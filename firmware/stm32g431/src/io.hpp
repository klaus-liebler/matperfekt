// MatPerfekt – was die Messkarte (daq.cpp) und die Sensoren (sensors.cpp) vom IO-Treiber (io.cpp) brauchen.
#pragma once

#include <cstdint>

#include "rtos/port/stm32g4/gpio.hpp"

namespace io {

/// Die Messkarte hat ADC1/ADC2 im Doppelbetrieb benutzt: Der IO-Treiber richtet sie beim nächsten Gebrauch neu ein.
void adc_taken() noexcept;
/// Pin auf analog (Eingang der Messkarte), ohne Pull.
void set_analog(rtos::port::stm32g4::gpio::Pin p) noexcept;
/// Ist der Pin (Port · 16 + Nummer) gerade als Ein- oder Ausgang eingerichtet?
bool pin_used(std::uint8_t number) noexcept;

}  // namespace io
