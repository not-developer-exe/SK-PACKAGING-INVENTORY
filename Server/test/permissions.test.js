const test = require('node:test');
const assert = require('node:assert/strict');
const { ROLE_PRESETS, NON_ADMIN_ROLES, defaultPermissionsForRole, normalizePermissions } = require('../src/config/permissions');

test('staff role presets exclude administrator', () => {
  assert.deepEqual(NON_ADMIN_ROLES, ['accountant', 'manager', 'office_staff', 'worker']);
  assert.equal(ROLE_PRESETS.some(role => role.value === 'admin'), false);
});

test('worker preset is restricted to factory operations', () => {
  const permissions = defaultPermissionsForRole('worker');
  assert.equal(permissions['production.record'], true);
  assert.equal(permissions['conversion.record'], true);
  assert.equal(permissions['sales.view'], false);
  assert.equal(permissions['finance.view'], false);
});

test('office staff preset provides office workflows without factory posting', () => {
  const permissions = defaultPermissionsForRole('office_staff');
  assert.equal(permissions['sales.create'], true);
  assert.equal(permissions['finance.record'], true);
  assert.equal(permissions['production.record'], false);
  assert.equal(permissions['conversion.record'], false);
});

test('explicit permission overrides survive normalization', () => {
  const permissions = normalizePermissions({ 'sales.view': false }, 'accountant');
  assert.equal(permissions['sales.view'], false);
  assert.equal(permissions['production.view'], true);
});
