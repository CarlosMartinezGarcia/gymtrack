// Motor de progresión. Reglas exactas en docs/DECISIONES.md §6.
// Interfaz estable: (historial válido, configuración) -> Recommendation.
import type { ExerciseTargets, PainZone, SetStyle, WorkSet } from './types';
import { effectiveRir, type ExerciseSessionEntry } from './validity';
import { avg, fmt } from './metrics';
import { painText } from './pain';

export type Action = 'SUBIR' | 'MANTENER' | 'BAJAR';

export interface Recommendation {
  action: Action;
  currentLoad: number;
  nextLoad: number;
  /** Repeticiones objetivo por serie para la próxima sesión. */
  targetReps: number[];
  /** Explicación concreta, en orden. */
  reasons: string[];
  /** Objetivo resumido de la próxima sesión. */
  goal: string;
  stagnation: boolean;
  basedOnSessionIds: string[];
  /** Solo en series ascendentes (§21): peso y repeticiones de cada serie de la próxima sesión, en orden. */
  plan?: { weight: number; reps: number }[];
}

export type ProgressionInput = Pick<ExerciseTargets, 'sets' | 'repMin' | 'repMax' | 'increment' | 'progression'>;

interface Eval {
  entry: ExerciseSessionEntry;
  load: number;
  work: WorkSet[];
  mixedLoads: boolean;
  enoughSets: boolean;
  atMax: number;
  belowMin: number;
  rirAvg: number | null;
  rirBlocks: boolean;
  consolidated: boolean;
  failed: boolean;
  workReps: number;
}

export function evaluateSession(entry: ExerciseSessionEntry, cfg: ProgressionInput): Eval {
  const load = Math.max(...entry.sets.map((s) => s.weight ?? 0));
  const work = entry.sets.filter((s) => s.weight === load);
  const mixedLoads = work.length !== entry.sets.length;
  const atMax = work.filter((s) => (s.reps ?? 0) >= cfg.repMax).length;
  const belowMin = work.filter((s) => (s.reps ?? 0) < cfg.repMin).length;
  const rirs = work.map(effectiveRir).filter((r): r is number => r != null);
  const rirAvg = rirs.length ? avg(rirs) : null;
  const target = cfg.progression.targetRir;
  const rirBlocks = typeof target === 'number' && rirAvg != null && rirAvg < target;
  const enoughSets = work.length >= cfg.sets;
  const consolidated = atMax >= cfg.sets && !rirBlocks;
  const failed = belowMin >= Math.ceil(cfg.sets / 2);
  return {
    entry, load, work, mixedLoads, enoughSets, atMax, belowMin, rirAvg, rirBlocks, consolidated, failed,
    workReps: work.reduce((a, s) => a + (s.reps ?? 0), 0),
  };
}

const repsStr = (sets: WorkSet[]) => sets.map((s) => s.reps).join(' / ');

const painReason = (pain: PainZone[]) => `Tocaba subir, pero la última vez molestó ${painText(pain)}: se mantiene la carga.`;

/** Con molestias la última vez (`pain`, §25) nunca se recomienda subir.
 * Devuelve null si no hay historial válido o la progresión está desactivada. */
export function recommend(history: ExerciseSessionEntry[], cfg: ProgressionInput, unit = 'kg', style: SetStyle = 'straight', pain: PainZone[] = []): Recommendation | null {
  if (cfg.progression.type === 'none' || !history.length) return null;
  if (style === 'ascending') return recommendAscending(history, cfg, unit, pain);
  const evals = history.map((h) => evaluateSession(h, cfg));
  const last = evals[evals.length - 1];
  const load = last.load;
  // Sesiones consecutivas más recientes con la misma carga de trabajo.
  const sameLoad: Eval[] = [];
  for (let i = evals.length - 1; i >= 0 && evals[i].load === load; i--) sameLoad.unshift(evals[i]);

  const reasons: string[] = [];
  reasons.push(`Última sesión con ${fmt(load)} ${unit}: ${repsStr(last.work)} (rango ${cfg.repMin}–${cfg.repMax}, ${cfg.sets} series objetivo).`);
  if (last.mixedLoads) {
    reasons.push(`Hubo series con otras cargas; solo cuentan las ${last.work.length} series con la carga más alta (${fmt(load)} ${unit}).`);
  }

  const up = Math.max(1, cfg.progression.upSessions);
  const down = Math.max(1, cfg.progression.downSessions);
  const recent = (n: number) => sameLoad.slice(-n);
  const base = (n: number) => recent(n).map((e) => e.entry.session.id);

  // Estancamiento: 3 sesiones con la misma carga, sin consolidar y sin aumentar reps de trabajo.
  const last3 = sameLoad.slice(-3);
  const stagnation = last3.length === 3 && last3.every((e) => !e.consolidated) && last3[2].workReps <= last3[0].workReps;

  const upWindow = recent(up);
  const readyUp = upWindow.length === up && upWindow.every((e) => e.consolidated);
  if (readyUp && !pain.length) {
    const next = load + cfg.increment;
    reasons.push(up === 1
      ? `Las ${cfg.sets} series objetivo llegaron al máximo del rango (${cfg.repMax}).`
      : `Las ${cfg.sets} series objetivo llegaron al máximo del rango en ${up} sesiones seguidas.`);
    if (last.rirAvg != null) reasons.push(`RIR medio registrado: ${fmt(last.rirAvg, 1)}.`);
    return {
      action: 'SUBIR', currentLoad: load, nextLoad: next,
      targetReps: Array(cfg.sets).fill(cfg.repMin),
      reasons, goal: `Subir a ${fmt(next)} ${unit} y trabajar desde ${cfg.repMin} repeticiones.`,
      stagnation: false, basedOnSessionIds: base(up),
    };
  }

  const downWindow = recent(down);
  if (downWindow.length === down && downWindow.every((e) => e.failed)) {
    const next = Math.max(0, load - cfg.increment);
    reasons.push(`En ${down} sesiones seguidas, al menos ${Math.ceil(cfg.sets / 2)} series quedaron por debajo del mínimo (${cfg.repMin}).`);
    return {
      action: 'BAJAR', currentLoad: load, nextLoad: next,
      targetReps: Array(cfg.sets).fill(cfg.repMin),
      reasons, goal: `Bajar a ${fmt(next)} ${unit} y completar ${cfg.sets} series dentro del rango ${cfg.repMin}–${cfg.repMax}.`,
      stagnation, basedOnSessionIds: base(down),
    };
  }

  // MANTENER
  const targetReps: number[] = [];
  for (let i = 0; i < cfg.sets; i++) {
    const r = last.work[i]?.reps ?? cfg.repMin;
    targetReps.push(Math.min(cfg.repMax, Math.max(cfg.repMin, r < cfg.repMax ? r + 1 : r)));
  }
  if (readyUp) reasons.push(painReason(pain));
  else if (!last.enoughSets) reasons.push(`Solo ${last.work.length} de ${cfg.sets} series objetivo con esta carga: completa las ${cfg.sets} antes de subir.`);
  else if (last.rirBlocks) reasons.push(`Se llegó al máximo, pero el RIR medio (${fmt(last.rirAvg, 1)}) es menor que el objetivo (${cfg.progression.targetRir}): conviene consolidar.`);
  else if (last.consolidated && up > 1) reasons.push(`Sesión consolidada; se necesitan ${up} seguidas para subir (${upWindow.filter((e) => e.consolidated).length} de ${up}).`);
  else if (last.failed) reasons.push(`${last.belowMin} series por debajo del mínimo. Si se repite en ${down} sesiones seguidas se recomendará bajar.`);
  else reasons.push(`${last.atMax} de ${cfg.sets} series en el máximo del rango: aún hay margen para sumar repeticiones.`);
  if (stagnation) reasons.push(`Estancamiento: 3 sesiones con ${fmt(load)} ${unit} sin aumentar las repeticiones. Revisa descanso, técnica o recuperación.`);

  return {
    action: 'MANTENER', currentLoad: load, nextLoad: load, targetReps, reasons,
    goal: `Mantener ${fmt(load)} ${unit} y buscar ${targetReps.join(' / ')} repeticiones con buena técnica.`,
    stagnation, basedOnSessionIds: [last.entry.session.id],
  };
}

export interface PlannedSet { weight: number; reps: number }

/**
 * Peso y repeticiones que se rellenan en cada serie de la próxima sesión (§23).
 * Con plan (series ascendentes) se usa tal cual. Con series rectas, todas llevan la carga recomendada, salvo que
 * la última sesión tuviera cargas distintas: entonces se conserva esa escalera y se mueve entera lo que cambie la más pesada.
 */
export function plannedSets(rec: Recommendation, lastSets: Pick<WorkSet, 'weight' | 'reps'>[], count: number): PlannedSet[] {
  let base: PlannedSet[];
  if (rec.plan?.length) base = rec.plan;
  else if (lastSets.some((s) => s.weight !== rec.currentLoad)) {
    const delta = rec.nextLoad - rec.currentLoad;
    let top = 0;
    base = lastSets.map((s) => ({
      weight: Math.max(0, (s.weight ?? 0) + delta),
      reps: s.weight === rec.currentLoad ? rec.targetReps[Math.min(top++, rec.targetReps.length - 1)] : s.reps ?? rec.targetReps[0],
    }));
  } else base = rec.targetReps.map((reps) => ({ weight: rec.nextLoad, reps }));
  return Array.from({ length: count }, (_, i) => base[Math.min(i, base.length - 1)]);
}

// ---------- Series ascendentes (§21) ----------

const RIR_LABEL = (i: number, n: number) => i === n - 1 ? 'al fallo' : i === 0 && n > 2 ? 'RIR 4' : 'RIR 1-2';

/** Esfuerzo que toca en la serie de trabajo `i` de `n` (§24). En series rectas, el RIR objetivo del ejercicio si lo tiene. */
export function effortTarget(i: number, n: number, style: SetStyle, targetRir?: number | null): string | null {
  if (style === 'ascending') return RIR_LABEL(i, n);
  return typeof targetRir === 'number' ? `RIR ${targetRir}` : null;
}

/**
 * Series ascendentes: la serie que decide es la última con la carga más alta (la que va al fallo).
 * SUBIR si esa serie llega al máximo del rango en `upSessions` sesiones seguidas con esa carga;
 * BAJAR si queda por debajo del mínimo en `downSessions` seguidas; si no, MANTENER y +1 rep en esa serie.
 * Las series de aproximación mantienen sus repeticiones y se mueven con la carga de la serie top.
 */
export function recommendAscending(history: ExerciseSessionEntry[], cfg: ProgressionInput, unit = 'kg', pain: PainZone[] = []): Recommendation {
  const tops = history.map((h) => {
    const load = Math.max(...h.sets.map((s) => s.weight ?? 0));
    const top = [...h.sets].reverse().find((s) => s.weight === load)!;
    return { entry: h, load, reps: top.reps ?? 0 };
  });
  const last = tops[tops.length - 1];
  const load = last.load;
  const sameLoad: typeof tops = [];
  for (let i = tops.length - 1; i >= 0 && tops[i].load === load; i--) sameLoad.unshift(tops[i]);
  const up = Math.max(1, cfg.progression.upSessions);
  const down = Math.max(1, cfg.progression.downSessions);
  const recent = (n: number) => sameLoad.slice(-n);
  const lastSets = last.entry.sets;
  const reasons = [`Última sesión: ${lastSets.map((s) => `${fmt(s.weight)}×${s.reps}`).join(', ')} ${unit}. Cuenta la serie más pesada (${fmt(load)} ${unit} × ${last.reps}), la que va al fallo; rango ${cfg.repMin}–${cfg.repMax}.`];

  let action: Action = 'MANTENER';
  let next = load;
  let topReps = Math.min(cfg.repMax, last.reps < cfg.repMax ? last.reps + 1 : last.reps);
  const readyUp = recent(up).length === up && recent(up).every((t) => t.reps >= cfg.repMax);
  if (readyUp && !pain.length) {
    action = 'SUBIR'; next = load + cfg.increment; topReps = cfg.repMin;
    reasons.push(`La serie al fallo llegó a ${cfg.repMax} repeticiones${up > 1 ? ` en ${up} sesiones seguidas` : ''}: toca subir.`);
  } else if (recent(down).length === down && recent(down).every((t) => t.reps < cfg.repMin)) {
    action = 'BAJAR'; next = Math.max(0, load - cfg.increment); topReps = cfg.repMin;
    reasons.push(`La serie al fallo quedó por debajo de ${cfg.repMin} en ${down} sesiones seguidas.`);
  } else {
    topReps = Math.max(cfg.repMin, topReps);
    reasons.push(readyUp ? painReason(pain) : last.reps >= cfg.repMax ? `Llegaste al máximo; se necesitan ${up} sesiones seguidas para subir.` : `Busca una repetición más en la serie al fallo.`);
  }
  const delta = next - load;
  const topIdx = lastSets.length - 1 - [...lastSets].reverse().findIndex((s) => s.weight === load);
  const plan = lastSets.map((s, i) => ({
    weight: Math.max(0, (s.weight ?? 0) + delta),
    reps: i === topIdx ? topReps : s.reps ?? cfg.repMin,
  }));
  const n = plan.length;
  const goal = plan.map((p, i) => `${fmt(p.weight)}×${p.reps} (${RIR_LABEL(i, n)})`).join(', ');
  return {
    action, currentLoad: load, nextLoad: next, targetReps: plan.map((p) => p.reps), plan, reasons,
    goal: `Próxima sesión: ${goal}.`, stagnation: false,
    basedOnSessionIds: (action === 'SUBIR' ? recent(up) : action === 'BAJAR' ? recent(down) : [last]).map((t) => t.entry.session.id),
  };
}
