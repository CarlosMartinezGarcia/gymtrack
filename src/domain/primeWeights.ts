// Pesajes apuntados en Prime. DECISIONES §28.
import { alive, type BodyWeight } from './types';

export interface PrimeWeight { fecha: string; kg: number }
export const PRIME_PREFIX = 'prime-';
export const isPrimeWeight = (b: { id: string }) => b.id.startsWith(PRIME_PREFIX);

/** Prime solo guarda el día y se pesa en ayunas: se fija a las 8:00, hora local. Null si no es una fecha real. */
function measuredAt(fecha: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 8);
  return d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d.getTime() : null;
}

/** Respuesta de la función de Supabase. Null = clave incorrecta; lanza si no tiene la forma esperada. */
export function parsePrimeWeights(raw: unknown): PrimeWeight[] | null {
  if (raw === null) return null;
  if (!Array.isArray(raw)) throw new Error('Respuesta de Prime no reconocida.');
  return raw.filter((r): r is PrimeWeight => !!r && typeof r.fecha === 'string' && measuredAt(r.fecha) != null
    && typeof r.kg === 'number' && r.kg > 20 && r.kg < 400);
}

export type WeightRow = Pick<BodyWeight, 'id' | 'measuredAt' | 'weightKg'> & { deletedAt: null };

/**
 * Cambios para dejar los pesajes de Prime igual que en Prime.
 * - Los apuntados a mano en GymTrack no se tocan, y ese día no se importa el de Prime (contaría dos veces).
 * - Lo que se borra en Prime se borra aquí, salvo que Prime no devuelva nada: una lista vacía no borra el historial.
 */
export function planPrimeWeights(local: BodyWeight[], remote: PrimeWeight[]): { save: WeightRow[]; remove: string[] } {
  const day = (t: number) => new Date(t).toDateString();
  const manual = new Set(local.filter((b) => alive(b) && !isPrimeWeight(b)).map((b) => day(b.measuredAt)));
  const mine = new Map(local.filter(isPrimeWeight).map((b) => [b.id, b]));
  const wanted = new Map<string, WeightRow>();
  for (const r of remote) {
    const at = measuredAt(r.fecha)!;
    if (!manual.has(day(at))) wanted.set(PRIME_PREFIX + r.fecha, { id: PRIME_PREFIX + r.fecha, measuredAt: at, weightKg: r.kg, deletedAt: null });
  }
  const save = [...wanted.values()].filter((w) => { const b = mine.get(w.id); return !b || !alive(b) || b.weightKg !== w.weightKg; });
  const remove = remote.length ? [...mine.values()].filter((b) => alive(b) && !wanted.has(b.id)).map((b) => b.id) : [];
  return { save, remove };
}
