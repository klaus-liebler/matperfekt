// MatPerfekt – Interpreter für eigene C#-Blöcke. Der Browser übersetzt die IL-Befehle eines Blocks in diesen
// Bytecode (dotnet/MatPerfekt.Compiler/DeviceCode.cs), mp_model.c ruft ihn als Blocktyp 39 auf.
//
// Programm: u8 Version (=1), u8 Eingänge, u8 Parameter, u8 Zustände, u8 Speicherplätze, u8 Platz des Ausgangs (255: keiner),
// u16 Einsprung Init, Output, Derivative (0xFFFF: keiner, relativ zum Befehlsanfang), f32 Anfangswert je Platz, Befehle.
// Speicherplätze der Reihe nach: Eingänge, Parameter, Zustände, Ableitungen, dann Ausgang, Felder und lokale Variablen.
#pragma once
#include <stdbool.h>
#include <stdint.h>

enum { MP_VM_INIT, MP_VM_OUTPUT, MP_VM_DERIV };
#define MP_VM_STACK 32
#define MP_VM_MAX_CODE 8192
#define MP_VM_BUDGET 20000   // höchstens so viele Befehle je Aufruf, dann gilt der Block als hängend

typedef struct {
    const uint8_t *code; uint16_t len;
    const uint8_t *initial;   // f32 je Platz, nicht unbedingt ausgerichtet
    uint8_t ni, np, ns, n, out;
    uint16_t entry[3];
    float *slot;               // n Plätze, vom Aufrufer bereitgestellt
} mp_vm_t;

/** Liest den Kopf und prüft alle Befehle. NULL oder Fehlermeldung. Danach vm->slot mit vm->n Plätzen bereitstellen. */
const char *mp_vm_check(mp_vm_t *vm, const uint8_t *prog, uint16_t len);
/** Plätze auf die Anfangswerte setzen */
void mp_vm_reset(mp_vm_t *vm);
/** Lädt Eingänge (wenn u), Parameter und (wenn x) Zustände und führt einen Einsprung aus. false: zu viele Befehle oder Stapelfehler. */
bool mp_vm_call(mp_vm_t *vm, uint8_t entry, float t, const float *const *u, const volatile float *p, const float *x);
static inline float *mp_vm_states(const mp_vm_t *vm) { return vm->slot + vm->ni + vm->np; }
static inline float *mp_vm_derivs(const mp_vm_t *vm) { return vm->slot + vm->ni + vm->np + vm->ns; }
