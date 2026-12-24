import { useEffect, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { GrnRecord, ProductRecord, PurchaseOrderRecord, SupplierRecord } from '../types.ts';
import { formatINR2, newClientUuid, todayISO } from '../lib/format.ts';
import { authFetch } from '../lib/firebase.ts';

interface PurchasesViewProps {
  products: ProductRecord[];
  preselectedProductIds: number[];
  onClearPreselect: () => void;
  onRefresh: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

type SubTab = 'pos' | 'grns' | 'suppliers' | 'payments';

interface PayRow {
  id: number;
  amount: string;
  mode: string;
  referenceNo: string;
  paymentDate: string;
  supplierName: string;
  grnNumber: string | null;
}

export function PurchasesView({
  products,
  preselectedProductIds,
  onClearPreselect,
  onRefresh,
  onToast,
}: PurchasesViewProps) {
  const [tab, setTab] = useState<SubTab>('pos');
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [pos, setPos] = useState<PurchaseOrderRecord[]>([]);
  const [grns, setGrns] = useState<GrnRecord[]>([]);
  const [payments, setPayments] = useState<PayRow[]>([]);

  // Create PO state
  const [showPoModal, setShowPoModal] = useState(false);
  const [poSupplierId, setPoSupplierId] = useState('');
  const [poNotes, setPoNotes] = useState('');
  const [poItems, setPoItems] = useState<{ productId: number; orderedPacks: number; unitCostPerPack: number; taxRatePct: number }[]>([]);

  // Receive GRN state
  const [showGrnModal, setShowGrnModal] = useState(false);
  const [grnPoId, setGrnPoId] = useState<number | null>(null);
  const [grnSupplierId, setGrnSupplierId] = useState('');
  const [grnInvoiceNo, setGrnInvoiceNo] = useState('');
  const [grnNotes, setGrnNotes] = useState('');
  const [grnLines, setGrnLines] = useState<
    {
      productId: number;
      poItemId: number | null;
      productName: string;
      batchNo: string;
      mfgDate: string;
      expiryDate: string;
      receivedPacks: number;
      freeSchemePacks: number;
      meltedPacks: number;
      unitCostPerPack: number;
      taxRatePct: number;
    }[]
  >([]);

  // Supplier modal
  const [showSupModal, setShowSupModal] = useState(false);
  const [supForm, setSupForm] = useState({ name: '', contactPerson: '', phone: '', email: '', gstin: '', creditDays: '15' });

  // Payment modal
  const [payGrn, setPayGrn] = useState<GrnRecord | null>(null);
  const [payForm, setPayForm] = useState({ amount: '', mode: 'BANK_TRANSFER', referenceNo: '', notes: '' });

  const loadAll = async () => {
    try {
      const [sRes, pRes, gRes, payRes] = await Promise.all([
        authFetch('/api/suppliers'),
        authFetch('/api/purchase-orders'),
        authFetch('/api/grns'),
        authFetch('/api/supplier-payments'),
      ]);
      const [sData, pData, gData, payData] = await Promise.all([
        sRes.json(),
        pRes.json(),
        gRes.json(),
        payRes.json(),
      ]);
      if (sRes.ok) setSuppliers(sData.suppliers ?? []);
      if (pRes.ok) setPos(pData.purchaseOrders ?? []);
      if (gRes.ok) setGrns(gData.grns ?? []);
      if (payRes.ok) setPayments(payData.payments ?? []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load purchases', 'error');
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (preselectedProductIds.length > 0 && products.length > 0) {
      const items = preselectedProductIds
        .map((id) => products.find((p) => p.id === id))
        .filter((p): p is ProductRecord => Boolean(p))
        .map((p) => {
          const gap = Math.max(0, p.targetStockPcs - p.sellablePcs);
          return {
            productId: p.id,
            orderedPacks: Math.max(1, Math.ceil(gap / Math.max(1, p.packSize))),
            unitCostPerPack: p.defaultCostPerPack,
            taxRatePct: p.taxRatePct,
          };
        });
      if (items.length > 0) {
        setPoItems(items);
        setPoNotes('Auto-generated from low-stock reorder alerts');
        setPoSupplierId(suppliers[0] ? String(suppliers[0].id) : '');
        setShowPoModal(true);
        onClearPreselect();
      }
    }
  }, [preselectedProductIds, products, suppliers]);

  const openDirectGrn = () => {
    const firstProd = products[0];
    setGrnPoId(null);
    setGrnSupplierId(suppliers[0] ? String(suppliers[0].id) : '');
    setGrnInvoiceNo('');
    setGrnNotes('');
    setGrnLines(
      firstProd
        ? [
            {
              productId: firstProd.id,
              poItemId: null,
              productName: firstProd.name,
              batchNo: `B-${todayISO().replaceAll('-', '').slice(2)}`,
              mfgDate: todayISO(),
              expiryDate: '',
              receivedPacks: 5,
              freeSchemePacks: 0,
              meltedPacks: 0,
              unitCostPerPack: firstProd.defaultCostPerPack,
              taxRatePct: firstProd.taxRatePct,
            },
          ]
        : []
    );
    setShowGrnModal(true);
  };

  const openReceiveFromPo = (po: PurchaseOrderRecord) => {
    setGrnPoId(po.id);
    setGrnSupplierId(String(po.supplierId));
    setGrnInvoiceNo('');
    setGrnNotes(`Receiving against ${po.poNumber}`);
    setGrnLines(
      po.items
        .map((it) => {
          const pending = Math.max(0, it.orderedPacks - it.receivedPacks);
          return {
            productId: it.productId,
            poItemId: it.id,
            productName: it.productName,
            batchNo: `B-${todayISO().replaceAll('-', '').slice(2)}`,
            mfgDate: todayISO(),
            expiryDate: '',
            receivedPacks: pending > 0 ? pending : 0,
            freeSchemePacks: 0,
            meltedPacks: 0,
            unitCostPerPack: it.unitCostPerPack,
            taxRatePct: it.taxRatePct,
          };
        })
        .filter((l) => l.receivedPacks > 0)
    );
    setShowGrnModal(true);
  };

  const submitPo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!poItems.length) return;
    try {
      const res = await authFetch('/api/purchase-orders', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: Number(poSupplierId),
          notes: poNotes,
          status: 'SENT',
          clientTxnUuid: newClientUuid(),
          items: poItems,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create PO');
      setShowPoModal(false);
      setPoItems([]);
      setPoNotes('');
      onToast(`Purchase Order ${data.purchaseOrder.poNumber} created.`);
      loadAll();
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'PO failed', 'error');
    }
  };

  const submitGrn = async (e: React.FormEvent) => {
    e.preventDefault();
    const valid = grnLines.filter((l) => l.receivedPacks > 0 && l.expiryDate);
    if (!valid.length) {
      onToast('Enter expiry date and received packs for at least one line.', 'error');
      return;
    }
    try {
      const res = await authFetch('/api/grns', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: Number(grnSupplierId),
          poId: grnPoId,
          supplierInvoiceNo: grnInvoiceNo,
          notes: grnNotes,
          clientTxnUuid: newClientUuid(),
          items: valid,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to post GRN');
      setShowGrnModal(false);
      onToast(`GRN ${data.grn.grnNumber} posted. Stock & supplier balance updated.`);
      loadAll();
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'GRN failed', 'error');
    }
  };

  const submitSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch('/api/suppliers', {
        method: 'POST',
        body: JSON.stringify(supForm),
      });
      if (!res.ok) throw new Error('Failed to add supplier');
      setShowSupModal(false);
      setSupForm({ name: '', contactPerson: '', phone: '', email: '', gstin: '', creditDays: '15' });
      onToast('Supplier added.');
      loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Supplier failed', 'error');
    }
  };

  const submitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payGrn) return;
    try {
      const res = await authFetch('/api/supplier-payments', {
        method: 'POST',
        body: JSON.stringify({ grnId: payGrn.id, ...payForm }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to record payment');
      setPayGrn(null);
      setPayForm({ amount: '', mode: 'BANK_TRANSFER', referenceNo: '', notes: '' });
      onToast('Supplier payment settled against GRN.');
      loadAll();
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Payment failed', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Purchases & POs</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            PO → Partial/Full GRN (with 10+1 free scheme & melted-on-arrival deduction) → Supplier payables
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={openDirectGrn}
            className="px-3.5 py-2 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            Receive Goods (GRN)
          </button>
          <button
            onClick={() => {
              setPoSupplierId(suppliers[0] ? String(suppliers[0].id) : '');
              setPoItems(
                products[0]
                  ? [{ productId: products[0].id, orderedPacks: 5, unitCostPerPack: products[0].defaultCostPerPack, taxRatePct: products[0].taxRatePct }]
                  : []
              );
              setShowPoModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0E7490] text-white text-xs font-medium hover:bg-[#0B5E75] cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New Purchase Order
          </button>
        </div>
      </div>

      <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
        {(
          [
            ['pos', 'Purchase Orders'],
            ['grns', 'GRN Invoices & Dues'],
            ['suppliers', 'Suppliers'],
            ['payments', 'Payments'],
          ] as [SubTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
              tab === id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'pos' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="text-left font-medium px-4 py-2.5">PO Number</th>
                <th className="text-left font-medium px-4 py-2.5">Supplier</th>
                <th className="text-left font-medium px-4 py-2.5">Items (Recv / Ord)</th>
                <th className="text-left font-medium px-4 py-2.5">Status</th>
                <th className="text-right font-medium px-4 py-2.5">Estimated Total</th>
                <th className="text-right font-medium px-4 py-2.5">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pos.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-xs text-slate-500">
                    No purchase orders yet. Create one directly or from Reorder Alerts.
                  </td>
                </tr>
              ) : (
                pos.map((po) => (
                  <tr key={po.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-2.5">
                      <p className="font-mono text-xs font-semibold text-slate-900">{po.poNumber}</p>
                      <p className="text-[11px] text-slate-500">{po.orderDate}</p>
                    </td>
                    <td className="px-4 py-2.5 text-sm text-slate-900">{po.supplierName}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">
                      {po.items.map((it) => (
                        <div key={it.id} className="font-mono tabular-nums">
                          {it.productName}: {it.receivedPacks}/{it.orderedPacks} {it.purchaseUom}
                        </div>
                      ))}
                    </td>
                    <td className="px-4 py-2.5 text-xs">
                      <span className={po.status === 'CLOSED' ? 'text-emerald-700 font-medium' : po.status === 'PARTIALLY_RECEIVED' ? 'text-amber-700 font-medium' : 'text-slate-700'}>
                        {po.status.replaceAll('_', ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs font-medium text-slate-900">
                      {formatINR2(po.totalEstimated)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {po.status !== 'CLOSED' && po.status !== 'CANCELLED' && (
                        <button
                          onClick={() => openReceiveFromPo(po)}
                          className="text-xs font-medium text-[#0E7490] hover:underline cursor-pointer whitespace-nowrap"
                        >
                          Receive GRN
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'grns' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="text-left font-medium px-4 py-2.5">GRN / Invoice</th>
                <th className="text-left font-medium px-4 py-2.5">Supplier</th>
                <th className="text-left font-medium px-4 py-2.5">Due Date</th>
                <th className="text-right font-medium px-4 py-2.5">Total</th>
                <th className="text-right font-medium px-4 py-2.5">Balance Due</th>
                <th className="text-left font-medium px-4 py-2.5">Status</th>
                <th className="text-right font-medium px-4 py-2.5">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {grns.map((g) => (
                <tr key={g.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-2.5">
                    <p className="font-mono text-xs font-semibold text-slate-900">{g.grnNumber}</p>
                    <p className="text-[11px] text-slate-500 font-mono">
                      Inv {g.supplierInvoiceNo || '—'} · {g.receiptDate}
                    </p>
                  </td>
                  <td className="px-4 py-2.5 text-sm text-slate-900">{g.supplierName}</td>
                  <td className={`px-4 py-2.5 font-mono text-xs ${g.isOverdue ? 'text-red-700 font-semibold' : 'text-slate-600'}`}>
                    {g.dueDate} {g.isOverdue ? '· Overdue' : ''}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs">{formatINR2(g.grandTotal)}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs font-semibold text-slate-900">{formatINR2(g.balanceDue)}</td>
                  <td className="px-4 py-2.5 text-xs">
                    <span className={g.paymentStatus === 'PAID' ? 'text-emerald-700 font-medium' : g.isOverdue ? 'text-red-700 font-medium' : 'text-amber-700 font-medium'}>
                      {g.paymentStatus}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {g.balanceDue > 0 && (
                      <button
                        onClick={() => {
                          setPayGrn(g);
                          setPayForm({ amount: String(g.balanceDue), mode: 'BANK_TRANSFER', referenceNo: '', notes: '' });
                        }}
                        className="text-xs font-medium text-[#0E7490] hover:underline cursor-pointer"
                      >
                        Record Payment
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'suppliers' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button onClick={() => setShowSupModal(true)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0E7490] text-white text-xs font-medium cursor-pointer">
              <Plus className="w-3.5 h-3.5" />
              Add Supplier
            </button>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="text-left font-medium px-4 py-2.5">Distributor / Supplier</th>
                  <th className="text-left font-medium px-4 py-2.5">Contact</th>
                  <th className="text-right font-medium px-4 py-2.5">Credit Terms</th>
                  <th className="text-right font-medium px-4 py-2.5">Billed</th>
                  <th className="text-right font-medium px-4 py-2.5">Paid</th>
                  <th className="text-right font-medium px-4 py-2.5">Outstanding</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {suppliers.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-2.5">
                      <p className="font-medium text-slate-900">{s.name}</p>
                      <p className="text-xs text-slate-500 font-mono">{s.gstin || 'No GSTIN'}</p>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">{s.contactPerson} · {s.phone}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs">{s.creditDays} days</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs">{formatINR2(s.totalBilled)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs text-emerald-700">{formatINR2(s.totalPaid)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs font-semibold text-red-700">{formatINR2(s.outstanding)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'payments' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="text-left font-medium px-4 py-2.5">Date</th>
                <th className="text-left font-medium px-4 py-2.5">Supplier</th>
                <th className="text-left font-medium px-4 py-2.5">GRN</th>
                <th className="text-left font-medium px-4 py-2.5">Mode / Ref</th>
                <th className="text-right font-medium px-4 py-2.5">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-2.5 font-mono text-xs">{p.paymentDate}</td>
                  <td className="px-4 py-2.5 text-sm text-slate-900">{p.supplierName}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-600">{p.grnNumber || '—'}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">{p.mode} · {p.referenceNo || '—'}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs font-semibold text-emerald-700">{formatINR2(Number(p.amount))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* New PO Modal */}
      {showPoModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={submitPo} className="bg-white border border-slate-200 rounded-lg w-full max-w-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-slate-900">Create Purchase Order</h2>
              <button type="button" onClick={() => setShowPoModal(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <label className="text-slate-600">
                Supplier *
                <select required value={poSupplierId} onChange={(e) => setPoSupplierId(e.target.value)} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded">
                  <option value="">Select supplier...</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
              <label className="text-slate-600">
                Notes
                <input value={poNotes} onChange={(e) => setPoNotes(e.target.value)} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded" />
              </label>
            </div>
            <div className="space-y-2">
              {poItems.map((it, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center text-xs">
                  <select
                    value={it.productId}
                    onChange={(e) => {
                      const prod = products.find((p) => p.id === Number(e.target.value));
                      const next = [...poItems];
                      next[idx] = { ...next[idx], productId: Number(e.target.value), unitCostPerPack: prod?.defaultCostPerPack ?? 0, taxRatePct: prod?.taxRatePct ?? 18 };
                      setPoItems(next);
                    }}
                    className="col-span-6 px-2 py-1.5 border border-slate-200 rounded"
                  >
                    {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.purchaseUom})</option>)}
                  </select>
                  <input type="number" min={1} value={it.orderedPacks} onChange={(e) => { const next = [...poItems]; next[idx].orderedPacks = Number(e.target.value) || 1; setPoItems(next); }} className="col-span-2 px-2 py-1.5 border border-slate-200 rounded font-mono text-right" placeholder="Packs" />
                  <input type="number" step="0.01" value={it.unitCostPerPack} onChange={(e) => { const next = [...poItems]; next[idx].unitCostPerPack = Number(e.target.value) || 0; setPoItems(next); }} className="col-span-3 px-2 py-1.5 border border-slate-200 rounded font-mono text-right" placeholder="Rate/Pack" />
                  <button type="button" onClick={() => setPoItems(poItems.filter((_, i) => i !== idx))} className="col-span-1 text-slate-400 hover:text-red-600 cursor-pointer flex justify-center"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => products[0] && setPoItems([...poItems, { productId: products[0].id, orderedPacks: 5, unitCostPerPack: products[0].defaultCostPerPack, taxRatePct: products[0].taxRatePct }])}
                className="text-xs font-medium text-[#0E7490] hover:underline cursor-pointer"
              >
                + Add Line Item
              </button>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={() => setShowPoModal(false)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs cursor-pointer">Cancel</button>
              <button type="submit" className="px-5 py-2 rounded-lg bg-[#0E7490] text-white text-xs font-medium cursor-pointer">Send PO</button>
            </div>
          </form>
        </div>
      )}

      {/* Receive GRN Modal */}
      {showGrnModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={submitGrn} className="bg-white border border-slate-200 rounded-lg w-full max-w-4xl p-6 space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Receive Goods (GRN) — Schemes & Meltage Check
              </h2>
              <button type="button" onClick={() => setShowGrnModal(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid sm:grid-cols-3 gap-3 text-xs">
              <label className="text-slate-600">
                Supplier *
                <select required value={grnSupplierId} onChange={(e) => setGrnSupplierId(e.target.value)} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded">
                  <option value="">Select supplier...</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
              <label className="text-slate-600">
                Supplier Invoice No
                <input value={grnInvoiceNo} onChange={(e) => setGrnInvoiceNo(e.target.value)} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded font-mono" />
              </label>
              <label className="text-slate-600">
                Notes
                <input value={grnNotes} onChange={(e) => setGrnNotes(e.target.value)} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded" />
              </label>
            </div>

            <div className="space-y-3">
              {grnLines.map((line, idx) => (
                <div key={idx} className="border border-slate-200 rounded-lg p-3 grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
                  <div className="col-span-2 sm:col-span-3">
                    <span className="text-[11px] text-slate-500">Product</span>
                    <select
                      value={line.productId}
                      onChange={(e) => {
                        const p = products.find((x) => x.id === Number(e.target.value));
                        const next = [...grnLines];
                        next[idx] = { ...next[idx], productId: Number(e.target.value), productName: p?.name ?? '', unitCostPerPack: p?.defaultCostPerPack ?? 0, taxRatePct: p?.taxRatePct ?? 18 };
                        setGrnLines(next);
                      }}
                      className="mt-0.5 w-full px-2 py-1.5 border border-slate-200 rounded"
                    >
                      {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </div>
                  <label className="text-slate-600">
                    Batch No *
                    <input required value={line.batchNo} onChange={(e) => { const next = [...grnLines]; next[idx].batchNo = e.target.value; setGrnLines(next); }} className="mt-0.5 w-full px-2 py-1.5 border border-slate-200 rounded font-mono" />
                  </label>
                  <label className="text-slate-600 col-span-2">
                    Expiry Date *
                    <input type="date" required value={line.expiryDate} onChange={(e) => { const next = [...grnLines]; next[idx].expiryDate = e.target.value; setGrnLines(next); }} className="mt-0.5 w-full px-2 py-1.5 border border-slate-200 rounded" />
                  </label>
                  <label className="text-slate-600">
                    Received Packs
                    <input type="number" min={0} value={line.receivedPacks} onChange={(e) => { const next = [...grnLines]; next[idx].receivedPacks = Number(e.target.value) || 0; setGrnLines(next); }} className="mt-0.5 w-full px-2 py-1.5 border border-slate-200 rounded font-mono" />
                  </label>
                  <label className="text-emerald-700">
                    Free Scheme Packs
                    <input type="number" min={0} value={line.freeSchemePacks} onChange={(e) => { const next = [...grnLines]; next[idx].freeSchemePacks = Number(e.target.value) || 0; setGrnLines(next); }} className="mt-0.5 w-full px-2 py-1.5 border border-slate-200 rounded font-mono" />
                  </label>
                  <label className="text-red-700">
                    Melted Rejected
                    <input type="number" min={0} value={line.meltedPacks} onChange={(e) => { const next = [...grnLines]; next[idx].meltedPacks = Number(e.target.value) || 0; setGrnLines(next); }} className="mt-0.5 w-full px-2 py-1.5 border border-slate-200 rounded font-mono" />
                  </label>
                  <label className="text-slate-600">
                    Cost / Pack (₹)
                    <input type="number" step="0.01" value={line.unitCostPerPack} onChange={(e) => { const next = [...grnLines]; next[idx].unitCostPerPack = Number(e.target.value) || 0; setGrnLines(next); }} className="mt-0.5 w-full px-2 py-1.5 border border-slate-200 rounded font-mono" />
                  </label>
                  <label className="text-slate-600">
                    GST %
                    <input type="number" step="0.01" value={line.taxRatePct} onChange={(e) => { const next = [...grnLines]; next[idx].taxRatePct = Number(e.target.value) || 0; setGrnLines(next); }} className="mt-0.5 w-full px-2 py-1.5 border border-slate-200 rounded font-mono" />
                  </label>
                  <div className="flex items-end justify-end">
                    <button type="button" onClick={() => setGrnLines(grnLines.filter((_, i) => i !== idx))} className="text-slate-400 hover:text-red-600 py-1.5 cursor-pointer text-xs">
                      Remove
                    </button>
                  </div>
                </div>
              ))}
              {!grnPoId && products[0] && (
                <button
                  type="button"
                  onClick={() =>
                    setGrnLines([
                      ...grnLines,
                      {
                        productId: products[0].id,
                        poItemId: null,
                        productName: products[0].name,
                        batchNo: `B-${todayISO().replaceAll('-', '').slice(2)}`,
                        mfgDate: todayISO(),
                        expiryDate: '',
                        receivedPacks: 5,
                        freeSchemePacks: 0,
                        meltedPacks: 0,
                        unitCostPerPack: products[0].defaultCostPerPack,
                        taxRatePct: products[0].taxRatePct,
                      },
                    ])
                  }
                  className="text-xs font-medium text-[#0E7490] hover:underline cursor-pointer"
                >
                  + Add Batch Line
                </button>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={() => setShowGrnModal(false)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs cursor-pointer">Cancel</button>
              <button type="submit" className="px-5 py-2 rounded-lg bg-[#0E7490] text-white text-xs font-medium cursor-pointer">Post GRN to Stock & Ledger</button>
            </div>
          </form>
        </div>
      )}

      {/* Add Supplier Modal */}
      {showSupModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={submitSupplier} className="bg-white border border-slate-200 rounded-lg w-full max-w-md p-6 space-y-3 text-xs">
            <h2 className="font-display text-lg font-semibold text-slate-900">Add Distributor / Supplier</h2>
            <label className="block text-slate-600">Name *<input required value={supForm.name} onChange={(e) => setSupForm({ ...supForm, name: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded" /></label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-slate-600">Contact Person<input value={supForm.contactPerson} onChange={(e) => setSupForm({ ...supForm, contactPerson: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded" /></label>
              <label className="text-slate-600">Phone<input value={supForm.phone} onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded" /></label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-slate-600">GSTIN<input value={supForm.gstin} onChange={(e) => setSupForm({ ...supForm, gstin: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded font-mono" /></label>
              <label className="text-slate-600">Credit Days<input type="number" value={supForm.creditDays} onChange={(e) => setSupForm({ ...supForm, creditDays: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded font-mono" /></label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowSupModal(false)} className="px-4 py-2 rounded-lg border border-slate-200 cursor-pointer">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#0E7490] text-white font-medium cursor-pointer">Save Supplier</button>
            </div>
          </form>
        </div>
      )}

      {/* Supplier Payment Modal */}
      {payGrn && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={submitPayment} className="bg-white border border-slate-200 rounded-lg w-full max-w-md p-6 space-y-3 text-xs">
            <h2 className="font-display text-lg font-semibold text-slate-900">Settle {payGrn.grnNumber}</h2>
            <p className="text-slate-600">{payGrn.supplierName} · Balance due: <span className="font-mono font-semibold">{formatINR2(payGrn.balanceDue)}</span></p>
            <label className="block text-slate-600">Amount (₹) *<input type="number" step="0.01" required value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded font-mono" /></label>
            <label className="block text-slate-600">
              Mode
              <select value={payForm.mode} onChange={(e) => setPayForm({ ...payForm, mode: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded">
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="UPI">UPI</option>
                <option value="CASH">Cash</option>
                <option value="CHEQUE">Cheque</option>
              </select>
            </label>
            <label className="block text-slate-600">Reference / UTR<input value={payForm.referenceNo} onChange={(e) => setPayForm({ ...payForm, referenceNo: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded font-mono" /></label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayGrn(null)} className="px-4 py-2 rounded-lg border border-slate-200 cursor-pointer">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#0E7490] text-white font-medium cursor-pointer">Post Payment</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
