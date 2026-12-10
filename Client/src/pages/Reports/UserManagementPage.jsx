import React, { useEffect, useState } from 'react';
import { KeyRound, ShieldCheck, UserPlus, Users, SlidersHorizontal, Save, RotateCcw, LockKeyhole } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import axiosClient from '../../api/axiosClient';

const blank = { name: '', email: '', password: '', role: 'office_staff' };
const roleLabels = { accountant: 'Accountant', manager: 'Manager', office_staff: 'Office staff', worker: 'Worker' };
const OWNER_EMAIL = 'official.additya.singh@gmail.com';

const permissionGroups = [
  {
    title: 'Overview & reports',
    rows: [
      { label: 'Dashboard', actions: [{ key: 'dashboard.view', label: 'View' }] },
      { label: 'Business reports', actions: [{ key: 'reports.view', label: 'View' }] }
    ]
  },
  {
    title: 'Inventory',
    rows: [
      { label: 'Reel stock & stock register', actions: [{ key: 'stock.view', label: 'View' }] },
      { label: 'Stock inward', actions: [{ key: 'inward.view', label: 'View' }, { key: 'inward.create', label: 'Create' }, { key: 'inward.post', label: 'Post receipt' }] },
      { label: 'Reel cutting', actions: [{ key: 'reelCutting.view', label: 'View' }, { key: 'reelCutting.record', label: 'Record' }] },
      { label: 'Raw materials', actions: [{ key: 'rawMaterials.view', label: 'View' }, { key: 'rawMaterials.create', label: 'Create' }, { key: 'rawMaterials.movement', label: 'Move stock' }, { key: 'rawMaterials.edit', label: 'Edit units' }] },
      { label: 'Tukde & offcuts', actions: [{ key: 'tukde.view', label: 'View' }, { key: 'tukde.manage', label: 'Manage' }] }
    ]
  },
  {
    title: 'Factory operations',
    rows: [
      { label: 'Production', actions: [{ key: 'production.view', label: 'View' }, { key: 'production.record', label: 'Record' }, { key: 'production.plan', label: 'Plan & update' }] },
      { label: 'Pasting', actions: [{ key: 'pasting.view', label: 'View' }, { key: 'pasting.receive', label: 'Receive material' }, { key: 'pasting.record', label: 'Record run' }] },
      { label: 'Box conversion', actions: [{ key: 'conversion.view', label: 'View' }, { key: 'conversion.record', label: 'Record' }] },
      { label: 'Outside job work', actions: [{ key: 'jobWork.view', label: 'View' }, { key: 'jobWork.issue', label: 'Issue material' }, { key: 'jobWork.receive', label: 'Receive material' }] },
      { label: 'Dispatch', actions: [{ key: 'dispatch.view', label: 'View' }, { key: 'dispatch.create', label: 'Create challan' }] },
      { label: 'Waste & scrap', actions: [{ key: 'waste.view', label: 'View' }, { key: 'waste.record', label: 'Record sale / entry' }] }
    ]
  },
  {
    title: 'Accounts & business',
    rows: [
      { label: 'Sales invoices', actions: [{ key: 'sales.view', label: 'View' }, { key: 'sales.create', label: 'Create' }, { key: 'sales.issue', label: 'Issue invoice' }] },
      { label: 'Customers & suppliers', actions: [{ key: 'parties.view', label: 'View' }, { key: 'parties.create', label: 'Create' }, { key: 'parties.edit', label: 'Edit' }, { key: 'parties.record', label: 'Record transaction' }] },
      { label: 'Expenses', actions: [{ key: 'expenses.view', label: 'View' }, { key: 'expenses.create', label: 'Record' }] },
      { label: 'Bank & cash', actions: [{ key: 'finance.view', label: 'View' }, { key: 'finance.record', label: 'Record transaction' }, { key: 'finance.accounts.manage', label: 'Add / edit / deactivate accounts' }] },
      { label: 'Physical stock reconciliation', actions: [{ key: 'stockReconciliation.view', label: 'View & history' }, { key: 'stockReconciliation.record', label: 'Post reconciliation' }] },
      { label: 'Product details', actions: [{ key: 'products.view', label: 'View' }, { key: 'products.manage', label: 'Manage' }] }
    ]
  }
];

const allPermissionKeys = permissionGroups.flatMap((group) => group.rows.flatMap((row) => row.actions.map((action) => action.key)));

export default function UserManagementPage() {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState([]);
  const [rolePresets, setRolePresets] = useState([]);
  const [form, setForm] = useState(blank);
  const [passwords, setPasswords] = useState({});
  const [permissionDrafts, setPermissionDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await axiosClient.get('/users');
      const loadedUsers = data.users || [];
      setUsers(loadedUsers);
      setRolePresets(data.roles || []);
      setPermissionDrafts(Object.fromEntries(loadedUsers.map((item) => [item.id, item.permissions || {}])));
      setError('');
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to load user accounts.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const createUser = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const { data } = await axiosClient.post('/users', form);
      setUsers((current) => [...current, data.user]);
      setPermissionDrafts((current) => ({ ...current, [data.user.id]: data.user.permissions || {} }));
      setForm(blank);
      setSuccess('User account created with its role preset. You can customize its permissions below.');
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to create user.');
    } finally {
      setSaving(false);
    }
  };

  const update = async (id, payload, message) => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const { data } = await axiosClient.patch('/users/' + id, payload);
      setUsers((current) => current.map((item) => item.id === id ? data.user : item));
      setPermissionDrafts((current) => ({ ...current, [id]: data.user.permissions || current[id] || {} }));
      setPasswords((current) => ({ ...current, [id]: '' }));
      setSuccess(message);
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to update user.');
    } finally {
      setSaving(false);
    }
  };

  const setPermission = (userId, key, value) => {
    setPermissionDrafts((current) => ({
      ...current,
      [userId]: { ...(current[userId] || {}), [key]: value }
    }));
  };

  const savePermissions = (item) => update(
    item.id,
    { permissions: permissionDrafts[item.id] || {} },
    'Operation permissions saved for ' + item.name + '.'
  );

  const restoreStandardAccess = (item) => {
    const preset = rolePresets.find((role) => role.value === item.role);
    if (!preset) return;
    setPermissionDrafts((current) => ({ ...current, [item.id]: { ...preset.permissions } }));
  };

  const activeAdmins = users.filter((item) => item.role === 'admin' && item.isActive).length;
  const isOwner = (item) => item.email?.trim().toLowerCase() === OWNER_EMAIL;
  const permissionCount = (item) => allPermissionKeys.filter((key) => permissionDrafts[item.id]?.[key] === true).length;
  const permissionsChanged = (item) => allPermissionKeys.some((key) =>
    (permissionDrafts[item.id]?.[key] === true) !== (item.permissions?.[key] === true)
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="rounded-2xl border border-[#d49a6a]/20 bg-gradient-to-r from-[#101b2d] to-[#243a53] p-6 text-white sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#d49a6a]/35 bg-[#c98652]/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#e3b58e]">
              <ShieldCheck size={13} /> Owner controls
            </div>
            <h1 className="mt-3 text-2xl font-bold tracking-tight">Users & operation permissions</h1>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-300">Choose exactly which areas each staff account can view, create, record or process. Changes are enforced by the API, not just hidden from the menu.</p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.06] px-4 py-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">Active owner accounts</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-[#e3b58e]">{activeAdmins}</p>
          </div>
        </div>
      </header>

      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {success && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{success}</p>}

      <form onSubmit={createUser} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-center gap-2"><UserPlus size={18} className="text-[#a7653c]" /><h2 className="font-semibold text-slate-900">Create staff account</h2></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium text-slate-700">Full name<input required minLength="2" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-[#c98652]" /></label>
          <label className="text-sm font-medium text-slate-700">Email address<input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-[#c98652]" /></label>
          <label className="text-sm font-medium text-slate-700">Initial password<input required minLength="12" maxLength="128" type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-[#c98652]" /><span className="mt-1 block text-xs font-normal text-slate-500">Minimum 12 characters.</span></label>
          <label className="text-sm font-medium text-slate-700">Role<select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 font-normal"><option value="accountant">Accountant</option><option value="manager">Manager</option><option value="office_staff">Office staff</option><option value="worker">Worker</option></select></label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500">Choose a role preset to start with sensible access. You can customize its permissions after creation.</p>
          <button disabled={saving} className="rounded-lg bg-[#172337] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#263b56] disabled:opacity-50">{saving ? 'Saving…' : 'Create account'}</button>
        </div>
      </form>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
          <div className="flex items-center gap-2"><Users size={18} className="text-[#a7653c]" /><div><h2 className="font-semibold text-slate-900">Existing accounts</h2><p className="mt-0.5 text-xs text-slate-500">Expand a staff account to configure individual operations.</p></div></div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">{users.length} account{users.length === 1 ? '' : 's'}</span>
        </div>
        {loading ? <p className="p-6 text-sm text-slate-500">Loading accounts…</p> : (
          <div className="divide-y divide-slate-100">
            {users.map((item) => {
              const owner = isOwner(item);
              const draft = permissionDrafts[item.id] || item.permissions || {};
              return (
                <article key={item.id} className="space-y-4 p-5 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#c98652]/10 font-bold text-[#9b5e35]">{(item.name || item.email || 'U').slice(0, 1).toUpperCase()}</div>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900">{item.name} {item.id === currentUser?.id && <span className="text-xs font-normal text-slate-500">(you)</span>}</p>
                        <p className="truncate text-sm text-slate-500">{item.email}</p>
                        <p className="mt-1 text-[11px] text-slate-400">Created {item.createdAt ? new Date(item.createdAt).toLocaleDateString('en-IN') : '—'}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={'rounded-full px-3 py-1 text-xs font-semibold ' + (item.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500')}>{item.isActive ? 'Active' : 'Deactivated'}</span>
                      <span className={'rounded-full px-3 py-1 text-xs font-semibold ' + (owner ? 'bg-[#c98652]/10 text-[#92562f]' : 'bg-slate-100 text-slate-600')}>{owner ? 'Owner · Full access' : (roleLabels[item.role] || 'Staff')}</span>
                    </div>
                  </div>

                  {!owner && (
                    <details className="group rounded-xl border border-slate-200 bg-slate-50/70">
                      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                        <span className="flex items-center gap-2 text-sm font-semibold text-slate-800"><SlidersHorizontal size={16} className="text-[#a7653c]" /> Configure operations</span>
                        <span className="flex items-center gap-3 text-xs text-slate-500"><span>{permissionCount(item)} / {allPermissionKeys.length} enabled</span><span className="font-semibold text-[#a7653c] group-open:hidden">Open</span><span className="hidden font-semibold text-[#a7653c] group-open:inline">Close</span></span>
                      </summary>
                      <div className="space-y-4 border-t border-slate-200 p-4">
                        {permissionGroups.map((group) => (
                          <div key={group.title}>
                            <h3 className="mb-2 text-[10px] font-bold uppercase tracking-[0.15em] text-slate-500">{group.title}</h3>
                            <div className="grid gap-2 lg:grid-cols-2">
                              {group.rows.map((row) => (
                                <div key={row.label} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-3 py-2.5">
                                  <span className="text-xs font-semibold text-slate-700">{row.label}</span>
                                  <div className="flex flex-wrap gap-x-3 gap-y-1.5">
                                    {row.actions.map((action) => (
                                      <label key={action.key} className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-600">
                                        <input
                                          type="checkbox"
                                          checked={draft[action.key] === true}
                                          disabled={saving}
                                          onChange={(event) => setPermission(item.id, action.key, event.target.checked)}
                                          className="h-3.5 w-3.5 accent-[#a7653c]"
                                        />
                                        {action.label}
                                      </label>
                                    ))}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
                          <button type="button" disabled={saving} onClick={() => restoreStandardAccess(item)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#9b5e35] disabled:opacity-50"><RotateCcw size={13} /> Restore standard access</button>
                          <button type="button" disabled={saving || !permissionsChanged(item)} onClick={() => savePermissions(item)} className="inline-flex items-center gap-2 rounded-lg bg-[#172337] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#263b56] disabled:cursor-not-allowed disabled:opacity-40"><Save size={14} /> {saving ? 'Saving…' : 'Save permissions'}</button>
                        </div>
                      </div>
                    </details>
                  )}

                  <div className="flex flex-wrap items-end gap-3">
                    <label className="text-xs text-slate-500">Role<select value={item.role} disabled={saving || owner} onChange={(e) => update(item.id, { role: e.target.value }, 'Role and default permissions updated for ' + item.email)} className="mt-1 block rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800"><option value="accountant">Accountant</option><option value="manager">Manager</option><option value="office_staff">Office staff</option><option value="worker">Worker</option>{owner && <option value="admin">Owner · Administrator</option>}</select></label>
                    <button disabled={saving || (item.id === currentUser?.id && item.isActive) || owner} onClick={() => update(item.id, { isActive: !item.isActive }, item.isActive ? 'Account deactivated.' : 'Account activated.')} className="rounded-lg border border-slate-200 px-3 py-2 text-sm disabled:opacity-40">{item.isActive ? 'Deactivate account' : 'Activate account'}</button>
                    <div className="flex min-w-[240px] flex-1 gap-2">
                      <input type="password" autoComplete="new-password" placeholder="New password (12+ chars)" value={passwords[item.id] || ''} onChange={(e) => setPasswords((current) => ({ ...current, [item.id]: e.target.value }))} className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                      <button type="button" disabled={saving || (passwords[item.id] || '').length < 12 || owner} onClick={() => update(item.id, { password: passwords[item.id] }, 'Password reset for ' + item.email)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm disabled:opacity-40"><KeyRound size={15} className="mr-1 inline" />Reset</button>
                    </div>
                  </div>
                  {owner && <p className="flex items-center gap-1.5 text-xs text-slate-500"><LockKeyhole size={13} /> The owner account always retains full administrator access and cannot be restricted from this screen.</p>}
                </article>
              );
            })}
            {!users.length && <p className="p-8 text-center text-sm text-slate-500">No user accounts found.</p>}
          </div>
        )}
      </section>
      <p className="flex items-start gap-2 text-xs leading-5 text-slate-500"><ShieldCheck size={14} className="mt-0.5 shrink-0" />Only the owner administrator can manage users and permissions. Existing high-risk administrator-only actions—such as invoice cancellation, data console access and account administration—remain restricted to the owner. Permission changes are written to the audit log.</p>
    </div>
  );
}
