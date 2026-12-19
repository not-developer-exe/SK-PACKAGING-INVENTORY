import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowDownRight, ArrowUpRight, MapPin, Phone, Receipt, Search, Trash2, UserPlus, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import axiosClient from '../../api/axiosClient';
import DateRangeFilter from '../../components/DateRangeFilter';
import { toLocalDateInput } from '../../lib/date';
import { useDialogs } from '../../context/DialogContext';

const emptyForm = { name: '', type: 'Customer', isJobWorker: false, phone: '', email: '', gstin: '', legalName: '', tradeName: '', registeredAddress: '', pincode: '', city: '', stateName: '', registrationStatus: '', stateCode: '', bankAccountHolderName: '', bankAccountNumber: '', bankIfsc: '', bankName: '', bankBranch: '', bankVerificationToken: '', bankVerificationStatus: 'not_verified', openingBalance: '0' };
const money = (value) => '₹' + Math.abs(Number(value || 0)).toLocaleString('en-IN', { maximumFractionDigits: 2 });

export default function PartyMasterPage({ company = 'sk' }) {
  const apiBase = company === 'nsb' ? '/nsb/parties' : '/parties';
  const { user } = useAuth();
  const { confirm } = useDialogs();
  const isAdmin = user?.role === 'admin';
  const [parties, setParties] = useState([]);
  const [archivedParties, setArchivedParties] = useState([]);
  const [showArchived, setShowArchived] = useState(false);
  const [selectedParty, setSelectedParty] = useState(null);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('All');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [gstinLoading, setGstinLoading] = useState(false);
  const [bankVerificationLoading, setBankVerificationLoading] = useState(false);
  const [revealedBankDetails, setRevealedBankDetails] = useState(null);
  const [revealingBankDetails, setRevealingBankDetails] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [showPartyModal, setShowPartyModal] = useState(false);
  const [editingParty, setEditingParty] = useState(null);
  const [partyForm, setPartyForm] = useState(emptyForm);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentDirection, setPaymentDirection] = useState('in');
  const [payment, setPayment] = useState({ amount: '', mode: 'NEFT', ref: '', date: toLocalDateInput() });
  const [showPurchaseBillModal, setShowPurchaseBillModal] = useState(false);
  const [purchaseBill, setPurchaseBill] = useState({ invoiceReference: '', amount: '', date: toLocalDateInput() });

  // Render the party dialog at document level so ancestor transforms/overflow
  // from animated page shells cannot offset or clip its fixed positioning.
  useEffect(() => {
    if (!showPartyModal) return undefined;
    const previousOverflow = document.body.style.overflow;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setShowPartyModal(false);
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showPartyModal]);

  const loadParties = async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await axiosClient.get(apiBase);
      setParties(Array.isArray(data) ? data : []);
      if (selectedParty) {
        const fresh = (Array.isArray(data) ? data : []).find((item) => item._id === selectedParty._id);
        setSelectedParty(fresh || null);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to load party records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadParties(); }, []);

  const loadArchivedParties = async () => {
    try {
      const { data } = await axiosClient.get(apiBase + '/archived');
      setArchivedParties(data.parties || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to load archived parties.');
    }
  };

  const restoreParty = async (party) => {
    if (!await confirm({ title: 'Restore party', message: 'Restore ' + party.name + ' to active customer/supplier lists?', confirmLabel: 'Restore party' })) return;
    setSaving(true);
    setError('');
    try {
      const { data } = await axiosClient.patch(apiBase + '/' + party._id + '/restore');
      setArchivedParties((current) => current.filter((item) => item._id !== party._id));
      setParties((current) => [...current, data.party].sort((a, b) => a.name.localeCompare(b.name)));
      setSuccess('Party restored successfully.');
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to restore party.');
    } finally {
      setSaving(false);
    }
  };

  const filteredParties = useMemo(() => parties.filter((party) => {
    const term = search.trim().toLowerCase();
    const matchesSearch = !term || [party.name, party.legalName, party.tradeName, party.gstin, party.phone, party.email].some((value) => String(value || '').toLowerCase().includes(term));
    const matchesType = typeFilter === 'All' || (typeFilter === 'Job Worker' ? (party.isJobWorker === true || party.type === 'Job Worker') : party.type === typeFilter || party.type === 'Both');
    return matchesSearch && matchesType;
  }), [parties, search, typeFilter]);

  const openAdd = () => {
    setEditingParty(null);
    setRevealedBankDetails(null);
    setPartyForm(emptyForm);
    setError('');
    setShowPartyModal(true);
  };

  const openEdit = (party) => {
    setEditingParty(party);
    setRevealedBankDetails(null);
    setPartyForm({ name: party.name || '', type: party.type || 'Customer', isJobWorker: party.isJobWorker === true || party.type === 'Job Worker', phone: party.phone || '', email: party.email || '', gstin: party.gstin || '', legalName: party.legalName || '', tradeName: party.tradeName || '', registeredAddress: party.registeredAddress || '', pincode: party.pincode || '', city: party.city || '', stateName: party.stateName || '', registrationStatus: party.registrationStatus || '', stateCode: party.stateCode || '', bankAccountHolderName: party.bankAccountHolderName || '', bankAccountNumber: '', bankIfsc: party.bankIfsc || '', bankName: party.bankName || '', bankBranch: party.bankBranch || '', bankVerificationToken: '', bankVerificationStatus: party.bankVerificationStatus || 'not_verified', openingBalance: '0' });
    setError('');
    setShowPartyModal(true);
  };

  const lookupGstin = async () => {
    const code = String(partyForm.gstin || '').trim().toUpperCase();
    if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(code)) { setError('Enter a valid 15-character GSTIN first.'); return; }
    setPartyForm(old => ({ ...old, gstin: code, stateCode: code.slice(0, 2) }));
    setGstinLoading(true); setError('');
    try {
      const endpoint = company === 'nsb' ? '/nsb/lookups/gstin/' : '/lookups/gstin/';
      const { data } = await axiosClient.get(endpoint + encodeURIComponent(code));
      const t = data.taxpayer || {};
      setPartyForm(old => ({ ...old, gstin: code, legalName: t.legalName || old.legalName, tradeName: t.tradeName || old.tradeName, registeredAddress: t.address || old.registeredAddress, pincode: t.pincode || old.pincode, city: t.city || old.city, stateName: t.stateName || old.stateName, stateCode: t.stateCode || old.stateCode, registrationStatus: t.registrationStatus || old.registrationStatus, name: old.name || t.tradeName || t.legalName || '' }));
      setSuccess('GSTIN details fetched. Please verify the returned data before saving.');
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to fetch GST taxpayer details.');
    } finally { setGstinLoading(false); }
  };


  const updateBankField = (field, value) => {
    const requiresReverification = ['bankAccountHolderName', 'bankAccountNumber', 'bankIfsc'].includes(field);
    setPartyForm((old) => ({
      ...old,
      [field]: value,
      ...(requiresReverification ? { bankVerificationToken: '', bankVerificationStatus: 'pending' } : {})
    }));
  };

  const verifyBankAccount = async () => {
    const accountNumber = String(partyForm.bankAccountNumber || '').replace(/\s/g, '');
    const ifsc = String(partyForm.bankIfsc || '').trim().toUpperCase();
    if (!/^\d{6,24}$/.test(accountNumber)) { setError('Enter a valid bank account number before verification.'); return; }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) { setError('Enter a valid 11-character IFSC code before verification.'); return; }

    setBankVerificationLoading(true);
    setError('');
    setSuccess('');
    try {
      const endpoint = company === 'nsb' ? '/nsb/lookups/bank-account/verify' : '/lookups/bank-account/verify';
      const { data } = await axiosClient.post(endpoint, {
        accountNumber,
        ifsc,
        accountHolderName: partyForm.bankAccountHolderName
      });
      const result = data.verification || {};
      setPartyForm((old) => ({
        ...old,
        bankIfsc: ifsc,
        bankAccountHolderName: old.bankAccountHolderName || result.accountHolderName || '',
        bankName: old.bankName || result.bankName || '',
        bankBranch: old.bankBranch || result.branch || '',
        bankVerificationToken: data.verificationToken || '',
        bankVerificationStatus: result.verified ? 'verified' : 'failed'
      }));
      setSuccess(result.verified
        ? 'IRIS confirmed this bank account. Save the party to retain the verification result.'
        : 'IRIS returned a response but did not confirm the account. Review the result before saving.');
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to verify this bank account with IRIS.');
    } finally {
      setBankVerificationLoading(false);
    }
  };

  const revealBankDetails = async (party) => {
    setRevealingBankDetails(true);
    setError('');
    try {
      const { data } = await axiosClient.get(apiBase + '/' + party._id + '/bank-details');
      setRevealedBankDetails({ partyId: party._id, accountNumber: data.bankDetails?.accountNumber || '' });
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to reveal this bank account.');
    } finally {
      setRevealingBankDetails(false);
    }
  };

  const saveParty = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (editingParty) {
        const { data } = await axiosClient.patch(apiBase + '/' + editingParty._id, {
          name: partyForm.name, type: partyForm.type, isJobWorker: partyForm.isJobWorker, phone: partyForm.phone, email: partyForm.email, gstin: partyForm.gstin, legalName: partyForm.legalName, tradeName: partyForm.tradeName, registeredAddress: partyForm.registeredAddress, pincode: partyForm.pincode, city: partyForm.city, stateName: partyForm.stateName, registrationStatus: partyForm.registrationStatus, stateCode: partyForm.stateCode, bankAccountHolderName: partyForm.bankAccountHolderName, bankAccountNumber: partyForm.bankAccountNumber, bankIfsc: partyForm.bankIfsc, bankName: partyForm.bankName, bankBranch: partyForm.bankBranch, bankVerificationToken: partyForm.bankVerificationToken
        });
        setParties((current) => current.map((item) => item._id === data._id ? data : item));
        if (selectedParty?._id === data._id) setSelectedParty(data);
        setSuccess('Party details updated.');
      } else {
        const { data } = await axiosClient.post(apiBase, {
          name: partyForm.name, type: partyForm.type, phone: partyForm.phone, email: partyForm.email, gstin: partyForm.gstin, legalName: partyForm.legalName, tradeName: partyForm.tradeName, registeredAddress: partyForm.registeredAddress, pincode: partyForm.pincode, city: partyForm.city, stateName: partyForm.stateName, registrationStatus: partyForm.registrationStatus, stateCode: partyForm.stateCode, bankAccountHolderName: partyForm.bankAccountHolderName, bankAccountNumber: partyForm.bankAccountNumber, bankIfsc: partyForm.bankIfsc, bankName: partyForm.bankName, bankBranch: partyForm.bankBranch, bankVerificationToken: partyForm.bankVerificationToken,
          openingBalance: Number(partyForm.openingBalance)
        });
        setParties((current) => [data, ...current]);
        setSuccess('Party created successfully.');
      }
      setShowPartyModal(false);
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to save party.');
    } finally {
      setSaving(false);
    }
  };

  const deleteParty = async (party) => {
    if (!await confirm({ title: 'Archive ' + party.name + '?', message: 'This hides the party from active selectors. Historical transactions and linked records will be retained. The outstanding balance and invoices must be settled first.', confirmLabel: 'Archive party', destructive: true })) return;
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      await axiosClient.delete(apiBase + '/' + party._id);
      setParties((current) => current.filter((item) => item._id !== party._id));
      setSuccess('Party archived. Historical records have been retained.');
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to archive party.');
    } finally {
      setSaving(false);
    }
  };

  const recordPayment = async (event) => {
    event.preventDefault();
    if (!selectedParty) return;
    setSaving(true);
    setError('');
    try {
      const { data } = await axiosClient.post(apiBase + '/' + selectedParty._id + '/transaction', {
        amount: Number(payment.amount), mode: payment.mode, ref: payment.ref, direction: paymentDirection, date: payment.date
      });
      setParties((current) => current.map((item) => item._id === data._id ? data : item));
      setSelectedParty(data);
      setPayment({ amount: '', mode: 'NEFT', ref: '', date: toLocalDateInput() });
      setShowPaymentModal(false);
      setSuccess('Payment entry recorded.');
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to record payment.');
    } finally {
      setSaving(false);
    }
  };

  const recordPurchaseBill = async (event) => {
    event.preventDefault();
    if (!selectedParty) return;
    setSaving(true);
    setError('');
    try {
      const { data } = await axiosClient.post(apiBase + '/' + selectedParty._id + '/purchase-bill', {
        invoiceReference: purchaseBill.invoiceReference,
        amount: Number(purchaseBill.amount),
        date: purchaseBill.date
      });
      setParties((current) => current.map((item) => item._id === data.party._id ? data.party : item));
      setSelectedParty(data.party);
      setPurchaseBill({ invoiceReference: '', amount: '', date: toLocalDateInput() });
      setShowPurchaseBillModal(false);
      setSuccess('Supplier purchase bill recorded. Party payable has been updated.');
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to record supplier purchase bill.');
    } finally {
      setSaving(false);
    }
  };

  const deleteTransaction = async (txn) => {
    if (!isAdmin || !selectedParty) return;
    if (!await confirm({ title: 'Delete ledger entry?', message: 'Delete ledger entry ' + (txn.ref || txn.type) + '? The party balance will be recalculated.', confirmLabel: 'Delete entry', destructive: true })) return;
    setError('');
    try {
      const { data } = await axiosClient.delete(apiBase + '/' + selectedParty._id + '/transaction/' + txn._id);
      setParties((current) => current.map((item) => item._id === data._id ? data : item));
      setSelectedParty(data);
      setSuccess('Ledger entry deleted and balance recalculated.');
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to delete ledger entry.');
    }
  };

  const ledgerRows = useMemo(() => {
    if (!selectedParty) return [];
    return [...(selectedParty.ledger || [])]
       .filter((txn) => {
        if (!txn.date) return !from && !to;
        const dateKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(txn.date));
        return (!from || dateKey >= from) && (!to || dateKey <= to);
      })
      .sort((a, b) => new Date(a.date) - new Date(b.date));
  }, [selectedParty, from, to]);

  const supplierBills = useMemo(() => {
    if (!selectedParty) return [];
    const allocatedByBill = new Map();
    for (const entry of selectedParty.ledger || []) {
      if (entry.type !== 'Payment Sent') continue;
      for (const allocation of entry.allocations || []) {
        const key = String(allocation.billEntryId);
        allocatedByBill.set(key, Number(((allocatedByBill.get(key) || 0) + Number(allocation.amount || 0)).toFixed(2)));
      }
    }
    return (selectedParty.ledger || [])
      .filter((entry) => entry.type === 'Purchase Bill')
      .map((bill) => {
        const paid = allocatedByBill.get(String(bill._id)) || 0;
        return { ...bill, paid, outstanding: Math.max(0, Number((Number(bill.credit || 0) - paid).toFixed(2))) };
      })
      .sort((a, b) => new Date(a.date || 0) - new Date(b.date || 0));
  }, [selectedParty]);

  const balanceLabel = (balance) => Number(balance) > 0 ? 'To receive' : Number(balance) < 0 ? 'To pay' : 'Settled';

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Party Master</h1>
          <p className="mt-1 text-sm text-slate-500">Live customer and supplier records with account statements.</p>
        </div>
        {!selectedParty && <div className="flex flex-wrap gap-2">
          {isAdmin && <button onClick={() => { const next = !showArchived; setShowArchived(next); if (next) loadArchivedParties(); }} className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700">{showArchived ? 'Hide archived' : 'Archived parties'}</button>}
          <button onClick={openAdd} className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white"><UserPlus size={16} className="mr-2 inline" />Add New Party</button>
        </div>}
      </div>

      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {success && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{success}</p>}

      {selectedParty ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-white p-5">
            <div className="flex items-center gap-3">
              <button onClick={() => { setSelectedParty(null); setFrom(''); setTo(''); }} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><ArrowLeft size={20} /></button>
              <div>
                <h2 className="text-xl font-bold text-slate-900">{selectedParty.name}</h2>
                <p className="mt-1 text-sm text-slate-500"><Phone size={13} className="mr-1 inline" />{selectedParty.phone || 'No phone'} <MapPin size={13} className="ml-3 mr-1 inline" />{selectedParty.city || 'No city'} · {selectedParty.stateName || ('State code ' + (selectedParty.stateCode || 'not set'))} · {selectedParty.type}</p>{selectedParty.gstin && <p className="mt-1 text-xs text-slate-500">GSTIN: {selectedParty.gstin} · {selectedParty.registrationStatus || 'Status not verified'}</p>}{selectedParty.registeredAddress && <p className="mt-1 max-w-2xl text-xs text-slate-500">{selectedParty.registeredAddress}{selectedParty.pincode ? ' – ' + selectedParty.pincode : ''}</p>}
              </div>
            </div>
            <div className="flex items-center gap-4">
              <button onClick={() => openEdit(selectedParty)} className="rounded-lg border border-blue-200 px-3 py-2 text-sm font-semibold text-blue-700">Edit party details</button>
              <div className="text-right">
              <p className="text-xs uppercase text-slate-500">Current outstanding</p>
              <p className="text-2xl font-bold text-slate-900">{money(selectedParty.balance)}</p>
              <p className="text-xs text-slate-500">{balanceLabel(selectedParty.balance)}</p>
              </div>
            </div>
          </div>
          <section className="rounded-2xl border bg-white p-5">
            <div className="mb-3 flex items-center justify-between"><h3 className="font-semibold text-slate-900">Party registration & contact details</h3><span className="text-xs text-slate-500">{selectedParty.registrationStatus || (selectedParty.gstin ? 'Status not verified' : 'GST details not entered')}</span></div>
            <div className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div><p className="text-xs text-slate-500">GSTIN</p><p className="font-medium">{selectedParty.gstin || 'Not entered'}</p></div>
              <div><p className="text-xs text-slate-500">Legal name</p><p className="font-medium">{selectedParty.legalName || 'Not entered'}</p></div>
              <div><p className="text-xs text-slate-500">Trade name</p><p className="font-medium">{selectedParty.tradeName || 'Not entered'}</p></div>
              <div><p className="text-xs text-slate-500">Email</p><p className="font-medium">{selectedParty.email || 'Not entered'}</p></div>
              <div><p className="text-xs text-slate-500">Phone</p><p className="font-medium">{selectedParty.phone || 'Not entered'}</p></div>
              <div><p className="text-xs text-slate-500">State / GST state code</p><p className="font-medium">{selectedParty.stateName || 'State not entered'} {selectedParty.stateCode ? '(' + selectedParty.stateCode + ')' : ''}</p></div>
              <div className="sm:col-span-2 lg:col-span-3"><p className="text-xs text-slate-500">Registered address</p><p className="whitespace-pre-line font-medium">{[selectedParty.registeredAddress, selectedParty.city, selectedParty.stateName, selectedParty.pincode].filter(Boolean).join(', ') || 'Not entered'}</p></div>
            </div>
          </section>
          {(selectedParty.bankIfsc || selectedParty.bankAccountNumberLast4) && <section className="rounded-2xl border bg-white p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-semibold text-slate-900">Supplier bank details</h3>
              <span className={selectedParty.bankVerificationStatus === 'verified' ? 'rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700' : 'rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700'}>
                {selectedParty.bankVerificationStatus === 'verified' ? 'IRIS verified' : selectedParty.bankVerificationStatus === 'failed' ? 'Verification failed' : 'Not verified'}
              </span>
            </div>
            <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div><p className="text-xs text-slate-500">Account holder</p><p className="font-medium">{selectedParty.bankAccountHolderName || selectedParty.bankVerifiedAccountName || 'Not entered'}</p></div>
              <div><p className="text-xs text-slate-500">Account number</p><p className="font-medium">{revealedBankDetails?.partyId === selectedParty._id ? revealedBankDetails.accountNumber : '••••' + (selectedParty.bankAccountNumberLast4 || '----')}</p></div>
              <div><p className="text-xs text-slate-500">IFSC</p><p className="font-medium">{selectedParty.bankIfsc || 'Not entered'}</p></div>
              <div><p className="text-xs text-slate-500">Bank</p><p className="font-medium">{selectedParty.bankName || 'Not entered'}</p></div>
              <div><p className="text-xs text-slate-500">Branch</p><p className="font-medium">{selectedParty.bankBranch || 'Not entered'}</p></div>
              <div><p className="text-xs text-slate-500">Verified account name</p><p className="font-medium">{selectedParty.bankVerifiedAccountName || 'Not available'}</p></div>
            </div>
            {selectedParty.bankVerificationMessage && <p className="mt-3 text-xs text-slate-500">{selectedParty.bankVerificationMessage}</p>}
            {isAdmin && <button type="button" disabled={revealingBankDetails} onClick={() => revealBankDetails(selectedParty)} className="mt-3 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50">{revealingBankDetails ? 'Loading account…' : revealedBankDetails?.partyId === selectedParty._id ? 'Refresh full account number' : 'Reveal full account number'}</button>}
          </section>}

          {['Supplier', 'Both'].includes(selectedParty.type) && <section className="overflow-hidden rounded-2xl border bg-white">
            <div className="border-b bg-slate-50 p-4"><h3 className="font-semibold text-slate-900">Supplier bill-wise outstanding</h3><p className="mt-1 text-xs text-slate-500">Payments recorded after this update are allocated to the oldest open bills first. Historical payments remain unallocated until reviewed.</p></div>
            <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Bill date</th><th className="px-4 py-3">Supplier bill</th><th className="px-4 py-3 text-right">Bill amount</th><th className="px-4 py-3 text-right">Allocated</th><th className="px-4 py-3 text-right">Outstanding</th></tr></thead>
              <tbody className="divide-y">{supplierBills.map((bill) => <tr key={bill._id}><td className="px-4 py-3">{bill.date ? new Date(bill.date).toLocaleDateString('en-IN') : '—'}</td><td className="px-4 py-3 font-medium">{bill.ref || '—'}</td><td className="px-4 py-3 text-right">{money(bill.credit)}</td><td className="px-4 py-3 text-right">{money(bill.paid)}</td><td className="px-4 py-3 text-right font-semibold">{money(bill.outstanding)}</td></tr>)}
              {!supplierBills.length && <tr><td colSpan="5" className="p-6 text-center text-slate-500">No supplier purchase bills recorded yet.</td></tr>}</tbody>
            </table></div>
          </section>}

          <div className="overflow-hidden rounded-2xl border bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-slate-50 p-4">
              <h3 className="font-semibold text-slate-900"><Receipt size={17} className="mr-2 inline" />Account Statement</h3>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => { setPaymentDirection('in'); setShowPaymentModal(true); }} className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700"><ArrowDownRight size={15} className="mr-1 inline" />Payment In</button>
                <button onClick={() => { setPaymentDirection('out'); setShowPaymentModal(true); }} className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700"><ArrowUpRight size={15} className="mr-1 inline" />Payment Out</button>
                {['Supplier', 'Both'].includes(selectedParty.type) && <button onClick={() => { setPurchaseBill({ invoiceReference: '', amount: '', date: toLocalDateInput() }); setShowPurchaseBillModal(true); }} className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-700"><Receipt size={15} className="mr-1 inline" />Purchase Bill</button>}
              </div>
            </div>
            <div className="border-b border-slate-100 p-4"><DateRangeFilter from={from} to={to} onFromChange={setFrom} onToChange={setTo} onApply={() => {}} onReset={() => { setFrom(''); setTo(''); }} label="Account statement date range" /></div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead className="border-b text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Date</th><th className="px-4 py-3">Particulars</th><th className="px-4 py-3">Reference</th><th className="px-4 py-3 text-right">Debit</th><th className="px-4 py-3 text-right">Credit</th><th className="px-4 py-3 text-right">Balance</th><th className="px-4 py-3"> </th></tr></thead>
                <tbody className="divide-y">
                  {ledgerRows.map((txn) => <tr key={txn._id}>
                    <td className="px-4 py-3">{txn.date ? new Date(txn.date).toLocaleDateString('en-IN') : '—'}</td>
                    <td className="px-4 py-3 font-medium">{txn.type}</td>
                    <td className="px-4 py-3 text-slate-500">{txn.ref || '—'}{(txn.allocations || []).length > 0 && <p className="mt-1 text-xs text-emerald-700">Applied to: {(txn.allocations || []).map((allocation) => { const bill = (selectedParty.ledger || []).find((entry) => String(entry._id) === String(allocation.billEntryId)); return (bill?.ref || 'Purchase Bill') + ' (' + money(allocation.amount) + ')'; }).join(', ')}</p>}</td>
                    <td className="px-4 py-3 text-right">{txn.debit ? money(txn.debit) : '—'}</td>
                    <td className="px-4 py-3 text-right">{txn.credit ? money(txn.credit) : '—'}</td>
                    <td className="px-4 py-3 text-right font-semibold">{money(txn.balance)}</td>
                    <td className="px-4 py-3 text-right">{isAdmin && txn.type !== 'Opening Balance' && <button onClick={() => deleteTransaction(txn)} title="Delete ledger entry" className="text-slate-400 hover:text-red-600"><Trash2 size={15} /></button>}</td>
                  </tr>)}
                  {!ledgerRows.length && <tr><td colSpan="7" className="p-8 text-center text-slate-500">No ledger entries for this period.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border bg-white">
          <div className="flex flex-wrap gap-3 border-b bg-slate-50 p-4">
            <div className="relative min-w-[220px] flex-1"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search party name..." className="w-full rounded-lg border bg-white py-2 pl-9 pr-3 text-sm" /></div>
            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="rounded-lg border bg-white px-3 py-2 text-sm"><option>All</option><option>Customer</option><option>Supplier</option><option>Job Worker</option></select>
            <button onClick={loadParties} className="rounded-lg border bg-white px-3 py-2 text-sm">Refresh</button>
          </div>
          {loading ? <p className="p-8 text-center text-sm text-slate-500">Loading parties...</p> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead className="border-b text-xs uppercase text-slate-500"><tr><th className="px-5 py-4">Party</th><th className="px-5 py-4">Contact</th><th className="px-5 py-4">Type</th><th className="px-5 py-4 text-right">Balance</th><th className="px-5 py-4 text-right">Actions</th></tr></thead>
                <tbody className="divide-y">
                  {filteredParties.map((party) => <tr key={party._id} onClick={() => setSelectedParty(party)} className="cursor-pointer hover:bg-slate-50">
                    <td className="px-5 py-4"><p className="font-semibold text-slate-900">{party.name}</p><p className="text-xs text-slate-500">{party.tradeName || party.legalName || party.city || '—'}</p>{party.gstin && <p className="mt-1 text-xs text-slate-500">GSTIN: {party.gstin}</p>}</td>
                    <td className="px-5 py-4">{party.phone || '—'}{party.email && <p className="mt-1 text-xs text-slate-500">{party.email}</p>}</td>
                    <td className="px-5 py-4">{party.type}</td>
                    <td className="px-5 py-4 text-right font-semibold">{money(party.balance)} <span className="block text-xs font-normal text-slate-500">{balanceLabel(party.balance)}</span></td>
                    <td className="px-5 py-4 text-right" onClick={(e) => e.stopPropagation()}>
                      <button onClick={() => openEdit(party)} className="mr-3 text-sm font-medium text-blue-700">Edit</button>
                      {isAdmin && <button disabled={saving} onClick={() => deleteParty(party)} className="text-sm font-medium text-red-600 disabled:opacity-50" >{saving ? 'Archiving…' : 'Archive'}</button>}
                    </td>
                  </tr>)}
                  {!filteredParties.length && <tr><td colSpan="5" className="p-8 text-center text-slate-500">No party records found. Add your first customer or supplier.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {!selectedParty && isAdmin && showArchived && <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold text-slate-900">Archived parties</h2><button onClick={loadArchivedParties} className="text-sm text-blue-700">Refresh</button></div>
        {archivedParties.length ? <div className="divide-y">{archivedParties.map((party) => <div key={party._id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div><p className="font-medium text-slate-900">{party.name}</p><p className="text-xs text-slate-500">{party.type} · Balance {money(party.balance)} · {party.ledger?.length || 0} retained ledger entries</p></div>
          <button disabled={saving} onClick={() => restoreParty(party)} className="rounded-lg border border-blue-200 px-3 py-2 text-sm font-semibold text-blue-700 disabled:opacity-50">Restore</button>
        </div>)}</div> : <p className="text-sm text-slate-500">No archived parties.</p>}
      </section>}

      {showPartyModal && createPortal(<div
        className="fixed inset-0 z-[1000] flex items-center justify-center overflow-y-auto bg-slate-950/55 p-3 backdrop-blur-sm sm:p-6"
        role="presentation"
        onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setShowPartyModal(false); }}
      >
        <form
          onSubmit={saveParty}
          role="dialog"
          aria-modal="true"
          aria-labelledby="party-modal-title"
          className="my-auto flex max-h-[min(92dvh,900px)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          onMouseDown={(event) => event.stopPropagation()}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-5 py-4 sm:px-6">
            <div>
              <h2 id="party-modal-title" className="text-lg font-bold text-slate-900">{editingParty ? 'Edit party details' : 'Create party'}</h2>
              <p className="mt-0.5 text-xs text-slate-500">Customer and supplier master details</p>
            </div>
            <button type="button" aria-label="Close party form" onClick={() => setShowPartyModal(false)} className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"><X size={19} /></button>
          </div>
          <div className="erp-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
          <label className="block text-sm">Firm / display name<input required minLength="2" value={partyForm.name} onChange={(e) => setPartyForm({ ...partyForm, name: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm">Type<select value={partyForm.type} onChange={(e) => setPartyForm({ ...partyForm, type: e.target.value, isJobWorker: e.target.value === 'Job Worker' ? true : partyForm.isJobWorker })} className="mt-1 w-full rounded-lg border bg-white px-3 py-2"><option>Customer</option><option>Supplier</option><option>Both</option><option>Job Worker</option></select></label>
            <label className="block text-sm">Phone<input value={partyForm.phone} onChange={(e) => setPartyForm({ ...partyForm, phone: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
          </div>
          <label className="flex items-start gap-2 rounded-lg border border-blue-100 bg-blue-50/50 p-3 text-sm text-slate-700">
            <input type="checkbox" checked={partyForm.isJobWorker} onChange={(e) => setPartyForm({ ...partyForm, isJobWorker: e.target.checked })} className="mt-0.5 rounded border-slate-300"/>
            <span><strong className="block">Also mark as job-worker / processor</strong><span className="text-xs text-slate-500">Use this for printers and outside processors. A party can be a supplier and a job-worker at the same time.</span></span>
          </label>
          <label className="block text-sm">GSTIN<div className="mt-1 flex gap-2"><input maxLength="15" value={partyForm.gstin} onChange={(e) => setPartyForm({ ...partyForm, gstin: e.target.value.toUpperCase() })} placeholder="15-character GSTIN" className="w-full rounded-lg border px-3 py-2 uppercase" /><button type="button" onClick={lookupGstin} disabled={gstinLoading || !partyForm.gstin} className="shrink-0 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-700 disabled:opacity-50">{gstinLoading ? 'Fetching…' : 'Fetch GST details'}</button></div></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm">Legal name<input value={partyForm.legalName} onChange={(e) => setPartyForm({ ...partyForm, legalName: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
            <label className="block text-sm">Trade name<input value={partyForm.tradeName} onChange={(e) => setPartyForm({ ...partyForm, tradeName: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
          </div>
          <label className="block text-sm">Registered address<textarea rows="2" value={partyForm.registeredAddress} onChange={(e) => setPartyForm({ ...partyForm, registeredAddress: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm">Email<input type="email" value={partyForm.email} onChange={(e) => setPartyForm({ ...partyForm, email: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
            <label className="block text-sm">PIN code<input maxLength="6" value={partyForm.pincode} onChange={(e) => setPartyForm({ ...partyForm, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
            <label className="block text-sm">City / District<input value={partyForm.city} onChange={(e) => setPartyForm({ ...partyForm, city: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
            <label className="block text-sm">State<input value={partyForm.stateName} onChange={(e) => setPartyForm({ ...partyForm, stateName: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
            <label className="block text-sm">GST state code<input inputMode="numeric" pattern="[0-9]{2}" maxLength="2" placeholder="e.g. 23" value={partyForm.stateCode} onChange={(e) => setPartyForm({ ...partyForm, stateCode: e.target.value.replace(/\D/g, '').slice(0, 2) })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
            <label className="block text-sm">GST registration status<input value={partyForm.registrationStatus} onChange={(e) => setPartyForm({ ...partyForm, registrationStatus: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
            {!editingParty && <label className="block text-sm">Opening balance (₹)<input type="number" step="0.01" required value={partyForm.openingBalance} onChange={(e) => setPartyForm({ ...partyForm, openingBalance: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /><span className="text-xs text-slate-500">Negative = payable; positive = receivable.</span></label>}
          </div>
          <section className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h3 className="text-sm font-semibold text-slate-900">Supplier bank details</h3><p className="mt-0.5 text-xs text-slate-500">Verify the account through IRIS Peridot. Account numbers are encrypted in the ERP database.</p></div>
              <span className={partyForm.bankVerificationStatus === 'verified' ? 'rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-700' : 'rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-700'}>{partyForm.bankVerificationStatus === 'verified' ? 'Verified' : partyForm.bankVerificationStatus === 'failed' ? 'Not verified' : 'Pending verification'}</span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-sm">Account holder name<input value={partyForm.bankAccountHolderName} onChange={(e) => updateBankField('bankAccountHolderName', e.target.value)} className="mt-1 w-full rounded-lg border bg-white px-3 py-2" /></label>
              <label className="block text-sm">Bank name<input value={partyForm.bankName} onChange={(e) => updateBankField('bankName', e.target.value)} className="mt-1 w-full rounded-lg border bg-white px-3 py-2" /></label>
              <label className="block text-sm">Account number<input inputMode="numeric" autoComplete="off" value={partyForm.bankAccountNumber} onChange={(e) => updateBankField('bankAccountNumber', e.target.value.replace(/[^0-9]/g, '').slice(0, 24))} placeholder={editingParty?.bankAccountNumberLast4 ? 'Saved account ••••' + editingParty.bankAccountNumberLast4 + ' — leave blank to keep' : 'Enter account number'} className="mt-1 w-full rounded-lg border bg-white px-3 py-2" /></label>
              <label className="block text-sm">IFSC<input maxLength="11" value={partyForm.bankIfsc} onChange={(e) => updateBankField('bankIfsc', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11))} placeholder="e.g. HDFC0001234" className="mt-1 w-full rounded-lg border bg-white px-3 py-2 uppercase" /></label>
              <label className="block text-sm">Branch<input value={partyForm.bankBranch} onChange={(e) => updateBankField('bankBranch', e.target.value)} className="mt-1 w-full rounded-lg border bg-white px-3 py-2" /></label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500">For an existing party, leave the account number blank to retain the saved encrypted value.</p>
              <button type="button" onClick={verifyBankAccount} disabled={bankVerificationLoading || saving || !partyForm.bankAccountNumber || !partyForm.bankIfsc} className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 disabled:opacity-50">{bankVerificationLoading ? 'Verifying with IRIS…' : 'Verify bank account'}</button>
            </div>
            {partyForm.bankVerificationStatus === 'failed' && <p className="text-xs text-amber-700">IRIS did not confirm the account. You can still save it as unverified and review it later.</p>}
          </section>
          {editingParty && <p className="text-xs text-slate-500">Opening balance is immutable after creation. Use a separately audited adjustment process for corrections.</p>}
          </div>
          <div className="flex shrink-0 justify-end gap-2 border-t border-slate-100 bg-white px-5 py-4 sm:px-6">
            <button type="button" onClick={() => setShowPartyModal(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50">Cancel</button>
            <button disabled={saving || gstinLoading || bankVerificationLoading} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50">{saving ? 'Saving...' : 'Save party'}</button>
          </div>
        </form>
      </div>, document.body)}

      {showPaymentModal && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={() => setShowPaymentModal(false)}>
        <form onSubmit={recordPayment} onClick={(e) => e.stopPropagation()} className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
          <div className="flex items-center justify-between"><h2 className="text-lg font-bold">{paymentDirection === 'in' ? 'Record payment received' : 'Record payment sent'}</h2><button type="button" onClick={() => setShowPaymentModal(false)}><X size={19} /></button></div>
          <label className="block text-sm">Payment date<input type="date" required value={payment.date} onChange={(e) => setPayment({ ...payment, date: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
          <label className="block text-sm">Amount (₹)<input type="number" min="0.01" step="0.01" required value={payment.amount} onChange={(e) => setPayment({ ...payment, amount: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
          <div className="grid grid-cols-2 gap-3"><label className="block text-sm">Mode<select value={payment.mode} onChange={(e) => setPayment({ ...payment, mode: e.target.value })} className="mt-1 w-full rounded-lg border bg-white px-3 py-2"><option>NEFT</option><option>RTGS</option><option>UPI</option><option>Cash</option><option>Cheque</option></select></label><label className="block text-sm">UTR / Reference<input value={payment.ref} onChange={(e) => setPayment({ ...payment, ref: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label></div>
          {paymentDirection === 'out' && <p className="rounded-lg bg-blue-50 p-3 text-xs text-blue-800">Supplier payments are automatically applied to the oldest outstanding Purchase Bills first. Any excess is retained as an unallocated supplier advance.</p>}
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setShowPaymentModal(false)} className="rounded-lg border px-4 py-2 text-sm">Cancel</button><button disabled={saving} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? 'Saving...' : 'Post payment'}</button></div>
        </form>
      </div>}
      {showPurchaseBillModal && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={() => setShowPurchaseBillModal(false)}>
        <form onSubmit={recordPurchaseBill} onClick={(e) => e.stopPropagation()} className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
          <div className="flex items-center justify-between"><h2 className="text-lg font-bold">Record supplier purchase bill</h2><button type="button" onClick={() => setShowPurchaseBillModal(false)}><X size={19} /></button></div>
          <label className="block text-sm">Supplier invoice number<input required maxLength="120" value={purchaseBill.invoiceReference} onChange={(e) => setPurchaseBill({ ...purchaseBill, invoiceReference: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
          <label className="block text-sm">Bill date<input type="date" required value={purchaseBill.date} onChange={(e) => setPurchaseBill({ ...purchaseBill, date: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
          <label className="block text-sm">Total payable amount (₹)<input type="number" min="0.01" step="0.01" required value={purchaseBill.amount} onChange={(e) => setPurchaseBill({ ...purchaseBill, amount: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
          <p className="text-xs text-slate-500">Enter the supplier invoice's final payable amount, including applicable GST and charges. This records the liability only; stock must still be received separately through Stock Inward.</p>
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setShowPurchaseBillModal(false)} className="rounded-lg border px-4 py-2 text-sm">Cancel</button><button disabled={saving} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? 'Saving...' : 'Post purchase bill'}</button></div>
        </form>
      </div>}
    </div>
  );
}
