import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewWindow, strengthChange, verdict, weightReview } from '../../src/domain/review';
import type { BodyWeight } from '../../src/domain/types';
import type { ExerciseSessionEntry } from '../../src/domain/validity';
import { session, sets } from './fixtures';

const at = (m: number, d: number, h = 9) => new Date(2027, m - 1, d, h).getTime();
const W = reviewWindow(at(1, 31, 12));
const kg = (d: number, weightKg: number): BodyWeight => ({ id: `w${d}`, createdAt: 0, updatedAt: 0, measuredAt: at(1, d), weightKg });
const entry = (d: number, list: [number, number][]): ExerciseSessionEntry => {
  const s = session({ day: 0, startedAt: at(1, d) });
  return { session: s, sets: sets(s.id, 'x', list) };
};

test('la ventana son 28 días con hoy entero, en dos mitades de 14', () => {
  assert.deepEqual([W.from, W.mid, W.to], [at(1, 4, 0), at(1, 18, 0), at(2, 1, 0)]);
});

test('peso: media de cada mitad y ritmo por semana', () => {
  assert.deepEqual(weightReview([kg(3, 200), kg(8, 108), kg(10, 107.6), kg(22, 106.8), kg(24, 106.4)], W), { beforeKg: 107.8, afterKg: 106.6, perWeekKg: -0.6 });
});

test('peso: sin dos pesajes por mitad o demasiado juntos, no hay dato', () => {
  assert.equal(weightReview([kg(8, 108), kg(22, 107), kg(24, 107)], W), null);
  assert.equal(weightReview([kg(16, 108), kg(17, 108), kg(18, 107), kg(19, 107)], W), null);
});

test('fuerza: compara la mejor serie juntando kilos y repeticiones', () => {
  assert.equal(strengthChange([entry(7, [[40, 8]]), entry(21, [[40, 9]])], W).state, 'up');
  assert.equal(strengthChange([entry(7, [[40, 8]]), entry(21, [[40, 8]])], W).state, 'flat');
  assert.equal(strengthChange([entry(7, [[40, 8], [45, 8]]), entry(21, [[40, 8]])], W).state, 'down');
  // Más de 12 repeticiones también se comparan.
  assert.equal(strengthChange([entry(7, [[60, 13]]), entry(21, [[60, 15]])], W).state, 'up');
});

test('fuerza: sin carga cuentan las repeticiones; sin una mitad o sin escala común, no se compara', () => {
  assert.equal(strengthChange([entry(7, [[0, 10]]), entry(21, [[0, 12]])], W).state, 'up');
  assert.equal(strengthChange([entry(7, [[40, 8]])], W).state, 'unknown');
  assert.equal(strengthChange([entry(7, [[0, 10]]), entry(21, [[5, 8]])], W).state, 'unknown');
});

test('conclusión: necesita peso y tres ejercicios; pierde fuerza si baja más de un tercio', () => {
  const losing = { beforeKg: 108, afterKg: 106.8, perWeekKg: -0.6 };
  assert.equal(verdict(losing, ['up', 'flat', 'down']), 'losing-kept');
  assert.equal(verdict(losing, ['down', 'flat', 'down', 'unknown']), 'losing-weaker');
  assert.equal(verdict({ ...losing, perWeekKg: 0.05 }, ['up', 'up', 'up']), 'steady-kept');
  assert.equal(verdict(losing, ['up', 'up', 'unknown']), null);
  assert.equal(verdict(null, ['up', 'up', 'up']), null);
});
