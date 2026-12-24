import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from './src/db/index.ts';
import {
  cashShifts,
  damageEntries,
  inventoryLedger,
  products,
  purchaseOrderItems,
  purchaseOrders,
  purchaseReceiptItems,
  purchaseReceipts,
  saleBatchAllocations,
  saleItems,
  salePayments,
  saleReturns,
  sales,
  stockAuditItems,
  stockAudits,
  stockBatches,
  storeMembers,
  stores,
  supplierPayments,
  suppliers,
} from './src/db/schema.ts';
import {
  addDaysISO,
  formatPackQty,
  getOrCreateStoreContext,
  seedStarterIceCreamStore,
  todayISO,
  type StoreRole,
} from './src/db/store.ts';
import { getOverviewStats, getReportData } from './src/db/reports.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '5mb' }));

// Helper to resolve authenticated store & role
async function resolveStore(req: AuthRequest) {
  const user = req.user!;
  const rawStoreId = req.headers['x-store-id'];
  const requestedStoreId =
    typeof rawStoreId === 'string' && /^\d+$/.test(rawStoreId) ? Number(rawStoreId) : undefined;
  return getOrCreateStoreContext(
    {
      uid: user.uid,
      email: user.email,
      name: user.name,
      picture: user.picture,
    },
    requestedStoreId
  );
}

function allowRoles(role: StoreRole, allowed: StoreRole[], res: express.Response): boolean {
  if (!allowed.includes(role)) {
    res.status(403).json({ error: `Permission denied for role ${role}.` });
    return false;
  }
  return true;
}

function sendError(res: express.Response, status: number, error: unknown, fallback = 'Request failed') {
  console.error(fallback, error);
  if (error instanceof Error && error.message === 'ACCESS_DISABLED') {
    res.status(403).json({ error: 'Your staff account has been deactivated by the store owner.' });
    return;
  }
  const msg = error instanceof Error ? error.message : fallback;
  res.status(status).json({ error: msg });
}

function daysBetween(fromISO: string, toISO: string): number {
  const a = new Date(`${fromISO}T00:00:00Z`).getTime();
  const b = new Date(`${toISO}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86400000);
}

// Health endpoint (public)
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// Bootstrap & Store
app.get('/api/bootstrap', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { user, store, role, memberships } = await resolveStore(req);
    const overview = await getOverviewStats(store.id);
    const hideProfit = role === 'CASHIER' || role === 'STOREKEEPER';
    res.json({
      user,
      store,
      role,
      memberships,
      overview: hideProfit
        ? {
            ...overview,
            todayProfitTotal: 0,
            monthProfitTotal: 0,
            dailySeries: overview.dailySeries.map((d) => ({ ...d, profit: 0 })),
          }
        : overview,
    });
  } catch (err) {
    sendError(res, 500, err, 'Failed to load workspace');
  }
});

app.put('/api/store', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store, role } = await resolveStore(req);
    if (!allowRoles(role, ['OWNER'], res)) return;
    const schema = z.object({
      name: z.string().min(1).max(120),
      gstin: z.string().max(30).optional().default(''),
      phone: z.string().max(30).optional().default(''),
      address: z.string().max(240).optional().default(''),
    });
    const parsed = schema.parse(req.body);
    const [updated] = await db
      .update(stores)
      .set(parsed)
      .where(eq(stores.id, store.id))
      .returning();
    res.json({ store: updated });
  } catch (err) {
    sendError(res, 400, err, 'Failed to update store');
  }
});

// Multi-Staff Management (Owner controls invites, roles, and deactivation)
app.get('/api/staff', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store, role } = await resolveStore(req);
    if (!allowRoles(role, ['OWNER', 'MANAGER'], res)) return;
    const rows = await db
      .select({
        id: storeMembers.id,
        email: storeMembers.email,
        displayName: storeMembers.displayName,
        role: storeMembers.role,
        active: storeMembers.active,
        userId: storeMembers.userId,
        invitedBy: storeMembers.invitedBy,
        createdAt: storeMembers.createdAt,
      })
      .from(storeMembers)
      .where(eq(storeMembers.storeId, store.id))
      .orderBy(storeMembers.createdAt);
    res.json({ staff: rows });
  } catch (err) {
    sendError(res, 500, err, 'Failed to load staff accounts');
  }
});

app.post('/api/staff', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { user, store, role } = await resolveStore(req);
    if (!allowRoles(role, ['OWNER'], res)) return;
    const data = z
      .object({
        email: z.string().email().max(160),
        displayName: z.string().max(120).optional().default(''),
        role: z.enum(['MANAGER', 'CASHIER', 'STOREKEEPER']),
      })
      .parse(req.body);

    const normalizedEmail = data.email.trim().toLowerCase();
    const [member] = await db
      .insert(storeMembers)
      .values({
        storeId: store.id,
        email: normalizedEmail,
        displayName: data.displayName.trim() || normalizedEmail.split('@')[0],
        role: data.role,
        active: true,
        invitedBy: user.email,
      })
      .onConflictDoUpdate({
        target: [storeMembers.storeId, storeMembers.email],
        set: {
          role: data.role,
          displayName: data.displayName.trim() || normalizedEmail.split('@')[0],
          active: true,
          updatedAt: new Date(),
        },
      })
      .returning();

    res.status(201).json({ member });
  } catch (err) {
    sendError(res, 400, err, 'Failed to invite staff member');
  }
});

app.put('/api/staff/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store, role } = await resolveStore(req);
    if (!allowRoles(role, ['OWNER'], res)) return;
    const memberId = Number(req.params.id);
    const data = z
      .object({
        role: z.enum(['MANAGER', 'CASHIER', 'STOREKEEPER']).optional(),
        active: z.boolean().optional(),
        displayName: z.string().max(120).optional(),
      })
      .parse(req.body);

    const [existing] = await db
      .select()
      .from(storeMembers)
      .where(and(eq(storeMembers.id, memberId), eq(storeMembers.storeId, store.id)))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Staff member not found' });
      return;
    }
    if (existing.role === 'OWNER') {
      res.status(400).json({ error: 'Owner account cannot be modified or deactivated.' });
      return;
    }

    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (data.role !== undefined) patch.role = data.role;
    if (data.active !== undefined) patch.active = data.active;
    if (data.displayName !== undefined) patch.displayName = data.displayName.trim();

    const [updated] = await db
      .update(storeMembers)
      .set(patch)
      .where(eq(storeMembers.id, existing.id))
      .returning();
    res.json({ member: updated });
  } catch (err) {
    sendError(res, 400, err, 'Failed to update staff account');
  }
});

app.delete('/api/staff/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store, role } = await resolveStore(req);
    if (!allowRoles(role, ['OWNER'], res)) return;
    const memberId = Number(req.params.id);
    const [existing] = await db
      .select()
      .from(storeMembers)
      .where(and(eq(storeMembers.id, memberId), eq(storeMembers.storeId, store.id)))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Staff member not found' });
      return;
    }
    if (existing.role === 'OWNER') {
      res.status(400).json({ error: 'Owner account cannot be removed.' });
      return;
    }
    await db.delete(storeMembers).where(eq(storeMembers.id, existing.id));
    res.json({ removed: true });
  } catch (err) {
    sendError(res, 400, err, 'Failed to remove staff account');
  }
});

// Server-side RBAC gate for operational routes
app.use('/api', requireAuth, async (req: AuthRequest, res, next) => {
  const pathUrl = req.path;
  const method = req.method;
  if (
    pathUrl === '/bootstrap' ||
    pathUrl === '/store' ||
    pathUrl.startsWith('/staff') ||
    pathUrl === '/health'
  ) {
    next();
    return;
  }
  try {
    const { role } = await resolveStore(req);
    const isWrite = method !== 'GET';
    if (isWrite && pathUrl.startsWith('/seed-starter') && !allowRoles(role, ['OWNER'], res)) return;
    if (isWrite && (pathUrl.startsWith('/products') || pathUrl.startsWith('/batches') || pathUrl.startsWith('/damages') || pathUrl.startsWith('/audits'))) {
      if (!allowRoles(role, ['OWNER', 'MANAGER', 'STOREKEEPER'], res)) return;
    }
    if (isWrite && (pathUrl.startsWith('/suppliers') || pathUrl.startsWith('/purchase-orders') || pathUrl.startsWith('/grns'))) {
      if (!allowRoles(role, ['OWNER', 'MANAGER', 'STOREKEEPER'], res)) return;
    }
    if (isWrite && pathUrl.startsWith('/supplier-payments')) {
      if (!allowRoles(role, ['OWNER', 'MANAGER'], res)) return;
    }
    if (isWrite && (pathUrl.startsWith('/sales') || pathUrl.startsWith('/shifts'))) {
      if (!allowRoles(role, ['OWNER', 'MANAGER', 'CASHIER'], res)) return;
    }
    if (pathUrl.startsWith('/export/') && !allowRoles(role, ['OWNER', 'MANAGER', 'STOREKEEPER'], res)) {
      return;
    }
    next();
  } catch (err) {
    sendError(res, 403, err, 'Access denied');
  }
});

app.post('/api/seed-starter', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { user, store, role } = await resolveStore(req);
    if (!allowRoles(role, ['OWNER'], res)) return;
    const result = await seedStarterIceCreamStore(store.id, user.email);
    res.json(result);
  } catch (err) {
    sendError(res, 500, err, 'Failed to seed starter catalogue');
  }
});

// Products & Stock
app.get('/api/products', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const today = todayISO();
    const [prodRows, batchRows] = await Promise.all([
      db.select().from(products).where(eq(products.storeId, store.id)).orderBy(products.name),
      db
        .select()
        .from(stockBatches)
        .where(and(eq(stockBatches.storeId, store.id), sql`${stockBatches.qtyOnHandPcs} > 0`))
        .orderBy(stockBatches.expiryDate),
    ]);

    const byProd = new Map<number, typeof batchRows>();
    for (const b of batchRows) {
      const list = byProd.get(b.productId) ?? [];
      list.push(b);
      byProd.set(b.productId, list);
    }

    const enriched = prodRows.map((p) => {
      const batches = byProd.get(p.id) ?? [];
      let totalOnHandPcs = 0;
      let sellablePcs = 0;
      let expiredPcs = 0;
      let earliestSellableExpiry: string | null = null;
      let earliestDaysLeft: number | null = null;
      let costValue = 0;

      for (const b of batches) {
        totalOnHandPcs += b.qtyOnHandPcs;
        costValue += b.qtyOnHandPcs * Number(b.unitCostPcs);
        const dl = daysBetween(today, b.expiryDate);
        if (dl < 0) {
          expiredPcs += b.qtyOnHandPcs;
        } else {
          sellablePcs += b.qtyOnHandPcs;
          if (!earliestSellableExpiry) {
            earliestSellableExpiry = b.expiryDate;
            earliestDaysLeft = dl;
          }
        }
      }

      return {
        ...p,
        mrp: Number(p.mrp),
        sellingPrice: Number(p.sellingPrice),
        defaultCostPerPack: Number(p.defaultCostPerPack),
        taxRatePct: Number(p.taxRatePct),
        costPerPieceEstimate: Number((Number(p.defaultCostPerPack) / Math.max(1, p.packSize)).toFixed(2)),
        totalOnHandPcs,
        sellablePcs,
        expiredPcs,
        displayQty: formatPackQty(totalOnHandPcs, p.packSize, p.purchaseUom, p.baseSellUom),
        sellableDisplayQty: formatPackQty(sellablePcs, p.packSize, p.purchaseUom, p.baseSellUom),
        costValue: Number(costValue.toFixed(2)),
        earliestSellableExpiry,
        earliestDaysLeft,
        isLowStock: sellablePcs <= p.reorderLevelPcs,
        hasExpiredStock: expiredPcs > 0,
        activeBatches: batches.map((b) => ({
          ...b,
          unitCostPcs: Number(b.unitCostPcs),
          mrp: Number(b.mrp),
          daysLeft: daysBetween(today, b.expiryDate),
          isExpired: b.expiryDate < today,
        })),
      };
    });

    res.json({ products: enriched });
  } catch (err) {
    sendError(res, 500, err, 'Failed to fetch products');
  }
});

const productSchema = z.object({
  sku: z.string().min(1).max(60),
  barcode: z.string().max(60).optional().default(''),
  name: z.string().min(1).max(160),
  brand: z.string().min(1).max(80).default('House'),
  category: z.string().min(1).max(80).default('Cones'),
  purchaseUom: z.string().min(1).max(30).default('BOX'),
  baseSellUom: z.string().min(1).max(30).default('PCS'),
  packSize: z.coerce.number().int().min(1).max(10000),
  mrp: z.coerce.number().min(0),
  sellingPrice: z.coerce.number().min(0),
  defaultCostPerPack: z.coerce.number().min(0),
  hsnCode: z.string().min(1).max(20).default('21050000'),
  taxRatePct: z.coerce.number().min(0).max(28).default(18),
  storageZone: z.enum(['DEEP_FREEZER_-18C', 'CHILLER_4C', 'AMBIENT']).default('DEEP_FREEZER_-18C'),
  freezerCode: z.string().max(30).optional().default('FZ-01'),
  reorderLevelPcs: z.coerce.number().int().min(0).default(24),
  targetStockPcs: z.coerce.number().int().min(0).default(72),
});

app.post('/api/products', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const data = productSchema.parse(req.body);
    const [created] = await db
      .insert(products)
      .values({
        storeId: store.id,
        sku: data.sku.trim().toUpperCase(),
        barcode: data.barcode.trim(),
        name: data.name.trim(),
        brand: data.brand.trim(),
        category: data.category.trim(),
        purchaseUom: data.purchaseUom.trim().toUpperCase(),
        baseSellUom: data.baseSellUom.trim().toUpperCase(),
        packSize: data.packSize,
        mrp: data.mrp.toFixed(2),
        sellingPrice: data.sellingPrice.toFixed(2),
        defaultCostPerPack: data.defaultCostPerPack.toFixed(2),
        hsnCode: data.hsnCode.trim(),
        taxRatePct: data.taxRatePct.toFixed(2),
        storageZone: data.storageZone,
        freezerCode: data.freezerCode.trim(),
        reorderLevelPcs: data.reorderLevelPcs,
        targetStockPcs: data.targetStockPcs,
      })
      .returning();
    res.status(201).json({ product: created });
  } catch (err) {
    sendError(res, 400, err, 'Failed to create product (ensure SKU is unique)');
  }
});

app.put('/api/products/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const id = Number(req.params.id);
    const data = productSchema.partial().parse(req.body);
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (data.sku !== undefined) patch.sku = data.sku.trim().toUpperCase();
    if (data.barcode !== undefined) patch.barcode = data.barcode.trim();
    if (data.name !== undefined) patch.name = data.name.trim();
    if (data.brand !== undefined) patch.brand = data.brand.trim();
    if (data.category !== undefined) patch.category = data.category.trim();
    if (data.purchaseUom !== undefined) patch.purchaseUom = data.purchaseUom.trim().toUpperCase();
    if (data.baseSellUom !== undefined) patch.baseSellUom = data.baseSellUom.trim().toUpperCase();
    if (data.packSize !== undefined) patch.packSize = data.packSize;
    if (data.mrp !== undefined) patch.mrp = data.mrp.toFixed(2);
    if (data.sellingPrice !== undefined) patch.sellingPrice = data.sellingPrice.toFixed(2);
    if (data.defaultCostPerPack !== undefined) patch.defaultCostPerPack = data.defaultCostPerPack.toFixed(2);
    if (data.hsnCode !== undefined) patch.hsnCode = data.hsnCode.trim();
    if (data.taxRatePct !== undefined) patch.taxRatePct = data.taxRatePct.toFixed(2);
    if (data.storageZone !== undefined) patch.storageZone = data.storageZone;
    if (data.freezerCode !== undefined) patch.freezerCode = data.freezerCode.trim();
    if (data.reorderLevelPcs !== undefined) patch.reorderLevelPcs = data.reorderLevelPcs;
    if (data.targetStockPcs !== undefined) patch.targetStockPcs = data.targetStockPcs;

    const [updated] = await db
      .update(products)
      .set(patch)
      .where(and(eq(products.id, id), eq(products.storeId, store.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    res.json({ product: updated });
  } catch (err) {
    sendError(res, 400, err, 'Failed to update product');
  }
});

// 2-Step CSV Import (Dry-Run Preview -> Commit)
const importRowSchema = z.object({
  sku: z.string().min(1),
  name: z.string().min(1),
  brand: z.string().optional().default('House'),
  category: z.string().optional().default('Cones'),
  barcode: z.string().optional().default(''),
  purchaseUom: z.string().optional().default('BOX'),
  baseSellUom: z.string().optional().default('PCS'),
  packSize: z.coerce.number().int().min(1).default(12),
  mrp: z.coerce.number().min(0),
  sellingPrice: z.coerce.number().min(0),
  defaultCostPerPack: z.coerce.number().min(0).default(0),
  hsnCode: z.string().optional().default('21050000'),
  taxRatePct: z.coerce.number().min(0).max(28).default(18),
  storageZone: z.enum(['DEEP_FREEZER_-18C', 'CHILLER_4C', 'AMBIENT']).optional().default('DEEP_FREEZER_-18C'),
  freezerCode: z.string().optional().default('FZ-01'),
  reorderLevelPcs: z.coerce.number().int().min(0).optional().default(24),
  targetStockPcs: z.coerce.number().int().min(0).optional().default(72),
  batchNo: z.string().optional().default(''),
  expiryDate: z.string().optional().default(''),
  openingQtyPcs: z.coerce.number().int().min(0).optional().default(0),
  unitCostPcs: z.coerce.number().min(0).optional(),
});

app.post('/api/products/import-preview', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const rawRows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const existing = await db
      .select({ sku: products.sku, barcode: products.barcode })
      .from(products)
      .where(eq(products.storeId, store.id));
    const existingSkus = new Set(existing.map((e) => e.sku.toUpperCase()));
    const seenSkus = new Set<string>();

    const preview = rawRows.map((raw: unknown, idx: number) => {
      const result = importRowSchema.safeParse(raw);
      const errors: string[] = [];
      if (!result.success) {
        errors.push(...result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
        return { rowIndex: idx + 1, valid: false, errors, data: raw, action: 'ERROR' };
      }
      const d = result.data;
      const skuUpper = d.sku.trim().toUpperCase();
      if (seenSkus.has(skuUpper)) errors.push(`Duplicate SKU in CSV: ${skuUpper}`);
      seenSkus.add(skuUpper);
      if (d.sellingPrice > d.mrp && d.mrp > 0) errors.push('Selling price exceeds MRP');
      if (d.openingQtyPcs > 0 && !d.expiryDate) errors.push('Expiry date required for opening stock');
      const action = existingSkus.has(skuUpper) ? 'UPDATE_OR_ADD_BATCH' : 'CREATE';
      return {
        rowIndex: idx + 1,
        valid: errors.length === 0,
        errors,
        action,
        data: { ...d, sku: skuUpper },
      };
    });

    res.json({
      totalRows: preview.length,
      validCount: preview.filter((p: { valid: boolean }) => p.valid).length,
      errorCount: preview.filter((p: { valid: boolean }) => !p.valid).length,
      preview,
    });
  } catch (err) {
    sendError(res, 400, err, 'Failed to preview import');
  }
});

app.post('/api/products/import-commit', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { user, store } = await resolveStore(req);
    const rows = z.array(importRowSchema).parse(req.body?.rows ?? []);
    const result = await db.transaction(async (tx) => {
      let createdProducts = 0;
      let updatedProducts = 0;
      let createdBatches = 0;

      for (const r of rows) {
        const sku = r.sku.trim().toUpperCase();
        let [prod] = await tx
          .select()
          .from(products)
          .where(and(eq(products.storeId, store.id), eq(products.sku, sku)))
          .limit(1);

        if (!prod) {
          [prod] = await tx
            .insert(products)
            .values({
              storeId: store.id,
              sku,
              barcode: r.barcode,
              name: r.name,
              brand: r.brand,
              category: r.category,
              purchaseUom: r.purchaseUom.toUpperCase(),
              baseSellUom: r.baseSellUom.toUpperCase(),
              packSize: r.packSize,
              mrp: r.mrp.toFixed(2),
              sellingPrice: r.sellingPrice.toFixed(2),
              defaultCostPerPack: r.defaultCostPerPack.toFixed(2),
              hsnCode: r.hsnCode,
              taxRatePct: r.taxRatePct.toFixed(2),
              storageZone: r.storageZone,
              freezerCode: r.freezerCode,
              reorderLevelPcs: r.reorderLevelPcs,
              targetStockPcs: r.targetStockPcs,
            })
            .returning();
          createdProducts += 1;
        } else {
          [prod] = await tx
            .update(products)
            .set({
              name: r.name,
              mrp: r.mrp.toFixed(2),
              sellingPrice: r.sellingPrice.toFixed(2),
              defaultCostPerPack: r.defaultCostPerPack.toFixed(2),
              reorderLevelPcs: r.reorderLevelPcs,
              targetStockPcs: r.targetStockPcs,
              updatedAt: new Date(),
            })
            .where(eq(products.id, prod.id))
            .returning();
          updatedProducts += 1;
        }

        if (r.openingQtyPcs > 0 && r.expiryDate) {
          const unitCost =
            r.unitCostPcs !== undefined
              ? r.unitCostPcs
              : r.defaultCostPerPack / Math.max(1, r.packSize);
          const [batch] = await tx
            .insert(stockBatches)
            .values({
              storeId: store.id,
              productId: prod.id,
              batchNo: r.batchNo || `OPN-${todayISO().replaceAll('-', '').slice(2)}`,
              mfgDate: todayISO(),
              expiryDate: r.expiryDate,
              qtyReceivedPcs: r.openingQtyPcs,
              qtyOnHandPcs: r.openingQtyPcs,
              unitCostPcs: unitCost.toFixed(4),
              mrp: r.mrp.toFixed(2),
              storageZone: r.storageZone,
              freezerCode: r.freezerCode,
            })
            .returning();
          await tx.insert(inventoryLedger).values({
            storeId: store.id,
            productId: prod.id,
            batchId: batch.id,
            txnType: 'OPENING_IN',
            qtyChangePcs: r.openingQtyPcs,
            unitCostPcs: unitCost.toFixed(4),
            referenceType: 'CSV_IMPORT',
            reason: 'Opening stock import',
            createdBy: user.email,
          });
          createdBatches += 1;
        }
      }
      return { createdProducts, updatedProducts, createdBatches };
    });

    res.json(result);
  } catch (err) {
    sendError(res, 400, err, 'Failed to commit import');
  }
});

// Batches & Opening Stock
app.get('/api/batches', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const today = todayISO();
    const rows = await db
      .select({
        id: stockBatches.id,
        productId: stockBatches.productId,
        batchNo: stockBatches.batchNo,
        mfgDate: stockBatches.mfgDate,
        expiryDate: stockBatches.expiryDate,
        qtyReceivedPcs: stockBatches.qtyReceivedPcs,
        qtyOnHandPcs: stockBatches.qtyOnHandPcs,
        unitCostPcs: stockBatches.unitCostPcs,
        mrp: stockBatches.mrp,
        storageZone: stockBatches.storageZone,
        freezerCode: stockBatches.freezerCode,
        sku: products.sku,
        productName: products.name,
        brand: products.brand,
        category: products.category,
        packSize: products.packSize,
        purchaseUom: products.purchaseUom,
        baseSellUom: products.baseSellUom,
      })
      .from(stockBatches)
      .innerJoin(products, eq(stockBatches.productId, products.id))
      .where(and(eq(stockBatches.storeId, store.id), sql`${stockBatches.qtyOnHandPcs} > 0`))
      .orderBy(stockBatches.expiryDate);

    res.json({
      batches: rows.map((r) => ({
        ...r,
        unitCostPcs: Number(r.unitCostPcs),
        mrp: Number(r.mrp),
        costValue: Number((r.qtyOnHandPcs * Number(r.unitCostPcs)).toFixed(2)),
        daysLeft: daysBetween(today, r.expiryDate),
        isExpired: r.expiryDate < today,
        displayQty: formatPackQty(r.qtyOnHandPcs, r.packSize, r.purchaseUom, r.baseSellUom),
      })),
    });
  } catch (err) {
    sendError(res, 500, err, 'Failed to fetch batches');
  }
});

app.post('/api/batches', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { user, store } = await resolveStore(req);
    const data = z
      .object({
        productId: z.coerce.number().int(),
        batchNo: z.string().min(1),
        mfgDate: z.string().optional().default(''),
        expiryDate: z.string().min(8),
        qtyPcs: z.coerce.number().int().min(1),
        unitCostPcs: z.coerce.number().min(0),
      })
      .parse(req.body);

    const [prod] = await db
      .select()
      .from(products)
      .where(and(eq(products.id, data.productId), eq(products.storeId, store.id)))
      .limit(1);
    if (!prod) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }

    const batch = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(stockBatches)
        .values({
          storeId: store.id,
          productId: prod.id,
          batchNo: data.batchNo.trim(),
          mfgDate: data.mfgDate,
          expiryDate: data.expiryDate,
          qtyReceivedPcs: data.qtyPcs,
          qtyOnHandPcs: data.qtyPcs,
          unitCostPcs: data.unitCostPcs.toFixed(4),
          mrp: prod.mrp,
          storageZone: prod.storageZone,
          freezerCode: prod.freezerCode,
        })
        .returning();
      await tx.insert(inventoryLedger).values({
        storeId: store.id,
        productId: prod.id,
        batchId: created.id,
        txnType: 'OPENING_IN',
        qtyChangePcs: data.qtyPcs,
        unitCostPcs: data.unitCostPcs.toFixed(4),
        referenceType: 'MANUAL_BATCH',
        referenceId: created.id,
        reason: 'Opening / manual stock batch',
        createdBy: user.email,
      });
      return created;
    });

    res.status(201).json({ batch });
  } catch (err) {
    sendError(res, 400, err, 'Failed to add stock batch');
  }
});

// Damage / Meltage & Freezer Audit
app.get('/api/damages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const rows = await db
      .select({
        id: damageEntries.id,
        entryDate: damageEntries.entryDate,
        reasonCode: damageEntries.reasonCode,
        qtyPcs: damageEntries.qtyPcs,
        unitCostPcs: damageEntries.unitCostPcs,
        totalLossValue: damageEntries.totalLossValue,
        claimableFromSupplier: damageEntries.claimableFromSupplier,
        claimStatus: damageEntries.claimStatus,
        notes: damageEntries.notes,
        productName: products.name,
        sku: products.sku,
        batchNo: stockBatches.batchNo,
      })
      .from(damageEntries)
      .innerJoin(products, eq(damageEntries.productId, products.id))
      .leftJoin(stockBatches, eq(damageEntries.batchId, stockBatches.id))
      .where(eq(damageEntries.storeId, store.id))
      .orderBy(desc(damageEntries.entryDate), desc(damageEntries.id));
    res.json({ damages: rows });
  } catch (err) {
    sendError(res, 500, err, 'Failed to fetch damage logs');
  }
});

app.post('/api/damages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { user, store } = await resolveStore(req);
    const data = z
      .object({
        batchId: z.coerce.number().int(),
        reasonCode: z.enum([
          'FREEZER_MELTAGE',
          'POWER_FAILURE',
          'TRANSIT_DAMAGE',
          'CRUSHED_CONE_CUP',
          'EXPIRED_WRITEOFF',
          'TASTING_SAMPLE',
        ]),
        qtyPcs: z.coerce.number().int().min(1),
        claimableFromSupplier: z.boolean().default(false),
        notes: z.string().optional().default(''),
        entryDate: z.string().optional(),
        clientTxnUuid: z.string().optional(),
      })
      .parse(req.body);

    if (data.clientTxnUuid) {
      const existing = await db
        .select()
        .from(damageEntries)
        .where(eq(damageEntries.clientTxnUuid, data.clientTxnUuid))
        .limit(1);
      if (existing.length) {
        res.json({ damage: existing[0], deduplicated: true });
        return;
      }
    }

    const entry = await db.transaction(async (tx) => {
      const [batch] = await tx
        .select()
        .from(stockBatches)
        .where(and(eq(stockBatches.id, data.batchId), eq(stockBatches.storeId, store.id)))
        .limit(1);
      if (!batch) throw new Error('Batch not found');
      if (batch.qtyOnHandPcs < data.qtyPcs) {
        throw new Error(`Only ${batch.qtyOnHandPcs} pcs available in batch ${batch.batchNo}`);
      }

      const unitCost = Number(batch.unitCostPcs);
      const lossValue = unitCost * data.qtyPcs;

      await tx
        .update(stockBatches)
        .set({ qtyOnHandPcs: batch.qtyOnHandPcs - data.qtyPcs })
        .where(eq(stockBatches.id, batch.id));

      const [dmg] = await tx
        .insert(damageEntries)
        .values({
          storeId: store.id,
          productId: batch.productId,
          batchId: batch.id,
          reasonCode: data.reasonCode,
          qtyPcs: data.qtyPcs,
          unitCostPcs: unitCost.toFixed(4),
          totalLossValue: lossValue.toFixed(2),
          claimableFromSupplier: data.claimableFromSupplier,
          claimStatus: data.claimableFromSupplier ? 'PENDING_CLAIM' : 'ABSORBED',
          notes: data.notes,
          entryDate: data.entryDate || todayISO(),
          clientTxnUuid: data.clientTxnUuid || null,
        })
        .returning();

      await tx.insert(inventoryLedger).values({
        storeId: store.id,
        productId: batch.productId,
        batchId: batch.id,
        txnType: 'DAMAGE_OUT',
        qtyChangePcs: -data.qtyPcs,
        unitCostPcs: unitCost.toFixed(4),
        referenceType: 'DAMAGE',
        referenceId: dmg.id,
        reason: `${data.reasonCode}${data.notes ? ` — ${data.notes}` : ''}`,
        clientTxnUuid: data.clientTxnUuid || null,
        createdBy: user.email,
      });

      return dmg;
    });

    res.status(201).json({ damage: entry });
  } catch (err) {
    sendError(res, 400, err, 'Failed to record damage entry');
  }
});

app.put('/api/damages/:id/claim', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const id = Number(req.params.id);
    const status = z.enum(['PENDING_CLAIM', 'CREDIT_NOTE_RECEIVED', 'ABSORBED']).parse(req.body.claimStatus);
    const [updated] = await db
      .update(damageEntries)
      .set({ claimStatus: status })
      .where(and(eq(damageEntries.id, id), eq(damageEntries.storeId, store.id)))
      .returning();
    res.json({ damage: updated });
  } catch (err) {
    sendError(res, 400, err, 'Failed to update claim status');
  }
});

app.get('/api/audits', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const rows = await db
      .select()
      .from(stockAudits)
      .where(eq(stockAudits.storeId, store.id))
      .orderBy(desc(stockAudits.auditDate), desc(stockAudits.id));
    res.json({ audits: rows });
  } catch (err) {
    sendError(res, 500, err, 'Failed to fetch audits');
  }
});

app.post('/api/audits', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { user, store } = await resolveStore(req);
    const data = z
      .object({
        scopeZone: z.string().optional().default('ALL'),
        scopeFreezer: z.string().optional().default('ALL'),
        notes: z.string().optional().default(''),
        items: z
          .array(
            z.object({
              batchId: z.coerce.number().int(),
              countedQtyPcs: z.coerce.number().int().min(0),
              reason: z.string().optional().default('Physical count variance'),
            })
          )
          .min(1),
      })
      .parse(req.body);

    const audit = await db.transaction(async (tx) => {
      let totalVarianceQty = 0;
      let totalVarianceValue = 0;
      const prepared = [];

      for (const it of data.items) {
        const [batch] = await tx
          .select()
          .from(stockBatches)
          .where(and(eq(stockBatches.id, it.batchId), eq(stockBatches.storeId, store.id)))
          .limit(1);
        if (!batch) continue;
        const diff = it.countedQtyPcs - batch.qtyOnHandPcs;
        if (diff === 0) continue;
        const val = diff * Number(batch.unitCostPcs);
        totalVarianceQty += diff;
        totalVarianceValue += val;
        prepared.push({ batch, countedQtyPcs: it.countedQtyPcs, diff, val, reason: it.reason });
      }

      if (prepared.length === 0) {
        throw new Error('No variance found between system and counted quantities.');
      }

      const [header] = await tx
        .insert(stockAudits)
        .values({
          storeId: store.id,
          auditDate: todayISO(),
          scopeZone: data.scopeZone,
          scopeFreezer: data.scopeFreezer,
          status: 'POSTED',
          totalVarianceQty,
          totalVarianceValue: totalVarianceValue.toFixed(2),
          notes: data.notes,
          createdBy: user.email,
        })
        .returning();

      for (const p of prepared) {
        await tx.insert(stockAuditItems).values({
          auditId: header.id,
          productId: p.batch.productId,
          batchId: p.batch.id,
          systemQtyPcs: p.batch.qtyOnHandPcs,
          countedQtyPcs: p.countedQtyPcs,
          varianceQtyPcs: p.diff,
          unitCostPcs: p.batch.unitCostPcs,
          varianceValue: p.val.toFixed(2),
          reason: p.reason,
        });
        await tx
          .update(stockBatches)
          .set({ qtyOnHandPcs: p.countedQtyPcs })
          .where(eq(stockBatches.id, p.batch.id));
        await tx.insert(inventoryLedger).values({
          storeId: store.id,
          productId: p.batch.productId,
          batchId: p.batch.id,
          txnType: p.diff > 0 ? 'AUDIT_IN' : 'AUDIT_OUT',
          qtyChangePcs: p.diff,
          unitCostPcs: p.batch.unitCostPcs,
          referenceType: 'AUDIT',
          referenceId: header.id,
          reason: p.reason || 'Freezer physical audit',
          createdBy: user.email,
        });
      }

      return header;
    });

    res.status(201).json({ audit });
  } catch (err) {
    sendError(res, 400, err, 'Failed to post freezer audit');
  }
});

app.get('/api/ledger', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const rows = await db
      .select({
        id: inventoryLedger.id,
        txnType: inventoryLedger.txnType,
        qtyChangePcs: inventoryLedger.qtyChangePcs,
        unitCostPcs: inventoryLedger.unitCostPcs,
        referenceType: inventoryLedger.referenceType,
        reason: inventoryLedger.reason,
        createdBy: inventoryLedger.createdBy,
        createdAt: inventoryLedger.createdAt,
        productName: products.name,
        sku: products.sku,
        batchNo: stockBatches.batchNo,
      })
      .from(inventoryLedger)
      .innerJoin(products, eq(inventoryLedger.productId, products.id))
      .leftJoin(stockBatches, eq(inventoryLedger.batchId, stockBatches.id))
      .where(eq(inventoryLedger.storeId, store.id))
      .orderBy(desc(inventoryLedger.id))
      .limit(120);
    res.json({ ledger: rows });
  } catch (err) {
    sendError(res, 500, err, 'Failed to fetch inventory ledger');
  }
});

// Suppliers
app.get('/api/suppliers', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const [supRows, grnRows] = await Promise.all([
      db.select().from(suppliers).where(eq(suppliers.storeId, store.id)).orderBy(suppliers.name),
      db.select().from(purchaseReceipts).where(eq(purchaseReceipts.storeId, store.id)),
    ]);

    const enriched = supRows.map((s) => {
      const sGrns = grnRows.filter((g) => g.supplierId === s.id);
      const totalBilled = sGrns.reduce((a, g) => a + Number(g.grandTotal), 0);
      const totalPaid = sGrns.reduce((a, g) => a + Number(g.paidAmount), 0);
      return {
        ...s,
        grnCount: sGrns.length,
        totalBilled: Number(totalBilled.toFixed(2)),
        totalPaid: Number(totalPaid.toFixed(2)),
        outstanding: Number(Math.max(0, totalBilled - totalPaid).toFixed(2)),
      };
    });

    res.json({ suppliers: enriched });
  } catch (err) {
    sendError(res, 500, err, 'Failed to fetch suppliers');
  }
});

app.post('/api/suppliers', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const data = z
      .object({
        name: z.string().min(1),
        contactPerson: z.string().optional().default(''),
        phone: z.string().optional().default(''),
        email: z.string().optional().default(''),
        gstin: z.string().optional().default(''),
        address: z.string().optional().default(''),
        creditDays: z.coerce.number().int().min(0).default(15),
      })
      .parse(req.body);
    const [created] = await db
      .insert(suppliers)
      .values({ storeId: store.id, ...data })
      .returning();
    res.status(201).json({ supplier: created });
  } catch (err) {
    sendError(res, 400, err, 'Failed to create supplier');
  }
});

// Purchase Orders
app.get('/api/purchase-orders', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const pos = await db
      .select({
        id: purchaseOrders.id,
        poNumber: purchaseOrders.poNumber,
        supplierId: purchaseOrders.supplierId,
        supplierName: suppliers.name,
        status: purchaseOrders.status,
        orderDate: purchaseOrders.orderDate,
        expectedDate: purchaseOrders.expectedDate,
        notes: purchaseOrders.notes,
        totalEstimated: purchaseOrders.totalEstimated,
      })
      .from(purchaseOrders)
      .innerJoin(suppliers, eq(purchaseOrders.supplierId, suppliers.id))
      .where(eq(purchaseOrders.storeId, store.id))
      .orderBy(desc(purchaseOrders.id));

    const poIds = pos.map((p) => p.id);
    const items = poIds.length
      ? await db
          .select({
            id: purchaseOrderItems.id,
            poId: purchaseOrderItems.poId,
            productId: purchaseOrderItems.productId,
            productName: products.name,
            sku: products.sku,
            packSize: products.packSize,
            purchaseUom: products.purchaseUom,
            orderedPacks: purchaseOrderItems.orderedPacks,
            receivedPacks: purchaseOrderItems.receivedPacks,
            unitCostPerPack: purchaseOrderItems.unitCostPerPack,
            taxRatePct: purchaseOrderItems.taxRatePct,
          })
          .from(purchaseOrderItems)
          .innerJoin(products, eq(purchaseOrderItems.productId, products.id))
          .where(inArray(purchaseOrderItems.poId, poIds))
      : [];

    res.json({
      purchaseOrders: pos.map((p) => ({
        ...p,
        totalEstimated: Number(p.totalEstimated),
        items: items
          .filter((i) => i.poId === p.id)
          .map((i) => ({
            ...i,
            unitCostPerPack: Number(i.unitCostPerPack),
            taxRatePct: Number(i.taxRatePct),
          })),
      })),
    });
  } catch (err) {
    sendError(res, 500, err, 'Failed to fetch purchase orders');
  }
});

app.post('/api/purchase-orders', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const data = z
      .object({
        supplierId: z.coerce.number().int(),
        expectedDate: z.string().optional().default(''),
        status: z.enum(['DRAFT', 'SENT']).optional().default('SENT'),
        notes: z.string().optional().default(''),
        clientTxnUuid: z.string().optional(),
        items: z
          .array(
            z.object({
              productId: z.coerce.number().int(),
              orderedPacks: z.coerce.number().int().min(1),
              unitCostPerPack: z.coerce.number().min(0),
              taxRatePct: z.coerce.number().min(0).max(28).default(18),
            })
          )
          .min(1),
      })
      .parse(req.body);

    const po = await db.transaction(async (tx) => {
      const today = todayISO();
      const countRes = await tx
        .select({ cnt: sql<number>`count(*)::int` })
        .from(purchaseOrders)
        .where(eq(purchaseOrders.storeId, store.id));
      const seq = (countRes[0]?.cnt ?? 0) + 1;
      const poNumber = `PO-${today.replaceAll('-', '').slice(2)}-${String(seq).padStart(3, '0')}`;
      const totalEstimated = data.items.reduce(
        (acc, it) => acc + it.orderedPacks * it.unitCostPerPack * (1 + it.taxRatePct / 100),
        0
      );

      const [header] = await tx
        .insert(purchaseOrders)
        .values({
          storeId: store.id,
          poNumber,
          supplierId: data.supplierId,
          status: data.status,
          orderDate: today,
          expectedDate: data.expectedDate || addDaysISO(today, 2),
          notes: data.notes,
          totalEstimated: totalEstimated.toFixed(2),
          clientTxnUuid: data.clientTxnUuid || null,
        })
        .returning();

      for (const it of data.items) {
        await tx.insert(purchaseOrderItems).values({
          poId: header.id,
          productId: it.productId,
          orderedPacks: it.orderedPacks,
          unitCostPerPack: it.unitCostPerPack.toFixed(2),
          taxRatePct: it.taxRatePct.toFixed(2),
        });
      }
      return header;
    });

    res.status(201).json({ purchaseOrder: po });
  } catch (err) {
    sendError(res, 400, err, 'Failed to create purchase order');
  }
});

app.put('/api/purchase-orders/:id/status', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const id = Number(req.params.id);
    const status = z
      .enum(['DRAFT', 'SENT', 'PARTIALLY_RECEIVED', 'CLOSED', 'CANCELLED'])
      .parse(req.body.status);
    const [updated] = await db
      .update(purchaseOrders)
      .set({ status, updatedAt: new Date() })
      .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.storeId, store.id)))
      .returning();
    res.json({ purchaseOrder: updated });
  } catch (err) {
    sendError(res, 400, err, 'Failed to update PO status');
  }
});

// GRNs (Goods Receipt Notes)
app.get('/api/grns', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const today = todayISO();
    const grns = await db
      .select({
        id: purchaseReceipts.id,
        grnNumber: purchaseReceipts.grnNumber,
        poId: purchaseReceipts.poId,
        supplierId: purchaseReceipts.supplierId,
        supplierName: suppliers.name,
        supplierInvoiceNo: purchaseReceipts.supplierInvoiceNo,
        receiptDate: purchaseReceipts.receiptDate,
        dueDate: purchaseReceipts.dueDate,
        subtotal: purchaseReceipts.subtotal,
        taxTotal: purchaseReceipts.taxTotal,
        grandTotal: purchaseReceipts.grandTotal,
        paidAmount: purchaseReceipts.paidAmount,
        paymentStatus: purchaseReceipts.paymentStatus,
        notes: purchaseReceipts.notes,
      })
      .from(purchaseReceipts)
      .innerJoin(suppliers, eq(purchaseReceipts.supplierId, suppliers.id))
      .where(eq(purchaseReceipts.storeId, store.id))
      .orderBy(desc(purchaseReceipts.receiptDate), desc(purchaseReceipts.id));

    res.json({
      grns: grns.map((g) => {
        const balance = Math.max(0, Number(g.grandTotal) - Number(g.paidAmount));
        return {
          ...g,
          subtotal: Number(g.subtotal),
          taxTotal: Number(g.taxTotal),
          grandTotal: Number(g.grandTotal),
          paidAmount: Number(g.paidAmount),
          balanceDue: Number(balance.toFixed(2)),
          isOverdue: balance > 0 && g.dueDate < today,
        };
      }),
    });
  } catch (err) {
    sendError(res, 500, err, 'Failed to fetch receipts');
  }
});

app.post('/api/grns', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { user, store } = await resolveStore(req);
    const data = z
      .object({
        supplierId: z.coerce.number().int(),
        poId: z.coerce.number().int().nullable().optional(),
        supplierInvoiceNo: z.string().optional().default(''),
        receiptDate: z.string().optional(),
        notes: z.string().optional().default(''),
        clientTxnUuid: z.string().optional(),
        items: z
          .array(
            z.object({
              productId: z.coerce.number().int(),
              poItemId: z.coerce.number().int().nullable().optional(),
              batchNo: z.string().min(1),
              mfgDate: z.string().optional().default(''),
              expiryDate: z.string().min(8),
              receivedPacks: z.coerce.number().int().min(0),
              freeSchemePacks: z.coerce.number().int().min(0).default(0),
              meltedPacks: z.coerce.number().int().min(0).default(0),
              unitCostPerPack: z.coerce.number().min(0),
              taxRatePct: z.coerce.number().min(0).max(28).default(18),
            })
          )
          .min(1),
      })
      .parse(req.body);

    if (data.clientTxnUuid) {
      const existing = await db
        .select()
        .from(purchaseReceipts)
        .where(eq(purchaseReceipts.clientTxnUuid, data.clientTxnUuid))
        .limit(1);
      if (existing.length) {
        res.json({ grn: existing[0], deduplicated: true });
        return;
      }
    }

    const grn = await db.transaction(async (tx) => {
      const today = data.receiptDate || todayISO();
      const [sup] = await tx
        .select()
        .from(suppliers)
        .where(and(eq(suppliers.id, data.supplierId), eq(suppliers.storeId, store.id)))
        .limit(1);
      if (!sup) throw new Error('Supplier not found');

      const countRes = await tx
        .select({ cnt: sql<number>`count(*)::int` })
        .from(purchaseReceipts)
        .where(eq(purchaseReceipts.storeId, store.id));
      const seq = (countRes[0]?.cnt ?? 0) + 1;
      const grnNumber = `GRN-${today.replaceAll('-', '').slice(2)}-${String(seq).padStart(3, '0')}`;

      let subtotal = 0;
      let taxTotal = 0;
      const prepared = [];

      for (const it of data.items) {
        const [prod] = await tx
          .select()
          .from(products)
          .where(and(eq(products.id, it.productId), eq(products.storeId, store.id)))
          .limit(1);
        if (!prod) throw new Error('Product not found');

        const billablePacks = Math.max(0, it.receivedPacks - it.meltedPacks);
        const lineSub = billablePacks * it.unitCostPerPack;
        const lineTax = lineSub * (it.taxRatePct / 100);
        subtotal += lineSub;
        taxTotal += lineTax;
        prepared.push({ it, prod, billablePacks, lineSub, lineTax });
      }

      const grandTotal = subtotal + taxTotal;
      const [header] = await tx
        .insert(purchaseReceipts)
        .values({
          storeId: store.id,
          grnNumber,
          poId: data.poId || null,
          supplierId: sup.id,
          supplierInvoiceNo: data.supplierInvoiceNo,
          receiptDate: today,
          dueDate: addDaysISO(today, sup.creditDays || 15),
          subtotal: subtotal.toFixed(2),
          taxTotal: taxTotal.toFixed(2),
          grandTotal: grandTotal.toFixed(2),
          paidAmount: '0.00',
          paymentStatus: 'UNPAID',
          notes: data.notes,
          clientTxnUuid: data.clientTxnUuid || null,
        })
        .returning();

      for (const p of prepared) {
        await tx.insert(purchaseReceiptItems).values({
          grnId: header.id,
          poItemId: p.it.poItemId || null,
          productId: p.prod.id,
          batchNo: p.it.batchNo.trim(),
          mfgDate: p.it.mfgDate,
          expiryDate: p.it.expiryDate,
          receivedPacks: p.it.receivedPacks,
          freeSchemePacks: p.it.freeSchemePacks,
          meltedPacks: p.it.meltedPacks,
          unitCostPerPack: p.it.unitCostPerPack.toFixed(2),
          taxRatePct: p.it.taxRatePct.toFixed(2),
          taxAmount: p.lineTax.toFixed(2),
          lineTotal: (p.lineSub + p.lineTax).toFixed(2),
        });

        const goodPacks = p.billablePacks + p.it.freeSchemePacks;
        const goodPcs = goodPacks * p.prod.packSize;
        if (goodPcs > 0) {
          // Dilute effective per-piece cost with free scheme packs
          const effectiveUnitCost = p.lineSub / goodPcs;
          const [batch] = await tx
            .insert(stockBatches)
            .values({
              storeId: store.id,
              productId: p.prod.id,
              grnId: header.id,
              batchNo: p.it.batchNo.trim(),
              mfgDate: p.it.mfgDate,
              expiryDate: p.it.expiryDate,
              qtyReceivedPcs: goodPcs,
              qtyOnHandPcs: goodPcs,
              unitCostPcs: effectiveUnitCost.toFixed(4),
              mrp: p.prod.mrp,
              storageZone: p.prod.storageZone,
              freezerCode: p.prod.freezerCode,
            })
            .returning();

          if (p.billablePacks > 0) {
            await tx.insert(inventoryLedger).values({
              storeId: store.id,
              productId: p.prod.id,
              batchId: batch.id,
              txnType: 'GRN_IN',
              qtyChangePcs: p.billablePacks * p.prod.packSize,
              unitCostPcs: effectiveUnitCost.toFixed(4),
              referenceType: 'GRN',
              referenceId: header.id,
              reason: `Received ${grnNumber}`,
              createdBy: user.email,
            });
          }
          if (p.it.freeSchemePacks > 0) {
            await tx.insert(inventoryLedger).values({
              storeId: store.id,
              productId: p.prod.id,
              batchId: batch.id,
              txnType: 'FREE_SCHEME_IN',
              qtyChangePcs: p.it.freeSchemePacks * p.prod.packSize,
              unitCostPcs: '0.0000',
              referenceType: 'GRN',
              referenceId: header.id,
              reason: `Free scheme (${p.it.freeSchemePacks} ${p.prod.purchaseUom})`,
              createdBy: user.email,
            });
          }
        }

        if (p.it.poItemId) {
          const [poItem] = await tx
            .select()
            .from(purchaseOrderItems)
            .where(eq(purchaseOrderItems.id, p.it.poItemId))
            .limit(1);
          if (poItem) {
            await tx
              .update(purchaseOrderItems)
              .set({ receivedPacks: poItem.receivedPacks + p.it.receivedPacks })
              .where(eq(purchaseOrderItems.id, poItem.id));
          }
        }
      }

      if (data.poId) {
        const poItems = await tx
          .select()
          .from(purchaseOrderItems)
          .where(eq(purchaseOrderItems.poId, data.poId));
        const allDone = poItems.every((x) => x.receivedPacks >= x.orderedPacks);
        const anyRecv = poItems.some((x) => x.receivedPacks > 0);
        const nextStatus = allDone ? 'CLOSED' : anyRecv ? 'PARTIALLY_RECEIVED' : 'SENT';
        await tx
          .update(purchaseOrders)
          .set({ status: nextStatus, updatedAt: new Date() })
          .where(eq(purchaseOrders.id, data.poId));
      }

      return header;
    });

    res.status(201).json({ grn });
  } catch (err) {
    sendError(res, 400, err, 'Failed to post goods receipt');
  }
});

// Supplier Payments
app.get('/api/supplier-payments', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const rows = await db
      .select({
        id: supplierPayments.id,
        amount: supplierPayments.amount,
        mode: supplierPayments.mode,
        referenceNo: supplierPayments.referenceNo,
        paymentDate: supplierPayments.paymentDate,
        notes: supplierPayments.notes,
        supplierName: suppliers.name,
        grnNumber: purchaseReceipts.grnNumber,
      })
      .from(supplierPayments)
      .innerJoin(suppliers, eq(supplierPayments.supplierId, suppliers.id))
      .leftJoin(purchaseReceipts, eq(supplierPayments.grnId, purchaseReceipts.id))
      .where(eq(supplierPayments.storeId, store.id))
      .orderBy(desc(supplierPayments.paymentDate), desc(supplierPayments.id));
    res.json({ payments: rows });
  } catch (err) {
    sendError(res, 500, err, 'Failed to fetch supplier payments');
  }
});

app.post('/api/supplier-payments', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const data = z
      .object({
        grnId: z.coerce.number().int(),
        amount: z.coerce.number().positive(),
        mode: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE']).default('BANK_TRANSFER'),
        referenceNo: z.string().optional().default(''),
        paymentDate: z.string().optional(),
        notes: z.string().optional().default(''),
      })
      .parse(req.body);

    const payment = await db.transaction(async (tx) => {
      const [grn] = await tx
        .select()
        .from(purchaseReceipts)
        .where(and(eq(purchaseReceipts.id, data.grnId), eq(purchaseReceipts.storeId, store.id)))
        .limit(1);
      if (!grn) throw new Error('GRN invoice not found');

      const due = Number(grn.grandTotal) - Number(grn.paidAmount);
      if (data.amount > due + 0.01) {
        throw new Error(`Payment exceeds balance due (₹${due.toFixed(2)})`);
      }

      const [pay] = await tx
        .insert(supplierPayments)
        .values({
          storeId: store.id,
          supplierId: grn.supplierId,
          grnId: grn.id,
          amount: data.amount.toFixed(2),
          mode: data.mode,
          referenceNo: data.referenceNo,
          paymentDate: data.paymentDate || todayISO(),
          notes: data.notes,
        })
        .returning();

      const nextPaid = Number(grn.paidAmount) + data.amount;
      const nextStatus = nextPaid >= Number(grn.grandTotal) - 0.01 ? 'PAID' : 'PARTIAL';
      await tx
        .update(purchaseReceipts)
        .set({ paidAmount: nextPaid.toFixed(2), paymentStatus: nextStatus })
        .where(eq(purchaseReceipts.id, grn.id));

      return pay;
    });

    res.status(201).json({ payment });
  } catch (err) {
    sendError(res, 400, err, 'Failed to record payment');
  }
});

// POS Sales & FEFO Batch Traceability
app.post('/api/sales', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { user, store, role } = await resolveStore(req);
    if (!allowRoles(role, ['OWNER', 'MANAGER', 'CASHIER'], res)) return;
    const data = z
      .object({
        customerName: z.string().optional().default('Walk-in Customer'),
        customerPhone: z.string().optional().default(''),
        allowExpiredOverride: z.boolean().optional().default(false),
        clientTxnUuid: z.string().optional(),
        items: z
          .array(
            z.object({
              productId: z.coerce.number().int(),
              qtyPcs: z.coerce.number().int().min(1),
              unitPrice: z.coerce.number().min(0).optional(),
              discountAmount: z.coerce.number().min(0).optional().default(0),
            })
          )
          .min(1),
        payments: z
          .array(
            z.object({
              mode: z.enum(['CASH', 'UPI', 'CARD', 'CREDIT']),
              amount: z.coerce.number().min(0),
              referenceNo: z.string().optional().default(''),
            })
          )
          .min(1),
      })
      .parse(req.body);

    if (data.allowExpiredOverride && role !== 'OWNER') {
      res.status(403).json({ error: 'Only the store Owner can override expired batch blocks.' });
      return;
    }

    if (data.clientTxnUuid) {
      const existing = await db
        .select()
        .from(sales)
        .where(eq(sales.clientTxnUuid, data.clientTxnUuid))
        .limit(1);
      if (existing.length) {
        res.json({ sale: existing[0], deduplicated: true });
        return;
      }
    }

    const createdSale = await db.transaction(async (tx) => {
      const today = todayISO();
      const countRes = await tx
        .select({ cnt: sql<number>`count(*)::int` })
        .from(sales)
        .where(eq(sales.storeId, store.id));
      const seq = (countRes[0]?.cnt ?? 0) + 1;
      const invoiceNo = `INV-${today.replaceAll('-', '').slice(2)}-${String(seq).padStart(4, '0')}`;

      let subtotal = 0;
      let discountTotal = 0;
      let taxableTotal = 0;
      let cgstTotal = 0;
      let sgstTotal = 0;
      let totalCogs = 0;

      const preparedItems = [];

      for (const it of data.items) {
        const [prod] = await tx
          .select()
          .from(products)
          .where(and(eq(products.id, it.productId), eq(products.storeId, store.id)))
          .limit(1);
        if (!prod) throw new Error('Product not found');

        const batches = await tx
          .select()
          .from(stockBatches)
          .where(
            and(
              eq(stockBatches.storeId, store.id),
              eq(stockBatches.productId, prod.id),
              sql`${stockBatches.qtyOnHandPcs} > 0`
            )
          )
          .orderBy(stockBatches.expiryDate, stockBatches.id);

        const usableBatches = data.allowExpiredOverride
          ? batches
          : batches.filter((b) => b.expiryDate >= today);

        const availableQty = usableBatches.reduce((a, b) => a + b.qtyOnHandPcs, 0);
        if (availableQty < it.qtyPcs) {
          const expiredQty = batches
            .filter((b) => b.expiryDate < today)
            .reduce((a, b) => a + b.qtyOnHandPcs, 0);
          if (expiredQty > 0 && !data.allowExpiredOverride) {
            throw new Error(
              `Blocked: ${prod.name} has only ${availableQty} non-expired pcs (${expiredQty} expired pcs blocked). Write off expired batch or enable Owner Override.`
            );
          }
          throw new Error(`Insufficient stock for ${prod.name}: available ${availableQty} pcs.`);
        }

        let remaining = it.qtyPcs;
        const allocations: { batchId: number; qty: number; cost: number; isExpired: boolean }[] = [];
        let itemCogs = 0;
        let usedOverride = false;

        for (const b of usableBatches) {
          if (remaining <= 0) break;
          const take = Math.min(remaining, b.qtyOnHandPcs);
          const cost = Number(b.unitCostPcs);
          allocations.push({ batchId: b.id, qty: take, cost, isExpired: b.expiryDate < today });
          if (b.expiryDate < today) usedOverride = true;
          itemCogs += take * cost;
          remaining -= take;
          await tx
            .update(stockBatches)
            .set({ qtyOnHandPcs: b.qtyOnHandPcs - take })
            .where(eq(stockBatches.id, b.id));
        }

        const unitPrice = it.unitPrice !== undefined ? it.unitPrice : Number(prod.sellingPrice);
        const gross = unitPrice * it.qtyPcs;
        const disc = Math.min(gross, it.discountAmount || 0);
        const lineTotal = gross - disc;
        const taxRate = Number(prod.taxRatePct);
        const taxable = lineTotal / (1 + taxRate / 100);
        const tax = lineTotal - taxable;

        subtotal += gross;
        discountTotal += disc;
        taxableTotal += taxable;
        cgstTotal += tax / 2;
        sgstTotal += tax / 2;
        totalCogs += itemCogs;

        preparedItems.push({
          prod,
          unitPrice,
          qtyPcs: it.qtyPcs,
          disc,
          taxable,
          cgst: tax / 2,
          sgst: tax / 2,
          lineTotal,
          itemCogs,
          usedOverride,
          allocations,
        });
      }

      const grandTotal = subtotal - discountTotal;
      const paidTotal = data.payments.reduce((a, p) => a + p.amount, 0);
      if (Math.abs(paidTotal - grandTotal) > 1) {
        throw new Error(
          `Split payments (₹${paidTotal.toFixed(2)}) must equal bill total (₹${grandTotal.toFixed(2)})`
        );
      }

      const [saleHeader] = await tx
        .insert(sales)
        .values({
          storeId: store.id,
          invoiceNo,
          saleDate: today,
          customerName: data.customerName || 'Walk-in Customer',
          customerPhone: data.customerPhone || '',
          subtotal: subtotal.toFixed(2),
          discountTotal: discountTotal.toFixed(2),
          taxableTotal: taxableTotal.toFixed(2),
          cgstTotal: cgstTotal.toFixed(2),
          sgstTotal: sgstTotal.toFixed(2),
          grandTotal: grandTotal.toFixed(2),
          totalCogs: totalCogs.toFixed(2),
          grossProfit: (taxableTotal - totalCogs).toFixed(2),
          status: 'COMPLETED',
          clientTxnUuid: data.clientTxnUuid || null,
          createdBy: user.email,
        })
        .returning();

      for (const pi of preparedItems) {
        const [si] = await tx
          .insert(saleItems)
          .values({
            saleId: saleHeader.id,
            productId: pi.prod.id,
            productName: pi.prod.name,
            brand: pi.prod.brand,
            category: pi.prod.category,
            hsnCode: pi.prod.hsnCode,
            taxRatePct: pi.prod.taxRatePct,
            mrp: pi.prod.mrp,
            unitPrice: pi.unitPrice.toFixed(2),
            qtyPcs: pi.qtyPcs,
            discountAmount: pi.disc.toFixed(2),
            taxableValue: pi.taxable.toFixed(2),
            cgstAmount: pi.cgst.toFixed(2),
            sgstAmount: pi.sgst.toFixed(2),
            lineTotal: pi.lineTotal.toFixed(2),
            cogsTotal: pi.itemCogs.toFixed(2),
            batchOverrideUsed: pi.usedOverride,
          })
          .returning();

        for (const al of pi.allocations) {
          await tx.insert(saleBatchAllocations).values({
            saleItemId: si.id,
            batchId: al.batchId,
            qtyAllocatedPcs: al.qty,
            batchUnitCostPcs: al.cost.toFixed(4),
          });
          await tx.insert(inventoryLedger).values({
            storeId: store.id,
            productId: pi.prod.id,
            batchId: al.batchId,
            txnType: 'SALE_OUT',
            qtyChangePcs: -al.qty,
            unitCostPcs: al.cost.toFixed(4),
            referenceType: 'SALE',
            referenceId: saleHeader.id,
            reason: `Invoice ${invoiceNo}`,
            clientTxnUuid: data.clientTxnUuid || null,
            createdBy: user.email,
          });
        }
      }

      for (const pay of data.payments) {
        if (pay.amount > 0) {
          await tx.insert(salePayments).values({
            saleId: saleHeader.id,
            mode: pay.mode,
            amount: pay.amount.toFixed(2),
            referenceNo: pay.referenceNo || '',
          });
        }
      }

      return {
        ...saleHeader,
        items: preparedItems.map((pi) => ({
          productName: pi.prod.name,
          hsnCode: pi.prod.hsnCode,
          taxRatePct: Number(pi.prod.taxRatePct),
          qtyPcs: pi.qtyPcs,
          unitPrice: pi.unitPrice,
          lineTotal: Number(pi.lineTotal.toFixed(2)),
          cgst: Number(pi.cgst.toFixed(2)),
          sgst: Number(pi.sgst.toFixed(2)),
        })),
        payments: data.payments.filter((p) => p.amount > 0),
      };
    });

    res.status(201).json({ sale: createdSale });
  } catch (err) {
    sendError(res, 400, err, 'Failed to complete sale');
  }
});

app.get('/api/sales', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const saleRows = await db
      .select()
      .from(sales)
      .where(eq(sales.storeId, store.id))
      .orderBy(desc(sales.saleDate), desc(sales.id))
      .limit(100);

    const ids = saleRows.map((s) => s.id);
    const [payments, items] = ids.length
      ? await Promise.all([
          db.select().from(salePayments).where(inArray(salePayments.saleId, ids)),
          db.select().from(saleItems).where(inArray(saleItems.saleId, ids)),
        ])
      : [[], []];

    res.json({
      sales: saleRows.map((s) => ({
        ...s,
        subtotal: Number(s.subtotal),
        discountTotal: Number(s.discountTotal),
        taxableTotal: Number(s.taxableTotal),
        cgstTotal: Number(s.cgstTotal),
        sgstTotal: Number(s.sgstTotal),
        grandTotal: Number(s.grandTotal),
        totalCogs: Number(s.totalCogs),
        grossProfit: Number(s.grossProfit),
        payments: payments.filter((p) => p.saleId === s.id).map((p) => ({ ...p, amount: Number(p.amount) })),
        items: items.filter((i) => i.saleId === s.id).map((i) => ({
          ...i,
          unitPrice: Number(i.unitPrice),
          lineTotal: Number(i.lineTotal),
          taxRatePct: Number(i.taxRatePct),
        })),
      })),
    });
  } catch (err) {
    sendError(res, 500, err, 'Failed to fetch sales');
  }
});

app.post('/api/sales/:id/return', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { user, store } = await resolveStore(req);
    const saleId = Number(req.params.id);
    const data = z
      .object({
        saleItemId: z.coerce.number().int(),
        returnQtyPcs: z.coerce.number().int().min(1),
        refundMode: z.enum(['CASH', 'UPI', 'CREDIT_NOTE']).default('CASH'),
        reason: z.string().optional().default('Customer return'),
      })
      .parse(req.body);

    const ret = await db.transaction(async (tx) => {
      const [sale] = await tx
        .select()
        .from(sales)
        .where(and(eq(sales.id, saleId), eq(sales.storeId, store.id)))
        .limit(1);
      if (!sale) throw new Error('Invoice not found');

      const [item] = await tx
        .select()
        .from(saleItems)
        .where(and(eq(saleItems.id, data.saleItemId), eq(saleItems.saleId, sale.id)))
        .limit(1);
      if (!item) throw new Error('Invoice line item not found');

      const returnable = item.qtyPcs - item.returnedQtyPcs;
      if (data.returnQtyPcs > returnable) {
        throw new Error(`Only ${returnable} pcs left to return on this line.`);
      }

      // Restore exact batches allocated in reverse order
      const allocs = await tx
        .select()
        .from(saleBatchAllocations)
        .where(eq(saleBatchAllocations.saleItemId, item.id))
        .orderBy(desc(saleBatchAllocations.id));

      let rem = data.returnQtyPcs;
      for (const al of allocs) {
        if (rem <= 0) break;
        const canRestore = al.qtyAllocatedPcs - al.returnedQtyPcs;
        if (canRestore <= 0) continue;
        const restore = Math.min(rem, canRestore);
        rem -= restore;

        await tx
          .update(saleBatchAllocations)
          .set({ returnedQtyPcs: al.returnedQtyPcs + restore })
          .where(eq(saleBatchAllocations.id, al.id));

        const [batch] = await tx
          .select()
          .from(stockBatches)
          .where(eq(stockBatches.id, al.batchId))
          .limit(1);
        if (batch) {
          await tx
            .update(stockBatches)
            .set({ qtyOnHandPcs: batch.qtyOnHandPcs + restore })
            .where(eq(stockBatches.id, batch.id));
        }
        await tx.insert(inventoryLedger).values({
          storeId: store.id,
          productId: item.productId,
          batchId: al.batchId,
          txnType: 'RETURN_IN',
          qtyChangePcs: restore,
          unitCostPcs: al.batchUnitCostPcs,
          referenceType: 'RETURN',
          referenceId: sale.id,
          reason: data.reason,
          createdBy: user.email,
        });
      }

      const refundPerPc = Number(item.lineTotal) / Math.max(1, item.qtyPcs);
      const refundAmount = refundPerPc * data.returnQtyPcs;

      await tx
        .update(saleItems)
        .set({ returnedQtyPcs: item.returnedQtyPcs + data.returnQtyPcs })
        .where(eq(saleItems.id, item.id));

      const allItems = await tx.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
      const allReturned = allItems.every((i) => i.returnedQtyPcs >= i.qtyPcs);
      await tx
        .update(sales)
        .set({ status: allReturned ? 'RETURNED' : 'PARTIALLY_RETURNED' })
        .where(eq(sales.id, sale.id));

      const [retRow] = await tx
        .insert(saleReturns)
        .values({
          storeId: store.id,
          saleId: sale.id,
          returnDate: todayISO(),
          reason: data.reason,
          refundMode: data.refundMode,
          refundAmount: refundAmount.toFixed(2),
        })
        .returning();

      return retRow;
    });

    res.status(201).json({ saleReturn: ret });
  } catch (err) {
    sendError(res, 400, err, 'Failed to process return');
  }
});

// Cash Drawer Shifts (strictly separates CASH from UPI / CARD / CREDIT)
async function computeShiftTotals(storeId: number, shiftDate: string, openingCash: number, cashExpenses: number) {
  const [payRows, refundRows] = await Promise.all([
    db
      .select({ mode: salePayments.mode, amount: salePayments.amount })
      .from(salePayments)
      .innerJoin(sales, eq(salePayments.saleId, sales.id))
      .where(and(eq(sales.storeId, storeId), eq(sales.saleDate, shiftDate))),
    db
      .select()
      .from(saleReturns)
      .where(and(eq(saleReturns.storeId, storeId), eq(saleReturns.returnDate, shiftDate))),
  ]);

  let cashSales = 0;
  let upi = 0;
  let card = 0;
  let credit = 0;
  for (const p of payRows) {
    const a = Number(p.amount);
    if (p.mode === 'CASH') cashSales += a;
    else if (p.mode === 'UPI') upi += a;
    else if (p.mode === 'CARD') card += a;
    else credit += a;
  }
  const cashRefunds = refundRows
    .filter((r) => r.refundMode === 'CASH')
    .reduce((a, r) => a + Number(r.refundAmount), 0);
  const expectedCash = openingCash + cashSales - cashRefunds - cashExpenses;
  return {
    cashSalesTotal: Number(cashSales.toFixed(2)),
    cashRefundsTotal: Number(cashRefunds.toFixed(2)),
    upiTotal: Number(upi.toFixed(2)),
    cardTotal: Number(card.toFixed(2)),
    creditTotal: Number(credit.toFixed(2)),
    expectedCash: Number(expectedCash.toFixed(2)),
  };
}

app.get('/api/shifts/current', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const [openShift] = await db
      .select()
      .from(cashShifts)
      .where(and(eq(cashShifts.storeId, store.id), eq(cashShifts.status, 'OPEN')))
      .orderBy(desc(cashShifts.id))
      .limit(1);

    const recentShifts = await db
      .select()
      .from(cashShifts)
      .where(eq(cashShifts.storeId, store.id))
      .orderBy(desc(cashShifts.id))
      .limit(15);

    if (!openShift) {
      res.json({ currentShift: null, recentShifts });
      return;
    }

    const totals = await computeShiftTotals(
      store.id,
      openShift.shiftDate,
      Number(openShift.openingCash),
      Number(openShift.cashExpenses)
    );

    res.json({
      currentShift: {
        ...openShift,
        openingCash: Number(openShift.openingCash),
        cashExpenses: Number(openShift.cashExpenses),
        ...totals,
      },
      recentShifts,
    });
  } catch (err) {
    sendError(res, 500, err, 'Failed to fetch cash shift');
  }
});

app.post('/api/shifts/open', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { user, store } = await resolveStore(req);
    const data = z
      .object({
        openingCash: z.coerce.number().min(0),
        notes: z.string().optional().default(''),
      })
      .parse(req.body);
    const [created] = await db
      .insert(cashShifts)
      .values({
        storeId: store.id,
        shiftDate: todayISO(),
        openingCash: data.openingCash.toFixed(2),
        notes: data.notes,
        status: 'OPEN',
        openedBy: user.email,
      })
      .returning();
    res.status(201).json({ shift: created });
  } catch (err) {
    sendError(res, 400, err, 'Failed to open shift');
  }
});

app.post('/api/shifts/:id/expense', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const id = Number(req.params.id);
    const amount = z.coerce.number().positive().parse(req.body.amount);
    const [shift] = await db
      .select()
      .from(cashShifts)
      .where(and(eq(cashShifts.id, id), eq(cashShifts.storeId, store.id), eq(cashShifts.status, 'OPEN')))
      .limit(1);
    if (!shift) {
      res.status(404).json({ error: 'Open shift not found' });
      return;
    }
    const [updated] = await db
      .update(cashShifts)
      .set({ cashExpenses: (Number(shift.cashExpenses) + amount).toFixed(2) })
      .where(eq(cashShifts.id, shift.id))
      .returning();
    res.json({ shift: updated });
  } catch (err) {
    sendError(res, 400, err, 'Failed to add cash expense');
  }
});

app.post('/api/shifts/:id/close', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const id = Number(req.params.id);
    const data = z
      .object({
        countedCash: z.coerce.number().min(0),
        notes: z.string().optional().default(''),
      })
      .parse(req.body);
    const [shift] = await db
      .select()
      .from(cashShifts)
      .where(and(eq(cashShifts.id, id), eq(cashShifts.storeId, store.id), eq(cashShifts.status, 'OPEN')))
      .limit(1);
    if (!shift) {
      res.status(404).json({ error: 'Open shift not found' });
      return;
    }
    const totals = await computeShiftTotals(
      store.id,
      shift.shiftDate,
      Number(shift.openingCash),
      Number(shift.cashExpenses)
    );
    const variance = data.countedCash - totals.expectedCash;
    const [closed] = await db
      .update(cashShifts)
      .set({
        closedAt: new Date(),
        cashSalesTotal: totals.cashSalesTotal.toFixed(2),
        cashRefundsTotal: totals.cashRefundsTotal.toFixed(2),
        upiTotal: totals.upiTotal.toFixed(2),
        cardTotal: totals.cardTotal.toFixed(2),
        creditTotal: totals.creditTotal.toFixed(2),
        expectedCash: totals.expectedCash.toFixed(2),
        countedCash: data.countedCash.toFixed(2),
        varianceCash: variance.toFixed(2),
        status: 'CLOSED',
        notes: data.notes || shift.notes,
      })
      .where(eq(cashShifts.id, shift.id))
      .returning();
    res.json({ shift: closed });
  } catch (err) {
    sendError(res, 400, err, 'Failed to close shift');
  }
});

// Reports (all 8 reports, daily / monthly / custom range)
app.get('/api/reports/:type', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store, role } = await resolveStore(req);
    const reportType = req.params.type;
    if (
      (reportType === 'margin' ||
        reportType === 'gst' ||
        reportType === 'supplier_aging' ||
        reportType === 'summary' ||
        reportType === 'damage') &&
      !allowRoles(role, ['OWNER', 'MANAGER'], res)
    ) {
      return;
    }
    if ((reportType === 'expiry' || reportType === 'velocity') && !allowRoles(role, ['OWNER', 'MANAGER', 'STOREKEEPER'], res)) {
      return;
    }
    if (reportType === 'shifts' && !allowRoles(role, ['OWNER', 'MANAGER', 'CASHIER'], res)) {
      return;
    }
    const today = todayISO();
    const fromDate = String(req.query.from || addDaysISO(today, -29));
    const toDate = String(req.query.to || today);
    const period = req.query.period === 'monthly' ? 'monthly' : 'daily';
    const brand = req.query.brand ? String(req.query.brand) : undefined;
    const category = req.query.category ? String(req.query.category) : undefined;

    const data = await getReportData(store.id, reportType, fromDate, toDate, period, brand, category);
    res.json(data);
  } catch (err) {
    sendError(res, 500, err, 'Failed to generate report');
  }
});

// Export stock valuation with batch & expiry rows
app.get('/api/export/stock-valuation', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { store } = await resolveStore(req);
    const data = await getReportData(store.id, 'expiry', todayISO(), todayISO(), 'daily');
    res.json(data);
  } catch (err) {
    sendError(res, 500, err, 'Failed to export valuation');
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Stockmate server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup error:', err);
  process.exit(1);
});
