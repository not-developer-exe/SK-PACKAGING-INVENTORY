const mongoose = require('mongoose');

const companyScopePlugin = require('../utils/companyScope');
const corrugatedSheetSchema = new mongoose.Schema({
  companyKey: { type: String, enum: ['sk-packaging', 'nsb-industrial-solutions'], default: 'sk-packaging', index: true },
  productionRunId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductionRun' },
  pastingRunId: { type: mongoose.Schema.Types.ObjectId, ref: 'PastingRun' },
  productSpecificationId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductSpecification', default: null },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Party', default: null },
  itemName: { type: String, trim: true, default: '' },
  boxDimensions: { length: Number, width: Number, height: Number },
  constructionType: { type: String, enum: ['regular', 'die_cut'], default: 'regular', index: true },
  jointType: { type: String, enum: ['stitched', 'glued', 'locking'], default: 'stitched' },
  dieReference: { type: String, trim: true, maxlength: 100, default: '' },
  
  // Specifications
  ply: { type: Number, required: true, enum: [2, 3, 5, 7, 9] },
  lengthInches: { type: Number, required: true },
  widthInches: { type: Number, required: true },
  
  // Quantity and Weight
  sheetCount: { type: Number, required: true },
  totalWeightKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  plainPaperWeightKg: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  flutePaperWeightKg: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  weightCalculationMethod: { type: String, enum: ['manual_legacy', 'sheet_area_gsm'], default: 'manual_legacy' },
  unitCostPerKg: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  costingStatus: { type: String, enum: ['available', 'unavailable'], default: 'unavailable' },
  
  status: { type: String, enum: ['available', 'consumed', 'voided'], default: 'available' }
}, { timestamps: true });

corrugatedSheetSchema.plugin(companyScopePlugin);

module.exports = mongoose.model('CorrugatedSheet', corrugatedSheetSchema);