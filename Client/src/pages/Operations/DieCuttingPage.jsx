import React, { useEffect, useMemo, useState } from 'react';
import axiosClient from '../../api/axiosClient';
import FactoryJobActions from '../../components/FactoryJobActions';
import { ClipboardList, Loader2, PackageCheck, RefreshCw, Scissors } from 'lucide-react';

const today = () => {
  const date = new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const qty = value => Number(value || 0).toLocaleString('en-IN');
const kg = value => Number(value?.$numberDecimal ?? value ?? 0);

export default function DieCuttingPage() {
  const [readySheets, setReadySheets] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [form, setForm] = useState({
    sourceSheetId: '', processDate: today(), operatorName: '', machineName: '',
    goodBoxCount: '', rejectedSheetCount: '0', notes: ''
  });

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [queue, runs] = await Promise.all([
        axiosClient.get('/die-cutting/ready'),
        axiosClient.get('/die-cutting/history')
      ]);
      setReadySheets(queue.data.sheets || []);
      setHistory(runs.data.runs || []);
      setForm(current => ({
        ...current,
        sourceSheetId: (queue.data.sheets || []).some(row => row._id === current.sourceSheetId) ? current.sourceSheetId : ''
      }));
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to load pasted Duplex batches waiting for Die-cutting.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const selected = useMemo(
    () => readySheets.find(row => row._id === form.sourceSheetId),
    [readySheets, form.sourceSheetId]
  );
  const inputCount = selected ? Number(selected.sheetCount) : 0;
  const goodCount = Number(form.goodBoxCount || 0);
  const rejectedCount = Number(form.rejectedSheetCount || 0);
  const balanced = inputCount > 0 && goodCount + rejectedCount === inputCount;

  const submit = async event => {
    event.preventDefault();
    if (saving) return;
    setError('');
    setSuccess('');
    if (!selected) { setError('Select a pasted Duplex batch from the queue.'); return; }
    if (!form.operatorName.trim()) { setError('Enter the Die-cutting operator.'); return; }
    if (!Number.isInteger(goodCount) || goodCount < 1 ||
        !Number.isInteger(rejectedCount) || rejectedCount < 0 || !balanced) {
      setError('Good boxes plus rejected sheets must account for all ' + inputCount + ' pasted sheets.');
      return;
    }
    setSaving(true);
    try {
      const { data } = await axiosClient.post('/die-cutting/runs', {
        sourceSheetId: selected._id,
        processDate: form.processDate,
        operatorName: form.operatorName.trim(),
        machineName: form.machineName.trim(),
        goodBoxCount: goodCount,
        rejectedSheetCount: rejectedCount,
        notes: form.notes.trim()
      });
      setSuccess(data.message || 'Die-cutting completed and Finished Goods stock created.');
      setForm(current => ({
        ...current, sourceSheetId: '', operatorName: '', machineName: '',
        goodBoxCount: '', rejectedSheetCount: '0', notes: ''
      }));
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to record Die-cutting.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="flex h-64 items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={30}/></div>;

  const field = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-400';
  const label = 'mb-1 block text-xs font-semibold text-slate-600';

  return <div className="mx-auto max-w-6xl space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div className="flex items-center gap-2 text-sm font-semibold text-blue-700"><Scissors size={17}/> Direct die-cut production</div>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">Die-cutting</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">Only pasted 3-ply batches linked to a die-cut BOM appear here. Die-cutting consumes the pasted sheets and creates Finished Goods directly; it bypasses Rotary, RS and Stitching.</p>
      </div>
      <button type="button" onClick={load} disabled={loading || saving} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700"><RefreshCw size={15}/> Refresh queue</button>
    </header>

    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
    {success && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{success}</div>}

    <div className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Pasted jobs waiting</p><p className="mt-1 text-2xl font-bold text-slate-900">{readySheets.length}</p><p className="text-xs text-slate-500">Die-cut batches</p></div>
      <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Sheets waiting</p><p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{qty(readySheets.reduce((sum, row) => sum + Number(row.sheetCount || 0), 0))}</p><p className="text-xs text-slate-500">Pasted 3-ply sheets</p></div>
      <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Next step</p><p className="mt-1 text-sm font-semibold text-emerald-700">Finished Goods + QC</p><p className="text-xs text-slate-500">No Rotary / RS / Stitching</p></div>
    </div>

    <form onSubmit={submit} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex items-center gap-2"><ClipboardList size={18} className="text-blue-700"/><h2 className="font-semibold text-slate-900">Record Die-cutting output</h2></div>
      <div className="grid gap-3 md:grid-cols-3">
        <div className="md:col-span-2">
          <label className={label}>Pasted Duplex batch *</label>
          <select required value={form.sourceSheetId} onChange={e=>setForm(current=>({...current,sourceSheetId:e.target.value,goodBoxCount:'',rejectedSheetCount:'0'}))} className={field}>
            <option value="">Select a die-cut pasted batch…</option>
            {readySheets.map(row=><option key={row._id} value={row._id}>{row.pastingRunId?.runNumber || 'Pasting batch'} · {row.itemName} · Die {row.dieReference} · {qty(row.sheetCount)} sheets</option>)}
          </select>
          {!readySheets.length && <p className="mt-1 text-xs text-amber-700">No die-cut pasted sheets are waiting. Complete Duplex Printing and select a die-cut BOM in Pasting first.</p>}
        </div>
        <div><label className={label}>Process date *</label><input type="date" required className={field} value={form.processDate} onChange={e=>setForm(current=>({...current,processDate:e.target.value}))}/></div>
      </div>

      {selected && <div className="grid gap-3 rounded-xl border border-blue-100 bg-blue-50/50 p-4 sm:grid-cols-4">
        <div><p className="text-xs text-slate-500">Customer</p><p className="mt-1 text-sm font-semibold text-slate-900">{selected.customerId?.name || '—'}</p></div>
        <div><p className="text-xs text-slate-500">Product</p><p className="mt-1 text-sm font-semibold text-slate-900">{selected.itemName || selected.productSpecificationId?.productName || '—'}</p></div>
        <div><p className="text-xs text-slate-500">Pasting run</p><p className="mt-1 text-sm font-semibold text-slate-900">{selected.pastingRunId?.runNumber || '—'}</p></div>
        <div><p className="text-xs text-slate-500">Die reference</p><p className="mt-1 text-sm font-semibold text-slate-900">{selected.dieReference || selected.productSpecificationId?.dieReference || '—'}</p></div>
        <div><p className="text-xs text-slate-500">Board / sheet size</p><p className="mt-1 text-sm font-semibold text-slate-900">{selected.ply} ply · {selected.lengthInches} × {selected.widthInches} in</p></div>
        <div><p className="text-xs text-slate-500">Box dimensions</p><p className="mt-1 text-sm font-semibold text-slate-900">{selected.boxDimensions ? [selected.boxDimensions.length,selected.boxDimensions.width,selected.boxDimensions.height].join(' × ') : '—'} in</p></div>
        <div><p className="text-xs text-slate-500">Input pasted sheets</p><p className="mt-1 text-xl font-bold tabular-nums text-blue-900">{qty(inputCount)}</p></div>
        <div><p className="text-xs text-slate-500">Input weight</p><p className="mt-1 text-xl font-bold tabular-nums text-blue-900">{kg(selected.totalWeightKg).toFixed(2)} kg</p></div>
      </div>}

      <div className="grid gap-3 md:grid-cols-4">
        <div><label className={label}>Operator *</label><input required maxLength={100} className={field} value={form.operatorName} onChange={e=>setForm(current=>({...current,operatorName:e.target.value}))}/></div>
        <div><label className={label}>Machine / die-cut machine</label><input maxLength={100} className={field} value={form.machineName} onChange={e=>setForm(current=>({...current,machineName:e.target.value}))}/></div>
        <div><label className={label}>Good finished boxes *</label><input required type="number" min="1" step="1" className={field} value={form.goodBoxCount} onChange={e=>setForm(current=>({...current,goodBoxCount:e.target.value}))}/></div>
        <div><label className={label}>Rejected sheets</label><input type="number" min="0" step="1" className={field} value={form.rejectedSheetCount} onChange={e=>setForm(current=>({...current,rejectedSheetCount:e.target.value}))}/></div>
      </div>
      {selected && <p className={'rounded-lg p-3 text-sm ' + (balanced ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800')}>{qty(goodCount + rejectedCount)} / {qty(inputCount)} sheets accounted for{balanced ? ' ✓' : ' · Good output plus rejected sheets must equal the input batch.'}</p>}
      <div><label className={label}>Notes</label><textarea rows={2} maxLength={500} className={field} value={form.notes} onChange={e=>setForm(current=>({...current,notes:e.target.value}))}/></div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4"><p className="text-xs text-slate-500">Accepted boxes enter Finished Goods and await Quality Check before Dispatch.</p><button type="submit" disabled={saving || !readySheets.length} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saving ? <Loader2 className="animate-spin" size={16}/> : <PackageCheck size={16}/>} {saving?'Saving…':'Complete Die-cutting'}</button></div>
    </form>

    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="mb-3 font-semibold text-slate-900">Die-cutting history</h2>
      <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm">
        <thead className="border-b text-xs uppercase text-slate-500"><tr><th className="py-2">Run / Finished batch</th><th>Date</th><th>Customer / product</th><th>Die</th><th>Input</th><th>Good</th><th>Rejected</th><th>Actions</th></tr></thead>
        <tbody>{history.map(row=><tr key={row._id} className="border-b last:border-0">
          <td className="py-2"><div className="font-semibold">{row.runNumber}</div><div className="text-xs text-slate-500">{row.finishedBoxId?.batchNumber || '—'}</div></td>
          <td>{new Date(row.processDate).toLocaleDateString('en-IN')}</td>
          <td>{row.customerId?.name || '—'}<div className="text-xs text-slate-500">{row.itemName}</div></td>
          <td>{row.dieReference}</td><td>{qty(row.inputSheetCount)}</td><td>{qty(row.goodBoxCount)}</td><td>{qty(row.rejectedSheetCount)}</td>
          <td><FactoryJobActions stage="die-cutting" job={row} label={row.runNumber} onChanged={load} compact/></td>
        </tr>)}{!history.length&&<tr><td colSpan="8" className="py-5 text-center text-slate-400">No Die-cutting runs recorded yet.</td></tr>}</tbody>
      </table></div>
    </section>
  </div>;
}
