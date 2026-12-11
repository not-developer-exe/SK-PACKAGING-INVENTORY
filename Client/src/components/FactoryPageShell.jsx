import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  ArrowLeft, Factory, Layers, Scissors, Printer, PackageCheck, Truck,
  Recycle, ClipboardList, LayoutGrid, Workflow, Wrench
} from 'lucide-react';

const factoryTabs = [
  { label: 'Overview', path: '/factory', icon: LayoutGrid, permission: ['production.view', 'reelCutting.view', 'pasting.view', 'jobWork.view', 'conversion.view', 'dispatch.view', 'waste.view'] },
  { label: '2-Ply Corrugation', path: '/operations/production', icon: Factory, permission: 'production.view' },
  { label: 'Reel → Sheet', path: '/operations/reel-cutting', icon: Scissors, permission: 'reelCutting.view' },
  { label: 'Printing', path: '/operations/printing', icon: Printer, permission: 'reelCutting.view' },
  { label: 'Pasting', path: '/operations/pasting', icon: Layers, permission: 'pasting.view' },
  { label: 'Rotary', path: '/operations/conversion', icon: Scissors, permission: 'conversion.view' },
  { label: 'RS', path: '/operations/rs', icon: Workflow, permission: 'conversion.view' },
  { label: 'Stitching', path: '/operations/stitching', icon: Wrench, permission: 'conversion.view' },
  { label: 'Outside Job Work', path: '/operations/job-work', icon: Printer, permission: 'jobWork.view' },
  { label: 'Finished Goods', path: '/operations/finished-goods', icon: PackageCheck, permission: ['conversion.view', 'dispatch.view'] },
  { label: 'Dispatch', path: '/operations/dispatch', icon: Truck, permission: 'dispatch.view' },
  { label: 'Scrap / Thak', path: '/operations/waste', icon: Recycle, permission: 'waste.view' },
  { label: 'Plans & Reports', path: '/operations/production-intelligence', icon: ClipboardList, permission: 'production.view' }
];

export default function FactoryPageShell({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const visibleFactoryTabs = factoryTabs.filter((tab) => {
    if (!tab.permission || user?.role === 'admin') return true;
    return Array.isArray(tab.permission)
      ? tab.permission.some((permission) => user?.permissions?.[permission] === true)
      : user?.permissions?.[tab.permission] === true;
  });
  const isFactoryHome = location.pathname === '/factory';

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate(isFactoryHome ? '/' : '/factory')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 shadow-sm transition hover:border-[#d49a6a]/50 hover:bg-[#c98652]/[0.06] hover:text-[#8b542f]"
          >
            <ArrowLeft size={14} />
            {isFactoryHome ? 'Back to Dashboard' : 'Back to Factory'}
          </button>
          <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">Factory workspace</span>
        </div>

        <nav aria-label="Factory workflow" className="erp-factory-nav sticky top-0 z-20 flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white/95 p-1.5 shadow-sm backdrop-blur-md">
          {visibleFactoryTabs.map(({ label, path, icon: Icon }) => {
            const active = location.pathname === path || location.pathname.startsWith(path + '/');
            return (
              <Link
                key={path}
                to={path}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${active
                  ? 'bg-[#172337] text-white shadow-sm ring-1 ring-[#d49a6a]/45'
                  : 'text-slate-600 hover:bg-[#c98652]/[0.07] hover:text-[#8b542f]'}`}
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
