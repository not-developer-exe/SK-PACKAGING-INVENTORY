function roundKg(value) { return Number(Number(value).toFixed(3)); }

function calculateReelWeightCorrection({ originalWeightKg, remainingWeightKg, newOriginalWeightKg }) {
  const original = Number(originalWeightKg);
  const remaining = Number(remainingWeightKg);
  const target = Number(newOriginalWeightKg);
  if (![original, remaining, target].every(Number.isFinite) || original <= 0 || remaining < 0 || target <= 0) {
    throw new Error('Reel weights must be finite, the original and corrected weights must be positive, and remaining weight cannot be negative.');
  }
  if (remaining - original > 0.001) throw new Error('Current remaining weight cannot exceed the original reel weight.');

  const consumedWeightKg = roundKg(original - remaining);
  const correctedRemainingWeightKg = roundKg(remaining + (target - original));
  if (correctedRemainingWeightKg < -0.001) {
    throw new Error('The corrected original weight is lower than the quantity already recorded as consumed. Verify the reel history before reducing its original weight.');
  }
  const correctedOriginalWeightKg = roundKg(target);
  const newRemainingWeightKg = Math.max(0, correctedRemainingWeightKg);
  if (newRemainingWeightKg - correctedOriginalWeightKg > 0.001) throw new Error('Corrected remaining weight cannot exceed corrected original weight.');
  return {
    newOriginalWeightKg: correctedOriginalWeightKg,
    newRemainingWeightKg,
    consumedWeightKg,
    deltaKg: roundKg(correctedOriginalWeightKg - roundKg(original)),
    status: newRemainingWeightKg === 0 ? 'consumed' : newRemainingWeightKg < correctedOriginalWeightKg ? 'partial' : 'available'
  };
}
module.exports = { calculateReelWeightCorrection };
