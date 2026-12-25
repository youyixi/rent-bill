import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

export const SYSTEM_NAME = 'RentBill';
export const TABLE_PREFIX = 'rentbill_';

const client = (process.env.DB_CLIENT || 'sqlite').toLowerCase();

let adapter;
// 事务上下文：MySQL 存专用 connection，SQLite 存标记；业务层无需改动调用方式，
// 只需用 db.withTransaction(fn) 包裹多步写，内部所有 db.all/get/run/exec 自动落在同一事务连接上。
const txStore = new AsyncLocalStorage();

if (client === 'mysql') {
  const mysql = await import('mysql2/promise');
  const pool = mysql.createPool({
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '',
    database: process.env.MYSQL_DATABASE || 'rentbill',
    waitForConnections: true,
    connectionLimit: 10,
    charset: 'utf8mb4',
    supportBigNumbers: true,
    bigNumberStrings: false,
    dateStrings: true,
    // MySQL 8.x 默认 caching_sha2_password；未启用 TLS 时允许获取服务端公钥
    allowPublicKeyRetrieval: true,
  });

  const executor = () => (txStore.getStore() || pool);
  adapter = {
    dialect: 'mysql',
    async all(sql, params = []) {
      const [rows] = await executor().query(sql, params);
      return rows;
    },
    async get(sql, params = []) {
      const [rows] = await executor().query(sql, params);
      return rows[0] || null;
    },
    async run(sql, params = []) {
      const [res] = await executor().query(sql, params);
      return { id: Number(res.insertId) || 0, changes: Number(res.affectedRows) || 0 };
    },
    async exec(sql) {
      await executor().query(sql);
    },
    async withTransaction(fn) {
      const existing = txStore.getStore();
      if (existing) return fn(); // 嵌套复用外层事务连接
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const result = await txStore.run(conn, fn);
        await conn.commit();
        return result;
      } catch (e) {
        try { await conn.rollback(); } catch (_) { /* ignore */ }
        throw e;
      } finally {
        conn.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
} else {
  const Database = (await import('better-sqlite3')).default;
  const file = path.resolve(rootDir, process.env.SQLITE_FILE || './data/rentbill.db');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  // SQLite 为单连接，用串行队列 + AsyncLocalStorage 上下文保证事务块内不被其它并发请求穿插
  let sqliteQueue = Promise.resolve();
  const inTxStore = new AsyncLocalStorage();
  const enqueueSqlite = (fn) => {
    if (inTxStore.getStore()) return fn();
    const run = sqliteQueue.then(fn, fn);
    sqliteQueue = run.catch(() => {});
    return run;
  };

  adapter = {
    dialect: 'sqlite',
    async all(sql, params = []) {
      return enqueueSqlite(() => db.prepare(sql).all(params));
    },
    async get(sql, params = []) {
      return enqueueSqlite(() => db.prepare(sql).get(params) || null);
    },
    async run(sql, params = []) {
      return enqueueSqlite(() => {
        const r = db.prepare(sql).run(params);
        return { id: Number(r.lastInsertRowid), changes: Number(r.changes) };
      });
    },
    async exec(sql) {
      return enqueueSqlite(() => db.exec(sql));
    },
    async withTransaction(fn) {
      if (inTxStore.getStore()) return fn(); // 嵌套复用外层事务
      const task = async () => {
        db.exec('BEGIN IMMEDIATE');
        try {
          const result = await inTxStore.run(true, fn);
          db.exec('COMMIT');
          return result;
        } catch (e) {
          try { db.exec('ROLLBACK'); } catch (_) { /* ignore */ }
          throw e;
        }
      };
      const run = sqliteQueue.then(task, task);
      sqliteQueue = run.catch(() => {});
      return run;
    },
    async close() {
      db.close();
    },
  };
}

/* ============================================================
 * 所有表以系统名 rentbill_ 为前缀
 *   rentbill_users         账号（admin 管理员 / user 普通账号）
 *   rentbill_settings      系统与个人配置（user_id=0 为全局：allow_register；个人：default_electricity_price / global_qr_code_path）
 *   rentbill_properties    公寓 / 房源组
 *   rentbill_rooms         房间 + 租客 + 合同
 *   rentbill_meter_readings 水电抄表记录
 *   rentbill_bills         账单（收款账单 receivable / 付款账单 payable）
 *   rentbill_bill_items    账单其他费用明细
 *   rentbill_transactions  收支流水（手工记账 + 账单收款/付款自动生成）
 * ============================================================ */
const SQLITE_DDL = [
  `CREATE TABLE IF NOT EXISTS rentbill_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    cred_version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS rentbill_settings (
    user_id INTEGER NOT NULL DEFAULT 0,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, key)
  )`,
  `CREATE TABLE IF NOT EXISTS rentbill_properties (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    address TEXT,
    qr_code_path TEXT,
    default_electricity_price REAL NOT NULL DEFAULT 1.2,
    default_water_price REAL NOT NULL DEFAULT 5.0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS rentbill_rooms (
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
  )`,
  `CREATE TABLE IF NOT EXISTS rentbill_meter_readings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    property_id INTEGER NOT NULL,
    room_id INTEGER NOT NULL,
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    previous_reading REAL NOT NULL DEFAULT 0,
    current_reading REAL NOT NULL,
    \`usage\` REAL NOT NULL DEFAULT 0,
    electricity_price REAL NOT NULL DEFAULT 1.2,
    reading_date TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS rentbill_bills (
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
  )`,
  `CREATE TABLE IF NOT EXISTS rentbill_bill_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    bill_id INTEGER NOT NULL,
    item_name TEXT NOT NULL,
    amount_cents INTEGER NOT NULL DEFAULT 0,
    note TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS rentbill_transactions (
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
  )`,
  `CREATE TABLE IF NOT EXISTS rentbill_water_readings (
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
  )`,
];

const MYSQL_DDL = [
  `CREATE TABLE IF NOT EXISTS rentbill_users (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(32) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(16) NOT NULL DEFAULT 'user',
    cred_version INT NOT NULL DEFAULT 1,
    created_at VARCHAR(19) NOT NULL,
    updated_at VARCHAR(19) NOT NULL,
    UNIQUE KEY uk_rentbill_users_username (username)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS rentbill_settings (
    user_id INT NOT NULL DEFAULT 0,
    \`key\` VARCHAR(64) NOT NULL,
    value LONGTEXT NOT NULL,
    updated_at VARCHAR(19) NOT NULL,
    PRIMARY KEY (user_id, \`key\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS rentbill_properties (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    name VARCHAR(120) NOT NULL,
    address VARCHAR(255) NULL,
    qr_code_path LONGTEXT NULL,
    default_electricity_price DOUBLE NOT NULL DEFAULT 1.2,
    default_water_price DOUBLE NOT NULL DEFAULT 5.0,
    created_at VARCHAR(19) NOT NULL,
    updated_at VARCHAR(19) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS rentbill_rooms (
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
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS rentbill_meter_readings (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    property_id INT NOT NULL,
    room_id INT NOT NULL,
    period_start VARCHAR(10) NOT NULL,
    period_end VARCHAR(10) NOT NULL,
    previous_reading DOUBLE NOT NULL DEFAULT 0,
    current_reading DOUBLE NOT NULL,
    \`usage\` DOUBLE NOT NULL DEFAULT 0,
    electricity_price DOUBLE NOT NULL DEFAULT 1.2,
    reading_date VARCHAR(10) NOT NULL,
    created_at VARCHAR(19) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS rentbill_bills (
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
    dedup_key VARCHAR(80) GENERATED ALWAYS AS (IF(bill_type = 'receivable' AND room_id IS NOT NULL, CONCAT(user_id, ':', room_id, ':', period_start), NULL)) VIRTUAL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS rentbill_bill_items (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    bill_id INT NOT NULL,
    item_name VARCHAR(64) NOT NULL,
    amount_cents BIGINT NOT NULL DEFAULT 0,
    note VARCHAR(255) NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS rentbill_transactions (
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
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS rentbill_water_readings (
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
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

const INDEXES = [
  ['idx_rentbill_properties_user', 'rentbill_properties', ['user_id']],
  ['idx_rentbill_rooms_user_property', 'rentbill_rooms', ['user_id', 'property_id']],
  ['idx_rentbill_readings_user_room', 'rentbill_meter_readings', ['user_id', 'room_id']],
  ['idx_rentbill_water_user_room', 'rentbill_water_readings', ['user_id', 'room_id']],
  ['idx_rentbill_water_user_date', 'rentbill_water_readings', ['user_id', 'reading_date']],
  ['idx_rentbill_bills_user_type_status', 'rentbill_bills', ['user_id', 'bill_type', 'status']],
  ['idx_rentbill_bills_user_room', 'rentbill_bills', ['user_id', 'room_id']],
  ['idx_rentbill_bills_user_period', 'rentbill_bills', ['user_id', 'period_start']],
  ['idx_rentbill_bill_items_bill', 'rentbill_bill_items', ['bill_id']],
  ['idx_rentbill_transactions_user_date', 'rentbill_transactions', ['user_id', 'txn_date']],
  ['idx_rentbill_transactions_bill', 'rentbill_transactions', ['bill_id']],
];

async function columnExists(table, column) {
  if (adapter.dialect === 'mysql') {
    const r = await adapter.get(
      'SELECT COUNT(*) AS c FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?',
      [table, column]
    );
    return Number(r && r.c) > 0;
  }
  // table_xinfo 包含生成列（hidden=2/3），table_info 不包含；用 xinfo 才能正确识别 dedup_key
  const cols = await adapter.all(`PRAGMA table_xinfo(${table})`);
  return cols.some((c) => c.name === column);
}

async function ensureIndex(name, table, cols, unique = false) {
  if (adapter.dialect === 'mysql') {
    const r = await adapter.get(
      'SELECT COUNT(*) AS c FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?',
      [table, name]
    );
    if (Number(r && r.c) > 0) return;
    await adapter.exec(`CREATE ${unique ? 'UNIQUE ' : ''}INDEX ${name} ON ${table} (${cols.join(', ')})`);
    return;
  }
  await adapter.exec(`CREATE ${unique ? 'UNIQUE ' : ''}INDEX IF NOT EXISTS ${name} ON ${table} (${cols.join(', ')})`);
}

export async function initDb() {
  const ddls = adapter.dialect === 'mysql' ? MYSQL_DDL : SQLITE_DDL;
  for (const ddl of ddls) await adapter.exec(ddl);
  // 轻量兼容旧结构：确保表已存在后补字段（幂等）。
  // 定义按“MySQL 类型 / SQLite 类型”给出，双库通用。
  const isMy = adapter.dialect === 'mysql';
  const extraCols = {
    rentbill_properties: [
      ['default_water_price', isMy ? 'DOUBLE NOT NULL DEFAULT 5.0' : 'REAL NOT NULL DEFAULT 5.0'],
    ],
    rentbill_rooms: [
      ['water_price', isMy ? 'DOUBLE NULL' : 'REAL'],
    ],
    rentbill_water_readings: [
      ['period_start', isMy ? 'VARCHAR(10) NULL' : 'TEXT'],
      ['period_end', isMy ? 'VARCHAR(10) NULL' : 'TEXT'],
      ['water_price', isMy ? 'DOUBLE NOT NULL DEFAULT 0' : 'REAL NOT NULL DEFAULT 0'],
    ],
    rentbill_bills: [
      ['source', isMy ? "VARCHAR(16) NOT NULL DEFAULT 'manual'" : "TEXT NOT NULL DEFAULT 'manual'"],
      ['water_usage', isMy ? 'DOUBLE NOT NULL DEFAULT 0' : 'REAL NOT NULL DEFAULT 0'],
      ['water_price', isMy ? 'DOUBLE NOT NULL DEFAULT 0' : 'REAL NOT NULL DEFAULT 0'],
      ['water_amount_cents', isMy ? 'BIGINT NOT NULL DEFAULT 0' : 'INTEGER NOT NULL DEFAULT 0'],
      ['water_previous_reading', isMy ? 'DOUBLE NULL' : 'REAL'],
      ['water_current_reading', isMy ? 'DOUBLE NULL' : 'REAL'],
      ['water_period_start', isMy ? 'VARCHAR(10) NULL' : 'TEXT'],
      ['water_period_end', isMy ? 'VARCHAR(10) NULL' : 'TEXT'],
      ['water_reading_id', isMy ? 'INT NULL' : 'INTEGER'],
      ['dedup_key', isMy
        ? "VARCHAR(80) GENERATED ALWAYS AS (IF(bill_type = 'receivable' AND room_id IS NOT NULL, CONCAT(user_id, ':', room_id, ':', period_start), NULL)) VIRTUAL"
        : "TEXT GENERATED ALWAYS AS (CASE WHEN bill_type = 'receivable' AND room_id IS NOT NULL THEN user_id || ':' || room_id || ':' || period_start ELSE NULL END) VIRTUAL"],
    ],
  };
  for (const [table, cols] of Object.entries(extraCols)) {
    for (const [col, def] of cols) {
      if (!(await columnExists(table, col))) {
        await adapter.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
      }
    }
  }
  // 收款码改为 base64 DataURL 直接存库：把线上既有表的 VARCHAR 幂等扩容为 LONGTEXT
  if (isMy) {
    const upgrades = [
      ['rentbill_settings', 'value', 'longtext', '`value` LONGTEXT NOT NULL'],
      ['rentbill_properties', 'qr_code_path', 'longtext', '`qr_code_path` LONGTEXT NULL'],
    ];
    for (const [table, col, expectedType, modifyDef] of upgrades) {
      const r = await adapter.get(
        'SELECT DATA_TYPE FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?',
        [table, col]
      );
      if (r && String(r.DATA_TYPE).toLowerCase() !== expectedType) {
        await adapter.exec(`ALTER TABLE ${table} MODIFY COLUMN ${modifyDef}`);
      }
    }
  }
  for (const [name, table, cols] of INDEXES) await ensureIndex(name, table, cols);
  // 同一账号 + 房间 + 账期仅允许一张收款账单，防止并发/双击批量生成重复账单（VIRTUAL 列上建唯一索引）
  await ensureIndex('uk_rentbill_bills_receivable_dedup', 'rentbill_bills', ['dedup_key'], true);
  return adapter.dialect;
}

export const db = adapter;
export const dialect = adapter.dialect;