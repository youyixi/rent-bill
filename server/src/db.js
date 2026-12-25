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
  const net = await import('node:net');
  const http = await import('node:http');
  const https = await import('node:https');

  const mysqlHost = process.env.MYSQL_HOST || '127.0.0.1';
  const mysqlPort = Number(process.env.MYSQL_PORT || 3306);
  const proxyUrl = String(process.env.MYSQL_PROXY_URL || '').trim();
  // direct：强制直连；proxy：强制走 HTTP 代理隧道；auto（默认）：先探测直连，不通再走代理
  const netMode = String(process.env.MYSQL_NET_MODE || 'auto').toLowerCase();
  const connectTimeout = Number(process.env.MYSQL_CONNECT_TIMEOUT_MS || 8000);

  const connectionConfig = {
    host: mysqlHost,
    port: mysqlPort,
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '',
    database: process.env.MYSQL_DATABASE || 'rentbill',
    charset: 'utf8mb4',
    supportBigNumbers: true,
    bigNumberStrings: false,
    dateStrings: true,
    // MySQL 8.x 默认 caching_sha2_password；未启用 TLS 时允许获取服务端公钥
    allowPublicKeyRetrieval: true,
    connectTimeout,
  };

  // 直连探测：部分沙箱 / 容器只能通过 HTTP 代理访问外部 MySQL 端口
  const tcpReachable = () => new Promise((resolve) => {
    const sock = net.connect({ host: mysqlHost, port: mysqlPort });
    const finish = (ok) => { sock.destroy(); resolve(ok); };
    sock.setTimeout(connectTimeout, () => finish(false));
    sock.once('connect', () => finish(true));
    sock.once('error', () => finish(false));
  });

  // 用 HTTP CONNECT 打通到 MySQL 端口的 TCP 隧道，再把 socket 交给 mysql2 当作 stream
  const openTunnel = () => new Promise((resolve, reject) => {
    const u = new URL(proxyUrl);
    const secure = u.protocol === 'https:';
    const target = `${mysqlHost}:${mysqlPort}`;
    const req = (secure ? https : http).request({
      host: u.hostname,
      port: Number(u.port) || (secure ? 443 : 80),
      method: 'CONNECT',
      path: target,
      headers: { Host: target },
      auth: u.username ? `${decodeURIComponent(u.username)}:${decodeURIComponent(u.password || '')}` : undefined,
      timeout: connectTimeout,
    });
    req.once('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        reject(new Error(`代理 CONNECT 失败：HTTP ${res.statusCode}`));
        return;
      }
      socket.setNoDelay(true);
      resolve(socket);
    });
    req.once('timeout', () => req.destroy(new Error('代理 CONNECT 超时')));
    req.once('error', reject);
    req.end();
  });

  // 隧道模式：只有一条 TCP 流，用互斥锁串行化所有语句，保证事务不会相互穿插
  function createTunnelRunner() {
    const lostCodes = new Set(['PROTOCOL_CONNECTION_LOST', 'ECONNRESET', 'EPIPE', 'ETIMEDOUT', 'PROTOCOL_SEQUENCE_TIMEOUT']);
    let conn = null;
    let tail = Promise.resolve();

    function lock() {
      const prev = tail;
      let release;
      tail = new Promise((r) => { release = r; });
      return prev.then(() => release);
    }

    async function connect() {
      const socket = await openTunnel();
      const c = await mysql.createConnection({ ...connectionConfig, stream: socket });
      // 连接断开后置空，下一次使用会重新建隧道
      const drop = () => { if (conn === c) conn = null; };
      c.on('error', drop);
      c.on('end', drop);
      return c;
    }

    async function getConn() {
      if (!conn) conn = await connect();
      return conn;
    }

    async function queryWithRetry(sql, params) {
      try {
        return await (await getConn()).query(sql, params);
      } catch (e) {
        if (!lostCodes.has(e && e.code)) throw e;
        conn = null; // 连接已失效：重连后重试一次
        return await (await getConn()).query(sql, params);
      }
    }

    return {
      mode: 'proxy',
      async query(sql, params) {
        const release = await lock();
        try {
          return await queryWithRetry(sql, params);
        } finally {
          release();
        }
      },
      async acquire() {
        const release = await lock();
        try {
          const c = await getConn();
          return {
            query: (sql, params) => c.query(sql, params),
            beginTransaction: () => c.beginTransaction(),
            commit: () => c.commit(),
            rollback: () => c.rollback(),
            release,
          };
        } catch (e) {
          release();
          throw e;
        }
      },
      async close() {
        const c = conn;
        conn = null;
        if (c) { try { await c.end(); } catch (_) { /* ignore */ } }
      },
    };
  }

  let runner;
  if (netMode === 'proxy' || (netMode === 'auto' && proxyUrl && !(await tcpReachable()))) {
    if (!proxyUrl) throw new Error('MYSQL_NET_MODE=proxy 时必须同时配置 MYSQL_PROXY_URL');
    runner = createTunnelRunner();
  } else {
    const pool = mysql.createPool({
      ...connectionConfig,
      waitForConnections: true,
      connectionLimit: Number(process.env.MYSQL_CONNECTION_LIMIT || 10),
    });
    runner = {
      mode: 'direct',
      query: (sql, params) => pool.query(sql, params),
      acquire: () => pool.getConnection(),
      close: () => pool.end(),
    };
  }

  // 事务内复用事务连接；事务外走 runner（直连池或隧道串行队列）
  const execQuery = (sql, params) => {
    const tx = txStore.getStore();
    return tx ? tx.query(sql, params) : runner.query(sql, params);
  };

  adapter = {
    dialect: 'mysql',
    net: { mode: runner.mode, host: mysqlHost, port: mysqlPort },
    async all(sql, params = []) {
      const [rows] = await execQuery(sql, params);
      return rows;
    },
    async get(sql, params = []) {
      const [rows] = await execQuery(sql, params);
      return rows[0] || null;
    },
    async run(sql, params = []) {
      const [res] = await execQuery(sql, params);
      return { id: Number(res.insertId) || 0, changes: Number(res.affectedRows) || 0 };
    },
    async exec(sql) {
      await execQuery(sql);
    },
    async withTransaction(fn) {
      const existing = txStore.getStore();
      if (existing) return fn(); // 嵌套复用外层事务连接
      const conn = await runner.acquire();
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
      await runner.close();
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