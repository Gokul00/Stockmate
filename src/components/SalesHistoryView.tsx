import { useEffect, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import type { SaleRecord } from '../types.ts';
import { formatINR2 } from '../lib/format.ts';
import { authFetch } from '../lib/firebase.ts';

interface SalesHistoryViewProps {
  onRefresh: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export function SalesHistoryView({ onRefresh, onToast }: SalesHistoryViewProps) {
  const [salesList, setSalesList] = useState<SaleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<SaleRecord | null>(null);
  const [retItemId, setRetItemId] = useState('');
  const [retQty, setRetQty] = useState('1');
  const [retMode, setRetMode] = useState<'CASH' | 'UPI' | 'CREDIT_NOTE'>('CASH');
  const [retReason, setRetReason] = useState('Customer return');

  const loadSales = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/sales');
      const data = await res.json();
      if (res.ok) setSalesList(data.sales ?? []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load sales', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSales();
  }, []);

  const submitReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !retItemId) return;
    try {
      const res = await authFetch(`/api/sales/${selected.id}/return`, {
        method: 'POST',
        body: JSON.stringify({
          saleItemId: Number(retItemId),
          returnQtyPcs: Number(retQty),
          refundMode: retMode,
          reason: retReason,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Return failed');
      onToast('Item returned and exact allocated stock batch restored.');
      setSelected(null);
      loadSales();
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Return failed', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">Sales & Returns</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Invoice history with GST split, payment breakdown, exact batch COGS & return-to-batch restore
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
            <tr>
              <th className="text-left font-medium px-4 py-2.5">Invoice / Date</th>
              <th className="text-left font-medium px-4 py-2.5">Customer</th>
              <th className="text-left font-medium px-4 py-2.5">Payment Split</th>
              <th className="text-right font-medium px-4 py-2.5">GST</th>
              <th className="text-right font-medium px-4 py-2.5">Total</th>
              <th className="text-right font-medium px-4 py-2.5">Gross Profit</th>
              <th className="text-left font-medium px-4 py-2.5">Status</th>
              <th className="text-right font-medium px-4 py-2.5">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr><td colSpan={8} className="px-4 py-10 text-center text-xs text-slate-500">Loading invoices...</td></tr>
            ) : salesList.length === 0 ? (
              <tr><td colSpan={8} className="px-4 py-10 text-center text-xs text-slate-500">No invoices yet. Complete a sale in Point of Sale.</td></tr>
            ) : (
              salesList.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5">
                    <p className="font-mono text-xs font-semibold text-slate-900">{s.invoiceNo}</p>
                    <p className="text-[11px] text-slate-500 font-mono">{s.saleDate}</p>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-700">{s.customerName || 'Walk-in'}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-600 font-mono">
                    {s.payments.map((p) => `${p.mode} ${formatINR2(p.amount)}`).join(' · ')}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs text-slate-600">
                    {formatINR2(s.cgstTotal + s.sgstTotal)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs font-semibold text-slate-900">
                    {formatINR2(s.grandTotal)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs text-emerald-700">
                    {formatINR2(s.grossProfit)}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">{s.status.replaceAll('_', ' ')}</td>
                  <td className="px-4 py-2.5 text-right">
                    {s.status !== 'RETURNED' && (
                      <button
                        onClick={() => {
                          setSelected(s);
                          const returnable = s.items.find((i) => i.qtyPcs > i.returnedQtyPcs);
                          setRetItemId(returnable ? String(returnable.id) : '');
                          setRetQty('1');
                        }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#0E7490] hover:underline cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Return
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {selected && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={submitReturn} className="bg-white border border-slate-200 rounded-lg w-full max-w-md p-6 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Return — {selected.invoiceNo}
              </h2>
              <button type="button" onClick={() => setSelected(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <p className="text-slate-500">
              Restores the exact original batch(es) allocated during checkout and posts RETURN_IN to the ledger.
            </p>
            <label className="block text-slate-600">
              Invoice Line Item
              <select required value={retItemId} onChange={(e) => setRetItemId(e.target.value)} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded">
                {selected.items
                  .filter((i) => i.qtyPcs > i.returnedQtyPcs)
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.productName} ({i.qtyPcs - i.returnedQtyPcs} returnable)
                    </option>
                  ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-slate-600">
                Return Qty
                <input type="number" min={1} required value={retQty} onChange={(e) => setRetQty(e.target.value)} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded font-mono" />
              </label>
              <label className="text-slate-600">
                Refund Mode
                <select value={retMode} onChange={(e) => setRetMode(e.target.value as 'CASH' | 'UPI' | 'CREDIT_NOTE')} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded">
                  <option value="CASH">Cash (Drawer)</option>
                  <option value="UPI">UPI</option>
                  <option value="CREDIT_NOTE">Credit Note</option>
                </select>
              </label>
            </div>
            <label className="block text-slate-600">
              Reason
              <input value={retReason} onChange={(e) => setRetReason(e.target.value)} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded" />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSelected(null)} className="px-4 py-2 rounded-lg border border-slate-200 cursor-pointer">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#0E7490] text-white font-medium cursor-pointer">Confirm Return</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
