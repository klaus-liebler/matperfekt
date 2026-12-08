// Teilen per Link ohne Server: Skript oder Modell komprimiert (deflate-raw, base64url) im URL-Fragment.
// Das Fragment (#…) schickt der Browser nie an den Server; die App liest es beim Öffnen und zeigt die Datei als ungespeicherte Kopie.
import type { FileKind } from './files';

export interface Shared { kind: FileKind; name: string; text: string }

/** Längere Links kürzen manche Programme (Mail, Messenger) oder lehnen sie ab */
export const MAX_LINK = 32_000;
const PREFIX = '#/teilen?d=';

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([data as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

const toB64url = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

/** Link auf diese App mit der Datei im Fragment. Wirft, wenn er zu lang wird. */
export async function shareLink(f: Shared, href = location.href): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify({ k: f.kind, n: f.name, t: f.text }));
  const base = href.replace(/#.*$/, '');
  const link = base + PREFIX + toB64url(await pipe(json, new CompressionStream('deflate-raw')));
  if (link.length > MAX_LINK)
    throw new Error(`Der Link wäre ${Math.round(link.length / 1000)} KB lang (höchstens ${MAX_LINK / 1000} KB). Bitte die Datei selbst weitergeben (Exportieren).`);
  return link;
}

/** Datei aus dem Fragment; undefined, wenn keins da ist. Wirft bei kaputten Links. */
export async function sharedFrom(hash: string): Promise<Shared | undefined> {
  if (!hash.startsWith(PREFIX)) return undefined;
  try {
    const json = new TextDecoder().decode(await pipe(fromB64url(hash.slice(PREFIX.length)), new DecompressionStream('deflate-raw')));
    const o = JSON.parse(json) as { k: FileKind; n: string; t: string };
    if (!['model', 'script', 'blocks'].includes(o.k) || typeof o.n !== 'string' || typeof o.t !== 'string') throw new Error();
    return { kind: o.k, name: o.n, text: o.t };
  } catch {
    throw new Error('Der Link ist unvollständig oder beschädigt. Vielleicht wurde er beim Kopieren abgeschnitten.');
  }
}
