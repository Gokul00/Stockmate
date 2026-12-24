import { useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { ArrowUpRight, ShoppingCart, PackagePlus, FileSpreadsheet } from 'lucide-react';
import type { NavTab, OverviewStats } from '../types.ts';
import { formatINR } from '../lib/format.ts';
import { authFetch } from '../lib/firebase.ts';

interface OverviewViewProps {
  stats: OverviewStats | null;
  storeName: string;
  onNavigate: (tab: NavTab) => void;
  onRefresh: () => void;
  onQuickCreatePo: (productIds?: number[]) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export function OverviewView({
  stats,
  storeName,
  onNavigate,
  onRefresh,
  onQuickCreatePo,
  onToast,
}: OverviewViewProps) {
  const [seeding, setSeeding] = useState(false);

  const handleSeed = async () => {
    setSeeding(true);
    try {
      const res = await authFetch('/api/seed-starter', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load starter catalogue');
      onToast('Starter ice cream catalogue, batches, POs, and sample sales loaded.');
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load sample data', 'error');
    } finally {
      setSeeding(false);
    }
  };

  if (!stats) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="h-24 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
        <div className="h-72 bg-white border border-slate-200 rounded-lg animate-pulse" />
      </div>
    );
  }

  const isEmptyStore = stats.productCount === 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">Store overview · {storeName}</p>
          <h1 className="font-display text-2xl font-bold text-slate-900 mt-1">
            Daily Operations & Stock Health
          </h1>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => onNavigate('pos')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0E7490] text-white text-sm font-medium hover:bg-[#0B5E75] transition-colors cursor-pointer whitespace-nowrap"
          >
            <ShoppingCart className="w-4 h-4" />
            New Bill (POS)
          </button>
          <button
            onClick={() => onNavigate('purchases')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white border border-slate-200 text-slate-700 text-sm font-medium hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <PackagePlus className="w-4 h-4" />
            Purchase / GRN
          </button>
        </div>
      </div>

      {isEmptyStore && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="max-w-xl">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Your ice cream store is ready
            </h2>
            <p className="text-sm text-slate-600 mt-1.5">
              Start adding your own SKUs, freezer batches, and suppliers, or load a ready-to-edit ice cream retail dataset (10 SKUs across Cones, Bars, Kulfi, Catering Tubs, Shakes, FEFO batches, POs, GRNs, and 6 days of sales) to explore every report right away.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={handleSeed}
              disabled={seeding}
              className="px-4 py-2.5 rounded-lg bg-[#0E7490] text-white text-sm font-medium hover:bg-[#0B5E75] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {seeding ? 'Loading...' : 'Load Starter Catalogue'}
            </button>
            <button
              onClick={() => onNavigate('stock')}
              className="px-4 py-2.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-sm font-medium hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              Add Manually
            </button>
          </div>
        </div>
      )}

      {/* Primary KPI row */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Today Sales</p>
          <p className="font-mono tabular-nums text-xl font-semibold text-slate-900 mt-1.5">
            {formatINR(stats.todaySalesTotal)}
          </p>
          <p className="text-xs text-slate-500 mt-1">{stats.todayInvoices} invoices today</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Today Gross Profit</p>
          <p className="font-mono tabular-nums text-xl font-semibold text-emerald-700 mt-1.5">
            {formatINR(stats.todayProfitTotal)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Month: {formatINR(stats.monthProfitTotal)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Month Sales</p>
          <p className="font-mono tabular-nums text-xl font-semibold text-slate-900 mt-1.5">
            {formatINR(stats.monthSalesTotal)}
          </p>
          <p className="text-xs text-slate-500 mt-1">{stats.productCount} active SKUs</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Stock Cost Value</p>
          <p className="font-mono tabular-nums text-xl font-semibold text-slate-900 mt-1.5">
            {formatINR(stats.stockCostValue)}
          </p>
          <p className="text-xs text-slate-500 mt-1">Batch-weighted FIFO/FEFO</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Expiry Watch</p>
          <p
            className={`font-mono tabular-nums text-xl font-semibold mt-1.5 ${
              stats.expiredBatchCount > 0
                ? 'text-red-700'
                : stats.expiring15BatchCount > 0
                ? 'text-amber-700'
                : 'text-slate-900'
            }`}
          >
            {stats.expiredBatchCount} exp / {stats.expiring15BatchCount} soon
          </p>
          <p className="text-xs text-slate-500 mt-1">{formatINR(stats.expiringValue)} at risk</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Supplier Dues</p>
          <p className="font-mono tabular-nums text-xl font-semibold text-slate-900 mt-1.5">
            {formatINR(stats.supplierDueTotal)}
          </p>
          <p className="text-xs text-slate-500 mt-1">{stats.openPoCount} open POs</p>
        </div>
      </div>

      {/* Main chart + Reorder alerts split */}
      <div className="grid lg:grid-cols-5 gap-6 items-stretch">
        <div className="lg:col-span-3 bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                7-Day Sales, Profit & Purchases
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Daily performance synced directly from POS invoices and GRNs
              </p>
            </div>
            <button
              onClick={() => onNavigate('reports')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0E7490] hover:underline cursor-pointer whitespace-nowrap"
            >
              All 8 Reports
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-64 w-full mt-auto">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.dailySeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={(v) => formatINR(Number(v))}
                  contentStyle={{
                    borderRadius: 8,
                    border: '1px solid #E2E8F0',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="sales" name="Sales" fill="#0E7490" radius={[4, 4, 0, 0]} />
                <Bar dataKey="profit" name="Gross Profit" fill="#16A34A" radius={[4, 4, 0, 0]} />
                <Bar dataKey="purchases" name="Purchases" fill="#94A3B8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Reorder Alerts
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {stats.lowStockCount} SKUs at or below reorder level
              </p>
            </div>
            {stats.reorderAlerts.length > 0 && (
              <button
                onClick={() => onQuickCreatePo(stats.reorderAlerts.map((r) => r.productId))}
                className="text-xs font-medium text-[#0E7490] hover:underline cursor-pointer whitespace-nowrap"
              >
                Create PO
              </button>
            )}
          </div>

          {stats.reorderAlerts.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8">
              <FileSpreadsheet className="w-8 h-8 text-slate-300 mb-2" />
              <p className="text-sm text-slate-600">All SKUs are above reorder level.</p>
              <p className="text-xs text-slate-500 mt-1">
                Configure reorder levels anytime in Stock & Freezers.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 -mx-2 overflow-y-auto max-h-64">
              {stats.reorderAlerts.map((item) => (
                <div key={item.productId} className="px-2 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{item.name}</p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      {item.sellablePcs} {item.baseSellUom} left · Min {item.reorderLevelPcs} · {item.freezerCode || 'FZ'}
                    </p>
                  </div>
                  <button
                    onClick={() => onQuickCreatePo([item.productId])}
                    className="px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:border-[#0E7490] hover:text-[#0E7490] transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    Order {item.suggestedPacks} {item.purchaseUom}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Quick shortcut bar */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: 'Shift Cash Drawer', sub: stats.hasOpenShift ? 'Shift currently open' : 'No open shift', tab: 'cash' as NavTab },
          { label: 'Daily & Monthly Reports', sub: '8 GST, margin & stock reports', tab: 'reports' as NavTab },
          { label: 'Freezer Audit & Meltage', sub: 'Count variance & supplier claims', tab: 'stock' as NavTab },
          { label: 'Invoices & Returns', sub: 'Exact batch restore on return', tab: 'sales' as NavTab },
        ].map((card) => (
          <button
            key={card.label}
            onClick={() => onNavigate(card.tab)}
            className="text-left bg-white border border-slate-200 rounded-lg p-4 hover:border-slate-300 transition-colors cursor-pointer"
          >
            <p className="text-sm font-semibold text-slate-900">{card.label}</p>
            <p className="text-xs text-slate-500 mt-1">{card.sub}</p>
          </button>
        ))}
      </div>
    </div>
  );
}
