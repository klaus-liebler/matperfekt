// Workspace → Paper (Konzept §10.2, Punkt 1): Rechtsklick auf eine Variable ▸ „Ins Paper…“. Der Dialog fragt Makroname,
// Format und Einheit (Zahl), Formel (Tf, Ss, Matrix als Formel) oder Label und Unterschrift (Tabelle); daraus wird ein
// gewöhnlicher Befehl (Paper.Value/Paper.Table), der im Command Window läuft – sichtbar und zum Nachmachen im Skript.
// Danach (wenn der Befehl durchging) setzt der LaTeX-Editor \Name{} bzw. \input{tabellen/label} an der Schreibmarke ein (paperBridge).
import type { Variable } from '../script/host';

export type InsKind = 'number' | 'formula' | 'table';

export interface InsChoice { kind: InsKind; name: string; format?: string; unit?: string; caption?: string }

/** Vom LaTeX-Editor gesetzt: ob ein Paper offen ist, Werte darin, Einfügen an der Schreibmarke */
export const paperBridge: {
  available?: () => boolean;
  /** Wert in werte.tex bzw. Tabelle tabellen/<label>.tex vorhanden (Befehl ging durch) */
  has?: (kind: InsKind, name: string) => boolean;
  insert?: (tex: string) => void;
} = {};

const NUMERIC = new Set(['double', 'int', 'float', 'long', 'single']);
const FORMULA = new Set(['Tf', 'Ss', 'Zpk', 'Matrix', 'double[]', 'int[]']);
const TABLE = new Set(['Matrix', 'DataTable', 'double[]']);

/** Was sich aus dieser Variablen machen lässt, das Naheliegende zuerst */
export function insKinds(v: Pick<Variable, 'type'>): InsKind[] {
  const t = v.type.replace(/^System\./, '');
  const out: InsKind[] = [];
  if (NUMERIC.has(t)) out.push('number');
  if (TABLE.has(t) && t !== 'double[]') out.push('table');
  if (FORMULA.has(t)) out.push('formula');
  if (t === 'double[]') out.push('table');
  return out;
}

export const KIND_LABEL: Record<InsKind, string> = { number: 'Zahl (\\Name{} im Text)', formula: 'Formel (\\Name in $…$)', table: 'Tabelle (tabellen/…tex)' };

/** Vorschlag für den Makronamen: nur Buchstaben (LaTeX), Ziffern ausgeschrieben, z. B. K_p2 → Kpzwei */
export function macroName(varName: string): string {
  const digits = ['null', 'eins', 'zwei', 'drei', 'vier', 'fuenf', 'sechs', 'sieben', 'acht', 'neun'];
  const s = varName.replace(/\d/g, d => digits[+d]).replace(/[^A-Za-z]/g, '');
  return s || 'Wert';
}

/** Grund, warum die Wahl nicht geht, oder null */
export function insProblem(c: InsChoice): string | null {
  if (c.kind === 'table') return /^[A-Za-z0-9_:-]+$/.test(c.name) ? null : 'Label nur aus Buchstaben, Ziffern, _ : -';
  if (!/^[A-Za-z]+$/.test(c.name)) return 'Makroname nur aus Buchstaben a–z, A–Z (LaTeX)';
  return null;
}

const str = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** Befehl fürs Command Window und was danach ins Paper kommt */
export function insCommand(varName: string, c: InsChoice): { command: string; tex: string } {
  if (c.kind === 'table') {
    const args = [str(c.name), varName];
    if (c.caption) args.push(`caption: ${str(c.caption)}`);
    if (c.format) args.push(`format: ${str(c.format)}`);
    return { command: `Paper.Table(${args.join(', ')});`, tex: `\\input{tabellen/${c.name}}` };
  }
  if (c.kind === 'formula') return { command: `Paper.Value(${str(c.name)}, Latex(${varName}${c.format ? `, ${str(c.format)}` : ''}));`, tex: `$\\${c.name}$` };
  const args = [str(c.name), varName];
  if (c.format || c.unit) args.push(c.format ? str(c.format) : 'null');
  if (c.unit) args.push(str(c.unit));
  return { command: `Paper.Value(${args.join(', ')});`, tex: `\\${c.name}{}` };
}

/** Ablauf „Ins Paper…“: Dialog, Befehl im Command Window, danach an der Schreibmarke einsetzen */
export async function insertIntoPaper(v: Variable): Promise<void> {
  const { messageDialog } = await import('@klaus-liebler/ui-shell/shell/dialogs.ts');
  const kinds = insKinds(v);
  if (!kinds.length) { await messageDialog({ title: 'Ins Paper', message: `${v.name} (${v.type}) lässt sich nicht ins Paper übernehmen: geht für Zahlen, Matrizen, Tabellen, Tf und Ss.` }); return; }
  if (!paperBridge.available?.()) { await messageDialog({ title: 'Ins Paper', message: ['Kein Paper offen.', 'Erst ein LaTeX-Paper öffnen (Dateiliste oder Start ▸ Neu ▸ LaTeX-Paper), dann noch einmal.'] }); return; }
  const { fieldsDialog } = await import('./dialogs');
  const label = (k: InsKind) => k === 'table';
  const r = await fieldsDialog({
    title: `${v.name} ins Paper`, confirm: 'Einfügen', className: 'ins-paper-dialog',
    message: [`${v.type}, ${v.size}: ${v.value}`, 'Läuft als Befehl im Command Window (zum Übernehmen ins Skript) und landet an der Schreibmarke im Paper.'],
    fields: [
      ...(kinds.length > 1 ? [{ id: 'kind', label: 'Als', value: kinds[0], options: kinds.map(k => ({ value: k, label: KIND_LABEL[k] })) }] : []),
      { id: 'name', label: 'Makroname', value: macroName(v.name), visible: x => !label((x.kind ?? kinds[0]) as InsKind), hint: 'nur Buchstaben; im Text \\Name{}' },
      { id: 'label', label: 'Label', value: v.name.replace(/[^A-Za-z0-9_:-]/g, ''), visible: x => label((x.kind ?? kinds[0]) as InsKind), hint: 'Datei tabellen/<Label>.tex, Verweis \\ref{tab:<Label>}' },
      { id: 'format', label: 'Format', placeholder: '%.2f (leer: 5 signifikante Stellen)' },
      { id: 'unit', label: 'Einheit', placeholder: 'z. B. s, V, cm', visible: x => (x.kind ?? kinds[0]) === 'number' },
      { id: 'caption', label: 'Unterschrift', visible: x => label((x.kind ?? kinds[0]) as InsKind) },
    ],
    validate: x => insProblem(choiceOf(x, kinds[0])),
  });
  if (!r) return;
  const c = choiceOf(r, kinds[0]), { command, tex } = insCommand(v.name, c);
  const { scripts } = await import('../script/engine');
  await scripts.command(command);
  // Nur einsetzen, wenn der Befehl durchging (Wert steht danach in werte.tex)
  if (paperBridge.has?.(c.kind, c.name)) paperBridge.insert?.(tex);
}

function choiceOf(x: Record<string, string>, first: InsKind): InsChoice {
  const kind = (x.kind || first) as InsKind;
  return { kind, name: kind === 'table' ? x.label ?? '' : x.name ?? '', format: x.format || undefined, unit: x.unit || undefined, caption: x.caption || undefined };
}
