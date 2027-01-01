import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePrimeWeights, planPrimeWeights } from '../../src/domain/primeWeights';
import type { BodyWeight } from '../../src/domain/types';

const at = (d: number, h = 8) => new Date(2027, 0, d, h).getTime();
const bw = (id: string, d: number, weightKg: number, extra: Partial<BodyWeight> = {}): BodyWeight => ({ id, createdAt: 0, updatedAt: 0, measuredAt: at(d), weightKg, ...extra });

test('respuesta: null es clave incorrecta, lo raro se descarta y otra forma da error', () => {
  assert.equal(parsePrimeWeights(null), null);
  assert.deepEqual(parsePrimeWeights([]), []);
  assert.deepEqual(parsePrimeWeights([{ fecha: '2027-01-01', kg: 108.5 }, { fecha: '2027-02-30', kg: 100 }, { fecha: '2027-01-02', kg: 5 }, { fecha: 'x', kg: 100 }, null]), [{ fecha: '2027-01-01', kg: 108.5 }]);
  assert.throws(() => parsePrimeWeights({ message: 'x' }));
});

test('solo se guarda lo nuevo o cambiado', () => {
  const local = [bw('prime-2027-01-01', 1, 108.5), bw('prime-2027-01-04', 4, 108)];
  const p = planPrimeWeights(local, [{ fecha: '2027-01-01', kg: 108.5 }, { fecha: '2027-01-04', kg: 107.9 }, { fecha: '2027-01-06', kg: 107.5 }]);
  assert.deepEqual(p.save.map((r) => [r.id, r.weightKg, r.measuredAt]), [['prime-2027-01-04', 107.9, at(4)], ['prime-2027-01-06', 107.5, at(6)]]);
  assert.deepEqual(p.remove, []);
});

test('lo borrado en Prime se borra y puede volver; una lista vacía no borra nada', () => {
  const local = [bw('prime-2027-01-01', 1, 108.5), bw('prime-2027-01-04', 4, 108, { deletedAt: 1 })];
  const p = planPrimeWeights(local, [{ fecha: '2027-01-04', kg: 108 }]);
  assert.deepEqual([p.save.map((r) => r.id), p.remove], [['prime-2027-01-04'], ['prime-2027-01-01']]);
  assert.deepEqual(planPrimeWeights(local, []), { save: [], remove: [] });
});

test('los pesajes a mano no se tocan y mandan en su día', () => {
  const p = planPrimeWeights([bw('m1', 4, 107, { measuredAt: at(4, 21) }), bw('prime-2027-01-04', 4, 108)], [{ fecha: '2027-01-04', kg: 108 }, { fecha: '2027-01-05', kg: 107.8 }]);
  assert.deepEqual([p.save.map((r) => r.id), p.remove], [['prime-2027-01-05'], ['prime-2027-01-04']]);
});
