// Revisión de 4 semanas: peso corporal, entrenos y fuerza. DECISIONES §27.
import { avg, round2 } from './metrics';
import { alive, type BodyWeight } from './types';
import type { ExerciseSessionEntry } from './validity';

export const REVIEW_DAYS = 28;
/** Cambio mínimo para no llamarlo «se mantiene»: menos que una repetición más con la misma carga. */
export const STRENGTH_TOLERANCE = 0.02;
/** kg por semana a partir de los que se dice que el peso baja o sube. */
export const WEIGHT_TOLERANCE = 0.1;
/** Ejercicios comparables que hacen falta para dar una conclusión. */
export const MIN_COMPARABLE = 3;

export interface ReviewWindow { from: number; mid: number; to: number }

/** Últimos 28 días, partidos en dos mitades de 14. El día de hoy entra entero. */
export function reviewWindow(now: number): ReviewWindow {
  const at = (days: number) => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 1 - days); return d.getTime(); };
  return { from: at(REVIEW_DAYS), mid: at(REVIEW_DAYS / 2), to: at(0) };
}

export interface WeightReview { beforeKg: number; afterKg: number; perWeekKg: number }

/** Media de cada mitad y ritmo entre ambas. Null si alguna mitad no tiene al menos dos pesajes. */
export function weightReview(entries: BodyWeight[], w: ReviewWindow): WeightReview | null {
  const list = entries.filter((e) => alive(e) && e.measuredAt >= w.from && e.measuredAt < w.to);
  const a = list.filter((e) => e.measuredAt < w.mid), b = list.filter((e) => e.measuredAt >= w.mid);
  if (a.length < 2 || b.length < 2) return null;
  const beforeKg = avg(a.map((e) => e.weightKg)), afterKg = avg(b.map((e) => e.weightKg));
  const weeks = (avg(b.map((e) => e.measuredAt)) - avg(a.map((e) => e.measuredAt))) / (7 * 86_400_000);
  // Pesajes pegados al cambio de mitad: el ritmo por semana saldría inflado.
  if (weeks < 1) return null;
  return { beforeKg: round2(beforeKg), afterKg: round2(afterKg), perWeekKg: round2((afterKg - beforeKg) / weeks) };
}

export type StrengthState = 'up' | 'flat' | 'down' | 'unknown';

/**
 * Mejor serie del ejercicio. Solo sirve para comparar un ejercicio consigo mismo, así que, a diferencia
 * del 1RM estimado (§5), no corta en 12 repeticiones. Sin carga, cuentan las repeticiones.
 */
function bestScore(entries: ExerciseSessionEntry[], loaded: boolean): number {
  return Math.max(0, ...entries.flatMap((e) => e.sets.map((s) => (loaded ? (s.weight ?? 0) * (1 + (s.reps ?? 0) / 30) : s.reps ?? 0))));
}

export function strengthChange(history: ExerciseSessionEntry[], w: ReviewWindow): { state: StrengthState; pct: number | null } {
  const a = history.filter((e) => e.session.startedAt >= w.from && e.session.startedAt < w.mid);
  const b = history.filter((e) => e.session.startedAt >= w.mid && e.session.startedAt < w.to);
  if (!a.length || !b.length) return { state: 'unknown', pct: null };
  const hasLoad = (es: ExerciseSessionEntry[]) => es.some((e) => e.sets.some((s) => (s.weight ?? 0) > 0));
  const la = hasLoad(a), lb = hasLoad(b);
  // De peso corporal a lastre (o al revés) no hay una escala común.
  if (la !== lb) return { state: 'unknown', pct: null };
  const before = bestScore(a, la), after = bestScore(b, lb);
  if (!(before > 0)) return { state: 'unknown', pct: null };
  const change = after / before - 1;
  const state: StrengthState = change > STRENGTH_TOLERANCE ? 'up' : change < -STRENGTH_TOLERANCE ? 'down' : 'flat';
  return { state, pct: Math.round(change * 1000) / 10 };
}

export type Verdict = 'losing-kept' | 'losing-weaker' | 'steady-kept' | 'steady-weaker' | 'gaining-kept' | 'gaining-weaker';

/** Conclusión. Null si falta el peso o hay pocos ejercicios que comparar. «Se pierde fuerza» = baja más de un tercio. */
export function verdict(weight: WeightReview | null, states: StrengthState[]): Verdict | null {
  const comparable = states.filter((s) => s !== 'unknown');
  if (!weight || comparable.length < MIN_COMPARABLE) return null;
  const weaker = comparable.filter((s) => s === 'down').length > comparable.length / 3;
  const dir = weight.perWeekKg <= -WEIGHT_TOLERANCE ? 'losing' : weight.perWeekKg >= WEIGHT_TOLERANCE ? 'gaining' : 'steady';
  return `${dir}-${weaker ? 'weaker' : 'kept'}`;
}
