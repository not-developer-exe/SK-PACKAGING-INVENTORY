const DEFAULT_ACCOUNTANT_PERMISSIONS = Object.freeze({
  'dashboard.view': true, 'stock.view': true, 'inward.view': true, 'inward.create': true, 'inward.post': true,
  'reelCutting.view': true, 'reelCutting.record': true, 'production.view': true, 'production.record': true, 'production.plan': true,
  'pasting.view': true, 'pasting.receive': true, 'pasting.record': true, 'conversion.view': true, 'conversion.record': true,
  'jobWork.view': true, 'jobWork.issue': true, 'jobWork.receive': true, 'dispatch.view': true, 'dispatch.create': true,
  'sales.view': true, 'sales.create': true, 'sales.issue': true, 'parties.view': true, 'parties.create': true, 'parties.edit': true,
  'parties.record': true, 'expenses.view': true, 'expenses.create': true, 'finance.view': true, 'finance.record': true,
  'finance.accounts.manage': false, 'stockReconciliation.view': false, 'stockReconciliation.record': false,
  'waste.view': true, 'waste.record': true, 'rawMaterials.view': true, 'rawMaterials.create': true,
  'rawMaterials.movement': true, 'rawMaterials.edit': true, 'tukde.view': true, 'tukde.manage': true,
  'reports.view': true, 'products.view': true, 'products.manage': true
});

const PERMISSION_KEYS = Object.freeze(Object.keys(DEFAULT_ACCOUNTANT_PERMISSIONS));
const allDisabled = () => Object.fromEntries(PERMISSION_KEYS.map(key => [key, false]));
const withPermissions = enabled => Object.freeze({ ...allDisabled(), ...enabled });

const DEFAULT_MANAGER_PERMISSIONS = Object.freeze({
  ...DEFAULT_ACCOUNTANT_PERMISSIONS,
  'stockReconciliation.view': true,
  'stockReconciliation.record': true
});

const DEFAULT_OFFICE_STAFF_PERMISSIONS = withPermissions({
  'dashboard.view': true, 'stock.view': true, 'inward.view': true, 'inward.create': true, 'inward.post': true,
  'sales.view': true, 'sales.create': true, 'sales.issue': true, 'parties.view': true, 'parties.create': true,
  'parties.edit': true, 'parties.record': true, 'expenses.view': true, 'expenses.create': true, 'finance.view': true,
  'finance.record': true, 'reports.view': true, 'rawMaterials.view': true, 'tukde.view': true,
  'conversion.view': true, 'dispatch.view': true, 'products.view': true
});

const DEFAULT_WORKER_PERMISSIONS = withPermissions({
  'dashboard.view': true, 'stock.view': true, 'reelCutting.view': true, 'reelCutting.record': true,
  'production.view': true, 'production.record': true, 'pasting.view': true, 'pasting.receive': true,
  'pasting.record': true, 'conversion.view': true, 'conversion.record': true, 'jobWork.view': true,
  'jobWork.issue': true, 'jobWork.receive': true, 'dispatch.view': true, 'rawMaterials.view': true,
  'rawMaterials.movement': true, 'tukde.view': true, 'waste.view': true, 'products.view': true
});

const ROLE_PRESETS = Object.freeze([
  { value: 'accountant', label: 'Accountant', description: 'Accounts, sales, inventory and day-to-day office operations.', permissions: DEFAULT_ACCOUNTANT_PERMISSIONS },
  { value: 'manager', label: 'Manager', description: 'Broad operational access, reporting and stock reconciliation; no user administration.', permissions: DEFAULT_MANAGER_PERMISSIONS },
  { value: 'office_staff', label: 'Office staff', description: 'Office, party, inward, invoice and finance workflows; no factory production posting.', permissions: DEFAULT_OFFICE_STAFF_PERMISSIONS },
  { value: 'worker', label: 'Worker', description: 'Factory floor and material movement workflows; no sales or finance access.', permissions: DEFAULT_WORKER_PERMISSIONS }
]);
const NON_ADMIN_ROLES = Object.freeze(ROLE_PRESETS.map(role => role.value));
const ROLE_PERMISSION_MAP = Object.freeze(Object.fromEntries(ROLE_PRESETS.map(role => [role.value, role.permissions])));

function defaultPermissionsForRole(role = 'accountant') {
  return { ...(ROLE_PERMISSION_MAP[role] || DEFAULT_ACCOUNTANT_PERMISSIONS) };
}
function normalizePermissions(value, role = 'accountant') {
  const supplied = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const defaults = defaultPermissionsForRole(role);
  return Object.fromEntries(PERMISSION_KEYS.map(key => [key, typeof supplied[key] === 'boolean' ? supplied[key] : defaults[key]]));
}

module.exports = {
  DEFAULT_ACCOUNTANT_PERMISSIONS, DEFAULT_MANAGER_PERMISSIONS, DEFAULT_OFFICE_STAFF_PERMISSIONS,
  DEFAULT_WORKER_PERMISSIONS, ROLE_PRESETS, NON_ADMIN_ROLES, PERMISSION_KEYS, defaultPermissionsForRole, normalizePermissions
};
