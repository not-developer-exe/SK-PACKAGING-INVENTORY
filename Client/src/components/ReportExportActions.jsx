import React from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import { downloadCsv, downloadPdf } from '../utils/reportExport';

export default function ReportExportActions({
  title,
  subtitle = '',
  columns = [],
  rows = [],
  summaryLines = [],
  compact = false
}) {
  if (!Array.isArray(rows) || !rows.length || !Array.isArray(columns) || !columns.length) return null;
  const fileName = title + '-' + new Date().toISOString().slice(0, 10);
  const classes = compact
    ? 'inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50'
    : 'inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50';
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => downloadCsv(fileName, columns, rows)} className={classes}>
        <FileSpreadsheet size={14}/> CSV
      </button>
      <button type="button" onClick={() => downloadPdf(fileName, title, subtitle, columns, rows, summaryLines)} className={classes}>
        <Download size={14}/> PDF
      </button>
    </div>
  );
}
