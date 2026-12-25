-- ============================================================
-- RentBill 公寓账单管理系统 · MySQL 8.4 建表脚本
-- 与 server/src/db.js 中的 MYSQL_DDL / INDEXES 保持一致
-- 所有表均以 rentbill_ 为前缀，并通过 user_id 归属到具体账号实现数据隔离
-- 用法：
--   CREATE DATABASE IF NOT EXISTS rentbill DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
--   USE rentbill;
--   SOURCE sql/schema.mysql.sql;
-- （服务启动时会自动执行同样的幂等建表逻辑，通常无需手工执行本脚本）
-- ============================================================

CREATE TABLE IF NOT EXISTS rentbill_users (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(32) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(16) NOT NULL DEFAULT 'user',
  cred_version INT NOT NULL DEFAULT 1,
  created_at VARCHAR(19) NOT NULL,
  updated_at VARCHAR(19) NOT NULL,
  UNIQUE KEY uk_rentbill_users_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rentbill_settings (
  user_id INT NOT NULL DEFAULT 0,
  `key` VARCHAR(64) NOT NULL,
  value VARCHAR(1024) NOT NULL,
  updated_at VARCHAR(19) NOT NULL,
  PRIMARY KEY (user_id, `key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rentbill_properties (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  name VARCHAR(120) NOT NULL,
  address VARCHAR(255) NULL,
  qr_code_path VARCHAR(255) NULL,
  default_electricity_price DOUBLE NOT NULL DEFAULT 1.2,
  default_water_price DOUBLE NOT NULL DEFAULT 5.0,
  created_at VARCHAR(19) NOT NULL,
  updated_at VARCHAR(19) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rentbill_rooms (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  property_id INT NOT NULL,
  room_no VARCHAR(32) NOT NULL,
  tenant_name VARCHAR(64) NULL,
  tenant_phone VARCHAR(32) NULL,
  base_rent_cents BIGINT NOT NULL DEFAULT 0,
  electricity_price DOUBLE NULL,
  water_price DOUBLE NULL,
  contract_start VARCHAR(10) NULL,
  contract_end VARCHAR(10) NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'vacant',
  created_at VARCHAR(19) NOT NULL,
  updated_at VARCHAR(19) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rentbill_meter_readings (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  property_id INT NOT NULL,
  room_id INT NOT NULL,
  period_start VARCHAR(10) NOT NULL,
  period_end VARCHAR(10) NOT NULL,
  previous_reading DOUBLE NOT NULL DEFAULT 0,
  current_reading DOUBLE NOT NULL,
  `usage` DOUBLE NOT NULL DEFAULT 0,
  electricity_price DOUBLE NOT NULL DEFAULT 1.2,
  reading_date VARCHAR(10) NOT NULL,
  created_at VARCHAR(19) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rentbill_bills (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  property_id INT NOT NULL,
  room_id INT NULL,
  bill_type VARCHAR(16) NOT NULL DEFAULT 'receivable',
  period_start VARCHAR(10) NOT NULL,
  period_end VARCHAR(10) NOT NULL,
  due_date VARCHAR(10) NOT NULL,
  rent_amount_cents BIGINT NOT NULL DEFAULT 0,
  rent_discount_cents BIGINT NOT NULL DEFAULT 0,
  electricity_usage DOUBLE NOT NULL DEFAULT 0,
  electricity_price DOUBLE NOT NULL DEFAULT 0,
  electricity_amount_cents BIGINT NOT NULL DEFAULT 0,
  other_fee_cents BIGINT NOT NULL DEFAULT 0,
  previous_reading DOUBLE NULL,
  current_reading DOUBLE NULL,
  reading_period_start VARCHAR(10) NULL,
  reading_period_end VARCHAR(10) NULL,
  reading_id INT NULL,
  water_usage DOUBLE NOT NULL DEFAULT 0,
  water_price DOUBLE NOT NULL DEFAULT 0,
  water_amount_cents BIGINT NOT NULL DEFAULT 0,
  water_previous_reading DOUBLE NULL,
  water_current_reading DOUBLE NULL,
  water_period_start VARCHAR(10) NULL,
  water_period_end VARCHAR(10) NULL,
  water_reading_id INT NULL,
  remark VARCHAR(500) NULL,
  remark_amount_cents BIGINT NOT NULL DEFAULT 0,
  remark_in_total INT NOT NULL DEFAULT 0,
  total_amount_cents BIGINT NOT NULL DEFAULT 0,
  status VARCHAR(16) NOT NULL DEFAULT 'pending',
  paid_at VARCHAR(19) NULL,
  source VARCHAR(16) NOT NULL DEFAULT 'manual',
  created_at VARCHAR(19) NOT NULL,
  dedup_key VARCHAR(80) GENERATED ALWAYS AS (IF(bill_type = 'receivable' AND room_id IS NOT NULL, CONCAT(user_id, ':', room_id, ':', period_start), NULL)) VIRTUAL,
  UNIQUE KEY uk_rentbill_bills_receivable_dedup (dedup_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rentbill_bill_items (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  bill_id INT NOT NULL,
  item_name VARCHAR(64) NOT NULL,
  amount_cents BIGINT NOT NULL DEFAULT 0,
  note VARCHAR(255) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rentbill_transactions (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  property_id INT NOT NULL,
  room_id INT NULL,
  bill_id INT NULL,
  type VARCHAR(16) NOT NULL,
  category VARCHAR(32) NOT NULL,
  amount_cents BIGINT NOT NULL,
  note VARCHAR(255) NULL,
  txn_date VARCHAR(10) NOT NULL,
  created_at VARCHAR(19) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rentbill_water_readings (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  property_id INT NOT NULL,
  room_id INT NOT NULL,
  period_start VARCHAR(10) NULL,
  period_end VARCHAR(10) NULL,
  previous_reading DOUBLE NOT NULL DEFAULT 0,
  current_reading DOUBLE NOT NULL,
  water_price DOUBLE NOT NULL DEFAULT 0,
  reading_date VARCHAR(10) NOT NULL,
  note VARCHAR(255) NULL,
  created_at VARCHAR(19) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 索引（与 db.js 中 INDEXES 一一对应）
CREATE INDEX idx_rentbill_properties_user ON rentbill_properties (user_id);
CREATE INDEX idx_rentbill_rooms_user_property ON rentbill_rooms (user_id, property_id);
CREATE INDEX idx_rentbill_readings_user_room ON rentbill_meter_readings (user_id, room_id);
CREATE INDEX idx_rentbill_water_user_room ON rentbill_water_readings (user_id, room_id);
CREATE INDEX idx_rentbill_water_user_date ON rentbill_water_readings (user_id, reading_date);
CREATE INDEX idx_rentbill_bills_user_type_status ON rentbill_bills (user_id, bill_type, status);
CREATE INDEX idx_rentbill_bills_user_room ON rentbill_bills (user_id, room_id);
CREATE INDEX idx_rentbill_bills_user_period ON rentbill_bills (user_id, period_start);
CREATE INDEX idx_rentbill_bill_items_bill ON rentbill_bill_items (bill_id);
CREATE INDEX idx_rentbill_transactions_user_date ON rentbill_transactions (user_id, txn_date);
CREATE INDEX idx_rentbill_transactions_bill ON rentbill_transactions (bill_id);