// MatPerfekt – Messkarte des STM32G431, Schritt 1: Testmuster über den Strom-Endpunkt (docs/protocol.md, „Messkarte“).
//
// Zwei Threads: Der Regel-Thread richtet ein, startet und hält an (mt_protocol.c ruft daq_driver), der USB-Thread
// füllt in pump() die Blöcke und reicht sie an die WebUSB-Funktion. Die Blöcke liegen fest im RAM (4 × 512 Byte) und
// werden reihum benutzt; ein Block wird erst wieder beschrieben, wenn die WebUSB-Funktion ihn als gesendet (oder nach
// einem Bus-Reset als frei) gezählt hat. Darum ist ein neuer Start auch dann sicher, wenn vom letzten Lauf noch Blöcke
// unterwegs sind. Gemeinsam genutzt werden nur Atomics.
//
// Rate 0: so schnell, wie der Rechner abholt (Durchsatz messen). Rate > 0: so viele Wertepaare je Sekunde, gemessen am
// Zyklenzähler (DWT); kommt der Rechner nicht hinterher, hält die Messung mit MT_DAQ_OVERFLOW an.
#include "daq.hpp"

#include <array>
#include <atomic>
#include <cstddef>
#include <cstdint>
#include <span>

#include "board.hpp"
#include "mt_daq.h"
#include "rtos/port/cortex_m/cycle_counter.hpp"

namespace {

namespace cortex_m = rtos::port::cortex_m;

constexpr std::uint32_t blocks = 4;
static_assert(blocks <= daq::Web::stream_blocks);
constexpr std::uint32_t max_rate_hz = 1'000'000;

alignas(4) std::array<std::array<std::uint8_t, MT_DAQ_BLOCK_BYTES>, blocks> buffer;
daq::Web* web = nullptr;

// vom Regel-Thread gesetzt, vom USB-Thread gelesen
std::atomic<std::uint8_t> state{MT_DAQ_OFF};
std::atomic<std::uint32_t> run_id{0};   // jeder Start eine neue Nummer: pump() fängt dann von vorn an
mt_daq_config_t config{};

// vom USB-Thread geschrieben, vom Regel-Thread gelesen
std::atomic<std::uint32_t> made{0};      // Wertepaare dieses Laufs, die in Blöcken stehen
std::atomic<std::uint32_t> fill_max{0};  // höchste Zahl belegter Blöcke seit der letzten Meldung

// nur USB-Thread
std::uint32_t queued = 0;      // Blöcke, die je an die WebUSB-Funktion gingen (läuft über alle Läufe weiter)
std::uint32_t seen_run = 0;
std::uint32_t run_rate = 0, run_limit = 0;  // Kopie der Einrichtung beim Start des Laufs
std::uint32_t last_cycles = 0;
std::uint64_t elapsed_cycles = 0;

const char* configure(const mt_daq_config_t* c) {
    if (c->mode != MT_DAQ_TEST) {
        return "Bisher nur das Testmuster (Art 2): Messen mit dem ADC folgt im nächsten Schritt";
    }
    if (c->inputs == 0 || (c->inputs & ~3u) != 0) {
        return "Eingänge: Bit 0 (PA1) und Bit 1 (PB2)";
    }
    if (c->outputs != 0) {
        return "Ausgabe folgt in einem späteren Schritt";
    }
    if (c->rate_hz > max_rate_hz) {
        return "Rate höchstens 1 MHz";
    }
    state.store(MT_DAQ_OFF, std::memory_order_release);
    config = *c;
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
    made.store(0, std::memory_order_relaxed);
    run_id.fetch_add(1, std::memory_order_release);
    state.store(MT_DAQ_RUNNING, std::memory_order_release);
    return nullptr;
}

void stop() { state.store(MT_DAQ_OFF, std::memory_order_release); }

void get_state(mt_daq_state_t* s) {
    s->state = state.load(std::memory_order_acquire);
    s->rate_hz = static_cast<float>(config.rate_hz);
    s->clock_ppm = 0;  // Takt am SOF: folgt mit dem ADC
    s->pairs = made.load(std::memory_order_acquire);
    s->fill_permille = static_cast<std::uint16_t>(fill_max.exchange(0, std::memory_order_acq_rel) * 1000 / blocks);
}

/// Wertepaare, die bei fester Rate bis jetzt fällig sind
std::uint64_t due_pairs() {
    const std::uint32_t now = cortex_m::CycleCounter::now();
    elapsed_cycles += now - last_cycles;  // pump() läuft mindestens jede Millisekunde: kein Überlauf dazwischen
    last_cycles = now;
    return elapsed_cycles * run_rate / board::clocks.sysclk_hz();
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
        run_rate = config.rate_hz;
        run_limit = config.pairs;
        last_cycles = cortex_m::CycleCounter::now();
        elapsed_cycles = 0;
    }
    const std::uint32_t limit = run_limit, rate = run_rate;
    std::uint32_t n_made = made.load(std::memory_order_relaxed);
    const std::uint64_t due = rate != 0 ? due_pairs() : 0;
    if (rate != 0 && due > n_made + std::uint64_t{blocks} * MT_DAQ_BLOCK_PAIRS) {
        state.store(MT_DAQ_OVERFLOW, std::memory_order_release);  // der Rechner holt nicht schnell genug ab
        return;
    }
    for (;;) {
        const std::uint32_t busy = queued - web->stream_in_done();
        if (busy > fill_max.load(std::memory_order_relaxed)) {
            fill_max.store(busy, std::memory_order_relaxed);
        }
        if (busy >= blocks) {
            return;
        }
        std::uint32_t n = MT_DAQ_BLOCK_PAIRS;
        if (limit != 0 && limit - n_made < n) {
            n = limit - n_made;
        }
        if (rate != 0 && due - n_made < n) {
            return;  // noch nicht genug fällig für einen vollen Block
        }
        const bool last = limit != 0 && n_made + n == limit;
        auto& b = buffer[queued % blocks];
        const std::size_t len = mt_daq_test_block(b.data(), n_made, static_cast<std::uint16_t>(n), last ? MT_DAQ_LAST : 0);
        if (!web->stream_send(std::as_bytes(std::span(b.data(), len)))) {
            return;
        }
        ++queued;
        n_made += n;
        made.store(n_made, std::memory_order_release);
        if (last) {
            state.store(MT_DAQ_READY, std::memory_order_release);  // fertig, wieder startbar
            return;
        }
    }
}

}  // namespace daq

extern "C" const mt_daq_driver_t daq_driver = {configure, start, stop, get_state};
