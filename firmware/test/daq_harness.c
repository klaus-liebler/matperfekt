// Host-Harness für common/mt_daq.c: schreibt Blöcke des Messstroms nach stdout, die web/test/daq.test.ts entpackt.
// Je Block eine Zeile mit Hex-Text: Binärdaten über stdout verfälschen MinGW (Textmodus, \n → \r\n) und Emscripten (UTF-8).
//   1. Testmuster, voller Block ab Wertepaar 4000 (überschreitet 4095: Umlauf)
//   2. Testmuster, 5 Wertepaare ab 4168, letzter Block
//   3. gepackte Registerwörter (Eingang 1 = 37·i mod 4096, Eingang 2 = 4095 - 11·i mod 4096), 100 Paare, mit Verlust davor
#include <stdio.h>
#include "mt_daq.h"

static void out(const uint8_t *b, size_t n) {
    for (size_t i = 0; i < n; i++) printf("%02x", b[i]);
    printf("\n");
}

int main(void) {
    static uint8_t block[MT_DAQ_BLOCK_BYTES];
    out(block, mt_daq_test_block(block, 4000, 200, 0));   // 200 wird auf einen vollen Block begrenzt
    out(block, mt_daq_test_block(block, 4168, 5, MT_DAQ_LAST));
    static uint32_t words[100];
    for (uint32_t i = 0; i < 100; i++) words[i] = ((37u * i) & 0xFFF) | (uint32_t)((4095u - (11u * i) % 4096u) & 0xFFF) << 16 | 0xF000F000u;
    out(block, mt_daq_pack(block, 77, words, 100, MT_DAQ_LOST));
    return 0;
}
