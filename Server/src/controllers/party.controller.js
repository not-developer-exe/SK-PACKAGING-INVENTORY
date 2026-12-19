const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { encryptBankAccountNumber, decryptBankAccountNumber, accountFingerprint } = require('../utils/bankDetailsCrypto');
const Party = require('../models/Party.model');
const writeAuditLog = require('../utils/writeAuditLog');
const Invoice = require('../models/Invoice.model');
const { allocateInvoicePayment } = require('../utils/invoicePaymentAllocation');
const { recalculatePartyLedger } = require('../utils/partyLedger');
const { isValidDateOnly } = require('../utils/dateFilters');
const { normalizeStateCode } = require('../utils/gst');


const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;

function serializeParty(party) {
  if (!party) return party;
  const value = typeof party.toObject === 'function' ? party.toObject() : { ...party };
  delete value.bankAccountNumberEncrypted;
  return value;
}

function prepareBankDetails(body = {}) {
  const accountNumber = String(body.bankAccountNumber || '').replace(/\s/g, '');
  const ifsc = String(body.bankIfsc || '').trim().toUpperCase();
  if (!accountNumber) {
    return {
      fields: {
        ...(body.bankAccountHolderName !== undefined ? { bankAccountHolderName: String(body.bankAccountHolderName || '').trim() } : {}),
        ...(body.bankName !== undefined ? { bankName: String(body.bankName || '').trim() } : {}),
        ...(body.bankBranch !== undefined ? { bankBranch: String(body.bankBranch || '').trim() } : {})
      }
    };
  }
  if (!/^\d{6,24}$/.test(accountNumber)) return { error: 'Enter a valid bank account number (6–24 digits).' };
  if (!IFSC_PATTERN.test(ifsc)) return { error: 'Enter a valid IFSC before saving bank account details.' };

  try {
    let proof = null;
    if (body.bankVerificationToken) {
      try {
        const decoded = jwt.verify(String(body.bankVerificationToken), process.env.JWT_SECRET);
        if (decoded?.purpose === 'iris-bank-account-verification' &&
            decoded.accountFingerprint === accountFingerprint(accountNumber, ifsc)) {
          proof = decoded;
        }
      } catch {
        proof = null;
      }
    }

    return {
      fields: {
        bankAccountHolderName: String(body.bankAccountHolderName || '').trim(),
        bankAccountNumberEncrypted: encryptBankAccountNumber(accountNumber),
        bankAccountNumberLast4: accountNumber.slice(-4),
        bankIfsc: ifsc,
        bankName: String(body.bankName || proof?.bankName || '').trim(),
        bankBranch: String(body.bankBranch || proof?.branch || '').trim(),
        bankVerificationStatus: proof ? (proof.verified === true ? 'verified' : 'failed') : 'pending',
        bankVerifiedAccountName: proof?.accountHolderName || '',
        bankVerificationReference: proof?.reference || '',
        bankVerificationMessage: proof?.message || 'Bank account details saved but not verified.',
        bankVerificationSource: proof ? 'IRIS Peridot' : '',
        bankVerifiedAt: proof?.verified === true && proof.checkedAt ? new Date(proof.checkedAt) : undefined
      }
    };
  } catch (error) {
    return { error: 'Bank account encryption is not configured. Set BANK_DETAILS_ENCRYPTION_KEY on the API server before saving bank account details.', statusCode: 503 };
  }
}

function companyFilter(req) {
  if (req.companyKey === 'nsb-industrial-solutions') return { companyKey: 'nsb-industrial-solutions' };
  return { $or: [{ companyKey: 'sk-packaging' }, { companyKey: { $exists: false } }] };
}

function transactionUnavailable(error) {
  return error?.code === 20 ||
    /Transaction numbers are only allowed|replica set member or mongos|does not support transactions/i.test(error?.message || '');
}

async function auditPartyChange(req, action, party, summary, metadata = {}) {
  await writeAuditLog(req, {
    action,
    entityType: 'Party',
    entityId: party._id,
    entityLabel: party.name,
    summary,
    metadata
  });
}

exports.getParties = async (req, res) => {
  try {
    const requestedType = String(req.query.type || 'all').toLowerCase();
    const typeFilter = requestedType === 'customer'
      ? { type: { $in: ['Customer', 'Both'] } }
      : requestedType === 'supplier'
        ? { type: { $in: ['Supplier', 'Both'] } }
        : requestedType === 'job_worker'
          ? { $or: [{ isJobWorker: true }, { type: 'Job Worker' }] }
          : {};
    const scope = companyFilter(req);
    const partyFilter = requestedType === 'job_worker'
      ? { isActive: { $ne: false }, $and: [scope, { $or: [{ isJobWorker: true }, { type: 'Job Worker' }] }] }
      : { isActive: { $ne: false }, ...typeFilter, ...scope };
    const parties = await Party.find(partyFilter).sort({ name: 1 }).lean();
    return res.json(parties.map(serializeParty));
  } catch (error) {
    console.error('[PARTIES] List failed:', error.message);
    return res.status(500).json({ message: 'Unable to load parties.' });
  }
};

exports.createParty = async (req, res) => {
  const { name, type, isJobWorker = false, phone = '', email = '', gstin = '', legalName = '', tradeName = '', registeredAddress = '', pincode = '', city = '', stateName = '', registrationStatus = '', stateCode = '', openingBalance = 0 } = req.body || {};
  const bankDetails = prepareBankDetails(req.body || {});
  if (bankDetails.error) return res.status(bankDetails.statusCode || 400).json({ message: bankDetails.error });
  const balance = Number(openingBalance);
  if (typeof name !== 'string' || name.trim().length < 2 ||
      (!['Customer', 'Supplier', 'Both', 'Job Worker'].includes(type)) || typeof isJobWorker !== 'boolean' ||
      (stateCode && !normalizeStateCode(stateCode)) ||
      (gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(String(gstin).toUpperCase())) ||
      (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) ||
      (pincode && !/^[0-9]{6}$/.test(pincode)) || !Number.isFinite(balance)) {
    return res.status(400).json({ message: 'Enter a party name, valid party type and finite opening balance.' });
  }

  try {
    const duplicate = await Party.findOne({ ...companyFilter(req), isActive: { $ne: false }, name: new RegExp('^' + name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i') });
    if (duplicate) return res.status(409).json({ message: 'A party with this name already exists.' });

    const newParty = new Party({
      companyKey: req.companyKey || 'sk-packaging',
      name: name.trim(),
      type,
      isJobWorker: isJobWorker || type === 'Job Worker',
      phone: typeof phone === 'string' ? phone.trim() : '',
      email: typeof email === 'string' ? email.trim().toLowerCase() : '',
      gstin: gstin ? String(gstin).trim().toUpperCase() : undefined,
      legalName: typeof legalName === 'string' ? legalName.trim() : '',
      tradeName: typeof tradeName === 'string' ? tradeName.trim() : '',
      registeredAddress: typeof registeredAddress === 'string' ? registeredAddress.trim() : '',
      pincode: typeof pincode === 'string' ? pincode.trim() : '',
      stateName: typeof stateName === 'string' ? stateName.trim() : '',
      registrationStatus: typeof registrationStatus === 'string' ? registrationStatus.trim() : '',
      city: typeof city === 'string' ? city.trim() : '',
      ...(stateCode ? { stateCode: normalizeStateCode(stateCode) } : {}),
      ...(bankDetails.fields || {}),
      balance,
      ledger: balance !== 0 ? [{
        type: 'Opening Balance',
        ref: 'OPENING',
        debit: balance > 0 ? balance : 0,
        credit: balance < 0 ? Math.abs(balance) : 0,
        balance
      }] : []
    });

    await newParty.save();
    await auditPartyChange(req, 'party.created', newParty, 'Party created: ' + newParty.name, { type, openingBalance: balance });
    return res.status(201).json(serializeParty(newParty));
  } catch (error) {
    console.error('[PARTIES] Create failed:', error.message);
    return res.status(400).json({ message: 'Unable to create party.' });
  }
};

exports.updateParty = async (req, res) => {
  const { name, phone, email, gstin, legalName, tradeName, registeredAddress, pincode, city, stateName, registrationStatus, type, isJobWorker, stateCode } = req.body || {};
  const bankDetails = prepareBankDetails(req.body || {});
  if (bankDetails.error) return res.status(bankDetails.statusCode || 400).json({ message: bankDetails.error });
  if (name !== undefined && (typeof name !== 'string' || name.trim().length < 2)) {
    return res.status(400).json({ message: 'Party name must contain at least 2 characters.' });
  }
  if (phone !== undefined && typeof phone !== 'string') return res.status(400).json({ message: 'Phone must be text.' });
  if (city !== undefined && typeof city !== 'string') return res.status(400).json({ message: 'City must be text.' });
  if (email !== undefined && email !== '' && (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return res.status(400).json({ message: 'Enter a valid email address.' });
  if (gstin !== undefined && gstin !== '' && (typeof gstin !== 'string' || !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin.trim().toUpperCase()))) return res.status(400).json({ message: 'Enter a valid 15-character GSTIN format.' });
  if (pincode !== undefined && pincode !== '' && (typeof pincode !== 'string' || !/^[0-9]{6}$/.test(pincode))) return res.status(400).json({ message: 'PIN code must contain 6 digits.' });
  for (const [field, value] of Object.entries({ legalName, tradeName, registeredAddress, pincode, stateName, registrationStatus })) if (value !== undefined && typeof value !== 'string') return res.status(400).json({ message: field + ' must be text.' });
  if (stateCode !== undefined && stateCode !== '' && !normalizeStateCode(stateCode)) return res.status(400).json({ message: 'Enter a valid two-digit GST state code.' });
  if (isJobWorker !== undefined && typeof isJobWorker !== 'boolean') return res.status(400).json({ message: 'Job-worker flag must be true or false.' });
  if (type !== undefined && !['Customer', 'Supplier', 'Both', 'Job Worker'].includes(type)) {
    return res.status(400).json({ message: 'Invalid party type.' });
  }

  try {
    const party = await Party.findOne({ _id: req.params.id, ...companyFilter(req) });
    if (!party) return res.status(404).json({ message: 'Party not found.' });
    const before = { name: party.name, type: party.type, isJobWorker: party.isJobWorker, phone: party.phone, email: party.email, gstin: party.gstin, legalName: party.legalName, tradeName: party.tradeName, registeredAddress: party.registeredAddress, pincode: party.pincode, city: party.city, stateName: party.stateName, registrationStatus: party.registrationStatus, stateCode: party.stateCode, bankIfsc: party.bankIfsc, bankAccountNumberLast4: party.bankAccountNumberLast4, bankVerificationStatus: party.bankVerificationStatus };
    if (name !== undefined) party.name = name.trim();
    if (phone !== undefined) party.phone = phone.trim();
    if (city !== undefined) party.city = city.trim();
    if (email !== undefined) party.email = email.trim().toLowerCase();
    if (gstin !== undefined) party.gstin = gstin ? gstin.trim().toUpperCase() : undefined;
    if (legalName !== undefined) party.legalName = legalName.trim();
    if (tradeName !== undefined) party.tradeName = tradeName.trim();
    if (registeredAddress !== undefined) party.registeredAddress = registeredAddress.trim();
    if (pincode !== undefined) party.pincode = pincode.trim();
    if (stateName !== undefined) party.stateName = stateName.trim();
    if (registrationStatus !== undefined) party.registrationStatus = registrationStatus.trim();
    if (stateCode !== undefined) party.stateCode = stateCode ? normalizeStateCode(stateCode) : undefined;
    if (!bankDetails.fields && req.body?.bankIfsc && String(req.body.bankIfsc).trim().toUpperCase() !== String(party.bankIfsc || '').toUpperCase()) {
      return res.status(400).json({ message: 'Re-enter the bank account number when changing IFSC so the new account can be verified.' });
    }
    if (bankDetails.fields) Object.assign(party, bankDetails.fields);
    if (type !== undefined && type !== party.type && party.ledger.some((entry) => entry.type !== 'Opening Balance')) {
      return res.status(409).json({ message: 'Party type cannot be changed after financial transactions have been recorded.' });
    }
    if (type !== undefined) party.type = type;
    if (isJobWorker !== undefined) party.isJobWorker = isJobWorker || type === 'Job Worker';
    if (type === 'Job Worker') party.isJobWorker = true;
    await party.save();
    await auditPartyChange(req, 'party.updated', party, 'Party details updated: ' + party.name, { before, after: { name: party.name, type: party.type, isJobWorker: party.isJobWorker, phone: party.phone, email: party.email, gstin: party.gstin, legalName: party.legalName, tradeName: party.tradeName, registeredAddress: party.registeredAddress, pincode: party.pincode, city: party.city, stateName: party.stateName, registrationStatus: party.registrationStatus, stateCode: party.stateCode } });
    return res.json(serializeParty(party));
  } catch (error) {
    console.error('[PARTIES] Update failed:', error.message);
    return res.status(400).json({ message: 'Unable to update party details.' });
  }
};


exports.getBankDetails = async (req, res) => {
  try {
    const party = await Party.findOne({ _id: req.params.id, ...companyFilter(req) }).select('+bankAccountNumberEncrypted').lean();
    if (!party || party.isActive === false) return res.status(404).json({ message: 'Active party not found.' });
    if (!party.bankAccountNumberEncrypted) return res.status(404).json({ message: 'No bank account is saved for this party.' });
    const accountNumber = decryptBankAccountNumber(party.bankAccountNumberEncrypted);
    return res.json({
      bankDetails: {
        accountNumber,
        accountHolderName: party.bankAccountHolderName || '',
        bankName: party.bankName || '',
        ifsc: party.bankIfsc || '',
        branch: party.bankBranch || '',
        verificationStatus: party.bankVerificationStatus || 'not_verified'
      }
    });
  } catch (error) {
    console.error('[PARTIES] Bank details reveal failed:', error.message);
    return res.status(503).json({ message: 'Unable to decrypt bank details. Check BANK_DETAILS_ENCRYPTION_KEY on the API server.' });
  }
};

exports.getArchivedParties = async (req, res) => {
  if (req.user?.role !== 'admin') return res.status(403).json({ message: 'Administrator access required.' });
  try {
    const parties = await Party.find({ isActive: false, ...companyFilter(req) }).sort({ updatedAt: -1 }).lean();
    return res.json({ parties: parties.map(serializeParty) });
  } catch (error) {
    console.error('[PARTIES] Archived list failed:', error.message);
    return res.status(500).json({ message: 'Unable to load archived parties.' });
  }
};

exports.restoreParty = async (req, res) => {
  const session = await mongoose.startSession();
  try {
    let restoredParty;
    await session.withTransaction(async () => {
      const party = await Party.findOne({ _id: req.params.id, ...companyFilter(req) }).session(session);
      if (!party || party.isActive !== false) {
        throw Object.assign(new Error('Archived party not found.'), { statusCode: 404 });
      }
      const duplicate = await Party.findOne({
        ...companyFilter(req),
        _id: { $ne: party._id },
        isActive: { $ne: false },
        name: party.name
      }).collation({ locale: 'en', strength: 2 }).session(session);
      if (duplicate) {
        throw Object.assign(new Error('Another active party already uses this name. Rename that party before restoring.'), { statusCode: 409 });
      }
      party.isActive = true;
      await party.save({ session });
      await writeAuditLog(req, {
        action: 'party.restored',
        entityType: 'Party',
        entityId: party._id,
        entityLabel: party.name,
        summary: 'Party restored: ' + party.name,
        metadata: { type: party.type, balance: party.balance, retainedLedgerEntries: party.ledger.length }
      }, session);
      restoredParty = party;
    });
    return res.json({ message: 'Party restored successfully.', party: serializeParty(restoredParty) });
  } catch (error) {
    console.error('[PARTIES] Restore failed:', error.message);
    if (transactionUnavailable(error)) return res.status(503).json({ message: 'Party restore requires MongoDB transaction support. Configure MONGODB_URI to a replica set (MongoDB Atlas is recommended), then retry.' });
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Unable to restore party.' });
  } finally {
    await session.endSession();
  }
};

exports.deleteParty = async (req, res) => {
  const session = await mongoose.startSession();
  try {
    let archivedParty;
    await session.withTransaction(async () => {
      const party = await Party.findOne({ _id: req.params.id, ...companyFilter(req) }).session(session);
      if (!party || party.isActive === false) {
        throw Object.assign(new Error('Active party not found.'), { statusCode: 404 });
      }
      if (Math.abs(Number(party.balance || 0)) > 0.005) {
        throw Object.assign(new Error('Cannot archive this party while its outstanding balance is not settled. Settle the balance to ₹0 first.'), { statusCode: 409 });
      }
      const unpaidInvoice = await Invoice.findOne({
        customerId: party._id,
        balanceDue: { $gt: 0.005 },
        status: { $ne: 'Cancelled' }
      }).session(session);
      if (unpaidInvoice) {
        throw Object.assign(new Error('Cannot archive this party while invoice ' + unpaidInvoice.invoiceNumber + ' has an outstanding balance.'), { statusCode: 409 });
      }

      party.isActive = false;
      await party.save({ session });
      await writeAuditLog(req, {
        action: 'party.archived',
        entityType: 'Party',
        entityId: party._id,
        entityLabel: party.name,
        summary: 'Party archived: ' + party.name,
        metadata: { type: party.type, balance: party.balance, retainedLedgerEntries: party.ledger.length }
      }, session);
      archivedParty = party;
    });
    return res.json({ message: 'Party archived successfully. Historical transactions and linked records have been retained.', party: serializeParty(archivedParty) });
  } catch (error) {
    console.error('[PARTIES] Archive failed:', error.message);
    if (transactionUnavailable(error)) return res.status(503).json({ message: 'Party archive requires MongoDB transaction support. Configure MONGODB_URI to a replica set (MongoDB Atlas is recommended), then retry.' });
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Unable to archive party.' });
  } finally {
    await session.endSession();
  }
};

exports.recordPurchaseBill = async (req, res) => {
  const invoiceReference = typeof req.body?.invoiceReference === 'string' ? req.body.invoiceReference.trim() : '';
  const amount = Number(req.body?.amount);
  const rawDate = req.body?.date;
  if (!invoiceReference || invoiceReference.length > 120 ||
      !Number.isFinite(amount) || amount <= 0 || !isValidDateOnly(rawDate)) {
    return res.status(400).json({ message: 'Enter a supplier invoice reference, valid date and positive total payable amount.' });
  }

  const session = await mongoose.startSession();
  try {
    let updatedParty;
    await session.withTransaction(async () => {
      const party = await Party.findOne({ _id: req.params.id, ...companyFilter(req) }).session(session);
      if (!party || party.isActive === false) {
        throw Object.assign(new Error('Active supplier not found.'), { statusCode: 404 });
      }
      if (!['Supplier', 'Both'].includes(party.type)) {
        throw Object.assign(new Error('Purchase bills can only be recorded against a supplier.'), { statusCode: 400 });
      }
      const normalizedReference = invoiceReference.toLowerCase();
      if (party.ledger.some((entry) =>
        entry.type === 'Purchase Bill' && String(entry.ref || '').trim().toLowerCase() === normalizedReference
      )) {
        throw Object.assign(new Error('This supplier invoice reference has already been recorded.'), { statusCode: 409 });
      }

      const billAmount = Number(amount.toFixed(2));
      party.ledger.push({
        date: new Date(rawDate + 'T00:00:00+05:30'),
        type: 'Purchase Bill',
        ref: invoiceReference,
        debit: 0,
        credit: billAmount,
        balance: 0
      });
      party.balance = recalculatePartyLedger(party.ledger);
      await party.save({ session });
      await writeAuditLog(req, {
        action: 'supplier.purchase_bill_recorded',
        entityType: 'Party',
        entityId: party._id,
        entityLabel: party.name,
        summary: 'Supplier purchase bill recorded for ' + party.name + ': ' + invoiceReference,
        metadata: { invoiceReference, amount: billAmount, billDate: rawDate, resultingBalance: party.balance }
      }, session);
      updatedParty = party;
    });
    return res.status(201).json({ message: 'Supplier purchase bill recorded in the party ledger.', party: serializeParty(updatedParty) });
  } catch (error) {
    console.error('[PARTIES] Purchase bill posting failed:', error.message);
    if (transactionUnavailable(error)) {
      return res.status(503).json({ message: 'Purchase bill posting requires MongoDB transaction support.' });
    }
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Unable to record supplier purchase bill.' });
  } finally {
    await session.endSession();
  }
};

exports.addTransaction = async (req, res) => {
  const { amount: rawAmount, mode, ref = '', direction, date: rawDate, allocations: requestedBillAllocations = [] } = req.body || {};
  const amount = Number(rawAmount);
  if (!Number.isFinite(amount) || amount <= 0 || !['in', 'out'].includes(direction) ||
      typeof mode !== 'string' || !mode.trim() || (ref !== '' && typeof ref !== 'string') || !Array.isArray(requestedBillAllocations)) {
    return res.status(400).json({ message: 'Enter a positive amount, payment mode and valid direction.' });
  }
  if (rawDate !== undefined && !isValidDateOnly(rawDate)) {
    return res.status(400).json({ message: 'Payment date must be a real calendar date in YYYY-MM-DD format.' });
  }
  const paymentDate = rawDate ? new Date(rawDate + 'T00:00:00+05:30') : new Date();

  const session = await mongoose.startSession();
  try {
    let updatedParty;
    await session.withTransaction(async () => {
      const party = await Party.findOne({ _id: req.params.id, ...companyFilter(req) }).session(session);
      if (!party || party.isActive === false) throw Object.assign(new Error('Active party not found.'), { statusCode: 404 });
      const isPaymentIn = direction === 'in';
      if (isPaymentIn && !['Customer', 'Both'].includes(party.type)) {
        throw Object.assign(new Error('Payment received can only be recorded for a customer.'), { statusCode: 400 });
      }
      if (!isPaymentIn && !['Supplier', 'Both'].includes(party.type)) {
        throw Object.assign(new Error('Payment sent can only be recorded for a supplier.'), { statusCode: 400 });
      }
      let supplierBillAllocations = [];
      let unallocatedSupplierAmount = 0;
      if (!isPaymentIn) {
        const billEntries = party.ledger
          .filter((entry) => entry.type === 'Purchase Bill')
          .sort((a, b) => new Date(a.date || 0) - new Date(b.date || 0) || String(a._id).localeCompare(String(b._id)));
        const billById = new Map(billEntries.map((entry) => [String(entry._id), entry]));
        const alreadyAllocated = new Map();
        for (const entry of party.ledger) {
          if (entry.type !== 'Payment Sent') continue;
          for (const allocation of entry.allocations || []) {
            const key = String(allocation.billEntryId);
            alreadyAllocated.set(key, Number(((alreadyAllocated.get(key) || 0) + Number(allocation.amount || 0)).toFixed(2)));
          }
        }
        const remainingByBill = new Map(billEntries.map((bill) => [
          String(bill._id),
          Math.max(0, Number((Number(bill.credit || 0) - (alreadyAllocated.get(String(bill._id)) || 0)).toFixed(2)))
        ]));
        if (requestedBillAllocations.length) {
          const seen = new Set();
          for (const item of requestedBillAllocations) {
            const billId = String(item?.billEntryId || '');
            const allocationAmount = Number(item?.amount);
            if (!mongoose.isValidObjectId(billId) || !Number.isFinite(allocationAmount) || allocationAmount <= 0 || seen.has(billId)) {
              throw Object.assign(new Error('Supplier bill allocations contain an invalid or duplicate bill/amount.'), { statusCode: 400 });
            }
            const bill = billById.get(billId);
            const outstanding = remainingByBill.get(billId) || 0;
            if (!bill || allocationAmount > outstanding + 0.005) {
              throw Object.assign(new Error('A selected supplier bill is missing or the allocation exceeds its outstanding balance.'), { statusCode: 409 });
            }
            seen.add(billId);
            supplierBillAllocations.push({ billEntryId: bill._id, amount: Number(allocationAmount.toFixed(2)) });
          }
        } else {
          let remainingPayment = Number(amount.toFixed(2));
          for (const bill of billEntries) {
            if (remainingPayment <= 0.005) break;
            const billId = String(bill._id);
            const outstanding = remainingByBill.get(billId) || 0;
            if (outstanding <= 0.005) continue;
            const allocated = Number(Math.min(remainingPayment, outstanding).toFixed(2));
            supplierBillAllocations.push({ billEntryId: bill._id, amount: allocated });
            remainingPayment = Number((remainingPayment - allocated).toFixed(2));
          }
        }
        const allocatedTotal = Number(supplierBillAllocations.reduce((sum, item) => sum + item.amount, 0).toFixed(2));
        if (allocatedTotal > amount + 0.005) {
          throw Object.assign(new Error('Supplier bill allocations cannot exceed the payment amount.'), { statusCode: 400 });
        }
        unallocatedSupplierAmount = Number((amount - allocatedTotal).toFixed(2));
      }

      const newTxn = {
        date: paymentDate,
        type: isPaymentIn ? 'Payment Received' : 'Payment Sent',
        ref: mode.trim() + (ref.trim() ? ' / ' + ref.trim() : ''),
        debit: isPaymentIn ? 0 : amount,
        credit: isPaymentIn ? amount : 0,
        balance: 0,
        ...(supplierBillAllocations.length ? { allocations: supplierBillAllocations } : {})
      };
      party.ledger.push(newTxn);
      const ledgerEntryId = party.ledger[party.ledger.length - 1]._id;
      const newBalance = recalculatePartyLedger(party.ledger);
      party.balance = newBalance;

      let invoiceAllocations = [];
      let unallocatedAmount = 0;
      if (isPaymentIn) {
        const openInvoices = await Invoice.find({ customerId: party._id, balanceDue: { $gt: 0 }, status: { $ne: 'Cancelled' } })
          .sort({ invoiceDate: 1, createdAt: 1, _id: 1 })
          .session(session);
        const allocation = allocateInvoicePayment(amount, openInvoices.map((invoice) => ({
          invoiceId: String(invoice._id),
          balanceDue: invoice.balanceDue
        })));
        invoiceAllocations = allocation.allocations;
        unallocatedAmount = allocation.unallocatedAmount;
        for (const item of invoiceAllocations) {
          const invoice = openInvoices.find((candidate) => String(candidate._id) === item.invoiceId);
          if (!invoice) throw new Error('Invoice allocation target disappeared during payment posting.');
          invoice.balanceDue = Number((invoice.balanceDue - item.amount).toFixed(2));
          if (invoice.balanceDue <= 0.005) {
            invoice.balanceDue = 0;
            invoice.status = 'Paid';
          } else {
            invoice.status = 'Pending';
          }
          invoice.payments.push({
            date: paymentDate,
            amount: item.amount,
            mode: mode.trim(),
            reference: ref.trim(),
            ledgerEntryId
          });
          await invoice.save({ session });
        }
      }

      await party.save({ session });
      await writeAuditLog(req, {
        action: 'party.payment_recorded',
        entityType: 'Party',
        entityId: party._id,
        entityLabel: party.name,
        summary: newTxn.type + ' recorded for ' + party.name,
        metadata: { amount, mode: mode.trim(), ref: ref.trim(), direction, resultingBalance: newBalance, invoiceAllocations, unallocatedAmount, supplierBillAllocations: supplierBillAllocations.map((item) => ({ billEntryId: String(item.billEntryId), amount: item.amount })), unallocatedSupplierAmount }
      }, session);
      updatedParty = party;
    });
    return res.json(serializeParty(updatedParty));
  } catch (error) {
    console.error('[PARTIES] Payment failed:', error.message);
    return res.status(error.statusCode || 400).json({ message: error.statusCode ? error.message : 'Unable to record payment.' });
  } finally {
    await session.endSession();
  }
};

exports.deleteTransaction = async (req, res) => {
  const session = await mongoose.startSession();
  try {
    let updatedParty;
    await session.withTransaction(async () => {
      const party = await Party.findOne({ _id: req.params.partyId, ...companyFilter(req) }).session(session);
      if (!party) throw Object.assign(new Error('Party not found.'), { statusCode: 404 });
      const txn = party.ledger.id(req.params.txnId);
      if (!txn) throw Object.assign(new Error('Transaction not found.'), { statusCode: 404 });
      if (txn.type === 'Opening Balance') {
        throw Object.assign(new Error('Opening balance entries cannot be deleted.'), { statusCode: 409 });
      }

      if (txn.type === 'Tax Invoice') {
        throw Object.assign(new Error('Invoice ledger entries cannot be deleted directly. Use a dedicated invoice cancellation or credit-note process.'), { statusCode: 409 });
      }

      const removedEntry = { type: txn.type, ref: txn.ref, debit: txn.debit, credit: txn.credit, allocations: (txn.allocations || []).map((item) => ({ billEntryId: String(item.billEntryId), amount: item.amount })) };
      const linkedInvoices = await Invoice.find({ customerId: party._id, 'payments.ledgerEntryId': txn._id }).session(session);
      let reversedInvoiceAllocations = [];
      for (const invoice of linkedInvoices) {
        const matchingPayments = invoice.payments.filter((payment) => String(payment.ledgerEntryId) === String(txn._id));
        const reversedAmount = Number(matchingPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0).toFixed(2));
        invoice.balanceDue = Number((invoice.balanceDue + reversedAmount).toFixed(2));
        invoice.status = invoice.balanceDue <= 0.005 ? 'Paid' : 'Pending';
        invoice.payments = invoice.payments.filter((payment) => String(payment.ledgerEntryId) !== String(txn._id));
        await invoice.save({ session });
        reversedInvoiceAllocations.push({ invoiceNumber: invoice.invoiceNumber, amount: reversedAmount });
      }

      party.ledger.pull({ _id: req.params.txnId });
      party.balance = recalculatePartyLedger(party.ledger);
      await party.save({ session });
      await writeAuditLog(req, {
        action: 'party.transaction_deleted',
        entityType: 'Party',
        entityId: party._id,
        entityLabel: party.name,
        summary: 'Ledger entry deleted for ' + party.name,
        metadata: { removedEntry, reversedInvoiceAllocations, resultingBalance: party.balance }
      }, session);
      updatedParty = party;
    });
    return res.json(updatedParty);
  } catch (error) {
    console.error('[PARTIES] Ledger deletion failed:', error.message);
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Unable to delete ledger entry.' });
  } finally {
    await session.endSession();
  }
};
