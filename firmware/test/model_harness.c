// Host-Test: rechnet ein Binärbild (stdin) mit common/mp_model.c, je Schritt eine Zeile mit den Signalen und Ausgängen.
#include <stdio.h>
#include <stdlib.h>
#include "mp_model.h"

/** Sensoren (Blocktyp 61): Wert k des Sensors slot ist slot · 10 + k + 0,5 */
static float sensor(uint8_t slot, uint8_t k) { return slot * 10.0f + k + 0.5f; }

int main(int argc, char **argv) {
    static uint8_t image[MP_MAX_IMAGE];
    mp_sensor_value = sensor;
    int steps = argc > 1 ? atoi(argv[1]) : 0;
    const char *error = mp_load(image, fread(image, 1, sizeof image, stdin));
    if (error) { printf("Fehler: %s\n", error); return 0; }
    if (mp_model.n_sensors) {   // erste Zeile: die Sensoren aus dem Bild
        printf("Sensoren");
        for (int i = 0; i < mp_model.n_sensors; i++) printf(" %d:%d:%d:%d", mp_model.sensors[i].chip, mp_model.sensors[i].bus, mp_model.sensors[i].addr, mp_model.sensors[i].index);
        puts("");
    }
    uint16_t in[MT_MAX_IO], out[MT_MAX_IO] = {0};
    for (int i = 0; i < MT_MAX_IO; i++) in[i] = 1000;
    for (int k = 0; k <= steps; k++) {
        bool ok = mp_step(in, out);
        for (int i = 0; i < mp_model.n_signals; i++) printf("%.9g ", (double)*mp_model.signals[i].value);
        for (int i = 0; i < mp_model.n_io; i++) if (mt_io_output(mp_model.io[i].mode) && mp_model.io[i].mode != MT_IO_DO) printf("%d ", out[i]);
        puts("");
        if (!ok) { printf("Fehler: %s\n", mp_model.error ? mp_model.error : "instabil"); return 0; }
    }
    mp_free();
    return 0;
}
