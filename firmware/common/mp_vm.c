// Interpreter für eigene C#-Blöcke, siehe mp_vm.h. Befehle und Funktionen wie dotnet/MatPerfekt.Compiler/DeviceCode.cs.
// Alle Werte sind float, ganze Zahlen und Wahrheitswerte auch (0 und 1).
#include "mp_vm.h"
#include <math.h>
#include <string.h>

enum {
    END, PUSH, LD, ST, T, ADD, SUB, MUL, DIV, REM, NEG, IDIV, CEQ, CGT, CGTUN, CLT, CLTUN,
    JMP, JZ, JNZ, DUP, POP, TRUNC, AND, OR, XOR, NOT, SWITCH, CALL, OPS
};
enum {
    SIN, COS, TAN, ASIN, ACOS, ATAN, ATAN2, SINH, COSH, TANH, EXP, LOG, LOG10, LOG2, SQRT, CBRT, POW, ABS, SIGN,
    MIN, MAX, FLOOR, CEIL, ROUND, TRUNCATE, CLAMP, ISNAN, ISINF, ISFINITE, LOGB, COPYSIGN, FMA, FUNCTIONS
};
static const uint8_t arity[FUNCTIONS] = {
    [ATAN2] = 2, [POW] = 2, [MIN] = 2, [MAX] = 2, [LOGB] = 2, [COPYSIGN] = 2, [CLAMP] = 3, [FMA] = 3,
};
static uint8_t args(uint8_t f) { return arity[f] ? arity[f] : 1; }

static uint16_t rd16(const uint8_t *p) { return (uint16_t)(p[0] | p[1] << 8); }
static float rdf(const uint8_t *p) { float v; memcpy(&v, p, 4); return v; }

/** Länge eines Befehls an c[i], 0: ungültig */
static uint16_t size(const uint8_t *c, uint16_t i, uint16_t len) {
    uint8_t op = c[i];
    uint32_t n = op == PUSH ? 5 : op == LD || op == ST || op == CALL ? 2 : op == JMP || op == JZ || op == JNZ ? 3
               : op == SWITCH ? (i + 1u < len ? 2u + 2u * c[i + 1] : 0) : op < OPS ? 1 : 0;
    return n && i + n <= len ? (uint16_t)n : 0;
}

const char *mp_vm_check(mp_vm_t *vm, const uint8_t *prog, uint16_t len) {
    static const char *const BAD = "C#-Block: Gerätecode ist beschädigt";
    if (len < 12 || prog[0] != 1) return "C#-Block: Gerätecode passt nicht zur Firmware. Bitte neu flashen";
    vm->ni = prog[1]; vm->np = prog[2]; vm->ns = prog[3]; vm->n = prog[4]; vm->out = prog[5];
    for (int k = 0; k < 3; k++) vm->entry[k] = rd16(prog + 6 + 2 * k);
    uint32_t head = 12u + 4u * vm->n;
    if (vm->ni > 3 || (uint32_t)vm->ni + vm->np + 2u * vm->ns > vm->n || (vm->out != 255 && vm->out >= vm->n) || head > len) return BAD;
    if (len - head > MP_VM_MAX_CODE) return "C#-Block: zu viel Code für das Gerät";
    vm->initial = prog + 12;
    vm->code = prog + head; vm->len = (uint16_t)(len - head);
    // Befehlsanfänge markieren, dann Sprungziele, Plätze und Funktionen prüfen
    static uint8_t start[MP_VM_MAX_CODE / 8];
    memset(start, 0, sizeof start);
    uint8_t last = END;
    for (uint16_t i = 0, s; i < vm->len; i += s) {
        if (!(s = size(vm->code, i, vm->len))) return BAD;
        start[i / 8] |= (uint8_t)(1 << i % 8);
        last = vm->code[i];
    }
#define AT(a) ((a) < vm->len && start[(a) / 8] >> (a) % 8 & 1)
    for (int k = 0; k < 3; k++) if (vm->entry[k] != 0xFFFF && !AT(vm->entry[k])) return BAD;
    for (uint16_t i = 0; i < vm->len; i += size(vm->code, i, vm->len)) {
        const uint8_t *c = vm->code + i;
        if ((c[0] == LD || c[0] == ST) && c[1] >= vm->n) return BAD;
        if (c[0] == CALL && c[1] >= FUNCTIONS) return BAD;
        if ((c[0] == JMP || c[0] == JZ || c[0] == JNZ) && !AT(rd16(c + 1))) return BAD;
        if (c[0] == SWITCH) for (uint8_t j = 0; j < c[1]; j++) if (!AT(rd16(c + 2 + 2 * j))) return BAD;
    }
#undef AT
    // Der letzte Befehl darf nicht ins Leere laufen
    return last != END && last != JMP ? BAD : NULL;
}

void mp_vm_reset(mp_vm_t *vm) { for (uint8_t i = 0; i < vm->n; i++) vm->slot[i] = rdf(vm->initial + 4 * i); }

static float call(uint8_t f, const float *a) {
    switch (f) {
    case SIN: return sinf(a[0]);
    case COS: return cosf(a[0]);
    case TAN: return tanf(a[0]);
    case ASIN: return asinf(a[0]);
    case ACOS: return acosf(a[0]);
    case ATAN: return atanf(a[0]);
    case ATAN2: return atan2f(a[0], a[1]);
    case SINH: return sinhf(a[0]);
    case COSH: return coshf(a[0]);
    case TANH: return tanhf(a[0]);
    case EXP: return expf(a[0]);
    case LOG: return logf(a[0]);
    case LOG10: return log10f(a[0]);
    case LOG2: return log2f(a[0]);
    case SQRT: return sqrtf(a[0]);
    case CBRT: return cbrtf(a[0]);
    case POW: return powf(a[0], a[1]);
    case ABS: return fabsf(a[0]);
    case SIGN: return (float)((a[0] > 0) - (a[0] < 0));
    case MIN: return isnan(a[0]) || isnan(a[1]) ? NAN : fminf(a[0], a[1]);
    case MAX: return isnan(a[0]) || isnan(a[1]) ? NAN : fmaxf(a[0], a[1]);
    case FLOOR: return floorf(a[0]);
    case CEIL: return ceilf(a[0]);
    case ROUND: return rintf(a[0]);   // wie Math.Round: zur geraden Zahl
    case TRUNCATE: return truncf(a[0]);
    case CLAMP: return a[0] < a[1] ? a[1] : a[0] > a[2] ? a[2] : a[0];
    case ISNAN: return isnan(a[0]);
    case ISINF: return isinf(a[0]);
    case ISFINITE: return isfinite(a[0]);
    case LOGB: return logf(a[0]) / logf(a[1]);
    case COPYSIGN: return copysignf(a[0], a[1]);
    case FMA: return fmaf(a[0], a[1], a[2]);
    default: return NAN;
    }
}

static bool run(mp_vm_t *vm, uint16_t pc, float t) {
    float s[MP_VM_STACK], *slot = vm->slot;
    int sp = 0;   // nächster freier Platz
    const uint8_t *c = vm->code;
#define NEED(k) if (sp < (k)) return false
#define PUT(v) do { if (sp >= MP_VM_STACK) return false; s[sp++] = (v); } while (0)
#define BIN(expr) do { NEED(2); float a = s[sp - 2], b = s[sp - 1]; sp--; s[sp - 1] = (expr); (void)a; (void)b; } while (0)
    for (uint32_t budget = MP_VM_BUDGET; budget--;) {
        uint8_t op = c[pc];
        uint16_t next = (uint16_t)(pc + size(c, pc, vm->len));
        switch (op) {
        case END: return sp == 0;
        case PUSH: PUT(rdf(c + pc + 1)); break;
        case LD: PUT(slot[c[pc + 1]]); break;
        case ST: NEED(1); slot[c[pc + 1]] = s[--sp]; break;
        case T: PUT(t); break;
        case ADD: BIN(a + b); break;
        case SUB: BIN(a - b); break;
        case MUL: BIN(a * b); break;
        case DIV: BIN(a / b); break;
        case REM: BIN(fmodf(a, b)); break;
        case IDIV: BIN(truncf(a / b)); break;
        case NEG: NEED(1); s[sp - 1] = -s[sp - 1]; break;
        case CEQ: BIN(a == b); break;
        case CGT: BIN(a > b); break;
        case CGTUN: BIN(!(a <= b)); break;
        case CLT: BIN(a < b); break;
        case CLTUN: BIN(!(a >= b)); break;
        case AND: BIN((float)((int32_t)a & (int32_t)b)); break;
        case OR: BIN((float)((int32_t)a | (int32_t)b)); break;
        case XOR: BIN((float)((int32_t)a ^ (int32_t)b)); break;
        case NOT: NEED(1); s[sp - 1] = (float)~(int32_t)s[sp - 1]; break;
        case TRUNC: NEED(1); s[sp - 1] = truncf(s[sp - 1]); break;
        case DUP: { NEED(1); float v = s[sp - 1]; PUT(v); break; }
        case POP: NEED(1); sp--; break;
        case JMP: next = rd16(c + pc + 1); break;
        case JZ: NEED(1); if (s[--sp] == 0) next = rd16(c + pc + 1); break;
        case JNZ: NEED(1); if (s[--sp] != 0) next = rd16(c + pc + 1); break;
        case SWITCH: {
            NEED(1);
            float i = s[--sp];
            if (i >= 0 && i < c[pc + 1]) next = rd16(c + pc + 2 + 2 * (int)i);
            break;
        }
        case CALL: {
            uint8_t f = c[pc + 1], k = args(f);
            NEED(k);
            sp -= k;
            s[sp] = call(f, s + sp);
            sp++;
            break;
        }
        default: return false;
        }
        pc = next;
    }
    return false;
#undef NEED
#undef PUT
#undef BIN
}

bool mp_vm_call(mp_vm_t *vm, uint8_t entry, float t, const float *const *u, const volatile float *p, const float *x) {
    float *slot = vm->slot;
    if (u) for (uint8_t i = 0; i < vm->ni; i++) slot[i] = *u[i];
    for (uint8_t i = 0; i < vm->np; i++) slot[vm->ni + i] = p[i];
    if (x) memcpy(mp_vm_states(vm), x, vm->ns * sizeof *x);
    return vm->entry[entry] == 0xFFFF || run(vm, vm->entry[entry], t);
}
