// Startet Kalkül in einem eigenen, unsichtbaren Edge. Der Entwicklungsserver muss laufen (npm run dev).
import { chromium } from '@playwright/test';

export async function open({ width = 480, height = 900, scale = 1, url = 'http://localhost:1420', engine = true, locale = 'de-DE', welcome = false } = {}) {
  const browser = await chromium.launch({ channel: 'msedge' });
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, locale, permissions: ['clipboard-read', 'clipboard-write'] });
  if (!welcome) await context.addInitScript(() => localStorage.setItem('kalkuel.welcome', 'true'));
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(url);
  await page.waitForSelector('math-field').catch((e) => { throw new Error(`Oberfläche fehlt: ${errors.join(' | ') || e.message}`); });
  if (engine) await page.waitForFunction(() => { const s = document.querySelector('.state'); return s?.dataset.engine ? s.dataset.engine !== 'loading' : !s?.textContent.includes('lädt'); }, null, { timeout: 30000 });
  /** Klickt Tasten des Rechners nach ihrer Kennung aus src/ui/keys.ts, zum Beispiel 'sin', '7', 'equals', 'soft:0' für F1. */
  const press = async (...ids) => {
    for (const id of ids) {
      const key = page.locator(`.k[data-key="${id}"], .mode[data-key="${id}"], .pad [data-key="${id}"]`).first();
      // Die Richtungen des Steuerkreuzes sind Viertelkreise um OK herum.
      const side = { up: [0.5, 0.15], down: [0.5, 0.85], left: [0.15, 0.5], right: [0.85, 0.5] }[id];
      const box = side && (await key.boundingBox());
      await key.click(box ? { position: { x: box.width * side[0], y: box.height * side[1] } } : {});
    }
  };
  const screen = () => page.locator('.screen').innerText();
  /** Öffnet einen Bereich, zum Beispiel 'stats'. Kennungen stehen in src/ui/areas.ts. */
  const area = async (id) => {
    const order = ['calc', 'graph', 'solve', 'table', 'stats', 'units', 'constants', 'formulas', 'matrix', 'base', 'python'];
    if (id === 'python') { await press('menu'); await page.keyboard.press(','); } else await page.keyboard.press(`Control+${(order.indexOf(id) + 1) % 10}`);
    await page.waitForTimeout(80);
  };
  return { browser, page, press, area, screen, errors };
}
