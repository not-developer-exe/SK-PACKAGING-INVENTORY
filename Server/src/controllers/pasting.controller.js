
const mongoose = require('mongoose');
const Party = require('../models/Party.model');
const ProductSpecification = require('../models/ProductSpecification.model');
const FacingMaterialBatch = require('../models/FacingMaterialBatch.model');
const PrintedSheetBatch = require('../models/PrintedSheetBatch.model');
const PastingRun = require('../models/PastingRun.model');
const CorrugatedSheet = require('../models/CorrugatedSheet.model');
const StockMovement = require('../models/StockMovement.model');
const Sequence = require('../models/Sequence.model');
const writeAuditLog = require('../utils/writeAuditLog');
const consumeRawMaterials = require('../utils/consumeRawMaterials');
const JobWorkOrder = require('../models/JobWorkOrder.model');
const DieCutRun = require('../models/DieCutRun.model');

const num = (v) => Number(v?.toString?.() ?? v ?? 0);
const dec = (v) => mongoose.Types.Decimal128.fromString(String(Number(v).toFixed(3)));
const validDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '') && !Number.isNaN(new Date(v + 'T00:00:00+05:30').getTime());
const companyFilter = req => req.companyKey === 'nsb-industrial-solutions'
  ? { companyKey: 'nsb-industrial-solutions' }
  : { $or: [{ companyKey: req.companyKey || 'sk-packaging' }, { companyKey: { $exists: false } }] };

exports.receiveFacingMaterial = async (req, res) => {
  const { materialType, lengthInches, widthInches, sheetCount, totalWeightKg, ratePerKg, supplierId, stockLocationType = 'godown', stockLocationPartyId, inwardDate, notes = '' } = req.body || {};
  const length = Number(lengthInches), width = Number(widthInches), count = Number(sheetCount), weight = Number(totalWeightKg), rate = Number(ratePerKg);
  if (!['printed', 'printed_laminated', 'khaki', 'duplex'].includes(materialType) ||
      ![length, width, count, weight, rate].every(Number.isFinite) ||
      length <= 0 || width <= 0 || !Number.isInteger(count) || count <= 0 || weight <= 0 || rate < 0 ||
      (materialType === 'duplex' && !mongoose.isValidObjectId(supplierId)) || !['godown', 'party'].includes(stockLocationType) ||
      (stockLocationType === 'party' && !mongoose.isValidObjectId(stockLocationPartyId)) || !validDate(inwardDate)) return res.status(400).json({ message: 'Enter valid material type, fixed sheet dimensions, sheet count, total kg, ₹/kg rate and inward date.' });
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const supplier = mongoose.isValidObjectId(supplierId)
      ? await Party.findOne({ _id: supplierId, isActive: { $ne: false }, ...companyFilter(req), type: { $in: ['Supplier', 'Both'] } }).session(session)
      : null;
    if (materialType === 'duplex' && !supplier) { const e = new Error('Select an active supplier party for Duplex inward.'); e.statusCode = 400; throw e; }
    let locationParty = null;
    if (stockLocationType === 'party') {
      locationParty = await Party.findOne({ _id: stockLocationPartyId, isActive: { $ne: false }, ...companyFilter(req) }).session(session);
      if (!locationParty) { const e = new Error('Select an active party as the physical stock location.'); e.statusCode = 400; throw e; }
    }
    const existing = await FacingMaterialBatch.countDocuments().session(session);
    const seq = await Sequence.findOneAndUpdate({ _id: 'facing-material' },
      [{ $set: { value: { $add: [{ $max: [{ $ifNull: ['$value', existing] }, existing] }, 1] } } }],
      { returnDocument: 'after', upsert: true, session, updatePipeline: true });
    const batchNumber = 'FM-' + String(seq.value).padStart(6, '0');
    const totalValue = Number((weight * rate).toFixed(2));
    const [batch] = await FacingMaterialBatch.create([{
      batchNumber, materialType, lengthInches: length, widthInches: width, sheetCount: count,
      receivedWeightKg: dec(weight), remainingWeightKg: dec(weight), remainingSheets: count,
      ratePerKg: dec(rate), totalValue: dec(totalValue), supplierName: supplier?.name || '', sourcePartyId: supplier?._id || null,
      stockLocationType, stockLocationPartyId: locationParty?._id || null,
      stockLocationLabel: locationParty?.name || 'SK Godown',
      inwardDate: new Date(inwardDate + 'T00:00:00+05:30'), notes: String(notes).trim(), recordedBy: req.user._id
    }], { session });
    await StockMovement.create([{ movementDate: new Date(inwardDate + 'T00:00:00+05:30'), movementType: 'inward_receipt', referenceId: batch._id, referenceModel: 'FacingMaterialBatch', itemType: 'facing_material', specificationSummary: materialType + ' ' + length + 'x' + width, quantityChange: count, weightChangeKg: dec(weight), notes: 'Facing material inward ' + batchNumber, performedBy: req.user._id }], { session });
    await writeAuditLog(req, { action: 'facing_material.received', entityType: 'FacingMaterialBatch', entityId: batch._id, entityLabel: batchNumber, summary: 'Received ' + count + ' pre-cut facing sheets (' + weight + ' kg).', metadata: { materialType, weight, rate, totalValue } }, session);
    await session.commitTransaction();
    return res.status(201).json({ batch });
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    console.error('[FACING INWARD] Save failed:', error.message);
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Facing material inward failed; no stock was committed.' });
  } finally { await session.endSession(); }
};

exports.getDieCutProductSpecifications = async (req, res) => {
  try {
    const products = await ProductSpecification.find({
      ...companyFilter(req), isActive: true, constructionType: 'die_cut', ply: 3
    }).populate('customerId', 'name').sort({ productName: 1 }).lean();
    return res.json({ products });
  } catch (error) {
    console.error('[PASTING] Die-cut BOM lookup failed:', error.message);
    return res.status(500).json({ message: 'Unable to load active die-cut product specifications.' });
  }
};

exports.getFacingMaterial = async (req, res) => {
  const batches = await FacingMaterialBatch.find({ ...companyFilter(req) }).populate('sourcePartyId', 'name type').populate('stockLocationPartyId', 'name').populate('jobWorkerPartyId', 'name').sort({ inwardDate: -1, createdAt: -1 }).limit(1000).lean();
  return res.json({ batches });
};

exports.updateFacingMaterial = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid Duplex / facing batch ID.' });
  const body = req.body || {};
  const reason = String(body.reason || '').trim();
  if (reason.length < 4 || reason.length > 500) return res.status(400).json({ message: 'Enter a correction reason between 4 and 500 characters.' });
  const length = Number(body.lengthInches), width = Number(body.widthInches), sheets = Number(body.sheetCount);
  const weight = Number(body.totalWeightKg), rate = Number(body.ratePerKg);
  if (!['printed', 'printed_laminated', 'khaki', 'duplex'].includes(body.materialType) ||
      ![length, width, sheets, weight, rate].every(Number.isFinite) ||
      length <= 0 || width <= 0 || !Number.isInteger(sheets) || sheets < 1 || weight <= 0 || rate < 0 ||
      !mongoose.isValidObjectId(body.supplierId) || !['godown', 'party'].includes(body.stockLocationType) ||
      (body.stockLocationType === 'party' && !mongoose.isValidObjectId(body.stockLocationPartyId)) || !validDate(body.inwardDate)) {
    return res.status(400).json({ message: 'Enter valid source party, physical location, material, size, quantity, weight, rate and date.' });
  }
  const session = await mongoose.startSession();
  try {
    let updated;
    await session.withTransaction(async () => {
      const batch = await FacingMaterialBatch.findOne({ _id: req.params.id, ...companyFilter(req) }).session(session);
      if (!batch || batch.status === 'voided') { const e = new Error('Stock batch not found or already reversed.'); e.statusCode = 404; throw e; }
      if (Number(batch.remainingSheets) !== Number(batch.sheetCount) ||
          Math.abs(num(batch.remainingWeightKg) - num(batch.receivedWeightKg)) > 0.01) {
        const e = new Error('This batch has already been partly or fully issued. Reverse downstream job-work / pasting first.'); e.statusCode = 409; throw e;
      }
      const [pasting, printing, jobWork] = await Promise.all([
        PastingRun.findOne({ facingBatchId: batch._id, status: { $ne: 'voided' } }).session(session),
        PrintedSheetBatch.findOne({ sourceFacingBatchId: batch._id, status: { $ne: 'voided' } }).session(session),
        JobWorkOrder.findOne({ inputBatchModel: 'FacingMaterialBatch', inputBatchId: batch._id, status: { $ne: 'cancelled' } }).session(session)
      ]);
      if (pasting || printing || jobWork) {
        const e = new Error(pasting ? 'Pasting run ' + pasting.runNumber + ' depends on this batch.' : printing ? 'Printing batch ' + printing.batchNumber + ' depends on this Duplex stock. Reverse that Printing job first.' : 'Job-work order ' + jobWork.orderNumber + ' depends on this batch. Reverse that job first.');
        e.statusCode = 409; throw e;
      }
      const supplier = await Party.findOne({ _id: body.supplierId, isActive: { $ne: false }, ...companyFilter(req), type: { $in: ['Supplier', 'Both'] } }).session(session);
      if (!supplier) { const e = new Error('Select an active supplier / source party.'); e.statusCode = 400; throw e; }
      let locationParty = null;
      if (body.stockLocationType === 'party') {
        locationParty = await Party.findOne({ _id: body.stockLocationPartyId, isActive: { $ne: false }, ...companyFilter(req) }).session(session);
        if (!locationParty) { const e = new Error('Select an active physical stock location.'); e.statusCode = 400; throw e; }
      }
      const oldSheets = Number(batch.sheetCount), oldWeight = num(batch.receivedWeightKg);
      const deltaSheets = sheets - oldSheets, deltaWeight = Number((weight - oldWeight).toFixed(3));
      batch.materialType = body.materialType;
      batch.lengthInches = length;
      batch.widthInches = width;
      batch.sheetCount = sheets;
      batch.remainingSheets = sheets;
      batch.receivedWeightKg = dec(weight);
      batch.remainingWeightKg = dec(weight);
      batch.ratePerKg = dec(rate);
      batch.totalValue = dec(weight * rate);
      batch.supplierName = supplier.name;
      batch.sourcePartyId = supplier._id;
      batch.stockLocationType = body.stockLocationType;
      batch.stockLocationPartyId = locationParty?._id || null;
      batch.stockLocationLabel = locationParty?.name || 'SK Godown';
      batch.inwardDate = new Date(body.inwardDate + 'T00:00:00+05:30');
      batch.notes = String(body.notes || '').slice(0, 500);
      await batch.save({ session });
      if (deltaSheets !== 0 || Math.abs(deltaWeight) > 0.001) {
        await StockMovement.create([{
          companyKey: req.companyKey || 'sk-packaging', movementDate: batch.inwardDate,
          movementType: 'adjustment', referenceId: batch._id, referenceModel: 'FacingMaterialBatch',
          itemType: 'facing_material', specificationSummary: batch.materialType + ' ' + length + 'x' + width,
          quantityChange: deltaSheets, weightChangeKg: dec(deltaWeight),
          notes: 'Duplex / facing batch correction ' + batch.batchNumber + '. Reason: ' + reason,
          performedBy: req.user?._id
        }], { session });
      }
      await writeAuditLog(req, {
        action: 'facing_material.corrected', entityType: 'FacingMaterialBatch', entityId: batch._id, entityLabel: batch.batchNumber,
        summary: 'Corrected inward details for ' + batch.batchNumber + '.',
        metadata: { reason, deltaSheets, deltaWeightKg: deltaWeight, supplierId: String(supplier._id), stockLocationLabel: batch.stockLocationLabel }
      }, session);
      updated = batch;
    });
    return res.json({ message: 'Stock batch updated. The correction is recorded in the audit trail.', batch: updated });
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    console.error('[FACING INWARD] Correction failed:', error.message);
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Unable to correct the stock batch; no changes were committed.' });
  } finally { await session.endSession(); }
};

exports.reverseFacingMaterial = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid stock batch ID.' });
  const reason = String(req.body?.reason || '').trim();
  if (reason.length < 4 || reason.length > 500) return res.status(400).json({ message: 'Enter a reversal reason between 4 and 500 characters.' });
  const session = await mongoose.startSession();
  try {
    let label = '';
    await session.withTransaction(async () => {
      const batch = await FacingMaterialBatch.findOne({ _id: req.params.id, ...companyFilter(req) }).session(session);
      if (!batch || batch.status === 'voided') { const e = new Error('Stock batch not found or already reversed.'); e.statusCode = 404; throw e; }
      if (Number(batch.remainingSheets) !== Number(batch.sheetCount) ||
          Math.abs(num(batch.remainingWeightKg) - num(batch.receivedWeightKg)) > 0.01) {
        const e = new Error('This batch has already been partly or fully issued. Reverse downstream job-work / pasting first.'); e.statusCode = 409; throw e;
      }
      const [pasting, printing, jobWork] = await Promise.all([
        PastingRun.findOne({ facingBatchId: batch._id, status: { $ne: 'voided' } }).session(session),
        PrintedSheetBatch.findOne({ sourceFacingBatchId: batch._id, status: { $ne: 'voided' } }).session(session),
        JobWorkOrder.findOne({ inputBatchModel: 'FacingMaterialBatch', inputBatchId: batch._id, status: { $ne: 'cancelled' } }).session(session)
      ]);
      if (pasting || printing || jobWork) {
        const e = new Error(pasting ? 'Pasting run ' + pasting.runNumber + ' depends on this batch.' : printing ? 'Printing batch ' + printing.batchNumber + ' depends on this Duplex stock. Reverse that Printing job first.' : 'Job-work order ' + jobWork.orderNumber + ' depends on this batch. Reverse that job first.');
        e.statusCode = 409; throw e;
      }
      label = batch.batchNumber;
      const sheets = Number(batch.remainingSheets), kg = num(batch.remainingWeightKg);
      batch.remainingSheets = 0;
      batch.remainingWeightKg = dec(0);
      batch.status = 'voided';
      batch.voidedAt = new Date();
      batch.voidReason = reason;
      batch.voidedBy = req.user?._id;
      await batch.save({ session });
      await StockMovement.create([{
        companyKey: req.companyKey || 'sk-packaging', movementDate: new Date(),
        movementType: 'adjustment', referenceId: batch._id, referenceModel: 'FacingMaterialBatch',
        itemType: 'facing_material', specificationSummary: batch.materialType + ' ' + batch.lengthInches + 'x' + batch.widthInches,
        quantityChange: -sheets, weightChangeKg: dec(-kg),
        notes: 'Reversed inward batch ' + batch.batchNumber + '. Reason: ' + reason,
        performedBy: req.user?._id
      }], { session });
      await writeAuditLog(req, {
        action: 'facing_material.reversed', entityType: 'FacingMaterialBatch', entityId: batch._id, entityLabel: batch.batchNumber,
        summary: 'Reversed Duplex / facing inward batch ' + batch.batchNumber + '.',
        metadata: { reason, sheets, weightKg: kg }
      }, session);
    });
    return res.json({ message: 'Stock batch ' + label + ' reversed. Stock and audit histories are preserved.' });
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    console.error('[FACING INWARD] Reversal failed:', error.message);
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Unable to reverse this stock batch.' });
  } finally { await session.endSession(); }
};

exports.getAvailableTwoPlySheets = async (req, res) => {
  try {
    const sheets = await CorrugatedSheet.find({
      ...companyFilter(req),
      status: 'available',
      ply: 2,
      sheetCount: { $gt: 0 },
      totalWeightKg: { $gt: 0 }
    })
      .populate('productionRunId', 'runDate runNumber')
      .sort({ createdAt: 1 })
      .lean();

    // Use production date so backdated corrugation runs retain FIFO order.
    sheets.sort((a, b) =>
      new Date(a.productionRunId?.runDate || a.createdAt).getTime() -
      new Date(b.productionRunId?.runDate || b.createdAt).getTime() ||
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    return res.json({ sheets });
  } catch (error) {
    console.error('[PASTING] 2-ply stock query failed:', error.message);
    return res.status(500).json({ message: 'Unable to fetch available 2-ply stock for Pasting.' });
  }
};

exports.recordPasting = async (req, res) => {
  const { runDate, operatorName, machineName = '', sourceSheetId, facingBatchId, printedSheetBatchId, productSpecificationId, sheetsConsumed, facingSheetsConsumed, outputSheetCount, outputWeightKg, adhesiveWeightKg = 0, wasteWeightKg = 0, rawMaterialConsumptions = [], notes = '' } = req.body || {};
  const date = Number.isInteger(new Date(runDate + 'T00:00:00+05:30').getTime()) ? new Date(runDate + 'T00:00:00+05:30') : null;
  const used = Number(sheetsConsumed), facingUsed = Number(facingSheetsConsumed), outCount = Number(outputSheetCount);
  const outKg = Number(outputWeightKg), glueKg = Number(adhesiveWeightKg), wasteKg = Number(wasteWeightKg);
  if (!date || !validDate(runDate) || !String(operatorName || '').trim() || !mongoose.isValidObjectId(sourceSheetId) ||
      (!mongoose.isValidObjectId(facingBatchId) && !mongoose.isValidObjectId(printedSheetBatchId)) ||
      (Boolean(facingBatchId) === Boolean(printedSheetBatchId)) || ![used, facingUsed, outCount, outKg, glueKg, wasteKg].every(Number.isFinite) ||
      !Number.isInteger(used) || used < 1 || !Number.isInteger(facingUsed) || facingUsed < 1 ||
      !Number.isInteger(outCount) || outCount < 1 || outCount > used || outKg <= 0 || glueKg < 0 || wasteKg < 0) {
    return res.status(400).json({ message: 'Enter valid date, operator, 2-ply batch, facing batch, quantities, output weight and waste.' });
  }
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const source = await CorrugatedSheet.findOne({ _id: sourceSheetId, ...companyFilter(req) }).session(session);
    const usingPrintedSheets = mongoose.isValidObjectId(printedSheetBatchId);
    const facing = usingPrintedSheets
      ? await PrintedSheetBatch.findOne({ _id: printedSheetBatchId, ...companyFilter(req) }).session(session)
      : await FacingMaterialBatch.findOne({ _id: facingBatchId, ...companyFilter(req) }).session(session);
    if (!source || source.status !== 'available' || source.ply !== 2 || source.sheetCount < used) {
      const e = new Error('Selected 2-ply batch is unavailable or has insufficient sheets.'); e.statusCode = 409; throw e;
    }
    if (!facing || !['available', 'partial'].includes(facing.status) || facing.remainingSheets < facingUsed) {
      const e = new Error('Selected facing-material batch is unavailable or has insufficient sheets.'); e.statusCode = 409; throw e;
    }
    if (Number(source.lengthInches) !== Number(facing.lengthInches) || Number(source.widthInches) !== Number(facing.widthInches)) {
      const e = new Error('Facing material dimensions must exactly match the selected 2-ply sheet batch.'); e.statusCode = 409; throw e;
    }
    let productSpecification = null;
    // PrintedSheetBatch is the shared issue pool. Regular jobs may consume any printed batch;
    // a die-cut BOM adds the stricter Duplex-origin requirement below.
    if (productSpecificationId) {
      if (!mongoose.isValidObjectId(productSpecificationId)) { const e = new Error('Select a valid die-cut product specification.'); e.statusCode = 400; throw e; }
      productSpecification = await ProductSpecification.findOne({
        _id: productSpecificationId, ...companyFilter(req), isActive: true, constructionType: 'die_cut'
      }).session(session);
      if (!productSpecification) { const e = new Error('Selected die-cut product specification is inactive or unavailable.'); e.statusCode = 409; throw e; }
      if (!usingPrintedSheets || facing.sourceType !== 'duplex' || !facing.sourceFacingBatchId) {
        const e = new Error('Die-cut boxes require Duplex stock to be printed first, then pasted. Select a Printed Duplex batch.'); e.statusCode = 409; throw e;
      }
      if (Number(productSpecification.ply) !== 3) {
        const e = new Error('Die-cut paste route currently supports 3-ply construction: 2-ply corrugated sheet plus one printed Duplex facing.'); e.statusCode = 400; throw e;
      }
      const specSheet = productSpecification.sheetSpecification || {};
      if (Number(specSheet.lengthInches) !== Number(source.lengthInches) ||
          Number(specSheet.widthInches) !== Number(source.widthInches)) {
        const e = new Error('The selected die-cut BOM sheet size must match the 2-ply and printed Duplex sheet size.'); e.statusCode = 409; throw e;
      }
    }

    if (used !== facingUsed || used !== outCount) {
      const e = new Error('For this 3-ply pasting workflow, 2-ply sheets consumed, facing sheets consumed and output sheets must match one-to-one.'); e.statusCode = 400; throw e;
    }
    const sourceWeight = num(source.totalWeightKg);
    const sourceUsedKg = Number((sourceWeight * used / source.sheetCount).toFixed(3));
    const facingWeight = num(facing.remainingWeightKg);
    const facingUsedKg = Number((facingWeight * facingUsed / facing.remainingSheets).toFixed(3));
    const totalInput = sourceUsedKg + facingUsedKg + glueKg;
    if (outKg + wasteKg > totalInput + 0.01) {
      const e = new Error('Output weight plus recorded waste cannot exceed 2-ply, facing and adhesive input weight.'); e.statusCode = 400; throw e;
    }
    const sourceRemainingCount = source.sheetCount - used;
    const facingRemainingCount = facing.remainingSheets - facingUsed;
    const sourceRemainingWeight = Math.max(0, Number((sourceWeight - sourceUsedKg).toFixed(3)));
    const facingRemainingWeight = Math.max(0, Number((facingWeight - facingUsedKg).toFixed(3)));
    source.sheetCount = sourceRemainingCount;
    source.totalWeightKg = dec(sourceRemainingWeight);
    if (!sourceRemainingCount) source.status = 'consumed';
    await source.save({ session });
    facing.remainingSheets = facingRemainingCount;
    facing.remainingWeightKg = dec(facingRemainingWeight);
    facing.status = facingRemainingCount === 0 ? 'consumed' : 'partial';
    await facing.save({ session });

    const sourceRate = source.costingStatus === 'available' ? num(source.unitCostPerKg) : 0;
    const facingRate = usingPrintedSheets ? num(facing.unitCostPerKg) : num(facing.ratePerKg);
    const sheetMaterialCost = Number((sourceUsedKg * sourceRate + facingUsedKg * facingRate).toFixed(2));
    const dieCutCostingAvailable = source.costingStatus === 'available' && sourceRate > 0 &&
      facingRate > 0;
    const existing = await PastingRun.countDocuments().session(session);
    const seq = await Sequence.findOneAndUpdate({ _id: 'pasting-run' },
      [{ $set: { value: { $add: [{ $max: [{ $ifNull: ['$value', existing] }, existing] }, 1] } } }],
      { returnDocument: 'after', upsert: true, session, updatePipeline: true });
    const runNumber = 'PS-' + String(seq.value).padStart(6, '0');
    const rawConsumption = await consumeRawMaterials({
      req, session, consumptions: rawMaterialConsumptions, movementDate: date,
      reference: runNumber, notes: 'Consumed during sheet pasting ' + runNumber
    });
    const rawMaterialCost = rawConsumption.totalCost;
    const materialCost = Number((sheetMaterialCost + rawMaterialCost).toFixed(2));
    const costableWeight = outKg > 0 ? outKg : 1;
    const unitCost = Number((materialCost / costableWeight).toFixed(6));
    const [run] = await PastingRun.create([{
      runNumber, runDate: date, operatorName: String(operatorName).trim(), machineName: String(machineName).trim(),
      sourceSheetId: source._id,
      facingBatchId: usingPrintedSheets ? null : facing._id,
      printedSheetBatchId: usingPrintedSheets ? facing._id : null,
      facingSourceType: usingPrintedSheets ? 'printed_sheet' : 'received_material',
      productSpecificationId: productSpecification?._id || null,
      customerId: productSpecification?.customerId || null,
      itemName: productSpecification?.productName || '',
      boxDimensions: productSpecification?.dimensions || undefined,
      constructionType: productSpecification ? 'die_cut' : 'regular',
      jointType: productSpecification?.jointType || 'stitched',
      dieReference: productSpecification?.dieReference || '',
      sheetsConsumed: used, facingSheetsConsumed: facingUsed,
      outputSheetCount: outCount, outputWeightKg: dec(outKg), facingWeightKg: dec(facingUsedKg),
      adhesiveWeightKg: dec(glueKg), wasteWeightKg: dec(wasteKg), materialCost: dec(materialCost),
      sheetMaterialCost: dec(sheetMaterialCost), rawMaterialCost: dec(rawMaterialCost), rawMaterialConsumptions: rawConsumption.lines,
      unitCostPerKg: dec(unitCost), notes: String(notes).trim(), recordedBy: req.user._id
    }], { session });
    const [output] = await CorrugatedSheet.create([{
      pastingRunId: run._id, ply: 3, lengthInches: source.lengthInches, widthInches: source.widthInches,
      productSpecificationId: productSpecification?._id || null,
      customerId: productSpecification?.customerId || null,
      itemName: productSpecification?.productName || '',
      boxDimensions: productSpecification?.dimensions || undefined,
      constructionType: productSpecification ? 'die_cut' : 'regular',
      jointType: productSpecification?.jointType || 'stitched',
      dieReference: productSpecification?.dieReference || '',
      sheetCount: outCount, totalWeightKg: dec(outKg), unitCostPerKg: dec(unitCost),
      costingStatus: productSpecification
        ? (dieCutCostingAvailable ? 'available' : 'unavailable')
        : (source.costingStatus === 'available' ? 'available' : 'unavailable'), status: 'available'
    }], { session });
    run.outputSheetId = output._id;
    await run.save({ session });
    await StockMovement.create([
      { movementDate: date, movementType: 'sheet_pasting', referenceId: source._id, referenceModel: 'CorrugatedSheet', itemType: 'sheet', specificationSummary: '2-ply ' + source.lengthInches + 'x' + source.widthInches, quantityChange: -used, weightChangeKg: dec(-sourceUsedKg), notes: 'Issued to pasting ' + runNumber, performedBy: req.user._id },
      { movementDate: date, movementType: 'sheet_pasting', referenceId: facing._id, referenceModel: usingPrintedSheets ? 'PrintedSheetBatch' : 'FacingMaterialBatch', itemType: usingPrintedSheets ? 'sheet' : 'facing_material', specificationSummary: (usingPrintedSheets ? 'Printed sheets ' + facing.batchNumber : facing.materialType) + ' ' + facing.lengthInches + 'x' + facing.widthInches, quantityChange: -facingUsed, weightChangeKg: dec(-facingUsedKg), notes: 'Issued to pasting ' + runNumber, performedBy: req.user._id },
      { movementDate: date, movementType: 'sheet_pasting', referenceId: output._id, referenceModel: 'CorrugatedSheet', itemType: 'sheet', specificationSummary: '3-ply ' + output.lengthInches + 'x' + output.widthInches, quantityChange: outCount, weightChangeKg: dec(outKg), notes: 'Produced by pasting ' + runNumber, performedBy: req.user._id }
    ], { session, ordered: true });
    await writeAuditLog(req, { action: 'pasting.recorded', entityType: 'PastingRun', entityId: run._id, entityLabel: runNumber, summary: 'Pasting run ' + runNumber + ' produced ' + outCount + ' 3-ply sheets' + (productSpecification ? ' for die-cut product ' + productSpecification.productName : '') + '.', metadata: { sourceUsedKg, facingUsedKg, materialCost, sheetMaterialCost, rawMaterialCost, rawMaterialConsumptions: rawConsumption.lines, unitCost, wasteKg, productSpecificationId: productSpecification?String(productSpecification._id):null, constructionType: productSpecification?'die_cut':'regular', dieReference: productSpecification?.dieReference || '' } }, session);
    await session.commitTransaction();
    return res.status(201).json({ message: productSpecification ? 'Die-cut pasting recorded. The 3-ply pasted batch is now waiting in the Die-cutting queue; it bypasses Rotary, RS and Stitching.' : 'Sheet pasting recorded. Pasted board is now available for the normal Rotary route.', run, outputSheet: output });
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Pasting failed; no stock changes were committed.' });
  } finally { await session.endSession(); }
};

exports.getPastingRuns = async (req, res) => {
  const runs = await PastingRun.find({ ...companyFilter(req) }).populate('sourceSheetId', 'ply lengthInches widthInches').populate('facingBatchId', 'batchNumber materialType').populate('printedSheetBatchId', 'batchNumber sourceBatchNumber sourceType').populate('productSpecificationId', 'productName constructionType dieReference').sort({ runDate: -1 }).limit(500).lean();
  return res.json({ runs });
};
