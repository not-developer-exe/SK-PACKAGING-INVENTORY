const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateCutSheetPaperWeights } = require('../src/utils/cutSheetPaperWeight');

const source = (sourceId, gsm, availableWeightKg, sourceType = 'reel') => ({
  sourceType, sourceId, gsm, availableWeightKg
});

test('calculates single-ply cut-sheet weight from dimensions, quantity and GSM', () => {
  const result = calculateCutSheetPaperWeights({
    inputSources: [source('r1', 180, 500)],
    lengthInches: 25,
    widthInches: 40,
    sheetCount: 1000
  });

  assert.equal(result.totalAreaM2, 645.16);
  assert.equal(result.outputWeightKg, 116.1288);
  assert.equal(result.recoverableWasteKg, 0);
  assert.equal(result.totalInputWeightKg, 116.1288);
  assert.equal(result.consumedInputs[0].weightConsumedKg, 116.1288);
  assert.equal(result.consumedInputs[0].remainingWeightKg, 383.8712);
});

test('allocates sheet area to source reels in selected feed order', () => {
  const result = calculateCutSheetPaperWeights({
    inputSources: [
      source('r1', 180, 50),
      source('r2', 200, 500)
    ],
    lengthInches: 25,
    widthInches: 40,
    sheetCount: 1000
  });

  assert.equal(result.consumedInputs.length, 2);
  assert.equal(result.consumedInputs[0].sheetWeightKg, 50);
  assert.equal(result.consumedInputs[0].remainingWeightKg, 0);
  assert.ok(result.consumedInputs[1].sheetWeightKg > 0);
  assert.ok(Math.abs(result.outputWeightKg - 123.47644) < 0.00001);
});

test('adds recoverable scrap to the stock deduction without inflating good-sheet weight', () => {
  const result = calculateCutSheetPaperWeights({
    inputSources: [source('r1', 180, 500)],
    lengthInches: 25,
    widthInches: 40,
    sheetCount: 1000,
    recoverableWasteKg: 10
  });

  assert.equal(result.outputWeightKg, 116.1288);
  assert.equal(result.recoverableWasteKg, 10);
  assert.equal(result.totalInputWeightKg, 126.1288);
  assert.equal(result.consumedInputs[0].weightConsumedKg, 126.1288);
  assert.equal(result.consumedInputs[0].remainingWeightKg, 373.8712);
});

test('supports a verified Tukde as a source lot', () => {
  const result = calculateCutSheetPaperWeights({
    inputSources: [source('tk1', 140, 100, 'tukde')],
    lengthInches: 20,
    widthInches: 30,
    sheetCount: 100
  });
  assert.equal(result.consumedInputs[0].sourceType, 'tukde');
  assert.equal(result.outputWeightKg, 10.838688);
});

test('rejects insufficient selected source stock', () => {
  assert.throws(() => calculateCutSheetPaperWeights({
    inputSources: [source('r1', 180, 1)],
    lengthInches: 25,
    widthInches: 40,
    sheetCount: 1000
  }), /do not contain enough paper/);
});

test('rejects waste above the remaining selected stock', () => {
  assert.throws(() => calculateCutSheetPaperWeights({
    inputSources: [source('r1', 180, 117)],
    lengthInches: 25,
    widthInches: 40,
    sheetCount: 1000,
    recoverableWasteKg: 2
  }), /does not have enough remaining weight/);
});

test('rejects invalid dimensions, counts, GSM and duplicate source lots', () => {
  assert.throws(() => calculateCutSheetPaperWeights({
    inputSources: [source('r1', 180, 500)],
    lengthInches: 0,
    widthInches: 40,
    sheetCount: 1000
  }), /Sheet length/);
  assert.throws(() => calculateCutSheetPaperWeights({
    inputSources: [source('r1', 180, 500)],
    lengthInches: 25,
    widthInches: 40,
    sheetCount: 1.5
  }), /whole number/);
  assert.throws(() => calculateCutSheetPaperWeights({
    inputSources: [source('r1', 0, 500)],
    lengthInches: 25,
    widthInches: 40,
    sheetCount: 1000
  }), /Source GSM/);
  assert.throws(() => calculateCutSheetPaperWeights({
    inputSources: [source('r1', 180, 500), source('r1', 180, 500)],
    lengthInches: 25,
    widthInches: 40,
    sheetCount: 1000
  }), /only be selected once/);
});
