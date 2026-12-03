const mongoose = require('mongoose');
const TukdeUnit = require('../models/TukdeUnit.model');
const AuditLog = require('../models/AuditLog.model');
const TukdeOpeningImport = require('../models/TukdeOpeningImport.model');
const StockMovement = require('../models/StockMovement.model');
const Sequence = require('../models/Sequence.model');
const { isValidDateOnly } = require('../utils/dateFilters');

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

exports.createOpeningTukdeStock = async (req, res) => {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ message: 'Only an admin can post Tukde opening stock.' });
  }

  const {
    importReference,
    stockDate,
    reason,
    sourceWorkbook = 'STOCK oct.(3).xlsx',
    sourceSheet = 'reel stock',
    items
  } = req.body || {};

  if (typeof importReference !== 'string' || importReference.trim().length < 5 || importReference.trim().length > 100 ||
      !isValidDateOnly(stockDate) || typeof reason !== 'string' || reason.trim().length < 5 ||
      !Array.isArray(items) || items.length < 1 || items.length > 500 ||
      typeof sourceWorkbook !== 'string' || !sourceWorkbook.trim() ||
      typeof sourceSheet !== 'string' || !sourceSheet.trim()) {
    return res.status(400).json({ message: 'Provide an import reference, valid stock date, reason, source workbook/sheet and 1–500 Tukde items.' });
  }

  const normalizedItems = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return res.status(400).json({ message: 'Every Tukde item must be a valid object.' });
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
      return res.status(400).json({ message: 'Tukde item ' + (index + 1) + ' has an invalid type, quality, weight, rate, source group or source reference.' });
    }

    const hasAnySpecification = [widthInches, bf, gsm].some(value => value !== null);
    const hasCompleteSpecification = [widthInches, bf, gsm].every(value => Number.isFinite(value) && value > 0);
    if ((tukdeType === 'specified' && !hasCompleteSpecification) ||
        (tukdeType === 'mixed' && hasAnySpecification)) {
      return res.status(400).json({
        message: tukdeType === 'specified'
          ? 'Specified Tukde item ' + (index + 1) + ' requires positive width, BF and GSM.'
          : 'Mixed Tukde item ' + (index + 1) + ' must not contain guessed dimensions.'
      });
    }

    normalizedItems.push({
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
    });
  }

  const totalPieces = normalizedItems.length;
  const totalWeightKg = normalizedItems.reduce((sum, item) => sum + item.weightKg, 0);
  const totalValue = Number(normalizedItems.reduce((sum, item) => sum + item.weightKg * item.ratePerKg, 0).toFixed(2));
  const parsedStockDate = new Date(stockDate + 'T00:00:00+05:30');
  const session = await mongoose.startSession();

  try {
    let result;
    await session.withTransaction(async () => {
      const existing = await TukdeOpeningImport.findOne({
        importReference: importReference.trim(),
        ...companyFilter(req)
      }).session(session);
      if (existing) {
        const error = new Error('This Tukde opening import reference has already been posted. No duplicate stock was created.');
        error.statusCode = 409;
        throw error;
      }

      const existingCount = await TukdeUnit.countDocuments(companyFilter(req)).session(session);
      const sequence = await Sequence.findOneAndUpdate(
        { _id: 'tukde-unit' },
        [{ $set: { value: { $add: [{ $max: [{ $ifNull: ['$value', existingCount] }, existingCount] }, totalPieces] } } }],
        { new: true, upsert: true, session, updatePipeline: true }
      );
      let codeCounter = sequence.value - totalPieces;

      const [importRecord] = await TukdeOpeningImport.create([{
        companyKey: req.companyKey || 'sk-packaging',
        importReference: importReference.trim(),
        stockDate: parsedStockDate,
        reason: reason.trim(),
        sourceWorkbook: sourceWorkbook.trim(),
        sourceSheet: sourceSheet.trim(),
        totalPieces,
        totalWeightKg: mongoose.Types.Decimal128.fromString(totalWeightKg.toFixed(3)),
        totalValue: mongoose.Types.Decimal128.fromString(totalValue.toFixed(2)),
        itemIds: [],
        createdBy: req.user._id
      }], { session });

      const documents = normalizedItems.map(item => {
        codeCounter += 1;
        return {
          companyKey: req.companyKey || 'sk-packaging',
          tukdeCode: 'TK-' + String(codeCounter).padStart(6, '0'),
          tukdeType: item.tukdeType,
          quality: item.quality,
          widthInches: item.widthInches,
          bf: item.bf,
          gsm: item.gsm,
          sourceType: 'opening_balance',
          openingImportId: importRecord._id,
          sourceGroup: item.sourceGroup,
          sourceWorkbook: sourceWorkbook.trim(),
          sourceSheet: sourceSheet.trim(),
          sourceRow: item.sourceRow,
          batchReference: importReference.trim(),
          weightSource: item.weightSource,
          originalWeightKg: mongoose.Types.Decimal128.fromString(item.weightKg.toFixed(3)),
          remainingWeightKg: mongoose.Types.Decimal128.fromString(item.weightKg.toFixed(3)),
          ratePerKg: mongoose.Types.Decimal128.fromString(item.ratePerKg.toFixed(4)),
          status: item.status,
          notes: item.notes,
          recordedBy: req.user._id
        };
      });

      const createdItems = await TukdeUnit.create(documents, { session, ordered: true });
      importRecord.itemIds = createdItems.map(item => item._id);
      await importRecord.save({ session });

      const movements = createdItems.map((item, index) => {
        const source = normalizedItems[index];
        const specification = source.tukdeType === 'mixed'
          ? source.sourceGroup + ' | ' + source.quality + ' | pending specification'
          : source.widthInches + '" | BF ' + source.bf + ' | ' + source.gsm + ' GSM | ' + source.quality;
        return {
          companyKey: req.companyKey || 'sk-packaging',
          movementDate: parsedStockDate,
          movementType: 'adjustment',
          referenceId: item._id,
          referenceModel: 'TukdeUnit',
          itemType: 'tukde',
          specificationSummary: item.tukdeCode + ' | ' + specification,
          quantityChange: 1,
          weightChangeKg: mongoose.Types.Decimal128.fromString(source.weightKg.toFixed(3)),
          notes: 'Tukde opening stock ' + importReference.trim() + ' · ' + source.sourceGroup,
          performedBy: req.user._id
        };
      });
      await StockMovement.create(movements, { session, ordered: true });

      await AuditLog.create([{
        companyKey: req.companyKey || 'sk-packaging',
        action: 'tukde.opening_stock_imported',
        entityType: 'TukdeOpeningImport',
        entityId: importRecord._id,
        entityLabel: importReference.trim(),
        actorId: req.user._id,
        actorName: req.user.name,
        actorRole: req.user.role,
        summary: 'Tukde opening stock posted: ' + totalPieces + ' pieces / ' + totalWeightKg.toFixed(3) + ' kg.',
        metadata: {
          stockDate,
          sourceWorkbook: sourceWorkbook.trim(),
          sourceSheet: sourceSheet.trim(),
          totalPieces,
          totalWeightKg,
          totalValue,
          specifiedPieces: normalizedItems.filter(item => item.tukdeType === 'specified').length,
          mixedPendingSpecificationPieces: normalizedItems.filter(item => item.tukdeType === 'mixed').length,
          estimatedWeightPieces: normalizedItems.filter(item => item.weightSource === 'estimated').length
        }
      }], { session });

      result = importRecord;
    });

    return res.status(201).json({
      message: 'Tukde opening stock posted, movement ledger updated and import audited.',
      import: result,
      totals: { totalPieces, totalWeightKg: Number(totalWeightKg.toFixed(3)), totalValue }
    });
  } catch (error) {
    console.error('[TUKDE STOCK] Opening import failed:', error.message);
    const statusCode = error.statusCode || (error.code === 11000 ? 409 : error.name === 'ValidationError' || error.name === 'CastError' ? 400 : 500);
    return res.status(statusCode).json({
      message: statusCode >= 500 ? 'Tukde opening stock import failed. No changes were committed.' : error.message
    });
  } finally {
    await session.endSession();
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
