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

ALTER TABLE inbox_threads
  MODIFY COLUMN channel ENUM('instagram','facebook','whatsapp','website','sms') NOT NULL;

ALTER TABLE inbox_threads ADD COLUMN contact_id CHAR(36) NULL AFTER customer_id;
ALTER TABLE inbox_threads ADD COLUMN assigned_user_id CHAR(36) NULL AFTER contact_id;
ALTER TABLE inbox_threads ADD COLUMN unread_count INT NOT NULL DEFAULT 0 AFTER status;

ALTER TABLE inbox_threads
  ADD CONSTRAINT fk_thread_contact FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE SET NULL;

ALTER TABLE inbox_threads
  ADD CONSTRAINT fk_thread_assignee FOREIGN KEY (assigned_user_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE inbox_messages
  MODIFY COLUMN delivery_status ENUM('local','unsent','queued','sent','delivered','failed') NOT NULL DEFAULT 'local';

ALTER TABLE inbox_messages ADD COLUMN kind ENUM('message','note','call') NOT NULL DEFAULT 'message' AFTER direction;
ALTER TABLE inbox_messages ADD COLUMN media_url VARCHAR(500) NULL AFTER body;
ALTER TABLE inbox_messages ADD COLUMN media_name VARCHAR(160) NULL AFTER media_url;
