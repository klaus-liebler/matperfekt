#pragma once
#include "tusb.h"

// Espressif-VID mit Test-PID. Für eine Veröffentlichung eine eigene PID bei Espressif beantragen.
#define MP_USB_VID 0x303A
#define MP_USB_PID 0x8150
#define MP_VENDOR_REQUEST_WEBUSB 1
#define MP_VENDOR_REQUEST_MICROSOFT 2
#define MP_STRING_COUNT 5

extern const tusb_desc_device_t mp_device_descriptor;
extern const uint8_t mp_config_descriptor[];
extern const char *mp_string_descriptors[MP_STRING_COUNT];
