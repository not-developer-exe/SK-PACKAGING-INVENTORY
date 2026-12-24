const DEFAULT_TUKDE_TRANSFER_THRESHOLD_KG = 200;

function classifyReelRemainder(remainingWeightKg, thresholdKg = DEFAULT_TUKDE_TRANSFER_THRESHOLD_KG) {
  const remaining = Number(remainingWeightKg);
  const threshold = Number(thresholdKg);
  if (!Number.isFinite(remaining) || remaining < 0) {
    throw new TypeError('Remaining reel weight must be a finite, non-negative number.');
  }
  if (!Number.isFinite(threshold) || threshold <= 0) {
    throw new TypeError('Tukde transfer threshold must be a positive number.');
  }

  const normalizedRemaining = Number(remaining.toFixed(6));
  if (normalizedRemaining <= 0.000001) {
    return { action: 'mark_consumed', status: 'consumed', remainingWeightKg: 0 };
  }
  if (normalizedRemaining <= threshold) {
    return { action: 'transfer_to_tukde', status: 'transferred_to_tukde', remainingWeightKg: normalizedRemaining };
  }
  return { action: 'keep_in_reel', status: 'partial', remainingWeightKg: normalizedRemaining };
}

module.exports = {
  DEFAULT_TUKDE_TRANSFER_THRESHOLD_KG,
  classifyReelRemainder
};
