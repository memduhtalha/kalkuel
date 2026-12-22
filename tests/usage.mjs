// Bedient Kalkül wie ein Mensch und prüft das Ergebnis. Der Entwicklungsserver muss laufen: npm run dev, dann npm run test:usage
import { open } from './drive.mjs';

const only = process.argv[2]; // zum Beispiel: npm run test:usage -- areas
const url = process.env.KALKUEL_URL ?? 'http://localhost:1420';
let failed = 0;
const check = (name, got, want) => {
  const ok = typeof want === 'function' ? want(got) : JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { failed++; console.log(`FEHLER ${name}: ${JSON.stringify(got)}${typeof want === 'function' ? '' : `, erwartet ${JSON.stringify(want)}`}`); }
};
const value = (page) => page.locator('math-field').first().evaluate((f) => f.value);
const saved = async (page) => { await page.waitForTimeout(300); return page.evaluate(() => JSON.parse(localStorage.getItem('kalkuel-v1'))); };
async function result(page, before) {
  for (let i = 0; i < 40; i++) {
    const s = await saved(page);
    if (s.entries.length > before) { const e = s.entries.at(-1); return Number(Number(e.approx?.[0]).toPrecision(8)) || (e.latex === '0' ? 0 : e.latex); }
    const err = await page.locator('.live .error').textContent({ timeout: 50 }).catch(() => null);
    if (err) return `Meldung: ${err}`;
  }
  return 'kein Ergebnis';
}

async function typed() {
  const { browser, page, press, errors } = await open({ url });
  const cases = [
    ['2^10', 1024], ['2^10+1', 1025], ['1/2+1/3', 5 / 6], ['1/2*3', 1.5], ['2^-3', 0.125], ['(1/2)+1', 1.5], ['1/(2+3)', 0.2], ['sqrt(1/4)+1', 1.5], ['1/2^2+1', 1.25], ['3/4/2', 0.375],
    ['2 1/3+1', 10 / 3], ['200+19%', 238], ['2^(1+2)+1', 9], ['sqrt((1+2)^2)', 3], ['max(3;9)', 9], ['sqrt(2)*sqrt(8)', 4], ['log(1000)', 3], ['2 1/3', 7 / 3], ['1/4', 0.25], ['abs(3-5)*2', 4],
    ['ggT(12;18)', 6], ['5!', 120], ['100+10%', 110], ['3,5*2', 7], ['sin(pi/6)', 0.5], ['ln(e)', 1], ['2*(3+4)', 14], ['sqrt((1+2)*3)', 3],
  ];
  let n = 0;
  for (const [text, want] of cases) {
    await press('clear');
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
    check(`getippt ${text}`, await result(page, n), Number(want.toPrecision(8)));
    n = (await saved(page)).entries.length;
  }
  check('getippt keine Fehler in der Konsole', errors, []);
  await browser.close();
}

async function clicked() {
  const { browser, page, press, errors } = await open({ url });
  const cases = [
    [['int', 'x', 'square', 'ok', '0', 'ok', '1'], 1 / 3], [['second', 'frac', '2', 'ok', '1', 'ok', '3'], 7 / 3], [['2', 'second', 'frac', '1', 'ok', '3'], 7 / 3],
    [['2', 'power', '1', '0', 'right', 'plus', '1'], 1025], [['log', '1', '0', '0', '0'], 3], [['6', 'divide', '4'], 1.5], [['times', '2'], 3], [['plus', '5'], 8], [['square'], 64],
    [['5', 'exp', '3'], 5000], [['second', 'square', '1', '6'], 4], [['frac', '3', 'down', '8'], 0.375], [['minus', '2'], -2],
  ];
  let n = 0;
  for (const [ids, want] of cases) {
    await press(...ids, 'equals');
    check(`geklickt ${ids.join(' ')}`, await result(page, n), Number(want.toPrecision(8)));
    const now = (await saved(page)).entries.length;
    if (now === n) await press('clear');
    n = now;
  }
  // Speichern per Maus
  await press('4', '2', 'second', 'vars');
  await page.locator('.letters button', { hasText: 'A' }).click();
  await page.waitForTimeout(400);
  check('Speichern in A', (await saved(page)).vars.A?.latex, '42');
  // Klick auf ein Kästchen
  await press('clear', 'int');
  const box = await page.locator('math-field').evaluate((f) => { const b = f.getElementInfo(2).bounds; return [b.left + b.width / 2, b.top + b.height / 2]; });
  await page.mouse.click(...box);
  await page.keyboard.type('7');
  check('Klick auf Grenze', await value(page), (v) => /\\int(_\{?7|\^\{?7|.*[_^]\{?7)/.test(v) && !v.includes('7\\,'));
  // ↑ lässt eine neue Eingabe stehen
  await press('clear');
  await page.keyboard.type('777');
  await page.keyboard.press('ArrowUp');
  check('↑ überschreibt nichts', await value(page), '777');
  // Schnelles Klicken verschluckt nichts
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  for (let round = 0; round < 3; round++) {
    await press('clear');
    for (const d of '1234567890') { const b = await page.locator(`.k[data-key="${d}"]`).boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); }
    await page.waitForTimeout(300);
    check('schnelles Klicken', await value(page), '1234567890');
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await page.waitForTimeout(400);
  check('keine Taste bleibt gedrückt', await page.locator('.down, .pressed').count(), 0);
  // 3 px über der Kappe zählt noch als sin
  await press('clear');
  const s = await page.locator('.k[data-key=sin]').boundingBox();
  await page.mouse.click(s.x + s.width / 2, s.y - 3);
  check('knapp über sin', await value(page), (v) => v.startsWith('\\sin'));
  await page.locator('.k[data-key=back]').hover();
  check('geklickt keine Fehler in der Konsole', errors, []);
  await browser.close();
}

async function areas() {
  const { browser, page, press, area, errors } = await open({ url });
  await press('mode:solve');
  await page.keyboard.type('abs(x-3)=5');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.solution');
  check('Lösen Betrag', await page.locator('.solution').count(), 2);
  await press('clear');
  await page.keyboard.type('sqrt(x)=3');
  check('= hinter der Wurzel', await value(page), (v) => /\\sqrt\{?x\}?=3/.test(v));
  await press('clear');
  await press('second', 'square', 'x');
  await page.keyboard.type('=3');
  check('= verlässt die Wurzel', await value(page), (v) => /\\sqrt\{?x\}?=3/.test(v));

  await area('base');
  const input = (name) => page.locator('.base', { hasText: name }).locator('input');
  await input('Dez').fill('300');
  check('Hex behält den alten Wert', await input('Hex').inputValue(), 'B6');
  await page.locator('.chip').click();
  await input('Dez').fill('-56');
  await page.getByRole('button', { name: '16 Bit' }).click();
  check('Vorzeichen bleibt', await input('Dez').inputValue(), '−56');
  await press('sin');
  check('sin schreibt nicht ins Zahlenfeld', await input('Dez').inputValue(), '−56');

  await area('python');
  const editor = page.locator('textarea');
  await editor.click();
  await press('clear');
  await page.waitForTimeout(100);
  check('AC leert', await editor.inputValue(), '');
  await press('undo');
  check('↶ holt das Programm zurück', await editor.inputValue(), (v) => v.includes('ggT'));
  await page.keyboard.press('Escape');
  check('Esc löscht nichts', await editor.inputValue(), (v) => v.includes('ggT'));
  await editor.fill('import time\nfor i in range(10**9):\n    print(i)\n    time.sleep(0.02)');
  await editor.press('Control+Enter');
  await page.waitForFunction(() => document.querySelector('.output pre').textContent.length > 5);
  await page.locator('.stop').click();
  await page.waitForTimeout(300);
  check('Ausgabe bleibt nach Stopp', await page.locator('.output pre').innerText(), (v) => v.startsWith('0') && v.includes('Gestoppt.'));
  await editor.fill('print(6*7)');
  await editor.press('Control+Enter');
  await page.waitForFunction(() => document.querySelector('.output pre').textContent.trim() === '42');

  await area('matrix');
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Spalten mehr' }).click();
  await page.locator('[data-at="0,4"]').fill('7');
  await page.waitForTimeout(400);
  await page.reload();
  await page.waitForSelector('[data-at="0,4"]');
  check('Matrix bleibt nach Neuladen', await page.locator('[data-at="0,4"]').inputValue(), '7');
  check('Bereiche keine Fehler in der Konsole', errors, []);
  await browser.close();
}

async function layout() {
  for (const [width, height, scale] of [[380, 620, 1], [440, 860, 1.25], [1240, 760, 1.5], [1900, 1000, 1]]) {
    const { browser, page, press } = await open({ url, width, height, scale, engine: false });
    const sizes = () => page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      const wide = [...document.querySelectorAll('.k .cap, .mode .cap')].filter((c) => c.scrollWidth > c.clientWidth + 1).map((c) => c.textContent);
      return { screen: Math.round(r('.screen').height), inside: r('.keys').bottom <= r('.face').bottom && r('.device').right <= innerWidth && r('.device').bottom <= innerHeight, wide };
    });
    const a = await sizes();
    check(`Aufteilung ${width}×${height}`, a, (s) => s.inside && !s.wide.length && s.screen > height * 0.25);
    await press('second');
    const b = await sizes();
    check(`2nd ändert die Aufteilung nicht ${width}×${height}`, [b.screen, b.wide], [a.screen, []]);
    // Jede Taste liegt auf ganzen Gerätepixeln
    const off = await page.evaluate((dpr) => [...document.querySelectorAll('.k')].map((k) => (k.getBoundingClientRect().height * dpr) % 1).filter((v) => v > 0.02 && v < 0.98).length, scale);
    check(`Tastenhöhe in ganzen Pixeln ${width}×${height}`, off, 0);
    await browser.close();
  }
}

await Promise.all([typed, clicked, areas, layout].filter((f) => !only || f.name === only).map((f) => f().catch((e) => { failed++; console.log(`ABBRUCH ${f.name}: ${String(e).split('\n').slice(0, 3).join(' ')}`); })));
console.log(failed ? `${failed} Fehler` : 'Alles in Ordnung');
process.exit(failed ? 1 : 0);
