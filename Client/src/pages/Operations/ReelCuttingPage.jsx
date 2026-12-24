import React, { useEffect, useMemo, useState } from 'react';
import axiosClient from '../../api/axiosClient';
import SearchableSelect from '../../components/SearchableSelect';
import FactoryJobActions from '../../components/FactoryJobActions';
import { calculateCutSheetWeightPreview } from '../../utils/paperWeight';

const today = () => new Date().toLocaleDateString('en-CA');
const blankLine = (sourceType = 'reel') => ({ sourceType, reelId: '' });
const kg = value => Number(value?.$numberDecimal ?? value ?? 0);

export default function ReelCuttingPage() {
  const [data, setData] = useState({ reels: [], tukdes: [], batches: [] });
  const [form, setForm] = useState({
    cutDate: today(),
    lengthInches: '',
    widthInches: '',
    sheetCount: '',
    recoverableWasteKg: '0',
    notes: '',
    inputs: [blankLine()]
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const load = async () => {
    const res = await axiosClient.get('/reel-cutting');
    const reels = res.data.reels || [];
    const tukdes = res.data.tukdes || [];
    setData({ reels, tukdes, batches: res.data.batches || [] });
    setForm(current => ({
      ...current,
      inputs: current.inputs.map(line => !line.reelId
        ? { ...line, sourceType: tukdes.length ? 'tukde' : 'reel' }
        : line)
    }));
  };

  useEffect(() => {
    load().catch(error => setError(error.response?.data?.message || error.message))
      .finally(() => setLoading(false));
  }, []);

  const updateLine = (index, patch) => setForm(current => ({
    ...current,
    inputs: current.inputs.map((line, row) => row === index ? { ...line, ...patch } : line)
  }));

  const addLine = () => setForm(current => current.inputs.length >= 10 ? current : ({
    ...current,
    inputs: [...current.inputs, blankLine(data.tukdes.length ? 'tukde' : 'reel')]
  }));

  const removeLine = index => setForm(current => ({
    ...current,
    inputs: current.inputs.length <= 1 ? current.inputs : current.inputs.filter((_, row) => row !== index)
  }));

  const calculation = useMemo(() => calculateCutSheetWeightPreview({
    inputs: form.inputs,
    reels: data.reels,
    tukdes: data.tukdes,
    lengthInches: form.lengthInches,
    widthInches: form.widthInches,
    sheetCount: form.sheetCount,
    recoverableWasteKg: form.recoverableWasteKg
  }), [form.inputs, form.lengthInches, form.widthInches, form.sheetCount, form.recoverableWasteKg, data.reels, data.tukdes]);

  const sourceCalculation = id => calculation.valid
    ? calculation.usedSources.find(source => String(source.sourceId) === String(id))
    : null;

  const submit = async event => {
    event.preventDefault();
    if (busy) return;
    setError('');
    setSuccess('');

    if (!form.cutDate) { setError('Select the cutting date.'); return; }
    if (!calculation.valid) { setError(calculation.error || 'Complete reel-in and sheet-out details to calculate the paper weight.'); return; }
    if (!form.inputs.length || form.inputs.length > 10 || form.inputs.some(line => !line.reelId)) {
      setError('Select a source reel or verified Tukde for every input row.');
      return;
    }
    const selectedIds = form.inputs.map(line => line.sourceType + ':' + line.reelId);
    if (new Set(selectedIds).size !== selectedIds.length) {
      setError('A source stock lot can only be selected once.');
      return;
    }

    setBusy(true);
    try {
      const result = await axiosClient.post('/reel-cutting', {
        cutDate: form.cutDate,
        lengthInches: Number(form.lengthInches),
        widthInches: Number(form.widthInches),
        sheetCount: Number(form.sheetCount),
        recoverableWasteKg: Number(form.recoverableWasteKg || 0),
        notes: form.notes,
        inputs: form.inputs.map(line => ({
          sourceType: line.sourceType,
          reelId: line.sourceType === 'reel' ? line.reelId : undefined,
          tukdeId: line.sourceType === 'tukde' ? line.reelId : undefined
        }))
      });

      const batch = result.data.batch;
      setSuccess(
        'Cut-sheet batch ' + batch.batchNumber + ' recorded. Calculated sheet weight: ' +
        kg(batch.totalWeightKg).toFixed(3) + ' kg.'
      );
      setForm({
        cutDate: today(),
        lengthInches: '',
        widthInches: '',
        sheetCount: '',
        recoverableWasteKg: '0',
        notes: '',
        inputs: [blankLine(data.tukdes.length ? 'tukde' : 'reel')]
      });
      await load();
    } catch (error) {
      setError(error.response?.data?.message || error.message || 'Unable to record reel-to-sheet cutting.');
    } finally {
      setBusy(false);
    }
  };

  const inputClass = 'w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
  const selectedStockCount = data.reels.length + data.tukdes.length;

  return <div className="space-y-6">
    <header>
      <h1 className="text-2xl font-bold text-slate-900">Reel / Tukde-to-Cut-Sheet Conversion</h1>
      <p className="mt-1 max-w-3xl text-sm leading-5 text-slate-500">
        Select the source reels, enter the cut-sheet size and number of sheets. The ERP calculates paper weight from each source lot's GSM; no manual consumed-weight or output-weight estimate is needed.
      </p>
    </header>

    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
    {success && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{success}</div>}

    <form onSubmit={submit} className="space-y-5 rounded-xl border bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold text-slate-900">New cutting entry</h2>
          <p className="mt-1 text-xs text-slate-500">Up to 10 source lots · verified Tukde are available when their specification and physical weight are confirmed.</p>
        </div>
        <span className="text-xs tabular-nums text-slate-500">{selectedStockCount} source lots available</span>
      </div>

      <div className="grid min-w-0 gap-3 sm:grid-cols-4">
        <label className="min-w-0 text-xs font-semibold text-slate-600">
          Cutting date
          <input className={inputClass + ' mt-1'} type="date" required value={form.cutDate}
            onChange={event => setForm(current => ({ ...current, cutDate: event.target.value }))}/>
        </label>
        <label className="min-w-0 text-xs font-semibold text-slate-600">
          Sheet length (in)
          <input className={inputClass + ' mt-1'} type="number" min="0.01" step="0.01" required value={form.lengthInches}
            onChange={event => setForm(current => ({ ...current, lengthInches: event.target.value }))}/>
        </label>
        <label className="min-w-0 text-xs font-semibold text-slate-600">
          Sheet width (in)
          <input className={inputClass + ' mt-1'} type="number" min="0.01" step="0.01" required value={form.widthInches}
            onChange={event => setForm(current => ({ ...current, widthInches: event.target.value }))}/>
        </label>
        <label className="min-w-0 text-xs font-semibold text-slate-600">
          Number of sheets
          <input className={inputClass + ' mt-1'} type="number" min="1" step="1" required value={form.sheetCount}
            onChange={event => setForm(current => ({ ...current, sheetCount: event.target.value }))}/>
        </label>
      </div>

      <section className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/40 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-amber-950">Reel-in / Tukde-in</h3>
          <button type="button" onClick={addLine} disabled={form.inputs.length >= 10}
            className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 disabled:opacity-40">
            + Add source
          </button>
        </div>

        {form.inputs.map((line, index) => {
          const stocks = line.sourceType === 'tukde' ? data.tukdes : data.reels;
          const options = stocks
            .filter(item => item._id === line.reelId || !form.inputs.some((other, row) =>
              row !== index && other.sourceType === line.sourceType && other.reelId === item._id))
            .map(item => {
              const code = line.sourceType === 'tukde' ? item.tukdeCode : item.reelCode;
              const width = line.sourceType === 'tukde' ? item.widthInches : item.reelWidthInches;
              const remaining = kg(item.remainingWeightKg);
              return {
                value: item._id,
                label: code + ' · ' + width + ' inch · BF ' + item.bf + ' · ' + item.gsm + ' GSM · ' + remaining.toFixed(2) + ' kg left',
                searchText: [code, width, item.bf, item.gsm, item.quality, remaining].join(' ')
              };
            });
          const selected = stocks.find(item => String(item._id) === String(line.reelId));
          const used = sourceCalculation(line.reelId);
          return <div key={index} className="space-y-2 rounded-lg border border-amber-200 bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-amber-900">Source {index + 1}</span>
              <button type="button" onClick={() => removeLine(index)} disabled={form.inputs.length <= 1}
                className="text-xs font-semibold text-rose-600 disabled:opacity-30">Remove</button>
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[130px_minmax(0,1fr)]">
              <label className="min-w-0 text-xs font-semibold text-slate-600">
                Stock type
                <select className={inputClass + ' mt-1'} value={line.sourceType}
                  onChange={event => updateLine(index, { sourceType: event.target.value, reelId: '' })}>
                  <option value="tukde">Verified Tukde</option>
                  <option value="reel">Fresh reel</option>
                </select>
              </label>
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-semibold text-slate-600">Select source lot</label>
                <SearchableSelect required value={line.reelId}
                  onChange={value => updateLine(index, { reelId: value })}
                  placeholder="Search code, width, BF, GSM or quality…"
                  selectPlaceholder="Select source stock"
                  selectClassName={inputClass}
                  options={options}/>
              </div>
            </div>
            {selected && <div className="space-y-1 rounded-lg bg-amber-50 p-2.5 text-xs">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="text-amber-950">{selected.gsm} GSM · BF {selected.bf} · {kg(selected.remainingWeightKg).toFixed(2)} kg available</span>
                {used && <strong className="text-amber-950">Calculated use: {used.weightConsumedKg.toFixed(3)} kg</strong>}
              </div>
              {used && <div className="flex flex-wrap justify-between gap-2 border-t border-amber-200 pt-1">
                <span className="text-slate-600">Sheet paper {used.sheetWeightKg.toFixed(3)} kg · Scrap {used.recoverableWasteKg.toFixed(3)} kg</span>
                <span className="font-semibold text-slate-800">{used.remainingWeightKg.toFixed(3)} kg balance after cutting</span>
              </div>}
            </div>}
          </div>;
        })}

        {!data.tukdes.length && <p className="rounded-lg border border-amber-200 bg-white p-3 text-xs leading-5 text-amber-900">
          No verified, specified Tukde are ready to issue. Estimated-weight and mixed pieces remain unavailable until their physical weight, width, BF and GSM are confirmed.
        </p>}
      </section>

      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="min-w-0 text-xs font-semibold text-slate-600">
          Recoverable trim / scrap (kg)
          <input className={inputClass + ' mt-1'} type="number" min="0" step="0.001" value={form.recoverableWasteKg}
            onChange={event => setForm(current => ({ ...current, recoverableWasteKg: event.target.value }))}/>
          <span className="mt-1 block font-normal text-slate-500">Optional measured waste; this weight is deducted in addition to the calculated good-sheet weight.</span>
        </label>
        <label className="min-w-0 text-xs font-semibold text-slate-600">
          Notes
          <input className={inputClass + ' mt-1'} maxLength="1000" value={form.notes}
            onChange={event => setForm(current => ({ ...current, notes: event.target.value }))} placeholder="Optional"/>
        </label>
      </div>

      {calculation.valid ? (
        <div className="grid gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3 sm:grid-cols-3">
          <div><p className="text-[11px] font-semibold uppercase tracking-wide text-blue-800">Calculated sheet weight</p><p className="mt-1 text-xl font-bold tabular-nums text-blue-950">{calculation.outputWeightKg.toFixed(3)} kg</p></div>
          <div><p className="text-[11px] font-semibold uppercase tracking-wide text-blue-800">Total stock deduction</p><p className="mt-1 text-xl font-bold tabular-nums text-blue-950">{calculation.totalInputWeightKg.toFixed(3)} kg</p></div>
          <div><p className="text-[11px] font-semibold uppercase tracking-wide text-blue-800">Recoverable scrap</p><p className="mt-1 text-xl font-bold tabular-nums text-blue-950">{calculation.recoverableWasteKg.toFixed(3)} kg</p></div>
          <p className="text-xs leading-5 text-blue-900 sm:col-span-3">Weight is calculated from sheet area × source GSM. Sources are allocated from top to bottom; the next source is used only when the previous one cannot supply the remaining sheet area.</p>
        </div>
      ) : (
        <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-5 text-slate-600">
          {form.lengthInches || form.widthInches || form.sheetCount || form.inputs.some(line => line.reelId)
            ? calculation.error
            : 'Select at least one source lot and enter the sheet size and quantity to preview calculated weight.'}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3">
        <button type="submit" disabled={busy || loading || !calculation.valid}
          className="rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
          {busy ? 'Saving…' : 'Save cutting entry'}
        </button>
      </div>
    </form>

    <section className="overflow-hidden rounded-xl border bg-white">
      <div className="border-b p-4">
        <h2 className="font-semibold">Cut-sheet batch register</h2>
        <p className="mt-1 text-xs text-slate-500">Every batch retains its source reel/Tukde references and calculated material cost.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr><th className="p-3">Batch</th><th className="p-3">Date</th><th className="p-3">Dimensions</th><th className="p-3 text-right">Sheets</th><th className="p-3 text-right">Available</th><th className="p-3 text-right">Weight</th><th className="p-3 text-right">Cost/kg</th><th className="p-3">Source materials</th><th className="p-3">Status</th><th className="p-3">Actions</th></tr>
          </thead>
          <tbody className="divide-y">
            {data.batches.map(batch => <tr key={batch._id}>
              <td className="p-3 font-semibold">{batch.batchNumber}</td>
              <td className="p-3">{new Date(batch.cutDate).toLocaleDateString('en-IN')}</td>
              <td className="p-3">{batch.lengthInches} × {batch.widthInches} in</td>
              <td className="p-3 text-right">{batch.sheetCount}</td>
              <td className="p-3 text-right">{batch.remainingSheets}</td>
              <td className="p-3 text-right">{kg(batch.totalWeightKg).toFixed(3)} kg</td>
              <td className="p-3 text-right">₹{kg(batch.unitCostPerKg).toFixed(2)}</td>
              <td className="p-3">{[...(batch.sourceTukde || []).map(item => 'Tukde ' + item.tukdeCode), ...(batch.sourceReels || []).map(item => 'Reel ' + item.reelCode)].join(', ')}</td>
              <td className="p-3"><span className={'inline-flex rounded-full px-2 py-1 text-xs font-medium ' + (batch.status === 'reversed' ? 'bg-rose-100 text-rose-700' : batch.status === 'consumed' ? 'bg-slate-100 text-slate-600' : batch.status === 'partially_used' ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700')}>{batch.status === 'reversed' ? 'Reversed' : batch.status === 'partially_used' ? 'Partially used' : batch.status === 'consumed' ? 'Consumed' : 'Available'}</span></td>
              <td className="p-3"><FactoryJobActions stage="cutting" job={batch} onChanged={load} compact/></td>
            </tr>)}
            {!data.batches.length && <tr><td colSpan="10" className="p-6 text-center text-slate-500">{loading ? 'Loading…' : 'No cut-sheet batches recorded yet.'}</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  </div>;
}
