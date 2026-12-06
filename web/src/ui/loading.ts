// Modale Warteanzeige, solange Teile der App vom Server nachgeladen werden (Monaco, .NET-Laufzeit, Roslyn, neue Fassung).
// Erscheint erst nach 150 ms (kein Flackern bei Dateien aus dem Cache), sperrt die Oberfläche (<dialog> mit showModal:
// Fokus bleibt im Dialog, der Rest ist inert) und zeigt bei Fehlern die Meldung mit „Erneut versuchen“.

const DELAY_MS = 150;

interface Job { label: string; progress?: string }
const jobs = new Map<number, Job>();
let ids = 0, timer = 0, dialog: HTMLDialogElement | undefined;

function element() {
  if (dialog) return dialog;
  if (!document.getElementById('mp-loading-style')) {
    const style = document.createElement('style');
    style.id = 'mp-loading-style';
    style.textContent = `
.mp-loading { border: none; border-radius: 8px; padding: 20px 28px; min-width: 300px; max-width: 460px; box-shadow: 0 8px 32px rgba(0,0,0,.35);
  font: 14px system-ui, sans-serif; color: var(--ui-color-text-primary, #222); background: var(--ui-color-bg-surface, #fff); }
.mp-loading::backdrop { background: rgba(0, 0, 0, .35); }
.mp-loading .ml-row { display: flex; align-items: center; gap: 14px; }
.mp-loading .ml-spin { width: 28px; height: 28px; flex: none; border-radius: 50%; border: 3px solid rgba(127,127,127,.3); border-top-color: var(--ui-color-accent, #0b63c5);
  animation: mp-spin .8s linear infinite; }
.mp-loading .ml-text { display: flex; flex-direction: column; gap: 4px; }
.mp-loading .ml-progress { font-size: 12px; opacity: .75; }
.mp-loading .ml-error { color: #b00020; white-space: pre-wrap; margin: 10px 0 0; }
.mp-loading .ml-buttons { display: flex; gap: 8px; justify-content: flex-end; margin-top: 14px; }
.mp-loading[data-failed] .ml-spin { display: none; }
@keyframes mp-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .mp-loading .ml-spin { animation-duration: 3s; } }`;
    document.head.append(style);
  }
  dialog = document.createElement('dialog');
  dialog.className = 'mp-loading';
  dialog.setAttribute('aria-live', 'polite');
  dialog.setAttribute('aria-busy', 'true');
  dialog.innerHTML = `<div class="ml-row"><div class="ml-spin" aria-hidden="true"></div><div class="ml-text"><b class="ml-label"></b><span class="ml-progress"></span></div></div>`;
  // Esc schließt den Dialog nicht, solange geladen wird
  dialog.addEventListener('cancel', e => { if (!dialog!.dataset.failed) e.preventDefault(); });
  document.body.append(dialog);
  return dialog;
}

function render() {
  const d = element();
  const job = [...jobs.values()].at(-1);
  if (!job) { clearTimeout(timer); timer = 0; if (!d.dataset.failed && d.open) d.close(); return; }
  d.querySelector('.ml-label')!.textContent = job.label;
  d.querySelector('.ml-progress')!.textContent = job.progress ?? '';
  d.setAttribute('aria-label', job.label);
  if (!d.open && !timer) timer = window.setTimeout(() => { timer = 0; if (jobs.size && !d.open) d.showModal(); }, DELAY_MS);
}

/** Beginnt eine Ladeanzeige; die Rückgabe aktualisiert den Fortschritt (Text) oder beendet sie (done). */
export function beginLoading(label: string): { progress(text: string): void; done(): void } {
  if (typeof document === 'undefined') return { progress() {}, done() {} };
  const id = ++ids;
  jobs.set(id, { label });
  render();
  return {
    progress(text) { const j = jobs.get(id); if (j) { j.progress = text; render(); } },
    done() { jobs.delete(id); render(); },
  };
}

/** Zeigt die Ladeanzeige, solange task läuft. Bei einem Fehler: Meldung mit „Erneut versuchen“ (ruft task neu auf) und „Schließen“. */
export async function loading<T>(label: string, task: (progress: (text: string) => void) => Promise<T>): Promise<T> {
  for (;;) {
    const job = beginLoading(label);
    try { return await task(job.progress); }
    catch (e) {
      job.done();
      if (typeof document === 'undefined' || !(await failed(label, e as Error))) throw e;
    } finally { job.done(); }
  }
}

/** Fehlermeldung im Dialog. true: erneut versuchen */
function failed(label: string, e: Error): Promise<boolean> {
  const d = element();
  clearTimeout(timer); timer = 0;
  d.dataset.failed = '1';
  d.removeAttribute('aria-busy');
  d.querySelector('.ml-label')!.textContent = `${label.replace(/ …$/, '')}: Laden fehlgeschlagen`;
  d.querySelector('.ml-progress')!.textContent = '';
  const box = document.createElement('div');
  box.innerHTML = `<p class="ml-error"></p><div class="ml-buttons"><button class="ml-retry">Erneut versuchen</button><button class="ml-close">Schließen</button></div>`;
  box.querySelector('.ml-error')!.textContent = `${e.message}\nIst die Verbindung zum Server da?`;
  d.append(box);
  if (!d.open) d.showModal();
  (box.querySelector('.ml-retry') as HTMLButtonElement).focus();
  return new Promise(resolve => {
    const end = (retry: boolean) => { box.remove(); delete d.dataset.failed; d.setAttribute('aria-busy', 'true'); if (d.open) d.close(); resolve(retry); render(); };
    box.querySelector('.ml-retry')!.addEventListener('click', () => end(true));
    box.querySelector('.ml-close')!.addEventListener('click', () => end(false));
    d.addEventListener('cancel', () => end(false), { once: true });
  });
}

/** Übersetzt Meldungen eines Workers (setLoadReporter in csharp/dotnet.ts) in die Ladeanzeige: label beginnt, null beendet.
 *  awaited: wartet gerade jemand darauf? Laden im Hintergrund (z. B. To Workspace) sperrt die Oberfläche nicht. */
export function loadingRelay(awaited: () => boolean = () => true) {
  let job: (ReturnType<typeof beginLoading> & { label: string }) | undefined, current: { label: string; progress?: string } | null = null;
  const update = () => {
    if (job && (!current || !awaited() || job.label !== current.label)) { job.done(); job = undefined; }
    if (!current || !awaited()) return;
    job ??= Object.assign(beginLoading(current.label), { label: current.label });
    if (current.progress) job.progress(current.progress);
  };
  const relay = (state: { label: string; progress?: string } | null) => { current = state; update(); };
  /** Nach einer neuen Anfrage, auf die jemand wartet: eine schon laufende Ladung jetzt zeigen */
  relay.refresh = update;
  return relay;
}
