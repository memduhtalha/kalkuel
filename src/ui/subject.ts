import { signal } from '@preact/signals';
import type { Expr } from '../core/ast';
import type { Angle, Env } from '../core/fast';

/** Worüber die Blätter „Lösungsweg“ und „Einblick“ gerade sprechen. */
export interface Subject {
  /** Eingabe in Speicherform (siehe `canonical`), so wie sie im Verlauf steht. */
  latex: string;
  expr: Expr;
  /** Gesetzt bei einer Gleichung: linke und rechte Seite. `expr` ist dann links minus rechts. */
  sides?: [Expr, Expr];
  /** Variablen und Ans zum Zeitpunkt der Rechnung. */
  env: Env;
  angle: Angle;
}
export const subject = signal<Subject | null>(null);
