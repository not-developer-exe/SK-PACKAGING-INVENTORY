import React, { useEffect, useState } from 'react';
import axiosClient from '../../api/axiosClient';
import SearchableSelect from '../../components/SearchableSelect';
import FactoryJobActions from '../../components/FactoryJobActions';

const today = () => new Date().toLocaleDateString('en-CA');
const blankLine = (sourceType = 'tukde') => ({ sourceType, reelId: '', weightConsumedKg: '' });

export default function ReelCuttingPage() {
  const [data, setData] = useState({ reels: [], tukdes: [], batches: [] });
  const [form, setForm] = useState({ cutDate: today(), lengthInches: '', widthInches: '', sheetCount: '', outputWeightKg: '', recoverableWasteKg: '0', notes: '', inputs: [blankLine()] });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const load = async () => {
    const res = await axiosClient.get('/reel-cutting');
    const tukdes = res.data.tukdes || [];
    setData({ reels: res.data.reels || [], tukdes, batches: res.data.batches || [] });
    setForm(current => ({
      ...current,
      inputs: current.inputs.map(line => !line.reelId
        ? { ...line, sourceType: tukdes.length ? 'tukde' : 'reel' }
        : line)
    }));
  };
  useEffect(() => { load().catch(e => setError(e.response?.data?.message || e.message)).finally(() => setLoading(false)); }, []);
  const updateLine = (i, key, value) => setForm(f => ({ ...f, inputs: f.inputs.map((line, index) => index === i ? { ...line, [key]: value } : line) }));
  const addLine = () => setForm(f => f.inputs.length >= 10 ? f : ({ ...f, inputs: [...f.inputs, blankLine(data.tukdes.length ? 'tukde' : 'reel')] }));
  const removeLine = i => setForm(f => ({ ...f, inputs: f.inputs.length <= 1 ? f.inputs : f.inputs.filter((_, index) => index !== i) }));
  const totalInput = form.inputs.reduce((sum, line) => sum + Number(line.weightConsumedKg || 0), 0);
  const balance = totalInput - Number(form.outputWeightKg || 0) - Number(form.recoverableWasteKg || 0);
  const submit = async e => {
    e.preventDefault();
    if (busy) return;
    setError(''); setSuccess('');
    const lengthInches = Number(form.lengthInches);
    const widthInches = Number(form.widthInches);
    const sheetCount = Number(form.sheetCount);
    const outputWeightKg = Number(form.outputWeightKg);
    const recoverableWasteKg = Number(form.recoverableWasteKg || 0);
    if (!form.cutDate) { setError('Select the cutting date.'); return; }
    if (![lengthInches, widthInches, outputWeightKg].every(value => Number.isFinite(value) && value > 0) || !Number.isInteger(sheetCount) || sheetCount < 1) {
      setError('Sheet dimensions and good output weight must be positive, and sheet quantity must be a whole number.'); return;
    }
    if (!Number.isFinite(recoverableWasteKg) || recoverableWasteKg < 0) { setError('Recoverable scrap cannot be negative or invalid.'); return; }
    if (!form.inputs.length || form.inputs.length > 10 || form.inputs.some(line => !line.reelId || !Number.isFinite(Number(line.weightConsumedKg)) || Number(line.weightConsumedKg) <= 0)) {
      setError('Select a stock lot and enter a positive issued weight for every source row.'); return;
    }
    const selectedIds = form.inputs.map(line => line.sourceType + ':' + line.reelId);
    if (new Set(selectedIds).size !== selectedIds.length) { setError('A source lot can only be selected once.'); return; }
    if (balance < -0.000001 || totalInput <= 0) { setError('Total input weight must cover good sheets plus recoverable scrap.'); return; }
    setBusy(true);
    try {
      await axiosClient.post('/reel-cutting', {
        ...form,
        lengthInches, widthInches, sheetCount, outputWeightKg, recoverableWasteKg,
        inputs: form.inputs.map(line => ({
          ...line,
          weightConsumedKg: Number(line.weightConsumedKg),
          reelId: line.sourceType === 'reel' ? line.reelId : undefined,
          tukdeId: line.sourceType === 'tukde' ? line.reelId : undefined
        }))
      });
      setSuccess('Cut-sheet entry recorded. Selected reels and Tukde stock have been deducted.');
      setForm({ cutDate: today(), lengthInches: '', widthInches: '', sheetCount: '', outputWeightKg: '', recoverableWasteKg: '0', notes: '', inputs: [blankLine(data.tukdes.length ? 'tukde' : 'reel')] });
      await load();
    } catch (e) { setError(e.response?.data?.message || e.message); }
    finally { setBusy(false); }
  };
  const inputClass = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm';
  return <div className="space-y-6">
    <header><h1 className="text-2xl font-bold text-slate-900">Reel / Tukde-to-Cut-Sheet Conversion</h1><p className="mt-1 text-sm text-slate-500">Use verified Tukde first where the dimensions and paper grade fit; otherwise issue fresh reels. Each source lot remains traceable.</p></header>
    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
    {success && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{success}</div>}
    <form onSubmit={submit} className="space-y-5 rounded-xl border bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">New cutting entry</h2><span className="text-xs text-slate-500">Up to 10 source lots · verified Tukde listed first</span></div>
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="text-xs text-slate-600">Cutting date<input className={inputClass+' mt-1'} type="date" required value={form.cutDate} onChange={e=>setForm({...form,cutDate:e.target.value})}/></label>
        <label className="text-xs text-slate-600">Sheet length (in)<input className={inputClass+' mt-1'} type="number" min="0.01" step="0.01" required value={form.lengthInches} onChange={e=>setForm({...form,lengthInches:e.target.value})}/></label>
        <label className="text-xs text-slate-600">Sheet width (in)<input className={inputClass+' mt-1'} type="number" min="0.01" step="0.01" required value={form.widthInches} onChange={e=>setForm({...form,widthInches:e.target.value})}/></label>
        <label className="text-xs text-slate-600">Number of sheets<input className={inputClass+' mt-1'} type="number" min="1" step="1" required value={form.sheetCount} onChange={e=>setForm({...form,sheetCount:e.target.value})}/></label>
      </div>
      <div className="space-y-3">
        <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Source materials and issued weight</h3><button type="button" onClick={addLine} disabled={form.inputs.length>=10} className="rounded-lg border px-3 py-1.5 text-xs font-semibold disabled:opacity-40">Add source</button></div>
        {form.inputs.map((line,i)=>{
          const sources = line.sourceType === 'tukde' ? data.tukdes : data.reels;
          const options = sources
            .filter(item => item._id === line.reelId || !form.inputs.some((other,j) => j !== i && other.sourceType === line.sourceType && other.reelId === item._id))
            .map(item => {
              const code = line.sourceType === 'tukde' ? item.tukdeCode : item.reelCode;
              const width = line.sourceType === 'tukde' ? item.widthInches : item.reelWidthInches;
              const remaining = Number(item.remainingWeightKg?.$numberDecimal || item.remainingWeightKg || 0);
              return { value:item._id, label:code+' · '+width+' inch · BF '+item.bf+' · GSM '+item.gsm+' · '+remaining.toFixed(2)+' kg left', searchText:[code,width,item.bf,item.gsm,item.quality,remaining].join(' ') };
            });
          return <div key={i} className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[130px_minmax(0,1fr)_180px_auto]">
            <label className="text-xs text-slate-600">Stock type
              <select className={inputClass+' mt-1'} value={line.sourceType} onChange={e=>{ updateLine(i,'sourceType',e.target.value); updateLine(i,'reelId',''); }}>
                <option value="tukde">Tukde first</option><option value="reel">Fresh reel</option>
              </select>
            </label>
            <SearchableSelect required value={line.reelId} onChange={value=>updateLine(i,'reelId',value)} placeholder="Search code, width, BF, GSM or quality…" selectPlaceholder="Select source stock" selectClassName={inputClass} options={options}/>
            <input required className={inputClass} type="number" min="0.001" step="0.001" placeholder="Weight issued (kg)" value={line.weightConsumedKg} onChange={e=>updateLine(i,'weightConsumedKg',e.target.value)}/>
            <button type="button" onClick={()=>removeLine(i)} disabled={form.inputs.length===1} className="rounded-lg border px-3 text-xs text-red-600 disabled:opacity-30">Remove</button>
          </div>;
        })}
        {!data.tukdes.length && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">No verified, specified Tukde are ready to issue. Verify their physical weight and width, BF and GSM in Tukde Stock first. Estimated-weight and mixed pieces stay unavailable until confirmed.</p>}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-xs text-slate-600">Good cut-sheet weight (kg)<input className={inputClass+' mt-1'} type="number" min="0.001" step="0.001" required value={form.outputWeightKg} onChange={e=>setForm({...form,outputWeightKg:e.target.value})}/></label>
        <label className="text-xs text-slate-600">Recoverable scrap (kg)<input className={inputClass+' mt-1'} type="number" min="0" step="0.001" value={form.recoverableWasteKg} onChange={e=>setForm({...form,recoverableWasteKg:e.target.value})}/></label>
        <label className="text-xs text-slate-600">Notes<input className={inputClass+' mt-1'} maxLength="1000" value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})} placeholder="Optional"/></label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-3 text-sm"><span>Input: <b>{totalInput.toFixed(3)} kg</b></span><span>Unaccounted process loss: <b className={balance < -0.001 ? 'text-red-600' : 'text-slate-800'}>{balance.toFixed(3)} kg</b></span><button disabled={busy || loading || balance < -0.000001 || totalInput <= 0} className="rounded-lg bg-blue-700 px-5 py-2 font-semibold text-white disabled:opacity-50">{busy?'Saving…':'Save cutting entry'}</button></div>
    </form>
    <section className="overflow-hidden rounded-xl border bg-white"><div className="border-b p-4"><h2 className="font-semibold">Cut-sheet batch register</h2><p className="mt-1 text-xs text-slate-500">Every batch retains its source reel and Tukde references and calculated material cost.</p></div><div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Batch</th><th className="p-3">Date</th><th className="p-3">Dimensions</th><th className="p-3 text-right">Sheets</th><th className="p-3 text-right">Available</th><th className="p-3 text-right">Weight</th><th className="p-3 text-right">Cost/kg</th><th className="p-3">Source materials</th><th className="p-3">Status</th><th className="p-3">Actions</th></tr></thead><tbody className="divide-y">{data.batches.map(b=><tr key={b._id}><td className="p-3 font-semibold">{b.batchNumber}</td><td className="p-3">{new Date(b.cutDate).toLocaleDateString('en-IN')}</td><td className="p-3">{b.lengthInches} × {b.widthInches} in</td><td className="p-3 text-right">{b.sheetCount}</td><td className="p-3 text-right">{b.remainingSheets}</td><td className="p-3 text-right">{Number(b.totalWeightKg?.$numberDecimal || b.totalWeightKg || 0).toFixed(3)} kg</td><td className="p-3 text-right">₹{Number(b.unitCostPerKg?.$numberDecimal || b.unitCostPerKg || 0).toFixed(2)}</td><td className="p-3">{[...(b.sourceTukde||[]).map(x=>'Tukde '+x.tukdeCode), ...(b.sourceReels||[]).map(x=>'Reel '+x.reelCode)].join(', ')}</td><td className="p-3"><span className={'inline-flex rounded-full px-2 py-1 text-xs font-medium ' + (b.status === 'reversed' ? 'bg-rose-100 text-rose-700' : b.status === 'consumed' ? 'bg-slate-100 text-slate-600' : b.status === 'partially_used' ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700')}>{b.status === 'reversed' ? 'Reversed' : b.status === 'partially_used' ? 'Partially used' : b.status === 'consumed' ? 'Consumed' : 'Available'}</span></td><td className="p-3"><FactoryJobActions stage="cutting" job={b} onChanged={load} compact/></td></tr>)}{!data.batches.length&&<tr><td colSpan="10" className="p-6 text-center text-slate-500">{loading?'Loading…':'No cut-sheet batches recorded yet.'}</td></tr>}</tbody></table></div></section>
  </div>;
}
