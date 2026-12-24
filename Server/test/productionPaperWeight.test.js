const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateProductionPaperWeights } = require('../src/utils/productionPaperWeight');

const inputSources = (plainWeight = 1000, fluteWeight = 1000) => [
  { sourceType: 'reel', sourceId: 'plain-1', reelRole: 'plain_surface', gsm: 180, availableWeightKg: plainWeight },
  { sourceType: 'reel', sourceId: 'flute-1', reelRole: 'flute', gsm: 120, availableWeightKg: fluteWeight }
];

test('calculates plain and flute paper from sheet area, GSM and flute factor', () => {
  const result = calculateProductionPaperWeights({
    inputSources: inputSources(),
    outputSheets: [{ lengthInches: 25, widthInches: 40, sheetCount: 1000 }],
    fluteTakeUpFactor: 1.6
  });

  assert.equal(result.outputs.length, 1);
  assert.equal(result.outputs[0].plainPaperWeightKg, 116.1288);
  assert.equal(result.outputs[0].flutePaperWeightKg, 123.87072);
  assert.equal(result.outputs[0].totalWeightKg, 239.99952);
  assert.equal(result.totalInputWeightKg, result.totalOutputWeightKg);
  assert.equal(result.totalPaperWeightKg, 239.99952);
});

test('allocates output area through selected reels in feed order when the first reel runs out', () => {
  const result = calculateProductionPaperWeights({
    inputSources: [
      { sourceType: 'reel', sourceId: 'plain-1', reelRole: 'plain_surface', gsm: 180, availableWeightKg: 50 },
      { sourceType: 'reel', sourceId: 'plain-2', reelRole: 'plain_surface', gsm: 200, availableWeightKg: 500 },
      { sourceType: 'reel', sourceId: 'flute-1', reelRole: 'flute', gsm: 120, availableWeightKg: 1000 }
    ],
    outputSheets: [{ lengthInches: 25, widthInches: 40, sheetCount: 1000 }],
    fluteTakeUpFactor: 1.5
  });

  const firstPlain = result.consumedInputs.find(item => item.sourceId === 'plain-1');
  const secondPlain = result.consumedInputs.find(item => item.sourceId === 'plain-2');
  assert.equal(firstPlain.weightConsumedKg, 50);
  assert.ok(secondPlain.weightConsumedKg > 0);
  assert.equal(result.consumedInputs.find(item => item.sourceId === 'flute-1').weightConsumedKg, 116.1288);
});

test('supports multiple output sizes and calculates each line separately', () => {
  const result = calculateProductionPaperWeights({
    inputSources: inputSources(),
    outputSheets: [
      { lengthInches: 25, widthInches: 40, sheetCount: 500 },
      { lengthInches: 20, widthInches: 30, sheetCount: 250 }
    ],
    fluteTakeUpFactor: 1.5
  });

  assert.equal(result.outputs.length, 2);
  assert.ok(result.outputs[0].totalWeightKg > result.outputs[1].totalWeightKg);
  assert.ok(Math.abs(result.totalInputWeightKg - result.outputs.reduce((sum, row) => sum + row.totalWeightKg, 0)) < 0.002);
});

test('rejects a run when the selected reels cannot supply the requested sheet area', () => {
  assert.throws(() => calculateProductionPaperWeights({
    inputSources: inputSources(10, 10),
    outputSheets: [{ lengthInches: 25, widthInches: 40, sheetCount: 1000 }],
    fluteTakeUpFactor: 1.6
  }), /do not contain enough stock/);
});

test('requires at least one input for each paper role', () => {
  assert.throws(() => calculateProductionPaperWeights({
    inputSources: [
      { sourceType: 'reel', sourceId: 'plain-1', reelRole: 'plain_surface', gsm: 180, availableWeightKg: 1000 }
    ],
    outputSheets: [{ lengthInches: 25, widthInches: 40, sheetCount: 100 }],
    fluteTakeUpFactor: 1.5
  }), /plain-surface reel and one flute reel/);
});
