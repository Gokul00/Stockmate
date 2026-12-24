export interface StoreProfile {
  id: number;
  name: string;
  gstin: string | null;
  address: string | null;
  phone: string | null;
  currency: string;
}

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  name: string | null;
  photoUrl: string | null;
}

export interface StockBatchItem {
  id: number;
  productId: number;
  batchNo: string;
  mfgDate: string | null;
  expiryDate: string;
  qtyReceivedPcs: number;
  qtyOnHandPcs: number;
  unitCostPcs: number;
  mrp: number;
  storageZone: string;
  freezerCode: string | null;
  daysLeft: number;
  isExpired: boolean;
  costValue?: number;
  displayQty?: string;
  sku?: string;
  productName?: string;
  brand?: string;
  category?: string;
}

export interface ProductRecord {
  id: number;
  sku: string;
  barcode: string | null;
  name: string;
  brand: string;
  category: string;
  purchaseUom: string;
  baseSellUom: string;
  packSize: number;
  mrp: number;
  sellingPrice: number;
  defaultCostPerPack: number;
  costPerPieceEstimate: number;
  hsnCode: string;
  taxRatePct: number;
  storageZone: 'DEEP_FREEZER_-18C' | 'CHILLER_4C' | 'AMBIENT';
  freezerCode: string | null;
  reorderLevelPcs: number;
  targetStockPcs: number;
  active: boolean;
  totalOnHandPcs: number;
  sellablePcs: number;
  expiredPcs: number;
  displayQty: string;
  sellableDisplayQty: string;
  costValue: number;
  earliestSellableExpiry: string | null;
  earliestDaysLeft: number | null;
  isLowStock: boolean;
  hasExpiredStock: boolean;
  activeBatches: StockBatchItem[];
}

export interface ReorderAlert {
  productId: number;
  sku: string;
  name: string;
  brand: string;
  freezerCode: string | null;
  packSize: number;
  purchaseUom: string;
  baseSellUom: string;
  sellablePcs: number;
  displayQty: string;
  reorderLevelPcs: number;
  targetStockPcs: number;
  suggestedPacks: number;
  defaultCostPerPack: number;
}

export interface OverviewStats {
  productCount: number;
  todaySalesTotal: number;
  todayInvoices: number;
  todayProfitTotal: number;
  monthSalesTotal: number;
  monthProfitTotal: number;
  stockCostValue: number;
  expiredBatchCount: number;
  expiring15BatchCount: number;
  expiringValue: number;
  lowStockCount: number;
  openPoCount: number;
  supplierDueTotal: number;
  hasOpenShift: boolean;
  reorderAlerts: ReorderAlert[];
  dailySeries: { date: string; label: string; sales: number; profit: number; purchases: number }[];
}

export interface SupplierRecord {
  id: number;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  address: string | null;
  creditDays: number;
  grnCount: number;
  totalBilled: number;
  totalPaid: number;
  outstanding: number;
}

export interface PurchaseOrderRecord {
  id: number;
  poNumber: string;
  supplierId: number;
  supplierName: string;
  status: string;
  orderDate: string;
  expectedDate: string | null;
  notes: string | null;
  totalEstimated: number;
  items: {
    id: number;
    poId: number;
    productId: number;
    productName: string;
    sku: string;
    packSize: number;
    purchaseUom: string;
    orderedPacks: number;
    receivedPacks: number;
    unitCostPerPack: number;
    taxRatePct: number;
  }[];
}

export interface GrnRecord {
  id: number;
  grnNumber: string;
  poId: number | null;
  supplierId: number;
  supplierName: string;
  supplierInvoiceNo: string | null;
  receiptDate: string;
  dueDate: string;
  subtotal: number;
  taxTotal: number;
  grandTotal: number;
  paidAmount: number;
  balanceDue: number;
  paymentStatus: string;
  isOverdue: boolean;
  notes: string | null;
}

export interface SaleRecord {
  id: number;
  invoiceNo: string;
  saleDate: string;
  customerName: string | null;
  customerPhone: string | null;
  subtotal: number;
  discountTotal: number;
  taxableTotal: number;
  cgstTotal: number;
  sgstTotal: number;
  grandTotal: number;
  totalCogs: number;
  grossProfit: number;
  status: string;
  payments: { id: number; mode: string; amount: number; referenceNo: string | null }[];
  items: {
    id: number;
    productId: number;
    productName: string;
    hsnCode: string;
    taxRatePct: number;
    unitPrice: number;
    qtyPcs: number;
    returnedQtyPcs: number;
    lineTotal: number;
    batchOverrideUsed: boolean;
  }[];
}

export type StoreRole = 'OWNER' | 'MANAGER' | 'CASHIER' | 'STOREKEEPER';

export interface StoreMembership {
  storeId: number;
  storeName: string;
  role: StoreRole;
}

export interface StaffMember {
  id: number;
  email: string;
  displayName: string | null;
  role: StoreRole;
  active: boolean;
  userId: number | null;
  invitedBy: string | null;
  createdAt: string;
}

export type NavTab =
  | 'overview'
  | 'pos'
  | 'stock'
  | 'purchases'
  | 'sales'
  | 'cash'
  | 'reports'
  | 'team';
