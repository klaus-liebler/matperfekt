// MatPerfekt – Messkarte des STM32G431 (docs/protocol.md, „Messkarte“): Blöcke über den Strom-Endpunkt EP2 IN.
// Eingänge über ADC1/ADC2 im Doppelbetrieb (Strom, Block) und das Testmuster; Ausgabe (DAC) und Takt am SOF folgen.
#pragma once

#include "mt_protocol.h"
#include "rtos/usb/webusb.hpp"

namespace daq {

/// Die WebUSB-Funktion der Firmware: 8 Pakete Empfang, 32 Pakete Senden, 4 Blöcke im Strom
using Web = rtos::usb::WebUsb<8, 32, 4>;

/// Einmal beim Start: die WebUSB-Funktion, über deren Strom-Endpunkt die Blöcke gehen
void attach(Web& web) noexcept;
/// Im USB-Thread nach jedem Wecken: füllt freie Blöcke nach (die Blöcke gehören nur diesem Thread)
void pump() noexcept;
/// Läuft eine Messung? Dann weckt der Regel-Thread den USB-Thread jeden Takt, damit pump() die Rate einhält.
bool running() noexcept;

}  // namespace daq

extern "C" const mt_daq_driver_t daq_driver;
