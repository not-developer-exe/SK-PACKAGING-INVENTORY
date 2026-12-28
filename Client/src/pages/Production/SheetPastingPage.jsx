import React, { useEffect, useState } from 'react';
import axiosClient from '../../api/axiosClient';
import SearchableSelect from '../../components/SearchableSelect';
import { pastingService } from '../../services/pastingService';
import { printingService } from '../../services/printingService';
import FactoryJobActions from '../../components/FactoryJobActions';
import { Loader2, Layers, RefreshCw } from 'lucide-react';

const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0,10); };
const kg = (v) => Number(v?.$numberDecimal || v || 0);

export default function SheetPastingPage() {
  const [sheets, setSheets] = useState([]);
  const [facing, setFacing] = useState([]);
  const [printedBatches, setPrintedBatches] = useState([]);
  const [productSpecifications, setProductSpecifications] = useState([]);
  const [runs, setRuns] = useState([]);
  const [rawMaterials, setRawMaterials] = useState([]);
  const [rawMaterialConsumptions, setRawMaterialConsumptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const blankForm = () => ({ runDate:today(), operatorName:'', machineName:'', sourceSheetId:'', facingSourceType:'printed', printedSheetBatchId:'', facingBatchId:'', sheetsConsumed:'', facingSheetsConsumed:'', outputSheetCount:'', outputWeightKg:'', adhesiveWeightKg:'', wasteWeightKg:'0', notes:'', productSpecificationId:'' });
  const [form, setForm] = useState(blankForm);

  const refresh = async () => {
    setLoading(true);
    try {
      const [allSheets, batches, printed, history, specifications] = await Promise.all([pastingService.getAvailableTwoPlySheets(), pastingService.getFacingMaterial(), printingService.getPrintedBatches(), pastingService.getPastingRuns(), pastingService.getDieCutSpecifications()]);
      let materials = { data: { materials: [] } };
      try { materials = await axiosClient.get('/raw-materials?activeOnly=true'); } catch { /* Raw-material issuing is optional for Pasting operators without raw-material access. */ }
      setSheets(allSheets.filter(s => Number(s.ply) === 2 && Number(s.sheetCount) > 0));
      setFacing(batches.filter(b => ['available','partial'].includes(b.status) && Number(b.remainingSheets) > 0));
      setPrintedBatches(printed);
      setProductSpecifications(specifications.filter(product => product.constructionType === 'die_cut' && product.ply === 3));
      setRuns(history);
      setRawMaterials((materials.data.materials || []).filter(material => material.uom !== 'pending'));
    } catch (e) { setError(e.response?.data?.message || e.message || 'Unable to load pasting data.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { refresh(); }, []);

  const submitPasting = async (e) => {
    e.preventDefault();
    if (saving) return;
    const invalidConsumption = rawMaterialConsumptions.some(line => {
      if (!line.materialId && !line.quantity) return false;
      const quantity = Number(line.quantity);
      return !line.materialId || !Number.isFinite(quantity) || quantity <= 0;
    });
    if (invalidConsumption) {
      setError('For each added raw material, select an item and enter a quantity greater than zero, or remove the unused row.');
      return;
    }
    const selectedFaceBatch = form.facingSourceType === 'printed' ? form.printedSheetBatchId : form.facingBatchId;
    if (!selectedFaceBatch) { setError('Select a printed sheet batch or a received facing-material batch.'); return; }
    setSaving(true); setError(''); setSuccess('');
    try {
      const result = await pastingService.recordPasting({ ...form,
        facingBatchId: form.facingSourceType === 'received' ? form.facingBatchId : undefined,
        printedSheetBatchId: form.facingSourceType === 'printed' ? form.printedSheetBatchId : undefined,
        sheetsConsumed:Number(form.sheetsConsumed), facingSheetsConsumed:Number(form.facingSheetsConsumed), outputSheetCount:Number(form.outputSheetCount), outputWeightKg:Number(form.outputWeightKg), adhesiveWeightKg:Number(form.adhesiveWeightKg || 0), wasteWeightKg:Number(form.wasteWeightKg || 0), rawMaterialConsumptions:rawMaterialConsumptions.filter(x=>x.materialId&&Number(x.quantity)>0).map(x=>({materialId:x.materialId,quantity:Number(x.quantity)})) });
      setSuccess('Pasting run ' + result.run.runNumber + ' recorded. ' + (result.outputSheet?.constructionType === 'die_cut' ? 'The pasted Duplex board is now waiting in Die-cutting. It will bypass Rotary, RS and Stitching.' : 'Pasted board is now ready for the normal Rotary process.'));
      setForm(blankForm()); setRawMaterialConsumptions([]); await refresh();
    } catch(e) { setError(e.response?.data?.message || e.message || 'Pasting failed.'); }
    finally { setSaving(false); }
  };

  if (loading) return <div className="flex h-64 items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={32}/></div>;
  const field = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm';
  const label = 'mb-1 block text-xs font-semibold text-slate-600';
  return <div className="mx-auto max-w-6xl space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold text-slate-900">Sheet Pasting</h1><p className="mt-1 text-sm text-slate-500">Combine 2-ply corrugated sheets with facing sheets. Regular and die-cut jobs draw from the same printed-sheet inventory; the selected BOM decides the route.</p></div><button type="button" onClick={refresh} disabled={loading||saving} className="flex items-center gap-2 rounded-lg border bg-white px-3 py-2 text-sm"><RefreshCw size={15}/> Refresh</button></div>
    {error && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}
    {success && <div role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-700">{success}</div>}
    <section className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold text-emerald-900">Raw materials consumed in pasting</h2><p className="text-xs text-emerald-800">Optional · issue gum, silicate or other consumables in their registered UOM. Adhesive weight above remains a process measurement.</p></div><button type="button" onClick={()=>setRawMaterialConsumptions(current=>[...current,{materialId:'',quantity:''}])} className="rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-emerald-800">+ Add material</button></div>
      {rawMaterialConsumptions.map((line,index)=>{const selected=rawMaterials.find(m=>m._id===line.materialId);return <div key={index} className="grid grid-cols-1 gap-2 sm:grid-cols-12"><select required value={line.materialId} onChange={e=>{const next=[...rawMaterialConsumptions];next[index]={...next[index],materialId:e.target.value};setRawMaterialConsumptions(next);}} className="min-w-0 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm sm:col-span-7"><option value="">Select raw material</option>{rawMaterials.map(m=><option key={m._id} value={m._id}>{m.code} · {m.name} ({m.currentQty} {m.uom} available)</option>)}</select><div className="min-w-0 sm:col-span-4"><input type="number" min="0.000001" step="any" value={line.quantity} onChange={e=>{const next=[...rawMaterialConsumptions];next[index]={...next[index],quantity:e.target.value};setRawMaterialConsumptions(next);}} placeholder={selected?'Quantity ('+selected.uom+')':'Quantity'} className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm"/><p className="mt-1 text-[11px] text-emerald-800">{selected?'Rate ₹'+Number(selected.averageRate||0).toFixed(2)+' / '+selected.uom:'Choose a material first'}</p></div><button type="button" onClick={()=>setRawMaterialConsumptions(current=>current.filter((_,i)=>i!==index))} className="justify-self-start rounded-lg px-2 py-1 text-sm text-red-600 hover:bg-red-50 sm:col-span-1">Remove</button></div>;})}
      {!rawMaterials.length&&<p className="text-xs text-amber-700">No raw materials with confirmed units are available. Confirm pending units or add materials and record inward stock first.</p>}
    </section>
<form onSubmit={submitPasting} className="grid gap-4 rounded-2xl border bg-white p-5 md:grid-cols-3">
      <div><label className={label}>Production date *</label><input className={field} type="date" required value={form.runDate} onChange={e=>setForm({...form,runDate:e.target.value})}/></div>
      <div><label className={label}>Worker / operator *</label><input className={field} required value={form.operatorName} onChange={e=>setForm({...form,operatorName:e.target.value})}/></div>
      <div><label className={label}>Machine / line</label><input className={field} value={form.machineName} onChange={e=>setForm({...form,machineName:e.target.value})}/></div>
      <div className="md:col-span-3 rounded-xl border border-blue-100 bg-blue-50/50 p-3"><label className={label}>Die-cut product BOM (optional) *</label><select className={field} value={form.productSpecificationId} onChange={e=>setForm(current=>({...current,productSpecificationId:e.target.value,facingSourceType:e.target.value?'printed':current.facingSourceType,printedSheetBatchId:'',facingBatchId:''}))}><option value="">Regular box route · no die-cut BOM</option>{productSpecifications.map(product=><option key={product._id} value={product._id}>{product.customerId?.name||'Customer'} · {product.productName} · {product.ply} Ply · Die {product.dieReference}</option>)}</select>{form.productSpecificationId&&<p className="mt-2 text-xs text-blue-800">This job will consume 2-ply corrugated plus printed Duplex, then create a dedicated Die-cutting queue entry. It will not enter Rotary or RS.</p>}</div>
      <div className="md:col-span-2"><label className={label}>2-ply cut sheet batch * <span className="ml-1 font-normal text-slate-400">({sheets.length} available)</span></label><SearchableSelect
  required
  value={form.sourceSheetId}
  onChange={value => setForm({ ...form, sourceSheetId: value })}
  placeholder="Search cut-sheet size or batch…"
  selectPlaceholder="Select 2-ply stock"
  selectClassName={field}
  options={sheets.map(s => ({
    value: s._id,
    label: (s.productionRunId?.runNumber || s.batchNumber || '2-ply batch') + ' · ' + s.lengthInches + ' × ' + s.widthInches + ' in · ' + s.sheetCount + ' sheets · ' + kg(s.totalWeightKg).toFixed(2) + ' kg',
    searchText: [s.productionRunId?.runNumber, s.batchNumber, s.lengthInches, s.widthInches, s.sheetCount, kg(s.totalWeightKg)].join(' ')
  }))}
/>{!sheets.length && <p className="mt-1 text-xs text-amber-700">No available 2-ply stock was returned. Refresh after recording a Corrugation run and confirm its output batch is still available.</p>}</div>
      <div><label className={label}>2-ply sheets consumed *</label><input className={field} type="number" min="1" step="1" required value={form.sheetsConsumed} onChange={e=>setForm({...form,sheetsConsumed:e.target.value})}/></div>
      <div><label className={label}>Facing sheet source *</label><select required disabled={Boolean(form.productSpecificationId)} className={field} value={form.facingSourceType} onChange={e=>setForm({ ...form, facingSourceType:e.target.value, printedSheetBatchId:'', facingBatchId:'' })}><option value="printed">Printed sheets · shared inventory</option><option value="received">Received unprinted facing material · regular route</option></select></div>
      {form.facingSourceType === 'printed' ? <div className="md:col-span-2"><label className={label}>Printed sheet batch *</label><SearchableSelect required value={form.printedSheetBatchId} onChange={value=>setForm({ ...form, printedSheetBatchId:value })} placeholder="Search shared printed batch or sheet size…" selectPlaceholder="Select from shared inventory" selectClassName={field} options={printedBatches.filter(b=>!form.productSpecificationId || b.sourceType==='duplex').map(b=>({ value:b._id, label:b.batchNumber+' · '+(b.sourceType==='duplex'?'Printed Duplex':'Printed sheet')+' · '+b.lengthInches+' × '+b.widthInches+' in · '+b.remainingSheets+' sheets · '+kg(b.remainingWeightKg).toFixed(2)+' kg', searchText:[b.batchNumber,b.sourceBatchNumber,b.sourceType,b.lengthInches,b.widthInches,b.remainingSheets].join(' ') }))}/>{!printedBatches.some(b=>!form.productSpecificationId || b.sourceType==='duplex')&&<p className="mt-1 text-xs text-amber-700">{form.productSpecificationId?'No Duplex-origin printed sheets are available. Complete Duplex Printing first.':'No printed sheets are available in the shared inventory. Complete Printing first.'}</p>}<p className="mt-1 text-xs text-slate-500">{form.productSpecificationId?'Die-cut BOM jobs require Duplex-origin printed sheets.':'This shared inventory includes printed Duplex and reel-cut sheets. Either can be issued to a regular job when the sheet size matches.'}</p></div>
      : <div className="md:col-span-2"><label className={label}>Received facing-material batch *</label><SearchableSelect required value={form.facingBatchId} onChange={value=>setForm({ ...form, facingBatchId:value })} placeholder="Search received Duplex / facing batch…" selectPlaceholder="Select received stock" selectClassName={field} options={facing.map(b=>({ value:b._id, label:(b.batchNumber||b.materialType)+' · '+b.materialType.replace('_',' + ')+' · '+b.lengthInches+' × '+b.widthInches+' in · '+b.remainingSheets+' sheets · '+kg(b.remainingWeightKg).toFixed(2)+' kg', searchText:[b.batchNumber,b.materialType,b.lengthInches,b.widthInches,b.remainingSheets,kg(b.remainingWeightKg),b.supplierName].join(' ') }))}/></div>}
      <div><label className={label}>Facing sheets consumed *</label><input className={field} type="number" min="1" step="1" required value={form.facingSheetsConsumed} onChange={e=>setForm({...form,facingSheetsConsumed:e.target.value})}/></div>
      <div><label className={label}>Output 3-ply sheets *</label><input className={field} type="number" min="1" step="1" required value={form.outputSheetCount} onChange={e=>setForm({...form,outputSheetCount:e.target.value})}/></div>
      <div><label className={label}>Output total weight (kg) *</label><input className={field} type="number" min="0.001" step="any" required value={form.outputWeightKg} onChange={e=>setForm({...form,outputWeightKg:e.target.value})}/></div>
      <div><label className={label}>Adhesive weight (kg)</label><input className={field} type="number" min="0" step="any" value={form.adhesiveWeightKg} onChange={e=>setForm({...form,adhesiveWeightKg:e.target.value})}/></div>
      <div><label className={label}>Measured waste (kg)</label><input className={field} type="number" min="0" step="any" value={form.wasteWeightKg} onChange={e=>setForm({...form,wasteWeightKg:e.target.value})}/></div>
      <div className="md:col-span-3"><label className={label}>Notes</label><input className={field} value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})}/></div>
      <div className="md:col-span-3 rounded-lg bg-blue-50 p-3 text-xs text-blue-800">The pasted output is 3-ply: one 2-ply corrugated sheet plus one facing sheet. Printed Duplex and reel-cut printed sheets come from the same inventory. Regular output goes to Rotary; output linked to a Die-cut BOM goes straight to Die-cutting. The selected BOM sets the route.</div>
      <div className="md:col-span-3"><button disabled={saving} className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><Layers size={16} className="mr-2 inline"/>{saving?'Saving…':'Record pasting production'}</button></div>
    </form>
    <section className="rounded-2xl border bg-white p-5"><h2 className="mb-3 font-semibold text-slate-900">Recent pasting runs</h2><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b text-xs uppercase text-slate-500"><tr><th className="py-2">Run</th><th>Date</th><th>Worker</th><th>Construction / route</th><th>Output sheets</th><th>Weight</th><th>Material cost</th><th>Actions</th></tr></thead><tbody>{runs.map(r=><tr key={r._id} className="border-b last:border-0"><td className="py-2">{r.runNumber}</td><td>{new Date(r.runDate).toLocaleDateString('en-IN')}</td><td>{r.operatorName}</td><td>{r.constructionType === 'die_cut' ? 'Die-cut · Die ' + r.dieReference : 'Regular · Rotary route'}</td><td>{r.outputSheetCount}</td><td>{kg(r.outputWeightKg).toFixed(2)} kg</td><td>₹{kg(r.materialCost).toFixed(2)}</td><td><FactoryJobActions stage="pasting" job={r} label={r.runNumber} onChanged={refresh} compact/></td></tr>)}{!runs.length&&<tr><td colSpan="8" className="py-4 text-center text-slate-400">No pasting runs recorded</td></tr>}</tbody></table></div></section>
  </div>;
}
