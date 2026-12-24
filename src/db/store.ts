import { eq, and, sql, gte } from 'drizzle-orm';
import { db } from './index.ts';
import {
  users,
  stores,
  storeMembers,
  suppliers,
  products,
  stockBatches,
  inventoryLedger,
  purchaseOrders,
  purchaseOrderItems,
  purchaseReceipts,
  purchaseReceiptItems,
  supplierPayments,
  sales,
  saleItems,
  saleBatchAllocations,
  salePayments,
  damageEntries,
  cashShifts,
} from './schema.ts';

export type StoreRole = 'OWNER' | 'MANAGER' | 'CASHIER' | 'STOREKEEPER';

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysISO(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function formatPackQty(totalPcs: number, packSize: number, purchaseUom: string, baseUom: string): string {
  const safePack = Math.max(1, packSize || 1);
  if (safePack === 1) return `${totalPcs} ${baseUom}`;
  const sign = totalPcs < 0 ? '-' : '';
  const abs = Math.abs(totalPcs);
  const packs = Math.floor(abs / safePack);
  const rem = abs % safePack;
  if (packs === 0) return `${sign}${rem} ${baseUom}`;
  if (rem === 0) return `${sign}${packs} ${purchaseUom} (${totalPcs} ${baseUom})`;
  return `${sign}${packs} ${purchaseUom} + ${rem} ${baseUom} (${totalPcs} ${baseUom})`;
}

export function wrapDbError(label: string, error: unknown): never {
  console.error(`${label}:`, error);
  throw new Error('Database operation failed. Please try again.', { cause: error });
}

export async function getOrCreateStoreContext(
  authUser: {
    uid: string;
    email?: string;
    name?: string;
    picture?: string;
  },
  requestedStoreId?: number
) {
  try {
    const email = (authUser.email ?? '').trim().toLowerCase();
    const name = authUser.name ?? '';
    const photoUrl = authUser.picture ?? '';

    const [user] = await db
      .insert(users)
      .values({ uid: authUser.uid, email, name, photoUrl })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, name, photoUrl },
      })
      .returning();

    // Link any pending email invites for this authenticated Google email
    if (email) {
      await db
        .update(storeMembers)
        .set({ userId: user.id, displayName: name || undefined, updatedAt: new Date() })
        .where(and(sql`LOWER(${storeMembers.email}) = ${email}`, sql`${storeMembers.userId} IS NULL`));
    }

    // Check active memberships (including stores this user owns or was invited to)
    let memberships = await db
      .select({
        memberId: storeMembers.id,
        storeId: stores.id,
        storeName: stores.name,
        gstin: stores.gstin,
        address: stores.address,
        phone: stores.phone,
        currency: stores.currency,
        ownerId: stores.ownerId,
        role: storeMembers.role,
        active: storeMembers.active,
      })
      .from(storeMembers)
      .innerJoin(stores, eq(storeMembers.storeId, stores.id))
      .where(and(eq(storeMembers.userId, user.id), eq(storeMembers.active, true)));

    // Backfill owner membership if user already owns a legacy store without a store_members row
    if (memberships.length === 0) {
      const [owned] = await db.select().from(stores).where(eq(stores.ownerId, user.id)).limit(1);
      if (owned) {
        await db
          .insert(storeMembers)
          .values({
            storeId: owned.id,
            userId: user.id,
            email,
            displayName: name || email,
            role: 'OWNER',
            active: true,
            invitedBy: 'system',
          })
          .onConflictDoNothing();
        memberships = [
          {
            memberId: 0,
            storeId: owned.id,
            storeName: owned.name,
            gstin: owned.gstin,
            address: owned.address,
            phone: owned.phone,
            currency: owned.currency,
            ownerId: owned.ownerId,
            role: 'OWNER',
            active: true,
          },
        ];
      }
    }

    // If user is deactivated in an invited store and owns no store, deny access cleanly
    if (memberships.length === 0 && email) {
      const inactiveInvite = await db
        .select({ id: storeMembers.id })
        .from(storeMembers)
        .where(and(sql`LOWER(${storeMembers.email}) = ${email}`, eq(storeMembers.active, false)))
        .limit(1);
      if (inactiveInvite.length > 0) {
        throw new Error('ACCESS_DISABLED');
      }
    }

    // New user with no store invite -> provision their own shop as OWNER
    if (memberships.length === 0) {
      const inserted = await db
        .insert(stores)
        .values({
          ownerId: user.id,
          name: name ? `${name.split(' ')[0]}'s Creamery` : 'Stockmate Ice Cream',
        })
        .onConflictDoNothing()
        .returning();
      let newStore = inserted[0];
      if (!newStore) {
        [newStore] = await db.select().from(stores).where(eq(stores.ownerId, user.id)).limit(1);
      }
      const [ownerMember] = await db
        .insert(storeMembers)
        .values({
          storeId: newStore.id,
          userId: user.id,
          email,
          displayName: name || email,
          role: 'OWNER',
          active: true,
          invitedBy: 'self',
        })
        .onConflictDoNothing()
        .returning();
      memberships = [
        {
          memberId: ownerMember?.id ?? 0,
          storeId: newStore.id,
          storeName: newStore.name,
          gstin: newStore.gstin,
          address: newStore.address,
          phone: newStore.phone,
          currency: newStore.currency,
          ownerId: newStore.ownerId,
          role: 'OWNER',
          active: true,
        },
      ];
    }

    const chosen =
      (requestedStoreId ? memberships.find((m) => m.storeId === requestedStoreId) : undefined) ??
      memberships.find((m) => m.role === 'OWNER') ??
      memberships[0];

    return {
      user,
      role: (chosen.role as StoreRole) || 'CASHIER',
      store: {
        id: chosen.storeId,
        ownerId: chosen.ownerId,
        name: chosen.storeName,
        gstin: chosen.gstin,
        address: chosen.address,
        phone: chosen.phone,
        currency: chosen.currency,
      },
      memberships: memberships.map((m) => ({
        storeId: m.storeId,
        storeName: m.storeName,
        role: m.role as StoreRole,
      })),
    };
  } catch (error) {
    if (error instanceof Error && error.message === 'ACCESS_DISABLED') {
      throw error;
    }
    wrapDbError('getOrCreateStoreContext failed', error);
  }
}

export async function getAvailableBatchesFEFO(storeId: number, productId: number) {
  return db
    .select()
    .from(stockBatches)
    .where(
      and(
        eq(stockBatches.storeId, storeId),
        eq(stockBatches.productId, productId),
        sql`${stockBatches.qtyOnHandPcs} > 0`
      )
    )
    .orderBy(stockBatches.expiryDate, stockBatches.id);
}

export async function seedStarterIceCreamStore(storeId: number, createdBy: string) {
  const existing = await db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.storeId, storeId))
    .limit(1);
  if (existing.length > 0) {
    return { seeded: false, message: 'Store already has products.' };
  }

  const today = todayISO();

  return await db.transaction(async (tx) => {
    const [sup1, sup2] = await tx
      .insert(suppliers)
      .values([
        {
          storeId,
          name: 'Amul Cold Chain Distributors',
          contactPerson: 'Rajesh Nair',
          phone: '9845011223',
          email: 'orders@amuldist.example',
          gstin: '29AABCA1234F1Z5',
          address: 'Indiranagar Cold Depot, Bengaluru',
          creditDays: 15,
        },
        {
          storeId,
          name: 'Kwality & CreamBell Agency',
          contactPerson: 'Suresh Shetty',
          phone: '9880144556',
          email: 'sales@kwalityagency.example',
          gstin: '29BBBCK5678G1Z9',
          address: 'Yeshwanthpur Industrial Hub, Bengaluru',
          creditDays: 21,
        },
      ])
      .returning();

    const productRows = await tx
      .insert(products)
      .values([
        {
          storeId,
          sku: 'AM-TRIC-CHO',
          barcode: '8901262150112',
          name: 'Tricone Choco Crunch',
          brand: 'Amul',
          category: 'Cones',
          purchaseUom: 'BOX',
          baseSellUom: 'PCS',
          packSize: 24,
          mrp: '45.00',
          sellingPrice: '45.00',
          defaultCostPerPack: '768.00',
          hsnCode: '21050000',
          taxRatePct: '18',
          storageZone: 'DEEP_FREEZER_-18C',
          freezerCode: 'FZ-01',
          reorderLevelPcs: 48,
          targetStockPcs: 144,
        },
        {
          storeId,
          sku: 'AM-TRIC-BS',
          barcode: '8901262150228',
          name: 'Tricone Butterscotch',
          brand: 'Amul',
          category: 'Cones',
          purchaseUom: 'BOX',
          baseSellUom: 'PCS',
          packSize: 24,
          mrp: '40.00',
          sellingPrice: '40.00',
          defaultCostPerPack: '696.00',
          hsnCode: '21050000',
          taxRatePct: '18',
          storageZone: 'DEEP_FREEZER_-18C',
          freezerCode: 'FZ-01',
          reorderLevelPcs: 48,
          targetStockPcs: 120,
        },
        {
          storeId,
          sku: 'KW-CORN-DBL',
          barcode: '8901030701122',
          name: 'Cornetto Double Chocolate',
          brand: 'Kwality',
          category: 'Cones',
          purchaseUom: 'BOX',
          baseSellUom: 'PCS',
          packSize: 24,
          mrp: '50.00',
          sellingPrice: '50.00',
          defaultCostPerPack: '864.00',
          hsnCode: '21050000',
          taxRatePct: '18',
          storageZone: 'DEEP_FREEZER_-18C',
          freezerCode: 'FZ-01',
          reorderLevelPcs: 36,
          targetStockPcs: 96,
        },
        {
          storeId,
          sku: 'AM-CHOCOBAR',
          barcode: '8901262160111',
          name: 'Classic Chocobar Stick',
          brand: 'Amul',
          category: 'Bars & Sticks',
          purchaseUom: 'BOX',
          baseSellUom: 'PCS',
          packSize: 30,
          mrp: '25.00',
          sellingPrice: '25.00',
          defaultCostPerPack: '510.00',
          hsnCode: '21050000',
          taxRatePct: '18',
          storageZone: 'DEEP_FREEZER_-18C',
          freezerCode: 'FZ-02',
          reorderLevelPcs: 60,
          targetStockPcs: 150,
        },
        {
          storeId,
          sku: 'AM-KULFI-MAL',
          barcode: '8901262160883',
          name: 'Punjabi Malai Kulfi',
          brand: 'Amul',
          category: 'Kulfi',
          purchaseUom: 'BOX',
          baseSellUom: 'PCS',
          packSize: 20,
          mrp: '35.00',
          sellingPrice: '35.00',
          defaultCostPerPack: '480.00',
          hsnCode: '21050000',
          taxRatePct: '18',
          storageZone: 'DEEP_FREEZER_-18C',
          freezerCode: 'FZ-02',
          reorderLevelPcs: 40,
          targetStockPcs: 100,
        },
        {
          storeId,
          sku: 'AM-TUB-VAN4L',
          barcode: '8901262190019',
          name: 'Vanilla Magic Catering Tub 4L',
          brand: 'Amul',
          category: 'Bulk Tubs',
          purchaseUom: 'TUB',
          baseSellUom: 'SCOOP',
          packSize: 40,
          mrp: '45.00',
          sellingPrice: '40.00',
          defaultCostPerPack: '560.00',
          hsnCode: '21050000',
          taxRatePct: '18',
          storageZone: 'DEEP_FREEZER_-18C',
          freezerCode: 'FZ-03',
          reorderLevelPcs: 40,
          targetStockPcs: 120,
        },
        {
          storeId,
          sku: 'CB-TUB-MNG700',
          barcode: '8906008112233',
          name: 'Alphonso Mango Family Pack 700ml',
          brand: 'CreamBell',
          category: 'Family Packs',
          purchaseUom: 'CASE',
          baseSellUom: 'PCS',
          packSize: 6,
          mrp: '260.00',
          sellingPrice: '245.00',
          defaultCostPerPack: '1080.00',
          hsnCode: '21050000',
          taxRatePct: '18',
          storageZone: 'DEEP_FREEZER_-18C',
          freezerCode: 'FZ-03',
          reorderLevelPcs: 12,
          targetStockPcs: 36,
        },
        {
          storeId,
          sku: 'WAFF-CONE-PK',
          barcode: '8909001122334',
          name: 'Crisp Waffle Cone Sleeve',
          brand: 'House',
          category: 'Toppings & Cones',
          purchaseUom: 'PACK',
          baseSellUom: 'PCS',
          packSize: 50,
          mrp: '15.00',
          sellingPrice: '15.00',
          defaultCostPerPack: '300.00',
          hsnCode: '19053290',
          taxRatePct: '12',
          storageZone: 'AMBIENT',
          freezerCode: 'DRY-01',
          reorderLevelPcs: 50,
          targetStockPcs: 200,
        },
        {
          storeId,
          sku: 'CHOC-SYRUP-1L',
          barcode: '8904002233445',
          name: 'Thick Shake Chocolate Milk Base',
          brand: 'CreamBell',
          category: 'Shakes & Mixes',
          purchaseUom: 'CARTON',
          baseSellUom: 'PCS',
          packSize: 12,
          mrp: '110.00',
          sellingPrice: '95.00',
          defaultCostPerPack: '780.00',
          hsnCode: '22029930',
          taxRatePct: '12',
          storageZone: 'CHILLER_4C',
          freezerCode: 'CH-01',
          reorderLevelPcs: 12,
          targetStockPcs: 36,
        },
        {
          storeId,
          sku: 'KW-MAG-ALM',
          barcode: '8901030709988',
          name: 'Magnum Almond Stick',
          brand: 'Kwality',
          category: 'Bars & Sticks',
          purchaseUom: 'BOX',
          baseSellUom: 'PCS',
          packSize: 16,
          mrp: '90.00',
          sellingPrice: '90.00',
          defaultCostPerPack: '1008.00',
          hsnCode: '21050000',
          taxRatePct: '18',
          storageZone: 'DEEP_FREEZER_-18C',
          freezerCode: 'FZ-02',
          reorderLevelPcs: 24,
          targetStockPcs: 64,
        },
      ])
      .returning();

    const bySku = new Map(productRows.map((p) => [p.sku, p]));

    // Initial POs
    const [po1] = await tx
      .insert(purchaseOrders)
      .values({
        storeId,
        poNumber: `PO-${today.replaceAll('-', '').slice(2)}-001`,
        supplierId: sup1.id,
        status: 'CLOSED',
        orderDate: addDaysISO(today, -12),
        expectedDate: addDaysISO(today, -10),
        totalEstimated: '12960.00',
        notes: 'Weekly cone & stick restock',
      })
      .returning();

    const [po2] = await tx
      .insert(purchaseOrders)
      .values({
        storeId,
        poNumber: `PO-${today.replaceAll('-', '').slice(2)}-002`,
        supplierId: sup2.id,
        status: 'PARTIALLY_RECEIVED',
        orderDate: addDaysISO(today, -4),
        expectedDate: addDaysISO(today, 1),
        totalEstimated: '8640.00',
        notes: 'Weekend mango & Magnum top-up',
      })
      .returning();

    await tx.insert(purchaseOrderItems).values([
      {
        poId: po1.id,
        productId: bySku.get('AM-TRIC-CHO')!.id,
        orderedPacks: 10,
        receivedPacks: 10,
        unitCostPerPack: '768.00',
        taxRatePct: '18',
      },
      {
        poId: po2.id,
        productId: bySku.get('KW-MAG-ALM')!.id,
        orderedPacks: 6,
        receivedPacks: 3,
        unitCostPerPack: '1008.00',
        taxRatePct: '18',
      },
    ]);

    // Initial GRNs
    const [grn1] = await tx
      .insert(purchaseReceipts)
      .values({
        storeId,
        grnNumber: `GRN-${today.replaceAll('-', '').slice(2)}-001`,
        poId: po1.id,
        supplierId: sup1.id,
        supplierInvoiceNo: 'AMU-8841',
        receiptDate: addDaysISO(today, -10),
        dueDate: addDaysISO(today, 5),
        subtotal: '10200.00',
        taxTotal: '1836.00',
        grandTotal: '12036.00',
        paidAmount: '7000.00',
        paymentStatus: 'PARTIAL',
        notes: 'Received with 10+1 scheme on Tricone Choco Crunch',
      })
      .returning();

    const [grn2] = await tx
      .insert(purchaseReceipts)
      .values({
        storeId,
        grnNumber: `GRN-${today.replaceAll('-', '').slice(2)}-002`,
        poId: po2.id,
        supplierId: sup2.id,
        supplierInvoiceNo: 'KWL-2109',
        receiptDate: addDaysISO(today, -20),
        dueDate: addDaysISO(today, -2),
        subtotal: '5400.00',
        taxTotal: '972.00',
        grandTotal: '6372.00',
        paidAmount: '0.00',
        paymentStatus: 'UNPAID',
        notes: 'Overdue invoice for CreamBell packs',
      })
      .returning();

    await tx.insert(supplierPayments).values({
      storeId,
      supplierId: sup1.id,
      grnId: grn1.id,
      amount: '7000.00',
      mode: 'BANK_TRANSFER',
      referenceNo: 'UTR-49022184',
      paymentDate: addDaysISO(today, -6),
      notes: 'Part settlement',
    });

    await tx.insert(purchaseReceiptItems).values([
      {
        grnId: grn1.id,
        productId: bySku.get('AM-TRIC-CHO')!.id,
        batchNo: 'TC-2610A',
        mfgDate: addDaysISO(today, -45),
        expiryDate: addDaysISO(today, 75),
        receivedPacks: 6,
        freeSchemePacks: 1,
        meltedPacks: 0,
        unitCostPerPack: '768.00',
        taxRatePct: '18',
        taxAmount: '829.44',
        lineTotal: '5437.44',
      },
      {
        grnId: grn2.id,
        productId: bySku.get('CB-TUB-MNG700')!.id,
        batchNo: 'MG-2609B',
        mfgDate: addDaysISO(today, -60),
        expiryDate: addDaysISO(today, 10),
        receivedPacks: 5,
        freeSchemePacks: 0,
        meltedPacks: 0,
        unitCostPerPack: '1080.00',
        taxRatePct: '18',
        taxAmount: '972.00',
        lineTotal: '6372.00',
      },
    ]);

    // Batches (including near-expiry, expired sample, low stock & healthy stock!)
    const batchDefs = [
      { sku: 'AM-TRIC-CHO', batchNo: 'TC-2608-EXP', mfgOffset: -180, expOffset: 5, recv: 24, onHand: 11, cost: 30, grnId: grn1.id },
      { sku: 'AM-TRIC-CHO', batchNo: 'TC-2610A', mfgOffset: -45, expOffset: 75, recv: 168, onHand: 112, cost: 27.43, grnId: grn1.id },
      { sku: 'AM-TRIC-BS', batchNo: 'TB-2609C', mfgOffset: -60, expOffset: 42, recv: 96, onHand: 29, cost: 29, grnId: grn1.id },
      { sku: 'KW-CORN-DBL', batchNo: 'KC-2610D', mfgOffset: -30, expOffset: 110, recv: 72, onHand: 58, cost: 36, grnId: grn2.id },
      { sku: 'AM-CHOCOBAR', batchNo: 'CB-2609A', mfgOffset: -50, expOffset: 14, recv: 120, onHand: 82, cost: 17, grnId: grn1.id },
      { sku: 'AM-KULFI-MAL', batchNo: 'KM-2605X', mfgOffset: -150, expOffset: -3, recv: 20, onHand: 8, cost: 24, grnId: grn1.id },
      { sku: 'AM-KULFI-MAL', batchNo: 'KM-2610B', mfgOffset: -20, expOffset: 85, recv: 60, onHand: 46, cost: 24, grnId: grn1.id },
      { sku: 'AM-TUB-VAN4L', batchNo: 'VT-2610-01', mfgOffset: -15, expOffset: 90, recv: 120, onHand: 86, cost: 14, grnId: grn1.id },
      { sku: 'CB-TUB-MNG700', batchNo: 'MG-2609B', mfgOffset: -60, expOffset: 10, recv: 30, onHand: 8, cost: 180, grnId: grn2.id },
      { sku: 'WAFF-CONE-PK', batchNo: 'WC-2610', mfgOffset: -25, expOffset: 140, recv: 150, onHand: 118, cost: 6, grnId: null },
      { sku: 'CHOC-SYRUP-1L', batchNo: 'CS-2609', mfgOffset: -40, expOffset: 24, recv: 24, onHand: 10, cost: 65, grnId: grn2.id },
      { sku: 'KW-MAG-ALM', batchNo: 'MA-2610', mfgOffset: -18, expOffset: 95, recv: 48, onHand: 19, cost: 63, grnId: grn2.id },
    ];

    const insertedBatches: {
      sku: string;
      batch: typeof stockBatches.$inferSelect;
      product: typeof products.$inferSelect;
    }[] = [];
    for (const def of batchDefs) {
      const p = bySku.get(def.sku)!;
      const [b] = await tx
        .insert(stockBatches)
        .values({
          storeId,
          productId: p.id,
          grnId: def.grnId,
          batchNo: def.batchNo,
          mfgDate: addDaysISO(today, def.mfgOffset),
          expiryDate: addDaysISO(today, def.expOffset),
          qtyReceivedPcs: def.recv,
          qtyOnHandPcs: def.onHand,
          unitCostPcs: def.cost.toFixed(4),
          mrp: p.mrp,
          storageZone: p.storageZone,
          freezerCode: p.freezerCode,
        })
        .returning();
      insertedBatches.push({ sku: def.sku, batch: b, product: p });
      await tx.insert(inventoryLedger).values({
        storeId,
        productId: p.id,
        batchId: b.id,
        txnType: 'OPENING_IN',
        qtyChangePcs: def.onHand,
        unitCostPcs: def.cost.toFixed(4),
        referenceType: 'SEED',
        reason: 'Starter stock batch',
        createdBy,
      });
    }

    // Create 6 recent days of realistic sales for Daily & Monthly reports
    const sampleSalesSpec = [
      { dayOffset: -5, inv: '001', mode: 'CASH', items: [{ sku: 'AM-TRIC-CHO', qty: 14 }, { sku: 'AM-CHOCOBAR', qty: 12 }] },
      { dayOffset: -4, inv: '002', mode: 'UPI', items: [{ sku: 'KW-CORN-DBL', qty: 10 }, { sku: 'CB-TUB-MNG700', qty: 3 }] },
      { dayOffset: -3, inv: '003', mode: 'CARD', items: [{ sku: 'AM-TUB-VAN4L', qty: 20 }, { sku: 'WAFF-CONE-PK', qty: 18 }] },
      { dayOffset: -2, inv: '004', mode: 'CASH', items: [{ sku: 'AM-TRIC-BS', qty: 16 }, { sku: 'AM-KULFI-MAL', qty: 10 }] },
      { dayOffset: -1, inv: '005', mode: 'UPI', items: [{ sku: 'KW-MAG-ALM', qty: 8 }, { sku: 'AM-TRIC-CHO', qty: 12 }, { sku: 'CHOC-SYRUP-1L', qty: 2 }] },
      { dayOffset: 0, inv: '006', mode: 'CASH', items: [{ sku: 'AM-TRIC-CHO', qty: 6 }, { sku: 'KW-CORN-DBL', qty: 4 }, { sku: 'AM-TUB-VAN4L', qty: 8 }] },
    ];

    for (const s of sampleSalesSpec) {
      let subtotal = 0;
      let taxableTotal = 0;
      let cgstTotal = 0;
      let sgstTotal = 0;
      let totalCogs = 0;

      const preparedItems = s.items.map((it) => {
        const p = bySku.get(it.sku)!;
        const unitPrice = Number(p.sellingPrice);
        const taxRate = Number(p.taxRatePct);
        const lineGross = unitPrice * it.qty;
        const taxable = lineGross / (1 + taxRate / 100);
        const tax = lineGross - taxable;
        const batchEntry = insertedBatches.find((b) => b.sku === it.sku && b.batch.expiryDate >= today)!;
        const cogs = Number(batchEntry.batch.unitCostPcs) * it.qty;
        subtotal += lineGross;
        taxableTotal += taxable;
        cgstTotal += tax / 2;
        sgstTotal += tax / 2;
        totalCogs += cogs;
        return { p, it, unitPrice, taxRate, lineGross, taxable, tax, batchEntry, cogs };
      });

      const saleDate = addDaysISO(today, s.dayOffset);
      const [saleRow] = await tx
        .insert(sales)
        .values({
          storeId,
          invoiceNo: `INV-${saleDate.replaceAll('-', '').slice(2)}-${s.inv}`,
          saleDate,
          customerName: s.mode === 'CARD' ? 'Party Order' : 'Walk-in Customer',
          subtotal: subtotal.toFixed(2),
          discountTotal: '0.00',
          taxableTotal: taxableTotal.toFixed(2),
          cgstTotal: cgstTotal.toFixed(2),
          sgstTotal: sgstTotal.toFixed(2),
          grandTotal: subtotal.toFixed(2),
          totalCogs: totalCogs.toFixed(2),
          grossProfit: (taxableTotal - totalCogs).toFixed(2),
          status: 'COMPLETED',
          createdBy,
        })
        .returning();

      await tx.insert(salePayments).values({
        saleId: saleRow.id,
        mode: s.mode,
        amount: subtotal.toFixed(2),
        referenceNo: s.mode === 'UPI' ? `UPI${s.inv}9821` : '',
      });

      for (const pi of preparedItems) {
        const [si] = await tx
          .insert(saleItems)
          .values({
            saleId: saleRow.id,
            productId: pi.p.id,
            productName: pi.p.name,
            brand: pi.p.brand,
            category: pi.p.category,
            hsnCode: pi.p.hsnCode,
            taxRatePct: pi.p.taxRatePct,
            mrp: pi.p.mrp,
            unitPrice: pi.unitPrice.toFixed(2),
            qtyPcs: pi.it.qty,
            taxableValue: pi.taxable.toFixed(2),
            cgstAmount: (pi.tax / 2).toFixed(2),
            sgstAmount: (pi.tax / 2).toFixed(2),
            lineTotal: pi.lineGross.toFixed(2),
            cogsTotal: pi.cogs.toFixed(2),
          })
          .returning();

        await tx.insert(saleBatchAllocations).values({
          saleItemId: si.id,
          batchId: pi.batchEntry.batch.id,
          qtyAllocatedPcs: pi.it.qty,
          batchUnitCostPcs: pi.batchEntry.batch.unitCostPcs,
        });
      }
    }

    // One damage entry (freezer meltage claimable)
    const chocoBatch = insertedBatches.find((b) => b.sku === 'AM-TRIC-CHO')!;
    await tx.insert(damageEntries).values({
      storeId,
      productId: chocoBatch.product.id,
      batchId: chocoBatch.batch.id,
      reasonCode: 'TRANSIT_DAMAGE',
      qtyPcs: 6,
      unitCostPcs: chocoBatch.batch.unitCostPcs,
      totalLossValue: (Number(chocoBatch.batch.unitCostPcs) * 6).toFixed(2),
      claimableFromSupplier: true,
      claimStatus: 'PENDING_CLAIM',
      notes: 'Softened box corner during unloading',
      entryDate: addDaysISO(today, -3),
    });

    // Open today's shift
    await tx.insert(cashShifts).values({
      storeId,
      shiftDate: today,
      openingCash: '2500.00',
      cashExpenses: '120.00',
      status: 'OPEN',
      notes: 'Morning counter float',
      openedBy: createdBy,
    });

    return { seeded: true, message: 'Starter ice cream catalogue and sample activity loaded.' };
  });
}
