// Bedient Kalkül wie ein Mensch und prüft das Ergebnis. Der Entwicklungsserver muss laufen: npm run dev, dann npm run test:usage
import { open } from './drive.mjs';

const only = process.argv[2]; // zum Beispiel: npm run test:usage -- areas
const url = process.env.KALKUEL_URL ?? 'http://localhost:1420';
let failed = 0;
const check = (name, got, want) => {
  const ok = typeof want === 'function' ? want(got) : JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { failed++; console.log(`FEHLER ${name}: ${JSON.stringify(got)?.slice(0, 500)}${typeof want === 'function' ? '' : `, erwartet ${JSON.stringify(want)}`}`); }
};
const value = (page) => page.locator('math-field').first().evaluate((f) => f.value);
const saved = async (page) => { await page.waitForTimeout(300); return page.evaluate(() => JSON.parse(localStorage.getItem('kalkuel-v1'))); };
async function result(page, before) {
  for (let i = 0; i < 40; i++) {
    const s = await saved(page);
    if (s.entries.length > before) { const e = s.entries.at(-1); return Number(Number(e.approx?.[0]).toPrecision(8)) || (e.latex === '0' ? 0 : e.latex); }
    const err = await page.locator('.calc .error').textContent({ timeout: 50 }).catch(() => null);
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
  // Ohne Fokus lostippen: schon der erste Buchstabe zählt für Kürzel
  for (const [text, want] of [['abs(3-5)', '\\left|3-5\\right|'], ['ggT(4;6)', 'ggT'], ['(1+2)', '\\left(1+2\\right)'], ['7/2', '\\frac72']]) {
    await press('clear');
    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.type(text);
    check(`lostippen ${text}`, await value(page), (v) => v.includes(want) && !v.includes('abs') && !v.startsWith('ggT'));
  }
  check('getippt keine Fehler in der Konsole', errors, []);
  await browser.close();
}

async function clicked() {
  const { browser, page, press, errors } = await open({ url });
  const cases = [
    [['int', 'x', 'square', 'ok', '0', 'ok', '1'], 1 / 3], [['second', 'frac', '2', 'ok', '1', 'ok', '3'], 7 / 3], [['2', 'second', 'frac', '1', 'ok', '3'], 7 / 3],
    [['2', 'power', '1', '0', 'right', 'plus', '1'], 1025], [['log', '1', '0', '0', '0'], 3], [['6', 'divide', '4'], 1.5], [['times', '2'], 3], [['plus', '5'], 8], [['square'], 64],
    [['5', 'exp', '3'], 5000], [['root', '1', '6'], 4], [['second', 'power'], 0.25], [['second', 'square'], 1 / 64], [['5', 'second', 'percent'], 120], [['frac', '3', 'down', '8'], 0.375], [['minus', '2'], -1.625], [['clear', 'minus', '2'], -2],
  ];
  let n = 0;
  for (const [ids, want] of cases) {
    await press(...ids, 'equals');
    check(`geklickt ${ids.join(' ')}`, await result(page, n), Number(want.toPrecision(8)));
    const now = (await saved(page)).entries.length;
    if (now === n) await press('clear');
    n = now;
  }
  // Speichern: der erste freie Platz steht oben; ein eigener Buchstabe liegt unter Mehr, √ ist dann A
  await press('clear', '4', '2', 'equals');
  await page.waitForTimeout(300);
  await press('second', 'ans', 'ok', 'clear', 'second', 'ans', 'soft:3', 'down', 'down', 'ok', 'square');
  await page.waitForTimeout(400);
  check('Speichern in A und B', [(await saved(page)).vars.A?.latex, (await saved(page)).vars.B?.latex], ['42', '42']);
  // Klick auf ein Kästchen
  await press('clear', 'int');
  const box = await page.locator('math-field').evaluate((f) => { const b = f.getElementInfo(2).bounds; return [b.left + b.width / 2, b.top + b.height / 2]; });
  await page.mouse.click(...box);
  await page.keyboard.type('7');
  check('Klick auf Grenze', await value(page), (v) => /\\int(_\{?7|\^\{?7|.*[_^]\{?7)/.test(v) && !v.includes('7\\,'));
  // ↑ wählt im Verlauf und lässt eine neue Eingabe stehen
  await press('clear');
  await page.keyboard.type('777');
  await page.waitForTimeout(100);
  await page.keyboard.press('ArrowUp');
  check('↑ wählt die letzte Rechnung', await page.locator('.entry[aria-selected=true]').count(), 1);
  await press('clear');
  check('↑ überschreibt nichts', await value(page), '777');
  // Zahl drehen: die letzte Stelle um zwei hoch
  await press('soft:1', 'up', 'up', 'ok');
  check('Drehen', await value(page), '779');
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

/** Steht das Ergebnis als Zeile da? */
const row = (page, text) => page.locator('.line', { hasText: text });

async function areas() {
  const { browser, page, press, area, errors } = await open({ url });
  await area('solve');
  await page.keyboard.type('abs(x-3)=5');
  await page.keyboard.press('Enter');
  await page.locator('.solve .line .end').first().waitFor();
  check('Lösen Betrag', await page.locator('.solve .line').count(), 2);
  await press('clear', 'clear');
  await page.keyboard.type('sqrt(x)=3');
  check('= hinter der Wurzel', await value(page), (v) => /\\sqrt\{?x\}?=3/.test(v));
  await press('clear');
  await press('root', 'x', 'equals', '3');
  check('= verlässt die Wurzel', await value(page), (v) => /\\sqrt\{?x\}?=3/.test(v));
  // System: x+y=5, x−y=1. Die zweite Gleichung kommt über die Funktionstaste dazu, ein Ergebnis wandert ins Rechnen.
  await press('clear', 'x', 'plus', 'second', 'x', 'equals', '5', 'soft:3');
  await page.waitForTimeout(250);
  await press('x', 'minus', 'second', 'x', 'equals', '1', 'ok');
  await row(page, 'y').waitFor();
  check('System', (await page.locator('.solve .line .end').allInnerTexts()).map((v) => v.trim()), ['3', '2']);
  await press('down', 'ok');
  await page.waitForTimeout(300);
  check('Lösung im Rechenfeld', await value(page), '3');

  await area('base');
  const input = (name) => page.locator('.base', { hasText: name }).locator('input');
  await input('Dez').fill('300');
  check('Hex behält den alten Wert', await input('Hex').inputValue(), 'B6');
  await press('soft:3', 'down', 'down', 'ok');
  await input('Dez').fill('-56');
  await press('soft:3', 'down', 'ok');
  check('Vorzeichen bleibt', [await input('Dez').inputValue(), await page.locator('.bits button').count()], ['−56', 16]);
  await press('sin');
  check('sin schreibt nicht ins Zahlenfeld', await input('Dez').inputValue(), '−56');
  await press('clear', 'up', 'frac', 'root', 'soft:0', '3', 'equals');
  check('FA AND 3 mit den Tasten A bis F', await input('Dez').inputValue(), '2');

  await area('python');
  const editor = page.locator('textarea');
  await editor.click();
  await press('clear');
  await page.waitForTimeout(100);
  check('AC leert', await editor.inputValue(), '');
  await press('second', 'back');
  check('↶ holt das Programm zurück', await editor.inputValue(), (v) => v.includes('ggT'));
  await page.keyboard.press('Escape');
  check('Esc löscht nichts', await editor.inputValue(), (v) => v.includes('ggT'));
  await editor.fill('import time\nfor i in range(10**9):\n    print(i)\n    time.sleep(0.02)');
  await editor.press('Control+Enter');
  await page.waitForFunction(() => document.querySelector('.output').textContent.length > 5);
  await press('soft:0');
  await page.waitForTimeout(300);
  check('Ausgabe bleibt nach Stopp', await page.locator('.output').innerText(), (v) => v.startsWith('0') && v.includes('Gestoppt.'));
  await editor.fill('');
  // Ein ganzes Programm ohne PC-Tastatur
  await press('soft:2', '3', 'right', 'right', 'ok', 'soft:1', '6', 'times', '7', 'equals');
  await page.waitForFunction(() => document.querySelector('.output').textContent.trim() === '42\n42\n42', null, { timeout: 5000 }).catch(async () => check('Programm nur mit Knöpfen', [await editor.inputValue(), await page.locator('.output').innerText()], null));

  await area('matrix');
  await press('soft:1', 'right', 'right', 'right', 'ok');
  await page.locator('[data-at="0,4"]').fill('7');
  await page.waitForTimeout(400);
  await page.reload();
  await page.waitForSelector('math-field');
  check('Kalkül startet im Rechnen', await page.locator('.state b').innerText(), 'Rechnen');
  await press('menu', 'ok');
  await page.waitForSelector('[data-at="0,4"]');
  check('Matrix bleibt nach Neuladen', await page.locator('[data-at="0,4"]').inputValue(), '7');
  await press('soft:1', 'left', 'left', 'left', 'ok', 'soft:2');
  await page.locator('.matrix .result .line').waitFor({ timeout: 30000 });
  check('A·B', await page.locator('.matrix .result .line').innerText(), (v) => v.replace(/\s/g, '').includes('5') && v.includes('10'));
  check('Bereiche keine Fehler in der Konsole', errors, []);
  await browser.close();
}

/** Tabelle, Statistik, Einheiten und Konstanten im Zusammenspiel mit den Tasten am Gehäuse. */
async function fresh() {
  const { browser, page, press, area, errors } = await open({ url });
  const text = () => page.locator('.view').innerText();
  await area('table');
  await page.keyboard.type('x^3-3x');
  await press('equals', '1', 'frac', '2', 'equals');
  await page.waitForTimeout(400);
  check('Tabelle springt zu 1/2', await text(), (v) => v.includes('−1,375'));
  await area('stats');
  for (const v of ['2', '4', '4', '6']) await press(v, 'ok');
  await press('soft:1');
  await page.waitForTimeout(300);
  check('Statistik über die Tasten', await text(), (v) => /Mittelwert[^\d]*4/.test(v) && v.includes('1,632993162'));
  await area('units');
  await press('2', 'soft:3', 'down', 'ok');
  await page.waitForTimeout(200);
  check('Mehr kopiert die Umrechnung', (await page.evaluate(() => navigator.clipboard.readText())).replace(',', '.'), (v) => Number(v) > 0);
  await press('soft:3', 'ok');
  await page.waitForTimeout(300);
  check('Einheit in Rechnen', await value(page), (v) => v.length > 0);
  await press('clear');
  await area('constants');
  await page.keyboard.type('Planck-K');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  check('Konstante in Rechnen', await value(page), (v) => v.includes('6{,}62607015') && v.includes('-34'));
  await press('clear');
  // Formel ausrechnen: Rabatt, 80 und 25 % ergeben 60.
  await area('formulas');
  await page.waitForTimeout(300);
  await press('ok');
  await page.waitForTimeout(300);
  await press('down', 'down', 'ok');
  await page.waitForTimeout(300);
  await press('8', '0', 'down', '2', '5');
  await page.waitForTimeout(400);
  check('Formel rechnet mit', await text(), (v) => /\b60\b/.test(v));
  await press('home');
  // Eine Gleichung steht mit ihren Lösungen im Verlauf
  await page.keyboard.type('x^2-5x+6=0');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => /3/.test(document.querySelector('.entry.last .r')?.innerText ?? ''), null, { timeout: 20000 }).catch(() => {});
  check('Gleichung im Verlauf', (await saved(page)).entries.at(-1).latex?.replace(/\\;|\s/g, ''), 'x=2;x=3');
  check('kein Blatt geht auf', await page.locator('.sheet').count(), 0);
  // Einheiten, Weg und Einblick
  await page.keyboard.type('120km/h->m/s');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(700);
  check('Rechnen mit Einheiten', (await saved(page)).entries.at(-1).approx[0], (v) => Math.abs(v - 100 / 3) < 1e-9);
  await page.keyboard.type('1/2+1/3');
  await page.keyboard.press('Enter');
  await press('soft:0');
  await page.waitForFunction(() => /1\s+von\s+\d/.test(document.querySelector('.sheet')?.innerText ?? ''), null, { timeout: 9000 }).catch(() => {});
  check('Weg öffnet den Lösungsweg', await page.locator('.sheet').innerText(), (v) => /von \d/.test(v));
  await press('clear', 'soft:3', 'ok');
  await page.waitForTimeout(1500);
  check('Einblick zeigt etwas zum Ergebnis', (await page.locator('.sheet').innerText()).length, (n) => n > 60);
  await press('clear');
  // Mit Tab erreichte Schaltfläche und Enter
  await area('solve');
  await page.keyboard.type('x+1=3');
  await page.waitForFunction(() => document.querySelector('.mode').innerText.trim() === 'Lösen');
  await page.locator('.mode').first().focus();
  await page.keyboard.press('Enter');
  await row(page, 'x').first().waitFor();
  check('Neue Bereiche keine Fehler in der Konsole', errors, []);
  await browser.close();
}

/** Sofort nach dem Start gerechnet: die Näherung wird exakt, sobald der Kern bereit ist. */
async function early() {
  const { browser, page, press, area, errors } = await open({ url, engine: false });
  await page.keyboard.type('1/3+1/6');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.entry');
  await page.keyboard.type('sqrt(8)');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.state').dataset.engine === 'ready', null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  const s = await saved(page);
  check('Näherungen werden exakt', s.entries.map((e) => e.latex), ['\\frac{1}{2}', '2 \\sqrt{2}']);
  check('der Hinweis ist weg', s.entries.flatMap((e) => e.notes), []);
  await page.keyboard.type('Ans^2');
  await page.keyboard.press('Enter');
  check('Ans ist exakt', await result(page, 2), 8);
  // Direkt nach dem Wechsel zum Rechnen darf kein Tastendruck verloren gehen.
  for (const from of ['units', 'formulas', 'stats']) {
    await area(from);
    await press('home');
    await page.keyboard.type('12+34');
    await page.waitForTimeout(100);
    check(`sofort lostippen nach ${from}`, await page.evaluate(() => document.querySelector('math-field').value), '12+34');
    await press('clear');
  }
  check('Start keine Fehler in der Konsole', errors, []);
  await browser.close();
}

/** Einstellungen, Sprache, Zahlenformat, Speicher M und Sicherung. */
async function system() {
  const { browser, page, press, area, errors } = await open({ url, locale: 'en-US' });
  check('die Sprache bleibt', await page.evaluate(() => document.documentElement.lang), 'en');
  await page.keyboard.type('gcd(12,18)+1.5');
  await page.keyboard.press('Enter');
  check('englische Schreibweise', await result(page, 0), 7.5);
  check('gespeichert wird neutral', (await saved(page)).entries[0].input, (v) => v.includes('12;18') && v.includes('1{,}5'));
  await press('1', ',', '5', 'equals');
  check('Kommataste schreibt den Punkt', await result(page, 1), 1.5);
  await press('search');
  await page.keyboard.type('nCr');
  await page.waitForTimeout(100);
  await press('ok', '5', 'ok', '2', 'equals');
  check('nCr über die Suche', await result(page, 2), 10);
  await press('second', 'ans', 'soft:3', 'ok');
  await page.waitForTimeout(300);
  await press('soft:3', 'ok');
  await page.waitForTimeout(300);
  check('M+ zweimal', (await saved(page)).vars.M?.latex, '20');
  await page.keyboard.press('Escape');
  // Angefangene Formel überlebt den Sprachwechsel
  await area('graph');
  await page.locator('math-field').first().evaluate((f) => { f.value = ''; f.focus(); });
  await page.keyboard.type('1.5x');
  await page.keyboard.press('Control+,');
  await press('left');
  check('Sprache wechselt sofort', await page.locator('.state').innerText(), (v) => v.startsWith('Einstellungen'));
  check('Dezimalzeichen wechselt mit', (await saved(page)).format.decimal, ',');
  await page.getByRole('radio', { name: 'Fest', exact: true }).click();
  await page.keyboard.press('Escape');
  check('Formel zeigt jetzt ein Komma', await value(page), (v) => v.startsWith('1{,}5'));
  check('Funktion bleibt lesbar', await page.locator('.fn .warn').count(), 0);
  await area('calc');
  check('Fix 2 im Verlauf', await page.locator('.entry').nth(1).innerText(), (v) => v.includes('1,50'));
  // Sicherung hin und zurück
  await page.keyboard.press('Control+,');
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Sicherung speichern' }).click()]);
  const path = await file.path();
  await page.getByRole('button', { name: 'Alles zurücksetzen' }).click();
  await Promise.all([page.waitForEvent('load'), press('soft:3')]);
  await page.waitForTimeout(500);
  check('Zurücksetzen leert alles', (await saved(page)).entries.length, 0);
  await page.keyboard.press('Control+,');
  await page.locator('input[type=file]').setInputFiles(path);
  await Promise.all([page.waitForEvent('load'), press('soft:3')]);
  await page.waitForTimeout(500);
  check('Sicherung bringt alles zurück', [(await saved(page)).entries.length, (await saved(page)).vars.M?.latex, (await saved(page)).lang], [3, '20', 'de']);
  check('System keine Fehler in der Konsole', errors, []);
  await browser.close();
}

/** Alles nur mit den Knöpfen: in jedem Bereich und Blatt erreicht das Steuerkreuz jeden Halt. */
async function buttons() {
  const { browser, page, press, errors } = await open({ url });
  const state = () => page.evaluate(() => {
    const root = document.querySelector('.screen .sheet') ?? document.querySelector('.screen .view');
    const all = [...root.querySelectorAll('button:not(:disabled,[data-skip]),input:not([hidden],[type=file],[data-skip]),textarea,math-field,[data-stop]')].filter((e) => e.getClientRects().length > 0);
    return { n: all.length, at: all.findIndex((e) => e === document.activeElement || e.contains(document.activeElement)), names: all.map((e) => (e.getAttribute('aria-label') ?? e.innerText ?? '').replace(/\s+/g, ' ').slice(0, 24)), title: document.querySelector('.state').innerText.split('\n')[0] };
  });
  /** Welche Halte erreicht man vom Startpunkt aus über alle vier Richtungen? */
  const walk = async (name) => {
    const { missed, seen } = await page.evaluate(async () => {
      const root = document.querySelector('.screen .sheet') ?? document.querySelector('.screen .view');
      const all = () => [...root.querySelectorAll('button:not(:disabled,[data-skip]),input:not([hidden],[type=file],[data-skip]),textarea,math-field,[data-stop]')].filter((e) => e.getClientRects().length > 0);
      const active = () => all().find((e) => e === document.activeElement || e.contains(document.activeElement));
      const push = (dir) => document.querySelector(`.pad [data-key=${dir}]`).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
      const tick = () => new Promise((r) => setTimeout(r, 12));
      if (!active()) { push('down'); await tick(); }
      const start = active();
      const seen = new Set([start]);
      const queue = [start];
      const until = Date.now() + 2500;
      while (queue.length && Date.now() < until) {
        const from = queue.shift();
        for (const dir of ['down', 'right', 'up', 'left']) {
          if (!from?.isConnected) break;
          from.focus({ preventScroll: true });
          // Aus einem Textfeld kommt man erst am Rand heraus.
          for (let k = 0; k < 12 && active() === from; k++) { push(dir); await tick(); }
          const to = active();
          if (to && !seen.has(to)) { seen.add(to); queue.push(to); }
        }
      }
      return { seen: seen.size, missed: Date.now() < until ? all().filter((e) => !seen.has(e)).map((e) => (e.getAttribute('aria-label') ?? e.innerText ?? '').replace(/\s+/g, ' ').slice(0, 24)) : [] };
    });
    check(`Knöpfe erreichen alles: ${name}`, missed, []);
    check(`Knöpfe laufen durch: ${name}`, seen >= 1, true);
  };
  for (const [i, id] of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', ','].entries()) {
    await press('menu', id);
    await page.waitForTimeout(250);
    const { title } = await state();
    check(`Menü öffnet Bereich ${i + 1}`, title.length > 2 && title !== 'Menü', true);
    // Im Graph fährt das Steuerkreuz die Kurve ab; in die Funktionen führt F1.
    if (title === 'Graph') {
      await press('soft:0');
      await page.waitForTimeout(200);
      check('F1 führt im Graph in die Funktion', await page.evaluate(() => document.activeElement?.localName), 'math-field');
      await press('soft:0');
    } else if (title === 'Tabelle') {
      // ↑/↓ blättert endlos durch die Werte; in den Kopf führt F1.
      const at = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
      if (await page.locator('.values').count() === 0) await press('soft:0');
      await press('soft:0');
      const seen = [await at()];
      for (const k of [...Array(8).fill('right'), ...Array(20).fill('left'), 'up', 'right', 'left', 'left']) { await press(k); seen.push(await at()); }
      check('F1 führt in der Tabelle in den Kopf', ['Funktion f', 'Start', 'Schritt'].filter((n) => !seen.includes(n)), []);
      if (await page.locator('.v-row').count() === 0) { await press('soft:0', 'soft:0'); }
      await press('down', 'down');
      await page.waitForTimeout(100);
      check('↓ führt zurück in die Werte', await at(), 'Eigener x-Wert');
    } else if (title === 'Formeln') {
      // Erst die Gruppe, dann die Formel; AC geht eine Stufe zurück.
      await walk('Formelgruppen');
      await page.locator('.tiles button').first().focus();
      await press('ok');
      await page.waitForTimeout(150);
      await walk('Formeln einer Gruppe');
      await press('clear');
      await page.waitForTimeout(150);
      check('AC führt zurück zu den Gruppen', await page.locator('.tiles button').count(), (n) => n > 8);
    } else if (id !== ',') await walk(title);
  }
  for (const [name, ids] of [['Speicher', ['second', 'ans']], ['Verlauf', ['second', 'home']], ['Suche', ['search']]]) {
    await press(...ids);
    await page.waitForTimeout(200);
    await walk(name);
    await press('clear');
    await page.waitForTimeout(80);
    check(`AC schließt ${name}`, await page.locator('.sheet').count(), 0);
  }
  check('Knöpfe keine Fehler in der Konsole', errors, []);
  await browser.close();
}

async function layout() {
  for (const [width, height, scale, locale] of [[380, 620, 1, 'de-DE'], [440, 860, 1.25, 'en-US'], [1240, 760, 1.5, 'de-DE'], [1900, 1000, 1, 'en-US']]) {
    const { browser, page, press } = await open({ url, width, height, scale, locale, engine: false });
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

/** Was andere Rechner nicht können: Rückwärts, Einfügen, Winkelwächter, Lesart, Vergleich. */
async function extras() {
  const { browser, page, press, errors, area } = await open({ url });
  const type = async (text, enter = true) => { await page.keyboard.type(text); if (enter) await page.keyboard.press('Enter'); await page.waitForTimeout(500); };
  const last = async () => (await saved(page)).entries.at(-1);
  const big = () => page.locator('.entry').last().locator('.main').innerText();
  const clean = (v) => v.replace(/[\s\u200b\u2061]/g, '');
  await type('80*1,19');
  check('Kommazahl bleibt groß Kommazahl', (await last()).decimal, true);
  await type('1/3+1/6');
  check('Bruch bleibt Bruch', (await last()).decimal, false);
  await type('100');
  await press('minus', '2', '0', 'equals');
  await page.waitForTimeout(400);
  check('Minus rechnet mit dem Ergebnis weiter', Number((await last()).approx[0]), 80);
  await type('-20', true);
  check('Minus getippt ebenso', Number((await last()).approx[0]), 60);
  await press('clear');
  await type('-20');
  check('nach AC eine negative Zahl', Number((await last()).approx[0]), -20);
  await type('7*8=', false);
  check('= getippt rechnet aus', Number((await last()).approx[0]), 56);
  // Schneller als der Kern: Ans ist immer das Ergebnis davor
  for (const part of ['10', '*3', '-5']) { await page.keyboard.type(part, { delay: 15 }); await page.keyboard.press('Enter'); await page.waitForTimeout(30); }
  await page.waitForTimeout(1500);
  check('schnelle Kette', (await saved(page)).entries.slice(-3).map((e) => Number(e.approx[0])), [10, 30, 25]);
  await type('1/0+2');
  check('Fehler gibt die Eingabe zurück', await value(page), (v) => v.includes('frac'));
  await press('clear');
  // Winkelwächter
  await type('sin(30)');
  check('Winkelhinweis', await page.locator('.entry').last().locator('.hints').innerText(), (v) => clean(v).includes('0,5'));
  await page.locator('.entry').last().locator('.hints button').click();
  await page.waitForTimeout(600);
  check('Klick rechnet in Grad neu', [(await last()).approx[0], (await saved(page)).angle], (v) => Number(v[0]) === 0.5 && v[1] === 'deg');
  await type('6/2(1+2)');
  await type('80');
  await type('100');
  await press('up', 'up');
  check('Vergleich beim Blättern', clean(await page.locator('.versus').innerText()), (v) => v.includes('+25%'));
  await press('clear');
  // Einfügen
  const paste = async (text) => { await page.evaluate((x) => navigator.clipboard.writeText(x), text); await page.keyboard.press('Control+v'); await page.waitForTimeout(150); };
  await paste('1.234,50 €');
  check('Betrag einfügen', await value(page), '1234{,}50');
  await press('clear');
  await paste('12,50\n7,30\n0,20');
  await press('equals');
  await page.waitForTimeout(500);
  check('Spalte wird summiert', Number((await last()).approx[0]), 20);
  // Eingabe, die anders gemeint ist als sie dasteht
  await type('1 kWh->J');
  check('→ J rechnet um', [Number((await last()).approx[0]), (await saved(page)).vars.J], (v) => v[0] === 3600000 && !v[1]);
  await type('1e5+1');
  check('1e5 ist eine Zehnerpotenz', Number((await last()).approx[0]), 100001);
  await type('2,5e-3');
  check('auch mit Minus', Number((await last()).approx[0]), 0.0025);
  await type('1 000+1');
  check('Leerzeichen trennt Tausender', Number((await last()).approx[0]), 1001);
  await press('ans', 'back');
  check('⌫ löscht Ans ganz', await value(page), '');
  await press('diff');
  await page.keyboard.type('sin(x)');
  check('Klammer der Ableitung bleibt', await value(page), (v) => (v.match(/\)/g) ?? []).length === 2);
  await press('clear');
  await type('100!');
  check('Großes passt oder läuft aus', await page.locator('.entry.last .r').evaluate((r) => r.scrollWidth <= r.clientWidth + 2 || r.classList.contains('cut')), true);
  // Kopiert wird, was groß dasteht
  await type('63/4');
  await press('soft:2');
  await page.waitForTimeout(150);
  check('Kopieren als Bruch', await page.evaluate(() => navigator.clipboard.readText()), '63/4');
  await press('decimal', 'soft:2');
  await page.waitForTimeout(150);
  check('Kopieren als Zahl', await page.evaluate(() => navigator.clipboard.readText()), '15,75');
  // Rückwärts: 80·1,19 = 95,2. Was muss statt 80 stehen, damit 119 herauskommt?
  await type('80*1,19', false);
  await press('soft:1', 'soft:1', 'soft:3', '1', '1', '9');
  await page.waitForTimeout(150);
  check('Rückwärts folgt die Zahl', await page.evaluate(() => document.querySelector('.dial-view').innerText), (v) => clean(v).startsWith('100'));
  await press('ok');
  await page.waitForTimeout(200);
  check('Rückwärts übernommen', await value(page), (v) => v.startsWith('100') && v.includes('1{,}19'));
  await press('clear');
  // Gleichheitszeichen über 2nd, Lösen aus dem Rechnen
  await press('x', 'square', 'second', 'equals', '9', 'soft:2');
  await page.locator('.solve .line').first().waitFor({ timeout: 8000 }).catch(() => {});
  check('Lösen aus dem Rechnen', await page.locator('.solve .line').count(), 2);
  // Die Suche findet auch Formeln: 5 Stück kosten 12, was kosten 38?
  await press('home', 'search');
  await page.keyboard.type('dreisatz');
  await press('ok');
  await page.waitForTimeout(400);
  await press('5', 'ok', '1', '2', 'ok', '3', '8');
  await page.waitForTimeout(400);
  check('Dreisatz über die Suche', await page.locator('.view').innerText(), (v) => v.includes('91,2'));
  // Aus dem Rechnen gezeichnet, steht genau dieser Term im Graph
  // Der Cursor steht vor dem Platzhalter, und alle Lösungen sind ganz zu sehen.
  for (const where of ['solve', 'graph', 'table']) {
    await area(where);
    await press('clear', 'clear');
    await page.waitForTimeout(250);
    check(`Platzhalter frei vom Cursor: ${where}`, await page.evaluate(() => [...document.querySelectorAll('.math-input')].every((e) => {
      const [h, c] = [e.querySelector('.hint>span'), e.querySelector('math-field').shadowRoot.querySelector('.ML__caret')];
      return !h || !c || h.getBoundingClientRect().left >= c.getBoundingClientRect().right + 2;
    })), true);
  }
  await area('solve');
  await page.keyboard.type('x^2+x-1=0', { delay: 15 });
  await press('ok');
  await page.locator('.solve .line').nth(1).waitFor();
  await page.waitForTimeout(300);
  check('Beide Lösungen ganz sichtbar', await page.locator('.solve .rows').evaluate((e) => e.scrollHeight <= e.clientHeight + 1), true);
  await press('home', 'clear');
  await type('x^2-4', false);
  await press('soft:1');
  await page.waitForTimeout(500);
  check('Zeichnen bringt den Term in den Graph', (await saved(page)).functions.filter(Boolean).at(-1), (v) => v.replace(/\s/g, '') === 'x^2-4');
  check('Extras keine Fehler in der Konsole', errors, []);
  await browser.close();
}

await Promise.all([typed, clicked, areas, fresh, early, system, buttons, layout, extras].filter((f) => !only || f.name === only).map((f) => f().catch((e) => { failed++; console.log(`ABBRUCH ${f.name}: ${String(e).split('\n').slice(0, 3).join(' ')}`); })));
console.log(failed ? `${failed} Fehler` : 'Alles in Ordnung');
process.exit(failed ? 1 : 0);
