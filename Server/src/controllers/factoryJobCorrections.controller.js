const mongoose = require('mongoose');
const CutSheetBatch = require('../models/CutSheetBatch.model');
const ProductionRun = require('../models/ProductionRun.model');
const CorrugatedSheet = require('../models/CorrugatedSheet.model');
const ReelUnit = require('../models/ReelUnit.model');
const TukdeUnit = require('../models/TukdeUnit.model');
const PrintedSheetBatch = require('../models/PrintedSheetBatch.model');
const PastingRun = require('../models/PastingRun.model');
const FacingMaterialBatch = require('../models/FacingMaterialBatch.model');
const BoxProductionBatch = require('../models/BoxProductionBatch.model');
const FinishedBox = require('../models/FinishedBox.model');
const DieCutRun = require('../models/DieCutRun.model');
const ProductionPlan = require('../models/ProductionPlan.model');
const RawMaterial = require('../models/RawMaterial.model');
const RawMaterialMovement = require('../models/RawMaterialMovement.model');
const StockMovement = require('../models/StockMovement.model');
const Dispatch = require('../models/Dispatch.model');
const writeAuditLog = require('../utils/writeAuditLog');
const { isValidDateOnly } = require('../utils/dateFilters');

const companyFilter = req => req.companyKey === 'nsb-industrial-solutions'
  ? { companyKey: 'nsb-industrial-solutions' }
  : { $or: [{ companyKey: 'sk-packaging' }, { companyKey: { $exists: false } }] };
const n = value => Number(value?.toString?.() ?? value ?? 0);
const dec = value => mongoose.Types.Decimal128.fromString(String(Number(value).toFixed(3)));
const fail = (message, statusCode = 409) => Object.assign(new Error(message), { statusCode });
const todayDate = raw => {
  if (!isValidDateOnly(raw)) throw fail('Enter a valid date in YYYY-MM-DD format.', 400);
  return new Date(raw + 'T00:00:00+05:30');
};
const requireReason = reason => {
  if (typeof reason !== 'string' || reason.trim().length < 4 || reason.trim().length > 500) {
    throw fail('Enter a correction reason between 4 and 500 characters.', 400);
  }
  return reason.trim();
};

async function logAdjustment(req, session, { referenceId, referenceModel, itemType, movementDate = new Date(), quantityChange = 0, weightChangeKg = 0, summary, notes }) {
  await StockMovement.create([{
    companyKey: req.companyKey || 'sk-packaging',
    movementDate, movementType: 'adjustment', referenceId, referenceModel, itemType,
    specificationSummary: summary,
    quantityChange,
    weightChangeKg: dec(weightChangeKg),
    notes: notes + ' · ' + (req.user?.name || req.user?.email || 'Factory correction'),
    performedBy: req.user?._id
  }], { session });
}

async function restorePaperSource(req, session, source, kind, weightKg, reference, reason) {
  const Model = kind === 'tukde' ? TukdeUnit : ReelUnit;
  const id = kind === 'tukde' ? source.tukdeId : source.reelId;
  const row = await Model.findOne({ _id: id, ...companyFilter(req) }).session(session);
  if (!row) throw fail('A source ' + kind + ' (' + (source.reelCode || source.tukdeCode || id) + ') no longer exists. No part of this job was reversed.');
  if (kind === 'tukde' && row.status === 'superseded') {
    throw fail('Tukde ' + row.tukdeCode + ' has since been superseded. Resolve that stock record before reversing this job.');
  }
  const current = n(row.remainingWeightKg);
  const original = n(row.originalWeightKg);
  const restore = Number(weightKg);
  const next = Number((current + restore).toFixed(6));
  if (!Number.isFinite(restore) || restore <= 0 || next > original + 0.001) {
    throw fail('Restoring ' + (source.reelCode || source.tukdeCode || kind) + ' would exceed its original weight. Reconcile the source stock first.');
  }
  const priorStatus = row.status;
  row.remainingWeightKg = mongoose.Types.Decimal128.fromString(String(next));
  row.status = next >= original - 0.001 ? 'available' : next <= 0.000001 ? 'consumed' : 'partial';
  await row.save({ session });
  await logAdjustment(req, session, {
    referenceId: row._id, referenceModel: kind === 'tukde' ? 'TukdeUnit' : 'ReelUnit',
    itemType: kind, movementDate: new Date(), quantityChange: priorStatus === 'consumed' ? 1 : 0,
    weightChangeKg: restore,
    summary: (kind === 'tukde' ? 'Tukde ' + row.tukdeCode : 'Reel ' + row.reelCode) + ' restored after job reversal',
    notes: 'Reversal of ' + reference + '. Reason: ' + reason
  });
}

async function restoreTransferredReelSource(req, session, source, run, reason) {
  const reel = await ReelUnit.findOne({ _id: source.reelId, ...companyFilter(req) }).session(session);
  if (!reel) throw fail('The source reel ' + (source.reelCode || source.reelId) + ' no longer exists. No part of this job was reversed.');

  const transfer = await TukdeUnit.findOne({
    ...companyFilter(req),
    sourceType: 'reel_transfer',
    sourceReelId: reel._id,
    transferProductionRunId: run._id
  }).session(session);

  if (!transfer) {
    if (reel.status === 'transferred_to_tukde') {
      throw fail('Reel ' + reel.reelCode + ' is marked as transferred to Tukde, but its transfer record is missing. Reconcile this stock before reversing ' + run.runNumber + '.');
    }
    await restorePaperSource(req, session, source, 'reel', n(source.weightConsumedKg), run.runNumber, reason);
    return;
  }

  const originalTransferWeight = n(transfer.originalWeightKg);
  const remainingTransferWeight = n(transfer.remainingWeightKg);
  if (transfer.status !== 'available' ||
      Math.abs(remainingTransferWeight - originalTransferWeight) > 0.001) {
    throw fail('Tukde ' + transfer.tukdeCode + ' created from Reel ' + reel.reelCode +
      ' has already been used or changed. Resolve that Tukde stock before reversing ' + run.runNumber + '.');
  }

  const restoreWeight = n(source.weightConsumedKg) + originalTransferWeight;
  const currentReelWeight = n(reel.remainingWeightKg);
  const nextReelWeight = Number((currentReelWeight + restoreWeight).toFixed(6));
  const fullReelWeight = n(reel.originalWeightKg);
  if (!Number.isFinite(restoreWeight) || restoreWeight <= 0 || nextReelWeight > fullReelWeight + 0.001) {
    throw fail('Restoring Reel ' + reel.reelCode + ' and its transferred Tukde would exceed the original reel weight. Reconcile the source first.');
  }

  transfer.remainingWeightKg = dec(0);
  transfer.status = 'superseded';
  transfer.supersededAt = new Date();
  transfer.supersededReason = ('Reversed with ' + run.runNumber + '. Reason: ' + reason).slice(0, 500);
  transfer.supersededByBatchReference = 'REV-' + run.runNumber;
  await transfer.save({ session });

  await logAdjustment(req, session, {
    referenceId: transfer._id, referenceModel: 'TukdeUnit', itemType: 'tukde',
    quantityChange: -1, weightChangeKg: -originalTransferWeight,
    summary: 'Tukde ' + transfer.tukdeCode + ' transfer reversed',
    notes: 'Removed the unused Tukde created from Reel ' + reel.reelCode +
      ' while reversing ' + run.runNumber + '. Reason: ' + reason
  });

  const priorReelStatus = reel.status;
  reel.remainingWeightKg = dec(nextReelWeight);
  reel.status = nextReelWeight >= fullReelWeight - 0.001 ? 'available' : 'partial';
  await reel.save({ session });
  await logAdjustment(req, session, {
    referenceId: reel._id, referenceModel: 'ReelUnit', itemType: 'reel',
    quantityChange: priorReelStatus === 'transferred_to_tukde' ? 1 : 0,
    weightChangeKg: restoreWeight,
    summary: 'Reel ' + reel.reelCode + ' and transferred Tukde restored',
    notes: 'Restored calculated production use and reversed Tukde transfer from ' +
      run.runNumber + '. Reason: ' + reason
  });
}

async function restoreCorrugatedSheet(req, session, sheetId, sheetCount, weightKg, reference, reason) {
  const sheet = await CorrugatedSheet.findOne({ _id: sheetId, ...companyFilter(req) }).session(session);
  if (!sheet || sheet.status === 'voided') throw fail('The source corrugated sheet batch is missing or voided. This job cannot be reversed safely.');
  const count = Number(sheetCount);
  const weight = Number(weightKg);
  if (!Number.isInteger(count) || count < 1 || !Number.isFinite(weight) || weight <= 0) throw fail('The original sheet issue cannot be reconstructed safely. No stock was changed.');
  sheet.sheetCount += count;
  sheet.totalWeightKg = dec(n(sheet.totalWeightKg) + weight);
  sheet.status = 'available';
  await sheet.save({ session });
  await logAdjustment(req, session, {
    referenceId: sheet._id, referenceModel: 'CorrugatedSheet', itemType: 'sheet',
    quantityChange: count, weightChangeKg: weight,
    summary: sheet.ply + '-ply ' + sheet.lengthInches + 'x' + sheet.widthInches + ' sheets restored',
    notes: 'Reversal of ' + reference + '. Reason: ' + reason
  });
  return sheet;
}

async function restoreCutSheetBatch(req, session, batchId, sheetCount, weightKg, reference, reason) {
  const batch = await CutSheetBatch.findOne({ _id: batchId, ...companyFilter(req) }).session(session);
  if (!batch || batch.status === 'reversed') throw fail('The source cut-sheet batch is missing or already reversed.');
  const count = Number(sheetCount), weight = Number(weightKg);
  const nextCount = Number(batch.remainingSheets) + count;
  const nextWeight = n(batch.remainingWeightKg) + weight;
  if (nextCount > Number(batch.sheetCount) || nextWeight > n(batch.totalWeightKg) + 0.01) {
    throw fail('Restoring the cut-sheet source would exceed its original balance. Reconcile the source stock first.');
  }
  batch.remainingSheets = nextCount;
  batch.remainingWeightKg = dec(nextWeight);
  batch.status = nextCount === Number(batch.sheetCount) ? 'available' : 'partially_used';
  await batch.save({ session });
  await logAdjustment(req, session, {
    referenceId: batch._id, referenceModel: 'CutSheetBatch', itemType: 'sheet',
    quantityChange: count, weightChangeKg: weight,
    summary: batch.batchNumber + ' cut sheets restored',
    notes: 'Reversal of ' + reference + '. Reason: ' + reason
  });
}

async function restoreFacingBatch(req, session, batchId, printed, sheetCount, weightKg, reference, reason) {
  const Model = printed ? PrintedSheetBatch : FacingMaterialBatch;
  const batch = await Model.findOne({ _id: batchId, ...companyFilter(req) }).session(session);
  if (!batch || batch.status === 'voided') throw fail('The facing-material batch is missing or already voided.');
  const count = Number(sheetCount), weight = Number(weightKg);
  const nextCount = Number(batch.remainingSheets) + count;
  const fullCount = Number(printed ? batch.sheetCount : batch.sheetCount);
  const totalWeight = n(printed ? batch.totalWeightKg : batch.receivedWeightKg);
  const nextWeight = n(batch.remainingWeightKg) + weight;
  if (nextCount > fullCount || nextWeight > totalWeight + 0.01) throw fail('Restoring facing material would exceed its original balance. Reconcile the source stock first.');
  batch.remainingSheets = nextCount;
  batch.remainingWeightKg = dec(nextWeight);
  batch.status = nextCount === fullCount ? 'available' : printed ? 'partial' : 'partial';
  await batch.save({ session });
  await logAdjustment(req, session, {
    referenceId: batch._id,
    referenceModel: printed ? 'PrintedSheetBatch' : 'FacingMaterialBatch',
    itemType: printed ? 'sheet' : 'facing_material',
    quantityChange: count, weightChangeKg: weight,
    summary: (batch.batchNumber || batch.materialType) + ' facing stock restored',
    notes: 'Reversal of ' + reference + '. Reason: ' + reason
  });
}

async function restoreRawMaterials(req, session, lines = [], reference, reason) {
  for (const line of lines) {
    const quantity = Number(line.quantity);
    if (!mongoose.isValidObjectId(line.materialId) || !Number.isFinite(quantity) || quantity <= 0) continue;
    const material = await RawMaterial.findOne({ _id: line.materialId, ...companyFilter(req) }).session(session);
    if (!material) throw fail('Raw material ' + (line.name || line.code || line.materialId) + ' is missing. Resolve that stock record before reversal.');
    material.currentQty = Number((Number(material.currentQty || 0) + quantity).toFixed(6));
    await material.save({ session });
    await RawMaterialMovement.create([{
      companyKey: req.companyKey || 'sk-packaging', materialId: material._id, movementDate: new Date(),
      movementType: 'adjustment_in', quantity, rate: Number(line.rate || 0),
      amount: Number((quantity * Number(line.rate || 0)).toFixed(2)),
      reference: ('REVERSAL ' + reference).slice(0, 120),
      notes: ('Restored after factory job reversal. Reason: ' + reason).slice(0, 1000),
      balanceAfter: material.currentQty, recordedBy: req.user?._id
    }], { session });
  }
}

async function requiredMovement(req, session, referenceId, notes) {
  const movement = await StockMovement.findOne({
    _id: { $exists: true }, referenceId, ...companyFilter(req), notes
  }).session(session);
  if (!movement) throw fail('The original stock movement for this job is missing. The ERP has blocked reversal to protect inventory accuracy.');
  return movement;
}

async function restoreTransferredCuttingReelSource(req, session, source, batch, reason) {
  const reel = await ReelUnit.findOne({ _id: source.reelId, ...companyFilter(req) }).session(session);
  if (!reel) throw fail('The source reel ' + (source.reelCode || source.reelId) + ' no longer exists.');

  const transfer = await TukdeUnit.findOne({
    _id: source.transferredTukdeId,
    ...companyFilter(req),
    sourceType: 'reel_transfer',
    sourceReelId: reel._id,
    transferCutSheetBatchId: batch._id
  }).session(session);
  if (!transfer) {
    if (reel.status === 'transferred_to_tukde') {
      throw fail('Reel ' + reel.reelCode + ' is marked as transferred to Tukde, but its cut-sheet transfer record is missing. Reconcile this stock before reversing ' + batch.batchNumber + '.');
    }
    await restorePaperSource(req, session, source, 'reel', n(source.weightConsumedKg), batch.batchNumber, reason);
    return;
  }

  const transferredWeight = n(transfer.originalWeightKg);
  if (transfer.status !== 'available' ||
      Math.abs(n(transfer.remainingWeightKg) - transferredWeight) > 0.001) {
    throw fail('Tukde ' + transfer.tukdeCode + ' created from Reel ' + reel.reelCode +
      ' has already been used or changed. Resolve that Tukde before reversing ' + batch.batchNumber + '.');
  }

  const restoreWeight = n(source.weightConsumedKg) + transferredWeight;
  const nextReelWeight = Number((n(reel.remainingWeightKg) + restoreWeight).toFixed(6));
  const originalReelWeight = n(reel.originalWeightKg);
  if (!Number.isFinite(restoreWeight) || restoreWeight <= 0 || nextReelWeight > originalReelWeight + 0.001) {
    throw fail('Restoring Reel ' + reel.reelCode + ' and its transferred Tukde would exceed its original weight. Reconcile this stock first.');
  }

  transfer.remainingWeightKg = dec(0);
  transfer.status = 'superseded';
  transfer.supersededAt = new Date();
  transfer.supersededReason = ('Reversed with ' + batch.batchNumber + '. Reason: ' + reason).slice(0, 500);
  transfer.supersededByBatchReference = 'REV-' + batch.batchNumber;
  await transfer.save({ session });
  await logAdjustment(req, session, {
    referenceId: transfer._id, referenceModel: 'TukdeUnit', itemType: 'tukde',
    quantityChange: -1, weightChangeKg: -transferredWeight,
    summary: 'Tukde ' + transfer.tukdeCode + ' transfer reversed',
    notes: 'Removed unused Tukde created from Reel ' + reel.reelCode +
      ' while reversing ' + batch.batchNumber + '. Reason: ' + reason
  });

  const priorStatus = reel.status;
  reel.remainingWeightKg = dec(nextReelWeight);
  reel.status = nextReelWeight >= originalReelWeight - 0.001 ? 'available' : 'partial';
  await reel.save({ session });
  await logAdjustment(req, session, {
    referenceId: reel._id, referenceModel: 'ReelUnit', itemType: 'reel',
    quantityChange: priorStatus === 'transferred_to_tukde' ? 1 : 0,
    weightChangeKg: restoreWeight,
    summary: 'Reel ' + reel.reelCode + ' and transferred Tukde restored',
    notes: 'Restored reel cutting consumption and reversed Tukde transfer from ' +
      batch.batchNumber + '. Reason: ' + reason
  });
}

async function reverseCutting(req, session, batch, reason) {
  if (batch.status === 'reversed') throw fail('This cut-sheet batch has already been reversed.');
  if (Number(batch.remainingSheets) !== Number(batch.sheetCount) ||
      Math.abs(n(batch.remainingWeightKg) - n(batch.totalWeightKg)) > 0.01) {
    throw fail('This cut-sheet batch has already been partly or fully used. Reverse the downstream Printing job first.');
  }
  const downstream = await PrintedSheetBatch.findOne({
    sourceCutSheetBatchId: batch._id, status: { $ne: 'voided' }, ...companyFilter(req)
  }).session(session);
  if (downstream) throw fail('Printing batch ' + downstream.batchNumber + ' depends on this cut-sheet batch. Reverse that Printing job first.');
  for (const source of batch.sourceReels || []) {
    if (source.transferredTukdeId) {
      await restoreTransferredCuttingReelSource(req, session, source, batch, reason);
    } else {
      await restorePaperSource(req, session, source, 'reel', n(source.weightConsumedKg), batch.batchNumber, reason);
    }
  }
  for (const source of batch.sourceTukde || []) {
    await restorePaperSource(req, session, source, 'tukde', n(source.weightConsumedKg), batch.batchNumber, reason);
  }
  const outputWeight = n(batch.totalWeightKg);
  batch.remainingSheets = 0;
  batch.remainingWeightKg = dec(0);
  batch.status = 'reversed';
  batch.reversalReference = 'REV-' + batch.batchNumber;
  batch.reversalReason = reason;
  batch.reversedAt = new Date();
  batch.reversedBy = req.user?._id;
  await batch.save({ session });
  await logAdjustment(req, session, {
    referenceId: batch._id, referenceModel: 'CutSheetBatch', itemType: 'sheet',
    quantityChange: -Number(batch.sheetCount), weightChangeKg: -outputWeight,
    summary: batch.batchNumber + ' cut-sheet output reversed',
    notes: 'Cutting job reversal. Reason: ' + reason
  });
}

async function reverseCorrugation(req, session, run, reason) {
  if (run.status === 'voided' || run.voidedAt) throw fail('This corrugation run has already been reversed.');
  const sheets = await CorrugatedSheet.find({ productionRunId: run._id, ...companyFilter(req) }).session(session);
  if (!sheets.length) throw fail('The 2-ply output sheets for this corrugation run are missing. No reversal was made.');
  const sheetIds = sheets.map(sheet => sheet._id);
  const downstream = await PastingRun.findOne({ sourceSheetId: { $in: sheetIds }, status: { $ne: 'voided' } }).session(session);
  if (downstream) throw fail('Pasting run ' + downstream.runNumber + ' uses this corrugation output. Reverse downstream Pasting first.');
  for (const sheet of sheets) {
    const initial = await StockMovement.findOne({ referenceId: sheet._id, referenceModel: 'CorrugatedSheet', quantityChange: { $gt: 0 } }).session(session);
    if (!initial || Number(sheet.sheetCount) !== Number(initial.quantityChange) || sheet.status !== 'available') {
      throw fail('At least one 2-ply output sheet has been used or reconciled. Reverse its downstream jobs first.');
    }
  }
  for (const input of run.inputReels || []) {
    if (input.sourceType === 'tukde') {
      await restorePaperSource(req, session, { tukdeId: input.tukdeId, tukdeCode: input.tukdeCode || input.reelCode }, 'tukde', n(input.weightConsumedKg), run.runNumber, reason);
    } else {
      await restoreTransferredReelSource(
        req, session, { reelId: input.reelId, reelCode: input.reelCode, weightConsumedKg: n(input.weightConsumedKg) },
        run, reason
      );
    }
  }
  await restoreRawMaterials(req, session, run.rawMaterialConsumptions || [], run.runNumber, reason);
  for (const sheet of sheets) {
    const weight = n(sheet.totalWeightKg), count = Number(sheet.sheetCount);
    sheet.status = 'voided';
    sheet.sheetCount = 0;
    sheet.totalWeightKg = dec(0);
    await sheet.save({ session });
    await logAdjustment(req, session, {
      referenceId: sheet._id, referenceModel: 'CorrugatedSheet', itemType: 'sheet',
      quantityChange: -count, weightChangeKg: -weight,
      summary: sheet.ply + '-ply output from ' + run.runNumber + ' reversed',
      notes: 'Corrugation job reversal. Reason: ' + reason
    });
  }
  run.status = 'voided';
  run.voidedAt = new Date();
  run.voidReason = reason;
  run.voidedBy = req.user?._id;
  await run.save({ session });
}

async function reversePrinting(req, session, batch, reason) {
  if (batch.status === 'voided') throw fail('This printing batch has already been reversed.');
  if (Number(batch.remainingSheets) !== Number(batch.sheetCount) ||
      Math.abs(n(batch.remainingWeightKg) - n(batch.totalWeightKg)) > 0.01) {
    throw fail('Printed sheets have already been partly or fully used in Pasting. Reverse the downstream Pasting job first.');
  }
  const downstream = await PastingRun.findOne({ printedSheetBatchId: batch._id, status: { $ne: 'voided' } }).session(session);
  if (downstream) throw fail('Pasting run ' + downstream.runNumber + ' uses this printed stock. Reverse that Pasting job first.');

  if (batch.sourceType === 'duplex' || batch.sourceFacingBatchId) {
    const source = await FacingMaterialBatch.findOne({ _id: batch.sourceFacingBatchId, ...companyFilter(req) }).session(session);
    if (!source) throw fail('The original Duplex source batch is missing. Reversal was blocked.');
    const movement = await StockMovement.findOne({
      referenceId: source._id, referenceModel: 'FacingMaterialBatch', movementType: 'printing',
      notes: 'Duplex stock issued to printing ' + batch.batchNumber
    }).session(session);
    if (!movement) throw fail('The original Duplex issue movement is missing. Reversal was blocked.');
    await restoreFacingBatch(req, session, source._id, false, -Number(movement.quantityChange), -n(movement.weightChangeKg), batch.batchNumber, reason);
  } else {
    const source = await CutSheetBatch.findOne({ _id: batch.sourceCutSheetBatchId, ...companyFilter(req) }).session(session);
    if (!source) throw fail('The source cut-sheet batch is missing.');
    const movement = await StockMovement.findOne({
      referenceId: source._id, referenceModel: 'CutSheetBatch', movementType: 'printing',
      notes: 'Cut sheets issued to printing ' + batch.batchNumber
    }).session(session);
    if (!movement) throw fail('The original cut-sheet issue movement is missing. Reversal was blocked.');
    await restoreCutSheetBatch(req, session, source._id, -Number(movement.quantityChange), -n(movement.weightChangeKg), batch.batchNumber, reason);
  }

  const count = Number(batch.sheetCount), weight = n(batch.totalWeightKg);
  batch.remainingSheets = 0;
  batch.remainingWeightKg = dec(0);
  batch.status = 'voided';
  batch.voidedAt = new Date();
  batch.voidReason = reason;
  batch.voidedBy = req.user?._id;
  await batch.save({ session });
  await logAdjustment(req, session, {
    referenceId: batch._id, referenceModel: 'PrintedSheetBatch', itemType: 'sheet',
    quantityChange: -count, weightChangeKg: -weight,
    summary: batch.batchNumber + ' printed-sheet output reversed',
    notes: 'Printing job reversal. Reason: ' + reason
  });
}

async function reversePasting(req, session, run, reason) {
  if (run.status === 'voided' || run.voidedAt) throw fail('This pasting run has already been reversed.');
  const output = await CorrugatedSheet.findOne({ _id: run.outputSheetId, ...companyFilter(req) }).session(session);
  if (!output || output.status !== 'available' || Number(output.sheetCount) !== Number(run.outputSheetCount) ||
      Math.abs(n(output.totalWeightKg) - n(run.outputWeightKg)) > 0.01) {
    throw fail('Pasted board from this run has already been used in Rotary or reconciled. Reverse downstream work first.');
  }
  const [downstream, dieCutDownstream] = await Promise.all([
    BoxProductionBatch.findOne({ sourceSheetId: output._id, status: { $ne: 'voided' }, ...companyFilter(req) }).session(session),
    DieCutRun.findOne({ sourceSheetId: output._id, status: { $ne: 'voided' }, ...companyFilter(req) }).session(session)
  ]);
  if (downstream) throw fail('Rotary batch ' + downstream.batchNumber + ' uses this pasted board. Reverse that Rotary job first.');
  if (dieCutDownstream) throw fail('Die-cutting run ' + dieCutDownstream.runNumber + ' uses this pasted board. Reverse that Die-cutting job first.');
  const sourceMovement = await StockMovement.findOne({
    referenceId: run.sourceSheetId, referenceModel: 'CorrugatedSheet', movementType: 'sheet_pasting',
    notes: 'Issued to pasting ' + run.runNumber
  }).session(session);
  if (!sourceMovement) throw fail('The original 2-ply issue movement is missing. Reversal was blocked.');
  const sourceCount = -Number(sourceMovement.quantityChange);
  const sourceWeight = -n(sourceMovement.weightChangeKg);
  const source = await restoreCorrugatedSheet(req, session, run.sourceSheetId, sourceCount, sourceWeight, run.runNumber, reason);
  const facingBatchId = run.printedSheetBatchId || run.facingBatchId;
  const usingPrinted = Boolean(run.printedSheetBatchId);
  if (!facingBatchId) throw fail('The facing-material reference is missing. Reversal was blocked.');
  await restoreFacingBatch(req, session, facingBatchId, usingPrinted, run.facingSheetsConsumed, n(run.facingWeightKg), run.runNumber, reason);
  await restoreRawMaterials(req, session, run.rawMaterialConsumptions || [], run.runNumber, reason);
  const count = Number(output.sheetCount), weight = n(output.totalWeightKg);
  output.status = 'voided';
  output.sheetCount = 0;
  output.totalWeightKg = dec(0);
  await output.save({ session });
  await logAdjustment(req, session, {
    referenceId: output._id, referenceModel: 'CorrugatedSheet', itemType: 'sheet',
    quantityChange: -count, weightChangeKg: -weight,
    summary: 'Pasted board ' + run.runNumber + ' output reversed',
    notes: 'Pasting job reversal. Reason: ' + reason
  });
  run.status = 'voided';
  run.voidedAt = new Date();
  run.voidReason = reason;
  run.voidedBy = req.user?._id;
  await run.save({ session });
  void source;
}

async function reverseRotary(req, session, batch, reason) {
  if (batch.status !== 'rs_pending') {
    throw fail('This Rotary batch has already moved to RS or a later stage. Reverse the downstream RS/Stitching jobs first.');
  }
  const movement = await StockMovement.findOne({
    referenceId: batch.sourceSheetId, referenceModel: 'CorrugatedSheet', movementType: 'production_issue',
    notes: 'Consumed for Rotary WIP batch ' + batch.batchNumber
  }).session(session);
  if (!movement) throw fail('The original pasted-sheet issue movement is missing. Reversal was blocked.');
  await restoreCorrugatedSheet(req, session, batch.sourceSheetId, -Number(movement.quantityChange), -n(movement.weightChangeKg), batch.batchNumber, reason);
  await restoreRawMaterials(req, session, batch.costBreakdown?.rawMaterialConsumptions || [], 'Rotary WIP ' + batch.batchNumber, reason);
  batch.status = 'voided';
  batch.voidedAt = new Date();
  batch.voidReason = reason;
  batch.voidedBy = req.user?._id;
  await batch.save({ session });
}

async function reverseRs(req, session, batch, reason) {
  if (batch.dieCutDate) throw fail('Reverse Die-cutting before reversing RS.');
  if (!['stitching_pending', 'die_cutting_pending'].includes(batch.status)) {
    throw fail('RS can only be reversed before the next finishing stage is completed. Reverse downstream work first.');
  }
  batch.rsDate = undefined;
  batch.rsOperator = undefined;
  batch.rsMachine = '';
  batch.rsInputQty = 0;
  batch.rsOutputQty = 0;
  batch.rsRejectedQty = 0;
  batch.rsNotes = '';
  batch.status = 'rs_pending';
  await batch.save({ session });
  await writeAuditLog(req, {
    action: 'factory.rs.reversed', entityType: 'BoxProductionBatch', entityId: batch._id, entityLabel: batch.batchNumber,
    summary: 'RS completion was reversed for ' + batch.batchNumber + '.',
    metadata: { reason }
  }, session);
}

async function reverseStitching(req, session, batch, reason) {
  if (batch.status !== 'stitched' || !batch.finishedBoxId) throw fail('This WIP batch has no completed Stitching record to reverse.');
  const finished = await FinishedBox.findOne({ _id: batch.finishedBoxId, ...companyFilter(req) }).session(session);
  if (!finished || finished.status !== 'available' || Number(finished.quantityAvailable) !== Number(finished.quantityProduced)) {
    throw fail('Finished Goods have been dispatched or changed. Cancel/resolve the downstream dispatch before reversing Stitching.');
  }
  const downstream = await Dispatch.findOne({ 'boxes.boxId': finished._id }).session(session);
  if (downstream) throw fail('Dispatch challan ' + (downstream.challanNumber || '') + ' references this Finished Goods batch. Resolve it before reversing Stitching.');
  let plan = null;
  if (batch.productionPlanId) {
    plan = await ProductionPlan.findOne({ _id: batch.productionPlanId, ...companyFilter(req) }).session(session);
    if (!plan || Number(plan.completedBoxes) < Number(finished.quantityProduced)) throw fail('The linked production plan cannot be reconciled for this Stitching reversal.');
    plan.completedBoxes = Math.max(0, Number(plan.completedBoxes) - Number(finished.quantityProduced));
    plan.status = plan.completedBoxes >= plan.plannedBoxes ? 'completed' : plan.completedBoxes > 0 ? 'in_progress' : 'planned';
    await plan.save({ session });
  }
  const count = Number(finished.quantityProduced);
  finished.quantityAvailable = 0;
  finished.status = 'voided';
  finished.voidedAt = new Date();
  finished.voidReason = reason;
  finished.voidedBy = req.user?._id;
  await finished.save({ session });
  await logAdjustment(req, session, {
    referenceId: finished._id, referenceModel: 'FinishedBox', itemType: 'finished_good',
    quantityChange: -count, weightChangeKg: 0,
    summary: finished.batchNumber + ' Finished Goods quantity reversed',
    notes: 'Stitching job reversal. Reason: ' + reason
  });
  batch.stitchingDate = undefined;
  batch.stitchingOperator = undefined;
  batch.stitchingMachine = '';
  batch.stitchingInputQty = 0;
  batch.stitchingOutputQty = 0;
  batch.stitchingRejectedQty = 0;
  batch.stitchingNotes = '';
  batch.finishedBoxId = null;
  batch.status = 'stitching_pending';
  await batch.save({ session });
  await writeAuditLog(req, {
    action: 'factory.stitching.reversed', entityType: 'FinishedBox', entityId: finished._id, entityLabel: finished.batchNumber,
    summary: 'Stitching was reversed for ' + batch.batchNumber + '. Finished Goods returned to a voided audit state.',
    metadata: { reason, factoryBatchId: String(batch._id), productionPlanId: batch.productionPlanId ? String(batch.productionPlanId) : null }
  }, session);
}

async function reverseDieCutting(req, session, batch, reason) {
  if (!['die_cut', 'stitching_pending'].includes(batch.status) || !batch.dieCutDate) {
    throw fail('This batch has no completed Die-cutting record to reverse.');
  }
  if (batch.status === 'die_cut') {
    const finished = await FinishedBox.findOne({ _id: batch.finishedBoxId, ...companyFilter(req) }).session(session);
    if (!finished || finished.status !== 'available' || Number(finished.quantityAvailable) !== Number(finished.quantityProduced)) {
      throw fail('Finished Goods have been dispatched or changed. Resolve downstream stock before reversing Die-cutting.');
    }
    const downstream = await Dispatch.findOne({ 'boxes.boxId': finished._id }).session(session);
    if (downstream) throw fail('Dispatch challan ' + (downstream.challanNumber || '') + ' references this batch. Resolve it before reversing Die-cutting.');
    if (batch.productionPlanId) {
      const plan = await ProductionPlan.findOne({ _id: batch.productionPlanId, ...companyFilter(req) }).session(session);
      if (!plan || Number(plan.completedBoxes) < Number(finished.quantityProduced)) throw fail('The linked production plan cannot be reconciled for this Die-cutting reversal.');
      plan.completedBoxes = Math.max(0, Number(plan.completedBoxes) - Number(finished.quantityProduced));
      plan.status = plan.completedBoxes >= plan.plannedBoxes ? 'completed' : plan.completedBoxes > 0 ? 'in_progress' : 'planned';
      await plan.save({ session });
    }
    const count = Number(finished.quantityProduced);
    finished.quantityAvailable = 0;
    finished.status = 'voided';
    finished.voidedAt = new Date();
    finished.voidReason = reason;
    finished.voidedBy = req.user?._id;
    await finished.save({ session });
    await logAdjustment(req, session, {
      referenceId: finished._id, referenceModel: 'FinishedBox', itemType: 'finished_good',
      quantityChange: -count, weightChangeKg: 0,
      summary: finished.batchNumber + ' Finished Goods quantity reversed',
      notes: 'Die-cutting job reversal. Reason: ' + reason
    });
    batch.finishedBoxId = null;
  }
  batch.dieCutDate = undefined;
  batch.dieCutOperator = undefined;
  batch.dieCutMachine = '';
  batch.dieCutInputQty = 0;
  batch.dieCutOutputQty = 0;
  batch.dieCutRejectedQty = 0;
  batch.dieCutNotes = '';
  batch.status = 'die_cutting_pending';
  await batch.save({ session });
  await writeAuditLog(req, {
    action: 'factory.die_cutting.reversed', entityType: 'BoxProductionBatch', entityId: batch._id, entityLabel: batch.batchNumber,
    summary: 'Die-cutting was reversed for ' + batch.batchNumber + '.',
    metadata: { reason, productionPlanId: batch.productionPlanId ? String(batch.productionPlanId) : null }
  }, session);
}

async function reverseDieCutRun(req, session, run, reason) {
  if (run.status !== 'completed' || !run.finishedBoxId) throw fail('This Die-cutting run has no completed Finished Goods record to reverse.');
  const finished = await FinishedBox.findOne({ _id: run.finishedBoxId, ...companyFilter(req) }).session(session);
  if (!finished || finished.status !== 'available' || Number(finished.quantityAvailable) !== Number(finished.quantityProduced)) {
    throw fail('Finished Goods have been dispatched or changed. Resolve downstream stock before reversing Die-cutting.');
  }
  const downstream = await Dispatch.findOne({ 'boxes.boxId': finished._id }).session(session);
  if (downstream) throw fail('Dispatch challan ' + (downstream.challanNumber || '') + ' references this batch. Resolve it before reversing Die-cutting.');
  const source = await CorrugatedSheet.findOne({ _id: run.sourceSheetId, ...companyFilter(req) }).session(session);
  if (!source || source.status !== 'consumed' || Number(source.sheetCount) !== 0 || n(source.totalWeightKg) > 0.001) {
    throw fail('The pasted 3-ply source stock has changed since Die-cutting. Reconcile or reverse downstream stock before reversing this run.');
  }
  const nextCount = Number(source.sheetCount) + Number(run.inputSheetCount);
  const nextWeight = n(source.totalWeightKg) + n(run.inputWeightKg);
  source.sheetCount = nextCount;
  source.totalWeightKg = dec(nextWeight);
  source.status = 'available';
  await source.save({ session });
  await logAdjustment(req, session, {
    referenceId: source._id, referenceModel: 'CorrugatedSheet', itemType: 'sheet',
    quantityChange: Number(run.inputSheetCount), weightChangeKg: n(run.inputWeightKg),
    summary: source.ply + '-ply die-cut pasted sheet stock restored',
    notes: 'Die-cutting run reversal ' + run.runNumber + '. Reason: ' + reason
  });
  const count = Number(finished.quantityProduced);
  finished.quantityAvailable = 0;
  finished.status = 'voided';
  finished.voidedAt = new Date();
  finished.voidReason = reason;
  finished.voidedBy = req.user?._id;
  await finished.save({ session });
  await logAdjustment(req, session, {
    referenceId: finished._id, referenceModel: 'FinishedBox', itemType: 'finished_good',
    quantityChange: -count, weightChangeKg: 0,
    summary: finished.batchNumber + ' Finished Goods quantity reversed',
    notes: 'Die-cutting run reversal. Reason: ' + reason
  });
  run.status = 'voided';
  run.voidedAt = new Date();
  run.voidReason = reason;
  run.voidedBy = req.user?._id;
  await run.save({ session });
  await writeAuditLog(req, {
    action: 'factory.die_cutting.reversed', entityType: 'DieCutRun', entityId: run._id, entityLabel: run.runNumber,
    summary: 'Reversed Die-cutting run ' + run.runNumber + '. Pasted sheet stock was restored.',
    metadata: { reason, finishedBoxId: String(finished._id), sourceSheetId: String(source._id) }
  }, session);
}

const editConfig = {
  cutting: { Model: CutSheetBatch, date: 'cutDate', text: { notes: 1000 } },
  corrugation: { Model: ProductionRun, date: 'runDate', text: { operatorName: 100, machineName: 100 }, enums: { shift: ['Day', 'Night'] } },
  printing: { Model: PrintedSheetBatch, date: 'printDate', text: { operatorName: 100, machineName: 100, printDescription: 160, notes: 1000 } },
  pasting: { Model: PastingRun, date: 'runDate', text: { operatorName: 100, machineName: 100, notes: 500 } },
  rotary: { Model: BoxProductionBatch, date: 'rotaryDate', text: { rotaryOperator: 100, rotaryMachine: 100 }, numbers: { quantityAtRotary: { min: 1, integer: true } } },
  rs: { Model: BoxProductionBatch, date: 'rsDate', text: { rsOperator: 100, rsMachine: 100, rsNotes: 500 }, numbers: { rsOutputQty: { min: 1, integer: true }, rsRejectedQty: { min: 0, integer: true } } },
  stitching: { Model: BoxProductionBatch, date: 'stitchingDate', text: { stitchingOperator: 100, stitchingMachine: 100, stitchingNotes: 500 }, numbers: { stitchingOutputQty: { min: 1, integer: true }, stitchingRejectedQty: { min: 0, integer: true } } },
  'die-cutting': { Model: DieCutRun, date: 'processDate', text: { operatorName: 100, machineName: 100, notes: 500 }, numbers: { goodBoxCount: { min: 1, integer: true }, rejectedSheetCount: { min: 0, integer: true } } }
};

exports.updateJob = async (req, res) => {
  const stage = String(req.params.stage || '');
  const config = editConfig[stage];
  if (!config || !mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid factory job.' });
  const body = req.body || {};
  let reason;
  try { reason = requireReason(body.reason); } catch (error) { return res.status(error.statusCode).json({ message: error.message }); }
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const job = await config.Model.findOne({ _id: req.params.id, ...companyFilter(req) }).session(session);
      if (!job || job.status === 'voided' || job.voidedAt || job.status === 'reversed') throw fail('This job is missing or has already been reversed.', 404);
      const before = {};
      const after = {};
      const allowed = [];
      if (config.date && body.date !== undefined) {
        before[config.date] = job[config.date];
        job[config.date] = todayDate(body.date);
        after[config.date] = job[config.date];
        allowed.push(config.date);
      }
      for (const [key, max] of Object.entries(config.text || {})) {
        if (body[key] === undefined) continue;
        if (typeof body[key] !== 'string' || body[key].trim().length > max) throw fail('Enter valid ' + key + ' text.', 400);
        before[key] = job[key] || '';
        job[key] = body[key].trim();
        after[key] = job[key];
        allowed.push(key);
      }
      for (const [key, rule] of Object.entries(config.numbers || {})) {
        if (body[key] === undefined) continue;
        const value = Number(body[key]);
        if (!Number.isFinite(value) || value < rule.min || (rule.integer && !Number.isInteger(value))) throw fail('Enter a valid ' + key + '.', 400);
        before[key] = Number(job[key] || 0);
        job[key] = value;
        after[key] = value;
        allowed.push(key);
      }
      for (const [key, values] of Object.entries(config.enums || {})) {
        if (body[key] === undefined) continue;
        if (!values.includes(body[key])) throw fail('Select a valid ' + key + '.', 400);
        before[key] = job[key];
        job[key] = body[key];
        after[key] = body[key];
        allowed.push(key);
      }
      if (!allowed.length) throw fail('No editable fields were provided.', 400);

      if (stage === 'rotary' && body.quantityAtRotary !== undefined) {
        if (job.status !== 'rs_pending') throw fail('Rotary quantity can only be corrected before RS is recorded.');
        if (job.productionPlanId) {
          const plan = await ProductionPlan.findOne({ _id: job.productionPlanId, ...companyFilter(req) }).session(session);
          if (!plan) throw fail('The linked production plan no longer exists.');
          const pending = await BoxProductionBatch.aggregate([
            { $match: { ...companyFilter(req), productionPlanId: plan._id, status: { $in: ['rs_pending', 'stitching_pending', 'die_cutting_pending'] }, _id: { $ne: job._id } } },
            { $group: { _id: null, quantity: { $sum: '$quantityAtRotary' } } }
          ]).session(session);
          const reserved = Number(pending[0]?.quantity || 0);
          if (Number(plan.completedBoxes) + reserved + job.quantityAtRotary > Number(plan.plannedBoxes)) throw fail('Corrected Rotary quantity would exceed the remaining planned quantity.');
        }
      }
      if (stage === 'die-cutting') {
        if (job.status !== 'completed' || !job.finishedBoxId) throw fail('Only completed Die-cutting runs can be edited.');
        const finished = await FinishedBox.findOne({ _id: job.finishedBoxId, ...companyFilter(req) }).session(session);
        if (!finished || finished.status !== 'available' || Number(finished.quantityAvailable) !== Number(finished.quantityProduced)) {
          throw fail('Finished Goods have changed or been dispatched. Die-cutting details cannot be edited.');
        }
        const dispatch = await Dispatch.findOne({ 'boxes.boxId': finished._id }).session(session);
        if (dispatch) throw fail('A Dispatch challan references this Finished Goods batch. Resolve it before editing Die-cutting.');
        if (Number(job.goodBoxCount) + Number(job.rejectedSheetCount) !== Number(job.inputSheetCount)) {
          throw fail('Good boxes plus rejected sheets must equal the Die-cutting input quantity.', 400);
        }
        const oldGood = Number(finished.quantityProduced);
        const newGood = Number(job.goodBoxCount);
        const delta = newGood - oldGood;
        finished.manufacturedAt = job.processDate;
        finished.dieCutDate = job.processDate;
        finished.dieCutOperator = job.operatorName;
        finished.dieCutMachine = job.machineName;
        finished.quantityProduced = newGood;
        finished.quantityAvailable = newGood;
        const totalCost = n(finished.costBreakdown?.totalCost ?? finished.materialCost ?? 0);
        finished.costPerBox = newGood > 0 ? Number((totalCost / newGood).toFixed(4)) : 0;
        finished.costBreakdown = { ...finished.costBreakdown, costPerBox: finished.costPerBox };
        await finished.save({ session });
        if (delta !== 0) await logAdjustment(req, session, {
          referenceId: finished._id, referenceModel: 'FinishedBox', itemType: 'finished_good',
          quantityChange: delta, weightChangeKg: 0,
          summary: finished.batchNumber + ' corrected Die-cutting quantity',
          notes: 'Die-cutting quantity correction. Reason: ' + reason
        });
      }
      if (stage === 'rs' && (body.rsOutputQty !== undefined || body.rsRejectedQty !== undefined)) {
        if (job.dieCutDate) throw fail('Reverse Die-cutting before correcting RS quantities.');
        if (!['stitching_pending', 'die_cutting_pending'].includes(job.status)) throw fail('RS quantities can only be corrected before the next finishing stage is completed.');
        if (Number(job.rsOutputQty) + Number(job.rsRejectedQty) !== Number(job.quantityAtRotary)) throw fail('RS good output plus rejects must equal the Rotary input quantity.', 400);
      }
      if (stage === 'stitching' && (body.stitchingOutputQty !== undefined || body.stitchingRejectedQty !== undefined)) {
        if (job.status !== 'stitched' || !job.finishedBoxId) throw fail('Stitching quantities can only be corrected on a completed Finished Goods batch.');
        const finished = await FinishedBox.findOne({ _id: job.finishedBoxId, ...companyFilter(req) }).session(session);
        if (!finished || finished.status !== 'available' || Number(finished.quantityAvailable) !== Number(finished.quantityProduced)) {
          throw fail('Finished Goods have changed or been dispatched. Stitching quantities cannot be edited.');
        }
        const dispatch = await Dispatch.findOne({ 'boxes.boxId': finished._id }).session(session);
        if (dispatch) throw fail('A Dispatch challan references this batch. Resolve it before editing Stitching.');
        if (Number(job.stitchingOutputQty) + Number(job.stitchingRejectedQty) !== Number(job.constructionType === 'die_cut' ? job.dieCutOutputQty : job.rsOutputQty)) {
          throw fail('Stitched good output plus rejects must equal the accepted upstream finishing quantity.', 400);
        }
        const oldGood = Number(finished.quantityProduced);
        const newGood = Number(job.stitchingOutputQty);
        const delta = newGood - oldGood;
        if (job.productionPlanId && delta !== 0) {
          const plan = await ProductionPlan.findOne({ _id: job.productionPlanId, ...companyFilter(req) }).session(session);
          if (!plan) throw fail('The linked production plan no longer exists.');
          const pending = await BoxProductionBatch.aggregate([
            { $match: { ...companyFilter(req), productionPlanId: plan._id, status: { $in: ['rs_pending', 'stitching_pending'] }, _id: { $ne: job._id } } },
            { $group: { _id: null, quantity: { $sum: '$quantityAtRotary' } } }
          ]).session(session);
          if (Number(plan.completedBoxes) + delta + Number(pending[0]?.quantity || 0) > Number(plan.plannedBoxes) || Number(plan.completedBoxes) + delta < 0) {
            throw fail('Corrected stitched quantity would put the linked production plan outside its planned quantity.');
          }
          plan.completedBoxes = Number(plan.completedBoxes) + delta;
          plan.status = plan.completedBoxes >= plan.plannedBoxes ? 'completed' : 'in_progress';
          await plan.save({ session });
        }
        finished.quantityProduced = newGood;
        finished.quantityAvailable = newGood;
        const totalCost = Number(finished.costBreakdown?.totalCost ?? finished.materialCost ?? 0);
        finished.costPerBox = newGood > 0 ? Number((totalCost / newGood).toFixed(4)) : 0;
        finished.costBreakdown = { ...finished.costBreakdown, costPerBox: finished.costPerBox };
        await finished.save({ session });
        if (delta !== 0) {
          await logAdjustment(req, session, {
            referenceId: finished._id, referenceModel: 'FinishedBox', itemType: 'finished_good',
            quantityChange: delta, weightChangeKg: 0,
            summary: finished.batchNumber + ' corrected stitched quantity',
            notes: 'Stitching quantity correction. Reason: ' + reason
          });
        }
      }
      if (stage === 'rs' && (body.rsOutputQty !== undefined || body.rsRejectedQty !== undefined)) {
        if (Number(job.rsOutputQty) + Number(job.rsRejectedQty) !== Number(job.quantityAtRotary)) throw fail('RS good output plus rejects must equal Rotary input.', 400);
      }
      if (stage === 'stitching' && (body.stitchingOutputQty !== undefined || body.stitchingRejectedQty !== undefined)) {
        if (Number(job.stitchingOutputQty) + Number(job.stitchingRejectedQty) !== Number(job.constructionType === 'die_cut' ? job.dieCutOutputQty : job.rsOutputQty)) throw fail('Stitched good output plus rejects must equal accepted upstream output.', 400);
      }
      if (stage === 'die-cutting' && ['die_cut', 'stitched'].includes(job.status) && job.finishedBoxId) {
        const finishedMetadata = await FinishedBox.findOne({ _id: job.finishedBoxId, ...companyFilter(req) }).session(session);
        if (!finishedMetadata || finishedMetadata.status !== 'available' || Number(finishedMetadata.quantityAvailable) !== Number(finishedMetadata.quantityProduced)) throw fail('Finished Goods have changed or been dispatched. Die-cutting details cannot be edited.');
        const dispatch = await Dispatch.findOne({ 'boxes.boxId': finishedMetadata._id }).session(session);
        if (dispatch) throw fail('A Dispatch challan references this Finished Goods batch. Resolve it before editing Die-cutting.');
        finishedMetadata.manufacturedAt = job.dieCutDate;
        finishedMetadata.dieCutDate = job.dieCutDate;
        finishedMetadata.dieCutOperator = job.dieCutOperator;
        finishedMetadata.dieCutMachine = job.dieCutMachine;
        await finishedMetadata.save({ session });
      }
      if (stage === 'stitching') {
        if (job.status !== 'stitched' || !job.finishedBoxId) throw fail('Only completed Stitching jobs can be edited.');
        const finishedMetadata = await FinishedBox.findOne({ _id: job.finishedBoxId, ...companyFilter(req) }).session(session);
        if (!finishedMetadata || finishedMetadata.status !== 'available' || Number(finishedMetadata.quantityAvailable) !== Number(finishedMetadata.quantityProduced)) {
          throw fail('Finished Goods have changed or been dispatched. Stitching details cannot be edited.');
        }
        const dispatch = await Dispatch.findOne({ 'boxes.boxId': finishedMetadata._id }).session(session);
        if (dispatch) throw fail('A Dispatch challan references this Finished Goods batch. Resolve it before editing Stitching.');
        finishedMetadata.manufacturedAt = job.stitchingDate;
        finishedMetadata.stitchingDate = job.stitchingDate;
        finishedMetadata.stitchingOperator = job.stitchingOperator;
        finishedMetadata.stitchingMachine = job.stitchingMachine;
        await finishedMetadata.save({ session });
      }
      await job.save({ session });
      await writeAuditLog(req, {
        action: 'factory_job.edited', entityType: config.Model.modelName, entityId: job._id, entityLabel: job.batchNumber || job.runNumber,
        summary: 'Edited ' + stage + ' job ' + (job.batchNumber || job.runNumber) + '.',
        metadata: { stage, reason, before, after, fields: allowed }
      }, session);
      result = job;
    });
    return res.json({ message: 'Job updated. The correction has been added to the audit trail.', job: result });
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Unable to update this factory job.' });
  } finally { await session.endSession(); }
};

exports.deleteJob = async (req, res) => {
  const stage = String(req.params.stage || '');
  const id = req.params.id;
  if (!mongoose.isValidObjectId(id)) return res.status(400).json({ message: 'Invalid factory job.' });
  let reason;
  try { reason = requireReason(req.body?.reason); } catch (error) { return res.status(error.statusCode).json({ message: error.message }); }
  const session = await mongoose.startSession();
  try {
    let label = '';
    await session.withTransaction(async () => {
      if (stage === 'cutting') {
        const job = await CutSheetBatch.findOne({ _id: id, ...companyFilter(req) }).session(session);
        if (!job) throw fail('Cut-sheet job not found.', 404);
        label = job.batchNumber;
        await reverseCutting(req, session, job, reason);
      } else if (stage === 'corrugation') {
        const job = await ProductionRun.findOne({ _id: id, ...companyFilter(req) }).session(session);
        if (!job) throw fail('Corrugation job not found.', 404);
        label = job.runNumber;
        await reverseCorrugation(req, session, job, reason);
      } else if (stage === 'printing') {
        const job = await PrintedSheetBatch.findOne({ _id: id, ...companyFilter(req) }).session(session);
        if (!job) throw fail('Printing job not found.', 404);
        label = job.batchNumber;
        await reversePrinting(req, session, job, reason);
      } else if (stage === 'pasting') {
        const job = await PastingRun.findOne({ _id: id, ...companyFilter(req) }).session(session);
        if (!job) throw fail('Pasting job not found.', 404);
        label = job.runNumber;
        await reversePasting(req, session, job, reason);
      } else if (stage === 'rotary') {
        const job = await BoxProductionBatch.findOne({ _id: id, ...companyFilter(req) }).session(session);
        if (!job) throw fail('Rotary job not found.', 404);
        label = job.batchNumber;
        await reverseRotary(req, session, job, reason);
      } else if (stage === 'rs') {
        const job = await BoxProductionBatch.findOne({ _id: id, ...companyFilter(req) }).session(session);
        if (!job) throw fail('RS job not found.', 404);
        label = job.batchNumber;
        await reverseRs(req, session, job, reason);
      } else if (stage === 'stitching') {
        const job = await BoxProductionBatch.findOne({ _id: id, ...companyFilter(req) }).session(session);
        if (!job) throw fail('Stitching job not found.', 404);
        label = job.batchNumber;
        await reverseStitching(req, session, job, reason);
      } else if (stage === 'die-cutting') {
        const job = await DieCutRun.findOne({ _id: id, ...companyFilter(req) }).session(session);
        if (!job) throw fail('Die-cutting run not found.', 404);
        label = job.runNumber;
        await reverseDieCutRun(req, session, job, reason);
      } else {
        throw fail('This factory stage does not support corrections.', 400);
      }
      await writeAuditLog(req, {
        action: 'factory_job.reversed', entityType: 'FactoryJob', entityId: new mongoose.Types.ObjectId(id), entityLabel: label,
        summary: 'Reversed ' + stage + ' job ' + label + '.',
        metadata: { stage, reason }
      }, session);
    });
    return res.json({ message: stage + ' job ' + label + ' was reversed. Stock movements and audit history were preserved.' });
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    console.error('[FACTORY JOB CORRECTION] Reversal failed:', error.message);
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Unable to reverse this factory job. No changes were committed.' });
  } finally { await session.endSession(); }
};

exports.getFactoryJobHistory = async (req, res) => {
  try {
    const batches = await BoxProductionBatch.find(companyFilter(req))
      .populate('customerId', 'name').populate('sourceSheetId', 'ply lengthInches widthInches')
      .populate('finishedBoxId', 'batchNumber quantityProduced quantityAvailable status')
      .sort({ rotaryDate: -1, createdAt: -1 }).limit(1000).lean();
    return res.json({ batches });
  } catch (error) {
    console.error('[FACTORY JOB CORRECTION] History failed:', error.message);
    return res.status(500).json({ message: 'Unable to load factory job history.' });
  }
};
