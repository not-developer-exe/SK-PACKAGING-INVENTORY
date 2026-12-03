function normalizeTukdeOpeningItems(items) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 500) {
    throw new TypeError('Provide between 1 and 500 Tukde items.');
  }

  const normalized = items.map((item, index) => {
    const line = index + 1;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new TypeError('Tukde item ' + line + ' must be a valid object.');
    }

    const tukdeType = item.tukdeType;
    const quality = item.quality;
    const weightKg = Number(item.weightKg);
    const ratePerKg = Number(item.ratePerKg);
    const sourceGroup = typeof item.sourceGroup === 'string' ? item.sourceGroup.trim() : '';
    const widthInches = item.widthInches === undefined || item.widthInches === null || item.widthInches === '' ? null : Number(item.widthInches);
    const bf = item.bf === undefined || item.bf === null || item.bf === '' ? null : Number(item.bf);
    const gsm = item.gsm === undefined || item.gsm === null || item.gsm === '' ? null : Number(item.gsm);
    const sourceRow = item.sourceRow === undefined || item.sourceRow === null || item.sourceRow === '' ? null : Number(item.sourceRow);
    const weightSource = item.weightSource === undefined ? 'estimated' : item.weightSource;
    const notes = item.notes === undefined ? '' : item.notes;

    if (!['specified', 'mixed'].includes(tukdeType) || !['Natural', 'GY'].includes(quality) ||
        !Number.isFinite(weightKg) || weightKg <= 0 || !Number.isFinite(ratePerKg) || ratePerKg < 0 ||
        !sourceGroup || sourceGroup.length > 120 || !['estimated', 'verified'].includes(weightSource) ||
        typeof notes !== 'string' || notes.length > 500 ||
        (sourceRow !== null && (!Number.isInteger(sourceRow) || sourceRow < 1))) {
      throw new TypeError('Tukde item ' + line + ' has an invalid type, quality, weight, rate, source group or source reference.');
    }

    const hasAnySpecification = [widthInches, bf, gsm].some(value => value !== null);
    const hasCompleteSpecification = [widthInches, bf, gsm].every(value => Number.isFinite(value) && value > 0);
    if ((tukdeType === 'specified' && !hasCompleteSpecification) ||
        (tukdeType === 'mixed' && hasAnySpecification)) {
      throw new TypeError(tukdeType === 'specified'
        ? 'Specified Tukde item ' + line + ' requires positive width, BF and GSM.'
        : 'Mixed Tukde item ' + line + ' must not contain guessed dimensions.');
    }

    return {
      tukdeType,
      quality,
      widthInches: tukdeType === 'specified' ? widthInches : null,
      bf: tukdeType === 'specified' ? bf : null,
      gsm: tukdeType === 'specified' ? gsm : null,
      weightKg,
      ratePerKg,
      sourceGroup,
      sourceRow,
      weightSource,
      notes,
      status: tukdeType === 'mixed' ? 'pending_specification' : 'available'
    };
  });

  const totalPieces = normalized.length;
  const totalWeightKg = normalized.reduce((sum, item) => sum + item.weightKg, 0);
  const totalValue = Number(normalized.reduce((sum, item) => sum + item.weightKg * item.ratePerKg, 0).toFixed(2));

  return { items: normalized, totalPieces, totalWeightKg, totalValue };
}

module.exports = { normalizeTukdeOpeningItems };
