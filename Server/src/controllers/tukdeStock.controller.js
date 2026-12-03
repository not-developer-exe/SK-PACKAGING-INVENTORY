const mongoose = require('mongoose');
const TukdeUnit = require('../models/TukdeUnit.model');
const AuditLog = require('../models/AuditLog.model');

const companyFilter = (req) => req.companyKey === 'nsb-industrial-solutions'
  ? { companyKey: 'nsb-industrial-solutions' }
  : { $or: [{ companyKey: 'sk-packaging' }, { companyKey: { $exists: false } }] };

const asNumber = (value) => Number(value?.toString?.() ?? value ?? 0) || 0;

exports.getTukdeStock = async (req, res) => {
  try {
    const items = await TukdeUnit.find(companyFilter(req))
      .sort({ tukdeType: 1, bf: 1, gsm: 1, widthInches: 1, tukdeCode: 1 })
      .lean();

    const visible = items.filter(item => item.status !== 'consumed');
    const summary = visible.reduce((acc, item) => {
      const weight = asNumber(item.remainingWeightKg);
      const rate = asNumber(item.ratePerKg);
      acc.pieces += 1;
      acc.weightKg += weight;
      acc.value += weight * rate;
      if (item.weightSource === 'estimated') acc.estimatedPieces += 1;
      if (item.status === 'pending_specification') acc.pendingSpecificationPieces += 1;
      if (item.quality === 'GY') acc.gyPieces += 1;
      else acc.naturalPieces += 1;
      return acc;
    }, { pieces: 0, weightKg: 0, value: 0, estimatedPieces: 0, pendingSpecificationPieces: 0, gyPieces: 0, naturalPieces: 0 });

    return res.json({
      items: items.map(item => ({
        ...item,
        originalWeightKg: asNumber(item.originalWeightKg),
        remainingWeightKg: asNumber(item.remainingWeightKg),
        ratePerKg: asNumber(item.ratePerKg),
        stockValue: Number((asNumber(item.remainingWeightKg) * asNumber(item.ratePerKg)).toFixed(2))
      })),
      summary: {
        ...summary,
        weightKg: Number(summary.weightKg.toFixed(3)),
        value: Number(summary.value.toFixed(2))
      }
    });
  } catch (error) {
    console.error('[TUKDE STOCK] Fetch failed:', error.message);
    return res.status(500).json({ message: 'Unable to fetch Tukde stock.' });
  }
};

exports.verifyTukdeWeight = async (req, res) => {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ message: 'Only an admin can verify opening Tukde weights and specifications.' });
  }
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ message: 'Invalid Tukde item ID.' });
  }

  const weightKg = Number(req.body?.weightKg);
  if (!Number.isFinite(weightKg) || weightKg <= 0) {
    return res.status(400).json({ message: 'Enter a positive physically measured weight in kg.' });
  }

  try {
    const item = await TukdeUnit.findOne({ _id: req.params.id, ...companyFilter(req) });
    if (!item) return res.status(404).json({ message: 'Tukde item not found.' });
    if (item.status !== 'available' && item.status !== 'pending_specification') {
      return res.status(409).json({ message: 'Only unconsumed Tukde can be verified.' });
    }

    const width = req.body?.widthInches === undefined || req.body?.widthInches === '' ? item.widthInches : Number(req.body.widthInches);
    const bf = req.body?.bf === undefined || req.body?.bf === '' ? item.bf : Number(req.body.bf);
    const gsm = req.body?.gsm === undefined || req.body?.gsm === '' ? item.gsm : Number(req.body.gsm);
    const hasCompleteSpec = [width, bf, gsm].every(value => Number.isFinite(Number(value)) && Number(value) > 0);

    item.originalWeightKg = mongoose.Types.Decimal128.fromString(weightKg.toFixed(3));
    item.remainingWeightKg = mongoose.Types.Decimal128.fromString(weightKg.toFixed(3));
    item.weightSource = 'verified';
    if (hasCompleteSpec) {
      item.tukdeType = 'specified';
      item.widthInches = width;
      item.bf = bf;
      item.gsm = gsm;
      item.status = 'available';
    } else {
      item.tukdeType = 'mixed';
      item.widthInches = null;
      item.bf = null;
      item.gsm = null;
      item.status = 'pending_specification';
    }
    item.verifiedAt = new Date();
    item.verifiedBy = req.user._id;
    await item.save();

    await AuditLog.create({
      companyKey: req.companyKey || 'sk-packaging',
      action: 'tukde.weight_verified',
      entityType: 'TukdeUnit',
      entityId: item._id,
      entityLabel: item.tukdeCode,
      actorId: req.user._id,
      actorName: req.user.name,
      actorRole: req.user.role,
      summary: 'Tukde ' + item.tukdeCode + ' physically verified at ' + weightKg.toFixed(3) + ' kg.',
      metadata: {
        weightKg,
        tukdeType: item.tukdeType,
        quality: item.quality,
        widthInches: item.widthInches,
        bf: item.bf,
        gsm: item.gsm,
        status: item.status
      }
    });

    return res.json({ message: 'Tukde weight and available specification verified.', item });
  } catch (error) {
    console.error('[TUKDE STOCK] Verification failed:', error.message);
    return res.status(error.name === 'ValidationError' ? 400 : 500).json({ message: error.message || 'Unable to verify Tukde item.' });
  }
};
