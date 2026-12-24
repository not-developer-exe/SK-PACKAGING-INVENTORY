const mongoose = require('mongoose');

const companyScopePlugin = require('../utils/companyScope');
const reelUnitSchema = new mongoose.Schema({
  companyKey: { type: String, enum: ['sk-packaging', 'nsb-industrial-solutions'], default: 'sk-packaging', index: true },
  reelCode: { type: String, required: true, unique: true, trim: true },
  reelWidthInches: { type: Number, required: true },
  bf: { type: Number, required: true },
  gsm: { type: Number, required: true },
  quality: { type: String, enum: ['Natural', 'GY'], required: true },
  supplierId: { type: mongoose.Schema.Types.ObjectId, ref: 'Party', default: null },
  stockLocationType: { type: String, enum: ['godown', 'party'], default: 'godown', index: true },
  stockLocationPartyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Party', default: null },
  stockLocationLabel: { type: String, trim: true, default: 'SK Godown', maxlength: 160 },
  inwardReceiptId: { type: mongoose.Schema.Types.ObjectId, ref: 'InwardReceipt', default: null },
  openingStockAdjustmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'OpeningStockAdjustment', default: null },
  sourceType: { type: String, enum: ['inward', 'opening_balance'], default: 'inward' },
  batchReference: { type: String, trim: true },
  weightSource: { type: String, enum: ['estimated', 'verified'], default: 'verified' },
  originalWeightKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  remainingWeightKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  ratePerKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  landedRatePerKg: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  status: { type: String, enum: ['available', 'partial', 'consumed', 'transferred_to_tukde', 'voided'], default: 'available' }
}, { timestamps: true });

reelUnitSchema.plugin(companyScopePlugin);

module.exports = mongoose.model('ReelUnit', reelUnitSchema);
