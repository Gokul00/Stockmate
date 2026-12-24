import { useEffect, useState } from 'react';
import { Plus, Download, Upload, AlertTriangle, CheckCircle2, X } from 'lucide-react';
import type { ProductRecord, StockBatchItem } from '../types.ts';
import {
  downloadCsv,
  formatINR2,
  newClientUuid,
  parseCsvText,
  reasonLabel,
  todayISO,
  zoneLabel,
} from '../lib/format.ts';
import { authFetch } from '../lib/firebase.ts';

interface StockViewProps {
  products: ProductRecord[];
  onRefresh: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

type SubTab = 'catalogue' | 'batches' | 'damage' | 'audit' | 'ledger' | 'import';

interface DamageRow {
  id: number;
  entryDate: string;
  reasonCode: string;
  qtyPcs: number;
  totalLossValue: string;
  claimableFromSupplier: boolean;
  claimStatus: string;
  notes: string;
  productName: string;
  sku: string;
  batchNo: string | null;
}

interface LedgerRow {
  id: number;
  txnType: string;
  qtyChangePcs: number;
  unitCostPcs: string;
  referenceType: string;
  reason: string;
  createdBy: string;
  createdAt: string;
  productName: string;
  sku: string;
  batchNo: string | null;
}

export function StockView({ products, onRefresh, onToast }: StockViewProps) {
  const [tab, setTab] = useState<SubTab>('catalogue');
  const [search, setSearch] = useState('');
  const [zoneFilter, setZoneFilter] = useState('ALL');
  const [batches, setBatches] = useState<StockBatchItem[]>([]);
  const [damages, setDamages] = useState<DamageRow[]>([]);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);

  // Product modal
  const [showProdModal, setShowProdModal] = useState(false);
  const [editingProd, setEditingProd] = useState<ProductRecord | null>(null);
  const [prodForm, setProdForm] = useState({
    sku: '',
    barcode: '',
    name: '',
    brand: 'Amul',
    category: 'Cones',
    purchaseUom: 'BOX',
    baseSellUom: 'PCS',
    packSize: '24',
    mrp: '',
    sellingPrice: '',
    defaultCostPerPack: '',
    hsnCode: '21050000',
    taxRatePct: '18',
    storageZone: 'DEEP_FREEZER_-18C',
    freezerCode: 'FZ-01',
    reorderLevelPcs: '48',
    targetStockPcs: '120',
  });

  // Add Batch modal
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [batchForm, setBatchForm] = useState({
    productId: '',
    batchNo: '',
    mfgDate: todayISO(),
    expiryDate: '',
    qtyPcs: '',
    unitCostPcs: '',
  });

  // Damage form
  const [dmgForm, setDmgForm] = useState({
    batchId: '',
    reasonCode: 'FREEZER_MELTAGE',
    qtyPcs: '',
    claimableFromSupplier: false,
    notes: '',
  });

  // Audit state
  const [auditFreezer, setAuditFreezer] = useState('ALL');
  const [counts, setCounts] = useState<Record<number, string>>({});
  const [auditNotes, setAuditNotes] = useState('');

  // Import state
  const [csvText, setCsvText] = useState(
    'sku,name,brand,category,purchaseUom,baseSellUom,packSize,mrp,sellingPrice,defaultCostPerPack,hsnCode,taxRatePct,storageZone,freezerCode,reorderLevelPcs,targetStockPcs,batchNo,expiryDate,openingQtyPcs\nAM-CAS-SLICE,Cassata Slice,Amul,Slices,BOX,PCS,12,60,60,480,21050000,18,DEEP_FREEZER_-18C,FZ-01,24,72,CAS-01,2027-03-15,36'
  );
  const [importPreview, setImportPreview] = useState<{
    totalRows: number;
    validCount: number;
    errorCount: number;
    preview: { rowIndex: number; valid: boolean; errors: string[]; action: string; data: Record<string, unknown> }[];
  } | null>(null);

  const loadAux = async (target: SubTab) => {
    try {
      if (target === 'batches' || target === 'damage' || target === 'audit') {
        const res = await authFetch('/api/batches');
        const data = await res.json();
        if (res.ok) setBatches(data.batches ?? []);
      }
      if (target === 'damage') {
        const res = await authFetch('/api/damages');
        const data = await res.json();
        if (res.ok) setDamages(data.damages ?? []);
      }
      if (target === 'ledger') {
        const res = await authFetch('/api/ledger');
        const data = await res.json();
        if (res.ok) setLedger(data.ledger ?? []);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load stock data', 'error');
    }
  };

  useEffect(() => {
    loadAux(tab);
  }, [tab]);

  const openNewProduct = () => {
    setEditingProd(null);
    setProdForm({
      sku: '',
      barcode: '',
      name: '',
      brand: 'Amul',
      category: 'Cones',
      purchaseUom: 'BOX',
      baseSellUom: 'PCS',
      packSize: '24',
      mrp: '',
      sellingPrice: '',
      defaultCostPerPack: '',
      hsnCode: '21050000',
      taxRatePct: '18',
      storageZone: 'DEEP_FREEZER_-18C',
      freezerCode: 'FZ-01',
      reorderLevelPcs: '48',
      targetStockPcs: '120',
    });
    setShowProdModal(true);
  };

  const openEditProduct = (p: ProductRecord) => {
    setEditingProd(p);
    setProdForm({
      sku: p.sku,
      barcode: p.barcode ?? '',
      name: p.name,
      brand: p.brand,
      category: p.category,
      purchaseUom: p.purchaseUom,
      baseSellUom: p.baseSellUom,
      packSize: String(p.packSize),
      mrp: String(p.mrp),
      sellingPrice: String(p.sellingPrice),
      defaultCostPerPack: String(p.defaultCostPerPack),
      hsnCode: p.hsnCode,
      taxRatePct: String(p.taxRatePct),
      storageZone: p.storageZone,
      freezerCode: p.freezerCode ?? 'FZ-01',
      reorderLevelPcs: String(p.reorderLevelPcs),
      targetStockPcs: String(p.targetStockPcs),
    });
    setShowProdModal(true);
  };

  const saveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const url = editingProd ? `/api/products/${editingProd.id}` : '/api/products';
      const method = editingProd ? 'PUT' : 'POST';
      const res = await authFetch(url, {
        method,
        body: JSON.stringify(prodForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save product');
      setShowProdModal(false);
      onToast(editingProd ? 'Product updated.' : 'Product added to catalogue.');
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed', 'error');
    }
  };

  const saveBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch('/api/batches', {
        method: 'POST',
        body: JSON.stringify(batchForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add batch');
      setShowBatchModal(false);
      setBatchForm({ productId: '', batchNo: '', mfgDate: todayISO(), expiryDate: '', qtyPcs: '', unitCostPcs: '' });
      onToast('Opening batch added to inventory ledger.');
      onRefresh();
      loadAux('batches');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to add batch', 'error');
    }
  };

  const submitDamage = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch('/api/damages', {
        method: 'POST',
        body: JSON.stringify({ ...dmgForm, clientTxnUuid: newClientUuid() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to log damage');
      setDmgForm({ batchId: '', reasonCode: 'FREEZER_MELTAGE', qtyPcs: '', claimableFromSupplier: false, notes: '' });
      onToast('Damage/meltage recorded and deducted from batch.');
      onRefresh();
      loadAux('damage');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to record damage', 'error');
    }
  };

  const markClaimReceived = async (id: number) => {
    try {
      const res = await authFetch(`/api/damages/${id}/claim`, {
        method: 'PUT',
        body: JSON.stringify({ claimStatus: 'CREDIT_NOTE_RECEIVED' }),
      });
      if (!res.ok) throw new Error('Failed to update claim');
      onToast('Marked as supplier credit note received.');
      loadAux('damage');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const submitAudit = async () => {
    const items = Object.entries(counts)
      .filter(([, val]) => val !== '' && Number.isFinite(Number(val)))
      .map(([batchId, counted]) => ({
        batchId: Number(batchId),
        countedQtyPcs: Math.max(0, Number(counted)),
        reason: `Freezer ${auditFreezer} physical count`,
      }));
    if (!items.length) {
      onToast('Enter counted quantity for at least one batch.', 'error');
      return;
    }
    try {
      const res = await authFetch('/api/audits', {
        method: 'POST',
        body: JSON.stringify({
          scopeFreezer: auditFreezer,
          scopeZone: 'ALL',
          notes: auditNotes,
          items,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to post audit');
      setCounts({});
      setAuditNotes('');
      onToast(`Audit posted (net variance ${data.audit.totalVarianceQty} pcs).`);
      onRefresh();
      loadAux('audit');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Audit failed', 'error');
    }
  };

  const handleExportValuation = async () => {
    try {
      const res = await authFetch('/api/export/stock-valuation');
      const data = await res.json();
      if (!res.ok) throw new Error('Failed to export');
      downloadCsv(`stockmate_valuation_${todayISO()}.csv`, data.rows ?? []);
      onToast('Stock & batch valuation CSV downloaded.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Export failed', 'error');
    }
  };

  const handlePreviewImport = async () => {
    const rows = parseCsvText(csvText);
    if (!rows.length) {
      onToast('CSV must contain a header row and at least one data row.', 'error');
      return;
    }
    try {
      const res = await authFetch('/api/products/import-preview', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Preview failed');
      setImportPreview(data);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Preview failed', 'error');
    }
  };

  const handleCommitImport = async () => {
    if (!importPreview) return;
    const validRows = importPreview.preview.filter((p) => p.valid).map((p) => p.data);
    if (!validRows.length) {
      onToast('No valid rows to import.', 'error');
      return;
    }
    try {
      const res = await authFetch('/api/products/import-commit', {
        method: 'POST',
        body: JSON.stringify({ rows: validRows }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Import commit failed');
      setImportPreview(null);
      onToast(
        `Imported: ${data.createdProducts} created, ${data.updatedProducts} updated, ${data.createdBatches} opening batches.`
      );
      onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Commit failed', 'error');
    }
  };

  const filteredProducts = products.filter((p) => {
    if (zoneFilter !== 'ALL' && p.storageZone !== zoneFilter) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      p.name.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      p.brand.toLowerCase().includes(q) ||
      (p.freezerCode ?? '').toLowerCase().includes(q)
    );
  });

  const freezerCodes = ['ALL', ...Array.from(new Set(batches.map((b) => b.freezerCode || 'FZ-01')))];
  const auditBatches = batches.filter(
    (b) => auditFreezer === 'ALL' || (b.freezerCode || 'FZ-01') === auditFreezer
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Stock & Freezers</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Pack-to-piece units, freezer zones, reorder levels, FEFO batches, damage claims & audits
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={handleExportValuation}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export Valuation
          </button>
          <button
            onClick={openNewProduct}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0E7490] text-white text-xs font-medium hover:bg-[#0B5E75] cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Product
          </button>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto w-fit max-w-full">
        {(
          [
            ['catalogue', 'Catalogue & Reorder'],
            ['batches', 'Batches & Expiry'],
            ['damage', 'Damage / Meltage'],
            ['audit', 'Freezer Audit'],
            ['ledger', 'Ledger'],
            ['import', 'CSV Import'],
          ] as [SubTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'catalogue' && (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search SKU, name, brand or freezer code..."
              className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-[#0E7490]"
            />
            <select
              value={zoneFilter}
              onChange={(e) => setZoneFilter(e.target.value)}
              className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-[#0E7490]"
            >
              <option value="ALL">All Storage Zones</option>
              <option value="DEEP_FREEZER_-18C">Deep Freezer -18°C</option>
              <option value="CHILLER_4C">Chiller 4°C</option>
              <option value="AMBIENT">Ambient</option>
            </select>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="text-left font-medium px-4 py-2.5">SKU / Product</th>
                  <th className="text-left font-medium px-4 py-2.5">Pack & Zone</th>
                  <th className="text-left font-medium px-4 py-2.5">On Hand (Pack + Pcs)</th>
                  <th className="text-right font-medium px-4 py-2.5">Reorder / Target</th>
                  <th className="text-right font-medium px-4 py-2.5">MRP / Sell</th>
                  <th className="text-right font-medium px-4 py-2.5">GST / HSN</th>
                  <th className="text-right font-medium px-4 py-2.5">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProducts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-xs text-slate-500">
                      No products yet. Add your first ice cream SKU to get started.
                    </td>
                  </tr>
                ) : (
                  filteredProducts.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-slate-900">{p.name}</p>
                        <p className="text-xs text-slate-500 font-mono">
                          {p.sku} · {p.brand} · {p.category}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-600">
                        <p className="font-mono">1 {p.purchaseUom} = {p.packSize} {p.baseSellUom}</p>
                        <p className="text-slate-500">{zoneLabel(p.storageZone)} · {p.freezerCode || 'FZ'}</p>
                      </td>
                      <td className="px-4 py-2.5">
                        <p className={`font-mono tabular-nums text-xs font-medium ${p.isLowStock ? 'text-amber-700' : 'text-slate-900'}`}>
                          {p.displayQty}
                        </p>
                        {p.hasExpiredStock && (
                          <p className="text-[11px] text-red-700 font-mono">
                            Includes {p.expiredPcs} expired {p.baseSellUom}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs text-slate-700">
                        {p.reorderLevelPcs} / {p.targetStockPcs} {p.baseSellUom}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs">
                        <p className="text-slate-900">{formatINR2(p.sellingPrice)}</p>
                        <p className="text-slate-500">MRP {formatINR2(p.mrp)}</p>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs text-slate-600">
                        <p>{p.taxRatePct}%</p>
                        <p className="text-slate-400">{p.hsnCode}</p>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          onClick={() => openEditProduct(p)}
                          className="text-xs font-medium text-[#0E7490] hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'batches' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              onClick={() => setShowBatchModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0E7490] text-white text-xs font-medium hover:bg-[#0B5E75] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Opening Batch
            </button>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="text-left font-medium px-4 py-2.5">Product</th>
                  <th className="text-left font-medium px-4 py-2.5">Batch No</th>
                  <th className="text-left font-medium px-4 py-2.5">Freezer</th>
                  <th className="text-left font-medium px-4 py-2.5">Expiry</th>
                  <th className="text-right font-medium px-4 py-2.5">On Hand</th>
                  <th className="text-right font-medium px-4 py-2.5">Unit Cost</th>
                  <th className="text-right font-medium px-4 py-2.5">Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {batches.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5">
                      <p className="font-medium text-slate-900">{b.productName}</p>
                      <p className="text-xs text-slate-500 font-mono">{b.sku}</p>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-700">{b.batchNo}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">{b.freezerCode || 'FZ-01'}</td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-xs">
                      <span className={b.isExpired ? 'text-red-700 font-semibold' : b.daysLeft <= 15 ? 'text-amber-700 font-medium' : 'text-slate-700'}>
                        {b.expiryDate} ({b.isExpired ? `Expired ${Math.abs(b.daysLeft)}d` : `${b.daysLeft}d left`})
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs text-slate-900">{b.displayQty}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs text-slate-600">{formatINR2(b.unitCostPcs)}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs font-medium text-slate-900">{formatINR2(b.costValue ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'damage' && (
        <div className="grid lg:grid-cols-3 gap-5 items-start">
          <form onSubmit={submitDamage} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h2 className="font-display text-base font-semibold text-slate-900">Record Damage / Meltage</h2>
            <label className="block text-xs text-slate-600">
              Select Batch
              <select
                required
                value={dmgForm.batchId}
                onChange={(e) => setDmgForm({ ...dmgForm, batchId: e.target.value })}
                className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded-md text-xs"
              >
                <option value="">Choose batch...</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.productName} · {b.batchNo} ({b.qtyOnHandPcs} pcs)
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-slate-600">
              Reason Code
              <select
                value={dmgForm.reasonCode}
                onChange={(e) => setDmgForm({ ...dmgForm, reasonCode: e.target.value })}
                className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded-md text-xs"
              >
                <option value="FREEZER_MELTAGE">Freezer Meltage</option>
                <option value="POWER_FAILURE">Power Failure</option>
                <option value="TRANSIT_DAMAGE">Transit Damage</option>
                <option value="CRUSHED_CONE_CUP">Crushed Cone/Cup</option>
                <option value="EXPIRED_WRITEOFF">Expired Write-off</option>
                <option value="TASTING_SAMPLE">Tasting Sample</option>
              </select>
            </label>
            <label className="block text-xs text-slate-600">
              Quantity (Pieces/Scoops)
              <input
                type="number"
                required
                min={1}
                value={dmgForm.qtyPcs}
                onChange={(e) => setDmgForm({ ...dmgForm, qtyPcs: e.target.value })}
                className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded-md text-xs font-mono"
              />
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={dmgForm.claimableFromSupplier}
                onChange={(e) => setDmgForm({ ...dmgForm, claimableFromSupplier: e.target.checked })}
              />
              Claimable from distributor / supplier
            </label>
            <label className="block text-xs text-slate-600">
              Notes
              <input
                type="text"
                value={dmgForm.notes}
                onChange={(e) => setDmgForm({ ...dmgForm, notes: e.target.value })}
                placeholder="Optional note"
                className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded-md text-xs"
              />
            </label>
            <button
              type="submit"
              className="w-full py-2 rounded-lg bg-[#0E7490] text-white text-sm font-medium hover:bg-[#0B5E75] cursor-pointer"
            >
              Post Write-off
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="text-left font-medium px-4 py-2.5">Date / Item</th>
                  <th className="text-left font-medium px-4 py-2.5">Reason</th>
                  <th className="text-right font-medium px-4 py-2.5">Qty</th>
                  <th className="text-right font-medium px-4 py-2.5">Loss ₹</th>
                  <th className="text-left font-medium px-4 py-2.5">Claim Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {damages.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-500">
                      No meltage or damage write-offs logged.
                    </td>
                  </tr>
                ) : (
                  damages.map((d) => (
                    <tr key={d.id}>
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-slate-900">{d.productName}</p>
                        <p className="text-xs text-slate-500 font-mono">{d.entryDate} · {d.batchNo || '—'}</p>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-700">{reasonLabel(d.reasonCode)}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs">{d.qtyPcs}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs text-red-700">
                        {formatINR2(Number(d.totalLossValue))}
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        {d.claimStatus === 'PENDING_CLAIM' ? (
                          <button
                            onClick={() => markClaimReceived(d.id)}
                            className="text-amber-700 font-medium hover:underline cursor-pointer"
                          >
                            Pending Claim (Mark Received)
                          </button>
                        ) : (
                          <span className="text-slate-600">{d.claimStatus.replaceAll('_', ' ')}</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg p-4">
            <div className="flex items-center gap-3">
              <label className="text-xs text-slate-600 flex items-center gap-2">
                Freezer Scope
                <select
                  value={auditFreezer}
                  onChange={(e) => setAuditFreezer(e.target.value)}
                  className="px-2.5 py-1.5 border border-slate-200 rounded-md text-xs"
                >
                  {freezerCodes.map((fc) => (
                    <option key={fc} value={fc}>
                      {fc === 'ALL' ? 'All Freezers' : fc}
                    </option>
                  ))}
                </select>
              </label>
              <input
                type="text"
                value={auditNotes}
                onChange={(e) => setAuditNotes(e.target.value)}
                placeholder="Audit note (e.g. Weekend closing count)"
                className="px-2.5 py-1.5 border border-slate-200 rounded-md text-xs w-64"
              />
            </div>
            <button
              onClick={submitAudit}
              className="px-4 py-2 rounded-lg bg-[#0E7490] text-white text-xs font-medium hover:bg-[#0B5E75] cursor-pointer whitespace-nowrap"
            >
              Post Audit Adjustments
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="text-left font-medium px-4 py-2.5">Product & Batch</th>
                  <th className="text-left font-medium px-4 py-2.5">Freezer</th>
                  <th className="text-right font-medium px-4 py-2.5">System Qty</th>
                  <th className="text-right font-medium px-4 py-2.5">Counted Qty</th>
                  <th className="text-right font-medium px-4 py-2.5">Variance</th>
                  <th className="text-right font-medium px-4 py-2.5">Variance ₹</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditBatches.map((b) => {
                  const raw = counts[b.id];
                  const hasVal = raw !== undefined && raw !== '';
                  const diff = hasVal ? Number(raw) - b.qtyOnHandPcs : 0;
                  return (
                    <tr key={b.id}>
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-slate-900">{b.productName}</p>
                        <p className="text-xs text-slate-500 font-mono">Batch {b.batchNo} · Exp {b.expiryDate}</p>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-600">{b.freezerCode || 'FZ-01'}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs">{b.qtyOnHandPcs}</td>
                      <td className="px-4 py-2.5 text-right">
                        <input
                          type="number"
                          min={0}
                          placeholder={String(b.qtyOnHandPcs)}
                          value={raw ?? ''}
                          onChange={(e) => setCounts((prev) => ({ ...prev, [b.id]: e.target.value }))}
                          className="w-20 text-right px-2 py-1 border border-slate-200 rounded font-mono tabular-nums text-xs"
                        />
                      </td>
                      <td className={`px-4 py-2.5 text-right font-mono tabular-nums text-xs font-medium ${diff < 0 ? 'text-red-700' : diff > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                        {hasVal ? (diff > 0 ? `+${diff}` : diff) : '—'}
                      </td>
                      <td className={`px-4 py-2.5 text-right font-mono tabular-nums text-xs ${diff < 0 ? 'text-red-700' : diff > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                        {hasVal ? formatINR2(diff * b.unitCostPcs) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'ledger' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="text-left font-medium px-4 py-2.5">Type</th>
                <th className="text-left font-medium px-4 py-2.5">Product & Batch</th>
                <th className="text-right font-medium px-4 py-2.5">Qty Change</th>
                <th className="text-right font-medium px-4 py-2.5">Unit Cost</th>
                <th className="text-left font-medium px-4 py-2.5">Reason / Ref</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ledger.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2 text-xs font-mono text-slate-700">{l.txnType}</td>
                  <td className="px-4 py-2">
                    <p className="text-sm text-slate-900">{l.productName}</p>
                    <p className="text-xs text-slate-500 font-mono">{l.sku} · {l.batchNo || '—'}</p>
                  </td>
                  <td className={`px-4 py-2 text-right font-mono tabular-nums text-xs font-semibold ${l.qtyChangePcs >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                    {l.qtyChangePcs > 0 ? `+${l.qtyChangePcs}` : l.qtyChangePcs}
                  </td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums text-xs text-slate-600">
                    {formatINR2(Number(l.unitCostPcs))}
                  </td>
                  <td className="px-4 py-2 text-xs text-slate-600">{l.reason || l.referenceType}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'import' && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              2-Step Catalogue & Opening Stock CSV Import
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Paste CSV rows or upload a file. Preview checks every row for pricing, duplicate SKUs, and required expiry dates before writing to PostgreSQL.
            </p>
          </div>
          <textarea
            rows={7}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="w-full p-3 border border-slate-200 rounded-lg font-mono text-xs focus:outline-none focus:border-[#0E7490]"
          />
          <div className="flex items-center gap-3">
            <button
              onClick={handlePreviewImport}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              Step 1: Dry-Run Preview
            </button>
            {importPreview && importPreview.validCount > 0 && (
              <button
                onClick={handleCommitImport}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7490] text-white text-sm font-medium hover:bg-[#0B5E75] cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                Step 2: Commit {importPreview.validCount} Valid Rows
              </button>
            )}
          </div>

          {importPreview && (
            <div className="border-t border-slate-100 pt-4 space-y-2">
              <p className="text-xs text-slate-600 font-mono">
                Total: {importPreview.totalRows} · Valid: {importPreview.validCount} · Errors: {importPreview.errorCount}
              </p>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {importPreview.preview.map((row) => (
                  <div key={row.rowIndex} className="px-3 py-2 text-xs flex items-start justify-between gap-3">
                    <div>
                      <span className="font-mono text-slate-500 mr-2">Row {row.rowIndex}</span>
                      <span className="font-medium text-slate-900">
                        {String(row.data.sku ?? '')} — {String(row.data.name ?? '')}
                      </span>
                      {!row.valid && (
                        <p className="text-red-700 mt-0.5 flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          {row.errors.join('; ')}
                        </p>
                      )}
                    </div>
                    <span className={row.valid ? 'text-emerald-700 font-mono' : 'text-red-700 font-mono'}>
                      {row.valid ? row.action : 'ERROR'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Add/Edit Product Modal */}
      {showProdModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={saveProduct} className="bg-white border border-slate-200 rounded-lg w-full max-w-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-slate-900">
                {editingProd ? 'Edit Ice Cream SKU & Reorder Level' : 'Add New Ice Cream SKU'}
              </h2>
              <button type="button" onClick={() => setShowProdModal(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid sm:grid-cols-3 gap-3 text-xs">
              <label className="text-slate-600">
                SKU *
                <input required value={prodForm.sku} onChange={(e) => setProdForm({ ...prodForm, sku: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded font-mono" />
              </label>
              <label className="text-slate-600 sm:col-span-2">
                Product Name *
                <input required value={prodForm.name} onChange={(e) => setProdForm({ ...prodForm, name: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded" />
              </label>
              <label className="text-slate-600">
                Brand
                <input value={prodForm.brand} onChange={(e) => setProdForm({ ...prodForm, brand: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded" />
              </label>
              <label className="text-slate-600">
                Category
                <input value={prodForm.category} onChange={(e) => setProdForm({ ...prodForm, category: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded" />
              </label>
              <label className="text-slate-600">
                Barcode
                <input value={prodForm.barcode} onChange={(e) => setProdForm({ ...prodForm, barcode: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded font-mono" />
              </label>
              <label className="text-slate-600">
                Purchase UOM
                <input value={prodForm.purchaseUom} onChange={(e) => setProdForm({ ...prodForm, purchaseUom: e.target.value })} placeholder="BOX / TUB" className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded font-mono" />
              </label>
              <label className="text-slate-600">
                Base Sell UOM
                <input value={prodForm.baseSellUom} onChange={(e) => setProdForm({ ...prodForm, baseSellUom: e.target.value })} placeholder="PCS / SCOOP" className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded font-mono" />
              </label>
              <label className="text-slate-600">
                Pack Size (pcs/pack) *
                <input type="number" min={1} required value={prodForm.packSize} onChange={(e) => setProdForm({ ...prodForm, packSize: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded font-mono" />
              </label>
              <label className="text-slate-600">
                MRP (₹/pc) *
                <input type="number" step="0.01" required value={prodForm.mrp} onChange={(e) => setProdForm({ ...prodForm, mrp: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded font-mono" />
              </label>
              <label className="text-slate-600">
                Selling Price (₹/pc) *
                <input type="number" step="0.01" required value={prodForm.sellingPrice} onChange={(e) => setProdForm({ ...prodForm, sellingPrice: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded font-mono" />
              </label>
              <label className="text-slate-600">
                Default Cost / Pack (₹) *
                <input type="number" step="0.01" required value={prodForm.defaultCostPerPack} onChange={(e) => setProdForm({ ...prodForm, defaultCostPerPack: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded font-mono" />
              </label>
              <label className="text-slate-600">
                HSN Code
                <input value={prodForm.hsnCode} onChange={(e) => setProdForm({ ...prodForm, hsnCode: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded font-mono" />
              </label>
              <label className="text-slate-600">
                GST Slab (%)
                <select value={prodForm.taxRatePct} onChange={(e) => setProdForm({ ...prodForm, taxRatePct: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded font-mono">
                  <option value="0">0%</option>
                  <option value="5">5%</option>
                  <option value="12">12%</option>
                  <option value="18">18%</option>
                  <option value="28">28%</option>
                </select>
              </label>
              <label className="text-slate-600">
                Storage Zone
                <select value={prodForm.storageZone} onChange={(e) => setProdForm({ ...prodForm, storageZone: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded">
                  <option value="DEEP_FREEZER_-18C">Deep Freezer -18°C</option>
                  <option value="CHILLER_4C">Chiller 4°C</option>
                  <option value="AMBIENT">Ambient</option>
                </select>
              </label>
              <label className="text-slate-600">
                Freezer Code
                <input value={prodForm.freezerCode} onChange={(e) => setProdForm({ ...prodForm, freezerCode: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded font-mono" />
              </label>
              <label className="text-slate-600">
                Reorder Level (pcs) *
                <input type="number" min={0} required value={prodForm.reorderLevelPcs} onChange={(e) => setProdForm({ ...prodForm, reorderLevelPcs: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded font-mono" />
              </label>
              <label className="text-slate-600">
                Target Stock (pcs) *
                <input type="number" min={0} required value={prodForm.targetStockPcs} onChange={(e) => setProdForm({ ...prodForm, targetStockPcs: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded font-mono" />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={() => setShowProdModal(false)} className="px-4 py-2 rounded-lg border border-slate-200 text-sm text-slate-700 cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-5 py-2 rounded-lg bg-[#0E7490] text-white text-sm font-medium hover:bg-[#0B5E75] cursor-pointer">
                Save Product
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Opening Batch Modal */}
      {showBatchModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={saveBatch} className="bg-white border border-slate-200 rounded-lg w-full max-w-md p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-slate-900">Add Opening Stock Batch</h2>
              <button type="button" onClick={() => setShowBatchModal(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block text-xs text-slate-600">
              Product *
              <select required value={batchForm.productId} onChange={(e) => setBatchForm({ ...batchForm, productId: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded text-xs">
                <option value="">Select product...</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-slate-600">
              Batch No *
              <input required value={batchForm.batchNo} onChange={(e) => setBatchForm({ ...batchForm, batchNo: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded text-xs font-mono" />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs text-slate-600">
                Mfg Date
                <input type="date" value={batchForm.mfgDate} onChange={(e) => setBatchForm({ ...batchForm, mfgDate: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded text-xs" />
              </label>
              <label className="block text-xs text-slate-600">
                Expiry Date *
                <input type="date" required value={batchForm.expiryDate} onChange={(e) => setBatchForm({ ...batchForm, expiryDate: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded text-xs" />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs text-slate-600">
                Quantity (Pcs) *
                <input type="number" min={1} required value={batchForm.qtyPcs} onChange={(e) => setBatchForm({ ...batchForm, qtyPcs: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded text-xs font-mono" />
              </label>
              <label className="block text-xs text-slate-600">
                Unit Cost (₹/pc) *
                <input type="number" step="0.01" min={0} required value={batchForm.unitCostPcs} onChange={(e) => setBatchForm({ ...batchForm, unitCostPcs: e.target.value })} className="mt-1 w-full px-2.5 py-2 border border-slate-200 rounded text-xs font-mono" />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowBatchModal(false)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs text-slate-700 cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#0E7490] text-white text-xs font-medium cursor-pointer">
                Save Batch
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
