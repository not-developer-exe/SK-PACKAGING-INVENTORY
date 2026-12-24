import React, { useState, useEffect, useMemo } from 'react';
import axiosClient from '../../api/axiosClient';
import { inventoryService } from '../../services/inventoryService';
import { productionService } from '../../services/productionService';
import DateRangeFilter from '../../components/DateRangeFilter';
import SearchableSelect from '../../components/SearchableSelect';
import FactoryJobActions from '../../components/FactoryJobActions';
import { Factory, Plus, Loader2, Trash2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { calculatePaperWeightPreview } from '../../utils/paperWeight';

export default function ProductionPage() {
  const [availableReels, setAvailableReels] = useState([]);
  const [availableTukdes, setAvailableTukdes] = useState([]);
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
  const [showConsumedReelEntry, setShowConsumedReelEntry] = useState(false);
  const [consumedReelId, setConsumedReelId] = useState('');
  const [consumedReelReason, setConsumedReelReason] = useState('Physically empty reel confirmed by operator');
  const [markingConsumed, setMarkingConsumed] = useState(false);
  
  const [inputReels, setInputReels] = useState([
    { reelRole: 'plain_surface', sourceType: 'reel', reelId: '' },
    { reelRole: 'flute', sourceType: 'reel', reelId: '' }
  ]);
  
  const [outputSheets, setOutputSheets] = useState([
    { ply: 2, lengthInches: '', widthInches: '', sheetCount: '' }
  ]);

  useEffect(() => {
    fetchReels();
  }, []);

  const fetchReels = async (dateParams = {}) => {
    try {
      setLoading(true);
      const [reels, runs, issueOptions] = await Promise.all([
        inventoryService.getPhysicalReels(),
        productionService.getRuns(dateParams),
        axiosClient.get('/production/issue-options')
      ]);
      setAvailableReels(reels);
      setAvailableTukdes(issueOptions.data.tukdes || []);

      setProductionRuns(runs);
    } catch (err) {
      console.error('Error fetching reels:', err);
    } finally {
      setLoading(false);
    }
  };

  // Paper consumption is calculated from output area, the selected reels' GSM and flute take-up.
  const paperCalculation = useMemo(() => calculatePaperWeightPreview({
    inputReels, availableReels, availableTukdes, outputSheets, fluteProfile
  }), [inputReels, availableReels, availableTukdes, outputSheets, fluteProfile]);
  const totalInputWeight = paperCalculation.valid ? paperCalculation.totalInputWeightKg : 0;
  const totalOutputWeight = paperCalculation.valid ? paperCalculation.totalOutputWeightKg : 0;
  const calculatedSource = sourceId => paperCalculation.valid
    ? paperCalculation.usedSources.find(source => String(source.sourceId) === String(sourceId))
    : null;
  const usageForSource = sourceId => calculatedSource(sourceId)?.weightConsumedKg || 0;
  const remainingAfterSource = (sourceId, currentWeight) =>
    calculatedSource(sourceId)?.remainingWeightKg ?? currentWeight;
  const selectedConsumedReel = availableReels.find(reel => String(reel._id) === String(consumedReelId));
  
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSuccess('');
    if (!runDate || !operatorName.trim()) { setError('Select a production date and enter the operator name.'); return; }
    if (inputReels.length < 2 || inputReels.some(line => !line.reelId)) { setError('Select at least one plain-surface reel and one flute reel.'); return; }
    if (!paperCalculation.valid) { setError(paperCalculation.error || 'Complete reel-in, 2-ply sheet size and sheet-out details to calculate paper weight.'); return; }

    try {
      setSubmitting(true);
      const res = await productionService.recordRun({
        shift,
        runDate,
        operatorName,
        machineName,
        fluteProfile,
        inputReels: inputReels.map(r => ({
          sourceType: r.sourceType,
          reelRole: r.reelRole,
          reelId: r.sourceType === 'reel' ? r.reelId : undefined,
          tukdeId: r.sourceType === 'tukde' ? r.reelId : undefined
        })),
        outputSheets: outputSheets.map(s => ({
          ply: 2,
          lengthInches: Number(s.lengthInches),
          widthInches: Number(s.widthInches),
          sheetCount: Number(s.sheetCount)
        }))
      });

      const transfers = (res.transferredReels || []).length
        ? ' ' + res.transferredReels.map(item => item.reelCode + ' moved to Tukde as ' + item.tukdeCode + ' (' + Number(item.remainingWeightKg).toFixed(2) + ' kg).').join(' ')
        : '';
      setSuccess(`${res.runNumber} recorded. Calculated paper consumption: ${Number(res.totalPaperWeightKg || 0).toFixed(2)} kg.${transfers}`);
      
      // Reset form
      setOperatorName('');
      setMachineName('');
      setFluteProfile('narrow');
      setInputReels([
        { reelRole: 'plain_surface', sourceType: 'reel', reelId: '' },
        { reelRole: 'flute', sourceType: 'reel', reelId: '' }
      ]);
      setOutputSheets([{ ply: 2, lengthInches: '', widthInches: '', sheetCount: '' }]);
      fetchReels(); // Refresh physical reels drop-down

    } catch (err) {
      setError(err.response?.data?.message || 'Error recording production');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkReelConsumed = async event => {
    event.preventDefault();
    if (markingConsumed) return;
    if (!consumedReelId) { setError('Select the reel that is physically empty.'); return; }
    if (consumedReelReason.trim().length < 4) { setError('Enter a short confirmation note.'); return; }
    setMarkingConsumed(true);
    setError('');
    setSuccess('');
    try {
      const result = await productionService.markReelConsumed(consumedReelId, consumedReelReason.trim());
      setSuccess(result.message + ' ' + result.reelCode + ': ' +
        Number(result.remainingWeightWrittenOffKg || 0).toFixed(2) + ' kg written off.');
      setConsumedReelId('');
      setShowConsumedReelEntry(false);
      await fetchReels({ from, to });
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to mark this reel fully consumed.');
    } finally {
      setMarkingConsumed(false);
    }
  };

  if (loading) return <div className="flex h-64 items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={32} /></div>;

  return (
    <div className="erp-production-page mx-auto w-full max-w-7xl min-w-0 space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Corrugation — 2-Ply Production</h1>
        <p className="mt-1 max-w-3xl text-sm leading-5 text-slate-500">Select the reels fed into the corrugator, enter each 2-ply sheet size and the number of sheets produced. The ERP calculates paper consumption from GSM and flute profile — no manual kilogram estimates.</p>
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



        <div className="grid min-w-0 grid-cols-1 gap-5 xl:grid-cols-2">
          {/* Input Materials (Reels) */}
          <div className="min-w-0 rounded-2xl border border-amber-200 bg-amber-50/30 p-4 sm:p-5">
            <div className="mb-4 flex min-w-0 flex-col items-start gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold text-amber-900">Reel-in</h2>
                <p className="mt-1 max-w-xl text-xs leading-5 text-amber-800">Select the paper reels or verified Tukde fed into this run. Add multiple reels in the order they enter the corrugator.</p>
              </div>
              <span className="inline-flex max-w-full shrink-0 rounded-full bg-amber-100/80 px-2.5 py-1 text-[11px] font-semibold leading-4 text-amber-900">Plain + flute · max 10 inputs</span>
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
                      label: code + ' · ' + width + ' inch · BF ' + item.bf + ' · ' + item.gsm + ' GSM · ' +
                        (item.quality === 'GY' ? 'GY' : 'Natural') + ' · ' + remaining.toFixed(2) + ' kg left',
                      searchText: [code, width, item.bf, item.gsm, item.quality, remaining].join(' ')
                    };
                  });
                const selected = sources.find(item => String(item._id) === String(input.reelId));
                const remaining = Number(selected?.remainingWeightKg?.$numberDecimal || selected?.remainingWeightKg || 0);
                const calculatedUse = usageForSource(input.reelId);
                return (
                  <div key={idx} className="space-y-2 rounded-xl border border-amber-200 bg-white p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-bold uppercase tracking-wide text-amber-900">
                        {input.reelRole === 'plain_surface' ? 'Plain-surface paper' : 'Flute paper'} · Reel-in {idx + 1}
                      </p>
                      <button type="button" onClick={() => setInputReels(current => current.filter((_, index) => index !== idx))}
                        disabled={inputReels.filter(line => line.reelRole === input.reelRole).length <= 1}
                        className="text-xs font-semibold text-rose-600 disabled:opacity-30">Remove</button>
                    </div>
                    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(125px,0.7fr)_minmax(0,1.3fr)]">
                      <label className="min-w-0 text-xs leading-4 text-amber-800">Stock type
                        <select value={input.sourceType} onChange={event => {
                          const next = [...inputReels];
                          next[idx] = { ...next[idx], sourceType: event.target.value, reelId: '' };
                          setInputReels(next);
                        }} className="mt-1 w-full rounded-lg border border-amber-200 bg-white px-2 py-2 text-sm">
                          <option value="reel">Fresh reel</option>
                          <option value="tukde">Verified Tukde</option>
                        </select>
                      </label>
                      <div className="min-w-0">
                        <label className="mb-1 block text-xs leading-4 text-amber-800">
                          {input.sourceType === 'tukde' ? 'Select Tukde' : 'Select paper reel'}
                        </label>
                        <SearchableSelect required value={input.reelId} onChange={value => {
                          const next = [...inputReels];
                          next[idx] = { ...next[idx], reelId: value };
                          setInputReels(next);
                        }} placeholder="Search reel code, width, BF or GSM…" selectPlaceholder="Select stock…" 
                          selectClassName="min-w-0 w-full max-w-full rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm"
                          options={sourceOptions} />
                      </div>
                    </div>
                    {selected && (
                      <div className="space-y-2 rounded-lg bg-amber-50 px-3 py-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-amber-900">{selected.gsm} GSM · {selected.bf} BF · {remaining.toFixed(2)} kg available</span>
                          {paperCalculation.valid && calculatedUse > 0 &&
                            <span className="font-semibold tabular-nums text-amber-900">Calculated use: {calculatedUse.toFixed(2)} kg</span>}
                        </div>
                        {paperCalculation.valid && calculatedUse > 0 && (() => {
                          const remainingAfter = remainingAfterSource(input.reelId, remaining);
                          return (
                            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-200 pt-2">
                              <span className="text-slate-600">Balance after this run: {remainingAfter.toFixed(2)} kg</span>
                              {remainingAfter <= 0.000001
                                ? <span className="font-semibold text-rose-700">Fully consumed</span>
                                : remainingAfter <= 200
                                  ? <span className="font-semibold text-amber-800">Moves to Tukde</span>
                                  : <span className="font-semibold text-emerald-700">Remains in Reel Stock</span>}
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                );
              })}
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setInputReels(current => [...current, {
                  reelRole: 'plain_surface', sourceType: availableTukdes.length ? 'tukde' : 'reel', reelId: ''
                }])} disabled={inputReels.length >= 10}
                  className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-900 disabled:opacity-40">+ Add plain-surface reel</button>
                <button type="button" onClick={() => setInputReels(current => [...current, {
                  reelRole: 'flute', sourceType: availableTukdes.length ? 'tukde' : 'reel', reelId: ''
                }])} disabled={inputReels.length >= 10}
                  className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-900 disabled:opacity-40">+ Add flute reel</button>
              </div>
              <div className="rounded-lg border border-amber-200 bg-white p-3">
                <label className="mb-1 block text-xs font-semibold text-amber-900">Flute profile</label>
                <select required value={fluteProfile} onChange={event => setFluteProfile(event.target.value)}
                  className="w-full rounded-lg border border-amber-200 px-3 py-2 text-sm bg-white">
                  <option value="narrow">Narrow flute · 50% extra paper (1.50×)</option>
                  <option value="broad">Broad flute · 60% extra paper (1.60×)</option>
                </select>
                <p className="mt-1 text-xs leading-5 text-amber-800">
                  Reel rows are consumed top-to-bottom within each paper role. The next reel is used only when the previous selected reel runs out.
                </p>
              </div>
              <div className="rounded-lg bg-amber-100/70 p-3 text-xs leading-5 text-amber-900">
                The ERP calculates paper use from reel GSM, 2-ply sheet dimensions and sheet quantity. No one needs to estimate consumed kilograms. Any reel left with 200 kg or less is automatically transferred to Tukde stock.
              </div>
              {paperCalculation.valid ? (
                <div className="rounded-lg border border-amber-200 bg-white p-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-semibold text-amber-900">Calculated paper deduction</span>
                    <strong className="tabular-nums text-amber-900">{totalInputWeight.toFixed(2)} kg</strong>
                  </div>
                  <div className="mt-1 flex justify-between text-xs text-slate-600">
                    <span>Plain: {paperCalculation.outputs.reduce((sum, row) => sum + row.plainPaperWeightKg, 0).toFixed(2)} kg</span>
                    <span>Flute: {paperCalculation.outputs.reduce((sum, row) => sum + row.flutePaperWeightKg, 0).toFixed(2)} kg</span>
                  </div>
                </div>
              ) : (
                <p className="rounded-lg border border-amber-200 bg-white/70 p-3 text-xs leading-5 text-slate-500">
                  Select both input reels and complete the output sheet sizes and quantities to see the calculated deduction.
                </p>
              )}
            </div>
          </div>

          {/* Output Sheets */}
          <div className="min-w-0 rounded-2xl border border-blue-200 bg-blue-50/30 p-4 sm:p-5">
            <div className="mb-4 flex min-w-0 flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold text-blue-900">2-ply Sheet-out</h2>
                <p className="mt-1 text-xs text-blue-800">Enter the size and quantity that came out of the corrugator.</p>
              </div>
              <button type="button" onClick={() => setOutputSheets(current => [...current, {
                ply: 2, lengthInches: '', widthInches: '', sheetCount: ''
              }])} className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50">
                <Plus size={16} /> Add sheet size
              </button>
            </div>

            <div className="space-y-3">
              {outputSheets.map((out, idx) => {
                const calculated = paperCalculation.valid ? paperCalculation.outputs[idx] : null;
                return (
                  <div key={idx} className="grid min-w-0 grid-cols-1 gap-3 rounded-xl border border-blue-100 bg-white p-3 sm:grid-cols-2">
                    <div className="flex items-center justify-between gap-2 sm:col-span-2">
                      <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800">2-ply output · Size {idx + 1}</span>
                      {outputSheets.length > 1 && (
                        <button type="button" onClick={() => setOutputSheets(current => current.filter((_, index) => index !== idx))}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50">
                          <Trash2 size={14} /> Remove
                        </button>
                      )}
                    </div>
                    <label className="min-w-0 text-xs font-medium text-slate-600">Length (in)
                      <input type="number" min="0.1" step="0.1" required placeholder="Sheet length"
                        value={out.lengthInches} onChange={event => setOutputSheets(current => current.map((row, index) =>
                          index === idx ? { ...row, lengthInches: event.target.value } : row))}
                        className="mt-1 w-full rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm" />
                    </label>
                    <label className="min-w-0 text-xs font-medium text-slate-600">Width (in)
                      <input type="number" min="0.1" step="0.1" required placeholder="Sheet width"
                        value={out.widthInches} onChange={event => setOutputSheets(current => current.map((row, index) =>
                          index === idx ? { ...row, widthInches: event.target.value } : row))}
                        className="mt-1 w-full rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm" />
                    </label>
                    <label className="min-w-0 text-xs font-medium text-slate-600 sm:col-span-2">Sheets produced
                      <input type="number" min="1" step="1" required placeholder="Number of sheets"
                        value={out.sheetCount} onChange={event => setOutputSheets(current => current.map((row, index) =>
                          index === idx ? { ...row, sheetCount: event.target.value } : row))}
                        className="mt-1 w-full rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm" />
                    </label>
                    {calculated ? (
                      <div className="rounded-lg bg-blue-50 p-3 sm:col-span-2">
                        <div className="flex flex-wrap justify-between gap-2 text-xs text-blue-900">
                          <span>Plain paper: {calculated.plainPaperWeightKg.toFixed(2)} kg</span>
                          <span>Flute paper: {calculated.flutePaperWeightKg.toFixed(2)} kg</span>
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-blue-900">Calculated 2-ply paper weight</span>
                          <strong className="text-lg tabular-nums text-blue-900">{calculated.totalWeightKg.toFixed(2)} kg</strong>
                        </div>
                      </div>
                    ) : (
                      <p className="rounded-lg bg-blue-50 p-3 text-xs leading-5 text-slate-500 sm:col-span-2">
                        Calculated weight appears when reel-in, dimensions and sheet quantity are complete.
                      </p>
                    )}
                  </div>
                );
              })}
              {paperCalculation.valid ? (
                <div className="rounded-xl border border-blue-200 bg-white p-3 text-right">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Total calculated sheet-out weight</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-blue-900">{totalOutputWeight.toFixed(2)} kg</p>
                </div>
              ) : paperCalculation.error && outputSheets.some(row => row.sheetCount || row.lengthInches || row.widthInches) ? (
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">{paperCalculation.error}</p>
              ) : null}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
          Scrap is not recorded during each production run. Record scrap and Thak together when a lot is sold in the Scrap & Thak Sale section.
        </div>

        {/* Footer Summary & Submit */}
        <div className="flex flex-col sm:flex-row items-center justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 sm:mb-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Calculated paper consumption</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-blue-900">{paperCalculation.valid ? totalOutputWeight.toFixed(2) : '—'} kg</p>
            <p className="text-xs text-slate-500">Plain + flute paper · based on GSM and sheet-out</p>
          </div>

          <button type="submit" disabled={submitting} className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 px-6 py-3 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:opacity-70">
            {submitting ? <Loader2 className="animate-spin" size={18} /> : <><Factory size={18} /> Record Run & Issue Stock</>}
          </button>
        </div>
        
        {error && <div className="rounded-xl bg-red-50 p-4 text-sm font-medium text-red-700 border border-red-100">{error}</div>}
        {success && <div className="rounded-xl bg-emerald-50 p-4 text-sm font-medium text-emerald-700 border border-emerald-100">{success}</div>}
      </form>
      <section className="overflow-hidden rounded-2xl border border-rose-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
          <div className="min-w-0">
            <h2 className="font-semibold text-slate-900">Consumed Reel Entry</h2>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-500">
              Use this separate entry only when a reel is physically empty but the calculated stock balance is still above zero.
            </p>
          </div>
          <button type="button" onClick={() => setShowConsumedReelEntry(value => !value)}
            className="inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-100">
            <CheckCircle2 size={16}/>{showConsumedReelEntry ? 'Close entry' : 'Mark consumed reel'}
          </button>
        </div>
        {showConsumedReelEntry && (
          <form onSubmit={handleMarkReelConsumed} className="grid min-w-0 gap-3 border-t border-rose-100 bg-rose-50/40 p-4 sm:grid-cols-2 sm:p-5">
            <label className="min-w-0 text-xs font-semibold text-slate-700">
              Select physically empty reel
              <select required value={consumedReelId} onChange={event => setConsumedReelId(event.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal">
                <option value="">Choose a reel</option>
                {availableReels.map(reel => {
                  const balance = Number(reel.remainingWeightKg?.$numberDecimal || reel.remainingWeightKg || 0);
                  return <option key={reel._id} value={reel._id}>
                    {reel.reelCode} · {reel.reelWidthInches}" · BF {reel.bf} · {reel.gsm} GSM · {balance.toFixed(2)} kg balance
                  </option>;
                })}
              </select>
              {selectedConsumedReel && (
                <span className="mt-1 block font-normal text-slate-500">
                  Current calculated balance: {Number(selectedConsumedReel.remainingWeightKg?.$numberDecimal || selectedConsumedReel.remainingWeightKg || 0).toFixed(2)} kg
                </span>
              )}
            </label>
            <label className="min-w-0 text-xs font-semibold text-slate-700">
              Confirmation note
              <textarea required minLength={4} maxLength={500} rows={2} value={consumedReelReason}
                onChange={event => setConsumedReelReason(event.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal"/>
            </label>
            <div className="rounded-lg border border-rose-200 bg-white p-3 text-xs leading-5 text-rose-800 sm:col-span-2">
              <AlertTriangle size={14} className="mr-1 inline-block"/> This action closes the reel and writes off its entire remaining calculated balance. Confirm only after the physical reel is empty. It does not create a new production run.
            </div>
            <div className="flex justify-end sm:col-span-2">
              <button type="submit" disabled={markingConsumed || !consumedReelId}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-50">
                {markingConsumed ? <Loader2 size={16} className="animate-spin"/> : <CheckCircle2 size={16}/>}
                {markingConsumed ? 'Saving…' : 'Confirm reel is fully consumed'}
              </button>
            </div>
          </form>
        )}
      </section>
      <DateRangeFilter from={from} to={to} onFromChange={setFrom} onToChange={setTo} onApply={() => fetchReels({ from, to })} onReset={() => { setFrom(''); setTo(''); fetchReels({}); }} loading={loading} label="Production date range" />
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Recent Production Runs</h2>
            <p className="text-sm text-slate-500">Date-filtered runs with source-reel traceability and calculated paper weights</p>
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
                          <div className="font-medium text-slate-800">{input.sourceType === 'tukde' ? 'Tukde ' + (input.tukdeCode || input.reelCode || '') : input.reelCode || 'Reel'} · {Number(input.weightConsumedKg?.$numberDecimal || input.weightConsumedKg || 0).toFixed(2)} kg calculated use</div>
                          <div className="text-xs text-slate-500">{input.reelRole === 'plain_surface' ? 'Plain-surface' : 'Flute'} · {input.gsm} GSM · {input.actualWidthInches || '—'}" source width</div>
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
                          {sheet.ply} Ply · {sheet.lengthInches}" × {sheet.widthInches}" · {sheet.sheetCount} sheets · {Number(sheet.totalWeightKg?.$numberDecimal || sheet.totalWeightKg || 0).toFixed(2)} kg total · Plain {Number(sheet.plainPaperWeightKg?.$numberDecimal || sheet.plainPaperWeightKg || 0).toFixed(2)} kg + Flute {Number(sheet.flutePaperWeightKg?.$numberDecimal || sheet.flutePaperWeightKg || 0).toFixed(2)} kg · ₹{Number(sheet.unitCostPerKg?.$numberDecimal || sheet.unitCostPerKg || 0).toFixed(2)}/kg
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