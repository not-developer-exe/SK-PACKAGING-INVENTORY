import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Factory, Layers, Scissors, Printer, PackageCheck, Truck,
  Recycle, ClipboardList, LayoutGrid
} from 'lucide-react';

const factoryTabs = [
  { label: 'Overview', path: '/factory', icon: LayoutGrid },
  { label: 'Corrugation', path: '/operations/production', icon: Factory },
  { label: 'Reel → Sheet', path: '/operations/reel-cutting', icon: Scissors },
  { label: 'Pasting', path: '/operations/pasting', icon: Layers },
  { label: 'Outside Job Work', path: '/operations/job-work', icon: Printer },
  { label: 'Box Making', path: '/operations/conversion', icon: Scissors },
  { label: 'Finished Goods', path: '/operations/finished-goods', icon: PackageCheck },
  { label: 'Dispatch', path: '/operations/dispatch', icon: Truck },
  { label: 'Scrap / Thak', path: '/operations/waste', icon: Recycle },
  { label: 'Plans & Reports', path: '/operations/production-intelligence', icon: ClipboardList }
];

export default function FactoryPageShell({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const isFactoryHome = location.pathname === '/factory';

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate(isFactoryHome ? '/' : '/factory')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 shadow-sm transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700"
          >
            <ArrowLeft size={14} />
            {isFactoryHome ? 'Back to Dashboard' : 'Back to Factory'}
          </button>
          <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">Factory workspace</span>
        </div>

        <nav aria-label="Factory workflow" className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
          {factoryTabs.map(({ label, path, icon: Icon }) => {
            const active = location.pathname === path || location.pathname.startsWith(path + '/');
            return (
              <Link
                key={path}
                to={path}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${active
                  ? 'bg-blue-700 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}
              >
                <Icon size={14} />
                {label}
              </Link>
            );
          })}
        </nav>
      </div>
      {children}
    </div>
  );
}
