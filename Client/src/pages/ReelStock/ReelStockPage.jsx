import React, { useMemo, useState, useEffect } from "react";
import { Search, CalendarDays, Loader2, Pencil, X, Scale } from "lucide-react";
import { inventoryService } from "../../services/inventoryService";
import PortalDialog from "../../components/PortalDialog";

export default function ReelStockPage() {
  const [reels, setReels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [quality, setQuality] = useState("All qualities");
  const [stockFilter, setStockFilter] = useState("all");
  const [physicalReels, setPhysicalReels] = useState([]);
  const [reelSearch, setReelSearch] = useState("");
  const [editingReel, setEditingReel] = useState(null);
  const [correctedWeight, setCorrectedWeight] = useState("");
  const [correctionReason, setCorrectionReason] = useState("Correcting older reel's received weight after physical verification");
  const [correctionBusy, setCorrectionBusy] = useState(false);
  const [correctionError, setCorrectionError] = useState("");
  const [notice, setNotice] = useState("");

  const loadStock = async () => {
    setLoading(true);
    try {
      const [stockData, physicalData] = await Promise.all([
        inventoryService.getReelStock(),
        inventoryService.getPhysicalReels()
      ]);
      setReels(stockData || []);
      setPhysicalReels(physicalData || []);
    } catch (error) {
      console.error("Failed to load reel stock:", error);
    } finally {
      setLoading(false);
    }
  };

  const openWeightEditor = (reel) => {
    setEditingReel(reel);
    setCorrectedWeight(getWeight(reel.originalWeightKg).toFixed(3));
    setCorrectionReason("Correcting older reel's received weight after physical verification");
    setCorrectionError("");
  };

  const submitWeightCorrection = async (event) => {
    event.preventDefault();
    if (!editingReel || correctionBusy) return;
    const target = Number(correctedWeight);
    if (!Number.isFinite(target) || target <= 0) {
      setCorrectionError("Enter a valid original received weight greater than zero.");
      return;
    }
    if (correctionReason.trim().length < 5) {
      setCorrectionError("Enter a reason of at least 5 characters.");
      return;
    }
    setCorrectionBusy(true);
    setCorrectionError("");
    setNotice("");
    try {
      const result = await inventoryService.correctReelOriginalWeight(editingReel._id, {
        newOriginalWeightKg: target,
        reason: correctionReason.trim()
      });
      setNotice(result.message || "Reel weight corrected successfully.");
      setEditingReel(null);
      await loadStock();
    } catch (error) {
      setCorrectionError(error.response?.data?.message || error.message || "Unable to correct this reel weight.");
    } finally {
      setCorrectionBusy(false);
    }
  };

  const getWeight = (value) => Number(value?.$numberDecimal ?? value?.toString?.() ?? value ?? 0);
  const getReceivedDate = (reel) => reel.inwardReceiptId?.receiptDate || reel.openingStockAdjustmentId?.adjustmentDate || reel.createdAt;
  const filteredPhysicalReels = useMemo(() => {
    const term = reelSearch.trim().toLowerCase();
    if (!term) return physicalReels;
    return physicalReels.filter((reel) => [
      reel.reelCode, reel.reelWidthInches, reel.bf, reel.gsm, reel.quality,
      reel.supplierId?.name, reel.stockLocationLabel, reel.weightSource
    ].join(" ").toLowerCase().includes(term));
  }, [physicalReels, reelSearch]);

  useEffect(() => { loadStock(); }, []);

  const totalReels = reels.reduce((total, item) => total + Number(item.reels || 0), 0);
  const totalWeight = reels.reduce((total, item) => total + Number(item.weight || 0), 0);
  const lowStockCount = reels.filter((item) => Number(item.reels) <= 3).length;

  const filteredReels = useMemo(() => {
    const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return reels.filter((item) => {
      const matchesQuality = quality === "All qualities" || item.quality === quality;
      const lowStock = Number(item.reels || 0) <= 3;
      const estimated = item.weightSource === "estimated";
      const searchableText = [
        item.id, item.width, item.bf, item.gsm, item.quality,
        item.quality === "GY" ? "golden yellow" : "natural",
        lowStock ? "low stock" : "in stock",
        estimated ? "estimated approximate" : "verified",
        item.reels, item.weight
      ].join(" ").toLowerCase();
      const matchesSearch = terms.every(term => searchableText.includes(term));
      const matchesStock = stockFilter === "all" ||
        (stockFilter === "low" && lowStock) ||
        (stockFilter === "estimated" && estimated);
      return matchesQuality && matchesSearch && matchesStock;
    });
  }, [reels, search, quality, stockFilter]);

  const qualityFilters = [
    { label: "All", value: "All qualities" },
    { label: "Natural", value: "Natural" },
    { label: "Golden Yellow (GY)", value: "GY" },
  ];

  if (loading) return <div className="flex h-64 items-center justify-center rounded-2xl border border-slate-200 bg-white"><Loader2 className="animate-spin text-blue-600" size={32} /></div>;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5"><p className="text-sm font-medium text-slate-500">Total specifications</p><p className="mt-2 text-2xl font-bold text-slate-900">{reels.length}</p></div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5"><p className="text-sm font-medium text-slate-500">Reels available</p><p className="mt-2 text-2xl font-bold text-slate-900">{totalReels.toLocaleString("en-IN")}</p></div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5"><p className="text-sm font-medium text-slate-500">Paper weight on hand</p><p className="mt-2 text-2xl font-bold text-slate-900">{totalWeight.toLocaleString("en-IN", { maximumFractionDigits: 2 })} <span className="text-base text-slate-500">kg</span></p></div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5"><p className="text-sm font-medium text-slate-500">Low-stock items</p><p className="mt-2 text-2xl font-bold text-amber-700">{lowStockCount}</p></div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="space-y-3 border-b border-slate-100 p-4">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search any combination: 36 BF 18 GSM 140, GY, Natural, reel count…" className="w-full rounded-xl border border-slate-200 py-2.5 pl-10 pr-3 text-sm outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100" />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {qualityFilters.map((option) => (
              <button type="button" key={option.value} onClick={() => setQuality(option.value)} className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${quality === option.value ? "border-blue-700 bg-blue-700 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-blue-50"}`}>{option.label}</button>
            ))}
            <span className="mx-1 hidden h-5 border-l border-slate-200 sm:inline" />
            {[
              { label: "All stock", value: "all" },
              { label: "Low stock (≤3)", value: "low" },
              { label: "Estimated weight", value: "estimated" }
            ].map(option => (
              <button type="button" key={option.value} onClick={() => setStockFilter(option.value)} className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${stockFilter === option.value ? "border-slate-800 bg-slate-800 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>{option.label}</button>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>Showing <strong className="text-slate-700">{filteredReels.length}</strong> of {reels.length} specifications</span>
            {(search || quality !== "All qualities" || stockFilter !== "all") && (
              <button type="button" onClick={() => { setSearch(""); setQuality("All qualities"); setStockFilter("all"); }} className="font-semibold text-blue-700 hover:text-blue-900">Clear filters</button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1050px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold">Specification</th><th className="px-5 py-3 font-semibold">BF</th><th className="px-5 py-3 font-semibold">GSM</th><th className="px-5 py-3 font-semibold">Quality</th><th className="px-5 py-3 text-right font-semibold">Reels</th><th className="px-5 py-3 text-right font-semibold">Weight (kg)</th><th className="px-5 py-3 font-semibold">Weight basis</th><th className="px-5 py-3 font-semibold">Last Received</th><th className="px-5 py-3 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredReels.map((item) => (
                <tr key={item.id} className="transition hover:bg-slate-50">
                  <td className="whitespace-nowrap px-5 py-4 font-medium text-slate-900">{item.width} inch</td>
                  <td className="px-5 py-4 text-slate-700">{item.bf}</td><td className="px-5 py-4 text-slate-700">{item.gsm}</td>
                  <td className="px-5 py-4"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${item.quality === "GY" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700"}`}>{item.quality}</span></td>
                  <td className="px-5 py-4 text-right tabular-nums text-slate-700">{item.reels}</td>
                  <td className="px-5 py-4 text-right tabular-nums text-slate-700">{item.weight.toLocaleString("en-IN", { maximumFractionDigits: 2 })}</td>
                  <td className="px-5 py-4"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${item.weightSource === "estimated" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>{item.weightSource === "estimated" ? "Estimated" : "Verified"}</span></td>
                  <td className="whitespace-nowrap px-5 py-4 text-slate-700"><span className="inline-flex items-center gap-2"><CalendarDays size={14} className="text-slate-400" />{new Date(item.dateAdded).toLocaleDateString("en-IN")}</span></td>
                  <td className="px-5 py-4"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${item.reels <= 3 ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>{item.reels <= 3 ? "Low stock" : "In stock"}</span></td>
                </tr>
              ))}
              {filteredReels.length === 0 && (<tr><td colSpan={9} className="px-5 py-12 text-center text-slate-500">No reel specifications match this search. Try fewer terms or clear the filters.</td></tr>)}
            </tbody>
          </table>
        </div>
      </div>

      {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div><h2 className="font-semibold text-slate-900">Individual reels</h2><p className="mt-1 text-xs text-slate-500">Correct the original received weight of an older reel without changing its recorded consumption.</p></div>
          <div className="relative w-full sm:max-w-sm"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={reelSearch} onChange={(event) => setReelSearch(event.target.value)} placeholder="Search reel ID, BF, GSM, supplier…" className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-400" /></div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1050px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Reel ID</th><th className="px-4 py-3">Specification</th><th className="px-4 py-3 text-right">Original kg</th><th className="px-4 py-3 text-right">Remaining kg</th><th className="px-4 py-3">Supplier / location</th><th className="px-4 py-3">Received</th><th className="px-4 py-3">Weight basis</th><th className="px-4 py-3 text-right">Action</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {filteredPhysicalReels.map((reel) => (
                <tr key={reel._id} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap px-4 py-3 font-semibold text-slate-900">{reel.reelCode}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600">{reel.reelWidthInches}" · BF {reel.bf} · {reel.gsm} GSM · {reel.quality}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{getWeight(reel.originalWeightKg).toFixed(3)}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">{getWeight(reel.remainingWeightKg).toFixed(3)}</td>
                  <td className="px-4 py-3 text-slate-600">{reel.supplierId?.name || "Opening stock"}<div className="text-xs text-slate-400">{reel.stockLocationLabel || "SK Godown"}</div></td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600">{new Date(getReceivedDate(reel)).toLocaleDateString("en-IN")}</td>
                  <td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-xs font-medium ${reel.weightSource === "estimated" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>{reel.weightSource === "estimated" ? "Estimated" : "Verified"}</span></td>
                  <td className="px-4 py-3 text-right"><button type="button" onClick={() => openWeightEditor(reel)} className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"><Pencil size={13} /> Edit weight</button></td>
                </tr>
              ))}
              {!filteredPhysicalReels.length && <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-500">No active reels match this search.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">Only active reels are editable. Consumed reels and supplier inward bills remain unchanged.</div>
      </section>

      {editingReel && (
        <PortalDialog
          onClose={() => setEditingReel(null)}
          preventClose={correctionBusy}
          labelledBy="reel-weight-dialog-title"
          describedBy="reel-weight-dialog-description"
          panelClassName="max-w-lg"
        >
          <form onSubmit={submitWeightCorrection} className="min-h-0 space-y-4 overflow-y-auto p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-blue-700">
                  <Scale size={17} />
                  <span className="text-xs font-semibold uppercase tracking-wide">Reel weight correction</span>
                </div>
                <h3 id="reel-weight-dialog-title" className="mt-1 text-xl font-bold text-slate-900">{editingReel.reelCode}</h3>
                <p id="reel-weight-dialog-description" className="mt-1 text-sm text-slate-500">
                  {editingReel.reelWidthInches}" · BF {editingReel.bf} · {editingReel.gsm} GSM · {editingReel.quality}
                </p>
              </div>
              <button type="button" onClick={() => setEditingReel(null)} disabled={correctionBusy} aria-label="Close weight correction" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 disabled:opacity-50">
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 text-sm">
              <div>
                <p className="text-xs text-slate-500">Current original</p>
                <p className="mt-1 font-semibold tabular-nums">{getWeight(editingReel.originalWeightKg).toFixed(3)} kg</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Current remaining</p>
                <p className="mt-1 font-semibold tabular-nums">{getWeight(editingReel.remainingWeightKg).toFixed(3)} kg</p>
              </div>
            </div>

            <label className="block text-sm font-medium text-slate-700">
              Correct original received weight (kg)
              <input
                type="number"
                required
                min="0.001"
                step="0.001"
                value={correctedWeight}
                onChange={(event) => setCorrectedWeight(event.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-lg font-semibold tabular-nums outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </label>

            <div className="rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs leading-5 text-blue-900">
              <strong>Stock impact:</strong> The difference is added to or deducted from remaining stock as well. Already-recorded consumption is preserved. This correction marks the weight as verified.
            </div>

            <label className="block text-sm font-medium text-slate-700">
              Reason for correction
              <textarea
                required
                minLength={5}
                maxLength={500}
                rows={2}
                value={correctionReason}
                onChange={(event) => setCorrectionReason(event.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500"
              />
            </label>

            {correctionError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{correctionError}</p>}

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                disabled={correctionBusy}
                onClick={() => setEditingReel(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={correctionBusy}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {correctionBusy && <Loader2 size={15} className="animate-spin" />}
                {correctionBusy ? "Saving..." : "Save correction"}
              </button>
            </div>
          </form>
        </PortalDialog>
      )}}
    </div>
  );
}