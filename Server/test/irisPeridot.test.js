const test = require('node:test');
const assert = require('node:assert/strict');
const {
  encryptBankAccountNumber,
  decryptBankAccountNumber,
  maskBankAccountNumber,
  accountFingerprint
} = require('../src/utils/bankDetailsCrypto');
const {
  normalizeTaxpayerPayload,
  normalizeBankVerificationPayload
} = require('../src/services/irisPeridot.service');

test('bank account number is encrypted and can be decrypted with the same application key', () => {
  const previous = process.env.BANK_DETAILS_ENCRYPTION_KEY;
  process.env.BANK_DETAILS_ENCRYPTION_KEY = '1'.repeat(64);
  try {
    const encrypted = encryptBankAccountNumber('123456789012');
    assert.notEqual(encrypted, '123456789012');
    assert.equal(decryptBankAccountNumber(encrypted), '123456789012');
    assert.equal(maskBankAccountNumber('123456789012'), '••••9012');
    assert.equal(accountFingerprint('123456789012', 'hdfc0001234'), accountFingerprint('123456789012', 'HDFC0001234'));
  } finally {
    if (previous === undefined) delete process.env.BANK_DETAILS_ENCRYPTION_KEY;
    else process.env.BANK_DETAILS_ENCRYPTION_KEY = previous;
  }
});

test('GST taxpayer payload normalizes common GSTN response fields', () => {
  const result = normalizeTaxpayerPayload({
    data: {
      lgnm: 'Example Legal Private Limited',
      tradeNam: 'Example Packaging',
      sts: 'Active',
      pradr: { adr: { bno: '12', st: 'Industrial Area', loc: 'Indore', dst: 'Indore', stcd: 'Madhya Pradesh', pncd: '452001' } }
    }
  }, '23ABCDE1234F1Z5');
  assert.equal(result.legalName, 'Example Legal Private Limited');
  assert.equal(result.tradeName, 'Example Packaging');
  assert.match(result.address, /Industrial Area/);
  assert.equal(result.pincode, '452001');
});

test('bank verifier only marks a clear positive result as verified', () => {
  assert.equal(normalizeBankVerificationPayload({ data: { verified: true, accountHolderName: 'Example' } }).verified, true);
  assert.equal(normalizeBankVerificationPayload({ data: { status: 'PENDING', message: 'Request received' } }).verified, false);
});
