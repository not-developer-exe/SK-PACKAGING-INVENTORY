const SQUARE_INCHES_TO_SQUARE_METRES = 0.00064516;
const EPSILON = 1e-9;
const roundKg = value => Number(Number(value).toFixed(6));

function positive(value, label) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    throw new TypeError(label + ' must be a positive number.');
  }
  return number;
}

/**
 * Calculates single-ply cut-sheet paper weight from sheet area and each
 * selected source lot's GSM. If a reel runs out, the next selected lot feeds
 * the remaining area. Recoverable trim waste is separately measured, then
 * allocated as additional stock consumption in the same feed order.
 */
function calculateCutSheetPaperWeights({
  inputSources,
  lengthInches,
  widthInches,
  sheetCount,
  recoverableWasteKg = 0
}) {
  if (!Array.isArray(inputSources) || inputSources.length < 1 || inputSources.length > 10) {
    throw new TypeError('Select between 1 and 10 source reels or verified Tukde items.');
  }

  const length = positive(lengthInches, 'Sheet length');
  const width = positive(widthInches, 'Sheet width');
  const count = Number(sheetCount);
  if (!Number.isInteger(count) || count <= 0) {
    throw new TypeError('Sheet quantity must be a positive whole number.');
  }

  const wasteKg = Number(recoverableWasteKg);
  if (!Number.isFinite(wasteKg) || wasteKg < 0) {
    throw new TypeError('Recoverable waste must be a finite, non-negative weight.');
  }

  const seen = new Set();
  const sources = inputSources.map((source, index) => {
    if (!source || !['reel', 'tukde'].includes(source.sourceType)) {
      throw new TypeError('Source ' + (index + 1) + ' must be a reel or Tukde item.');
    }
    const id = String(source.sourceId || source.reelId || source.tukdeId || '');
    if (!id || seen.has(source.sourceType + ':' + id)) {
      throw new TypeError('Each source stock lot can only be selected once.');
    }
    seen.add(source.sourceType + ':' + id);

    const gsm = positive(source.gsm, 'Source GSM');
    const availableWeightKg = positive(
      source.availableWeightKg ?? source.remainingWeightKg,
      'Source available weight'
    );
    return {
      ...source,
      sourceId: id,
      gsm,
      availableWeightKg,
      remainingWeightKg: availableWeightKg,
      sheetWeightKg: 0,
      recoverableWasteKg: 0,
      weightConsumedKg: 0
    };
  });

  const totalAreaM2 = length * width * count * SQUARE_INCHES_TO_SQUARE_METRES;
  let areaRemainingM2 = totalAreaM2;

  for (const source of sources) {
    if (areaRemainingM2 <= EPSILON) break;
    const kgPerSquareMetre = source.gsm / 1000;
    const availableAreaM2 = source.remainingWeightKg / kgPerSquareMetre;
    const usesWholeSource = availableAreaM2 <= areaRemainingM2 + EPSILON;
    const areaUsedM2 = usesWholeSource ? availableAreaM2 : areaRemainingM2;
    const usedKg = usesWholeSource
      ? source.remainingWeightKg
      : roundKg(areaUsedM2 * kgPerSquareMetre);

    source.sheetWeightKg = roundKg(source.sheetWeightKg + usedKg);
    source.weightConsumedKg = roundKg(source.weightConsumedKg + usedKg);
    source.remainingWeightKg = usesWholeSource
      ? 0
      : Math.max(0, roundKg(source.remainingWeightKg - usedKg));
    areaRemainingM2 = Math.max(0, areaRemainingM2 - areaUsedM2);
  }

  if (areaRemainingM2 > 0.000001) {
    const availableKg = roundKg(sources.reduce((sum, source) => sum + source.remainingWeightKg, 0));
    throw Object.assign(
      new Error('Selected reels/Tukde do not contain enough paper for the requested cut sheets. Add the next source lot in feed order. Remaining selected stock: ' + availableKg.toFixed(3) + ' kg.'),
      { statusCode: 409 }
    );
  }

  let wasteRemainingKg = roundKg(wasteKg);
  for (const source of sources) {
    if (wasteRemainingKg <= EPSILON) break;
    if (source.remainingWeightKg <= EPSILON) continue;
    const usedWasteKg = Math.min(source.remainingWeightKg, wasteRemainingKg);
    source.recoverableWasteKg = roundKg(source.recoverableWasteKg + usedWasteKg);
    source.weightConsumedKg = roundKg(source.weightConsumedKg + usedWasteKg);
    source.remainingWeightKg = Math.max(0, roundKg(source.remainingWeightKg - usedWasteKg));
    wasteRemainingKg = Math.max(0, roundKg(wasteRemainingKg - usedWasteKg));
  }

  if (wasteRemainingKg > 0.000001) {
    throw Object.assign(
      new Error('Selected source stock does not have enough remaining weight to cover the recoverable waste entered.'),
      { statusCode: 409 }
    );
  }

  const consumedInputs = sources
    .filter(source => source.weightConsumedKg > 0)
    .map(source => ({
      ...source,
      sheetWeightKg: roundKg(source.sheetWeightKg),
      recoverableWasteKg: roundKg(source.recoverableWasteKg),
      weightConsumedKg: roundKg(source.weightConsumedKg)
    }));

  const outputWeightKg = roundKg(consumedInputs.reduce((sum, source) => sum + source.sheetWeightKg, 0));
  const totalRecoverableWasteKg = roundKg(consumedInputs.reduce((sum, source) => sum + source.recoverableWasteKg, 0));
  const totalInputWeightKg = roundKg(consumedInputs.reduce((sum, source) => sum + source.weightConsumedKg, 0));

  if (Math.abs(totalInputWeightKg - outputWeightKg - totalRecoverableWasteKg) > 0.002) {
    throw new Error('Calculated source consumption does not reconcile with sheet output and recoverable waste.');
  }

  return {
    lengthInches: length,
    widthInches: width,
    sheetCount: count,
    totalAreaM2: Number(totalAreaM2.toFixed(6)),
    outputWeightKg,
    recoverableWasteKg: totalRecoverableWasteKg,
    totalInputWeightKg,
    processLossKg: 0,
    consumedInputs
  };
}

module.exports = {
  SQUARE_INCHES_TO_SQUARE_METRES,
  calculateCutSheetPaperWeights
};
