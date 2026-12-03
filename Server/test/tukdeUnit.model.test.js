const test = require('node:test');
const assert = require('node:assert/strict');
const TukdeUnit = require('../src/models/TukdeUnit.model');

const base = {
  tukdeCode: 'TK-TEST-0001',
  quality: 'Natural',
  sourceGroup: 'Mixed Natural',
  originalWeightKg: '50.000',
  remainingWeightKg: '50.000',
  ratePerKg: '34.0000',
  weightSource: 'estimated'
};

test('accepts specified Tukde with width, BF and GSM', async () => {
  const item = new TukdeUnit({
    ...base,
    tukdeType: 'specified',
    widthInches: 32,
    bf: 18,
    gsm: 120,
    status: 'available'
  });
  await assert.doesNotReject(item.validate());
});

test('accepts mixed Tukde only as pending specification without guessed dimensions', async () => {
  const item = new TukdeUnit({
    ...base,
    tukdeType: 'mixed',
    widthInches: null,
    bf: null,
    gsm: null,
    status: 'pending_specification'
  });
  await assert.doesNotReject(item.validate());
});

test('rejects specified Tukde without all required dimensions', async () => {
  const item = new TukdeUnit({
    ...base,
    tukdeType: 'specified',
    widthInches: 32,
    bf: 18,
    status: 'available'
  });
  await assert.rejects(item.validate(), /Specified Tukde must have width, BF and GSM/i);
});

test('rejects mixed Tukde with invented dimensions or an available status', async () => {
  const withDimensions = new TukdeUnit({
    ...base,
    tukdeType: 'mixed',
    widthInches: 32,
    bf: 18,
    gsm: 120,
    status: 'pending_specification'
  });
  await assert.rejects(withDimensions.validate(), /Mixed Tukde cannot carry guessed dimensions/i);

  const available = new TukdeUnit({
    ...base,
    tukdeType: 'mixed',
    status: 'available'
  });
  await assert.rejects(available.validate(), /Mixed Tukde without dimensions must remain pending specification/i);
});

test('rejects remaining weight greater than original weight', async () => {
  const item = new TukdeUnit({
    ...base,
    tukdeType: 'mixed',
    status: 'pending_specification',
    remainingWeightKg: '51.000'
  });
  await assert.rejects(item.validate(), /remaining weight cannot exceed original weight/i);
});
