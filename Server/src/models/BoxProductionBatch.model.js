const mongoose = require('mongoose');
const companyScopePlugin = require('../utils/companyScope');

const boxProductionBatchSchema = new mongoose.Schema({
  companyKey: { type: String, enum: ['sk-packaging', 'nsb-industrial-solutions'], default: 'sk-packaging', index: true },
  batchNumber: { type: String, required: true, unique: true, trim: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Party', required: true },
  itemName: { type: String, required: true, trim: true },
  ply: { type: Number, required: true },
  dimensions: {
    length: { type: Number, required: true },
    width: { type: Number, required: true },
    height: { type: Number, required: true }
  },
  sourceSheetId: { type: mongoose.Schema.Types.ObjectId, ref: 'CorrugatedSheet', required: true },
  productSpecificationId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductSpecification', default: null },
  constructionType: { type: String, enum: ['regular', 'die_cut'], default: 'regular', index: true },
  jointType: { type: String, enum: ['stitched', 'glued', 'locking'], default: 'stitched' },
  dieReference: { type: String, trim: true, maxlength: 100, default: '' },
  productionPlanId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductionPlan', default: null },
  bomSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
  actualConsumption: { type: mongoose.Schema.Types.Mixed, default: null },
  bomVariance: { type: mongoose.Schema.Types.Mixed, default: null },
  quantityAtRotary: { type: Number, required: true, min: 1 },
  rsOutputQty: { type: Number, default: 0, min: 0 },
  rsRejectedQty: { type: Number, default: 0, min: 0 },
  stitchingOutputQty: { type: Number, default: 0, min: 0 },
  stitchingRejectedQty: { type: Number, default: 0, min: 0 },
  materialCost: { type: Number, default: 0, min: 0 },
  costPerBox: { type: Number, default: 0, min: 0 },
  costingStatus: { type: String, enum: ['available', 'unavailable'], default: 'unavailable' },
  costBreakdown: { type: mongoose.Schema.Types.Mixed, default: {} },
  rotaryDate: { type: Date, required: true },
  rotaryOperator: { type: String, required: true, trim: true },
  rotaryMachine: { type: String, trim: true, default: '' },
  rsDate: { type: Date },
  rsOperator: { type: String, trim: true },
  rsMachine: { type: String, trim: true, default: '' },
  rsInputQty: { type: Number, default: 0 },
  rsNotes: { type: String, trim: true, maxlength: 500, default: '' },
  stitchingDate: { type: Date },
  stitchingOperator: { type: String, trim: true },
  stitchingMachine: { type: String, trim: true, default: '' },
  stitchingInputQty: { type: Number, default: 0 },
  stitchingNotes: { type: String, trim: true, maxlength: 500, default: '' },
  dieCutDate: { type: Date },
  dieCutOperator: { type: String, trim: true },
  dieCutMachine: { type: String, trim: true, default: '' },
  dieCutInputQty: { type: Number, default: 0 },
  dieCutOutputQty: { type: Number, default: 0 },
  dieCutRejectedQty: { type: Number, default: 0 },
  dieCutNotes: { type: String, trim: true, maxlength: 500, default: '' },
  finishedBoxId: { type: mongoose.Schema.Types.ObjectId, ref: 'FinishedBox', default: null },
  status: { type: String, enum: ['rs_pending', 'stitching_pending', 'die_cutting_pending', 'stitched', 'die_cut', 'voided'], default: 'rs_pending', index: true },
  voidedAt: { type: Date },
  voidReason: { type: String, trim: true, maxlength: 500 },
  voidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

boxProductionBatchSchema.index({ companyKey: 1, status: 1, rotaryDate: -1 });
boxProductionBatchSchema.plugin(companyScopePlugin);
module.exports = mongoose.models.BoxProductionBatch || mongoose.model('BoxProductionBatch', boxProductionBatchSchema);
