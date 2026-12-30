const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildPartyStatement,
  aggregatePartyItemSales,
  calculateInwardReceiptValue
} = require('../src/utils/reportCentre.helpers');

test('party statement carries forward opening balance and calculates running balance', () => {
  const ledger = [
    { _id: '1', date: '2026-01-01', type: 'Opening Balance', debit: 100, credit: 0 },
    { _id: '2', date: '2026-01-12', type: 'Tax Invoice', ref: 'INV-1', debit: 500, credit: 0 },
    { _id: '3', date: '2026-01-18', type: 'Payment Received', debit: 0, credit: 200 },
    { _id: '4', date: '2026-02-02', type: 'Tax Invoice', ref: 'INV-2', debit: 300, credit: 0 }
  ];
  const result = buildPartyStatement(ledger, new Date('2026-01-10T00:00:00+05:30'), new Date('2026-02-01T00:00:00+05:30'));
  assert.equal(result.openingBalance, 100);
  assert.equal(result.debitTotal, 500);
  assert.equal(result.creditTotal, 200);
  assert.equal(result.closingBalance, 400);
  assert.deepEqual(result.entries.map(row => row.balance), [600, 400]);
});

test('party-wise item sales groups by party, item and unit', () => {
  const rows = aggregatePartyItemSales([
    { _id: 'a', invoiceNumber: 'INV-1', customerId: { _id: 'p1', name: 'Alpha' }, items: [{ itemName: 'Box A', unit: 'Nos', quantity: 10, rate: 5, taxableAmount: 50 }] },
    { _id: 'b', invoiceNumber: 'INV-2', customerId: { _id: 'p1', name: 'Alpha' }, items: [{ itemName: 'Box A', unit: 'Nos', quantity: 5, rate: 6, taxableAmount: 30 }, { itemName: 'Box B', unit: 'Nos', quantity: 2, rate: 20, taxableAmount: 40 }] },
    { _id: 'c', invoiceNumber: 'INV-3', customerId: { _id: 'p2', name: 'Beta' }, items: [{ itemName: 'Box A', unit: 'Nos', quantity: 3, rate: 5, taxableAmount: 15 }] }
  ]);
  const alphaA = rows.find(row => row.partyName === 'Alpha' && row.itemName === 'Box A');
  assert.equal(alphaA.quantity, 15);
  assert.equal(alphaA.taxableSales, 80);
  assert.equal(alphaA.invoiceCount, 2);
  assert.equal(rows.length, 3);
});

test('purchase stock-inward value includes material value and recorded charges', () => {
  assert.equal(calculateInwardReceiptValue({
    lines: [
      { totalWeightKg: 100, ratePerKg: 20, freightCharges: 250, otherCharges: 50 },
      { totalWeightKg: 50, ratePerKg: 22, freightCharges: 100, otherCharges: 0 }
    ]
  }), 5400);
});
