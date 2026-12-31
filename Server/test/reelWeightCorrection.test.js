const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateReelWeightCorrection } = require('../src/utils/reelWeightCorrection');

test('increasing original weight increases remaining weight by the same delta and preserves consumption', () => {
  const result = calculateReelWeightCorrection({ originalWeightKg: 500, remainingWeightKg: 320, newOriginalWeightKg: 525 });
  assert.equal(result.newOriginalWeightKg, 525);
  assert.equal(result.newRemainingWeightKg, 345);
  assert.equal(result.consumedWeightKg, 180);
  assert.equal(result.deltaKg, 25);
  assert.equal(result.status, 'partial');
});

test('decreasing original weight reduces remaining weight without rewriting consumed quantity', () => {
  const result = calculateReelWeightCorrection({ originalWeightKg: 500, remainingWeightKg: 320, newOriginalWeightKg: 480 });
  assert.equal(result.newOriginalWeightKg, 480);
  assert.equal(result.newRemainingWeightKg, 300);
  assert.equal(result.consumedWeightKg, 180);
  assert.equal(result.deltaKg, -20);
});

test('allows correcting a full reel', () => {
  const result = calculateReelWeightCorrection({ originalWeightKg: 500, remainingWeightKg: 500, newOriginalWeightKg: 512.75 });
  assert.equal(result.newRemainingWeightKg, 512.75);
  assert.equal(result.status, 'available');
});

test('rejects a corrected weight that is less than quantity already consumed', () => {
  assert.throws(() => calculateReelWeightCorrection({ originalWeightKg: 500, remainingWeightKg: 120, newOriginalWeightKg: 110 }), /lower than the quantity already recorded as consumed/i);
});

test('rejects invalid or inconsistent weights', () => {
  assert.throws(() => calculateReelWeightCorrection({ originalWeightKg: 0, remainingWeightKg: 0, newOriginalWeightKg: 100 }), /must be finite/i);
  assert.throws(() => calculateReelWeightCorrection({ originalWeightKg: 100, remainingWeightKg: 101, newOriginalWeightKg: 120 }), /cannot exceed/i);
});
