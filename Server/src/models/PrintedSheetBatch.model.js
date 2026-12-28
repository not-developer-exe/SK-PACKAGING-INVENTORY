const mongoose = require('mongoose');
const companyScopePlugin = require('../utils/companyScope');

const printedSheetBatchSchema = new mongoose.Schema({
  companyKey: { type: String, enum: ['sk-packaging', 'nsb-industrial-solutions'], default: 'sk-packaging', index: true },
  batchNumber: { type: String, required: true, unique: true, trim: true },
  sourceCutSheetBatchId: { type: mongoose.Schema.Types.ObjectId, ref: 'CutSheetBatch', default: null },
  sourceFacingBatchId: { type: mongoose.Schema.Types.ObjectId, ref: 'FacingMaterialBatch', default: null },
  sourceType: { type: String, enum: ['cut_sheet', 'duplex'], default: 'cut_sheet', index: true },
  sourceMaterialType: { type: String, trim: true, default: '' },
  sourceBatchNumber: { type: String, required: true, trim: true },
  printDate: { type: Date, required: true },
  operatorName: { type: String, required: true, trim: true },
  machineName: { type: String, trim: true, default: '' },
  printDescription: { type: String, trim: true, maxlength: 160, default: '' },
  lengthInches: { type: Number, required: true, min: 0.01 },
  widthInches: { type: Number, required: true, min: 0.01 },
  inputSheets: { type: Number, required: true, min: 1 },
  rejectedSheets: { type: Number, default: 0, min: 0 },
  sheetCount: { type: Number, required: true, min: 1 },
  remainingSheets: { type: Number, required: true, min: 0 },
  totalWeightKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  remainingWeightKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  sourceMaterialCost: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  printingCost: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  totalMaterialCost: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  unitCostPerKg: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  notes: { type: String, trim: true, maxlength: 1000, default: '' },
  status: { type: String, enum: ['available', 'partial', 'consumed', 'voided'], default: 'available' },
  voidedAt: { type: Date },
  voidReason: { type: String, trim: true, maxlength: 500 },
  voidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

printedSheetBatchSchema.index({ companyKey: 1, printDate: -1 });
printedSheetBatchSchema.plugin(companyScopePlugin);
module.exports = mongoose.models.PrintedSheetBatch || mongoose.model('PrintedSheetBatch', printedSheetBatchSchema);
