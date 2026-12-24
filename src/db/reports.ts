import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  cashShifts,
  damageEntries,
  products,
  purchaseOrders,
  purchaseReceiptItems,
  purchaseReceipts,
  saleItems,
  salePayments,
  saleReturns,
  sales,
  stockAudits,
  stockBatches,
  suppliers,
} from './schema.ts';
import { addDaysISO, formatPackQty, todayISO } from './store.ts';

function daysBetween(fromISO: string, toISO: string): number {
  const a = new Date(`${fromISO}T00:00:00Z`).getTime();
  const b = new Date(`${toISO}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86400000);
}

export async function getOverviewStats(storeId: number) {
  const today = todayISO();
  const monthStart = `${today.slice(0, 7)}-01`;
  const last7Start = addDaysISO(today, -6);

  const [
    allProducts,
    allBatches,
    todaySalesRows,
    monthSalesRows,
    last7SalesRows,
    last7PurchasesRows,
    openPos,
    unpaidGrns,
    openShiftRows,
  ] = await Promise.all([
    db.select().from(products).where(and(eq(products.storeId, storeId), eq(products.active, true))),
    db.select().from(stockBatches).where(and(eq(stockBatches.storeId, storeId), sql`${stockBatches.qtyOnHandPcs} > 0`)),
    db.select().from(sales).where(and(eq(sales.storeId, storeId), eq(sales.saleDate, today))),
    db.select().from(sales).where(and(eq(sales.storeId, storeId), gte(sales.saleDate, monthStart), lte(sales.saleDate, today))),
    db.select().from(sales).where(and(eq(sales.storeId, storeId), gte(sales.saleDate, last7Start), lte(sales.saleDate, today))),
    db.select().from(purchaseReceipts).where(and(eq(purchaseReceipts.storeId, storeId), gte(purchaseReceipts.receiptDate, last7Start), lte(purchaseReceipts.receiptDate, today))),
    db.select().from(purchaseOrders).where(and(eq(purchaseOrders.storeId, storeId), sql`${purchaseOrders.status} IN ('DRAFT','SENT','PARTIALLY_RECEIVED')`)),
    db.select().from(purchaseReceipts).where(and(eq(purchaseReceipts.storeId, storeId), sql`${purchaseReceipts.paymentStatus} != 'PAID'`)),
    db.select().from(cashShifts).where(and(eq(cashShifts.storeId, storeId), eq(cashShifts.status, 'OPEN'))).orderBy(desc(cashShifts.id)).limit(1),
  ]);

  const stockByProd = new Map<number, number>();
  let stockCostValue = 0;
  let expiredCount = 0;
  let expiring15Count = 0;
  let expiringValue = 0;

  for (const b of allBatches) {
    const qty = b.qtyOnHandPcs;
    const cost = Number(b.unitCostPcs);
    stockCostValue += qty * cost;
    const diff = daysBetween(today, b.expiryDate);
    if (diff < 0) {
      expiredCount += 1;
      expiringValue += qty * cost;
    } else {
      stockByProd.set(b.productId, (stockByProd.get(b.productId) ?? 0) + qty);
      if (diff <= 15) {
        expiring15Count += 1;
        expiringValue += qty * cost;
      }
    }
  }

  const reorderAlerts = allProducts
    .map((p) => {
      const sellablePcs = stockByProd.get(p.id) ?? 0;
      const suggestedPcs = Math.max(0, p.targetStockPcs - sellablePcs);
      const suggestedPacks = Math.max(1, Math.ceil(suggestedPcs / Math.max(1, p.packSize)));
      return {
        productId: p.id,
        sku: p.sku,
        name: p.name,
        brand: p.brand,
        freezerCode: p.freezerCode,
        packSize: p.packSize,
        purchaseUom: p.purchaseUom,
        baseSellUom: p.baseSellUom,
        sellablePcs,
        displayQty: formatPackQty(sellablePcs, p.packSize, p.purchaseUom, p.baseSellUom),
        reorderLevelPcs: p.reorderLevelPcs,
        targetStockPcs: p.targetStockPcs,
        suggestedPacks,
        defaultCostPerPack: Number(p.defaultCostPerPack),
      };
    })
    .filter((r) => r.sellablePcs <= r.reorderLevelPcs)
    .sort((a, b) => a.sellablePcs - b.sellablePcs);

  const todaySalesTotal = todaySalesRows.reduce((acc, s) => acc + Number(s.grandTotal), 0);
  const todayProfitTotal = todaySalesRows.reduce((acc, s) => acc + Number(s.grossProfit), 0);
  const monthSalesTotal = monthSalesRows.reduce((acc, s) => acc + Number(s.grandTotal), 0);
  const monthProfitTotal = monthSalesRows.reduce((acc, s) => acc + Number(s.grossProfit), 0);
  const supplierDueTotal = unpaidGrns.reduce((acc, g) => acc + Math.max(0, Number(g.grandTotal) - Number(g.paidAmount)), 0);

  const dailySeries = [];
  for (let i = -6; i <= 0; i += 1) {
    const d = addDaysISO(today, i);
    const daySales = last7SalesRows.filter((s) => s.saleDate === d);
    const dayPurch = last7PurchasesRows.filter((g) => g.receiptDate === d);
    dailySeries.push({
      date: d,
      label: d.slice(5),
      sales: Number(daySales.reduce((a, s) => a + Number(s.grandTotal), 0).toFixed(2)),
      profit: Number(daySales.reduce((a, s) => a + Number(s.grossProfit), 0).toFixed(2)),
      purchases: Number(dayPurch.reduce((a, g) => a + Number(g.grandTotal), 0).toFixed(2)),
    });
  }

  return {
    productCount: allProducts.length,
    todaySalesTotal: Number(todaySalesTotal.toFixed(2)),
    todayInvoices: todaySalesRows.length,
    todayProfitTotal: Number(todayProfitTotal.toFixed(2)),
    monthSalesTotal: Number(monthSalesTotal.toFixed(2)),
    monthProfitTotal: Number(monthProfitTotal.toFixed(2)),
    stockCostValue: Number(stockCostValue.toFixed(2)),
    expiredBatchCount: expiredCount,
    expiring15BatchCount: expiring15Count,
    expiringValue: Number(expiringValue.toFixed(2)),
    lowStockCount: reorderAlerts.length,
    openPoCount: openPos.length,
    supplierDueTotal: Number(supplierDueTotal.toFixed(2)),
    hasOpenShift: openShiftRows.length > 0,
    reorderAlerts: reorderAlerts.slice(0, 8),
    dailySeries,
  };
}

export async function getReportData(
  storeId: number,
  reportType: string,
  fromDate: string,
  toDate: string,
  period: 'daily' | 'monthly',
  brandFilter?: string,
  categoryFilter?: string
) {
  const today = todayISO();

  if (reportType === 'summary') {
    const [saleRows, purchaseRows, damageRows, paymentRows, returnRows] = await Promise.all([
      db.select().from(sales).where(and(eq(sales.storeId, storeId), gte(sales.saleDate, fromDate), lte(sales.saleDate, toDate))),
      db.select().from(purchaseReceipts).where(and(eq(purchaseReceipts.storeId, storeId), gte(purchaseReceipts.receiptDate, fromDate), lte(purchaseReceipts.receiptDate, toDate))),
      db.select().from(damageEntries).where(and(eq(damageEntries.storeId, storeId), gte(damageEntries.entryDate, fromDate), lte(damageEntries.entryDate, toDate))),
      db
        .select({ saleDate: sales.saleDate, mode: salePayments.mode, amount: salePayments.amount })
        .from(salePayments)
        .innerJoin(sales, eq(salePayments.saleId, sales.id))
        .where(and(eq(sales.storeId, storeId), gte(sales.saleDate, fromDate), lte(sales.saleDate, toDate))),
      db.select().from(saleReturns).where(and(eq(saleReturns.storeId, storeId), gte(saleReturns.returnDate, fromDate), lte(saleReturns.returnDate, toDate))),
    ]);

    const buckets = new Map<
      string,
      {
        period: string;
        invoices: number;
        grossSales: number;
        discounts: number;
        taxableSales: number;
        taxCollected: number;
        cogs: number;
        grossProfit: number;
        purchases: number;
        damageLoss: number;
        refunds: number;
        cash: number;
        upi: number;
        card: number;
        credit: number;
      }
    >();

    const keyOf = (d: string) => (period === 'monthly' ? d.slice(0, 7) : d);
    const ensure = (k: string) => {
      if (!buckets.has(k)) {
        buckets.set(k, {
          period: k,
          invoices: 0,
          grossSales: 0,
          discounts: 0,
          taxableSales: 0,
          taxCollected: 0,
          cogs: 0,
          grossProfit: 0,
          purchases: 0,
          damageLoss: 0,
          refunds: 0,
          cash: 0,
          upi: 0,
          card: 0,
          credit: 0,
        });
      }
      return buckets.get(k)!;
    };

    for (const s of saleRows) {
      const b = ensure(keyOf(s.saleDate));
      b.invoices += 1;
      b.grossSales += Number(s.grandTotal);
      b.discounts += Number(s.discountTotal);
      b.taxableSales += Number(s.taxableTotal);
      b.taxCollected += Number(s.cgstTotal) + Number(s.sgstTotal);
      b.cogs += Number(s.totalCogs);
      b.grossProfit += Number(s.grossProfit);
    }
    for (const p of purchaseRows) {
      ensure(keyOf(p.receiptDate)).purchases += Number(p.grandTotal);
    }
    for (const d of damageRows) {
      ensure(keyOf(d.entryDate)).damageLoss += Number(d.totalLossValue);
    }
    for (const r of returnRows) {
      ensure(keyOf(r.returnDate)).refunds += Number(r.refundAmount);
    }
    for (const pay of paymentRows) {
      const b = ensure(keyOf(pay.saleDate));
      const amt = Number(pay.amount);
      if (pay.mode === 'CASH') b.cash += amt;
      else if (pay.mode === 'UPI') b.upi += amt;
      else if (pay.mode === 'CARD') b.card += amt;
      else b.credit += amt;
    }

    const rows = Array.from(buckets.values())
      .sort((a, b) => a.period.localeCompare(b.period))
      .map((r) => ({
        ...r,
        grossSales: Number(r.grossSales.toFixed(2)),
        taxableSales: Number(r.taxableSales.toFixed(2)),
        taxCollected: Number(r.taxCollected.toFixed(2)),
        cogs: Number(r.cogs.toFixed(2)),
        grossProfit: Number(r.grossProfit.toFixed(2)),
        marginPct: r.taxableSales > 0 ? Number(((r.grossProfit / r.taxableSales) * 100).toFixed(1)) : 0,
        purchases: Number(r.purchases.toFixed(2)),
        damageLoss: Number(r.damageLoss.toFixed(2)),
        refunds: Number(r.refunds.toFixed(2)),
        netCashFlow: Number((r.grossSales - r.refunds - r.purchases).toFixed(2)),
        cash: Number(r.cash.toFixed(2)),
        upi: Number(r.upi.toFixed(2)),
        card: Number(r.card.toFixed(2)),
        credit: Number(r.credit.toFixed(2)),
      }));

    return { reportType, period, fromDate, toDate, rows };
  }

  if (reportType === 'expiry') {
    const batchRows = await db
      .select({
        batchId: stockBatches.id,
        batchNo: stockBatches.batchNo,
        expiryDate: stockBatches.expiryDate,
        mfgDate: stockBatches.mfgDate,
        qtyOnHandPcs: stockBatches.qtyOnHandPcs,
        unitCostPcs: stockBatches.unitCostPcs,
        mrp: stockBatches.mrp,
        storageZone: stockBatches.storageZone,
        freezerCode: stockBatches.freezerCode,
        sku: products.sku,
        name: products.name,
        brand: products.brand,
        category: products.category,
        packSize: products.packSize,
        purchaseUom: products.purchaseUom,
        baseSellUom: products.baseSellUom,
      })
      .from(stockBatches)
      .innerJoin(products, eq(stockBatches.productId, products.id))
      .where(and(eq(stockBatches.storeId, storeId), sql`${stockBatches.qtyOnHandPcs} > 0`))
      .orderBy(stockBatches.expiryDate);

    const filtered = batchRows.filter(
      (r) =>
        (!brandFilter || brandFilter === 'ALL' || r.brand === brandFilter) &&
        (!categoryFilter || categoryFilter === 'ALL' || r.category === categoryFilter)
    );

    const buckets = { expired: 0, d7: 0, d15: 0, d30: 0, healthy: 0 };
    const rows = filtered.map((r) => {
      const daysLeft = daysBetween(today, r.expiryDate);
      const costValue = r.qtyOnHandPcs * Number(r.unitCostPcs);
      const mrpValue = r.qtyOnHandPcs * Number(r.mrp);
      let bucket = 'Healthy (>30d)';
      if (daysLeft < 0) {
        bucket = 'Expired';
        buckets.expired += costValue;
      } else if (daysLeft <= 7) {
        bucket = '≤ 7 Days';
        buckets.d7 += costValue;
      } else if (daysLeft <= 15) {
        bucket = '8–15 Days';
        buckets.d15 += costValue;
      } else if (daysLeft <= 30) {
        bucket = '16–30 Days';
        buckets.d30 += costValue;
      } else {
        buckets.healthy += costValue;
      }
      return {
        ...r,
        daysLeft,
        bucket,
        displayQty: formatPackQty(r.qtyOnHandPcs, r.packSize, r.purchaseUom, r.baseSellUom),
        costValue: Number(costValue.toFixed(2)),
        mrpValue: Number(mrpValue.toFixed(2)),
      };
    });

    return {
      reportType,
      buckets: {
        expired: Number(buckets.expired.toFixed(2)),
        d7: Number(buckets.d7.toFixed(2)),
        d15: Number(buckets.d15.toFixed(2)),
        d30: Number(buckets.d30.toFixed(2)),
        healthy: Number(buckets.healthy.toFixed(2)),
      },
      rows,
    };
  }

  if (reportType === 'velocity') {
    const start30 = addDaysISO(today, -29);
    const start7 = addDaysISO(today, -6);

    const [prodRows, batchRows, items30] = await Promise.all([
      db.select().from(products).where(and(eq(products.storeId, storeId), eq(products.active, true))),
      db.select().from(stockBatches).where(and(eq(stockBatches.storeId, storeId), sql`${stockBatches.qtyOnHandPcs} > 0`)),
      db
        .select({
          productId: saleItems.productId,
          qtyPcs: saleItems.qtyPcs,
          returnedQtyPcs: saleItems.returnedQtyPcs,
          saleDate: sales.saleDate,
        })
        .from(saleItems)
        .innerJoin(sales, eq(saleItems.saleId, sales.id))
        .where(and(eq(sales.storeId, storeId), gte(sales.saleDate, start30), lte(sales.saleDate, today))),
    ]);

    const sellableByProd = new Map<number, number>();
    for (const b of batchRows) {
      if (b.expiryDate >= today) {
        sellableByProd.set(b.productId, (sellableByProd.get(b.productId) ?? 0) + b.qtyOnHandPcs);
      }
    }

    const sold7 = new Map<number, number>();
    const sold30 = new Map<number, number>();
    for (const it of items30) {
      const net = Math.max(0, it.qtyPcs - it.returnedQtyPcs);
      sold30.set(it.productId, (sold30.get(it.productId) ?? 0) + net);
      if (it.saleDate >= start7) {
        sold7.set(it.productId, (sold7.get(it.productId) ?? 0) + net);
      }
    }

    const rows = prodRows
      .filter(
        (p) =>
          (!brandFilter || brandFilter === 'ALL' || p.brand === brandFilter) &&
          (!categoryFilter || categoryFilter === 'ALL' || p.category === categoryFilter)
      )
      .map((p) => {
        const onHand = sellableByProd.get(p.id) ?? 0;
        const avg7 = (sold7.get(p.id) ?? 0) / 7;
        const avg30 = (sold30.get(p.id) ?? 0) / 30;
        const activeRate = avg7 > 0 ? avg7 : avg30;
        const daysLeft = activeRate > 0 ? Number((onHand / activeRate).toFixed(1)) : null;
        const needsReorder = onHand <= p.reorderLevelPcs || (daysLeft !== null && daysLeft <= 7);
        const targetGap = Math.max(0, p.targetStockPcs - onHand);
        const suggestedPacks = needsReorder ? Math.max(1, Math.ceil(targetGap / Math.max(1, p.packSize))) : 0;
        return {
          productId: p.id,
          sku: p.sku,
          name: p.name,
          brand: p.brand,
          category: p.category,
          packSize: p.packSize,
          purchaseUom: p.purchaseUom,
          baseSellUom: p.baseSellUom,
          onHandPcs: onHand,
          displayQty: formatPackQty(onHand, p.packSize, p.purchaseUom, p.baseSellUom),
          sold7Pcs: sold7.get(p.id) ?? 0,
          sold30Pcs: sold30.get(p.id) ?? 0,
          avgDaily7: Number(avg7.toFixed(1)),
          avgDaily30: Number(avg30.toFixed(1)),
          daysOfStockLeft: daysLeft,
          reorderLevelPcs: p.reorderLevelPcs,
          targetStockPcs: p.targetStockPcs,
          needsReorder,
          suggestedPacks,
          estimatedPoCost: Number((suggestedPacks * Number(p.defaultCostPerPack)).toFixed(2)),
        };
      })
      .sort((a, b) => Number(b.needsReorder) - Number(a.needsReorder) || b.avgDaily7 - a.avgDaily7);

    return { reportType, rows };
  }

  if (reportType === 'margin') {
    const items = await db
      .select({
        productId: saleItems.productId,
        productName: saleItems.productName,
        brand: saleItems.brand,
        category: saleItems.category,
        qtyPcs: saleItems.qtyPcs,
        returnedQtyPcs: saleItems.returnedQtyPcs,
        lineTotal: saleItems.lineTotal,
        discountAmount: saleItems.discountAmount,
        taxableValue: saleItems.taxableValue,
        cogsTotal: saleItems.cogsTotal,
      })
      .from(saleItems)
      .innerJoin(sales, eq(saleItems.saleId, sales.id))
      .where(and(eq(sales.storeId, storeId), gte(sales.saleDate, fromDate), lte(sales.saleDate, toDate)));

    const filtered = items.filter(
      (i) =>
        (!brandFilter || brandFilter === 'ALL' || i.brand === brandFilter) &&
        (!categoryFilter || categoryFilter === 'ALL' || i.category === categoryFilter)
    );

    const byProd = new Map<
      number,
      {
        productId: number;
        name: string;
        brand: string;
        category: string;
        unitsSold: number;
        grossSales: number;
        discounts: number;
        netSales: number;
        cogs: number;
        grossProfit: number;
      }
    >();

    for (const i of filtered) {
      const prev = byProd.get(i.productId) ?? {
        productId: i.productId,
        name: i.productName,
        brand: i.brand,
        category: i.category,
        unitsSold: 0,
        grossSales: 0,
        discounts: 0,
        netSales: 0,
        cogs: 0,
        grossProfit: 0,
      };
      const netQty = Math.max(0, i.qtyPcs - i.returnedQtyPcs);
      const ratio = i.qtyPcs > 0 ? netQty / i.qtyPcs : 0;
      const lineTotal = Number(i.lineTotal) * ratio;
      const disc = Number(i.discountAmount) * ratio;
      const net = Number(i.taxableValue) * ratio;
      const cogs = Number(i.cogsTotal) * ratio;
      prev.unitsSold += netQty;
      prev.grossSales += lineTotal;
      prev.discounts += disc;
      prev.netSales += net;
      prev.cogs += cogs;
      prev.grossProfit += net - cogs;
      byProd.set(i.productId, prev);
    }

    const rows = Array.from(byProd.values())
      .map((r) => ({
        ...r,
        grossSales: Number(r.grossSales.toFixed(2)),
        discounts: Number(r.discounts.toFixed(2)),
        netSales: Number(r.netSales.toFixed(2)),
        cogs: Number(r.cogs.toFixed(2)),
        grossProfit: Number(r.grossProfit.toFixed(2)),
        marginPct: r.netSales > 0 ? Number(((r.grossProfit / r.netSales) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.grossProfit - a.grossProfit);

    return { reportType, fromDate, toDate, rows };
  }

  if (reportType === 'supplier_aging') {
    const [supRows, grnRows, grnItems] = await Promise.all([
      db.select().from(suppliers).where(eq(suppliers.storeId, storeId)),
      db.select().from(purchaseReceipts).where(eq(purchaseReceipts.storeId, storeId)),
      db
        .select({
          supplierId: purchaseReceipts.supplierId,
          freeSchemePacks: purchaseReceiptItems.freeSchemePacks,
          unitCostPerPack: purchaseReceiptItems.unitCostPerPack,
        })
        .from(purchaseReceiptItems)
        .innerJoin(purchaseReceipts, eq(purchaseReceiptItems.grnId, purchaseReceipts.id))
        .where(eq(purchaseReceipts.storeId, storeId)),
    ]);

    const freeMap = new Map<number, { packs: number; value: number }>();
    for (const fi of grnItems) {
      const prev = freeMap.get(fi.supplierId) ?? { packs: 0, value: 0 };
      prev.packs += fi.freeSchemePacks;
      prev.value += fi.freeSchemePacks * Number(fi.unitCostPerPack);
      freeMap.set(fi.supplierId, prev);
    }

    const rows = supRows.map((sup) => {
      const sGrns = grnRows.filter((g) => g.supplierId === sup.id);
      let billed = 0;
      let paid = 0;
      let b0_15 = 0;
      let b16_30 = 0;
      let b30p = 0;

      for (const g of sGrns) {
        const total = Number(g.grandTotal);
        const p = Number(g.paidAmount);
        const due = Math.max(0, total - p);
        billed += total;
        paid += p;
        if (due > 0) {
          const age = Math.max(0, daysBetween(g.receiptDate, today));
          if (age <= 15) b0_15 += due;
          else if (age <= 30) b16_30 += due;
          else b30p += due;
        }
      }
      const free = freeMap.get(sup.id) ?? { packs: 0, value: 0 };
      return {
        supplierId: sup.id,
        supplierName: sup.name,
        phone: sup.phone,
        creditDays: sup.creditDays,
        grnCount: sGrns.length,
        freeSchemePacks: free.packs,
        freeSchemeValue: Number(free.value.toFixed(2)),
        totalBilled: Number(billed.toFixed(2)),
        totalPaid: Number(paid.toFixed(2)),
        outstanding: Number(Math.max(0, billed - paid).toFixed(2)),
        due0to15: Number(b0_15.toFixed(2)),
        due16to30: Number(b16_30.toFixed(2)),
        due30Plus: Number(b30p.toFixed(2)),
      };
    });

    return { reportType, rows };
  }

  if (reportType === 'damage') {
    const [dmgRows, auditRows, salesRows] = await Promise.all([
      db
        .select({
          id: damageEntries.id,
          entryDate: damageEntries.entryDate,
          reasonCode: damageEntries.reasonCode,
          qtyPcs: damageEntries.qtyPcs,
          totalLossValue: damageEntries.totalLossValue,
          claimableFromSupplier: damageEntries.claimableFromSupplier,
          claimStatus: damageEntries.claimStatus,
          notes: damageEntries.notes,
          productName: products.name,
          brand: products.brand,
          batchNo: stockBatches.batchNo,
        })
        .from(damageEntries)
        .innerJoin(products, eq(damageEntries.productId, products.id))
        .leftJoin(stockBatches, eq(damageEntries.batchId, stockBatches.id))
        .where(and(eq(damageEntries.storeId, storeId), gte(damageEntries.entryDate, fromDate), lte(damageEntries.entryDate, toDate)))
        .orderBy(desc(damageEntries.entryDate)),
      db
        .select()
        .from(stockAudits)
        .where(and(eq(stockAudits.storeId, storeId), gte(stockAudits.auditDate, fromDate), lte(stockAudits.auditDate, toDate)))
        .orderBy(desc(stockAudits.auditDate)),
      db
        .select({ grandTotal: sales.grandTotal })
        .from(sales)
        .where(and(eq(sales.storeId, storeId), gte(sales.saleDate, fromDate), lte(sales.saleDate, toDate))),
    ]);

    const revenue = salesRows.reduce((a, s) => a + Number(s.grandTotal), 0);
    const reasonSummary = new Map<string, { reason: string; qtyPcs: number; lossValue: number; claimable: number; absorbed: number }>();
    let totalLoss = 0;
    let totalClaimable = 0;

    for (const d of dmgRows) {
      const val = Number(d.totalLossValue);
      totalLoss += val;
      if (d.claimableFromSupplier) totalClaimable += val;
      const prev = reasonSummary.get(d.reasonCode) ?? {
        reason: d.reasonCode,
        qtyPcs: 0,
        lossValue: 0,
        claimable: 0,
        absorbed: 0,
      };
      prev.qtyPcs += d.qtyPcs;
      prev.lossValue += val;
      if (d.claimableFromSupplier) prev.claimable += val;
      else prev.absorbed += val;
      reasonSummary.set(d.reasonCode, prev);
    }

    const auditVarianceTotal = auditRows.reduce((a, x) => a + Number(x.totalVarianceValue), 0);

    return {
      reportType,
      fromDate,
      toDate,
      totalLoss: Number(totalLoss.toFixed(2)),
      totalClaimable: Number(totalClaimable.toFixed(2)),
      totalAbsorbed: Number((totalLoss - totalClaimable).toFixed(2)),
      auditVarianceTotal: Number(auditVarianceTotal.toFixed(2)),
      lossPctOfRevenue: revenue > 0 ? Number(((totalLoss / revenue) * 100).toFixed(2)) : 0,
      byReason: Array.from(reasonSummary.values()),
      entries: dmgRows,
      audits: auditRows,
    };
  }

  if (reportType === 'gst') {
    const [outItems, inItems] = await Promise.all([
      db
        .select({
          hsnCode: saleItems.hsnCode,
          taxRatePct: saleItems.taxRatePct,
          qtyPcs: saleItems.qtyPcs,
          returnedQtyPcs: saleItems.returnedQtyPcs,
          taxableValue: saleItems.taxableValue,
          cgstAmount: saleItems.cgstAmount,
          sgstAmount: saleItems.sgstAmount,
          lineTotal: saleItems.lineTotal,
        })
        .from(saleItems)
        .innerJoin(sales, eq(saleItems.saleId, sales.id))
        .where(and(eq(sales.storeId, storeId), gte(sales.saleDate, fromDate), lte(sales.saleDate, toDate))),
      db
        .select({
          hsnCode: products.hsnCode,
          taxRatePct: purchaseReceiptItems.taxRatePct,
          taxAmount: purchaseReceiptItems.taxAmount,
          lineTotal: purchaseReceiptItems.lineTotal,
        })
        .from(purchaseReceiptItems)
        .innerJoin(purchaseReceipts, eq(purchaseReceiptItems.grnId, purchaseReceipts.id))
        .innerJoin(products, eq(purchaseReceiptItems.productId, products.id))
        .where(and(eq(purchaseReceipts.storeId, storeId), gte(purchaseReceipts.receiptDate, fromDate), lte(purchaseReceipts.receiptDate, toDate))),
    ]);

    const outMap = new Map<string, { hsnCode: string; taxRatePct: number; taxable: number; cgst: number; sgst: number; totalTax: number; gross: number }>();
    for (const o of outItems) {
      const rate = Number(o.taxRatePct);
      const key = `${o.hsnCode}|${rate}`;
      const ratio = o.qtyPcs > 0 ? Math.max(0, o.qtyPcs - o.returnedQtyPcs) / o.qtyPcs : 0;
      const prev = outMap.get(key) ?? { hsnCode: o.hsnCode, taxRatePct: rate, taxable: 0, cgst: 0, sgst: 0, totalTax: 0, gross: 0 };
      prev.taxable += Number(o.taxableValue) * ratio;
      prev.cgst += Number(o.cgstAmount) * ratio;
      prev.sgst += Number(o.sgstAmount) * ratio;
      prev.totalTax += (Number(o.cgstAmount) + Number(o.sgstAmount)) * ratio;
      prev.gross += Number(o.lineTotal) * ratio;
      outMap.set(key, prev);
    }

    const inMap = new Map<string, { hsnCode: string; taxRatePct: number; taxable: number; inputTax: number; gross: number }>();
    for (const i of inItems) {
      const rate = Number(i.taxRatePct);
      const key = `${i.hsnCode}|${rate}`;
      const tax = Number(i.taxAmount);
      const gross = Number(i.lineTotal);
      const prev = inMap.get(key) ?? { hsnCode: i.hsnCode, taxRatePct: rate, taxable: 0, inputTax: 0, gross: 0 };
      prev.taxable += gross - tax;
      prev.inputTax += tax;
      prev.gross += gross;
      inMap.set(key, prev);
    }

    const outputRows = Array.from(outMap.values()).map((r) => ({
      ...r,
      taxable: Number(r.taxable.toFixed(2)),
      cgst: Number(r.cgst.toFixed(2)),
      sgst: Number(r.sgst.toFixed(2)),
      totalTax: Number(r.totalTax.toFixed(2)),
      gross: Number(r.gross.toFixed(2)),
    }));
    const inputRows = Array.from(inMap.values()).map((r) => ({
      ...r,
      taxable: Number(r.taxable.toFixed(2)),
      inputTax: Number(r.inputTax.toFixed(2)),
      gross: Number(r.gross.toFixed(2)),
    }));
    const totalOutputTax = outputRows.reduce((a, r) => a + r.totalTax, 0);
    const totalInputTax = inputRows.reduce((a, r) => a + r.inputTax, 0);

    return {
      reportType,
      fromDate,
      toDate,
      outputRows,
      inputRows,
      totalOutputTax: Number(totalOutputTax.toFixed(2)),
      totalInputTax: Number(totalInputTax.toFixed(2)),
      netGstPayable: Number((totalOutputTax - totalInputTax).toFixed(2)),
    };
  }

  // Default: shifts history
  const shifts = await db
    .select()
    .from(cashShifts)
    .where(and(eq(cashShifts.storeId, storeId), gte(cashShifts.shiftDate, fromDate), lte(cashShifts.shiftDate, toDate)))
    .orderBy(desc(cashShifts.shiftDate), desc(cashShifts.id));

  return { reportType: 'shifts', fromDate, toDate, rows: shifts };
}
