import React from 'react';
import { createPortal } from 'react-dom';
import { Routes, Route, Link, useLocation, Navigate, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Users, FileText, Package, ArrowDownToLine, Factory, ClipboardCheck,
  Scissors, LogOut, FilePlus2, BookOpen, ShieldCheck, ChartNoAxesCombined, Receipt, Database, Wallet, Building2,
  Menu, X, Search, PanelLeftClose, PanelLeftOpen, ChevronDown, ChevronRight, Home, LockKeyhole
} from 'lucide-react';

import { useAuth } from './context/AuthContext';
const LoginPage = React.lazy(() => import('./pages/Auth/LoginPage'));
const Overview = React.lazy(() => import('./pages/Overview'));
const PartyMasterPage = React.lazy(() => import('./pages/Parties/PartyMasterPage'));
const SalesInvoicesPage = React.lazy(() => import('./pages/Sales/SalesInvoicesPage'));
const CreateInvoicePage = React.lazy(() => import('./pages/Sales/CreateInvoicePage'));
const ManualInvoicePage = React.lazy(() => import('./pages/Sales/ManualInvoicePage'));
const InvoiceDetailPage = React.lazy(() => import('./pages/Sales/InvoiceDetailPage'));
const ReelStockPage = React.lazy(() => import('./pages/ReelStock/ReelStockPage'));
const StockInwardPage = React.lazy(() => import('./pages/StockInward/StockInwardPage'));
const RawMaterialPage = React.lazy(() => import('./pages/StockInward/RawMaterialPage'));
const TukdeStockPage = React.lazy(() => import('./pages/StockInward/TukdeStockPage'));
const ProductionPage = React.lazy(() => import('./pages/Production/ProductionPage'));
const FactoryWorkPage = React.lazy(() => import('./pages/FactoryWorkPage'));
const ConversionPage = React.lazy(() => import('./pages/Conversion/ConversionPage'));
const SheetPastingPage = React.lazy(() => import('./pages/Production/SheetPastingPage'));
const DispatchPage = React.lazy(() => import('./pages/Operations/DispatchPage'));
const FinishedGoodsPage = React.lazy(() => import('./pages/Operations/FinishedGoodsPage'));
const JobWorkPage = React.lazy(() => import('./pages/Operations/JobWorkPage'));
const ReelCuttingPage = React.lazy(() => import('./pages/Operations/ReelCuttingPage'));
const PrintingPage = React.lazy(() => import('./pages/Production/PrintingPage'));
const FactoryStagePage = React.lazy(() => import('./pages/Operations/FactoryStagePage'));
const DieCuttingPage = React.lazy(() => import('./pages/Operations/DieCuttingPage'));
const StockLedgerPage = React.lazy(() => import('./pages/Reports/StockLedgerPage'));
const WasteRegisterPage = React.lazy(() => import('./pages/Reports/WasteRegisterPage'));
const OpeningStockPage = React.lazy(() => import('./pages/Reports/OpeningStockPage'));
const OpeningStockSnapshotPage = React.lazy(() => import('./pages/Reports/OpeningStockSnapshotPage'));
const UserManagementPage = React.lazy(() => import('./pages/Reports/UserManagementPage'));
const StockReconciliationPage = React.lazy(() => import('./pages/Reports/StockReconciliationPage'));
const ProfitLossPage = React.lazy(() => import('./pages/Reports/ProfitLossPage'));
const ExpensesPage = React.lazy(() => import('./pages/Reports/ExpensesPage'));
const PeriodActivityPage = React.lazy(() => import('./pages/Reports/PeriodActivityPage'));
const AdminRecordsPage = React.lazy(() => import('./pages/Reports/AdminRecordsPage'));
const ProductSpecificationPage = React.lazy(() => import('./pages/Products/ProductSpecificationPage'));
const ProductionIntelligencePage = React.lazy(() => import('./pages/Production/ProductionIntelligencePage'));
const FinancialHealthPage = React.lazy(() => import('./pages/Reports/FinancialHealthPage'));
const InventoryValuationPage = React.lazy(() => import('./pages/Reports/InventoryValuationPage'));
const SalesDispatchReconciliationPage = React.lazy(() => import('./pages/Reports/SalesDispatchReconciliationPage'));
const ReportCentrePage = React.lazy(() => import('./pages/Reports/ReportCentrePage'));
const NSBOverviewPage = React.lazy(() => import('./pages/NSB/NSBOverviewPage'));
const FinancePage = React.lazy(() => import('./pages/Finance/FinancePage'));
const CompanyProfilePage = React.lazy(() => import('./pages/Settings/CompanyProfilePage'));
import RouteErrorBoundary from './components/RouteErrorBoundary';
import FactoryPageShell from './components/FactoryPageShell';
import { DialogProvider } from './context/DialogContext';

const ROLE_LABELS = { admin: 'Administrator', accountant: 'Accountant', manager: 'Manager', office_staff: 'Office staff', worker: 'Worker' };

function ERPBootScreen({ message = 'Taking you to SK PACKAGING ERP...' }) {
  return (
    <main className="erp-boot-screen" role="status" aria-live="polite" aria-label={message}>
      <div className="erp-boot-card">
        <div className="erp-boot-mark"><span>SK</span><i /></div>
        <p className="erp-boot-eyebrow">SK PACKAGING</p>
        <h1>Operations ERP</h1>
        <p className="erp-boot-message">{message}</p>
        <div className="erp-boot-progress"><span /></div>
        <p className="erp-boot-caption">Secure workspace · Inventory · Factory operations</p>
      </div>
    </main>
  );
}

function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <ERPBootScreen />;
  return user ? <Outlet /> : <Navigate to="/login" replace state={{ from: location }} />;
}

function PermissionDeniedPage() {
  return (
    <div className="mx-auto flex min-h-[58vh] max-w-2xl items-center justify-center py-10">
      <section role="alert" className="w-full rounded-3xl border border-amber-200/80 bg-white p-7 text-center shadow-sm sm:p-10">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-50 text-amber-700"><LockKeyhole size={28} /></div>
        <p className="mt-6 text-[10px] font-bold uppercase tracking-[0.2em] text-amber-700">Access restricted</p>
        <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">You don’t have permission to access this page.</h2>
        <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-slate-600">Your account hasn’t been granted access to this area. Please request the admin to give you the required permission.</p>
        <p className="mt-6 text-xs font-medium text-slate-400">If you believe this is a mistake, contact your SK Packaging ERP administrator.</p>
      </section>
    </div>
  );
}

function RequirePermission({ permission, anyOf, children }) {
  const { user } = useAuth();
  const allowed = user?.role === 'admin' || (permission ? user?.permissions?.[permission] === true : false) || (Array.isArray(anyOf) && anyOf.some((key) => user?.permissions?.[key] === true));
  return allowed ? children : <PermissionDeniedPage />;
}

function Sidebar({ mobileOpen, onClose }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [signingOut, setSigningOut] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const [hoverTooltip, setHoverTooltip] = React.useState(null);

  const showTooltip = (event, label) => {
    if (!collapsed) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setHoverTooltip({
      label,
      left: Math.round(rect.right + 12),
      top: Math.round(rect.top + rect.height / 2)
    });
  };
  const hideTooltip = () => setHoverTooltip(null);

  React.useEffect(() => {
    hideTooltip();
  }, [collapsed, location.pathname]);
  const [openGroups, setOpenGroups] = React.useState({
    Overview: true, 'Accounts & Sales': true, Stock: true,
    'Reports & Administration': true, Factory: true, 'NSB Industrial Solutions': true
  });

  const navigation = [
    { group: 'Overview', items: [{ name: 'Dashboard', path: '/', icon: LayoutDashboard, permission: 'dashboard.view' }] },
    { group: 'Accounts & Sales', items: [
      { name: 'Customers & Suppliers', path: '/parties', icon: Users, permission: 'parties.view' },
      { name: 'Sales Invoices', path: '/sales', icon: FileText, permission: 'sales.view' },
      { name: 'SK B Sales', path: '/b-sales', icon: Receipt, permission: 'sales.view' },
      { name: 'Purchase & Stock Inward', path: '/inventory/inward', icon: ArrowDownToLine, permission: 'inward.view' },
      { name: 'Expenses', path: '/expenses', icon: Receipt, permission: 'expenses.view' },
      { name: 'Bank & Cash', path: '/finance', icon: Wallet, permission: 'finance.view' },
      { name: 'Stock Reconciliation', path: '/admin/stock-reconciliation', icon: ClipboardCheck, permission: 'stockReconciliation.view' },
      ...(user?.role === 'admin' ? [{ name: 'Firm Details', path: '/settings/company', icon: Building2 }] : []),
      { name: 'Reports Centre', path: '/reports', icon: ChartNoAxesCombined, permission: 'reports.view' },
      { name: 'Customer & Supplier Dues', path: '/reports/financial-health', icon: Wallet, permission: 'reports.view' },
      { name: 'Profit & Loss', path: '/reports/profit-loss', icon: ChartNoAxesCombined, permission: 'reports.view' },
      { name: 'Daily & Monthly Reports', path: '/reports/activity', icon: ChartNoAxesCombined, permission: 'reports.view' },
      { name: 'Sales Reconciliation', path: '/reports/sales-reconciliation', icon: ClipboardCheck, permission: 'reports.view' },
      { name: 'New GST Invoice', path: '/sales/new', icon: FilePlus2, permission: 'sales.create' }
    ] },
    { group: 'Stock', items: [
      { name: 'Reel Stock', path: '/inventory/reels', icon: Package, permission: 'stock.view' },
      { name: 'Tukde & Offcuts', path: '/inventory/tukde', icon: Scissors, permission: 'tukde.view' },
      { name: 'Workbook Opening Baseline', path: '/inventory/opening-baseline', icon: BookOpen, permission: 'stock.view' },
      { name: 'Raw Material Stock', path: '/inventory/raw-materials', icon: ArrowDownToLine, permission: 'rawMaterials.view' },
      { name: 'Stock Register', path: '/inventory/ledger', icon: BookOpen, permission: 'stock.view' },
      { name: 'Inventory Valuation', path: '/reports/inventory-valuation', icon: ChartNoAxesCombined, permission: 'reports.view' },
      { name: 'Finished Goods Stock', path: '/operations/finished-goods', icon: Package, permission: 'conversion.view' }
    ] },
    { group: 'Reports & Administration', items: [
      ...(user?.role === 'admin' ? [{ name: 'Opening Stock', path: '/admin/opening-stock', icon: ShieldCheck }] : []),
      ...(user?.role === 'admin' ? [{ name: 'Users & Permissions', path: '/admin/users', icon: Users }] : []),
      ...(user?.role === 'admin' ? [{ name: 'Data Console', path: '/admin/data', icon: Database }] : []),
      { name: 'Product Details', path: '/admin/products', icon: ClipboardCheck, permission: 'products.view' }
    ] },
    { group: 'Factory', items: [
      { name: 'Factory Work', path: '/factory', icon: Factory, permission: ['production.view', 'reelCutting.view', 'pasting.view', 'conversion.view', 'dispatch.view'] },
    ] },
    ...(user?.role === 'admin' ? [{ group: 'NSB Industrial Solutions', items: [
      { name: 'NSB Overview', path: '/nsb', icon: Building2 },
      { name: 'NSB Customers & Suppliers', path: '/nsb/parties', icon: Users },
      { name: 'NSB Expenses', path: '/nsb/expenses', icon: Receipt },
      { name: 'NSB Bank & Cash', path: '/nsb/finance', icon: Wallet },
      { name: 'NSB Firm Details', path: '/nsb/settings/company', icon: Building2 },
      { name: 'NSB Sales Invoices', path: '/nsb/sales', icon: FileText }
    ] }] : [])
  ];

  const activePath = navigation.flatMap((section) => section.items)
    .filter((item) => item.path === '/'
      ? location.pathname === '/'
      : location.pathname === item.path || location.pathname.startsWith(item.path + '/'))
    .sort((first, second) => second.path.length - first.path.length)[0]?.path;
  const toggleGroup = (group) => setOpenGroups((current) => ({ ...current, [group]: !current[group] }));
  const handleLogout = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try { await logout(); } finally { navigate('/login', { replace: true }); setSigningOut(false); }
  };

  return (
    <>
      <button
        type="button"
        aria-label="Close navigation"
        aria-hidden={!mobileOpen}
        tabIndex={mobileOpen ? 0 : -1}
        disabled={!mobileOpen}
        onClick={onClose}
        className={`fixed inset-0 z-40 bg-slate-950/55 backdrop-blur-[2px] transition-opacity duration-300 ease-out motion-reduce:transition-none lg:hidden ${mobileOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'}`}
      />
      <aside className={`fixed inset-y-0 left-0 z-50 flex h-dvh w-[min(19rem,88vw)] shrink-0 flex-col border-r border-white/10 bg-[#101b2d] text-slate-300 shadow-2xl transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none lg:static lg:z-auto lg:shadow-none ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'} ${collapsed ? 'lg:w-[5.25rem]' : 'lg:w-72'}`}>
        <div className={`flex shrink-0 items-center border-b border-white/10 ${collapsed ? 'h-[4.5rem] justify-between px-4 lg:h-24 lg:flex-col lg:justify-center lg:gap-1 lg:px-2' : 'h-[4.5rem] justify-between px-4'}`}>
          <div className={`flex min-w-0 items-center gap-3 ${collapsed ? 'lg:justify-center lg:gap-0' : ''}`}>
            <div
              aria-label="SK Packaging ERP"
              onMouseEnter={(event) => showTooltip(event, 'SK Packaging ERP')}
              onMouseLeave={hideTooltip}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#d49a6a]/35 bg-[#c98652]/10 text-sm font-black tracking-tight text-[#e4b184] shadow-inner"
            >SK</div>
            <div className={`min-w-0 ${collapsed ? 'lg:hidden' : ''}`}>
              <div className="truncate text-[13px] font-bold tracking-[0.12em] text-white">SK PACKAGING</div>
              <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#d49a6a]">Operations ERP</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCollapsed((value) => !value)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onMouseEnter={(event) => showTooltip(event, 'Expand sidebar')}
            onMouseLeave={hideTooltip}
            onFocus={(event) => showTooltip(event, 'Expand sidebar')}
            onBlur={hideTooltip}
            className={`group hidden rounded-lg text-slate-400 transition hover:bg-white/10 hover:text-white lg:inline-flex ${collapsed ? 'lg:h-7 lg:w-7 lg:items-center lg:justify-center lg:p-1' : 'p-2'}`}
          >
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={17} />}
          </button>
          <button type="button" onClick={onClose} aria-label="Close navigation" title="Close navigation" className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"><X size={18} /></button>
        </div>

        <div className={`px-3 pt-4 ${collapsed ? 'lg:hidden' : ''}`}>
          <label className="relative block">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a page…" aria-label="Search navigation" className="h-10 w-full rounded-xl border border-white/10 bg-white/[0.05] pl-9 pr-3 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-[#c98652]/70 focus:bg-white/[0.08] focus:ring-2 focus:ring-[#c98652]/15" />
          </label>
        </div>

        <nav aria-label="Main navigation" className={`erp-scrollbar min-h-0 flex-1 overflow-y-auto px-2 py-4 ${collapsed ? 'lg:px-2' : ''}`}>
          {navigation.map((section) => {
            // Keep the full SK Packaging feature map visible to staff.
            // Permissions control access to the page/action, not whether the feature exists.
            // NSB and owner-only administration sections are excluded when navigation is built above.
            const filteredItems = section.items.filter((item) => {
              const permissionAllowed = user?.role === 'admin' || !item.permission || (Array.isArray(item.permission)
                ? item.permission.some((permission) => user?.permissions?.[permission] === true)
                : user?.permissions?.[item.permission] === true);
              const searchMatches = !search.trim() || item.name.toLowerCase().includes(search.trim().toLowerCase());
              return permissionAllowed && searchMatches;
            });
            if (!filteredItems.length) return null;
            const expanded = Boolean(openGroups[section.group]) || Boolean(search.trim());
            return (
              <div key={section.group} className="mb-3">
                {!collapsed && <button type="button" onClick={() => toggleGroup(section.group)} aria-expanded={expanded} className="mb-1 flex w-full items-center justify-between rounded-md px-3 py-2 text-[10px] font-bold uppercase tracking-[0.17em] text-slate-500 transition hover:text-slate-300">
                  {section.group}<ChevronDown size={13} className={`transition-transform ${expanded ? '' : '-rotate-90'}`} />
                </button>}
                {(expanded || collapsed) && <div className="space-y-0.5">
                  {filteredItems.map((item) => {
                    const Icon = item.icon;
                    const active = item.path === activePath;
                    const label = <><Icon size={18} strokeWidth={active ? 2.2 : 1.8} className={`shrink-0 ${active ? 'text-[#e0aa7b]' : 'text-slate-400 group-hover:text-slate-100'}`} /><span className={`min-w-0 flex-1 truncate ${collapsed ? 'lg:hidden' : ''}`}>{item.name}</span>{active && !collapsed && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#d49a6a]" />}</>;
                    const classes = `group relative flex min-h-10 items-center gap-3 rounded-lg px-3 text-[13px] font-medium transition-colors duration-150 ${collapsed ? 'lg:justify-center lg:px-0' : ''} ${active ? 'bg-white/[0.09] text-white shadow-[inset_2px_0_0_#d49a6a]' : 'text-slate-400 hover:bg-white/[0.055] hover:text-slate-100'}`;
                    const tooltipEvents = {
                      onMouseEnter: (event) => showTooltip(event, item.name),
                      onMouseLeave: hideTooltip,
                      onFocus: (event) => showTooltip(event, item.name),
                      onBlur: hideTooltip
                    };
                    return <Link key={item.path} to={item.path} aria-label={item.name} aria-current={active ? 'page' : undefined} onClick={onClose} className={classes} {...tooltipEvents}>{label}</Link>;
                  })}
                </div>}
              </div>
            );
          })}
          {search.trim() && !navigation.some((section) => section.items.some((item) => item.name.toLowerCase().includes(search.trim().toLowerCase()))) &&
            <p className="px-3 py-8 text-center text-xs text-slate-500">No matching pages found.</p>}
        </nav>

        <div className="shrink-0 border-t border-white/10 p-3">
          <div className={`mb-2 flex items-center gap-3 rounded-xl bg-white/[0.045] p-2.5 ${collapsed ? 'lg:justify-center lg:px-1' : ''}`}>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#c98652]/15 text-xs font-bold text-[#e0aa7b]">{(user?.name || user?.email || 'U').slice(0,1).toUpperCase()}</div>
            <div className={`min-w-0 flex-1 ${collapsed ? 'lg:hidden' : ''}`}>
              <div className="truncate text-xs font-semibold text-slate-100">{user?.name || user?.email}</div>
              <div className="mt-0.5 text-[10px] capitalize text-slate-500">{ROLE_LABELS[user?.role] || 'User'} access</div>
            </div>
          </div>
          <button
            onClick={handleLogout}
            disabled={signingOut}
            aria-label={signingOut ? 'Signing out' : 'Sign out'}
            onMouseEnter={(event) => showTooltip(event, signingOut ? 'Signing out' : 'Sign out')}
            onMouseLeave={hideTooltip}
            onFocus={(event) => showTooltip(event, signingOut ? 'Signing out' : 'Sign out')}
            onBlur={hideTooltip}
            className={`flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium text-slate-400 transition hover:bg-rose-400/10 hover:text-rose-200 disabled:opacity-60 ${collapsed ? 'lg:justify-center lg:px-0' : ''}`}
          >
            <LogOut size={17} /> <span className={collapsed ? 'lg:hidden' : ''}>{signingOut ? 'Signing out…' : 'Sign out'}</span>
          </button>
        </div>
      </aside>
      {hoverTooltip && typeof document !== 'undefined' && createPortal(
        <div
          role="tooltip"
          className="pointer-events-none fixed z-[9999] -translate-y-1/2"
          style={{ left: hoverTooltip.left, top: hoverTooltip.top }}
        >
          <div className="relative flex items-center gap-2.5 rounded-xl border border-[#d49a6a]/35 bg-[#0b1424]/[0.97] px-3 py-2 text-[11px] font-semibold tracking-wide text-slate-50 shadow-[0_12px_32px_rgba(2,8,23,0.42)] ring-1 ring-white/[0.06] backdrop-blur-xl">
            <span className="absolute -left-1 top-1/2 h-2 w-2 -translate-y-1/2 rotate-45 rounded-[2px] border-b border-l border-[#d49a6a]/35 bg-[#0b1424]" />
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#d49a6a] shadow-[0_0_9px_rgba(212,154,106,0.7)]" />
            {hoverTooltip.label}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}

function useErpScrollReveal(scrollRootRef, routeKey) {
  React.useEffect(() => {
    const root = scrollRootRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      });
    }, {
      root,
      threshold: 0.06,
      rootMargin: '0px 0px -32px 0px'
    });

    const selector = 'section, h2, h3, table, [class*="rounded-2xl"][class*="border"], [class*="rounded-xl"][class*="border"]';
    const registerTargets = () => {
      root.querySelectorAll(selector).forEach((element, index) => {
        if (element.classList.contains('erp-reveal-item')) return;
        if (element.parentElement?.closest('.erp-reveal-item')) return;
        element.classList.add('erp-reveal-item');
        element.style.setProperty('--erp-reveal-delay', `${Math.min(index % 4, 3) * 45}ms`);
        observer.observe(element);
      });
    };

    registerTargets();
    const mutations = new MutationObserver(registerTargets);
    mutations.observe(root, { childList: true, subtree: true });

    return () => {
      mutations.disconnect();
      observer.disconnect();
    };
  }, [scrollRootRef, routeKey]);
}

function AppLayout() {
  const location = useLocation();
  const { user } = useAuth();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const mainRef = React.useRef(null);
  useErpScrollReveal(mainRef, location.pathname);
  const pageLabels = {
    '/': 'Dashboard', '/factory': 'Factory workspace', '/parties': 'Customers & Suppliers',
    '/sales': 'Sales invoices', '/b-sales': 'SK B sales', '/inventory/reels': 'Reel stock',
    '/inventory/tukde': 'Tukde & offcuts', '/inventory/inward': 'Stock inward',
    '/inventory/raw-materials': 'Raw material stock', '/inventory/ledger': 'Stock register',
    '/operations/production': '2-ply corrugation', '/operations/reel-cutting': 'Reel to sheet',
    '/operations/printing': 'Printing', '/operations/pasting': 'Pasting',
    '/operations/conversion': 'Rotary', '/operations/rs': 'RS', '/operations/stitching': 'Stitching',
    '/operations/dispatch': 'Dispatch', '/operations/finished-goods': 'Finished goods',
    '/expenses': 'Expenses', '/finance': 'Bank & cash', '/reports': 'Reports centre', '/reports/profit-loss': 'Profit & loss',
    '/reports/financial-health': 'Party dues', '/reports/activity': 'Activity reports',
    '/reports/inventory-valuation': 'Inventory valuation', '/reports/sales-reconciliation': 'Sales reconciliation',
    '/admin/opening-stock': 'Opening stock', '/admin/users': 'User management',
    '/admin/stock-reconciliation': 'Stock reconciliation', '/admin/data': 'Data console',
    '/admin/products': 'Product details', '/settings/company': 'Firm details', '/nsb': 'NSB overview'
  };
  const pageTitle = pageLabels[location.pathname] || location.pathname.split('/').filter(Boolean).at(-1)?.replace(/-/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) || 'Dashboard';
  const sectionTitle = location.pathname.startsWith('/inventory') ? 'Stock' : location.pathname.startsWith('/operations') || location.pathname === '/factory' ? 'Factory' : location.pathname.startsWith('/reports') || location.pathname.startsWith('/admin') ? 'Reports & administration' : location.pathname.startsWith('/nsb') ? 'NSB Industrial Solutions' : 'Workspace';

  React.useEffect(() => {
    if (!mobileOpen) return undefined;
    const main = mainRef.current;
    const previousBodyOverflow = document.body.style.overflow;
    const previousMainOverflow = main?.style.overflow;
    document.body.style.overflow = 'hidden';
    if (main) main.style.overflow = 'hidden';

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousBodyOverflow;
      if (main) main.style.overflow = previousMainOverflow || '';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileOpen]);

  React.useEffect(() => {
    setMobileOpen(false);
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [location.pathname]);

  return (
    <div className="flex h-dvh min-h-0 overflow-hidden bg-[#f4f6f8] font-sans text-slate-800">
      <Sidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-[4.25rem] shrink-0 items-center justify-between border-b border-slate-200/80 bg-white/95 px-4 shadow-[0_1px_8px_rgba(15,23,42,0.035)] backdrop-blur-xl sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button type="button" onClick={() => setMobileOpen(true)} aria-label="Open navigation" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition hover:border-[#c98652]/40 hover:bg-[#c98652]/5 hover:text-slate-900 lg:hidden"><Menu size={19} /></button>
            <div className="min-w-0">
              <div className="hidden items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400 sm:flex"><Home size={12} /> SK Packaging <ChevronRight size={12} /> {sectionTitle}</div>
              <h1 className="truncate text-[15px] font-semibold tracking-tight text-slate-900 sm:mt-0.5 sm:text-base">{pageTitle}</h1>
            </div>
          </div>
          <div className="ml-3 flex shrink-0 items-center gap-2 sm:gap-3">
            <div className="hidden text-right sm:block"><div className="text-xs font-semibold text-slate-700">{user?.name || 'Team member'}</div><div className="mt-0.5 text-[10px] capitalize text-slate-400">{ROLE_LABELS[user?.role] || 'User'} workspace</div></div>
            <div className="flex h-9 w-9 items-center justify-center rounded-full border border-[#d49a6a]/30 bg-[#c98652]/10 text-xs font-bold text-[#9b5e35]">{(user?.name || user?.email || 'U').slice(0,1).toUpperCase()}</div>
          </div>
        </header>
        <main ref={mainRef} data-erp-scroll-root="true" className="erp-scrollbar erp-app-main min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain px-3 py-4 sm:px-6 sm:py-6 lg:px-8 lg:py-7">
          <div className="erp-page-enter erp-page-content mx-auto min-w-0 w-full max-w-[1680px]">
            <RouteErrorBoundary key={location.pathname} pathname={location.pathname}>
              <Outlet />
            </RouteErrorBoundary>
          </div>
        </main>
      </div>
    </div>
  );
}

export default function App() {
  const { user, loading } = useAuth();
  return (
    <DialogProvider>
    <React.Suspense fallback={<ERPBootScreen message="Opening your SK Packaging workspace..." />}>
    <Routes>
      <Route path="/login" element={loading ? <ERPBootScreen /> : user ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route index element={<RequirePermission permission="dashboard.view"><Overview /></RequirePermission>} />
          <Route path="factory" element={<RequirePermission anyOf={['production.view', 'reelCutting.view', 'pasting.view', 'jobWork.view', 'conversion.view', 'dispatch.view', 'waste.view']}><FactoryPageShell><FactoryWorkPage /></FactoryPageShell></RequirePermission>} />
          <Route path="nsb" element={user?.role === 'admin' ? <NSBOverviewPage /> : <Navigate to="/" replace />} />
          <Route path="nsb/expenses" element={user?.role === 'admin' ? <ExpensesPage company="nsb" /> : <Navigate to="/" replace />} />
          <Route path="nsb/finance" element={user?.role === 'admin' ? <FinancePage company="nsb" /> : <Navigate to="/" replace />} />
          <Route path="nsb/settings/company" element={user?.role === 'admin' ? <CompanyProfilePage company="nsb" /> : <Navigate to="/" replace />} />
          <Route path="nsb/sales" element={user?.role === 'admin' ? <SalesInvoicesPage company="nsb" /> : <Navigate to="/" replace />} />
          <Route path="nsb/sales/new" element={user?.role === 'admin' ? <CreateInvoicePage company="nsb" /> : <Navigate to="/" replace />} />
          <Route path="nsb/sales/manual-new" element={user?.role === 'admin' ? <ManualInvoicePage company="nsb" /> : <Navigate to="/" replace />} />
          <Route path="nsb/sales/:id" element={user?.role === 'admin' ? <InvoiceDetailPage company="nsb" /> : <Navigate to="/" replace />} />
          <Route path="nsb/parties" element={user?.role === 'admin' ? <PartyMasterPage company="nsb" /> : <Navigate to="/" replace />} />
          <Route path="parties" element={<RequirePermission permission="parties.view"><PartyMasterPage /></RequirePermission>} />
          <Route path="sales" element={<RequirePermission permission="sales.view"><SalesInvoicesPage /></RequirePermission>} />
          <Route path="sales/new" element={<RequirePermission permission="sales.create"><CreateInvoicePage /></RequirePermission>} />
          <Route path="sales/manual-new" element={<RequirePermission permission="sales.create"><ManualInvoicePage /></RequirePermission>} />
          <Route path="sales/:id" element={<RequirePermission permission="sales.view"><InvoiceDetailPage /></RequirePermission>} />
          <Route path="b-sales" element={<RequirePermission permission="sales.view"><SalesInvoicesPage workspace="sk-b-sales" /></RequirePermission>} />
          <Route path="b-sales/new" element={<RequirePermission permission="sales.create"><CreateInvoicePage workspace="sk-b-sales" /></RequirePermission>} />
          <Route path="b-sales/manual-new" element={<RequirePermission permission="sales.create"><ManualInvoicePage workspace="sk-b-sales" /></RequirePermission>} />
          <Route path="b-sales/:id" element={<RequirePermission permission="sales.view"><InvoiceDetailPage workspace="sk-b-sales" /></RequirePermission>} />
          <Route path="reports" element={<RequirePermission permission="reports.view"><ReportCentrePage /></RequirePermission>} />
          <Route path="reports/profit-loss" element={<RequirePermission permission="reports.view"><ProfitLossPage /></RequirePermission>} />
          <Route path="reports/financial-health" element={<RequirePermission permission="reports.view"><FinancialHealthPage /></RequirePermission>} />
          <Route path="reports/activity" element={<RequirePermission permission="reports.view"><PeriodActivityPage /></RequirePermission>} />
          <Route path="reports/inventory-valuation" element={<RequirePermission permission="reports.view"><InventoryValuationPage /></RequirePermission>} />
          <Route path="reports/sales-reconciliation" element={<RequirePermission permission="reports.view"><SalesDispatchReconciliationPage /></RequirePermission>} />
          <Route path="expenses" element={<RequirePermission permission="expenses.view"><ExpensesPage /></RequirePermission>} />
          <Route path="finance" element={<RequirePermission permission="finance.view"><FinancePage /></RequirePermission>} />
          <Route path="settings/company" element={user?.role === 'admin' ? <CompanyProfilePage /> : <Navigate to="/" replace />} />
          <Route path="inventory/reels" element={<RequirePermission permission="stock.view"><ReelStockPage /></RequirePermission>} />
          <Route path="inventory/tukde" element={<RequirePermission permission="tukde.view"><TukdeStockPage /></RequirePermission>} />
          <Route path="inventory/opening-baseline" element={<RequirePermission permission="stock.view"><OpeningStockSnapshotPage /></RequirePermission>} />
          <Route path="inventory/inward" element={<RequirePermission permission="inward.view"><StockInwardPage /></RequirePermission>} />
          <Route path="inventory/raw-materials" element={<RequirePermission permission="rawMaterials.view"><RawMaterialPage /></RequirePermission>} />
          <Route path="inventory/inwards" element={<Navigate to="/inventory/inward" replace />} />
          <Route path="inventory/ledger" element={<RequirePermission permission="stock.view"><StockLedgerPage /></RequirePermission>} />
          <Route path="operations/production" element={<RequirePermission permission="production.view"><FactoryPageShell><ProductionPage /></FactoryPageShell></RequirePermission>} />
          <Route path="operations/printing" element={<RequirePermission anyOf={["reelCutting.view", "pasting.view"]}><FactoryPageShell><PrintingPage /></FactoryPageShell></RequirePermission>} />
          <Route path="operations/rs" element={<RequirePermission permission="conversion.view"><FactoryPageShell><FactoryStagePage stage="rs" /></FactoryPageShell></RequirePermission>} />
          <Route path="operations/stitching" element={<RequirePermission permission="conversion.view"><FactoryPageShell><FactoryStagePage stage="stitching" /></FactoryPageShell></RequirePermission>} />
          <Route path="operations/die-cutting" element={<RequirePermission permission="conversion.view"><FactoryPageShell><DieCuttingPage /></FactoryPageShell></RequirePermission>} />
          <Route path="operations/pasting" element={<RequirePermission permission="pasting.view"><FactoryPageShell><SheetPastingPage /></FactoryPageShell></RequirePermission>} />
          <Route path="operations/production-intelligence" element={<RequirePermission permission="production.view"><FactoryPageShell><ProductionIntelligencePage /></FactoryPageShell></RequirePermission>} />
          <Route path="operations/conversion" element={<RequirePermission permission="conversion.view"><FactoryPageShell><ConversionPage /></FactoryPageShell></RequirePermission>} />
          <Route path="operations/dispatch" element={<RequirePermission permission="dispatch.view"><FactoryPageShell><DispatchPage /></FactoryPageShell></RequirePermission>} />
          <Route path="operations/finished-goods" element={<RequirePermission anyOf={['conversion.view', 'dispatch.view']}><FactoryPageShell><FinishedGoodsPage /></FactoryPageShell></RequirePermission>} />
          <Route path="operations/reel-cutting" element={<RequirePermission permission="reelCutting.view"><FactoryPageShell><ReelCuttingPage /></FactoryPageShell></RequirePermission>} />
          <Route path="operations/job-work" element={<RequirePermission permission="jobWork.view"><FactoryPageShell><JobWorkPage /></FactoryPageShell></RequirePermission>} />
          <Route path="operations/waste" element={<RequirePermission permission="waste.view"><FactoryPageShell><WasteRegisterPage /></FactoryPageShell></RequirePermission>} />
          <Route path="admin/opening-stock" element={user?.role === 'admin' ? <OpeningStockPage /> : <Navigate to="/" replace />} />
          <Route path="admin/users" element={user?.role === 'admin' ? <UserManagementPage /> : <Navigate to="/" replace />} />
          <Route path="admin/stock-reconciliation" element={<RequirePermission permission="stockReconciliation.view"><StockReconciliationPage /></RequirePermission>} />
          <Route path="admin/data" element={user?.role === 'admin' ? <AdminRecordsPage /> : <Navigate to="/" replace />} />
          <Route path="admin/products" element={<RequirePermission permission="products.view"><ProductSpecificationPage /></RequirePermission>} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to={user ? '/' : '/login'} replace />} />
    </Routes>
    </React.Suspense>
    </DialogProvider>
  );
}