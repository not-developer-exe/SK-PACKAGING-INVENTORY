import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import axiosClient from '../../api/axiosClient';
import {
  ArrowDownToLine, ArrowLeftRight, BarChart3, BookOpen, Boxes, CalendarDays,
  ChartNoAxesCombined, ClipboardCheck, Download, FileSpreadsheet, FileText,
  Filter, Package, Receipt, RefreshCw, Search, ShoppingCart, TrendingUp, Users, Wallet
} from 'lucide-react';
import { downloadCsv, downloadPdf } from '../../utils/reportExport';

const today = () => {
  const date = new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const monthStart = () => today().slice(0, 8) + '01';
const money = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(value || 0));
const number = value => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 }).format(Number(value || 0));
const dateText = value => value ? new Date(value).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }) : '—';

const reports = [
  {
    id: 'sales', title: 'Sales Register', subtitle: 'Every issued invoice with tax, collection and balance.', endpoint: '/reports/centre/sales',
    columns: [
      { key: 'date', label: 'Date', render: row => dateText(row.date) },
      { key: 'invoiceNumber', label: 'Invoice' },
      { key: 'partyName', label: 'Customer' },
      { key: 'workspace', label: 'Workspace' },
      { key: 'items', label: 'Items' },
      { key: 'taxableValue', label: 'Taxable value', render: row => money(row.taxableValue) },
      { key: 'gst', label: 'GST', render: row => money(row.gst) },
      { key: 'invoiceTotal', label: 'Invoice total', render: row => money(row.invoiceTotal) },
      { key: 'received', label: 'Received', render: row => money(row.received) },
      { key: 'balance', label: 'Balance', render: row => money(row.balance) },
      { key: 'status', label: 'Status' }
    ],
    summary: data => [
      ['Invoices', number(data.summary?.invoiceCount)],
      ['Taxable sales', money(data.summary?.taxableSales)],
      ['GST', money(data.summary?.gst)],
      ['Invoiced total', money(data.summary?.invoiceTotal)],
      ['Received', money(data.summary?.received)],
      ['Balance due', money(data.summary?.balance)]
    ],
    filters: { party: true, workspace: true }
  },
  {
    id: 'purchases', title: 'Purchase Register', subtitle: 'Posted paper inward and supplier bills, kept separate for reconciliation.', endpoint: '/reports/centre/purchases',
    columns: [
      { key: 'date', label: 'Date', render: row => dateText(row.date) },
      { key: 'sourceType', label: 'Source' },
      { key: 'supplierName', label: 'Supplier' },
      { key: 'reference', label: 'Supplier invoice / ref.' },
      { key: 'receiptNumber', label: 'Inward no.' },
      { key: 'detail', label: 'Material details' },
      { key: 'reels', label: 'Reels' },
      { key: 'weightKg', label: 'Weight kg', render: row => row.weightKg === '' ? '—' : number(row.weightKg) },
      { key: 'amount', label: 'Recorded value', render: row => money(row.amount) },
      { key: 'status', label: 'Status' }
    ],
    summary: data => [
      ['Posted inward receipts', number(data.summary?.postedInwardCount)],
      ['Inward value', money(data.summary?.inwardValue)],
      ['Supplier bills recorded', number(data.summary?.supplierBillCount)],
      ['Supplier bill value', money(data.summary?.supplierBillValue)]
    ],
    filters: { party: true }
  },
  {
    id: 'statement', title: 'Party Statement', subtitle: 'Opening balance, dated transactions and running balance for one customer or supplier.', endpoint: '/reports/centre/party-statement',
    columns: [
      { key: 'date', label: 'Date', render: row => dateText(row.date) },
      { key: 'type', label: 'Transaction' },
      { key: 'reference', label: 'Reference' },
      { key: 'debit', label: 'Debit', render: row => money(row.debit) },
      { key: 'credit', label: 'Credit', render: row => money(row.credit) },
      { key: 'balance', label: 'Running balance', render: row => money(row.balance) }
    ],
    summary: data => [
      ['Opening balance', money(data.summary?.openingBalance)],
      ['Period debit', money(data.summary?.debitTotal)],
      ['Period credit', money(data.summary?.creditTotal)],
      ['Closing balance', money(data.summary?.closingBalance)]
    ],
    filters: { party: true, requiredParty: true }
  },
  {
    id: 'party-items', title: 'Party-wise Item Sales', subtitle: 'See which items each customer bought, quantity, average rate and taxable value.', endpoint: '/reports/centre/party-item-sales',
    columns: [
      { key: 'partyName', label: 'Customer' },
      { key: 'itemName', label: 'Item / product' },
      { key: 'unit', label: 'Unit' },
      { key: 'quantity', label: 'Quantity', render: row => number(row.quantity) },
      { key: 'averageRate', label: 'Average rate', render: row => money(row.averageRate) },
      { key: 'taxableSales', label: 'Taxable sales', render: row => money(row.taxableSales) },
      { key: 'invoiceCount', label: 'Invoices' }
    ],
    summary: data => [
      ['Customers', number(data.summary?.partyCount)],
      ['Distinct items', number(data.summary?.itemCount)],
      ['Quantity sold', number(data.summary?.quantitySold)],
      ['Taxable sales', money(data.summary?.taxableSales)]
    ],
    filters: { party: true, workspace: true }
  }
];

const reportGroups = [
  {
    title: 'Financial performance',
    description: 'Profitability, expenses, cash position and period activity.',
    reports: [
      { title: 'Profit & Loss', description: 'Revenue, cost of goods, gross profit and recorded expenses.', href: '/reports/profit-loss', icon: ChartNoAxesCombined },
      { title: 'Receivables & Payables', description: 'Customer dues, supplier balances and ageing.', href: '/reports/financial-health', icon: Wallet },
      { title: 'Expenses Register', description: 'Operating, finance and landed-cost expenses.', href: '/expenses', icon: Receipt },
      { title: 'Daily & Monthly Activity', description: 'Operational and financial movement by period.', href: '/reports/activity', icon: BarChart3 }
    ]
  },
  {
    title: 'Sales & reconciliation',
    description: 'Cross-check invoices, dispatch challans and customer sales.',
    reports: [
      { title: 'Sales Dispatch Reconciliation', description: 'Compare dispatched finished goods with invoiced quantities.', href: '/reports/sales-reconciliation', icon: ClipboardCheck },
      { title: 'Sales Invoice Workspace', description: 'Create, search and review issued GST invoices.', href: '/sales', icon: FileText }
    ]
  },
  {
    title: 'Inventory & factory',
    description: 'Current stock, inventory value, movements and production loss.',
    reports: [
      { title: 'Stock Register & Movement Ledger', description: 'Live reel, sheet, facing, finished goods and movement details.', href: '/inventory/ledger', icon: BookOpen },
      { title: 'Inventory Valuation', description: 'Quantity and carrying value by stock category.', href: '/reports/inventory-valuation', icon: Package },
      { title: 'Stock Reconciliation', description: 'Compare physical counts against system balances.', href: '/admin/stock-reconciliation', icon: ArrowLeftRight },
      { title: 'Waste Register', description: 'Recorded production waste, scrap and adjustments.', href: '/operations/waste', icon: Boxes }
    ]
  }
];

export default function ReportCentrePage() {
  const [activeReport, setActiveReport] = useState('sales');
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const [partyId, setPartyId] = useState('');
  const [workspace, setWorkspace] = useState('all');
  const [parties, setParties] = useState([]);
  const [reportData, setReportData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [partyLoading, setPartyLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  const config = reports.find(item => item.id === activeReport) || reports[0];

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setPartyLoading(true);
      try {
        const { data } = await axiosClient.get('/reports/centre/parties');
        if (mounted) setParties(data.parties || []);
      } catch (e) {
        if (mounted) setError(e.response?.data?.message || 'Unable to load customer and supplier filters.');
      } finally {
        if (mounted) setPartyLoading(false);
      }
    };
    load();
    return () => { mounted = false; };
  }, []);

  const runReport = async () => {
    if (!from || !to || from > to) {
      setError('Choose a valid date range. The start date must be on or before the end date.');
      return;
    }
    if (config.filters?.requiredParty && !partyId) {
      setError('Select a customer or supplier before generating a Party Statement.');
      return;
    }
    setLoading(true);
    setError('');
    setReportData(null);
    try {
      const params = { from, to };
      if (config.filters?.party && partyId) params.partyId = partyId;
      if (config.filters?.workspace) params.workspace = workspace;
      const { data } = await axiosClient.get(config.endpoint, { params });
      setReportData(data);
      setQuery('');
    } catch (e) {
      setError(e.response?.data?.message || e.message || 'Unable to generate this report.');
    } finally {
      setLoading(false);
    }
  };

  const visibleRows = useMemo(() => {
    const rows = reportData?.rows || [];
    const normalized = query.trim().toLowerCase();
    if (!normalized) return rows;
    return rows.filter(row => Object.values(row).some(value => String(value ?? '').toLowerCase().includes(normalized)));
  }, [reportData, query]);

  const exportSummary = config.summary ? config.summary(reportData || {}) : [];
  const subtitle = reportData?.period
    ? 'Period: ' + reportData.period.from + ' to ' + reportData.period.to + ' · Currency: INR'
    : 'Currency: INR';

  const exportCsv = () => {
    if (!reportData) return;
    downloadCsv(config.title + '-' + from + '-to-' + to, config.columns, visibleRows);
  };
  const exportPdf = () => {
    if (!reportData) return;
    downloadPdf(
      config.title + '-' + from + '-to-' + to,
      config.title,
      subtitle + (reportData.party ? ' · Party: ' + reportData.party.name : ''),
      config.columns,
      visibleRows,
      exportSummary.map(([label, value]) => label + ': ' + value)
    );
  };

  const selectReport = id => {
    setActiveReport(id);
    setReportData(null);
    setError('');
    setQuery('');
  };

  const activeParty = parties.find(party => party._id === partyId);
  const dataReports = reports;

  return (
    <div className="mx-auto max-w-7xl space-y-7 pb-10">
      <header className="relative overflow-hidden rounded-3xl bg-[#111f33] p-6 text-white shadow-lg sm:p-8">
        <div className="pointer-events-none absolute -right-10 -top-16 h-64 w-64 rounded-full bg-[#d49a6a]/10 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-5">
          <div className="max-w-2xl">
            <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-[#e4b184]"><ChartNoAxesCombined size={16}/> Business intelligence</div>
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Reports Centre</h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-slate-300">A single workspace for sales, purchases, party statements, item movement, financial performance and inventory reports.</p>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.06] px-4 py-3 text-xs text-slate-300">
            <CalendarDays size={16} className="text-[#e4b184]"/> Filter by business period
          </div>
        </div>
      </header>

      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><h2 className="text-lg font-semibold text-slate-900">Business registers</h2><p className="mt-1 text-sm text-slate-500">Detailed transaction reports with downloadable PDF and CSV files.</p></div>
          <div className="flex items-center gap-2 text-xs text-slate-500"><FileSpreadsheet size={15}/> {dataReports.length} interactive registers</div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {dataReports.map((report, index) => {
            const Icon = [FileText, ShoppingCart, Users, TrendingUp][index];
            const active = activeReport === report.id;
            return (
              <button key={report.id} type="button" onClick={() => selectReport(report.id)}
                className={'rounded-2xl border p-4 text-left transition hover:-translate-y-0.5 hover:shadow-md ' + (active ? 'border-[#bd8251] bg-[#fff8f1] shadow-sm' : 'border-slate-200 bg-white hover:border-slate-300')}>
                <div className="flex items-center justify-between gap-3">
                  <span className={'flex h-10 w-10 items-center justify-center rounded-xl ' + (active ? 'bg-[#f3dfcd] text-[#8f5930]' : 'bg-slate-100 text-slate-600')}><Icon size={19}/></span>
                  {active && <span className="rounded-full bg-[#edd2ba] px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-[#754522]">Selected</span>}
                </div>
                <h3 className="mt-4 font-semibold text-slate-900">{report.title}</h3>
                <p className="mt-1 text-xs leading-5 text-slate-500">{report.subtitle}</p>
              </button>
            );
          })}
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 p-5">
          <div><div className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#a66b3e]">Report workspace</div><h2 className="mt-1 text-xl font-bold text-slate-900">{config.title}</h2><p className="mt-1 text-sm text-slate-500">{config.subtitle}</p></div>
          {reportData && <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={exportCsv} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"><FileSpreadsheet size={15}/> Export CSV</button>
            <button type="button" onClick={exportPdf} className="inline-flex items-center gap-2 rounded-lg bg-[#17263d] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#263b5a]"><Download size={15}/> Download PDF</button>
          </div>}
        </div>

        <div className="grid gap-3 border-b border-slate-100 bg-slate-50/70 p-4 md:grid-cols-2 xl:grid-cols-5">
          <label className="text-xs font-semibold text-slate-600">From date<input type="date" value={from} max={to} onChange={event => setFrom(event.target.value)} className="mt-1.5 block h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-slate-800"/></label>
          <label className="text-xs font-semibold text-slate-600">To date<input type="date" value={to} min={from} onChange={event => setTo(event.target.value)} className="mt-1.5 block h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-slate-800"/></label>
          {config.filters?.party && <label className="text-xs font-semibold text-slate-600">{config.filters.requiredParty ? 'Select party *' : 'Party filter'}<select value={partyId} onChange={event => setPartyId(event.target.value)} disabled={partyLoading} className="mt-1.5 block h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-slate-800"><option value="">{config.filters.requiredParty ? 'Choose customer or supplier' : 'All parties'}</option>{parties.map(party => <option key={party._id} value={party._id}>{party.name} · {party.type}{party.isActive === false ? ' · Archived' : ''}</option>)}</select></label>}
          {config.filters?.workspace && <label className="text-xs font-semibold text-slate-600">Sales workspace<select value={workspace} onChange={event => setWorkspace(event.target.value)} className="mt-1.5 block h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-slate-800"><option value="all">All workspaces</option><option value="regular">Regular sales</option><option value="sk-b-sales">SK B Sales</option></select></label>}
          <div className="flex items-end"><button type="button" onClick={runReport} disabled={loading} className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#bd8251] px-4 text-sm font-semibold text-white transition hover:bg-[#a96d3d] disabled:opacity-60"><Filter size={16}/>{loading ? 'Generating…' : 'Run report'}</button></div>
        </div>

        {error && <div role="alert" className="m-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
        {loading ? <div className="p-12 text-center text-sm text-slate-500"><RefreshCw size={20} className="mx-auto mb-2 animate-spin"/>Generating report data…</div>
          : !reportData ? <div className="p-12 text-center"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500"><FileText size={22}/></div><h3 className="mt-3 font-semibold text-slate-800">Ready to generate</h3><p className="mx-auto mt-1 max-w-md text-sm text-slate-500">{config.filters?.requiredParty && !partyId ? 'Select a party and reporting period to generate its statement.' : 'Choose your filters, then run the report. You can export the resulting table as CSV or PDF.'}</p><button onClick={runReport} type="button" className="mt-4 rounded-lg bg-[#17263d] px-4 py-2.5 text-sm font-semibold text-white">Generate {config.title}</button></div>
          : <>
            {config.summary && <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-2 xl:grid-cols-4">{exportSummary.map(([label, value]) => <div key={label} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3"><div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</div><div className="mt-1 text-lg font-bold tabular-nums text-slate-900">{value}</div></div>)}</div>}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
              <div className="text-xs text-slate-500">{visibleRows.length.toLocaleString('en-IN')} of {(reportData.rows || []).length.toLocaleString('en-IN')} rows · {reportData.period?.from} to {reportData.period?.to}{reportData.party ? ' · ' + reportData.party.name : ''}</div>
              <label className="relative block w-full sm:w-72"><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search within this report…" className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs outline-none focus:border-[#bd8251]"/></label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-xs">
                <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr>{config.columns.map(column => <th key={column.key} className="whitespace-nowrap px-3 py-3">{column.label}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleRows.map((row, index) => <tr key={row.id || row.invoiceNumber || row.receiptNumber || row.reference || index} className="hover:bg-slate-50/80">
                    {config.columns.map(column => <td key={column.key} className="max-w-[260px] px-3 py-3 text-slate-700"><span className="block truncate" title={String(row[column.key] ?? '')}>{column.render ? column.render(row) : (row[column.key] ?? '—')}</span></td>)}
                  </tr>)}
                  {!visibleRows.length && <tr><td colSpan={config.columns.length} className="px-4 py-12 text-center text-sm text-slate-500">No matching records were found for these filters.</td></tr>}
                </tbody>
              </table>
            </div>
            {reportData.notes?.length > 0 && <div className="border-t border-slate-100 bg-amber-50/50 px-5 py-4"><h3 className="text-xs font-bold uppercase tracking-wide text-amber-900">Report notes</h3><ul className="mt-2 space-y-1 text-xs leading-5 text-amber-900/80">{reportData.notes.map(note => <li key={note}>• {note}</li>)}</ul></div>}
            {reportData.note && <div className="border-t border-slate-100 bg-slate-50 px-5 py-3 text-xs leading-5 text-slate-600">{reportData.note}</div>}
          </>}
      </section>

      <section className="space-y-4">
        <div><h2 className="text-lg font-semibold text-slate-900">More business reports</h2><p className="mt-1 text-sm text-slate-500">Open the dedicated report screens for analysis and operational detail.</p></div>
        {reportGroups.map(group => <div key={group.title} className="space-y-3">
          <div><h3 className="text-sm font-semibold text-slate-800">{group.title}</h3><p className="text-xs text-slate-500">{group.description}</p></div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {group.reports.map(report => { const Icon = report.icon; return <Link key={report.href} to={report.href} className="group rounded-xl border border-slate-200 bg-white p-4 transition hover:-translate-y-0.5 hover:border-[#d5a780] hover:shadow-md"><div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-600 transition group-hover:bg-[#f5e5d8] group-hover:text-[#8f5930]"><Icon size={18}/></div><div className="mt-3 text-sm font-semibold text-slate-900">{report.title}</div><p className="mt-1 text-xs leading-5 text-slate-500">{report.description}</p><div className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-[#a66b3e]">Open report <ArrowDownToLine size={12}/></div></Link>; })}
          </div>
        </div>)}
      </section>
    </div>
  );
}
