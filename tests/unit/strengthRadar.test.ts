import { test } from 'node:test';
import assert from 'node:assert/strict';
import { T0, session, sets } from './fixtures';
import { LIBRARY } from '../../src/domain/library';
import { exerciseLevel, referenceRatio, strengthByGroup, volumeByGroup, type RadarInput } from '../../src/domain/strengthRadar';

const DAY = 86_400_000;
function input(libraryId: string | null, list: [number, [number, number][]][]): RadarInput {
  return { libraryId, history: list.map(([day, ss]) => { const s = session({ day }); return { session: s, sets: sets(s.id, 'e', ss) }; }) };
}
const now = T0 + 100 * DAY;

test('radar: toda referencia apunta a un ejercicio de fuerza de la biblioteca', () => {
  for (const l of LIBRARY) {
    const r = referenceRatio(l.id);
    if (l.equipment === 'cardio' || l.equipment === 'bodyweight') assert.equal(r, null, l.id);
    if (r != null) assert.ok(r > 0 && r < 3, l.id);
  }
});

test('radar: nivel 100 = referencia; usa la mejor serie de los últimos 90 días', () => {
  // press banca 100 kg × 1 con 100 kg de peso corporal = ratio 1,0 = referencia
  const lv = exerciseLevel(input('press-banca-barra', [[95, [[100, 1]]]]), 100, now)!;
  assert.equal(lv.level, 100);
  assert.equal(lv.ratio, 1);
  // Una serie mejor hace 120 días no cuenta
  assert.equal(exerciseLevel(input('press-banca-barra', [[-20, [[150, 1]]], [95, [[80, 1]]]]), 100, now)!.level, 80);
  // Sin referencia (peso corporal) o sin datos recientes: no puntúa
  assert.equal(exerciseLevel(input('flexiones', [[95, [[0, 20]]]]), 100, now), null);
  assert.equal(exerciseLevel(input('press-banca-barra', [[-20, [[100, 1]]]]), 100, now), null);
  assert.equal(exerciseLevel(input(null, [[95, [[100, 1]]]]), 100, now), null);
});

test('radar: el grupo es la media de sus ejercicios; sin datos = null', () => {
  const g = strengthByGroup([
    input('press-banca-barra', [[95, [[100, 1]]]]), // pecho 100
    input('press-pecho-maquina', [[95, [[50, 1]]]]), // pecho 50
    input('curl-barra', [[95, [[45, 1]]]]), // brazos 100
  ], 100, now);
  assert.equal(g.find((x) => x.group === 'Pecho')!.value, 75);
  assert.equal(g.find((x) => x.group === 'Pecho')!.exercises, 2);
  assert.equal(g.find((x) => x.group === 'Brazos')!.value, 100);
  assert.equal(g.find((x) => x.group === 'Pierna')!.value, null);
});

test('radar volumen: kilos de 28 días, principal × 1 y secundario × 0,5', () => {
  const v = volumeByGroup([
    input('press-banca-barra', [[90, [[50, 10]]], [50, [[50, 10]]]]), // solo cuenta el día 90: 500 kg
  ], now);
  assert.equal(v.find((x) => x.group === 'Pecho')!.value, 500);
  assert.equal(v.find((x) => x.group === 'Hombro')!.value, 250);
  assert.equal(v.find((x) => x.group === 'Brazos')!.value, 250);
  assert.equal(v.find((x) => x.group === 'Pierna')!.value, null);
});
