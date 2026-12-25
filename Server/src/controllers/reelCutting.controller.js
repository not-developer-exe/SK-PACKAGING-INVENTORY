const mongoose = require('mongoose');
const ReelUnit = require('../models/ReelUnit.model');
const TukdeUnit = require('../models/TukdeUnit.model');
const issueTukde = require('../utils/issueTukde');
const CutSheetBatch = require('../models/CutSheetBatch.model');
const StockMovement = require('../models/StockMovement.model');
const Sequence = require('../models/Sequence.model');
const writeAuditLog = require('../utils/writeAuditLog');
const { resolveLandedRatePerKg, calculateMaterialCost } = require('../utils/materialCosting');
const { buildDateRangeFilter, isValidDateOnly } = require('../utils/dateFilters');
const { calculateCutSheetPaperWeights } = require('../utils/cutSheetPaperWeight');
const { classifyReelRemainder } = require('../utils/reelRemainder');

const TUKDE_TRANSFER_THRESHOLD_KG = 200;
const companyFilter = req => req.companyKey === 'nsb-industrial-solutions'
  ? { companyKey: 'nsb-industrial-solutions' }
  : { $or: [{ companyKey: 'sk-packaging' }, { companyKey: { $exists: false } }] };
const dec = value => mongoose.Types.Decimal128.fromString(String(Number(Number(value).toFixed(6))));

exports.getCuttingRegister = async (req, res) => {
  try {
    const reels = await ReelUnit.find({
      ...companyFilter(req),
      status: { $in: ['available', 'partial'] },
      remainingWeightKg: { $gt: 0 }
    })
      .select('reelCode reelWidthInches bf gsm quality weightSource remainingWeightKg ratePerKg landedRatePerKg')
      .sort({ reelCode: 1 }).lean();
    const tukdes = await TukdeUnit.find({
      ...companyFilter(req), tukdeType: 'specified', weightSource: 'verified',
      status: { $in: ['available', 'partial'] }, remainingWeightKg: { $gt: 0 }
    }).select('tukdeCode widthInches bf gsm quality remainingWeightKg ratePerKg createdAt')
      .sort({ createdAt: 1, tukdeCode: 1 }).lean();
    const filter = { ...companyFilter(req), ...buildDateRangeFilter(req.query.from, req.query.to, 'cutDate') };
    const batches = await CutSheetBatch.find(filter).sort({ cutDate: -1, createdAt: -1 }).limit(1000).lean();
    return res.json({
      reels: reels.map(item => ({
        ...item,
        remainingWeightKg: Number(item.remainingWeightKg?.toString?.() ?? item.remainingWeightKg ?? 0),
        ratePerKg: Number(item.ratePerKg?.toString?.() ?? item.ratePerKg ?? 0),
        landedRatePerKg: Number(item.landedRatePerKg?.toString?.() ?? item.landedRatePerKg ?? 0)
      })),
      tukdes: tukdes.map(item => ({
        ...item,
        remainingWeightKg: Number(item.remainingWeightKg?.toString?.() ?? item.remainingWeightKg ?? 0),
        ratePerKg: Number(item.ratePerKg?.toString?.() ?? item.ratePerKg ?? 0)
      })),
      batches
    });
  } catch (error) {
    console.error('[REEL CUTTING] Register failed:', error.message);
    return res.status(500).json({ message: 'Unable to fetch reel cutting register.' });
  }
};

exports.recordCutting = async (req, res) => {
  const { inputs, notes = '' } = req.body || {};
  const cutDateRaw = req.body?.cutDate;
  const lengthInches = Number(req.body?.lengthInches);
  const widthInches = Number(req.body?.widthInches);
  const sheetCount = Number(req.body?.sheetCount);
  const recoverableWasteKg = Number(req.body?.recoverableWasteKg || 0);

  if (cutDateRaw !== undefined && !isValidDateOnly(cutDateRaw)) {
    return res.status(400).json({ message: 'Cutting date must be a valid YYYY-MM-DD date.' });
  }
  if (!Array.isArray(inputs) || inputs.length < 1 || inputs.length > 10 ||
      inputs.some(line => !line || !['reel', 'tukde'].includes(line.sourceType) ||
        !mongoose.isValidObjectId(line.sourceType === 'tukde' ? line.tukdeId : line.reelId)) ||
      new Set(inputs.map(line => line.sourceType + ':' + (line.sourceType === 'tukde' ? line.tukdeId : line.reelId))).size !== inputs.length) {
    return res.status(400).json({ message: 'Select 1–10 distinct reels or verified Tukde items.' });
  }
  if (![lengthInches, widthInches].every(Number.isFinite) || lengthInches <= 0 || widthInches <= 0 ||
      !Number.isInteger(sheetCount) || sheetCount <= 0 ||
      !Number.isFinite(recoverableWasteKg) || recoverableWasteKg < 0 ||
      typeof notes !== 'string' || notes.length > 1000) {
    return res.status(400).json({ message: 'Enter valid cut-sheet dimensions, whole sheet count and non-negative recoverable waste.' });
  }

  const cutDate = cutDateRaw ? new Date(cutDateRaw + 'T00:00:00+05:30') : new Date();
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const sourceDocuments = new Map();
      const calculationSources = [];

      for (const line of inputs) {
        const sourceType = line.sourceType;
        let source;
        if (sourceType === 'tukde') {
          source = await TukdeUnit.findOne({
            _id: line.tukdeId,
            ...companyFilter(req),
            tukdeType: 'specified',
            weightSource: 'verified',
            status: { $in: ['available', 'partial'] },
            remainingWeightKg: { $gt: 0 }
          }).session(session);
          if (!source) {
            const error = new Error('Selected Tukde is unavailable or not verified. Only specified, physically verified Tukde can be used.');
            error.statusCode = 409;
            throw error;
          }
        } else {
          source = await ReelUnit.findOne({
            _id: line.reelId,
            ...companyFilter(req),
            status: { $in: ['available', 'partial'] },
            remainingWeightKg: { $gt: 0 }
          }).session(session);
          if (!source) {
            const error = new Error('Selected reel is unavailable or has no remaining stock.');
            error.statusCode = 409;
            throw error;
          }
        }

        const key = sourceType + ':' + String(source._id);
        const remainingWeightKg = Number(source.remainingWeightKg.toString());
        const gsm = Number(source.gsm);
        if (!Number.isFinite(gsm) || gsm <= 0 || !Number.isFinite(remainingWeightKg) || remainingWeightKg <= 0) {
          const error = new Error('Selected stock ' + (source.reelCode || source.tukdeCode) + ' is missing a valid GSM or remaining weight.');
          error.statusCode = 400;
          throw error;
        }
        sourceDocuments.set(key, source);
        calculationSources.push({
          sourceType,
          sourceId: String(source._id),
          gsm,
          availableWeightKg: remainingWeightKg
        });
      }

      const calculation = calculateCutSheetPaperWeights({
        inputSources: calculationSources,
        lengthInches,
        widthInches,
        sheetCount,
        recoverableWasteKg
      });

      const totalInputKg = calculation.totalInputWeightKg;
      const outputWeightKg = calculation.outputWeightKg;
      const processLossKg = calculation.processLossKg;

      const existingCount = await CutSheetBatch.countDocuments(companyFilter(req)).session(session);
      const sequence = await Sequence.findOneAndUpdate(
        { _id: 'reel-cut-sheet' },
        [{ $set: { value: { $add: [{ $max: [{ $ifNull: ['$value', existingCount] }, existingCount] }, 1] } } }],
        { returnDocument: 'after', upsert: true, session, updatePipeline: true }
      );
      const batchNumber = 'CS-' + String(sequence.value).padStart(6, '0');
      const batchId = new mongoose.Types.ObjectId();
      const sourceReels = [];
      const sourceTukde = [];
      const transfers = [];

      for (const allocated of calculation.consumedInputs) {
        const sourceKey = allocated.sourceType + ':' + String(allocated.sourceId);
        const source = sourceDocuments.get(sourceKey);
        if (!source) throw new Error('A selected stock lot could not be resolved inside the cutting transaction.');

        const consumedWeight = Number(allocated.weightConsumedKg);
        const sheetWeight = Number(allocated.sheetWeightKg);
        const scrapWeight = Number(allocated.recoverableWasteKg);
        if (consumedWeight <= 0) continue;

        if (allocated.sourceType === 'tukde') {
          const issued = await issueTukde({
            req, session, tukdeId: source._id, weightKg: consumedWeight, movementDate: cutDate,
            movementType: 'sheet_cutting', reference: batchNumber,
            notes: 'Issued to in-house cutter for ' + batchNumber + '. Weight calculated from sheet area and GSM.'
          });
          sourceTukde.push({
            tukdeId: issued.tukdeId,
            tukdeCode: issued.tukdeCode,
            weightConsumedKg: dec(consumedWeight),
            sheetWeightKg: dec(sheetWeight),
            recoverableWasteKg: dec(scrapWeight),
            gsm: issued.gsm,
            ratePerKg: dec(issued.landedRatePerKg),
            materialCost: dec(issued.materialCost)
          });
          continue;
        }

        const currentWeight = Number(source.remainingWeightKg.toString());
        if (currentWeight + 0.000001 < consumedWeight) {
          const error = new Error('Insufficient balance in reel ' + source.reelCode + '. Available ' + currentWeight.toFixed(3) + ' kg, calculated requirement ' + consumedWeight.toFixed(3) + ' kg.');
          error.statusCode = 409;
          throw error;
        }

        const disposition = classifyReelRemainder(currentWeight - consumedWeight, TUKDE_TRANSFER_THRESHOLD_KG);
        const remainingAfterCut = disposition.remainingWeightKg;
        const becomesTukde = disposition.action === 'transfer_to_tukde';
        const fullyConsumed = disposition.action === 'mark_consumed';
        const nextReelWeight = disposition.action === 'keep_in_reel' ? remainingAfterCut : 0;

        const updated = await ReelUnit.findOneAndUpdate(
          {
            _id: source._id, ...companyFilter(req),
            remainingWeightKg: source.remainingWeightKg, status: source.status
          },
          { $set: {
            remainingWeightKg: dec(nextReelWeight),
            status: disposition.status
          } },
          { returnDocument: 'after', session }
        );
        if (!updated) {
          const error = new Error('Reel ' + source.reelCode + ' stock changed. Refresh and retry.');
          error.statusCode = 409;
          throw error;
        }

        const landedRate = resolveLandedRatePerKg(source.landedRatePerKg?.toString?.() || 0, source.ratePerKg.toString());
        const materialCost = calculateMaterialCost(consumedWeight, landedRate);
        const reelEntry = {
          reelId: source._id,
          reelCode: source.reelCode,
          weightConsumedKg: dec(consumedWeight),
          sheetWeightKg: dec(sheetWeight),
          recoverableWasteKg: dec(scrapWeight),
          gsm: Number(source.gsm),
          landedRatePerKg: dec(landedRate),
          materialCost: dec(materialCost),
          transferredTukdeId: null,
          transferredTukdeCode: '',
          transferredWeightKg: dec(0)
        };

        await StockMovement.create([{
          companyKey: req.companyKey || 'sk-packaging',
          movementDate: cutDate,
          movementType: 'sheet_cutting',
          referenceId: source._id,
          referenceModel: 'ReelUnit',
          itemType: 'reel',
          specificationSummary: 'Reel ' + source.reelCode + ' → ' + lengthInches + '×' + widthInches + ' inch cut sheets | ' + batchNumber,
          quantityChange: fullyConsumed ? -1 : 0,
          weightChangeKg: dec(-consumedWeight),
          notes: 'Calculated sheet-area consumption from GSM for ' + batchNumber,
          performedBy: req.user?._id
        }], { session });

        if (becomesTukde) {
          const existingTukdeCount = await TukdeUnit.countDocuments(companyFilter(req)).session(session);
          const tukdeSequence = await Sequence.findOneAndUpdate(
            { _id: 'tukde-unit' },
            [{ $set: { value: { $add: [{ $max: [{ $ifNull: ['$value', existingTukdeCount] }, existingTukdeCount] }, 1] } } }],
            { returnDocument: 'after', upsert: true, session, updatePipeline: true }
          );
          const tukdeCode = 'TK-' + String(tukdeSequence.value).padStart(6, '0');
          const transferNotes = 'Automatically transferred from Reel ' + source.reelCode +
            ' after cut-sheet batch ' + batchNumber + '. Remaining balance: ' + remainingAfterCut.toFixed(3) + ' kg.';
          const [tukde] = await TukdeUnit.create([{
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
            transferCutSheetBatchId: batchId,
            sourceGroup: 'Transferred from Reel ' + source.reelCode,
            batchReference: batchNumber,
            weightSource: source.weightSource || 'verified',
            originalWeightKg: dec(remainingAfterCut),
            remainingWeightKg: dec(remainingAfterCut),
            ratePerKg: dec(landedRate),
            status: 'available',
            notes: transferNotes,
            recordedBy: req.user?._id
          }], { session });
          reelEntry.transferredTukdeId = tukde._id;
          reelEntry.transferredTukdeCode = tukdeCode;
          reelEntry.transferredWeightKg = dec(remainingAfterCut);
          transfers.push({ reelCode: source.reelCode, tukdeCode, remainingWeightKg: remainingAfterCut });

          await StockMovement.create([
            {
              companyKey: req.companyKey || 'sk-packaging',
              movementDate: cutDate,
              movementType: 'adjustment',
              referenceId: source._id,
              referenceModel: 'ReelUnit',
              itemType: 'reel',
              specificationSummary: 'Reel ' + source.reelCode + ' residual transferred to Tukde ' + tukdeCode,
              quantityChange: -1,
              weightChangeKg: dec(-remainingAfterCut),
              notes: 'Removed from Reel Stock and transferred to ' + tukdeCode + ' after ' + batchNumber,
              performedBy: req.user?._id
            },
            {
              companyKey: req.companyKey || 'sk-packaging',
              movementDate: cutDate,
              movementType: 'adjustment',
              referenceId: tukde._id,
              referenceModel: 'TukdeUnit',
              itemType: 'tukde',
              specificationSummary: 'Tukde ' + tukdeCode + ' created from Reel ' + source.reelCode,
              quantityChange: 1,
              weightChangeKg: dec(remainingAfterCut),
              notes: transferNotes,
              performedBy: req.user?._id
            }
          ], { session, ordered: true });
        }
        sourceReels.push(reelEntry);
      }

      const totalMaterialCost = Number([
        ...sourceReels.map(source => source.materialCost),
        ...sourceTukde.map(source => source.materialCost)
      ].reduce((sum, value) => sum + Number(value.toString()), 0).toFixed(2));
      const unitCostPerKg = totalMaterialCost / outputWeightKg;

      const [batch] = await CutSheetBatch.create([{
        _id: batchId,
        companyKey: req.companyKey || 'sk-packaging',
        batchNumber,
        cutDate,
        lengthInches,
        widthInches,
        sheetCount,
        remainingSheets: sheetCount,
        totalWeightKg: dec(outputWeightKg),
        remainingWeightKg: dec(outputWeightKg),
        weightCalculationMethod: 'sheet_area_gsm',
        totalMaterialCost: dec(totalMaterialCost),
        unitCostPerKg: dec(unitCostPerKg),
        recoverableWasteKg: dec(calculation.recoverableWasteKg),
        processLossKg: dec(processLossKg),
        sourceReels,
        sourceTukde,
        notes: notes.trim(),
        recordedBy: req.user?._id
      }], { session });

      await StockMovement.create([{
        companyKey: req.companyKey || 'sk-packaging',
        movementDate: cutDate,
        movementType: 'sheet_cutting',
        referenceId: batch._id,
        referenceModel: 'CutSheetBatch',
        itemType: 'sheet',
        specificationSummary: batchNumber + ' | ' + sheetCount + ' sheets | ' + lengthInches + '×' + widthInches + ' inch',
        quantityChange: sheetCount,
        weightChangeKg: dec(outputWeightKg),
        notes: 'Cut-sheet batch created. Calculated sheet weight ' + outputWeightKg.toFixed(3) +
          ' kg from GSM and sheet area. Sources: ' + [
            ...sourceReels.map(source => source.reelCode),
            ...sourceTukde.map(source => source.tukdeCode)
          ].join(', '),
        performedBy: req.user?._id
      }], { session });

      await writeAuditLog(req, {
        action: 'reel_cutting.completed',
        entityType: 'CutSheetBatch',
        entityId: batch._id,
        entityLabel: batchNumber,
        summary: 'Converted paper from reel/Tukde GSM into ' + sheetCount + ' cut sheets (' + outputWeightKg.toFixed(3) + ' kg calculated sheet weight).',
        metadata: {
          weightCalculationMethod: 'sheet_area_gsm',
          lengthInches,
          widthInches,
          sheetCount,
          totalAreaM2: calculation.totalAreaM2,
          totalInputKg,
          outputWeightKg,
          recoverableWasteKg: calculation.recoverableWasteKg,
          processLossKg,
          totalMaterialCost,
          sourceReelCount: sourceReels.length,
          sourceTukdeCount: sourceTukde.length,
          transferredReels: transfers
        }
      }, session);
      result = batch;
    });

    return res.status(201).json({
      message: 'Cut-sheet entry recorded. Paper weight was calculated from sheet area and source GSM.',
      batch: result
    });
  } catch (error) {
    console.error('[REEL CUTTING] Save failed:', error.message);
    return res.status(error.statusCode || (error.name === 'ValidationError' ? 400 : 500)).json({
      message: error.statusCode ? error.message : 'Unable to record reel cutting.'
    });
  } finally {
    await session.endSession();
  }
};
