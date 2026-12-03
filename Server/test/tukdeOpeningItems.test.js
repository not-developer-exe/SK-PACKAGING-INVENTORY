const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeTukdeOpeningItems } = require('../src/utils/tukdeOpeningItems');

test('normalizes specified and mixed Tukde without assigning guessed mixed dimensions', () => {
  const result = normalizeTukdeOpeningItems([
    { tukdeType: 'specified', quality: 'Natural', widthInches: 32, bf: 18, gsm: 120, weightKg: 150, ratePerKg: 33.5, sourceGroup: '18BF Natural' },
    { tukdeType: 'mixed', quality: 'Natural', weightKg: 50, ratePerKg: 34, sourceGroup: 'Mixed Natural' }
  ]);

  assert.equal(result.totalPieces, 2);
  assert.equal(result.items[0].status, 'available');
  assert.equal(result.items[0].weightSource, 'estimated');
  assert.equal(result.items[1].status, 'pending_specification');
  assert.equal(result.items[1].widthInches, null);
  assert.equal(result.items[1].bf, null);
  assert.equal(result.items[1].gsm, null);
});

test('calculates total weight and value across opening Tukde items', () => {
  const result = normalizeTukdeOpeningItems([
    { tukdeType: 'specified', quality: 'Natural', widthInches: 40, bf: 12, gsm: 100, weightKg: 100, ratePerKg: 25, sourceGroup: '12BF Natural' },
    { tukdeType: 'mixed', quality: 'Natural', weightKg: 50, ratePerKg: 34, sourceGroup: 'Mixed Natural' }
  ]);

  assert.equal(result.totalWeightKg, 150);
  assert.equal(result.totalValue, 4200);
});

test('allows physically verified item weights when supplied explicitly', () => {
  const result = normalizeTukdeOpeningItems([
    { tukdeType: 'specified', quality: 'GY', widthInches: 28, bf: 22, gsm: 180, weightKg: 123.456, ratePerKg: 36.2, sourceGroup: '22BF GY', weightSource: 'verified' }
  ]);

  assert.equal(result.items[0].weightSource, 'verified');
});

test('rejects specified Tukde without all three dimensions', () => {
  assert.throws(() => normalizeTukdeOpeningItems([
    { tukdeType: 'specified', quality: 'Natural', widthInches: 40, bf: 12, weightKg: 100, ratePerKg: 25, sourceGroup: '12BF Natural' }
  ]), /requires positive width, BF and GSM/i);
});

test('rejects mixed Tukde when any dimension is supplied', () => {
  assert.throws(() => normalizeTukdeOpeningItems([
    { tukdeType: 'mixed', quality: 'Natural', widthInches: 40, weightKg: 50, ratePerKg: 34, sourceGroup: 'Mixed Natural' }
  ]), /must not contain guessed dimensions/i);
});

test('rejects zero, negative and non-finite weights or invalid rates', () => {
  for (const weightKg of [0, -1, NaN, 'abc']) {
    assert.throws(() => normalizeTukdeOpeningItems([
      { tukdeType: 'mixed', quality: 'Natural', weightKg, ratePerKg: 34, sourceGroup: 'Mixed Natural' }
    ]), /invalid type, quality, weight, rate/i);
  }
  assert.throws(() => normalizeTukdeOpeningItems([
    { tukdeType: 'mixed', quality: 'Natural', weightKg: 50, ratePerKg: -1, sourceGroup: 'Mixed Natural' }
  ]), /invalid type, quality, weight, rate/i);
});

test('rejects duplicate-like incomplete source data and oversized notes', () => {
  assert.throws(() => normalizeTukdeOpeningItems([
    { tukdeType: 'mixed', quality: 'Natural', weightKg: 50, ratePerKg: 34, sourceGroup: ' ' }
  ]), /invalid type, quality, weight, rate/i);
  assert.throws(() => normalizeTukdeOpeningItems([
    { tukdeType: 'mixed', quality: 'Natural', weightKg: 50, ratePerKg: 34, sourceGroup: 'Mixed Natural', notes: 'x'.repeat(501) }
  ]), /invalid type, quality, weight, rate/i);
});

test('requires between one and 500 opening items', () => {
  assert.throws(() => normalizeTukdeOpeningItems([]), /between 1 and 500/i);
  assert.throws(() => normalizeTukdeOpeningItems(Array.from({ length: 501 }, (_, i) => ({
    tukdeType: 'mixed', quality: 'Natural', weightKg: 1, ratePerKg: 1, sourceGroup: 'Mixed ' + i
  }))), /between 1 and 500/i);
});
