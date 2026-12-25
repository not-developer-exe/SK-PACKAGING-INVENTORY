const mongoose = require('mongoose');
const TukdeUnit = require('../models/TukdeUnit.model');
const StockMovement = require('../models/StockMovement.model');
const { calculateMaterialCost } = require('./materialCosting');

const companyFilter = (req) => req.companyKey === 'nsb-industrial-solutions'
  ? { companyKey: 'nsb-industrial-solutions' }
  : { $or: [{ companyKey: 'sk-packaging' }, { companyKey: { $exists: false } }] };

async function issueTukde({ req, session, tukdeId, weightKg, movementDate, movementType, reference, notes }) {
  const weight = Number(weightKg);
  if (!mongoose.isValidObjectId(tukdeId) || !Number.isFinite(weight) || weight <= 0) {
    const error = new Error('Select a valid Tukde item and enter a positive consumed weight.');
    error.statusCode = 400;
    throw error;
  }

  const eligible = {
    _id: tukdeId,
    ...companyFilter(req),
    tukdeType: 'specified',
    weightSource: 'verified',
    status: { $in: ['available', 'partial'] }
  };
  const tukde = await TukdeUnit.findOne(eligible).session(session);
  if (!tukde) {
    const error = new Error('This Tukde is unavailable or not verified. Only specified, physically verified Tukde can be issued.');
    error.statusCode = 409;
    throw error;
  }

  const current = Number(tukde.remainingWeightKg.toString());
  if (!Number.isFinite(current) || current + 1e-9 < weight) {
    const error = new Error('Insufficient balance in Tukde ' + tukde.tukdeCode + '. Available: ' + current + ' kg, requested: ' + weight + ' kg.');
    error.statusCode = 409;
    throw error;
  }

  const next = Math.max(0, Number((current - weight).toFixed(6)));
  const updated = await TukdeUnit.findOneAndUpdate(
    { ...eligible, _id: tukde._id, remainingWeightKg: tukde.remainingWeightKg, status: tukde.status },
    { $set: {
      remainingWeightKg: mongoose.Types.Decimal128.fromString(String(next)),
      status: next <= 1e-9 ? 'consumed' : 'partial'
    } },
    { returnDocument: 'after', session }
  );
  if (!updated) {
    const error = new Error('Tukde ' + tukde.tukdeCode + ' stock changed during this entry. Refresh and try again.');
    error.statusCode = 409;
    throw error;
  }

  const ratePerKg = Number(tukde.ratePerKg.toString());
  const materialCost = calculateMaterialCost(weight, ratePerKg);
  await StockMovement.create([{
    companyKey: req.companyKey || 'sk-packaging',
    movementDate,
    movementType,
    referenceId: tukde._id,
    referenceModel: 'TukdeUnit',
    itemType: 'tukde',
    specificationSummary: 'Tukde ' + tukde.tukdeCode + ' | ' + tukde.widthInches + '" | BF ' + tukde.bf + ' | ' + tukde.gsm + ' GSM | ' + reference,
    quantityChange: next <= 1e-9 ? -1 : 0,
    weightChangeKg: mongoose.Types.Decimal128.fromString(String(-weight)),
    notes: notes || ('Issued Tukde ' + tukde.tukdeCode + ' for ' + reference),
    performedBy: req.user?._id
  }], { session });

  return {
    tukdeId: tukde._id,
    tukdeCode: tukde.tukdeCode,
    reelCode: tukde.tukdeCode,
    actualWidthInches: Number(tukde.widthInches),
    bf: Number(tukde.bf),
    gsm: Number(tukde.gsm),
    quality: tukde.quality,
    landedRatePerKg: ratePerKg,
    materialCost,
    weightConsumedKg: weight
  };
}

module.exports = issueTukde;
