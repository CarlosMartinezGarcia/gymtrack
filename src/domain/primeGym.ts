// Calorías de los entrenos para Prime. DECISIONES §29.
export interface GymEntry { ini: number; fin: number; kcal: number; min: number }
export type GymDays = Record<string, GymEntry[]>;
export interface GymSource { startedAt: number; endedAt: number; estimate: { low: number; high: number; items: { minutes: number }[] } | null }

/** Día local 'AAAA-MM-DD' en que empezó el entreno. */
export function dayOf(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Entrenos agrupados por día: centro del intervalo de §15 y los minutos a los que corresponde, para que Prime pueda quitar el reposo.
 * Los días que se enviaron antes y ya no tienen entrenos van con la lista vacía, para que Prime los borre.
 */
export function gymDays(sessions: GymSource[], sentDays: string[] = []): GymDays {
  const out: GymDays = {};
  for (const day of sentDays) out[day] = [];
  for (const s of [...sessions].sort((a, b) => a.startedAt - b.startedAt)) {
    if (!s.estimate || s.estimate.high <= 0) continue;
    const minutes = s.estimate.items.reduce((a, x) => a + x.minutes, 0);
    (out[dayOf(s.startedAt)] ??= []).push({ ini: s.startedAt, fin: s.endedAt, kcal: Math.round((s.estimate.low + s.estimate.high) / 2), min: Math.round(minutes * 10) / 10 });
  }
  return out;
}
