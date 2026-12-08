// Workspace übergeben: Knopf „Workspace konservieren und zurück zu MatPerfekt“ im Tutorial. Der Versuch hält an, seine
// übertragbaren Variablen (Api/WorkspaceTransfer.cs) gehen über sessionStorage im selben Tab an die App (index.html);
// die legt sie in ihren Workspace und öffnet das Skript des Versuchs als neue Datei (app.ts, adoptHandover).
// Ohne schwere Importe: app.ts lädt diese Datei beim Start.

const KEY = 'matperfekt.uebergabe';

/** Eine Variable der Übergabe; die übrigen Felder sind der Wert (Api/WorkspaceTransfer.cs) */
export interface ConservedVar { name: string; type: string; [value: string]: unknown }
export interface Conserved { vars: ConservedVar[]; skipped: { name: string; type: string }[] }

export interface Handover {
  /** Kennung des Versuchs: das Skript heißt in MatPerfekt <id>.cs */
  id: string;
  title: string;
  script: string;
  workspace: Conserved;
}

/** Größter Wert in sessionStorage, mit Abstand zur üblichen Grenze von 5 MB (UTF-16) */
const LIMIT = 2_000_000;

/** Speichert die Übergabe; zu große Variablen (lange Simulationsergebnisse) wandern dabei zu skipped. */
export function storeHandover(h: Handover): void {
  const vars = [...h.workspace.vars], skipped = [...h.workspace.skipped];
  const sized = () => JSON.stringify({ ...h, workspace: { vars, skipped } });
  let text = sized();
  while (text.length > LIMIT && vars.length) {
    const sizes = vars.map(v => JSON.stringify(v).length), i = sizes.indexOf(Math.max(...sizes));
    const [big] = vars.splice(i, 1);
    skipped.push({ name: big.name, type: `${big.type}, zu groß` });
    text = sized();
  }
  try { sessionStorage.setItem(KEY, text); }
  catch {
    // Speicher voll oder gesperrt: wenigstens das Skript
    sessionStorage.setItem(KEY, JSON.stringify({ ...h, workspace: { vars: [], skipped: [...skipped, ...vars.map(v => ({ name: v.name, type: `${v.type}, zu groß` }))] } }));
  }
}

/** Holt die Übergabe einmal ab (danach ist sie weg: ein Neuladen übernimmt nichts doppelt). */
export function takeHandover(): Handover | undefined {
  let text: string | null = null;
  try { text = sessionStorage.getItem(KEY); sessionStorage.removeItem(KEY); } catch { return undefined; }
  if (!text) return undefined;
  try {
    const h = JSON.parse(text) as Handover;
    return typeof h.id === 'string' && typeof h.script === 'string' && h.workspace ? h : undefined;
  } catch { return undefined; }
}

/** Adresse der MatPerfekt-App: dieselbe Seite ohne ?openAndShow und ohne #Versuch */
export function appUrl(href = location.href): string {
  const u = new URL(href);
  u.search = '';
  u.hash = '';
  return u.href;
}

/** Hinweistext zu nicht übertragbaren Variablen, z. B. „m (Model), f (Func<double, double>)“ */
export const skippedText = (w: Conserved) => w.skipped.map(s => `${s.name} (${s.type})`).join(', ');
