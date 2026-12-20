/** Paso fijo de las flechas +/− del peso en la sesión (§18). Independiente del «Incremento» de la progresión. */
export const WEIGHT_ARROW_STEP = 5;

/** Peso tras pulsar una flecha: suma o resta 5 desde el valor actual (o la sugerencia), nunca por debajo de 0. */
export function bumpWeight(base: number, dir: 1 | -1, step = WEIGHT_ARROW_STEP): number {
  return Math.max(0, Math.round((base + dir * step) * 100) / 100);
}
