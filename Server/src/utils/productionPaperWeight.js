const SQUARE_INCHES_TO_SQUARE_METRES = 0.00064516;
const KG_PER_GSM_SQUARE_METRE = 0.001;
const EPSILON = 1e-9;

const roundKg = value => Number(Number(value).toFixed(6));

function asPositiveNumber(value, label) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    throw new TypeError(label + ' must be a positive number.');
  }
  return number;
}

/**
 * Allocates sheet area to the selected reels in their displayed order.
 * When a reel runs out, the next selected reel of that paper role supplies
 * the remaining area. This lets the operator record reel-in + sheet-out only.
 */
function calculateProductionPaperWeights({ inputSources, outputSheets, fluteTakeUpFactor }) {
  if (!Array.isArray(inputSources) || !Array.isArray(outputSheets) || !outputSheets.length) {
    throw new TypeError('Select input reels and at least one 2-ply output size.');
  }
  if (![1.5, 1.6].includes(Number(fluteTakeUpFactor))) {
    throw new TypeError('Flute take-up factor must be 1.50 or 1.60.');
  }

  const sources = inputSources.map((source, index) => {
    if (!source || !['plain_surface', 'flute'].includes(source.reelRole)) {
      throw new TypeError('Input reel ' + (index + 1) + ' needs a valid paper role.');
    }
    return {
      ...source,
      gsm: asPositiveNumber(source.gsm, 'Input reel GSM'),
      availableWeightKg: asPositiveNumber(source.availableWeightKg ?? source.remainingWeightKg, 'Input reel available weight'),
      remainingWeightKg: asPositiveNumber(source.availableWeightKg ?? source.remainingWeightKg, 'Input reel available weight'),
      consumedWeightKg: 0
    };
  });

  const roleSources = {
    plain_surface: sources.filter(source => source.reelRole === 'plain_surface'),
    flute: sources.filter(source => source.reelRole === 'flute')
  };
  if (!roleSources.plain_surface.length || !roleSources.flute.length) {
    throw new TypeError('Select at least one plain-surface reel and one flute reel.');
  }

  const consumeArea = (role, areaM2, lineLabel) => {
    let areaRemaining = areaM2;
    let weightConsumed = 0;
    const roleRows = roleSources[role];
    const paperFactor = role === 'flute' ? Number(fluteTakeUpFactor) : 1;

    for (const source of roleRows) {
      if (areaRemaining <= EPSILON) break;
      if (source.remainingWeightKg <= EPSILON) continue;

      const kgPerM2 = source.gsm * paperFactor * KG_PER_GSM_SQUARE_METRE;
      const availableAreaM2 = source.remainingWeightKg / kgPerM2;
      const useEntireSource = availableAreaM2 <= areaRemaining + EPSILON;
      const usedAreaM2 = useEntireSource ? availableAreaM2 : areaRemaining;
      const usedKg = useEntireSource
        ? source.remainingWeightKg
        : roundKg(usedAreaM2 * kgPerM2);

      source.consumedWeightKg = roundKg(source.consumedWeightKg + usedKg);
      source.remainingWeightKg = useEntireSource
        ? 0
        : Math.max(0, roundKg(source.remainingWeightKg - usedKg));
      areaRemaining = Math.max(0, areaRemaining - usedAreaM2);
      weightConsumed += usedKg;
    }

    if (areaRemaining > 0.000001) {
      const availableKg = roleRows.reduce((sum, source) => sum + source.remainingWeightKg, 0);
      throw Object.assign(
        new Error('Selected ' + (role === 'plain_surface' ? 'plain-surface' : 'flute') +
          ' reels do not contain enough stock for ' + lineLabel +
          '. Add the next reel in feed order. Remaining selected stock: ' + availableKg.toFixed(2) + ' kg.'),
        { statusCode: 409 }
      );
    }
    return roundKg(weightConsumed);
  };

  const outputs = outputSheets.map((output, index) => {
    const lengthInches = asPositiveNumber(output.lengthInches, 'Output line ' + (index + 1) + ' length');
    const widthInches = asPositiveNumber(output.widthInches, 'Output line ' + (index + 1) + ' width');
    const sheetCount = Number(output.sheetCount);
    if (!Number.isInteger(sheetCount) || sheetCount <= 0) {
      throw new TypeError('Output line ' + (index + 1) + ' sheet quantity must be a positive whole number.');
    }

    const areaM2 = lengthInches * widthInches * sheetCount * SQUARE_INCHES_TO_SQUARE_METRES;
    const plainPaperWeightKg = consumeArea('plain_surface', areaM2, 'output line ' + (index + 1));
    const flutePaperWeightKg = consumeArea('flute', areaM2, 'output line ' + (index + 1));
    return {
      ply: 2,
      lengthInches,
      widthInches,
      sheetCount,
      areaM2: Number(areaM2.toFixed(6)),
      plainPaperWeightKg,
      flutePaperWeightKg,
      totalWeightKg: roundKg(plainPaperWeightKg + flutePaperWeightKg)
    };
  });

  const consumedInputs = sources
    .filter(source => source.consumedWeightKg > 0)
    .map(source => ({
      ...source,
      weightConsumedKg: roundKg(source.consumedWeightKg)
    }));

  const plainPaperWeightKg = roundKg(outputs.reduce((sum, output) => sum + output.plainPaperWeightKg, 0));
  const flutePaperWeightKg = roundKg(outputs.reduce((sum, output) => sum + output.flutePaperWeightKg, 0));
  const totalPaperWeightKg = roundKg(outputs.reduce((sum, output) => sum + output.totalWeightKg, 0));
  const allocatedInputWeightKg = roundKg(consumedInputs.reduce((sum, input) => sum + input.weightConsumedKg, 0));

  if (Math.abs(allocatedInputWeightKg - totalPaperWeightKg) > 0.002) {
    throw new Error('Calculated input and output paper weights do not reconcile. Please review the output quantities.');
  }
  // Both sides are theoretical paper mass. Use output mass as the canonical
  // run total to avoid sub-gram floating-point differences in stock balance.
  const totalInputWeightKg = totalPaperWeightKg;

  return {
    outputs,
    consumedInputs,
    plainPaperWeightKg,
    flutePaperWeightKg,
    totalInputWeightKg,
    totalOutputWeightKg: totalPaperWeightKg,
    totalPaperWeightKg,
    fluteTakeUpFactor: Number(fluteTakeUpFactor)
  };
}

module.exports = {
  SQUARE_INCHES_TO_SQUARE_METRES,
  calculateProductionPaperWeights
};
