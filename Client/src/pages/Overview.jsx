import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { dashboardService } from '../services/dashboardService';
import {
  ArrowDownToLine, ArrowRight, ArrowUpRight, Boxes, CalendarDays, CheckCircle2,
  ChevronRight, ClipboardList, Clock3, Factory, FilePlus2, FileText, Layers3,
  Package, PackageCheck, Receipt, RefreshCw, Scissors, Trash2, Users, Wallet
} from 'lucide-react';

const number = (value, digits = 0) => Number(value ?? 0).toLocaleString('en-IN', {
  maximumFractionDigits: digits
});

const formatDate = (value, options) => {
  if (!value) return 'Date unavailable';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleDateString('en-IN', options);
};

const primaryActions = [
  {
    label: 'Record stock inward',
    description: 'Add incoming paper and materials',
    to: '/inventory/inward',
    icon: PackageCheck,
    accent: 'copper',
    permission: 'inward.create'
  },
  {
    label: 'Record production',
    description: 'Open a factory production entry',
    to: '/operations/production',
    icon: Factory,
    accent: 'blue',
    permission: 'production.record'
  },
  {
    label: 'Create delivery challan',
    description: 'Dispatch finished boxes',
    to: '/operations/dispatch',
    icon: ClipboardList,
    accent: 'blue',
    permission: 'dispatch.create'
  },
  {
    label: 'Create GST invoice',
    description: 'Prepare a customer invoice',
    to: '/sales/new',
    icon: FilePlus2,
    accent: 'copper',
    permission: 'sales.create'
  }
];

const secondaryActions = [
  { label: 'Reel stock', to: '/inventory/reels', icon: Layers3, permission: 'stock.view' },
  { label: 'Customers & suppliers', to: '/parties', icon: Users, permission: 'parties.view' },
  { label: 'Expenses', to: '/expenses', icon: Receipt, permission: 'expenses.view' },
  { label: 'Bank & cash', to: '/finance', icon: Wallet, permission: 'finance.view' }
];

const factoryStages = [
  { number: '01', label: 'Raw material', detail: 'Reels & paper stock', to: '/inventory/reels', icon: Layers3, permission: 'stock.view' },
  { number: '02', label: 'Production', detail: 'Corrugation & conversion', to: '/operations/production', icon: Factory, permission: 'production.view' },
  { number: '03', label: 'Finished goods', detail: 'Available box stock', to: '/operations/finished-goods', icon: Boxes, permission: 'conversion.view' },
  { number: '04', label: 'Dispatch', detail: 'Customer deliveries', to: '/operations/dispatch', icon: ClipboardList, permission: 'dispatch.view' }
];

function MetricCard({ label, value, unit, helper, icon: Icon, tone, to, action }) {
  const tones = {
    copper: 'bg-[#c98652]/10 text-[#a7653c] ring-[#d49a6a]/20',
    blue: 'bg-sky-50 text-sky-700 ring-sky-100',
    green: 'bg-emerald-50 text-emerald-700 ring-emerald-100'
  };

  return (
    <article className="group relative min-w-0 overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.025)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#d49a6a]/45 hover:shadow-[0_12px_28px_rgba(15,23,42,0.07)]">
      <div className="flex items-start justify-between gap-3">
        <div className={`flex h-10 w-10 items-center justify-center rounded-xl ring-1 ${tones[tone] || tones.copper}`}>
          <Icon size={19} strokeWidth={1.9} />
        </div>
        <span className="rounded-full bg-slate-50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">Current stock</span>
      </div>
      <div className="mt-5">
        <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-slate-500">{label}</p>
        <p className="mt-2 flex flex-wrap items-baseline gap-x-2">
          <span className="text-[2rem] font-bold leading-none tracking-tight text-[#132238] tabular-nums">{value}</span>
          {unit && <span className="text-sm font-semibold text-slate-500">{unit}</span>}
        </p>
        <p className="mt-2 min-h-5 text-xs text-slate-500">{helper}</p>
      </div>
      <Link to={to} className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-[#a7653c] transition group-hover:gap-2.5 hover:text-[#7c482b]">
        {action} <ArrowUpRight size={14} />
      </Link>
    </article>
  );
}

export default function Overview() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const displayName = (user?.name || user?.email || 'there').trim().split(/\s+/)[0];
  const hour = Number(new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    hourCycle: 'h23'
  }).format(new Date()));
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const today = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(new Date());

  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState(null);
  const [clockNow, setClockNow] = useState(() => new Date());
  const liveTime = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }).format(clockNow);

  const fetchStats = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await dashboardService.getStats();
      setStats({
        reels: data?.reels ?? null,
        boxes: data?.boxes ?? null,
        waste: data?.waste ?? null,
        recentActivity: Array.isArray(data?.recentActivity) ? data.recentActivity : []
      });
      setLastUpdated(new Date());
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load dashboard data. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchStats(); }, [fetchStats]);

  useEffect(() => {
    const intervalId = window.setInterval(() => setClockNow(new Date()), 1000);
    return () => window.clearInterval(intervalId);
  }, []);

  if (loading && !stats) {
    return (
      <div className="space-y-6" aria-label="Loading dashboard" aria-live="polite">
        <div className="h-44 animate-pulse rounded-2xl bg-[#172337]" />
        <div className="grid gap-4 sm:grid-cols-3">
          {[1, 2, 3].map((item) => <div key={item} className="h-48 animate-pulse rounded-2xl border border-slate-200 bg-white" />)}
        </div>
        <div className="grid gap-4 lg:grid-cols-[1.3fr_0.7fr]">
          <div className="h-80 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          <div className="h-80 animate-pulse rounded-2xl border border-slate-200 bg-white" />
        </div>
      </div>
    );
  }

  if (error && !stats) {
    return (
      <section className="mx-auto mt-12 max-w-xl rounded-2xl border border-red-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600"><RefreshCw size={21} /></div>
        <h1 className="mt-4 text-lg font-semibold text-slate-900">Dashboard unavailable</h1>
        <p className="mt-2 text-sm text-slate-600">{error}</p>
        <button onClick={fetchStats} className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#172337] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#263b56]">
          <RefreshCw size={15} /> Try again
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-6 pb-2">
      <section className="relative isolate overflow-hidden rounded-[1.4rem] bg-[#101b2d] px-5 py-6 text-white shadow-[0_14px_36px_rgba(16,27,45,0.16)] sm:px-7 sm:py-7 lg:px-8">
        <div className="pointer-events-none absolute -right-16 -top-32 h-80 w-80 rounded-full border border-[#d49a6a]/20" />
        <div className="pointer-events-none absolute -right-4 -top-20 h-64 w-64 rounded-full border border-[#d49a6a]/15" />
        <div className="pointer-events-none absolute -bottom-32 right-[22%] h-64 w-64 rounded-full bg-[#c98652]/10 blur-3xl" />
        <div className="relative flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#d49a6a]/30 bg-[#c98652]/10 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.17em] text-[#e6b78f]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#d49a6a] shadow-[0_0_10px_rgba(212,154,106,0.8)]" />
              SK Packaging · Operations
            </div>
            <p className="mt-5 text-sm font-medium text-[#e3b58e]">{greeting}, {displayName}</p>
            <h1 className="mt-1 text-[1.8rem] font-bold leading-tight tracking-tight sm:text-3xl">Your factory, at a glance.</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-slate-300">A clear view of material on hand, finished stock and the latest dispatch activity.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 md:justify-end">
            <div className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2.5 text-xs font-medium text-slate-200 backdrop-blur">
              <CalendarDays size={15} className="text-[#e3b58e]" />
              {today}
            </div>
            <div className="inline-flex items-center gap-2 rounded-xl border border-[#d49a6a]/35 bg-[#c98652]/15 px-3 py-2.5 text-xs font-semibold text-[#f0c49f] tabular-nums">
              <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#d49a6a] opacity-50" /><span className="relative inline-flex h-2 w-2 rounded-full bg-[#e3b58e]" /></span>
              <span className="font-mono tracking-[0.08em]">{liveTime}</span>
              <span className="text-[9px] font-bold uppercase tracking-[0.12em] text-[#e3b58e]/65">IST</span>
            </div>
          </div>
        </div>
        <div className="relative mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Clock3 size={14} />
            {lastUpdated ? `Last refreshed at ${lastUpdated.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : 'Dashboard data'}
          </div>
          <button
            onClick={fetchStats}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-[#d49a6a]/35 bg-[#c98652]/15 px-3.5 py-2 text-xs font-bold text-[#f0c49f] transition hover:border-[#d49a6a]/60 hover:bg-[#c98652]/25 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            {loading ? 'Refreshing…' : 'Refresh data'}
          </button>
        </div>
      </section>

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <span>{error} Showing the last successfully loaded figures.</span>
          <button onClick={fetchStats} className="font-semibold underline underline-offset-2">Retry</button>
        </div>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold tracking-tight text-[#142238]">Operational snapshot</h2>
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.12em] text-emerald-700">From ERP records</span>
            </div>
            <p className="mt-1 text-xs text-slate-500">Current balances and this month’s recorded production waste.</p>
          </div>
          <span className="text-[11px] font-medium text-slate-400">SK Packaging · India</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {stats?.reels && <MetricCard
            label="Available raw paper"
            value={number(stats?.reels?.weightKg, 1)}
            unit="kg"
            helper={`Across ${number(stats?.reels?.count)} available or partial reels`}
            icon={Layers3}
            tone="copper"
            to="/inventory/reels"
            action="Explore reel stock"
          />}
          {stats?.boxes && <MetricCard
            label="Finished boxes"
            value={number(stats?.boxes?.count)}
            unit="boxes"
            helper={`Held in ${number(stats?.boxes?.batches)} available batches`}
            icon={Boxes}
            tone="blue"
            to="/operations/finished-goods"
            action="View finished goods"
          />}
          {stats?.waste && <MetricCard
            label="Machine waste"
            value={number(stats?.waste?.thisMonthKg, 1)}
            unit="kg"
            helper="Recorded during the current month"
            icon={Trash2}
            tone="green"
            to="/operations/waste"
            action="Review waste register"
          />}
        </div>
      </section>

      <div className="grid items-start gap-4 xl:grid-cols-[1.2fr_0.8fr]">
        <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_2px_10px_rgba(15,23,42,0.025)]">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
            <div>
              <h2 className="text-base font-bold tracking-tight text-[#142238]">Start your work</h2>
              <p className="mt-1 text-xs text-slate-500">Shortcuts to the actions used most in daily operations.</p>
            </div>
            <span className="rounded-full bg-[#c98652]/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#9b5e35]">Quick actions</span>
          </div>
          <div className="grid gap-2.5 p-4 sm:grid-cols-2 sm:p-5">
            {primaryActions.filter((item) => isAdmin || user?.permissions?.[item.permission] === true).map(({ label, description, to, icon: Icon, accent }) => (
              <Link
                key={to}
                to={to}
                className="group flex min-w-0 items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#d49a6a]/45 hover:bg-white hover:shadow-[0_8px_20px_rgba(15,23,42,0.06)]"
              >
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${accent === 'copper' ? 'bg-[#c98652]/12 text-[#a7653c]' : 'bg-sky-50 text-sky-700'}`}>
                  <Icon size={19} strokeWidth={1.9} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-bold text-slate-800">{label}</span>
                  <span className="mt-0.5 block text-[11px] leading-4 text-slate-500">{description}</span>
                </span>
                <ArrowRight size={15} className="shrink-0 text-slate-400 transition group-hover:translate-x-1 group-hover:text-[#a7653c]" />
              </Link>
            ))}
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-slate-100 px-5 py-3.5 sm:px-6">
            {secondaryActions.filter((item) => isAdmin || user?.permissions?.[item.permission] === true).map(({ label, to, icon: Icon }) => (
              <Link key={to} to={to} className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 transition hover:text-[#9b5e35]">
                <Icon size={13} /> {label}
              </Link>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.025)] sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold tracking-tight text-[#142238]">Factory flow</h2>
              <p className="mt-1 text-xs text-slate-500">Follow material from reel to customer.</p>
            </div>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#172337] text-[#e3b58e]"><Factory size={17} /></div>
          </div>
          <div className="mt-5 space-y-1">
            {factoryStages.filter((item) => isAdmin || user?.permissions?.[item.permission] === true).map(({ number: step, label, detail, to, icon: Icon }, index) => (
              <Link key={step} to={to} className="group flex items-center gap-3 rounded-xl px-2.5 py-3 transition hover:bg-slate-50">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 transition group-hover:border-[#d49a6a]/35 group-hover:bg-[#c98652]/10 group-hover:text-[#9b5e35]">
                  <Icon size={17} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-bold text-slate-800">{label}</span>
                  <span className="mt-0.5 block text-[11px] text-slate-500">{detail}</span>
                </span>
                <span className="text-[10px] font-bold tabular-nums text-slate-300">{step}</span>
                <ChevronRight size={15} className="text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-[#a7653c]" />
                {index < factoryStages.length - 1 && <span className="sr-only">Next factory stage</span>}
              </Link>
            ))}
          </div>
          <div className="mt-3 rounded-xl bg-[#f7f5f2] px-3.5 py-3 text-[11px] leading-5 text-slate-600">
            Keep each stage updated to maintain a clear view of material movement across the factory.
          </div>
        </section>
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_2px_10px_rgba(15,23,42,0.025)]">
        <div className="flex flex-wrap items-center justify-between gap-4 p-5 sm:px-6 sm:py-5">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#d49a6a]/30 bg-[#c98652]/10 text-base font-bold text-[#9b5e35]">
              {(user?.name || user?.email || 'U').slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Your profile</p>
              <p className="mt-0.5 truncate text-sm font-bold text-[#142238]">{user?.name || 'Team member'}</p>
              <p className="mt-0.5 truncate text-xs text-slate-500">{user?.email}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-[#d49a6a]/30 bg-[#c98652]/10 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.1em] text-[#9b5e35]">
              {isAdmin ? 'Owner · Full access' : 'Staff account'}
            </span>
            {isAdmin ? (
              <Link to="/admin/users" className="inline-flex items-center gap-2 rounded-xl bg-[#172337] px-3.5 py-2.5 text-xs font-bold text-white transition hover:bg-[#263b56]">
                <Users size={14} /> Manage team permissions <ArrowRight size={14} />
              </Link>
            ) : (
              <span className="text-xs text-slate-500">Your operations access is managed by the owner.</span>
            )}
          </div>
        </div>
      </section>

      {(isAdmin || user?.permissions?.['dispatch.view'] === true) && (
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_2px_10px_rgba(15,23,42,0.025)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold tracking-tight text-[#142238]">Recent dispatches</h2>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">Latest 5</span>
            </div>
            <p className="mt-1 text-xs text-slate-500">The most recently created delivery challans.</p>
          </div>
          <Link to="/operations/dispatch" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition hover:border-[#d49a6a]/40 hover:text-[#9b5e35]">
            Dispatch register <ArrowUpRight size={14} />
          </Link>
        </div>
        {stats?.recentActivity?.length ? (
          <div className="divide-y divide-slate-100">
            {stats.recentActivity.map((dispatch, index) => (
              <div key={dispatch._id || dispatch.challanNumber || index} className="flex flex-wrap items-center gap-3 px-5 py-3.5 transition hover:bg-slate-50/70 sm:px-6">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                  <FileText size={16} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-bold text-slate-800">{dispatch.customerId?.name || 'Unknown customer'}</p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500">
                    Challan {dispatch.challanNumber || '—'} <span className="px-1 text-slate-300">·</span> Vehicle {dispatch.vehicleNumber || 'Not recorded'}
                  </p>
                </div>
                <div className="ml-auto flex items-center gap-2 text-right">
                  <span className="hidden rounded-full bg-emerald-50 px-2 py-1 text-[9px] font-bold uppercase tracking-[0.1em] text-emerald-700 sm:inline-flex">
                    <CheckCircle2 size={11} className="mr-1" /> Recorded
                  </span>
                  <time className="whitespace-nowrap text-[11px] font-medium tabular-nums text-slate-500">
                    {formatDate(dispatch.createdAt, { day: '2-digit', month: 'short', year: 'numeric' })}
                  </time>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="px-6 py-10 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-500"><ClipboardList size={20} /></div>
            <p className="mt-3 text-sm font-semibold text-slate-700">No dispatches yet</p>
            <p className="mt-1 text-xs text-slate-500">New delivery challans will appear here once recorded.</p>
            <Link to="/operations/dispatch" className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-[#a7653c] hover:text-[#7c482b]">
              Open dispatch <ArrowRight size={14} />
            </Link>
          </div>
        )}
      </section>
      )}
    </div>
  );
}
