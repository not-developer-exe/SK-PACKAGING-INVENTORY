import React, { useMemo, useState, useEffect } from "react";
import { Search, CalendarDays, Loader2 } from "lucide-react";
import { inventoryService } from "../../services/inventoryService";

export default function ReelStockPage() {
  const [reels, setReels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [quality, setQuality] = useState("All qualities");
  const [stockFilter, setStockFilter] = useState("all");

  useEffect(() => {
    const fetchStock = async () => {
      try {
        setLoading(true);
        const stockData = await inventoryService.getReelStock();
        setReels(stockData);
      } catch (error) {
        console.error("Failed to load reel stock:", error);
      } finally {
        setLoading(false);
      }
    };
    fetchStock();
  }, []);

  const totalReels = reels.reduce((total, item) => total + Number(item.reels || 0), 0);
  const totalWeight = reels.reduce((total, item) => total + Number(item.weight || 0), 0);
  const lowStockCount = reels.filter((item) => Number(item.reels) <= 3).length;

  const filteredReels = useMemo(() => {
    const terms = search.trim().toLowerCase().split(/\\s+/).filter(Boolean);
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
    </div>
  );
}