const mongoose = require('mongoose');
const Dispatch = require('../models/Dispatch.model');
const FinishedBox = require('../models/FinishedBox.model');
const StockMovement = require('../models/StockMovement.model');
const Party = require('../models/Party.model');
const Invoice = require('../models/Invoice.model');
const Sequence = require('../models/Sequence.model');
const writeAuditLog = require('../utils/writeAuditLog');
const { buildDateRangeFilter, isValidDateOnly } = require('../utils/dateFilters');

const companyFilter = req => req.companyKey === 'nsb-industrial-solutions'
  ? { companyKey: 'nsb-industrial-solutions' }
  : { $or: [{ companyKey: 'sk-packaging' }, { companyKey: { $exists: false } }] };


exports.recordManualChallan = async (req, res) => {
  const body = req.body || {};
  if (!mongoose.isValidObjectId(body.customerId)) return res.status(400).json({ message: 'Select a valid customer.' });
  if (!isValidDateOnly(body.dispatchDate)) return res.status(400).json({ message: 'Enter a valid challan date in YYYY-MM-DD format.' });
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > 100) return res.status(400).json({ message: 'Add between 1 and 100 manual challan lines.' });
  const items = body.items.map((line) => ({
    itemName: typeof line.itemName === 'string' ? line.itemName.trim() : '',
    description: typeof line.description === 'string' ? line.description.trim() : '',
    quantity: Number(line.quantity),
    unit: typeof line.unit === 'string' ? line.unit.trim() : ''
  }));
  if (items.some((line) => !line.itemName || line.itemName.length > 180 || line.description.length > 500 || !Number.isFinite(line.quantity) || line.quantity <= 0 || !line.unit || line.unit.length > 30)) return res.status(400).json({ message: 'Each line needs an item name, positive quantity and unit.' });
  const session = await mongoose.startSession();
  try {
    let challan;
    await session.withTransaction(async () => {
      const companyKey = req.companyKey || 'sk-packaging';
      const customer = await Party.findOne({ _id: body.customerId, ...companyFilter(req) }).session(session);
      if (!customer || customer.isActive === false || !['Customer', 'Both'].includes(customer.type)) throw Object.assign(new Error('Selected customer is not active or valid.'), { statusCode: 400 });
      const existingCount = await Dispatch.countDocuments({ ...companyFilter(req) }).session(session);
      const sequence = await Sequence.findOneAndUpdate(
        { _id: 'dispatch-challan' },
        [{ $set: { value: { $add: [{ $max: [{ $ifNull: ['$value', existingCount] }, existingCount] }, 1] } } }],
        { returnDocument: 'after', upsert: true, session, updatePipeline: true }
      );
      const challanNumber = 'DC-' + String(sequence.value).padStart(6, '0');
      [challan] = await Dispatch.create([{
        companyKey, challanNumber, customerId: customer._id,
        dispatchDate: new Date(body.dispatchDate + 'T00:00:00+05:30'),
        vehicleNumber: typeof body.vehicleNumber === 'string' ? body.vehicleNumber.trim().slice(0, 40) : '',
        driverName: typeof body.driverName === 'string' ? body.driverName.trim().slice(0, 120) : '',
        sourceType: 'manual', manualItems: items, boxes: [], recordedBy: req.user._id
      }], { session });
      await writeAuditLog(req, { action: 'dispatch.manual_challan_recorded', entityType: 'Dispatch', entityId: challan._id, entityLabel: challanNumber, summary: 'Manual delivery challan recorded: ' + challanNumber, metadata: { customerId: String(customer._id), lineCount: items.length, inventoryImpact: false } }, session);
    });
    return res.status(201).json({ message: 'Manual challan recorded without changing inventory.', challanNumber: challan.challanNumber, dispatch: challan });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Unable to record manual challan. No inventory changes were committed.' });
  } finally { await session.endSession(); }
};

exports.recordDispatch = async (req, res) => {
  const { customerId, vehicleNumber, driverName, boxes, dispatchDate } = req.body || {};
  if (dispatchDate !== undefined && !isValidDateOnly(dispatchDate)) {
    return res.status(400).json({ message: 'Dispatch date must be a real calendar date in YYYY-MM-DD format.' });
  }
  const parsedDispatchDate = dispatchDate ? new Date(dispatchDate + 'T00:00:00+05:30') : new Date();
  if (!mongoose.isValidObjectId(customerId) || !Array.isArray(boxes) || boxes.length === 0) {
    return res.status(400).json({ message: 'A valid customer and at least one box batch are required' });
  }

  const quantities = new Map();
  for (const item of boxes) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return res.status(400).json({ message: 'Each dispatch line must be a valid object.' });
    }
    const id = String(item.boxId || '');
    const quantity = Number(item.dispatchQuantity);
    if (!mongoose.isValidObjectId(id) || !Number.isInteger(quantity) || quantity <= 0) {
      return res.status(400).json({ message: 'Each dispatch line must contain a valid batch and a positive whole-number quantity' });
    }
    quantities.set(id, (quantities.get(id) || 0) + quantity);
  }

  const session = await mongoose.startSession();
  let challanNumber;
  try {
    await session.withTransaction(async () => {
      const companyKey = req.companyKey || 'sk-packaging';
      const customer = await Party.findOne({ _id: customerId, ...companyFilter(req) }).session(session);
      if (!customer || customer.isActive === false || !['Customer', 'Both'].includes(customer.type)) {
        const error = new Error('Selected party is not a valid customer');
        error.statusCode = 400;
        throw error;
      }

      const existingCount = await Dispatch.countDocuments({ ...companyFilter(req) }).session(session);
      const sequence = await Sequence.findOneAndUpdate(
        { _id: 'dispatch-challan' },
        [{ $set: { value: { $add: [{ $max: [{ $ifNull: ['$value', existingCount] }, existingCount] }, 1] } } }],
        { returnDocument: 'after', upsert: true, session, updatePipeline: true }
      );
      challanNumber = `DC-${String(sequence.value).padStart(6, '0')}`;

      const dispatchLines = [];
      for (const [boxId, dispatchQuantity] of quantities) {
        const box = await FinishedBox.findOne({ _id: boxId, ...companyFilter(req) }).session(session);
        if (!box) {
          const error = new Error(`Finished goods batch ${boxId} was not found`);
          error.statusCode = 404;
          throw error;
        }
        if (String(box.customerId) !== String(customerId)) {
          const error = new Error(`Batch ${box.batchNumber} is assigned to a different customer`);
          error.statusCode = 400;
          throw error;
        }
        if (box.qualityStatus !== 'approved') {
          const error = new Error(`Batch ${box.batchNumber} has not passed finished-goods quality inspection.`);
          error.statusCode = 409;
          throw error;
        }
        if (box.quantityAvailable < dispatchQuantity) {
          const error = new Error(`Insufficient stock for ${box.itemName}. Available: ${box.quantityAvailable}, requested: ${dispatchQuantity}`);
          error.statusCode = 409;
          throw error;
        }

        box.quantityAvailable -= dispatchQuantity;
        if (box.quantityAvailable === 0) box.status = 'dispatched';
        await box.save({ session });

        await StockMovement.create([{
          companyKey,
          movementDate: parsedDispatchDate,
          movementType: 'dispatch',
          referenceId: box._id,
          referenceModel: 'FinishedBox',
          itemType: 'finished_good',
          specificationSummary: `${box.itemName} | ${box.dimensions.length}x${box.dimensions.width}x${box.dimensions.height}`,
          quantityChange: -dispatchQuantity,
          weightChangeKg: 0,
          notes: `Dispatched via Challan ${challanNumber}`,
          performedBy: req.user._id
        }], { session });

        dispatchLines.push({ boxId: box._id, dispatchQuantity });
      }

      const [dispatch] = await Dispatch.create([{
        companyKey,
        challanNumber,
        customerId,
        dispatchDate: parsedDispatchDate,
        vehicleNumber: typeof vehicleNumber === 'string' ? vehicleNumber.trim() : '',
        driverName: typeof driverName === 'string' ? driverName.trim() : '',
        boxes: dispatchLines,
        recordedBy: req.user._id
      }], { session });
      await writeAuditLog(req, { action: 'dispatch.recorded', entityType: 'Dispatch', entityId: dispatch._id, entityLabel: challanNumber, summary: 'Dispatch recorded: ' + challanNumber, metadata: { customerId: String(customerId), batchCount: dispatchLines.length, boxes: dispatchLines } }, session);
    });

    return res.status(201).json({ message: 'Dispatch recorded successfully', challanNumber });
  } catch (error) {
    console.error('[DISPATCH ERROR]', error.message);
    const status = error.statusCode || (error.code === 11000 ? 409 : 500);
    return res.status(status).json({
      message: status >= 500 ? 'Unable to record dispatch. No stock changes were committed.' : error.message
    });
  } finally {
    await session.endSession();
  }
};


exports.cancelDispatch = async (req, res) => {
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (reason.length < 10 || reason.length > 500) {
    return res.status(400).json({ message: 'Enter a cancellation reason between 10 and 500 characters.' });
  }
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ message: 'Invalid dispatch ID.' });
  }

  const session = await mongoose.startSession();
  try {
    let cancelled;
    await session.withTransaction(async () => {
      const dispatch = await Dispatch.findOne({ _id: req.params.id, ...companyFilter(req) }).session(session);
      if (!dispatch) throw Object.assign(new Error('Dispatch not found.'), { statusCode: 404 });
      if (dispatch.status === 'cancelled') {
        throw Object.assign(new Error('This dispatch is already cancelled.'), { statusCode: 409 });
      }
      if (dispatch.status === 'delivered') {
        throw Object.assign(new Error('A delivered dispatch cannot be cancelled. Use a return/credit workflow.'), { statusCode: 409 });
      }
      const linkedInvoice = await Invoice.findOne({
        dispatchId: dispatch._id,
        status: { $ne: 'Cancelled' },
        ...companyFilter(req)
      }).session(session);
      if (linkedInvoice) {
        throw Object.assign(new Error('This challan is linked to invoice ' + linkedInvoice.invoiceNumber + '. Cancel or credit the invoice through the accounting workflow before cancelling dispatch.'), { statusCode: 409 });
      }

      for (const line of dispatch.boxes) {
        const box = await FinishedBox.findOne({ _id: line.boxId, ...companyFilter(req) }).session(session);
        if (!box) {
          throw Object.assign(new Error('A finished-goods batch linked to this challan no longer exists. No changes were committed.'), { statusCode: 409 });
        }
        box.quantityAvailable += line.dispatchQuantity;
        if (box.quantityAvailable > 0) box.status = 'available';
        await box.save({ session });
        await StockMovement.create([{
          companyKey: req.companyKey || 'sk-packaging',
          movementDate: new Date(),
          movementType: 'adjustment',
          referenceId: dispatch._id,
          referenceModel: 'Dispatch',
          itemType: 'finished_good',
          specificationSummary: box.itemName + ' | ' + box.dimensions.length + 'x' + box.dimensions.width + 'x' + box.dimensions.height,
          quantityChange: line.dispatchQuantity,
          weightChangeKg: 0,
          notes: 'Stock restored after cancellation of ' + dispatch.challanNumber + ': ' + reason,
          performedBy: req.user._id
        }], { session });
      }

      dispatch.status = 'cancelled';
      dispatch.cancelledAt = new Date();
      dispatch.cancelledBy = req.user._id;
      dispatch.cancellationReason = reason;
      await dispatch.save({ session });
      await writeAuditLog(req, {
        action: 'dispatch.cancelled',
        entityType: 'Dispatch',
        entityId: dispatch._id,
        entityLabel: dispatch.challanNumber,
        summary: 'Dispatch cancelled: ' + dispatch.challanNumber,
        metadata: { reason, restoredLines: dispatch.boxes.map(line => ({ boxId: String(line.boxId), quantity: line.dispatchQuantity })) }
      }, session);
      cancelled = dispatch;
    });
    return res.json({ message: 'Dispatch cancelled and finished-goods stock restored.', dispatch: cancelled });
  } catch (error) {
    console.error('[DISPATCH] Cancellation failed:', error.message);
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Unable to cancel dispatch. No stock changes were committed.' });
  } finally {
    await session.endSession();
  }
};


exports.markDelivered = async (req, res) => {
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
  if (notes.length < 3 || notes.length > 500) return res.status(400).json({ message: 'Enter delivery confirmation or proof reference (3–500 characters).' });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid dispatch ID.' });
  const session = await mongoose.startSession();
  try {
    let delivered;
    await session.withTransaction(async () => {
      const dispatch = await Dispatch.findOne({ _id: req.params.id, ...companyFilter(req) }).session(session);
      if (!dispatch) throw Object.assign(new Error('Dispatch not found.'), { statusCode: 404 });
      if (dispatch.status === 'cancelled') throw Object.assign(new Error('A cancelled dispatch cannot be marked delivered.'), { statusCode: 409 });
      if (dispatch.status === 'delivered') throw Object.assign(new Error('This dispatch is already marked delivered.'), { statusCode: 409 });
      dispatch.status = 'delivered';
      dispatch.deliveredAt = new Date();
      dispatch.deliveredBy = req.user._id;
      dispatch.deliveryNotes = notes;
      await dispatch.save({ session });
      await writeAuditLog(req, {
        action: 'dispatch.delivered',
        entityType: 'Dispatch',
        entityId: dispatch._id,
        entityLabel: dispatch.challanNumber,
        summary: 'Dispatch marked delivered: ' + dispatch.challanNumber,
        metadata: { notes, deliveredAt: dispatch.deliveredAt }
      }, session);
      delivered = dispatch;
    });
    return res.json({ message: 'Delivery confirmed and audited.', dispatch: delivered });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Unable to confirm delivery.' });
  } finally { await session.endSession(); }
};

exports.getAvailableBoxes = async (req, res) => {
  try {
    const boxes = await FinishedBox.find({ ...companyFilter(req), quantityAvailable: { $gt: 0 }, qualityStatus: 'approved' })
      .populate('customerId', 'name')
      .sort({ createdAt: 1 })
      .lean();
    return res.json({ boxes });
  } catch (error) {
    console.error('[DISPATCH] Available stock query failed:', error.message);
    return res.status(500).json({ message: 'Unable to fetch available finished goods' });
  }
};

exports.getDispatches = async (req, res) => {
  try {
    const filter = { ...buildDateRangeFilter(req.query.from, req.query.to, 'dispatchDate'), ...companyFilter(req) };
    if (req.query.customerId) {
      if (!mongoose.isValidObjectId(req.query.customerId)) return res.status(400).json({ message: 'Invalid customer ID.' });
      filter.customerId = req.query.customerId;
    }
    const dispatches = await Dispatch.find(filter)
      .populate('customerId', 'name')
      .populate('boxes.boxId', 'batchNumber itemName dimensions constructionType jointType dieReference')
      .sort({ dispatchDate: -1, createdAt: -1 })
      .lean()
      .limit(1000);
    return res.json({ dispatches });
  } catch (error) {
    console.error('[DISPATCH] Dispatch history query failed:', error.message);
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Unable to fetch dispatch history' });
  }
};


exports.updateFinishedGoodsQuality = async (req, res) => {
  const { qualityStatus, qualityNotes = '' } = req.body || {};
  if (!['approved', 'rejected'].includes(qualityStatus)) return res.status(400).json({ message: 'Quality status must be approved or rejected.' });
  if (typeof qualityNotes !== 'string' || qualityNotes.trim().length > 500) return res.status(400).json({ message: 'Quality notes must be 500 characters or fewer.' });
  if (qualityStatus === 'rejected' && !qualityNotes.trim()) return res.status(400).json({ message: 'A rejection reason is required.' });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid finished-goods batch ID.' });

  const session = await mongoose.startSession();
  try {
    let updatedBox;
    await session.withTransaction(async () => {
      const box = await FinishedBox.findOne({ _id: req.params.id, ...companyFilter(req) }).session(session);
      if (!box) throw Object.assign(new Error('Finished-goods batch not found.'), { statusCode: 404 });
      if (box.status === 'dispatched' || box.quantityAvailable !== box.quantityProduced) {
        throw Object.assign(new Error('Quality status cannot be changed after any quantity has been dispatched.'), { statusCode: 409 });
      }
      box.qualityStatus = qualityStatus;
      box.qualityNotes = qualityNotes.trim();
      box.qualityCheckedAt = new Date();
      box.qualityCheckedBy = req.user._id;
      await box.save({ session });
      await writeAuditLog(req, {
        action: 'finished_goods.quality_checked',
        entityType: 'FinishedBox',
        entityId: box._id,
        entityLabel: box.batchNumber,
        summary: 'Finished goods quality marked ' + qualityStatus + ': ' + box.batchNumber,
        metadata: { qualityStatus, qualityNotes: box.qualityNotes }
      }, session);
      updatedBox = box;
    });
    return res.json({ message: 'Finished-goods quality status updated.', box: updatedBox });
  } catch (error) {
    console.error('[FINISHED GOODS] Quality update failed:', error.message);
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Unable to update finished-goods quality status. No changes were committed.' });
  } finally {
    await session.endSession();
  }
};
