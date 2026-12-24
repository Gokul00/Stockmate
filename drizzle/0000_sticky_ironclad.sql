CREATE TABLE "cash_shifts" (
	"id" serial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"shift_date" text NOT NULL,
	"opened_at" timestamp DEFAULT now() NOT NULL,
	"closed_at" timestamp,
	"opening_cash" numeric(12, 2) DEFAULT '0' NOT NULL,
	"cash_expenses" numeric(12, 2) DEFAULT '0' NOT NULL,
	"cash_sales_total" numeric(12, 2) DEFAULT '0' NOT NULL,
	"cash_refunds_total" numeric(12, 2) DEFAULT '0' NOT NULL,
	"upi_total" numeric(12, 2) DEFAULT '0' NOT NULL,
	"card_total" numeric(12, 2) DEFAULT '0' NOT NULL,
	"credit_total" numeric(12, 2) DEFAULT '0' NOT NULL,
	"expected_cash" numeric(12, 2) DEFAULT '0' NOT NULL,
	"counted_cash" numeric(12, 2),
	"variance_cash" numeric(12, 2),
	"status" text DEFAULT 'OPEN' NOT NULL,
	"notes" text DEFAULT '',
	"opened_by" text DEFAULT ''
);
--> statement-breakpoint
CREATE TABLE "damage_entries" (
	"id" serial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"product_id" integer NOT NULL,
	"batch_id" integer,
	"reason_code" text NOT NULL,
	"qty_pcs" integer NOT NULL,
	"unit_cost_pcs" numeric(12, 4) NOT NULL,
	"total_loss_value" numeric(12, 2) NOT NULL,
	"claimable_from_supplier" boolean DEFAULT false NOT NULL,
	"claim_status" text DEFAULT 'ABSORBED' NOT NULL,
	"notes" text DEFAULT '',
	"entry_date" text NOT NULL,
	"client_txn_uuid" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "damage_entries_client_txn_uuid_unique" UNIQUE("client_txn_uuid")
);
--> statement-breakpoint
CREATE TABLE "inventory_ledger" (
	"id" serial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"product_id" integer NOT NULL,
	"batch_id" integer,
	"txn_type" text NOT NULL,
	"qty_change_pcs" integer NOT NULL,
	"unit_cost_pcs" numeric(12, 4) DEFAULT '0' NOT NULL,
	"reference_type" text DEFAULT '',
	"reference_id" integer,
	"reason" text DEFAULT '',
	"client_txn_uuid" text,
	"created_by" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" serial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"sku" text NOT NULL,
	"barcode" text DEFAULT '',
	"name" text NOT NULL,
	"brand" text DEFAULT 'House' NOT NULL,
	"category" text DEFAULT 'Cones' NOT NULL,
	"purchase_uom" text DEFAULT 'BOX' NOT NULL,
	"base_sell_uom" text DEFAULT 'PCS' NOT NULL,
	"pack_size" integer DEFAULT 12 NOT NULL,
	"mrp" numeric(12, 2) DEFAULT '0' NOT NULL,
	"selling_price" numeric(12, 2) DEFAULT '0' NOT NULL,
	"default_cost_per_pack" numeric(12, 2) DEFAULT '0' NOT NULL,
	"hsn_code" text DEFAULT '21050000' NOT NULL,
	"tax_rate_pct" numeric(5, 2) DEFAULT '18' NOT NULL,
	"storage_zone" text DEFAULT 'DEEP_FREEZER_-18C' NOT NULL,
	"freezer_code" text DEFAULT 'FZ-01',
	"reorder_level_pcs" integer DEFAULT 24 NOT NULL,
	"target_stock_pcs" integer DEFAULT 72 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_order_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"po_id" integer NOT NULL,
	"product_id" integer NOT NULL,
	"ordered_packs" integer NOT NULL,
	"received_packs" integer DEFAULT 0 NOT NULL,
	"unit_cost_per_pack" numeric(12, 2) NOT NULL,
	"tax_rate_pct" numeric(5, 2) DEFAULT '18' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"po_number" text NOT NULL,
	"supplier_id" integer NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"order_date" text NOT NULL,
	"expected_date" text DEFAULT '',
	"notes" text DEFAULT '',
	"total_estimated" numeric(12, 2) DEFAULT '0' NOT NULL,
	"client_txn_uuid" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_orders_client_txn_uuid_unique" UNIQUE("client_txn_uuid")
);
--> statement-breakpoint
CREATE TABLE "purchase_receipt_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"grn_id" integer NOT NULL,
	"po_item_id" integer,
	"product_id" integer NOT NULL,
	"batch_no" text NOT NULL,
	"mfg_date" text DEFAULT '',
	"expiry_date" text NOT NULL,
	"received_packs" integer DEFAULT 0 NOT NULL,
	"free_scheme_packs" integer DEFAULT 0 NOT NULL,
	"melted_packs" integer DEFAULT 0 NOT NULL,
	"unit_cost_per_pack" numeric(12, 2) NOT NULL,
	"tax_rate_pct" numeric(5, 2) DEFAULT '18' NOT NULL,
	"tax_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
	"line_total" numeric(12, 2) DEFAULT '0' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_receipts" (
	"id" serial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"grn_number" text NOT NULL,
	"po_id" integer,
	"supplier_id" integer NOT NULL,
	"supplier_invoice_no" text DEFAULT '',
	"receipt_date" text NOT NULL,
	"due_date" text NOT NULL,
	"subtotal" numeric(12, 2) DEFAULT '0' NOT NULL,
	"tax_total" numeric(12, 2) DEFAULT '0' NOT NULL,
	"grand_total" numeric(12, 2) DEFAULT '0' NOT NULL,
	"paid_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
	"payment_status" text DEFAULT 'UNPAID' NOT NULL,
	"notes" text DEFAULT '',
	"client_txn_uuid" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_receipts_client_txn_uuid_unique" UNIQUE("client_txn_uuid")
);
--> statement-breakpoint
CREATE TABLE "sale_batch_allocations" (
	"id" serial PRIMARY KEY NOT NULL,
	"sale_item_id" integer NOT NULL,
	"batch_id" integer NOT NULL,
	"qty_allocated_pcs" integer NOT NULL,
	"returned_qty_pcs" integer DEFAULT 0 NOT NULL,
	"batch_unit_cost_pcs" numeric(12, 4) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sale_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"sale_id" integer NOT NULL,
	"product_id" integer NOT NULL,
	"product_name" text NOT NULL,
	"brand" text DEFAULT '' NOT NULL,
	"category" text DEFAULT '' NOT NULL,
	"hsn_code" text DEFAULT '21050000' NOT NULL,
	"tax_rate_pct" numeric(5, 2) DEFAULT '18' NOT NULL,
	"mrp" numeric(12, 2) DEFAULT '0' NOT NULL,
	"unit_price" numeric(12, 2) NOT NULL,
	"qty_pcs" integer NOT NULL,
	"returned_qty_pcs" integer DEFAULT 0 NOT NULL,
	"discount_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
	"taxable_value" numeric(12, 2) DEFAULT '0' NOT NULL,
	"cgst_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
	"sgst_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
	"line_total" numeric(12, 2) DEFAULT '0' NOT NULL,
	"cogs_total" numeric(12, 2) DEFAULT '0' NOT NULL,
	"batch_override_used" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sale_payments" (
	"id" serial PRIMARY KEY NOT NULL,
	"sale_id" integer NOT NULL,
	"mode" text NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"reference_no" text DEFAULT ''
);
--> statement-breakpoint
CREATE TABLE "sale_returns" (
	"id" serial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"sale_id" integer NOT NULL,
	"return_date" text NOT NULL,
	"reason" text DEFAULT 'Customer return',
	"refund_mode" text DEFAULT 'CASH' NOT NULL,
	"refund_amount" numeric(12, 2) NOT NULL,
	"client_txn_uuid" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "sale_returns_client_txn_uuid_unique" UNIQUE("client_txn_uuid")
);
--> statement-breakpoint
CREATE TABLE "sales" (
	"id" serial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"invoice_no" text NOT NULL,
	"sale_date" text NOT NULL,
	"customer_name" text DEFAULT 'Walk-in Customer',
	"customer_phone" text DEFAULT '',
	"subtotal" numeric(12, 2) DEFAULT '0' NOT NULL,
	"discount_total" numeric(12, 2) DEFAULT '0' NOT NULL,
	"taxable_total" numeric(12, 2) DEFAULT '0' NOT NULL,
	"cgst_total" numeric(12, 2) DEFAULT '0' NOT NULL,
	"sgst_total" numeric(12, 2) DEFAULT '0' NOT NULL,
	"grand_total" numeric(12, 2) DEFAULT '0' NOT NULL,
	"total_cogs" numeric(12, 2) DEFAULT '0' NOT NULL,
	"gross_profit" numeric(12, 2) DEFAULT '0' NOT NULL,
	"status" text DEFAULT 'COMPLETED' NOT NULL,
	"client_txn_uuid" text,
	"created_by" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "sales_client_txn_uuid_unique" UNIQUE("client_txn_uuid")
);
--> statement-breakpoint
CREATE TABLE "stock_audit_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"audit_id" integer NOT NULL,
	"product_id" integer NOT NULL,
	"batch_id" integer NOT NULL,
	"system_qty_pcs" integer NOT NULL,
	"counted_qty_pcs" integer NOT NULL,
	"variance_qty_pcs" integer NOT NULL,
	"unit_cost_pcs" numeric(12, 4) NOT NULL,
	"variance_value" numeric(12, 2) NOT NULL,
	"reason" text DEFAULT ''
);
--> statement-breakpoint
CREATE TABLE "stock_audits" (
	"id" serial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"audit_date" text NOT NULL,
	"scope_zone" text DEFAULT 'ALL',
	"scope_freezer" text DEFAULT 'ALL',
	"status" text DEFAULT 'POSTED' NOT NULL,
	"total_variance_qty" integer DEFAULT 0 NOT NULL,
	"total_variance_value" numeric(12, 2) DEFAULT '0' NOT NULL,
	"notes" text DEFAULT '',
	"created_by" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_batches" (
	"id" serial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"product_id" integer NOT NULL,
	"grn_id" integer,
	"batch_no" text NOT NULL,
	"mfg_date" text DEFAULT '',
	"expiry_date" text NOT NULL,
	"qty_received_pcs" integer NOT NULL,
	"qty_on_hand_pcs" integer NOT NULL,
	"unit_cost_pcs" numeric(12, 4) NOT NULL,
	"mrp" numeric(12, 2) DEFAULT '0' NOT NULL,
	"storage_zone" text DEFAULT 'DEEP_FREEZER_-18C' NOT NULL,
	"freezer_code" text DEFAULT 'FZ-01',
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "store_members" (
	"id" serial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"user_id" integer,
	"email" text NOT NULL,
	"display_name" text DEFAULT '',
	"role" text DEFAULT 'CASHIER' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"invited_by" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stores" (
	"id" serial PRIMARY KEY NOT NULL,
	"owner_id" integer NOT NULL,
	"name" text DEFAULT 'Stockmate Ice Cream' NOT NULL,
	"gstin" text DEFAULT '',
	"address" text DEFAULT '',
	"phone" text DEFAULT '',
	"currency" text DEFAULT 'INR' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "stores_owner_id_unique" UNIQUE("owner_id")
);
--> statement-breakpoint
CREATE TABLE "supplier_payments" (
	"id" serial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"supplier_id" integer NOT NULL,
	"grn_id" integer,
	"amount" numeric(12, 2) NOT NULL,
	"mode" text DEFAULT 'BANK_TRANSFER' NOT NULL,
	"reference_no" text DEFAULT '',
	"payment_date" text NOT NULL,
	"notes" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" serial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"name" text NOT NULL,
	"contact_person" text DEFAULT '',
	"phone" text DEFAULT '',
	"email" text DEFAULT '',
	"gstin" text DEFAULT '',
	"address" text DEFAULT '',
	"credit_days" integer DEFAULT 15 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"email" text NOT NULL,
	"name" text DEFAULT '',
	"photo_url" text DEFAULT '',
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "users_uid_unique" UNIQUE("uid")
);
--> statement-breakpoint
ALTER TABLE "cash_shifts" ADD CONSTRAINT "cash_shifts_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "damage_entries" ADD CONSTRAINT "damage_entries_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "damage_entries" ADD CONSTRAINT "damage_entries_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "damage_entries" ADD CONSTRAINT "damage_entries_batch_id_stock_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."stock_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_ledger" ADD CONSTRAINT "inventory_ledger_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_ledger" ADD CONSTRAINT "inventory_ledger_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_ledger" ADD CONSTRAINT "inventory_ledger_batch_id_stock_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."stock_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_po_id_purchase_orders_id_fk" FOREIGN KEY ("po_id") REFERENCES "public"."purchase_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_receipt_items" ADD CONSTRAINT "purchase_receipt_items_grn_id_purchase_receipts_id_fk" FOREIGN KEY ("grn_id") REFERENCES "public"."purchase_receipts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_receipt_items" ADD CONSTRAINT "purchase_receipt_items_po_item_id_purchase_order_items_id_fk" FOREIGN KEY ("po_item_id") REFERENCES "public"."purchase_order_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_receipt_items" ADD CONSTRAINT "purchase_receipt_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_receipts" ADD CONSTRAINT "purchase_receipts_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_receipts" ADD CONSTRAINT "purchase_receipts_po_id_purchase_orders_id_fk" FOREIGN KEY ("po_id") REFERENCES "public"."purchase_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_receipts" ADD CONSTRAINT "purchase_receipts_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_batch_allocations" ADD CONSTRAINT "sale_batch_allocations_sale_item_id_sale_items_id_fk" FOREIGN KEY ("sale_item_id") REFERENCES "public"."sale_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_batch_allocations" ADD CONSTRAINT "sale_batch_allocations_batch_id_stock_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."stock_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_returns" ADD CONSTRAINT "sale_returns_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_returns" ADD CONSTRAINT "sale_returns_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_audit_items" ADD CONSTRAINT "stock_audit_items_audit_id_stock_audits_id_fk" FOREIGN KEY ("audit_id") REFERENCES "public"."stock_audits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_audit_items" ADD CONSTRAINT "stock_audit_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_audit_items" ADD CONSTRAINT "stock_audit_items_batch_id_stock_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."stock_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_audits" ADD CONSTRAINT "stock_audits_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_batches" ADD CONSTRAINT "stock_batches_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_batches" ADD CONSTRAINT "stock_batches_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_batches" ADD CONSTRAINT "stock_batches_grn_id_purchase_receipts_id_fk" FOREIGN KEY ("grn_id") REFERENCES "public"."purchase_receipts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_members" ADD CONSTRAINT "store_members_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_members" ADD CONSTRAINT "store_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stores" ADD CONSTRAINT "stores_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_grn_id_purchase_receipts_id_fk" FOREIGN KEY ("grn_id") REFERENCES "public"."purchase_receipts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cash_shifts_store_date_idx" ON "cash_shifts" USING btree ("store_id","shift_date");--> statement-breakpoint
CREATE INDEX "damage_store_date_idx" ON "damage_entries" USING btree ("store_id","entry_date");--> statement-breakpoint
CREATE INDEX "ledger_store_prod_idx" ON "inventory_ledger" USING btree ("store_id","product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "products_store_sku_uniq" ON "products" USING btree ("store_id","sku");--> statement-breakpoint
CREATE INDEX "products_store_idx" ON "products" USING btree ("store_id");--> statement-breakpoint
CREATE INDEX "poi_po_idx" ON "purchase_order_items" USING btree ("po_id");--> statement-breakpoint
CREATE UNIQUE INDEX "po_store_num_uniq" ON "purchase_orders" USING btree ("store_id","po_number");--> statement-breakpoint
CREATE INDEX "po_store_idx" ON "purchase_orders" USING btree ("store_id");--> statement-breakpoint
CREATE INDEX "gri_grn_idx" ON "purchase_receipt_items" USING btree ("grn_id");--> statement-breakpoint
CREATE UNIQUE INDEX "grn_store_num_uniq" ON "purchase_receipts" USING btree ("store_id","grn_number");--> statement-breakpoint
CREATE INDEX "grn_store_idx" ON "purchase_receipts" USING btree ("store_id");--> statement-breakpoint
CREATE INDEX "sba_item_idx" ON "sale_batch_allocations" USING btree ("sale_item_id");--> statement-breakpoint
CREATE INDEX "sale_items_sale_idx" ON "sale_items" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "sale_payments_sale_idx" ON "sale_payments" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "sale_returns_store_idx" ON "sale_returns" USING btree ("store_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_store_inv_uniq" ON "sales" USING btree ("store_id","invoice_no");--> statement-breakpoint
CREATE INDEX "sales_store_date_idx" ON "sales" USING btree ("store_id","sale_date");--> statement-breakpoint
CREATE INDEX "audit_items_audit_idx" ON "stock_audit_items" USING btree ("audit_id");--> statement-breakpoint
CREATE INDEX "audits_store_idx" ON "stock_audits" USING btree ("store_id");--> statement-breakpoint
CREATE INDEX "batches_store_prod_idx" ON "stock_batches" USING btree ("store_id","product_id");--> statement-breakpoint
CREATE INDEX "batches_expiry_idx" ON "stock_batches" USING btree ("store_id","expiry_date");--> statement-breakpoint
CREATE UNIQUE INDEX "store_members_store_email_uniq" ON "store_members" USING btree ("store_id","email");--> statement-breakpoint
CREATE INDEX "store_members_email_idx" ON "store_members" USING btree ("email");--> statement-breakpoint
CREATE INDEX "store_members_store_idx" ON "store_members" USING btree ("store_id");--> statement-breakpoint
CREATE INDEX "sup_pay_store_idx" ON "supplier_payments" USING btree ("store_id");--> statement-breakpoint
CREATE INDEX "suppliers_store_idx" ON "suppliers" USING btree ("store_id");