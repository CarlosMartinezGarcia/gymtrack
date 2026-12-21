import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recommend } from '../../src/domain/progression';
import { exerciseHistory } from '../../src/domain/validity';
import { session, sets, cfg } from './fixtures';
import type { Session, WorkSet } from '../../src/domain/types';

const EX = 'press';
function build(list: { day: number; sets: [number, number][] }[]) {
  const ss: Session[] = [], ws: WorkSet[] = [];
  for (const it of list) { const s = session({ day: it.day }); ss.push(s); ws.push(...sets(s.id, EX, it.sets)); }
  return exerciseHistory(EX, ss, ws);
}
const c = cfg({ repMin: 6, repMax: 10, increment: 5 });

test('ascendentes: la serie al fallo decide; +1 rep en ella y las de aproximación se mantienen', () => {
  const r = recommend(build([{ day: 0, sets: [[40, 10], [45, 8], [50, 7]] }]), c, 'kg', 'ascending')!;
  assert.equal(r.action, 'MANTENER');
  assert.deepEqual(r.plan, [{ weight: 40, reps: 10 }, { weight: 45, reps: 8 }, { weight: 50, reps: 8 }]);
  assert.match(r.goal, /40×10 \(RIR 4\), 45×8 \(RIR 1-2\), 50×8 \(al fallo\)/);
});

test('ascendentes: la serie al fallo llega al máximo → SUBIR toda la escalera', () => {
  const r = recommend(build([{ day: 0, sets: [[40, 10], [45, 8], [50, 10]] }]), c, 'kg', 'ascending')!;
  assert.equal(r.action, 'SUBIR');
  assert.equal(r.nextLoad, 55);
  assert.deepEqual(r.plan, [{ weight: 45, reps: 10 }, { weight: 50, reps: 8 }, { weight: 55, reps: 6 }]);
});

test('ascendentes: con series rectas el motor normal nunca subiría esta escalera', () => {
  const h = build([{ day: 0, sets: [[40, 10], [45, 8], [50, 10]] }]);
  assert.equal(recommend(h, c)!.action, 'MANTENER');
});

test('ascendentes: por debajo del mínimo en 2 sesiones → BAJAR', () => {
  const r = recommend(build([{ day: 0, sets: [[40, 10], [45, 8], [50, 5]] }, { day: 3, sets: [[40, 10], [45, 7], [50, 4]] }]), c, 'kg', 'ascending')!;
  assert.equal(r.action, 'BAJAR');
  assert.equal(r.nextLoad, 45);
  assert.deepEqual(r.plan!.map((p) => p.weight), [35, 40, 45]);
});

test('ascendentes: si la más pesada no es la última (bajó al final), cuenta la más pesada', () => {
  const r = recommend(build([{ day: 0, sets: [[40, 10], [50, 7], [45, 9]] }]), c, 'kg', 'ascending')!;
  assert.equal(r.currentLoad, 50);
  assert.deepEqual(r.plan!.map((p) => p.reps), [10, 8, 9]);
});
