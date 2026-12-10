const mongoose = require('mongoose');
const companyScopePlugin = require('../utils/companyScope');

const tukdeOpeningImportSchema = new mongoose.Schema({
  companyKey: { type: String, enum: ['sk-packaging', 'nsb-industrial-solutions'], default: 'sk-packaging', index: true },
  importReference: { type: String, required: true, unique: true, trim: true },
  stockDate: { type: Date, required: true },
  reason: { type: String, required: true, trim: true, maxlength: 500 },
  sourceWorkbook: { type: String, required: true, trim: true },
  sourceSheet: { type: String, required: true, trim: true },
  totalPieces: { type: Number, required: true, min: 1 },
  totalWeightKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  totalValue: { type: mongoose.Schema.Types.Decimal128, required: true },
  itemIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'TukdeUnit' }],
  status: { type: String, enum: ['posted', 'reversed', 'superseded'], default: 'posted' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  reversedAt: { type: Date },
  reversedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reversalReason: { type: String, trim: true, maxlength: 500 },
  supersededByImportReference: { type: String, trim: true },
  supersededAt: { type: Date, default: null },
  supersededReason: { type: String, trim: true, maxlength: 500 }
}, { timestamps: true });

tukdeOpeningImportSchema.index({ companyKey: 1, stockDate: -1 });
tukdeOpeningImportSchema.plugin(companyScopePlugin);

module.exports = mongoose.models.TukdeOpeningImport || mongoose.model('TukdeOpeningImport', tukdeOpeningImportSchema);
