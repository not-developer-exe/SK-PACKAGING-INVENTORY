
const mongoose = require('mongoose');
const companyScopePlugin = require('../utils/companyScope');
const pastingRunSchema = new mongoose.Schema({
  companyKey: { type: String, enum: ['sk-packaging', 'nsb-industrial-solutions'], default: 'sk-packaging', index: true },
  runNumber: { type: String, required: true, unique: true },
  runDate: { type: Date, required: true },
  operatorName: { type: String, trim: true, required: true },
  machineName: { type: String, trim: true, default: '' },
  sourceSheetId: { type: mongoose.Schema.Types.ObjectId, ref: 'CorrugatedSheet', required: true },
  facingBatchId: { type: mongoose.Schema.Types.ObjectId, ref: 'FacingMaterialBatch', default: null },
  printedSheetBatchId: { type: mongoose.Schema.Types.ObjectId, ref: 'PrintedSheetBatch', default: null },
  productSpecificationId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductSpecification', default: null },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Party', default: null },
  itemName: { type: String, trim: true, default: '' },
  boxDimensions: { length: Number, width: Number, height: Number },
  constructionType: { type: String, enum: ['regular', 'die_cut'], default: 'regular', index: true },
  jointType: { type: String, enum: ['stitched', 'glued', 'locking'], default: 'stitched' },
  dieReference: { type: String, trim: true, maxlength: 100, default: '' },
  outputSheetId: { type: mongoose.Schema.Types.ObjectId, ref: 'CorrugatedSheet', default: null }
  facingSourceType: { type: String, enum: ['received_material', 'printed_sheet'], default: 'received_material' },
  sheetsConsumed: { type: Number, required: true },
  facingSheetsConsumed: { type: Number, required: true },
  outputSheetCount: { type: Number, required: true },
  outputWeightKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  facingWeightKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  adhesiveWeightKg: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  wasteWeightKg: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  materialCost: { type: mongoose.Schema.Types.Decimal128, required: true },
  sheetMaterialCost: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  rawMaterialCost: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  rawMaterialConsumptions: [{
    materialId: { type: mongoose.Schema.Types.ObjectId, ref: 'RawMaterial', required: true },
    code: { type: String }, name: { type: String }, uom: { type: String },
    quantity: { type: Number, required: true, min: 0.000001 },
    rate: { type: Number, default: 0, min: 0 }, amount: { type: Number, default: 0, min: 0 }
  }],
  unitCostPerKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  outputSheetId: { type: mongoose.Schema.Types.ObjectId, ref: 'CorrugatedSheet' },
  notes: { type: String, trim: true, maxlength: 500 },
  status: { type: String, enum: ['completed', 'voided'], default: 'completed', index: true },
  voidedAt: { type: Date },
  voidReason: { type: String, trim: true, maxlength: 500 },
  voidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });
pastingRunSchema.index({ runDate: -1 });
pastingRunSchema.plugin(companyScopePlugin);

module.exports = mongoose.model('PastingRun', pastingRunSchema);
