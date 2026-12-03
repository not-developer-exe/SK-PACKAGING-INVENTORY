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

  const specificationKeys = ['widthInches', 'bf', 'gsm'];
  const suppliedSpecification = specificationKeys.map(key => req.body?.[key] !== undefined && req.body?.[key] !== '');
  if (suppliedSpecification.some(Boolean) && !suppliedSpecification.every(Boolean)) {
    return res.status(400).json({ message: 'To verify dimensions, provide width, BF and GSM together. Leave all three blank for mixed Tukde.' });
  }

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const item = await TukdeUnit.findOne({
        _id: req.params.id,
        ...companyFilter(req),
        status: { $in: ['available', 'pending_specification'] }
      }).session(session);

      if (!item) {
        const error = new Error('Tukde item not found or no longer eligible for verification.');
        error.statusCode = 409;
        throw error;
      }

      const hasSubmittedSpecification = suppliedSpecification.every(Boolean);
      const width = hasSubmittedSpecification ? Number(req.body.widthInches) : item.widthInches;
      const bf = hasSubmittedSpecification ? Number(req.body.bf) : item.bf;
      const gsm = hasSubmittedSpecification ? Number(req.body.gsm) : item.gsm;
      if (hasSubmittedSpecification && ![width, bf, gsm].every(value => Number.isFinite(value) && value > 0)) {
        const error = new Error('Width, BF and GSM must all be positive numbers.');
        error.statusCode = 400;
        throw error;
      }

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
      await item.save({ session });

      await AuditLog.create([{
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
      }], { session });

      result = item.toObject();
    });

    return res.json({ message: 'Tukde weight and available specification verified.', item: result });
  } catch (error) {
    console.error('[TUKDE STOCK] Verification failed:', error.message);
    const statusCode = error.statusCode || (error.name === 'ValidationError' || error.name === 'CastError' ? 400 : 500);
    return res.status(statusCode).json({
      message: statusCode >= 500 ? 'Unable to verify Tukde stock. No changes were committed.' : error.message
    });
  } finally {
    await session.endSession();
  }
};
