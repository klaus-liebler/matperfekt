# MatPerfekt-Firmware für den STM32G431 auf rto5s (Untermodul rto5s/, feste Fassung).
# Baut beide Boards in einem Baum: matperfekt_mini (HSOS_MiniG431) und matperfekt_weact (WeAct G431 Core).
#   cmake --preset g431 && cmake --build --preset g431
# Danach im Ordner web: npm run copy:firmware:g431 (Bilder für das Flashen aus der App).
cmake_minimum_required(VERSION 3.28)
project(matperfekt_g431 LANGUAGES C CXX)

set(MP_VERSION "2026.12.8" CACHE STRING "Fassung der Firmware (INFO), wie PROJECT_VER beim ESP32-S3")

set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(CMAKE_CXX_STANDARD 26)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

if(NOT RTOS_CHIP STREQUAL "stm32g431")
    message(FATAL_ERROR "RTOS_CHIP=stm32g431 setzen (Preset g431)")
endif()
set(RTOS_STM32G431_PACKAGE "UFQFPN48" CACHE STRING "STM32G431CBU6")
# rto5s als Unterprojekt: nur seine Bibliotheken, keine Beispiele; ohne SSH (wolfSSH). EXCLUDE_FROM_ALL: gebaut wird
# nur, was die Firmware linkt (Kernel, Chip-Paket) - wolfSSL, OPC UA usw. nicht.
set(RTOS_SSH OFF)
add_subdirectory(rto5s EXCLUDE_FROM_ALL)

# ---- Grenzen für 32 KB RAM ------------------------------------------------------------------------------------
# MP_HEAP_BYTES: Heap für Modellbild, Modell und Aufzeichnung (src/heap.cpp). Das Bild liegt nur beim Laden im Heap,
# danach die Blöcke des Modells (höchstens MP_MAX_MEMORY). MP_CAPTURE_VALUES: so viele Messwerte beim Aufzeichnen
# (web/src/engine/boards.ts: captureValues).
set(MP_LIMITS MT_MAX_PAYLOAD=1024 MT_MAX_IO=32 MP_MAX_IMAGE=6144 MP_MAX_MEMORY=10240 MP_HEAP_BYTES=13312
              MP_CAPTURE_VALUES=6000 MP_CONTROL_STACK=2048)

# ---- Fassung (src/mp_version.h im Baum, firmware.txt für npm run copy:firmware:g431) ----------------------------
set(common ${CMAKE_CURRENT_SOURCE_DIR}/../common)
file(GLOB mp_sources CONFIGURE_DEPENDS ${common}/*.c ${common}/*.h ${CMAKE_CURRENT_SOURCE_DIR}/src/*.cpp
     ${CMAKE_CURRENT_SOURCE_DIR}/src/*.hpp)
execute_process(COMMAND git rev-parse HEAD WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR}/rto5s
                OUTPUT_VARIABLE rtos_commit OUTPUT_STRIP_TRAILING_WHITESPACE ERROR_QUIET)
set(gen ${CMAKE_CURRENT_BINARY_DIR}/gen)
add_custom_command(
    OUTPUT ${gen}/mp_version.h ${gen}/firmware.txt
    COMMAND ${CMAKE_COMMAND} -DVERSION=${MP_VERSION} -DRTOS_COMMIT=${rtos_commit} -DOUT_DIR=${gen}
            "-DSOURCES=${mp_sources}" -P ${CMAKE_CURRENT_SOURCE_DIR}/cmake/version.cmake
    DEPENDS ${mp_sources} ${CMAKE_CURRENT_SOURCE_DIR}/cmake/version.cmake ${CMAKE_CURRENT_SOURCE_DIR}/CMakeLists.txt
    COMMENT "Fassung der Firmware")
add_custom_target(mp_version DEPENDS ${gen}/mp_version.h)

# ---- firmware/common (C, wie bei ESP32-S3 und Mega) ------------------------------------------------------------
add_library(mp_common STATIC ${common}/mt_protocol.c ${common}/mt_daq.c ${common}/mp_model.c ${common}/mp_vm.c
            ${common}/mt_sensor.c)
target_include_directories(mp_common PUBLIC ${common})
target_compile_definitions(mp_common PUBLIC ${MP_LIMITS})
target_compile_options(mp_common PRIVATE -Wall -Wextra -Werror -Os)

# ---- je Board ein Abbild ----------------------------------------------------------------------------------------
foreach(board mini weact)
    string(TOUPPER ${board} BOARD)
    rtos_add_firmware(matperfekt_${board}
        SOURCES src/main.cpp src/io.cpp src/heap.cpp src/daq.cpp src/sensors.cpp
        LIBRARIES rtos_stm32g431 mp_common)
    target_compile_definitions(matperfekt_${board} PRIVATE MP_BOARD_${BOARD})
    target_include_directories(matperfekt_${board} PRIVATE src ${gen})
    target_compile_options(matperfekt_${board} PRIVATE $<$<COMPILE_LANGUAGE:CXX>:-Wall -Wextra -Werror>)
    add_dependencies(matperfekt_${board} mp_version)
endforeach()
