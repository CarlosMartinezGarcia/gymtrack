import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weeklyAdherence, weeklyMin } from '../../src/domain/adherence';

const at = (y: number, m: number, d: number, h = 10) => new Date(y, m - 1, d, h).getTime();
const NOW = at(2027, 1, 1, 12); // viernes

test('cada semana se compara con el objetivo y la actual no se juzga hasta cumplirlo', () => {
  const dates = [14, 15, 17, 18, 21, 22, 23].map((d) => at(2026, 12, d)).concat(at(2026, 12, 30));
  const w = weeklyAdherence(dates, NOW, 4);
  assert.deepEqual(w.map((x) => [x.count, x.state]), [[4, 'goal'], [3, 'min'], [1, 'current']]);
  assert.deepEqual(w[2].days, [false, false, true, false, false, false, false]);
  assert.equal(weeklyAdherence([28, 29, 30, 31].map((d) => at(2026, 12, d)), NOW, 4).at(-1)!.state, 'goal');
});

test('una semana cerrada sin entrenos sale por debajo; el domingo cuenta en su semana', () => {
  const w = weeklyAdherence([at(2026, 12, 20, 23)], NOW, 4);
  assert.deepEqual(w.map((x) => [x.count, x.state]), [[1, 'below'], [0, 'below'], [0, 'current']]);
});

test('la semana partida por la fecha de inicio no se juzga', () => {
  // 13/12/2026 es domingo: su semana solo tendría un día.
  const w = weeklyAdherence([at(2026, 12, 13), at(2026, 12, 14)], NOW, 4, '2026-12-13');
  assert.equal(w[0].weekStart, at(2026, 12, 14, 0));
  assert.equal(w.length, 3);
  // Si empieza esta misma semana, la actual sale igualmente.
  assert.equal(weeklyAdherence([at(2026, 12, 31)], NOW, 4, '2026-12-31').length, 1);
});

test('sin entrenos solo sale la actual, hay tope de 8 semanas y aguanta el cambio de hora', () => {
  assert.equal(weeklyAdherence([], NOW, 4).length, 1);
  const w = weeklyAdherence([at(2027, 1, 4)], at(2027, 4, 14), 4);
  assert.equal(w.length, 8);
  for (const x of w) { const d = new Date(x.weekStart); assert.equal(d.getDay(), 1); assert.equal(d.getHours(), 0); }
});

test('el mínimo es uno menos que el objetivo', () => {
  assert.equal(weeklyMin(4), 3);
  assert.equal(weeklyMin(1), 1);
});
