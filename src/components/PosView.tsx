import { useMemo, useState } from 'react';
import { Search, Plus, Minus, Trash2, Printer, AlertTriangle, CheckCircle2, X } from 'lucide-react';
import type { ProductRecord, StoreProfile } from '../types.ts';
import { formatINR2, newClientUuid } from '../lib/format.ts';
import { authFetch } from '../lib/firebase.ts';

interface CartLine {
  product: ProductRecord;
  qtyPcs: number;
  unitPrice: number;
  discount: number;
}

interface ReceiptData {
  invoiceNo: string;
  saleDate: string;
  customerName: string;
  subtotal: number;
  discountTotal: number;
  cgstTotal: number;
  sgstTotal: number;
  grandTotal: number;
  items: { productName: string; hsnCode: string; taxRatePct: number; qtyPcs: number; unitPrice: number; lineTotal: number }[];
  payments: { mode: string; amount: number; referenceNo?: string }[];
}

interface PosViewProps {
  products: ProductRecord[];
  store: StoreProfile;
  isOwner?: boolean;
  onSaleComplete: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export function PosView({ products, store, isOwner = false, onSaleComplete, onToast }: PosViewProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('ALL');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerName, setCustomerName] = useState('Walk-in Customer');
  const [customerPhone, setCustomerPhone] = useState('');
  const [allowExpiredOverride, setAllowExpiredOverride] = useState(false);

  const [cashAmt, setCashAmt] = useState('');
  const [upiAmt, setUpiAmt] = useState('');
  const [cardAmt, setCardAmt] = useState('');
  const [creditAmt, setCreditAmt] = useState('');
  const [upiRef, setUpiRef] = useState('');
  const [activeMode, setActiveMode] = useState<'CASH' | 'UPI' | 'CARD' | 'CREDIT' | 'SPLIT'>('CASH');

  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  const categories = useMemo(
    () => ['ALL', ...Array.from(new Set(products.map((p) => p.category))).sort()],
    [products]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (category !== 'ALL' && p.category !== category) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        (p.barcode ?? '').toLowerCase().includes(q)
      );
    });
  }, [products, category, search]);

  const totals = useMemo(() => {
    let subtotal = 0;
    let discountTotal = 0;
    let taxableTotal = 0;
    let cgstTotal = 0;
    let sgstTotal = 0;
    for (const line of cart) {
      const gross = line.unitPrice * line.qtyPcs;
      const disc = Math.min(gross, line.discount);
      const netLine = gross - disc;
      const taxable = netLine / (1 + line.product.taxRatePct / 100);
      const tax = netLine - taxable;
      subtotal += gross;
      discountTotal += disc;
      taxableTotal += taxable;
      cgstTotal += tax / 2;
      sgstTotal += tax / 2;
    }
    const grandTotal = Math.max(0, subtotal - discountTotal);
    return {
      subtotal: Number(subtotal.toFixed(2)),
      discountTotal: Number(discountTotal.toFixed(2)),
      taxableTotal: Number(taxableTotal.toFixed(2)),
      cgstTotal: Number(cgstTotal.toFixed(2)),
      sgstTotal: Number(sgstTotal.toFixed(2)),
      grandTotal: Number(grandTotal.toFixed(2)),
    };
  }, [cart]);

  const addToCart = (product: ProductRecord, qtyToAdd = 1) => {
    if (!allowExpiredOverride && product.sellablePcs <= 0) {
      if (product.hasExpiredStock) {
        onToast(`${product.name} has expired stock blocked. Write it off or enable Owner Override.`, 'error');
      } else {
        onToast(`${product.name} is out of stock.`, 'error');
      }
      return;
    }
    setCart((prev) => {
      const idx = prev.findIndex((l) => l.product.id === product.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qtyPcs: next[idx].qtyPcs + qtyToAdd };
        return next;
      }
      return [...prev, { product, qtyPcs: qtyToAdd, unitPrice: product.sellingPrice, discount: 0 }];
    });
  };

  const updateLine = (productId: number, patch: Partial<CartLine>) => {
    setCart((prev) =>
      prev
        .map((l) => (l.product.id === productId ? { ...l, ...patch } : l))
        .filter((l) => l.qtyPcs > 0)
    );
  };

  const buildPayments = () => {
    if (activeMode !== 'SPLIT') {
      return [{ mode: activeMode, amount: totals.grandTotal, referenceNo: activeMode === 'UPI' ? upiRef : '' }];
    }
    const out: { mode: 'CASH' | 'UPI' | 'CARD' | 'CREDIT'; amount: number; referenceNo?: string }[] = [];
    if (Number(cashAmt) > 0) out.push({ mode: 'CASH', amount: Number(cashAmt) });
    if (Number(upiAmt) > 0) out.push({ mode: 'UPI', amount: Number(upiAmt), referenceNo: upiRef });
    if (Number(cardAmt) > 0) out.push({ mode: 'CARD', amount: Number(cardAmt) });
    if (Number(creditAmt) > 0) out.push({ mode: 'CREDIT', amount: Number(creditAmt) });
    return out;
  };

  const splitSum =
    (Number(cashAmt) || 0) + (Number(upiAmt) || 0) + (Number(cardAmt) || 0) + (Number(creditAmt) || 0);

  const handleCheckout = async () => {
    if (!cart.length) return;
    const payments = buildPayments();
    if (!payments.length) {
      onToast('Enter at least one payment amount.', 'error');
      return;
    }
    const sum = payments.reduce((a, p) => a + p.amount, 0);
    if (Math.abs(sum - totals.grandTotal) > 1) {
      onToast(`Payments (${formatINR2(sum)}) must match bill total (${formatINR2(totals.grandTotal)}).`, 'error');
      return;
    }

    setSubmitting(true);
    try {
      const res = await authFetch('/api/sales', {
        method: 'POST',
        body: JSON.stringify({
          customerName,
          customerPhone,
          allowExpiredOverride,
          clientTxnUuid: newClientUuid(),
          items: cart.map((l) => ({
            productId: l.product.id,
            qtyPcs: l.qtyPcs,
            unitPrice: l.unitPrice,
            discountAmount: l.discount,
          })),
          payments,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Checkout failed');

      setReceipt({
        invoiceNo: data.sale.invoiceNo,
        saleDate: data.sale.saleDate,
        customerName: data.sale.customerName,
        subtotal: Number(data.sale.subtotal),
        discountTotal: Number(data.sale.discountTotal),
        cgstTotal: Number(data.sale.cgstTotal),
        sgstTotal: Number(data.sale.sgstTotal),
        grandTotal: Number(data.sale.grandTotal),
        items: data.sale.items ?? [],
        payments: data.sale.payments ?? payments,
      });

      setCart([]);
      setCashAmt('');
      setUpiAmt('');
      setCardAmt('');
      setCreditAmt('');
      setUpiRef('');
      setCustomerName('Walk-in Customer');
      setCustomerPhone('');
      setAllowExpiredOverride(false);
      onToast(`Invoice ${data.sale.invoiceNo} completed.`);
      onSaleComplete();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Checkout failed', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid lg:grid-cols-12 gap-5 items-start">
      {/* Left: Quick Flavour & Product Tiles */}
      <div className="lg:col-span-7 xl:col-span-8 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && search.trim()) {
                  const exact = products.find(
                    (p) =>
                      p.barcode?.toLowerCase() === search.trim().toLowerCase() ||
                      p.sku.toLowerCase() === search.trim().toLowerCase()
                  );
                  if (exact) {
                    addToCart(exact);
                    setSearch('');
                  }
                }
              }}
              placeholder="Scan barcode or search flavour, brand, SKU..."
              className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-cyan-600/20 focus:border-[#0E7490]"
            />
          </div>
          {isOwner && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 whitespace-nowrap cursor-pointer">
              <input
                type="checkbox"
                checked={allowExpiredOverride}
                onChange={(e) => setAllowExpiredOverride(e.target.checked)}
                className="rounded border-slate-300 text-[#0E7490] focus:ring-[#0E7490]"
              />
              Owner override expired
            </label>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setCategory(cat)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                category === cat
                  ? 'bg-[#0E7490] text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {cat === 'ALL' ? 'All Items' : cat}
            </button>
          ))}
        </div>

        {filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-12 text-center">
            <p className="text-sm text-slate-600">No matching products found.</p>
            <p className="text-xs text-slate-500 mt-1">
              Add ice cream SKUs under Stock & Freezers or load the starter catalogue from Overview.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
            {filtered.map((p) => {
              const blocked = !allowExpiredOverride && p.sellablePcs <= 0;
              const expiringSoon = p.earliestDaysLeft !== null && p.earliestDaysLeft <= 15;
              return (
                <button
                  key={p.id}
                  onClick={() => addToCart(p, 1)}
                  className={`text-left bg-white border rounded-lg p-3.5 transition-colors flex flex-col justify-between min-h-[126px] cursor-pointer ${
                    blocked
                      ? 'border-red-200 bg-red-50/40 opacity-80'
                      : 'border-slate-200 hover:border-[#0E7490]'
                  }`}
                >
                  <div>
                    <p className="text-[11px] text-slate-500 truncate">
                      {p.brand} · {p.category}
                    </p>
                    <p className="text-sm font-semibold text-slate-900 mt-0.5 line-clamp-2">
                      {p.name}
                    </p>
                  </div>

                  <div className="mt-3 pt-2 border-t border-slate-100">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-mono tabular-nums text-sm font-semibold text-slate-900">
                        {formatINR2(p.sellingPrice)}
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-slate-500">
                        /{p.baseSellUom}
                      </span>
                    </div>
                    <p
                      className={`text-[11px] mt-1 font-mono tabular-nums truncate ${
                        p.sellablePcs <= 0
                          ? 'text-red-700 font-medium'
                          : expiringSoon
                          ? 'text-amber-700'
                          : p.isLowStock
                          ? 'text-amber-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {p.sellablePcs <= 0 && p.hasExpiredStock
                        ? `Expired blocked (${p.expiredPcs})`
                        : expiringSoon
                        ? `${p.sellablePcs} left · Exp ${p.earliestDaysLeft}d`
                        : `${p.sellablePcs} ${p.baseSellUom}${p.isLowStock ? ' · Low' : ''}`}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Right: Current Bill & Payment Split */}
      <div className="lg:col-span-5 xl:col-span-4 bg-white border border-slate-200 rounded-lg p-4 lg:sticky lg:top-20 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">Current Bill</h2>
            <p className="text-xs text-slate-500">FEFO auto-batch deduction with GST</p>
          </div>
          {cart.length > 0 && (
            <button
              onClick={() => setCart([])}
              className="text-xs text-slate-500 hover:text-red-700 cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <input
            type="text"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            placeholder="Customer name"
            className="px-2.5 py-1.5 border border-slate-200 rounded-md text-xs focus:outline-none focus:border-[#0E7490]"
          />
          <input
            type="text"
            value={customerPhone}
            onChange={(e) => setCustomerPhone(e.target.value)}
            placeholder="Phone (optional)"
            className="px-2.5 py-1.5 border border-slate-200 rounded-md text-xs focus:outline-none focus:border-[#0E7490]"
          />
        </div>

        {cart.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-md">
            Tap any ice cream tile to start billing
          </div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto pr-1">
            {cart.map((line) => (
              <div key={line.product.id} className="py-2.5 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{line.product.name}</p>
                    <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                      HSN {line.product.hsnCode} · GST {line.product.taxRatePct}% · {formatINR2(line.unitPrice)}
                    </p>
                  </div>
                  <button
                    onClick={() => updateLine(line.product.id, { qtyPcs: 0 })}
                    className="text-slate-400 hover:text-red-600 p-1 cursor-pointer"
                    aria-label="Remove item"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => updateLine(line.product.id, { qtyPcs: line.qtyPcs - 1 })}
                      className="w-7 h-7 rounded border border-slate-200 flex items-center justify-center hover:bg-slate-50 cursor-pointer"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <input
                      type="number"
                      min={1}
                      value={line.qtyPcs}
                      onChange={(e) =>
                        updateLine(line.product.id, { qtyPcs: Math.max(1, Number(e.target.value) || 1) })
                      }
                      className="w-12 text-center py-1 border border-slate-200 rounded font-mono tabular-nums text-xs"
                    />
                    <button
                      onClick={() => updateLine(line.product.id, { qtyPcs: line.qtyPcs + 1 })}
                      className="w-7 h-7 rounded border border-slate-200 flex items-center justify-center hover:bg-slate-50 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    {line.product.packSize > 1 && (
                      <button
                        onClick={() => updateLine(line.product.id, { qtyPcs: line.qtyPcs + line.product.packSize })}
                        className="ml-1 px-1.5 py-1 rounded bg-slate-100 text-[10px] font-medium text-slate-700 hover:bg-slate-200 cursor-pointer whitespace-nowrap"
                      >
                        +1 {line.product.purchaseUom}
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      placeholder="Disc ₹"
                      value={line.discount || ''}
                      onChange={(e) =>
                        updateLine(line.product.id, { discount: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="w-16 px-1.5 py-1 border border-slate-200 rounded text-right font-mono tabular-nums text-xs"
                    />
                    <span className="font-mono tabular-nums text-sm font-semibold text-slate-900 min-w-[68px] text-right">
                      {formatINR2(line.unitPrice * line.qtyPcs - line.discount)}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Totals */}
        <div className="border-t border-slate-200 pt-3 space-y-1 text-xs text-slate-600">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span className="font-mono tabular-nums">{formatINR2(totals.subtotal)}</span>
          </div>
          {totals.discountTotal > 0 && (
            <div className="flex justify-between text-emerald-700">
              <span>Discount</span>
              <span className="font-mono tabular-nums">-{formatINR2(totals.discountTotal)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>Taxable Value</span>
            <span className="font-mono tabular-nums">{formatINR2(totals.taxableTotal)}</span>
          </div>
          <div className="flex justify-between">
            <span>CGST + SGST (incl.)</span>
            <span className="font-mono tabular-nums">
              {formatINR2(totals.cgstTotal)} + {formatINR2(totals.sgstTotal)}
            </span>
          </div>
          <div className="flex justify-between text-base font-bold text-slate-900 pt-2 border-t border-slate-100">
            <span>Total Payable</span>
            <span className="font-mono tabular-nums">{formatINR2(totals.grandTotal)}</span>
          </div>
        </div>

        {/* Payment mode */}
        <div className="space-y-2.5">
          <div className="grid grid-cols-5 gap-1 p-1 bg-slate-100 rounded-lg">
            {(['CASH', 'UPI', 'CARD', 'CREDIT', 'SPLIT'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setActiveMode(m)}
                className={`py-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                  activeMode === m ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m === 'SPLIT' ? 'Split' : m}
              </button>
            ))}
          </div>

          {(activeMode === 'UPI' || activeMode === 'SPLIT') && (
            <input
              type="text"
              value={upiRef}
              onChange={(e) => setUpiRef(e.target.value)}
              placeholder="UPI Ref / Last 4 digits (optional)"
              className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md text-xs font-mono"
            />
          )}

          {activeMode === 'SPLIT' && (
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] text-slate-600">
                Cash ₹
                <input
                  type="number"
                  value={cashAmt}
                  onChange={(e) => setCashAmt(e.target.value)}
                  className="mt-0.5 w-full px-2 py-1.5 border border-slate-200 rounded text-xs font-mono tabular-nums"
                />
              </label>
              <label className="text-[11px] text-slate-600">
                UPI ₹
                <input
                  type="number"
                  value={upiAmt}
                  onChange={(e) => setUpiAmt(e.target.value)}
                  className="mt-0.5 w-full px-2 py-1.5 border border-slate-200 rounded text-xs font-mono tabular-nums"
                />
              </label>
              <label className="text-[11px] text-slate-600">
                Card ₹
                <input
                  type="number"
                  value={cardAmt}
                  onChange={(e) => setCardAmt(e.target.value)}
                  className="mt-0.5 w-full px-2 py-1.5 border border-slate-200 rounded text-xs font-mono tabular-nums"
                />
              </label>
              <label className="text-[11px] text-slate-600">
                Credit ₹
                <input
                  type="number"
                  value={creditAmt}
                  onChange={(e) => setCreditAmt(e.target.value)}
                  className="mt-0.5 w-full px-2 py-1.5 border border-slate-200 rounded text-xs font-mono tabular-nums"
                />
              </label>
              <p className="col-span-2 text-[11px] font-mono tabular-nums text-slate-600 flex justify-between">
                <span>Split sum: {formatINR2(splitSum)}</span>
                <span className={Math.abs(splitSum - totals.grandTotal) <= 1 ? 'text-emerald-700' : 'text-red-700'}>
                  Diff: {formatINR2(totals.grandTotal - splitSum)}
                </span>
              </p>
            </div>
          )}

          {allowExpiredOverride && (
            <div className="flex items-start gap-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-2">
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>Owner expired-batch override is active for this bill.</span>
            </div>
          )}

          <button
            onClick={handleCheckout}
            disabled={submitting || !cart.length}
            className="w-full py-2.5 rounded-lg bg-[#0E7490] text-white text-sm font-semibold hover:bg-[#0B5E75] transition-colors disabled:opacity-50 cursor-pointer"
          >
            {submitting ? 'Completing Bill...' : `Complete Bill · ${formatINR2(totals.grandTotal)}`}
          </button>
        </div>
      </div>

      {/* Printable 80mm Thermal Receipt Modal */}
      {receipt && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 w-full max-w-sm p-5 space-y-4">
            <div className="flex items-center justify-between no-print">
              <div className="flex items-center gap-2 text-emerald-700 text-sm font-medium">
                <CheckCircle2 className="w-4 h-4" />
                Bill Saved
              </div>
              <button onClick={() => setReceipt(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="border border-dashed border-slate-300 rounded p-4 font-mono text-xs space-y-2 text-slate-900">
              <div className="text-center border-b border-dashed border-slate-300 pb-2">
                <p className="font-bold text-sm">{store.name}</p>
                {store.address && <p className="text-[11px]">{store.address}</p>}
                {store.gstin && <p className="text-[11px]">GSTIN: {store.gstin}</p>}
                <p className="text-[11px] mt-1">
                  {receipt.invoiceNo} · {receipt.saleDate}
                </p>
                <p className="text-[11px]">{receipt.customerName}</p>
              </div>
              <div className="space-y-1">
                {receipt.items.map((it, idx) => (
                  <div key={idx} className="flex justify-between gap-2">
                    <span className="truncate">
                      {it.qtyPcs}× {it.productName}
                    </span>
                    <span className="tabular-nums shrink-0">{formatINR2(it.lineTotal)}</span>
                  </div>
                ))}
              </div>
              <div className="border-t border-dashed border-slate-300 pt-2 space-y-0.5 text-[11px]">
                <div className="flex justify-between">
                  <span>CGST</span>
                  <span>{formatINR2(receipt.cgstTotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span>SGST</span>
                  <span>{formatINR2(receipt.sgstTotal)}</span>
                </div>
                <div className="flex justify-between font-bold text-xs pt-1">
                  <span>TOTAL</span>
                  <span>{formatINR2(receipt.grandTotal)}</span>
                </div>
                <div className="pt-1 text-slate-600">
                  Paid: {receipt.payments.map((p) => `${p.mode} ${formatINR2(p.amount)}`).join(' · ')}
                </div>
              </div>
            </div>

            <div className="flex gap-2 no-print">
              <button
                onClick={() => window.print()}
                className="flex-1 inline-flex items-center justify-center gap-2 py-2 rounded-lg bg-[#0E7490] text-white text-sm font-medium hover:bg-[#0B5E75] cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                Print Receipt
              </button>
              <button
                onClick={() => setReceipt(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
