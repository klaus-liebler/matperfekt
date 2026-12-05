// Host-Test für common/mp_vm.c: liest Programm, Parameter und Aufrufe als Text (stdin), schreibt die Ergebnisse.
// Eingabe: Bytes (Anzahl, dann je Byte), Parameter (Anzahl, Werte), Schritte, je Schritt t u0 u1 u2 und die Zustände.
// Ausgabe: Zustände nach Init, dann je Schritt der Ausgang und die Ableitungen.
#include <stdio.h>
#include <stdlib.h>
#include "mp_vm.h"

int main(void) {
    static uint8_t prog[65536];
    unsigned n, np, steps;
    if (scanf("%u", &n) != 1 || n > sizeof prog) return 1;
    for (unsigned i = 0; i < n; i++) { unsigned v; if (scanf("%u", &v) != 1) return 1; prog[i] = (uint8_t)v; }
    if (scanf("%u", &np) != 1 || np > 255) return 1;
    float p[255];
    for (unsigned i = 0; i < np; i++) if (scanf("%f", &p[i]) != 1) return 1;
    mp_vm_t vm;
    const char *e = mp_vm_check(&vm, prog, (uint16_t)n);
    if (e) { printf("Fehler: %s\n", e); return 0; }
    if (vm.np != np) { puts("Fehler: Parameter"); return 0; }
    vm.slot = calloc(vm.n ? vm.n : 1, sizeof(float));
    mp_vm_reset(&vm);
    if (!mp_vm_call(&vm, MP_VM_INIT, 0, NULL, p, NULL)) { puts("Fehler: Init"); return 0; }
    for (unsigned i = 0; i < vm.ns; i++) printf("%.9g ", (double)mp_vm_states(&vm)[i]);
    puts("");
    if (scanf("%u", &steps) != 1) return 1;
    float u[3], x[256], t;
    const float *up[3] = {&u[0], &u[1], &u[2]};
    for (unsigned k = 0; k < steps; k++) {
        if (scanf("%f %f %f %f", &t, &u[0], &u[1], &u[2]) != 4) return 1;
        for (unsigned i = 0; i < vm.ns; i++) if (scanf("%f", &x[i]) != 1) return 1;
        if (!mp_vm_call(&vm, MP_VM_OUTPUT, t, up, p, x)) { puts("Fehler: Output"); return 0; }
        printf("%.9g ", vm.out != 255 ? (double)vm.slot[vm.out] : 0.0);
        if (vm.ns) {
            if (!mp_vm_call(&vm, MP_VM_DERIV, t, up, p, x)) { puts("Fehler: Derivative"); return 0; }
            for (unsigned i = 0; i < vm.ns; i++) printf("%.9g ", (double)mp_vm_derivs(&vm)[i]);
        }
        puts("");
    }
    return 0;
}
