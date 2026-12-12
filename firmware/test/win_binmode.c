// Nur Windows (web/test/host-cc.ts): stdin/stdout binär, sonst macht die Laufzeit aus dem Byte 0A die Folge 0D 0A
#include <fcntl.h>
#include <io.h>

static void __attribute__((constructor)) binmode(void) {
    _setmode(0, _O_BINARY);
    _setmode(1, _O_BINARY);
}
