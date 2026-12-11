const jwt = require('jsonwebtoken');
const irisPeridot = require('../services/irisPeridot.service');
const { accountFingerprint } = require('../utils/bankDetailsCrypto');

const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const STATE_NAMES = { '01':'Jammu and Kashmir','02':'Himachal Pradesh','03':'Punjab','04':'Chandigarh','05':'Uttarakhand','06':'Haryana','07':'Delhi','08':'Rajasthan','09':'Uttar Pradesh','10':'Bihar','11':'Sikkim','12':'Arunachal Pradesh','13':'Nagaland','14':'Manipur','15':'Mizoram','16':'Tripura','17':'Meghalaya','18':'Assam','19':'West Bengal','20':'Jharkhand','21':'Odisha','22':'Chhattisgarh','23':'Madhya Pradesh','24':'Gujarat','25':'Daman and Diu','26':'Dadra and Nagar Haveli and Daman and Diu','27':'Maharashtra','28':'Andhra Pradesh (Old)','29':'Karnataka','30':'Goa','31':'Lakshadweep','32':'Kerala','33':'Tamil Nadu','34':'Puducherry','35':'Andaman and Nicobar Islands','36':'Telangana','37':'Andhra Pradesh','38':'Ladakh','97':'Other Territory','99':'Other Territory' };

exports.lookupIfsc = async (req, res) => {
  const ifsc = String(req.params.ifsc || '').trim().toUpperCase();
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return res.status(400).json({ message: 'Enter a valid 11-character IFSC code.' });
  try {
    const response = await fetch('https://ifsc.razorpay.com/' + encodeURIComponent(ifsc), { signal: AbortSignal.timeout(7000), headers: { Accept: 'application/json' } });
    if (response.status === 404) return res.status(404).json({ message: 'No bank branch was found for this IFSC. Please check the code.' });
    if (!response.ok) return res.status(502).json({ message: 'Bank lookup service is temporarily unavailable. You can enter the details manually.' });
    const data = await response.json();
    return res.json({ bankDetails: { ifsc, bankName: data.BANK || '', branch: data.BRANCH || '', address: data.ADDRESS || '', city: data.CITY || '', district: data.DISTRICT || '', state: data.STATE || '', contact: data.CONTACT || '', micr: data.MICR || '' }, source: 'Razorpay IFSC directory' });
  } catch (error) {
    return res.status(502).json({ message: 'Could not reach the bank lookup service. You can enter the details manually.' });
  }
};

exports.lookupGstin = async (req, res) => {
  const gstin = String(req.params.gstin || '').trim().toUpperCase();
  if (!GSTIN_PATTERN.test(gstin) || !STATE_NAMES[gstin.slice(0, 2)]) {
    return res.status(400).json({ message: 'Enter a GSTIN in the correct 15-character format.' });
  }
  try {
    const taxpayer = await irisPeridot.lookupTaxpayer(gstin);
    if (!taxpayer.stateName && STATE_NAMES[gstin.slice(0, 2)]) {
      taxpayer.stateName = STATE_NAMES[gstin.slice(0, 2)];
    }
    return res.json({ taxpayer, source: 'IRIS Peridot' });
  } catch (error) {
    console.error('[IRIS] Taxpayer lookup failed:', error.message);
    return res.status(error.statusCode || 502).json({
      message: error.message || 'Unable to fetch GST taxpayer details from IRIS Peridot.'
    });
  }
};

exports.verifyBankAccount = async (req, res) => {
  const accountNumber = String(req.body?.accountNumber || '').replace(/\s/g, '');
  const ifsc = String(req.body?.ifsc || '').trim().toUpperCase();
  const accountHolderName = String(req.body?.accountHolderName || '').trim();

  if (!/^\d{6,24}$/.test(accountNumber)) {
    return res.status(400).json({ message: 'Enter a valid bank account number (6–24 digits).' });
  }
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
    return res.status(400).json({ message: 'Enter a valid 11-character IFSC code.' });
  }
  if (accountHolderName.length > 120) {
    return res.status(400).json({ message: 'Account holder name must be 120 characters or fewer.' });
  }

  try {
    const verification = await irisPeridot.verifyBankAccount({ accountNumber, ifsc, accountHolderName });
    const checkedAt = new Date().toISOString();
    const verificationToken = jwt.sign({
      purpose: 'iris-bank-account-verification',
      accountFingerprint: accountFingerprint(accountNumber, ifsc),
      verified: verification.verified === true,
      providerStatus: verification.providerStatus,
      accountHolderName: verification.accountHolderName,
      bankName: verification.bankName,
      branch: verification.branch,
      reference: verification.reference,
      message: verification.message,
      checkedAt
    }, process.env.JWT_SECRET, { expiresIn: '20m' });

    return res.json({ verification, verificationToken, checkedAt, source: 'IRIS Peridot' });
  } catch (error) {
    console.error('[IRIS] Bank verification failed:', error.message);
    return res.status(error.statusCode || 502).json({
      message: error.message || 'Unable to verify the bank account with IRIS Peridot.'
    });
  }
};
