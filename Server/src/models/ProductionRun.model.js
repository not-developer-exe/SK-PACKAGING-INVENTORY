const mongoose = require('mongoose');

const companyScopePlugin = require('../utils/companyScope');
const consumedReelSchema = new mongoose.Schema({
  companyKey: { type: String, enum: ['sk-packaging', 'nsb-industrial-solutions'], default: 'sk-packaging', index: true },
  sourceType: { type: String, enum: ['reel', 'tukde'], default: 'reel' },
  reelId: { type: mongoose.Schema.Types.ObjectId, ref: 'ReelUnit', default: null },
  tukdeId: { type: mongoose.Schema.Types.ObjectId, ref: 'TukdeUnit', default: null },
  tukdeCode: { type: String, trim: true },
  reelCode: { type: String, trim: true },
  reelRole: { type: String, enum: ['plain_surface', 'flute'], required: true },
  requestedWidthInches: { type: Number, min: 0 },
  actualWidthInches: { type: Number, min: 0 },
  widthVarianceInches: { type: Number },
  bf: { type: Number },
  gsm: { type: Number },
  quality: { type: String, enum: ['Natural', 'GY'] },
  landedRatePerKg: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  materialCost: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  weightConsumedKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  consumptionBasis: { type: String, enum: ['manual_legacy', 'sheet_area_gsm'], default: 'manual_legacy' }
});

const productionRunSchema = new mongoose.Schema({
  companyKey: { type: String, enum: ['sk-packaging', 'nsb-industrial-solutions'], default: 'sk-packaging', index: true },
  runNumber: { type: String, required: true, unique: true, trim: true },
  runDate: { type: Date, required: true, default: Date.now },
  shift: { type: String, enum: ['Day', 'Night'], default: 'Day' },
  operatorName: { type: String, trim: true },
  machineName: { type: String, trim: true, maxlength: 100 },
  fluteProfile: { type: String, enum: ['narrow', 'broad'], default: 'narrow' },
  fluteTakeUpFactor: { type: Number, enum: [1.5, 1.6], default: 1.5 },
  paperWeightCalculationMethod: { type: String, enum: ['manual_legacy', 'sheet_area_gsm'], default: 'manual_legacy' },
  plainPaperWeightKg: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  flutePaperWeightKg: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  expectedFluteWeightKg: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  actualFluteWeightKg: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  fluteWeightVarianceKg: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  wasteBreakdown: [{
    category: {
      type: String,
      enum: ['edge_trim', 'setup_waste', 'quality_rejection', 'moisture_damage', 'handling_damage', 'other'],
      required: true
    },
    weightKg: { type: mongoose.Schema.Types.Decimal128, required: true, min: 0.001 },
    materialCost: { type: mongoose.Schema.Types.Decimal128, default: 0 },
    notes: { type: String, trim: true, maxlength: 250 }
  }],
  inputReels: [consumedReelSchema],
  totalInputWeightKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  totalOutputWeightKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  totalMaterialCost: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  reelMaterialCost: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  tukdeMaterialCost: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  rawMaterialCost: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  rawMaterialConsumptions: [{
    materialId: { type: mongoose.Schema.Types.ObjectId, ref: 'RawMaterial', required: true },
    code: { type: String },
    name: { type: String },
    uom: { type: String },
    quantity: { type: Number, required: true, min: 0.000001 },
    rate: { type: Number, default: 0, min: 0 },
    amount: { type: Number, default: 0, min: 0 }
  }],
  materialCostPerOutputKg: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  materialCostPerInputKg: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  recoverableWasteMaterialCost: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  processLossMaterialCost: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  wasteCostingStatus: { type: String, enum: ['available', 'pending'], default: 'pending' },
  // Only physically measured, recoverable scrap is saleable waste inventory.
  recoverableWasteKg: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  // Input/output variance not accounted for by sheets or measured recoverable scrap.
  processLossKg: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  // Kept for compatibility; new records store recoverable scrap here.
  wasteGeneratedKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  status: { type: String, enum: ['draft', 'completed', 'voided'], default: 'draft' },
  voidedAt: { type: Date },
  voidReason: { type: String, trim: true, maxlength: 500 },
  voidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

productionRunSchema.index({ runDate: -1, companyKey: 1 });

consumedReelSchema.plugin(companyScopePlugin);
productionRunSchema.plugin(companyScopePlugin);

module.exports = mongoose.model('ProductionRun', productionRunSchema);
