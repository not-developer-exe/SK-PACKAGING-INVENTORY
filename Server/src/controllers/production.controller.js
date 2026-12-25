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
const { classifyReelRemainder } = require('../utils/reelRemainder');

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
    const filter = { ...buildDateRangeFilter(req.query.from, req.query.to, 'runDate'), ...companyFilter(req) };
    const runs = await ProductionRun.find(filter)
      .sort({ runDate: -1, createdAt: -1 })
      .limit(1000)
      .populate('recordedBy', 'name')
      .lean();
    const runIds = runs.map((run) => run._id);
    const sheets = await CorrugatedSheet.find({ productionRunId: { $in: runIds }, ...companyFilter(req) })
      .select('productionRunId ply lengthInches widthInches sheetCount totalWeightKg plainPaperWeightKg flutePaperWeightKg weightCalculationMethod unitCostPerKg costingStatus status')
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

const TUKDE_TRANSFER_THRESHOLD_KG = 200;
const roundKg = value => Number(Number(value).toFixed(6));
const decimalKg = value => mongoose.Types.Decimal128.fromString(String(roundKg(value)));

exports.recordProduction = async (req, res) => {
  const {
    shift,
    operatorName,
    machineName: rawMachineName,
    fluteProfile: rawFluteProfile = 'narrow',
    runDate: rawRunDate,
    inputReels,
    outputSheets,
    rawMaterialConsumptions = []
  } = req.body || {};

  if (rawRunDate !== undefined && !isValidDateOnly(rawRunDate)) {
    return res.status(400).json({ message: 'Production date must be a real calendar date in YYYY-MM-DD format.' });
  }
  const runDate = rawRunDate ? new Date(rawRunDate + 'T00:00:00+05:30') : new Date();

  if (!Array.isArray(inputReels) || inputReels.length < 2 || inputReels.length > 10 ||
      !Array.isArray(outputSheets) || outputSheets.length === 0) {
    return res.status(400).json({ message: 'Select 2–10 input reels covering plain-surface and flute roles, and enter at least one 2-ply output size and quantity.' });
  }
  if (inputReels.some(item => !item || typeof item !== 'object') ||
      outputSheets.some(item => !item || typeof item !== 'object')) {
    return res.status(400).json({ message: 'Input reel and output sheet lines must be valid objects.' });
  }
  if (!['narrow', 'broad'].includes(rawFluteProfile)) {
    return res.status(400).json({ message: 'Select a valid flute profile: narrow or broad.' });
  }
  if (!Array.isArray(rawMaterialConsumptions)) {
    return res.status(400).json({ message: 'Raw material consumptions must be a list.' });
  }
  const recoverableWasteKg = 0;
  const fluteTakeUpFactor = rawFluteProfile === 'narrow' ? 1.5 : 1.6;
  const machineName = rawMachineName === undefined || rawMachineName === null ? '' : rawMachineName;
  if (typeof machineName !== 'string' || machineName.trim().length > 100) {
    return res.status(400).json({ message: 'Machine name must be text of at most 100 characters.' });
  }

  if (!['plain_surface', 'flute'].every(role => inputReels.some(item => item?.reelRole === role)) ||
      inputReels.some(item => !['plain_surface', 'flute'].includes(item?.reelRole))) {
    return res.status(400).json({ message: 'Provide at least one plain-surface reel and one flute reel.' });
  }

  const inputs = inputReels.map((item, index) => ({
    index,
    sourceType: item.sourceType === 'tukde' ? 'tukde' : 'reel',
    sourceId: item.sourceType === 'tukde' ? item.tukdeId : item.reelId,
    reelRole: item.reelRole
  }));
  if (inputs.some(item => !mongoose.isValidObjectId(item.sourceId))) {
    return res.status(400).json({ message: 'Select a valid stock reel or Tukde for every input row.' });
  }
  if (new Set(inputs.map(item => item.sourceType + ':' + String(item.sourceId))).size !== inputs.length) {
    return res.status(400).json({ message: 'A reel or Tukde can appear only once in a production run. Remove duplicate selections.' });
  }

  const outputs = outputSheets.map((item, index) => ({
    ply: 2,
    lengthInches: Number(item.lengthInches),
    widthInches: Number(item.widthInches),
    sheetCount: Number(item.sheetCount),
    lineNumber: index + 1
  }));
  if (outputs.some(item => !Number.isFinite(item.lengthInches) || item.lengthInches <= 0 ||
      !Number.isFinite(item.widthInches) || item.widthInches <= 0 ||
      !Number.isInteger(item.sheetCount) || item.sheetCount <= 0 ||
      (item.ply !== 2))) {
    return res.status(400).json({ message: 'Every output line needs positive 2-ply sheet dimensions and a positive whole-number sheet quantity.' });
  }

  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const sourceDocuments = new Map();
    const calculationSources = [];

    // Read the selected stock inside the same transaction that will deduct it.
    // Inputs are processed top-to-bottom for each paper role.
    for (const input of inputs) {
      let source;
      if (input.sourceType === 'tukde') {
        source = await TukdeUnit.findOne({
          _id: input.sourceId,
          ...companyFilter(req),
          tukdeType: 'specified',
          weightSource: 'verified',
          status: { $in: ['available', 'partial'] },
          remainingWeightKg: { $gt: 0 }
        }).session(session);
        if (!source) {
          const error = new Error('Selected Tukde is unavailable or not verified. Only specified, physically verified Tukde can be used in production.');
          error.statusCode = 409;
          throw error;
        }
      } else {
        source = await ReelUnit.findOne({
          _id: input.sourceId,
          ...companyFilter(req),
          status: { $in: ['available', 'partial'] },
          remainingWeightKg: { $gt: 0 }
        }).session(session);
        if (!source) {
          const error = new Error('Selected reel ' + input.sourceId + ' is not available for production.');
          error.statusCode = 409;
          throw error;
        }
      }

      const sourceKey = input.sourceType + ':' + String(source._id);
      const remainingWeightKg = Number(source.remainingWeightKg.toString());
      const gsm = Number(source.gsm);
      if (!Number.isFinite(gsm) || gsm <= 0 || !Number.isFinite(remainingWeightKg) || remainingWeightKg <= 0) {
        const error = new Error('Selected stock ' + (source.reelCode || source.tukdeCode) + ' is missing a valid GSM or remaining weight.');
        error.statusCode = 400;
        throw error;
      }
      sourceDocuments.set(sourceKey, source);
      calculationSources.push({
        sourceType: input.sourceType,
        sourceId: String(source._id),
        reelId: input.sourceType === 'reel' ? source._id : null,
        tukdeId: input.sourceType === 'tukde' ? source._id : null,
        reelRole: input.reelRole,
        reelCode: source.reelCode || source.tukdeCode,
        tukdeCode: source.tukdeCode || '',
        actualWidthInches: Number(input.sourceType === 'tukde' ? source.widthInches : source.reelWidthInches),
        bf: Number(source.bf),
        gsm,
        quality: source.quality,
        weightSource: source.weightSource || 'verified',
        availableWeightKg: remainingWeightKg,
        remainingWeightKg,
        ratePerKg: Number(source.ratePerKg.toString()),
        landedRatePerKg: input.sourceType === 'reel'
          ? resolveLandedRatePerKg(source.landedRatePerKg?.toString?.() || 0, source.ratePerKg.toString())
          : Number(source.ratePerKg.toString())
      });
    }

    let paperCalculation;
    try {
      paperCalculation = require('../utils/productionPaperWeight').calculateProductionPaperWeights({
        inputSources: calculationSources,
        outputSheets: outputs,
        fluteTakeUpFactor
      });
    } catch (error) {
      error.statusCode = error.statusCode || 400;
      throw error;
    }

    const totalInputWeight = paperCalculation.totalInputWeightKg;
    const totalOutputWeight = paperCalculation.totalOutputWeightKg;
    const processLossKg = 0;
    const productionBalance = calculateProductionBalance(totalInputWeight, totalOutputWeight, recoverableWasteKg);
    if (productionBalance.processLossKg > 0.002) {
      const error = new Error('Calculated reel consumption and sheet output do not reconcile. Please review the selected reel order and output quantity.');
      error.statusCode = 400;
      throw error;
    }

    const existingCount = await ProductionRun.countDocuments().session(session);
    const sequence = await Sequence.findOneAndUpdate(
      { _id: 'production-run' },
      [{ $set: { value: { $add: [{ $max: [{ $ifNull: ['$value', existingCount] }, existingCount] }, 1] } } }],
      { returnDocument: 'after', upsert: true, session, updatePipeline: true }
    );
    const runNumber = 'PR-' + String(sequence.value).padStart(5, '0');

    const transferredReels = [];
    const fullyConsumedReels = [];
    const tracedInputs = [];

    for (const allocatedInput of paperCalculation.consumedInputs) {
      const sourceKey = allocatedInput.sourceType + ':' + String(allocatedInput.sourceId);
      const source = sourceDocuments.get(sourceKey);
      if (!source) throw new Error('A selected paper source could not be resolved inside the production transaction.');

      const consumedWeight = roundKg(allocatedInput.weightConsumedKg);
      if (consumedWeight <= 0) continue;
      const requestedWidthInches = Number(allocatedInput.actualWidthInches);
      const widthTrace = calculateWidthSubstitution(requestedWidthInches, Number(allocatedInput.actualWidthInches));

      if (allocatedInput.sourceType === 'tukde') {
        const issued = await issueTukde({
          req, session, tukdeId: source._id, weightKg: consumedWeight, movementDate: runDate,
          movementType: 'production_issue', reference: runNumber,
          notes: 'Calculated sheet-area consumption for Corrugation Run ' + runNumber
        });
        tracedInputs.push({
          sourceType: 'tukde', tukdeId: issued.tukdeId, tukdeCode: issued.tukdeCode,
          reelRole: allocatedInput.reelRole, reelCode: issued.tukdeCode,
          requestedWidthInches, actualWidthInches: issued.actualWidthInches,
          widthVarianceInches: widthTrace.varianceInches,
          bf: issued.bf, gsm: issued.gsm, quality: issued.quality,
          landedRatePerKg: issued.landedRatePerKg, materialCost: issued.materialCost,
          weightConsumedKg: consumedWeight,
          consumptionBasis: 'sheet_area_gsm'
        });
        continue;
      }

      const currentWeight = Number(source.remainingWeightKg.toString());
      if (currentWeight + 0.000001 < consumedWeight) {
        const error = new Error('Insufficient weight in Reel ' + source.reelCode + '. Available: ' + currentWeight + 'kg, calculated requirement: ' + consumedWeight + 'kg.');
        error.statusCode = 409;
        throw error;
      }
      const disposition = classifyReelRemainder(currentWeight - consumedWeight, TUKDE_TRANSFER_THRESHOLD_KG);
      const remainingAfterUse = disposition.remainingWeightKg;
      const becomesTukde = disposition.action === 'transfer_to_tukde';
      const fullyConsumed = disposition.action === 'mark_consumed';
      const nextStatus = disposition.status;
      const nextReelWeight = disposition.action === 'keep_in_reel' ? remainingAfterUse : 0;

      const updatedReel = await ReelUnit.findOneAndUpdate(
        { _id: source._id, ...companyFilter(req), remainingWeightKg: source.remainingWeightKg, status: source.status },
        { $set: {
          remainingWeightKg: decimalKg(nextReelWeight),
          status: nextStatus
        } },
        { returnDocument: 'after', session }
      );
      if (!updatedReel) {
        const error = new Error('Reel ' + source.reelCode + ' stock changed during this entry. Refresh and try again.');
        error.statusCode = 409;
        throw error;
      }

      const landedRatePerKg = resolveLandedRatePerKg(source.landedRatePerKg?.toString?.() || 0, source.ratePerKg.toString());
      const materialCost = calculateMaterialCost(consumedWeight, landedRatePerKg);
      tracedInputs.push({
        sourceType: 'reel', reelId: source._id, reelRole: allocatedInput.reelRole,
        reelCode: source.reelCode, requestedWidthInches, actualWidthInches: Number(source.reelWidthInches),
        widthVarianceInches: widthTrace.varianceInches,
        bf: source.bf, gsm: source.gsm, quality: source.quality,
        landedRatePerKg, materialCost, weightConsumedKg: consumedWeight,
        consumptionBasis: 'sheet_area_gsm'
      });

      await StockMovement.create([{
        companyKey: req.companyKey || 'sk-packaging',
        movementDate: runDate,
        movementType: 'production_issue',
        referenceId: source._id,
        referenceModel: 'ReelUnit',
        itemType: 'reel',
        specificationSummary: 'Reel ' + source.reelCode + ' | ' + allocatedInput.reelRole + ' | calculated sheet-area consumption | ' + runNumber,
        quantityChange: fullyConsumed ? -1 : 0,
        weightChangeKg: mongoose.Types.Decimal128.fromString(String(-consumedWeight)),
        notes: 'Calculated paper consumption from 2-ply sheet dimensions and output quantity for ' + runNumber,
        performedBy: req.user?._id
      }], { session, ordered: true });

      if (fullyConsumed) fullyConsumedReels.push({ reelCode: source.reelCode, consumedWeightKg: currentWeight });
      if (becomesTukde) {
        const existingTukdeCount = await TukdeUnit.countDocuments(companyFilter(req)).session(session);
        const tukdeSequence = await Sequence.findOneAndUpdate(
          { _id: 'tukde-unit' },
          [{ $set: { value: { $add: [{ $max: [{ $ifNull: ['$value', existingTukdeCount] }, existingTukdeCount] }, 1] } } }],
          { returnDocument: 'after', upsert: true, session, updatePipeline: true }
        );
        const tukdeCode = 'TK-' + String(tukdeSequence.value).padStart(6, '0');
        const tukdeRatePerKg = landedRatePerKg;
        const transferNotes = 'Automatically transferred from Reel ' + source.reelCode +
          ' after ' + runNumber + '. Calculated remaining balance: ' + remainingAfterUse.toFixed(3) + ' kg.';
        const [createdTukde] = await TukdeUnit.create([{
          companyKey: req.companyKey || 'sk-packaging',
          tukdeCode,
          tukdeType: 'specified',
          quality: source.quality,
          widthInches: source.reelWidthInches,
          bf: source.bf,
          gsm: source.gsm,
          sourceType: 'reel_transfer',
          sourceReelId: source._id,
          transferProductionRunId: null,
          sourceGroup: 'Transferred from Reel ' + source.reelCode,
          batchReference: runNumber,
          weightSource: source.weightSource || 'verified',
          originalWeightKg: decimalKg(remainingAfterUse),
          remainingWeightKg: decimalKg(remainingAfterUse),
          ratePerKg: decimalKg(tukdeRatePerKg),
          status: 'available',
          notes: transferNotes,
          recordedBy: req.user?._id
        }], { session, ordered: true });

        await StockMovement.create([
          {
            companyKey: req.companyKey || 'sk-packaging',
            movementDate: runDate,
            movementType: 'adjustment',
            referenceId: source._id,
            referenceModel: 'ReelUnit',
            itemType: 'reel',
            specificationSummary: 'Reel ' + source.reelCode + ' residual transferred to Tukde ' + tukdeCode,
            quantityChange: -1,
            weightChangeKg: mongoose.Types.Decimal128.fromString(String(-remainingAfterUse)),
            notes: 'Removed from Reel Stock and transferred to ' + tukdeCode + ' after ' + runNumber,
            performedBy: req.user?._id
          },
          {
            companyKey: req.companyKey || 'sk-packaging',
            movementDate: runDate,
            movementType: 'adjustment',
            referenceId: createdTukde._id,
            referenceModel: 'TukdeUnit',
            itemType: 'tukde',
            specificationSummary: 'Tukde ' + tukdeCode + ' created from Reel ' + source.reelCode,
            quantityChange: 1,
            weightChangeKg: mongoose.Types.Decimal128.fromString(String(remainingAfterUse)),
            notes: transferNotes,
            performedBy: req.user?._id
          }
        ], { session, ordered: true });
        // Link the Tukde after the ProductionRun has been created below.
        transferredReels.push({
          reelCode: source.reelCode,
          tukdeCode,
          remainingWeightKg: remainingAfterUse,
          tukdeId: createdTukde._id,
          sourceReelId: source._id
        });
      }
    }

    const reelMaterialCost = Number(tracedInputs.filter(item => item.sourceType !== 'tukde').reduce((sum, item) => sum + Number(item.materialCost), 0).toFixed(2));
    const tukdeMaterialCost = Number(tracedInputs.filter(item => item.sourceType === 'tukde').reduce((sum, item) => sum + Number(item.materialCost), 0).toFixed(2));
    const rawConsumption = await consumeRawMaterials({
      req, session, consumptions: rawMaterialConsumptions, movementDate: runDate,
      reference: runNumber, notes: 'Consumed during corrugation production ' + runNumber
    });
    const rawMaterialCost = rawConsumption.totalCost;
    const totalMaterialCost = Number((reelMaterialCost + tukdeMaterialCost + rawMaterialCost).toFixed(2));
    const materialCostPerOutputKg = calculateUnitMaterialCost(totalMaterialCost, totalOutputWeight);
    const wasteCostingStatus = tracedInputs.every(item => Number(item.landedRatePerKg) > 0) &&
      rawConsumption.lines.every(line => Number(line.rate) > 0) ? 'available' : 'pending';
    const wasteCost = calculateWasteMaterialCost({
      totalMaterialCost, totalInputWeightKg: totalInputWeight,
      recoverableWasteKg, processLossKg
    });

    const [run] = await ProductionRun.create([{
      companyKey: req.companyKey || 'sk-packaging',
      runNumber,
      runDate,
      shift,
      operatorName: typeof operatorName === 'string' ? operatorName.trim() : '',
      machineName: machineName.trim(),
      fluteProfile: rawFluteProfile,
      fluteTakeUpFactor,
      paperWeightCalculationMethod: 'sheet_area_gsm',
      plainPaperWeightKg: decimalKg(paperCalculation.plainPaperWeightKg),
      flutePaperWeightKg: decimalKg(paperCalculation.flutePaperWeightKg),
      expectedFluteWeightKg: decimalKg(paperCalculation.flutePaperWeightKg),
      actualFluteWeightKg: decimalKg(paperCalculation.flutePaperWeightKg),
      fluteWeightVarianceKg: decimalKg(0),
      wasteBreakdown: [],
      inputReels: tracedInputs,
      totalInputWeightKg: decimalKg(totalInputWeight),
      totalOutputWeightKg: decimalKg(totalOutputWeight),
      totalMaterialCost,
      reelMaterialCost,
      tukdeMaterialCost,
      rawMaterialCost,
      rawMaterialConsumptions: rawConsumption.lines,
      materialCostPerOutputKg,
      materialCostPerInputKg: wasteCost.materialCostPerInputKg,
      recoverableWasteMaterialCost: 0,
      processLossMaterialCost: 0,
      wasteCostingStatus,
      recoverableWasteKg: 0,
      processLossKg: decimalKg(processLossKg),
      wasteGeneratedKg: 0,
      status: 'completed',
      recordedBy: req.user._id
    }], { session, ordered: true });

    for (const transfer of transferredReels) {
      await TukdeUnit.updateOne(
        { _id: transfer.tukdeId, sourceReelId: transfer.sourceReelId, batchReference: runNumber },
        { $set: { transferProductionRunId: run._id } },
        { session }
      );
    }

    for (const output of paperCalculation.outputs) {
      const [sheet] = await CorrugatedSheet.create([{
        companyKey: req.companyKey || 'sk-packaging',
        productionRunId: run._id,
        ply: 2,
        lengthInches: output.lengthInches,
        widthInches: output.widthInches,
        sheetCount: output.sheetCount,
        totalWeightKg: decimalKg(output.totalWeightKg),
        plainPaperWeightKg: decimalKg(output.plainPaperWeightKg),
        flutePaperWeightKg: decimalKg(output.flutePaperWeightKg),
        weightCalculationMethod: 'sheet_area_gsm',
        unitCostPerKg: materialCostPerOutputKg,
        costingStatus: 'available',
        status: 'available'
      }], { session, ordered: true });

      await StockMovement.create([{
        companyKey: req.companyKey || 'sk-packaging',
        movementDate: runDate,
        movementType: 'sheet_cutting',
        referenceId: sheet._id,
        referenceModel: 'CorrugatedSheet',
        itemType: 'sheet',
        specificationSummary: '2Ply intermediate | ' + output.lengthInches + 'x' + output.widthInches,
        quantityChange: output.sheetCount,
        weightChangeKg: decimalKg(output.totalWeightKg),
        notes: '2-ply sheets produced from ' + runNumber + '; plain paper ' +
          output.plainPaperWeightKg.toFixed(3) + ' kg, flute paper ' + output.flutePaperWeightKg.toFixed(3) + ' kg. Weight calculated from GSM, sheet area and flute factor.',
        performedBy: req.user._id
      }], { session, ordered: true });
    }

    await writeAuditLog(req, {
      action: 'production.recorded',
      entityType: 'ProductionRun',
      entityId: run._id,
      entityLabel: runNumber,
      summary: 'Corrugation run recorded using GSM-based sheet-area paper calculation: ' + runNumber,
      metadata: {
        paperWeightCalculationMethod: 'sheet_area_gsm',
        fluteProfile: rawFluteProfile,
        fluteTakeUpFactor,
        plainPaperWeightKg: paperCalculation.plainPaperWeightKg,
        flutePaperWeightKg: paperCalculation.flutePaperWeightKg,
        totalPaperWeightKg: totalOutputWeight,
        totalInputWeightKg: totalInputWeight,
        totalOutputWeightKg: totalOutputWeight,
        processLossKg,
        reelMaterialCost,
        tukdeMaterialCost,
        rawMaterialCost,
        totalMaterialCost,
        materialCostPerOutputKg,
        inputReelCount: tracedInputs.length,
        tukdeInputCount: tracedInputs.filter(item => item.sourceType === 'tukde').length,
        outputLineCount: paperCalculation.outputs.length,
        transferredReels: transferredReels.map(item => ({
          reelCode: item.reelCode,
          tukdeCode: item.tukdeCode,
          remainingWeightKg: item.remainingWeightKg
        })),
        fullyConsumedReels
      }
    }, session);

    await session.commitTransaction();
    return res.status(201).json({
      message: 'Production run recorded. Paper usage was calculated from reel GSM, 2-ply sheet sizes and sheet output.',
      runNumber,
      paperWeightCalculationMethod: 'sheet_area_gsm',
      plainPaperWeightKg: paperCalculation.plainPaperWeightKg,
      flutePaperWeightKg: paperCalculation.flutePaperWeightKg,
      totalPaperWeightKg: totalOutputWeight,
      totalInputWeightKg: totalInputWeight,
      totalOutputWeightKg: totalOutputWeight,
      processLossKg,
      transferredReels: transferredReels.map(item => ({
        reelCode: item.reelCode, tukdeCode: item.tukdeCode, remainingWeightKg: item.remainingWeightKg
      })),
      fullyConsumedReels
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

exports.markReelConsumed = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ message: 'Invalid reel ID.' });
  }
  const reason = String(req.body?.reason || '').trim();
  if (reason.length < 4 || reason.length > 500) {
    return res.status(400).json({ message: 'Enter a confirmation note between 4 and 500 characters.' });
  }

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const reel = await ReelUnit.findOne({
        _id: req.params.id,
        ...companyFilter(req),
        status: { $in: ['available', 'partial'] },
        remainingWeightKg: { $gt: 0 }
      }).session(session);
      if (!reel) {
        const error = new Error('Reel was not found, is already consumed, or has been transferred to Tukde.');
        error.statusCode = 404;
        throw error;
      }

      const balanceKg = Number(reel.remainingWeightKg.toString());
      reel.remainingWeightKg = decimalKg(0);
      reel.status = 'consumed';
      await reel.save({ session });

      await StockMovement.create([{
        companyKey: req.companyKey || 'sk-packaging',
        movementDate: new Date(),
        movementType: 'adjustment',
        referenceId: reel._id,
        referenceModel: 'ReelUnit',
        itemType: 'reel',
        specificationSummary: 'Reel ' + reel.reelCode + ' marked fully consumed',
        quantityChange: -1,
        weightChangeKg: mongoose.Types.Decimal128.fromString(String(-balanceKg)),
        notes: 'Operator confirmed the physical reel is empty. Remaining calculated stock balance of ' +
          balanceKg.toFixed(3) + ' kg written off. Confirmation: ' + reason,
        performedBy: req.user?._id
      }], { session });

      await writeAuditLog(req, {
        action: 'reel.marked_fully_consumed',
        entityType: 'ReelUnit',
        entityId: reel._id,
        entityLabel: reel.reelCode,
        summary: 'Reel ' + reel.reelCode + ' marked fully consumed; ' + balanceKg.toFixed(3) + ' kg balance written off.',
        metadata: { remainingWeightWrittenOffKg: balanceKg, reason }
      }, session);

      result = { reelCode: reel.reelCode, remainingWeightWrittenOffKg: balanceKg };
    });

    return res.json({
      message: 'Reel marked fully consumed. Its remaining calculated balance has been written off.',
      ...result
    });
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    console.error('[PRODUCTION] Mark consumed reel failed:', error.message);
    return res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : 'Unable to mark this reel consumed.'
    });
  } finally {
    await session.endSession();
  }
};
