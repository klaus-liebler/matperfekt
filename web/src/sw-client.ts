// Service Worker (dist/sw.js, erzeugt von scripts/sw.mjs): MatPerfekt läuft nach dem ersten Besuch auch offline.
// Eine neue Fassung lädt der Browser im Hintergrund; dann erscheint „Neue Version verfügbar – neu laden“.
// WebUSB und die File System Access API laufen nicht über fetch und sind davon nicht berührt.
import { beginLoading } from './ui/loading';

/** Nur im gebauten Programm. Automatisierte Browser (Tests) nur mit localStorage „matperfekt.sw“, sonst lädt jeder Test alles vorab. */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  if (navigator.webdriver && !localStorage.getItem('matperfekt.sw')) return;
  let requested = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Nur nach „Neu laden“; beim allerersten Besuch übernimmt der Worker die Seite ohne Neuladen
    if (requested) location.reload();
  });
  void navigator.serviceWorker.register(new URL('sw.js', document.baseURI), { scope: './' }).then(reg => {
    const offer = (w: ServiceWorker) => showUpdate(() => {
      requested = true;
      beginLoading('Neue Version wird geladen …');
      w.postMessage('skipWaiting');
    });
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
    });
    // Lange offene Tabs fragen stündlich und beim Zurückkehren nach
    const check = () => void reg.update().catch(() => {});
    setInterval(check, 3600_000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  }).catch(e => console.warn('Service Worker nicht registriert:', e));
}

function showUpdate(reload: () => void) {
  if (document.querySelector('.mp-update')) return;
  const box = document.createElement('div');
  box.className = 'mp-update';
  box.setAttribute('role', 'status');
  box.innerHTML = `<span>Neue Version verfügbar</span><button class="mu-reload">Neu laden</button><button class="mu-close" title="Später" aria-label="Später">×</button>`;
  Object.assign(box.style, { position: 'fixed', right: '16px', bottom: '40px', zIndex: '1000', display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px 10px 16px',
    background: 'var(--ui-color-bg-surface, #fff)', color: 'var(--ui-color-text-primary, #222)', border: '1px solid var(--ui-color-border, #ccc)',
    borderRadius: 'var(--ui-radius-lg, 10px)', boxShadow: 'var(--ui-shadow-popup, 0 8px 28px rgba(0,0,0,.2))', font: '14px system-ui, sans-serif' });
  box.querySelector('.mu-reload')!.addEventListener('click', () => { box.remove(); reload(); });
  box.querySelector('.mu-close')!.addEventListener('click', () => box.remove());
  document.body.append(box);
}
