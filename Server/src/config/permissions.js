const DEFAULT_ACCOUNTANT_PERMISSIONS = Object.freeze({
  'dashboard.view': true,
  'stock.view': true,
  'inward.view': true,
  'inward.create': true,
  'inward.post': true,
  'reelCutting.view': true,
  'reelCutting.record': true,
  'production.view': true,
  'production.record': true,
  'production.plan': true,
  'pasting.view': true,
  'pasting.receive': true,
  'pasting.record': true,
  'conversion.view': true,
  'conversion.record': true,
  'jobWork.view': true,
  'jobWork.issue': true,
  'jobWork.receive': true,
  'dispatch.view': true,
  'dispatch.create': true,
  'sales.view': true,
  'sales.create': true,
  'sales.issue': true,
  'parties.view': true,
  'parties.create': true,
  'parties.edit': true,
  'parties.record': true,
  'expenses.view': true,
  'expenses.create': true,
  'finance.view': true,
  'finance.record': true,
  'finance.accounts.manage': false,
  'stockReconciliation.view': false,
  'stockReconciliation.record': false,
  'waste.view': true,
  'waste.record': true,
  'rawMaterials.view': true,
  'rawMaterials.create': true,
  'rawMaterials.movement': true,
  'rawMaterials.edit': true,
  'tukde.view': true,
  'tukde.manage': true,
  'reports.view': true,
  'products.view': true,
  'products.manage': true
});

const PERMISSION_KEYS = Object.freeze(Object.keys(DEFAULT_ACCOUNTANT_PERMISSIONS));

function normalizePermissions(value) {
  const supplied = value && typeof value === 'object' && !Array.isArray(value)
    ? value
    : {};
  return Object.fromEntries(PERMISSION_KEYS.map((key) => [
    key,
    typeof supplied[key] === 'boolean' ? supplied[key] : DEFAULT_ACCOUNTANT_PERMISSIONS[key]
  ]));
}

module.exports = {
  DEFAULT_ACCOUNTANT_PERMISSIONS,
  PERMISSION_KEYS,
  normalizePermissions
};
