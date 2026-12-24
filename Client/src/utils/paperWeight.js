const INCHES_TO_SQUARE_METRES = 0.00064516;
const EPSILON = 1e-9;

const valueAsNumber = value => Number(value?.$numberDecimal ?? value ?? 0);
const roundKg = value => Number(Number(value).toFixed(6));

/**
 * UI preview of the same reel-order allocation performed by the API.
 * A reel is used until its calculated capacity is exhausted, then the next
 * selected reel for that role supplies the remaining sheet area.
 */
export function calculatePaperWeightPreview({ inputReels, availableReels, availableTukdes, outputSheets, fluteProfile }) {
  try {
    const fluteTakeUpFactor = fluteProfile === 'broad' ? 1.6 : 1.5;
    const sources = (inputReels || []).map((input, index) => {
      const sourceList = input.sourceType === 'tukde' ? availableTukdes : availableReels;
      const source = (sourceList || []).find(item => String(item._id) === String(input.reelId));
      if (!source) throw new Error('Select stock for input ' + (index + 1) + '.');
      const gsm = valueAsNumber(source.gsm);
      const remainingWeightKg = valueAsNumber(source.remainingWeightKg);
      if (!(gsm > 0) || !(remainingWeightKg > 0)) throw new Error('Selected stock is missing a valid GSM or available weight.');
      return {
        sourceType: input.sourceType === 'tukde' ? 'tukde' : 'reel',
        sourceId: source._id,
        reelId: input.sourceType === 'reel' ? source._id : null,
        tukdeId: input.sourceType === 'tukde' ? source._id : null,
        reelRole: input.reelRole,
        gsm,
        availableWeightKg: remainingWeightKg,
        remainingWeightKg,
        consumedWeightKg: 0,
        label: source.reelCode || source.tukdeCode || 'Selected stock'
      };
    });

    if (!sources.some(source => source.reelRole === 'plain_surface') ||
        !sources.some(source => source.reelRole === 'flute')) {
      throw new Error('Select at least one plain-surface reel and one flute reel.');
    }

    const byRole = {
      plain_surface: sources.filter(source => source.reelRole === 'plain_surface'),
      flute: sources.filter(source => source.reelRole === 'flute')
    };

    const consumeArea = (role, areaM2) => {
      let areaLeft = areaM2;
      let weight = 0;
      const factor = role === 'flute' ? fluteTakeUpFactor : 1;
      for (const source of byRole[role]) {
        if (areaLeft <= EPSILON) break;
        const density = source.gsm * factor / 1000;
        const capacity = source.remainingWeightKg / density;
        const useAll = capacity <= areaLeft + EPSILON;
        const areaUsed = useAll ? capacity : areaLeft;
        const usedKg = useAll ? source.remainingWeightKg : roundKg(areaUsed * density);
        source.remainingWeightKg = useAll ? 0 : Math.max(0, roundKg(source.remainingWeightKg - usedKg));
        source.consumedWeightKg = roundKg(source.consumedWeightKg + usedKg);
        areaLeft = Math.max(0, areaLeft - areaUsed);
        weight += usedKg;
      }
      if (areaLeft > 0.000001) {
        throw new Error('Not enough selected ' + (role === 'plain_surface' ? 'plain-surface' : 'flute') +
          ' stock. Add the next reel in feed order.');
      }
      return roundKg(weight);
    };

    const outputs = (outputSheets || []).map((output, index) => {
      const length = Number(output.lengthInches);
      const width = Number(output.widthInches);
      const count = Number(output.sheetCount);
      if (![length, width].every(value => Number.isFinite(value) && value > 0) ||
          !Number.isInteger(count) || count <= 0) {
        throw new Error('Enter valid sheet dimensions and quantity in output line ' + (index + 1) + '.');
      }
      const areaM2 = length * width * count * INCHES_TO_SQUARE_METRES;
      const plainPaperWeightKg = consumeArea('plain_surface', areaM2);
      const flutePaperWeightKg = consumeArea('flute', areaM2);
      return {
        ...output,
        plainPaperWeightKg,
        flutePaperWeightKg,
        totalWeightKg: roundKg(plainPaperWeightKg + flutePaperWeightKg)
      };
    });

    const totalPaperWeightKg = roundKg(outputs.reduce((sum, output) => sum + output.totalWeightKg, 0));
    const usedSources = sources.filter(source => source.consumedWeightKg > 0).map(source => ({
      ...source,
      weightConsumedKg: source.consumedWeightKg
    }));
    return {
      valid: true,
      error: '',
      outputs,
      usedSources,
      totalInputWeightKg: roundKg(usedSources.reduce((sum, source) => sum + source.weightConsumedKg, 0)),
      totalOutputWeightKg: totalPaperWeightKg,
      totalPaperWeightKg
    };
  } catch (error) {
    return { valid: false, error: error.message, outputs: [], usedSources: [], totalInputWeightKg: 0, totalOutputWeightKg: 0, totalPaperWeightKg: 0 };
  }
}
