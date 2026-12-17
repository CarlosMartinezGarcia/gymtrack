import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WEIGHT_ARROW_STEP, bumpWeight } from '../../src/domain/weightStep';

test('flechas de peso: siempre de 5 en 5', () => {
  assert.equal(WEIGHT_ARROW_STEP, 5);
  assert.equal(bumpWeight(60, 1), 65);
  assert.equal(bumpWeight(60, -1), 55);
  assert.equal(bumpWeight(62.5, 1), 67.5);
  assert.equal(bumpWeight(0, 1), 5);
});

test('flechas de peso: nunca por debajo de 0', () => {
  assert.equal(bumpWeight(3, -1), 0);
  assert.equal(bumpWeight(0, -1), 0);
});
