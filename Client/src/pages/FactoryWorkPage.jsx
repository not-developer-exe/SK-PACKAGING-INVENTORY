import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  Factory, Layers, Printer, Scissors, PackageCheck, Truck, Recycle,
  ClipboardList, Wrench, Workflow, ArrowRight
} from 'lucide-react';

const streams = [
  {
    key: 'reel-sheet',
    title: 'Stream A · Reel to Sheet',
    description: 'Prepare the printable outer sheet independently.',
    steps: [
      { title: 'Reel to Sheet', detail: 'Cut paper reels into the required sheet sizes.', path: '/operations/reel-cutting', icon: Scissors, permission: 'reelCutting.view' },
      { title: 'Printing', detail: 'Print on the cut sheets and create printed-sheet stock.', path: '/operations/printing', icon: Printer, permission: 'reelCutting.view' }
    ]
  },
  {
    key: 'corrugation',
    title: 'Stream B · Corrugation',
    description: 'Prepare 2-ply corrugated sheets in parallel.',
    steps: [
      { title: '2-Ply Corrugation', detail: 'Consume paper reels and produce 2-ply corrugated sheets.', path: '/operations/production', icon: Factory, permission: 'production.view' }
    ]
  }
];

const mainFlow = [
  { title: 'Pasting', detail: 'Join 2-ply corrugated sheets with printed sheets to create pasted board stock.', path: '/operations/pasting', icon: Layers, permission: 'pasting.view' },
  { title: 'Rotary', detail: 'Convert pasted board sheets into box blanks and move them to WIP.', path: '/operations/conversion', icon: Scissors, permission: 'conversion.view' },
  { title: 'RS', detail: 'Record accepted and rejected output from the RS stage.', path: '/operations/rs', icon: Workflow, permission: 'conversion.view' },
  { title: 'Stitching', detail: 'Record stitched boxes. Only accepted output becomes Finished Goods.', path: '/operations/stitching', icon: Wrench, permission: 'conversion.view' },

  { title: 'Finished Goods', detail: 'Inspect finished batches and manage dispatch-ready box stock.', path: '/operations/finished-goods', icon: PackageCheck, permission: ['conversion.view', 'dispatch.view'] }
];

const supportWork = [
  { title: 'Outside Job Work', detail: 'Existing outside job-work issue and return process. This workflow remains separate.', path: '/operations/job-work', icon: Printer, permission: 'jobWork.view' },
  { title: 'Dispatch', detail: 'Create delivery challans and review dispatch history.', path: '/operations/dispatch', icon: Truck, permission: 'dispatch.view' },
  { title: 'Scrap & Thak Sale', detail: 'Record scrap lots only when they are sold.', path: '/operations/waste', icon: Recycle, permission: 'waste.view' },
  { title: 'Production Plans & Reports', detail: 'Review planned jobs and production progress.', path: '/operations/production-intelligence', icon: ClipboardList, permission: 'production.view' }
];

function canView(user, permission) {
  if (user?.role === 'admin') return true;
  return Array.isArray(permission)
    ? permission.some(key => user?.permissions?.[key] === true)
    : user?.permissions?.[permission] === true;
}

function ActivityCard({ step, compact = false }) {
  const Icon = step.icon;
  return <Link to={step.path} className="group flex h-full flex-col rounded-xl border border-slate-200 bg-white p-4 transition hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-sm">
    <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-slate-700 transition group-hover:bg-blue-50 group-hover:text-blue-700"><Icon size={20}/></div>
    <h3 className="font-semibold text-slate-900">{step.title}</h3>
    <p className="mt-1 flex-1 text-sm leading-5 text-slate-500">{step.detail}</p>
    {!compact && <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-blue-700">Open activity <ArrowRight size={14}/></span>}
  </Link>;
}

export default function FactoryWorkPage() {
  const { user } = useAuth();
  const visibleStreams = streams.map(stream => ({ ...stream, steps: stream.steps.filter(step => canView(user, step.permission)) })).filter(stream => stream.steps.length);
  const visibleMainFlow = mainFlow.filter(step => canView(user, step.permission));
  const visibleSupportWork = supportWork.filter(step => canView(user, step.permission));

  return <div className="mx-auto max-w-7xl space-y-7">
    <header>
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-700">Production · Material flow</p>
      <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">Factory Work</h1>
      <p className="mt-1 max-w-3xl text-sm text-slate-500">Follow both preparation streams, join them at pasting, and move regular boxes through Rotary, RS and Stitching, while die-cut boxes use a separate Pasted Duplex → Die-cutting route. Finished Goods are created after the required route is complete.</p>
    </header>

    <section className="space-y-3">
      <div><h2 className="text-lg font-semibold text-slate-900">Parallel material preparation</h2><p className="text-sm text-slate-500">These two streams can run at the same time.</p></div>
      <div className="grid gap-4 lg:grid-cols-2">
        {visibleStreams.map(stream => <div key={stream.key} className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="mb-3"><h3 className="font-semibold text-slate-900">{stream.title}</h3><p className="mt-1 text-xs text-slate-500">{stream.description}</p></div>
          <div className="grid gap-3 sm:grid-cols-2">{stream.steps.map(step => <ActivityCard key={step.path} step={step}/>)}</div>
        </div>)}
      </div>
    </section>

    {visibleMainFlow.length > 0 && <section className="space-y-3">
      <div><h2 className="text-lg font-semibold text-slate-900">Main box manufacturing flow</h2><p className="text-sm text-slate-500">The printed sheets and 2-ply sheets meet at Pasting. The same production batch is then tracked through each finishing stage.</p></div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {visibleMainFlow.map(step => <ActivityCard key={step.path} step={step}/>)}
      </div>
    </section>}

    {(canView(user, 'conversion.view') || canView(user, 'pasting.view') || canView(user, 'reelCutting.view')) && <section className="space-y-3">
      <div><h2 className="text-lg font-semibold text-slate-900">Die-cut box manufacturing</h2><p className="text-sm text-slate-500">This is a separate route from normal boxes: 2-ply corrugated + printed Duplex → Pasting → Die-cutting → Finished Goods. It bypasses Rotary, RS and Stitching.</p></div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {(canView(user, 'pasting.view') || canView(user, 'reelCutting.view')) && <ActivityCard step={{ title: 'Duplex Printing', detail: 'Print received Duplex sheets and create a dedicated printed-Duplex stock batch.', path: '/operations/printing', icon: Printer }} compact/>}
        {canView(user, 'pasting.view') && <ActivityCard step={{ title: 'Die-cut Pasting', detail: 'Select a die-cut BOM and combine printed Duplex with matching 2-ply corrugated sheets.', path: '/operations/pasting', icon: Layers }} compact/>}
        {canView(user, 'conversion.view') && <ActivityCard step={{ title: 'Die-cutting', detail: 'Consume pasted 3-ply stock using its saved die reference and create Finished Goods.', path: '/operations/die-cutting', icon: Scissors }} compact/>}
        {(canView(user, 'conversion.view') || canView(user, 'dispatch.view')) && <ActivityCard step={{ title: 'Finished Goods', detail: 'Quality-check die-cut batches and release approved stock for dispatch.', path: '/operations/finished-goods', icon: PackageCheck }} compact/>}
      </div>
    </section>}

    {visibleSupportWork.length > 0 && <section className="space-y-3">
      <div><h2 className="text-lg font-semibold text-slate-900">Other factory activities</h2><p className="text-sm text-slate-500">These activities stay separate from the main in-house manufacturing sequence.</p></div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{visibleSupportWork.map(step => <ActivityCard key={step.path} step={step} compact/>)}</div>
    </section>}
  </div>;
}
