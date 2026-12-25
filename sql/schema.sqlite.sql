-- RentBill 公寓账单管理系统 · SQLite 建表脚本（与 server/src/db.js 中的 SQLITE_DDL 保持一致）
-- 用法：sqlite3 data/rentbill.db < sql/schema.sqlite.sql
PRAGMA foreign_keys = OFF;

CREATE TABLE rentbill_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    cred_version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

CREATE TABLE rentbill_settings (
    user_id INTEGER NOT NULL DEFAULT 0,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, key)
  );

CREATE TABLE rentbill_properties (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    address TEXT,
    qr_code_path TEXT,
    default_electricity_price REAL NOT NULL DEFAULT 1.2,
    default_water_price REAL NOT NULL DEFAULT 5.0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

CREATE TABLE rentbill_rooms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    property_id INTEGER NOT NULL,
    room_no TEXT NOT NULL,
    tenant_name TEXT,
    tenant_phone TEXT,
    base_rent_cents INTEGER NOT NULL DEFAULT 0,
    electricity_price REAL,
    water_price REAL,
    contract_start TEXT,
    contract_end TEXT,
    status TEXT NOT NULL DEFAULT 'vacant',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

CREATE TABLE rentbill_meter_readings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    property_id INTEGER NOT NULL,
    room_id INTEGER NOT NULL,
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    previous_reading REAL NOT NULL DEFAULT 0,
    current_reading REAL NOT NULL,
    `usage` REAL NOT NULL DEFAULT 0,
    electricity_price REAL NOT NULL DEFAULT 1.2,
    reading_date TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

CREATE TABLE rentbill_bills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    property_id INTEGER NOT NULL,
    room_id INTEGER,
    bill_type TEXT NOT NULL DEFAULT 'receivable',
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    due_date TEXT NOT NULL,
    rent_amount_cents INTEGER NOT NULL DEFAULT 0,
    rent_discount_cents INTEGER NOT NULL DEFAULT 0,
    electricity_usage REAL NOT NULL DEFAULT 0,
    electricity_price REAL NOT NULL DEFAULT 0,
    electricity_amount_cents INTEGER NOT NULL DEFAULT 0,
    other_fee_cents INTEGER NOT NULL DEFAULT 0,
    previous_reading REAL,
    current_reading REAL,
    reading_period_start TEXT,
    reading_period_end TEXT,
    reading_id INTEGER,
    water_usage REAL NOT NULL DEFAULT 0,
    water_price REAL NOT NULL DEFAULT 0,
    water_amount_cents INTEGER NOT NULL DEFAULT 0,
    water_previous_reading REAL,
    water_current_reading REAL,
    water_period_start TEXT,
    water_period_end TEXT,
    water_reading_id INTEGER,
    remark TEXT,
    remark_amount_cents INTEGER NOT NULL DEFAULT 0,
    remark_in_total INTEGER NOT NULL DEFAULT 0,
    total_amount_cents INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    paid_at TEXT,
    source TEXT NOT NULL DEFAULT 'manual',
    created_at TEXT NOT NULL,
    dedup_key TEXT GENERATED ALWAYS AS (CASE WHEN bill_type = 'receivable' AND room_id IS NOT NULL THEN user_id || ':' || room_id || ':' || period_start ELSE NULL END) VIRTUAL
  );

CREATE TABLE rentbill_water_readings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    property_id INTEGER NOT NULL,
    room_id INTEGER NOT NULL,
    period_start TEXT,
    period_end TEXT,
    previous_reading REAL NOT NULL DEFAULT 0,
    current_reading REAL NOT NULL,
    water_price REAL NOT NULL DEFAULT 0,
    reading_date TEXT NOT NULL,
    note TEXT,
    created_at TEXT NOT NULL
  );

CREATE TABLE rentbill_bill_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    bill_id INTEGER NOT NULL,
    item_name TEXT NOT NULL,
    amount_cents INTEGER NOT NULL DEFAULT 0,
    note TEXT
  );

CREATE TABLE rentbill_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    property_id INTEGER NOT NULL,
    room_id INTEGER,
    bill_id INTEGER,
    type TEXT NOT NULL,
    category TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    note TEXT,
    txn_date TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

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

CREATE UNIQUE INDEX uk_rentbill_bills_receivable_dedup ON rentbill_bills (dedup_key);
