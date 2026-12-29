// Molestias por ejercicio. DECISIONES §25.
import { alive, type PainZone, type Session, type SessionExercise, type WorkSet } from './types';

export const PAIN_LABEL: Record<PainZone, string> = { shoulder: 'Hombro', knee: 'Rodilla', other: 'Otra' };
const PAIN_TEXT: Record<PainZone, string> = { shoulder: 'el hombro', knee: 'la rodilla', other: 'otra zona' };

/** "el hombro y la rodilla" */
export function painText(zones: PainZone[]): string {
  const t = zones.map((z) => PAIN_TEXT[z]);
  return t.length > 1 ? `${t.slice(0, -1).join(', ')} y ${t[t.length - 1]}` : t[0] ?? '';
}

export function togglePain(zones: PainZone[] | null | undefined, zone: PainZone): PainZone[] {
  const cur = zones ?? [];
  return cur.includes(zone) ? cur.filter((z) => z !== zone) : [...cur, zone];
}

/**
 * Molestias marcadas la última vez que se hizo el ejercicio (sesiones completadas).
 * Una vez sin series hechas ni molestias no cuenta: el ejercicio se saltó. Vacío si la última vez fue sin molestias.
 */
export function lastPain(exerciseId: string, sessions: Session[], sessionExercises: SessionExercise[], sets: WorkSet[]): PainZone[] {
  const rows = sessionExercises.filter((x) => alive(x) && x.exerciseId === exerciseId);
  const done = new Set(sets.filter((s) => alive(s) && s.status === 'done').map((s) => s.sessionExerciseId));
  for (const s of sessions.filter((x) => alive(x) && x.status === 'completed').sort((a, b) => b.startedAt - a.startedAt)) {
    const mine = rows.filter((x) => x.sessionId === s.id && (x.painZones?.length || done.has(x.id)));
    if (mine.length) return [...new Set(mine.flatMap((x) => x.painZones ?? []))];
  }
  return [];
}
