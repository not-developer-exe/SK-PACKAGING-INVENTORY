import React, { useEffect, useMemo, useState } from 'react';
import axiosClient from '../../api/axiosClient';
import FactoryJobActions from '../../components/FactoryJobActions';
import { CheckCircle2, ClipboardList, Loader2, RefreshCw, Scissors } from 'lucide-react';

const today = () => {
  const date = new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const qty = value => Number(value || 0).toLocaleString('en-IN');
const isRs = stage => stage === 'rs';
const isDieCut = stage => stage === 'die-cutting';

export default function FactoryStagePage({ stage = 'rs' }) {
  const rsStage = isRs(stage);
  const dieCutStage = isDieCut(stage);
  const stageLabel = rsStage ? 'RS' : dieCutStage ? 'Die-cutting' : 'Stitching';
  const readyEndpoint = rsStage ? '/factory-stages/rs/ready' : dieCutStage ? '/factory-stages/die-cutting/ready' : '/factory-stages/stitching/ready';
  const [batches, setBatches] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [form, setForm] = useState({
    batchId: '', processDate: today(), operatorName: '', machineName: '',
    outputQuantity: '', rejectedQuantity: '0', notes: ''
  });
  const field = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-400';
  const label = 'mb-1 block text-xs font-semibold text-slate-600';

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [queueResponse, historyResponse] = await Promise.all([
        axiosClient.get(readyEndpoint),
        axiosClient.get('/factory-jobs/history')
      ]);
      const data = queueResponse.data;
      setBatches(data.batches || []);
      setHistory(historyResponse.data.batches || []);
      setForm(current => ({
        ...current,
        batchId: (data.batches || []).some(row => row._id === current.batchId) ? current.batchId : ''
      }));
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to load factory work queue.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [stage]);

  const selected = useMemo(() => batches.find(row => row._id === form.batchId), [batches, form.batchId]);
  const requiredInput = selected ? Number(rsStage ? selected.quantityAtRotary : dieCutStage ? selected.rsOutputQty : selected.constructionType === 'die_cut' ? selected.dieCutOutputQty : selected.rsOutputQty) : 0;
  const enteredOutput = Number(form.outputQuantity || 0);
  const enteredReject = Number(form.rejectedQuantity || 0);
  const accounted = enteredOutput + enteredReject;
  const balanced = requiredInput > 0 && accounted === requiredInput;

  const submit = async event => {
    event.preventDefault();
    if (saving) return;
    setError('');
    setSuccess('');
    if (!selected) { setError('Select a batch from the pending queue.'); return; }
    if (!form.operatorName.trim()) { setError('Enter the operator name.'); return; }
    if (!Number.isInteger(enteredOutput) || enteredOutput < 1 ||
        !Number.isInteger(enteredReject) || enteredReject < 0 || !balanced) {
      setError('Good output plus rejected quantity must exactly account for all ' + requiredInput + ' pieces in this batch.');
      return;
    }
    setSaving(true);
    try {
      const endpoint = rsStage
        ? '/factory-stages/' + selected._id + '/rs'
        : dieCutStage ? '/factory-stages/' + selected._id + '/die-cutting'
          : '/factory-stages/' + selected._id + '/stitching';
      const { data } = await axiosClient.post(endpoint, {
        processDate: form.processDate, operatorName: form.operatorName.trim(),
        machineName: form.machineName.trim(), outputQuantity: enteredOutput,
        rejectedQuantity: enteredReject, notes: form.notes.trim()
      });
      setSuccess(data.message || (rsStage ? 'RS completed.' : dieCutStage ? 'Die-cutting completed.' : 'Stitching completed.'));
      setForm(current => ({ ...current, batchId: '', operatorName: '', machineName: '', outputQuantity: '', rejectedQuantity: '0', notes: '' }));
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to save this factory stage.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="flex h-64 items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={30}/></div>;

  return <div className="mx-auto max-w-6xl space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div className="flex items-center gap-2 text-sm font-semibold text-blue-700"><Scissors size={17}/>{rsStage ? 'After Rotary' : dieCutStage ? 'Die-cut process' : 'Final factory stage'}</div>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">{stageLabel}</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">{rsStage
          ? 'Record RS output from the Rotary queue. Good output and rejects must account for the full batch.'
          : dieCutStage ? 'Record die-cut output from the RS queue. If the box also needs stitching, accepted die-cut output advances to Stitching; otherwise it enters Finished Goods.' : 'Record stitched boxes from the RS queue. Only accepted stitched boxes enter Finished Goods.'}</p>
      </div>
      <button type="button" onClick={load} disabled={loading || saving} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700"><RefreshCw size={15}/> Refresh queue</button>
    </header>

    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
    {success && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{success}</div>}

    <div className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Waiting in this stage</p><p className="mt-1 text-2xl font-bold text-slate-900">{batches.length}</p><p className="text-xs text-slate-500">Production batches</p></div>
      <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Total input quantity</p><p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{qty(batches.reduce((sum, row) => sum + Number(rsStage ? row.quantityAtRotary : dieCutStage ? row.rsOutputQty : row.constructionType === 'die_cut' ? row.dieCutOutputQty : row.rsOutputQty), 0))}</p><p className="text-xs text-slate-500">Pieces waiting to process</p></div>
      <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Finished Goods rule</p><p className="mt-1 text-sm font-semibold text-emerald-700">{rsStage ? 'Not created at RS' : dieCutStage ? 'After die-cutting (or later stitching)' : 'Created only after stitching'}</p><p className="text-xs text-slate-500">Intermediate stock stays in WIP</p></div>
    </div>

    <form onSubmit={submit} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex items-center gap-2"><ClipboardList size={18} className="text-blue-700"/><h2 className="font-semibold text-slate-900">Record {stageLabel} output</h2></div>
      <div className="grid gap-3 md:grid-cols-3">
        <div className="md:col-span-2"><label className={label}>Pending WIP batch *</label><select required className={field} value={form.batchId} onChange={event => setForm({ ...form, batchId: event.target.value, outputQuantity: '', rejectedQuantity: '0' })}><option value="">Select batch waiting for {stageLabel.toLowerCase()}</option>{batches.map(row => <option key={row._id} value={row._id}>{row.batchNumber} · {row.customerId?.name || 'Customer'} · {row.itemName} · {row.constructionType === 'die_cut' ? 'Die-cut' : 'Regular'} · {qty(rsStage ? row.quantityAtRotary : dieCutStage ? row.rsOutputQty : row.constructionType === 'die_cut' ? row.dieCutOutputQty : row.rsOutputQty)} pcs</option>)}</select></div>
        <div><label className={label}>Process date *</label><input className={field} type="date" required value={form.processDate} onChange={event => setForm({ ...form, processDate: event.target.value })}/></div>
      </div>

      {selected && <div className="grid gap-3 rounded-xl border border-blue-100 bg-blue-50/50 p-4 sm:grid-cols-4">
        <div><p className="text-xs text-slate-500">Customer</p><p className="mt-1 text-sm font-semibold text-slate-900">{selected.customerId?.name || '—'}</p></div>
        <div><p className="text-xs text-slate-500">Product</p><p className="mt-1 text-sm font-semibold text-slate-900">{selected.itemName}</p></div>
        <div><p className="text-xs text-slate-500">Ply / board</p><p className="mt-1 text-sm font-semibold text-slate-900">{selected.ply || '—'} ply</p></div>
        <div><p className="text-xs text-slate-500">Construction / joint</p><p className="mt-1 text-sm font-semibold text-slate-900">{selected.constructionType === 'die_cut' ? 'Die-cut' : 'Regular'} · {selected.jointType || 'stitched'}</p>{selected.dieReference && <p className="text-xs text-slate-500">Die: {selected.dieReference}</p>}</div>
        <div><p className="text-xs text-slate-500">Box dimensions</p><p className="mt-1 text-sm font-semibold text-slate-900">{selected.dimensions ? [selected.dimensions.length, selected.dimensions.width, selected.dimensions.height].join(' × ') : '—'}</p></div>
        <div className="sm:col-span-4"><p className="text-xs text-slate-500">Quantity to account for</p><p className="mt-1 text-xl font-bold tabular-nums text-blue-900">{qty(requiredInput)} pieces</p></div>
      </div>}

      <div className="grid gap-3 md:grid-cols-4">
        <div><label className={label}>Operator *</label><input required maxLength={100} className={field} value={form.operatorName} onChange={event => setForm({ ...form, operatorName: event.target.value })}/></div>
        <div><label className={label}>Machine / line</label><input maxLength={100} className={field} value={form.machineName} onChange={event => setForm({ ...form, machineName: event.target.value })}/></div>
        <div><label className={label}>Good output *</label><input required type="number" min="1" step="1" className={field} value={form.outputQuantity} onChange={event => setForm({ ...form, outputQuantity: event.target.value })}/></div>
        <div><label className={label}>Rejected quantity</label><input type="number" min="0" step="1" className={field} value={form.rejectedQuantity} onChange={event => setForm({ ...form, rejectedQuantity: event.target.value })}/></div>
      </div>
      {selected && <p className={'rounded-lg p-3 text-sm ' + (balanced ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800')}>{qty(accounted)} / {qty(requiredInput)} pieces accounted for{balanced ? ' ✓' : ' · Adjust good output and rejects to match the batch quantity.'}</p>}
      <div><label className={label}>Notes</label><textarea maxLength={500} rows={2} className={field} value={form.notes} onChange={event => setForm({ ...form, notes: event.target.value })}/></div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4"><p className="text-xs text-slate-500">{rsStage ? 'Regular boxes advance to Stitching; die-cut boxes advance to Die-cutting.' : dieCutStage ? 'Accepted die-cut output goes to Stitching if the joint is stitched; otherwise it enters Finished Goods.' : 'Accepted stitched output creates the Finished Goods batch.'}</p><button disabled={saving || !selected || !balanced} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"><CheckCircle2 size={16}/>{saving ? 'Saving…' : rsStage ? 'Complete RS' : 'Complete stitching'}</button></div>
    </form>
    <section className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="mb-3 font-semibold text-slate-900">Pending queue</h2><div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left text-sm"><thead className="border-b text-xs uppercase text-slate-500"><tr><th className="py-2">Batch</th><th>Customer</th><th>Product / type</th><th>Input</th><th>Date</th></tr></thead><tbody>{batches.map(row => <tr key={row._id} className="border-b last:border-0"><td className="py-2 font-semibold">{row.batchNumber}</td><td>{row.customerId?.name || '—'}</td><td>{row.itemName}<div className="text-xs text-slate-500">{row.constructionType === 'die_cut' ? 'Die-cut' : 'Regular'} · {row.jointType || 'stitched'}{row.dieReference ? ' · ' + row.dieReference : ''}</div></td><td>{qty(rsStage ? row.quantityAtRotary : row.rsOutputQty)}</td><td>{new Date(rsStage ? row.rotaryDate : dieCutStage ? row.rsDate : row.constructionType === 'die_cut' ? row.dieCutDate : row.rsDate).toLocaleDateString('en-IN')}</td></tr>)}{!batches.length && <tr><td colSpan="5" className="py-6 text-center text-sm text-slate-400">No batches are waiting at this stage.</td></tr>}</tbody></table></div></section>
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div><h2 className="font-semibold text-slate-900">Factory job register</h2><p className="mt-1 text-xs text-slate-500">Correct or reverse Rotary, RS, Die-cutting and Stitching entries from the full WIP history.</p></div>
        <button type="button" onClick={load} disabled={loading || saving} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"><RefreshCw size={15}/> Refresh history</button>
      </div>
      <div className="overflow-x-auto"><table className="w-full min-w-[1050px] text-left text-sm">
        <thead className="border-b bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-2">WIP batch</th><th className="p-2">Customer / item</th><th className="p-2">Rotary</th><th className="p-2">RS</th><th className="p-2">Die-cutting</th><th className="p-2">Stitching</th><th className="p-2">Status</th></tr></thead>
        <tbody className="divide-y">{history.map(row => <tr key={row._id} className={row.status === 'voided' ? 'bg-slate-50 text-slate-400' : ''}>
          <td className="p-2 font-semibold">{row.batchNumber}</td>
          <td className="p-2"><div>{row.customerId?.name || '—'}</div><div className="text-xs text-slate-500">{row.itemName}</div></td>
          <td className="p-2"><div className="mb-1 text-xs text-slate-500">{new Date(row.rotaryDate).toLocaleDateString('en-IN')} · {qty(row.quantityAtRotary)} blanks</div><FactoryJobActions stage="rotary" job={row} label={row.batchNumber + ' · Rotary'} onChanged={load} compact/></td>
          <td className="p-2">{row.rsDate ? <><div className="mb-1 text-xs text-slate-500">{new Date(row.rsDate).toLocaleDateString('en-IN')} · {qty(row.rsOutputQty)} good</div><FactoryJobActions stage="rs" job={row} label={row.batchNumber + ' · RS'} onChanged={load} compact/></> : <span className="text-xs text-slate-400">Not recorded</span>}</td>
          <td className="p-2">{row.dieCutDate ? <><div className="mb-1 text-xs text-slate-500">{new Date(row.dieCutDate).toLocaleDateString('en-IN')} · {qty(row.dieCutOutputQty)} good</div><FactoryJobActions stage="die-cutting" job={row} label={row.batchNumber + ' · Die-cutting'} onChanged={load} compact/></> : <span className="text-xs text-slate-400">Not recorded</span>}</td>
          <td className="p-2">{row.stitchingDate ? <><div className="mb-1 text-xs text-slate-500">{new Date(row.stitchingDate).toLocaleDateString('en-IN')} · {qty(row.stitchingOutputQty)} good</div><FactoryJobActions stage="stitching" job={row} label={row.batchNumber + ' · Stitching'} onChanged={load} compact/></> : <span className="text-xs text-slate-400">Not recorded</span>}</td>
          <td className="p-2"><span className={'rounded-full px-2 py-1 text-xs font-semibold ' + (row.status === 'stitched' ? 'bg-emerald-50 text-emerald-700' : row.status === 'voided' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700')}>{row.status === 'rs_pending' ? 'Awaiting RS' : row.status === 'stitching_pending' ? 'Awaiting stitching' : row.status === 'stitched' ? 'Stitched' : row.status === 'die_cutting_pending' ? 'Awaiting die-cutting' : row.status === 'die_cut' ? 'Die-cut complete' : 'Voided'}</span></td>
        </tr>)}{!history.length && <tr><td colSpan="7" className="py-6 text-center text-sm text-slate-400">No factory WIP jobs recorded yet.</td></tr>}</tbody>
      </table></div>
    </section>
  </div>;
}
