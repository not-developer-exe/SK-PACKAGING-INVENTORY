const crypto = require('crypto');

function getEncryptionKey() {
  const value = String(process.env.BANK_DETAILS_ENCRYPTION_KEY || '').trim();
  if (!/^[a-fA-F0-9]{64}$/.test(value)) {
    throw new Error('BANK_DETAILS_ENCRYPTION_KEY must be a 64-character hexadecimal value (32 bytes).');
  }
  return Buffer.from(value, 'hex');
}

function encryptBankAccountNumber(accountNumber) {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(accountNumber), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64'), tag.toString('base64'), encrypted.toString('base64')].join('.');
}

function decryptBankAccountNumber(value) {
  if (!value || typeof value !== 'string') return '';
  const [version, ivValue, tagValue, encryptedValue] = value.split('.');
  if (version !== 'v1' || !ivValue || !tagValue || !encryptedValue) throw new Error('Stored bank account data has an unsupported format.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), Buffer.from(ivValue, 'base64'));
  decipher.setAuthTag(Buffer.from(tagValue, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedValue, 'base64')),
    decipher.final()
  ]).toString('utf8');
}

function maskBankAccountNumber(accountNumber) {
  const value = String(accountNumber || '').replace(/\s/g, '');
  return value ? '••••' + value.slice(-4) : '';
}

function accountFingerprint(accountNumber, ifsc) {
  return crypto.createHash('sha256')
    .update(String(accountNumber).replace(/\s/g, '') + ':' + String(ifsc).trim().toUpperCase())
    .digest('hex');
}

module.exports = {
  encryptBankAccountNumber,
  decryptBankAccountNumber,
  maskBankAccountNumber,
  accountFingerprint
};
