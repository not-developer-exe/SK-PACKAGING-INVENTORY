const mongoose = require('mongoose');

const companyScopePlugin = require('../utils/companyScope');

const tukdeUnitSchema = new mongoose.Schema({
  companyKey: { type: String, enum: ['sk-packaging', 'nsb-industrial-solutions'], default: 'sk-packaging', index: true },
  tukdeCode: { type: String, required: true, unique: true, trim: true },
  tukdeType: { type: String, enum: ['specified', 'mixed'], required: true, default: 'specified' },
  quality: { type: String, enum: ['Natural', 'GY'], required: true },
  widthInches: { type: Number, min: 0.01, default: null },
  bf: { type: Number, min: 1, default: null },
  gsm: { type: Number, min: 1, default: null },
  sourceType: { type: String, enum: ['opening_balance', 'inward', 'reel_transfer'], default: 'opening_balance' },
  sourceReelId: { type: mongoose.Schema.Types.ObjectId, ref: 'ReelUnit', default: null },
  transferProductionRunId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductionRun', default: null },
  transferCutSheetBatchId: { type: mongoose.Schema.Types.ObjectId, ref: 'CutSheetBatch', default: null },
  openingImportId: { type: mongoose.Schema.Types.ObjectId, ref: 'TukdeOpeningImport', default: null },
  sourceGroup: { type: String, trim: true, required: true },
  sourceWorkbook: { type: String, trim: true },
  sourceSheet: { type: String, trim: true },
  sourceRow: { type: Number, min: 1 },
  batchReference: { type: String, trim: true },
  weightSource: { type: String, enum: ['estimated', 'verified'], default: 'estimated' },
  originalWeightKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  remainingWeightKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  ratePerKg: { type: mongoose.Schema.Types.Decimal128, required: true },
  status: { type: String, enum: ['available', 'partial', 'consumed', 'pending_specification', 'superseded'], default: 'available' },
  notes: { type: String, trim: true, maxlength: 500, default: '' },
  supersededByBatchReference: { type: String, trim: true },
  supersededAt: { type: Date, default: null },
  supersededReason: { type: String, trim: true, maxlength: 500 },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  verifiedAt: { type: Date, default: null },
  verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
}, { timestamps: true });

tukdeUnitSchema.pre('validate', function validateTukdeSpecification() {
  if (this.tukdeType === 'specified') {
    if (![this.widthInches, this.bf, this.gsm].every(value => Number.isFinite(Number(value)) && Number(value) > 0)) {
      throw new Error('Specified Tukde must have width, BF and GSM.');
    }
    if (this.status === 'pending_specification') {
      throw new Error('Specified Tukde cannot remain pending specification.');
    }
  }
  if (this.tukdeType === 'mixed') {
    if (!['pending_specification', 'superseded'].includes(this.status)) {
      throw new Error('Mixed Tukde without dimensions must remain pending specification.');
    }
    if (this.widthInches || this.bf || this.gsm) {
      throw new Error('Mixed Tukde cannot carry guessed dimensions.');
    }
  }
  const original = Number(this.originalWeightKg?.toString?.() ?? this.originalWeightKg);
  const remaining = Number(this.remainingWeightKg?.toString?.() ?? this.remainingWeightKg);
  const rate = Number(this.ratePerKg?.toString?.() ?? this.ratePerKg);
  if (!Number.isFinite(original) || original <= 0 || !Number.isFinite(remaining) || remaining < 0 || remaining > original ||
      !Number.isFinite(rate) || rate < 0) {
    throw new Error('Tukde weights and rate must be valid; remaining weight cannot exceed original weight.');
  }
});

tukdeUnitSchema.index({ companyKey: 1, status: 1, tukdeType: 1, quality: 1 });
tukdeUnitSchema.index({ companyKey: 1, bf: 1, gsm: 1, widthInches: 1 });
tukdeUnitSchema.index({ companyKey: 1, sourceReelId: 1, transferProductionRunId: 1 });
tukdeUnitSchema.index({ companyKey: 1, sourceReelId: 1, transferCutSheetBatchId: 1 });
tukdeUnitSchema.plugin(companyScopePlugin);

module.exports = mongoose.models.TukdeUnit || mongoose.model('TukdeUnit', tukdeUnitSchema);
