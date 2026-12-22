import type { MathfieldElement } from 'mathlive';
import { focusNow } from './field';

export type Dir = 'left' | 'right' | 'up' | 'down';
export interface Box { left: number; right: number; top: number; bottom: number }

const gap = (a0: number, a1: number, b0: number, b1: number) => Math.max(b0 - a1, a0 - b1, 0);

/** Der nächste Kasten in einer Richtung. Links und rechts bleiben in der Zeile. −1: da ist nichts. */
export function nearest(dir: Dir, from: Box, boxes: Box[]): number {
  const flat = dir === 'left' || dir === 'right';
  const middle = (b: Box) => (flat ? b.top + b.bottom : b.left + b.right) / 2;
  let best = -1;
  let least = Infinity;
  boxes.forEach((b, i) => {
    const ahead = { left: from.left - b.right, right: b.left - from.right, up: from.top - b.bottom, down: b.top - from.bottom }[dir];
    if (ahead < -3) return;
    const aside = flat ? gap(from.top, from.bottom, b.top, b.bottom) : gap(from.left, from.right, b.left, b.right);
    if (flat && gap(from.top + 3, from.bottom - 3, b.top, b.bottom) > 0) return;
    const score = ahead + aside * 2 + Math.abs(middle(b) - middle(from)) * 0.05;
    if (score < least) [best, least] = [i, score];
  });
  return best;
}

const STOPS = 'button:not(:disabled,[data-skip]),input:not([hidden],[type=file],[data-skip]),textarea,math-field,[data-stop]';
const root = () => document.querySelector<HTMLElement>('.screen .sheet') ?? document.querySelector<HTMLElement>('.screen .view');
/** Alles, was das Steuerkreuz im offenen Bild erreicht. */
export const stops = (within = root()) => [...(within?.querySelectorAll<HTMLElement>(STOPS) ?? [])].filter((e) => e.getClientRects().length > 0);
export const active = () => stops().find((e) => e === document.activeElement || e.contains(document.activeElement)) ?? null;

export function focusStop(el: HTMLElement): void {
  if (el.localName === 'math-field') focusNow(el as MathfieldElement);
  else el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/**
 * Bewegt den Cursor im offenen Bild. Vorher darf das Element selbst: Es bekommt das Ereignis `nav`
 * (detail = Richtung) und behält die Taste mit preventDefault. false: in dieser Richtung ist nichts.
 */
export function moveFocus(dir: Dir): boolean {
  const all = stops();
  const at = active();
  if (at && !at.dispatchEvent(new CustomEvent('nav', { detail: dir, bubbles: true, cancelable: true }))) return true;
  if (!at) {
    const first = all.find((e) => e.getAttribute('aria-current') === 'true') ?? all[0];
    if (first) focusStop(first);
    return !!first;
  }
  const rest = all.filter((e) => e !== at);
  const i = nearest(dir, at.getBoundingClientRect(), rest.map((e) => e.getBoundingClientRect()));
  if (i < 0) return false;
  focusStop(rest[i]!);
  return true;
}

/** OK auf einer Schaltfläche löst sie aus. false: der Cursor steht auf keiner. */
export function activate(): boolean {
  const at = active();
  if (!at || at.matches('input,textarea,math-field')) return false;
  at.click();
  return true;
}
