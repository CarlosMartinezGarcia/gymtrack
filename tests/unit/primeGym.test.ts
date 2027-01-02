import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gymDays } from '../../src/domain/primeGym';

const at = (d: number, h: number, m = 0) => new Date(2027, 0, d, h, m).getTime();
const est = (low: number, high: number, ...minutes: number[]) => ({ low, high, items: minutes.map((x) => ({ minutes: x })) });

test('agrupa por día local con el centro del intervalo y los minutos calculados', () => {
  const d = gymDays([
    { startedAt: at(5, 9), endedAt: at(5, 10), estimate: est(100, 121, 10) },
    { startedAt: at(4, 23, 50), endedAt: at(5, 0, 40), estimate: est(289, 364, 20.25, 17.5) },
    { startedAt: at(6, 9), endedAt: at(6, 10), estimate: null },
  ]);
  assert.deepEqual(d, {
    '2027-01-04': [{ ini: at(4, 23, 50), fin: at(5, 0, 40), kcal: 327, min: 37.8 }],
    '2027-01-05': [{ ini: at(5, 9), fin: at(5, 10), kcal: 111, min: 10 }],
  });
});

test('un día ya enviado que se queda sin entrenos va vacío para que Prime lo borre', () => {
  assert.deepEqual(gymDays([], ['2027-01-04']), { '2027-01-04': [] });
  assert.equal(gymDays([{ startedAt: at(4, 9), endedAt: at(4, 10), estimate: est(100, 100, 20) }], ['2027-01-04'])['2027-01-04'].length, 1);
});
