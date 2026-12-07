// Browser für die e2e-Tests: Chromium von Playwright, sonst (z. B. unter Windows ohne „playwright install“) Edge.
// PW_CHANNEL wählt den Browser fest (msedge, chrome, chromium).
import { chromium } from 'playwright';

export async function launch(options = {}) {
  const channel = process.env.PW_CHANNEL;
  if (channel) return chromium.launch({ ...options, channel });
  try { return await chromium.launch(options); }
  catch (e) {
    if (!/Executable doesn't exist|playwright install/i.test(String(e?.message))) throw e;
    return chromium.launch({ ...options, channel: 'msedge' });
  }
}
