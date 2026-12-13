// Dieselben Formeln wie in web/src/engine/library.ts. web/test/device-model.test.ts vergleicht beide.
#include "mp_model.h"
#include "mp_vm.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>

typedef struct block block_t;
#define MAX_IN 8   // höchstens so viele Eingänge je Block
typedef struct {
    uint8_t inputs, params, states;
    /** Feld: 0 keines, 1 Koeffizienten einer Übertragungsfunktion, 2 Wertepaare t y, 3 Kennlinie x… y… m…, 4 Bytecode (mp_vm.h),
     *  5 Zustandsraum A B C D x0 (Zustände: n), 6 diskrete Übertragungsfunktion b0…bn a1…an, 7 diskreter Zustandsraum wie 5 */
    uint8_t vector;
    const char *(*init)(block_t *b);
    void (*out)(block_t *b, const float *x, double t, bool major);
    void (*deriv)(const block_t *b, const float *x, float *dx);
    void (*update)(block_t *b, double t);
} type_t;

struct block {
    const type_t *type;
    const float *u[MAX_IN];
    float *y;
    volatile float *p;       // Parameter, im Betrieb einstellbar
    const double *d;         // dieselben Parameter, genau genug für Zeiten
    const float *v; uint16_t nv;
    uint8_t np;              // Zahl der Parameter
    mp_vm_t *vm;             // eigener C#-Block
    const float *const *lsrc; const uint8_t *lk; uint8_t nl;   // Parameter als Eingang: p[lk[i]] = *lsrc[i] vor out()
    uint16_t first, states;  // Zustände ab x[first]
    // Speicher des Blocks
    uint32_t n, size;
    float m, next, *buf;
    double at;
};

mp_model_t mp_model;
static block_t *blocks;
static uint16_t n_blocks, nx;
static uint8_t solver;
static double h, now;   // now: Zeit der laufenden Stufe, für C#-Blöcke in derivative()
static uint32_t tick;
static float *y, *held, *x, *xs, *k1, *k2, *k3, *k4;
static const float **out_src;
static float hw_in[MT_MAX_IO];
static const float zero;

// ---- Speicher: alles auf einmal frei -------------------------------------------------
typedef union chunk { union chunk *next; double align; } chunk_t;
static chunk_t *chunks;
static size_t used;

static void *take(size_t n, size_t size) {
    size_t bytes = sizeof(chunk_t) + (n ? n : 1) * size;
    if (bytes > MP_MAX_MEMORY - used) return NULL;
    chunk_t *c = calloc(1, bytes);
    if (!c) return NULL;
    used += bytes;
    c->next = chunks; chunks = c;
    return c + 1;
}

void mp_free(void) {
    while (chunks) { chunk_t *c = chunks; chunks = c->next; free(c); }
    used = 0; n_blocks = 0;
    memset(&mp_model, 0, sizeof mp_model);
}

// ---- Blöcke ----------------------------------------------------------------------------
#define NC __attribute__((unused))
#define OUT(name) static void name##_out(NC block_t *b, NC const float *x, NC double t, NC bool major)
#define DERIV(name) static void name##_deriv(NC const block_t *b, NC const float *x, float *dx)
#define UPDATE(name) static void name##_update(block_t *b, NC double t)
#define INIT(name) static const char *name##_init(block_t *b)
#define U (*b->u[0])
#define V (*b->u[1])
#define W (*b->u[2])
#define Y (*b->y)
#define P(i) b->p[i]
#define D(i) b->d[i]
#define PI2 6.2831853f
#define DYNAMIC 255   // type_t.states: Zahl der Zustände aus Parameter 1; type_t.params: Zahl steht davor (u8)

static bool hit(double t, double ts) { return !(ts > 0) || fabs(t - round(t / ts) * ts) <= 1e-9 * fmax(1, fabs(t)); }

static float uniform(uint32_t *seed) {
    uint32_t t = (*seed += 0x6d2b79f5u);
    t = (t ^ t >> 15) * (t | 1);
    t ^= t + (t ^ t >> 7) * (t | 61);
    return (float)((t ^ t >> 14) / 4294967296.0);
}
static float gaussian(uint32_t *seed) {
    float a = fmaxf(uniform(seed), 1e-12f), b = uniform(seed);
    return sqrtf(-2.0f * logf(a)) * cosf(PI2 * b);
}

OUT(sine) { double n = (double)P(1) * t; Y = P(3) + P(0) * sinf(PI2 * (float)(n - floor(n)) + P(2)); }
OUT(step) { Y = t >= D(0) - 1e-12 ? P(1) : P(2); }
OUT(ramp) { Y = P(2) + (t > D(1) ? P(0) * (float)(t - D(1)) : 0.0f); }
OUT(pulse) {
    double a = t - D(3), n = a - D(1) * floor(a / D(1) + 1e-12);
    Y = a >= -1e-12 && n < D(1) * D(2) / 100 - 1e-12 ? P(0) : 0.0f;
}
OUT(constant) { Y = P(0); }
OUT(clock) { Y = (float)t; }

INIT(noise) { b->n = (uint32_t)(int64_t)fmod(D(3), 4294967296.0); b->m = gaussian(&b->n); return NULL; }
OUT(noise) { Y = P(1) + P(0) * b->m; }
UPDATE(noise) { if (hit(t + h, D(2))) b->m = gaussian(&b->n); }

OUT(lookup) {   // Wertepaare t y, linear interpoliert
    const float *d = b->v, s = (float)t;
    int lo = 0, hi = b->nv / 2 - 1;
    if (s <= d[0]) { Y = d[1]; return; }
    if (s >= d[2 * hi]) { Y = d[2 * hi + 1]; return; }
    while (hi - lo > 1) { int m = (lo + hi) / 2; if (d[2 * m] <= s) lo = m; else hi = m; }
    Y = d[2 * lo + 1] + (d[2 * hi + 1] - d[2 * lo + 1]) * (s - d[2 * lo]) / (d[2 * hi] - d[2 * lo]);
}

/** Kennlinie wie web/src/engine/lookup.ts: P(0) 0 linear, 1 Stufe, 2 Spline; P(1) 0 halten, 1 linear */
OUT(curve) {
    const int n = b->nv / 3;
    const float *xs = b->v, *ys = xs + n, *m = ys + n, u = U;
    const int mode = (int)P(0), ext = (int)P(1) && mode != 1;
    if (n == 1) { Y = ys[0]; return; }
    int lo = 0, hi = n - 1;
    if (u <= xs[0] || u >= xs[n - 1]) {
        const int last = u >= xs[n - 1];
        if (!ext) { Y = ys[last ? n - 1 : 0]; return; }
        lo = last ? n - 2 : 0; hi = lo + 1;
    } else {
        while (hi - lo > 1) { int k = (lo + hi) / 2; if (xs[k] <= u) lo = k; else hi = k; }
        if (mode == 1) { Y = ys[lo]; return; }
    }
    const float h = xs[hi] - xs[lo];
    if (mode != 2 || u <= xs[0] || u >= xs[n - 1]) { Y = ys[lo] + (ys[hi] - ys[lo]) * (u - xs[lo]) / h; return; }
    const float a = (xs[hi] - u) / h, c = (u - xs[lo]) / h;
    Y = a * ys[lo] + c * ys[hi] + ((a * a * a - a) * m[lo] + (c * c * c - c) * m[hi]) * h * h / 6.0f;
}

OUT(threepoint) {   // Ansprechwert Hysterese Wert; b->m: −1, 0 oder 1
    if (major) {
        float u = U, a = P(0), off = P(0) - P(1);
        b->m = u >= a ? 1.0f : u <= -a ? -1.0f : b->m == 1.0f && u < off ? 0.0f : b->m == -1.0f && u > -off ? 0.0f : b->m;
    }
    Y = b->m * P(2);
}
OUT(preload) { float u = U; Y = u + P(0) * (float)((u > 0) - (u < 0)); }
OUT(gain) { Y = P(0) * U; }
OUT(sum) { Y = U + P(0) * V; }
OUT(product) { Y = U * V; }
OUT(abs) { Y = fabsf(U); }
OUT(sqrt) { Y = copysignf(sqrtf(fabsf(U)), U); }
// Reihenfolge wie die Option "Funktion" in web/src/engine/library.ts (MathFcn)
OUT(mathfcn) {
    float u = U;
    switch ((int)P(0)) {
    case 0: Y = sinf(u); break;   case 1: Y = cosf(u); break;   case 2: Y = tanf(u); break;
    case 3: Y = asinf(u); break;  case 4: Y = acosf(u); break;  case 5: Y = atanf(u); break;
    case 6: Y = expf(u); break;   case 7: Y = logf(u); break;   case 8: Y = log10f(u); break;
    case 9: Y = u * u; break;     case 10: Y = 1.0f / u; break; default: Y = (float)((u > 0) - (u < 0)); break;
    }
}
OUT(switch) { Y = V >= P(0) ? U : W; }
OUT(saturation) { Y = fminf(P(1), fmaxf(P(0), U)); }
OUT(deadzone) { float u = U, lo = P(0), hi = P(1); Y = u > hi ? u - hi : u < lo ? u - lo : 0.0f; }
OUT(relay) {
    if (major) { if (U >= P(0)) b->n = 1; else if (U <= P(1)) b->n = 0; }
    Y = b->n ? P(2) : P(3);
}
// Trigger: Schmitt-Trigger (Schwelle ± Hysterese/2) im Hauptschritt; P(0) Flanke (0 steigend, 1 fallend, 2 beide), P(3) Vor- oder Nachlauf.
// Speicher: n gestartet, m Pegel, next ausgelöst, at Zeit der Flanke. Wie Trigger in dotnet/MatPerfekt.Compiler/Simulation/Library.cs.
static bool fired(block_t *b, double t) {
    float u = U, thr = P(1), hy = fabsf(P(2)) / 2;
    if (P(0) == 3) { if (!b->next && u != 0 && !isnan(u)) { b->next = 1; b->at = t; } return b->next; }   // Simulation beenden: ungleich 0
    if (!b->n) { b->n = 1; b->m = u >= thr; return b->next; }
    bool high = b->m > 0.5f, level = high ? !(u < thr - hy) : u >= thr + hy;
    if (level != high) {
        b->m = level;
        if (!b->next && (P(0) == 2 || (P(0) == 0) == level)) { b->next = 1; b->at = t; }
    }
    return b->next;
}
OUT(trigger_start) { if (major) Y = fired(b, t); }
OUT(trigger_stop) { if (major) Y = fired(b, t) && t >= b->at + D(3) - 1e-9; }
OUT(rate) {
    float dt = (float)(t - b->at);
    Y = b->n ? fminf(b->m + P(0) * dt, fmaxf(b->m + P(1) * dt, U)) : U;
}
UPDATE(rate) { b->n = 1; b->m = Y; b->at = t; }
INIT(integrator) { x[b->first] = P(0); return NULL; }
OUT(state) { Y = x[0]; }
DERIV(integrator) { dx[0] = U; }
DERIV(pt1) { dx[0] = (P(0) * U - x[0]) / P(1); }
OUT(dt1) { Y = P(0) / P(1) * (U - x[0]); }
DERIV(pt1t2) { dx[0] = (P(0) * U - x[0]) / P(1); dx[1] = (x[0] - x[1]) / P(2); }
OUT(state1) { Y = x[1]; }
DERIV(pt2) { float w = P(2); dx[0] = x[1]; dx[1] = w * w * (P(0) * U - x[0]) - 2 * P(1) * w * x[1]; }
DERIV(dt1) { dx[0] = (U - x[0]) / P(1); }

// v: b0, dann je n Werte b[j] - a[j]·b0 und a[j]
OUT(tf) {
    uint16_t n = b->states;
    float s = b->v[0] * U;
    for (uint16_t j = 1; j <= n; j++) s += b->v[j] * x[n - j];
    Y = s;
}
DERIV(tf) {
    uint16_t n = b->states;
    if (!n) return;
    float s = U;
    for (uint16_t i = 0; i + 1 < n; i++) dx[i] = x[i + 1];
    for (uint16_t j = 1; j <= n; j++) s -= b->v[n + j] * x[n - j];
    dx[n - 1] = s;
}

// Parallel- und Idealform. x[0] ist der I-Anteil am Ausgang, x[1] der Filter des D-Anteils.
// P: Kp Ki Kd N Struktur Tn Tv I_aktiv D_aktiv AntiWindup I_min I_max u_min u_max T1 (kleiner 0: N gilt)
// Filterzeitkonstante mindestens eine Schrittweite, sonst wird der Filterzustand instabil (wie library.ts)
static float pid_n(const block_t *b) { return P(14) >= 0 ? 1 / fmaxf(P(14), (float)h) : fminf(P(3), (float)(1 / h)); }
// 2-DOF (Typ 44, zusätzlich P: Eingang b c): Sollwert w = U, Istwert y = V
static float pid_e(const block_t *b) { return b->np > 15 && P(15) == 1 ? U - V : U; }
static float pid_ep(const block_t *b) { return b->np > 15 && P(15) == 1 ? P(16) * U - V : U; }
static float pid_ed(const block_t *b) { return b->np > 15 && P(15) == 1 ? P(17) * U - V : U; }
static float pid(const block_t *b, const float *x, float *di) {
    float e = pid_e(b), i = x[0];
    bool ideal = P(4) == 1;
    float ki = !(P(7) > 0) ? 0 : !ideal ? P(1) : P(5) > 0 ? P(0) / P(5) : 0;
    float kd = !(P(8) > 0) ? 0 : ideal ? P(0) * P(6) : P(2);
    if (P(9) == 1) i = fminf(P(11), fmaxf(P(10), i));
    *di = ki * e;
    return P(0) * pid_ep(b) + i + kd * pid_n(b) * (pid_ed(b) - x[1]);
}
static void pid_major(block_t *b, float *i) {
    float e = pid_e(b);
    if (!(P(7) > 0) || (P(9) == 3 && ((e > 0 && b->m < 0) || (e < 0 && b->m > 0)))) *i = 0;
    if (P(9) == 1) *i = fminf(P(11), fmaxf(P(10), *i));
    if (e != 0) b->m = e > 0 ? 1 : -1;
}
static float *state(const block_t *b) { return x + b->first; }
OUT(pid) {
    float di;
    if (major) pid_major(b, state(b));   // x zeigt jetzt auf denselben Speicher
    float v = pid(b, x, &di);
    Y = P(9) == 2 ? fminf(P(13), fmaxf(P(12), v)) : v;
}
DERIV(pid) {
    float di, v = pid(b, x, &di);
    dx[0] = P(9) == 2 && ((v >= P(13) && di > 0) || (v <= P(12) && di < 0)) ? 0 : di;
    dx[1] = pid_n(b) * (pid_ed(b) - x[1]);
}

// Diskreter PID-Regler (Parallelform, wie DiscretePid in Library.cs).
// P: Eingang Kp Ki Kd N b c Abtastzeit Methode Begrenzung u_min u_max AntiWindup Kb
// buf: Integrator des I-Anteils, Integrator im D-Filter, beide für den nächsten Abtastschritt; n: Werte stehen bereit
INIT(dpid) {
    if (!(D(7) > 0)) return "Diskreter PID-Regler: Die Abtastzeit muss größer als 0 sein";
    if (P(9) > 0 && !(P(10) < P(11))) return "Diskreter PID-Regler: u_min muss kleiner als u_max sein";
    return (b->buf = take(4, sizeof(float))) ? NULL : "Zu wenig Speicher auf dem Gerät";
}
OUT(dpid) {
    if (major && hit(t, D(7))) {
        float ts = (float)D(7), kp = P(1), ki = P(2), kd = P(3), n = P(4), ep, ei, ed;
        float g = P(8) == 1 ? 1.0f : P(8) == 2 ? 0.5f : 0.0f;
        if (P(0) == 1) { ep = P(5) * U - V; ei = U - V; ed = P(6) * U - V; } else ep = ei = ed = U;
        float *s = b->buf, i = s[0] + g * ki * ts * ei, d = (kd * n * ed - n * s[1]) / (1 + g * n * ts);
        float v = kp * ep + i + d, sat = P(9) > 0 ? fminf(P(11), fmaxf(P(10), v)) : v, di = ki * ei;
        if (P(9) > 0 && P(12) == 1 && sat != v && (di > 0) - (di < 0) == (v - sat > 0) - (v - sat < 0)) di = 0;
        if (P(9) > 0 && P(12) == 2) di += P(13) * (sat - v);
        s[2] = s[0] + ts * di; s[3] = s[1] + ts * d; b->n = 1;
        b->m = sat;
    }
    Y = b->m;
}
UPDATE(dpid) { if (b->n && hit(t, D(7))) { b->buf[0] = b->buf[2]; b->buf[1] = b->buf[3]; b->n = 0; } }

// Begrenzter Integrator. P: Startwert Min Max
INIT(limint) { x[b->first] = fminf(P(2), fmaxf(P(1), P(0))); return P(2) > P(1) ? NULL : "Integrator (begrenzt): Min muss kleiner als Max sein"; }
OUT(limint) {
    if (major) state(b)[0] = fminf(P(2), fmaxf(P(1), x[0]));   // x zeigt jetzt auf denselben Speicher
    Y = fminf(P(2), fmaxf(P(1), x[0]));
}
DERIV(limint) { float v = x[0], u = U; dx[0] = (v >= P(2) && u > 0) || (v <= P(1) && u < 0) ? 0.0f : u; }

// Stellglieder. P: Stellzeit Min Max Startwert
static const char *stell_check(const block_t *b) {
    return P(2) > P(1) && P(0) > 0 && P(3) >= P(1) && P(3) <= P(2) ? NULL : "Stellglied: ungültige Parameter";
}
INIT(stell1) { b->m = P(3); b->at = 0; return stell_check(b); }
OUT(stell1) {
    float v = (P(2) - P(1)) / P(0) * (float)(t - b->at), u = fminf(P(2), fmaxf(P(1), U));
    Y = fminf(b->m + v, fmaxf(b->m - v, u));
}
UPDATE(stell1) { b->m = Y; b->at = t; }
INIT(stell2) { x[b->first] = P(3); return stell_check(b); }
OUT(stell2) {
    if (major) state(b)[0] = fminf(P(2), fmaxf(P(1), x[0]));
    Y = fminf(P(2), fmaxf(P(1), x[0]));
}
DERIV(stell2) {
    float v = x[0], r = (P(2) - P(1)) / P(0) * fminf(1.0f, fmaxf(-1.0f, U));
    dx[0] = (v >= P(2) && r > 0) || (v <= P(1) && r < 0) ? 0.0f : r;
}


// buf: Ringspeicher mit einem Wert je Schritt, n: so viele kamen bisher
static const char *ring(block_t *b, double T) {
    double steps = ceil(T / h) + 3;
    if (steps > 20000) return "Totzeit braucht zu viel Speicher: höchstens 20000 Schritte";
    b->size = steps < 3 ? 3 : (uint32_t)steps;
    return (b->buf = take(b->size, sizeof(float))) ? NULL : "Zu wenig Speicher auf dem Gerät";
}
static float delayed(const block_t *b, double t, double T, float initial) {
    double q = (t - T) / h;
    if (!b->n || q < -1e-9) return initial;
    uint32_t i = (uint32_t)(q + 1e-9);
    float a = b->buf[(i >= b->n - 1 ? b->n - 1 : i) % b->size];
    return i >= b->n - 1 ? a : a + (float)(q - i) * (b->buf[(i + 1) % b->size] - a);
}
INIT(delay) { return ring(b, D(0)); }
OUT(delay) { Y = D(0) > 0 ? delayed(b, t, D(0), P(1)) : U; }
UPDATE(delay) { b->buf[b->n++ % b->size] = U; }

// PTn: n gleiche PT1-Glieder und eine Totzeit. P: K n T Totzeit (n bestimmt die Zahl der Zustände)
INIT(ptn) { return D(3) > 0 ? ring(b, D(3)) : NULL; }
OUT(ptn) {
    float last = x[b->states - 1];
    if (major) b->m = last;
    Y = D(3) > 0 ? delayed(b, t, D(3), 0.0f) : last;
}
DERIV(ptn) {
    dx[0] = (P(0) * U - x[0]) / P(2);
    for (uint16_t i = 1; i < b->states; i++) dx[i] = (x[i - 1] - x[i]) / P(2);
}
UPDATE(ptn) { if (D(3) > 0) b->buf[b->n++ % b->size] = b->m; }

// Der neue Wert ist erst ab dem nächsten Abtastzeitpunkt sichtbar
INIT(unit) { b->m = P(1); return NULL; }
OUT(unit) { if (major && b->n && hit(t, D(0))) { b->m = b->next; b->n = 0; } Y = b->m; }
UPDATE(unit) { if (hit(t, D(0))) { b->next = U; b->n = 1; } }
OUT(zoh) { if (major && hit(t, D(0))) b->m = U; Y = b->m; }
INIT(adc) { return P(1) > P(0) && P(2) >= 1 && P(2) <= 24 ? NULL : "Rauschen durch Abtasten: ungültige Parameter"; }
OUT(adc) {   // Min Max Bits Abtastintervall
    if (major && hit(t, D(3))) {
        double lsb = (D(1) - D(0)) / (exp2(D(2)) - 1), u = fmin(D(1), fmax(D(0), (double)U));
        b->m = (float)(D(0) + floor((u - D(0)) / lsb + 0.5) * lsb);
    }
    Y = b->m;
}
INIT(dint) { b->m = P(2); return NULL; }
OUT(dint) { if (major && b->n && hit(t, D(1))) { b->m = b->next; b->n = 0; } Y = b->m; }
UPDATE(dint) { if (hit(t, D(1))) { b->next = b->m + P(0) * P(1) * U; b->n = 1; } }

INIT(hardware) {
    if (!(D(0) >= 0 && D(0) < mp_model.n_io)) return "Hardware-Block ohne Pin";
    b->u[0] = &hw_in[(uint8_t)D(0)];
    return NULL;
}
OUT(digital) { Y = P(1) != 0 ? 1 - U : U; }   // P(1): invertiert (low-aktiv)
OUT(analog) { Y = P(1) + U * (P(2) - P(1)) / 4095.0f; }
// Inkrementalgeber: U ist der Zählerstand modulo 65536, aufsummiert wird die Differenz (höchstens ±32767 je Schritt).
// P: Pin-Eintrag Faktor; n: letzter Rohwert, next: begonnen, at: Zählerstand
INIT(encoder) { b->next = 0; b->at = 0; return hardware_init(b); }
OUT(encoder) {
    if (major) {
        uint16_t raw = (uint16_t)U;
        if (b->next) b->at += (int16_t)(uint16_t)(raw - (uint16_t)b->n); else { b->at = (int16_t)raw; b->next = 1; }
        b->n = raw;
    }
    Y = (float)(b->at * P(1));
}

// Eigener C#-Block: Bytecode für mp_vm.c. Ein Fehler (Endlosschleife) hält das Modell an.
INIT(cs) {
    mp_vm_reset(b->vm);
    if (!mp_vm_call(b->vm, MP_VM_INIT, 0, NULL, b->p, NULL)) return "C#-Block: Init() bricht nicht ab";
    memcpy(x + b->first, mp_vm_states(b->vm), b->states * sizeof *x);
    return NULL;
}
OUT(cs) {
    if (!mp_vm_call(b->vm, MP_VM_OUTPUT, (float)t, b->u, b->p, x)) mp_model.error = "C#-Block: Output() bricht nicht ab";
    Y = b->vm->out != 255 ? b->vm->slot[b->vm->out] : 0.0f;
}
DERIV(cs) {
    if (!b->states) return;
    if (!mp_vm_call(b->vm, MP_VM_DERIV, (float)now, b->u, b->p, x)) mp_model.error = "C#-Block: Derivative() bricht nicht ab";
    memcpy(dx, mp_vm_derivs(b->vm), b->states * sizeof *dx);
}

// ---- Weitere Blöcke (wie in dotnet/MatPerfekt.Compiler/Simulation/Library.cs) ----------------------------------
#define UI(i) (*b->u[i])
// Wiederholte Folge: Wertepaare t y, Periode = letzte Zeit; bei doppelten Zeiten gilt der spätere Wert
OUT(repseq) {
    const float *d = b->v;
    int n = b->nv / 2, k = 0;
    double p = d[2 * (n - 1)], s = t - p * floor(t / p);
    if (s >= p) s = 0;
    while (k + 2 < n && d[2 * (k + 1)] <= s) k++;
    float dt = d[2 * (k + 1)] - d[2 * k];
    Y = dt > 0 ? d[2 * k + 1] + (d[2 * k + 3] - d[2 * k + 1]) * (float)(s - d[2 * k]) / dt : d[2 * k + 3];
}
INIT(repseq) {
    const float *d = b->v;
    int n = b->nv / 2;
    if (n < 2 || d[0] != 0 || !(d[2 * (n - 1)] > 0)) return "Wiederholte Folge: ungültige Zeiten";
    for (int i = 1; i < n; i++) if (d[2 * i] < d[2 * i - 2]) return "Wiederholte Folge: Zeiten dürfen nicht fallen";
    return NULL;
}
// PWM-Generator. P: Frequenz_Hz Amplitude Eingang (1: Tastgrad in %)
OUT(pwmgen) {
    double f = D(0), d = U * (P(2) == 1 ? 0.01 : 1);
    if (!(f > 0)) { Y = 0; return; }
    double ph = t * f - floor(t * f + 1e-9);
    Y = ph < d - 1e-9 ? P(1) : 0.0f;
}
// Minimum/Maximum. P: Funktion (1: max) Eingaenge
OUT(minmax) {
    int n = (int)fmaxf(2, fminf(8, floorf(P(1) + 0.5f)));
    float v = U;
    for (int i = 1; i < n; i++) v = P(0) == 1 ? fmaxf(v, UI(i)) : fminf(v, UI(i));
    Y = v;
}
OUT(divide) { Y = U / V; }
// Vergleich: Operator == ≠ < ≤ > ≥ mit dem zweiten Eingang plus P(1) (Vergleich mit Konstante: zweiter Eingang offen)
OUT(relop) {
    float a = U, c = V + P(1);
    bool y;
    switch ((int)P(0)) {
    case 0: y = a == c; break; case 1: y = a != c; break; case 2: y = a < c; break;
    case 3: y = a <= c; break; case 4: y = a > c; break; default: y = a >= c; break;
    }
    Y = y;
}
// Logikgatter. P: Operator (UND ODER XOR NAND NOR NICHT) Eingaenge
OUT(logic) {
    int op = (int)P(0), n = op == 5 ? 1 : (int)fmaxf(2, fminf(8, floorf(P(1) + 0.5f))), k = 0;
    for (int i = 0; i < n; i++) if (UI(i) != 0 && !isnan(UI(i))) k++;
    bool y = op == 0 ? k == n : op == 1 ? k > 0 : op == 2 ? k % 2 == 1 : op == 3 ? k < n : k == 0;
    Y = y;
}
OUT(quantizer) { float q = P(0); Y = q > 0 ? q * roundf(U / q) : U; }
// Lose. P: Totgang Anfangswert; m: Ausgang im letzten Hauptschritt
INIT(backlash) { b->m = P(1); return NULL; }
OUT(backlash) {
    float w = fabsf(P(0)) / 2, v = fminf(U + w, fmaxf(U - w, b->m));
    if (major) b->m = v;
    Y = v;
}
OUT(manual) { Y = P(0) == 1 ? V : U; }
// Mehrfachschalter. P: Eingaenge Zaehlung (1: ab 0); Eingang 0 wählt
OUT(multiport) {
    int n = (int)fmaxf(2, fminf(7, floorf(P(0) + 0.5f)));
    float k = floorf(U + 0.5f) - (P(1) == 1 ? 0 : 1);
    Y = isnan(k) ? NAN : UI(1 + (int)fminf(n - 1, fmaxf(0, k)));
}
// Differenzierer: Differenzenquotient zum letzten Hauptschritt. m: u dort, at: Zeit, n: gestartet, next: letzter Wert
OUT(derivative) {
    if (b->n && t > b->at) b->next = (U - b->m) / (float)(t - b->at);
    Y = b->n ? b->next : 0.0f;
}
UPDATE(derivative) { b->m = U; b->at = t; b->n = 1; }

// ---- Integrator mit Reset, Zustandsraum, diskrete Übertragungsfunktion und diskreter Zustandsraum ------------------
/** Zahl der Zustände eines Zustandsraumfelds A(n·n) B(n) C(n) D x0(n): nv = n² + 3n + 1, sonst −1 */
static int ss_n(uint16_t nv) { for (int n = 0; n * n + 3 * n + 1 <= nv; n++) if (n * n + 3 * n + 1 == nv) return n; return -1; }
// Integrator mit Reset. P: Startwert Reset (1 steigend, 2 fallend, 3 beide, 4 Pegel); m: letzter Reset-Eingang, n: gestartet, next: hält
INIT(intreset) { x[b->first] = P(0); b->n = 0; b->next = 0; return NULL; }
OUT(intreset) {
    if (major) {
        float r = V, mode = P(1);
        bool up = b->n && b->m <= 0 && r > 0, down = b->n && b->m > 0 && r <= 0;
        b->next = mode == 4 && r != 0;
        if (b->next || (mode == 1 && up) || (mode == 2 && down) || (mode == 3 && (up || down))) state(b)[0] = P(0);   // x zeigt jetzt auf denselben Speicher
        b->m = r; b->n = 1;
    }
    Y = x[0];
}
DERIV(intreset) { dx[0] = b->next ? 0.0f : U; }
// Zustandsraum (kontinuierlich): v = A B C D x0
INIT(ss) { const float *v = b->v; int n = b->states; for (int i = 0; i < n; i++) x[b->first + i] = v[n * n + 2 * n + 1 + i]; return NULL; }
OUT(ss) {
    const float *v = b->v, *c = v + b->states * (b->states + 1);
    int n = b->states;
    float y = c[n] * U;
    for (int i = 0; i < n; i++) y += c[i] * x[i];
    Y = y;
}
DERIV(ss) {
    const float *v = b->v, *bb = v + b->states * b->states;
    int n = b->states;
    for (int i = 0; i < n; i++) { float s = bb[i] * U; for (int j = 0; j < n; j++) s += v[i * n + j] * x[j]; dx[i] = s; }
}
// Diskret: buf[0..n) Zustand, buf[n..2n) neuer Zustand; n (Feld) bereit; m Ausgang. P: Abtastzeit
static const char *dvec_init(block_t *b, int n, const float *x0) {
    if (!(D(0) > 0)) return "Die Abtastzeit muss größer als 0 sein";
    if (!(b->buf = take(2u * (n ? n : 1), sizeof(float)))) return "Zu wenig Speicher auf dem Gerät";
    b->size = n; b->n = 0; b->m = 0;
    for (int i = 0; i < n; i++) b->buf[i] = x0 ? x0[i] : 0;
    return NULL;
}
UPDATE(dvec) {
    if (b->n && hit(t, D(0))) { memcpy(b->buf, b->buf + b->size, b->size * sizeof(float)); b->n = 0; }
}
INIT(dtf) { return dvec_init(b, b->nv / 2, NULL); }
OUT(dtf) {   // Direktform II transponiert, v = b0…bn a1…an
    if (major && hit(t, D(0))) {
        int n = b->size;
        const float *bb = b->v, *a = b->v + n + 1;
        float *s = b->buf, *nx = b->buf + n, u = U, y = bb[0] * u + (n ? s[0] : 0);
        for (int i = 0; i < n; i++) nx[i] = (i + 1 < n ? s[i + 1] : 0) + bb[i + 1] * u - a[i] * y;
        b->m = y; b->n = 1;
    }
    Y = b->m;
}
INIT(dss) { int n = ss_n(b->nv); return dvec_init(b, n, b->v + n * n + 2 * n + 1); }
OUT(dss) {
    if (major && hit(t, D(0))) {
        int n = b->size;
        const float *a = b->v, *bb = a + n * n, *c = bb + n;
        float *s = b->buf, *nx = b->buf + n, u = U, y = c[n] * u;
        for (int i = 0; i < n; i++) y += c[i] * s[i];
        for (int i = 0; i < n; i++) { float v = bb[i] * u; for (int j = 0; j < n; j++) v += a[i * n + j] * s[j]; nx[i] = v; }
        b->m = y; b->n = 1;
    }
    Y = b->m;
}

// Sensor an I2C oder 1-Wire (mt_sensor.h): P(0) Stelle in mp_model.sensors, P(1) welcher Wert; im Hauptschritt gelesen
float (*mp_sensor_value)(uint8_t slot, uint8_t k);
OUT(sensor) { if (major) b->m = mp_sensor_value ? mp_sensor_value((uint8_t)P(0), (uint8_t)P(1)) : 0; Y = b->m; }

/** Die Nummer ist Teil des Formats (web/src/engine/device-model.ts): nur hinten anfügen. */
static const type_t types[] = {
    [0] = {0, 4, 0, 0, NULL, sine_out, NULL, NULL},
    [1] = {0, 3, 0, 0, NULL, step_out, NULL, NULL},
    [2] = {0, 3, 0, 0, NULL, ramp_out, NULL, NULL},
    [3] = {0, 4, 0, 0, NULL, pulse_out, NULL, NULL},
    [4] = {0, 1, 0, 0, NULL, constant_out, NULL, NULL},
    [5] = {0, 0, 0, 0, NULL, clock_out, NULL, NULL},
    [6] = {0, 4, 0, 0, noise_init, noise_out, NULL, noise_update},
    [7] = {0, 0, 0, 2, NULL, lookup_out, NULL, NULL},
    [8] = {1, 1, 0, 0, NULL, gain_out, NULL, NULL},
    [9] = {2, 1, 0, 0, NULL, sum_out, NULL, NULL},
    [10] = {2, 0, 0, 0, NULL, product_out, NULL, NULL},
    [11] = {1, 0, 0, 0, NULL, abs_out, NULL, NULL},
    [12] = {1, 0, 0, 0, NULL, sqrt_out, NULL, NULL},
    [13] = {3, 1, 0, 0, NULL, switch_out, NULL, NULL},
    [14] = {1, 2, 0, 0, NULL, saturation_out, NULL, NULL},
    [15] = {1, 2, 0, 0, NULL, deadzone_out, NULL, NULL},
    [16] = {1, 4, 0, 0, NULL, relay_out, NULL, NULL},
    [17] = {1, 2, 0, 0, NULL, rate_out, NULL, rate_update},
    [18] = {1, 1, 1, 0, integrator_init, state_out, integrator_deriv, NULL},
    [19] = {1, 2, 1, 0, NULL, state_out, pt1_deriv, NULL},
    [20] = {1, 2, 1, 0, NULL, dt1_out, dt1_deriv, NULL},
    [21] = {1, 0, 0, 1, NULL, tf_out, tf_deriv, NULL},
    [22] = {1, 15, 2, 0, NULL, pid_out, pid_deriv, NULL},
    [23] = {1, 2, 0, 0, delay_init, delay_out, NULL, delay_update},
    [24] = {1, 2, 0, 0, unit_init, unit_out, NULL, unit_update},
    [25] = {1, 1, 0, 0, NULL, zoh_out, NULL, NULL},
    [26] = {1, 3, 0, 0, dint_init, dint_out, NULL, dint_update},
    [27] = {0, 2, 0, 0, hardware_init, digital_out, NULL, NULL},
    [28] = {0, 3, 0, 0, hardware_init, analog_out, NULL, NULL},
    [29] = {1, 4, 0, 0, adc_init, adc_out, NULL, NULL},
    [30] = {1, 2, 0, 3, NULL, curve_out, NULL, NULL},
    [31] = {1, 4, DYNAMIC, 0, ptn_init, ptn_out, ptn_deriv, ptn_update},
    [32] = {1, 3, 1, 0, limint_init, limint_out, limint_deriv, NULL},
    [33] = {1, 3, 2, 0, NULL, state1_out, pt1t2_deriv, NULL},
    [34] = {1, 3, 2, 0, NULL, state_out, pt2_deriv, NULL},
    [35] = {1, 3, 0, 0, NULL, threepoint_out, NULL, NULL},
    [36] = {1, 1, 0, 0, NULL, preload_out, NULL, NULL},
    [37] = {1, 4, 0, 0, stell1_init, stell1_out, NULL, stell1_update},
    [38] = {1, 4, 1, 0, stell2_init, stell2_out, stell2_deriv, NULL},
    [39] = {3, DYNAMIC, 0, 4, cs_init, cs_out, cs_deriv, NULL},
    [40] = {1, 4, 0, 0, NULL, trigger_start_out, NULL, NULL},
    [41] = {1, 4, 0, 0, NULL, trigger_stop_out, NULL, NULL},
    [42] = {1, 1, 0, 0, NULL, mathfcn_out, NULL, NULL},
    [43] = {2, 14, 0, 0, dpid_init, dpid_out, NULL, dpid_update},
    [44] = {2, 18, 2, 0, NULL, pid_out, pid_deriv, NULL},
    [45] = {8, 2, 0, 0, NULL, minmax_out, NULL, NULL},
    [46] = {2, 0, 0, 0, NULL, divide_out, NULL, NULL},
    [47] = {2, 2, 0, 0, NULL, relop_out, NULL, NULL},
    [48] = {8, 2, 0, 0, NULL, logic_out, NULL, NULL},
    [49] = {1, 1, 0, 0, NULL, quantizer_out, NULL, NULL},
    [50] = {1, 2, 0, 0, backlash_init, backlash_out, NULL, NULL},
    [51] = {2, 1, 0, 0, NULL, manual_out, NULL, NULL},
    [52] = {8, 2, 0, 0, NULL, multiport_out, NULL, NULL},
    [53] = {1, 0, 0, 0, NULL, derivative_out, NULL, derivative_update},
    [54] = {1, 3, 0, 0, NULL, pwmgen_out, NULL, NULL},
    [55] = {0, 0, 0, 2, repseq_init, repseq_out, NULL, NULL},
    [56] = {1, 0, 0, 5, ss_init, ss_out, ss_deriv, NULL},
    [57] = {2, 2, 1, 0, intreset_init, intreset_out, intreset_deriv, NULL},
    [58] = {1, 1, 0, 6, dtf_init, dtf_out, NULL, dvec_update},
    [59] = {1, 1, 0, 7, dss_init, dss_out, NULL, dvec_update},
    [60] = {0, 2, 0, 0, encoder_init, encoder_out, NULL, NULL},
    [61] = {0, 2, 0, 0, NULL, sensor_out, NULL, NULL},
};

// ---- Rechnen ---------------------------------------------------------------------------
static void outputs(double t, const float *s, bool major) {
    now = t;
    for (block_t *b = blocks; b < blocks + n_blocks; b++) {
        for (uint8_t i = 0; i < b->nl; i++) b->p[b->lk[i]] = *b->lsrc[i];
        b->type->out(b, s + b->first, t, major);
    }
}
static void derivatives(const float *s, float *dx) {
    for (const block_t *b = blocks; b < blocks + n_blocks; b++) if (b->type->deriv) b->type->deriv(b, s + b->first, dx + b->first);
}
static void stage(double t, float f, const float *k, float *dx) {
    for (uint16_t i = 0; i < nx; i++) xs[i] = x[i] + f * k[i];
    outputs(t, xs, false);
    derivatives(xs, dx);
}

bool mp_step(const uint16_t *in, uint16_t *out) {
    double t = tick++ * h;
    float s = (float)h;
    for (uint8_t i = 0; i < mp_model.n_io; i++) hw_in[i] = in[i];
    outputs(t, x, true);
    for (uint8_t i = 0; i < mp_model.n_io; i++) {
        float v = *out_src[i];
        uint16_t max = mt_io_max(mp_model.io[i].mode);
        out[i] = max == 1 ? v >= 0.5f : v > 0 ? (v < max ? (uint16_t)(v + 0.5f) : max) : 0;
    }
    if (nx) {
        memcpy(held, y, n_blocks * sizeof *y);   // update() rechnet mit den Werten des Hauptschritts
        derivatives(x, k1);
        if (solver == 2) for (uint16_t i = 0; i < nx; i++) x[i] += s * k1[i];
        else if (solver == 1) {
            stage(t + h, s, k1, k2);
            for (uint16_t i = 0; i < nx; i++) x[i] += s / 2 * (k1[i] + k2[i]);
        } else {
            stage(t + h / 2, s / 2, k1, k2);
            stage(t + h / 2, s / 2, k2, k3);
            stage(t + h, s, k3, k4);
            for (uint16_t i = 0; i < nx; i++) x[i] += s / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
        }
        memcpy(y, held, n_blocks * sizeof *y);
        for (uint16_t i = 0; i < nx; i++) if (!isfinite(x[i])) return false;
    }
    for (block_t *b = blocks; b < blocks + n_blocks; b++) if (b->type->update) b->type->update(b, t);
    return !mp_model.error;
}

// ---- Laden -----------------------------------------------------------------------------
static const uint8_t *in, *end;
static bool bad;   // Bild zu kurz oder ungültig

static void get(void *to, size_t n) {   // Little Endian, wie der Prozessor
    if ((size_t)(end - in) < n) { bad = true; memset(to, 0, n); return; }
    memcpy(to, in, n); in += n;
}
static uint8_t u8(void) { uint8_t v; get(&v, 1); return v; }
static uint16_t u16(void) { uint16_t v; get(&v, 2); return v; }
static uint32_t u32(void) { uint32_t v; get(&v, 4); return v; }
static float f32(void) { float v; get(&v, 4); if (!isfinite(v)) { bad = true; v = 0; } return v; }
static const char *text(void) {
    uint8_t n = u8();
    char *s = take(n + 1u, 1);
    if (s) get(s, n); else bad = true;
    return s;
}
/** Ausgang eines Blocks, 0xFFFF: nicht verbunden */
static float *source(void) {
    uint16_t i = u16();
    if (i == 0xFFFF) return (float *)&zero;
    if (i >= n_blocks) { bad = true; i = 0; }
    return &y[i];
}

static const char *const INVALID = "Modell ist beschädigt oder passt nicht zur Firmware";
static const char *const MEMORY = "Zu wenig Speicher auf dem Gerät";

static const char *load_block(block_t *b, uint32_t *states) {
    uint8_t type = u8();
    if (type >= sizeof types / sizeof *types) return "Die Firmware kennt einen Block noch nicht. Bitte neu flashen";
    const type_t *q = b->type = &types[type];
    b->y = &y[b - blocks];
    for (uint8_t i = 0; i < MAX_IN; i++) b->u[i] = i < q->inputs ? source() : &zero;
    b->np = q->params == DYNAMIC ? u8() : q->params;
    double *d = take(b->np, sizeof *d);
    float *p = take(b->np, sizeof *p);
    if (!d || !p) return MEMORY;
    for (uint8_t i = 0; i < b->np; i++) {
        get(&d[i], 8);
        p[i] = (float)d[i];
        if (!isfinite(p[i])) return INVALID;
    }
    b->d = d; b->p = p;
    b->states = q->states;
    if (q->states == DYNAMIC) {   // Zahl der Zustände steht im Parameter 1
        if (!(d[1] >= 1 && d[1] <= 20 && d[1] == floor(d[1]) && p[2] > 0)) return INVALID;
        b->states = (uint16_t)d[1];
    }
    if (q->vector == 4) {   // Bytecode
        uint16_t n = u16();
        uint8_t *code = take(n, 1);
        if (!code || !(b->vm = take(1, sizeof *b->vm))) return MEMORY;
        get(code, n);
        if (bad) return INVALID;
        const char *e = mp_vm_check(b->vm, code, n);
        if (e) return e;
        if (b->vm->np != b->np) return INVALID;
        if (!(b->vm->slot = take(b->vm->n, sizeof(float)))) return MEMORY;
        b->states = b->vm->ns;
    } else if (q->vector) {
        b->nv = u16();
        bool odd = q->vector == 1 || q->vector == 6, ss = q->vector == 5 || q->vector == 7;
        if (b->nv * 4u > (size_t)(end - in) || (odd ? b->nv % 2 != 1 : ss ? ss_n(b->nv) < 0 : q->vector == 3 ? b->nv < 3 || b->nv % 3 : b->nv < 2 || b->nv % 2)) return INVALID;
        float *v = take(b->nv, sizeof *v);
        if (!v) return MEMORY;
        for (uint16_t i = 0; i < b->nv; i++) v[i] = f32();
        b->v = v;
        if (q->vector == 1) b->states = b->nv / 2;
        if (q->vector == 5) b->states = (uint16_t)ss_n(b->nv);
    }
    b->first = (uint16_t)*states;
    *states += b->states;
    return bad || *states > 2000 ? INVALID : NULL;
}

static const char *load(void) {
    if (u8() != 1) return "Das Modell hat ein anderes Format. Bitte die Firmware neu flashen";
    solver = u8();
    mp_model.step_ms = u16();
    n_blocks = u16();
    mp_model.n_io = u8();
    if (bad || solver > 2 || !mp_model.step_ms || mp_model.n_io > MT_MAX_IO || n_blocks > (size_t)(end - in)) return INVALID;
    h = mp_model.step_ms / 1000.0;
    tick = 0;
    y = take(n_blocks, sizeof *y); held = take(n_blocks, sizeof *held);
    blocks = take(n_blocks, sizeof *blocks);
    mt_io_t *io = take(mp_model.n_io, sizeof *io);
    out_src = take(mp_model.n_io, sizeof *out_src);
    if (!y || !held || !blocks || !io || !out_src) return MEMORY;
    for (uint8_t i = 0; i < mp_model.n_io; i++) { io[i].pin = u8(); io[i].mode = u8(); io[i].freq_hz = u32(); out_src[i] = source(); }
    mp_model.io = io;

    uint32_t states = 0;
    for (uint16_t i = 0; i < n_blocks; i++) { const char *e = load_block(&blocks[i], &states); if (e) return e; }
    nx = (uint16_t)states;
    float **all[] = {&x, &xs, &k1, &k2, &k3, &k4};
    for (uint8_t i = 0; i < 6; i++) if (!(*all[i] = take(nx, sizeof(float)))) return MEMORY;
    for (uint16_t i = 0; i < n_blocks; i++) if (blocks[i].type->init) { const char *e = blocks[i].type->init(&blocks[i]); if (e) return e; }

    mp_model.n_signals = u8();
    if (mp_model.n_signals > MT_MAX_SIGNALS) return INVALID;
    mt_signal_t *s = take(mp_model.n_signals, sizeof *s);
    if (!s) return MEMORY;
    for (uint8_t i = 0; i < mp_model.n_signals; i++) { s[i].value = source(); s[i].name = text(); }
    mp_model.signals = s;

    mp_model.n_params = u8();
    mt_param_t *p = take(mp_model.n_params, sizeof *p);
    if (!p) return MEMORY;
    for (uint8_t i = 0; i < mp_model.n_params; i++) {
        uint16_t block = u16();
        uint8_t k = u8();
        if (block >= n_blocks || k >= blocks[block].np) return INVALID;
        p[i].value = &blocks[block].p[k];
        p[i].min = f32(); p[i].max = f32(); p[i].name = text();
    }
    mp_model.params = p;
    if (bad) return INVALID;
    // Optional: Parameter als Eingang, nach Blöcken geordnet (Block u16, Parameter u8, Quelle u16)
    if (in < end) {
        uint8_t n = u8();
        const float **src = take(n, sizeof *src);
        uint8_t *k = take(n, 1);
        if (!src || !k) return MEMORY;
        int last = -1;
        for (uint8_t i = 0; i < n; i++) {
            uint16_t block = u16();
            k[i] = u8();
            src[i] = source();
            if (bad || block >= n_blocks || block < last || k[i] >= blocks[block].np) return INVALID;
            block_t *b = &blocks[block];
            if (!b->nl) { b->lsrc = &src[i]; b->lk = &k[i]; }
            b->nl++;
            last = block;
        }
    }
    // Optional, nur nach den Verknüpfungen: Sensoren (chip, bus, addr, index je ein Byte)
    mp_model.n_sensors = 0;
    if (in < end) {
        uint8_t n = u8();
        mt_sensor_cfg_t *c = take(n, sizeof *c);
        if (!c || n > MT_MAX_SENSORS) return n > MT_MAX_SENSORS ? "Zu viele Sensoren" : MEMORY;
        for (uint8_t i = 0; i < n; i++) { c[i].chip = u8(); c[i].bus = u8(); c[i].addr = u8(); c[i].index = u8(); }
        mp_model.sensors = c; mp_model.n_sensors = n;
    }
    for (const block_t *b = blocks; b < blocks + n_blocks; b++)
        if (b->type == &types[61] && !(P(0) >= 0 && P(0) < mp_model.n_sensors && P(1) >= 0 && P(1) < MT_SENSOR_MAX_VALUES)) return INVALID;
    return bad || in != end ? INVALID : NULL;
}

const char *mp_load(const uint8_t *image, size_t len) {
    mp_free();
    in = image; end = image + len; bad = false;
    const char *error = load();
    if (error) mp_free();
    return error;
}
