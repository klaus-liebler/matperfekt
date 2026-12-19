// Startfenster beim Start der App (Klaus, 9.12.2026): sechs große Knöpfe und „Beim nächsten Start wieder anzeigen“.
// Abgewählt merkt es der Browser (localStorage). Wieder aufrufbar über Ansicht ▸ Startseite.
// Bedienung per Tastatur: Pfeile wechseln den Knopf, Enter wählt, Esc = „Direkt zur Oberfläche“.

const KEY = 'mp.startWindow';
/** Beim Start zeigen? (Häkchen „Beim nächsten Start wieder anzeigen“) */
export const startWindowWanted = () => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } };
const remember = (show: boolean) => { try { if (show) localStorage.removeItem(KEY); else localStorage.setItem(KEY, '0'); } catch { /* ohne Speicher */ } };

export interface StartActions {
  labor: () => void;
  atLabor: () => void;
  learn: () => void;
  examples: () => void | Promise<void>;
  copyExamples: () => void | Promise<void>;
}

const S = 'stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"';
const TILES: { id: keyof StartActions | 'ui'; title: string; text: string; icon: string }[] = [
  { id: 'labor', title: 'RT-Labor öffnen', text: 'Regelungstechnik-Labor: 35 interaktive Versuche (neuer Tab)',
    icon: `<path d="M5 8c5-3 10-3 15 1v24c-5-4-10-4-15-1z M35 8c-5-3-10-3-15 1v24c5-4 10-4 15-1z" ${S}/><path d="M8 26c3-5 4-10 9-10" ${S}/>` },
  { id: 'atLabor', title: 'AT-Labor öffnen', text: 'Automatisierungstechnik-Labor: 47 interaktive Versuche (neuer Tab)',
    icon: `<path d="M5 8c5-3 10-3 15 1v24c-5-4-10-4-15-1z M35 8c-5-3-10-3-15 1v24c5-4 10-4 15-1z" ${S}/><path d="M8 25h3v-9h4v9h2" ${S}/>` },
  { id: 'learn', title: 'Lernprogramme', text: 'Kurse Schritt für Schritt, mit Fortschritt',
    icon: `<path d="M4 15l16-8 16 8-16 8z M10 18v8c6 4 14 4 20 0v-8 M36 15v10" ${S}/>` },
  { id: 'ui', title: 'Direkt zur Oberfläche', text: 'Ohne Umweg zu Modellen, Skripten und Gerät (Esc)',
    icon: `<rect x="5" y="7" width="30" height="24" rx="2" ${S}/><path d="M5 13h30 M13 13v18" ${S}/>` },
  { id: 'examples', title: 'Beispielordner öffnen', text: 'Alle mitgelieferten Beispiele ansehen und ausführen (nur lesbar)',
    icon: `<path d="M4 11h12l3 3h17v17H4z" ${S}/><rect x="17" y="20" width="10" height="8" rx="1" ${S}/><path d="M19 20v-3a3 3 0 0 1 6 0v3" ${S}/>` },
  { id: 'copyExamples', title: 'Beispiele zum Bearbeiten', text: 'Alle Beispiele in einen Arbeitsordner kopieren und ihn öffnen',
    icon: `<path d="M4 11h12l3 3h17v17H4z" ${S}/><path d="M20 18v9 M16 23l4 4 4-4" ${S}/>` },
];

let styled = false;
function style() {
  if (styled) return;
  styled = true;
  document.head.append(Object.assign(document.createElement('style'), { textContent: `
dialog.start-window { border: 1px solid var(--ui-color-border, #ccc); border-radius: 10px; padding: 24px 28px; max-width: 760px; width: calc(100vw - 48px);
  background: var(--ui-color-bg-surface, #fff); color: inherit; box-shadow: 0 12px 40px rgba(0,0,0,.25); }
dialog.start-window::backdrop { background: rgba(0,0,0,.35); }
.start-window h2 { margin: 0 0 4px; font-size: 22px; }
.start-window .sw-sub { margin: 0 0 18px; color: var(--ui-color-text-muted, #666); }
.start-window .sw-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; }
.start-window .sw-tile { display: grid; grid-template-columns: 44px 1fr; gap: 4px 12px; align-items: center; text-align: left; padding: 16px; min-height: 92px;
  border: 1px solid var(--ui-color-border, #ccc); border-radius: 8px; background: var(--ui-color-bg-subtle, #f6f7f9); color: inherit; font: inherit; cursor: pointer; }
.start-window .sw-tile:hover, .start-window .sw-tile:focus-visible { border-color: var(--ui-color-accent, #2563eb); background: var(--ui-color-accent-soft, #eff6ff); outline: none; }
.start-window .sw-tile svg { grid-row: span 2; width: 40px; height: 40px; color: var(--ui-color-accent, #2563eb); }
.start-window .sw-title { font-weight: 600; font-size: 16px; }
.start-window .sw-text { font-size: 13px; color: var(--ui-color-text-muted, #666); }
.start-window .sw-again { display: flex; gap: 8px; align-items: center; margin-top: 18px; color: var(--ui-color-text-muted, #666); }
` }));
}

/** Öffnet das Startfenster (nur eins auf einmal) */
export function openStartWindow(actions: StartActions): HTMLDialogElement {
  const open = document.querySelector<HTMLDialogElement>('dialog.start-window');
  if (open) return open;
  style();
  const d = document.createElement('dialog');
  d.className = 'start-window';
  d.innerHTML = `<h2>Willkommen bei MatPerfekt</h2><p class="sw-sub">Womit möchtest du anfangen?</p>
    <div class="sw-tiles">${TILES.map(t => `<button class="sw-tile" data-action="${t.id}"><svg viewBox="0 0 40 40" aria-hidden="true">${t.icon}</svg>
      <span class="sw-title">${t.title}</span><span class="sw-text">${t.id === 'copyExamples' && !('showDirectoryPicker' in window)
        ? 'Alle Beispiele in den Arbeitsordner „Beispiele“ im Browser-Speicher kopieren und ihn öffnen' : t.text}</span></button>`).join('')}</div>
    <label class="sw-again"><input type="checkbox" class="sw-show"${startWindowWanted() ? ' checked' : ''}> Beim nächsten Start wieder anzeigen</label>`;
  const tiles = [...d.querySelectorAll<HTMLButtonElement>('.sw-tile')];
  const close = () => { d.close(); d.remove(); };
  d.querySelector<HTMLInputElement>('.sw-show')!.onchange = e => remember((e.target as HTMLInputElement).checked);
  for (const b of tiles) b.onclick = () => {
    close();
    const id = b.dataset.action as keyof StartActions | 'ui';
    if (id !== 'ui') void actions[id]();
  };
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });   // Esc: direkt zur Oberfläche
  d.addEventListener('keydown', e => {
    const k = tiles.indexOf(document.activeElement as HTMLButtonElement);
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step || k < 0) return;
    e.preventDefault();
    tiles[(k + step + tiles.length) % tiles.length].focus();
  });
  document.body.append(d);
  d.showModal();
  tiles[0].focus();
  return d;
}
