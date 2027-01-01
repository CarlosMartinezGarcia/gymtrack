// Entrenos por semana frente al objetivo. DECISIONES §26.
import { weekStart } from './bodyweight';
import { parseStartDate } from './startDate';

export const DEFAULT_WEEKLY_GOAL = 4;
/** Una semana floja admite un entreno menos que el objetivo. */
export const weeklyMin = (goal: number) => Math.max(1, goal - 1);

/** current = semana en curso sin objetivo cumplido: todavía no se juzga. */
export type WeekState = 'goal' | 'min' | 'below' | 'current';
export interface WeekAdherence { weekStart: number; count: number; days: boolean[]; state: WeekState }

const addDays = (t: number, n: number) => { const d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); };

/**
 * Últimas `n` semanas (lunes a domingo), de la más antigua a la actual.
 * No incluye las semanas anteriores al primer entreno ni la semana partida por la fecha de inicio,
 * salvo que sea la actual.
 */
export function weeklyAdherence(dates: number[], now: number, goal: number, startDate?: string | null, n = 8): WeekAdherence[] {
  const current = weekStart(now);
  const limit = parseStartDate(startDate);
  const first = dates.length ? weekStart(Math.min(...dates)) : current;
  const out: WeekAdherence[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const from = addDays(current, -7 * i), to = addDays(from, 7);
    if (from !== current && (from < first || (limit != null && from < limit))) continue;
    const inWeek = dates.filter((d) => d >= from && d < to);
    const days = Array.from({ length: 7 }, (_, k) => inWeek.some((d) => d >= addDays(from, k) && d < addDays(from, k + 1)));
    const count = inWeek.length;
    const state: WeekState = count >= goal ? 'goal' : from === current ? 'current' : count >= weeklyMin(goal) ? 'min' : 'below';
    out.push({ weekStart: from, count, days, state });
  }
  return out;
}
