const mongoose = require('mongoose');

const companyScopePlugin = require('../utils/companyScope');
const reconciliationLineSchema = new mongoose.Schema({
  reelId: { type: mongoose.Schema.Types.ObjectId, ref: 'ReelUnit', required: true },
  reelCode: { type: String, required: true },
  specificationSummary: { type: String, required: true },
  systemWeightKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  countedWeightKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  varianceKg: { type: mongoose.Schema.Types.Decimal128, required: true }
});

const stockReconciliationSchema = new mongoose.Schema({
  companyKey: { type: String, enum: ['sk-packaging', 'nsb-industrial-solutions'], default: 'sk-packaging', index: true },
  reconciliationNumber: { type: String, required: true, unique: true, trim: true },
  countedAt: { type: Date, required: true, default: Date.now },
  reason: { type: String, required: true, trim: true },
  reversalReference: { type: String, trim: true },
  reversalReason: { type: String, trim: true, maxlength: 500 },
  reversedAt: { type: Date },
  reversedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  status: { type: String, enum: ['posted', 'reversed'], default: 'posted' },
  lines: { type: [reconciliationLineSchema], required: true },
  totalVarianceKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }
}, { timestamps: true });

stockReconciliationSchema.index({ countedAt: -1 });

reconciliationLineSchema.plugin(companyScopePlugin);

module.exports = mongoose.model('StockReconciliation', stockReconciliationSchema);
