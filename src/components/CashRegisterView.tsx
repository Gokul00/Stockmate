import { useEffect, useState } from 'react';
import { formatINR2 } from '../lib/format.ts';
import { authFetch } from '../lib/firebase.ts';

interface ShiftData {
  id: number;
  shiftDate: string;
  openingCash: number;
  cashExpenses: number;
  cashSalesTotal: number;
  cashRefundsTotal: number;
  upiTotal: number;
  cardTotal: number;
  creditTotal: number;
  expectedCash: number;
  countedCash: number | null;
  varianceCash: number | null;
  status: string;
  notes: string | null;
}

interface CashRegisterViewProps {
  onRefresh: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export function CashRegisterView({ onRefresh, onToast }: CashRegisterViewProps) {
  const [current, setCurrent] = useState<ShiftData | null>(null);
  const [recent, setRecent] = useState<ShiftData[]>([]);
  const [openingCash, setOpeningCash] = useState('2000');
  const [expenseAmt, setExpenseAmt] = useState('');
  const [countedCash, setCountedCash] = useState('');
  const [notes, setNotes] = useState('');

  const loadShift = async () => {
    try {
      const res = await authFetch('/api/shifts/current');
      const data = await res.json();
      if (res.ok) {
        setCurrent(data.currentShift);
        setRecent(data.recentShifts ?? []);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load shift', 'error');
    }
  };

  useEffect(() => {
    loadShift();
  }, []);

  const handleOpen = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch('/api/shifts/open', {
        method: 'POST',
        body: JSON.stringify({ openingCash: Number(openingCash) || 0, notes }),
      });
      if (!res.ok) throw new Error('Failed to open shift');
      setNotes('');
      onToast('Counter cash shift opened.');
      loadShift();
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Open failed', 'error');
    }
  };

  const handleExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!current || !expenseAmt) return;
    try {
      const res = await authFetch(`/api/shifts/${current.id}/expense`, {
        method: 'POST',
        body: JSON.stringify({ amount: Number(expenseAmt) }),
      });
      if (!res.ok) throw new Error('Failed to log expense');
      setExpenseAmt('');
      onToast('Cash expense deducted from expected drawer cash.');
      loadShift();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Expense failed', 'error');
    }
  };

  const handleClose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!current || countedCash === '') return;
    try {
      const res = await authFetch(`/api/shifts/${current.id}/close`, {
        method: 'POST',
        body: JSON.stringify({ countedCash: Number(countedCash), notes }),
      });
      if (!res.ok) throw new Error('Failed to close shift');
      setCountedCash('');
      setNotes('');
      onToast('Shift closed and drawer reconciled.');
      loadShift();
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Close failed', 'error');
    }
  };

  const liveVariance = current && countedCash !== '' ? Number(countedCash) - current.expectedCash : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">Cash Register & Shift Closing</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Expected drawer cash includes only CASH sales minus cash refunds & cash expenses — UPI, Card & Credit are tracked separately
        </p>
      </div>

      {!current ? (
        <form onSubmit={handleOpen} className="bg-white border border-slate-200 rounded-lg p-6 max-w-md space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900">Open Today's Counter Shift</h2>
          <label className="block text-xs text-slate-600">
            Opening Cash Float (₹)
            <input
              type="number"
              min={0}
              step="0.01"
              required
              value={openingCash}
              onChange={(e) => setOpeningCash(e.target.value)}
              className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-md font-mono text-sm"
            />
          </label>
          <label className="block text-xs text-slate-600">
            Notes
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Morning float"
              className="mt-1 w-full px-3 py-2 border border-slate-200 rounded-md text-sm"
            />
          </label>
          <button type="submit" className="w-full py-2.5 rounded-lg bg-[#0E7490] text-white text-sm font-medium cursor-pointer">
            Open Shift
          </button>
        </form>
      ) : (
        <div className="grid lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">Active Shift · {current.shiftDate}</h2>
                <p className="text-xs text-slate-500">Live figures from today's POS bills & returns</p>
              </div>
              <span className="text-xs font-medium text-emerald-700">Open</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div className="border border-slate-200 rounded-md p-3">
                <p className="text-slate-500">Opening Float</p>
                <p className="font-mono tabular-nums text-base font-semibold text-slate-900 mt-1">{formatINR2(current.openingCash)}</p>
              </div>
              <div className="border border-slate-200 rounded-md p-3">
                <p className="text-slate-500">+ Cash Sales</p>
                <p className="font-mono tabular-nums text-base font-semibold text-emerald-700 mt-1">{formatINR2(current.cashSalesTotal)}</p>
              </div>
              <div className="border border-slate-200 rounded-md p-3">
                <p className="text-slate-500">− Cash Refunds</p>
                <p className="font-mono tabular-nums text-base font-semibold text-red-700 mt-1">{formatINR2(current.cashRefundsTotal)}</p>
              </div>
              <div className="border border-slate-200 rounded-md p-3">
                <p className="text-slate-500">− Cash Expenses</p>
                <p className="font-mono tabular-nums text-base font-semibold text-red-700 mt-1">{formatINR2(current.cashExpenses)}</p>
              </div>
              <div className="border border-cyan-200 bg-cyan-50/40 rounded-md p-3 col-span-2">
                <p className="text-cyan-900 font-medium">Expected Drawer Cash</p>
                <p className="font-mono tabular-nums text-xl font-bold text-[#0E7490] mt-1">{formatINR2(current.expectedCash)}</p>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-3 grid grid-cols-3 gap-3 text-xs">
              <div>
                <p className="text-slate-500">UPI (Non-drawer)</p>
                <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">{formatINR2(current.upiTotal)}</p>
              </div>
              <div>
                <p className="text-slate-500">Card (Non-drawer)</p>
                <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">{formatINR2(current.cardTotal)}</p>
              </div>
              <div>
                <p className="text-slate-500">Credit Sales</p>
                <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">{formatINR2(current.creditTotal)}</p>
              </div>
            </div>

            <form onSubmit={handleExpense} className="flex items-end gap-2 border-t border-slate-100 pt-3">
              <label className="text-xs text-slate-600 flex-1">
                Log Petty Cash Expense (₹)
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  value={expenseAmt}
                  onChange={(e) => setExpenseAmt(e.target.value)}
                  placeholder="e.g. Dry ice / cleaning"
                  className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded text-xs font-mono"
                />
              </label>
              <button type="submit" className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap">
                Add Expense
              </button>
            </form>
          </div>

          <form onSubmit={handleClose} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">Close Shift</h2>
            <label className="block text-xs text-slate-600">
              Physical Counted Drawer Cash (₹) *
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={countedCash}
                onChange={(e) => setCountedCash(e.target.value)}
                className="mt-1 w-full px-3 py-2 border border-slate-200 rounded font-mono text-sm"
              />
            </label>
            {liveVariance !== null && (
              <div className="text-xs border border-slate-200 rounded-md p-3 flex justify-between font-mono">
                <span className="text-slate-600">Short / Excess</span>
                <span className={liveVariance < 0 ? 'text-red-700 font-semibold' : liveVariance > 0 ? 'text-emerald-700 font-semibold' : 'text-slate-900'}>
                  {liveVariance > 0 ? `+${formatINR2(liveVariance)}` : formatINR2(liveVariance)}
                </span>
              </div>
            )}
            <label className="block text-xs text-slate-600">
              Closing Notes
              <input value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded text-xs" />
            </label>
            <button type="submit" className="w-full py-2.5 rounded-lg bg-[#0E7490] text-white text-sm font-medium cursor-pointer">
              Reconcile & Close Shift
            </button>
          </form>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <div className="px-4 py-3 border-b border-slate-200">
          <h3 className="font-display text-sm font-semibold text-slate-900">Shift History</h3>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
            <tr>
              <th className="text-left font-medium px-4 py-2.5">Date</th>
              <th className="text-right font-medium px-4 py-2.5">Opening</th>
              <th className="text-right font-medium px-4 py-2.5">Cash Sales</th>
              <th className="text-right font-medium px-4 py-2.5">Expected</th>
              <th className="text-right font-medium px-4 py-2.5">Counted</th>
              <th className="text-right font-medium px-4 py-2.5">Variance</th>
              <th className="text-right font-medium px-4 py-2.5">UPI + Card</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {recent.map((s) => (
              <tr key={s.id}>
                <td className="px-4 py-2 font-mono text-xs">{s.shiftDate} · {s.status}</td>
                <td className="px-4 py-2 text-right font-mono tabular-nums text-xs">{formatINR2(Number(s.openingCash))}</td>
                <td className="px-4 py-2 text-right font-mono tabular-nums text-xs">{formatINR2(Number(s.cashSalesTotal))}</td>
                <td className="px-4 py-2 text-right font-mono tabular-nums text-xs">{formatINR2(Number(s.expectedCash))}</td>
                <td className="px-4 py-2 text-right font-mono tabular-nums text-xs">{s.countedCash !== null ? formatINR2(Number(s.countedCash)) : '—'}</td>
                <td className={`px-4 py-2 text-right font-mono tabular-nums text-xs ${Number(s.varianceCash ?? 0) < 0 ? 'text-red-700' : 'text-slate-700'}`}>
                  {s.varianceCash !== null ? formatINR2(Number(s.varianceCash)) : '—'}
                </td>
                <td className="px-4 py-2 text-right font-mono tabular-nums text-xs text-slate-600">
                  {formatINR2(Number(s.upiTotal) + Number(s.cardTotal))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
