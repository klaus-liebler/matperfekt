#include "mt_daq.h"

static void head(uint8_t *b, uint32_t first, uint16_t count, uint8_t flags) {
    b[0] = (uint8_t)first; b[1] = (uint8_t)(first >> 8); b[2] = (uint8_t)(first >> 16); b[3] = (uint8_t)(first >> 24);
    b[4] = (uint8_t)count; b[5] = (uint8_t)(count >> 8); b[6] = flags; b[7] = 0;
}

static void put_pair(uint8_t *p, uint16_t a, uint16_t b) {
    p[0] = (uint8_t)a;
    p[1] = (uint8_t)(((a >> 8) & 0x0F) | ((b & 0x0F) << 4));
    p[2] = (uint8_t)(b >> 4);
}

size_t mt_daq_pack(uint8_t *block, uint32_t first, const uint32_t *words, uint16_t count, uint8_t flags) {
    if (count > MT_DAQ_BLOCK_PAIRS) count = MT_DAQ_BLOCK_PAIRS;
    head(block, first, count, flags);
    uint8_t *p = block + MT_DAQ_HEAD_BYTES;
    for (uint16_t i = 0; i < count; i++, p += 3) put_pair(p, (uint16_t)(words[i] & 0xFFF), (uint16_t)((words[i] >> 16) & 0xFFF));
    return MT_DAQ_HEAD_BYTES + 3u * count;
}

size_t mt_daq_test_block(uint8_t *block, uint32_t first, uint16_t count, uint8_t flags) {
    if (count > MT_DAQ_BLOCK_PAIRS) count = MT_DAQ_BLOCK_PAIRS;
    head(block, first, count, flags);
    uint8_t *p = block + MT_DAQ_HEAD_BYTES;
    for (uint16_t i = 0; i < count; i++, p += 3) {
        uint16_t a = (uint16_t)((first + i) & 0xFFF);
        put_pair(p, a, (uint16_t)(4095 - a));
    }
    return MT_DAQ_HEAD_BYTES + 3u * count;
}
