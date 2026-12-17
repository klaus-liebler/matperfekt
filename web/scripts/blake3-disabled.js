// Siglum: die optionale BLAKE3-Beschleunigung hat keinen brauchbaren Browser-Einstieg; Siglum nimmt dann seinen eingebauten Hash
// (nur zur Änderungserkennung, docs/usage.md von Siglum).
throw new Error('BLAKE3 acceleration disabled in this build');
export function hash() {}
