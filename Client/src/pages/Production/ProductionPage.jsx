import React, { useState, useEffect } from 'react';
import axiosClient from '../../api/axiosClient';
import { inventoryService } from '../../services/inventoryService';
import { productionService } from '../../services/productionService';
import DateRangeFilter from '../../components/DateRangeFilter';
import SearchableSelect from '../../components/SearchableSelect';
import FactoryJobActions from '../../components/FactoryJobActions';
import { Factory, Plus, Loader2, Save, Trash2 } from 'lucide-react';

export default function ProductionPage() {
  const [availableReels, setAvailableReels] = useState([]);
  const [availableTukdes, setAvailableTukdes] = useState([]);
  const [rawMaterials, setRawMaterials] = useState([]);
  const [rawMaterialConsumptions, setRawMaterialConsumptions] = useState([]);
  const [productionRuns, setProductionRuns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  // Form State
  const [shift, setShift] = useState('Day');
  const [runDate, setRunDate] = useState(() => { const date = new Date(); return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10); });
  const [operatorName, setOperatorName] = useState('');
  const [machineName, setMachineName] = useState('');
  const [fluteProfile, setFluteProfile] = useState('narrow');
  
  const [inputReels, setInputReels] = useState([
    { reelRole: 'plain_surface', sourceType: 'tukde', reelId: '', requestedWidthInches: '', weightConsumedKg: '' },
    { reelRole: 'flute', sourceType: 'tukde', reelId: '', requestedWidthInches: '', weightConsumedKg: '' }
  ]);
  
  const [outputSheets, setOutputSheets] = useState([
    { ply: 2, lengthInches: '', widthInches: '', sheetCount: '', totalWeightKg: '' }
  ]);

  useEffect(() => {
    fetchReels();
  }, []);

  const fetchReels = async (dateParams = {}) => {
    try {
      setLoading(true);
      const [reels, runs, materials, issueOptions] = await Promise.all([
        inventoryService.getPhysicalReels(),
        productionService.getRuns(dateParams),
        axiosClient.get('/raw-materials?activeOnly=true'),
        axiosClient.get('/production/issue-options')
      ]);
      setAvailableReels(reels);
      setAvailableTukdes(issueOptions.data.tukdes || []);
      setInputReels(current => current.map(line => !line.reelId
        ? { ...line, sourceType: (issueOptions.data.tukdes || []).length ? 'tukde' : 'reel' }
        : line));
      setProductionRuns(runs);
      setRawMaterials((materials.data.materials || []).filter(material => material.uom !== 'pending'));
    } catch (err) {
      console.error('Error fetching reels:', err);
    } finally {
      setLoading(false);
    }
  };

  // Calculations
  const totalInputWeight = inputReels.reduce((sum, r) => sum + Number(r.weightConsumedKg || 0), 0);
  const totalOutputWeight = outputSheets.reduce((sum, s) => sum + Number(s.totalWeightKg || 0), 0);
  
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSuccess('');
    if (!runDate || !operatorName.trim()) { setError('Select a production date and enter the operator name.'); return; }
    if (inputReels.length < 2 || inputReels.some(line => !line.reelId || !Number.isFinite(Number(line.requestedWidthInches)) || Number(line.requestedWidthInches) <= 0 || !Number.isFinite(Number(line.weightConsumedKg)) || Number(line.weightConsumedKg) <= 0)) { setError('Select each source lot and enter a positive required width and consumed weight.'); return; }
    if (!outputSheets.length || outputSheets.some(line => !Number.isFinite(Number(line.lengthInches)) || Number(line.lengthInches) <= 0 || !Number.isFinite(Number(line.widthInches)) || Number(line.widthInches) <= 0 || !Number.isInteger(Number(line.sheetCount)) || Number(line.sheetCount) < 1 || !Number.isFinite(Number(line.totalWeightKg)) || Number(line.totalWeightKg) <= 0)) { setError('Each output row needs positive dimensions, a whole sheet quantity and a positive total weight.'); return; }
    const invalidConsumption = rawMaterialConsumptions.some(line => {
      if (!line.materialId && !line.quantity) return false;
      const quantity = Number(line.quantity);
      return !line.materialId || !Number.isFinite(quantity) || quantity <= 0;
    });
    if (invalidConsumption) {
      setError('For each added raw material, select an item and enter a quantity greater than zero, or remove the unused row.');
      return;
    }

    try {
      setSubmitting(true);
      const res = await productionService.recordRun({
        shift,
        runDate,
        operatorName,
        machineName,
        fluteProfile,
        recoverableWasteKg: 0,
        wasteBreakdown: [],
        inputReels: inputReels.map(r => ({
          ...r,
          reelId: r.sourceType === 'reel' ? r.reelId : undefined,
          tukdeId: r.sourceType === 'tukde' ? r.reelId : undefined,
          requestedWidthInches: r.requestedWidthInches === '' ? undefined : Number(r.requestedWidthInches),
          weightConsumedKg: Number(r.weightConsumedKg)
        })),
        rawMaterialConsumptions: rawMaterialConsumptions.filter(x => x.materialId && Number(x.quantity) > 0).map(x => ({ materialId: x.materialId, quantity: Number(x.quantity) })),
        outputSheets: outputSheets.map(s => ({
          ...s,
          ply: Number(s.ply),
          lengthInches: Number(s.lengthInches),
          widthInches: Number(s.widthInches),
          sheetCount: Number(s.sheetCount),
          totalWeightKg: Number(s.totalWeightKg)
        }))
      });

      setSuccess(`Success! ${res.runNumber} recorded. Sheet stock has been updated.`);
      
      // Reset form
      setOperatorName('');
      setMachineName('');
      setFluteProfile('narrow');
      setInputReels([
        { reelRole: 'plain_surface', sourceType: availableTukdes.length ? 'tukde' : 'reel', reelId: '', requestedWidthInches: '', weightConsumedKg: '' },
        { reelRole: 'flute', sourceType: availableTukdes.length ? 'tukde' : 'reel', reelId: '', requestedWidthInches: '', weightConsumedKg: '' }
      ]);
      setOutputSheets([{ ply: 2, lengthInches: '', widthInches: '', sheetCount: '', totalWeightKg: '' }]);
      setRawMaterialConsumptions([]);
      fetchReels(); // Refresh physical reels drop-down

    } catch (err) {
      setError(err.response?.data?.message || 'Error recording production');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <div className="flex h-64 items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={32} /></div>;

  return (
    <div className="erp-production-page mx-auto w-full max-w-7xl min-w-0 space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Corrugation — 2-Ply Production</h1>
        <p className="mt-1 text-sm text-slate-500">Worker 1: consume one plain-surface reel and one flute reel to produce 2-ply corrugated roll, then record the cut 2-ply sheet sizes. Sheet pasting is a separate operation.</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Header Info */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Production Date *</label>
            <input type="date" required value={runDate} onChange={e => setRunDate(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400" />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Shift</label>
            <select value={shift} onChange={e => setShift(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400">
              <option value="Day">Day Shift</option>
              <option value="Night">Night Shift</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Operator Name *</label>
            <input type="text" required value={operatorName} onChange={e => setOperatorName(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400" placeholder="e.g. Ramesh Kumar" />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Machine / Line</label>
            <input type="text" maxLength="100" value={machineName} onChange={e => setMachineName(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400" placeholder="e.g. Corrugation Line 1" />
          </div>
        </div>

        <section className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><h2 className="text-lg font-semibold text-emerald-900">Raw materials consumed in this run</h2><p className="text-xs text-emerald-800">Optional · quantities are entered in each material's registered unit and deducted when this production run is saved.</p></div>
            <button type="button" onClick={() => setRawMaterialConsumptions(current => [...current, { materialId: '', quantity: '' }])} className="rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-emerald-800">+ Add material</button>
          </div>
          {rawMaterialConsumptions.map((line, index) => {
            const selected = rawMaterials.find(m => m._id === line.materialId);
            return <div key={index} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
              <select value={line.materialId} onChange={e => { const next=[...rawMaterialConsumptions]; next[index]={...next[index],materialId:e.target.value}; setRawMaterialConsumptions(next); }} required className="min-w-0 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm sm:col-span-7">
                <option value="">Select raw material</option>{rawMaterials.map(m=><option key={m._id} value={m._id}>{m.code} · {m.name} ({m.currentQty} {m.uom} available)</option>)}
              </select>
              <div className="min-w-0 sm:col-span-4"><input type="number" min="0.000001" step="any" required value={line.quantity} onChange={e=>{const next=[...rawMaterialConsumptions];next[index]={...next[index],quantity:e.target.value};setRawMaterialConsumptions(next);}} placeholder={selected ? 'Quantity ('+selected.uom+')' : 'Quantity'} className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm"/><p className="mt-1 text-[11px] text-emerald-800">{selected ? 'Rate ₹'+Number(selected.averageRate||0).toFixed(2)+' / '+selected.uom : 'Choose a material first'}</p></div>
              <button type="button" onClick={()=>setRawMaterialConsumptions(rawMaterialConsumptions.filter((_,i)=>i!==index))} className="justify-self-start rounded-lg px-2 py-1 text-sm text-red-600 hover:bg-red-50 sm:col-span-1">Remove</button>
            </div>;
          })}
          {!rawMaterials.length && <p className="text-xs text-amber-700">No raw materials with confirmed units are available. Confirm pending units or add materials and record inward stock in Raw Material Stock first.</p>}
        </section>

        <div className="grid min-w-0 grid-cols-1 gap-5 xl:grid-cols-2">
          {/* Input Materials (Reels) */}
          <div className="min-w-0 rounded-2xl border border-amber-200 bg-amber-50/30 p-4 sm:p-5">
            <div className="mb-4 flex min-w-0 flex-col items-start gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold text-amber-900">Input Materials</h2>
                <p className="mt-1 max-w-xl text-xs leading-5 text-amber-800">Choose verified Tukde first; use fresh reels when the offcut is unsuitable or insufficient.</p>
              </div>
              <span className="inline-flex max-w-full shrink-0 rounded-full bg-amber-100/80 px-2.5 py-1 text-[11px] font-semibold leading-4 text-amber-900">Both paper roles required · max 10 lots</span>
            </div>
            
            <div className="space-y-3">
              {inputReels.map((input, idx) => {
                const sources = input.sourceType === 'tukde' ? availableTukdes : availableReels;
                const sourceOptions = sources
                  .filter(item => item._id === input.reelId || !inputReels.some((line, lineIndex) =>
                    lineIndex !== idx && line.sourceType === input.sourceType && line.reelId === item._id))
                  .map(item => {
                    const width = input.sourceType === 'tukde' ? item.widthInches : item.reelWidthInches;
                    const code = input.sourceType === 'tukde' ? item.tukdeCode : item.reelCode;
                    const remaining = Number(item.remainingWeightKg?.$numberDecimal || item.remainingWeightKg || 0);
                    return {
                      value: item._id,
                      label: code + ' · ' + width + ' inch · BF ' + item.bf + ' · ' + item.gsm + ' GSM · ' + (item.quality === 'GY' ? 'GY' : 'Natural') + ' · ' + remaining.toFixed(2) + ' kg left',
                      searchText: [code, width, item.bf, item.gsm, item.quality, remaining].join(' ')
                    };
                  });
                return <div key={idx} className="space-y-2 rounded-xl border border-amber-200 bg-white/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold uppercase tracking-wide text-amber-900">{input.reelRole === 'plain_surface' ? 'Plain-surface paper' : 'Flute paper'} · Source {idx + 1}</p>
                    <button type="button" onClick={() => setInputReels(current => current.filter((_, index) => index !== idx))} disabled={inputReels.filter(line => line.reelRole === input.reelRole).length <= 1} className="text-xs font-semibold text-rose-600 disabled:opacity-30">Remove</button>
                  </div>
                  <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(135px,0.75fr)_minmax(0,1.25fr)]">
                    <label className="min-w-0 text-xs leading-4 text-amber-800">Stock type
                      <select value={input.sourceType} onChange={e => {
                        const next = [...inputReels];
                        next[idx] = { ...next[idx], sourceType: e.target.value, reelId: '', requestedWidthInches: '' };
                        setInputReels(next);
                      }} className="mt-1 w-full rounded-lg border border-amber-200 bg-white px-2 py-2 text-sm">
                        <option value="tukde">Tukde first</option>
                        <option value="reel">Fresh reel</option>
                      </select>
                    </label>
                    <div className="min-w-0">
                      <label className="mb-1 block text-xs leading-4 text-amber-800">{input.sourceType === 'tukde' ? 'Verified Tukde' : 'Paper reel'}</label>
                      <SearchableSelect required value={input.reelId} onChange={value => {
                        const next = [...inputReels];
                        const selected = sources.find(item => item._id === value);
                        next[idx].reelId = value;
                        if (selected && !next[idx].requestedWidthInches) {
                          next[idx].requestedWidthInches = String(input.sourceType === 'tukde' ? selected.widthInches : selected.reelWidthInches);
                        }
                        setInputReels(next);
                      }} placeholder="Search code, size, BF or GSM…" selectPlaceholder="Select paper stock…" selectClassName="min-w-0 w-full max-w-full rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm" options={sourceOptions} />
                    </div>
                    <label className="min-w-0 text-xs leading-4 text-amber-800">Required width (in)
                      <input type="number" min="0.1" step="0.1" required placeholder="Inches" value={input.requestedWidthInches} onChange={e => {
                        const next=[...inputReels]; next[idx].requestedWidthInches=e.target.value; setInputReels(next);
                      }} className="mt-1 w-full rounded-lg border border-amber-200 px-2 py-2 text-sm bg-white" />
                    </label>
                    <label className="min-w-0 text-xs leading-4 text-amber-800">Consumed kg
                      <input type="number" min="0.001" step="0.001" required placeholder="Kg used" value={input.weightConsumedKg} onChange={e => {
                        const next=[...inputReels]; next[idx].weightConsumedKg=e.target.value; setInputReels(next);
                      }} className="mt-1 w-full rounded-lg border border-amber-200 px-2 py-2 text-sm bg-white" />
                    </label>
                  </div>
                </div>;
              })}
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setInputReels(current => [...current, { reelRole: 'plain_surface', sourceType: availableTukdes.length ? 'tukde' : 'reel', reelId: '', requestedWidthInches: '', weightConsumedKg: '' }])} disabled={inputReels.length >= 10} className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-900 disabled:opacity-40">+ Add plain-surface lot</button>
                <button type="button" onClick={() => setInputReels(current => [...current, { reelRole: 'flute', sourceType: availableTukdes.length ? 'tukde' : 'reel', reelId: '', requestedWidthInches: '', weightConsumedKg: '' }])} disabled={inputReels.length >= 10} className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-900 disabled:opacity-40">+ Add flute lot</button>
              </div>
              {!availableTukdes.length && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">No verified, specified Tukde are ready to issue. Verify their physical weight and width, BF and GSM in Tukde Stock first. Estimated-weight and mixed pieces stay unavailable until confirmed.</p>}
              <div className="rounded-lg border border-amber-200 bg-white p-3">
                <label className="mb-1 block text-xs font-semibold text-amber-900">Flute profile</label>
                <select required value={fluteProfile} onChange={e => setFluteProfile(e.target.value)} className="w-full rounded-lg border border-amber-200 px-3 py-2 text-sm bg-white">
                  <option value="narrow">Narrow flute · 50% extra paper (1.50×)</option>
                  <option value="broad">Broad flute · 60% extra paper (1.60×)</option>
                </select>
                <p className="mt-1 text-xs text-amber-800">Expected flute consumption is estimated from all plain-surface and flute lots using consumed-weight averaged GSM and widths. Actual consumed kg remains recorded from the worker's measurement; any variance is retained for review.</p>
              </div>
              <div className="rounded-lg bg-amber-100/70 p-3 text-xs text-amber-900">
                Every selected reel or verified Tukde lot retains its own BF, GSM, quality and rate. You can combine several Tukde pieces for either paper role; each selected lot is deducted separately.
              </div>
              <div className="pt-2 text-right text-sm font-semibold text-amber-800">
                Total Input: {totalInputWeight.toFixed(2)} kg
              </div>
            </div>
          </div>

          {/* Output Sheets */}
          <div className="min-w-0 rounded-2xl border border-blue-200 bg-blue-50/30 p-4 sm:p-5">
            <div className="mb-4 flex min-w-0 flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-blue-900">Output Sheets</h2>
              <button type="button" onClick={() => setOutputSheets([...outputSheets, { ply: 2, lengthInches: '', widthInches: '', sheetCount: '', totalWeightKg: '' }])} className="flex items-center gap-1 text-sm font-medium text-blue-700 hover:text-blue-900">
                <Plus size={16} /> Add Cut Size
              </button>
            </div>

            <div className="space-y-4">
              {outputSheets.map((out, idx) => (
                <div key={idx} className="relative grid min-w-0 grid-cols-1 gap-3 border-b border-blue-100 pb-3 last:border-0 sm:grid-cols-2">
                  <div className="min-w-0">
                    <label className="text-xs text-slate-500">Ply</label>
                    <select value={out.ply} onChange={e => { const newOut = [...outputSheets]; newOut[idx].ply = e.target.value; setOutputSheets(newOut); }} className="w-full rounded-lg border border-blue-200 px-2 py-1.5 text-sm bg-white outline-none focus:border-blue-400">
                      <option value="2">2 Ply intermediate</option>
                    </select>
                  </div>
                  <div className="min-w-0">
                    <label className="text-xs text-slate-500">L x W (in)</label>
                    <div className="flex items-center gap-1">
                      <input type="number" required placeholder="L" value={out.lengthInches} onChange={e => { const newOut = [...outputSheets]; newOut[idx].lengthInches = e.target.value; setOutputSheets(newOut); }} className="w-full rounded-lg border border-blue-200 px-2 py-1.5 text-sm bg-white" />
                      <span className="text-slate-400 text-xs">x</span>
                      <input type="number" required placeholder="W" value={out.widthInches} onChange={e => { const newOut = [...outputSheets]; newOut[idx].widthInches = e.target.value; setOutputSheets(newOut); }} className="w-full rounded-lg border border-blue-200 px-2 py-1.5 text-sm bg-white" />
                    </div>
                  </div>
                  <div className="min-w-0">
                    <label className="text-xs text-slate-500">Qty</label>
                    <input type="number" required placeholder="Sheets" value={out.sheetCount} onChange={e => { const newOut = [...outputSheets]; newOut[idx].sheetCount = e.target.value; setOutputSheets(newOut); }} className="w-full rounded-lg border border-blue-200 px-2 py-1.5 text-sm bg-white" />
                  </div>
                  <div className="flex min-w-0 items-end gap-2">
                    <div className="min-w-0 flex-1">
                      <label className="text-xs text-slate-500">Total Wt (kg)</label>
                      <input type="number" step="any" required placeholder="Weight" value={out.totalWeightKg} onChange={e => { const newOut = [...outputSheets]; newOut[idx].totalWeightKg = e.target.value; setOutputSheets(newOut); }} className="w-full rounded-lg border border-blue-200 px-2 py-1.5 text-sm bg-white" />
                    </div>
                    {outputSheets.length > 1 && (
                      <button type="button" onClick={() => setOutputSheets(outputSheets.filter((_, i) => i !== idx))} className="mb-1 text-red-500 hover:text-red-700">
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
              <div className="pt-2 text-right text-sm font-semibold text-blue-800">
                Total Output: {totalOutputWeight.toFixed(2)} kg
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
          Scrap is not recorded during each production run. Record scrap and Thak together when a lot is sold in the Scrap & Thak Sale section.
        </div>

        {/* Footer Summary & Submit */}
        <div className="flex flex-col sm:flex-row items-center justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex gap-6 mb-4 sm:mb-0">
            <div className="text-center">
              <p className="text-xs text-slate-500 uppercase tracking-wider font-semibold">Net Input</p>
              <p className="text-lg font-bold text-amber-600">{totalInputWeight.toFixed(2)} kg</p>
            </div>
            <div className="text-center">
              <p className="text-xs text-slate-500 uppercase tracking-wider font-semibold">Net Output</p>
              <p className="text-lg font-bold text-blue-600">{totalOutputWeight.toFixed(2)} kg</p>
            </div>
          </div>

          <button type="submit" disabled={submitting} className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 px-6 py-3 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:opacity-70">
            {submitting ? <Loader2 className="animate-spin" size={18} /> : <><Factory size={18} /> Record Run & Issue Stock</>}
          </button>
        </div>
        
        {error && <div className="rounded-xl bg-red-50 p-4 text-sm font-medium text-red-700 border border-red-100">{error}</div>}
        {success && <div className="rounded-xl bg-emerald-50 p-4 text-sm font-medium text-emerald-700 border border-emerald-100">{success}</div>}
      </form>
      <DateRangeFilter from={from} to={to} onFromChange={setFrom} onToChange={setTo} onApply={() => fetchReels({ from, to })} onReset={() => { setFrom(''); setTo(''); fetchReels({}); }} loading={loading} label="Production date range" />
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Recent Production Runs</h2>
            <p className="text-sm text-slate-500">Date-filtered production runs with reel-to-sheet traceability and width substitutions</p>
          </div>
          <button type="button" onClick={() => fetchReels({ from, to })} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50">Refresh</button>
        </div>
        {productionRuns.length === 0 ? (
          <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">No production runs recorded yet.</p>
        ) : (
          <div className="space-y-3">
            {productionRuns.map(run => (
              <details key={run._id} className="rounded-xl border border-slate-200 p-4">
                <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3 text-sm">
                  <span className="font-semibold text-slate-900">{run.runNumber} · {new Date(run.runDate).toLocaleDateString()} · {run.shift || '—'} Shift</span>
                  <span className="text-slate-600">{Number(run.totalInputWeightKg?.$numberDecimal || run.totalInputWeightKg || 0).toFixed(2)} kg input → {Number(run.totalOutputWeightKg?.$numberDecimal || run.totalOutputWeightKg || 0).toFixed(2)} kg sheets · ₹{Number(run.totalMaterialCost?.$numberDecimal || run.totalMaterialCost || 0).toFixed(2)} material cost</span>
                  <span className={run.widthSubstitutions?.length ? "rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800" : "rounded-full bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-800"}>{run.widthSubstitutions?.length || 0} width substitutions</span>
                </summary>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><div className="text-xs text-slate-500">Operator: {run.operatorName || '—'} · Machine: {run.machineName || 'Not recorded'}</div><FactoryJobActions stage="corrugation" job={run} label={run.runNumber} onChanged={fetchReels} compact/></div>

                <div className="mt-4 grid gap-4 lg:grid-cols-2">
                  <div>
                    <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Paper materials consumed</h3>
                    <div className="space-y-2">
                      {(run.inputReels || []).map((input, index) => (
                        <div key={input._id || input.reelId || index} className="rounded-lg bg-slate-50 p-3 text-sm">
                          <div className="font-medium text-slate-800">{input.sourceType === 'tukde' ? 'Tukde ' + (input.tukdeCode || input.reelCode || '') : input.reelCode || 'Reel'} · {Number(input.weightConsumedKg?.$numberDecimal || input.weightConsumedKg || 0).toFixed(2)} kg</div>
                          <div className="text-xs text-slate-500">Required {input.requestedWidthInches || '—'}" · Actual {input.actualWidthInches || '—'}" · Difference {Number(input.widthVarianceInches || 0) > 0 ? '+' : ''}{Number(input.widthVarianceInches || 0).toFixed(2)}"</div>
                          <div className="text-xs text-slate-500">Landed rate ₹{Number(input.landedRatePerKg?.$numberDecimal || input.landedRatePerKg || 0).toFixed(2)}/kg · Material ₹{Number(input.materialCost?.$numberDecimal || input.materialCost || 0).toFixed(2)}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Sheets produced</h3>
                    <div className="space-y-2">
                      {(run.outputSheets || []).map((sheet, index) => (
                        <div key={sheet._id || index} className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                          {sheet.ply} Ply · {sheet.lengthInches}" × {sheet.widthInches}" · {sheet.sheetCount} sheets · {Number(sheet.totalWeightKg?.$numberDecimal || sheet.totalWeightKg || 0).toFixed(2)} kg · ₹{Number(sheet.unitCostPerKg?.$numberDecimal || sheet.unitCostPerKg || 0).toFixed(2)}/kg
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </details>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}