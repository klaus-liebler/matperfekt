// MatPerfekt – Sensoren an I2C und 1-Wire (sensors.cpp): was main.cpp braucht.
#pragma once

#include <cstdint>

#include "mt_protocol.h"

extern "C" const mt_sensor_driver_t sensor_driver;

namespace sensors {

/// Uhr in ms und Schlafen in ms (der Kernel aus main.cpp)
void init(std::uint32_t (*millis)(), void (*sleep)(std::uint32_t)) noexcept;
/// Ein Durchgang der Abfrage im Thread „sensor“; Ergebnis: so viele ms schlafen
std::uint32_t service() noexcept;

}  // namespace sensors
