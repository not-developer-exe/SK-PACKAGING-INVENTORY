const mongoose = require('mongoose');
const companyScopePlugin = require('../utils/companyScope');

const dieCutRunSchema = new mongoose.Schema({
  companyKey: { type: String, enum: ['sk-packaging', 'nsb-industrial-solutions'], default: 'sk-packaging', index: true },
  runNumber: { type: String, required: true, unique: true, trim: true },
  sourceSheetId: { type: mongoose.Schema.Types.ObjectId, ref: 'CorrugatedSheet', required: true, index: true },
  pastingRunId: { type: mongoose.Schema.Types.ObjectId, ref: 'PastingRun', required: true },
  productSpecificationId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductSpecification', required: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Party', required: true },
  itemName: { type: String, required: true, trim: true },
  ply: { type: Number, required: true },
  dimensions: {
    length: { type: Number, required: true },
    width: { type: Number, required: true },
    height: { type: Number, required: true }
  },
  constructionType: { type: String, enum: ['die_cut'], default: 'die_cut' },
  jointType: { type: String, enum: ['stitched', 'glued', 'locking'], default: 'locking' },
  dieReference: { type: String, required: true, trim: true, maxlength: 100 },
  processDate: { type: Date, required: true },
  operatorName: { type: String, required: true, trim: true, maxlength: 100 },
  machineName: { type: String, trim: true, default: '', maxlength: 100 },
  inputSheetCount: { type: Number, required: true, min: 1 },
  goodBoxCount: { type: Number, required: true, min: 1 },
  rejectedSheetCount: { type: Number, required: true, min: 0 },
  inputWeightKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  materialCost: { type: mongoose.Schema.Types.Decimal128, default: 0 },
  costPerBox: { type: Number, default: 0, min: 0 },
  costingStatus: { type: String, enum: ['available', 'unavailable'], default: 'unavailable' },
  finishedBoxId: { type: mongoose.Schema.Types.ObjectId, ref: 'FinishedBox', default: null },
  notes: { type: String, trim: true, maxlength: 500, default: '' },
  status: { type: String, enum: ['completed', 'voided'], default: 'completed', index: true },
  voidedAt: { type: Date },
  voidReason: { type: String, trim: true, maxlength: 500 },
  voidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

dieCutRunSchema.index({ companyKey: 1, processDate: -1 });
dieCutRunSchema.plugin(companyScopePlugin);
module.exports = mongoose.models.DieCutRun || mongoose.model('DieCutRun', dieCutRunSchema);
