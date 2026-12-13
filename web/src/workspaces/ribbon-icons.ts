// Eigene Ribbon-Symbole (docs/ribbon-vorschlag.md, Abschnitt 5): ui-shell kennt nur seine festen Symbole und soll
// unverändert bleiben. Ein Befehl mit eigenem Symbol bekommt einen Tooltip, der mit „Beschriftung:“ beginnt (withIcon);
// eine Stilregel blendet daran das Symbol von ui-shell aus und setzt das eigene davor, groß 32 px, klein 16 px, im
// Gruppenmenü 20 px. Dieselbe Technik nutzen die Apps (apps.ts).
import type { RibbonCommand } from '@klaus-liebler/ui-shell/shell/ribbon.ts';
import { SYMBOLS } from '../schematic/symbols';

// Farben wie die Symbole von ui-shell
const B = '#3b82f6', BD = '#1d4ed8', O = '#f59e0b', OD = '#b45309', G = '#22c55e', GD = '#15803d', S = '#94a3b8', SD = '#475569', R = '#ef4444', RD = '#b91c1c', Y = '#fcd34d';
const lens = (inner: string) => `<circle cx="13" cy="13" r="9" fill="#fff" stroke="${SD}" stroke-width="2.2"/><path d="M19.5 19.5l8 8" stroke="${SD}" stroke-width="3.5" stroke-linecap="round"/>${inner}`;
const sheet = (x: number, y: number, fill = '#fff') => `<path d="M${x} ${y}h11l4 4v15H${x}z" fill="${fill}" stroke="${SD}" stroke-width="1.5" stroke-linejoin="round"/>`;
const arrow = (d: string, head: string, c = B, cd = BD) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="3" stroke-linecap="round"/><path d="${head}" fill="${cd}"/>`;

/** Symbole nach Beschriftung des Befehls (Inhalt eines SVG mit viewBox 0 0 32 32) */
export const RIBBON_ICONS: Record<string, string> = {
  'Ordner schließen': `<path d="M3 8h10l3 3h13v16H3z" fill="${Y}" stroke="${OD}" stroke-width="1.2" stroke-linejoin="round"/><circle cx="23" cy="22" r="6" fill="${R}" stroke="${RD}"/><path d="M20.5 19.5l5 5M25.5 19.5l-5 5" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>`,
  'Einpassen': `<rect x="10" y="11" width="12" height="10" rx="1" fill="${B}" stroke="${BD}"/><path d="M3 9V3h6M23 3h6v6M29 23v6h-6M9 29H3v-6" fill="none" stroke="${SD}" stroke-width="2.5"/>`,
  'Vergrößern': lens(`<path d="M9 13h8M13 9v8" stroke="${G}" stroke-width="2.6"/>`),
  'Verkleinern': lens(`<path d="M9 13h8" stroke="${R}" stroke-width="2.6"/>`),
  '100 %': lens(`<text x="13" y="16.5" text-anchor="middle" font-family="Arial, sans-serif" font-size="9" font-weight="700" fill="${BD}">1:1</text>`),
  'Raster': `<rect x="4" y="4" width="24" height="24" fill="#fff" stroke="${SD}" stroke-width="1.5"/><path d="M12 4v24M20 4v24M4 12h24M4 20h24" stroke="${S}" stroke-width="1.2"/><g fill="${B}"><circle cx="12" cy="12" r="1.8"/><circle cx="20" cy="12" r="1.8"/><circle cx="12" cy="20" r="1.8"/><circle cx="20" cy="20" r="1.8"/></g>`,
  'Abtastzeiten': `<rect x="3" y="7" width="12" height="9" rx="1" fill="${R}"/><rect x="17" y="7" width="12" height="9" rx="1" fill="${G}"/><rect x="3" y="18" width="12" height="9" rx="1" fill="${B}"/><rect x="17" y="18" width="12" height="9" rx="1" fill="#d946ef"/>`,
  'Dateiliste': `<rect x="3" y="5" width="26" height="22" rx="2" fill="#fff" stroke="${SD}" stroke-width="1.5"/><rect x="3" y="5" width="10" height="22" rx="2" fill="${Y}" stroke="${OD}" stroke-width="1.2"/><path d="M6 11h4M6 15h4M6 19h4" stroke="${OD}" stroke-width="1.5"/>`,
  'Rückgängig': arrow('M26 24c0-8-5-12-12-12H8', 'M3 12l7-6v12z'),
  'Wiederholen': arrow('M6 24c0-8 5-12 12-12h6', 'M29 12l-7-6v12z'),
  'Drehen': `<rect x="10" y="10" width="12" height="12" rx="1" fill="${B}" stroke="${BD}"/>` + arrow('M27 16a11 11 0 1 1-4-8.5', 'M27 3l-1 9-8-3z', O, OD),
  'Spiegeln': `<path d="M16 3v26" stroke="${SD}" stroke-width="1.5" stroke-dasharray="3 2"/><path d="M13 8v16L3 24z" fill="${B}" stroke="${BD}"/><path d="M19 8v16l10 0z" fill="#fff" stroke="${BD}"/>`,
  'Kopieren': sheet(5, 3) + sheet(12, 10, '#dbeafe'),
  'Einfügen': `<rect x="5" y="5" width="18" height="23" rx="2" fill="${O}" stroke="${OD}" stroke-width="1.5"/><rect x="10" y="3" width="8" height="5" rx="1.5" fill="#fff" stroke="${SD}"/>` + sheet(14, 13, '#dbeafe'),
  'Duplizieren': `<rect x="3" y="6" width="14" height="11" rx="1.5" fill="${B}" stroke="${BD}"/><rect x="11" y="14" width="14" height="11" rx="1.5" fill="#dbeafe" stroke="${BD}"/><circle cx="25" cy="8" r="5" fill="${G}" stroke="${GD}"/><path d="M22.5 8h5M25 5.5v5" stroke="#fff" stroke-width="2"/>`,
  'Löschen': `<path d="M8 9h16l-1.5 19h-13z" fill="#fff" stroke="${SD}" stroke-width="1.5" stroke-linejoin="round"/><path d="M5 9h22M13 9V5h6v4M13 13v11M19 13v11" fill="none" stroke="${SD}" stroke-width="1.8"/>`,
  'Signalname': `<path d="M3 22h26" stroke="${B}" stroke-width="3"/><path d="M24 17l5 5-5 5" fill="none" stroke="${B}" stroke-width="3"/><rect x="5" y="5" width="16" height="11" rx="2" fill="${Y}" stroke="${OD}"/><text x="13" y="13.5" text-anchor="middle" font-family="Arial, sans-serif" font-size="8" font-weight="700" fill="${OD}">abc</text>`,
  'Haltepunkt': `<path d="M3 20h26" stroke="${B}" stroke-width="3"/><path d="M24 15l5 5-5 5" fill="none" stroke="${B}" stroke-width="3"/><circle cx="13" cy="11" r="7" fill="${R}" stroke="${RD}"/><path d="M13 18v2" stroke="${RD}" stroke-width="2"/>`,
  'Automatisch verlegen': `<path d="M3 8h10v16h12" fill="none" stroke="${B}" stroke-width="3" stroke-linejoin="round"/><path d="M24 19l5 5-5 5z" fill="${BD}"/><path d="M3 8c10 0 6 16 22 16" fill="none" stroke="${S}" stroke-width="1.5" stroke-dasharray="2 2"/>`,
  'Link teilen': `<rect x="3" y="12" width="14" height="8" rx="4" fill="none" stroke="${B}" stroke-width="3"/><rect x="15" y="12" width="14" height="8" rx="4" fill="none" stroke="${BD}" stroke-width="3"/>`,
  'Trennen': `<path d="M3 16h7M22 16h7" stroke="${SD}" stroke-width="3"/><rect x="8" y="10" width="6" height="12" rx="1.5" fill="${S}" stroke="${SD}"/><path d="M14 13h3M14 19h3" stroke="${SD}" stroke-width="2"/><rect x="19" y="10" width="5" height="12" rx="1.5" fill="${S}" stroke="${SD}"/><path d="M16 4l-2 6M16 28l-2-6" stroke="${R}" stroke-width="2"/>`,
  'Aufzeichnen': `<circle cx="16" cy="16" r="12" fill="#fff" stroke="${SD}" stroke-width="2"/><circle cx="16" cy="16" r="7" fill="${R}" stroke="${RD}"/>`,
  'Drucken/PDF': `<rect x="8" y="3" width="16" height="9" fill="#fff" stroke="${SD}" stroke-width="1.5"/><rect x="3" y="11" width="26" height="12" rx="2" fill="${S}" stroke="${SD}" stroke-width="1.5"/><rect x="8" y="18" width="16" height="11" fill="#fff" stroke="${SD}" stroke-width="1.5"/><path d="M11 22h10M11 25h7" stroke="${B}" stroke-width="1.5"/><circle cx="25" cy="15" r="1.3" fill="${G}"/>`,
  'Leeren': `<path d="M5 22l10-12 12 10-6 7H11z" fill="#fda4af" stroke="${RD}" stroke-width="1.5" stroke-linejoin="round"/><path d="M11 15l10 9" stroke="${RD}" stroke-width="1.5"/><path d="M3 29h26" stroke="${SD}" stroke-width="1.5"/>`,
  'JSON': `<text x="16" y="22" text-anchor="middle" font-family="Consolas, monospace" font-size="17" font-weight="700" fill="${BD}">{ }</text>`,
  'Diagramme': `<rect x="3" y="4" width="12" height="11" fill="#fff" stroke="${SD}"/><path d="M4 13l3-4 3 2 4-5" fill="none" stroke="${B}" stroke-width="1.8"/><rect x="17" y="4" width="12" height="11" fill="#fff" stroke="${SD}"/><path d="M18 13c3-8 6-8 10-2" fill="none" stroke="${O}" stroke-width="1.8"/><rect x="3" y="17" width="26" height="11" fill="#fff" stroke="${SD}"/><path d="M4 26l6-6 5 3 6-4 7 2" fill="none" stroke="${G}" stroke-width="1.8"/>`,
  'Favorit entfernen': `<path d="M16 3l3.5 7.5 8 .8-6 5.4 1.8 8-7.3-4.3-7.3 4.3 1.8-8-6-5.4 8-.8z" fill="${Y}" stroke="${OD}" stroke-linejoin="round"/><circle cx="24" cy="24" r="6" fill="${R}" stroke="${RD}"/><path d="M21 24h6" stroke="#fff" stroke-width="2.2"/>`,
};
RIBBON_ICONS['CAN trennen'] = RIBBON_ICONS['Trennen'];
RIBBON_ICONS['Startseite'] = `<path d="M4 15L16 5l12 10" fill="none" stroke="${SD}" stroke-width="2.2" stroke-linejoin="round"/><path d="M7 13v15h18V13" fill="${B}" stroke="${BD}" stroke-width="1.5"/><rect x="13" y="19" width="6" height="9" fill="#fff" stroke="${BD}"/>`;

// Schaltplan: die Schaltzeichen selbst als Symbole der Bauteilbefehle
for (const sym of Object.values(SYMBOLS)) {
  const [x0, y0, x1, y1] = sym.box, pad = 4, k = Math.min((32 - 2 * pad) / (x1 - x0), (32 - 2 * pad) / (y1 - y0));
  const tx = (32 - (x1 - x0) * k) / 2 - x0 * k, ty = (32 - (y1 - y0) * k) / 2 - y0 * k, w = 2.2 / k;
  RIBBON_ICONS[sym.label] = `<g transform="translate(${tx} ${ty}) scale(${k})" fill="none" stroke="${SD}" stroke-width="${w}">` +
    sym.paths.map(d => `<path d="${d}"/>`).join('') + (sym.circles ?? []).map(c => `<circle cx="${c.c[0]}" cy="${c.c[1]}" r="${c.r}"/>`).join('') +
    (sym.filled ?? []).map(d => `<path d="${d}" fill="${SD}" stroke="none"/>`).join('') + '</g>';
}
RIBBON_ICONS['Bauteil…'] = `<rect x="3" y="6" width="7" height="18" fill="#fff" stroke="${SD}" stroke-width="1.6"/><path d="M6.5 2v4M6.5 24v4" stroke="${SD}" stroke-width="1.6"/><circle cx="20" cy="15" r="6" fill="#fff" stroke="${BD}" stroke-width="2.2"/><path d="M24.5 19.5L29 24" stroke="${BD}" stroke-width="3" stroke-linecap="round"/>`;
RIBBON_ICONS['Masse'] = `<path d="M16 5v13M6 18h20" stroke="${SD}" stroke-width="3"/>`;
RIBBON_ICONS['Spiegeln ↔'] = RIBBON_ICONS['Spiegeln'];
RIBBON_ICONS['Spiegeln ↕'] = `<path d="M3 16h26" stroke="${SD}" stroke-width="1.5" stroke-dasharray="3 2"/><path d="M8 13h16L24 3z" fill="${B}" stroke="${BD}"/><path d="M8 19h16l0 10z" fill="#fff" stroke="${BD}"/>`;
RIBBON_ICONS['Verbindung'] = `<path d="M4 8h14v16h10" fill="none" stroke="${O}" stroke-width="4" opacity=".5"/><path d="M4 8h14v16h10" fill="none" stroke="${B}" stroke-width="2"/><rect x="1" y="5" width="6" height="6" fill="#fff" stroke="${SD}"/><rect x="25" y="21" width="6" height="6" fill="#fff" stroke="${SD}"/>`;
RIBBON_ICONS['Duplizieren'] = `${sheet(4, 4)}${sheet(12, 10, '#dbeafe')}`;
RIBBON_ICONS['Leitung'] = `<path d="M4 8h14v16h10" fill="none" stroke="${B}" stroke-width="3"/><circle cx="4" cy="8" r="3" fill="${BD}"/><circle cx="28" cy="24" r="3" fill="${BD}"/>`;
RIBBON_ICONS['Netzname'] = `<path d="M3 24h26" stroke="${B}" stroke-width="3"/><circle cx="6" cy="24" r="3" fill="${BD}"/><text x="6" y="17" font-family="Arial, sans-serif" font-size="11" font-weight="700" fill="${OD}">out</text>`;
RIBBON_ICONS['SPICE-Anweisung'] = `<text x="2" y="21" font-family="Consolas, monospace" font-size="13" font-weight="700" fill="${BD}">.tran</text>`;
RIBBON_ICONS['Kommentar'] = `<path d="M4 6h24v15H13l-6 6v-6H4z" fill="#fff" stroke="${SD}" stroke-width="1.5" stroke-linejoin="round"/><path d="M8 11h16M8 16h11" stroke="${S}" stroke-width="1.5"/>`;
RIBBON_ICONS['Sonde'] = `<path d="M3 26h26" stroke="${B}" stroke-width="2.5"/><path d="M20 4l8 8-9 9-4 1 1-4z" fill="${R}" stroke="${RD}" stroke-linejoin="round"/><path d="M15 18l-6 7" stroke="${RD}" stroke-width="2.5"/>`;
RIBBON_ICONS['Netzliste'] = sheet(8, 3) + `<path d="M11 10h8M11 14h9M11 18h6" stroke="${B}" stroke-width="1.5"/>`;

/** Befehl mit eigenem Symbol: Tooltip beginnt mit „Beschriftung:“ (daran hängt die Stilregel) */
export function withIcon(c: RibbonCommand): RibbonCommand {
  if (!RIBBON_ICONS[c.label]) throw new Error(`Kein eigenes Symbol für „${c.label}“`);
  const title = c.title ?? c.label;
  return { ...c, title: title.startsWith(`${c.label}:`) ? title : `${c.label}: ${title}` };
}

/** Stilregeln für eigene Symbole: Titel → SVG-Inhalt */
export function iconStyles(icons: { title: string; icon: string }[]): string {
  return icons.map(a => {
    const t = a.title.replace(/\u00ad/g, '').replace(/["\\]/g, '\\$&'), cmd = `.rb-cmd[title^="${t}:"]`, item = `.rb-menu-item[title^="${t}:"]`;
    const url = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${a.icon}</svg>`)}")`;
    return [`:is(${cmd}, ${item}) > svg { display: none; }`,
      `:is(${cmd}, ${item})::before { content: ""; display: block; width: 32px; height: 32px; flex: none; background: ${url} center / contain no-repeat; }`,
      `.rb-small${cmd}::before { width: 16px; height: 16px; } ${item}::before { width: 20px; height: 20px; }`,
      `${cmd}:disabled::before { opacity: .4; }`].join('\n');
  }).join('\n');
}

export const ribbonIconStyles = () => iconStyles(Object.entries(RIBBON_ICONS).map(([title, icon]) => ({ title, icon })));
