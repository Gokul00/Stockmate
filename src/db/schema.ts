import {
  boolean,
  index,
  integer,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  name: text('name').default(''),
  photoUrl: text('photo_url').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const stores = pgTable('stores', {
  id: serial('id').primaryKey(),
  ownerId: integer('owner_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  name: text('name').notNull().default('Stockmate Ice Cream'),
  gstin: text('gstin').default(''),
  address: text('address').default(''),
  phone: text('phone').default(''),
  currency: text('currency').notNull().default('INR'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const storeMembers = pgTable(
  'store_members',
  {
    id: serial('id').primaryKey(),
    storeId: integer('store_id')
      .references(() => stores.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    email: text('email').notNull(),
    displayName: text('display_name').default(''),
    role: text('role').notNull().default('CASHIER'), // OWNER, MANAGER, CASHIER, STOREKEEPER
    active: boolean('active').notNull().default(true),
    invitedBy: text('invited_by').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('store_members_store_email_uniq').on(table.storeId, table.email),
    index('store_members_email_idx').on(table.email),
    index('store_members_store_idx').on(table.storeId),
  ]
);

export const suppliers = pgTable(
  'suppliers',
  {
    id: serial('id').primaryKey(),
    storeId: integer('store_id')
      .references(() => stores.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    contactPerson: text('contact_person').default(''),
    phone: text('phone').default(''),
    email: text('email').default(''),
    gstin: text('gstin').default(''),
    address: text('address').default(''),
    creditDays: integer('credit_days').notNull().default(15),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('suppliers_store_idx').on(table.storeId)]
);

export const products = pgTable(
  'products',
  {
    id: serial('id').primaryKey(),
    storeId: integer('store_id')
      .references(() => stores.id, { onDelete: 'cascade' })
      .notNull(),
    sku: text('sku').notNull(),
    barcode: text('barcode').default(''),
    name: text('name').notNull(),
    brand: text('brand').notNull().default('House'),
    category: text('category').notNull().default('Cones'),
    purchaseUom: text('purchase_uom').notNull().default('BOX'),
    baseSellUom: text('base_sell_uom').notNull().default('PCS'),
    packSize: integer('pack_size').notNull().default(12),
    mrp: numeric('mrp', { precision: 12, scale: 2 }).notNull().default('0'),
    sellingPrice: numeric('selling_price', { precision: 12, scale: 2 }).notNull().default('0'),
    defaultCostPerPack: numeric('default_cost_per_pack', { precision: 12, scale: 2 })
      .notNull()
      .default('0'),
    hsnCode: text('hsn_code').notNull().default('21050000'),
    taxRatePct: numeric('tax_rate_pct', { precision: 5, scale: 2 }).notNull().default('18'),
    storageZone: text('storage_zone').notNull().default('DEEP_FREEZER_-18C'),
    freezerCode: text('freezer_code').default('FZ-01'),
    reorderLevelPcs: integer('reorder_level_pcs').notNull().default(24),
    targetStockPcs: integer('target_stock_pcs').notNull().default(72),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('products_store_sku_uniq').on(table.storeId, table.sku),
    index('products_store_idx').on(table.storeId),
  ]
);

export const purchaseOrders = pgTable(
  'purchase_orders',
  {
    id: serial('id').primaryKey(),
    storeId: integer('store_id')
      .references(() => stores.id, { onDelete: 'cascade' })
      .notNull(),
    poNumber: text('po_number').notNull(),
    supplierId: integer('supplier_id')
      .references(() => suppliers.id)
      .notNull(),
    status: text('status').notNull().default('DRAFT'), // DRAFT, SENT, PARTIALLY_RECEIVED, CLOSED, CANCELLED
    orderDate: text('order_date').notNull(),
    expectedDate: text('expected_date').default(''),
    notes: text('notes').default(''),
    totalEstimated: numeric('total_estimated', { precision: 12, scale: 2 }).notNull().default('0'),
    clientTxnUuid: text('client_txn_uuid').unique(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('po_store_num_uniq').on(table.storeId, table.poNumber),
    index('po_store_idx').on(table.storeId),
  ]
);

export const purchaseOrderItems = pgTable(
  'purchase_order_items',
  {
    id: serial('id').primaryKey(),
    poId: integer('po_id')
      .references(() => purchaseOrders.id, { onDelete: 'cascade' })
      .notNull(),
    productId: integer('product_id')
      .references(() => products.id)
      .notNull(),
    orderedPacks: integer('ordered_packs').notNull(),
    receivedPacks: integer('received_packs').notNull().default(0),
    unitCostPerPack: numeric('unit_cost_per_pack', { precision: 12, scale: 2 }).notNull(),
    taxRatePct: numeric('tax_rate_pct', { precision: 5, scale: 2 }).notNull().default('18'),
  },
  (table) => [index('poi_po_idx').on(table.poId)]
);

export const purchaseReceipts = pgTable(
  'purchase_receipts',
  {
    id: serial('id').primaryKey(),
    storeId: integer('store_id')
      .references(() => stores.id, { onDelete: 'cascade' })
      .notNull(),
    grnNumber: text('grn_number').notNull(),
    poId: integer('po_id').references(() => purchaseOrders.id),
    supplierId: integer('supplier_id')
      .references(() => suppliers.id)
      .notNull(),
    supplierInvoiceNo: text('supplier_invoice_no').default(''),
    receiptDate: text('receipt_date').notNull(),
    dueDate: text('due_date').notNull(),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull().default('0'),
    taxTotal: numeric('tax_total', { precision: 12, scale: 2 }).notNull().default('0'),
    grandTotal: numeric('grand_total', { precision: 12, scale: 2 }).notNull().default('0'),
    paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).notNull().default('0'),
    paymentStatus: text('payment_status').notNull().default('UNPAID'), // UNPAID, PARTIAL, PAID
    notes: text('notes').default(''),
    clientTxnUuid: text('client_txn_uuid').unique(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('grn_store_num_uniq').on(table.storeId, table.grnNumber),
    index('grn_store_idx').on(table.storeId),
  ]
);

export const purchaseReceiptItems = pgTable(
  'purchase_receipt_items',
  {
    id: serial('id').primaryKey(),
    grnId: integer('grn_id')
      .references(() => purchaseReceipts.id, { onDelete: 'cascade' })
      .notNull(),
    poItemId: integer('po_item_id').references(() => purchaseOrderItems.id),
    productId: integer('product_id')
      .references(() => products.id)
      .notNull(),
    batchNo: text('batch_no').notNull(),
    mfgDate: text('mfg_date').default(''),
    expiryDate: text('expiry_date').notNull(),
    receivedPacks: integer('received_packs').notNull().default(0),
    freeSchemePacks: integer('free_scheme_packs').notNull().default(0),
    meltedPacks: integer('melted_packs').notNull().default(0),
    unitCostPerPack: numeric('unit_cost_per_pack', { precision: 12, scale: 2 }).notNull(),
    taxRatePct: numeric('tax_rate_pct', { precision: 5, scale: 2 }).notNull().default('18'),
    taxAmount: numeric('tax_amount', { precision: 12, scale: 2 }).notNull().default('0'),
    lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull().default('0'),
  },
  (table) => [index('gri_grn_idx').on(table.grnId)]
);

export const stockBatches = pgTable(
  'stock_batches',
  {
    id: serial('id').primaryKey(),
    storeId: integer('store_id')
      .references(() => stores.id, { onDelete: 'cascade' })
      .notNull(),
    productId: integer('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    grnId: integer('grn_id').references(() => purchaseReceipts.id),
    batchNo: text('batch_no').notNull(),
    mfgDate: text('mfg_date').default(''),
    expiryDate: text('expiry_date').notNull(),
    qtyReceivedPcs: integer('qty_received_pcs').notNull(),
    qtyOnHandPcs: integer('qty_on_hand_pcs').notNull(),
    unitCostPcs: numeric('unit_cost_pcs', { precision: 12, scale: 4 }).notNull(),
    mrp: numeric('mrp', { precision: 12, scale: 2 }).notNull().default('0'),
    storageZone: text('storage_zone').notNull().default('DEEP_FREEZER_-18C'),
    freezerCode: text('freezer_code').default('FZ-01'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('batches_store_prod_idx').on(table.storeId, table.productId),
    index('batches_expiry_idx').on(table.storeId, table.expiryDate),
  ]
);

export const inventoryLedger = pgTable(
  'inventory_ledger',
  {
    id: serial('id').primaryKey(),
    storeId: integer('store_id')
      .references(() => stores.id, { onDelete: 'cascade' })
      .notNull(),
    productId: integer('product_id')
      .references(() => products.id)
      .notNull(),
    batchId: integer('batch_id').references(() => stockBatches.id),
    txnType: text('txn_type').notNull(), // OPENING_IN, GRN_IN, FREE_SCHEME_IN, SALE_OUT, RETURN_IN, DAMAGE_OUT, AUDIT_IN, AUDIT_OUT
    qtyChangePcs: integer('qty_change_pcs').notNull(),
    unitCostPcs: numeric('unit_cost_pcs', { precision: 12, scale: 4 }).notNull().default('0'),
    referenceType: text('reference_type').default(''),
    referenceId: integer('reference_id'),
    reason: text('reason').default(''),
    clientTxnUuid: text('client_txn_uuid'),
    createdBy: text('created_by').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('ledger_store_prod_idx').on(table.storeId, table.productId)]
);

export const supplierPayments = pgTable(
  'supplier_payments',
  {
    id: serial('id').primaryKey(),
    storeId: integer('store_id')
      .references(() => stores.id, { onDelete: 'cascade' })
      .notNull(),
    supplierId: integer('supplier_id')
      .references(() => suppliers.id)
      .notNull(),
    grnId: integer('grn_id').references(() => purchaseReceipts.id),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    mode: text('mode').notNull().default('BANK_TRANSFER'), // CASH, UPI, BANK_TRANSFER, CHEQUE
    referenceNo: text('reference_no').default(''),
    paymentDate: text('payment_date').notNull(),
    notes: text('notes').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('sup_pay_store_idx').on(table.storeId)]
);

export const sales = pgTable(
  'sales',
  {
    id: serial('id').primaryKey(),
    storeId: integer('store_id')
      .references(() => stores.id, { onDelete: 'cascade' })
      .notNull(),
    invoiceNo: text('invoice_no').notNull(),
    saleDate: text('sale_date').notNull(),
    customerName: text('customer_name').default('Walk-in Customer'),
    customerPhone: text('customer_phone').default(''),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull().default('0'),
    discountTotal: numeric('discount_total', { precision: 12, scale: 2 }).notNull().default('0'),
    taxableTotal: numeric('taxable_total', { precision: 12, scale: 2 }).notNull().default('0'),
    cgstTotal: numeric('cgst_total', { precision: 12, scale: 2 }).notNull().default('0'),
    sgstTotal: numeric('sgst_total', { precision: 12, scale: 2 }).notNull().default('0'),
    grandTotal: numeric('grand_total', { precision: 12, scale: 2 }).notNull().default('0'),
    totalCogs: numeric('total_cogs', { precision: 12, scale: 2 }).notNull().default('0'),
    grossProfit: numeric('gross_profit', { precision: 12, scale: 2 }).notNull().default('0'),
    status: text('status').notNull().default('COMPLETED'), // COMPLETED, PARTIALLY_RETURNED, RETURNED
    clientTxnUuid: text('client_txn_uuid').unique(),
    createdBy: text('created_by').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('sales_store_inv_uniq').on(table.storeId, table.invoiceNo),
    index('sales_store_date_idx').on(table.storeId, table.saleDate),
  ]
);

export const saleItems = pgTable(
  'sale_items',
  {
    id: serial('id').primaryKey(),
    saleId: integer('sale_id')
      .references(() => sales.id, { onDelete: 'cascade' })
      .notNull(),
    productId: integer('product_id')
      .references(() => products.id)
      .notNull(),
    productName: text('product_name').notNull(),
    brand: text('brand').notNull().default(''),
    category: text('category').notNull().default(''),
    hsnCode: text('hsn_code').notNull().default('21050000'),
    taxRatePct: numeric('tax_rate_pct', { precision: 5, scale: 2 }).notNull().default('18'),
    mrp: numeric('mrp', { precision: 12, scale: 2 }).notNull().default('0'),
    unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull(),
    qtyPcs: integer('qty_pcs').notNull(),
    returnedQtyPcs: integer('returned_qty_pcs').notNull().default(0),
    discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).notNull().default('0'),
    taxableValue: numeric('taxable_value', { precision: 12, scale: 2 }).notNull().default('0'),
    cgstAmount: numeric('cgst_amount', { precision: 12, scale: 2 }).notNull().default('0'),
    sgstAmount: numeric('sgst_amount', { precision: 12, scale: 2 }).notNull().default('0'),
    lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull().default('0'),
    cogsTotal: numeric('cogs_total', { precision: 12, scale: 2 }).notNull().default('0'),
    batchOverrideUsed: boolean('batch_override_used').notNull().default(false),
  },
  (table) => [index('sale_items_sale_idx').on(table.saleId)]
);

export const saleBatchAllocations = pgTable(
  'sale_batch_allocations',
  {
    id: serial('id').primaryKey(),
    saleItemId: integer('sale_item_id')
      .references(() => saleItems.id, { onDelete: 'cascade' })
      .notNull(),
    batchId: integer('batch_id')
      .references(() => stockBatches.id)
      .notNull(),
    qtyAllocatedPcs: integer('qty_allocated_pcs').notNull(),
    returnedQtyPcs: integer('returned_qty_pcs').notNull().default(0),
    batchUnitCostPcs: numeric('batch_unit_cost_pcs', { precision: 12, scale: 4 }).notNull(),
  },
  (table) => [index('sba_item_idx').on(table.saleItemId)]
);

export const salePayments = pgTable(
  'sale_payments',
  {
    id: serial('id').primaryKey(),
    saleId: integer('sale_id')
      .references(() => sales.id, { onDelete: 'cascade' })
      .notNull(),
    mode: text('mode').notNull(), // CASH, UPI, CARD, CREDIT
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    referenceNo: text('reference_no').default(''),
  },
  (table) => [index('sale_payments_sale_idx').on(table.saleId)]
);

export const saleReturns = pgTable(
  'sale_returns',
  {
    id: serial('id').primaryKey(),
    storeId: integer('store_id')
      .references(() => stores.id, { onDelete: 'cascade' })
      .notNull(),
    saleId: integer('sale_id')
      .references(() => sales.id)
      .notNull(),
    returnDate: text('return_date').notNull(),
    reason: text('reason').default('Customer return'),
    refundMode: text('refund_mode').notNull().default('CASH'), // CASH, UPI, CREDIT_NOTE
    refundAmount: numeric('refund_amount', { precision: 12, scale: 2 }).notNull(),
    clientTxnUuid: text('client_txn_uuid').unique(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('sale_returns_store_idx').on(table.storeId)]
);

export const damageEntries = pgTable(
  'damage_entries',
  {
    id: serial('id').primaryKey(),
    storeId: integer('store_id')
      .references(() => stores.id, { onDelete: 'cascade' })
      .notNull(),
    productId: integer('product_id')
      .references(() => products.id)
      .notNull(),
    batchId: integer('batch_id').references(() => stockBatches.id),
    reasonCode: text('reason_code').notNull(), // FREEZER_MELTAGE, POWER_FAILURE, TRANSIT_DAMAGE, CRUSHED_CONE_CUP, EXPIRED_WRITEOFF, TASTING_SAMPLE
    qtyPcs: integer('qty_pcs').notNull(),
    unitCostPcs: numeric('unit_cost_pcs', { precision: 12, scale: 4 }).notNull(),
    totalLossValue: numeric('total_loss_value', { precision: 12, scale: 2 }).notNull(),
    claimableFromSupplier: boolean('claimable_from_supplier').notNull().default(false),
    claimStatus: text('claim_status').notNull().default('ABSORBED'), // ABSORBED, PENDING_CLAIM, CREDIT_NOTE_RECEIVED
    notes: text('notes').default(''),
    entryDate: text('entry_date').notNull(),
    clientTxnUuid: text('client_txn_uuid').unique(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('damage_store_date_idx').on(table.storeId, table.entryDate)]
);

export const stockAudits = pgTable(
  'stock_audits',
  {
    id: serial('id').primaryKey(),
    storeId: integer('store_id')
      .references(() => stores.id, { onDelete: 'cascade' })
      .notNull(),
    auditDate: text('audit_date').notNull(),
    scopeZone: text('scope_zone').default('ALL'),
    scopeFreezer: text('scope_freezer').default('ALL'),
    status: text('status').notNull().default('POSTED'),
    totalVarianceQty: integer('total_variance_qty').notNull().default(0),
    totalVarianceValue: numeric('total_variance_value', { precision: 12, scale: 2 })
      .notNull()
      .default('0'),
    notes: text('notes').default(''),
    createdBy: text('created_by').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('audits_store_idx').on(table.storeId)]
);

export const stockAuditItems = pgTable(
  'stock_audit_items',
  {
    id: serial('id').primaryKey(),
    auditId: integer('audit_id')
      .references(() => stockAudits.id, { onDelete: 'cascade' })
      .notNull(),
    productId: integer('product_id')
      .references(() => products.id)
      .notNull(),
    batchId: integer('batch_id')
      .references(() => stockBatches.id)
      .notNull(),
    systemQtyPcs: integer('system_qty_pcs').notNull(),
    countedQtyPcs: integer('counted_qty_pcs').notNull(),
    varianceQtyPcs: integer('variance_qty_pcs').notNull(),
    unitCostPcs: numeric('unit_cost_pcs', { precision: 12, scale: 4 }).notNull(),
    varianceValue: numeric('variance_value', { precision: 12, scale: 2 }).notNull(),
    reason: text('reason').default(''),
  },
  (table) => [index('audit_items_audit_idx').on(table.auditId)]
);

export const cashShifts = pgTable(
  'cash_shifts',
  {
    id: serial('id').primaryKey(),
    storeId: integer('store_id')
      .references(() => stores.id, { onDelete: 'cascade' })
      .notNull(),
    shiftDate: text('shift_date').notNull(),
    openedAt: timestamp('opened_at').defaultNow().notNull(),
    closedAt: timestamp('closed_at'),
    openingCash: numeric('opening_cash', { precision: 12, scale: 2 }).notNull().default('0'),
    cashExpenses: numeric('cash_expenses', { precision: 12, scale: 2 }).notNull().default('0'),
    cashSalesTotal: numeric('cash_sales_total', { precision: 12, scale: 2 }).notNull().default('0'),
    cashRefundsTotal: numeric('cash_refunds_total', { precision: 12, scale: 2 })
      .notNull()
      .default('0'),
    upiTotal: numeric('upi_total', { precision: 12, scale: 2 }).notNull().default('0'),
    cardTotal: numeric('card_total', { precision: 12, scale: 2 }).notNull().default('0'),
    creditTotal: numeric('credit_total', { precision: 12, scale: 2 }).notNull().default('0'),
    expectedCash: numeric('expected_cash', { precision: 12, scale: 2 }).notNull().default('0'),
    countedCash: numeric('counted_cash', { precision: 12, scale: 2 }),
    varianceCash: numeric('variance_cash', { precision: 12, scale: 2 }),
    status: text('status').notNull().default('OPEN'), // OPEN, CLOSED
    notes: text('notes').default(''),
    openedBy: text('opened_by').default(''),
  },
  (table) => [index('cash_shifts_store_date_idx').on(table.storeId, table.shiftDate)]
);
