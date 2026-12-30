// Ribbon-Reiter „Apps“ wie in MATLAB: je App ein großes Symbol mit Beschriftung. Die Apps stehen als Liste
// {id, Titel, Symbol, start()}; eine neue App ist ein Eintrag mehr. Noch nicht vorhandene stehen deaktiviert da
// (Tooltip „folgt“), damit man sieht, was kommt.
// Die Symbole sind eigene SVGs: Das Ribbon von @klaus-liebler/ui-shell kennt nur seine festen Symbole, deshalb
// verdeckt eine Stilregel (appIconStyles) dessen Platzhalter je App über den Anfang des Tooltips.
import type { RibbonCommand, RibbonTab } from '@klaus-liebler/ui-shell/shell/ribbon.ts';
import { listDialog, messageDialog, type ListDialogItem } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import { DeviceDoc, documents } from '../project/documents';
import { model } from '../model-store';
import { scripts } from '../script/engine';
import { output } from './output-panel';
import { pickAndImportM } from '../project/m-import';
import { project } from '../project/project';
import type { DiagramEditor } from '../ui/diagram';
import { iconStyles, ribbonIconStyles } from './ribbon-icons';
import { latexApp } from '../paper/latex-start';
import { learnApp } from '../learn/learn-app';
import type { MonitorApp } from './monitor-app';

export interface MatApp {
  id: string;
  title: string;
  /** Gruppe im Reiter */
  group: string;
  /** Inhalt eines SVG mit viewBox 0 0 32 32 */
  icon: string;
  description: string;
  /** false: deaktiviert, Tooltip „folgt“ */
  available: boolean;
  /** Steht nicht im Reiter Apps, sondern unter Start ▸ Importieren bzw. Lernen ▸ Kurse (appCommand) */
  place?: 'start' | 'learn';
  start(): void | Promise<void>;
}

// Farben wie die Symbole von ui-shell (blau, orange, grün, grau)
const B = '#3b82f6', BD = '#1d4ed8', O = '#f59e0b', OD = '#b45309', G = '#22c55e', GD = '#15803d', S = '#94a3b8', SD = '#475569';
const axes = `<path d="M5 4v23h24" fill="none" stroke="${SD}" stroke-width="1.5"/>`;

/** Strecke für PID Tuner und SISO-Tool: Lti-Variable im Workspace oder Reglerblock im offenen Modell. Antwort: Argument als C#. */
async function pickPlant(app: string, blockTypes: string[]): Promise<string | null> {
  const items: ListDialogItem[] = output.vars.filter(v => v.type === 'Tf' || v.type === 'Ss')
    .map(v => ({ id: v.name, label: v.name, detail: `${v.type}: ${v.value}`, group: 'Strecke aus dem Workspace' }));
  // Blöcke nur, wenn ein Modell offen ist: CurrentModel() im Skript liest genau dieses
  if (documents.active('model'))
    items.push(...model.blocks.filter(b => blockTypes.includes(b.type))
      .map(b => ({ id: JSON.stringify(b.id), label: b.id, detail: `Block ${b.type}, Strecke per Linearize`, group: 'Regler im offenen Modell' })));
  if (!items.length) {
    await messageDialog({ title: app, message: [
      'Es gibt noch keine Strecke.',
      'Entweder eine Übertragungsfunktion oder ein Zustandsmodell im Workspace anlegen, z. B. im Command Window: G = Tf(new[] { 1.0 }, new[] { 2.0, 3, 1 })',
      `oder ein Modell mit einem Regler (${blockTypes.join(', ')}) öffnen.`] });
    return null;
  }
  return listDialog({ title: app, message: 'Für welche Strecke?', items, confirm: `${app} starten` });
}

/** Befehl im Command Window ausführen; die App erscheint im Versuchsbereich neben einem offenen Skript, sonst unter „Diagramme“. */
async function runApp(command: string) {
  const script = documents.active('script');
  if (script && documents.front?.kind !== 'script') documents.activate(script);
  await scripts.command(command, true);
}

/** Signal Editor: Block „Signalverlauf“ der angezeigten Ebene auswählen oder neu einfügen; sein Eigenschaftenfenster
 *  ist der Zeichenbereich (Klick setzt Punkte, Ziehen verschiebt, Doppelklick löscht). */
async function signalEditor() {
  const doc = documents.active('model');
  if (!doc) {
    await messageDialog({ title: 'Signal Editor', message: [
      'Es ist kein Modell offen.',
      'Ein Modell öffnen oder anlegen; der Signal Editor zeichnet den Verlauf eines Blocks „Signalverlauf“ darin.'] });
    return;
  }
  documents.activate(doc);
  const app = document.querySelector<HTMLElement & { editor?: DiagramEditor; updateComplete?: Promise<unknown> }>('model-app');
  await app?.updateComplete;
  const editor = app?.editor;
  if (!editor) return;
  const NEW = '\u0000neu';
  const existing = editor.model.blocks.filter(b => b.type === 'SignalEditor');
  let id: string | null = NEW;
  if (existing.length) {
    id = await listDialog({ title: 'Signal Editor', message: 'Welchen Signalverlauf bearbeiten?', confirm: 'Bearbeiten',
      items: [...existing.map(b => ({ id: b.id, label: b.id, detail: `${(b.params.Zeiten as number[] | undefined)?.length ?? 0} Punkte`, group: 'Im Modell' })),
        { id: NEW, label: 'Neuer Signalverlauf', detail: 'Block einfügen', group: 'Neu' }] });
    if (id === null) return;
  }
  if (id === NEW) editor.addBlockInView('SignalEditor');
  else editor.select({ kind: 'block', id });
}

/** Systemidentifikation: Messdaten wählen (IdData oder zwei TimeSeries als Ausgang und Eingang), dann SystemIdentification(...). */
async function identApp() {
  const items: ListDialogItem[] = output.vars.filter(v => v.type === 'IdData')
    .map(v => ({ id: `${v.name}, ${JSON.stringify(v.name)}`, label: v.name, detail: `IdData: ${v.value}`, group: 'Messdaten im Workspace' }));
  const series = output.vars.filter(v => v.type === 'TimeSeries');
  for (const y of series) for (const u of series)
    if (y !== u && items.length < 30) items.push({ id: `${y.name}, ${u.name}`, label: `y = ${y.name}, u = ${u.name}`, detail: 'zwei Signale, z. B. aus „To Workspace“', group: 'Signale (Ausgang, Eingang)' });
  if (!items.length) {
    await messageDialog({ title: 'Systemidentifikation', message: [
      'Es gibt noch keine Messdaten.',
      'Im Command Window anlegen, z. B. d = new IdData(y, u, 0.1), oder nach einem Lauf zwei Signale aus „To Workspace“ nutzen.'] });
    return;
  }
  const pick = await listDialog({ title: 'Systemidentifikation', message: 'Welche Messdaten?', items, confirm: 'Systemidentifikation starten' });
  if (pick) await runApp(`SystemIdentification(${pick});`);
}

/** MPC Designer: Strecke (Tf, Ss) aus dem Workspace wählen, dann MpcDesigner(...). */
async function mpcApp() {
  const items: ListDialogItem[] = output.vars.filter(v => v.type === 'Tf' || v.type === 'Ss')
    .map(v => ({ id: v.name, label: v.name, detail: `${v.type}: ${v.value}`, group: 'Strecke aus dem Workspace' }));
  if (!items.length) {
    await messageDialog({ title: 'MPC Designer', message: [
      'Es gibt noch keine Strecke.',
      'Eine Übertragungsfunktion oder ein Zustandsmodell (ein Ein-, ein Ausgang) im Workspace anlegen, z. B. im Command Window: G = Tf(new[] { 2.0 }, new[] { 1.0, 3, 2 })'] });
    return;
  }
  const plant = await listDialog({ title: 'MPC Designer', message: 'Für welche Strecke?', items, confirm: 'MPC Designer starten' });
  if (plant) await runApp(`MpcDesigner(${plant});`);
}

/** System-Analysator: ein System oder alle Systeme (Tf, Ss) aus dem Workspace, dann LinearSystemAnalyzer(...). */
async function analyzerApp() {
  const vars = output.vars.filter(v => v.type === 'Tf' || v.type === 'Ss');
  if (!vars.length) {
    await messageDialog({ title: 'System-Analysator', message: [
      'Es gibt noch kein System.',
      'Übertragungsfunktionen oder Zustandsmodelle im Workspace anlegen, z. B. im Command Window: G = Tf(new[] { 1.0 }, new[] { 1.0, 0.4, 1 })'] });
    return;
  }
  const items: ListDialogItem[] = vars.map(v => ({ id: v.name, label: v.name, detail: `${v.type}: ${v.value}`, group: 'Ein System' }));
  if (vars.length > 1) items.unshift({ id: vars.map(v => v.name).join(', '), label: `Alle (${vars.length})`, detail: vars.map(v => v.name).join(', '), group: 'Zum Vergleich' });
  const pick = await listDialog({ title: 'System-Analysator', message: 'Welche Systeme?', items, confirm: 'System-Analysator starten' });
  if (!pick) return;
  // Legenden und Schalter mit den Variablennamen (wie MATLAB), ein vorhandener Name bleibt
  const names = pick.split(', ');
  await runApp(`${names.map(n => `if (${n}.Name == "") ${n}.Name = "${n}"; `).join('')}LinearSystemAnalyzer(${pick});`);
}

/** Kennlinie erstellen: Block „Kennlinie messen“ der angezeigten Ebene öffnen; fehlt er, einfügen und erklären, wie er angeschlossen wird */
async function characteristicApp() {
  const doc = documents.active('model');
  if (!doc) {
    await messageDialog({ title: 'Kennlinie erstellen', message: [
      'Es ist kein Modell offen.',
      'Ein Modell öffnen oder anlegen. Dort den Block „Kennlinie messen“ (Bibliothek ▸ Hardware) zwischen Messglied (z. B. Analoger Eingang) und Stellglied (z. B. PWM-Ausgang) setzen.'] });
    return;
  }
  documents.activate(doc);
  const app = document.querySelector<HTMLElement & { editor?: DiagramEditor; updateComplete?: Promise<unknown>; openCharacteristic?(id: string): void }>('model-app');
  await app?.updateComplete;
  const editor = app?.editor;
  if (!editor || !app.openCharacteristic) return;
  const existing = editor.model.blocks.filter(b => b.type === 'CharacteristicSweep');
  let id: string | null = existing[0]?.id ?? null;
  if (existing.length > 1) id = await listDialog({ title: 'Kennlinie erstellen', message: 'Welcher Block „Kennlinie messen“?', confirm: 'Öffnen',
    items: existing.map(b => ({ id: b.id, label: b.id, detail: `u ${b.params.u_Start ?? 0} … ${b.params.u_Ende ?? 4095}`, group: 'Im Modell' })) });
  else if (!existing.length) {
    editor.addBlockInView('CharacteristicSweep');
    id = editor.model.blocks.at(-1)!.id;
    await messageDialog({ title: 'Kennlinie erstellen', message: [
      `Block „${id}“ eingefügt.`,
      'Eingang y an das Messglied (z. B. Analoger Eingang), Ausgang u an das Stellglied (z. B. PWM-Ausgang) anschließen, dann im Fenster Bereich, Schrittweite und T_Σ einstellen und Start drücken.'] });
  }
  if (id) app.openCharacteristic(id);
}


/** Öffnet ein mitgeliefertes Tutorial (public/tutorials/<name>.json) in einem neuen Tab */
function openTutorial(name: string): void {
  const url = new URL(location.href);
  url.search = `?openAndShow=tutorials/${name}.json`;
  url.hash = '';
  window.open(url.href, '_blank', 'noopener');
}

export const APPS: MatApp[] = [
  {
    id: 'pidtuner', title: 'PID Tuner', group: 'Regelungstechnik', available: true,
    description: 'PID-Regler für eine Strecke einstellen: Workspace-Variable (Tf, Ss) oder PID-Block im offenen Modell',
    icon: `${axes}<path d="M5 24C10 24 10 7 14 7s4 8 7 8 4-3 8-3" fill="none" stroke="${B}" stroke-width="2.5"/><path d="M5 12h24" stroke="${S}" stroke-dasharray="2 2"/><rect x="18" y="20" width="11" height="3" rx="1.5" fill="${S}"/><circle cx="22" cy="21.5" r="3" fill="${O}" stroke="${OD}"/>`,
    async start() {
      const plant = await pickPlant('PID Tuner', ['PID', 'PIDT1']);
      if (plant) await runApp(`PidTuner(${plant});`);
    },
  },
  {
    id: 'sisotool', title: 'SISO-Tool', group: 'Regelungstechnik', available: true,
    description: 'Regler im Wurzelort und Bode-Diagramm entwerfen (Control System Designer): Workspace-Variable oder Reglerblock',
    icon: `<path d="M3 16h26M16 3v26" stroke="${S}" stroke-width="1.5"/><path d="M10 16c0-6 4-10 8-12M10 16c0 6 4 10 8 12" fill="none" stroke="${B}" stroke-width="2.5"/><path d="M7 13l6 6M13 13l-6 6" stroke="${OD}" stroke-width="2.5"/><circle cx="23" cy="16" r="3" fill="none" stroke="${GD}" stroke-width="2.5"/>`,
    async start() {
      const plant = await pickPlant('SISO-Tool', ['PID', 'PIDT1', 'TransferFcn']);
      if (plant) await runApp(`SisoTool(${plant});`);
    },
  },
  {
    id: 'analyzer', title: 'System-Analysator', group: 'Regelungstechnik', available: true,
    description: 'Systeme aus dem Workspace vergleichen (Linear System Analyzer): Sprung, Impuls, Bode, Nyquist, Nichols, Pol-Nullstellen, Kennwerte',
    icon: `<rect x="3" y="4" width="12" height="11" fill="#fff" stroke="${SD}"/><rect x="17" y="4" width="12" height="11" fill="#fff" stroke="${SD}"/><rect x="3" y="17" width="12" height="11" fill="#fff" stroke="${SD}"/><rect x="17" y="17" width="12" height="11" fill="#fff" stroke="${SD}"/><path d="M4 13c3 0 3-7 5-7s2 4 5 4" fill="none" stroke="${B}" stroke-width="1.8"/><path d="M18 7c4 0 5 1 6 3s2 3 4 3" fill="none" stroke="${O}" stroke-width="1.8"/><path d="M23 18c-4 0-5 4-3 6s5 2 7-1" fill="none" stroke="${G}" stroke-width="1.8"/><path d="M6 21l3 3M9 21l-3 3M11 21l3 3M14 21l-3 3" stroke="${OD}" stroke-width="1.5"/><circle cx="9" cy="26" r="1.3" fill="none" stroke="${GD}"/>`,
    start: analyzerApp,
  },
  {
    id: 'ident', title: 'System­identifikation', group: 'Systemidentifikation', available: true,
    description: 'Modelle aus Messdaten schätzen und vergleichen: IdData oder zwei Signale (Ausgang, Eingang) aus dem Workspace',
    icon: `${axes}<path d="M5 25C11 25 13 9 29 8" fill="none" stroke="${G}" stroke-width="2.5"/><g fill="${B}"><circle cx="8" cy="23" r="1.8"/><circle cx="12" cy="18" r="1.8"/><circle cx="15" cy="14" r="1.8"/><circle cx="19" cy="12" r="1.8"/><circle cx="23" cy="9" r="1.8"/><circle cx="27" cy="9.5" r="1.8"/></g>`,
    start: identApp,
  },
  {
    id: 'mpc', title: 'MPC Designer', group: 'Regelungstechnik', available: true,
    description: 'Modellprädiktiven Regler einstellen: Horizonte, Gewichte, Grenzen von u, Δu und y; Strecke aus dem Workspace',
    icon: `${axes}<path d="M5 24C9 24 10 12 16 12" fill="none" stroke="${B}" stroke-width="2.5"/><path d="M16 12C21 12 23 9 29 9" fill="none" stroke="${B}" stroke-width="2" stroke-dasharray="2.5 2"/><path d="M16 4v23" stroke="${S}" stroke-width="1.5"/><path d="M5 8h24" stroke="${OD}" stroke-width="1.5"/><circle cx="16" cy="12" r="2.5" fill="${O}" stroke="${OD}"/>`,
    start: mpcApp,
  },
  {
    id: 'signal-editor', title: 'Signal Editor', group: 'Signale', available: true,
    description: 'Signalverlauf im offenen Modell zeichnen: vorhandenen Block „Signalverlauf“ wählen oder einen neuen einfügen',
    icon: `${axes}<path d="M5 22h6l5-12h6l3 8h4" fill="none" stroke="${B}" stroke-width="2.5" stroke-linejoin="round"/><g fill="#fff" stroke="${OD}" stroke-width="1.5"><rect x="9" y="20" width="4" height="4"/><rect x="14" y="8" width="4" height="4"/><rect x="20" y="8" width="4" height="4"/><rect x="23" y="16" width="4" height="4"/></g>`,
    start: signalEditor,
  },
  {
    id: 'kennlinie', title: 'Kennlinie erstellen', group: 'Systemidentifikation', available: true,
    description: 'Statische Kennlinie einer realen Strecke messen: Stellwert stufenweise erhöhen, je Stufe den Beharrungswert messen (Block „Kennlinie messen“ im offenen Modell)',
    icon: `${axes}<path d="M7 25h5v-5h5v-5h5v-3h5" fill="none" stroke="${SD}" stroke-width="1.2" stroke-dasharray="2 1.5"/><path d="M7 25C14 17 19 13 28 11" fill="none" stroke="${B}" stroke-width="2.5"/><g fill="${O}" stroke="${OD}"><circle cx="12" cy="20" r="2"/><circle cx="17" cy="15.5" r="2"/><circle cx="22" cy="12.8" r="2"/></g>`,
    start: characteristicApp,
  },
  {
    id: 'leistungsmesser', title: 'USB-Leistungsmesser', group: 'Messen', available: true,
    description: 'Spannung, Strom, Leistung und Energie mit dem ALIENTEK C2 / C2 Pro messen und aufzeichnen (WebUSB, nur Chrome oder Edge)',
    icon: `<rect x="4" y="6" width="24" height="17" rx="2.5" fill="#fff" stroke="${SD}" stroke-width="1.5"/><path d="M7 19c3 0 3-9 6-9s3 6 6 6 3-3 6-3" fill="none" stroke="${B}" stroke-width="2"/><path d="M17 3l-5 12h4l-2 10 8-13h-5l3-9z" fill="${O}" stroke="${OD}" stroke-linejoin="round"/><path d="M1 14h3M28 14h3" stroke="${SD}" stroke-width="3"/>`,
    start: () => {
      documents.activate(documents.active('device') ?? new DeviceDoc());
      return document.querySelector<MonitorApp>('monitor-app')!.openPower();
    },
  },
  {
    id: 'ppk2', title: 'Power Profiler (PPK2)', group: 'Messen', available: true,
    description: 'Strom und Energie je Ereignis mit dem Nordic Power Profiler Kit II: 100 000 Messwerte/s mit acht Digitaleingängen (Web Serial, nur Chrome oder Edge)',
    icon: `<rect x="3" y="5" width="26" height="22" rx="2.5" fill="#fff" stroke="${SD}" stroke-width="1.5"/><path d="M6 17h4l1-9 2 9h6l1-6 2 6h4" fill="none" stroke="${B}" stroke-width="2" stroke-linejoin="round"/><path d="M6 24h4v-3h4v3h5v-3h4v3h3" fill="none" stroke="${O}" stroke-width="1.8"/>`,
    start: () => {
      documents.activate(documents.active('device') ?? new DeviceDoc());
      return document.querySelector<MonitorApp>('monitor-app')!.openProfiler();
    },
  },
  {
    id: 'logikanalysator', title: 'Logikanalysator', group: 'Messen', available: true,
    description: 'Digitale Signale mit einem Saleae-Nachbau (FX2LP) aufnehmen: 8 Kanäle bis 24 MHz, Trigger, Cursor, Protokoll-Decoder, sigrok-Dateien (WebUSB, nur Chrome oder Edge). Demo ohne Gerät',
    icon: `<rect x="3" y="4" width="26" height="24" rx="2.5" fill="#fff" stroke="${SD}" stroke-width="1.5"/><path d="M6 12h3V7h5v5h4V7h3v5h5" fill="none" stroke="${B}" stroke-width="2"/><path d="M6 19h6v-4h8v4h6" fill="none" stroke="${G}" stroke-width="2"/><rect x="6" y="22" width="9" height="4" rx="1" fill="${O}" stroke="${OD}"/><rect x="17" y="22" width="9" height="4" rx="1" fill="${O}" stroke="${OD}"/>`,
    start: () => {
      documents.activate(documents.active('device') ?? new DeviceDoc());
      return document.querySelector<MonitorApp>('monitor-app')!.openLogic();
    },
  },
  {
    id: 'oszilloskop', title: 'Oszilloskop', group: 'Messen', available: true,
    description: 'Zwei Kanäle mit Trigger und Messwerten, dazu das Spektrum als 3D-Verlauf über der Zeit. Bisher nur mit nachgebildeten Signalen, noch ohne Gerät',
    icon: `<rect x="3" y="4" width="26" height="24" rx="2.5" fill="#fff" stroke="${SD}" stroke-width="1.5"/><rect x="6" y="7" width="20" height="13" rx="1" fill="${SD}"/><path d="M7 13.5c1.6-6 3.2-6 4.8 0s3.2 6 4.8 0 3.2-6 4.8 0 2.6 5 3.6 3" fill="none" stroke="${O}" stroke-width="1.8"/><circle cx="9" cy="24" r="1.7" fill="${B}"/><circle cx="15" cy="24" r="1.7" fill="${G}"/><path d="M20 24h6" stroke="${S}" stroke-width="2"/>`,
    start: () => {
      documents.activate(documents.active('device') ?? new DeviceDoc());
      return document.querySelector<MonitorApp>('monitor-app')!.openScope();
    },
  },
  {
    id: 'lernen', title: 'Lernen', group: 'Lernen', available: true,
    description: 'Alle Lerninhalte: Kursübersicht, Kurse mit Fortschritt, Regelungstechnik- und Automatisierungstechnik-Labor, Lernpanel, Fortschritt exportieren/importieren',
    icon: `<path d="M3 12l13-6 13 6-13 6z" fill="${B}" stroke="${BD}" stroke-width="1.5" stroke-linejoin="round"/><path d="M9 15v6c4 3 10 3 14 0v-6" fill="#fff" stroke="${SD}" stroke-width="1.5"/><path d="M27 13v8" stroke="${O}" stroke-width="2"/><circle cx="27" cy="22" r="1.8" fill="${O}"/>`,
    start: () => learnApp(labor => void APPS.find(a => a.id === labor)!.start()),
  },
  {
    id: 'rt-labor', title: 'Regelungstechnik-Labor', group: 'Lernen', place: 'learn', available: true,
    description: 'Tutorial mit 35 interaktiven Versuchen in einem neuen Tab öffnen',
    icon: `<path d="M4 7c4-2 8-2 12 1v19c-4-3-8-3-12-1z" fill="#fff" stroke="${SD}" stroke-width="1.5" stroke-linejoin="round"/><path d="M28 7c-4-2-8-2-12 1v19c4-3 8-3 12-1z" fill="${B}" stroke="${BD}" stroke-width="1.5" stroke-linejoin="round"/><path d="M6.5 20c2-4 3-8 7-8" fill="none" stroke="${O}" stroke-width="2"/><path d="M18.5 15h7M18.5 19h5" stroke="#fff" stroke-width="1.5"/>`,
    start: () => openTutorial('regelungstechnik'),
  },
  {
    id: 'at-labor', title: 'Automatisierungstechnik-Labor', group: 'Lernen', place: 'learn', available: true,
    description: 'Tutorial mit 47 interaktiven Versuchen in einem neuen Tab öffnen',
    icon: `<path d="M4 7c4-2 8-2 12 1v19c-4-3-8-3-12-1z" fill="#fff" stroke="${SD}" stroke-width="1.5" stroke-linejoin="round"/><path d="M28 7c-4-2-8-2-12 1v19c4-3 8-3 12-1z" fill="${B}" stroke="${BD}" stroke-width="1.5" stroke-linejoin="round"/><path d="M6 21h2.5v-7h4v7H14" fill="none" stroke="${O}" stroke-width="2"/><path d="M18.5 15h7M18.5 19h5" stroke="#fff" stroke-width="1.5"/>`,
    start: () => openTutorial('automatisierungstechnik'),
  },
  {
    id: 'latex', title: 'LaTeX', group: 'Veröffentlichen', available: true,
    description: 'LaTeX-Dokumente wie gesetzt bearbeiten und im Browser übersetzen (pdfLaTeX, BibTeX); Vorlage zuerst AALE 2027',
    icon: `<path d="M5 3h15l7 7v19H5z" fill="#fff" stroke="${SD}" stroke-width="1.5" stroke-linejoin="round"/><path d="M20 3v7h7" fill="none" stroke="${SD}" stroke-width="1.5"/><text x="16" y="20" text-anchor="middle" font-family="Georgia, serif" font-size="9" font-weight="700" fill="${BD}">TeX</text><path d="M9 24h14" stroke="${O}" stroke-width="2"/>`,
    start: latexApp,
  },
  {
    id: 'm-import', title: '.m-Import', group: 'Importieren', place: 'start', available: true,
    description: 'MATLAB-Skripte (.m) nach C# übertragen: je Datei ein Skript daneben, unsichere Stellen als #warning, nicht übersetzte als #error',
    icon: `<path d="M7 3h12l6 6v20H7z" fill="#fff" stroke="${SD}" stroke-width="1.5"/><path d="M19 3v6h6" fill="none" stroke="${SD}" stroke-width="1.5"/><text x="16" y="21" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="700" fill="${OD}">.m</text><path d="M9 26h10" stroke="${G}" stroke-width="2.5"/><path d="M18 23l4 3-4 3z" fill="${GD}"/>`,
    async start() { await pickAndImportM(); },
  },
];

/** Tooltip; fängt mit dem Titel an, darüber findet appIconStyles das Symbol */
const tooltip = (a: MatApp) => `${a.title.replace(/\u00ad/g, '')}: ${a.available ? a.description : `folgt. ${a.description}`}`;

/** Schaltfläche einer App (im Reiter Apps groß, an anderer Stelle auch klein) */
function command(a: MatApp, size?: 'small'): RibbonCommand {
  return { id: `app-${a.id}`, label: a.title, icon: 'info', size, disabled: !a.available, title: tooltip(a),
    run: () => { if (a.available) void Promise.resolve(a.start()).catch(e => void messageDialog({ title: a.title, message: (e as Error).message })); } };
}
/** Eine App als Befehl für einen anderen Reiter (.m-Import unter Start); das Labor öffnen App „Lernen“ und Startfenster */
export const appCommand = (id: string, size?: 'small') => command(APPS.find(a => a.id === id)!, size);

/** Reiter „Apps“: Gruppen in der Reihenfolge ihrer ersten App */
export function appsTab(): RibbonTab {
  const apps = APPS.filter(a => !a.place), groups = [...new Set(apps.map(a => a.group))];
  return { id: 'apps', label: 'Apps', groups: groups.map(g => ({ label: g, commands: apps.filter(a => a.group === g).map(a => command(a)) })) };
}

/** Stilregeln für die eigenen Symbole der Apps und der übrigen Ribbon-Befehle (einmal in den Kopf der Seite) */
export const appIconStyles = () => `${iconStyles(APPS)}
${ribbonIconStyles()}`;

let styled = false;
export function installAppIcons() {
  if (styled) return;
  styled = true;
  const style = document.createElement('style');
  style.dataset.apps = '';
  style.textContent = appIconStyles();
  document.head.append(style);
}
