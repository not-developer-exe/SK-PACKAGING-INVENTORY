import React, { useMemo, useState } from 'react';
import { Edit3, Trash2, X, Loader2, AlertTriangle, Save, ShieldCheck } from 'lucide-react';
import axiosClient from '../api/axiosClient';
import PortalDialog from './PortalDialog';

const fieldSets = {
  cutting: [
    { key: 'date', label: 'Cutting date', type: 'date', dateField: 'cutDate' },
    { key: 'notes', label: 'Notes', type: 'text', maxLength: 1000 }
  ],
  corrugation: [
    { key: 'date', label: 'Production date', type: 'date', dateField: 'runDate' },
    { key: 'shift', label: 'Shift', type: 'select', options: ['Day', 'Night'] },
    { key: 'operatorName', label: 'Operator', type: 'text', maxLength: 100 },
    { key: 'machineName', label: 'Machine / line', type: 'text', maxLength: 100 }
  ],
  printing: [
    { key: 'date', label: 'Printing date', type: 'date', dateField: 'printDate' },
    { key: 'operatorName', label: 'Operator', type: 'text', maxLength: 100 },
    { key: 'machineName', label: 'Machine / line', type: 'text', maxLength: 100 },
    { key: 'printDescription', label: 'Print / artwork details', type: 'text', maxLength: 160 },
    { key: 'notes', label: 'Notes', type: 'text', maxLength: 1000 }
  ],
  pasting: [
    { key: 'date', label: 'Pasting date', type: 'date', dateField: 'runDate' },
    { key: 'operatorName', label: 'Operator', type: 'text', maxLength: 100 },
    { key: 'machineName', label: 'Machine / line', type: 'text', maxLength: 100 },
    { key: 'notes', label: 'Notes', type: 'text', maxLength: 500 }
  ],
  rotary: [
    { key: 'date', label: 'Rotary date', type: 'date', dateField: 'rotaryDate' },
    { key: 'rotaryOperator', label: 'Operator', type: 'text', maxLength: 100 },
    { key: 'rotaryMachine', label: 'Machine / line', type: 'text', maxLength: 100 },
  ],
  rs: [
    { key: 'date', label: 'RS date', type: 'date', dateField: 'rsDate' },
    { key: 'rsOperator', label: 'Operator', type: 'text', maxLength: 100 },
    { key: 'rsMachine', label: 'Machine / line', type: 'text', maxLength: 100 },
    { key: 'rsOutputQty', label: 'Good RS output', type: 'number', min: 1, step: 1 },
    { key: 'rsRejectedQty', label: 'Rejected quantity', type: 'number', min: 0, step: 1 },
    { key: 'rsNotes', label: 'Notes', type: 'text', maxLength: 500 }
  ],
  stitching: [
    { key: 'date', label: 'Stitching date', type: 'date', dateField: 'stitchingDate' },
    { key: 'stitchingOperator', label: 'Operator', type: 'text', maxLength: 100 },
    { key: 'stitchingMachine', label: 'Machine / line', type: 'text', maxLength: 100 },
    { key: 'stitchingOutputQty', label: 'Good stitched boxes', type: 'number', min: 1, step: 1 },
    { key: 'stitchingRejectedQty', label: 'Rejected quantity', type: 'number', min: 0, step: 1 },
    { key: 'stitchingNotes', label: 'Notes', type: 'text', maxLength: 500 }
  ],
  'die-cutting': [
    { key: 'date', label: 'Die-cutting date', type: 'date', dateField: 'dieCutDate' },
    { key: 'dieCutOperator', label: 'Operator', type: 'text', maxLength: 100 },
    { key: 'dieCutMachine', label: 'Machine / line', type: 'text', maxLength: 100 },
    { key: 'dieCutOutputQty', label: 'Good die-cut output', type: 'number', min: 1, step: 1 },
    { key: 'dieCutRejectedQty', label: 'Rejected quantity', type: 'number', min: 0, step: 1 },
    { key: 'dieCutNotes', label: 'Notes', type: 'text', maxLength: 500 }
  ]
};

const dateValue = value => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

export default function FactoryJobActions({ stage, job, label, onChanged, compact = false }) {
  const fields = fieldSets[stage] || [];
  const [mode, setMode] = useState('');
  const [form, setForm] = useState({});
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const title = label || job?.batchNumber || job?.runNumber || 'Factory job';
  const voided = job?.status === 'voided' || job?.status === 'reversed' || Boolean(job?.voidedAt);

  const initial = useMemo(() => {
    const values = {};
    fields.forEach(field => {
      const source = field.dateField || field.key;
      values[field.key] = field.type === 'date'
        ? dateValue(job?.[source])
        : field.type === 'number'
          ? String(job?.[source] ?? (field.min === 0 ? 0 : ''))
          : job?.[source] ?? '';
    });
    return values;
  }, [job, stage]);

  const open = nextMode => {
    setForm({ ...initial });
    setReason('');
    setError('');
    setMode(nextMode);
  };
  const close = () => {
    if (saving) return;
    setMode('');
    setError('');
  };

  const submit = async event => {
    event.preventDefault();
    if (saving) return;
    if (reason.trim().length < 4) { setError('Please enter a correction reason (at least 4 characters).'); return; }
    setSaving(true);
    setError('');
    try {
      if (mode === 'edit') {
        const payload = { ...form, reason: reason.trim() };
        for (const field of fields.filter(item => item.type === 'number')) payload[field.key] = Number(payload[field.key]);
        await axiosClient.patch('/factory-jobs/' + stage + '/' + job._id, payload);
      } else {
        await axiosClient.delete('/factory-jobs/' + stage + '/' + job._id, { data: { reason: reason.trim() } });
      }
      setMode('');
      setReason('');
      await onChanged?.();
    } catch (err) {
      setError(err.response?.data?.message || (mode === 'edit' ? 'Unable to update this job.' : 'Unable to reverse this job.'));
    } finally {
      setSaving(false);
    }
  };

  if (voided || !job?._id || !fields.length) {
    return <span className="text-xs text-slate-400">{voided ? (job?.status === 'reversed' ? 'Reversed' : 'Voided') : '—'}</span>;
  }

  return <>
    <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <button type="button" onClick={() => open('edit')} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-blue-300 hover:text-blue-700"><Edit3 size={13}/>{compact ? 'Edit' : 'Edit job'}</button>
      <button type="button" onClick={() => open('delete')} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"><Trash2 size={13}/>{compact ? 'Delete' : 'Delete job'}</button>
    </div>
    {mode && <PortalDialog onClose={close} preventClose={saving} labelledBy="factory-job-action-title" panelClassName="max-w-xl">
      <div className="flex items-start justify-between gap-4 border-b border-slate-100 p-5">
        <div className="flex items-start gap-3">
          <span className={'mt-0.5 flex h-9 w-9 items-center justify-center rounded-xl ' + (mode === 'edit' ? 'bg-blue-50 text-blue-700' : 'bg-rose-50 text-rose-700')}>{mode === 'edit' ? <Edit3 size={17}/> : <Trash2 size={17}/>}</span>
          <div>
            <h2 id="factory-job-action-title" className="text-lg font-semibold text-slate-900">{mode === 'edit' ? 'Edit factory job' : 'Delete / reverse factory job'}</h2>
            <p className="mt-0.5 text-sm text-slate-500">{title} · {stage}</p>
          </div>
        </div>
        <button type="button" onClick={close} disabled={saving} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X size={18}/></button>
      </div>
      <form onSubmit={submit} className="min-h-0 space-y-4 overflow-y-auto p-5">
        {mode === 'edit' ? <>
          <p className="text-sm text-slate-600">Correct the job date, operator, machine and stage-specific details. Quantity edits are enabled only where the next stage can still be safely reconciled.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {fields.map(field => <label key={field.key} className={field.type === 'text' && field.maxLength >= 500 ? 'sm:col-span-2' : ''}>
              <span className="mb-1 block text-xs font-semibold text-slate-600">{field.label}</span>
              {field.type === 'select'
                ? <select value={form[field.key] ?? ''} onChange={e => setForm(current => ({ ...current, [field.key]: e.target.value }))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm">{field.options.map(option => <option key={option} value={option}>{option}</option>)}</select>
                : <input required={field.type === 'date' || (field.type === 'number' && field.min > 0) || field.key.toLowerCase().includes('operator')} type={field.type} min={field.min} step={field.step} maxLength={field.maxLength} value={form[field.key] ?? ''} onChange={e => setForm(current => ({ ...current, [field.key]: e.target.value }))} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-400"/>}
            </label>)}
          </div>
          <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-3 text-xs leading-5 text-blue-900"><ShieldCheck size={14} className="mr-1 inline"/>Input stock sources and multi-line quantities are protected from casual editing. To correct a wrong material issue or process quantity, reverse this job first (only when downstream stock is unused), then re-enter it with the correct figures.</div>
        </> : <>
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-5 text-amber-900"><AlertTriangle size={16} className="mr-1 inline"/>This creates a traceable reversal; it does not erase the audit history. The system will restore stock only when it can safely reconstruct the original movements. If a later stage consumed this output, reverse that later job first.</div>
          <p className="text-sm text-slate-600">Job: <strong>{title}</strong></p>
        </>}
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-600">Reason for {mode === 'edit' ? 'correction' : 'reversal'} *</span>
          <textarea required minLength={4} maxLength={500} rows={3} value={reason} onChange={e => setReason(e.target.value)} placeholder="Example: Incorrect sheet count entered; re-entering from verified production slip." className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-400"/>
        </label>
        {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
          <button type="button" onClick={close} disabled={saving} className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700">Cancel</button>
          <button type="submit" disabled={saving || reason.trim().length < 4} className={'inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50 ' + (mode === 'edit' ? 'bg-blue-700 hover:bg-blue-800' : 'bg-rose-700 hover:bg-rose-800')}>{saving ? <Loader2 size={15} className="animate-spin"/> : mode === 'edit' ? <Save size={15}/> : <Trash2 size={15}/>} {saving ? 'Saving…' : mode === 'edit' ? 'Save correction' : 'Reverse job'}</button>
        </div>
      </form>
    </PortalDialog>}
  </>;
}
