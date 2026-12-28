const mongoose = require('mongoose');
const BoxProductionBatch = require('../models/BoxProductionBatch.model');
const FinishedBox = require('../models/FinishedBox.model');
const ProductionPlan = require('../models/ProductionPlan.model');
const StockMovement = require('../models/StockMovement.model');
const Sequence = require('../models/Sequence.model');
const writeAuditLog = require('../utils/writeAuditLog');
const { isValidDateOnly } = require('../utils/dateFilters');

const companyFilter = req => req.companyKey === 'nsb-industrial-solutions'
  ? { companyKey: 'nsb-industrial-solutions' }
  : { $or: [{ companyKey: 'sk-packaging' }, { companyKey: { $exists: false } }] };

const validStageInput = body => {
  const date = body?.processDate;
  return isValidDateOnly(date) && String(body?.operatorName || '').trim() &&
    typeof body?.machineName === 'string' && body.machineName.length <= 100 &&
    typeof body?.notes === 'string' && body.notes.length <= 500;
};

exports.getRsReadyBatches = async (req, res) => {
  try {
    const batches = await BoxProductionBatch.find({ ...companyFilter(req), status: 'rs_pending' })
      .populate('customerId', 'name').populate('sourceSheetId', 'ply lengthInches widthInches')
      .sort({ rotaryDate: 1, createdAt: 1 }).limit(1000).lean();
    return res.json({ batches });
  } catch (error) {
    console.error('[FACTORY] RS queue failed:', error.message);
    return res.status(500).json({ message: 'Unable to load batches waiting for RS.' });
  }
};

exports.getDieCuttingReadyBatches = async (req, res) => {
  try {
    const batches = await BoxProductionBatch.find({ ...companyFilter(req), status: 'die_cutting_pending', constructionType: 'die_cut' })
      .populate('customerId', 'name').populate('sourceSheetId', 'ply lengthInches widthInches')
      .sort({ rsDate: 1, createdAt: 1 }).limit(1000).lean();
    return res.json({ batches });
  } catch (error) {
    console.error('[FACTORY] Die-cutting queue failed:', error.message);
    return res.status(500).json({ message: 'Unable to load batches waiting for die-cutting.' });
  }
};

exports.recordDieCutting = async (req, res) => {
  const { processDate, operatorName, machineName = '', outputQuantity: rawOutput, rejectedQuantity: rawRejected = 0, notes = '' } = req.body || {};
  if (!mongoose.isValidObjectId(req.params.id) || !validStageInput({ ...req.body, machineName, notes })) {
    return res.status(400).json({ message: 'Enter a valid die-cutting date, operator, machine and notes.' });
  }
  const outputQuantity = Number(rawOutput);
  const rejectedQuantity = Number(rawRejected);
  if (!Number.isInteger(outputQuantity) || outputQuantity < 1 || !Number.isInteger(rejectedQuantity) || rejectedQuantity < 0) {
    return res.status(400).json({ message: 'Good die-cut output and rejected quantities must be whole numbers; good output must be at least one.' });
  }
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const batch = await BoxProductionBatch.findOne({ _id: req.params.id, ...companyFilter(req), status: 'die_cutting_pending', constructionType: 'die_cut' }).session(session);
      if (!batch) { const error = new Error('This batch is no longer waiting for die-cutting. Refresh the queue.'); error.statusCode = 409; throw error; }
      const inputQuantity = Number(batch.constructionType === 'die_cut' ? batch.dieCutOutputQty : batch.rsOutputQty);
      if (outputQuantity + rejectedQuantity !== inputQuantity) {
        const error = new Error('Good die-cut output plus rejected quantity must account for the full RS batch (' + inputQuantity + ').'); error.statusCode = 400; throw error;
      }
      batch.dieCutDate = new Date(processDate + 'T00:00:00+05:30');
      batch.dieCutOperator = String(operatorName).trim();
      batch.dieCutMachine = machineName.trim();
      batch.dieCutInputQty = inputQuantity;
      batch.dieCutOutputQty = outputQuantity;
      batch.dieCutRejectedQty = rejectedQuantity;
      batch.dieCutNotes = notes.trim();

      if (batch.jointType === 'stitched') {
        batch.status = 'stitching_pending';
        await batch.save({ session });
        await writeAuditLog(req, {
          action: 'factory.die_cutting.completed', entityType: 'BoxProductionBatch', entityId: batch._id, entityLabel: batch.batchNumber,
          summary: 'Die-cutting completed for ' + batch.batchNumber + '. ' + outputQuantity + ' good pieces are ready for stitching.',
          metadata: { inputQuantity, outputQuantity, rejectedQuantity, dieReference: batch.dieReference }
        }, session);
        result = { batch, finished: null };
        return;
      }

      let productionPlan = null;
      if (batch.productionPlanId) {
        productionPlan = await ProductionPlan.findOne({ _id: batch.productionPlanId, ...companyFilter(req) }).session(session);
        if (!productionPlan) { const error = new Error('Linked production plan no longer exists.'); error.statusCode = 409; throw error; }
        const pending = await BoxProductionBatch.aggregate([
          { $match: { ...companyFilter(req), productionPlanId: productionPlan._id, status: { $in: ['rs_pending', 'stitching_pending', 'die_cutting_pending'] }, _id: { $ne: batch._id } } },
          { $group: { _id: null, quantity: { $sum: '$quantityAtRotary' } } }
        ]).session(session);
        const reserved = Number(pending[0]?.quantity || 0);
        if (productionPlan.completedBoxes + reserved + outputQuantity > productionPlan.plannedBoxes) {
          const error = new Error('Die-cutting would exceed the remaining production plan quantity.'); error.statusCode = 409; throw error;
        }
        productionPlan.completedBoxes += outputQuantity;
        productionPlan.status = productionPlan.completedBoxes >= productionPlan.plannedBoxes ? 'completed' : 'in_progress';
        await productionPlan.save({ session });
      }
      const existing = await FinishedBox.countDocuments(companyFilter(req)).session(session);
      const sequence = await Sequence.findOneAndUpdate(
        { _id: 'finished-box-batch' },
        [{ $set: { value: { $add: [{ $max: [{ $ifNull: ['$value', existing] }, existing] }, 1] } } }],
        { returnDocument: 'after', upsert: true, session, updatePipeline: true }
      );
      const batchNumber = 'FB-' + String(sequence.value).padStart(6, '0');
      const costTotal = Number(batch.costBreakdown?.totalCost || 0);
      const costPerBox = costTotal > 0 ? Number((costTotal / outputQuantity).toFixed(4)) : 0;
      const [finished] = await FinishedBox.create([{
        companyKey: req.companyKey || 'sk-packaging',
        batchNumber, customerId: batch.customerId, itemName: batch.itemName, ply: batch.ply,
        dimensions: batch.dimensions, sourceSheetId: batch.sourceSheetId,
        productSpecificationId: batch.productSpecificationId, productionPlanId: batch.productionPlanId,
        constructionType: batch.constructionType || 'die_cut', jointType: batch.jointType, dieReference: batch.dieReference,
        dieCutDate: batch.dieCutDate, dieCutOperator: batch.dieCutOperator, dieCutMachine: batch.dieCutMachine,
        bomSnapshot: batch.bomSnapshot, actualConsumption: batch.actualConsumption, bomVariance: batch.bomVariance,
        manufacturedAt: batch.dieCutDate, quantityProduced: outputQuantity, quantityAvailable: outputQuantity,
        materialCost: batch.materialCost, costPerBox, costingStatus: batch.costingStatus,
        costBreakdown: { ...batch.costBreakdown, totalCost: costTotal, costPerBox },
        factoryBatchId: batch._id, qualityStatus: 'pending', recordedBy: req.user?._id
      }], { session });
      await StockMovement.create([{
        companyKey: req.companyKey || 'sk-packaging', movementDate: batch.dieCutDate,
        movementType: 'adjustment', referenceId: finished._id, referenceModel: 'FinishedBox',
        itemType: 'finished_good', specificationSummary: finished.itemName + ' | ' + finished.dimensions.length + 'x' + finished.dimensions.width + 'x' + finished.dimensions.height,
        quantityChange: outputQuantity, weightChangeKg: mongoose.Types.Decimal128.fromString('0'),
        notes: 'Finished after die-cutting from factory WIP ' + batch.batchNumber, performedBy: req.user?._id
      }], { session });
      batch.finishedBoxId = finished._id;
      batch.status = 'die_cut';
      await batch.save({ session });
      await writeAuditLog(req, {
        action: 'factory.die_cutting.completed', entityType: 'FinishedBox', entityId: finished._id, entityLabel: batchNumber,
        summary: 'Die-cutting completed for ' + batch.batchNumber + '. ' + outputQuantity + ' boxes entered Finished Goods.',
        metadata: { factoryBatchId: String(batch._id), inputQuantity, outputQuantity, rejectedQuantity, dieReference: batch.dieReference, productionPlanId: batch.productionPlanId ? String(batch.productionPlanId) : null }
      }, session);
      result = { finished, factoryBatch: batch, productionPlan };
    });
    const stitchedNext = result?.batch?.jointType === 'stitched';
    return res.status(201).json({
      message: stitchedNext ? 'Die-cutting completed. Accepted pieces are now ready for stitching.' : 'Die-cutting completed. Finished Goods stock has been created.',
      ...result
    });
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    console.error('[FACTORY] Die-cutting failed:', error.message);
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Die-cutting failed; stock was not changed.' });
  } finally { await session.endSession(); }
};

exports.getStitchingReadyBatches = async (req, res) => {
  try {
    const batches = await BoxProductionBatch.find({ ...companyFilter(req), status: 'stitching_pending' })
      .populate('customerId', 'name').populate('sourceSheetId', 'ply lengthInches widthInches')
      .sort({ rsDate: 1, createdAt: 1 }).limit(1000).lean();
    return res.json({ batches });
  } catch (error) {
    console.error('[FACTORY] Stitching queue failed:', error.message);
    return res.status(500).json({ message: 'Unable to load batches waiting for stitching.' });
  }
};

exports.recordRs = async (req, res) => {
  const { processDate, operatorName, machineName = '', outputQuantity: rawOutput, rejectedQuantity: rawRejected = 0, notes = '' } = req.body || {};
  if (!mongoose.isValidObjectId(req.params.id) || !validStageInput({ ...req.body, machineName, notes })) {
    return res.status(400).json({ message: 'Enter a valid RS date, operator, machine and notes.' });
  }
  const outputQuantity = Number(rawOutput);
  const rejectedQuantity = Number(rawRejected);
  if (!Number.isInteger(outputQuantity) || outputQuantity < 1 || !Number.isInteger(rejectedQuantity) || rejectedQuantity < 0) {
    return res.status(400).json({ message: 'Good output and rejected quantities must be whole numbers; good output must be at least one.' });
  }
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const batch = await BoxProductionBatch.findOne({ _id: req.params.id, ...companyFilter(req), status: 'rs_pending' }).session(session);
      if (!batch) { const error = new Error('This batch is no longer waiting for RS. Refresh the queue.'); error.statusCode = 409; throw error; }
      const inputQuantity = Number(batch.quantityAtRotary);
      if (outputQuantity + rejectedQuantity !== inputQuantity) {
        const error = new Error('Good output plus rejected quantity must account for the full Rotary batch (' + inputQuantity + ').'); error.statusCode = 400; throw error;
      }
      batch.rsDate = new Date(processDate + 'T00:00:00+05:30');
      batch.rsOperator = String(operatorName).trim();
      batch.rsMachine = machineName.trim();
      batch.rsInputQty = inputQuantity;
      batch.rsOutputQty = outputQuantity;
      batch.rsRejectedQty = rejectedQuantity;
      batch.rsNotes = notes.trim();
      batch.status = batch.constructionType === 'die_cut' ? 'die_cutting_pending' : 'stitching_pending';
      await batch.save({ session });
      await writeAuditLog(req, {
        action: 'factory.rs.completed', entityType: 'BoxProductionBatch', entityId: batch._id, entityLabel: batch.batchNumber,
        summary: 'RS completed for ' + batch.batchNumber + ': ' + outputQuantity + ' good pieces, ' + rejectedQuantity + ' rejected.',
        metadata: { inputQuantity, outputQuantity, rejectedQuantity }
      }, session);
      result = batch;
    });
    return res.status(200).json({ message: result.constructionType === 'die_cut' ? 'RS recorded. Accepted pieces are now ready for die-cutting.' : 'RS recorded. Accepted pieces are now ready for stitching.', batch: result });
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'RS could not be recorded.' });
  } finally { await session.endSession(); }
};

exports.recordStitching = async (req, res) => {
  const { processDate, operatorName, machineName = '', outputQuantity: rawOutput, rejectedQuantity: rawRejected = 0, notes = '' } = req.body || {};
  if (!mongoose.isValidObjectId(req.params.id) || !validStageInput({ ...req.body, machineName, notes })) {
    return res.status(400).json({ message: 'Enter a valid stitching date, operator, machine and notes.' });
  }
  const outputQuantity = Number(rawOutput);
  const rejectedQuantity = Number(rawRejected);
  if (!Number.isInteger(outputQuantity) || outputQuantity < 1 || !Number.isInteger(rejectedQuantity) || rejectedQuantity < 0) {
    return res.status(400).json({ message: 'Finished and rejected quantities must be whole numbers; finished quantity must be at least one.' });
  }
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const batch = await BoxProductionBatch.findOne({ _id: req.params.id, ...companyFilter(req), status: 'stitching_pending' }).session(session);
      if (!batch) { const error = new Error('This batch is no longer waiting for stitching. Refresh the queue.'); error.statusCode = 409; throw error; }
      if (batch.constructionType === 'die_cut' && !batch.dieCutDate) { const error = new Error('Complete die-cutting before stitching this die-cut box.'); error.statusCode = 409; throw error; }
      const inputQuantity = Number(batch.rsOutputQty);
      if (outputQuantity + rejectedQuantity !== inputQuantity) {
        const error = new Error('Finished boxes plus rejected quantity must account for the full RS batch (' + inputQuantity + ').'); error.statusCode = 400; throw error;
      }
      let productionPlan = null;
      if (batch.productionPlanId) {
        productionPlan = await ProductionPlan.findOne({ _id: batch.productionPlanId, ...companyFilter(req) }).session(session);
        if (!productionPlan) { const error = new Error('Linked production plan no longer exists.'); error.statusCode = 409; throw error; }
        const pending = await BoxProductionBatch.aggregate([
          { $match: { ...companyFilter(req), productionPlanId: productionPlan._id, status: { $in: ['rs_pending', 'stitching_pending', 'die_cutting_pending'] }, _id: { $ne: batch._id } } },
          { $group: { _id: null, quantity: { $sum: '$quantityAtRotary' } } }
        ]).session(session);
        const reserved = Number(pending[0]?.quantity || 0);
        if (productionPlan.completedBoxes + reserved + outputQuantity > productionPlan.plannedBoxes) {
          const error = new Error('Stitching would exceed the remaining production plan quantity.'); error.statusCode = 409; throw error;
        }
        productionPlan.completedBoxes += outputQuantity;
        productionPlan.status = productionPlan.completedBoxes >= productionPlan.plannedBoxes ? 'completed' : 'in_progress';
        await productionPlan.save({ session });
      }
      const existing = await FinishedBox.countDocuments(companyFilter(req)).session(session);
      const sequence = await Sequence.findOneAndUpdate(
        { _id: 'finished-box-batch' },
        [{ $set: { value: { $add: [{ $max: [{ $ifNull: ['$value', existing] }, existing] }, 1] } } }],
        { returnDocument: 'after', upsert: true, session, updatePipeline: true }
      );
      const batchNumber = 'FB-' + String(sequence.value).padStart(6, '0');
      const costTotal = Number(batch.costBreakdown?.totalCost || 0);
      const costPerBox = costTotal > 0 ? Number((costTotal / outputQuantity).toFixed(4)) : 0;
      const [finished] = await FinishedBox.create([{
        companyKey: req.companyKey || 'sk-packaging',
        batchNumber, customerId: batch.customerId, itemName: batch.itemName, ply: batch.ply,
        dimensions: batch.dimensions, sourceSheetId: batch.sourceSheetId,
        productSpecificationId: batch.productSpecificationId, productionPlanId: batch.productionPlanId,
        constructionType: batch.constructionType || 'regular', jointType: batch.jointType || 'stitched', dieReference: batch.dieReference || '',
        dieCutDate: batch.dieCutDate, dieCutOperator: batch.dieCutOperator, dieCutMachine: batch.dieCutMachine,
        bomSnapshot: batch.bomSnapshot, actualConsumption: batch.actualConsumption, bomVariance: batch.bomVariance,
        manufacturedAt: new Date(processDate + 'T00:00:00+05:30'),
        quantityProduced: outputQuantity, quantityAvailable: outputQuantity,
        materialCost: batch.materialCost, costPerBox, costingStatus: batch.costingStatus,
        costBreakdown: { ...batch.costBreakdown, totalCost: costTotal, costPerBox },
        factoryBatchId: batch._id, stitchingDate: new Date(processDate + 'T00:00:00+05:30'),
        stitchingOperator: String(operatorName).trim(), stitchingMachine: machineName.trim(),
        qualityStatus: 'pending', recordedBy: req.user?._id
      }], { session });
      await StockMovement.create([{
        companyKey: req.companyKey || 'sk-packaging', movementDate: new Date(processDate + 'T00:00:00+05:30'),
        movementType: 'adjustment', referenceId: finished._id, referenceModel: 'FinishedBox',
        itemType: 'finished_good', specificationSummary: finished.itemName + ' | ' + finished.dimensions.length + 'x' + finished.dimensions.width + 'x' + finished.dimensions.height,
        quantityChange: outputQuantity, weightChangeKg: mongoose.Types.Decimal128.fromString('0'),
        notes: 'Finished after stitching from factory WIP ' + batch.batchNumber, performedBy: req.user?._id
      }], { session });
      batch.stitchingDate = new Date(processDate + 'T00:00:00+05:30');
      batch.stitchingOperator = String(operatorName).trim();
      batch.stitchingMachine = machineName.trim();
      batch.stitchingInputQty = inputQuantity;
      batch.stitchingOutputQty = outputQuantity;
      batch.stitchingRejectedQty = rejectedQuantity;
      batch.stitchingNotes = notes.trim();
      batch.finishedBoxId = finished._id;
      batch.status = 'stitched';
      await batch.save({ session });
      await writeAuditLog(req, {
        action: 'factory.stitching.completed', entityType: 'FinishedBox', entityId: finished._id, entityLabel: batchNumber,
        summary: 'Stitching completed for ' + batch.batchNumber + '. ' + outputQuantity + ' boxes entered Finished Goods.',
        metadata: { factoryBatchId: String(batch._id), inputQuantity, outputQuantity, rejectedQuantity, productionPlanId: batch.productionPlanId ? String(batch.productionPlanId) : null }
      }, session);
      result = { finished, factoryBatch: batch, productionPlan };
    });
    return res.status(201).json({ message: 'Stitching completed. Finished Goods stock has been created.', ...result });
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    console.error('[FACTORY] Stitching failed:', error.message);
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Stitching failed; Finished Goods stock was not changed.' });
  } finally { await session.endSession(); }
};
