const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyReelRemainder } = require('../src/utils/reelRemainder');

test('a zero or effectively zero balance is marked fully consumed', () => {
  assert.deepEqual(classifyReelRemainder(0), {
    action: 'mark_consumed',
    status: 'consumed',
    remainingWeightKg: 0
  });
  assert.equal(classifyReelRemainder(0.000001).action, 'mark_consumed');
});

test('a positive balance at or below 200 kg transfers to Tukde', () => {
  assert.equal(classifyReelRemainder(200).action, 'transfer_to_tukde');
  assert.equal(classifyReelRemainder(199.75).status, 'transferred_to_tukde');
});

test('a balance above 200 kg remains in Reel Stock', () => {
  assert.deepEqual(classifyReelRemainder(200.001), {
    action: 'keep_in_reel',
    status: 'partial',
    remainingWeightKg: 200.001
  });
});

test('rejects negative or invalid remainder weights', () => {
  assert.throws(() => classifyReelRemainder(-1), /non-negative/);
  assert.throws(() => classifyReelRemainder('unknown'), /non-negative/);
});
