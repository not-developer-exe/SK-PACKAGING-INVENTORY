const mongoose = require('mongoose');
const CorrugatedSheet = require('../models/CorrugatedSheet.model');
const FinishedBox = require('../models/FinishedBox.model');
const BoxProductionBatch = require('../models/BoxProductionBatch.model');
const StockMovement = require('../models/StockMovement.model');
const Party = require('../models/Party.model');
const ProductSpecification = require('../models/ProductSpecification.model');
const ProductionPlan = require('../models/ProductionPlan.model');
const Sequence = require('../models/Sequence.model');
const writeAuditLog = require('../utils/writeAuditLog');
const { calculateSheetConsumption } = require('../utils/sheetConversion');
const { calculateMaterialCost } = require('../utils/materialCosting');
const { calculateBomVariance } = require('../utils/bomCalculations');
const { buildDateRangeFilter, isValidDateOnly } = require('../utils/dateFilters');
const consumeRawMaterials = require('../utils/consumeRawMaterials');
const { calculateFinishedGoodsCost } = require('../utils/finishedGoodsCosting');
const { normalizeBoxConstruction } = require('../utils/boxConstruction');

exports.recordConversion = async (req, res) => {
  const {
    sheetId,
    sheetsConsumed: rawSheetsConsumed,
    customerId,
    itemName,
    dimensions,
    boxesProduced: rawBoxesProduced,
    productSpecificationId,
    productionPlanId,
    rawMaterialConsumptions = [],
    conversionCharges = {},
    rotaryOperator = '',
    rotaryMachine = '',
    conversionDate: rawConversionDate
  } = req.body || {};

  if (rawConversionDate !== undefined && !isValidDateOnly(rawConversionDate)) {
    return res.status(400).json({ message: 'Conversion date must be a real calendar date in YYYY-MM-DD format.' });
  }
  const conversionDate = rawConversionDate ? new Date(rawConversionDate + 'T00:00:00+05:30') : new Date();
  const sheetsConsumed = Number(rawSheetsConsumed);
  const boxesProduced = Number(rawBoxesProduced);
  if (!mongoose.isValidObjectId(sheetId) || !mongoose.isValidObjectId(customerId)) {
    return res.status(400).json({ message: 'Select a valid sheet batch and customer.' });
  }
  if (!Number.isInteger(sheetsConsumed) || sheetsConsumed <= 0 ||
      !Number.isInteger(boxesProduced) || boxesProduced <= 0) {
    return res.status(400).json({ message: 'Sheets consumed and boxes produced must be positive whole numbers.' });
  }
  if (!Array.isArray(rawMaterialConsumptions) || rawMaterialConsumptions.length > 30 ||
      !conversionCharges || typeof conversionCharges !== 'object' || Array.isArray(conversionCharges)) {
    return res.status(400).json({ message: 'Provide up to 30 raw-material lines and a valid conversion-cost object.' });
  }
  const labourCostInput = Number(conversionCharges.labourCost ?? 0);
  const otherCostInput = Number(conversionCharges.otherCost ?? 0);
  if (![labourCostInput, otherCostInput].every(value => Number.isFinite(value) && value >= 0)) {
    return res.status(400).json({ message: 'Labour and other conversion charges must be finite, non-negative amounts.' });
  }
  if (!String(rotaryOperator || '').trim() || typeof rotaryMachine !== 'string' || rotaryMachine.length > 100) {
    return res.status(400).json({ message: 'Enter the Rotary operator and a valid machine name.' });
  }
  if (typeof itemName !== 'string' || itemName.trim().length < 2 ||
      !dimensions || !['length', 'width', 'height'].every((key) =>
        Number.isFinite(Number(dimensions[key])) && Number(dimensions[key]) > 0)) {
    return res.status(400).json({ message: 'Enter an item name and positive box length, width and height.' });
  }

  // Reject obviously impossible requests before opening a transaction. The same checks
  // are repeated inside the transaction to protect against concurrent stock changes.
  const preflightSheet = await CorrugatedSheet.findById(sheetId)
    .select('status ply sheetCount totalWeightKg')
    .lean();
  if (preflightSheet && Number(preflightSheet.ply) <= 2) {
    return res.status(409).json({ message: '2-ply corrugated sheets are intermediate stock. Complete Printing and Pasting before Rotary.' });
  }
  if (!preflightSheet || preflightSheet.status !== 'available') {
    return res.status(409).json({ message: 'Source sheet batch is unavailable or has already been consumed.' });
  }
  try {
    calculateSheetConsumption({
      availableSheets: preflightSheet.sheetCount,
      availableWeightKg: Number(preflightSheet.totalWeightKg?.toString?.() ?? preflightSheet.totalWeightKg),
      sheetsConsumed
    });
  } catch (error) {
    return res.status(409).json({ message: error.message });
  }

  const session = await mongoose.startSession();
  let response;
  try {
    session.startTransaction();
    // MongoDB transactions must not run parallel operations on the same session.
    const sheet = await CorrugatedSheet.findById(sheetId).session(session);
    const customer = await Party.findById(customerId).session(session);
      if (sheet && Number(sheet.ply) <= 2) {
        const error = new Error('2-ply corrugated sheets are intermediate stock. Complete Printing and Pasting before Rotary.');
        error.statusCode = 409;
        throw error;
      }
      if (!sheet || sheet.status !== 'available') {
        const error = new Error('Source sheet batch is unavailable or has already been consumed.');
        error.statusCode = 409;
        throw error;
      }
      if (!customer || customer.isActive === false || !['Customer', 'Both'].includes(customer.type)) {
        const error = new Error('Selected party is not an active customer.');
        error.statusCode = 400;
        throw error;
      }

      let productSpecification = null;
      let productionPlan = null;
      let bomVariance = null;
      if (productionPlanId) {
        if (!mongoose.isValidObjectId(productionPlanId)) { const error = new Error('Select a valid production plan.'); error.statusCode = 400; throw error; }
        productionPlan = await ProductionPlan.findOne({ _id: productionPlanId, status: { $in: ['planned', 'in_progress'] } }).session(session);
        if (!productionPlan || String(productionPlan.customerId) !== String(customer._id)) { const error = new Error('Production plan is inactive or belongs to another customer.'); error.statusCode = 409; throw error; }
        const pendingBatches = await BoxProductionBatch.aggregate([
          { $match: { ...({ $or: [{ companyKey: req.companyKey || 'sk-packaging' }, { companyKey: { $exists: false } }] }), productionPlanId: productionPlan._id, status: { $in: ['rs_pending', 'stitching_pending', 'die_cutting_pending'] } } },
          { $group: { _id: null, quantity: { $sum: '$quantityAtRotary' } } }
        ]).session(session);
        const pendingQuantity = Number(pendingBatches[0]?.quantity || 0);
        const remaining = Math.max(0, productionPlan.plannedBoxes - productionPlan.completedBoxes - pendingQuantity);
        if (boxesProduced > remaining) { const error = new Error('Rotary quantity exceeds the remaining production plan quantity after WIP reservations: ' + remaining + ' boxes.'); error.statusCode = 409; throw error; }
        if (productionPlan.productSpecificationId && String(productionPlan.productSpecificationId) !== String(productSpecificationId || '')) { const error = new Error('Selected BOM does not match this production plan.'); error.statusCode = 409; throw error; }
        if (productionPlan.itemName.toLowerCase() !== itemName.trim().toLowerCase()) { const error = new Error('Product name does not match the production plan.'); error.statusCode = 409; throw error; }
      }
      if (productSpecificationId) {
        if (!mongoose.isValidObjectId(productSpecificationId)) {
          const error = new Error('Select a valid product specification.');
          error.statusCode = 400;
          throw error;
        }
        productSpecification = await ProductSpecification.findOne({ _id: productSpecificationId, isActive: true, customerId: customer._id }).session(session);
        if (!productSpecification) {
          const error = new Error('Selected product specification is inactive or does not belong to this customer.');
          error.statusCode = 409;
          throw error;
        }
        const sameDimensions = Number(dimensions.length) === Number(productSpecification.dimensions.length) && Number(dimensions.width) === Number(productSpecification.dimensions.width) && Number(dimensions.height) === Number(productSpecification.dimensions.height);
        const sameSheet = Number(sheet.ply) === Number(productSpecification.ply) && Number(sheet.lengthInches) === Number(productSpecification.sheetSpecification.lengthInches) && Number(sheet.widthInches) === Number(productSpecification.sheetSpecification.widthInches);
        if (!sameDimensions || !sameSheet || itemName.trim().toLowerCase() !== productSpecification.productName.toLowerCase()) {
          const error = new Error('Selected product, box dimensions and source sheet specification must match the saved BOM.');
          error.statusCode = 409;
          throw error;
        }
      }

      let construction;
      if (productSpecification) {
        construction = {
          constructionType: productSpecification.constructionType || 'regular',
          jointType: productSpecification.jointType || 'stitched',
          dieReference: productSpecification.dieReference || ''
        };
      } else if (productionPlan) {
        construction = {
          constructionType: productionPlan.constructionType || 'regular',
          jointType: productionPlan.jointType || 'stitched',
          dieReference: productionPlan.dieReference || ''
        };
      } else {
        construction = normalizeBoxConstruction(req.body || {});
      }
      if (productionPlan && productSpecification &&
          (construction.constructionType !== (productionPlan.constructionType || 'regular') ||
           construction.jointType !== (productionPlan.jointType || 'stitched') ||
           construction.dieReference !== (productionPlan.dieReference || ''))) {
        const error = new Error('Selected BOM construction does not match the linked production plan.');
        error.statusCode = 409;
        throw error;
      }

      let consumption;
      try {
        consumption = calculateSheetConsumption({
          availableSheets: sheet.sheetCount,
          availableWeightKg: Number(sheet.totalWeightKg.toString()),
          sheetsConsumed
        });
      } catch (error) {
        error.statusCode = 409;
        throw error;
      }

      if (productSpecification) {
        bomVariance = calculateBomVariance({
          boxesProduced,
          sheetsPerBox: productSpecification.sheetsPerBox,
          expectedKgPerBox: Number(productSpecification.expectedKgPerBox.toString()),
          actualSheetsConsumed: sheetsConsumed,
          actualWeightConsumedKg: consumption.consumedWeightKg
        });
      }

      const existingCount = await BoxProductionBatch.countDocuments().session(session);
      const sequence = await Sequence.findOneAndUpdate(
        { _id: 'box-production-batch' },
        [{ $set: { value: { $add: [{ $max: [{ $ifNull: ['$value', existingCount] }, existingCount] }, 1] } } }],
        { returnDocument: 'after', upsert: true, session, updatePipeline: true }
      );
      const batchNumber = 'WIP-' + String(sequence.value).padStart(6, '0');

      const updatedSheet = await CorrugatedSheet.updateOne(
        { _id: sheet._id, status: 'available', sheetCount: { $gte: sheetsConsumed } },
        {
          $inc: { sheetCount: -sheetsConsumed },
          $set: {
            totalWeightKg: mongoose.Types.Decimal128.fromString(String(consumption.remainingWeightKg)),
            status: consumption.remainingSheets === 0 ? 'consumed' : 'available'
          }
        },
        { session }
      );
      if (updatedSheet.modifiedCount !== 1) {
        const error = new Error('Sheet stock changed during conversion. Refresh and try again.');
        error.statusCode = 409;
        throw error;
      }

      const unitCostPerKg = Number(sheet.unitCostPerKg?.toString() || 0);
      const sheetCostingAvailable = sheet.costingStatus === 'available';
      const sheetMaterialCost = sheetCostingAvailable
        ? calculateMaterialCost(consumption.consumedWeightKg, unitCostPerKg)
        : 0;
      const rawMaterialResult = await consumeRawMaterials({
        req, session, consumptions: rawMaterialConsumptions, movementDate: conversionDate,
        reference: 'Rotary WIP ' + batchNumber, notes: 'Consumed for Rotary WIP batch ' + batchNumber
      });
      const labourCost = Number(conversionCharges?.labourCost ?? 0);
      const otherConversionCost = Number(conversionCharges?.otherCost ?? 0);
      const costBreakdown = calculateFinishedGoodsCost({
        sheetMaterialCost, rawMaterialCost: rawMaterialResult.totalCost,
        labourCost, otherConversionCost, quantityProduced: boxesProduced
      });
      const rawMaterialCostingAvailable = rawMaterialResult.lines.every(line => line.rate > 0);
      const costingStatus = sheetCostingAvailable && rawMaterialCostingAvailable ? 'available' : 'unavailable';
      const materialCost = sheetMaterialCost + rawMaterialResult.totalCost;
      const costPerBox = costingStatus === 'available' ? costBreakdown.costPerBox : 0;

      const [box] = await BoxProductionBatch.create([{
        batchNumber,
        customerId: customer._id,
        itemName: itemName.trim(),
        ply: sheet.ply,
        dimensions: {
          length: Number(dimensions.length),
          width: Number(dimensions.width),
          height: Number(dimensions.height)
        },
        sourceSheetId: sheet._id,
        productSpecificationId: productSpecification ? productSpecification._id : null,
        ...construction,
        productionPlanId: productionPlan ? productionPlan._id : null,
        bomSnapshot: productSpecification ? { productName: productSpecification.productName, ply: productSpecification.ply, sheetsPerBox: productSpecification.sheetsPerBox, expectedKgPerBox: productSpecification.expectedKgPerBox, expectedSheets: bomVariance.expectedSheets, expectedWeightKg: bomVariance.expectedWeightKg } : undefined,
        actualConsumption: productSpecification ? { sheetsConsumed, weightConsumedKg: consumption.consumedWeightKg } : undefined,
        bomVariance: productSpecification ? bomVariance : undefined,
        rotaryDate: conversionDate,
        rotaryOperator: String(rotaryOperator).trim(),
        rotaryMachine: rotaryMachine.trim(),
        quantityAtRotary: boxesProduced,
        status: 'rs_pending',
        materialCost,
        costPerBox,
        costingStatus,
        costBreakdown: {
          sheetMaterialCost,
          rawMaterialCost: rawMaterialResult.totalCost,
          rawMaterialConsumptions: rawMaterialResult.lines,
          labourCost,
          otherConversionCost,
          totalConversionCost: costBreakdown.totalConversionCost,
          totalCost: costBreakdown.totalCost
        },
        recordedBy: req.user._id
      }], { session });

      await StockMovement.create([
        {
          movementDate: conversionDate,
          movementType: 'production_issue',
          referenceId: sheet._id,
          referenceModel: 'CorrugatedSheet',
          itemType: 'sheet',
          specificationSummary: sheet.ply + 'Ply | ' + sheet.lengthInches + 'x' + sheet.widthInches,
          quantityChange: -sheetsConsumed,
          weightChangeKg: mongoose.Types.Decimal128.fromString(String(-consumption.consumedWeightKg)),
          notes: 'Consumed for Rotary WIP batch ' + batchNumber,
          performedBy: req.user._id
        }
      ], { session, ordered: true });

      await writeAuditLog(req, {
        action: 'factory.rotary.completed',
        entityType: 'BoxProductionBatch',
        entityId: box._id,
        entityLabel: batchNumber,
        summary: 'Rotary processed ' + sheetsConsumed + ' pasted sheets into ' + boxesProduced + ' WIP box blanks (' + batchNumber + ').',
        metadata: {
          sheetId: String(sheet._id),
          customerId: String(customer._id),
          sheetsConsumed,
          consumedWeightKg: consumption.consumedWeightKg,
          boxesProduced,
          materialCost,
          sheetMaterialCost,
          rawMaterialCost: rawMaterialResult.totalCost,
          labourCost,
          otherConversionCost,
          totalCost: costBreakdown.totalCost,
          costPerBox,
          costingStatus,
          productSpecificationId: productSpecification ? String(productSpecification._id) : null,
          constructionType: construction.constructionType, jointType: construction.jointType, dieReference: construction.dieReference,
          productionPlanId: productionPlan ? String(productionPlan._id) : null,
          bomVariance
        }
      }, session);

    response = { batchNumber, box, remainingSheets: consumption.remainingSheets };
    await session.commitTransaction();

    return res.status(201).json({
      message: 'Rotary completed. Sheet stock was issued and the WIP batch is waiting for RS; no Finished Goods were created.',
      ...response,
      bomVariance
    });
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    console.error('[CONVERSION ERROR]', error.message);
    const status = error.statusCode || (error.code === 11000 ? 409 : error.name === 'ValidationError' ? 400 : 500);
    return res.status(status).json({
      message: status >= 500 ? 'Rotary could not be recorded. No stock changes were committed.' : error.message
    });
  } finally {
    await session.endSession();
  }
};

exports.getAvailableSheets = async (req, res) => {
  try {
    const sheets = await CorrugatedSheet.find({ status: 'available', sheetCount: { $gt: 0 }, ply: { $gt: 2 }, constructionType: { $ne: 'die_cut' } })
      .populate('productionRunId', 'runDate runNumber')
      .sort({ createdAt: 1 })
      .lean();

    // FIFO is based on the production date so backdated runs do not jump to the end of the queue.
    sheets.sort((a, b) =>
      new Date(a.productionRunId?.runDate || a.createdAt).getTime() -
      new Date(b.productionRunId?.runDate || b.createdAt).getTime() ||
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    return res.json({ sheets });
  } catch (error) {
    console.error('[CONVERSION] Sheet query failed:', error.message);
    return res.status(500).json({ message: 'Unable to fetch available sheet stock.' });
  }
};

exports.getFinishedGoods = async (req, res) => {
  try {
    const filter = buildDateRangeFilter(req.query.from, req.query.to, 'manufacturedAt');
    if (req.query.customerId) {
      if (!mongoose.isValidObjectId(req.query.customerId)) return res.status(400).json({ message: 'Invalid customer ID.' });
      filter.customerId = req.query.customerId;
    }
    filter.status = { $ne: 'voided' };
    const finishedGoods = await FinishedBox.find(filter)
      .populate('customerId', 'name')
      .populate('sourceSheetId', 'ply lengthInches widthInches')
      .populate('factoryBatchId', 'batchNumber rotaryDate rotaryOperator rotaryMachine quantityAtRotary rsDate rsOperator rsMachine rsInputQty rsOutputQty rsRejectedQty rsNotes stitchingDate stitchingOperator stitchingMachine stitchingInputQty stitchingOutputQty stitchingRejectedQty stitchingNotes dieCutDate dieCutOperator dieCutMachine dieCutInputQty dieCutOutputQty dieCutRejectedQty dieCutNotes status')
      .populate('dieCutRunId', 'runNumber processDate operatorName machineName goodBoxCount rejectedSheetCount dieReference status')
      .sort({ manufacturedAt: -1, createdAt: -1 })
      .limit(1000)
      .lean();
    return res.json({ finishedGoods });
  } catch (error) {
    console.error('[CONVERSION] Finished goods history query failed:', error.message);
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Unable to fetch finished goods history.' });
  }
};
