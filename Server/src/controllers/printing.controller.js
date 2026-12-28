const mongoose = require('mongoose');
const CutSheetBatch = require('../models/CutSheetBatch.model');
const PrintedSheetBatch = require('../models/PrintedSheetBatch.model');
const FacingMaterialBatch = require('../models/FacingMaterialBatch.model');
const StockMovement = require('../models/StockMovement.model');
const Sequence = require('../models/Sequence.model');
const writeAuditLog = require('../utils/writeAuditLog');
const { buildDateRangeFilter, isValidDateOnly } = require('../utils/dateFilters');

const num = value => Number(value?.toString?.() ?? value ?? 0);
const dec = value => mongoose.Types.Decimal128.fromString(String(Number(value).toFixed(3)));
const companyFilter = req => req.companyKey === 'nsb-industrial-solutions'
  ? { companyKey: 'nsb-industrial-solutions' }
  : { $or: [{ companyKey: 'sk-packaging' }, { companyKey: { $exists: false } }] };

exports.getCutSheetOptions = async (req, res) => {
  try {
    const batches = await CutSheetBatch.find({
      ...companyFilter(req),
      status: { $in: ['available', 'partially_used'] },
      remainingSheets: { $gt: 0 },
      remainingWeightKg: { $gt: 0 }
    }).sort({ cutDate: 1, createdAt: 1 }).limit(1000).lean();
    return res.json({ batches });
  } catch (error) {
    console.error('[PRINTING] Cut-sheet options failed:', error.message);
    return res.status(500).json({ message: 'Unable to load available cut-sheet stock.' });
  }
};

exports.getDuplexOptions = async (req, res) => {
  try {
    const batches = await FacingMaterialBatch.find({
      ...companyFilter(req), materialType: 'duplex',
      status: { $in: ['available', 'partial'] },
      remainingSheets: { $gt: 0 }, remainingWeightKg: { $gt: 0 }
    }).sort({ inwardDate: 1, createdAt: 1 }).limit(1000).lean();
    return res.json({ batches });
  } catch (error) {
    console.error('[PRINTING] Duplex options failed:', error.message);
    return res.status(500).json({ message: 'Unable to load available Duplex stock.' });
  }
};

// One availability list for every printed batch, regardless of whether its source was reel-cut paper or received Duplex.
exports.getPrintedBatches = async (req, res) => {
  try {
    const batches = await PrintedSheetBatch.find({
      ...companyFilter(req),
      status: { $in: ['available', 'partial'] },
      remainingSheets: { $gt: 0 },
      remainingWeightKg: { $gt: 0 }
    }).sort({ printDate: 1, createdAt: 1 }).limit(1000).lean();
    return res.json({ batches });
  } catch (error) {
    console.error('[PRINTING] Printed-sheet stock failed:', error.message);
    return res.status(500).json({ message: 'Unable to load printed-sheet stock.' });
  }
};

exports.getPrintingRuns = async (req, res) => {
  try {
    const filter = { ...companyFilter(req), ...buildDateRangeFilter(req.query.from, req.query.to, 'printDate') };
    const batches = await PrintedSheetBatch.find(filter).populate('sourceCutSheetBatchId', 'batchNumber').populate('sourceFacingBatchId', 'batchNumber materialType').sort({ printDate: -1, createdAt: -1 }).limit(500).lean();
    return res.json({ batches });
  } catch (error) {
    console.error('[PRINTING] History failed:', error.message);
    return res.status(500).json({ message: 'Unable to fetch printing history.' });
  }
};

exports.recordPrinting = async (req, res) => {
  if (req.body?.sourceType === 'duplex' && req.allowDuplexPrinting !== true) {
    return res.status(403).json({ message: 'Duplex printing must use the Pasting-authorized Duplex Printing action.' });
  }
  const {
    sourceType = 'cut_sheet', cutSheetBatchId, duplexBatchId,
    printDate: rawPrintDate, operatorName, machineName = '',
    printDescription = '', sheetsConsumed: rawSheetsConsumed, outputSheetCount: rawOutputCount,
    rejectedSheets: rawRejectedSheets = 0, outputWeightKg: rawOutputWeight,
    rejectedWeightKg: rawRejectedWeight = 0, printingCost: rawPrintingCost = 0, notes = ''
  } = req.body || {};
  const validSource = sourceType === 'duplex'
    ? mongoose.isValidObjectId(duplexBatchId)
    : sourceType === 'cut_sheet' && mongoose.isValidObjectId(cutSheetBatchId);
  if (!validSource || !isValidDateOnly(rawPrintDate) ||
      !String(operatorName || '').trim() || typeof machineName !== 'string' ||
      typeof printDescription !== 'string' || typeof notes !== 'string' ||
      printDescription.length > 160 || notes.length > 1000) {
    return res.status(400).json({ message: 'Select valid source stock and enter a valid date, operator and print details.' });
  }
  const sheetsConsumed = Number(rawSheetsConsumed);
  const outputSheetCount = Number(rawOutputCount);
  const rejectedSheets = Number(rawRejectedSheets);
  const outputWeightKg = Number(rawOutputWeight);
  const rejectedWeightKg = Number(rawRejectedWeight);
  const printingCost = Number(rawPrintingCost);
  if (![sheetsConsumed, outputSheetCount, rejectedSheets, outputWeightKg, rejectedWeightKg, printingCost].every(Number.isFinite) ||
      !Number.isInteger(sheetsConsumed) || sheetsConsumed < 1 ||
      !Number.isInteger(outputSheetCount) || outputSheetCount < 1 ||
      !Number.isInteger(rejectedSheets) || rejectedSheets < 0 ||
      outputSheetCount + rejectedSheets !== sheetsConsumed ||
      outputWeightKg <= 0 || rejectedWeightKg < 0 || printingCost < 0) {
    return res.status(400).json({ message: 'Good printed sheets plus rejected sheets must equal the quantity issued. Enter valid output weight and non-negative printing cost.' });
  }

  const printDate = new Date(rawPrintDate + 'T00:00:00+05:30');
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const source = sourceType === 'duplex'
        ? await FacingMaterialBatch.findOne({ _id: duplexBatchId, materialType: 'duplex', ...companyFilter(req) }).session(session)
        : await CutSheetBatch.findOne({ _id: cutSheetBatchId, ...companyFilter(req) }).session(session);
      const sourceSheets = sourceType === 'duplex' ? Number(source?.remainingSheets || 0) : Number(source?.remainingSheets || 0);
      const sourceWeight = sourceType === 'duplex' ? num(source?.remainingWeightKg) : num(source?.remainingWeightKg);
      const validStatus = sourceType === 'duplex'
        ? source && ['available', 'partial'].includes(source.status)
        : source && ['available', 'partially_used'].includes(source.status);
      if (!validStatus || sourceSheets < sheetsConsumed || sourceWeight <= 0) {
        const error = new Error('The selected source batch is unavailable or has insufficient balance.');
        error.statusCode = 409;
        throw error;
      }
      const inputWeightKg = Number((sourceWeight * sheetsConsumed / sourceSheets).toFixed(3));
      if (outputWeightKg + rejectedWeightKg > inputWeightKg + 0.01) {
        const error = new Error('Printed output plus rejected weight cannot exceed the source sheet weight issued.');
        error.statusCode = 400;
        throw error;
      }
      const remainingSheetsAfter = sourceSheets - sheetsConsumed;
      const remainingWeightAfter = Math.max(0, Number((sourceWeight - inputWeightKg).toFixed(3)));
      source.remainingSheets = remainingSheetsAfter;
      source.remainingWeightKg = dec(remainingWeightAfter);
      source.status = remainingSheetsAfter === 0 ? 'consumed' : sourceType === 'duplex' ? 'partial' : 'partially_used';
      await source.save({ session });

      const existing = await PrintedSheetBatch.countDocuments(companyFilter(req)).session(session);
      const sequence = await Sequence.findOneAndUpdate(
        { _id: 'printed-sheet-batch' },
        [{ $set: { value: { $add: [{ $max: [{ $ifNull: ['$value', existing] }, existing] }, 1] } } }],
        { returnDocument: 'after', upsert: true, session, updatePipeline: true }
      );
      const batchNumber = 'PR-' + String(sequence.value).padStart(6, '0');
      const sourceRate = sourceType === 'duplex' ? num(source.ratePerKg) : num(source.unitCostPerKg);
      const sourceMaterialCost = Number((inputWeightKg * sourceRate).toFixed(2));
      const totalMaterialCost = Number((sourceMaterialCost + printingCost).toFixed(2));
      const unitCostPerKg = Number((totalMaterialCost / outputWeightKg).toFixed(6));
      const [batch] = await PrintedSheetBatch.create([{
        companyKey: req.companyKey || 'sk-packaging',
        batchNumber,
        sourceCutSheetBatchId: sourceType === 'cut_sheet' ? source._id : null,
        sourceFacingBatchId: sourceType === 'duplex' ? source._id : null,
        sourceType,
        sourceMaterialType: sourceType === 'duplex' ? 'duplex' : 'cut_sheet',
        sourceBatchNumber: source.batchNumber,
        printDate, operatorName: String(operatorName).trim(), machineName: machineName.trim(),
        printDescription: printDescription.trim(), lengthInches: source.lengthInches, widthInches: source.widthInches,
        inputSheets: sheetsConsumed, rejectedSheets, sheetCount: outputSheetCount, remainingSheets: outputSheetCount,
        totalWeightKg: dec(outputWeightKg), remainingWeightKg: dec(outputWeightKg),
        sourceMaterialCost, printingCost, totalMaterialCost, unitCostPerKg,
        notes: notes.trim(), recordedBy: req.user?._id
      }], { session });

      await StockMovement.create([
        {
          companyKey: req.companyKey || 'sk-packaging', movementDate: printDate, movementType: 'printing',
          referenceId: source._id,
          referenceModel: sourceType === 'duplex' ? 'FacingMaterialBatch' : 'CutSheetBatch',
          itemType: sourceType === 'duplex' ? 'facing_material' : 'sheet',
          specificationSummary: (sourceType === 'duplex' ? 'Duplex ' : 'Cut sheets ') + source.batchNumber + ' | ' + source.lengthInches + 'x' + source.widthInches,
          quantityChange: -sheetsConsumed, weightChangeKg: dec(-inputWeightKg),
          notes: (sourceType === 'duplex' ? 'Duplex stock issued to printing ' : 'Cut sheets issued to printing ') + batchNumber, performedBy: req.user?._id
        },
        {
          companyKey: req.companyKey || 'sk-packaging', movementDate: printDate, movementType: 'printing',
          referenceId: batch._id, referenceModel: 'PrintedSheetBatch', itemType: 'sheet',
          specificationSummary: batchNumber + ' | printed ' + outputSheetCount + ' sheets',
          quantityChange: outputSheetCount, weightChangeKg: dec(outputWeightKg),
          notes: 'Printed sheets received from ' + source.batchNumber, performedBy: req.user?._id
        }
      ], { session, ordered: true });

      await writeAuditLog(req, {
        action: 'printing.recorded', entityType: 'PrintedSheetBatch', entityId: batch._id, entityLabel: batchNumber,
        summary: 'Printed ' + outputSheetCount + ' sheets from ' + source.batchNumber + (sourceType === 'duplex' ? ' Duplex stock.' : '.'),
        metadata: { sourceType, sourceBatchNumber: source.batchNumber, sourceBatchId: String(source._id), sheetsConsumed, outputSheetCount, rejectedSheets, inputWeightKg, outputWeightKg, printingCost, totalMaterialCost }
      }, session);
      result = batch;
    });
    return res.status(201).json({ message: sourceType === 'duplex' ? 'Duplex printing recorded. These sheets are now in the shared printed-sheet inventory for regular or die-cut Pasting.' : 'Printing recorded. These sheets are now in the shared printed-sheet inventory for Pasting.', batch: result });
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    console.error('[PRINTING] Save failed:', error.message);
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Printing failed; no stock changes were committed.' });
  } finally {
    await session.endSession();
  }
};

exports.recordDuplexPrinting = (req, res) => {
  req.allowDuplexPrinting = true;
  req.body = { ...(req.body || {}), sourceType: 'duplex' };
  return exports.recordPrinting(req, res);
};
