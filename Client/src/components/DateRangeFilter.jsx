import React from 'react';
import { CalendarDays, RotateCcw } from 'lucide-react';

export default function DateRangeFilter({ from, to, onFromChange, onToChange, onApply, onReset, loading = false, label = 'Filter records by date' }) {
  return (
    <form onSubmit={(event) => { event.preventDefault(); onApply(); }} className="grid grid-cols-2 items-end gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:flex sm:flex-wrap sm:items-end sm:gap-3 sm:p-4">
      <div className="col-span-2 flex min-w-0 items-center gap-2 text-sm font-semibold leading-5 text-slate-700 sm:col-span-1 sm:mr-1">
        <CalendarDays size={16} className="shrink-0 text-slate-500" />
        <span>{label}</span>
      </div>
      <label className="min-w-0 text-xs font-medium text-slate-600">
        From
        <input type="date" value={from} max={to || undefined} onChange={(event) => onFromChange(event.target.value)} className="mt-1 block w-full min-w-0 rounded-lg border border-slate-200 px-2.5 py-2 text-sm sm:w-auto sm:px-3" />
      </label>
      <label className="min-w-0 text-xs font-medium text-slate-600">
        To
        <input type="date" value={to} min={from || undefined} onChange={(event) => onToChange(event.target.value)} className="mt-1 block w-full min-w-0 rounded-lg border border-slate-200 px-2.5 py-2 text-sm sm:w-auto sm:px-3" />
      </label>
      <button type="submit" disabled={loading} className="inline-flex min-h-10 items-center justify-center rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60">{loading ? 'Loading…' : 'Apply'}</button>
      <button type="button" onClick={onReset} disabled={loading} className="inline-flex min-h-10 items-center justify-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-sm font-medium text-slate-600 disabled:opacity-60"><RotateCcw size={14} /> All dates</button>
    </form>
  );
}
