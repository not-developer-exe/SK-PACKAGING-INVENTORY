import React, { useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw, X, Package, Layers, ArrowDownToLine, FileText, Loader2, Search } from 'lucide-react';
import { inwardService } from '../../services/inwardService';
import { pastingService } from '../../services/pastingService';
import { partiesService } from '../../services/partiesService';
import DateRangeFilter from '../../components/DateRangeFilter';
import { toLocalDateInput } from '../../lib/date';
import PortalDialog from '../../components/PortalDialog';

const blankReelLine = () => ({ reelWidthInches: '', bf: '', gsm: '', quality: 'Natural', reelCount: '', totalWeightKg: '', ratePerKg: '', freightCharges: 0, otherCharges: 0, supplierBatchRef: '', reelWeightsKg: '' });
const blankDuplex = () => ({ lengthInches: '', widthInches: '', sheetCount: '', totalWeightKg: '', ratePerKg: '', supplierId: '', stockLocationType: 'godown', stockLocationPartyId: '', inwardDate: toLocalDateInput(), notes: '' });
const kg = value => Number(value?.$numberDecimal ?? value ?? 0);

export default function StockInwardPage() {
  const [receipts, setReceipts] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [parties, setParties] = useState([]);
  const [reelLocationType, setReelLocationType] = useState('godown');
  const [reelLocationPartyId, setReelLocationPartyId] = useState('');
  const [duplexBatches, setDuplexBatches] = useState([]);
  const [duplexSearch, setDuplexSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [mode, setMode] = useState('reel');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [receiptSearch, setReceiptSearch] = useState('');
  const [editingReceipt, setEditingReceipt] = useState(null);
  const [receiptCancelTarget, setReceiptCancelTarget] = useState(null);
  const [receiptCancelReason, setReceiptCancelReason] = useState('');
  const [receiptActionBusy, setReceiptActionBusy] = useState(false);
  const [receiptActionError, setReceiptActionError] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [invoiceReference, setInvoiceReference] = useState('');
  const [receiptDate, setReceiptDate] = useState(toLocalDateInput());
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState([blankReelLine()]);
  const [duplex, setDuplex] = useState(blankDuplex());
  const [editingDuplexBatch, setEditingDuplexBatch] = useState(null);
  const [duplexCorrectionReason, setDuplexCorrectionReason] = useState('');
  const [reversingDuplexBatch, setReversingDuplexBatch] = useState(null);
  const [duplexReverseReason, setDuplexReverseReason] = useState('');
  const [duplexActionBusy, setDuplexActionBusy] = useState(false);
  const [duplexActionError, setDuplexActionError] = useState('');

  const load = async (dateParams = {}) => {
    setLoading(true);
    try {
      const [recData, supData, partyData, batches] = await Promise.all([
        inwardService.getReceipts(dateParams),
        partiesService.getSuppliers(),
        partiesService.getAllParties(),
        pastingService.getFacingMaterial()
      ]);
      setReceipts(recData || []);
      setSuppliers(supData || []);
      setParties(partyData || []);
      setDuplexBatches((batches || []).filter(batch => batch.materialType === 'duplex'));
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Unable to load stock inward data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const totalDuplexKg = useMemo(
    () => duplexBatches.reduce((sum, batch) => sum + kg(batch.remainingWeightKg), 0),
    [duplexBatches]
  );
  const totalDuplexSheets = useMemo(
    () => duplexBatches.reduce((sum, batch) => sum + Number(batch.remainingSheets || 0), 0),
    [duplexBatches]
  );

  const filteredDuplexBatches = useMemo(() => {
    const terms = duplexSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return duplexBatches.filter(batch => {
      const searchable = [
        batch.batchNumber, batch.lengthInches, batch.widthInches, batch.supplierName,
        batch.status, batch.inwardDate, batch.remainingSheets, kg(batch.remainingWeightKg),
        kg(batch.ratePerKg)
      ].join(' ').toLowerCase();
      return terms.every(term => searchable.includes(term));
    });
  }, [duplexBatches, duplexSearch]);

  const updateLine = (index, field, value) => {
    setLines(current => current.map((line, i) => i === index ? { ...line, [field]: value } : line));
  };

  const closeModal = (force = false) => {
    if (submitting && !force) return;
    setShowModal(false);
    setEditingDuplexBatch(null);
    setEditingReceipt(null);
    setDuplexCorrectionReason('');
    setError('');
  };

  const openEditDuplex = batch => {
    const date = batch.inwardDate ? new Date(batch.inwardDate) : new Date();
    setMode('duplex');
    setEditingDuplexBatch(batch);
    setDuplexCorrectionReason('');
    setDuplex({
      inwardDate: new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0,10),
      supplierId: batch.sourcePartyId?._id || batch.sourcePartyId || '',
      stockLocationType: batch.stockLocationType || (batch.stockLocationPartyId ? 'party' : 'godown'),
      stockLocationPartyId: batch.stockLocationPartyId?._id || batch.stockLocationPartyId || '',
      lengthInches: String(batch.lengthInches || ''), widthInches: String(batch.widthInches || ''),
      sheetCount: String(batch.sheetCount || ''), totalWeightKg: String(kg(batch.receivedWeightKg)),
      ratePerKg: String(kg(batch.ratePerKg)), notes: batch.notes || ''
    });
    setShowModal(true); setError('');
  };

  const filteredReceipts = useMemo(() => {
    const term = receiptSearch.trim().toLowerCase();
    if (!term) return receipts;
    return receipts.filter(receipt => [receipt.receiptNumber, receipt.supplierId?.name, receipt.invoiceReference, receipt.status].some(value => String(value || '').toLowerCase().includes(term)));
  }, [receipts, receiptSearch]);
  const openEditReceipt = receipt => {
    const date = receipt.receiptDate ? new Date(receipt.receiptDate) : new Date();
    setEditingReceipt(receipt); setMode('reel'); setSupplierId(receipt.supplierId?._id || receipt.supplierId || '');
    setInvoiceReference(receipt.invoiceReference || '');
    setReceiptDate(new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0,10));
    setNotes(receipt.notes || '');
    setReelLocationType(receipt.stockLocationType || 'godown');
    setReelLocationPartyId(receipt.stockLocationPartyId?._id || receipt.stockLocationPartyId || '');
    setLines((receipt.lines || []).map(line => ({ reelWidthInches:String(line.reelWidthInches), bf:String(line.bf), gsm:String(line.gsm), quality:line.quality || 'Natural', reelCount:String(line.reelCount), totalWeightKg:String(kg(line.totalWeightKg)), ratePerKg:String(kg(line.ratePerKg)), freightCharges:String(kg(line.freightCharges)), otherCharges:String(kg(line.otherCharges)), supplierBatchRef:line.supplierBatchRef || '', reelWeightsKg:Array.isArray(line.reelWeightsKg) ? line.reelWeightsKg.join(', ') : '' })));
    setShowModal(true); setError('');
  };
  const submitReel = async event => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError('');
    setSuccess('');
    try {
      if (!supplierId) throw new Error('Select a supplier before saving the reel receipt.');
      if (reelLocationType === 'party' && !reelLocationPartyId) throw new Error('Select the party where the reels are physically stored.');
      if (!invoiceReference.trim()) throw new Error('Enter the supplier invoice reference.');
      if (!receiptDate || !lines.length) throw new Error('Select a receipt date and add at least one reel specification.');
      for (const [index, line] of lines.entries()) {
        const width = Number(line.reelWidthInches);
        const bf = Number(line.bf);
        const gsm = Number(line.gsm);
        const reelCount = Number(line.reelCount);
        const totalWeightKg = Number(line.totalWeightKg);
        const ratePerKg = Number(line.ratePerKg);
        const freightCharges = Number(line.freightCharges || 0);
        const otherCharges = Number(line.otherCharges || 0);
        if ([line.reelWidthInches, line.bf, line.gsm, line.reelCount, line.totalWeightKg, line.ratePerKg].some(value => value === '')) {
          throw new Error('Complete all required fields in each reel specification.');
        }
        if (![width, bf, gsm, totalWeightKg].every(value => Number.isFinite(value) && value > 0) || !Number.isInteger(reelCount) || reelCount < 1) {
          throw new Error('Specification ' + (index + 1) + ': width, BF, GSM and weight must be positive, and reel quantity must be a whole number.');
        }
        if (!Number.isFinite(ratePerKg) || ratePerKg < 0 || !Number.isFinite(freightCharges) || freightCharges < 0 || !Number.isFinite(otherCharges) || otherCharges < 0) {
          throw new Error('Specification ' + (index + 1) + ': rates and extra charges cannot be negative or invalid.');
        }
        if (line.reelWeightsKg.trim()) {
          const weights = line.reelWeightsKg.split(',').map(value => Number(value.trim()));
          if (weights.length !== reelCount || weights.some(value => !Number.isFinite(value) || value <= 0)) {
            throw new Error('Specification ' + (index + 1) + ': enter one positive individual weight for every reel, separated by commas.');
          }
        }
      }
      const receiptPayload = {
        supplierId,
        stockLocationType: reelLocationType,
        stockLocationPartyId: reelLocationType === 'party' ? reelLocationPartyId : undefined,
        invoiceReference,
        receiptDate,
        notes,
        lines: lines.map(line => ({
          ...line,
          reelWidthInches: Number(line.reelWidthInches),
          bf: Number(line.bf),
          gsm: Number(line.gsm),
          reelCount: Number(line.reelCount),
          totalWeightKg: Number(line.totalWeightKg),
          ratePerKg: Number(line.ratePerKg),
          freightCharges: Number(line.freightCharges || 0),
          otherCharges: Number(line.otherCharges || 0),
          reelWeightsKg: line.reelWeightsKg.trim() ? line.reelWeightsKg.split(',').map(value => Number(value.trim())) : []
        }))
      };
      if (editingReceipt) await inwardService.updateDraft(editingReceipt._id, receiptPayload);
      else await inwardService.createDraft(receiptPayload);
      setSuccess(editingReceipt ? 'Draft receipt updated.' : 'Reel inward saved as a draft. Post the receipt to add the reels to live stock.');
      setEditingReceipt(null);
      setInvoiceReference('');
      setNotes('');
      setLines([blankReelLine()]);
      closeModal(true);
      await load({ from, to, supplierId: supplierFilter });
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Unable to save reel inward.');
    } finally {
      setSubmitting(false);
    }
  };

  const submitDuplex = async event => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError('');
    setSuccess('');
    try {
      const payload = {
        materialType: 'duplex',
        lengthInches: Number(duplex.lengthInches),
        widthInches: Number(duplex.widthInches),
        sheetCount: Number(duplex.sheetCount),
        totalWeightKg: Number(duplex.totalWeightKg),
        ratePerKg: Number(duplex.ratePerKg),
        supplierId: duplex.supplierId,
        stockLocationType: duplex.stockLocationType,
        stockLocationPartyId: duplex.stockLocationType === 'party' ? duplex.stockLocationPartyId : undefined,
        inwardDate: duplex.inwardDate,
        notes: duplex.notes.trim()
      };
      if (editingDuplexBatch && duplexCorrectionReason.trim().length < 4) throw new Error('Enter a correction reason (at least 4 characters).');
      if (!duplex.supplierId) throw new Error('Select the supplier / source party for Duplex inward.');
      if (duplex.stockLocationType === 'party' && !duplex.stockLocationPartyId) throw new Error('Select where the Duplex sheets are physically stored.');
      if (!duplex.lengthInches || !duplex.widthInches || !duplex.sheetCount || !duplex.totalWeightKg || duplex.ratePerKg === '' || !payload.inwardDate) {
        throw new Error('Complete the Duplex date, size, quantity, weight and rate.');
      }
      if (![payload.lengthInches, payload.widthInches, payload.totalWeightKg].every(value => Number.isFinite(value) && value > 0) || !Number.isInteger(payload.sheetCount) || payload.sheetCount < 1 || !Number.isFinite(payload.ratePerKg) || payload.ratePerKg < 0) {
        throw new Error('Duplex dimensions and weight must be positive, sheet quantity must be a whole number, and rate cannot be negative.');
      }
      const batch = editingDuplexBatch
        ? await pastingService.updateFacingMaterial(editingDuplexBatch._id, { ...payload, reason: duplexCorrectionReason.trim() })
        : await pastingService.receiveFacingMaterial(payload);
      setSuccess(editingDuplexBatch ? 'Duplex batch ' + batch.batchNumber + ' updated.' : 'Duplex received into stock as batch ' + batch.batchNumber + '.');
      setDuplex(blankDuplex());
      setEditingDuplexBatch(null); setDuplexCorrectionReason('');
      closeModal(true);
      await load({ from, to, supplierId: supplierFilter });
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Unable to receive Duplex stock.');
    } finally {
      setSubmitting(false);
    }
  };

  const reverseDuplex = async () => {
    if (!reversingDuplexBatch) return;
    if (duplexReverseReason.trim().length < 4) { setDuplexActionError('Enter a reversal reason between 4 and 500 characters.'); return; }
    setDuplexActionBusy(true); setDuplexActionError('');
    try {
      await pastingService.reverseFacingMaterial(reversingDuplexBatch._id, duplexReverseReason.trim());
      setSuccess('Duplex batch ' + reversingDuplexBatch.batchNumber + ' reversed. Stock history was preserved.');
      setReversingDuplexBatch(null); setDuplexReverseReason('');
      await load({ from, to, supplierId: supplierFilter });
    } catch (err) {
      setDuplexActionError(err.response?.data?.message || 'Unable to reverse this Duplex batch.');
    } finally { setDuplexActionBusy(false); }
  };

  const cancelReceipt = async receipt => {
    const reason = window.prompt('Enter the reason for cancelling ' + receipt.receiptNumber + ':');
    if (!reason || reason.trim().length < 4) return;
    try { await inwardService.cancelReceipt(receipt._id, reason.trim()); setSuccess('Receipt cancelled. Stock and audit history were preserved.'); await load({ from, to, supplierId: supplierFilter }); }
    catch (err) { setError(err.response?.data?.message || 'Unable to cancel this receipt.'); }
  };

  const postReceipt = async id => {
    if (!window.confirm('Post this reel receipt? This creates individual reel units and updates the stock ledger.')) return;
    setError('');
    try {
      await inwardService.postReceipt(id);
      setSuccess('Reel receipt posted. Individual reels are now available in Reel Stock.');
      await load({ from, to, supplierId: supplierFilter });
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to post reel receipt.');
    }
  };

  const field = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100';
  const label = 'mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500';
  const button = 'rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60';

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-blue-700">Inventory · Incoming materials</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">Stock Inward</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">Receive paper reels and pre-cut Duplex into their respective live stock registers.</p>
        </div>
        <button type="button" onClick={() => { setError(''); setMode('reel'); setShowModal(true); }} className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-800">
          <Plus size={17} /> New inward
        </button>
      </div>

      {error && !showModal && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {success && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{success}</div>}

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-3"><span className="rounded-xl bg-blue-50 p-2.5 text-blue-700"><Package size={20}/></span><div><p className="text-xs font-medium text-slate-500">Reel receipts</p><p className="text-2xl font-bold tabular-nums text-slate-900">{receipts.length}</p></div></div>
          <p className="mt-3 text-xs text-slate-500">Draft and posted supplier receipts</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-3"><span className="rounded-xl bg-violet-50 p-2.5 text-violet-700"><Layers size={20}/></span><div><p className="text-xs font-medium text-slate-500">Duplex sheets available</p><p className="text-2xl font-bold tabular-nums text-slate-900">{totalDuplexSheets.toLocaleString('en-IN')}</p></div></div>
          <p className="mt-3 text-xs text-slate-500">{duplexBatches.length} batches · {totalDuplexKg.toLocaleString('en-IN', { maximumFractionDigits: 2 })} kg remaining</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-3"><span className="rounded-xl bg-amber-50 p-2.5 text-amber-700"><FileText size={20}/></span><div><p className="text-xs font-medium text-slate-500">Pending reel drafts</p><p className="text-2xl font-bold tabular-nums text-slate-900">{receipts.filter(receipt => receipt.status === 'draft').length}</p></div></div>
          <p className="mt-3 text-xs text-slate-500">Drafts do not affect available reel stock until posted</p>
        </div>
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div><h2 className="font-semibold text-slate-900">Duplex stock</h2><p className="mt-1 text-xs text-slate-500">Received here; issued to sheet pasting from this stock balance.</p></div>
          <button type="button" onClick={() => load({ from, to, supplierId: supplierFilter })} className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"><RefreshCw size={14}/> Refresh</button>
        </div>
        <div className="space-y-2 border-b border-slate-100 p-4">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input type="search" value={duplexSearch} onChange={event => setDuplexSearch(event.target.value)} placeholder="Search Duplex batch, size, supplier, sheets or kg…" className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-sm outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100" />
          </div>
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
            <span>Showing <strong className="text-slate-700">{filteredDuplexBatches.length}</strong> of {duplexBatches.length} batches</span>
            {duplexSearch && <button type="button" onClick={() => setDuplexSearch('')} className="font-semibold text-blue-700">Clear search</button>}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">Batch</th><th className="px-5 py-3">Received</th><th className="px-5 py-3">Size (in)</th><th className="px-5 py-3 text-right">Sheets left</th><th className="px-5 py-3 text-right">Kg left</th><th className="px-5 py-3 text-right">Rate / kg</th><th className="px-5 py-3">Source party</th><th className="px-5 py-3">Physical location</th><th className="px-5 py-3">Status</th><th className="px-5 py-3 text-right">Actions</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {filteredDuplexBatches.map(batch => <tr key={batch._id} className="hover:bg-slate-50"><td className="px-5 py-3 font-semibold text-slate-800">{batch.batchNumber}</td><td className="px-5 py-3">{new Date(batch.inwardDate).toLocaleDateString('en-IN')}</td><td className="px-5 py-3">{batch.lengthInches} × {batch.widthInches}</td><td className="px-5 py-3 text-right tabular-nums">{Number(batch.remainingSheets).toLocaleString('en-IN')}</td><td className="px-5 py-3 text-right tabular-nums">{kg(batch.remainingWeightKg).toFixed(2)}</td><td className="px-5 py-3 text-right tabular-nums">₹{kg(batch.ratePerKg).toFixed(2)}</td><td className="px-5 py-3">{batch.sourcePartyId?.name || batch.supplierName || '—'}</td><td className="px-5 py-3"><span className="text-xs font-medium text-slate-600">{batch.stockLocationPartyId?.name || batch.stockLocationLabel || 'SK Godown'}</span></td><td className="px-5 py-3"><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">{batch.status}</span></td><td className="px-5 py-3 text-right"><div className="inline-flex gap-2"><button type="button" onClick={() => openEditDuplex(batch)} disabled={batch.status === 'voided'} className="rounded-md border border-blue-200 px-2.5 py-1.5 text-xs font-semibold text-blue-700 disabled:opacity-40">Edit</button><button type="button" onClick={() => { setReversingDuplexBatch(batch); setDuplexReverseReason(''); setDuplexActionError(''); }} disabled={batch.status === 'voided'} className="rounded-md border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 disabled:opacity-40">Reverse</button></div></td></tr>)}
              {!filteredDuplexBatches.length && <tr><td colSpan={10} className="px-5 py-10 text-center text-sm text-slate-500">{duplexBatches.length ? 'No Duplex batches match this search.' : 'No Duplex stock received yet. Use New inward → Duplex to add a batch.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5"><div><h2 className="font-semibold text-slate-900">Reel receipt history</h2><p className="mt-1 text-xs text-slate-500">Search receipts; edit drafts or cancel unused posted receipts.</p></div><input type="search" value={receiptSearch} onChange={event=>setReceiptSearch(event.target.value)} placeholder="Search receipt, supplier, invoice…" className="w-full rounded-lg border px-3 py-2 text-sm sm:max-w-xs"/></div>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-4">
          <div className="min-w-52"><label className={label}>Supplier filter</label><select value={supplierFilter} onChange={event => setSupplierFilter(event.target.value)} className={field}><option value="">All suppliers</option>{suppliers.map(supplier => <option key={supplier._id} value={supplier._id}>{supplier.name}</option>)}</select></div>
          <div className="min-w-[280px] flex-1"><DateRangeFilter from={from} to={to} onFromChange={setFrom} onToChange={setTo} onApply={() => load({ from, to, supplierId: supplierFilter })} onReset={() => { setFrom(''); setTo(''); setSupplierFilter(''); load({}); }} loading={loading} label="Receipt date range"/></div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[850px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">Receipt #</th><th className="px-5 py-3">Date</th><th className="px-5 py-3">Supplier</th><th className="px-5 py-3">Invoice ref</th><th className="px-5 py-3 text-right">Lines</th><th className="px-5 py-3">Status</th><th className="px-5 py-3 text-right">Action</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {filteredReceipts.map(receipt => <tr key={receipt._id} className="hover:bg-slate-50"><td className="px-5 py-4 font-semibold text-slate-900">{receipt.receiptNumber}</td><td className="px-5 py-4">{new Date(receipt.receiptDate).toLocaleDateString('en-IN')}</td><td className="px-5 py-4">{receipt.supplierId?.name || '—'}</td><td className="px-5 py-4">{receipt.invoiceReference}</td><td className="px-5 py-4 text-right tabular-nums">{receipt.lines?.length || 0}</td><td className="px-5 py-4"><span className={receipt.status === 'posted' ? 'rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700' : 'rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700'}>{receipt.status}</span></td><td className="px-5 py-4 text-right"><div className="inline-flex gap-2">{receipt.status === 'draft' && <><button type="button" onClick={() => openEditReceipt(receipt)} className="rounded-lg border border-blue-200 px-2.5 py-1.5 text-xs font-semibold text-blue-700">Edit</button><button type="button" onClick={() => postReceipt(receipt._id)} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">Post</button></>}{receipt.status !== 'cancelled' && <button type="button" onClick={() => cancelReceipt(receipt)} className="rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700">Cancel</button>}{receipt.status === 'cancelled' && <span className="text-xs text-slate-400">Cancelled</span>}</div></td></tr>)}
              {!receipts.length && !loading && <tr><td colSpan={7} className="px-5 py-10 text-center text-slate-500">No reel receipts match these filters.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {showModal && <PortalDialog labelledBy="stock-inward-title" panelClassName="max-w-5xl" onClose={closeModal} preventClose={submitting}>
          <div className="flex shrink-0 items-start justify-between border-b border-slate-100 bg-white p-5"><div><h2 id="stock-inward-title" className="text-lg font-bold text-slate-900">{editingDuplexBatch ? 'Edit Duplex inward' : 'New stock inward'}</h2><p className="mt-1 text-sm text-slate-500">Choose the material category, then enter its purchase details.</p></div><button type="button" onClick={closeModal} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Close"><X size={19}/></button></div>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-5 erp-scrollbar">
            <div><p className={label}>Material type</p><div className="flex items-center gap-3">
              <span className={mode === 'reel' ? 'text-sm font-bold text-blue-700' : 'text-sm font-medium text-slate-400'}>Reel</span>
              <button type="button" role="switch" aria-label="Switch between Reel and Duplex inward" aria-checked={mode === 'duplex'} onClick={() => { setMode(mode === 'reel' ? 'duplex' : 'reel'); setError(''); }} className={'relative inline-flex h-8 w-14 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ' + (mode === 'duplex' ? 'bg-violet-700' : 'bg-blue-700')}>
                <span className={'inline-block h-6 w-6 transform rounded-full bg-white shadow-md transition-transform ' + (mode === 'duplex' ? 'translate-x-7' : 'translate-x-1')}/>
              </button>
              <span className={mode === 'duplex' ? 'text-sm font-bold text-violet-700' : 'text-sm font-medium text-slate-400'}>Duplex</span>
            </div></div>
            {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
            {mode === 'reel' ? <form onSubmit={submitReel} className="space-y-5">
              <div className="grid gap-3 sm:grid-cols-3">
                <div><label className={label}>Supplier *</label><select required value={supplierId} onChange={event => setSupplierId(event.target.value)} className={field}><option value="">Select supplier</option>{suppliers.map(supplier => <option key={supplier._id} value={supplier._id}>{supplier.name}</option>)}</select>{!suppliers.length && <p className="mt-1 text-xs text-amber-700">Add a supplier in Party Master before receiving reel stock.</p>}</div>
                <div><label className={label}>Invoice reference *</label><input required value={invoiceReference} onChange={event => setInvoiceReference(event.target.value)} placeholder="Supplier invoice number" className={field}/></div>
                <div><label className={label}>Receipt date *</label><input required type="date" value={receiptDate} onChange={event => setReceiptDate(event.target.value)} className={field}/></div>
                <div><label className={label}>Physical stock location *</label><select value={reelLocationType} onChange={event => { setReelLocationType(event.target.value); setReelLocationPartyId(''); }} className={field}><option value="godown">SK Godown</option><option value="party">At an external party</option></select></div>
                {reelLocationType === 'party' && <div><label className={label}>Stored at *</label><select required value={reelLocationPartyId} onChange={event => setReelLocationPartyId(event.target.value)} className={field}><option value="">Select location party</option>{parties.map(party => <option key={party._id} value={party._id}>{party.name}</option>)}</select></div>}
              </div>
              <div className="space-y-3 border-t border-slate-100 pt-4">
                <div className="flex items-center justify-between"><div><h3 className="font-semibold text-slate-900">Reel specifications</h3><p className="mt-1 text-xs text-slate-500">Each row represents reels with the same width, BF, GSM, quality and rate.</p></div><button type="button" onClick={() => setLines(current => [...current, blankReelLine()])} className="rounded-lg border border-blue-200 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50">+ Add specification</button></div>
                {lines.map((line, index) => <div key={index} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="mb-3 flex items-center justify-between"><span className="text-xs font-bold uppercase tracking-wide text-slate-500">Specification {index + 1}</span>{lines.length > 1 && <button type="button" onClick={() => setLines(current => current.filter((_, i) => i !== index))} className="text-xs font-semibold text-red-600">Remove</button>}</div>
                  <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
                    <div><label className={label}>Width (in) *</label><input required type="number" min="0.01" step="any" value={line.reelWidthInches} onChange={event => updateLine(index, 'reelWidthInches', event.target.value)} placeholder="36" className={field}/></div>
                    <div><label className={label}>BF *</label><input required type="number" min="0.01" step="any" value={line.bf} onChange={event => updateLine(index, 'bf', event.target.value)} placeholder="18" className={field}/></div>
                    <div><label className={label}>GSM *</label><input required type="number" min="0.01" step="any" value={line.gsm} onChange={event => updateLine(index, 'gsm', event.target.value)} placeholder="140" className={field}/></div>
                    <div><label className={label}>Quality *</label><select value={line.quality} onChange={event => updateLine(index, 'quality', event.target.value)} className={field}><option value="Natural">Natural</option><option value="GY">Golden Yellow</option></select></div>
                    <div><label className={label}>Reel qty *</label><input required type="number" min="1" step="1" value={line.reelCount} onChange={event => updateLine(index, 'reelCount', event.target.value)} placeholder="5" className={field}/></div>
                    <div><label className={label}>Total kg *</label><input required type="number" min="0.001" step="any" value={line.totalWeightKg} onChange={event => updateLine(index, 'totalWeightKg', event.target.value)} placeholder="450" className={field}/></div>
                    <div className="sm:col-span-2"><label className={label}>Rate / kg (₹) *</label><input required type="number" min="0" step="any" value={line.ratePerKg} onChange={event => updateLine(index, 'ratePerKg', event.target.value)} placeholder="42.50" className={field}/></div>
                    <div><label className={label}>Freight (₹)</label><input type="number" min="0" step="any" value={line.freightCharges} onChange={event => updateLine(index, 'freightCharges', event.target.value)} className={field}/></div>
                    <div><label className={label}>Other (₹)</label><input type="number" min="0" step="any" value={line.otherCharges} onChange={event => updateLine(index, 'otherCharges', event.target.value)} className={field}/></div>
                    <div className="sm:col-span-2"><label className={label}>Reel batch ref</label><input value={line.supplierBatchRef} onChange={event => updateLine(index, 'supplierBatchRef', event.target.value)} placeholder="Optional" className={field}/></div>
                    <div className="sm:col-span-6"><label className={label}>Individual reel weights (optional)</label><input value={line.reelWeightsKg} onChange={event => updateLine(index, 'reelWeightsKg', event.target.value)} placeholder="150.5, 148.2, 151.3" className={field}/><p className="mt-1 text-xs text-slate-500">Enter one weight per reel. Leave blank to divide the total equally and mark the weights as estimated.</p></div>
                  </div>
                </div>)}
              </div>
              <div><label className={label}>Receipt notes</label><textarea rows="2" value={notes} onChange={event => setNotes(event.target.value)} className={field} placeholder="Optional notes for this receipt"/></div>
              <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4"><button type="button" onClick={closeModal} className={button + ' border border-slate-200 text-slate-700 hover:bg-slate-50'}>Cancel</button><button disabled={submitting} className={button + ' inline-flex items-center gap-2 bg-blue-700 text-white hover:bg-blue-800'}>{submitting && <Loader2 size={16} className="animate-spin"/>}Save reel draft</button></div>
            </form> : <form onSubmit={submitDuplex} className="space-y-5">
              <div className="rounded-xl border border-violet-100 bg-violet-50/60 p-4"><h3 className="font-semibold text-violet-950">Duplex paper inward</h3><p className="mt-1 text-xs text-violet-800">Enter pre-cut sheet dimensions and quantities. This batch will be available in Sheet Pasting for issue against production.</p></div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div><label className={label}>Inward date *</label><input required type="date" value={duplex.inwardDate} onChange={event => setDuplex({ ...duplex, inwardDate: event.target.value })} className={field}/></div>
                <div><label className={label}>Supplier / source party *</label><select required value={duplex.supplierId} onChange={event => setDuplex({ ...duplex, supplierId: event.target.value })} className={field}><option value="">Select supplier</option>{suppliers.map(party => <option key={party._id} value={party._id}>{party.name}</option>)}</select></div>
                <div><label className={label}>Physical stock location *</label><select value={duplex.stockLocationType} onChange={event => setDuplex({ ...duplex, stockLocationType: event.target.value, stockLocationPartyId: '' })} className={field}><option value="godown">SK Godown</option><option value="party">At an external party</option></select></div>
                {duplex.stockLocationType === 'party' && <div><label className={label}>Stored at *</label><select required value={duplex.stockLocationPartyId} onChange={event => setDuplex({ ...duplex, stockLocationPartyId: event.target.value })} className={field}><option value="">Select location party</option>{parties.map(party => <option key={party._id} value={party._id}>{party.name}</option>)}</select></div>}
                <div><label className={label}>Length (inches) *</label><input required type="number" min="0.1" step="any" value={duplex.lengthInches} onChange={event => setDuplex({ ...duplex, lengthInches: event.target.value })} placeholder="e.g. 40" className={field}/></div>
                <div><label className={label}>Width (inches) *</label><input required type="number" min="0.1" step="any" value={duplex.widthInches} onChange={event => setDuplex({ ...duplex, widthInches: event.target.value })} placeholder="e.g. 30" className={field}/></div>
                <div><label className={label}>Number of sheets *</label><input required type="number" min="1" step="1" value={duplex.sheetCount} onChange={event => setDuplex({ ...duplex, sheetCount: event.target.value })} placeholder="1000" className={field}/></div>
                <div><label className={label}>Total weight (kg) *</label><input required type="number" min="0.001" step="any" value={duplex.totalWeightKg} onChange={event => setDuplex({ ...duplex, totalWeightKg: event.target.value })} placeholder="260" className={field}/></div>
                <div><label className={label}>Purchase rate (₹ / kg) *</label><input required type="number" min="0" step="any" value={duplex.ratePerKg} onChange={event => setDuplex({ ...duplex, ratePerKg: event.target.value })} placeholder="45.00" className={field}/></div>
                <div><label className={label}>Total purchase value</label><div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-bold tabular-nums text-slate-900">₹{(Number(duplex.totalWeightKg || 0) * Number(duplex.ratePerKg || 0)).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div></div>
              </div>
              <div><label className={label}>Notes</label><textarea rows="2" value={duplex.notes} onChange={event => setDuplex({ ...duplex, notes: event.target.value })} className={field} placeholder="Optional purchase / batch details"/></div>
              {editingDuplexBatch && <div><label className={label}>Correction reason *</label><textarea required minLength={4} maxLength={500} rows="2" value={duplexCorrectionReason} onChange={event => setDuplexCorrectionReason(event.target.value)} className={field} placeholder="Explain why this inward record is being corrected."/></div>}
              <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4"><button type="button" onClick={closeModal} className={button + ' border border-slate-200 text-slate-700 hover:bg-slate-50'}>Cancel</button><button disabled={submitting} className={button + ' inline-flex items-center gap-2 bg-violet-700 text-white hover:bg-violet-800'}>{submitting && <Loader2 size={16} className="animate-spin"/>}{editingDuplexBatch ? 'Save Duplex correction' : 'Receive Duplex stock'}</button></div>
            </form>}
          </div>
      </PortalDialog>}
      {reversingDuplexBatch && <PortalDialog labelledBy="reverse-duplex-title" panelClassName="max-w-lg" onClose={() => { if(!duplexActionBusy){setReversingDuplexBatch(null);setDuplexReverseReason('');setDuplexActionError('');} }} preventClose={duplexActionBusy}>
        <div className="border-b p-5"><h2 id="reverse-duplex-title" className="font-semibold text-slate-900">Reverse Duplex inward</h2><p className="mt-1 text-xs text-slate-500">{reversingDuplexBatch.batchNumber} · {reversingDuplexBatch.remainingSheets} sheets remaining</p></div>
        <div className="space-y-4 p-5"><p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">This preserves the original batch and records a negative stock movement. Reversal is blocked if any quantity has already been used.</p>
          <label className="block text-sm">Reason *<textarea minLength={4} maxLength={500} rows="3" value={duplexReverseReason} onChange={event=>setDuplexReverseReason(event.target.value)} className={field} placeholder="Why should this inward entry be reversed?"/></label>
          {duplexActionError&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{duplexActionError}</p>}
          <div className="flex justify-end gap-2 border-t pt-4"><button type="button" disabled={duplexActionBusy} onClick={()=>setReversingDuplexBatch(null)} className={button+' border border-slate-200 text-slate-700'}>Cancel</button><button type="button" disabled={duplexActionBusy} onClick={reverseDuplex} className={button+' bg-rose-700 text-white'}>{duplexActionBusy?'Reversing…':'Reverse stock entry'}</button></div>
        </div>
      </PortalDialog>}
    </div>
  );
}
