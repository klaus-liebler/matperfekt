// USB-Deskriptoren: Vendor-Interface + BOS mit WebUSB und Microsoft OS 2.0 (WinUSB ohne Treiber).
#include <string.h>
#include "tusb.h"
#include "usb_descriptors.h"

const tusb_desc_device_t mp_device_descriptor = {
    .bLength = sizeof(tusb_desc_device_t),
    .bDescriptorType = TUSB_DESC_DEVICE,
    .bcdUSB = 0x0210,                // >= 2.1, sonst fragt der Host kein BOS ab
    .bDeviceClass = 0x00,            // Klasse steht im Interface
    .bDeviceSubClass = 0x00,
    .bDeviceProtocol = 0x00,
    .bMaxPacketSize0 = CFG_TUD_ENDPOINT0_SIZE,
    .idVendor = MP_USB_VID,
    .idProduct = MP_USB_PID,
    .bcdDevice = 0x0100,
    .iManufacturer = 1,
    .iProduct = 2,
    .iSerialNumber = 3,
    .bNumConfigurations = 1,
};

enum { ITF_NUM_VENDOR = 0, ITF_NUM_TOTAL };
#define EPNUM_VENDOR_OUT 0x01
#define EPNUM_VENDOR_IN 0x81
#define CONFIG_TOTAL_LEN (TUD_CONFIG_DESC_LEN + TUD_VENDOR_DESC_LEN)

const uint8_t mp_config_descriptor[] = {
    TUD_CONFIG_DESCRIPTOR(1, ITF_NUM_TOTAL, 0, CONFIG_TOTAL_LEN, 0x00, 100),
    TUD_VENDOR_DESCRIPTOR(ITF_NUM_VENDOR, 4, EPNUM_VENDOR_OUT, EPNUM_VENDOR_IN, 64),
};

const char *mp_string_descriptors[MP_STRING_COUNT] = {
    (const char[]){0x09, 0x04},      // 0: Englisch (0x0409)
    "MatPerfekt",                     // 1: Hersteller
    "MatPerfekt ESP32-S3",            // 2: Produkt
    "000001",                         // 3: Seriennummer (wird in main.c durch MAC ersetzt)
    "MatPerfekt Monitor & Tune",      // 4: Vendor-Interface
};

// ---- BOS ---------------------------------------------------------------------
#define BOS_TOTAL_LEN (TUD_BOS_DESC_LEN + TUD_BOS_WEBUSB_DESC_LEN + TUD_BOS_MICROSOFT_OS_DESC_LEN)
#define MS_OS_20_DESC_LEN 162         // 10 Header + 20 Compatible ID + 132 Registry Property

static const uint8_t desc_bos[] = {
    TUD_BOS_DESCRIPTOR(BOS_TOTAL_LEN, 2),
    TUD_BOS_WEBUSB_DESCRIPTOR(MP_VENDOR_REQUEST_WEBUSB, 0),   // 0 = keine Landing Page
    TUD_BOS_MS_OS_20_DESCRIPTOR(MS_OS_20_DESC_LEN, MP_VENDOR_REQUEST_MICROSOFT),
};

uint8_t const *tud_descriptor_bos_cb(void) { return desc_bos; }

// Nicht-zusammengesetztes Gerät: keine Configuration/Function Subset Header.
static const uint8_t desc_ms_os_20[] = {
    // Set Header
    U16_TO_U8S_LE(0x000A), U16_TO_U8S_LE(MS_OS_20_SET_HEADER_DESCRIPTOR), U32_TO_U8S_LE(0x06030000),
    U16_TO_U8S_LE(MS_OS_20_DESC_LEN),
    // Compatible ID: WINUSB
    U16_TO_U8S_LE(0x0014), U16_TO_U8S_LE(MS_OS_20_FEATURE_COMPATBLE_ID), 'W', 'I', 'N', 'U', 'S', 'B', 0x00, 0x00,
    0, 0, 0, 0, 0, 0, 0, 0,
    // Registry Property: DeviceInterfaceGUIDs (REG_MULTI_SZ)
    U16_TO_U8S_LE(MS_OS_20_DESC_LEN - 0x0A - 0x14), U16_TO_U8S_LE(MS_OS_20_FEATURE_REG_PROPERTY),
    U16_TO_U8S_LE(0x0007), U16_TO_U8S_LE(0x002A),
    'D', 0, 'e', 0, 'v', 0, 'i', 0, 'c', 0, 'e', 0, 'I', 0, 'n', 0, 't', 0, 'e', 0, 'r', 0, 'f', 0, 'a', 0, 'c', 0,
    'e', 0, 'G', 0, 'U', 0, 'I', 0, 'D', 0, 's', 0, 0, 0,
    U16_TO_U8S_LE(0x0050),
    '{', 0, '6', 0, 'B', 0, '1', 0, 'E', 0, '0', 0, '5', 0, '6', 0, '1', 0, '-', 0, '3', 0, 'C', 0, '7', 0, 'A', 0,
    '-', 0, '4', 0, 'E', 0, '2', 0, 'B', 0, '-', 0, '9', 0, 'B', 0, '3', 0, '1', 0, '-', 0, '5', 0, 'A', 0, '7', 0,
    'C', 0, '0', 0, '2', 0, 'D', 0, 'E', 0, '4', 0, 'F', 0, '1', 0, 'A', 0, '}', 0, 0, 0, 0, 0,
};
TU_VERIFY_STATIC(sizeof(desc_ms_os_20) == MS_OS_20_DESC_LEN, "MS OS 2.0 Deskriptorlänge falsch");

bool tud_vendor_control_xfer_cb(uint8_t rhport, uint8_t stage, tusb_control_request_t const *request) {
    if (stage != CONTROL_STAGE_SETUP) return true;
    if (request->bmRequestType_bit.type == TUSB_REQ_TYPE_VENDOR &&
        request->bRequest == MP_VENDOR_REQUEST_MICROSOFT && request->wIndex == 7) {
        uint16_t total_len;
        memcpy(&total_len, desc_ms_os_20 + 8, 2);
        return tud_control_xfer(rhport, request, (void *)(uintptr_t)desc_ms_os_20, total_len);
    }
    return false;  // Stall für alles andere
}
