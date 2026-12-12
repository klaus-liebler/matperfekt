// MatPerfekt – Messkarte: Blöcke des Messstroms (docs/protocol.md, „Messkarte“), transportunabhängig.
// Ein Block geht als eine Bulk-Übertragung über den Strom-Endpunkt (EP2 IN):
//   u32 Nummer des ersten Wertepaars, u16 Zahl der Wertepaare, u8 Schalter (MT_DAQ_LAST, MT_DAQ_LOST), u8 Format (0),
//   dann je Wertepaar 3 Byte: Eingang 1 in den unteren 12 Bit, Eingang 2 in den oberen 12 Bit (Little Endian).
#pragma once
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define MT_DAQ_BLOCK_BYTES 512
#define MT_DAQ_HEAD_BYTES 8
/** Wertepaare in einem vollen Block: (512 - 8) / 3 */
#define MT_DAQ_BLOCK_PAIRS 168
enum { MT_DAQ_LAST = 1, MT_DAQ_LOST = 2 };

/** Packt count Wertepaare (je ein 32-Bit-Wort wie das gemeinsame Datenregister von ADC1/ADC2: Eingang 1 in Bit 0…11,
 *  Eingang 2 in Bit 16…27) in block. count höchstens MT_DAQ_BLOCK_PAIRS. Ergebnis: Länge des Blocks in Byte. */
size_t mt_daq_pack(uint8_t *block, uint32_t first, const uint32_t *words, uint16_t count, uint8_t flags);
/** Testmuster statt Messwerten: Wertepaar n hat Eingang 1 = n mod 4096 und Eingang 2 = 4095 - Eingang 1 */
size_t mt_daq_test_block(uint8_t *block, uint32_t first, uint16_t count, uint8_t flags);

#ifdef __cplusplus
}
#endif
