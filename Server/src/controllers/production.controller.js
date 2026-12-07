const mongoose = require('mongoose');
const ProductionRun = require('../models/ProductionRun.model');
const CorrugatedSheet = require('../models/CorrugatedSheet.model');
const ReelUnit = require('../models/ReelUnit.model');
const TukdeUnit = require('../models/TukdeUnit.model');
const issueTukde = require('../utils/issueTukde');
const StockMovement = require('../models/StockMovement.model');
const Sequence = require('../models/Sequence.model');
const { calculateProductionBalance } = require('../utils/productionAccounting');
const writeAuditLog = require('../utils/writeAuditLog');
const { calculateWidthSubstitution } = require('../utils/widthSubstitution');
const { resolveLandedRatePerKg, calculateMaterialCost, calculateUnitMaterialCost } = require('../utils/materialCosting');
const { buildDateRangeFilter, isValidDateOnly } = require('../utils/dateFilters');
const { normalizeWasteBreakdown } = require('../utils/productionWaste');
const { calculateWasteMaterialCost } = require('../utils/wasteCosting');
const consumeRawMaterials = require('../utils/consumeRawMaterials');

const companyFilter = (req) => req.companyKey === 'nsb-industrial-solutions'
  ? { companyKey: 'nsb-industrial-solutions' }
  : { $or: [{ companyKey: 'sk-packaging' }, { companyKey: { $exists: false } }] };

exports.getProductionIssueOptions = async (req, res) => {
  try {
    const tukdes = await TukdeUnit.find({
      ...companyFilter(req),
      tukdeType: 'specified',
      weightSource: 'verified',
      status: { $in: ['available', 'partial'] },
      remainingWeightKg: { $gt: 0 }
    }).select('tukdeCode widthInches bf gsm quality remainingWeightKg ratePerKg createdAt')
      .sort({ createdAt: 1, tukdeCode: 1 }).lean();
    return res.json({ tukdes: tukdes.map(item => ({
      ...item,
      remainingWeightKg: Number(item.remainingWeightKg?.toString?.() ?? item.remainingWeightKg ?? 0),
      ratePerKg: Number(item.ratePerKg?.toString?.() ?? item.ratePerKg ?? 0)
    })) });
  } catch (error) {
    console.error('[PRODUCTION] Tukde issue options failed:', error.message);
    return res.status(500).json({ message: 'Unable to load verified Tukde for production.' });
  }
};

exports.getProductionRuns = async (req, res) => {
  try {
    const filter = buildDateRangeFilter(req.query.from, req.query.to, 'runDate');
    const runs = await ProductionRun.find(filter)
      .sort({ runDate: -1, createdAt: -1 })
      .limit(1000)
      .populate('recordedBy', 'name')
      .lean();
    const runIds = runs.map((run) => run._id);
    const sheets = await CorrugatedSheet.find({ productionRunId: { $in: runIds } })
      .select('productionRunId ply lengthInches widthInches sheetCount totalWeightKg unitCostPerKg costingStatus status')
      .lean();
    const sheetsByRun = new Map();
    for (const sheet of sheets) {
      const key = String(sheet.productionRunId);
      if (!sheetsByRun.has(key)) sheetsByRun.set(key, []);
      sheetsByRun.get(key).push(sheet);
    }
    return res.json({
      runs: runs.map((run) => ({
        ...run,
        outputSheets: sheetsByRun.get(String(run._id)) || [],
        widthSubstitutions: (run.inputReels || []).filter((input) => Number(input.widthVarianceInches || 0) !== 0)
      }))
    });
  } catch (error) {
    console.error('[PRODUCTION] History query failed:', error.message);
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Unable to fetch production history.' });
  }
};

exports.recordProduction = async (req, res) => {
  const {
    shift,
    operatorName,
    machineName: rawMachineName,
    fluteProfile: rawFluteProfile = 'narrow',
    wasteBreakdown: rawWasteBreakdown = [],
    runDate: rawRunDate,
    inputReels,
    outputSheets,
    rawMaterialConsumptions = [],
    recoverableWasteKg: rawRecoverableWasteKg
  } = req.body || {};

  if (rawRunDate !== undefined && !isValidDateOnly(rawRunDate)) {
    return res.status(400).json({ message: 'Production date must be a real calendar date in YYYY-MM-DD format.' });
  }
  const runDate = rawRunDate ? new Date(rawRunDate + 'T00:00:00+05:30') : new Date();

  if (!Array.isArray(inputReels) || inputReels.length < 2 || inputReels.length > 10 ||
      !Array.isArray(outputSheets) || outputSheets.length === 0) {
    return res.status(400).json({ message: 'Select 2–10 input materials covering plain-surface and flute roles, and at least one output 2-ply sheet line.' });
  }
  if (inputReels.some((item) => !item || typeof item !== 'object') ||
      outputSheets.some((item) => !item || typeof item !== 'object')) {
    return res.status(400).json({ message: 'Input reel and output sheet lines must be valid objects.' });
  }

  const recoverableWasteKg = rawRecoverableWasteKg === undefined || rawRecoverableWasteKg === null || rawRecoverableWasteKg === ''
    ? 0
    : Number(rawRecoverableWasteKg);
  if (!Number.isFinite(recoverableWasteKg) || recoverableWasteKg < 0) {
    return res.status(400).json({ message: 'Measured recoverable scrap must be a non-negative number.' });
  }
  if (!['narrow', 'broad'].includes(rawFluteProfile)) return res.status(400).json({ message: 'Select a valid flute profile: narrow or broad.' });
  const fluteTakeUpFactor = rawFluteProfile === 'narrow' ? 1.5 : 1.6;
  const machineName = rawMachineName === undefined || rawMachineName === null ? '' : rawMachineName;
  if (typeof machineName !== 'string' || machineName.trim().length > 100) {
    return res.status(400).json({ message: 'Machine name must be text of at most 100 characters.' });
  }
  let wasteBreakdown;
  try {
    wasteBreakdown = normalizeWasteBreakdown(rawWasteBreakdown, recoverableWasteKg);
  } catch (error) {
    return res.status(error.statusCode || 400).json({ message: error.message });
  }

  if (!['plain_surface', 'flute'].every(role => inputReels.some(item => item?.reelRole === role)) ||
      inputReels.some(item => !['plain_surface', 'flute'].includes(item?.reelRole))) {
    return res.status(400).json({ message: 'Provide at least one plain-surface input and one flute input. Each source must be assigned to a valid role.' });
  }

  const inputs = inputReels.map((item) => ({
    ...item,
    sourceType: item.sourceType === 'tukde' ? 'tukde' : 'reel',
    sourceId: item.sourceType === 'tukde' ? item.tukdeId : item.reelId,
    weightConsumedKg: Number(item.weightConsumedKg),
    requestedWidthInches: item.requestedWidthInches === undefined || item.requestedWidthInches === ''
      ? null
      : Number(item.requestedWidthInches)
  }));
  const outputs = outputSheets.map((item) => ({
    ...item,
    totalWeightKg: Number(item.totalWeightKg),
    sheetCount: Number(item.sheetCount),
    lengthInches: Number(item.lengthInches),
    widthInches: Number(item.widthInches)
  }));

  if (inputs.some((item) => !mongoose.isValidObjectId(item.sourceId) || !Number.isFinite(item.weightConsumedKg) || item.weightConsumedKg <= 0 ||
      (item.requestedWidthInches !== null && (!Number.isFinite(item.requestedWidthInches) || item.requestedWidthInches <= 0)))) {
    return res.status(400).json({ message: 'Every input material needs a valid stock item, positive consumed weight and, when supplied, a positive required width.' });
  }
  if (new Set(inputs.map((item) => item.sourceType + ':' + String(item.sourceId))).size !== inputs.length) {
    return res.status(400).json({ message: 'A stock item can appear only once in a production run. Combine its consumed weight into one line.' });
  }
  if (outputs.some((item) => !Number.isFinite(item.totalWeightKg) || item.totalWeightKg <= 0 ||
      !Number.isInteger(item.sheetCount) || item.sheetCount <= 0 ||
      !Number.isFinite(item.lengthInches) || item.lengthInches <= 0 ||
      !Number.isFinite(item.widthInches) || item.widthInches <= 0 || Number(item.ply) !== 2)) {
    return res.status(400).json({ message: 'Every output line must have positive dimensions, weight and a whole-number sheet count.' });
  }

  const totalInputWeight = inputs.reduce((sum, item) => sum + item.weightConsumedKg, 0);
  const totalOutputWeight = outputs.reduce((sum, item) => sum + item.totalWeightKg, 0);
  let productionBalance;
  try {
    productionBalance = calculateProductionBalance(totalInputWeight, totalOutputWeight, recoverableWasteKg);
  } catch (error) {
    return res.status(400).json({ message: error.message });
  }
  const processLossKg = productionBalance.processLossKg;
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const existingCount = await ProductionRun.countDocuments().session(session);
    const sequence = await Sequence.findOneAndUpdate(
      { _id: 'production-run' },
      [{ $set: { value: { $add: [{ $max: [{ $ifNull: ['$value', existingCount] }, existingCount] }, 1] } } }],
      { new: true, upsert: true, session, updatePipeline: true }
    );
    const runNumber = 'PR-' + String(sequence.value).padStart(5, '0');

    const tracedInputs = [];
    for (const input of inputs) {
      const consumedWeight = input.weightConsumedKg;
      const requestedWidthInches = input.requestedWidthInches;
      if (input.sourceType === 'tukde') {
        const issued = await issueTukde({
          req, session, tukdeId: input.sourceId, weightKg: consumedWeight, movementDate: runDate,
          movementType: 'production_issue', reference: runNumber,
          notes: 'Issued to Corrugation Run ' + runNumber
        });
        const width = issued.actualWidthInches;
        const requestedWidth = requestedWidthInches || width;
        const widthTrace = calculateWidthSubstitution(requestedWidth, width);
        tracedInputs.push({
          sourceType: 'tukde', tukdeId: issued.tukdeId, tukdeCode: issued.tukdeCode,
          reelRole: input.reelRole, reelCode: issued.tukdeCode,
          requestedWidthInches: requestedWidth, actualWidthInches: width,
          widthVarianceInches: widthTrace.varianceInches,
          bf: issued.bf, gsm: issued.gsm, quality: issued.quality,
          landedRatePerKg: issued.landedRatePerKg, materialCost: issued.materialCost,
          weightConsumedKg: consumedWeight
        });
      } else {
        const reel = await ReelUnit.findById(input.sourceId).session(session);
        if (!reel || !['available', 'partial'].includes(reel.status)) {
          const error = new Error('Selected reel ' + input.sourceId + ' is not available for production.');
          error.statusCode = 409;
          throw error;
        }
        const currentWeight = Number(reel.remainingWeightKg.toString());
        if (currentWeight + 1e-9 < consumedWeight) {
          const error = new Error('Insufficient weight in Reel ' + reel.reelCode + '. Available: ' + currentWeight + 'kg, Requested: ' + consumedWeight + 'kg');
          error.statusCode = 409;
          throw error;
        }
        const remainingAfterIssue = Math.max(0, currentWeight - consumedWeight);
        const newWeight = remainingAfterIssue <= 1e-9 ? 0 : remainingAfterIssue;
        const newStatus = newWeight === 0 ? 'consumed' : 'partial';
        const updatedReel = await ReelUnit.findOneAndUpdate(
          { _id: reel._id, remainingWeightKg: reel.remainingWeightKg, status: reel.status },
          { $set: { remainingWeightKg: mongoose.Types.Decimal128.fromString(String(newWeight)), status: newStatus } },
          { new: true, session }
        );
        if (!updatedReel) {
          const error = new Error('Reel ' + reel.reelCode + ' stock changed during this entry. Refresh and try again.');
          error.statusCode = 409;
          throw error;
        }
        const actualWidthInches = Number(reel.reelWidthInches);
        const landedRatePerKg = resolveLandedRatePerKg(reel.landedRatePerKg?.toString() || 0, reel.ratePerKg.toString());
        const materialCost = calculateMaterialCost(consumedWeight, landedRatePerKg);
        const requestedWidth = requestedWidthInches || actualWidthInches;
        const widthTrace = calculateWidthSubstitution(requestedWidth, actualWidthInches);
        tracedInputs.push({
          sourceType: 'reel', reelId: reel._id, reelRole: input.reelRole,
          reelCode: reel.reelCode, requestedWidthInches: requestedWidth,
          actualWidthInches, widthVarianceInches: widthTrace.varianceInches,
          bf: reel.bf, gsm: reel.gsm, quality: reel.quality,
          landedRatePerKg, materialCost, weightConsumedKg: consumedWeight
        });
        await StockMovement.create([{
          movementDate: runDate, movementType: 'production_issue', referenceId: reel._id,
          referenceModel: 'ReelUnit', itemType: 'reel',
          specificationSummary: 'Reel ' + reel.reelCode + ' | Actual ' + actualWidthInches + '" | Required ' + requestedWidth + '" | ' + runNumber,
          quantityChange: newStatus === 'consumed' ? -1 : 0,
          weightChangeKg: mongoose.Types.Decimal128.fromString(String(-consumedWeight)),
          notes: 'Issued to Production Run ' + runNumber +
            (widthTrace.isSubstitution ? '; width substitution ' + requestedWidth + '" required, ' + actualWidthInches + '" used (' + widthTrace.substitutionDirection + ')' : ''),
          performedBy: req.user._id
        }], { session, ordered: true });
      }
    }

    const aggregateRole = (role) => {
      const lines = tracedInputs.filter(item => item.reelRole === role);
      const weight = lines.reduce((sum, item) => sum + Number(item.weightConsumedKg), 0);
      return {
        weightConsumedKg: weight,
        gsm: weight ? lines.reduce((sum, item) => sum + Number(item.gsm) * Number(item.weightConsumedKg), 0) / weight : 0,
        actualWidthInches: weight ? lines.reduce((sum, item) => sum + Number(item.actualWidthInches) * Number(item.weightConsumedKg), 0) / weight : 0
      };
    };
    const plainInput = aggregateRole('plain_surface');
    const fluteInput = aggregateRole('flute');
    if (!plainInput.weightConsumedKg || !fluteInput.weightConsumedKg || plainInput.gsm <= 0 || fluteInput.gsm <= 0) {
      const error = new Error('Both plain-surface and flute materials need valid GSM specifications to calculate flute take-up.'); error.statusCode = 400; throw error;
    }
    // Aggregate multiple reel/Tukde lots by consumed-weight average while preserving every lot in the trace.
    const expectedFluteWeightKg = Number((plainInput.weightConsumedKg * (fluteInput.gsm / plainInput.gsm) * (fluteInput.actualWidthInches / plainInput.actualWidthInches) * fluteTakeUpFactor).toFixed(3));
    const actualFluteWeightKg = fluteInput.weightConsumedKg;
    const fluteWeightVarianceKg = Number((actualFluteWeightKg - expectedFluteWeightKg).toFixed(3));

    const reelMaterialCost = Number(tracedInputs.filter(item => item.sourceType !== 'tukde').reduce((sum, item) => sum + item.materialCost, 0).toFixed(2));
    const tukdeMaterialCost = Number(tracedInputs.filter(item => item.sourceType === 'tukde').reduce((sum, item) => sum + item.materialCost, 0).toFixed(2));
    const rawConsumption = await consumeRawMaterials({
      req, session, consumptions: rawMaterialConsumptions, movementDate: runDate,
      reference: runNumber, notes: 'Consumed during corrugation production ' + runNumber
    });
    const rawMaterialCost = rawConsumption.totalCost;
    const totalMaterialCost = Number((reelMaterialCost + tukdeMaterialCost + rawMaterialCost).toFixed(2));
    const materialCostPerOutputKg = calculateUnitMaterialCost(totalMaterialCost, totalOutputWeight);
    const wasteCostingStatus = tracedInputs.every((item) => Number(item.landedRatePerKg) > 0) &&
      rawConsumption.lines.every((line) => Number(line.rate) > 0) ? 'available' : 'pending';
    const wasteCost = calculateWasteMaterialCost({
      totalMaterialCost, totalInputWeightKg: totalInputWeight,
      recoverableWasteKg, processLossKg
    });

    const [run] = await ProductionRun.create([{
      runNumber,
      runDate,
      shift,
      operatorName: typeof operatorName === 'string' ? operatorName.trim() : '',
      machineName: machineName.trim(),
      fluteProfile: rawFluteProfile,
      fluteTakeUpFactor,
      expectedFluteWeightKg,
      actualFluteWeightKg,
      fluteWeightVarianceKg,
      wasteBreakdown: wasteBreakdown.map((row) => ({
        ...row,
        weightKg: mongoose.Types.Decimal128.fromString(String(row.weightKg)),
        materialCost: mongoose.Types.Decimal128.fromString(String(wasteCostingStatus === 'available' ? Number((row.weightKg * wasteCost.materialCostPerInputKg).toFixed(2)) : 0))
      })),
      inputReels: tracedInputs,
      totalInputWeightKg: totalInputWeight,
      totalOutputWeightKg: totalOutputWeight,
      totalMaterialCost,
      reelMaterialCost,
      tukdeMaterialCost,
      rawMaterialCost,
      rawMaterialConsumptions: rawConsumption.lines,
      materialCostPerOutputKg,
      materialCostPerInputKg: wasteCost.materialCostPerInputKg,
      recoverableWasteMaterialCost: wasteCostingStatus === 'available' ? wasteCost.recoverableWasteMaterialCost : 0,
      processLossMaterialCost: wasteCostingStatus === 'available' ? wasteCost.processLossMaterialCost : 0,
      wasteCostingStatus,
      recoverableWasteKg,
      processLossKg,
      wasteGeneratedKg: recoverableWasteKg,
      status: 'completed',
      recordedBy: req.user._id
    }], { session, ordered: true });

    for (const output of outputs) {
      const [sheet] = await CorrugatedSheet.create([{
        productionRunId: run._id,
        ply: output.ply,
        lengthInches: output.lengthInches,
        widthInches: output.widthInches,
        sheetCount: output.sheetCount,
        totalWeightKg: output.totalWeightKg,
        unitCostPerKg: materialCostPerOutputKg,
        costingStatus: 'available',
        status: 'available'
      }], { session, ordered: true });

      await StockMovement.create([{
        movementDate: runDate,
        movementType: 'sheet_cutting',
        referenceId: sheet._id,
        referenceModel: 'CorrugatedSheet',
        itemType: 'sheet',
        specificationSummary: '2Ply intermediate | ' + output.lengthInches + 'x' + output.widthInches,
        quantityChange: output.sheetCount,
        weightChangeKg: output.totalWeightKg,
        notes: '2-ply corrugated intermediate produced from Corrugation Run ' + runNumber,
        performedBy: req.user._id
      }], { session, ordered: true });
    }

    await writeAuditLog(req, { action: 'production.recorded', entityType: 'ProductionRun', entityId: run._id, entityLabel: runNumber, summary: 'Production run recorded: ' + runNumber, metadata: { totalInputWeightKg: totalInputWeight, totalOutputWeightKg: totalOutputWeight, totalMaterialCost, reelMaterialCost, rawMaterialCost, rawMaterialConsumptions: rawConsumption.lines, tukdeMaterialCost, materialCostPerOutputKg, materialCostPerInputKg: wasteCost.materialCostPerInputKg, recoverableWasteMaterialCost: wasteCost.recoverableWasteMaterialCost, processLossMaterialCost: wasteCost.processLossMaterialCost, wasteCostingStatus, recoverableWasteKg, wasteBreakdown, machineName: machineName.trim(), shift, operatorName, processLossKg, fluteProfile: rawFluteProfile, fluteTakeUpFactor, expectedFluteWeightKg, actualFluteWeightKg, fluteWeightVarianceKg, inputReelCount: tracedInputs.length, tukdeInputCount: tracedInputs.filter((item) => item.sourceType === 'tukde').length, outputLineCount: outputs.length, widthSubstitutions: tracedInputs.filter((item) => item.widthVarianceInches !== 0).map((item) => ({ reelCode: item.reelCode, requestedWidthInches: item.requestedWidthInches, actualWidthInches: item.actualWidthInches, varianceInches: item.widthVarianceInches })) } }, session);
    await session.commitTransaction();
    return res.status(201).json({
      message: 'Production run recorded successfully',
      runNumber,
      wasteGeneratedKg: recoverableWasteKg,
      recoverableWasteKg,
      processLossKg
    });
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    console.error('[PRODUCTION ERROR]', error.message);
    return res.status(error.statusCode || (error.name === 'ValidationError' ? 400 : 500))
      .json({ message: error.message || 'Error recording production' });
  } finally {
    await session.endSession();
  }
};
