// Polígono de fuerza por grupo muscular («estilo FIFA»). Ver docs/DECISIONES.md §19.
import { libraryExercise, MUSCLE_BY_ID, MUSCLE_GROUPS, type LibraryExercise } from './library';
import { epley, round2 } from './metrics';
import type { ExerciseSessionEntry } from './validity';

export type MuscleGroup = (typeof MUSCLE_GROUPS)[number];

/** Ventana de «estado actual»: mejor serie de los últimos 90 días. */
export const RADAR_WINDOW_DAYS = 90;
/** Ventana del modo volumen: kilos movidos en los últimos 28 días. */
export const VOLUME_WINDOW_DAYS = 28;

/**
 * Referencia orientativa de un nivel intermedio: 1RM estimado / peso corporal.
 * Con mancuernas, peso de UNA mancuerna. Null = no puntúa (peso corporal, asistidos, cardio, planchas…).
 */
const REF: Record<string, number> = {
  'press-pecho-maquina': 1.0, 'press-banca-barra': 1.0, 'press-banca-mancuernas': 0.4, 'press-banca-multipower': 0.95,
  'press-inclinado-mancuernas': 0.35, 'press-inclinado-maquina': 0.85,
  'contractor-pecho': 0.6, 'cruce-poleas': 0.25, 'aperturas-mancuernas': 0.2,
  'jalon-pecho': 0.85, 'jalon-agarre-estrecho': 0.85, 'jalon-maquina': 0.9,
  'remo-polea-baja': 0.85, 'remo-maquina': 0.9, 'remo-bajo-maquina': 0.9, 'remo-t-apoyo': 0.8, 'remo-mancuerna': 0.4, 'remo-barra': 0.85,
  'pullover-polea': 0.4, 'encogimientos-mancuernas': 0.5,
  'press-hombro-maquina': 0.7, 'press-hombro-mancuernas': 0.28, 'press-militar-barra': 0.65,
  'elevaciones-laterales': 0.12, 'elevaciones-laterales-polea': 0.1, 'elevaciones-frontales': 0.13,
  'contractor-inverso': 0.45, 'face-pull': 0.35, 'pajaros-mancuernas': 0.1,
  'curl-mancuernas': 0.2, 'curl-barra': 0.45, 'curl-martillo': 0.22, 'curl-maquina': 0.45, 'curl-polea': 0.4,
  'triceps-polea-cuerda': 0.4, 'triceps-polea-barra': 0.5, 'triceps-por-encima': 0.4, 'triceps-maquina': 0.6, 'press-frances': 0.4,
  'prensa': 2.5, 'sentadilla-hack': 1.5, 'sentadilla-multipower': 1.2, 'sentadilla-barra': 1.25, 'sentadilla-goblet': 0.45,
  'extension-cuadriceps': 0.8, 'curl-femoral-tumbado': 0.6, 'curl-femoral-sentado': 0.65,
  'peso-muerto-rumano': 1.2, 'peso-muerto-rumano-mancuernas': 0.5, 'peso-muerto': 1.5,
  'zancadas': 0.35, 'sentadilla-bulgara': 0.35, 'subidas-banco': 0.3,
  'hip-thrust': 1.5, 'patada-gluteo-polea': 0.3, 'aductores-maquina': 0.9, 'abductores-maquina': 0.9,
  'gemelos-de-pie': 1.5, 'gemelos-prensa': 2.0, 'gemelos-sentado': 1.0,
  'crunch-maquina': 0.6, 'crunch-polea': 0.6,
};

export function referenceRatio(libraryId?: string | null): number | null {
  return libraryId ? REF[libraryId] ?? null : null;
}

/** Grupos (sin repetir) de los músculos principales de un ejercicio de la biblioteca. */
export function groupsOf(lib: LibraryExercise): MuscleGroup[] {
  return [...new Set(lib.primary.map((m) => MUSCLE_BY_ID[m].group))];
}

export interface RadarInput { libraryId?: string | null; history: ExerciseSessionEntry[] }

export interface ExerciseLevel { libraryId: string; e1rm: number; ratio: number; level: number }
export interface GroupValue { group: MuscleGroup; value: number | null; exercises: number }

/** Nivel de un ejercicio: 100 = referencia intermedia orientativa. Tope 200. */
export function exerciseLevel(input: RadarInput, bodyKg: number, now: number): ExerciseLevel | null {
  const ref = referenceRatio(input.libraryId);
  if (ref == null || !(bodyKg > 0)) return null;
  const from = now - RADAR_WINDOW_DAYS * 86_400_000;
  let best = 0;
  for (const e of input.history) {
    if (e.session.startedAt < from) continue;
    for (const s of e.sets) best = Math.max(best, epley(s.weight ?? 0, s.reps ?? 0) ?? 0);
  }
  if (!(best > 0)) return null;
  const ratio = best / bodyKg;
  return { libraryId: input.libraryId!, e1rm: best, ratio: round2(ratio), level: Math.min(200, Math.round((ratio / ref) * 100)) };
}

/** Nivel por grupo = media de los niveles de sus ejercicios (cuenta en cada grupo de sus músculos principales). */
export function strengthByGroup(inputs: RadarInput[], bodyKg: number, now: number): GroupValue[] {
  const acc = new Map<MuscleGroup, number[]>();
  for (const i of inputs) {
    const lib = libraryExercise(i.libraryId);
    const lv = lib && exerciseLevel(i, bodyKg, now);
    if (!lib || !lv) continue;
    for (const g of groupsOf(lib)) acc.set(g, [...(acc.get(g) ?? []), lv.level]);
  }
  return MUSCLE_GROUPS.map((group) => {
    const v = acc.get(group) ?? [];
    return { group, value: v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null, exercises: v.length };
  });
}

/** Kilos movidos (peso × reps) por grupo en los últimos 28 días: principal × 1, secundario × 0,5 (como §16). */
export function volumeByGroup(inputs: RadarInput[], now: number): GroupValue[] {
  const from = now - VOLUME_WINDOW_DAYS * 86_400_000;
  const acc = new Map<MuscleGroup, number>();
  const count = new Map<MuscleGroup, number>();
  for (const i of inputs) {
    const lib = libraryExercise(i.libraryId);
    if (!lib || lib.equipment === 'cardio') continue;
    const kg = i.history.filter((e) => e.session.startedAt >= from)
      .reduce((a, e) => a + e.sets.reduce((b, s) => b + (s.weight ?? 0) * (s.reps ?? 0), 0), 0);
    if (!(kg > 0)) continue;
    const w = new Map<MuscleGroup, number>();
    for (const m of lib.secondary) w.set(MUSCLE_BY_ID[m].group, Math.max(w.get(MUSCLE_BY_ID[m].group) ?? 0, 0.5));
    for (const m of lib.primary) w.set(MUSCLE_BY_ID[m].group, 1);
    for (const [g, f] of w) { acc.set(g, (acc.get(g) ?? 0) + kg * f); count.set(g, (count.get(g) ?? 0) + 1); }
  }
  return MUSCLE_GROUPS.map((group) => ({ group, value: acc.has(group) ? Math.round(acc.get(group)!) : null, exercises: count.get(group) ?? 0 }));
}
