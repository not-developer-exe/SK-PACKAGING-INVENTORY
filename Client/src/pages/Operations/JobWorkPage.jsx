import React,{useEffect,useState} from 'react';
import axiosClient from '../../api/axiosClient';
import SearchableSelect from '../../components/SearchableSelect';
import PortalDialog from '../../components/PortalDialog';
import { partiesService } from '../../services/partiesService';

const today=()=>new Date().toLocaleDateString('en-CA');
const issueBlank={jobWorkerPartyId:'',jobWorkerName:'',processType:'offset_printing',inputBatchModel:'FacingMaterialBatch',inputMaterialType:'duplex',inputBatchId:'',issueDate:today(),expectedReturnDate:'',issuedSheets:'',notes:''};
const returnBlank={orderId:'',returnDate:today(),sheetsReturned:'',weightReturnedKg:'',wastageSheets:'0',wastageWeightKg:'0',jobCharges:'0',outputMaterialType:'printed',notes:''};

export default function JobWorkPage(){
 const [batches,setBatches]=useState([]),[cutBatches,setCutBatches]=useState([]),[orders,setOrders]=useState([]),[processors,setProcessors]=useState([]),[jobWorkers,setJobWorkers]=useState([]),[reconciliationTotals,setReconciliationTotals]=useState({}),[issue,setIssue]=useState(issueBlank),[ret,setRet]=useState(returnBlank),[error,setError]=useState(''),[busy,setBusy]=useState(false),[orderSearch,setOrderSearch]=useState(''),[activeOrder,setActiveOrder]=useState(null),[actionMode,setActionMode]=useState(''),[actionReason,setActionReason]=useState(''),[actionError,setActionError]=useState(''),[actionSaving,setActionSaving]=useState(false),[actionForm,setActionForm]=useState({jobWorkerPartyId:'',processType:'offset_printing',issueDate:today(),expectedReturnDate:'',notes:''});
 const load=async()=>{const [a,b,c,d]=await Promise.all([axiosClient.get('/pasting/facing-material'),axiosClient.get('/job-work'),axiosClient.get('/job-work/reconciliation'),partiesService.getJobWorkers()]);setBatches(a.data.batches||[]);setCutBatches(b.data.cutSheetBatches||[]);setOrders(b.data.orders||[]);setProcessors(c.data.processors||[]);setReconciliationTotals(c.data.totals||{});setJobWorkers(d||[]);};
 useEffect(()=>{load().catch(e=>setError(e.message));},[]);
 const submitIssue=async e=>{
  e.preventDefault();
  if(busy) return;
  const issuedSheets=Number(issue.issuedSheets);
  if(!issue.jobWorkerPartyId||!issue.inputBatchId){setError('Select a job-worker party and source stock batch.');return;}
  if(!Number.isInteger(issuedSheets)||issuedSheets<1){setError('Sheets to issue must be a whole number greater than zero.');return;}
  if(issue.expectedReturnDate&&issue.expectedReturnDate<issue.issueDate){setError('Expected return date cannot be earlier than the issue date.');return;}
  setBusy(true);setError('');
  try{await axiosClient.post('/job-work/issue',{...issue,issuedSheets});setIssue({...issueBlank,issueDate:today()});await load();}
  catch(e){setError(e.response?.data?.message||e.message||'Unable to issue job-work stock.');}
  finally{setBusy(false);}
 };
 const submitReturn=async e=>{
  e.preventDefault();
  if(busy) return;
  const sheetsReturned=Number(ret.sheetsReturned);
  const weightReturnedKg=Number(ret.weightReturnedKg);
  const wastageSheets=Number(ret.wastageSheets||0);
  const wastageWeightKg=Number(ret.wastageWeightKg||0);
  const jobCharges=Number(ret.jobCharges||0);
  if(!ret.orderId){setError('Select the open job-work order being returned.');return;}
  if(!Number.isInteger(sheetsReturned)||sheetsReturned<1||!Number.isInteger(wastageSheets)||wastageSheets<0){setError('Good and wastage sheet quantities must be valid whole numbers.');return;}
  if(!Number.isFinite(weightReturnedKg)||weightReturnedKg<=0||!Number.isFinite(wastageWeightKg)||wastageWeightKg<0||!Number.isFinite(jobCharges)||jobCharges<0){setError('Returned weight must be positive; wastage weight and job charges cannot be negative.');return;}
  setBusy(true);setError('');
  try{await axiosClient.post('/job-work/return',{...ret,sheetsReturned,weightReturnedKg,wastageSheets,wastageWeightKg,jobCharges});setRet({...returnBlank,returnDate:today(),orderId:ret.orderId});await load();}
  catch(e){setError(e.response?.data?.message||e.message||'Unable to receive job-work stock.');}
  finally{setBusy(false);}
 };
 const openOrders=orders.filter(o=>['issued','partial_return'].includes(o.status));
 const filteredOrders=orders.filter(o=>!orderSearch.trim()||[o.orderNumber,o.jobWorkerName,o.jobWorkerPartyId?.name,o.processType,o.materialType,o.status].some(v=>String(v||'').toLowerCase().includes(orderSearch.trim().toLowerCase())));
 const dateInput=value=>{if(!value)return '';const d=new Date(value);return Number.isNaN(d.getTime())?'':new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);};
 const openOrderAction=(order,mode)=>{setActiveOrder(order);setActionMode(mode);setActionReason('');setActionError('');setActionForm({jobWorkerPartyId:order.jobWorkerPartyId?._id||'',processType:order.processType||'other',issueDate:dateInput(order.issueDate),expectedReturnDate:dateInput(order.expectedReturnDate),notes:order.notes||''});};
 const closeOrderAction=()=>{if(actionSaving)return;setActionMode('');setActiveOrder(null);setActionError('');};
 const submitOrderAction=async event=>{event.preventDefault();if(actionSaving||!activeOrder)return;if(actionReason.trim().length<4){setActionError('Enter a reason between 4 and 500 characters.');return;}setActionSaving(true);setActionError('');try{if(actionMode==='edit'){await axiosClient.patch('/job-work/'+activeOrder._id,{...actionForm,reason:actionReason.trim()});}else{await axiosClient.delete('/job-work/'+activeOrder._id,{data:{reason:actionReason.trim()}});}setActionMode('');setActiveOrder(null);await load();}catch(e){setActionError(e.response?.data?.message||'Unable to update this job-work order.');}finally{setActionSaving(false);}};
 return <div className="space-y-6">
  <div><h1 className="text-2xl font-bold text-slate-900">External Job Work</h1><p className="mt-1 text-sm text-slate-500">Issue cut-sheet or pre-cut facing batches to printers/processors, receive processed stock, and allocate material cost plus job charges to returned batches. Job-workers are maintained separately from suppliers.</p></div>
  {error&&<div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
  <form onSubmit={submitIssue} className="grid gap-3 rounded-xl border bg-white p-4 sm:grid-cols-3">
   <h2 className="font-semibold sm:col-span-3">Issue material to job-worker</h2>
   <SearchableSelect required value={issue.jobWorkerPartyId} onChange={value=>setIssue({...issue,jobWorkerPartyId:value,jobWorkerName:jobWorkers.find(p=>p._id===value)?.name||''})} placeholder="Search printer / job-worker party…" selectPlaceholder="Select job-worker" selectClassName="w-full rounded-lg border px-3 py-2 text-sm" options={jobWorkers.map(p=>({value:p._id,label:p.name,searchText:[p.name,p.city,p.gstin].join(' ')}))}/> 
   <select value={issue.processType} onChange={e=>setIssue({...issue,processType:e.target.value})} className="rounded-lg border px-3 py-2 text-sm"><option value="offset_printing">Offset printing</option><option value="lamination">Lamination</option><option value="other">Other processing</option></select>
   <select value={issue.inputBatchModel} onChange={e=>setIssue({...issue,inputBatchModel:e.target.value,inputBatchId:''})} className="rounded-lg border px-3 py-2 text-sm"><option value="FacingMaterialBatch">Printed / facing stock</option><option value="CutSheetBatch">Cut-sheet stock</option></select>
   {issue.inputBatchModel==='CutSheetBatch'&&<select value={issue.inputMaterialType} onChange={e=>setIssue({...issue,inputMaterialType:e.target.value})} className="rounded-lg border px-3 py-2 text-sm"><option value="printed">Plain paper for printing</option><option value="printed_laminated">Printed + laminated</option><option value="khaki">Khaki</option><option value="duplex">Duplex board</option></select>}
   <SearchableSelect
  required
  value={issue.inputBatchId}
  onChange={value => setIssue({ ...issue, inputBatchId: value })}
  placeholder="Search batch number, Duplex, size or sheets…"
  selectPlaceholder="Select stock batch"
  selectClassName="w-full rounded-lg border px-3 py-2 text-sm"
  options={(issue.inputBatchModel === 'CutSheetBatch' ? cutBatches : batches)
    .filter(b => b.remainingSheets > 0)
    .map(b => ({
      value: b._id,
      label: b.batchNumber + ' · ' + (b.materialType || issue.inputMaterialType || 'Facing stock') + ' · ' + b.lengthInches + ' × ' + b.widthInches + ' in · ' + b.remainingSheets + ' sheets',
      searchText: [b.batchNumber, b.materialType, issue.inputMaterialType, b.lengthInches, b.widthInches, b.remainingSheets, b.remainingWeightKg].join(' ')
    }))}
/>
   <input required type="number" min="1" step="1" placeholder="Sheets to issue" value={issue.issuedSheets} onChange={e=>setIssue({...issue,issuedSheets:e.target.value})} className="rounded-lg border px-3 py-2 text-sm"/>
   <label className="text-xs text-slate-600">Issue date<input required type="date" value={issue.issueDate} onChange={e=>setIssue({...issue,issueDate:e.target.value})} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"/></label>
   <label className="text-xs text-slate-600">Expected return<input type="date" value={issue.expectedReturnDate} onChange={e=>setIssue({...issue,expectedReturnDate:e.target.value})} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"/></label>
   <input placeholder="Notes" value={issue.notes} onChange={e=>setIssue({...issue,notes:e.target.value})} className="rounded-lg border px-3 py-2 text-sm sm:col-span-2"/>
   <button disabled={busy} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Issue stock</button>
  </form>
  <form onSubmit={submitReturn} className="grid gap-3 rounded-xl border bg-white p-4 sm:grid-cols-4">
   <h2 className="font-semibold sm:col-span-4">Receive processed material</h2>
   <select required value={ret.orderId} onChange={e=>setRet({...ret,orderId:e.target.value})} className="rounded-lg border px-3 py-2 text-sm sm:col-span-2"><option value="">Select open job-work order</option>{openOrders.map(o=><option key={o._id} value={o._id}>{o.orderNumber} · {o.jobWorkerName} · {o.issuedSheets-o.returnedSheets-o.wastageSheets} sheets pending</option>)}</select>
   <label className="text-xs text-slate-600">Return date<input required type="date" value={ret.returnDate} onChange={e=>setRet({...ret,returnDate:e.target.value})} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"/></label>
   <select value={ret.outputMaterialType} onChange={e=>setRet({...ret,outputMaterialType:e.target.value})} className="rounded-lg border px-3 py-2 text-sm"><option value="printed">Printed paper</option><option value="printed_laminated">Printed + laminated</option><option value="khaki">Khaki</option><option value="duplex">Duplex</option></select>
   <input required type="number" min="1" step="1" placeholder="Good sheets returned" value={ret.sheetsReturned} onChange={e=>setRet({...ret,sheetsReturned:e.target.value})} className="rounded-lg border px-3 py-2 text-sm"/>
   <input required type="number" min="0.001" step="0.001" placeholder="Returned weight kg" value={ret.weightReturnedKg} onChange={e=>setRet({...ret,weightReturnedKg:e.target.value})} className="rounded-lg border px-3 py-2 text-sm"/>
   <input type="number" min="0" step="1" placeholder="Wastage sheets" value={ret.wastageSheets} onChange={e=>setRet({...ret,wastageSheets:e.target.value})} className="rounded-lg border px-3 py-2 text-sm"/>
   <input type="number" min="0" step="0.001" placeholder="Wastage kg" value={ret.wastageWeightKg} onChange={e=>setRet({...ret,wastageWeightKg:e.target.value})} className="rounded-lg border px-3 py-2 text-sm"/>
   <input type="number" min="0" step="0.01" placeholder="Job charges ₹" value={ret.jobCharges} onChange={e=>setRet({...ret,jobCharges:e.target.value})} className="rounded-lg border px-3 py-2 text-sm"/>
   <input placeholder="Return notes" value={ret.notes} onChange={e=>setRet({...ret,notes:e.target.value})} className="rounded-lg border px-3 py-2 text-sm"/>
   <button disabled={busy||!openOrders.length} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Receive stock</button>
  </form>

  <section className="space-y-3">
   <div><h2 className="text-lg font-semibold text-slate-900">Processor reconciliation</h2><p className="text-sm text-slate-500">Consolidated issued, returned, wastage, outstanding and job-charge totals by printer / job-worker.</p></div>
   <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
    <div className="rounded-xl border bg-white p-4"><div className="text-xs text-slate-500">Open orders</div><div className="mt-1 text-2xl font-bold">{reconciliationTotals.openOrders||0}</div></div>
    <div className="rounded-xl border bg-white p-4"><div className="text-xs text-slate-500">Outstanding sheets</div><div className="mt-1 text-2xl font-bold">{reconciliationTotals.outstandingSheets||0}</div></div>
    <div className="rounded-xl border bg-white p-4"><div className="text-xs text-slate-500">Job charges</div><div className="mt-1 text-2xl font-bold">₹{Number(reconciliationTotals.jobCharges||0).toLocaleString('en-IN',{maximumFractionDigits:2})}</div></div>
    <div className="rounded-xl border bg-white p-4"><div className="text-xs text-slate-500">Wastage material cost</div><div className="mt-1 text-2xl font-bold">₹{Number(reconciliationTotals.allocatedWastageMaterialCost||0).toLocaleString('en-IN',{maximumFractionDigits:2})}</div></div>
    <div className="rounded-xl border bg-white p-4"><div className="text-xs text-slate-500">Material cost still unallocated</div><div className="mt-1 text-2xl font-bold">₹{Number(reconciliationTotals.unallocatedMaterialCost||0).toLocaleString('en-IN',{maximumFractionDigits:2})}</div></div>
   </div>
   <div className="overflow-x-auto rounded-xl border bg-white"><table className="w-full min-w-[1050px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Processor</th><th className="p-3 text-right">Orders</th><th className="p-3 text-right">Issued</th><th className="p-3 text-right">Returned</th><th className="p-3 text-right">Wastage</th><th className="p-3 text-right">Outstanding</th><th className="p-3 text-right">Material Cost Returned</th><th className="p-3 text-right">Material Cost Wasted</th><th className="p-3 text-right">Job Charges</th></tr></thead><tbody className="divide-y">{processors.map(p=><tr key={p.jobWorkerName}><td className="p-3 font-medium">{p.jobWorkerName}</td><td className="p-3 text-right">{p.orders} ({p.openOrders} open)</td><td className="p-3 text-right">{p.issuedSheets}</td><td className="p-3 text-right">{p.returnedSheets}</td><td className="p-3 text-right">{p.wastageSheets}</td><td className="p-3 text-right font-semibold">{p.outstandingSheets}</td><td className="p-3 text-right">₹{Number(p.allocatedInputMaterialCost||0).toLocaleString('en-IN',{maximumFractionDigits:2})}</td><td className="p-3 text-right">₹{Number(p.allocatedWastageMaterialCost||0).toLocaleString('en-IN',{maximumFractionDigits:2})}</td><td className="p-3 text-right">₹{Number(p.jobCharges||0).toLocaleString('en-IN',{maximumFractionDigits:2})}</td></tr>)}{!processors.length&&<tr><td colSpan="9" className="p-6 text-center text-slate-500">No processor activity recorded yet.</td></tr>}</tbody></table></div>
  </section>

  <section className="overflow-hidden rounded-xl border bg-white">
   <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4"><div><h2 className="font-semibold">Job-work register</h2><p className="mt-1 text-xs text-slate-500">Search, correct or reverse each external issue. Returned orders remain in history.</p></div><div className="w-full sm:max-w-xs"><input type="search" value={orderSearch} onChange={e=>setOrderSearch(e.target.value)} placeholder="Search order, processor, material…" className="w-full rounded-lg border px-3 py-2 text-sm"/></div></div>
   <div className="overflow-x-auto"><table className="w-full min-w-[1050px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Order</th><th className="p-3">Job-worker / location</th><th className="p-3">Process</th><th className="p-3 text-right">Issued</th><th className="p-3 text-right">Returned</th><th className="p-3 text-right">Wastage</th><th className="p-3 text-right">Charges</th><th className="p-3">Status</th><th className="p-3">Actions</th></tr></thead><tbody className="divide-y">{filteredOrders.map(o=><tr key={o._id}><td className="p-3 font-medium">{o.orderNumber}</td><td className="p-3">{o.jobWorkerPartyId?.name||o.jobWorkerName}<span className="mt-1 block text-[10px] text-slate-500">At {o.stockLocationPartyId?.name||o.stockLocationLabel||o.jobWorkerName}</span></td><td className="p-3">{o.processType.replaceAll('_',' ')}</td><td className="p-3 text-right">{o.issuedSheets}</td><td className="p-3 text-right">{o.returnedSheets}</td><td className="p-3 text-right">{o.wastageSheets}</td><td className="p-3 text-right">₹{Number(o.jobCharges||0).toLocaleString('en-IN')}</td><td className="p-3 capitalize">{o.status.replaceAll('_',' ')}</td><td className="p-3"><div className="flex gap-2">{o.status==='issued'&&!(o.returnedSheets||o.wastageSheets)&&<><button type="button" onClick={()=>openOrderAction(o,'edit')} className="rounded border px-2 py-1 text-xs font-semibold text-blue-700">Edit</button><button type="button" onClick={()=>openOrderAction(o,'reverse')} className="rounded border border-rose-200 px-2 py-1 text-xs font-semibold text-rose-700">Reverse</button></>}</div></td></tr>)}{!filteredOrders.length&&<tr><td colSpan="9" className="p-6 text-center text-slate-500">{orders.length?'No job-work orders match this search.':'No job-work orders recorded.'}</td></tr>}</tbody></table></div>
  </section>
  {actionMode&&activeOrder&&<PortalDialog onClose={closeOrderAction} preventClose={actionSaving} labelledBy="job-work-action-title" panelClassName="max-w-lg">
    <div className="border-b p-5"><h2 id="job-work-action-title" className="font-semibold text-slate-900">{actionMode==='edit'?'Edit job-work order':'Reverse job-work issue'}</h2><p className="mt-1 text-xs text-slate-500">{activeOrder.orderNumber} · {activeOrder.jobWorkerName}</p></div>
    <form onSubmit={submitOrderAction} className="space-y-4 overflow-y-auto p-5">
      {actionMode==='edit'?<>
        <label className="block text-sm">Job-worker party<SearchableSelect required value={actionForm.jobWorkerPartyId} onChange={value=>setActionForm({...actionForm,jobWorkerPartyId:value})} placeholder="Search job-worker…" selectPlaceholder="Select processor" selectClassName="mt-1 w-full rounded-lg border px-3 py-2 text-sm" options={jobWorkers.map(p=>({value:p._id,label:p.name,searchText:p.name}))}/></label>
        <label className="block text-sm">Process<select value={actionForm.processType} onChange={e=>setActionForm({...actionForm,processType:e.target.value})} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"><option value="offset_printing">Offset printing</option><option value="lamination">Lamination</option><option value="other">Other processing</option></select></label>
        <div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm">Issue date<input type="date" required value={actionForm.issueDate} onChange={e=>setActionForm({...actionForm,issueDate:e.target.value})} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"/></label><label className="block text-sm">Expected return<input type="date" value={actionForm.expectedReturnDate} onChange={e=>setActionForm({...actionForm,expectedReturnDate:e.target.value})} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"/></label></div>
        <label className="block text-sm">Notes<textarea rows="2" maxLength="1000" value={actionForm.notes} onChange={e=>setActionForm({...actionForm,notes:e.target.value})} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"/></label>
      </>:<div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">This will restore the issued sheets to their original source batch and mark the job-work order as cancelled. It is allowed only while no processed stock or wastage has been returned.</div>}
      <label className="block text-sm">Reason *<textarea required minLength="4" maxLength="500" value={actionReason} onChange={e=>setActionReason(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" placeholder="Why is this correction needed?"/></label>
      {actionError&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{actionError}</p>}
      <div className="flex justify-end gap-2 border-t pt-4"><button type="button" onClick={closeOrderAction} disabled={actionSaving} className="rounded-lg border px-4 py-2 text-sm">Cancel</button><button disabled={actionSaving} className={'rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 '+(actionMode==='edit'?'bg-blue-700':'bg-rose-700')}>{actionSaving?'Saving…':actionMode==='edit'?'Save correction':'Reverse issue'}</button></div>
    </form>
  </PortalDialog>}
 </div>;
}
