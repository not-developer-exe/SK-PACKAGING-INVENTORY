const mongoose = require('mongoose');
const CorrugatedSheet = require('../models/CorrugatedSheet.model');
const DieCutRun = require('../models/DieCutRun.model');
const FinishedBox = require('../models/FinishedBox.model');
const StockMovement = require('../models/StockMovement.model');
const Sequence = require('../models/Sequence.model');
const Dispatch = require('../models/Dispatch.model');
const writeAuditLog = require('../utils/writeAuditLog');
const { isValidDateOnly } = require('../utils/dateFilters');

const num = value => Number(value?.toString?.() ?? value ?? 0);
const dec = value => mongoose.Types.Decimal128.fromString(String(Number(value).toFixed(3)));
const companyFilter = req => req.companyKey === 'nsb-industrial-solutions'
  ? { companyKey: 'nsb-industrial-solutions' }
  : { $or: [{ companyKey: req.companyKey || 'sk-packaging' }, { companyKey: { $exists: false } }] };

exports.getReadySheets = async (req, res) => {
  try {
    const sheets = await CorrugatedSheet.find({
      ...companyFilter(req), constructionType: 'die_cut', status: 'available',
      sheetCount: { $gt: 0 }, totalWeightKg: { $gt: 0 }
    })
      .populate('customerId', 'name')
      .populate('productSpecificationId', 'productName constructionType jointType dieReference dimensions')
      .populate('pastingRunId', 'runNumber runDate operatorName')
      .sort({ createdAt: 1 }).limit(1000).lean();
    return res.json({ sheets });
  } catch (error) {
    console.error('[DIE-CUTTING] Ready queue failed:', error.message);
    return res.status(500).json({ message: 'Unable to load pasted Duplex jobs waiting for Die-cutting.' });
  }
};

exports.getHistory = async (req, res) => {
  try {
    const runs = await DieCutRun.find(companyFilter(req))
      .populate('sourceSheetId', 'ply lengthInches widthInches')
      .populate('pastingRunId', 'runNumber runDate')
      .populate('customerId', 'name')
      .populate('finishedBoxId', 'batchNumber quantityProduced quantityAvailable status')
      .sort({ processDate: -1, createdAt: -1 }).limit(500).lean();
    return res.json({ runs });
  } catch (error) {
    console.error('[DIE-CUTTING] History failed:', error.message);
    return res.status(500).json({ message: 'Unable to load Die-cutting history.' });
  }
};

exports.recordDieCutting = async (req, res) => {
  const { sourceSheetId, processDate, operatorName, machineName = '', goodBoxCount: rawGood, rejectedSheetCount: rawRejected = 0, notes = '' } = req.body || {};
  if (!mongoose.isValidObjectId(sourceSheetId) || !isValidDateOnly(processDate) ||
      !String(operatorName || '').trim() || typeof machineName !== 'string' || machineName.length > 100 ||
      typeof notes !== 'string' || notes.length > 500) {
    return res.status(400).json({ message: 'Select a pasted Duplex batch and enter a valid date, operator and machine.' });
  }
  const goodBoxCount = Number(rawGood);
  const rejectedSheetCount = Number(rawRejected);
  if (!Number.isInteger(goodBoxCount) || goodBoxCount < 1 ||
      !Number.isInteger(rejectedSheetCount) || rejectedSheetCount < 0) {
    return res.status(400).json({ message: 'Good boxes and rejected sheets must be whole numbers.' });
  }

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const source = await CorrugatedSheet.findOne({
        _id: sourceSheetId, ...companyFilter(req), constructionType: 'die_cut', status: 'available'
      }).session(session);
      if (!source || !source.productSpecificationId || !source.pastingRunId || source.ply !== 3 ||
          !String(source.dieReference || '').trim()) {
        const error = new Error('This source is not a valid die-cut pasted batch. Record it from a saved die-cut BOM through Pasting.');
        error.statusCode = 409;
        throw error;
      }
      const inputSheetCount = Number(source.sheetCount);
      if (goodBoxCount + rejectedSheetCount !== inputSheetCount) {
        const error = new Error('Good boxes plus rejected sheets must account for all ' + inputSheetCount + ' pasted sheets.');
        error.statusCode = 400;
        throw error;
      }
      const inputWeightKg = num(source.totalWeightKg);
      const costingStatus = source.costingStatus === 'available' && num(source.unitCostPerKg) > 0 ? 'available' : 'unavailable';
      const materialCost = costingStatus === 'available' ? Number((inputWeightKg * num(source.unitCostPerKg)).toFixed(2)) : 0;
      const costPerBox = costingStatus === 'available' ? Number((materialCost / goodBoxCount).toFixed(4)) : 0;

      const existing = await DieCutRun.countDocuments(companyFilter(req)).session(session);
      const sequence = await Sequence.findOneAndUpdate(
        { _id: 'die-cut-run' },
        [{ $set: { value: { $add: [{ $max: [{ $ifNull: ['$value', existing] }, existing] }, 1] } } }],
        { returnDocument: 'after', upsert: true, session, updatePipeline: true }
      );
      const runNumber = 'DC-' + String(sequence.value).padStart(6, '0');
      const [run] = await DieCutRun.create([{
        companyKey: req.companyKey || 'sk-packaging',
        runNumber, sourceSheetId: source._id, pastingRunId: source.pastingRunId,
        productSpecificationId: source.productSpecificationId, customerId: source.customerId,
        itemName: source.itemName, ply: source.ply, dimensions: source.boxDimensions,
        constructionType: 'die_cut', jointType: source.jointType, dieReference: source.dieReference,
        processDate: new Date(processDate + 'T00:00:00+05:30'),
        operatorName: String(operatorName).trim(), machineName: machineName.trim(),
        inputSheetCount, goodBoxCount, rejectedSheetCount, inputWeightKg: dec(inputWeightKg),
        materialCost: dec(materialCost), costPerBox, costingStatus,
        notes: notes.trim(), recordedBy: req.user?._id
      }], { session });

      source.sheetCount = 0;
      source.totalWeightKg = dec(0);
      source.status = 'consumed';
      await source.save({ session });

      const existingFinished = await FinishedBox.countDocuments(companyFilter(req)).session(session);
      const finishedSequence = await Sequence.findOneAndUpdate(
        { _id: 'finished-box-batch' },
        [{ $set: { value: { $add: [{ $max: [{ $ifNull: ['$value', existingFinished] }, existingFinished] }, 1] } } }],
        { returnDocument: 'after', upsert: true, session, updatePipeline: true }
      );
      const batchNumber = 'FB-' + String(finishedSequence.value).padStart(6, '0');
      const [finished] = await FinishedBox.create([{
        companyKey: req.companyKey || 'sk-packaging',
        batchNumber, customerId: source.customerId, itemName: source.itemName,
        ply: source.ply, dimensions: source.boxDimensions, sourceSheetId: source._id,
        dieCutRunId: run._id, productSpecificationId: source.productSpecificationId,
        constructionType: 'die_cut', jointType: source.jointType, dieReference: source.dieReference,
        manufacturedAt: new Date(processDate + 'T00:00:00+05:30'),
        dieCutDate: new Date(processDate + 'T00:00:00+05:30'),
        dieCutOperator: String(operatorName).trim(), dieCutMachine: machineName.trim(),
        quantityProduced: goodBoxCount, quantityAvailable: goodBoxCount,
        materialCost, costPerBox, costingStatus,
        costBreakdown: { sheetMaterialCost: materialCost, totalCost: materialCost, costPerBox },
        qualityStatus: 'pending', recordedBy: req.user?._id
      }], { session });
      run.finishedBoxId = finished._id;
      await run.save({ session });

      await StockMovement.create([
        {
          companyKey: req.companyKey || 'sk-packaging',
          movementDate: new Date(processDate + 'T00:00:00+05:30'),
          movementType: 'production_issue', referenceId: source._id, referenceModel: 'CorrugatedSheet',
          itemType: 'sheet', specificationSummary: '3-ply die-cut pasted sheet ' + source.lengthInches + 'x' + source.widthInches,
          quantityChange: -inputSheetCount, weightChangeKg: dec(-inputWeightKg),
          notes: 'Pasted Duplex sheets issued to Die-cutting ' + runNumber, performedBy: req.user?._id
        },
        {
          companyKey: req.companyKey || 'sk-packaging',
          movementDate: new Date(processDate + 'T00:00:00+05:30'),
          movementType: 'adjustment', referenceId: finished._id, referenceModel: 'FinishedBox',
          itemType: 'finished_good',
          specificationSummary: finished.itemName + ' | Die-cut | ' + finished.dimensions.length + 'x' + finished.dimensions.width + 'x' + finished.dimensions.height,
          quantityChange: goodBoxCount, weightChangeKg: dec(0),
          notes: 'Finished after Die-cutting ' + runNumber + ' from Pasting ' + (run.pastingRunId || ''), performedBy: req.user?._id
        }
      ], { session, ordered: true });

      await writeAuditLog(req, {
        action: 'factory.die_cutting.completed', entityType: 'FinishedBox', entityId: finished._id, entityLabel: batchNumber,
        summary: 'Die-cutting completed for ' + runNumber + '. ' + goodBoxCount + ' boxes entered Finished Goods.',
        metadata: {
          dieCutRunId: String(run._id), sourceSheetId: String(source._id),
          pastingRunId: String(source.pastingRunId), inputSheetCount, goodBoxCount, rejectedSheetCount,
          inputWeightKg, materialCost, costPerBox, dieReference: source.dieReference
        }
      }, session);
      result = { run, finished };
    });
    return res.status(201).json({
      message: 'Die-cutting completed. Finished Goods stock is available for Quality Check and Dispatch. This route bypasses Rotary, RS and Stitching.',
      ...result
    });
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    console.error('[DIE-CUTTING] Save failed:', error.message);
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Die-cutting failed; no stock changes were committed.' });
  } finally {
    await session.endSession();
  }
};
