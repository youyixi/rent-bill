import { db } from './db.js';
import { HttpError } from './service.js';

/**
 * 全量数据备份 / 恢复（按账号隔离，不含账号密码表）
 * 备份格式：{ format: 'rentbill-backup', version: 1, exported_at, username, data: { <表名>: [行...] } }
 * 恢复时重新分配所有主键 id 并映射外键引用，写入全部包在一个事务里，失败整体回滚。
 */

export const BACKUP_FORMAT = 'rentbill-backup';
export const BACKUP_VERSION = 1;

// 每张表的可读写列（排除生成列 dedup_key）与外键引用（列名 -> 目标表）
const TABLES = [
  {
    name: 'rentbill_properties',
    cols: ['id', 'user_id', 'name', 'address', 'qr_code_path', 'default_electricity_price', 'default_water_price', 'created_at', 'updated_at'],
    fk: {},
  },
  {
    name: 'rentbill_rooms',
    cols: ['id', 'user_id', 'property_id', 'room_no', 'tenant_name', 'tenant_phone', 'base_rent_cents', 'electricity_price', 'water_price', 'contract_start', 'contract_end', 'status', 'created_at', 'updated_at'],
    fk: { property_id: 'rentbill_properties' },
  },
  {
    name: 'rentbill_meter_readings',
    cols: ['id', 'user_id', 'property_id', 'room_id', 'period_start', 'period_end', '`usage`', 'previous_reading', 'current_reading', 'electricity_price', 'reading_date', 'created_at'],
    fk: { property_id: 'rentbill_properties', room_id: 'rentbill_rooms' },
  },
  {
    name: 'rentbill_water_readings',
    cols: ['id', 'user_id', 'property_id', 'room_id', 'period_start', 'period_end', 'previous_reading', 'current_reading', 'water_price', 'reading_date', 'note', 'created_at'],
    fk: { property_id: 'rentbill_properties', room_id: 'rentbill_rooms' },
  },
  {
    name: 'rentbill_bills',
    cols: ['id', 'user_id', 'property_id', 'room_id', 'bill_type', 'period_start', 'period_end', 'due_date',
      'rent_amount_cents', 'rent_discount_cents', 'electricity_usage', 'electricity_price', 'electricity_amount_cents', 'other_fee_cents',
      'previous_reading', 'current_reading', 'reading_period_start', 'reading_period_end', 'reading_id',
      'water_usage', 'water_price', 'water_amount_cents', 'water_previous_reading', 'water_current_reading',
      'water_period_start', 'water_period_end', 'water_reading_id',
      'remark', 'remark_amount_cents', 'remark_in_total', 'total_amount_cents', 'status', 'paid_at', 'source', 'created_at'],
    fk: {
      property_id: 'rentbill_properties',
      room_id: 'rentbill_rooms',
      reading_id: 'rentbill_meter_readings',
      water_reading_id: 'rentbill_water_readings',
    },
  },
  {
    name: 'rentbill_bill_items',
    cols: ['id', 'user_id', 'bill_id', 'item_name', 'amount_cents', 'note'],
    fk: { bill_id: 'rentbill_bills' },
  },
  {
    name: 'rentbill_transactions',
    cols: ['id', 'user_id', 'property_id', 'room_id', 'bill_id', 'type', 'category', 'amount_cents', 'note', 'txn_date', 'created_at'],
    fk: { property_id: 'rentbill_properties', room_id: 'rentbill_rooms', bill_id: 'rentbill_bills' },
  },
  {
    name: 'rentbill_settings',
    cols: ['user_id', '`key`', 'value', 'updated_at'],
    fk: {},
  },
];

const plain = (c) => c.replace(/`/g, '');

export async function exportBackup(userId, username = '') {
  const uid = Number(userId);
  if (!Number.isInteger(uid) || uid <= 0) throw new HttpError(401, '未登录或登录已过期');
  const data = {};
  for (const t of TABLES) {
    const selectCols = t.cols.map((c) => (c === '`key`' ? '`key`' : c)).join(', ');
    const order = t.cols.some((c) => c === 'id') ? ' ORDER BY id' : '';
    const rows = await db.all(`SELECT ${selectCols} FROM ${t.name} WHERE user_id = ?${order}`, [uid]);
    // 输出统一的字段名（去掉反引号），便于阅读与跨库迁移
    data[t.name] = rows.map((r) => {
      const out = {};
      for (const c of t.cols) out[plain(c)] = r[plain(c)] ?? null;
      return out;
    });
  }
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exported_at: new Date().toISOString(),
    username: username || '',
    data,
  };
}

export async function restoreBackup(userId, backup) {
  const uid = Number(userId);
  if (!Number.isInteger(uid) || uid <= 0) throw new HttpError(401, '未登录或登录已过期');
  if (!backup || typeof backup !== 'object') throw new HttpError(400, '备份文件格式错误');
  if (backup.format !== BACKUP_FORMAT) throw new HttpError(400, '不是有效的 RentBill 备份文件');
  if (Number(backup.version) !== BACKUP_VERSION) throw new HttpError(400, `不支持的备份版本：${backup.version}`);
  const data = backup.data;
  if (!data || typeof data !== 'object') throw new HttpError(400, '备份文件缺少数据内容');

  // 结构校验 + 行数上限，避免异常文件拖垮数据库
  let totalRows = 0;
  for (const t of TABLES) {
    const rows = data[t.name];
    if (rows === undefined) continue;
    if (!Array.isArray(rows)) throw new HttpError(400, `备份文件中 ${t.name} 格式错误`);
    totalRows += rows.length;
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        throw new HttpError(400, `备份文件中 ${t.name} 存在非法记录`);
      }
    }
  }
  if (totalRows > 50000) throw new HttpError(400, '备份文件记录数超过上限（50000）');

  return db.withTransaction(async () => {
    // 先清空当前账号的全部业务数据（逆依赖顺序）
    for (let i = TABLES.length - 1; i >= 0; i--) {
      await db.run(`DELETE FROM ${TABLES[i].name} WHERE user_id = ?`, [uid]);
    }
    const idMaps = {}; // 表名 -> Map(旧 id -> 新 id)
    for (const t of TABLES) {
      const rows = Array.isArray(data[t.name]) ? data[t.name] : [];
      const map = new Map();
      idMaps[t.name] = map;
      for (const row of rows) {
        const cols = [];
        const vals = [];
        for (const rawCol of t.cols) {
          const col = plain(rawCol);
          if (col === 'id') continue; // 重新分配主键
          cols.push(rawCol);
          if (col === 'user_id') {
            vals.push(uid); // 强制归属当前账号
          } else if (t.fk[col]) {
            const target = idMaps[t.fk[col]];
            const oldRef = row[col] == null || row[col] === '' ? null : Number(row[col]);
            vals.push(oldRef != null && target && target.has(oldRef) ? target.get(oldRef) : null);
          } else {
            vals.push(row[col] === undefined ? null : row[col]);
          }
        }
        const res = await db.run(
          `INSERT INTO ${t.name} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
          vals
        );
        if (row.id != null) map.set(Number(row.id), Number(res.id));
      }
    }
    const counts = {};
    for (const t of TABLES) {
      const c = await db.get(`SELECT COUNT(*) AS c FROM ${t.name} WHERE user_id = ?`, [uid]);
      counts[plain(t.name)] = Number(c && c.c) || 0;
    }
    return { restored: true, counts };
  });
}
