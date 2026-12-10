import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw, Search, Scale, ChevronDown, ChevronRight } from 'lucide-react';
import axiosClient from '../../api/axiosClient';
import { useAuth } from '../../context/AuthContext';

const emptyVerifyForm = { weightKg: '', widthInches: '', bf: '', gsm: '' };
const number = value => Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const money = value => '₹' + Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

function groupTukde(items) {
  const groups = new Map();
  items.forEach((item) => {
    const key = item.tukdeType === 'mixed'
      ? ['mixed', item.quality, item.sourceGroup, item.ratePerKg].join('|')
      : ['specified', item.quality, item.widthInches, item.bf, item.gsm, item.ratePerKg].join('|');
    let group = groups.get(key);
    if (!group) {
      group = {
        key, tukdeType: item.tukdeType, sourceGroup: item.sourceGroup, quality: item.quality,
        widthInches: item.widthInches, bf: item.bf, gsm: item.gsm,
        ratePerKg: Number(item.ratePerKg || 0), pieces: 0, remainingWeightKg: 0,
        originalWeightKg: 0, stockValue: 0, estimatedPieces: 0, verifiedPieces: 0,
        pendingPieces: 0, partialPieces: 0, units: []
      };
      groups.set(key, group);
    }
    const remaining = Number(item.remainingWeightKg || 0);
    group.pieces += 1;
    group.remainingWeightKg += remaining;
    group.originalWeightKg += Number(item.originalWeightKg || 0);
    group.stockValue += remaining * Number(item.ratePerKg || 0);
    if (item.weightSource === 'estimated') group.estimatedPieces += 1;
    else group.verifiedPieces += 1;
    if (item.status === 'pending_specification') group.pendingPieces += 1;
    if (item.status === 'partial') group.partialPieces += 1;
    group.units.push(item);
  });
  return Array.from(groups.values()).sort((a, b) => {
    if (a.quality !== b.quality) return a.quality === 'Natural' ? -1 : 1;
    if (a.tukdeType !== b.tukdeType) return a.tukdeType === 'specified' ? -1 : 1;
    if (a.bf !== b.bf) return (a.bf || 0) - (b.bf || 0);
    if (a.gsm !== b.gsm) return (a.gsm || 0) - (b.gsm || 0);
    return (a.widthInches || 0) - (b.widthInches || 0);
  });
}

function specificationLabel(group) {
  if (group.tukdeType === 'mixed') return group.sourceGroup.replace(/^Natural\s*[·-]\s*/i, '');
  return group.widthInches + ' in · ' + group.gsm + ' GSM · BF ' + group.bf;
}

export default function TukdeStockPage() {
  const { user } = useAuth();
  const canVerify = user?.role === 'admin' || user?.permissions?.['tukde.manage'] === true;
  const [items, setItems] = useState([]);
  const [imports, setImports] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [qualityFilter, setQualityFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [weightFilter, setWeightFilter] = useState('all');
  const [expandedGroup, setExpandedGroup] = useState(null);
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

  useEffect(() => {
    if (!selected) return;
    const scrollRoot = document.querySelector('[data-erp-scroll-root="true"]');
    if (!scrollRoot) return;
    const scrollTop = scrollRoot.scrollTop;
    const previousOverflowY = scrollRoot.style.overflowY;
    scrollRoot.style.overflowY = 'hidden';
    return () => {
      scrollRoot.style.overflowY = previousOverflowY;
      scrollRoot.scrollTop = scrollTop;
    };
  }, [selected]);

  const filtered = useMemo(() => {
    const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter(item => {
      const qualityName = item.quality === 'GY' ? 'golden yellow gy' : 'natural';
      const statusName = item.status === 'pending_specification' ? 'needs specification pending'
        : item.status === 'partial' ? 'partially used partial' : 'available';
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

  const groups = useMemo(() => groupTukde(filtered), [filtered]);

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

  const statusLabel = group => group.pendingPieces
    ? 'Needs specification'
    : group.partialPieces ? 'Partially used' : 'Available';

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Tukde & Offcut Stock</h1>
          <p className="mt-1 text-sm text-slate-500">Grouped by exact size, GSM, BF and quality from the 1 December 2026 closing workbook. Expand a line to inspect each physical piece.</p>
        </div>
        <button onClick={load} disabled={loading} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 disabled:opacity-60"><RefreshCw size={15} className="mr-2 inline" />Refresh</button>
      </header>

      {error && <p role="alert" className="rounded-lg border border-red-100 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {success && <p role="status" className="rounded-lg border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-700">{success}</p>}
      <p className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 text-sm leading-6 text-blue-900">Weights allocated within each workbook line remain estimated until physically checked. The two mixed lines are separate entries and cannot be issued until their specifications are confirmed.</p>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Tukde pieces" value={number(summary?.pieces)} detail="Current physical piece count" />
        <Metric label="Weight on hand" value={number(summary?.weightKg) + ' kg'} detail="Includes mixed pieces pending specification" />
        <Metric label="Estimated weights" value={number(summary?.estimatedPieces)} detail="Must be physically checked" />
        <Metric label="Needs specification" value={number(summary?.pendingSpecificationPieces)} detail="Mixed pieces not eligible for issue" />
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="space-y-3 border-b border-slate-100 p-4">
          <div className="relative"><Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search size, GSM, BF, Tukde code, quality or mixed line…" className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" /></div>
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
            <label className="text-xs font-medium text-slate-500">Status<select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"><option value="all">All current stock</option><option value="available">Available</option><option value="pending_specification">Needs specification</option><option value="partial">Partially used</option></select></label>
            <label className="text-xs font-medium text-slate-500">Weight basis<select value={weightFilter} onChange={e => setWeightFilter(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"><option value="all">All weights</option><option value="estimated">Estimated</option><option value="verified">Verified</option></select></label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>Showing <strong className="text-slate-700">{groups.length}</strong> grouped stock lines across <strong className="text-slate-700">{filtered.length}</strong> pieces</span>
            {(search || typeFilter !== 'all' || qualityFilter !== 'all' || statusFilter !== 'all' || weightFilter !== 'all') && <button type="button" onClick={() => { setSearch(''); setTypeFilter('all'); setQualityFilter('all'); setStatusFilter('all'); setWeightFilter('all'); }} className="font-semibold text-blue-700 hover:text-blue-900">Clear filters</button>}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Specification / stock line</th><th className="px-4 py-3">Quality</th><th className="px-4 py-3 text-right">Qty</th><th className="px-4 py-3 text-right">Weight kg</th><th className="px-4 py-3 text-right">Rate / kg</th><th className="px-4 py-3 text-right">Stock value</th><th className="px-4 py-3">Weight basis</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Pieces</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {groups.map(group => {
                const expanded = expandedGroup === group.key;
                return (
                  <React.Fragment key={group.key}>
                    <tr className="hover:bg-slate-50">
                      <td className="px-4 py-3"><div className="font-semibold text-slate-900">{specificationLabel(group)}</div><div className="mt-0.5 text-xs text-slate-500">{group.sourceGroup}</div></td>
                      <td className="px-4 py-3">{group.quality === 'GY' ? 'Golden Yellow' : 'Natural'}</td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">{number(group.pieces)}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{number(group.remainingWeightKg)}</td>
                      <td className="px-4 py-3 text-right">{money(group.ratePerKg)}</td>
                      <td className="px-4 py-3 text-right font-medium">{money(group.stockValue)}</td>
                      <td className="px-4 py-3 text-xs">{group.estimatedPieces > 0 && <span className="text-amber-700">{number(group.estimatedPieces)} estimated</span>}{group.estimatedPieces > 0 && group.verifiedPieces > 0 && <span className="text-slate-400"> · </span>}{group.verifiedPieces > 0 && <span className="text-emerald-700">{number(group.verifiedPieces)} verified</span>}</td>
                      <td className="px-4 py-3"><span className={'rounded-full px-2.5 py-1 text-xs font-medium ' + (group.pendingPieces ? 'bg-amber-100 text-amber-800' : group.partialPieces ? 'bg-blue-100 text-blue-800' : 'bg-emerald-100 text-emerald-800')}>{statusLabel(group)}</span></td>
                      <td className="px-4 py-3"><button type="button" onClick={() => setExpandedGroup(expanded ? null : group.key)} className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-blue-300 hover:text-blue-700">{expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {expanded ? 'Hide pieces' : 'View pieces'}</button></td>
                    </tr>
                    {expanded && <tr><td colSpan={9} className="bg-slate-50/80 p-3 sm:px-5"><div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                      <table className="w-full min-w-[760px] text-left text-xs"><thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2.5">Piece code</th><th className="px-3 py-2.5 text-right">Weight kg</th><th className="px-3 py-2.5">Weight basis</th><th className="px-3 py-2.5">Status</th><th className="px-3 py-2.5">Source</th><th className="px-3 py-2.5">Action</th></tr></thead>
                        <tbody className="divide-y divide-slate-100">{group.units.slice().sort((a, b) => a.tukdeCode.localeCompare(b.tukdeCode)).map(unit => <tr key={unit._id}>
                          <td className="px-3 py-2.5 font-semibold text-slate-800">{unit.tukdeCode}</td><td className="px-3 py-2.5 text-right tabular-nums">{number(unit.remainingWeightKg)}</td><td className="px-3 py-2.5">{unit.weightSource === 'estimated' ? 'Estimated' : 'Verified'}</td><td className="px-3 py-2.5">{unit.status === 'pending_specification' ? 'Needs specification' : unit.status === 'partial' ? 'Partially used' : 'Available'}</td><td className="px-3 py-2.5 text-slate-500">Workbook row {unit.sourceRow || '—'}</td><td className="px-3 py-2.5"><button type="button" onClick={() => openVerify(unit)} disabled={!canVerify || unit.status === 'partial'} className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-700 disabled:opacity-40"><Scale size={13} className="mr-1 inline" />{canVerify ? 'Verify' : 'Admin only'}</button></td>
                        </tr>)}</tbody>
                      </table>
                    </div></td></tr>}
                  </React.Fragment>
                );
              })}
              {!loading && !groups.length && <tr><td colSpan={9} className="p-10 text-center text-slate-500">{items.length ? 'No Tukde lines match these filters. Try clearing filters.' : 'No Tukde opening stock has been posted yet.'}</td></tr>}
              {loading && <tr><td colSpan={9} className="p-10 text-center text-slate-500">Loading Tukde stock…</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 p-4"><h2 className="font-semibold text-slate-900">Opening import history</h2><p className="mt-1 text-xs text-slate-500">Earlier openings remain in the audit trail. Superseded snapshots are not physical consumption.</p></div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Import reference</th><th className="px-4 py-3">Stock date</th><th className="px-4 py-3 text-right">Pieces</th><th className="px-4 py-3 text-right">Weight kg</th><th className="px-4 py-3 text-right">Opening value</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Posted by</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {imports.map(batch => <tr key={batch._id}><td className="px-4 py-3 font-semibold text-slate-900">{batch.importReference}</td><td className="px-4 py-3">{batch.stockDate ? new Date(batch.stockDate).toLocaleDateString('en-IN') : '—'}</td><td className="px-4 py-3 text-right tabular-nums">{number(batch.totalPieces)}</td><td className="px-4 py-3 text-right tabular-nums">{number(batch.totalWeightKg)}</td><td className="px-4 py-3 text-right font-medium">{money(batch.totalValue)}</td><td className="px-4 py-3"><span className={'rounded-full px-2.5 py-1 text-xs font-medium ' + (batch.status === 'superseded' ? 'bg-slate-100 text-slate-600' : batch.status === 'reversed' ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700')}>{batch.status === 'superseded' ? 'Superseded' : batch.status || 'posted'}</span></td><td className="px-4 py-3">{batch.createdBy?.name || '—'}</td></tr>)}
              {!imports.length && <tr><td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">No Tukde opening import has been posted yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {selected && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/35 p-3 backdrop-blur-sm sm:p-5" onMouseDown={e => { if (e.target === e.currentTarget && !saving) setSelected(null); }}>
          <form onSubmit={verify} role="dialog" aria-modal="true" aria-labelledby="verify-tukde-title" className="my-auto max-h-[calc(100dvh-2rem)] w-full max-w-sm space-y-3 overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3"><div><h2 id="verify-tukde-title" className="text-base font-semibold text-slate-900">Verify {selected.tukdeCode}</h2><p className="mt-1 text-xs leading-5 text-slate-500">Confirm the measured weight. Add width, GSM and BF only when known.</p></div><button type="button" onClick={() => setSelected(null)} disabled={saving} aria-label="Close verification" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40">×</button></div>
            <label className="block text-sm font-medium text-slate-700">Physical weight (kg)<input required type="number" min="0.001" step="0.001" value={verifyForm.weightKg} onChange={e => setVerifyForm(v => ({ ...v, weightKg: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" /></label>
            <div className="grid grid-cols-3 gap-2">
              <label className="text-xs font-medium text-slate-600">Width (in)<input type="number" min="0.01" step="0.01" value={verifyForm.widthInches} onChange={e => setVerifyForm(v => ({ ...v, widthInches: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm outline-none focus:border-blue-500" /></label>
              <label className="text-xs font-medium text-slate-600">BF<input type="number" min="1" step="1" value={verifyForm.bf} onChange={e => setVerifyForm(v => ({ ...v, bf: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm outline-none focus:border-blue-500" /></label>
              <label className="text-xs font-medium text-slate-600">GSM<input type="number" min="1" step="1" value={verifyForm.gsm} onChange={e => setVerifyForm(v => ({ ...v, gsm: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500" /></label>
            </div>
            <p className="text-[11px] leading-5 text-slate-500">Mixed pieces remain pending until complete width, BF and GSM are entered. No dimensions are inferred.</p>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3"><button type="button" onClick={() => setSelected(null)} disabled={saving} className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">Cancel</button><button disabled={saving} className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60">{saving ? 'Saving…' : 'Save verification'}</button></div>
          </form>
        </div>,
        document.body
      )}
    </div>
  );
}

function Metric({ label, value, detail }) {
  return <div className="rounded-2xl border border-slate-200 bg-white p-5"><p className="text-sm font-medium text-slate-500">{label}</p><p className="mt-2 text-2xl font-bold text-slate-900">{value}</p><p className="mt-1 text-xs text-slate-500">{detail}</p></div>;
}

function FilterButton({ active, onClick, children }) {
  return <button type="button" onClick={onClick} className={'rounded-full border px-3 py-1.5 text-xs font-semibold transition ' + (active ? 'border-[#172337] bg-[#172337] text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300')}>{children}</button>;
}
