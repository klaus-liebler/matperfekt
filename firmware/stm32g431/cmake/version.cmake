# Fassung der Firmware für INFO: "<MP_VERSION> <Kennung>". Kennung = die ersten 4 Byte des SHA-256 über die Quellen
# (firmware/common und firmware/stm32g431/src) und den Stand von rto5s, wie beim Arduino Mega (mega2560/version.py):
# Jede Änderung ergibt eine neue Kennung, die App erkennt daran, ob die Firmware auf dem Gerät aktuell ist.
# Aufruf: cmake -DVERSION=… -DRTOS_COMMIT=… -DOUT_DIR=… -DSOURCES="a;b;…" -P version.cmake
set(text "${VERSION}\n${RTOS_COMMIT}\n")
list(SORT SOURCES)
foreach(f IN LISTS SOURCES)
    file(READ "${f}" content)
    string(REPLACE "\r\n" "\n" content "${content}")  # gleiche Kennung mit LF und CRLF
    get_filename_component(name "${f}" NAME)
    string(APPEND text "${name}\n${content}")
endforeach()
string(SHA256 hash "${text}")
string(SUBSTRING "${hash}" 0 8 id)
set(firmware "${VERSION} ${id}")
set(header "// erzeugt von cmake/version.cmake\n#pragma once\n#define MP_FIRMWARE \"${firmware}\"\n")
if(EXISTS "${OUT_DIR}/mp_version.h")
    file(READ "${OUT_DIR}/mp_version.h" old)
else()
    set(old "")
endif()
if(NOT old STREQUAL header)
    file(WRITE "${OUT_DIR}/mp_version.h" "${header}")
endif()
file(WRITE "${OUT_DIR}/firmware.txt" "${firmware}\n")
