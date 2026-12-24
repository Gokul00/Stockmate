import { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { Download, Printer } from 'lucide-react';
import type { ProductRecord, StoreRole } from '../types.ts';
import { daysAgoISO, downloadCsv, formatINR, formatINR2, monthStartISO, reasonLabel, todayISO } from '../lib/format.ts';
import { authFetch } from '../lib/firebase.ts';

type ReportType =
  | 'summary'
  | 'expiry'
  | 'velocity'
  | 'margin'
  | 'supplier_aging'
  | 'damage'
  | 'gst'
  | 'shifts';

const REPORT_TABS: { id: ReportType; label: string; roles: StoreRole[] }[] = [
  { id: 'summary', label: 'Daily / Monthly Summary', roles: ['OWNER', 'MANAGER'] },
  { id: 'expiry', label: 'Stock & Expiry Aging', roles: ['OWNER', 'MANAGER', 'STOREKEEPER'] },
  { id: 'velocity', label: 'Velocity & Reorder', roles: ['OWNER', 'MANAGER', 'STOREKEEPER'] },
  { id: 'margin', label: 'Item / Brand Margin', roles: ['OWNER', 'MANAGER'] },
  { id: 'supplier_aging', label: 'Supplier Aging', roles: ['OWNER', 'MANAGER'] },
  { id: 'damage', label: 'Damage & Meltage', roles: ['OWNER', 'MANAGER'] },
  { id: 'gst', label: 'GST Tax Summary', roles: ['OWNER', 'MANAGER'] },
  { id: 'shifts', label: 'Cash Shift History', roles: ['OWNER', 'MANAGER', 'CASHIER'] },
];

interface ReportsViewProps {
  products: ProductRecord[];
  role?: StoreRole;
  onQuickCreatePo: (productIds: number[]) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export function ReportsView({ products, role = 'OWNER', onQuickCreatePo, onToast }: ReportsViewProps) {
  const allowedTabs = REPORT_TABS.filter((rt) => rt.roles.includes(role));
  const [reportType, setReportType] = useState<ReportType>(allowedTabs[0]?.id ?? 'expiry');
  const [period, setPeriod] = useState<'daily' | 'monthly'>('daily');
  const [fromDate, setFromDate] = useState(daysAgoISO(29));
  const [toDate, setToDate] = useState(todayISO());
  const [brand, setBrand] = useState('ALL');
  const [category, setCategory] = useState('ALL');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const brands = ['ALL', ...Array.from(new Set(products.map((p) => p.brand))).sort()];
  const categories = ['ALL', ...Array.from(new Set(products.map((p) => p.category))).sort()];

  const loadReport = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ from: fromDate, to: toDate, period, brand, category });
      const res = await authFetch(`/api/reports/${reportType}?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load report');
      setData(json);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Report load failed', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReport();
  }, [reportType, period, fromDate, toDate, brand, category]);

  const handleExportCsv = () => {
    if (!data) return;
    if (reportType === 'gst') {
      downloadCsv(`stockmate_gst_output_${fromDate}_${toDate}.csv`, data.outputRows ?? []);
    } else if (reportType === 'damage') {
      downloadCsv(`stockmate_damage_${fromDate}_${toDate}.csv`, data.entries ?? []);
    } else {
      downloadCsv(`stockmate_${reportType}_${fromDate}_${toDate}.csv`, data.rows ?? []);
    }
    onToast('Report CSV downloaded.');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Reports & Analytics</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            All 8 connected daily & monthly sales, purchase, expiry, margin, damage & GST reports
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0E7490] text-white text-xs font-medium hover:bg-[#0B5E75] cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / PDF
          </button>
        </div>
      </div>

      {/* Report Selector */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-print">
        {allowedTabs.map((rt) => (
          <button
            key={rt.id}
            onClick={() => setReportType(rt.id)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              reportType === rt.id
                ? 'bg-[#0E7490] text-white'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {rt.label}
          </button>
        ))}
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-end gap-3 text-xs no-print">
        {reportType === 'summary' && (
          <div>
            <p className="text-slate-500 mb-1">Cadence</p>
            <div className="flex p-0.5 bg-slate-100 rounded-md">
              {(['daily', 'monthly'] as const).map((p) => (
                <button
                  key={p}
                  onClick={() => {
                    setPeriod(p);
                    if (p === 'monthly') setFromDate(daysAgoISO(180));
                    else setFromDate(daysAgoISO(29));
                  }}
                  className={`px-3 py-1 rounded text-xs font-medium capitalize cursor-pointer ${
                    period === p ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        )}
        <label className="text-slate-500">
          From
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="block mt-1 px-2.5 py-1.5 border border-slate-200 rounded text-slate-900" />
        </label>
        <label className="text-slate-500">
          To
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="block mt-1 px-2.5 py-1.5 border border-slate-200 rounded text-slate-900" />
        </label>
        <div className="flex items-center gap-1 pb-0.5">
          <button onClick={() => { setFromDate(todayISO()); setToDate(todayISO()); }} className="px-2 py-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer">Today</button>
          <button onClick={() => { setFromDate(monthStartISO()); setToDate(todayISO()); }} className="px-2 py-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer">This Month</button>
        </div>
        {(reportType === 'expiry' || reportType === 'velocity' || reportType === 'margin') && (
          <>
            <label className="text-slate-500">
              Brand
              <select value={brand} onChange={(e) => setBrand(e.target.value)} className="block mt-1 px-2.5 py-1.5 border border-slate-200 rounded text-slate-900">
                {brands.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </label>
            <label className="text-slate-500">
              Category
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="block mt-1 px-2.5 py-1.5 border border-slate-200 rounded text-slate-900">
                {categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          </>
        )}
      </div>

      {loading || !data ? (
        <div className="h-64 bg-white border border-slate-200 rounded-lg animate-pulse" />
      ) : (
        <div className="space-y-5 print-card">
          {/* 1. Daily / Monthly Summary */}
          {reportType === 'summary' && (
            <>
              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <h2 className="font-display text-base font-semibold text-slate-900 mb-3">
                  {period === 'monthly' ? 'Monthly' : 'Daily'} Sales, Gross Profit & Purchases
                </h2>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.rows ?? []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="period" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                      <Tooltip formatter={(v) => formatINR(Number(v))} />
                      <Bar dataKey="grossSales" name="Sales" fill="#0E7490" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="grossProfit" name="Gross Profit" fill="#16A34A" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="purchases" name="Purchases" fill="#94A3B8" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="text-left px-3 py-2.5">Period</th>
                      <th className="text-right px-3 py-2.5">Bills</th>
                      <th className="text-right px-3 py-2.5">Sales</th>
                      <th className="text-right px-3 py-2.5">COGS</th>
                      <th className="text-right px-3 py-2.5">Gross Profit</th>
                      <th className="text-right px-3 py-2.5">Margin %</th>
                      <th className="text-right px-3 py-2.5">Purchases</th>
                      <th className="text-right px-3 py-2.5">Damage</th>
                      <th className="text-right px-3 py-2.5">Cash / UPI / Card</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {(data.rows ?? []).map((r: Record<string, number | string>) => (
                      <tr key={String(r.period)}>
                        <td className="px-3 py-2 font-medium text-slate-900">{String(r.period)}</td>
                        <td className="px-3 py-2 text-right">{String(r.invoices)}</td>
                        <td className="px-3 py-2 text-right font-semibold">{formatINR2(Number(r.grossSales))}</td>
                        <td className="px-3 py-2 text-right text-slate-600">{formatINR2(Number(r.cogs))}</td>
                        <td className="px-3 py-2 text-right text-emerald-700 font-semibold">{formatINR2(Number(r.grossProfit))}</td>
                        <td className="px-3 py-2 text-right">{String(r.marginPct)}%</td>
                        <td className="px-3 py-2 text-right">{formatINR2(Number(r.purchases))}</td>
                        <td className="px-3 py-2 text-right text-red-700">{formatINR2(Number(r.damageLoss))}</td>
                        <td className="px-3 py-2 text-right text-slate-500">
                          {formatINR(Number(r.cash))} / {formatINR(Number(r.upi))} / {formatINR(Number(r.card))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* 2. Stock & Expiry Aging */}
          {reportType === 'expiry' && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                {[
                  { label: 'Expired', val: data.buckets?.expired ?? 0, cls: 'text-red-700' },
                  { label: '≤ 7 Days', val: data.buckets?.d7 ?? 0, cls: 'text-amber-700' },
                  { label: '8–15 Days', val: data.buckets?.d15 ?? 0, cls: 'text-amber-600' },
                  { label: '16–30 Days', val: data.buckets?.d30 ?? 0, cls: 'text-slate-800' },
                  { label: 'Healthy (>30d)', val: data.buckets?.healthy ?? 0, cls: 'text-emerald-700' },
                ].map((b) => (
                  <div key={b.label} className="bg-white border border-slate-200 rounded-lg p-3.5">
                    <p className="text-slate-500">{b.label}</p>
                    <p className={`font-mono tabular-nums text-lg font-semibold mt-1 ${b.cls}`}>{formatINR(b.val)}</p>
                  </div>
                ))}
              </div>
              <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="text-left px-3 py-2.5">Product / Batch</th>
                      <th className="text-left px-3 py-2.5">Freezer</th>
                      <th className="text-left px-3 py-2.5">Bucket</th>
                      <th className="text-left px-3 py-2.5">Expiry</th>
                      <th className="text-right px-3 py-2.5">Qty (Box + Pcs)</th>
                      <th className="text-right px-3 py-2.5">Cost Value</th>
                      <th className="text-right px-3 py-2.5">MRP Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(data.rows ?? []).map((r: Record<string, unknown>) => (
                      <tr key={String(r.batchId)}>
                        <td className="px-3 py-2"><p className="font-medium text-slate-900">{String(r.name)}</p><p className="font-mono text-slate-500">{String(r.batchNo)}</p></td>
                        <td className="px-3 py-2">{String(r.freezerCode ?? 'FZ')}</td>
                        <td className={`px-3 py-2 font-medium ${Number(r.daysLeft) < 0 ? 'text-red-700' : Number(r.daysLeft) <= 15 ? 'text-amber-700' : 'text-emerald-700'}`}>{String(r.bucket)}</td>
                        <td className="px-3 py-2 font-mono">{String(r.expiryDate)} ({String(r.daysLeft)}d)</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">{String(r.displayQty)}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">{formatINR2(Number(r.costValue))}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">{formatINR2(Number(r.mrpValue))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* 3. SKU Velocity & Reorder Suggestion */}
          {reportType === 'velocity' && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                <span className="font-display text-sm font-semibold text-slate-900">SKU Velocity & Suggested PO Quantities</span>
                {(data.rows ?? []).some((r: { needsReorder: boolean }) => r.needsReorder) && (
                  <button
                    onClick={() =>
                      onQuickCreatePo(
                        (data.rows ?? []).filter((r: { needsReorder: boolean }) => r.needsReorder).map((r: { productId: number }) => r.productId)
                      )
                    }
                    className="text-xs font-medium text-[#0E7490] hover:underline cursor-pointer"
                  >
                    Create PO for All Low SKUs
                  </button>
                )}
              </div>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="text-left px-3 py-2.5">SKU / Product</th>
                    <th className="text-right px-3 py-2.5">Sellable</th>
                    <th className="text-right px-3 py-2.5">Avg/Day (7d / 30d)</th>
                    <th className="text-right px-3 py-2.5">Days Left</th>
                    <th className="text-right px-3 py-2.5">Reorder / Target</th>
                    <th className="text-right px-3 py-2.5">Suggested PO</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {(data.rows ?? []).map((r: Record<string, unknown>) => (
                    <tr key={String(r.productId)}>
                      <td className="px-3 py-2 font-sans"><p className="font-medium text-slate-900">{String(r.name)}</p><p className="font-mono text-slate-500">{String(r.brand)} · {String(r.sku)}</p></td>
                      <td className="px-3 py-2 text-right">{String(r.onHandPcs)}</td>
                      <td className="px-3 py-2 text-right">{String(r.avgDaily7)} / {String(r.avgDaily30)}</td>
                      <td className={`px-3 py-2 text-right ${r.daysOfStockLeft !== null && Number(r.daysOfStockLeft) <= 7 ? 'text-red-700 font-semibold' : ''}`}>{r.daysOfStockLeft === null ? '—' : `${String(r.daysOfStockLeft)}d`}</td>
                      <td className="px-3 py-2 text-right">{String(r.reorderLevelPcs)} / {String(r.targetStockPcs)}</td>
                      <td className="px-3 py-2 text-right">
                        {r.needsReorder ? (
                          <button onClick={() => onQuickCreatePo([Number(r.productId)])} className="text-[#0E7490] font-semibold hover:underline cursor-pointer">
                            {String(r.suggestedPacks)} {String(r.purchaseUom)} ({formatINR(Number(r.estimatedPoCost))})
                          </button>
                        ) : (
                          <span className="text-slate-400">Healthy</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* 4. Item / Brand / Category Margin */}
          {reportType === 'margin' && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="text-left px-3 py-2.5">Product</th>
                    <th className="text-right px-3 py-2.5">Units Sold</th>
                    <th className="text-right px-3 py-2.5">Gross Sales</th>
                    <th className="text-right px-3 py-2.5">Net Sales (Ex-GST)</th>
                    <th className="text-right px-3 py-2.5">Batch COGS</th>
                    <th className="text-right px-3 py-2.5">Gross Profit</th>
                    <th className="text-right px-3 py-2.5">Margin %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {(data.rows ?? []).map((r: Record<string, unknown>) => (
                    <tr key={String(r.productId)}>
                      <td className="px-3 py-2 font-sans"><p className="font-medium text-slate-900">{String(r.name)}</p><p className="text-slate-500">{String(r.brand)} · {String(r.category)}</p></td>
                      <td className="px-3 py-2 text-right">{String(r.unitsSold)}</td>
                      <td className="px-3 py-2 text-right">{formatINR2(Number(r.grossSales))}</td>
                      <td className="px-3 py-2 text-right">{formatINR2(Number(r.netSales))}</td>
                      <td className="px-3 py-2 text-right text-slate-600">{formatINR2(Number(r.cogs))}</td>
                      <td className="px-3 py-2 text-right text-emerald-700 font-semibold">{formatINR2(Number(r.grossProfit))}</td>
                      <td className="px-3 py-2 text-right font-semibold">{String(r.marginPct)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* 5. Supplier Aging */}
          {reportType === 'supplier_aging' && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="text-left px-3 py-2.5">Supplier</th>
                    <th className="text-right px-3 py-2.5">Free Scheme Value</th>
                    <th className="text-right px-3 py-2.5">Billed</th>
                    <th className="text-right px-3 py-2.5">Paid</th>
                    <th className="text-right px-3 py-2.5">Outstanding</th>
                    <th className="text-right px-3 py-2.5">0–15d</th>
                    <th className="text-right px-3 py-2.5">16–30d</th>
                    <th className="text-right px-3 py-2.5">30+ d</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {(data.rows ?? []).map((r: Record<string, unknown>) => (
                    <tr key={String(r.supplierId)}>
                      <td className="px-3 py-2 font-sans font-medium text-slate-900">{String(r.supplierName)}</td>
                      <td className="px-3 py-2 text-right text-emerald-700">{formatINR2(Number(r.freeSchemeValue))}</td>
                      <td className="px-3 py-2 text-right">{formatINR2(Number(r.totalBilled))}</td>
                      <td className="px-3 py-2 text-right">{formatINR2(Number(r.totalPaid))}</td>
                      <td className="px-3 py-2 text-right font-semibold text-red-700">{formatINR2(Number(r.outstanding))}</td>
                      <td className="px-3 py-2 text-right">{formatINR2(Number(r.due0to15))}</td>
                      <td className="px-3 py-2 text-right">{formatINR2(Number(r.due16to30))}</td>
                      <td className="px-3 py-2 text-right text-red-700">{formatINR2(Number(r.due30Plus))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* 6. Damage, Meltage & Audit Variance */}
          {reportType === 'damage' && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="bg-white border border-slate-200 rounded-lg p-3.5"><p className="text-slate-500">Total Loss</p><p className="font-mono text-lg font-semibold text-red-700 mt-1">{formatINR2(data.totalLoss ?? 0)}</p></div>
                <div className="bg-white border border-slate-200 rounded-lg p-3.5"><p className="text-slate-500">Claimable from Supplier</p><p className="font-mono text-lg font-semibold text-amber-700 mt-1">{formatINR2(data.totalClaimable ?? 0)}</p></div>
                <div className="bg-white border border-slate-200 rounded-lg p-3.5"><p className="text-slate-500">Absorbed Loss</p><p className="font-mono text-lg font-semibold text-slate-900 mt-1">{formatINR2(data.totalAbsorbed ?? 0)}</p></div>
                <div className="bg-white border border-slate-200 rounded-lg p-3.5"><p className="text-slate-500">% of Revenue</p><p className="font-mono text-lg font-semibold text-slate-900 mt-1">{data.lossPctOfRevenue ?? 0}%</p></div>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="text-left px-3 py-2.5">Reason Code</th>
                      <th className="text-right px-3 py-2.5">Qty Pcs</th>
                      <th className="text-right px-3 py-2.5">Total Loss ₹</th>
                      <th className="text-right px-3 py-2.5">Claimable ₹</th>
                      <th className="text-right px-3 py-2.5">Absorbed ₹</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {(data.byReason ?? []).map((r: Record<string, unknown>) => (
                      <tr key={String(r.reason)}>
                        <td className="px-3 py-2 font-sans font-medium text-slate-900">{reasonLabel(String(r.reason))}</td>
                        <td className="px-3 py-2 text-right">{String(r.qtyPcs)}</td>
                        <td className="px-3 py-2 text-right text-red-700">{formatINR2(Number(r.lossValue))}</td>
                        <td className="px-3 py-2 text-right text-amber-700">{formatINR2(Number(r.claimable))}</td>
                        <td className="px-3 py-2 text-right">{formatINR2(Number(r.absorbed))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* 7. GST Tax Summary */}
          {reportType === 'gst' && (
            <>
              <div className="grid grid-cols-3 gap-3 text-xs">
                <div className="bg-white border border-slate-200 rounded-lg p-3.5"><p className="text-slate-500">Output GST Collected</p><p className="font-mono text-lg font-semibold text-slate-900 mt-1">{formatINR2(data.totalOutputTax ?? 0)}</p></div>
                <div className="bg-white border border-slate-200 rounded-lg p-3.5"><p className="text-slate-500">Input GST Credit (GRN)</p><p className="font-mono text-lg font-semibold text-emerald-700 mt-1">{formatINR2(data.totalInputTax ?? 0)}</p></div>
                <div className="bg-white border border-slate-200 rounded-lg p-3.5"><p className="text-slate-500">Net GST Payable</p><p className="font-mono text-lg font-semibold text-[#0E7490] mt-1">{formatINR2(data.netGstPayable ?? 0)}</p></div>
              </div>
              <div className="grid lg:grid-cols-2 gap-4">
                <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
                  <div className="px-3 py-2.5 border-b border-slate-200 font-display text-xs font-semibold text-slate-900">Output Tax (Sales by HSN & Slab)</div>
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <tr><th className="text-left px-3 py-2">HSN / Rate</th><th className="text-right px-3 py-2">Taxable</th><th className="text-right px-3 py-2">CGST</th><th className="text-right px-3 py-2">SGST</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {(data.outputRows ?? []).map((r: Record<string, unknown>, i: number) => (
                        <tr key={i}><td className="px-3 py-2">{String(r.hsnCode)} · {String(r.taxRatePct)}%</td><td className="px-3 py-2 text-right">{formatINR2(Number(r.taxable))}</td><td className="px-3 py-2 text-right">{formatINR2(Number(r.cgst))}</td><td className="px-3 py-2 text-right">{formatINR2(Number(r.sgst))}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
                  <div className="px-3 py-2.5 border-b border-slate-200 font-display text-xs font-semibold text-slate-900">Input Tax Credit (Purchases)</div>
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <tr><th className="text-left px-3 py-2">HSN / Rate</th><th className="text-right px-3 py-2">Taxable</th><th className="text-right px-3 py-2">Input GST</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {(data.inputRows ?? []).map((r: Record<string, unknown>, i: number) => (
                        <tr key={i}><td className="px-3 py-2">{String(r.hsnCode)} · {String(r.taxRatePct)}%</td><td className="px-3 py-2 text-right">{formatINR2(Number(r.taxable))}</td><td className="px-3 py-2 text-right text-emerald-700">{formatINR2(Number(r.inputTax))}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* 8. Cash Shift History */}
          {reportType === 'shifts' && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="text-left px-3 py-2.5">Date</th>
                    <th className="text-right px-3 py-2.5">Opening</th>
                    <th className="text-right px-3 py-2.5">Cash Sales</th>
                    <th className="text-right px-3 py-2.5">Expected</th>
                    <th className="text-right px-3 py-2.5">Counted</th>
                    <th className="text-right px-3 py-2.5">Variance</th>
                    <th className="text-right px-3 py-2.5">UPI / Card</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {(data.rows ?? []).map((s: Record<string, unknown>) => (
                    <tr key={String(s.id)}>
                      <td className="px-3 py-2">{String(s.shiftDate)} · {String(s.status)}</td>
                      <td className="px-3 py-2 text-right">{formatINR2(Number(s.openingCash))}</td>
                      <td className="px-3 py-2 text-right">{formatINR2(Number(s.cashSalesTotal))}</td>
                      <td className="px-3 py-2 text-right">{formatINR2(Number(s.expectedCash))}</td>
                      <td className="px-3 py-2 text-right">{s.countedCash !== null ? formatINR2(Number(s.countedCash)) : '—'}</td>
                      <td className="px-3 py-2 text-right">{s.varianceCash !== null ? formatINR2(Number(s.varianceCash)) : '—'}</td>
                      <td className="px-3 py-2 text-right">{formatINR2(Number(s.upiTotal) + Number(s.cardTotal))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
