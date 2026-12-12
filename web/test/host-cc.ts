// C-Compiler für die Firmware-Tests (protocol, device-model, vm): übersetzt die Harnesse aus firmware/test für den Rechner.
// Reihenfolge: MT_CC (Befehl, z. B. ein emcc-Wrapper), cc/gcc/clang im Pfad, sonst emcc aus dem Emscripten-Paket von .NET
// (kommt mit dem wasm-tools-Workload, liegt unter dotnet/packs). Mit emcc entsteht ein Node-Programm (.cjs), das Node startet.
import { execFileSync, execSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export interface HostCc {
  /** Wie der Compiler heißt (für Meldungen) */
  name: string;
  /** Übersetzt; out ohne Endung, liefert die Datei, die run startet */
  build(out: string, args: string[]): string;
  /** Startet das übersetzte Programm mit Argumenten und Eingabe, liefert die Ausgabe */
  run(exe: string, args: string[], input: string | Buffer): Buffer;
}

const onPath = (cmd: string) => {
  try { execSync(process.platform === 'win32' ? `where ${cmd}` : `command -v ${cmd}`, { stdio: 'pipe' }); return true; } catch { return false; }
};
const q = (s: string) => (/[\s"&()]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s);
const big = { maxBuffer: 1e9 };

/** emcc aus dem neuesten Emscripten-Paket von .NET, mit der Umgebung, die das Paket braucht */
function dotnetEmcc(): { cmd: string; env: NodeJS.ProcessEnv } | undefined {
  const roots = [process.env.DOTNET_ROOT, 'C:/Program Files/dotnet', '/usr/share/dotnet', '/usr/local/share/dotnet'].filter(Boolean) as string[];
  for (const root of roots) {
    const packs = join(root, 'packs');
    if (!existsSync(packs)) continue;
    const sdks = readdirSync(packs).filter(d => /^Microsoft\.NET\.Runtime\.Emscripten\.[\d.]+\.Sdk\./.test(d))
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
    for (const sdk of sdks) {
      const ver = readdirSync(join(packs, sdk)).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))[0];
      const tools = join(packs, sdk, ver, 'tools'), emcc = join(tools, 'emscripten', process.platform === 'win32' ? 'emcc.bat' : 'emcc');
      if (!existsSync(emcc)) continue;
      const sibling = (kind: string) => join(packs, sdk.replace('.Sdk.', `.${kind}.`), ver, 'tools');
      const python = findFile(sibling('Python'), process.platform === 'win32' ? 'python.exe' : 'python3');
      return {
        cmd: q(emcc),
        env: {
          ...process.env, DOTNET_EMSCRIPTEN_LLVM_ROOT: join(tools, 'bin'), DOTNET_EMSCRIPTEN_BINARYEN_ROOT: tools, DOTNET_EMSCRIPTEN_NODE_JS: process.execPath,
          EM_CACHE: join(sibling('Cache'), 'emscripten', 'cache'), EM_FROZEN_CACHE: '1', ...(python ? { EMSDK_PYTHON: python } : {}),
        },
      };
    }
  }
  return undefined;
}
function findFile(dir: string, name: string, depth = 3): string | undefined {
  if (!existsSync(dir)) return undefined;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isFile() && e.name === name) return p;
    if (e.isDirectory() && depth > 0) { const r = findFile(p, name, depth - 1); if (r) return r; }
  }
  return undefined;
}

/** Programme, die Node ausführt (emcc), bekommen Dateizugriff auf den Rechner und laufen bis zum Ende */
const NODE_FLAGS = ['-sNODERAWFS=1', '-sENVIRONMENT=node', '-sEXIT_RUNTIME=1', '-sALLOW_MEMORY_GROWTH=1'];
function nodeCc(name: string, cmd: string, env: NodeJS.ProcessEnv, extra: string[]): HostCc {
  return {
    name,
    build(out, args) {
      const exe = out + '.cjs';
      execSync([cmd, ...args, ...extra, '-o', exe].map(a => (a === cmd ? a : q(a))).join(' '), { env, stdio: 'pipe' });
      return exe;
    },
    run: (exe, args, input) => execFileSync(process.execPath, [exe, ...args], { input, ...big }),
  };
}

let found: HostCc | undefined;
/** Der erste brauchbare Compiler; ohne einen wirft es mit einem Hinweis, was fehlt */
export function hostCc(): HostCc {
  if (found) return found;
  const mt = process.env.MT_CC;
  if (mt) return (found = nodeCc(`MT_CC (${mt})`, mt, process.env, []));
  const native = ['cc', 'gcc', 'clang'].find(onPath);
  if (native) return (found = {
    name: native,
    build(out, args) {
      const exe = process.platform === 'win32' ? out + '.exe' : out;
      const binmode = process.platform === 'win32' ? [join(import.meta.dirname, '../../firmware/test/win_binmode.c')] : [];
      execFileSync(native, [...args, ...binmode, '-o', exe], { stdio: 'pipe' });
      return exe;
    },
    run: (exe, args, input) => execFileSync(exe, args, { input, ...big }),
  });
  const em = dotnetEmcc();
  if (em) return (found = nodeCc('emcc (.NET-Emscripten-Paket)', em.cmd, em.env, NODE_FLAGS));
  throw new Error('Kein C-Compiler für die Firmware-Tests: cc/gcc/clang in den Pfad, MT_CC setzen oder den .NET-Workload wasm-tools installieren');
}
