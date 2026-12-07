import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, Scale } from 'lucide-react';
import axiosClient from '../../api/axiosClient';
import { useAuth } from '../../context/AuthContext';

const emptyVerifyForm = { weightKg: '', widthInches: '', bf: '', gsm: '' };
const number = value => Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const money = value => '₹' + Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

export default function TukdeStockPage() {
  const { user } = useAuth();
  const canVerify = user?.role === 'admin';
  const [items, setItems] = useState([]);
  const [imports, setImports] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [qualityFilter, setQualityFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [weightFilter, setWeightFilter] = useState('all');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [selected, setSelected] = useState(null);
  const [verifyForm, setVerifyForm] = useState(emptyVerifyForm);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await axiosClient.get('/tukde-stock');
      setItems(data.items || []);
      setImports(data.imports || []);
      setSummary(data.summary || null);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Unable to load Tukde stock.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  // Freeze the page behind the modal without changing the user's place in the register.
  useEffect(() => {
    if (!selected) return;
    const scrollY = window.scrollY;
    const body = document.body;
    const previousStyles = {
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width
    };

    body.style.position = 'fixed';
    body.style.top = `-${scrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';

    return () => {
      Object.assign(body.style, previousStyles);
      window.scrollTo(0, scrollY);
    };
  }, [selected]);

  const filtered = useMemo(() => {
    const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter(item => {
      const qualityName = item.quality === 'GY' ? 'golden yellow gy' : 'natural';
      const statusName = item.status === 'pending_specification' ? 'needs specification pending'
        : item.status === 'partial' ? 'partially used partial'
          : item.status === 'consumed' ? 'consumed' : 'available';
      const searchable = [
        item.tukdeCode, item.sourceGroup, item.widthInches, item.bf, item.gsm,
        item.tukdeType, qualityName, item.quality, statusName, item.status,
        item.weightSource, item.remainingWeightKg, item.ratePerKg, item.stockValue
      ].join(' ').toLowerCase();
      return terms.every(term => searchable.includes(term)) &&
        (typeFilter === 'all' || item.tukdeType === typeFilter) &&
        (qualityFilter === 'all' || item.quality === qualityFilter) &&
        (statusFilter === 'all' || item.status === statusFilter) &&
        (weightFilter === 'all' || item.weightSource === weightFilter);
    });
  }, [items, search, typeFilter, qualityFilter, statusFilter, weightFilter]);

  const openVerify = item => {
    setSelected(item);
    setVerifyForm({
      weightKg: String(item.remainingWeightKg ?? ''),
      widthInches: item.widthInches == null ? '' : String(item.widthInches),
      bf: item.bf == null ? '' : String(item.bf),
      gsm: item.gsm == null ? '' : String(item.gsm)
    });
    setError('');
    setSuccess('');
  };

  const verify = async event => {
    event.preventDefault();
    if (!selected) return;
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const payload = { weightKg: Number(verifyForm.weightKg) };
      if (verifyForm.widthInches !== '') payload.widthInches = Number(verifyForm.widthInches);
      if (verifyForm.bf !== '') payload.bf = Number(verifyForm.bf);
      if (verifyForm.gsm !== '') payload.gsm = Number(verifyForm.gsm);
      const { data } = await axiosClient.patch('/tukde-stock/' + selected._id + '/verify', payload);
      setSuccess(data.message || 'Tukde item verified.');
      setSelected(null);
      await load();
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Unable to verify Tukde item.');
    } finally {
      setSaving(false);
    }
  };

  const statusLabel = item => item.status === 'pending_specification' ? 'Needs specification'
    : item.status === 'partial' ? 'Partially used'
      : item.status === 'consumed' ? 'Consumed' : 'Available';

  const statusClass = item => item.status === 'pending_specification' ? 'bg-amber-100 text-amber-800'
    : item.status === 'consumed' ? 'bg-slate-100 text-slate-600'
      : 'bg-emerald-100 text-emerald-800';

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Tukde & Offcut Stock</h1>
          <p className="mt-1 text-sm text-slate-500">Separate register for specified Tukde and mixed offcuts. Mixed pieces stay pending until their dimensions are confirmed.</p>
        </div>
        <button onClick={load} disabled={loading} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 disabled:opacity-60">
          <RefreshCw size={15} className="mr-2 inline" />Refresh
        </button>
      </header>

      {error && <p role="alert" className="rounded-lg border border-red-100 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {success && <p role="status" className="rounded-lg border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-700">{success}</p>}
      <p className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm leading-6 text-amber-900">Tukde is tracked separately from full reels. Mixed pieces cannot be issued because their dimensions are unknown. This register does not yet post Tukde consumption to production or reel cutting; that workflow will be connected after the unit-level opening data is verified.</p>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Tukde pieces" value={number(summary?.pieces)} detail="Unconsumed physical pieces" />
        <Metric label="Weight on hand" value={number(summary?.weightKg) + ' kg'} detail="Includes mixed pieces pending specification" />
        <Metric label="Estimated weights" value={number(summary?.estimatedPieces)} detail="Must be physically checked" />
        <Metric label="Needs specification" value={number(summary?.pendingSpecificationPieces)} detail="Not eligible for production issue" />
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="space-y-3 border-b border-slate-100 p-4">
          <div className="relative">
            <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search Tukde code, source, size, BF, GSM, quality or status…" className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" />
          </div>
          <div className="flex flex-wrap gap-2">
            <FilterButton active={typeFilter === 'all'} onClick={() => setTypeFilter('all')}>All types</FilterButton>
            <FilterButton active={typeFilter === 'specified'} onClick={() => setTypeFilter('specified')}>Specified</FilterButton>
            <FilterButton active={typeFilter === 'mixed'} onClick={() => setTypeFilter('mixed')}>Mixed</FilterButton>
            <span className="mx-1 hidden border-l border-slate-200 sm:inline" />
            <FilterButton active={qualityFilter === 'all'} onClick={() => setQualityFilter('all')}>All qualities</FilterButton>
            <FilterButton active={qualityFilter === 'Natural'} onClick={() => setQualityFilter('Natural')}>Natural</FilterButton>
            <FilterButton active={qualityFilter === 'GY'} onClick={() => setQualityFilter('GY')}>GY</FilterButton>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-xs font-medium text-slate-500">Status
              <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
                <option value="all">All statuses</option>
                <option value="available">Available</option>
                <option value="pending_specification">Needs specification</option>
                <option value="partial">Partially used</option>
                <option value="consumed">Consumed</option>
              </select>
            </label>
            <label className="text-xs font-medium text-slate-500">Weight basis
              <select value={weightFilter} onChange={e => setWeightFilter(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
                <option value="all">All weights</option>
                <option value="estimated">Estimated</option>
                <option value="verified">Verified</option>
              </select>
            </label>
          </div>
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
            <span>Showing <strong className="text-slate-700">{filtered.length}</strong> of {items.length} Tukde pieces</span>
            {(search || typeFilter !== 'all' || qualityFilter !== 'all' || statusFilter !== 'all' || weightFilter !== 'all') && (
              <button type="button" onClick={() => { setSearch(''); setTypeFilter('all'); setQualityFilter('all'); setStatusFilter('all'); setWeightFilter('all'); }} className="font-semibold text-blue-700 hover:text-blue-900">Clear filters</button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1150px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Tukde code</th>
                <th className="px-4 py-3">Type / source group</th>
                <th className="px-4 py-3">Specification</th>
                <th className="px-4 py-3">Quality</th>
                <th className="px-4 py-3 text-right">Weight kg</th>
                <th className="px-4 py-3">Weight basis</th>
                <th className="px-4 py-3 text-right">Rate / kg</th>
                <th className="px-4 py-3 text-right">Value</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map(item => (
                <tr key={item._id} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap px-4 py-3 font-semibold text-slate-900">{item.tukdeCode}</td>
                  <td className="px-4 py-3"><div className="font-medium capitalize">{item.tukdeType}</div><div className="text-xs text-slate-500">{item.sourceGroup}</div></td>
                  <td className="px-4 py-3">{item.tukdeType === 'mixed' ? 'Mixed / unspecified' : item.widthInches + ' in · BF ' + item.bf + ' · ' + item.gsm + ' GSM'}</td>
                  <td className="px-4 py-3">{item.quality === 'GY' ? 'Golden Yellow' : 'Natural'}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{number(item.remainingWeightKg)}</td>
                  <td className="px-4 py-3"><span className={'rounded-full px-2.5 py-1 text-xs font-medium ' + (item.weightSource === 'estimated' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800')}>{item.weightSource === 'estimated' ? 'Estimated' : 'Verified'}</span></td>
                  <td className="px-4 py-3 text-right">{money(item.ratePerKg)}</td>
                  <td className="px-4 py-3 text-right font-medium">{money(item.stockValue)}</td>
                  <td className="px-4 py-3"><span className={'rounded-full px-2.5 py-1 text-xs font-medium ' + statusClass(item)}>{statusLabel(item)}</span></td>
                  <td className="px-4 py-3"><button onClick={() => openVerify(item)} disabled={!canVerify || item.status === 'consumed' || item.status === 'partial'} title={!canVerify ? 'Admin access required to verify stock.' : undefined} className="whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-40"><Scale size={13} className="mr-1 inline" />{canVerify ? 'Verify' : 'Admin only'}</button></td>
                </tr>
              ))}
              {!loading && !filtered.length && <tr><td colSpan={10} className="p-10 text-center text-slate-500">{items.length ? 'No Tukde pieces match these filters. Try different terms or clear the filters.' : 'No Tukde opening stock has been posted yet. The register is ready for the workbook migration.'}</td></tr>}
              {loading && <tr><td colSpan={10} className="p-10 text-center text-slate-500">Loading Tukde stock…</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 p-4">
          <h2 className="font-semibold text-slate-900">Opening import history</h2>
          <p className="mt-1 text-xs text-slate-500">Each opening import has a unique reference and a linked stock movement trail.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Import reference</th><th className="px-4 py-3">Stock date</th><th className="px-4 py-3 text-right">Pieces</th><th className="px-4 py-3 text-right">Weight kg</th><th className="px-4 py-3 text-right">Opening value</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Posted by</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {imports.map(batch => <tr key={batch._id}><td className="px-4 py-3 font-semibold text-slate-900">{batch.importReference}</td><td className="px-4 py-3">{batch.stockDate ? new Date(batch.stockDate).toLocaleDateString('en-IN') : '—'}</td><td className="px-4 py-3 text-right tabular-nums">{number(batch.totalPieces)}</td><td className="px-4 py-3 text-right tabular-nums">{number(batch.totalWeightKg)}</td><td className="px-4 py-3 text-right font-medium">{money(batch.totalValue)}</td><td className="px-4 py-3 capitalize">{batch.status || 'posted'}</td><td className="px-4 py-3">{batch.createdBy?.name || '—'}</td></tr>)}
              {!imports.length && <tr><td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">No Tukde opening import has been posted yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

            {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/35 p-3 backdrop-blur-sm sm:p-5" onMouseDown={e => { if (e.target === e.currentTarget && !saving) setSelected(null); }}>
          <form onSubmit={verify} role="dialog" aria-modal="true" aria-labelledby="verify-tukde-title" className="my-auto max-h-[calc(100dvh-2rem)] w-full max-w-sm space-y-3 overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="verify-tukde-title" className="text-base font-semibold text-slate-900">Verify {selected.tukdeCode}</h2>
                <p className="mt-1 text-xs leading-5 text-slate-500">Confirm the measured weight. Add specifications only if known.</p>
              </div>
              <button type="button" onClick={() => setSelected(null)} disabled={saving} aria-label="Close verification" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40">×</button>
            </div>
            <label className="block text-sm font-medium text-slate-700">Physical weight (kg)
              <input required type="number" min="0.001" step="0.001" value={verifyForm.weightKg} onChange={e => setVerifyForm(v => ({ ...v, weightKg: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" />
            </label>
            <div className="grid grid-cols-3 gap-2">
              <label className="text-xs font-medium text-slate-600">Width (in)
                <input type="number" min="0.01" step="0.01" value={verifyForm.widthInches} onChange={e => setVerifyForm(v => ({ ...v, widthInches: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm outline-none focus:border-blue-500" />
              </label>
              <label className="text-xs font-medium text-slate-600">BF
                <input type="number" min="1" step="1" value={verifyForm.bf} onChange={e => setVerifyForm(v => ({ ...v, bf: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm outline-none focus:border-blue-500" />
              </label>
              <label className="text-xs font-medium text-slate-600">GSM
                <input type="number" min="1" step="1" value={verifyForm.gsm} onChange={e => setVerifyForm(v => ({ ...v, gsm: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm outline-none focus:border-blue-500" />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button type="button" onClick={() => setSelected(null)} disabled={saving} className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">Cancel</button>
              <button disabled={saving} className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60">{saving ? 'Saving…' : 'Save verification'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function Metric({ label, value, detail }) {
  return <div className="rounded-2xl border border-slate-200 bg-white p-5"><p className="text-sm font-medium text-slate-500">{label}</p><p className="mt-2 text-2xl font-bold text-slate-900">{value}</p><p className="mt-1 text-xs text-slate-500">{detail}</p></div>;
}

function FilterButton({ active, onClick, children }) {
  return <button type="button" onClick={onClick} className={'rounded-full border px-3 py-1.5 text-xs font-medium ' + (active ? 'border-blue-700 bg-blue-700 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-blue-50')}>{children}</button>;
}
