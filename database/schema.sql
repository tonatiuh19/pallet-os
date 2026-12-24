
-- Pallet OS initial schema. TiDB Cloud Serverless / MySQL 8 compatible.
-- Invoice numbers continue the wholesale series: last imported number is 1061, next is 1062.
-- On-hand cases reproduce Inventory Report 10-20-26: received 19,727 / 1,800 minus invoiced 19,357 / 1,622 = 370 / 178.

CREATE TABLE IF NOT EXISTS system_settings (
  setting_key VARCHAR(64) NOT NULL,
  setting_value VARCHAR(255) NOT NULL,
  description VARCHAR(255) NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (setting_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tenants (
  id CHAR(36) NOT NULL,
  slug VARCHAR(64) NOT NULL,
  name VARCHAR(120) NOT NULL,
  legal_name VARCHAR(160) NOT NULL,
  email VARCHAR(255) NOT NULL,
  phone VARCHAR(40) NOT NULL,
  address_line1 VARCHAR(160) NOT NULL,
  address_line2 VARCHAR(160) NULL,
  city VARCHAR(80) NOT NULL,
  state CHAR(2) NOT NULL,
  postal_code VARCHAR(20) NOT NULL,
  zelle_tag VARCHAR(120) NOT NULL,
  warehouse_name VARCHAR(120) NOT NULL,
  warehouse_email VARCHAR(255) NOT NULL,
  ops_contact_name VARCHAR(120) NOT NULL,
  ops_notify_email VARCHAR(255) NOT NULL,
  next_invoice_number INT NOT NULL,
  demo_expires_at DATETIME NULL,
  demo_step INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_tenants_slug (slug),
  KEY idx_tenants_demo (demo_expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) NOT NULL,
  email VARCHAR(255) NOT NULL,
  first_name VARCHAR(80) NOT NULL,
  last_name VARCHAR(80) NOT NULL,
  phone VARCHAR(40) NULL,
  avatar_url VARCHAR(500) NULL,
  preferred_language ENUM('en','es') NOT NULL DEFAULT 'en',
  is_super_admin TINYINT NOT NULL DEFAULT 0,
  status ENUM('active','disabled') NOT NULL DEFAULT 'active',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tenant_memberships (
  id BIGINT NOT NULL AUTO_INCREMENT,
  tenant_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  role ENUM('owner','admin','warehouse','sales') NOT NULL,
  status ENUM('active','disabled') NOT NULL DEFAULT 'active',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_membership (tenant_id, user_id),
  CONSTRAINT fk_mem_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT fk_mem_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS otp_codes (
  id BIGINT NOT NULL AUTO_INCREMENT,
  email VARCHAR(255) NOT NULL,
  code_hash CHAR(64) NOT NULL,
  purpose ENUM('login') NOT NULL DEFAULT 'login',
  attempts INT NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  consumed_at DATETIME NULL,
  ip_address VARCHAR(64) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_otp_email (email, consumed_at, expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_sessions (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  tenant_id CHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL,
  is_active TINYINT NOT NULL DEFAULT 1,
  ip_address VARCHAR(64) NULL,
  user_agent VARCHAR(500) NULL,
  expires_at DATETIME NOT NULL,
  last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_sessions_token (token_hash),
  KEY idx_user_sessions_user (user_id, is_active, expires_at),
  CONSTRAINT fk_user_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_user_sessions_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS products (
  id CHAR(36) NOT NULL,
  tenant_id CHAR(36) NOT NULL,
  sku VARCHAR(32) NOT NULL,
  name VARCHAR(80) NOT NULL,
  size_label VARCHAR(80) NOT NULL,
  invoice_label VARCHAR(120) NOT NULL,
  bottles_per_case INT NOT NULL,
  cases_per_pallet INT NOT NULL,
  price_per_case_cents INT NULL,
  reorder_cases INT NOT NULL,
  website_listed TINYINT NOT NULL DEFAULT 1,
  auto_delisted TINYINT NOT NULL DEFAULT 0,
  active TINYINT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_product_sku (tenant_id, sku),
  CONSTRAINT fk_product_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS customers (
  id CHAR(36) NOT NULL,
  tenant_id CHAR(36) NOT NULL,
  kind ENUM('account','lead') NOT NULL DEFAULT 'account',
  lead_status ENUM('new','qualified','converted','lost') NULL,
  name VARCHAR(160) NOT NULL,
  company VARCHAR(160) NULL,
  email VARCHAR(255) NULL,
  phone VARCHAR(40) NULL,
  attn VARCHAR(160) NULL,
  address_line1 VARCHAR(160) NULL,
  address_line2 VARCHAR(160) NULL,
  city VARCHAR(80) NULL,
  state CHAR(2) NULL,
  postal_code VARCHAR(20) NULL,
  source VARCHAR(64) NULL,
  notes TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_customers_tenant (tenant_id, kind),
  CONSTRAINT fk_customer_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS subcontractors (
  id BIGINT NOT NULL AUTO_INCREMENT,
  tenant_id CHAR(36) NOT NULL,
  name VARCHAR(160) NOT NULL,
  email VARCHAR(255) NULL,
  phone VARCHAR(40) NULL,
  pallet_capacity INT NOT NULL,
  rate_cents INT NOT NULL,
  rate_unit ENUM('pallet','run') NOT NULL DEFAULT 'pallet',
  status ENUM('active','paused','onboarding') NOT NULL DEFAULT 'onboarding',
  service_states VARCHAR(255) NOT NULL DEFAULT '',
  zip_prefixes VARCHAR(255) NOT NULL DEFAULT '',
  notes TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_sub_tenant (tenant_id, status),
  CONSTRAINT fk_sub_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS orders (
  id BIGINT NOT NULL AUTO_INCREMENT,
  tenant_id CHAR(36) NOT NULL,
  customer_id CHAR(36) NULL,
  public_ref VARCHAR(32) NOT NULL,
  status ENUM('awaiting_payment','paid','assigned','picked_up','delivered','cancelled') NOT NULL,
  delivery_preference ENUM('pickup','delivery') NOT NULL,
  payment_method ENUM('card','ach','zelle','check') NULL,
  payment_status ENUM('unpaid','pending','paid') NOT NULL DEFAULT 'unpaid',
  subtotal_cents INT NOT NULL DEFAULT 0,
  tax_cents INT NOT NULL DEFAULT 0,
  total_cents INT NOT NULL DEFAULT 0,
  ship_name VARCHAR(160) NULL,
  ship_line1 VARCHAR(160) NULL,
  ship_line2 VARCHAR(160) NULL,
  ship_city VARCHAR(80) NULL,
  ship_state CHAR(2) NULL,
  ship_postal VARCHAR(20) NULL,
  subcontractor_id BIGINT NULL,
  due_on DATE NULL,
  paid_at DATETIME NULL,
  notes TEXT NULL,
  idempotency_key VARCHAR(80) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_order_ref (public_ref),
  UNIQUE KEY uq_order_idem (tenant_id, idempotency_key),
  KEY idx_orders_tenant (tenant_id, status),
  CONSTRAINT fk_order_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT fk_order_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
  CONSTRAINT fk_order_sub FOREIGN KEY (subcontractor_id) REFERENCES subcontractors(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS order_lines (
  id BIGINT NOT NULL AUTO_INCREMENT,
  order_id BIGINT NOT NULL,
  sku VARCHAR(32) NOT NULL,
  pallets INT NOT NULL,
  cases INT NOT NULL,
  price_per_case_cents INT NOT NULL,
  line_total_cents INT NOT NULL,
  PRIMARY KEY (id),
  KEY idx_order_lines (order_id),
  CONSTRAINT fk_ol_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS invoices (
  id BIGINT NOT NULL AUTO_INCREMENT,
  tenant_id CHAR(36) NOT NULL,
  order_id BIGINT NULL,
  customer_id CHAR(36) NULL,
  number INT NOT NULL,
  status ENUM('paid','outstanding','void') NOT NULL,
  source ENUM('order','import') NOT NULL,
  issue_on DATE NOT NULL,
  due_on DATE NULL,
  subtotal_cents INT NOT NULL DEFAULT 0,
  tax_cents INT NOT NULL DEFAULT 0,
  total_cents INT NOT NULL DEFAULT 0,
  paid_cents INT NOT NULL DEFAULT 0,
  bill_name VARCHAR(160) NULL,
  bill_company VARCHAR(160) NULL,
  bill_email VARCHAR(255) NULL,
  bill_phone VARCHAR(40) NULL,
  bill_address VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_invoice_number (tenant_id, number),
  KEY idx_invoice_order (order_id),
  CONSTRAINT fk_inv_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT fk_inv_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL,
  CONSTRAINT fk_inv_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS invoice_lines (
  id BIGINT NOT NULL AUTO_INCREMENT,
  invoice_id BIGINT NOT NULL,
  sku VARCHAR(32) NOT NULL,
  description VARCHAR(180) NOT NULL,
  quantity_cases INT NOT NULL,
  price_per_case_cents INT NULL,
  amount_cents INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY idx_il (invoice_id),
  CONSTRAINT fk_il_inv FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payments (
  id BIGINT NOT NULL AUTO_INCREMENT,
  tenant_id CHAR(36) NOT NULL,
  order_id BIGINT NULL,
  invoice_id BIGINT NULL,
  method ENUM('card','ach','zelle','check','credit') NOT NULL,
  status ENUM('pending','succeeded','failed') NOT NULL,
  amount_cents INT NOT NULL,
  processor VARCHAR(32) NOT NULL DEFAULT 'manual',
  external_ref VARCHAR(128) NULL,
  received_at DATETIME NOT NULL,
  recorded_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_pay_invoice (invoice_id),
  CONSTRAINT fk_pay_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT fk_pay_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL,
  CONSTRAINT fk_pay_invoice FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inbound_shipments (
  id BIGINT NOT NULL AUTO_INCREMENT,
  tenant_id CHAR(36) NOT NULL,
  series VARCHAR(32) NOT NULL,
  vendor VARCHAR(160) NOT NULL,
  received_on DATE NULL,
  notes TEXT NULL,
  posted TINYINT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ship_series (tenant_id, series),
  CONSTRAINT fk_ship_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS shipment_lines (
  id BIGINT NOT NULL AUTO_INCREMENT,
  shipment_id BIGINT NOT NULL,
  sku VARCHAR(32) NOT NULL,
  cases INT NOT NULL,
  PRIMARY KEY (id),
  KEY idx_sl (shipment_id),
  CONSTRAINT fk_sl_ship FOREIGN KEY (shipment_id) REFERENCES inbound_shipments(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inventory_movements (
  id BIGINT NOT NULL AUTO_INCREMENT,
  tenant_id CHAR(36) NOT NULL,
  sku VARCHAR(32) NOT NULL,
  movement_type ENUM('receipt','sale','reserve','release','adjustment','physical_count') NOT NULL,
  cases_delta INT NOT NULL,
  counted_cases INT NULL,
  reference VARCHAR(128) NOT NULL,
  notes TEXT NULL,
  actor_user_id CHAR(36) NULL,
  order_id BIGINT NULL,
  shipment_id BIGINT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_mov_sku (tenant_id, sku),
  KEY idx_mov_order (order_id),
  CONSTRAINT fk_mov_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT fk_mov_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL,
  CONSTRAINT fk_mov_ship FOREIGN KEY (shipment_id) REFERENCES inbound_shipments(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS purchase_orders (
  id BIGINT NOT NULL AUTO_INCREMENT,
  tenant_id CHAR(36) NOT NULL,
  series VARCHAR(32) NOT NULL,
  vendor VARCHAR(160) NOT NULL,
  buyer VARCHAR(160) NOT NULL,
  invoiced_cents INT NOT NULL,
  paid_cents INT NOT NULL,
  credit_applied_cents INT NOT NULL DEFAULT 0,
  status ENUM('paid','partial','outstanding') NOT NULL,
  paid_on DATE NULL,
  notes TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_po_series (tenant_id, series),
  CONSTRAINT fk_po_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS assignments (
  id BIGINT NOT NULL AUTO_INCREMENT,
  order_id BIGINT NOT NULL,
  subcontractor_id BIGINT NOT NULL,
  status ENUM('assigned','picked_up','delivered') NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_assign_order (order_id),
  CONSTRAINT fk_as_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_as_sub FOREIGN KEY (subcontractor_id) REFERENCES subcontractors(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT NOT NULL AUTO_INCREMENT,
  tenant_id CHAR(36) NOT NULL,
  order_id BIGINT NULL,
  channel ENUM('email','sms') NOT NULL,
  template_key VARCHAR(64) NOT NULL,
  recipient VARCHAR(255) NOT NULL,
  subject VARCHAR(255) NULL,
  status ENUM('sent','dry_run','failed','queued') NOT NULL,
  provider_id VARCHAR(128) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_note_order (order_id),
  CONSTRAINT fk_note_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stock_alerts (
  id BIGINT NOT NULL AUTO_INCREMENT,
  tenant_id CHAR(36) NOT NULL,
  sku VARCHAR(32) NOT NULL,
  kind ENUM('reorder','delist') NOT NULL,
  opened_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  closed_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_alert (tenant_id, sku, closed_at),
  CONSTRAINT fk_alert_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS contacts (
  id CHAR(36) NOT NULL,
  tenant_id CHAR(36) NOT NULL,
  first_name VARCHAR(80) NOT NULL,
  last_name VARCHAR(80) NOT NULL,
  email VARCHAR(255) NULL,
  phone VARCHAR(40) NULL,
  address_line1 VARCHAR(255) NULL,
  address_line2 VARCHAR(255) NULL,
  city VARCHAR(80) NULL,
  state CHAR(2) NULL,
  postal_code VARCHAR(20) NULL,
  preferred_language ENUM('en','es') NOT NULL DEFAULT 'en',
  notes TEXT NULL,
  converted_customer_id CHAR(36) NULL,
  deleted_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_contact_tenant (tenant_id, deleted_at),
  CONSTRAINT fk_contact_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT fk_contact_lead FOREIGN KEY (converted_customer_id) REFERENCES customers(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS message_templates (
  id CHAR(36) NOT NULL,
  tenant_id CHAR(36) NOT NULL,
  title VARCHAR(120) NOT NULL,
  category ENUM('general','welcome','follow_up','reminder','status_update','documents','scheduling') NOT NULL DEFAULT 'general',
  body_en TEXT NOT NULL,
  body_es TEXT NULL,
  active TINYINT NOT NULL DEFAULT 1,
  use_count INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_template_tenant (tenant_id, active, category),
  CONSTRAINT fk_template_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS blocked_numbers (
  id CHAR(36) NOT NULL,
  tenant_id CHAR(36) NOT NULL,
  phone VARCHAR(20) NOT NULL,
  reason VARCHAR(200) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_blocked_phone (tenant_id, phone),
  CONSTRAINT fk_blocked_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS phone_line_settings (
  tenant_id CHAR(36) NOT NULL,
  forwarding_enabled TINYINT NOT NULL DEFAULT 0,
  forwarding_phone VARCHAR(40) NULL,
  voicemail_enabled TINYINT NOT NULL DEFAULT 1,
  voicemail_greeting VARCHAR(500) NULL,
  softphone_available TINYINT NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id),
  CONSTRAINT fk_line_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inbox_threads (
  id BIGINT NOT NULL AUTO_INCREMENT,
  tenant_id CHAR(36) NOT NULL,
  channel ENUM('instagram','facebook','whatsapp','website','sms') NOT NULL,
  external_id VARCHAR(128) NULL,
  contact_name VARCHAR(160) NOT NULL,
  contact_handle VARCHAR(160) NULL,
  contact_phone VARCHAR(40) NULL,
  customer_id CHAR(36) NULL,
  contact_id CHAR(36) NULL,
  assigned_user_id CHAR(36) NULL,
  status ENUM('open','closed') NOT NULL DEFAULT 'open',
  unread_count INT NOT NULL DEFAULT 0,
  last_message_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_thread_tenant (tenant_id, status, last_message_at),
  CONSTRAINT fk_thread_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
  CONSTRAINT fk_thread_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
  CONSTRAINT fk_thread_contact FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE SET NULL,
  CONSTRAINT fk_thread_assignee FOREIGN KEY (assigned_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inbox_messages (
  id BIGINT NOT NULL AUTO_INCREMENT,
  thread_id BIGINT NOT NULL,
  direction ENUM('in','out') NOT NULL,
  kind ENUM('message','note','call') NOT NULL DEFAULT 'message',
  body TEXT NOT NULL,
  media_url VARCHAR(500) NULL,
  media_name VARCHAR(160) NULL,
  delivery_status ENUM('local','unsent','queued','sent','delivered','failed') NOT NULL DEFAULT 'local',
  author_user_id CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_msg_thread (thread_id, id),
  CONSTRAINT fk_msg_thread FOREIGN KEY (thread_id) REFERENCES inbox_threads(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


INSERT INTO system_settings (setting_key, setting_value, description)
VALUES ('app_version', '0.0.0', 'Current deployed application version.')
ON DUPLICATE KEY UPDATE setting_key = setting_key;

INSERT INTO tenants (
  id, slug, name, legal_name, email, phone, address_line1, address_line2, city, state, postal_code,
  zelle_tag, warehouse_name, warehouse_email, ops_contact_name, ops_notify_email, next_invoice_number
) VALUES (
  '11111111-1111-4111-8111-111111111111', 'jaztea', 'Jaztea', 'Jaztea USA Inc', 'info@jaztea.us', '+1 800-348-2114',
  '15111 Whittier Blvd', 'Suite 101-B', 'Whittier', 'CA', '90603',
  'jaztea', 'Whittier warehouse', 'info@jaztea.us', 'Daniel Carrillo', 'info@jaztea.us', 1062
);

INSERT INTO users (id, email, first_name, last_name, is_super_admin, status)
VALUES ('22222222-2222-4222-8222-222222222222', 'alex@disruptinglabs.com', 'Alex', 'Gomez', 1, 'active');

INSERT INTO tenant_memberships (tenant_id, user_id, role, status)
VALUES ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', 'owner', 'active');

INSERT INTO products (
  id, tenant_id, sku, name, size_label, invoice_label, bottles_per_case, cases_per_pallet,
  price_per_case_cents, reorder_cases, website_listed, auto_delisted, active
) VALUES
(
  '33333333-3333-4333-8333-333333333301', '11111111-1111-4111-8111-111111111111', 'JZ-169', 'Original', '16.9 fl oz (500 mL)', 'Jaztea 12 / 16.9oz Sport',
  12, 125, 1800, 2875, 1, 0, 1
),
(
  '33333333-3333-4333-8333-333333333302', '11111111-1111-4111-8111-111111111111', 'JZ-64', 'Original', '64 fl oz (1.89 L)', 'Jaztea 6 / 64oz',
  6, 100, NULL, 500, 1, 0, 1
);

INSERT INTO customers (
  id, tenant_id, kind, lead_status, name, company, email, phone, attn,
  address_line1, address_line2, city, state, postal_code, source, notes
) VALUES
(
  '44444444-4444-4444-8444-444444444401', '11111111-1111-4111-8111-111111111111', 'account', NULL, 'Misael Guerrero', 'Amores De Julia',
  'rubi@theemmegroup.com', '1 909 292-7504', 'Misael Guerrero',
  '1500 S Miliken Ave', 'Suite A', 'Ontario', 'CA', '91761', 'invoice-1001',
  'Bill-to on invoice 1001. Issued Jul 7, 2026. Due Aug 6, 2026. Paid in full.'
),
(
  '44444444-4444-4444-8444-444444444402', '11111111-1111-4111-8111-111111111111', 'account', NULL, 'Historical wholesale', 'Imported case tally',
  NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'inventory-report-2026-10-20',
  'Case counts from invoices 1002-1061 on the October 20, 2026 inventory report. Dollar amounts were not on that report.'
);
INSERT INTO inbound_shipments (tenant_id, series, vendor, received_on, notes, posted) VALUES
('11111111-1111-4111-8111-111111111111', 'Magnum04', 'Corporativo Fopa', '2026-06-11', 'Checkpoint cases from Inventory Report 10-20-26. The report sums these checkpoints into total received.', 1),
('11111111-1111-4111-8111-111111111111', 'Magnum05', 'Corporativo Fopa', '2026-08-03', 'Checkpoint cases from Inventory Report 10-20-26. The report sums these checkpoints into total received.', 1),
('11111111-1111-4111-8111-111111111111', 'Magnum06', 'Corporativo Fopa', '2026-09-03', 'Checkpoint cases from Inventory Report 10-20-26. The report sums these checkpoints into total received.', 1),
('11111111-1111-4111-8111-111111111111', 'Magnum07', 'Corporativo Fopa', '2026-09-21', 'Checkpoint cases from Inventory Report 10-20-26. The report sums these checkpoints into total received.', 1),
('11111111-1111-4111-8111-111111111111', 'Magnum08', 'Corporativo Fopa', '2026-09-24', 'Checkpoint cases from Inventory Report 10-20-26. The report sums these checkpoints into total received.', 1),
('11111111-1111-4111-8111-111111111111', 'Magnum09', 'Corporativo Fopa', '2026-10-20', 'Checkpoint cases from Inventory Report 10-20-26. The report sums these checkpoints into total received.', 1),
('11111111-1111-4111-8111-111111111111', 'Magnum10', 'Corporativo Fopa', '2026-10-20', 'Checkpoint cases from Inventory Report 10-20-26. The report sums these checkpoints into total received.', 1),
('11111111-1111-4111-8111-111111111111', 'Magnum11', 'Corporativo Fopa', '2026-10-20', 'Checkpoint cases from Inventory Report 10-20-26. The report sums these checkpoints into total received.', 1);

INSERT INTO shipment_lines (shipment_id, sku, cases)
SELECT id, 'JZ-169', 2852 FROM inbound_shipments WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND series='Magnum04'
UNION ALL SELECT id, 'JZ-169', 1375 FROM inbound_shipments WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND series='Magnum05'
UNION ALL SELECT id, 'JZ-64', 800 FROM inbound_shipments WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND series='Magnum05'
UNION ALL SELECT id, 'JZ-169', 2000 FROM inbound_shipments WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND series='Magnum06'
UNION ALL SELECT id, 'JZ-64', 500 FROM inbound_shipments WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND series='Magnum06'
UNION ALL SELECT id, 'JZ-169', 2875 FROM inbound_shipments WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND series='Magnum07'
UNION ALL SELECT id, 'JZ-169', 2875 FROM inbound_shipments WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND series='Magnum08'
UNION ALL SELECT id, 'JZ-169', 2875 FROM inbound_shipments WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND series='Magnum09'
UNION ALL SELECT id, 'JZ-169', 2875 FROM inbound_shipments WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND series='Magnum10'
UNION ALL SELECT id, 'JZ-169', 2000 FROM inbound_shipments WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND series='Magnum11'
UNION ALL SELECT id, 'JZ-64', 500 FROM inbound_shipments WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND series='Magnum11';

INSERT INTO inventory_movements (tenant_id, sku, movement_type, cases_delta, reference, notes, shipment_id)
SELECT '11111111-1111-4111-8111-111111111111', sl.sku, 'receipt', sl.cases, sh.series, 'Imported receipt', sh.id
FROM shipment_lines sl
JOIN inbound_shipments sh ON sh.id = sl.shipment_id
WHERE sh.tenant_id = '11111111-1111-4111-8111-111111111111';
INSERT INTO purchase_orders (tenant_id, series, vendor, buyer, invoiced_cents, paid_cents, credit_applied_cents, status, paid_on, notes) VALUES
('11111111-1111-4111-8111-111111111111', 'Magnum01', 'Corporativo Fopa', 'Jaztea - Daniel Carrillo, Authorized Distributor', 2889000, 2889000, 0, 'paid', '2026-04-01', 'Paid in full.'),
('11111111-1111-4111-8111-111111111111', 'Magnum02', 'Corporativo Fopa', 'Jaztea - Daniel Carrillo, Authorized Distributor', 2862000, 2862000, 0, 'paid', '2026-04-20', 'Paid in full.'),
('11111111-1111-4111-8111-111111111111', 'Magnum03', 'Corporativo Fopa', 'Jaztea - Daniel Carrillo, Authorized Distributor', 3024000, 3024000, 0, 'paid', '2026-05-21', 'Paid in full.'),
('11111111-1111-4111-8111-111111111111', 'Magnum04', 'Corporativo Fopa', 'Jaztea - Daniel Carrillo, Authorized Distributor', 3024000, 3024000, 0, 'paid', '2026-06-11', 'Paid in full.'),
('11111111-1111-4111-8111-111111111111', 'Magnum05', 'Corporativo Fopa', 'Jaztea - Daniel Carrillo, Authorized Distributor', 3213000, 3213000, 0, 'paid', '2026-08-03', 'Paid in full.'),
('11111111-1111-4111-8111-111111111111', 'Magnum06', 'Corporativo Fopa', 'Jaztea - Daniel Carrillo, Authorized Distributor', 3240000, 3213000, 0, 'partial', '2026-09-03', 'Paid $270.00 short of the $32,400.00 invoice.'),
('11111111-1111-4111-8111-111111111111', 'Magnum07', 'Corporativo Fopa', 'Jaztea - Daniel Carrillo, Authorized Distributor', 3105000, 3240000, 0, 'paid', '2026-09-21', 'Paid $1,350.00 over the $31,050.00 invoice.'),
('11111111-1111-4111-8111-111111111111', 'Magnum08', 'Corporativo Fopa', 'Jaztea - Daniel Carrillo, Authorized Distributor', 3105000, 3105000, 0, 'paid', '2026-09-24', 'Paid in full.'),
('11111111-1111-4111-8111-111111111111', 'Magnum09', 'Corporativo Fopa', 'Jaztea - Daniel Carrillo, Authorized Distributor', 3105000, 2997000, 108000, 'paid', '2026-10-20', '$1,080.00 credit applied with $29,970.00 cash. Balance $0.00.'),
('11111111-1111-4111-8111-111111111111', 'Magnum10', 'Corporativo Fopa', 'Jaztea - Daniel Carrillo, Authorized Distributor', 3105000, 0, 0, 'outstanding', NULL, 'Outstanding on the October 20, 2026 purchase history.'),
('11111111-1111-4111-8111-111111111111', 'Magnum11', 'Corporativo Fopa', 'Jaztea - Daniel Carrillo, Authorized Distributor', 3240000, 0, 0, 'outstanding', NULL, 'Outstanding on the October 20, 2026 purchase history.');
INSERT INTO invoices (tenant_id, customer_id, number, status, source, issue_on, due_on, subtotal_cents, tax_cents, total_cents, paid_cents, bill_name, bill_company, bill_email, bill_phone, bill_address) VALUES
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444401', 1001, 'paid', 'import', '2026-07-07', '2026-08-06', 225000, 0, 225000, 225000, 'Misael Guerrero', 'Amores De Julia', 'rubi@theemmegroup.com', '1 909 292-7504', '1500 S Miliken Ave, Suite A, Ontario, CA 91761'),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1002, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1003, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1004, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1005, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1006, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1007, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1008, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1009, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1010, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1011, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1012, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1013, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1014, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1015, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1016, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1017, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1018, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1019, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1020, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1021, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1022, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1023, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1024, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1025, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1026, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1027, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1028, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1029, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1030, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1031, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1032, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1033, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1034, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1035, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1036, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1037, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1038, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1039, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1040, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1041, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1042, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1043, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1044, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1045, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1046, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1047, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1048, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1049, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1050, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1051, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1052, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1053, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1054, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1055, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1056, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1057, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1058, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1059, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1060, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL),
('11111111-1111-4111-8111-111111111111', '44444444-4444-4444-8444-444444444402', 1061, 'paid', 'import', '2026-10-20', NULL, 0, 0, 0, 0, 'Historical wholesale', 'Imported case tally', NULL, NULL, NULL);
INSERT INTO invoice_lines (invoice_id, sku, description, quantity_cases, price_per_case_cents, amount_cents)
SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 125, 1800, 225000 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1001
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 1500, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1002
UNION ALL SELECT id, 'JZ-64', 'Jaztea 6 / 64oz', 300, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1002
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 500, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1003
UNION ALL SELECT id, 'JZ-64', 'Jaztea 6 / 64oz', 300, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1003
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 250, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1004
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 500, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1005
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 3, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1006
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 375, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1007
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 128, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1008
UNION ALL SELECT id, 'JZ-64', 'Jaztea 6 / 64oz', 100, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1008
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 3, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1009
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 250, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1010
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 250, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1011
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 106, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1012
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 125, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1013
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 125, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1014
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 2, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1015
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 166, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1016
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 375, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1017
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 1018, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1018
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 125, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1019
UNION ALL SELECT id, 'JZ-64', 'Jaztea 6 / 64oz', 100, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1019
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 250, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1020
UNION ALL SELECT id, 'JZ-64', 'Jaztea 6 / 64oz', 100, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1020
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 375, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1021
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 500, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1022
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 750, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1023
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 1250, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1024
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 125, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1025
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 875, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1026
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 125, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1027
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 50, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1028
UNION ALL SELECT id, 'JZ-64', 'Jaztea 6 / 64oz', 20, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1028
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 125, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1029
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 125, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1030
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 125, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1031
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 500, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1032
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 500, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1033
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 1, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1034
UNION ALL SELECT id, 'JZ-64', 'Jaztea 6 / 64oz', 2, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1034
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 125, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1035
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 250, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1036
UNION ALL SELECT id, 'JZ-64', 'Jaztea 6 / 64oz', 150, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1036
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 875, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1037
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 250, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1038
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 500, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1039
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 125, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1040
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 625, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1041
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 125, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1042
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 125, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1043
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 375, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1044
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 125, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1045
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 5, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1046
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 125, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1047
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 200, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1048
UNION ALL SELECT id, 'JZ-64', 'Jaztea 6 / 64oz', 150, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1048
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 125, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1049
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 625, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1050
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 125, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1051
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 125, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1052
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 375, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1053
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 200, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1054
UNION ALL SELECT id, 'JZ-64', 'Jaztea 6 / 64oz', 150, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1054
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 400, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1055
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 1000, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1056
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 125, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1057
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 125, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1058
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 200, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1059
UNION ALL SELECT id, 'JZ-64', 'Jaztea 6 / 64oz', 150, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1059
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 125, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1060
UNION ALL SELECT id, 'JZ-169', 'Jaztea 12 / 16.9oz Sport', 375, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1061
UNION ALL SELECT id, 'JZ-64', 'Jaztea 6 / 64oz', 100, NULL, 0 FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1061;

INSERT INTO payments (tenant_id, invoice_id, method, status, amount_cents, processor, external_ref, received_at)
SELECT '11111111-1111-4111-8111-111111111111', id, 'check', 'succeeded', 225000, 'manual', 'invoice-1001', '2026-07-07 12:00:00'
FROM invoices WHERE tenant_id='11111111-1111-4111-8111-111111111111' AND number=1001;

INSERT INTO inventory_movements (tenant_id, sku, movement_type, cases_delta, reference, notes)
SELECT '11111111-1111-4111-8111-111111111111', il.sku, 'sale', -il.quantity_cases, CONCAT('INV-', i.number), 'Imported sale from Inventory Report 10-20-26'
FROM invoice_lines il
JOIN invoices i ON i.id = il.invoice_id
WHERE i.tenant_id='11111111-1111-4111-8111-111111111111';

INSERT INTO stock_alerts (tenant_id, sku, kind)
VALUES
('11111111-1111-4111-8111-111111111111', 'JZ-169', 'reorder'),
('11111111-1111-4111-8111-111111111111', 'JZ-64', 'reorder');

