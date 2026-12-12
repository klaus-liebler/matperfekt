// Browser für die e2e-Tests: Chromium von Playwright, sonst (z. B. unter Windows ohne „playwright install“) Edge.
// PW_CHANNEL wählt den Browser fest (msedge, chrome, chromium).
import { chromium } from 'playwright';

export async function launch(options = {}) {
  return quiet(await start(options));
}

async function start(options) {
  const channel = process.env.PW_CHANNEL;
  if (channel) return chromium.launch({ ...options, channel });
  try { return await chromium.launch(options); }
  catch (e) {
    if (!/Executable doesn't exist|playwright install/i.test(String(e?.message))) throw e;
    return chromium.launch({ ...options, channel: 'msedge' });
  }
}

/**
 * Ohne Startfenster (ui/start-window.ts): Die Tests gehen direkt zur Oberfläche. newPage/newContext({ startWindow: true })
 * zeigt es wie beim ersten Start (test/e2e-start-window.mjs).
 */
function quiet(browser) {
  const off = () => { try { localStorage.setItem('mp.startWindow', '0'); } catch { /* about:blank */ } };
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async ({ startWindow, ...o } = {}) => { const c = await newContext(o); if (!startWindow) await c.addInitScript(off); return c; };
  browser.newPage = async (o = {}) => { const c = await browser.newContext(o), p = await c.newPage(); p.on('close', () => { c.close().catch(() => { /* Browser schließt schon */ }); }); return p; };
  return browser;
}
