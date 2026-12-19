const mongoose = require('mongoose');

const companyScopePlugin = require('../utils/companyScope');
const inwardReceiptLineSchema = new mongoose.Schema({
  reelWidthInches: { type: Number, required: true },
  bf: { type: Number, required: true },
  gsm: { type: Number, required: true },
  quality: { type: String, enum: ['Natural', 'GY'], required: true, default: 'Natural' },
  reelCount: { type: Number, required: true, min: 1 },
  totalWeightKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  reelWeightsKg: [{ type: Number, min: 0.001 }],
  isAggregateWeightOnly: { type: Boolean, default: false },
  supplierBatchRef: { type: String, trim: true },
  ratePerKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  freightCharges: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  otherCharges: { type: mongoose.Schema.Types.Decimal128, default: 0 }
});

const inwardReceiptSchema = new mongoose.Schema({
  companyKey: { type: String, enum: ['sk-packaging', 'nsb-industrial-solutions'], default: 'sk-packaging', index: true },
  receiptNumber: { type: String, required: true, unique: true, trim: true },
  receiptDate: { type: Date, required: true, default: Date.now },
  supplierId: { type: mongoose.Schema.Types.ObjectId, ref: 'Party', required: true },
  stockLocationType: { type: String, enum: ['godown', 'party'], default: 'godown' },
  stockLocationPartyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Party', default: null },
  stockLocationLabel: { type: String, trim: true, default: 'SK Godown', maxlength: 160 },
  invoiceReference: { type: String, required: true, trim: true },
  status: { type: String, enum: ['draft', 'posted', 'cancelled'], default: 'draft' },
  notes: { type: String, trim: true },
  lines: [inwardReceiptLineSchema],
  postedAt: { type: Date },
  postedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  cancelledAt: { type: Date },
  cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  cancellationReason: { type: String, trim: true, maxlength: 500 },
  idempotencyKey: { type: String, unique: true, sparse: true }
}, { timestamps: true });

// Prevent duplicate invoice numbers from the same supplier
inwardReceiptSchema.index({ supplierId: 1, invoiceReference: 1 }, { unique: true, sparse: true });

inwardReceiptSchema.index({ receiptDate: -1, supplierId: 1 });

inwardReceiptLineSchema.plugin(companyScopePlugin);

module.exports = mongoose.model('InwardReceipt', inwardReceiptSchema);