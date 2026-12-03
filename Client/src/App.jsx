import React from 'react';
import { Routes, Route, Link, useLocation, Navigate, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Users, FileText, Package, ArrowDownToLine, Factory, ClipboardCheck, Calculator,
  Scissors, Truck, LogOut, FilePlus2, BookOpen, Trash2, ShieldCheck, ChartNoAxesCombined, Receipt, Database, Wallet, Building2,
  Menu, X, Search, PanelLeftClose, PanelLeftOpen, ChevronDown, ChevronRight, Home
} from 'lucide-react';

import { useAuth } from './context/AuthContext';
import LoginPage from './pages/Auth/LoginPage';
import Overview from './pages/Overview';
import PartyMasterPage from './pages/Parties/PartyMasterPage';
import SalesInvoicesPage from './pages/Sales/SalesInvoicesPage';
import CreateInvoicePage from './pages/Sales/CreateInvoicePage';
import ManualInvoicePage from './pages/Sales/ManualInvoicePage';
import InvoiceDetailPage from './pages/Sales/InvoiceDetailPage';
import ReelStockPage from './pages/ReelStock/ReelStockPage';
import StockInwardPage from './pages/StockInward/StockInwardPage';
import RawMaterialPage from './pages/StockInward/RawMaterialPage';
import TukdeStockPage from './pages/StockInward/TukdeStockPage';
import ProductionPage from './pages/Production/ProductionPage';
import FactoryWorkPage from './pages/FactoryWorkPage';
import ConversionPage from './pages/Conversion/ConversionPage';
import SheetPastingPage from './pages/Production/SheetPastingPage';
import DispatchPage from './pages/Operations/DispatchPage';
import FinishedGoodsPage from './pages/Operations/FinishedGoodsPage';
import JobWorkPage from './pages/Operations/JobWorkPage';
import ReelCuttingPage from './pages/Operations/ReelCuttingPage';
import StockLedgerPage from './pages/Reports/StockLedgerPage';
import WasteRegisterPage from './pages/Reports/WasteRegisterPage';
import OpeningStockPage from './pages/Reports/OpeningStockPage';
import OpeningStockSnapshotPage from './pages/Reports/OpeningStockSnapshotPage';
import UserManagementPage from './pages/Reports/UserManagementPage';
import StockReconciliationPage from './pages/Reports/StockReconciliationPage';
import ProfitLossPage from './pages/Reports/ProfitLossPage';
import ExpensesPage from './pages/Reports/ExpensesPage';
import PeriodActivityPage from './pages/Reports/PeriodActivityPage';
import AdminRecordsPage from './pages/Reports/AdminRecordsPage';
import ProductSpecificationPage from './pages/Products/ProductSpecificationPage';
import ProductionIntelligencePage from './pages/Production/ProductionIntelligencePage';
import FinancialHealthPage from './pages/Reports/FinancialHealthPage';
import InventoryValuationPage from './pages/Reports/InventoryValuationPage';
import SalesDispatchReconciliationPage from './pages/Reports/SalesDispatchReconciliationPage';
import NSBOverviewPage from './pages/NSB/NSBOverviewPage';
import FinancePage from './pages/Finance/FinancePage';
import CompanyProfilePage from './pages/Settings/CompanyProfilePage';
import RouteErrorBoundary from './components/RouteErrorBoundary';
import FactoryPageShell from './components/FactoryPageShell';
import { DialogProvider } from './context/DialogContext';

function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">Checking your session…</div>;
  return user ? <Outlet /> : <Navigate to="/login" replace state={{ from: location }} />;
}

function Sidebar({ mobileOpen, onClose }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [signingOut, setSigningOut] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const [openGroups, setOpenGroups] = React.useState({
    Overview: true, 'Accounts & Sales': true, Stock: true,
    'Reports & Administration': true, Factory: true, 'NSB Industrial Solutions': true
  });

  const navigation = [
    { group: 'Overview', items: [{ name: 'Dashboard', path: '/', icon: LayoutDashboard }] },
    { group: 'Accounts & Sales', items: [
      { name: 'Customers & Suppliers', path: '/parties', icon: Users },
      { name: 'Sales Invoices', path: '/sales', icon: FileText },
      { name: 'SK B Sales', path: '/b-sales', icon: Receipt },
      { name: 'Purchase & Stock Inward', path: '/inventory/inward', icon: ArrowDownToLine },
      { name: 'Expenses', path: '/expenses', icon: Receipt },
      { name: 'Bank & Cash', path: '/finance', icon: Wallet },
      ...(user?.role === 'admin' ? [{ name: 'Firm Details', path: '/settings/company', icon: Building2 }] : []),
      { name: 'Customer & Supplier Dues', path: '/reports/financial-health', icon: Wallet },
      { name: 'Profit & Loss', path: '/reports/profit-loss', icon: ChartNoAxesCombined },
      { name: 'Daily & Monthly Reports', path: '/reports/activity', icon: ChartNoAxesCombined },
      { name: 'Sales Reconciliation', path: '/reports/sales-reconciliation', icon: ClipboardCheck },
      { name: 'New GST Invoice', path: '/sales/new', icon: FilePlus2 }
    ] },
    { group: 'Stock', items: [
      { name: 'Reel Stock', path: '/inventory/reels', icon: Package },
      { name: 'Tukde & Offcuts', path: '/inventory/tukde', icon: Scissors },
      { name: 'Workbook Opening Baseline', path: '/inventory/opening-baseline', icon: BookOpen },
      { name: 'Raw Material Stock', path: '/inventory/raw-materials', icon: ArrowDownToLine },
      { name: 'Stock Register', path: '/inventory/ledger', icon: BookOpen },
      { name: 'Inventory Valuation', path: '/reports/inventory-valuation', icon: ChartNoAxesCombined },
      { name: 'Finished Goods Stock', path: '/operations/finished-goods', icon: Package }
    ] },
    { group: 'Reports & Administration', items: [
      { name: 'Opening Stock', path: '/admin/opening-stock', icon: ShieldCheck },
      ...(user?.role === 'admin' ? [{ name: 'User Management', path: '/admin/users', icon: Users }] : []),
      { name: 'Stock Reconciliation', path: '/admin/stock-reconciliation', icon: ClipboardCheck },
      ...(user?.role === 'admin' ? [{ name: 'Data Console', path: '/admin/data', icon: Database }] : []),
      { name: 'Product Details', path: '/admin/products', icon: ClipboardCheck }
    ] },
    { group: 'Factory', items: [
      { name: 'Factory Work', path: '/factory', icon: Factory },
      ...(user?.role === 'admin' ? [{ name: 'Box Costing Workspace', path: '/box-costing/', icon: Calculator, external: true }] : [])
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

  const activeItem = navigation.flatMap((section) => section.items).find((item) =>
    item.path === '/' ? location.pathname === '/' : location.pathname === item.path || location.pathname.startsWith(item.path + '/')
  );
  const toggleGroup = (group) => setOpenGroups((current) => ({ ...current, [group]: !current[group] }));
  const handleLogout = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try { await logout(); } finally { navigate('/login', { replace: true }); setSigningOut(false); }
  };

  return (
    <>
      {mobileOpen && <button type="button" aria-label="Close navigation" onClick={onClose} className="fixed inset-0 z-40 bg-slate-950/55 backdrop-blur-[2px] lg:hidden" />}
      <aside className={`fixed inset-y-0 left-0 z-50 flex h-dvh w-[min(19rem,88vw)] shrink-0 flex-col border-r border-white/10 bg-[#101b2d] text-slate-300 shadow-2xl transition-[width,transform] duration-300 ease-out lg:static lg:z-auto lg:shadow-none ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'} ${collapsed ? 'lg:w-[5.25rem]' : 'lg:w-72'}`}>
        <div className={`flex h-[4.5rem] shrink-0 items-center border-b border-white/10 px-4 ${collapsed ? 'lg:justify-center' : 'justify-between'}`}>
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#d49a6a]/35 bg-[#c98652]/10 text-sm font-black tracking-tight text-[#e4b184] shadow-inner">SK</div>
            <div className={`min-w-0 ${collapsed ? 'lg:hidden' : ''}`}>
              <div className="truncate text-[13px] font-bold tracking-[0.12em] text-white">SK PACKAGING</div>
              <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#d49a6a]">Operations ERP</div>
            </div>
          </div>
          <button type="button" onClick={() => setCollapsed((value) => !value)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} className="hidden rounded-lg p-2 text-slate-400 transition hover:bg-white/10 hover:text-white lg:inline-flex">
            {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
          <button type="button" onClick={onClose} aria-label="Close navigation" className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"><X size={18} /></button>
        </div>

        <div className={`px-3 pt-4 ${collapsed ? 'lg:hidden' : ''}`}>
          <label className="relative block">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a page…" aria-label="Search navigation" className="h-10 w-full rounded-xl border border-white/10 bg-white/[0.05] pl-9 pr-3 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-[#c98652]/70 focus:bg-white/[0.08] focus:ring-2 focus:ring-[#c98652]/15" />
          </label>
        </div>

        <nav aria-label="Main navigation" className={`erp-scrollbar min-h-0 flex-1 overflow-y-auto px-2 py-4 ${collapsed ? 'lg:px-2' : ''}`}>
          {navigation.map((section) => {
            const filteredItems = section.items.filter((item) => !search.trim() || item.name.toLowerCase().includes(search.trim().toLowerCase()));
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
                    const active = item.external ? location.pathname.startsWith('/box-costing') : item.path === '/' ? location.pathname === '/' : location.pathname === item.path || location.pathname.startsWith(item.path + '/');
                    const label = <><Icon size={18} strokeWidth={active ? 2.2 : 1.8} className={`shrink-0 ${active ? 'text-[#e0aa7b]' : 'text-slate-400 group-hover:text-slate-100'}`} /><span className={`min-w-0 flex-1 truncate ${collapsed ? 'lg:hidden' : ''}`}>{item.name}</span>{active && !collapsed && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#d49a6a]" />}</>;
                    const classes = `group relative flex min-h-10 items-center gap-3 rounded-lg px-3 text-[13px] font-medium transition-colors duration-150 ${collapsed ? 'lg:justify-center lg:px-0' : ''} ${active ? 'bg-white/[0.09] text-white shadow-[inset_2px_0_0_#d49a6a]' : 'text-slate-400 hover:bg-white/[0.055] hover:text-slate-100'}`;
                    return item.external
                      ? <a key={item.path} href={item.path} title={collapsed ? item.name : undefined} aria-current={active ? 'page' : undefined} className={classes}>{label}</a>
                      : <Link key={item.path} to={item.path} title={collapsed ? item.name : undefined} aria-current={active ? 'page' : undefined} onClick={onClose} className={classes}>{label}</Link>;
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
              <div className="mt-0.5 text-[10px] capitalize text-slate-500">{user?.role || 'User'} access</div>
            </div>
          </div>
          <button onClick={handleLogout} disabled={signingOut} title={collapsed ? 'Sign out' : undefined} className={`flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium text-slate-400 transition hover:bg-rose-400/10 hover:text-rose-200 disabled:opacity-60 ${collapsed ? 'lg:justify-center lg:px-0' : ''}`}>
            <LogOut size={17} /> <span className={collapsed ? 'lg:hidden' : ''}>{signingOut ? 'Signing out…' : 'Sign out'}</span>
          </button>
        </div>
      </aside>
    </>
  );
}

function AppLayout() {
  const location = useLocation();
  const { user } = useAuth();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [sidebarSignal, setSidebarSignal] = React.useState(0);
  const pageLabels = {
    '/': 'Dashboard', '/factory': 'Factory workspace', '/parties': 'Customers & Suppliers',
    '/sales': 'Sales invoices', '/b-sales': 'SK B sales', '/inventory/reels': 'Reel stock',
    '/inventory/tukde': 'Tukde & offcuts', '/inventory/inward': 'Stock inward',
    '/inventory/raw-materials': 'Raw material stock', '/inventory/ledger': 'Stock register',
    '/operations/production': 'Corrugation', '/operations/pasting': 'Sheet pasting',
    '/operations/conversion': 'Box making', '/operations/dispatch': 'Dispatch',
    '/operations/finished-goods': 'Finished goods', '/operations/reel-cutting': 'Reel to sheet',
    '/expenses': 'Expenses', '/finance': 'Bank & cash', '/reports/profit-loss': 'Profit & loss',
    '/reports/financial-health': 'Party dues', '/reports/activity': 'Activity reports',
    '/reports/inventory-valuation': 'Inventory valuation', '/reports/sales-reconciliation': 'Sales reconciliation',
    '/admin/opening-stock': 'Opening stock', '/admin/users': 'User management',
    '/admin/stock-reconciliation': 'Stock reconciliation', '/admin/data': 'Data console',
    '/admin/products': 'Product details', '/settings/company': 'Firm details', '/nsb': 'NSB overview'
  };
  const pageTitle = pageLabels[location.pathname] || location.pathname.split('/').filter(Boolean).at(-1)?.replace(/-/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) || 'Dashboard';
  const sectionTitle = location.pathname.startsWith('/inventory') ? 'Stock' : location.pathname.startsWith('/operations') || location.pathname === '/factory' ? 'Factory' : location.pathname.startsWith('/reports') || location.pathname.startsWith('/admin') ? 'Reports & administration' : location.pathname.startsWith('/nsb') ? 'NSB Industrial Solutions' : 'Workspace';

  React.useEffect(() => { setMobileOpen(false); }, [location.pathname]);

  return (
    <div className="flex h-dvh min-h-0 overflow-hidden bg-[#f4f6f8] font-sans text-slate-800">
      <Sidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} key={sidebarSignal} />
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
            <div className="hidden text-right sm:block"><div className="text-xs font-semibold text-slate-700">{user?.name || 'Team member'}</div><div className="mt-0.5 text-[10px] capitalize text-slate-400">{user?.role || 'user'} workspace</div></div>
            <div className="flex h-9 w-9 items-center justify-center rounded-full border border-[#d49a6a]/30 bg-[#c98652]/10 text-xs font-bold text-[#9b5e35]">{(user?.name || user?.email || 'U').slice(0,1).toUpperCase()}</div>
          </div>
        </header>
        <main className="erp-scrollbar min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-7">
          <div className="erp-page-enter mx-auto w-full max-w-[1680px]">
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
    <Routes>
      <Route path="/login" element={loading ? <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">Checking your session…</div> : user ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route index element={<Overview />} />
          <Route path="factory" element={<FactoryPageShell><FactoryWorkPage /></FactoryPageShell>} />
          <Route path="nsb" element={user?.role === 'admin' ? <NSBOverviewPage /> : <Navigate to="/" replace />} />
          <Route path="nsb/expenses" element={user?.role === 'admin' ? <ExpensesPage company="nsb" /> : <Navigate to="/" replace />} />
          <Route path="nsb/finance" element={user?.role === 'admin' ? <FinancePage company="nsb" /> : <Navigate to="/" replace />} />
          <Route path="nsb/settings/company" element={user?.role === 'admin' ? <CompanyProfilePage company="nsb" /> : <Navigate to="/" replace />} />
          <Route path="nsb/sales" element={user?.role === 'admin' ? <SalesInvoicesPage company="nsb" /> : <Navigate to="/" replace />} />
          <Route path="nsb/sales/new" element={user?.role === 'admin' ? <CreateInvoicePage company="nsb" /> : <Navigate to="/" replace />} />
          <Route path="nsb/sales/manual-new" element={user?.role === 'admin' ? <ManualInvoicePage company="nsb" /> : <Navigate to="/" replace />} />
          <Route path="nsb/sales/:id" element={user?.role === 'admin' ? <InvoiceDetailPage company="nsb" /> : <Navigate to="/" replace />} />
          <Route path="nsb/parties" element={user?.role === 'admin' ? <PartyMasterPage company="nsb" /> : <Navigate to="/" replace />} />
          <Route path="parties" element={<PartyMasterPage />} />
          <Route path="sales" element={<SalesInvoicesPage />} />
          <Route path="sales/new" element={<CreateInvoicePage />} />
          <Route path="sales/manual-new" element={<ManualInvoicePage />} />
          <Route path="sales/:id" element={<InvoiceDetailPage />} />
          <Route path="b-sales" element={<SalesInvoicesPage workspace="sk-b-sales" />} />
          <Route path="b-sales/new" element={<CreateInvoicePage workspace="sk-b-sales" />} />
          <Route path="b-sales/manual-new" element={<ManualInvoicePage workspace="sk-b-sales" />} />
          <Route path="b-sales/:id" element={<InvoiceDetailPage workspace="sk-b-sales" />} />
          <Route path="reports/profit-loss" element={<ProfitLossPage />} />
          <Route path="reports/financial-health" element={<FinancialHealthPage />} />
          <Route path="reports/activity" element={<PeriodActivityPage />} />
          <Route path="reports/inventory-valuation" element={<InventoryValuationPage />} />
          <Route path="reports/sales-reconciliation" element={<SalesDispatchReconciliationPage />} />
          <Route path="expenses" element={<ExpensesPage />} />
          <Route path="finance" element={<FinancePage />} />
          <Route path="settings/company" element={user?.role === 'admin' ? <CompanyProfilePage /> : <Navigate to="/" replace />} />
          <Route path="inventory/reels" element={<ReelStockPage />} />
          <Route path="inventory/tukde" element={<TukdeStockPage />} />
          <Route path="inventory/opening-baseline" element={<OpeningStockSnapshotPage />} />
          <Route path="inventory/inward" element={<StockInwardPage />} />
          <Route path="inventory/raw-materials" element={<RawMaterialPage />} />
          <Route path="inventory/inwards" element={<Navigate to="/inventory/inward" replace />} />
          <Route path="inventory/ledger" element={<StockLedgerPage />} />
          <Route path="operations/production" element={<FactoryPageShell><ProductionPage /></FactoryPageShell>} />
          <Route path="operations/pasting" element={<FactoryPageShell><SheetPastingPage /></FactoryPageShell>} />
          <Route path="operations/production-intelligence" element={<FactoryPageShell><ProductionIntelligencePage /></FactoryPageShell>} />
          <Route path="operations/conversion" element={<FactoryPageShell><ConversionPage /></FactoryPageShell>} />
          <Route path="operations/dispatch" element={<FactoryPageShell><DispatchPage /></FactoryPageShell>} />
          <Route path="operations/finished-goods" element={<FactoryPageShell><FinishedGoodsPage /></FactoryPageShell>} />
          <Route path="operations/reel-cutting" element={<FactoryPageShell><ReelCuttingPage /></FactoryPageShell>} />
          <Route path="operations/job-work" element={<FactoryPageShell><JobWorkPage /></FactoryPageShell>} />
          <Route path="operations/waste" element={<FactoryPageShell><WasteRegisterPage /></FactoryPageShell>} />
          <Route path="admin/opening-stock" element={<OpeningStockPage />} />
          <Route path="admin/users" element={user?.role === 'admin' ? <UserManagementPage /> : <Navigate to="/" replace />} />
          <Route path="admin/stock-reconciliation" element={<StockReconciliationPage />} />
          <Route path="admin/data" element={user?.role === 'admin' ? <AdminRecordsPage /> : <Navigate to="/" replace />} />
          <Route path="admin/products" element={<ProductSpecificationPage />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to={user ? '/' : '/login'} replace />} />
    </Routes>
    </DialogProvider>
  );
}