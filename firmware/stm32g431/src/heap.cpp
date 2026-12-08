// MatPerfekt – kleiner Heap für firmware/common auf dem STM32G431.
//
// rto5s kennt keinen Heap (sein _sbrk lehnt immer ab). common/mt_protocol.c und common/mp_model.c holen aber das
// empfangene Modellbild, die Blöcke eines geladenen Modells und den Speicher beim Aufzeichnen mit malloc/calloc und
// geben alles wieder frei, bevor Neues kommt. Dafür reicht ein fester Bereich (MP_HEAP_BYTES, CMakeLists.txt) mit
// First Fit: Jeder Block hat einen Kopf mit seiner Größe, freie Nachbarn werden beim Suchen zusammengelegt. Alle
// Aufrufe kommen aus dem Regel-Thread, darum ohne Sperre.
//
// Diese Funktionen ersetzen die von newlib: Der Linker nimmt sie, bevor er in libc sucht.
#include <cstddef>
#include <cstdint>
#include <cstring>

#ifndef MP_HEAP_BYTES
#error "MP_HEAP_BYTES setzen (CMakeLists.txt)"
#endif

namespace {

struct alignas(8) Head {
    std::uint32_t size;  // Bytes des ganzen Blocks samt Kopf, Vielfaches von 8
    std::uint32_t used;
};
static_assert(sizeof(Head) == 8);

alignas(8) std::byte arena[MP_HEAP_BYTES];
bool ready = false;

Head* at(std::size_t offset) { return reinterpret_cast<Head*>(arena + offset); }

void init() {
    *at(0) = {static_cast<std::uint32_t>(sizeof arena), 0};
    ready = true;
}

void* take(std::size_t n) {
    if (!ready) {
        init();
    }
    if (n == 0) {
        n = 1;
    }
    if (n > sizeof arena) {
        return nullptr;
    }
    const std::uint32_t need = static_cast<std::uint32_t>((n + sizeof(Head) + 7) & ~std::size_t{7});
    for (std::size_t o = 0; o < sizeof arena; o += at(o)->size) {
        Head* h = at(o);
        if (h->used) {
            continue;
        }
        // freie Nachbarn anhängen
        while (o + h->size < sizeof arena && !at(o + h->size)->used) {
            h->size += at(o + h->size)->size;
        }
        if (h->size < need) {
            continue;
        }
        if (h->size - need >= 2 * sizeof(Head)) {  // Rest als eigener freier Block
            *at(o + need) = {h->size - need, 0};
            h->size = need;
        }
        h->used = 1;
        return h + 1;
    }
    return nullptr;
}

Head* head_of(void* p) { return static_cast<Head*>(p) - 1; }

}  // namespace

extern "C" {

void* malloc(std::size_t n) { return take(n); }

void free(void* p) {
    if (p != nullptr) {
        head_of(p)->used = 0;
    }
}

void* calloc(std::size_t n, std::size_t size) {
    if (size != 0 && n > SIZE_MAX / size) {
        return nullptr;
    }
    void* p = take(n * size);
    if (p != nullptr) {
        std::memset(p, 0, n * size);
    }
    return p;
}

void* realloc(void* p, std::size_t n) {
    if (p == nullptr) {
        return take(n);
    }
    const std::size_t old = head_of(p)->size - sizeof(Head);
    if (n <= old) {
        return p;
    }
    void* q = take(n);
    if (q != nullptr) {
        std::memcpy(q, p, old);
        free(p);
    }
    return q;
}

}  // extern "C"

/// Größter freier Block (für Tests und die Doku der Grenzen)
std::size_t mp_heap_largest_free() {
    if (!ready) {
        init();
    }
    std::size_t best = 0;
    for (std::size_t o = 0; o < sizeof arena; o += at(o)->size) {
        if (!at(o)->used && at(o)->size - sizeof(Head) > best) {
            best = at(o)->size - sizeof(Head);
        }
    }
    return best;
}
