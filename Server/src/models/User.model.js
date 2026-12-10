const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { DEFAULT_ACCOUNTANT_PERMISSIONS } = require('../config/permissions');

const userSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true },
  name: { type: String, required: true },
  role: { type: String, enum: ['admin', 'accountant', 'manager', 'office_staff', 'worker'], default: 'accountant' },
  isActive: { type: Boolean, default: true },
  permissions: { type: mongoose.Schema.Types.Mixed, default: () => ({ ...DEFAULT_ACCOUNTANT_PERMISSIONS }) }
}, { timestamps: true });

// Mongoose 8+ async pre-save hook (do NOT pass `next` with async)
userSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, 12);
});

userSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

module.exports = mongoose.model('User', userSchema);