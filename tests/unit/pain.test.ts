import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effortTarget, recommend } from '../../src/domain/progression';
import { exerciseHistory } from '../../src/domain/validity';
import { lastPain, painText, togglePain } from '../../src/domain/pain';
import type { PainZone, Session, SessionExercise, WorkSet } from '../../src/domain/types';
import { session, sets, cfg } from './fixtures';

const EX = 'press';
const c = cfg({ repMin: 6, repMax: 10, increment: 5 });
const se = (s: Session, painZones?: PainZone[]): SessionExercise => ({
  id: `${s.id}-${EX}`, sessionId: s.id, exerciseId: EX, position: 0, createdAt: 0, updatedAt: 0, restSec: 90, ...c, painZones,
});

test('esfuerzo por serie: ascendentes según la posición; rectas solo con RIR objetivo', () => {
  assert.deepEqual([0, 1, 2].map((i) => effortTarget(i, 3, 'ascending')), ['RIR 4', 'RIR 1-2', 'al fallo']);
  assert.deepEqual([0, 1].map((i) => effortTarget(i, 2, 'ascending')), ['RIR 1-2', 'al fallo']);
  assert.equal(effortTarget(0, 3, 'straight', 2), 'RIR 2');
  assert.equal(effortTarget(0, 3, 'straight'), null);
});

test('molestias: con series ascendentes no se sube aunque toque', () => {
  const s = session({ day: 0 });
  const h = exerciseHistory(EX, [s], sets(s.id, EX, [[40, 10], [45, 8], [50, 10]]));
  assert.equal(recommend(h, c, 'kg', 'ascending')!.action, 'SUBIR');
  const r = recommend(h, c, 'kg', 'ascending', ['shoulder'])!;
  assert.equal(r.action, 'MANTENER');
  assert.deepEqual(r.plan, [{ weight: 40, reps: 10 }, { weight: 45, reps: 8 }, { weight: 50, reps: 10 }]);
  assert.match(r.reasons.join(' '), /molestó el hombro/);
});

test('molestias: con series rectas tampoco se sube, y BAJAR sigue funcionando', () => {
  const a = session({ day: 0 }), b = session({ day: 3 });
  const up = exerciseHistory(EX, [a], sets(a.id, EX, [[50, 10], [50, 10], [50, 10]]));
  assert.equal(recommend(up, c, 'kg', 'straight', ['knee'])!.nextLoad, 50);
  const low: [number, number][] = [[50, 4], [50, 4], [50, 4]];
  const down = exerciseHistory(EX, [a, b], [...sets(a.id, EX, low), ...sets(b.id, EX, low)]);
  assert.equal(recommend(down, c, 'kg', 'straight', ['knee'])!.action, 'BAJAR');
});

test('molestias: cuenta la última vez que se hizo; saltarse el ejercicio no borra el aviso', () => {
  const a = session({ day: 0 }), b = session({ day: 3 });
  const ws: WorkSet[] = sets(a.id, EX, [[50, 8]]);
  const rows = [se(a, ['shoulder', 'knee']), se(b)];
  assert.deepEqual(lastPain(EX, [a, b], rows, ws), ['shoulder', 'knee']);
  assert.deepEqual(lastPain(EX, [a, b], rows, [...ws, ...sets(b.id, EX, [[50, 8]])]), []);
  assert.deepEqual(lastPain(EX, [{ ...a, status: 'abandoned' }], rows, ws), []);
});

test('molestias: marcar, desmarcar y texto', () => {
  assert.deepEqual(togglePain(undefined, 'knee'), ['knee']);
  assert.deepEqual(togglePain(['knee'], 'knee'), []);
  assert.equal(painText(['shoulder', 'knee']), 'el hombro y la rodilla');
});
