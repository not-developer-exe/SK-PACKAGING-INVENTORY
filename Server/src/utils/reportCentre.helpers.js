const number = value => Number(value?.toString?.() ?? value ?? 0);

function buildPartyStatement(ledger = [], fromDate, toExclusive) {
  const sorted = [...ledger].sort((a, b) =>
    new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime() ||
    String(a._id || '').localeCompare(String(b._id || ''))
  );
  let openingBalance = 0;
  const periodEntries = [];
  for (const entry of sorted) {
    const date = new Date(entry.date || 0);
    const delta = number(entry.debit) - number(entry.credit);
    if (fromDate && date < fromDate) openingBalance += delta;
    else if ((!fromDate || date >= fromDate) && (!toExclusive || date < toExclusive)) periodEntries.push(entry);
  }
  openingBalance = Number(openingBalance.toFixed(2));
  let runningBalance = openingBalance;
  const entries = periodEntries.map(entry => {
    const debit = number(entry.debit);
    const credit = number(entry.credit);
    runningBalance = Number((runningBalance + debit - credit).toFixed(2));
    return {
      id: String(entry._id || ''),
      date: entry.date,
      type: entry.type || '',
      reference: entry.ref || '',
      debit: Number(debit.toFixed(2)),
      credit: Number(credit.toFixed(2)),
      balance: runningBalance
    };
  });
  const debitTotal = Number(entries.reduce((sum, entry) => sum + entry.debit, 0).toFixed(2));
  const creditTotal = Number(entries.reduce((sum, entry) => sum + entry.credit, 0).toFixed(2));
  return {
    openingBalance,
    debitTotal,
    creditTotal,
    closingBalance: Number((openingBalance + debitTotal - creditTotal).toFixed(2)),
    entries
  };
}

function aggregatePartyItemSales(invoices = []) {
  const groups = new Map();
  for (const invoice of invoices) {
    const partyId = String(invoice.customerId?._id || invoice.customerId || '');
    const partyName = invoice.customerId?.name || invoice.customerName || 'Unknown party';
    for (const item of invoice.items || []) {
      const itemName = String(item.itemName || 'Unspecified item').trim();
      const unit = String(item.unit || 'Nos').trim();
      const key = [partyId, itemName.toLowerCase(), unit.toLowerCase()].join('|');
      const row = groups.get(key) || {
        partyId,
        partyName,
        itemName,
        unit,
        quantity: 0,
        taxableSales: 0,
        invoiceIds: new Set()
      };
      row.quantity += number(item.quantity);
      row.taxableSales += number(item.taxableAmount ?? (number(item.quantity) * number(item.rate)));
      row.invoiceIds.add(String(invoice._id || invoice.invoiceNumber || ''));
      groups.set(key, row);
    }
  }
  return [...groups.values()].map(row => ({
    partyId: row.partyId,
    partyName: row.partyName,
    itemName: row.itemName,
    unit: row.unit,
    quantity: Number(row.quantity.toFixed(3)),
    averageRate: row.quantity ? Number((row.taxableSales / row.quantity).toFixed(2)) : 0,
    taxableSales: Number(row.taxableSales.toFixed(2)),
    invoiceCount: row.invoiceIds.size
  })).sort((a, b) => b.taxableSales - a.taxableSales);
}

function calculateInwardReceiptValue(receipt) {
  return Number((receipt.lines || []).reduce((sum, line) =>
    sum + number(line.totalWeightKg) * number(line.ratePerKg) +
      number(line.freightCharges) + number(line.otherCharges), 0).toFixed(2));
}

module.exports = { buildPartyStatement, aggregatePartyItemSales, calculateInwardReceiptValue };
