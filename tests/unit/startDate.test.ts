import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseStartDate, sinceStart } from '../../src/domain/startDate';
import { exerciseHistory } from '../../src/domain/validity';
import { records } from '../../src/domain/metrics';
import { nextRoutine } from '../../src/domain/sequence';
import { routine, session, sets } from './fixtures';

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();

test('la fecha de inicio es la medianoche local y descarta valores no válidos', () => {
  assert.equal(parseStartDate('2026-12-13'), at(2026, 12, 13));
  for (const bad of [null, undefined, '', '13/12/2026', '2026-02-31', '0002-12-13']) assert.equal(parseStartDate(bad), null, String(bad));
});

test('sin fecha cuenta todo; con fecha, el propio día cuenta y el anterior no', () => {
  const items = [at(2026, 12, 12, 23, 59), at(2026, 12, 13), at(2026, 12, 14, 9)];
  assert.equal(sinceStart(items, null, (x) => x), items);
  assert.deepEqual(sinceStart(items, '2026-12-13', (x) => x), items.slice(1));
});

test('récords y secuencia ignoran las sesiones anteriores a la fecha', () => {
  const A = routine('A', 0), B = routine('B', 1), C = routine('C', 2);
  const test1 = session({ day: 0, startedAt: at(2026, 11, 5, 10), routineId: B.id });
  const real = session({ day: 0, startedAt: at(2026, 12, 14, 10), routineId: A.id });
  const all = [test1, real];
  const ss = [...sets(test1.id, 'press', [[90, 8]]), ...sets(real.id, 'press', [[60, 8]])];
  const counted = sinceStart(all, '2026-12-13', (s) => s.startedAt);
  assert.equal(records(exerciseHistory('press', all, ss)).maxLoad?.weight, 90);
  assert.equal(records(exerciseHistory('press', counted, ss)).maxLoad?.weight, 60);
  // Si solo hay sesiones anteriores, la secuencia empieza de nuevo por la primera rutina.
  assert.equal(nextRoutine([A, B, C], [test1], ss).routine?.id, C.id);
  assert.equal(nextRoutine([A, B, C], sinceStart([test1], '2026-12-13', (s) => s.startedAt), ss).routine?.id, A.id);
});
