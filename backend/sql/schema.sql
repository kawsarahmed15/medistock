CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  employee_password_hash VARCHAR(255) NULL,
  is_employee_enabled TINYINT(1) NOT NULL DEFAULT 1,
  is_verified TINYINT(1) NOT NULL DEFAULT 0,
  pharmacy_name VARCHAR(100) NULL,
  pharmacy_address TEXT NULL,
  gst_number VARCHAR(20) NULL,
  bill_color VARCHAR(20) NULL,
  signature VARCHAR(190) NULL,
  role VARCHAR(50) NOT NULL DEFAULT 'retailer',
  account_status VARCHAR(50) NOT NULL DEFAULT 'active',
  expiring_days INT NOT NULL DEFAULT 60,
  low_stock_qty INT NOT NULL DEFAULT 10,
  default_tax DECIMAL(5,2) NOT NULL DEFAULT 12,
  admin_device_id VARCHAR(50) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS email_verification_tokens (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_email_tokens_user (user_id),
  INDEX idx_email_tokens_hash (token_hash),
  CONSTRAINT fk_email_tokens_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_pwd_tokens_user (user_id),
  INDEX idx_pwd_tokens_hash (token_hash),
  CONSTRAINT fk_pwd_tokens_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS products (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  name VARCHAR(255) NOT NULL,
  category VARCHAR(120) NOT NULL DEFAULT 'General',
  pack VARCHAR(50) NULL,
  manufacturer VARCHAR(180) NULL,
  sku VARCHAR(120) NULL,
  prescription TINYINT(1) NOT NULL DEFAULT 0,
  tax_percent DECIMAL(5,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_products_user (user_id),
  CONSTRAINT fk_products_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS product_batches (
  id CHAR(36) PRIMARY KEY,
  product_id CHAR(36) NOT NULL,
  batch_no VARCHAR(120) NOT NULL,
  sku VARCHAR(100) NULL,
  expiry_date DATE NOT NULL,
  manufacture_date DATE NULL,
  purchase_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  mrp DECIMAL(12,2) NOT NULL DEFAULT 0,
  selling_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  available_qty INT NOT NULL DEFAULT 0,
  strip_qty INT NULL,
  supplier_id VARCHAR(36) NULL,
  invoice_id VARCHAR(36) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_batches_product (product_id),
  UNIQUE KEY uniq_product_batch (product_id, batch_no),
  CONSTRAINT fk_batches_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


CREATE TABLE IF NOT EXISTS bills (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  number VARCHAR(50) NOT NULL,
  customer_name VARCHAR(190) NULL,
  customer_phone VARCHAR(50) NULL,
  customer_address TEXT NULL,
  customer_drug_lic_no VARCHAR(100) NULL,
  customer_gstin VARCHAR(50) NULL,
  customer_notes TEXT NULL,
  cashier VARCHAR(120) NULL,
  payment_method ENUM('cash', 'online', 'credit') NOT NULL DEFAULT 'cash',
  advance_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  subtotal DECIMAL(12,2) NOT NULL DEFAULT 0,
  tax DECIMAL(12,2) NOT NULL DEFAULT 0,
  discount DECIMAL(12,2) NOT NULL DEFAULT 0,
  total DECIMAL(12,2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'completed',
  created_by_role VARCHAR(20) NOT NULL DEFAULT 'admin',
  approved_at TIMESTAMP NULL,
  approved_by VARCHAR(100) NULL,
  edit_count INT NOT NULL DEFAULT 0,
  is_edited TINYINT(1) NOT NULL DEFAULT 0,
  last_edited_at TIMESTAMP NULL,
  last_edited_by VARCHAR(100) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_bill_number_per_user (user_id, number),
  INDEX idx_bills_user_created (user_id, created_at),
  CONSTRAINT fk_bills_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bill_items (
  id CHAR(36) PRIMARY KEY,
  bill_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  product_id CHAR(36) NULL,
  name VARCHAR(255) NOT NULL,
  price DECIMAL(12,2) NOT NULL,
  cost_price DECIMAL(12,2) NULL,
  qty INT NOT NULL,
  tax_percent DECIMAL(5,2) NOT NULL DEFAULT 0,
  mrp DECIMAL(12,2) NULL,
  batch VARCHAR(120) NULL,
  pack VARCHAR(50) NULL,
  expiry DATE NULL,
  free_qty INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_bill_items_bill (bill_id),
  INDEX idx_bill_items_user (user_id),
  CONSTRAINT fk_bill_items_bill FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE,
  CONSTRAINT fk_bill_items_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bill_versions (
  id CHAR(36) PRIMARY KEY,
  bill_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  version_number INT NOT NULL,
  snapshot LONGTEXT NOT NULL,
  edit_reason VARCHAR(255) NULL,
  edited_by VARCHAR(100) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_bill_versions_bill (bill_id),
  INDEX idx_bill_versions_user (user_id),
  CONSTRAINT fk_bill_versions_bill FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE,
  CONSTRAINT fk_bill_versions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS customer_payments (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  customer_phone VARCHAR(50) NULL,
  customer_name VARCHAR(190) NULL,
  amount DECIMAL(12,2) NOT NULL,
  payment_method ENUM('cash', 'online') NOT NULL DEFAULT 'cash',
  notes TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_payments_user_customer (user_id, customer_phone),
  CONSTRAINT fk_payments_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS email_change_tokens (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  new_email VARCHAR(190) NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_email_change_user (user_id),
  INDEX idx_email_change_hash (token_hash),
  CONSTRAINT fk_email_change_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS product_history (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  product_id CHAR(36) NOT NULL,
  action ENUM('initial','stock_in','stock_out','sale','purchase','adjustment','return') NOT NULL,
  quantity INT NOT NULL,
  balance INT NOT NULL,
  notes VARCHAR(255) NULL,
  invoice_no VARCHAR(100) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_history_user (user_id),
  INDEX idx_history_product (product_id),
  CONSTRAINT fk_history_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_history_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_sessions (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  session_id VARCHAR(50) NOT NULL UNIQUE,
  device_id VARCHAR(50) NOT NULL,
  device_os VARCHAR(100) NULL,
  device_browser VARCHAR(100) NULL,
  ip_address VARCHAR(45) NULL,
  is_admin TINYINT(1) NOT NULL DEFAULT 0,
  last_user_activity TIMESTAMP NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  last_active TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_user_sessions_user (user_id),
  CONSTRAINT fk_user_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT uq_user_device UNIQUE (user_id, device_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS employees (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  name VARCHAR(100) NOT NULL,
  username VARCHAR(100) NULL UNIQUE,
  email VARCHAR(190) NULL,
  phone VARCHAR(50) NULL,
  password_hash VARCHAR(255) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_employees_user (user_id),
  INDEX idx_employees_username (username),
  INDEX idx_employees_email (email),
  CONSTRAINT fk_employees_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS draft_bills (
  id VARCHAR(64) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  name VARCHAR(255) NOT NULL,
  customer_name VARCHAR(190) NULL,
  customer_phone VARCHAR(50) NULL,
  total DECIMAL(12,2) NOT NULL DEFAULT 0,
  draft_type VARCHAR(20) NOT NULL DEFAULT 'sale',
  created_by_name VARCHAR(100) NULL,
  data LONGTEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_draft_bills_user (user_id),
  INDEX idx_draft_bills_updated (user_id, updated_at),
  CONSTRAINT fk_draft_bills_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS draft_bill_items (
  id VARCHAR(64) PRIMARY KEY,
  draft_id VARCHAR(64) NOT NULL,
  user_id CHAR(36) NOT NULL,
  product_id VARCHAR(64) NULL,
  batch_id VARCHAR(64) NULL,
  batch_no VARCHAR(100) NULL,
  product_name VARCHAR(255) NOT NULL,
  qty DECIMAL(12,4) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_draft_items_draft (draft_id),
  INDEX idx_draft_items_user_prod (user_id, product_id),
  INDEX idx_draft_items_user_batch (user_id, product_id, batch_no),
  CONSTRAINT fk_draft_items_draft FOREIGN KEY (draft_id) REFERENCES draft_bills(id) ON DELETE CASCADE,
  CONSTRAINT fk_draft_items_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS customer_product_prices (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  customer_name VARCHAR(190) NOT NULL,
  customer_phone VARCHAR(50) NULL,
  product_id VARCHAR(64) NULL,
  product_name VARCHAR(255) NOT NULL,
  last_price DECIMAL(12,2) NOT NULL,
  last_bill_number VARCHAR(50) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_cpp_user (user_id),
  INDEX idx_cpp_user_cust (user_id, customer_name),
  INDEX idx_cpp_user_phone (user_id, customer_phone),
  INDEX idx_cpp_lookup (user_id, customer_name, product_name),
  CONSTRAINT fk_cpp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sale_challans (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  challan_number VARCHAR(50) NOT NULL,
  challan_date DATE NOT NULL,
  customer_name VARCHAR(190) NULL,
  customer_phone VARCHAR(50) NULL,
  customer_address TEXT NULL,
  customer_gstin VARCHAR(50) NULL,
  subtotal DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  tax DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  discount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  total DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  status VARCHAR(30) NOT NULL DEFAULT 'issued',
  notes TEXT NULL,
  created_by_role VARCHAR(20) NOT NULL DEFAULT 'admin',
  created_by_name VARCHAR(100) NULL,
  employee_id CHAR(36) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_user_challan_num (user_id, challan_number),
  INDEX idx_challans_user_status (user_id, status),
  INDEX idx_challans_user_date (user_id, challan_date),
  CONSTRAINT fk_challans_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sale_challan_items (
  id CHAR(36) PRIMARY KEY,
  challan_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  product_id CHAR(36) NOT NULL,
  batch_id CHAR(36) NULL,
  product_name VARCHAR(255) NOT NULL,
  batch_no VARCHAR(120) NULL,
  expiry_date DATE NULL,
  available_stock DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  qty DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  free_qty DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  mrp DECIMAL(12,2) NULL,
  rate DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  discount_percent DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  tax_percent DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  billed_qty DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  billed_free_qty DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  pack VARCHAR(50) NULL,
  sku VARCHAR(120) NULL,
  conversion_factor DECIMAL(12,2) NOT NULL DEFAULT 1.00,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_sci_challan (challan_id),
  INDEX idx_sci_user_product (user_id, product_id),
  INDEX idx_sci_user_batch (user_id, batch_id),
  CONSTRAINT fk_sci_challan FOREIGN KEY (challan_id) REFERENCES sale_challans(id) ON DELETE CASCADE,
  CONSTRAINT fk_sci_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stock_reservations (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  challan_id CHAR(36) NOT NULL,
  challan_item_id CHAR(36) NULL,
  challan_number VARCHAR(50) NOT NULL,
  product_id CHAR(36) NOT NULL,
  batch_id CHAR(36) NULL,
  batch_no VARCHAR(120) NULL,
  reserved_qty DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  billed_qty DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  remaining_qty DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_sr_user_status (user_id, status),
  INDEX idx_sr_user_prod (user_id, product_id),
  INDEX idx_sr_user_batch (user_id, batch_id),
  INDEX idx_sr_challan (challan_id),
  CONSTRAINT fk_sr_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_sr_challan FOREIGN KEY (challan_id) REFERENCES sale_challans(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS challan_invoices (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  challan_id CHAR(36) NOT NULL,
  bill_id CHAR(36) NOT NULL,
  challan_number VARCHAR(50) NOT NULL,
  invoice_number VARCHAR(50) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_ci_user (user_id),
  INDEX idx_ci_challan (challan_id),
  INDEX idx_ci_bill (bill_id),
  CONSTRAINT fk_ci_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_ci_challan FOREIGN KEY (challan_id) REFERENCES sale_challans(id) ON DELETE CASCADE,
  CONSTRAINT fk_ci_bill FOREIGN KEY (bill_id) REFERENCES bills(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS supplier_payments (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  supplier_name VARCHAR(190) NOT NULL,
  supplier_phone VARCHAR(50) NULL,
  purchase_id CHAR(36) NULL,
  amount DECIMAL(12,2) NOT NULL,
  payment_method VARCHAR(30) NOT NULL DEFAULT 'cash',
  notes TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_supplier_payments_user (user_id),
  INDEX idx_supplier_payments_supplier (user_id, supplier_name),
  CONSTRAINT fk_supplier_payments_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;




