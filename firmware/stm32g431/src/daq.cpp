// MatPerfekt – Messkarte des STM32G431 (docs/protocol.md, „Messkarte“): zwei Eingänge, gleichzeitig abgetastet, als
// Blöcke über den Strom-Endpunkt EP2 IN.
//
// Abtastung ohne CPU: TIM6 gibt bei jedem Überlauf einen Trigger (TRGO), ADC1 (PA1) und ADC2 (PB2) wandeln im
// Doppelbetrieb gleichzeitig, der DMA legt jedes Paar als ein Wort (ADC1 in Bit 0…11, ADC2 in Bit 16…27) in einen Ring
// im Heap (rto5s: stm32g4/adc_dual.hpp, dma.hpp, timer.hpp). Der Ring ist ein Vielfaches eines Blocks (168 Paare) groß,
// darum liegt jeder volle Block am Stück darin.
//
// Zwei Threads: Der Regel-Thread richtet ein, startet und hält an (mt_protocol.c ruft daq_driver) und besitzt Ring und
// Hardware; der USB-Thread liest in pump() die DMA-Position, packt fertige Blöcke und reicht sie an die WebUSB-Funktion.
// Die 4 Sendeblöcke (je 512 Byte) gehören nur dem USB-Thread und werden reihum benutzt, erst wieder beschrieben, wenn
// die WebUSB-Funktion sie als gesendet (oder nach einem Bus-Reset als frei) gezählt hat. Gemeinsam genutzt werden nur
// Atomics. pump() liest den Ring nur, solange sein Lauf gilt; ein nach dem Anhalten gepackter Block wird verworfen.
//
// Arten (DAQ_CONFIG):
//   Strom (0): Ring läuft um (DMA zirkulär), höchstens stream_max_hz. Holt der Rechner nicht schnell genug ab, springt
//              pump() an die neuesten Werte und setzt im nächsten Block das Bit „Werte verloren“.
//   Block (1): genau „Wertepaare“ Paare in den Ring (DMA einmal), bis zur höchsten Rate des ADC; gesendet wird, sobald
//              Blöcke voll sind. Mehr Paare als der Ring fasst lehnt configure() ab.
//   Testmuster (2): wie in Schritt 1, ohne ADC: Rate 0 = so schnell, wie der Rechner abholt.
#include "daq.hpp"

#include <array>
#include <atomic>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <span>

#include "board.hpp"
#include "io.hpp"
#include "mt_daq.h"
#include "rtos/port/cortex_m/cycle_counter.hpp"
#include "rtos/port/stm32g4/adc_dual.hpp"
#include "rtos/port/stm32g4/dma.hpp"
#include "rtos/port/stm32g4/timer.hpp"

namespace {

namespace cortex_m = rtos::port::cortex_m;
namespace g4 = rtos::port::stm32g4;

// ---- Hardware ---------------------------------------------------------------------------------------------------
constexpr g4::gpio::Pin pin_in1{g4::gpio::GpioPort::A, 1}, pin_in2{g4::gpio::GpioPort::B, 2};

/// ADC-Eingang eines Pins laut board.hpp (ST's Pin-Datenbank)
consteval board::AdcInput adc_of(g4::gpio::Pin p) {
    for (const auto& d : board::pins) {
        if (d.pin == p) {
            return d.adc;
        }
    }
    return {};
}
constexpr board::AdcInput in1 = adc_of(pin_in1), in2 = adc_of(pin_in2);
static_assert(in1.adc == 1 && in2.adc == 2, "Eingang 1 an ADC1 (Master), Eingang 2 an ADC2 (Slave)");

using Pair = g4::AdcDual<{.kernel_hz = board::clocks.sysclk_hz(), .cpu_hz = board::clocks.sysclk_hz(),
                          .master_channel = in1.channel, .slave_channel = in2.channel}>;
constexpr g4::DmaConfig ring_dma{.channel = 1, .request = g4::DmaRequest::Adc1,
                                 .direction = g4::DmaDirection::PeripheralToMemory, .memory_bytes = 4,
                                 .peripheral_bytes = 4, .priority = 3, .circular = true};
using RingDma = g4::DmaChannel<ring_dma>;
using OnceDma = g4::DmaChannel<[] { auto c = ring_dma; c.circular = false; return c; }()>;

// TIM6 (APB1) taktet die Paare: drei Vorteiler, damit von 1 Hz bis zur ADC-Grenze jede ganze Rate geht
constexpr std::uint32_t tim_hz = board::clocks.timer1_hz();
using ClockFast = g4::Timer<g4::TimerId::Tim6, {.kernel_hz = tim_hz, .tick_hz = tim_hz}>;
using ClockMid = g4::Timer<g4::TimerId::Tim6, {.kernel_hz = tim_hz, .tick_hz = 1'000'000}>;
using ClockSlow = g4::Timer<g4::TimerId::Tim6, {.kernel_hz = tim_hz, .tick_hz = 10'000}>;

/// Höchste Dauerrate im Strom: am WeAct G431 gemessen 274,8 kHz (12.12.2026), mit Luft
constexpr std::uint32_t stream_max_hz = 250'000;
constexpr std::uint32_t test_max_hz = 1'000'000;
/// Ring: so viele volle Blöcke, wie in den Heap passen (bei 250 kHz 10,8 ms Vorrat); kleiner, wenn der Heap belegt ist
constexpr std::uint32_t ring_blocks_max = 16, ring_blocks_min = 4;

// ---- gemeinsamer Zustand ----------------------------------------------------------------------------------------
constexpr std::uint32_t blocks = 4;
static_assert(blocks <= daq::Web::stream_blocks);

alignas(4) std::array<std::array<std::uint8_t, MT_DAQ_BLOCK_BYTES>, blocks> buffer;
daq::Web* web = nullptr;

// vom Regel-Thread gesetzt, vom USB-Thread gelesen (gültig ab run_id)
std::atomic<std::uint8_t> state{MT_DAQ_OFF};
std::atomic<std::uint32_t> run_id{0};   // jeder Start eine neue Nummer: pump() fängt dann von vorn an
mt_daq_config_t config{};
std::uint32_t* ring = nullptr;          // Regel-Thread: malloc/free; USB-Thread liest nur während des Laufs
std::uint32_t ring_pairs = 0;
std::uint32_t run_rate_mhz = 0;         // tatsächliche Rate in mHz (Teiler des Timers)

// vom USB-Thread geschrieben, vom Regel-Thread gelesen
std::atomic<std::uint32_t> made{0};      // Wertepaare dieses Laufs, die in Blöcken stehen
std::atomic<std::uint32_t> fill_max{0};  // höchste Füllung (Ring in ‰, Testmuster: Sendeblöcke in ‰) seit der Meldung

// nur USB-Thread
std::uint32_t queued = 0;      // Blöcke, die je an die WebUSB-Funktion gingen (läuft über alle Läufe weiter)
std::uint32_t seen_run = 0;
std::uint32_t run_mode = 0, run_rate = 0, run_limit = 0;  // Kopie der Einrichtung beim Start des Laufs
std::uint32_t last_cycles = 0;
std::uint64_t elapsed_cycles = 0;
std::uint32_t last_pos = 0;    // DMA-Position beim letzten pump()
std::uint64_t written = 0;     // Paare, die der DMA in diesem Lauf geschrieben hat
std::uint64_t due_pairs = 0, due_rest = 0;  // Paare, die nach der Zeit seit dem Start fällig sind (Rest in Zyklen · mHz)
std::uint64_t consumed = 0;    // Paare dieses Laufs, die in Blöcken stehen (64 Bit: Dauerstrom läuft länger als 2^32 Paare;
                               // nach außen gehen die unteren 32 Bit, wie in der Nummer im Blockkopf)
bool lost = false;             // vor dem nächsten Block gingen Paare verloren

void note_fill(std::uint32_t permille) {
    if (permille > fill_max.load(std::memory_order_relaxed)) {
        fill_max.store(permille, std::memory_order_relaxed);
    }
}

// ---- Regel-Thread -----------------------------------------------------------------------------------------------

void hardware_stop() {
    ClockFast::stop();
    Pair::release();
    RingDma::stop();
    io::adc_taken();
}

void ring_free() {
    std::free(ring);
    ring = nullptr;
    ring_pairs = 0;
}

/// Timer für `rate` Paare je Sekunde: init, Periode geladen; Ergebnis die tatsächliche Rate in mHz (0: geht nicht)
template <class Clock>
std::uint32_t clock_setup(std::uint32_t rate) {
    const std::uint32_t period = (Clock::tick_hz + rate / 2) / rate;
    if (period < 2 || period - 1 > Clock::max_period) {
        return 0;
    }
    Clock::init();
    Clock::set_period(period);
    Clock::generate_update();  // ARR sofort aktiv (TRGO ist noch aus: kein Trigger dabei)
    return static_cast<std::uint32_t>(std::uint64_t{Clock::tick_hz} * 1000 / period);
}

std::uint32_t clock_for(std::uint32_t rate) {
    if (rate >= tim_hz / 65'536 + 1) {
        return clock_setup<ClockFast>(rate);
    }
    if (rate >= 16) {
        return clock_setup<ClockMid>(rate);
    }
    return clock_setup<ClockSlow>(rate);
}

void stop() {
    state.store(MT_DAQ_OFF, std::memory_order_release);
    if (ring != nullptr) {
        hardware_stop();
        ring_free();
    }
}

const char* configure(const mt_daq_config_t* c) {
    stop();
    if (c->inputs == 0 || (c->inputs & ~3u) != 0) {
        return "Eingänge: Bit 0 (PA1) und Bit 1 (PB2)";
    }
    if (c->outputs != 0) {
        return "Ausgabe folgt in einem späteren Schritt";
    }
    if (c->oversampling != 0 || c->sample_time != 0) {
        return "Oversampling und Abtastzeit-Stufe folgen später (0 senden)";
    }
    switch (c->mode) {
        case MT_DAQ_TEST:
            if (c->rate_hz > test_max_hz) {
                return "Testmuster: Rate höchstens 1 MHz";
            }
            break;
        case MT_DAQ_STREAM:
        case MT_DAQ_BLOCK: {
            const std::uint32_t max = c->mode == MT_DAQ_STREAM ? stream_max_hz : Pair::max_rate_hz;
            if (c->rate_hz < 1 || c->rate_hz > max) {
                return c->mode == MT_DAQ_STREAM ? "Strom: Rate 1 Hz … 250 kHz" : "Block: Rate 1 Hz … 472 kHz";
            }
            if (c->mode == MT_DAQ_BLOCK && c->pairs == 0) {
                return "Block: Zahl der Wertepaare fehlt";
            }
            for (std::uint32_t b = ring_blocks_max; b >= ring_blocks_min && ring == nullptr; b /= 2) {
                ring = static_cast<std::uint32_t*>(std::malloc(b * MT_DAQ_BLOCK_PAIRS * sizeof(std::uint32_t)));
                ring_pairs = ring != nullptr ? b * MT_DAQ_BLOCK_PAIRS : 0;
            }
            if (ring == nullptr) {
                return "Kein Speicher für den Messring";
            }
            if (c->mode == MT_DAQ_BLOCK && c->pairs > ring_pairs) {
                ring_free();
                return "Block: höchstens 2688 Wertepaare (Speicher des Geräts)";
            }
            break;
        }
        default:
            return "Art: 0 Strom, 1 Block, 2 Testmuster";
    }
    config = *c;
    run_rate_mhz = c->rate_hz * 1000;
    made.store(0, std::memory_order_relaxed);
    state.store(MT_DAQ_READY, std::memory_order_release);
    return nullptr;
}

const char* start(std::uint8_t flags) {
    if ((flags & 1u) != 0) {
        return "Ausgabe folgt in einem späteren Schritt";
    }
    if (state.load(std::memory_order_acquire) == MT_DAQ_OFF) {
        return "Messkarte erst mit DAQ_CONFIG einrichten";
    }
    if (ring != nullptr) {  // ADC: Hardware neu aufsetzen, dann laufen lassen
        state.store(MT_DAQ_READY, std::memory_order_release);  // pump() fasst den Ring nicht an, bis run_id neu ist
        hardware_stop();
        io::set_analog(pin_in1);
        io::set_analog(pin_in2);
        const std::uint32_t rate = clock_for(config.rate_hz);
        if (rate == 0) {
            return "Rate nicht einstellbar";
        }
        run_rate_mhz = rate;
        if (!Pair::init()) {
            hardware_stop();
            return "ADC startet nicht";
        }
        const bool once = config.mode == MT_DAQ_BLOCK;
        const bool dma_ok = once ? (OnceDma::init(), OnceDma::start(Pair::data_address, ring, config.pairs))
                                 : (RingDma::init(), RingDma::start(Pair::data_address, ring, ring_pairs));
        if (!dma_ok) {
            hardware_stop();
            return "DMA startet nicht";
        }
        Pair::start();
        ClockFast::enable_trigger_on_update();  // CR2 und CEN sind bei allen drei Vorteilern dieselben Register
        ClockFast::start();
    }
    made.store(0, std::memory_order_relaxed);
    run_id.fetch_add(1, std::memory_order_release);
    state.store(MT_DAQ_RUNNING, std::memory_order_release);
    return nullptr;
}

void get_state(mt_daq_state_t* s) {
    s->state = state.load(std::memory_order_acquire);
    s->rate_hz = static_cast<float>(run_rate_mhz) / 1000.0f;
    s->clock_ppm = 0;  // Takt am SOF: Schritt 3
    s->pairs = made.load(std::memory_order_acquire);
    s->fill_permille = static_cast<std::uint16_t>(fill_max.exchange(0, std::memory_order_acq_rel));
}

// ---- USB-Thread -------------------------------------------------------------------------------------------------

/// Zyklen seit dem Start des Laufs (pump() läuft mindestens jede Millisekunde: kein Überlauf dazwischen)
std::uint64_t elapsed() {
    const std::uint32_t now = cortex_m::CycleCounter::now();
    elapsed_cycles += now - last_cycles;
    last_cycles = now;
    return elapsed_cycles;
}

/// Ein Block an die WebUSB-Funktion; false, wenn kein Sendeblock frei ist oder der Lauf inzwischen vorbei ist
bool send(std::uint32_t id, std::uint32_t first, std::uint32_t n, std::uint8_t flags, const std::uint32_t* words) {
    auto& b = buffer[queued % blocks];
    const std::size_t len = words != nullptr ? mt_daq_pack(b.data(), first, words, static_cast<std::uint16_t>(n), flags)
                                             : mt_daq_test_block(b.data(), first, static_cast<std::uint16_t>(n), flags);
    if (run_id.load(std::memory_order_acquire) != id || state.load(std::memory_order_acquire) != MT_DAQ_RUNNING) {
        return false;  // angehalten, während gepackt wurde: der Ring gilt nicht mehr
    }
    if (!web->stream_send(std::as_bytes(std::span(b.data(), len)))) {
        return false;
    }
    ++queued;
    return true;
}

std::uint32_t free_blocks() {
    const std::uint32_t busy = queued - web->stream_in_done();
    return busy >= blocks ? 0 : blocks - busy;
}

/// Testmuster (Schritt 1): Rate 0 so schnell wie möglich, sonst am Zyklenzähler
void pump_test(std::uint32_t id) {
    std::uint32_t n_made = made.load(std::memory_order_relaxed);
    const std::uint64_t due = run_rate != 0 ? elapsed() * run_rate / board::clocks.sysclk_hz() : 0;
    if (run_rate != 0 && due > n_made + std::uint64_t{blocks} * MT_DAQ_BLOCK_PAIRS) {
        state.store(MT_DAQ_OVERFLOW, std::memory_order_release);  // der Rechner holt nicht schnell genug ab
        return;
    }
    while (free_blocks() != 0) {
        note_fill((blocks - free_blocks()) * 1000 / blocks);
        std::uint32_t n = MT_DAQ_BLOCK_PAIRS;
        if (run_limit != 0 && run_limit - n_made < n) {
            n = run_limit - n_made;
        }
        if (run_rate != 0 && due - n_made < n) {
            return;  // noch nicht genug fällig für einen vollen Block
        }
        const bool last = run_limit != 0 && n_made + n == run_limit;
        if (!send(id, n_made, n, last ? MT_DAQ_LAST : 0, nullptr)) {
            return;
        }
        n_made += n;
        made.store(n_made, std::memory_order_release);
        if (last) {
            state.store(MT_DAQ_READY, std::memory_order_release);
            return;
        }
    }
}

/// ADC: neue Paare aus dem Ring in Blöcke
void pump_adc(std::uint32_t id) {
    const bool once = run_mode == MT_DAQ_BLOCK;
    const std::uint32_t size = once ? run_limit : ring_pairs;
    const std::uint32_t pos = size - (once ? OnceDma::remaining() : RingDma::remaining());
    if (once) {
        written = pos;
    } else {
        written += (pos + size - last_pos) % size;
        // Paare, die bei der Rate fällig sind, ohne 64-Bit-Überlauf: Rest von Mal zu Mal mitnehmen
        constexpr std::uint64_t per_pair = std::uint64_t{board::clocks.sysclk_hz()} * 1000;  // Zyklen · mHz
        const std::uint32_t now = cortex_m::CycleCounter::now();
        due_rest += std::uint64_t{now - last_cycles} * run_rate_mhz;
        last_cycles = now;
        due_pairs += due_rest / per_pair;
        due_rest %= per_pair;
        // Ist der DMA mehr als eine halbe Runde weiter als gezählt, hat pump() ganze Runden verpasst
        while (due_pairs > written + size / 2) {
            written += size;
        }
    }
    last_pos = pos % size;
    if (!once && written - consumed > ring_pairs - MT_DAQ_BLOCK_PAIRS) {
        // Der DMA überschreibt gleich, was noch nicht gesendet ist: an die neuesten vollen Blöcke springen
        consumed = (written - ring_pairs / 2) / MT_DAQ_BLOCK_PAIRS * MT_DAQ_BLOCK_PAIRS;
        made.store(static_cast<std::uint32_t>(consumed), std::memory_order_release);
        lost = true;
    }
    note_fill(static_cast<std::uint32_t>((written - consumed) * 1000 / ring_pairs));
    while (free_blocks() != 0) {
        std::uint64_t n = MT_DAQ_BLOCK_PAIRS;
        if (run_limit != 0 && run_limit - consumed < n) {
            n = run_limit - consumed;
        }
        if (written - consumed < n) {
            return;  // der Block ist noch nicht voll
        }
        const bool last = run_limit != 0 && consumed + n == run_limit;
        const std::uint8_t flags = static_cast<std::uint8_t>((last ? MT_DAQ_LAST : 0) | (lost ? MT_DAQ_LOST : 0));
        if (!send(id, static_cast<std::uint32_t>(consumed), static_cast<std::uint32_t>(n), flags,
                  ring + consumed % ring_pairs)) {
            return;
        }
        lost = false;
        consumed += n;
        made.store(static_cast<std::uint32_t>(consumed), std::memory_order_release);
        if (last) {
            ClockFast::stop();  // die Messung ist vollständig; Ring und ADC gibt der Regel-Thread frei
            state.store(MT_DAQ_READY, std::memory_order_release);
            return;
        }
    }
}

}  // namespace

namespace daq {

void attach(Web& w) noexcept { web = &w; }

bool running() noexcept { return state.load(std::memory_order_acquire) == MT_DAQ_RUNNING; }

void pump() noexcept {
    if (web == nullptr || !running() || !web->configured()) {
        return;
    }
    const std::uint32_t id = run_id.load(std::memory_order_acquire);
    if (id != seen_run) {  // neuer Lauf: Einrichtung übernehmen (start() schreibt sie vor run_id)
        seen_run = id;
        run_mode = config.mode;
        run_rate = config.rate_hz;
        run_limit = config.pairs;
        last_cycles = cortex_m::CycleCounter::now();
        elapsed_cycles = 0;
        last_pos = 0;
        written = consumed = 0;
        due_pairs = due_rest = 0;
        lost = false;
    }
    if (run_mode == MT_DAQ_TEST) {
        pump_test(id);
    } else {
        pump_adc(id);
    }
}

}  // namespace daq

extern "C" const mt_daq_driver_t daq_driver = {configure, start, stop, get_state};
