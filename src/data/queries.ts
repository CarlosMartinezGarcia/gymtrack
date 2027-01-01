// Consultas derivadas. Todo se recalcula desde los datos originales.
import { all, get } from './store';
import { alive, DEFAULT_PROGRESSION, type Exercise, type ExerciseTargets, type PainZone, type Profile, type RoutineExercise, type Session, type SessionExercise, type WorkSet } from '../domain/types';
import { exerciseHistory, isValidSession, isValidSet, type ExerciseSessionEntry } from '../domain/validity';
import { estimateByExercise, type CalorieItem, type SessionEstimate } from '../domain/exerciseCalories';
import { FALLBACK_WEIGHT_KG, weightAt } from '../domain/calories';
import { cardioMachine, isCardio, isDoneCardio } from '../domain/cardio';
import { libraryExercise } from '../domain/library';
import { plannedSets, recommend, type PlannedSet, type Recommendation } from '../domain/progression';
import { nextRoutine } from '../domain/sequence';
import { lastPain } from '../domain/pain';
import { sinceStart } from '../domain/startDate';
import { DEFAULT_WEEKLY_GOAL } from '../domain/adherence';

export const PROFILE_ID = 'profile';
export const DEFAULT_PROFILE: Profile & { weeklyGoal: number } = {
  id: PROFILE_ID, createdAt: 0, updatedAt: 0,
  defaultRestSec: 120, autoStartRest: true, sound: true, vibration: true, keepAwake: true, weightGoalKg: null, weeklyGoal: DEFAULT_WEEKLY_GOAL,
};
export function profile(): Profile & { weeklyGoal: number } {
  return { ...DEFAULT_PROFILE, ...(get('profile', PROFILE_ID) ?? {}) };
}

export const byPos = <T extends { position: number; createdAt: number }>(a: T, b: T) => a.position - b.position || a.createdAt - b.createdAt;

export function exercises(): Exercise[] {
  return all('exercises').sort((a, b) => a.name.localeCompare(b.name, 'es'));
}
export function exerciseName(id: string): string {
  const e = get('exercises', id);
  return e ? e.name + (e.deletedAt ? ' (eliminado)' : '') : 'Ejercicio desconocido';
}
export function routineExercises(routineId: string): RoutineExercise[] {
  return all('routineExercises').filter((r) => r.routineId === routineId && alive(get('exercises', r.exerciseId))).sort(byPos);
}
export function sessionExercises(sessionId: string): SessionExercise[] {
  return all('sessionExercises').filter((r) => r.sessionId === sessionId).sort(byPos);
}
export function setsOf(sessionExerciseId: string): WorkSet[] {
  return all('sets').filter((s) => s.sessionExerciseId === sessionExerciseId).sort(byPos);
}
export function setsOfSession(sessionId: string): WorkSet[] {
  return all('sets').filter((s) => s.sessionId === sessionId);
}
export function sessionsSorted(): Session[] {
  return all('sessions').sort((a, b) => b.startedAt - a.startedAt);
}
/** Sesiones desde la fecha de inicio (§22): las únicas que cuentan para gráficas, récords, sugerencias y secuencia. */
export function countedSessions(): Session[] {
  return sinceStart(all('sessions'), profile().startDate, (s) => s.startedAt);
}
/** Sesiones que cuentan, completadas y con alguna serie válida. */
export function validSessions(): Session[] {
  const sets = all('sets');
  return countedSessions().filter((s) => isValidSession(s, sets.filter((x) => x.sessionId === s.id)));
}
export function activeSession(): Session | undefined {
  return all('sessions').filter((s) => s.status === 'active').sort((a, b) => b.startedAt - a.startedAt)[0];
}
export function suggestion() {
  return nextRoutine(all('routines'), countedSessions(), all('sets'));
}

export function history(exerciseId: string, beforeSessionId?: string): ExerciseSessionEntry[] {
  const h = exerciseHistory(exerciseId, countedSessions(), all('sets'));
  if (!beforeSessionId) return h;
  const cur = get('sessions', beforeSessionId);
  return cur ? h.filter((e) => e.session.id !== beforeSessionId && e.session.startedAt < cur.startedAt) : h;
}

/** Última aparición del ejercicio en una sesión completada (series hechas, incluido calentamiento) anterior a `before`. */
export function previousPerformance(exerciseId: string, before?: number): { session: Session; sets: WorkSet[] } | null {
  const sessions = countedSessions()
    .filter((s) => s.status === 'completed' && (before == null || s.startedAt < before))
    .sort((a, b) => b.startedAt - a.startedAt);
  const sets = all('sets');
  for (const s of sessions) {
    const ss = sets.filter((x) => x.sessionId === s.id && x.exerciseId === exerciseId && x.status === 'done').sort(byPos);
    if (ss.length) return { session: s, sets: ss };
  }
  return null;
}

export function targetsFromExercise(e: Exercise): ExerciseTargets {
  return { sets: e.sets, repMin: e.repMin, repMax: e.repMax, increment: e.increment, restSec: e.restSec, progression: { ...DEFAULT_PROGRESSION, ...e.progression } };
}

/** Molestias de la última vez que se hizo el ejercicio, antes de la sesión indicada (§25). */
export function previousPain(exerciseId: string, beforeSessionId?: string): PainZone[] {
  const cur = beforeSessionId ? get('sessions', beforeSessionId) : undefined;
  const sessions = countedSessions().filter((s) => !cur || (s.id !== cur.id && s.startedAt < cur.startedAt));
  return lastPain(exerciseId, sessions, all('sessionExercises'), all('sets'));
}

export function recommendationFor(exerciseId: string, cfg: ExerciseTargets, beforeSessionId?: string): Recommendation | null {
  const e = get('exercises', exerciseId);
  return recommend(history(exerciseId, beforeSessionId), cfg, e?.unit ?? 'kg', profile().setStyle ?? 'straight', previousPain(exerciseId, beforeSessionId));
}

/** Pesos y repeticiones recomendados para cada serie de trabajo de la sesión (§23). Null si no hay recomendación. */
export function plannedSetsFor(exerciseId: string, cfg: ExerciseTargets, beforeSessionId?: string): PlannedSet[] | null {
  const rec = recommendationFor(exerciseId, cfg, beforeSessionId);
  const last = history(exerciseId, beforeSessionId).at(-1);
  return rec && last ? plannedSets(rec, last.sets, Math.max(cfg.sets, last.sets.length)) : null;
}

export function sessionDuration(s: Session, now = Date.now()): number {
  return Math.max(0, (s.endedAt ?? now) - s.startedAt);
}

/** Calorías por ejercicio de una sesión (§15). Null si no hay nada hecho. */
export function sessionCalories(sessionId: string): (SessionEstimate & { bodyKg: number; weighed: boolean }) | null {
  const s = get('sessions', sessionId);
  if (!s) return null;
  const ref = weightAt(all('bodyweights'), s.startedAt);
  const bodyKg = ref?.weightKg ?? FALLBACK_WEIGHT_KG;
  const items: CalorieItem[] = [];
  for (const se of sessionExercises(sessionId)) {
    const ex = get('exercises', se.exerciseId);
    const sets = setsOf(se.id);
    if (isCardio(ex)) {
      const tramos = sets.filter(isDoneCardio).map((t) => ({ durationMin: t.durationMin!, intensity: t.cardioIntensity ?? null, speedKmh: t.speedKmh ?? null, incline: t.incline ?? null }));
      if (tramos.length) items.push({ kind: 'cardio', key: se.id, machine: cardioMachine(ex), tramos });
    } else {
      const done = sets.filter(isValidSet).map((x) => ({ weight: x.weight ?? 0, reps: x.reps ?? 0 }));
      if (done.length) items.push({ kind: 'strength', key: se.id, met: libraryExercise(ex?.libraryId)?.met ?? null, sets: done, restSec: se.restSec });
    }
  }
  if (!items.length) return null;
  return { ...estimateByExercise(items, bodyKg, sessionDuration(s) / 60000), bodyKg, weighed: !!ref };
}
