const mongoose = require('mongoose');
const InwardReceipt = require('../models/InwardReceipt.model');
const ReelUnit = require('../models/ReelUnit.model');
const StockMovement = require('../models/StockMovement.model');
const Party = require('../models/Party.model');
const Sequence = require('../models/Sequence.model');
const writeAuditLog = require('../utils/writeAuditLog');
const { calculateLandedRatePerKg } = require('../utils/materialCosting');
const { normalizeInwardReelWeights } = require('../utils/inwardReelWeights');
const { buildDateRangeFilter, isValidDateOnly } = require('../utils/dateFilters');

const companyFilter = (req) => req.companyKey === 'nsb-industrial-solutions'
  ? { companyKey: 'nsb-industrial-solutions' }
  : { $or: [{ companyKey: 'sk-packaging' }, { companyKey: { $exists: false } }] };

const toFiniteNumber = (value) => {
  if (value === null || value === undefined || value === '') return NaN;
  return Number(value);
};

// 1. Create Draft Receipt
exports.createDraftReceipt = async (req, res) => {
  try {
    const { supplierId, invoiceReference, receiptDate, notes, lines, stockLocationType = 'godown', stockLocationPartyId } = req.body || {};

    if (!mongoose.isValidObjectId(supplierId) ||
        typeof invoiceReference !== 'string' ||
        !invoiceReference.trim() ||
        !Array.isArray(lines) ||
        lines.length === 0) {
      return res.status(400).json({ message: 'A valid supplier, invoice reference and at least one line item are required.' });
    }

    const parsedReceiptDate = receiptDate === undefined || receiptDate === null || receiptDate === ''
      ? new Date()
      : (isValidDateOnly(receiptDate) ? new Date(receiptDate + 'T00:00:00+05:30') : new Date(NaN));
    if (Number.isNaN(parsedReceiptDate.getTime())) {
      return res.status(400).json({ message: 'Receipt date must be a valid date.' });
    }
    if (!['godown', 'party'].includes(stockLocationType) || (stockLocationType === 'party' && !mongoose.isValidObjectId(stockLocationPartyId))) {
      return res.status(400).json({ message: 'Select a valid physical stock location.' });
    }
    let stockLocationParty = null;
    if (stockLocationType === 'party') {
      stockLocationParty = await Party.findOne({ _id: stockLocationPartyId, isActive: { $ne: false }, ...companyFilter(req) });
      if (!stockLocationParty) return res.status(400).json({ message: 'The selected stock location party is not active.' });
    }

    const invalidLine = lines.some((line) => {
      if (!line || typeof line !== 'object' || Array.isArray(line)) return true;

      const width = toFiniteNumber(line.reelWidthInches);
      const bf = toFiniteNumber(line.bf);
      const gsm = toFiniteNumber(line.gsm);
      const count = toFiniteNumber(line.reelCount);
      const weight = toFiniteNumber(line.totalWeightKg);
      const rate = toFiniteNumber(line.ratePerKg);
      const freight = line.freightCharges === undefined ? 0 : toFiniteNumber(line.freightCharges);
      const other = line.otherCharges === undefined ? 0 : toFiniteNumber(line.otherCharges);

      return !Number.isFinite(width) || width <= 0 ||
        !Number.isFinite(bf) || bf <= 0 ||
        !Number.isFinite(gsm) || gsm <= 0 ||
        !Number.isInteger(count) || count <= 0 ||
        !Number.isFinite(weight) || weight <= 0 ||
        !Number.isFinite(rate) || rate < 0 ||
        !Number.isFinite(freight) || freight < 0 ||
        !Number.isFinite(other) || other < 0;
    });

    if (invalidLine) {
      return res.status(400).json({
        message: 'Each inward line needs positive reel dimensions, a whole reel count, positive total weight, and non-negative rate and charges.'
      });
    }

    let normalizedLines;
    try {
      normalizedLines = lines.map((line) => ({
        ...line,
        ...normalizeInwardReelWeights({
          reelCount: line.reelCount,
          totalWeightKg: line.totalWeightKg,
          reelWeightsKg: line.reelWeightsKg
        })
      }));
    } catch (error) {
      return res.status(400).json({ message: error.message });
    }

    const supplier = await Party.findOne({ _id: supplierId, ...companyFilter(req) });
    if (!supplier || supplier.isActive === false || !['Supplier', 'Both'].includes(supplier.type)) {
      return res.status(400).json({ message: 'Invalid or non-supplier party selected.' });
    }

    // Allocate receipt numbers through the shared atomic sequence, not count + 1.
    const existingCount = await InwardReceipt.countDocuments(companyFilter(req));
    const sequence = await Sequence.findOneAndUpdate(
      { _id: 'inward-receipt' },
      [{ $set: { value: { $add: [{ $max: [{ $ifNull: ['$value', existingCount] }, existingCount] }, 1] } } }],
      { returnDocument: 'after', upsert: true, updatePipeline: true }
    );
    const receiptNumber = `IR-${String(sequence.value).padStart(5, '0')}`;

    const receipt = await InwardReceipt.create({
      companyKey: req.companyKey || 'sk-packaging',
      receiptNumber,
      receiptDate: parsedReceiptDate,
      supplierId,
      stockLocationType,
      stockLocationPartyId: stockLocationParty?._id || null,
      stockLocationLabel: stockLocationParty?.name || 'SK Godown',
      invoiceReference: invoiceReference.trim(),
      notes,
      lines: normalizedLines,
      status: 'draft'
    });

    await writeAuditLog(req, { action: 'inward.draft_created', entityType: 'InwardReceipt', entityId: receipt._id, entityLabel: receipt.receiptNumber, summary: 'Inward receipt draft created: ' + receipt.receiptNumber, metadata: { supplierId: String(supplierId), invoiceReference: invoiceReference.trim(), lineCount: normalizedLines.length } });
    return res.status(201).json({ message: 'Inward receipt draft saved successfully', receipt });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'An inward receipt with this supplier and invoice reference already exists, or a receipt number was allocated concurrently. Please retry.' });
    }
    if (error.name === 'ValidationError' || error.name === 'CastError') {
      return res.status(400).json({ message: 'Inward receipt contains invalid data.' });
    }
    console.error('[INWARD] Draft creation failed:', error.message);
    return res.status(500).json({ message: 'Error creating inward receipt draft' });
  }
};

// Get all receipts
exports.getReceipts = async (req, res) => {
  try {
    const filter = { ...buildDateRangeFilter(req.query.from, req.query.to, 'receiptDate'), ...companyFilter(req) };
    if (req.query.supplierId) {
      if (!mongoose.isValidObjectId(req.query.supplierId)) return res.status(400).json({ message: 'Invalid supplier ID.' });
      filter.supplierId = req.query.supplierId;
    }
    if (req.query.status && !['draft', 'posted', 'cancelled'].includes(req.query.status)) return res.status(400).json({ message: 'Invalid receipt status.' });
    if (req.query.status) filter.status = req.query.status;
    const receipts = await InwardReceipt.find(filter).populate('supplierId', 'name gstin').populate('stockLocationPartyId', 'name').sort({ receiptDate: -1, createdAt: -1 }).limit(1000);
    return res.json({ receipts });
  } catch (error) {
    console.error('[INWARD] Receipt query failed:', error.message);
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Error fetching receipts' });
  }
};

// 2. Post Draft Receipt (Atomic Transaction)

exports.updateDraftReceipt = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid inward receipt ID.' });
  const { supplierId, invoiceReference, receiptDate, notes = '', lines, stockLocationType = 'godown', stockLocationPartyId } = req.body || {};
  if (!mongoose.isValidObjectId(supplierId) || typeof invoiceReference !== 'string' || !invoiceReference.trim() ||
      !Array.isArray(lines) || !lines.length || !['godown', 'party'].includes(stockLocationType) ||
      (stockLocationType === 'party' && !mongoose.isValidObjectId(stockLocationPartyId))) {
    return res.status(400).json({ message: 'Enter a supplier, invoice reference, valid location and at least one reel line.' });
  }
  const parsedDate = isValidDateOnly(receiptDate) ? new Date(receiptDate + 'T00:00:00+05:30') : new Date(NaN);
  if (Number.isNaN(parsedDate.getTime())) return res.status(400).json({ message: 'Receipt date must be valid.' });
  const supplier = await Party.findOne({ _id: supplierId, ...companyFilter(req), isActive: { $ne: false }, type: { $in: ['Supplier', 'Both'] } });
  if (!supplier) return res.status(400).json({ message: 'Select an active supplier party.' });
  let locationParty = null;
  if (stockLocationType === 'party') {
    locationParty = await Party.findOne({ _id: stockLocationPartyId, ...companyFilter(req), isActive: { $ne: false } });
    if (!locationParty) return res.status(400).json({ message: 'Select an active physical stock location.' });
  }
  const invalidLine = lines.some(line => {
    if (!line || typeof line !== 'object' || Array.isArray(line)) return true;
    const width = toFiniteNumber(line.reelWidthInches), bf = toFiniteNumber(line.bf), gsm = toFiniteNumber(line.gsm);
    const count = toFiniteNumber(line.reelCount), weight = toFiniteNumber(line.totalWeightKg), rate = toFiniteNumber(line.ratePerKg);
    const freight = line.freightCharges === undefined ? 0 : toFiniteNumber(line.freightCharges);
    const other = line.otherCharges === undefined ? 0 : toFiniteNumber(line.otherCharges);
    return !Number.isFinite(width) || width <= 0 || !Number.isFinite(bf) || bf <= 0 || !Number.isFinite(gsm) || gsm <= 0 ||
      !Number.isInteger(count) || count <= 0 || !Number.isFinite(weight) || weight <= 0 || !Number.isFinite(rate) || rate < 0 ||
      !Number.isFinite(freight) || freight < 0 || !Number.isFinite(other) || other < 0;
  });
  if (invalidLine) return res.status(400).json({ message: 'Correct the reel dimensions, count, weight, rate and charges.' });
  let normalizedLines;
  try {
    normalizedLines = lines.map(line => ({
      ...line,
      ...normalizeInwardReelWeights({ reelCount: line.reelCount, totalWeightKg: line.totalWeightKg, reelWeightsKg: line.reelWeightsKg })
    }));
  } catch (error) { return res.status(400).json({ message: error.message }); }
  try {
    const receipt = await InwardReceipt.findOne({ _id: req.params.id, ...companyFilter(req), status: 'draft' });
    if (!receipt) return res.status(409).json({ message: 'Only draft receipts can be edited.' });
    const before = { supplierId: String(receipt.supplierId), invoiceReference: receipt.invoiceReference, receiptDate: receipt.receiptDate, lines: receipt.lines.length };
    receipt.supplierId = supplier._id;
    receipt.invoiceReference = invoiceReference.trim();
    receipt.receiptDate = parsedDate;
    receipt.notes = String(notes || '').slice(0, 1000);
    receipt.stockLocationType = stockLocationType;
    receipt.stockLocationPartyId = locationParty?._id || null;
    receipt.stockLocationLabel = locationParty?.name || 'SK Godown';
    receipt.lines = normalizedLines;
    await receipt.save();
    await writeAuditLog(req, { action: 'inward.draft_updated', entityType: 'InwardReceipt', entityId: receipt._id, entityLabel: receipt.receiptNumber, summary: 'Updated draft inward receipt ' + receipt.receiptNumber + '.', metadata: { before, supplierId: String(supplier._id), invoiceReference: receipt.invoiceReference, lines: normalizedLines.length } });
    return res.json({ message: 'Draft receipt updated.', receipt });
  } catch (error) {
    console.error('[INWARD] Draft update failed:', error.message);
    return res.status(500).json({ message: 'Unable to update draft receipt.' });
  }
};

exports.cancelReceipt = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid inward receipt ID.' });
  const reason = String(req.body?.reason || '').trim();
  if (reason.length < 4 || reason.length > 500) return res.status(400).json({ message: 'Enter a cancellation reason between 4 and 500 characters.' });
  const session = await mongoose.startSession();
  try {
    let receiptNumber = '';
    await session.withTransaction(async () => {
      const receipt = await InwardReceipt.findOne({ _id: req.params.id, ...companyFilter(req) }).session(session);
      if (!receipt || receipt.status === 'cancelled') { const e = new Error('Receipt not found or already cancelled.'); e.statusCode = 404; throw e; }
      if (receipt.status === 'posted') {
        const reels = await ReelUnit.find({ inwardReceiptId: receipt._id, ...companyFilter(req) }).session(session);
        if (!reels.length || reels.some(reel => reel.status !== 'available' || Number(reel.remainingWeightKg.toString()) + 0.001 < Number(reel.originalWeightKg.toString()))) {
          const e = new Error('This posted receipt has reels that were partly used or consumed. Reverse downstream stock operations first; receipt cancellation is blocked.'); e.statusCode = 409; throw e;
        }
        const totalWeight = reels.reduce((sum, reel) => sum + Number(reel.remainingWeightKg.toString()), 0);
        await ReelUnit.updateMany({ inwardReceiptId: receipt._id, ...companyFilter(req) }, { $set: { status: 'voided', remainingWeightKg: mongoose.Types.Decimal128.fromString('0') } }, { session });
        await StockMovement.create([{
          companyKey: req.companyKey || 'sk-packaging', movementDate: new Date(), movementType: 'adjustment',
          referenceId: receipt._id, referenceModel: 'InwardReceipt', itemType: 'reel',
          specificationSummary: 'Cancelled reel receipt ' + receipt.receiptNumber,
          quantityChange: -reels.length, weightChangeKg: mongoose.Types.Decimal128.fromString(String(-totalWeight.toFixed(3))),
          notes: 'Receipt cancelled. Reason: ' + reason, performedBy: req.user?._id
        }], { session });
      }
      const previousStatus = receipt.status;
      receipt.status = 'cancelled';
      receipt.cancelledAt = new Date();
      receipt.cancelledBy = req.user?._id;
      receipt.cancellationReason = reason;
      await receipt.save({ session });
      receiptNumber = receipt.receiptNumber;
      await writeAuditLog(req, { action: 'inward.cancelled', entityType: 'InwardReceipt', entityId: receipt._id, entityLabel: receipt.receiptNumber, summary: 'Cancelled inward receipt ' + receipt.receiptNumber + '.', metadata: { reason, statusBefore: previousStatus } }, session);
    });
    return res.json({ message: 'Receipt ' + receiptNumber + ' cancelled. Stock movement and audit history were preserved.' });
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    console.error('[INWARD] Receipt cancellation failed:', error.message);
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Unable to cancel this receipt.' });
  } finally { await session.endSession(); }
};

exports.postReceipt = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ message: 'Invalid inward receipt ID.' });
  }

  const session = await mongoose.startSession();
  try {
    let postedReceipt;
    await session.withTransaction(async () => {
      const receipt = await InwardReceipt.findOneAndUpdate(
        { _id: req.params.id, status: 'draft', ...companyFilter(req) },
        { $set: { status: 'posted', postedAt: new Date(), postedBy: req.user._id } },
        { returnDocument: 'after', session }
      );

      if (!receipt) {
        const error = new Error('Receipt not found or already posted.');
        error.statusCode = 409;
        throw error;
      }

      const supplier = await Party.findOne({ _id: receipt.supplierId, ...companyFilter(req) }).session(session);
      if (!supplier || supplier.isActive === false || !['Supplier', 'Both'].includes(supplier.type)) {
        const error = new Error('The linked supplier is no longer active or is not a supplier. Restore or correct the supplier before posting this receipt.');
        error.statusCode = 409;
        throw error;
      }

      // Validate stored draft data again before stock is created.
      for (const line of receipt.lines) {
        const qty = Number(line.reelCount);
        const weightNum = Number(line.totalWeightKg.toString());
        const width = Number(line.reelWidthInches);
        const bf = Number(line.bf);
        const gsm = Number(line.gsm);
        const rate = Number(line.ratePerKg.toString());
        try {
          normalizeInwardReelWeights({
            reelCount: qty,
            totalWeightKg: weightNum,
            reelWeightsKg: line.reelWeightsKg
          });
        } catch (error) {
          const invalidWeights = new Error(error.message);
          invalidWeights.statusCode = 400;
          throw invalidWeights;
        }
        if (!Number.isInteger(qty) || qty <= 0 ||
            !Number.isFinite(weightNum) || weightNum <= 0 ||
            !Number.isFinite(width) || width <= 0 ||
            !Number.isFinite(bf) || bf <= 0 ||
            !Number.isFinite(gsm) || gsm <= 0 ||
            !Number.isFinite(rate) || rate < 0) {
          const error = new Error('Receipt contains an invalid line. Correct the draft before posting.');
          error.statusCode = 400;
          throw error;
        }
      }

      const existingReelCount = await ReelUnit.countDocuments(companyFilter(req)).session(session);
      const totalReelsToCreate = receipt.lines.reduce((sum, line) => sum + Number(line.reelCount), 0);
      const reelSequence = await Sequence.findOneAndUpdate(
        { _id: 'reel-unit' },
        [{ $set: { value: { $add: [{ $max: [{ $ifNull: ['$value', existingReelCount] }, existingReelCount] }, totalReelsToCreate] } } }],
        { returnDocument: 'after', upsert: true, session, updatePipeline: true }
      );
      let reelCounter = reelSequence.value - totalReelsToCreate;

      for (const line of receipt.lines) {
        const weightNum = Number(line.totalWeightKg.toString());
        const qty = Number(line.reelCount);
        const { reelWeightsKg } = normalizeInwardReelWeights({
          reelCount: qty,
          totalWeightKg: weightNum,
          reelWeightsKg: line.reelWeightsKg
        });
        const landedRatePerKg = calculateLandedRatePerKg({
          ratePerKg: Number(line.ratePerKg.toString()),
          freightCharges: Number(line.freightCharges?.toString() || 0),
          otherCharges: Number(line.otherCharges?.toString() || 0),
          totalWeightKg: weightNum
        });

        for (let i = 0; i < qty; i++) {
          reelCounter += 1;
          const reelCode = `RL-${String(reelCounter).padStart(6, '0')}`;
          await ReelUnit.create([{
            companyKey: req.companyKey || 'sk-packaging',
            reelCode,
            reelWidthInches: line.reelWidthInches,
            bf: line.bf,
            gsm: line.gsm,
            quality: line.quality,
            supplierId: receipt.supplierId,
            inwardReceiptId: receipt._id,
            stockLocationType: receipt.stockLocationType || 'godown',
            stockLocationPartyId: receipt.stockLocationPartyId || null,
            stockLocationLabel: receipt.stockLocationLabel || 'SK Godown',
            batchReference: line.supplierBatchRef || receipt.invoiceReference,
            originalWeightKg: reelWeightsKg[i],
            remainingWeightKg: reelWeightsKg[i],
            ratePerKg: line.ratePerKg,
            landedRatePerKg,
            status: 'available'
          }], { session });
        }

        await StockMovement.create([{
          companyKey: req.companyKey || 'sk-packaging',
          movementDate: receipt.receiptDate,
          movementType: 'inward_receipt',
          referenceId: receipt._id,
          referenceModel: 'InwardReceipt',
          itemType: 'reel',
          specificationSummary: `${line.reelWidthInches}" | BF ${line.bf} | ${line.gsm} GSM | ${line.quality}`,
          quantityChange: qty,
          weightChangeKg: weightNum,
          notes: `Inward Receipt ${receipt.receiptNumber} - Inv: ${receipt.invoiceReference}`,
          performedBy: req.user._id
        }], { session });
      }

      await writeAuditLog(req, { action: 'inward.posted', entityType: 'InwardReceipt', entityId: receipt._id, entityLabel: receipt.receiptNumber, summary: 'Inward receipt posted: ' + receipt.receiptNumber, metadata: { supplierId: String(receipt.supplierId), invoiceReference: receipt.invoiceReference, reelCount: totalReelsToCreate } }, session);
      postedReceipt = receipt;
    });

    return res.json({ message: 'Receipt posted successfully. Reel stock and ledger updated.', receipt: postedReceipt });
  } catch (error) {
    console.error('[INWARD] Posting failed:', error.message);
    return res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : 'Error posting receipt'
    });
  } finally {
    await session.endSession();
  }
};
