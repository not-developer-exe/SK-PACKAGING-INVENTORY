const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'integration-test-secret-that-is-long-enough';
process.env.GST_STATE_CODE = process.env.GST_STATE_CODE || '23';
if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI must point to a MongoDB replica set');

const mongoose = require('mongoose');
const { app } = require('../../src/server');
const User = require('../../src/models/User.model');
const Party = require('../../src/models/Party.model');
const Expense = require('../../src/models/Expense.model');
const ScrapSale = require('../../src/models/ScrapSale.model');
const AuditLog = require('../../src/models/AuditLog.model');
const writeAuditLog = require('../../src/utils/writeAuditLog');
const Invoice = require('../../src/models/Invoice.model');
const Dispatch = require('../../src/models/Dispatch.model');
const ReelUnit = require('../../src/models/ReelUnit.model');
const TukdeUnit = require('../../src/models/TukdeUnit.model');
const ProductionRun = require('../../src/models/ProductionRun.model');
const CorrugatedSheet = require('../../src/models/CorrugatedSheet.model');
const FacingMaterialBatch = require('../../src/models/FacingMaterialBatch.model');
const ProductSpecification = require('../../src/models/ProductSpecification.model');
const PastingRun = require('../../src/models/PastingRun.model');
const DieCutRun = require('../../src/models/DieCutRun.model');
const CutSheetBatch = require('../../src/models/CutSheetBatch.model');
const PrintedSheetBatch = require('../../src/models/PrintedSheetBatch.model');
const FinishedBox = require('../../src/models/FinishedBox.model');
const BoxProductionBatch = require('../../src/models/BoxProductionBatch.model');
const StockMovement = require('../../src/models/StockMovement.model');
const StockReconciliation = require('../../src/models/StockReconciliation.model');
const connectDB = require('../../src/config/db');

let server;
let baseUrl;
let adminCookie;
let accountantCookie;
let party;

async function login(email, password) {
  const response = await fetch(baseUrl + '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  assert.equal(response.status, 200);
  return response.headers.get('set-cookie').split(';')[0];
}

async function api(path, { method = 'GET', cookie = adminCookie, body } = {}) {
  const response = await fetch(baseUrl + path, {
    method,
    headers: {
      cookie,
      ...(body ? { 'content-type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const payload = await response.json();
  return { status: response.status, data: payload };
}

before(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.db.dropDatabase();
  await User.create([
    { name: 'Integration Admin', email: 'official.additya.singh@gmail.com', password: 'AdminPassword-12345', role: 'admin', isActive: true },
    { name: 'Integration Accountant', email: 'accountant@test.local', password: 'AccountantPassword-12345', role: 'accountant', isActive: true }
  ]);
  party = await Party.create({ name: 'Original Party', type: 'Customer', city: 'Gwalior', stateCode: '23' });
  server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  baseUrl = 'http://127.0.0.1:' + server.address().port;
  adminCookie = await login('official.additya.singh@gmail.com', 'AdminPassword-12345');
  accountantCookie = await login('accountant@test.local', 'AccountantPassword-12345');
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  await mongoose.disconnect();
});

test('serverless connection helper reuses an already-open connection without account synchronisation', async () => {
  const existingConnection = mongoose.connection;
  const reusedConnection = await connectDB({ syncAccounts: false });
  assert.equal(reusedConnection, existingConnection);
  assert.equal(mongoose.connection.readyState, 1);
});

test('audit log accepts every supported ERP user role', async () => {
  const actors = [
    await User.findOne({ role: 'admin' }),
    await User.findOne({ role: 'accountant' }),
    await User.create({ name: 'Manager Audit Test', email: 'manager-audit@test.local', password: 'ManagerPassword-12345', role: 'manager', isActive: true }),
    await User.create({ name: 'Office Staff Audit Test', email: 'office-audit@test.local', password: 'OfficePassword-12345', role: 'office_staff', isActive: true }),
    await User.create({ name: 'Worker Audit Test', email: 'worker-audit@test.local', password: 'WorkerPassword-12345', role: 'worker', isActive: true })
  ];

  for (const actor of actors) {
    assert.ok(actor, 'Expected a test actor for each supported role');
    const entry = await writeAuditLog(
      { companyKey: 'sk-packaging', user: actor },
      {
        action: 'integration.role_audit.created',
        entityType: 'FactoryJob',
        entityId: new mongoose.Types.ObjectId(),
        entityLabel: actor.role + ' role test',
        summary: 'Confirm audit logs accept the supported ' + actor.role + ' role.',
        metadata: { role: actor.role }
      }
    );
    assert.ok(entry, 'Audit event should be saved for ' + actor.role);
    assert.equal(entry.actorRole, actor.role);
    await AuditLog.deleteOne({ _id: entry._id });
  }
  await User.deleteMany({ email: { $in: ['manager-audit@test.local', 'office-audit@test.local', 'worker-audit@test.local'] } });
});

test('admin console and expense register enforce roles and keep an audit trail', async () => {
  const denied = await api('/api/admin-records/parties', { cookie: accountantCookie });
  assert.equal(denied.status, 403);

  const nsbOnlyParty = await Party.create({ name: 'NSB Private Party', type: 'Customer', companyKey: 'nsb-industrial-solutions' });
  const records = await api('/api/admin-records/parties');
  assert.equal(records.status, 200);
  assert.ok(!records.data.records.some(item => String(item._id) === String(nsbOnlyParty._id)));
  const blockedCrossCompanyEdit = await api('/api/admin-records/parties/' + nsbOnlyParty._id, {
    method: 'PATCH', body: { document: { name: 'Cross Company Edit' }, reason: 'Attempting to edit an NSB party from the S.K console.' }
  });
  assert.equal(blockedCrossCompanyEdit.status, 404);
  assert.equal(records.data.records.length, 1);
  assert.deepEqual(records.data.editableFields, ['name', 'type', 'phone', 'city']);
  assert.equal(records.data.readOnly, false);
  const document = records.data.records[0];
  document.name = 'Corrected Party Name';
  document.city = 'Indore';

  const changed = await api('/api/admin-records/parties/' + party._id, {
    method: 'PATCH',
    body: { document, reason: 'Correcting the party master details after verification.' }
  });
  assert.equal(changed.status, 200);
  assert.ok(changed.data.changedFields.includes('city'));
  assert.ok(changed.data.changedFields.includes('name'));
  assert.equal((await Party.findById(party._id)).name, 'Corrected Party Name');

  const unsafePartyEdit = await api('/api/admin-records/parties/' + party._id, {
    method: 'PATCH',
    body: {
      document: { ...changed.data.record, balance: 9999, ledger: [{ type: 'Payment Received', debit: 0, credit: 9999, balance: -9999 }] },
      reason: 'Attempting to alter protected party accounting fields.'
    }
  });
  assert.equal(unsafePartyEdit.status, 403);
  const unchangedParty = await Party.findById(party._id);
  assert.equal(unchangedParty.balance, 0);
  assert.equal(unchangedParty.ledger.length, 0);

  const auditedParty = await api('/api/parties', {
    method: 'POST',
    body: { name: 'Audit Trail Supplier', type: 'Supplier', phone: '9999999999', city: 'Gwalior' }
  });
  assert.equal(auditedParty.status, 201);
  const partyUpdate = await api('/api/parties/' + auditedParty.data._id, {
    method: 'PATCH',
    body: { city: 'Indore' }
  });
  assert.equal(partyUpdate.status, 200);
  const partyArchive = await api('/api/parties/' + auditedParty.data._id, { method: 'DELETE' });
  assert.equal(partyArchive.status, 200);
  const partyAuditActions = await AuditLog.find({
    entityType: 'Party',
    entityId: auditedParty.data._id,
    action: { $in: ['party.created', 'party.updated', 'party.archived'] }
  }).lean();
  assert.deepEqual(new Set(partyAuditActions.map(item => item.action)), new Set(['party.created', 'party.updated', 'party.archived']));

  const historicalParty = await Party.create({
    name: 'Settled Historical Party',
    type: 'Both',
    balance: 0,
    ledger: [
      { date: new Date('2026-11-14T00:00:00+05:30'), type: 'Payment Received', ref: 'OLD-RECEIPT', debit: 0, credit: 500, balance: -500 },
      { date: new Date('2026-11-14T00:00:00+05:30'), type: 'Payment Sent', ref: 'OLD-PAYMENT', debit: 500, credit: 0, balance: 0 }
    ]
  });
  const historicalArchive = await api('/api/parties/' + historicalParty._id, { method: 'DELETE' });
  assert.equal(historicalArchive.status, 200);
  const archivedHistoricalParty = await Party.findById(historicalParty._id);
  assert.equal(archivedHistoricalParty.isActive, false);
  assert.equal(archivedHistoricalParty.ledger.length, 2);
  assert.equal(archivedHistoricalParty.balance, 0);
  const historicalCashFlow = await api('/api/reports/financial-health?from=2026-11-01&to=2026-11-30');
  assert.equal(historicalCashFlow.status, 200);
  assert.equal(historicalCashFlow.data.cashFlow.supplierPayments, 500);
  const archivedPartyList = await api('/api/parties/archived');
  assert.equal(archivedPartyList.status, 200);
  assert.ok(archivedPartyList.data.parties.some(item => String(item._id) === String(historicalParty._id)));
  const restoredHistoricalParty = await api('/api/parties/' + historicalParty._id + '/restore', { method: 'PATCH' });
  assert.equal(restoredHistoricalParty.status, 200);
  assert.equal(restoredHistoricalParty.data.party.isActive, true);
  assert.equal((await Party.findById(historicalParty._id)).ledger.length, 2);
  assert.ok(await AuditLog.exists({ action: 'party.restored', entityId: historicalParty._id }));

  const archivedSupplier = await Party.create({ name: 'Archived Inward Supplier', type: 'Supplier' });
  const archivedSupplierDraft = await api('/api/inward', {
    method: 'POST',
    body: {
      supplierId: String(archivedSupplier._id),
      invoiceReference: 'ARCHIVED-SUPPLIER-INV',
      receiptDate: '2026-11-14',
      lines: [{ reelWidthInches: 36, bf: 18, gsm: 140, quality: 'Natural', reelCount: 1, totalWeightKg: 100, ratePerKg: 40 }]
    }
  });
  assert.equal(archivedSupplierDraft.status, 201);
  const archivedSupplierReceiptId = archivedSupplierDraft.data.receipt._id;
  const archiveSupplierResponse = await api('/api/parties/' + archivedSupplier._id, { method: 'DELETE' });
  assert.equal(archiveSupplierResponse.status, 200);
  const blockedArchivedSupplierDraft = await api('/api/inward', {
    method: 'POST',
    body: {
      supplierId: String(archivedSupplier._id),
      invoiceReference: 'ARCHIVED-SUPPLIER-INV-2',
      receiptDate: '2026-11-14',
      lines: [{ reelWidthInches: 36, bf: 18, gsm: 140, quality: 'Natural', reelCount: 1, totalWeightKg: 100, ratePerKg: 40 }]
    }
  });
  assert.equal(blockedArchivedSupplierDraft.status, 400);
  const blockedArchivedSupplierPost = await api('/api/inward/' + archivedSupplierReceiptId + '/post', { method: 'POST' });
  assert.equal(blockedArchivedSupplierPost.status, 409);
  assert.equal(await ReelUnit.countDocuments({ inwardReceiptId: archivedSupplierReceiptId }), 0);
  assert.equal((await require('../../src/models/InwardReceipt.model').findById(archivedSupplierReceiptId)).status, 'draft');

  const supplierBillParty = await Party.create({ name: 'Supplier Bill Ledger Test', type: 'Supplier' });
  const purchaseBill = await api('/api/parties/' + supplierBillParty._id + '/purchase-bill', {
    method: 'POST',
    body: { invoiceReference: 'SUP-BILL-2026-001', amount: 10000.5, date: '2026-11-14' }
  });
  assert.equal(purchaseBill.status, 201);
  assert.equal(purchaseBill.data.party.balance, -10000.5);
  const duplicatePurchaseBill = await api('/api/parties/' + supplierBillParty._id + '/purchase-bill', {
    method: 'POST',
    body: { invoiceReference: 'sup-bill-2026-001', amount: 10000.5, date: '2026-11-14' }
  });
  assert.equal(duplicatePurchaseBill.status, 409);
  const supplierPayment = await api('/api/parties/' + supplierBillParty._id + '/transaction', {
    method: 'POST',
    body: { amount: 4000.5, mode: 'NEFT', ref: 'SUP-UTR-001', direction: 'out', date: '2026-11-14' }
  });
  assert.equal(supplierPayment.status, 200);
  assert.equal(supplierPayment.data.balance, -6000);
  const supplierPaymentEntry = supplierPayment.data.ledger.find((entry) => entry.type === 'Payment Sent');
  const supplierBillEntry = supplierPayment.data.ledger.find((entry) => entry.type === 'Purchase Bill');
  assert.equal(supplierPaymentEntry.allocations.length, 1);
  assert.equal(String(supplierPaymentEntry.allocations[0].billEntryId), String(supplierBillEntry._id));
  assert.equal(supplierPaymentEntry.allocations[0].amount, 4000.5);
  const invalidSupplierAllocation = await api('/api/parties/' + supplierBillParty._id + '/transaction', {
    method: 'POST',
    body: { amount: 7000, mode: 'NEFT', ref: 'SUP-UTR-OVERALLOC', direction: 'out', date: '2026-11-15',
      allocations: [{ billEntryId: String(supplierBillEntry._id), amount: 7000 }] }
  });
  assert.equal(invalidSupplierAllocation.status, 409);
  assert.equal((await Party.findById(supplierBillParty._id)).balance, -6000);
  const supplierFinancials = await api('/api/reports/financial-health?from=2026-11-01&to=2026-11-30');
  assert.equal(supplierFinancials.status, 200);
  assert.equal(supplierFinancials.data.payables.total, 6000);
  assert.equal(supplierFinancials.data.cashFlow.supplierPayments, 4500.5);

  const partyWithUnpaidInvoice = await Party.create({ name: 'Party With Outstanding Invoice', type: 'Customer', balance: 0 });
  await Invoice.create({
    invoiceNumber: 'INV-PARTY-ARCHIVE-BLOCK',
    invoiceDate: new Date('2026-11-14T00:00:00.000Z'),
    customerId: partyWithUnpaidInvoice._id,
    dispatchId: new mongoose.Types.ObjectId(),
    items: [],
    subTotal: 100,
    gstPercent: 0,
    cgstAmount: 0,
    sgstAmount: 0,
    grandTotal: 100,
    balanceDue: 100,
    status: 'Pending'
  });
  const blockedPartyArchive = await api('/api/parties/' + partyWithUnpaidInvoice._id, { method: 'DELETE' });
  assert.equal(blockedPartyArchive.status, 409);
  assert.equal((await Party.findById(partyWithUnpaidInvoice._id)).isActive, true);

  const protectedInvoiceList = await api('/api/admin-records/invoices');
  assert.equal(protectedInvoiceList.status, 200);
  assert.equal(protectedInvoiceList.data.readOnly, true);
  assert.deepEqual(protectedInvoiceList.data.editableFields, []);

  const protectedInvoice = await Invoice.create({
    invoiceNumber: 'INV-ADMIN-PROTECTED',
    invoiceDate: new Date('2026-11-14T00:00:00.000Z'),
    customerId: party._id,
    dispatchId: new mongoose.Types.ObjectId(),
    items: [],
    subTotal: 100,
    gstPercent: 0,
    cgstAmount: 0,
    sgstAmount: 0,
    grandTotal: 100,
    balanceDue: 100,
    status: 'Pending'
  });
  const blockedInvoiceEdit = await api('/api/admin-records/invoices/' + protectedInvoice._id, {
    method: 'PATCH',
    body: { document: { balanceDue: 0 }, reason: 'Must use controlled accounting corrections.' }
  });
  assert.equal(blockedInvoiceEdit.status, 403);
  assert.equal((await Invoice.findById(protectedInvoice._id)).balanceDue, 100);

  const invalidReason = await api('/api/admin-records/parties/' + party._id, {
    method: 'PATCH',
    body: { document, reason: 'fix' }
  });
  assert.equal(invalidReason.status, 400);

  const created = await api('/api/expenses', {
    method: 'POST',
    cookie: accountantCookie,
    body: {
      expenseDate: '2026-11-14',
      category: 'electricity',
      amount: 1200,
      paymentMode: 'bank_transfer',
      vendor: 'Power utility',
      costTreatment: 'operating_expense',
      description: 'Monthly electricity bill'
    }
  });
  assert.equal(created.status, 201);
  const expenseId = created.data.expense._id;

  const badDate = await api('/api/expenses', {
    method: 'POST',
    cookie: accountantCookie,
    body: { expenseDate: '2026-02-30', category: 'rent', amount: 5000, paymentMode: 'cash' }
  });
  assert.equal(badDate.status, 400);

  await Expense.create([
    { expenseDate: new Date('2026-11-14T06:00:00.000Z'), category: 'interest', amount: 200, paymentMode: 'bank_transfer', costTreatment: 'finance_cost', recordedBy: (await User.findOne({ role: 'admin' }))._id },
    { expenseDate: new Date('2026-11-14T06:00:00.000Z'), category: 'freight', amount: 500, paymentMode: 'bank_transfer', costTreatment: 'stock_landed_cost', recordedBy: (await User.findOne({ role: 'admin' }))._id }
  ]);

  const forbiddenEdit = await api('/api/expenses/' + expenseId, {
    method: 'PATCH',
    cookie: accountantCookie,
    body: { amount: 1250 }
  });
  assert.equal(forbiddenEdit.status, 403);

  const updated = await api('/api/expenses/' + expenseId, {
    method: 'PATCH',
    body: { amount: 1250 }
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.expense.amount, 1250);

  const report = await api('/api/reports/profit-loss?from=2026-11-14&to=2026-11-14');
  assert.equal(report.status, 200);
  assert.equal(report.data.summary.operatingExpenses, 1250);
  assert.equal(report.data.summary.financeCosts, 200);
  assert.equal(report.data.summary.stockLandedCosts, 500);

  const forbiddenDelete = await api('/api/expenses/' + expenseId, { method: 'DELETE', cookie: accountantCookie });
  assert.equal(forbiddenDelete.status, 403);
  const deleted = await api('/api/expenses/' + expenseId, { method: 'DELETE' });
  assert.equal(deleted.status, 200);

  const auditRecords = await api('/api/admin-records/auditLogs');
  assert.equal(auditRecords.status, 200);
  assert.ok(auditRecords.data.records.some(item => item.action === 'admin.record_overridden'));
  const filteredAudit = await api('/api/admin-records/auditLogs?action=admin.record_overridden&actorRole=admin&dateFrom=2026-01-01&dateTo=2027-12-31');
  assert.equal(filteredAudit.status, 200);
  assert.ok(filteredAudit.data.records.length > 0);
  assert.ok(filteredAudit.data.records.every(item => item.action === 'admin.record_overridden' && item.actorRole === 'admin'));
  const searchedAudit = await api('/api/admin-records/auditLogs?search=Correcting%20the%20party%20master');
  assert.equal(searchedAudit.status, 200);
  assert.ok(searchedAudit.data.records.some(item => item.action === 'admin.record_overridden'));
  const invalidAuditDate = await api('/api/admin-records/auditLogs?dateFrom=14-11-2026');
  assert.equal(invalidAuditDate.status, 400);
  const auditEdit = await api('/api/admin-records/auditLogs/' + auditRecords.data.records[0]._id, { method: 'PATCH', body: { document: auditRecords.data.records[0], reason: 'Should not be editable in audit history.' } });
  assert.equal(auditEdit.status, 403);

  const actions = await AuditLog.find({ action: { $in: ['admin.record_overridden', 'expense.created', 'expense.updated', 'expense.deleted'] } }).lean();
  assert.ok(actions.some(item => item.action === 'admin.record_overridden'));
  assert.ok(actions.some(item => item.action === 'expense.created'));
  assert.ok(actions.some(item => item.action === 'expense.updated'));
  assert.ok(actions.some(item => item.action === 'expense.deleted'));
});


test('payment allocations reverse atomically and production posting rolls back partial stock deductions', async () => {
  const customer = await Party.create({ name: 'Payment Test Customer', type: 'Customer', balance: 1800, ledger: [
    { type: 'Tax Invoice', ref: 'INV-TEST-1', debit: 1000, credit: 0, balance: 1000 },
    { type: 'Tax Invoice', ref: 'INV-TEST-2', debit: 800, credit: 0, balance: 1800 }
  ] });
  const dispatchId = new mongoose.Types.ObjectId();
  const firstInvoice = await Invoice.create({
    invoiceNumber: 'INV-TEST-1', invoiceDate: new Date('2026-11-01'), customerId: customer._id, dispatchId,
    items: [], subTotal: 1000, gstPercent: 0, cgstAmount: 0, sgstAmount: 0, grandTotal: 1000, balanceDue: 1000, status: 'Pending'
  });
  const secondInvoice = await Invoice.create({
    invoiceNumber: 'INV-TEST-2', invoiceDate: new Date('2026-11-02'), customerId: customer._id, dispatchId: new mongoose.Types.ObjectId(),
    items: [], subTotal: 800, gstPercent: 0, cgstAmount: 0, sgstAmount: 0, grandTotal: 800, balanceDue: 800, status: 'Pending'
  });

  const payment = await api('/api/parties/' + customer._id + '/transaction', {
    method: 'POST',
    body: { amount: 1500, direction: 'in', mode: 'UPI', ref: 'UTR-TEST-01' }
  });
  assert.equal(payment.status, 200);
  assert.equal((await Invoice.findById(firstInvoice._id)).balanceDue, 0);
  assert.equal((await Invoice.findById(secondInvoice._id)).balanceDue, 300);
  const paymentEntry = payment.data.ledger[payment.data.ledger.length - 1];

  const reversed = await api('/api/parties/' + customer._id + '/transaction/' + paymentEntry._id, { method: 'DELETE' });
  assert.equal(reversed.status, 200);
  assert.equal((await Invoice.findById(firstInvoice._id)).balanceDue, 1000);
  assert.equal((await Invoice.findById(secondInvoice._id)).balanceDue, 800);
  assert.equal((await Party.findById(customer._id)).balance, 1800);

  const availableReel = await ReelUnit.create({
    reelCode: 'INT-ROLL-001', reelWidthInches: 24, bf: 18, gsm: 120, quality: 'Natural',
    originalWeightKg: mongoose.Types.Decimal128.fromString('100'),
    remainingWeightKg: mongoose.Types.Decimal128.fromString('100'),
    ratePerKg: mongoose.Types.Decimal128.fromString('50'),
    landedRatePerKg: mongoose.Types.Decimal128.fromString('52'),
    status: 'available'
  });
  const unavailableReel = await ReelUnit.create({
    reelCode: 'INT-ROLL-002', reelWidthInches: 25, bf: 18, gsm: 120, quality: 'Natural',
    originalWeightKg: mongoose.Types.Decimal128.fromString('10'),
    remainingWeightKg: mongoose.Types.Decimal128.fromString('0.5'),
    ratePerKg: mongoose.Types.Decimal128.fromString('50'),
    status: 'partial'
  });

  const failedRun = await api('/api/production', {
    method: 'POST',
    body: {
      shift: 'Day',
      operatorName: 'Integration Test',
      recoverableWasteKg: 1,
      wasteBreakdown: [{ category: 'edge_trim', weightKg: 1 }],
      inputReels: [
        { reelId: String(availableReel._id), reelRole: 'plain_surface', requestedWidthInches: 24, weightConsumedKg: 20 },
        { reelId: String(unavailableReel._id), reelRole: 'flute', requestedWidthInches: 24, weightConsumedKg: 1 }
      ],
      outputSheets: [{ ply: 2, lengthInches: 36, widthInches: 24, sheetCount: 100, totalWeightKg: 10 }]
    }
  });
  assert.equal(failedRun.status, 409);
  const refreshedReel = await ReelUnit.findById(availableReel._id);
  assert.equal(refreshedReel.remainingWeightKg.toString(), '100');
  assert.equal(await ProductionRun.countDocuments(), 0);
  assert.equal(await StockMovement.countDocuments({ referenceId: availableReel._id }), 0);
});


test('configured ADMIN_EMAIL promotes an existing owner login to active admin', async () => {
  const owner = await User.create({
    name: 'Configured Owner',
    email: 'owner@test.local',
    password: 'OwnerPassword-12345',
    role: 'accountant',
    isActive: false
  });
  process.env.ADMIN_EMAIL = 'owner@test.local';
  delete process.env.ADMIN_PASSWORD;
  await mongoose.disconnect();
  await connectDB();
  const promoted = await User.findById(owner._id);
  assert.equal(promoted.role, 'admin');
  assert.equal(promoted.isActive, true);
  process.env.ADMIN_EMAIL = 'official.additya.singh@gmail.com';
});


test('inward posting preserves individual reel weights, landed cost and stock ledger totals', async () => {
  const supplier = await Party.create({ name: 'Inward Integration Supplier', type: 'Supplier' });
  const draft = await api('/api/inward', {
    method: 'POST',
    body: {
      supplierId: String(supplier._id),
      invoiceReference: 'SUP-INV-REELS-001',
      receiptDate: '2026-11-01',
      lines: [{
        reelWidthInches: 36,
        bf: 18,
        gsm: 140,
        quality: 'Natural',
        reelCount: 3,
        totalWeightKg: 450,
        reelWeightsKg: [149, 150, 151],
        ratePerKg: 40,
        freightCharges: 1500,
        otherCharges: 300
      }]
    }
  });
  assert.equal(draft.status, 201);
  assert.deepEqual(draft.data.receipt.lines[0].reelWeightsKg, [149, 150, 151]);
  assert.equal(draft.data.receipt.lines[0].isAggregateWeightOnly, false);

  const mismatch = await api('/api/inward', {
    method: 'POST',
    body: {
      supplierId: String(supplier._id),
      invoiceReference: 'SUP-INV-REELS-BAD',
      receiptDate: '2026-11-14',
      lines: [{
        reelWidthInches: 36, bf: 18, gsm: 140, quality: 'Natural',
        reelCount: 3, totalWeightKg: 450, reelWeightsKg: [149, 150, 150],
        ratePerKg: 40
      }]
    }
  });
  assert.equal(mismatch.status, 400);

  const receiptId = draft.data.receipt._id;
  const posted = await api('/api/inward/' + receiptId + '/post', { method: 'POST' });
  assert.equal(posted.status, 200);
  const reels = await ReelUnit.find({ inwardReceiptId: receiptId }).sort({ reelCode: 1 });
  assert.deepEqual(reels.map(reel => Number(reel.originalWeightKg.toString())), [149, 150, 151]);
  assert.ok(reels.every(reel => Number(reel.landedRatePerKg.toString()) === 44));

  const movement = await StockMovement.findOne({ referenceId: receiptId, movementType: 'inward_receipt' });
  assert.equal(movement.quantityChange, 3);
  assert.equal(Number(movement.weightChangeKg.toString()), 450);
  const liveStock = await api('/api/inventory/reels');
  assert.equal(liveStock.status, 200);
  const receivedSpec = liveStock.data.stock.find(item =>
    item.width === 36 && item.bf === 18 && item.gsm === 140 && item.quality === 'Natural'
  );
  assert.equal(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(receivedSpec.dateAdded)), '2026-11-01');
  const fifoReels = await api('/api/inventory/reels/physical');
  assert.equal(fifoReels.status, 200);
  assert.equal(fifoReels.data.reels[0].reelCode, reels[0].reelCode);

  const duplicatePost = await api('/api/inward/' + receiptId + '/post', { method: 'POST' });
  assert.equal(duplicatePost.status, 409);
  assert.equal(await ReelUnit.countDocuments({ inwardReceiptId: receiptId }), 3);
  assert.equal(await StockMovement.countDocuments({ referenceId: receiptId, movementType: 'inward_receipt' }), 1);

  const firstReel = reels[0];
  const reconciliation = await api('/api/controls/stock-reconciliation', {
    method: 'POST',
    body: {
      countedAt: '2026-11-14',
      reason: 'Verified physical reel weight',
      lines: [{ reelId: String(firstReel._id), countedWeightKg: 148.5 }]
    }
  });
  assert.equal(reconciliation.status, 201);
  const savedReconciliation = await StockReconciliation.findById(reconciliation.data.reconciliation._id);
  assert.equal(Number(savedReconciliation.totalVarianceKg.toString()), -0.5);
  const reconciledReel = await ReelUnit.findById(firstReel._id);
  assert.equal(Number(reconciledReel.originalWeightKg.toString()), 149);
  assert.equal(Number(reconciledReel.remainingWeightKg.toString()), 148.5);
  assert.equal(reconciledReel.status, 'partial');
  const adjustmentMovement = await StockMovement.findOne({
    referenceId: reconciliation.data.reconciliation._id,
    movementType: 'adjustment'
  });
  assert.equal(Number(adjustmentMovement.weightChangeKg.toString()), -0.5);
  assert.equal(await StockReconciliation.countDocuments({ _id: reconciliation.data.reconciliation._id }), 1);

  const aggregateDraft = await api('/api/inward', {
    method: 'POST',
    body: {
      supplierId: String(supplier._id),
      invoiceReference: 'SUP-INV-REELS-002',
      receiptDate: '2026-11-14',
      lines: [{
        reelWidthInches: 36, bf: 18, gsm: 140, quality: 'GY',
        reelCount: 2, totalWeightKg: 100, ratePerKg: 35
      }]
    }
  });
  assert.equal(aggregateDraft.status, 201);
  assert.equal(aggregateDraft.data.receipt.lines[0].isAggregateWeightOnly, true);
  const aggregateId = aggregateDraft.data.receipt._id;
  const aggregatePosted = await api('/api/inward/' + aggregateId + '/post', { method: 'POST' });
  assert.equal(aggregatePosted.status, 200);
  const aggregateReels = await ReelUnit.find({ inwardReceiptId: aggregateId });
  assert.deepEqual(aggregateReels.map(reel => Number(reel.originalWeightKg.toString())), [50, 50]);

  const qualityStocks = await api('/api/inventory/reels');
  const sameDimensions = qualityStocks.data.stock.filter(item =>
    item.width === 36 && item.bf === 18 && item.gsm === 140
  );
  assert.equal(sameDimensions.length, 2);
  assert.notEqual(sameDimensions[0].id, sameDimensions[1].id);
});


test('reel-to-sheet costing and sheet-to-box conversion preserve mass, cost and FIFO traceability', async () => {
  const productionReel = await ReelUnit.create({
    reelCode: 'PHASE2-REEL-001', reelWidthInches: 36, bf: 18, gsm: 140, quality: 'Natural',
    originalWeightKg: 50, remainingWeightKg: 50, ratePerKg: 40, landedRatePerKg: 44, status: 'available'
  });
  const fluteReel = await ReelUnit.create({
    reelCode: 'PHASE2-REEL-002', reelWidthInches: 36, bf: 18, gsm: 120, quality: 'Natural',
    originalWeightKg: 50, remainingWeightKg: 50, ratePerKg: 40, landedRatePerKg: 44, status: 'available'
  });

  const production = await api('/api/production', {
    method: 'POST',
    body: {
      shift: 'Day', operatorName: 'Phase 2 Integration', machineName: 'Corrugation Line 1',
      runDate: '2026-10-15',
      inputReels: [
        { reelId: String(productionReel._id), reelRole: 'plain_surface' },
        { reelId: String(fluteReel._id), reelRole: 'flute' }
      ],
      outputSheets: [{ ply: 2, lengthInches: 36, widthInches: 24, sheetCount: 100 }]
    }
  });
  assert.equal(production.status, 201);
  const run = await ProductionRun.findOne({ runNumber: production.data.runNumber });
  assert.equal(Number(run.totalInputWeightKg.toString()), 17.837383);
  assert.equal(Number(run.totalOutputWeightKg.toString()), 17.837383);
  assert.equal(Number(run.plainPaperWeightKg.toString()), 7.803855);
  assert.equal(Number(run.flutePaperWeightKg.toString()), 10.033528);
  assert.equal(run.paperWeightCalculationMethod, 'sheet_area_gsm');
  assert.equal(Number(run.totalMaterialCost.toString()), 784.85);
  assert.equal(Number(run.materialCostPerOutputKg.toString()), 44.000289);
  assert.equal(Number(run.recoverableWasteKg.toString()), 0);
  assert.equal(run.machineName, 'Corrugation Line 1');
  assert.equal(run.wasteBreakdown.length, 0);
  assert.equal(Number(run.processLossKg.toString()), 0);
  const plainTransferred = await TukdeUnit.findOne({ sourceReelId: productionReel._id, transferProductionRunId: run._id });
  const fluteTransferred = await TukdeUnit.findOne({ sourceReelId: fluteReel._id, transferProductionRunId: run._id });
  assert.ok(plainTransferred);
  assert.ok(fluteTransferred);
  assert.equal(plainTransferred.status, 'available');
  assert.equal(fluteTransferred.status, 'available');
  assert.equal(Number(plainTransferred.remainingWeightKg.toString()), 42.196145);
  assert.equal(Number(fluteTransferred.remainingWeightKg.toString()), 39.966472);
  assert.equal((await ReelUnit.findById(productionReel._id)).status, 'transferred_to_tukde');
  assert.equal((await ReelUnit.findById(fluteReel._id)).status, 'transferred_to_tukde');
  assert.equal(Number((await ReelUnit.findById(productionReel._id)).remainingWeightKg.toString()), 0);
  assert.equal(Number((await ReelUnit.findById(fluteReel._id)).remainingWeightKg.toString()), 0);

  const outputSheets = await CorrugatedSheet.find({ productionRunId: run._id }).sort({ ply: 1 });
  assert.equal(outputSheets.length, 1);
  assert.equal(outputSheets[0].ply, 2);
  assert.equal(Number(outputSheets[0].totalWeightKg.toString()), 17.837383);
  assert.equal(Number(outputSheets[0].plainPaperWeightKg.toString()), 7.803855);
  assert.equal(Number(outputSheets[0].flutePaperWeightKg.toString()), 10.033528);
  assert.equal(outputSheets[0].weightCalculationMethod, 'sheet_area_gsm');
  assert.equal(Number(outputSheets[0].unitCostPerKg.toString()), 44.000289);

  const facingResponse = await api('/api/pasting/facing-material', {
    method: 'POST',
    body: { materialType: 'printed', lengthInches: 36, widthInches: 24, sheetCount: 100,
      totalWeightKg: 40, ratePerKg: 30, supplierName: 'Integration Printer', inwardDate: '2026-10-15' }
  });
  assert.equal(facingResponse.status, 201);
  const pastingResponse = await api('/api/pasting/runs', {
    method: 'POST',
    body: { runDate: '2026-10-15', operatorName: 'Pasting Integration',
      sourceSheetId: String(outputSheets[0]._id), facingBatchId: String(facingResponse.data.batch._id),
      sheetsConsumed: 50, facingSheetsConsumed: 50, outputSheetCount: 50,
      outputWeightKg: 25, adhesiveWeightKg: 0.5, wasteWeightKg: 1.5 }
  });
  assert.equal(pastingResponse.status, 201);
  const pastedSheet = await CorrugatedSheet.findById(pastingResponse.data.outputSheet._id);
  assert.equal(pastedSheet.ply, 3);
  assert.equal(pastedSheet.sheetCount, 50);
  assert.equal(pastedSheet.costingStatus, 'available');

  const availableBeforeConversion = await api('/api/conversion/sheets');
  assert.equal(availableBeforeConversion.status, 200);
  assert.ok(availableBeforeConversion.data.sheets.some(sheet => String(sheet._id) === String(pastedSheet._id)));

  const overdrawnConversion = await api('/api/conversion', {
    method: 'POST',
    body: {
      sheetId: String(pastedSheet._id),
      sheetsConsumed: 51,
      customerId: String(party._id),
      itemName: 'Overdraw Test Box',
      dimensions: { length: 12, width: 10, height: 8 },
      boxesProduced: 1,
      rotaryOperator: 'Rotary Integration',
      conversionDate: '2026-10-16'
    }
  });
  assert.equal(overdrawnConversion.status, 409);
  assert.equal((await CorrugatedSheet.findById(pastedSheet._id)).sheetCount, 50);

  const conversion = await api('/api/conversion', {
    method: 'POST',
    body: {
      sheetId: String(pastedSheet._id),
      sheetsConsumed: 25,
      customerId: String(party._id),
      itemName: 'Phase 2 Test Box',
      dimensions: { length: 12, width: 10, height: 8 },
      boxesProduced: 1000,
      rotaryOperator: 'Rotary Integration',
      rotaryMachine: 'Rotary Line 1',
      conversionDate: '2026-10-16'
    }
  });
  assert.equal(conversion.status, 201);
  const factoryBatch = await BoxProductionBatch.findOne({ batchNumber: conversion.data.batchNumber });
  assert.ok(factoryBatch);
  assert.equal(factoryBatch.status, 'rs_pending');
  assert.equal(factoryBatch.quantityAtRotary, 1000);
  assert.equal(await FinishedBox.countDocuments({ factoryBatchId: factoryBatch._id }), 0, 'Rotary must not create Finished Goods');

  const rsResponse = await api('/api/factory-stages/' + String(factoryBatch._id) + '/rs', {
    method: 'POST',
    body: { processDate: '2026-10-16', operatorName: 'RS Integration', machineName: 'RS Line 1', outputQuantity: 1000, rejectedQuantity: 0 }
  });
  assert.equal(rsResponse.status, 200);
  assert.equal(rsResponse.data.batch.status, 'stitching_pending');

  const stitchingResponse = await api('/api/factory-stages/' + String(factoryBatch._id) + '/stitching', {
    method: 'POST',
    body: { processDate: '2026-10-16', operatorName: 'Stitching Integration', machineName: 'Stitching Line 1', outputQuantity: 1000, rejectedQuantity: 0 }
  });
  assert.equal(stitchingResponse.status, 201);
  const finishedBox = await FinishedBox.findOne({ batchNumber: stitchingResponse.data.finished.batchNumber });
  assert.ok(finishedBox);
  assert.equal((await BoxProductionBatch.findById(factoryBatch._id)).status, 'stitched');
  const qualityApproval = await api('/api/dispatch/finished-goods/' + String(finishedBox._id) + '/quality', {
    method: 'PATCH',
    body: { qualityStatus: 'approved', qualityNotes: 'Integration test quality inspection passed.' }
  });
  assert.equal(qualityApproval.status, 200);
  assert.equal(qualityApproval.data.box.qualityStatus, 'approved');
  assert.equal(finishedBox.quantityProduced, 1000);
  assert.equal(finishedBox.quantityAvailable, 1000);
  assert.equal(finishedBox.costingStatus, 'available');
  // Calculated 2-ply paper weight flows through pasting and finished-goods costing.
  assert.equal(finishedBox.materialCost, 496.23);
  assert.equal(finishedBox.costPerBox, 0.4962);

  const remainingSheet = await CorrugatedSheet.findById(pastedSheet._id);
  assert.equal(remainingSheet.sheetCount, 25);
  assert.equal(Number(remainingSheet.totalWeightKg.toString()), 12.5);
  const wrongCustomer = await Party.create({ name: 'Dispatch Wrong Customer', type: 'Customer' });
  const wrongDispatch = await api('/api/dispatch', {
    method: 'POST',
    body: {
      customerId: String(wrongCustomer._id),
      dispatchDate: '2026-10-17',
      boxes: [{ boxId: String(finishedBox._id), dispatchQuantity: 1 }]
    }
  });
  assert.equal(wrongDispatch.status, 400);
  assert.equal((await FinishedBox.findById(finishedBox._id)).quantityAvailable, 1000);

  const overshipped = await api('/api/dispatch', {
    method: 'POST',
    body: {
      customerId: String(party._id),
      dispatchDate: '2026-10-17',
      boxes: [{ boxId: String(finishedBox._id), dispatchQuantity: 1001 }]
    }
  });
  assert.equal(overshipped.status, 409);
  assert.equal((await FinishedBox.findById(finishedBox._id)).quantityAvailable, 1000);

  const dispatchResponse = await api('/api/dispatch', {
    method: 'POST',
    body: {
      customerId: String(party._id),
      dispatchDate: '2026-10-17',
      vehicleNumber: 'MP07AB1234',
      driverName: 'Integration Driver',
      boxes: [
        { boxId: String(finishedBox._id), dispatchQuantity: 250 },
        { boxId: String(finishedBox._id), dispatchQuantity: 350 }
      ]
    }
  });
  assert.equal(dispatchResponse.status, 201);
  const dispatch = await Dispatch.findOne({ challanNumber: dispatchResponse.data.challanNumber });
  assert.equal(dispatch.boxes.length, 1);
  assert.equal(dispatch.boxes[0].dispatchQuantity, 600);
  const partiallyDispatchedBox = await FinishedBox.findById(finishedBox._id);
  assert.equal(partiallyDispatchedBox.quantityAvailable, 400);
  assert.equal(partiallyDispatchedBox.status, 'available');
  const dispatchMovement = await StockMovement.findOne({
    referenceId: finishedBox._id,
    movementType: 'dispatch'
  });
  assert.equal(dispatchMovement.quantityChange, -600);
  const dispatchHistory = await api('/api/dispatch?from=2026-10-17&to=2026-10-17');
  assert.equal(dispatchHistory.status, 200);
  assert.ok(dispatchHistory.data.dispatches.some(item => item.challanNumber === dispatch.challanNumber));

  const incompleteInvoice = await api('/api/invoices', {
    method: 'POST',
    body: {
      invoiceDate: '2026-10-17',
      customerId: String(party._id),
      dispatchId: String(dispatch._id),
      items: [{ boxId: String(finishedBox._id), quantity: 599, rate: 20 }],
      gstPercent: 5
    }
  });
  assert.equal(incompleteInvoice.status, 400);
  assert.equal(await Invoice.countDocuments({ dispatchId: dispatch._id }), 0);

  const taxContext = await api('/api/invoices/tax-context');
  assert.equal(taxContext.status, 200);
  assert.equal(taxContext.data.companyStateCode, '23');
  const invoiceResponse = await api('/api/invoices', {
    method: 'POST',
    body: {
      invoiceDate: '2026-10-17',
      customerId: String(party._id),
      dispatchId: String(dispatch._id),
      items: [{ boxId: String(finishedBox._id), quantity: 600, rate: 20 }],
      gstPercent: 5
    }
  });
  assert.equal(invoiceResponse.status, 201);
  assert.equal(invoiceResponse.data.taxType, 'CGST_SGST');
  assert.equal(invoiceResponse.data.cgstAmount, 300);
  assert.equal(invoiceResponse.data.sgstAmount, 300);
  assert.equal(invoiceResponse.data.igstAmount, 0);
  assert.equal(invoiceResponse.data.placeOfSupplyStateCode, '23');
  const blockedDispatchCancel = await api('/api/dispatch/' + dispatch._id + '/cancel', {
    method: 'PATCH',
    body: { reason: 'Testing cancellation while invoice is active.' }
  });
  assert.equal(blockedDispatchCancel.status, 409);
  const accountantDispatchCancel = await api('/api/dispatch/' + dispatch._id + '/cancel', {
    method: 'PATCH',
    cookie: accountantCookie,
    body: { reason: 'Accountants cannot cancel posted dispatches.' }
  });
  assert.equal(accountantDispatchCancel.status, 403);
  assert.equal((await FinishedBox.findById(finishedBox._id)).quantityAvailable, 400);

  const secondDispatchResponse = await api('/api/dispatch', {
    method: 'POST',
    body: {
      customerId: String(party._id),
      dispatchDate: '2026-10-18',
      boxes: [{ boxId: String(finishedBox._id), dispatchQuantity: 100 }]
    }
  });
  assert.equal(secondDispatchResponse.status, 201);
  const secondDispatch = await Dispatch.findOne({ challanNumber: secondDispatchResponse.data.challanNumber });
  assert.equal((await FinishedBox.findById(finishedBox._id)).quantityAvailable, 300);
  const cancelledDispatch = await api('/api/dispatch/' + secondDispatch._id + '/cancel', {
    method: 'PATCH',
    body: { reason: 'Customer requested cancellation before vehicle departure.' }
  });
  assert.equal(cancelledDispatch.status, 200);
  assert.equal(cancelledDispatch.data.dispatch.status, 'cancelled');
  assert.equal((await FinishedBox.findById(finishedBox._id)).quantityAvailable, 400);
  const cancelledDispatchActivity = await api('/api/reports/activity?from=2026-10-18&to=2026-10-18');
  assert.equal(cancelledDispatchActivity.status, 200);
  assert.equal(cancelledDispatchActivity.data.summary.dispatches, 0);
  assert.equal(cancelledDispatchActivity.data.summary.boxesDispatched, 0);
  assert.equal(cancelledDispatchActivity.data.summary.cancelledDispatches, 1);
  assert.ok(await StockMovement.exists({
    referenceId: secondDispatch._id,
    movementType: 'adjustment',
    quantityChange: 100
  }));
  assert.ok(await AuditLog.exists({ action: 'dispatch.cancelled', entityId: secondDispatch._id }));
  const cancelledChallanInvoice = await api('/api/invoices', {
    method: 'POST',
    body: {
      invoiceDate: '2026-10-18',
      customerId: String(party._id),
      dispatchId: String(secondDispatch._id),
      items: [{ boxId: String(finishedBox._id), quantity: 100, rate: 20 }],
      gstPercent: 5
    }
  });
  assert.equal(cancelledChallanInvoice.status, 409);
  const unbilledDispatches = await api('/api/invoices/uninvoiced/' + party._id);
  assert.equal(unbilledDispatches.status, 200);
  assert.ok(!unbilledDispatches.data.some(item => String(item._id) === String(secondDispatch._id)));

  const invoice = await Invoice.findOne({ dispatchId: dispatch._id });
  assert.equal(invoice.subTotal, 12000);
  assert.equal(invoice.cgstAmount, 300);
  assert.equal(invoice.sgstAmount, 300);
  assert.equal(invoice.grandTotal, 12600);
  assert.equal(invoice.costOfGoods, 297.72);
  assert.equal(invoice.grossProfit, 11702.28);
  assert.equal((await Party.findById(party._id)).balance, 12600);

  const duplicateInvoice = await api('/api/invoices', {
    method: 'POST',
    body: {
      invoiceDate: '2026-10-17',
      customerId: String(party._id),
      dispatchId: String(dispatch._id),
      items: [{ boxId: String(finishedBox._id), quantity: 600, rate: 20 }],
      gstPercent: 5
    }
  });
  assert.equal(duplicateInvoice.status, 409);

  const wrongPaymentDirection = await api('/api/parties/' + party._id + '/transaction', {
    method: 'POST',
    body: { amount: 100, mode: 'NEFT', ref: 'WRONG-DIRECTION', direction: 'out', date: '2026-10-18' }
  });
  assert.equal(wrongPaymentDirection.status, 400);
  assert.equal((await Party.findById(party._id)).balance, 12600);

  const firstPayment = await api('/api/parties/' + party._id + '/transaction', {
    method: 'POST',
    body: { amount: 5000, mode: 'NEFT', ref: 'UTR-PHASE5-001', direction: 'in', date: '2026-10-18' }
  });
  assert.equal(firstPayment.status, 200);
  let updatedInvoice = await Invoice.findById(invoice._id);
  assert.equal(updatedInvoice.balanceDue, 7600);
  assert.equal(updatedInvoice.status, 'Pending');
  assert.equal(updatedInvoice.payments.length, 1);
  assert.equal(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(updatedInvoice.payments[0].date), '2026-10-18');
  assert.equal(firstPayment.data.balance, 7600);

  const finalPayment = await api('/api/parties/' + party._id + '/transaction', {
    method: 'POST',
    body: { amount: 7600, mode: 'RTGS', ref: 'UTR-PHASE5-002', direction: 'in', date: '2026-10-19' }
  });
  assert.equal(finalPayment.status, 200);
  updatedInvoice = await Invoice.findById(invoice._id);
  assert.equal(updatedInvoice.balanceDue, 0);
  assert.equal(updatedInvoice.status, 'Paid');
  assert.equal(updatedInvoice.payments.length, 2);
  assert.equal(finalPayment.data.balance, 0);

  const accountantDelivery = await api('/api/dispatch/' + dispatch._id + '/delivered', {
    method: 'PATCH',
    cookie: accountantCookie,
    body: { notes: 'POD signed by receiving customer.' }
  });
  assert.equal(accountantDelivery.status, 403);
  const deliveryConfirmation = await api('/api/dispatch/' + dispatch._id + '/delivered', {
    method: 'PATCH',
    body: { notes: 'POD signed by receiving customer; reference POD-001.' }
  });
  assert.equal(deliveryConfirmation.status, 200);
  assert.equal(deliveryConfirmation.data.dispatch.status, 'delivered');
  assert.ok(deliveryConfirmation.data.dispatch.deliveredAt);
  assert.equal(deliveryConfirmation.data.dispatch.deliveryNotes, 'POD signed by receiving customer; reference POD-001.');
  const trace = await api('/api/production-intelligence/trace?batchNumber=' + encodeURIComponent(finishedBox.batchNumber));
  assert.equal(trace.status, 200);
  assert.ok(trace.data.trace.dispatches.some(item =>
    String(item._id) === String(dispatch._id) &&
    item.status === 'delivered' &&
    item.deliveryNotes === 'POD signed by receiving customer; reference POD-001.'
  ));

  for (const expense of [
    { expenseDate: '2026-10-18', category: 'electricity', amount: 200, paymentMode: 'bank_transfer', costTreatment: 'operating_expense' },
    { expenseDate: '2026-10-18', category: 'interest', amount: 100, paymentMode: 'bank_transfer', costTreatment: 'finance_cost' },
    { expenseDate: '2026-10-18', category: 'freight', amount: 50, paymentMode: 'bank_transfer', costTreatment: 'stock_landed_cost' }
  ]) {
    const createdExpense = await api('/api/expenses', { method: 'POST', body: expense });
    assert.equal(createdExpense.status, 201);
  }

  const profitLoss = await api('/api/reports/profit-loss?from=2026-10-15&to=2026-10-20');
  assert.equal(profitLoss.status, 200);
  assert.equal(profitLoss.data.summary.invoiceCount, 1);
  assert.equal(profitLoss.data.summary.revenue, 12000);
  assert.equal(profitLoss.data.summary.costOfGoods, 297.72);
  assert.equal(profitLoss.data.summary.grossProfit, 11702.28);
  assert.equal(profitLoss.data.summary.balanceDue, 0);
  assert.equal(profitLoss.data.summary.operatingExpenses, 200);
  assert.equal(profitLoss.data.summary.financeCosts, 100);
  assert.equal(profitLoss.data.summary.stockLandedCosts, 50);
  assert.equal(profitLoss.data.summary.operatingProfit, 11502.28);
  assert.equal(profitLoss.data.summary.netProfitBeforeTax, 11402.28);
  assert.equal(profitLoss.data.summary.expenseCount, 3);
  assert.equal(profitLoss.data.summary.operatingExpenseCount, 1);
  assert.equal(profitLoss.data.summary.financeCostCount, 1);
  assert.equal(profitLoss.data.summary.stockLandedCostCount, 1);
  assert.equal(profitLoss.data.summary.scrapRevenue, 0);
  assert.equal(profitLoss.data.summary.thakRevenue, 0);
  assert.equal(profitLoss.data.summary.additionalSalesIncome, 0);
  assert.equal(profitLoss.data.expenseByCategory.length, 3);
  assert.equal(Object.hasOwn(profitLoss.data.summary, 'processLossCostEstimate'), false);
  const misleadingPartyFilter = await api('/api/reports/profit-loss?from=2026-10-15&to=2026-10-20&partyId=' + party._id);
  assert.equal(misleadingPartyFilter.status, 400);

  const sheetIssue = await StockMovement.findOne({
    referenceId: pastedSheet._id,
    movementType: 'production_issue'
  });
  assert.equal(sheetIssue.quantityChange, -25);
  assert.equal(Number(sheetIssue.weightChangeKg.toString()), -12.5);
  const finishedMovement = await StockMovement.findOne({
    referenceId: finishedBox._id,
    itemType: 'finished_good'
  });
  assert.equal(finishedMovement.quantityChange, 1000);

  const residualReel = await ReelUnit.create({
    reelCode: 'PHASE2-REEL-003', reelWidthInches: 24, bf: 18, gsm: 120, quality: 'Natural',
    originalWeightKg: 300, remainingWeightKg: 300, ratePerKg: 10, landedRatePerKg: 10, status: 'available'
  });
  const nearEmptyFluteReel = await ReelUnit.create({
    reelCode: 'PHASE2-REEL-004', reelWidthInches: 24, bf: 18, gsm: 100, quality: 'Natural',
    originalWeightKg: 1, remainingWeightKg: 1, ratePerKg: 10, landedRatePerKg: 10, status: 'available'
  });
  const calculatedResidualRun = await api('/api/production', {
    method: 'POST',
    body: {
      shift: 'Night',
      operatorName: 'Calculated Residual Test',
      runDate: '2026-10-20',
      inputReels: [
        { reelId: String(residualReel._id), reelRole: 'plain_surface' },
        { reelId: String(nearEmptyFluteReel._id), reelRole: 'flute' }
      ],
      outputSheets: [{ ply: 2, lengthInches: 24, widthInches: 18, sheetCount: 10 }]
    }
  });
  assert.equal(calculatedResidualRun.status, 201);
  const residual = await ReelUnit.findById(residualReel._id);
  assert.equal(residual.status, 'partial');
  assert.equal(Number(residual.remainingWeightKg.toString()), 299.665549);
  const transferredFluteReel = await ReelUnit.findById(nearEmptyFluteReel._id);
  assert.equal(transferredFluteReel.status, 'transferred_to_tukde');
  assert.equal(Number(transferredFluteReel.remainingWeightKg.toString()), 0);
  const residualProductionRun = await ProductionRun.findOne({ runNumber: calculatedResidualRun.data.runNumber });
  const linkedResidualTukde = await TukdeUnit.findOne({
    sourceReelId: nearEmptyFluteReel._id,
    transferProductionRunId: residualProductionRun._id
  });
  assert.ok(linkedResidualTukde);
  assert.equal(linkedResidualTukde.status, 'available');
  assert.equal(Number(linkedResidualTukde.remainingWeightKg.toString()), 0.581936);

  const physicallyEmptyReel = await ReelUnit.create({
    reelCode: 'PHASE2-REEL-005', reelWidthInches: 24, bf: 18, gsm: 120, quality: 'Natural',
    originalWeightKg: 75, remainingWeightKg: 75, ratePerKg: 10, landedRatePerKg: 10, status: 'available'
  });
  const markConsumed = await api('/api/production/reels/' + physicallyEmptyReel._id + '/consume', {
    method: 'POST',
    body: { reason: 'Operator confirmed the reel is physically empty.' }
  });
  assert.equal(markConsumed.status, 200);
  const consumedReel = await ReelUnit.findById(physicallyEmptyReel._id);
  assert.equal(consumedReel.status, 'consumed');
  assert.equal(Number(consumedReel.remainingWeightKg.toString()), 0);
  assert.equal(markConsumed.data.remainingWeightWrittenOffKg, 75);

  const fifoSheets = await api('/api/conversion/sheets');
  assert.equal(fifoSheets.status, 200);
  assert.ok(fifoSheets.data.sheets.some(sheet => String(sheet._id) === String(pastedSheet._id)));

  const scrapSale = await api('/api/waste/sale', {
    method: 'POST',
    body: { buyerName: 'Integration Scrap Buyer', saleDate: '2026-10-21', weightSoldKg: 4.5, ratePerKg: 10 }
  });
  assert.equal(scrapSale.status, 201);
  assert.equal(scrapSale.data.sale.totalAmount, 45);
  const additionalScrapSale = await api('/api/waste/sale', {
    method: 'POST',
    body: { buyerName: 'Integration Scrap Buyer', saleDate: '2026-10-21', weightSoldKg: 1, ratePerKg: 10 }
  });
  assert.equal(additionalScrapSale.status, 201);
  const wasteStats = await api('/api/waste');
  assert.equal(wasteStats.status, 200);
  assert.ok(Math.abs(wasteStats.data.totalScrapSold - 5.5) < 1e-9);
  assert.equal(wasteStats.data.totalScrapSalesAmount, 55);

  const thakEntry = await api('/api/waste/thak-entry', {
    method: 'POST',
    body: { entryDate: '2026-10-21', weightKg: 12.5, notes: 'Moisture-damaged paper from storage' }
  });
  assert.equal(thakEntry.status, 201);
  assert.equal(thakEntry.data.entry.weightKg, 12.5);
  const separateStocks = await api('/api/waste');
  assert.equal(separateStocks.status, 200);
  assert.ok(Math.abs(separateStocks.data.currentThakInventory - 12.5) < 1e-9);
  assert.equal(separateStocks.data.totalScrapSold, 5.5);

  const thakSale = await api('/api/waste/sale', {
    method: 'POST',
    body: { saleType: 'thak', buyerName: 'Integration Thak Buyer', saleDate: '2026-10-22', weightSoldKg: 2.5, ratePerKg: 8 }
  });
  assert.equal(thakSale.status, 201);
  assert.equal(thakSale.data.sale.saleType, 'thak');
  assert.equal(thakSale.data.sale.totalAmount, 20);
  const oversoldThak = await api('/api/waste/sale', {
    method: 'POST',
    body: { saleType: 'thak', buyerName: 'Integration Thak Buyer', saleDate: '2026-10-22', weightSoldKg: 11, ratePerKg: 8 }
  });
  assert.equal(oversoldThak.status, 409);
  const afterThakSale = await api('/api/waste');
  assert.ok(Math.abs(afterThakSale.data.currentThakInventory - 10) < 1e-9);
  assert.equal(afterThakSale.data.totalScrapSold, 5.5);

  const thakProfitLoss = await api('/api/reports/profit-loss?from=2026-10-22&to=2026-10-22');
  assert.equal(thakProfitLoss.status, 200);
  assert.equal(thakProfitLoss.data.summary.thakRevenue, 20);
  assert.equal(thakProfitLoss.data.summary.scrapRevenue, 0);
  assert.equal(thakProfitLoss.data.summary.additionalSalesIncome, 20);
  assert.equal(thakProfitLoss.data.summary.operatingProfit, 20);
});


test('reel-to-sheet batches can be printed and consumed by in-house pasting', async () => {
  const cutBatch = await CutSheetBatch.create({
    batchNumber: 'PRINT-INTEGRATION-001',
    cutDate: new Date('2026-10-20T00:00:00+05:30'),
    lengthInches: 36,
    widthInches: 24,
    sheetCount: 50,
    remainingSheets: 50,
    totalWeightKg: mongoose.Types.Decimal128.fromString('20'),
    remainingWeightKg: mongoose.Types.Decimal128.fromString('20'),
    totalMaterialCost: mongoose.Types.Decimal128.fromString('1000'),
    unitCostPerKg: mongoose.Types.Decimal128.fromString('50'),
    status: 'available'
  });

  const printResponse = await api('/api/printing/runs', {
    method: 'POST',
    body: {
      cutSheetBatchId: String(cutBatch._id),
      printDate: '2026-10-20',
      operatorName: 'Print Integration',
      machineName: 'Printing Line 1',
      printDescription: 'Customer artwork test',
      sheetsConsumed: 50,
      outputSheetCount: 50,
      rejectedSheets: 0,
      outputWeightKg: 20,
      rejectedWeightKg: 0,
      printingCost: 100
    }
  });
  assert.equal(printResponse.status, 201);
  assert.equal(printResponse.data.batch.status, 'available');
  const printedBatch = await PrintedSheetBatch.findById(printResponse.data.batch._id);
  const printedCost = printedBatch.unitCostPerKg?.$numberDecimal ?? printedBatch.unitCostPerKg?.toString?.() ?? printedBatch.unitCostPerKg;
  assert.equal(Number(printedCost), 55);
  const exhaustedCutBatch = await CutSheetBatch.findById(cutBatch._id);
  assert.equal(exhaustedCutBatch.remainingSheets, 0);
  assert.equal(exhaustedCutBatch.status, 'consumed');

  const twoPlySheet = await CorrugatedSheet.create({
    ply: 2,
    lengthInches: 36,
    widthInches: 24,
    sheetCount: 50,
    totalWeightKg: mongoose.Types.Decimal128.fromString('50'),
    unitCostPerKg: mongoose.Types.Decimal128.fromString('40'),
    costingStatus: 'available',
    status: 'available'
  });
  const pastingTwoPlyStock = await api('/api/pasting/two-ply-sheets');
  assert.equal(pastingTwoPlyStock.status, 200);
  assert.ok(pastingTwoPlyStock.data.sheets.some(sheet => String(sheet._id) === String(twoPlySheet._id)));
  const rotarySheetStock = await api('/api/conversion/sheets');
  assert.equal(rotarySheetStock.status, 200);
  assert.ok(!rotarySheetStock.data.sheets.some(sheet => String(sheet._id) === String(twoPlySheet._id)));

  const pastingResponse = await api('/api/pasting/runs', {
    method: 'POST',
    body: {
      runDate: '2026-10-20',
      operatorName: 'Pasting Integration',
      machineName: 'Pasting Line 1',
      sourceSheetId: String(twoPlySheet._id),
      printedSheetBatchId: String(printedBatch._id),
      sheetsConsumed: 50,
      facingSheetsConsumed: 50,
      outputSheetCount: 50,
      outputWeightKg: 69,
      adhesiveWeightKg: 0.5,
      wasteWeightKg: 0.5
    }
  });
  assert.equal(pastingResponse.status, 201);
  assert.equal(pastingResponse.data.outputSheet.ply, 3);
  assert.equal(pastingResponse.data.outputSheet.sheetCount, 50);
  const depletedPrintedBatch = await PrintedSheetBatch.findById(printedBatch._id);
  assert.equal(depletedPrintedBatch.remainingSheets, 0);
  assert.equal(depletedPrintedBatch.status, 'consumed');
  assert.equal((await CorrugatedSheet.findById(twoPlySheet._id)).sheetCount, 0);

  const reversePasting = await api('/api/factory-jobs/pasting/' + pastingResponse.data.run._id, {
    method: 'DELETE',
    body: { reason: 'The pasted sheet count was entered against the wrong production slip.' }
  });
  assert.equal(reversePasting.status, 200);
  const restoredTwoPly = await CorrugatedSheet.findById(twoPlySheet._id);
  assert.equal(restoredTwoPly.sheetCount, 50);
  assert.equal(Number(restoredTwoPly.totalWeightKg.toString()), 50);
  const restoredPrinted = await PrintedSheetBatch.findById(printedBatch._id);
  assert.equal(restoredPrinted.remainingSheets, 50);
  assert.equal(restoredPrinted.status, 'available');

  const reversePrinting = await api('/api/factory-jobs/printing/' + printedBatch._id, {
    method: 'DELETE',
    body: { reason: 'The artwork run was recorded on the wrong cut-sheet batch.' }
  });
  assert.equal(reversePrinting.status, 200);
  assert.equal((await PrintedSheetBatch.findById(printedBatch._id)).status, 'voided');
  const restoredCutBatch = await CutSheetBatch.findById(cutBatch._id);
  assert.equal(restoredCutBatch.remainingSheets, 50);
  assert.equal(Number(restoredCutBatch.remainingWeightKg.toString()), 20);

  const reverseCutting = await api('/api/factory-jobs/cutting/' + cutBatch._id, {
    method: 'DELETE',
    body: { reason: 'The original reel-to-sheet entry was created for the wrong order.' }
  });
  assert.equal(reverseCutting.status, 200);
  assert.equal((await CutSheetBatch.findById(cutBatch._id)).status, 'reversed');
});


test('reel-to-sheet cutting calculates paper weight from GSM and transfers small reel remnants to Tukde', async () => {
  const reel = await ReelUnit.create({
    reelCode: 'CUT-GSM-REEL-001',
    reelWidthInches: 48,
    bf: 18,
    gsm: 180,
    quality: 'Natural',
    originalWeightKg: 500,
    remainingWeightKg: 500,
    ratePerKg: 40,
    landedRatePerKg: 44,
    weightSource: 'verified',
    status: 'available'
  });

  const cutting = await api('/api/reel-cutting', {
    method: 'POST',
    body: {
      cutDate: '2026-10-20',
      lengthInches: 25,
      widthInches: 40,
      sheetCount: 1000,
      recoverableWasteKg: 10,
      inputs: [{ sourceType: 'reel', reelId: String(reel._id) }]
    }
  });
  assert.equal(cutting.status, 201);
  const cutBatch = await CutSheetBatch.findById(cutting.data.batch._id);
  assert.equal(cutBatch.weightCalculationMethod, 'sheet_area_gsm');
  assert.equal(Number(cutBatch.totalWeightKg.toString()), 116.1288);
  assert.equal(Number(cutBatch.recoverableWasteKg.toString()), 10);
  assert.equal(Number(cutBatch.processLossKg.toString()), 0);
  assert.equal(Number(cutBatch.sourceReels[0].weightConsumedKg.toString()), 126.1288);
  assert.equal(Number(cutBatch.sourceReels[0].sheetWeightKg.toString()), 116.1288);
  assert.equal(Number(cutBatch.sourceReels[0].recoverableWasteKg.toString()), 10);
  const refreshedReel = await ReelUnit.findById(reel._id);
  assert.equal(refreshedReel.status, 'partial');
  assert.equal(Number(refreshedReel.remainingWeightKg.toString()), 373.8712);

  const lowBalanceReel = await ReelUnit.create({
    reelCode: 'CUT-GSM-REEL-002',
    reelWidthInches: 48,
    bf: 18,
    gsm: 180,
    quality: 'Natural',
    originalWeightKg: 200,
    remainingWeightKg: 200,
    ratePerKg: 40,
    landedRatePerKg: 44,
    weightSource: 'verified',
    status: 'available'
  });
  const lowBalanceCutting = await api('/api/reel-cutting', {
    method: 'POST',
    body: {
      cutDate: '2026-10-20',
      lengthInches: 25,
      widthInches: 40,
      sheetCount: 1,
      inputs: [{ sourceType: 'reel', reelId: String(lowBalanceReel._id) }]
    }
  });
  assert.equal(lowBalanceCutting.status, 201);
  const lowBatch = await CutSheetBatch.findById(lowBalanceCutting.data.batch._id);
  assert.equal(lowBatch.weightCalculationMethod, 'sheet_area_gsm');
  const transferredReel = await ReelUnit.findById(lowBalanceReel._id);
  assert.equal(transferredReel.status, 'transferred_to_tukde');
  assert.equal(Number(transferredReel.remainingWeightKg.toString()), 0);
  const transferredTukde = await TukdeUnit.findOne({
    sourceReelId: lowBalanceReel._id,
    transferCutSheetBatchId: lowBatch._id
  });
  assert.ok(transferredTukde);
  assert.equal(transferredTukde.status, 'available');
  assert.ok(Math.abs(Number(transferredTukde.remainingWeightKg.toString()) - 199.883871) < 0.000001);

  const reversal = await api('/api/factory-jobs/cutting/' + lowBatch._id, {
    method: 'DELETE',
    body: { reason: 'Testing the cut-sheet reel-to-Tukde stock reversal.' }
  });
  assert.equal(reversal.status, 200);
  assert.equal((await CutSheetBatch.findById(lowBatch._id)).status, 'reversed');
  assert.equal((await TukdeUnit.findById(transferredTukde._id)).status, 'superseded');
  const restoredReel = await ReelUnit.findById(lowBalanceReel._id);
  assert.equal(restoredReel.status, 'available');
  assert.equal(Number(restoredReel.remainingWeightKg.toString()), 200);
});

test('factory jobs support audited edits and guarded stage reversals', async () => {
  const sheet = await CorrugatedSheet.create({
    ply: 3, lengthInches: 36, widthInches: 24, sheetCount: 10,
    totalWeightKg: mongoose.Types.Decimal128.fromString('12'),
    unitCostPerKg: mongoose.Types.Decimal128.fromString('50'),
    costingStatus: 'available', status: 'available'
  });
  const batch = await BoxProductionBatch.create({
    batchNumber: 'WIP-CORRECTION-TEST-001',
    customerId: party._id, itemName: 'Factory Correction Test Box', ply: 3,
    dimensions: { length: 12, width: 10, height: 8 }, sourceSheetId: sheet._id,
    quantityAtRotary: 10, rotaryDate: new Date('2026-10-20T00:00:00+05:30'),
    rotaryOperator: 'Original Rotary Operator', rotaryMachine: 'Rotary Test Line',
    status: 'rs_pending', costingStatus: 'unavailable'
  });

  const rotaryEdit = await api('/api/factory-jobs/rotary/' + batch._id, {
    method: 'PATCH',
    body: { date: '2026-10-21', rotaryOperator: 'Corrected Rotary Operator', reason: 'Correcting the operator and production date from the signed shift register.' }
  });
  assert.equal(rotaryEdit.status, 200);
  assert.equal(rotaryEdit.data.job.rotaryOperator, 'Corrected Rotary Operator');

  const firstRs = await api('/api/factory-stages/' + batch._id + '/rs', {
    method: 'POST',
    body: { processDate: '2026-10-22', operatorName: 'RS Operator', machineName: 'RS Line', outputQuantity: 9, rejectedQuantity: 1 }
  });
  assert.equal(firstRs.status, 200);
  const rsCorrection = await api('/api/factory-jobs/rs/' + batch._id, {
    method: 'PATCH',
    body: { rsOutputQty: 9, rsRejectedQty: 1, rsOperator: 'Corrected RS Operator', date: '2026-10-23', reason: 'Correcting the RS operator name against the paper production slip.' }
  });
  assert.equal(rsCorrection.status, 200);
  assert.equal(rsCorrection.data.job.rsOperator, 'Corrected RS Operator');

  const reverseRs = await api('/api/factory-jobs/rs/' + batch._id, {
    method: 'DELETE', body: { reason: 'The RS entry was made against the wrong batch and must be re-entered.' }
  });
  assert.equal(reverseRs.status, 200);
  assert.equal((await BoxProductionBatch.findById(batch._id)).status, 'rs_pending');

  const secondRs = await api('/api/factory-stages/' + batch._id + '/rs', {
    method: 'POST',
    body: { processDate: '2026-10-23', operatorName: 'RS Operator', machineName: 'RS Line', outputQuantity: 9, rejectedQuantity: 1 }
  });
  assert.equal(secondRs.status, 200);
  const stitching = await api('/api/factory-stages/' + batch._id + '/stitching', {
    method: 'POST',
    body: { processDate: '2026-10-24', operatorName: 'Stitching Operator', machineName: 'Stitch Line', outputQuantity: 8, rejectedQuantity: 1 }
  });
  assert.equal(stitching.status, 201);
  const finished = await FinishedBox.findById(stitching.data.finished._id);
  assert.equal(finished.quantityProduced, 8);

  const stitchingEdit = await api('/api/factory-jobs/stitching/' + batch._id, {
    method: 'PATCH',
    body: { stitchingOutputQty: 7, stitchingRejectedQty: 2, stitchingOperator: 'Corrected Stitching Operator', reason: 'Correcting final good and rejected counts from the stitching register.' }
  });
  assert.equal(stitchingEdit.status, 200);
  const correctedFinished = await FinishedBox.findById(finished._id);
  assert.equal(correctedFinished.quantityProduced, 7);
  assert.equal(correctedFinished.quantityAvailable, 7);
  const stitchingCorrectionMovement = await StockMovement.findOne({
    referenceId: finished._id,
    referenceModel: 'FinishedBox',
    movementType: 'adjustment',
    notes: /Stitching quantity correction/
  });
  assert.ok(stitchingCorrectionMovement, 'Stitching quantity correction must be written to the stock ledger');
  assert.equal(stitchingCorrectionMovement.quantityChange, -1);

  const reverseStitching = await api('/api/factory-jobs/stitching/' + batch._id, {
    method: 'DELETE', body: { reason: 'This finished batch was entered against an incorrect stitching slip.' }
  });
  assert.equal(reverseStitching.status, 200);
  assert.equal((await FinishedBox.findById(finished._id)).status, 'voided');
  assert.equal((await BoxProductionBatch.findById(batch._id)).status, 'stitching_pending');
});


test('production-run queries include only S.K and legacy untagged runs by default', async () => {
  const suffix = new mongoose.Types.ObjectId().toString();
  const codes = {
    sk: 'SCOPE-SK-' + suffix,
    nsb: 'SCOPE-NSB-' + suffix,
    legacy: 'SCOPE-LEGACY-' + suffix
  };
  const date = new Date('2031-01-02T00:00:00+05:30');
  await ProductionRun.collection.insertMany([
    { runNumber: codes.sk, companyKey: 'sk-packaging', runDate: date, totalInputWeightKg: mongoose.Types.Decimal128.fromString('10'), totalOutputWeightKg: mongoose.Types.Decimal128.fromString('9'), wasteGeneratedKg: mongoose.Types.Decimal128.fromString('0'), status: 'completed' },
    { runNumber: codes.nsb, companyKey: 'nsb-industrial-solutions', runDate: date, totalInputWeightKg: mongoose.Types.Decimal128.fromString('20'), totalOutputWeightKg: mongoose.Types.Decimal128.fromString('18'), wasteGeneratedKg: mongoose.Types.Decimal128.fromString('0'), status: 'completed' },
    { runNumber: codes.legacy, runDate: date, totalInputWeightKg: mongoose.Types.Decimal128.fromString('5'), totalOutputWeightKg: mongoose.Types.Decimal128.fromString('4'), wasteGeneratedKg: mongoose.Types.Decimal128.fromString('0'), status: 'completed' }
  ]);
  try {
    const defaultScope = await ProductionRun.find({ runNumber: { $in: Object.values(codes) } }).select('runNumber').lean();
    assert.deepEqual(new Set(defaultScope.map(row => row.runNumber)), new Set([codes.sk, codes.legacy]));

    const explicitNsbScope = await ProductionRun.find({
      companyKey: 'nsb-industrial-solutions',
      runNumber: { $in: Object.values(codes) }
    }).select('runNumber').lean();
    assert.deepEqual(explicitNsbScope.map(row => row.runNumber), [codes.nsb]);

    const aggregateScope = await ProductionRun.aggregate([
      { $match: { runNumber: { $in: Object.values(codes) } } },
      { $project: { runNumber: 1 } }
    ]);
    assert.deepEqual(new Set(aggregateScope.map(row => row.runNumber)), new Set([codes.sk, codes.legacy]));
  } finally {
    await ProductionRun.collection.deleteMany({ runNumber: { $in: Object.values(codes) } });
  }
});

test('S.K financial reports and dispatch reject NSB-only records', async () => {
  const suffix = new mongoose.Types.ObjectId().toString();
  const testDate = '2031-01-02';
  const admin = await User.findOne({ role: 'admin' });
  const nsbParty = await Party.create({
    companyKey: 'nsb-industrial-solutions',
    name: 'NSB Isolation Party ' + suffix,
    type: 'Customer',
    balance: 118
  });
  const nsbInvoice = await Invoice.create({
    companyKey: 'nsb-industrial-solutions',
    workspaceKey: 'regular',
    invoiceNumber: 'NSB-ISOLATION-' + suffix,
    invoiceDate: new Date(testDate + 'T00:00:00+05:30'),
    customerId: nsbParty._id,
    items: [{ itemName: 'Isolation Test', quantity: 1, rate: 100, taxableAmount: 100 }],
    subTotal: 100,
    gstPercent: 18,
    cgstAmount: 9,
    sgstAmount: 9,
    grandTotal: 118,
    balanceDue: 118,
    status: 'Pending'
  });
  const nsbExpense = await Expense.create({
    companyKey: 'nsb-industrial-solutions',
    expenseDate: new Date(testDate + 'T00:00:00+05:30'),
    category: 'electricity',
    amount: 99,
    paymentMode: 'cash',
    recordedBy: admin._id
  });
  const nsbScrap = await ScrapSale.create({
    companyKey: 'nsb-industrial-solutions',
    saleDate: new Date(testDate + 'T00:00:00+05:30'),
    buyerName: 'NSB Scrap Buyer',
    weightSoldKg: 1,
    ratePerKg: 10,
    totalAmount: 10,
    recordedBy: admin._id
  });
  const skFinishedBox = await FinishedBox.create({
    companyKey: 'sk-packaging',
    batchNumber: 'NSB-CROSS-DISPATCH-' + suffix,
    customerId: nsbParty._id,
    itemName: 'Cross-company guard test',
    ply: 3,
    dimensions: { length: 10, width: 8, height: 6 },
    sourceSheetId: new mongoose.Types.ObjectId(),
    quantityProduced: 5,
    quantityAvailable: 5,
    qualityStatus: 'approved',
    status: 'available'
  });

  try {
    const profitLoss = await api('/api/reports/profit-loss?from=' + testDate + '&to=' + testDate);
    assert.equal(profitLoss.status, 200);
    assert.equal(profitLoss.data.summary.invoiceCount, 0);
    assert.equal(profitLoss.data.summary.revenue, 0);
    assert.equal(profitLoss.data.summary.operatingExpenses, 0);
    assert.equal(profitLoss.data.summary.scrapRevenue, 0);

    const financialHealth = await api('/api/reports/financial-health?from=' + testDate + '&to=' + testDate);
    assert.equal(financialHealth.status, 200);
    assert.notEqual(financialHealth.data.receivables.total, 118, 'NSB invoice balance must not appear in the S.K receivables total');
    assert.ok(!financialHealth.data.receivables.customers.some(item => item.name === nsbParty.name));
    assert.equal(financialHealth.data.cashFlow.expenses, 0);
    assert.equal(financialHealth.data.cashFlow.scrapReceipts, 0);

    const activity = await api('/api/reports/activity?from=' + testDate + '&to=' + testDate);
    assert.equal(activity.status, 200);
    assert.equal(activity.data.summary.invoices, 0);
    assert.equal(activity.data.summary.salesExGst, 0);
    assert.equal(activity.data.summary.expenses, 0);
    assert.equal(activity.data.summary.scrapSales, 0);

    const dispatch = await api('/api/dispatch', {
      method: 'POST',
      body: {
        customerId: String(nsbParty._id),
        dispatchDate: testDate,
        boxes: [{ boxId: String(skFinishedBox._id), dispatchQuantity: 1 }]
      }
    });
    assert.equal(dispatch.status, 400);
    assert.equal((await FinishedBox.findById(skFinishedBox._id)).quantityAvailable, 5);
  } finally {
    await Promise.all([
      Invoice.deleteOne({ _id: nsbInvoice._id }),
      Expense.deleteOne({ _id: nsbExpense._id }),
      ScrapSale.deleteOne({ _id: nsbScrap._id }),
      FinishedBox.deleteOne({ _id: skFinishedBox._id }),
      Party.deleteOne({ _id: nsbParty._id })
    ]);
  }
});



test('regular boxes retain the existing Rotary, RS and Stitching route', async () => {
  const customer = await Party.create({ name: 'Regular Route Customer', type: 'Customer', city: 'Gwalior', stateCode: '23' });
  const date = '2026-12-28';
  const batch = await BoxProductionBatch.create({
    companyKey: 'sk-packaging',
    batchNumber: 'WIP-REGULAR-' + new mongoose.Types.ObjectId().toString().slice(-8),
    customerId: customer._id, itemName: 'Regular Test Box', ply: 5,
    dimensions: { length: 12, width: 8, height: 6 },
    sourceSheetId: new mongoose.Types.ObjectId(),
    quantityAtRotary: 10, rotaryDate: new Date(date + 'T00:00:00+05:30'),
    rotaryOperator: 'Rotary integration operator', rotaryMachine: 'Rotary-1',
    materialCost: 1000, costBreakdown: { totalCost: 1000 },
    recordedBy: (await User.findOne({ role: 'admin' }))._id
  });
  let finishedId;
  try {
    const rs = await api('/api/factory-stages/' + batch._id + '/rs', {
      method: 'POST',
      body: { processDate: date, operatorName: 'RS operator', machineName: 'RS-1', outputQuantity: 9, rejectedQuantity: 1, notes: '' }
    });
    assert.equal(rs.status, 200, rs.data.message);
    assert.equal(rs.data.batch.status, 'stitching_pending');

    const stitching = await api('/api/factory-stages/' + batch._id + '/stitching', {
      method: 'POST',
      body: { processDate: date, operatorName: 'Stitching operator', machineName: 'Stitch-1', outputQuantity: 8, rejectedQuantity: 1, notes: '' }
    });
    assert.equal(stitching.status, 201, stitching.data.message);
    finishedId = stitching.data.finished._id;
    const finished = await FinishedBox.findById(finishedId);
    assert.equal(finished.constructionType, 'regular');
    assert.equal(finished.jointType, 'stitched');
    assert.equal(finished.quantityProduced, 8);
  } finally {
    if (dispatchChallan) await Dispatch.deleteOne({ challanNumber: dispatchChallan });
    if (finishedId) {
      await StockMovement.deleteMany({ referenceId: finishedId });
      await FinishedBox.deleteOne({ _id: finishedId });
    }
    await BoxProductionBatch.deleteOne({ _id: batch._id });
    await Party.deleteOne({ _id: customer._id });
  }
});

test('die-cut boxes flow from Duplex printing through Pasting directly to Die-cutting and Finished Goods', async () => {
  const date = '2026-12-28';
  const customer = await Party.create({ name: 'Die-cut Workflow Customer', type: 'Customer', city: 'Gwalior', stateCode: '23' });
  const supplier = await Party.create({ name: 'Die-cut Duplex Supplier', type: 'Supplier', city: 'Gwalior', stateCode: '23' });
  const suffix = new mongoose.Types.ObjectId().toString().slice(-8);
  const facing = await FacingMaterialBatch.create({
    companyKey: 'sk-packaging',
    batchNumber: 'FM-DUPLEX-' + suffix,
    materialType: 'duplex',
    lengthInches: 20, widthInches: 30, sheetCount: 10,
    receivedWeightKg: mongoose.Types.Decimal128.fromString('20'),
    remainingWeightKg: mongoose.Types.Decimal128.fromString('20'),
    remainingSheets: 10,
    ratePerKg: mongoose.Types.Decimal128.fromString('100'),
    totalValue: mongoose.Types.Decimal128.fromString('2000'),
    supplierName: supplier.name, sourcePartyId: supplier._id,
    stockLocationType: 'godown', stockLocationLabel: 'SK Godown',
    inwardDate: new Date(date + 'T00:00:00+05:30'),
    recordedBy: (await User.findOne({ role: 'admin' }))._id
  });
  const twoPly = await CorrugatedSheet.create({
    companyKey: 'sk-packaging', ply: 2, lengthInches: 20, widthInches: 30,
    sheetCount: 10, totalWeightKg: mongoose.Types.Decimal128.fromString('20'),
    unitCostPerKg: mongoose.Types.Decimal128.fromString('50'),
    costingStatus: 'available', status: 'available'
  });
  const spec = await ProductSpecification.create({
    companyKey: 'sk-packaging',
    customerId: customer._id, productName: 'Die-cut Test Carton', ply: 3,
    constructionType: 'die_cut', jointType: 'locking', dieReference: 'DIE-IT-01',
    dimensions: { length: 12, width: 8, height: 4 },
    sheetSpecification: { lengthInches: 20, widthInches: 30 },
    sheetsPerBox: 1, expectedKgPerBox: mongoose.Types.Decimal128.fromString('3'),
    isActive: true
  });
  let printedBatchId, pastedSheetId, finishedId, dieRunId, pasteRunId, dispatchChallan;
  try {
    const printing = await api('/api/printing/duplex-runs', {
      method: 'POST',
      body: {
        sourceType: 'duplex', duplexBatchId: String(facing._id),
        printDate: date, operatorName: 'Duplex print operator', machineName: 'Offset-1',
        printDescription: 'Die-cut artwork', sheetsConsumed: 10,
        outputSheetCount: 10, rejectedSheets: 0, outputWeightKg: 19,
        rejectedWeightKg: 0, printingCost: 20, notes: 'Integration test'
      }
    });
    assert.equal(printing.status, 201, printing.data.message);
    printedBatchId = printing.data.batch._id;
    assert.equal(printing.data.batch.sourceType, 'duplex');
    assert.equal(String(printing.data.batch.sourceFacingBatchId), String(facing._id));

    const pasting = await api('/api/pasting/runs', {
      method: 'POST',
      body: {
        runDate: date, operatorName: 'Pasting operator', machineName: 'Pasting-1',
        sourceSheetId: String(twoPly._id), printedSheetBatchId: String(printedBatchId),
        productSpecificationId: String(spec._id),
        sheetsConsumed: 10, facingSheetsConsumed: 10, outputSheetCount: 10,
        outputWeightKg: 37, adhesiveWeightKg: 0.5, wasteWeightKg: 1,
        rawMaterialConsumptions: [], notes: 'Die-cut integration test'
      }
    });
    assert.equal(pasting.status, 201, pasting.data.message);
    pasteRunId = pasting.data.run._id;
    pastedSheetId = pasting.data.outputSheet._id;
    assert.equal(pasting.data.outputSheet.constructionType, 'die_cut');
    assert.equal(pasting.data.outputSheet.dieReference, 'DIE-IT-01');
    assert.equal(pasting.data.outputSheet.sheetCount, 10);
    assert.equal(pasting.data.message.includes('waiting in the Die-cutting queue'), true);

    const rotaryOptions = await api('/api/conversion/sheets');
    assert.equal(rotaryOptions.status, 200);
    assert.ok(!rotaryOptions.data.sheets.some(row => String(row._id) === String(pastedSheetId)),
      'Die-cut pasted stock must not appear in the normal Rotary queue');

    const dieQueue = await api('/api/die-cutting/ready');
    assert.equal(dieQueue.status, 200);
    assert.ok(dieQueue.data.sheets.some(row => String(row._id) === String(pastedSheetId)));

    const dieCut = await api('/api/die-cutting/runs', {
      method: 'POST',
      body: {
        sourceSheetId: String(pastedSheetId), processDate: date,
        operatorName: 'Die-cut operator', machineName: 'Die-cutter-1',
        goodBoxCount: 9, rejectedSheetCount: 1, notes: 'Integration test'
      }
    });
    assert.equal(dieCut.status, 201, dieCut.data.message);
    dieRunId = dieCut.data.run._id;
    finishedId = dieCut.data.finished._id;
    assert.equal(dieCut.data.finished.constructionType, 'die_cut');
    assert.equal(dieCut.data.finished.jointType, 'locking');
    assert.equal(dieCut.data.finished.dieReference, 'DIE-IT-01');
    assert.equal(dieCut.data.finished.quantityProduced, 9);
    assert.equal(dieCut.data.finished.qualityStatus, 'pending');
    assert.equal(String(dieCut.data.finished.dieCutRunId), String(dieRunId));

    const quality = await api('/api/dispatch/finished-goods/' + finishedId + '/quality', {
      method: 'PATCH',
      body: { qualityStatus: 'approved', qualityNotes: 'Passed die-cut workflow integration test.' }
    });
    assert.equal(quality.status, 200, quality.data.message);

    const dispatch = await api('/api/dispatch', {
      method: 'POST',
      body: {
        customerId: String(customer._id),
        dispatchDate: date,
        vehicleNumber: 'TEST-DC-01',
        driverName: 'Integration Test Driver',
        boxes: [{ boxId: String(finishedId), dispatchQuantity: 9 }]
      }
    });
    assert.equal(dispatch.status, 201, dispatch.data.message);
    dispatchChallan = dispatch.data.challanNumber;
    const shippedFinished = await FinishedBox.findById(finishedId);
    assert.equal(shippedFinished.quantityAvailable, 0);
    assert.equal(shippedFinished.status, 'dispatched');

    const normalQueueAgain = await api('/api/conversion/sheets');
    assert.equal(normalQueueAgain.status, 200);
    assert.ok(!normalQueueAgain.data.sheets.some(row => String(row._id) === String(pastedSheetId)));
  } finally {
    if (finishedId) {
      await StockMovement.deleteMany({ referenceId: finishedId });
      await FinishedBox.deleteOne({ _id: finishedId });
    }
    if (dieRunId) await DieCutRun.deleteOne({ _id: dieRunId });
    if (pastedSheetId) {
      await StockMovement.deleteMany({ referenceId: pastedSheetId });
      await CorrugatedSheet.deleteOne({ _id: pastedSheetId });
    }
    if (pasteRunId) await PastingRun.deleteOne({ _id: pasteRunId });
    if (printedBatchId) {
      await StockMovement.deleteMany({ referenceId: printedBatchId });
      await PrintedSheetBatch.deleteOne({ _id: printedBatchId });
    }
    await StockMovement.deleteMany({ referenceId: { $in: [facing._id, twoPly._id] } });
    await FacingMaterialBatch.deleteOne({ _id: facing._id });
    await CorrugatedSheet.deleteOne({ _id: twoPly._id });
    await ProductSpecification.deleteOne({ _id: spec._id });
    await Party.deleteMany({ _id: { $in: [customer._id, supplier._id] } });
  }
});
