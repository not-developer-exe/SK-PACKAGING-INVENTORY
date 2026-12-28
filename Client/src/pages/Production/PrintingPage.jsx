import React, { useEffect, useState } from 'react';
import SearchableSelect from '../../components/SearchableSelect';
import { printingService } from '../../services/printingService';
import FactoryJobActions from '../../components/FactoryJobActions';
import { Printer, RefreshCw, Loader2 } from 'lucide-react';

const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const kg = value => Number(value?.$numberDecimal ?? value ?? 0);

export default function PrintingPage() {
  const [cutSheets, setCutSheets] = useState([]);
  const [duplexBatches, setDuplexBatches] = useState([]);
  const [printed, setPrinted] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const blankForm = () => ({ sourceType: 'cut_sheet', cutSheetBatchId: '', duplexBatchId: '', printDate: today(), operatorName: '', machineName: '', printDescription: '', sheetsConsumed: '', outputSheetCount: '', rejectedSheets: '0', outputWeightKg: '', rejectedWeightKg: '0', printingCost: '0', notes: '' });
  const [form, setForm] = useState(blankForm);
  const field = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm';
  const label = 'mb-1 block text-xs font-semibold text-slate-600';
  const load = async () => {
    setLoading(true); setError('');
    try {
      const [sources, duplex, batches, runs] = await Promise.all([printingService.getCutSheetOptions(), printingService.getDuplexOptions(), printingService.getPrintedBatches(), printingService.getRuns()]);
      setCutSheets(sources); setDuplexBatches(duplex); setPrinted(batches); setHistory(runs);
    } catch (e) { setError(e.response?.data?.message || e.message || 'Unable to load printing data.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);
  const selected = form.sourceType === 'duplex' ? duplexBatches.find(row => row._id === form.duplexBatchId) : cutSheets.find(row => row._id === form.cutSheetBatchId);
  const sourceSheets = Number(selected?.remainingSheets || 0);
  const sourceKg = kg(selected?.remainingWeightKg);
  const sheetsIssued = Number(form.sheetsConsumed || 0);
  const estimatedInputKg = sourceSheets > 0 ? sourceKg * sheetsIssued / sourceSheets : 0;
  const remainingGoodSheets = Math.max(0, sheetsIssued - Number(form.rejectedSheets || 0));
  const submit = async event => {
    event.preventDefault();
    if (saving) return;
    setError(''); setSuccess('');
    if (!(form.sourceType === 'duplex' ? form.duplexBatchId : form.cutSheetBatchId) || !form.operatorName.trim()) { setError('Select the source stock and enter the operator.'); return; }
    if (!Number.isInteger(sheetsIssued) || sheetsIssued < 1 || !Number.isInteger(Number(form.outputSheetCount)) || Number(form.outputSheetCount) < 1 ||
      !Number.isInteger(Number(form.rejectedSheets)) || Number(form.rejectedSheets) < 0 ||
      Number(form.outputSheetCount) + Number(form.rejectedSheets) !== sheetsIssued ||
      !Number.isFinite(Number(form.outputWeightKg)) || Number(form.outputWeightKg) <= 0 ||
      !Number.isFinite(Number(form.rejectedWeightKg)) || Number(form.rejectedWeightKg) < 0 ||
      !Number.isFinite(Number(form.printingCost)) || Number(form.printingCost) < 0) {
      setError('Good printed sheets plus rejected sheets must equal the quantity issued. Enter valid output weight and cost.'); return;
    }
    if (sheetsIssued > sourceSheets || Number(form.outputWeightKg) + Number(form.rejectedWeightKg) > estimatedInputKg + 0.01) {
      setError('The issued quantity or output weight exceeds the available source batch.'); return;
    }
    setSaving(true);
    try {
      const result = await printingService.recordRun({
        ...form, sheetsConsumed: sheetsIssued, outputSheetCount: Number(form.outputSheetCount),
        rejectedSheets: Number(form.rejectedSheets), outputWeightKg: Number(form.outputWeightKg),
        rejectedWeightKg: Number(form.rejectedWeightKg), printingCost: Number(form.printingCost)
      });
      setSuccess('Printing run ' + result.batch.batchNumber + ' saved. The printed sheets are now in the shared inventory and can be issued to any compatible regular or die-cut Pasting job.');
      setForm(blankForm());
      await load();
    } catch (e) { setError(e.response?.data?.message || e.message || 'Printing failed.'); }
    finally { setSaving(false); }
  };

  if (loading) return <div className="flex h-64 items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={32}/></div>;
  return <div className="mx-auto max-w-6xl space-y-6">
    <header><div className="flex items-center gap-2 text-sm font-semibold text-blue-700"><Printer size={18}/> Print preparation</div><h1 className="mt-1 text-2xl font-bold text-slate-900">Printing</h1><p className="mt-1 text-sm text-slate-500">Print reel-cut sheets or received Duplex stock. Every good printed batch enters one shared inventory for regular and die-cut Pasting.</p></header>
    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
    {success && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{success}</div>}
    <form onSubmit={submit} className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 md:grid-cols-3">
      <div><label className={label}>Print date *</label><input className={field} type="date" required value={form.printDate} onChange={e=>setForm({...form,printDate:e.target.value})}/></div>
      <div><label className={label}>Operator *</label><input className={field} required value={form.operatorName} onChange={e=>setForm({...form,operatorName:e.target.value})}/></div>
      <div><label className={label}>Machine / line</label><input className={field} value={form.machineName} maxLength={100} onChange={e=>setForm({...form,machineName:e.target.value})}/></div>
      <div className="md:col-span-3"><label className={label}>Printing source *</label><select className={field} value={form.sourceType} onChange={e=>setForm(current=>({...current,sourceType:e.target.value,cutSheetBatchId:'',duplexBatchId:'',sheetsConsumed:'',outputSheetCount:'',rejectedSheets:'0',outputWeightKg:'',rejectedWeightKg:'0'}))}><option value="cut_sheet">Reel-cut sheets</option><option value="duplex">Received Duplex stock · Shared pool</option></select></div>
      {form.sourceType === 'duplex' ? <div className="md:col-span-2"><label className={label}>Duplex stock batch *</label><SearchableSelect required value={form.duplexBatchId} onChange={value=>setForm(current=>({...current,duplexBatchId:value}))} placeholder="Search Duplex batch or sheet size…" selectPlaceholder="Select Duplex stock" selectClassName={field} options={duplexBatches.map(b=>({value:b._id,label:b.batchNumber+' · '+b.lengthInches+' × '+b.widthInches+' in · '+b.remainingSheets+' sheets · '+kg(b.remainingWeightKg).toFixed(2)+' kg · '+(b.stockLocationLabel||'Stock location not set'),searchText:[b.batchNumber,b.lengthInches,b.widthInches,b.remainingSheets,b.stockLocationLabel,b.supplierName].join(' ')}))}/>{!duplexBatches.length&&<p className="mt-1 text-xs text-amber-700">No available Duplex stock. Record Duplex inward first.</p>}</div>
      : <div className="md:col-span-2"><label className={label}>Source cut-sheet batch *</label><SearchableSelect required value={form.cutSheetBatchId} onChange={value=>setForm(current=>({...current,cutSheetBatchId:value}))} placeholder="Search cut-sheet batch or size…" selectPlaceholder="Select cut sheets" selectClassName={field} options={cutSheets.map(b=>({value:b._id,label:b.batchNumber+' · '+b.lengthInches+' × '+b.widthInches+' in · '+b.remainingSheets+' sheets · '+kg(b.remainingWeightKg).toFixed(2)+' kg',searchText:[b.batchNumber,b.lengthInches,b.widthInches,b.remainingSheets].join(' ')}))}/></div>}

      <div><label className={label}>Sheets issued *</label><input className={field} type="number" min="1" step="1" required value={form.sheetsConsumed} onChange={e=>setForm({...form,sheetsConsumed:e.target.value})}/></div>
      <div><label className={label}>Good printed sheets *</label><input className={field} type="number" min="1" step="1" required value={form.outputSheetCount} onChange={e=>setForm({...form,outputSheetCount:e.target.value})}/></div>
      <div><label className={label}>Rejected sheets</label><input className={field} type="number" min="0" step="1" value={form.rejectedSheets} onChange={e=>setForm({...form,rejectedSheets:e.target.value})}/></div>
      <div><label className={label}>Printed output weight (kg) *</label><input className={field} type="number" min="0.001" step="any" required value={form.outputWeightKg} onChange={e=>setForm({...form,outputWeightKg:e.target.value})}/></div>
      <div><label className={label}>Rejected weight (kg)</label><input className={field} type="number" min="0" step="any" value={form.rejectedWeightKg} onChange={e=>setForm({...form,rejectedWeightKg:e.target.value})}/></div>
      <div><label className={label}>Printing cost (₹)</label><input className={field} type="number" min="0" step="any" value={form.printingCost} onChange={e=>setForm({...form,printingCost:e.target.value})}/></div>
      <div className="md:col-span-3"><label className={label}>Print details / colour / job reference</label><input className={field} maxLength={160} value={form.printDescription} onChange={e=>setForm({...form,printDescription:e.target.value})} placeholder="Optional"/></div>
      <div className="md:col-span-3"><label className={label}>Notes</label><input className={field} maxLength={1000} value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})}/></div>
      <div className="md:col-span-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-3 text-sm"><span>Estimated source weight: <b>{estimatedInputKg.toFixed(3)} kg</b></span><span>Good output: <b>{remainingGoodSheets} sheets</b></span><button disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 font-semibold text-white disabled:opacity-50">{saving?'Saving…':'Record printing'}</button></div>
    </form>
    <section className="rounded-2xl border border-slate-200 bg-white p-5"><div className="mb-3 flex items-center justify-between"><h2 className="font-semibold text-slate-900">Shared printed-sheet inventory</h2><button type="button" onClick={load} disabled={loading||saving} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"><RefreshCw size={15}/> Refresh</button></div><div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left text-sm"><thead className="border-b text-xs uppercase text-slate-500"><tr><th className="py-2">Batch</th><th>Material / source</th><th>Sheet size</th><th>Remaining</th><th>Weight</th><th>Cost / kg</th></tr></thead><tbody>{printed.map(b=><tr key={b._id} className="border-b last:border-0"><td className="py-2 font-medium">{b.batchNumber}</td><td>{(b.sourceType === 'duplex' ? 'Duplex · ' : 'Reel-cut · ') + b.sourceBatchNumber}</td><td>{b.lengthInches} × {b.widthInches}</td><td>{b.remainingSheets}</td><td>{kg(b.remainingWeightKg).toFixed(2)} kg</td><td>₹{kg(b.unitCostPerKg).toFixed(2)}</td></tr>)}{!printed.length&&<tr><td colSpan="7" className="py-4 text-center text-slate-400">No printed sheets in the shared inventory</td></tr>}</tbody></table></div></section>
    <section className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="mb-3 font-semibold text-slate-900">Printing history</h2><div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left text-sm"><thead className="border-b text-xs uppercase text-slate-500"><tr><th className="py-2">Batch</th><th>Date</th><th>Operator</th><th>Input</th><th>Good output</th><th>Cost</th><th>Actions</th></tr></thead><tbody>{history.map(b=><tr key={b._id} className="border-b last:border-0"><td className="py-2">{b.batchNumber}</td><td>{new Date(b.printDate).toLocaleDateString('en-IN')}</td><td>{b.operatorName}</td><td>{b.inputSheets}</td><td>{b.sheetCount}</td><td>₹{kg(b.printingCost).toFixed(2)}</td><td><FactoryJobActions stage="printing" job={b} label={b.batchNumber} onChanged={load} compact/></td></tr>)}{!history.length&&<tr><td colSpan="6" className="py-4 text-center text-slate-400">No printing runs recorded</td></tr>}</tbody></table></div></section>
  </div>;
}
