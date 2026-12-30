const mongoose = require('mongoose');
const Invoice = require('../models/Invoice.model');
const InwardReceipt = require('../models/InwardReceipt.model');
const Party = require('../models/Party.model');
const { isValidDateOnly, formatDateOnlyLocal } = require('../utils/dateFilters');
const {
  buildPartyStatement,
  aggregatePartyItemSales,
  calculateInwardReceiptValue
} = require('../utils/reportCentre.helpers');

const amount = value => Number(value?.toString?.() ?? value ?? 0);
const companyFilter = req => req.companyKey === 'nsb-industrial-solutions'
  ? { companyKey: 'nsb-industrial-solutions' }
  : { $or: [{ companyKey: 'sk-packaging' }, { companyKey: { $exists: false } }] };

function resolvePeriod(req) {
  const today = formatDateOnlyLocal(new Date());
  const from = req.query.from || today.slice(0, 7) + '-01';
  const to = req.query.to || today;
  if (!isValidDateOnly(from) || !isValidDateOnly(to) || from > to) {
    throw Object.assign(new Error('Choose a valid date range. Use YYYY-MM-DD and keep the start date on or before the end date.'), { statusCode: 400 });
  }
  const start = new Date(from + 'T00:00:00+05:30');
  const endExclusive = new Date(to + 'T00:00:00+05:30');
  endExclusive.setDate(endExclusive.getDate() + 1);
  return { from, to, start, endExclusive, dateFilter: { $gte: start, $lt: endExclusive } };
}

function resolveWorkspace(value) {
  const workspace = String(value || 'all');
  if (!['all', 'regular', 'sk-b-sales'].includes(workspace)) {
    throw Object.assign(new Error('Select a valid sales workspace.'), { statusCode: 400 });
  }
  if (workspace === 'regular') return { $or: [{ workspaceKey: 'regular' }, { workspaceKey: { $exists: false } }] };
  if (workspace === 'sk-b-sales') return { workspaceKey: 'sk-b-sales' };
  return null;
}

function optionalPartyId(value) {
  if (!value) return null;
  if (!mongoose.isValidObjectId(value)) throw Object.assign(new Error('Select a valid party.'), { statusCode: 400 });
  return value;
}

exports.getReportParties = async (req, res) => {
  try {
    const parties = await Party.find({
      ...companyFilter(req),
      isActive: { $ne: false },
      type: { $in: ['Customer', 'Supplier', 'Both'] }
    }).select('name type').sort({ name: 1 }).lean();
    return res.json({ parties });
  } catch (error) {
    console.error('[REPORT CENTRE] Party options failed:', error.message);
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Unable to load report party options.' });
  }
};

exports.getSalesRegister = async (req, res) => {
  try {
    const period = resolvePeriod(req);
    const workspace = resolveWorkspace(req.query.workspace);
    const partyId = optionalPartyId(req.query.partyId);
    const clauses = [
      companyFilter(req),
      { invoiceDate: period.dateFilter },
      { status: { $nin: ['Draft', 'Cancelled'] } }
    ];
    if (workspace) clauses.push(workspace);
    if (partyId) clauses.push({ customerId: partyId });
    const invoices = await Invoice.find({ $and: clauses })
      .populate('customerId', 'name')
      .sort({ invoiceDate: -1, createdAt: -1 })
      .limit(5000)
      .lean();

    const rows = invoices.map(invoice => {
      const tax = amount(invoice.cgstAmount) + amount(invoice.sgstAmount) + amount(invoice.igstAmount);
      const paid = Math.max(0, amount(invoice.grandTotal) - amount(invoice.balanceDue));
      return {
        date: invoice.invoiceDate,
        invoiceNumber: invoice.invoiceNumber,
        partyName: invoice.customerId?.name || 'Unknown customer',
        workspace: invoice.workspaceKey === 'sk-b-sales' ? 'SK B Sales' : 'Regular',
        items: (invoice.items || []).map(item => item.itemName || 'Item').join(', '),
        taxableValue: amount(invoice.subTotal),
        gst: Number(tax.toFixed(2)),
        invoiceTotal: amount(invoice.grandTotal),
        received: Number(paid.toFixed(2)),
        balance: amount(invoice.balanceDue),
        status: invoice.status
      };
    });
    const sum = key => Number(rows.reduce((total, row) => total + row[key], 0).toFixed(2));
    return res.json({
      period: { from: period.from, to: period.to },
      rows,
      summary: {
        invoiceCount: rows.length,
        taxableSales: sum('taxableValue'),
        gst: sum('gst'),
        invoiceTotal: sum('invoiceTotal'),
        received: sum('received'),
        balance: sum('balance')
      },
      notes: ['Sales values use issued invoices and exclude drafts and cancelled invoices.', 'Taxable sales exclude GST; invoice total includes GST.']
    });
  } catch (error) {
    console.error('[REPORT CENTRE] Sales register failed:', error.message);
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Unable to generate sales register.' });
  }
};

exports.getPurchaseRegister = async (req, res) => {
  try {
    const period = resolvePeriod(req);
    const partyId = optionalPartyId(req.query.partyId);
    const receiptFilter = {
      $and: [
        companyFilter(req),
        { receiptDate: period.dateFilter },
        { status: 'posted' },
        ...(partyId ? [{ supplierId: partyId }] : [])
      ]
    };
    const partyFilter = {
      $and: [
        companyFilter(req),
        { isActive: { $ne: false }, type: { $in: ['Supplier', 'Both'] } },
        ...(partyId ? [{ _id: partyId }] : [])
      ]
    };
    const [receipts, suppliers] = await Promise.all([
      InwardReceipt.find(receiptFilter).populate('supplierId', 'name').sort({ receiptDate: -1 }).limit(5000).lean(),
      Party.find(partyFilter).select('name ledger').lean()
    ]);

    const inwardRows = receipts.map(receipt => ({
      date: receipt.receiptDate,
      sourceType: 'Posted stock inward',
      supplierName: receipt.supplierId?.name || 'Unknown supplier',
      reference: receipt.invoiceReference || receipt.receiptNumber,
      receiptNumber: receipt.receiptNumber,
      detail: (receipt.lines || []).map(line =>
        line.reelWidthInches + ' in · BF ' + line.bf + ' · ' + line.gsm + ' GSM · ' + line.quality
      ).join('; '),
      reels: (receipt.lines || []).reduce((sum, line) => sum + Number(line.reelCount || 0), 0),
      weightKg: Number((receipt.lines || []).reduce((sum, line) => sum + amount(line.totalWeightKg), 0).toFixed(3)),
      amount: calculateInwardReceiptValue(receipt),
      status: receipt.status
    }));
    const billRows = [];
    for (const supplier of suppliers) {
      for (const entry of supplier.ledger || []) {
        const date = new Date(entry.date || 0);
        if (entry.type !== 'Purchase Bill' || date < period.start || date >= period.endExclusive) continue;
        billRows.push({
          date: entry.date,
          sourceType: 'Supplier bill',
          supplierName: supplier.name,
          reference: entry.ref || '',
          receiptNumber: '',
          detail: 'Supplier bill recorded in Party Master',
          reels: '',
          weightKg: '',
          amount: amount(entry.credit),
          status: 'recorded'
        });
      }
    }
    const rows = [...inwardRows, ...billRows].sort((a, b) => new Date(b.date) - new Date(a.date));
    return res.json({
      period: { from: period.from, to: period.to },
      rows,
      summary: {
        postedInwardCount: inwardRows.length,
        inwardValue: Number(inwardRows.reduce((sum, row) => sum + row.amount, 0).toFixed(2)),
        supplierBillCount: billRows.length,
        supplierBillValue: Number(billRows.reduce((sum, row) => sum + row.amount, 0).toFixed(2))
      },
      notes: [
        'Posted stock inward is valued from recorded reel weight × rate, plus freight and other charges.',
        'Supplier bills are amounts entered separately in Party Master > Purchase Bill. They are shown alongside inward receipts for reconciliation, not added to stock-inward value; the same supplier invoice may appear in both sources.',
        'Draft and cancelled inward receipts are excluded.'
      ]
    });
  } catch (error) {
    console.error('[REPORT CENTRE] Purchase register failed:', error.message);
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Unable to generate purchase register.' });
  }
};

exports.getPartyStatement = async (req, res) => {
  try {
    const period = resolvePeriod(req);
    const partyId = optionalPartyId(req.query.partyId);
    if (!partyId) return res.status(400).json({ message: 'Select a party to generate its statement.' });
    const party = await Party.findOne({ _id: partyId, ...companyFilter(req) }).lean();
    if (!party) return res.status(404).json({ message: 'Party was not found in this company.' });
    const statement = buildPartyStatement(party.ledger || [], period.start, period.endExclusive);
    return res.json({
      period: { from: period.from, to: period.to },
      party: { id: String(party._id), name: party.name, type: party.type },
      summary: {
        openingBalance: statement.openingBalance,
        debitTotal: statement.debitTotal,
        creditTotal: statement.creditTotal,
        closingBalance: statement.closingBalance
      },
      rows: statement.entries,
      note: 'Balances use the Party Master ledger convention: debit increases the balance and credit reduces it. Positive balances represent a debit balance; supplier balances may be negative.'
    });
  } catch (error) {
    console.error('[REPORT CENTRE] Party statement failed:', error.message);
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Unable to generate party statement.' });
  }
};

exports.getPartyItemSales = async (req, res) => {
  try {
    const period = resolvePeriod(req);
    const workspace = resolveWorkspace(req.query.workspace);
    const partyId = optionalPartyId(req.query.partyId);
    const clauses = [
      companyFilter(req),
      { invoiceDate: period.dateFilter },
      { status: { $nin: ['Draft', 'Cancelled'] } }
    ];
    if (workspace) clauses.push(workspace);
    if (partyId) clauses.push({ customerId: partyId });
    const invoices = await Invoice.find({ $and: clauses })
      .populate('customerId', 'name')
      .select('invoiceNumber invoiceDate customerId items')
      .sort({ invoiceDate: -1 })
      .limit(5000)
      .lean();
    const rows = aggregatePartyItemSales(invoices);
    return res.json({
      period: { from: period.from, to: period.to },
      rows,
      summary: {
        partyCount: new Set(rows.map(row => row.partyId)).size,
        itemCount: new Set(rows.map(row => row.itemName.toLowerCase())).size,
        quantitySold: Number(rows.reduce((sum, row) => sum + row.quantity, 0).toFixed(3)),
        taxableSales: Number(rows.reduce((sum, row) => sum + row.taxableSales, 0).toFixed(2))
      },
      note: 'Party-wise item sales are grouped from issued invoice line items. Sales amount is taxable value excluding GST.'
    });
  } catch (error) {
    console.error('[REPORT CENTRE] Party-wise item sales failed:', error.message);
    return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Unable to generate party-wise item sales.' });
  }
};
