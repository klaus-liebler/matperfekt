/*
 * config.h für libwdi im MatPerfekt-G431-Treiberhelfer (statt libwdi/msvc/config.h).
 *
 * Nur WinUSB, nur 64-Bit-Windows (x64), ohne WDK: kein WDK_DIR, keine Coinstaller von Microsoft, kein libusb0/libusbK.
 * WinUSB ist seit Windows 8 im System; die inf bindet es per Include=winusb.inf (siehe patch.ps1).
 */
#ifndef _MSC_VER
#error "Dieses config.h ist für den MSVC-Compiler"
#endif

#if defined(_PREFAST_)
#pragma warning(disable:28719)
#endif
#pragma warning(disable:6258)
#pragma warning(disable:6387)

/* Für die Versionsangabe der KMDF in der inf (#KMDF_VERSION#); ohne Coinstaller nur ein Text */
#define WDF_VER 1011
#define COINSTALLER_DIR "wdf"
#define X64_DIR "x64"

/* Nur der 64-Bit-Installer wird eingebettet */
#define OPT_M64

#define INCLUDE_DEBUG_LOGGING
#define ENABLE_LOGGING 1
