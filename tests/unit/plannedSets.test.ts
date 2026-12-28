import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plannedSets, recommend } from '../../src/domain/progression';
import { exerciseHistory } from '../../src/domain/validity';
import type { SetStyle } from '../../src/domain/types';
import { session, sets, cfg } from './fixtures';

const c = cfg({ repMin: 6, repMax: 10, increment: 5 });
function plan(last: [number, number][], count = 3, style: SetStyle = 'straight') {
  const s = session({ day: 0 });
  const h = exerciseHistory('press', [s], sets(s.id, 'press', last));
  return plannedSets(recommend(h, c, 'kg', style)!, h[0].sets, count).map((p) => [p.weight, p.reps]);
}

test('pesos sugeridos: al subir, todas las series llevan la carga nueva', () => {
  assert.deepEqual(plan([[50, 10], [50, 10], [50, 10]]), [[55, 6], [55, 6], [55, 6]]);
});

test('pesos sugeridos: al mantener, misma carga y una repetición más', () => {
  assert.deepEqual(plan([[50, 10], [50, 8], [50, 7]]), [[50, 10], [50, 9], [50, 8]]);
});

test('pesos sugeridos: las series ascendentes usan su plan', () => {
  assert.deepEqual(plan([[40, 10], [45, 8], [50, 10]], 3, 'ascending'), [[45, 10], [50, 8], [55, 6]]);
});

test('pesos sugeridos: con series rectas y cargas distintas se conserva la escalera', () => {
  assert.deepEqual(plan([[40, 10], [45, 8], [50, 7]]), [[40, 10], [45, 8], [50, 8]]);
});

test('pesos sugeridos: si la sesión tiene más series que la última, se repite la última', () => {
  assert.deepEqual(plan([[40, 10], [50, 7]], 4, 'ascending'), [[40, 10], [50, 8], [50, 8], [50, 8]]);
});
