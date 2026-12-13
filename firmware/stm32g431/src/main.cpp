// MatPerfekt – Firmware für den STM32G431 auf rto5s (HSOS_MiniG431, WeAct G431 Core).
// Wie die ESP32-S3-Firmware (firmware/esp32s3/main/main.c): rechnet Modelle, die der Browser schickt
// (common/mp_model.c), zeigt Signale und Parameter über WebUSB (Protokoll: docs/protocol.md) und stellt die Pins als
// Ein- und Ausgänge für Modelle im Browser bereit (io.cpp).
//
// Threads und Interrupts:
//   usb      (Priorität 2) bedient den USB-Stack von rto5s; der USB-Interrupt weckt ihn. Er füllt auch die Blöcke der
//            Messkarte nach (daq.cpp); solange sie läuft, weckt ihn zusätzlich der Regel-Thread jeden Takt.
//   control  (Priorität 4) die Regelschleife: Empfangenes an mt_rx, dann mt_model_tick() bzw. mt_sample().
//   sensor   (Priorität 6) fragt Sensoren an I2C und 1-Wire ab (sensors.cpp), schläft dazwischen.
//   TIM7     1 kHz, weckt nur den Regel-Thread.
// Warum der Takt-Interrupt nur weckt, statt selbst zu rechnen: Ein Schritt eines geladenen Modells darf fast 1 ms
// dauern (mt_protocol.c hält erst bei 90 % an). Im Interrupt über der Kernel-Maske würde er so lange den USB-Interrupt
// und den Kernel sperren, und malloc/free beim Laden müssten gegen ihn geschützt werden. Im Thread unterbricht ihn
// USB jederzeit; der Takt bleibt trotzdem fest, denn TIM7 zählt unabhängig vom Thread, und der Zeitpunkt jedes
// Schritts schwankt nur um den Kontextwechsel (wenige µs).
#include <array>
#include <cstddef>
#include <cstdint>
#include <span>
#include <string_view>

#include "board.hpp"
#include "daq.hpp"
#include "mt_protocol.h"
#include "mp_version.h"
#include "sensors.hpp"
#include "rtos/port/cm4/port.hpp"
#include "rtos/port/cortex_m/cycle_counter.hpp"
#include "rtos/port/stm32g4/chip.hpp"
#include "rtos/port/stm32g4/rcc.hpp"
#include "rtos/port/stm32g4/timer.hpp"
#include "rtos/port/stm32g4/usb_device.hpp"
#include "rtos/rtos.hpp"
#include "rtos/usb/descriptors.hpp"
#include "rtos/usb/device.hpp"
#include "rtos/usb/webusb.hpp"

extern "C" const mt_io_driver_t io_driver;  // io.cpp

namespace {

namespace g4 = rtos::port::stm32g4;
namespace cortex_m = rtos::port::cortex_m;
namespace usb = rtos::usb;
using Port = rtos::port::cm4::Cm4Port;

struct KernelConfig : rtos::DefaultConfig {
    static constexpr std::size_t max_threads = 3;
    static constexpr std::size_t notify_slots = 1;
    static constexpr std::size_t idle_stack_bytes = 384;
};
using Kernel = rtos::Kernel<Port, KernelConfig>;

}  // namespace

Kernel kernel;
RTOS_CM4_BIND_KERNEL(kernel)

namespace {

constexpr std::size_t slot = 0;
/// NVIC-Prioritäten: beide kernel-bewusst (≥ RTOS_CM4_KERNEL_PRIORITY), der Takt dringender als USB
constexpr unsigned level_sample = 6, level_usb = 7;

Kernel::Thread usb_tcb, control_tcb, sensor_tcb;
alignas(8) std::array<std::byte, 1024> usb_stack;
alignas(8) std::array<std::byte, 768> sensor_stack;
alignas(8) std::array<std::byte, MP_CONTROL_STACK> control_stack;

// ---- USB: WebUSB wie beim ESP32-S3 ---------------------------------------------------------------------------
// VID/PID 1209:0001 ist die Test-PID von pid.codes. Die Espressif-VID des ESP32-S3 (303A:8150) gehört Espressif und
// darf auf einem STM32 nicht stehen; die VID von ST (0483) nur mit einer PID von ST. Für eine Veröffentlichung eine
// eigene PID bei pid.codes beantragen (kostenlos für offene Hard- und Software) und hier sowie in
// web/src/hw/webusb.ts eintragen.
constexpr std::uint16_t usb_vid = 0x1209, usb_pid = 0x0001;
// release 1.01: zweites Bulk-Paar (Messkarte); Windows merkt sich Deskriptoren je VID/PID/release
constexpr auto device_descriptor =
    usb::device_descriptor({.vendor = usb_vid, .product = usb_pid, .release = 0x0101, .usb_version = 0x0210});
// Schnittstelle 0: EP1 OUT/IN das Protokoll (ein Rahmen je Paketfolge), EP2 OUT/IN der Strom der Messkarte
constexpr usb::WebUsbInfo web_info{.interface = 0, .string = 4, .stream_out_ep = 0x02, .stream_in_ep = 0x82};
constexpr auto configuration_descriptor =
    usb::configuration_descriptor({.max_power_ma = 100}, usb::webusb_stream_function(web_info));
// dieselbe DeviceInterfaceGUID wie die ESP32-S3-Firmware: dasselbe Protokoll
constexpr auto winusb = usb::ms_os_20_winusb("{6B1E0561-3C7A-4E2B-9B31-5A7C02DE4F1A}");
constexpr auto bos = usb::webusb_bos(winusb);

/// Seriennummer: die 96-Bit-UID des Chips hexadezimal (24 Zeichen)
std::array<char, 24> serial{};
const std::array<std::string_view, 4> strings{"MatPerfekt", board::name, std::string_view(serial.data(), serial.size()),
                                              "MatPerfekt Monitor & Tune"};

g4::UsbFs<> usb_fs;
// 32 Pakete senden: ein ganzer Rahmen (bis 4 + 1024 Byte = 17 Pakete) passt immer auf einmal hinein
daq::Web web{web_info};
std::array<usb::Function*, 1> functions{&web};
usb::Device<g4::UsbFs<>> device{usb_fs,
                                {.device = device_descriptor,
                                 .configuration = configuration_descriptor,
                                 .strings = strings,
                                 .bos = bos,
                                 .ms_os_20 = winusb},
                                functions};
bool tx_queued = false;

/// Schreibt einen Rahmen als Folge von Paketen zu 64 Byte, alles oder nichts. Endet er genau an einer Paketgrenze,
/// folgt ein leeres Paket: Der Browser liest mit transferIn(…, 4096), und erst ein kurzes Paket beendet die Übertragung.
bool usb_write(const std::uint8_t* frame, std::size_t len, void*) {
    constexpr std::size_t packet = decltype(web)::packet_size;
    if (!web.configured() || web.send_space() < len / packet + 1) {
        return false;
    }
    const auto bytes = std::as_bytes(std::span(frame, len));
    for (std::size_t o = 0; o < len; o += packet) {
        (void)web.send(bytes.subspan(o, len - o < packet ? len - o : packet));
    }
    if (len % packet == 0) {
        (void)web.send({});
    }
    tx_queued = true;
    return true;
}

// ---- Uhr in µs für die Rechenzeit: DWT-Zyklenzähler, auf 64 Bit verlängert (läuft nach 25 s über) ---------------
std::uint32_t micros() {
    static std::uint32_t last = 0, high = 0;
    const std::uint32_t now = cortex_m::CycleCounter::now();
    if (now < last) {
        ++high;
    }
    last = now;
    return static_cast<std::uint32_t>(((std::uint64_t{high} << 32) | now) / (board::clocks.sysclk_hz() / 1'000'000));
}

// ---- Bootloader ------------------------------------------------------------------------------------------------
// Neustart in den DFU-Bootloader im ROM (AN2606: STM32G431 Systemspeicher ab 0x1FFF0000, USB-DFU mit HSI48 + CRS).
// Das HSOS_MiniG431 hat keinen BOOT0-Taster. Die Firmware merkt sich den Wunsch in einem RAM-Wort, das den
// Software-Reset übersteht, und springt gleich nach dem Reset in den ROM (board_early_init), solange noch alles im
// Reset-Zustand ist. Die Option Bytes (nSWBOOT0, nBOOT0) bleiben unberührt: Nach dem Flashen startet wieder die
// Firmware aus dem Flash.
constexpr std::uint32_t bootloader_magic = 0xB007'1D70;
[[gnu::used]] volatile std::uint32_t bootloader_request;  // .bss: wird erst nach board_early_init genullt
constexpr std::uintptr_t system_memory = 0x1FFF'0000;

void spin_ms(std::uint32_t ms) {
    const std::uint32_t start = cortex_m::CycleCounter::now();
    while (cortex_m::CycleCounter::now() - start < ms * (board::clocks.sysclk_hz() / 1000)) {
    }
}

void reboot_bootloader() {
    kernel.sleep(20);  // Rahmen davor noch rausschicken
    __asm volatile("cpsid i" ::: "memory");
    // Erst sauber vom Bus gehen: Der Rechner soll eine Trennung sehen, bevor sich der Bootloader neu anmeldet
    usb_fs.disconnect();
    spin_ms(300);
    bootloader_request = bootloader_magic;
    __asm volatile("dsb" ::: "memory");
    Port::system_reset();
}

char firmware[] = MP_FIRMWARE;

const mt_config_t mt_cfg = {
    .device_name = board::name,
    .base_rate_hz = 1000,
    .signals = nullptr,
    .n_signals = 0,
    .params = nullptr,
    .n_params = 0,
    .write = usb_write,
    .ctx = nullptr,
    .io = &io_driver,
    .micros = micros,
    .firmware = firmware,
    .bootloader = reboot_bootloader,
    .board = board::id,
    .daq = &daq_driver,
    .sensors = &sensor_driver,
};

// ---- Takt ------------------------------------------------------------------------------------------------------
using SampleClock = g4::Timer<g4::TimerId::Tim7, {.kernel_hz = board::clocks.timer1_hz(), .tick_hz = 1'000'000, .update_hz = 1000}>;

// ---- Threads ---------------------------------------------------------------------------------------------------
void usb_main(void*) {
    // Erst hier anmelden: Der USB-Interrupt weckt diesen Thread, und den gibt es erst, wenn der Kernel läuft
    cortex_m::nvic::ipr(g4::UsbHardware::irq) = Port::priority(level_usb);
    cortex_m::nvic::enable(g4::UsbHardware::irq);
    device.connect();
    daq::attach(web);
    for (;;) {
        (void)kernel.notify_wait(slot);
        device.service();  // fertige Übertragungen: Blöcke der Messkarte werden frei
        daq::pump();
        device.service();  // neue Blöcke gleich auf den Weg bringen
    }
}

void control_main(void*) {
    mt_init(&mt_cfg);  // vor dem ersten mt_sample
    bool was_configured = false;
    std::uint32_t tick = 0;
    SampleClock::start();
    for (;;) {
        (void)kernel.notify_wait(slot);  // ein Takt (mehrere, falls der letzte Schritt zu lang war: einer zählt)
        const bool configured = web.configured();
        if (configured != was_configured) {
            mt_init(&mt_cfg);
            was_configured = configured;
        }
        bool received = false;
        while (const auto p = web.receive()) {
            mt_rx(reinterpret_cast<const std::uint8_t*>(p->data.data()), p->length);
            received = true;
        }
        if (!mt_model_tick()) {  // kein Modell geladen: nur die Pins für Modelle im Browser
            mt_sample(tick++);
        }
        if (received || tx_queued || daq::running()) {  // Empfang freigeben, Gesendetes und Messkarte auf den Weg bringen
            tx_queued = false;
            kernel.notify(usb_tcb, slot, 1);
        }
    }
}

void sensor_main(void*) {
    for (;;) {
        const std::uint32_t ms = sensors::service();
        kernel.sleep(ms ? ms : 1);
    }
}

void hex(std::uint32_t v, char* out) {
    for (int i = 7; i >= 0; --i, v >>= 4) {
        out[i] = "0123456789ABCDEF"[v & 0xF];
    }
}

}  // namespace

extern "C" {

/// Läuft nach jedem Reset vor allem anderen (rto5s startup.cpp): Sprung in den ROM-Bootloader, wenn gewünscht
void board_early_init() noexcept {
    if (bootloader_request != bootloader_magic) {
        // Nach dem Flashen springt der ROM-Bootloader (DfuSe „Leave“) ohne Reset in die Firmware: Systemspeicher liegt
        // noch ab 0 (SYSCFG_MEMRMP.MEM_MODE = 001), Takt und USB stehen, wie er sie eingestellt hat, und die Firmware
        // hängt. Dann einmal neu starten; nach dem Reset liegt der Flash ab 0 (am 8.12.2026 mit dem WeAct G431 gefunden).
        g4::rcc::enable(g4::rcc::gate::syscfg);
        if ((cortex_m::Reg<g4::periph_base + 0x0001'0000>::read() & 7U) != 0) {
            Port::system_reset();
        }
        return;
    }
    bootloader_request = 0;
    g4::rcc::enable(g4::rcc::gate::syscfg);
    cortex_m::Reg<g4::periph_base + 0x0001'0000>::write(1);  // SYSCFG_MEMRMP.MEM_MODE = 001: Systemspeicher ab 0 (RM0440)
    const auto* vectors = reinterpret_cast<const std::uint32_t*>(system_memory);
    __asm volatile(
        "msr msp, %0 \n"
        "bx  %1      \n" ::"r"(vectors[0]),
        "r"(vectors[1])
        : "memory");
    __builtin_unreachable();
}

void TIM7_IRQHandler() noexcept {
    if (SampleClock::take_update()) {
        kernel.notify_from_isr<level_sample>(control_tcb, slot, 1, rtos::NotifyAction::Increment);
    }
}

void USB_LP_IRQHandler() noexcept {
    usb_fs.on_irq();
    kernel.notify_from_isr<level_usb>(usb_tcb, slot, 1);
}

}  // extern "C"

int main() {
    board::init();
    (void)cortex_m::CycleCounter::enable();
    Port::configure(board::clocks.sysclk_hz(), 1000);

    for (int i = 0; i < 3; ++i) {
        hex(*reinterpret_cast<const volatile std::uint32_t*>(g4::uid_base + 4 * i), serial.data() + 8 * i);
    }

    g4::UsbHardware::enable_clocks();
    usb_fs.start();

    SampleClock::init();
    SampleClock::enable_update_irq();
    cortex_m::nvic::ipr(SampleClock::irq) = Port::priority(level_sample);
    cortex_m::nvic::enable(SampleClock::irq);

    kernel.create_thread(usb_tcb, {.name = "usb", .entry = &usb_main, .stack = usb_stack, .priority = 2});
    sensors::init([] { return static_cast<std::uint32_t>(kernel.now()); }, [](std::uint32_t ms) { kernel.sleep(ms); });
    kernel.create_thread(sensor_tcb, {.name = "sensor", .entry = &sensor_main, .stack = sensor_stack, .priority = 6});
    kernel.create_thread(control_tcb, {.name = "control", .entry = &control_main, .stack = control_stack, .priority = 4});
    kernel.start();
}
