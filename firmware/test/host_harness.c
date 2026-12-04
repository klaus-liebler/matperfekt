// Host-Harness: führt firmware/common/mt_protocol.c auf dem PC aus.
// stdin  = Bytes vom Host (werden in zufällig großen Stücken eingespeist)
// stdout = Rahmen des Geräts
// Danach werden <ticks> Basistakte simuliert; Signal i hat den Wert tick*10 + i.
#include <stdio.h>
#include <stdlib.h>
#include "mt_protocol.h"

static volatile float sig[4], par[3] = {1.0f, 2.0f, 3.0f};
static const mt_signal_t signals[] = {{"a", &sig[0]}, {"b", &sig[1]}, {"c", &sig[2]}, {"d", &sig[3]}};
static const mt_param_t params[] = {{"Kp", &par[0], 0, 10}, {"Ki", &par[1], -5, 5}, {"T", &par[2], 0.1f, 1}};

static bool wr(const uint8_t *f, size_t n, void *ctx) { (void)ctx; return fwrite(f, 1, n, stdout) == n; }

int main(int argc, char **argv) {
    int ticks = argc > 1 ? atoi(argv[1]) : 1000;
    mt_config_t cfg = {"Host-Test", 1000, signals, 4, params, 3, wr, NULL};
    mt_init(&cfg);
    static uint8_t in[65536];
    size_t n = fread(in, 1, sizeof in, stdin), i = 0;
    srand(42);
    while (i < n) { size_t k = 1 + rand() % 7; if (i + k > n) k = n - i; mt_rx(in + i, k); i += k; }
    for (int t = 0; t < ticks; t++) {
        for (int s = 0; s < 4; s++) sig[s] = (float)(t * 10 + s);
        mt_sample((uint32_t)t);
    }
    return 0;
}
