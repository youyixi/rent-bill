import { db, dialect } from './db.js';

/* ============================================================
 * RentBill 业务逻辑（所有业务数据按 user_id 隔离）
 * 金额字段统一以“分”为整数存储；读数/用量/电价保留两位小数。
 * ============================================================ */

const pad = (n) => String(n).padStart(2, '0');

export function nowStr(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
export function todayStr(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function monthKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
export function isValidDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}
export function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return todayStr(d);
}
export function diffDays(fromStr, toStr) {
  const a = new Date(fromStr + 'T00:00:00');
  const b = new Date(toStr + 'T00:00:00');
  return Math.round((b - a) / 86400000);
}
/**
 * 判断某个抄录日期是否落在「最近 N 个月」窗口内（默认 1 个月）。
 * 用于生成账单时决定水费来源默认值：近 1 月内抄过水表才默认带出当前记录。
 * - 基准为今天，cutoff = 今天往前推 N 个月；
 * - 仅接受 YYYY-MM-DD（可带时间前缀），无日期/非法日期一律视为「不在近期」；
 * - 未来日期（如误填）也不计入近期。
 */
export function isWithinRecentMonths(dateStr, months = 1, baseDate = null) {
  if (!dateStr) return false;
  const m = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return false;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (isNaN(d.getTime())) return false;
  const base = baseDate ? new Date(baseDate) : new Date();
  const cutoff = new Date(base.getFullYear(), base.getMonth() - Number(months), base.getDate());
  const end = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1);
  return d.getTime() >= cutoff.getTime() && d.getTime() < end.getTime();
}
export function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}
/** 某年某月的起止日期：period='YYYY-MM' */
export function monthRange(period) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(period || ''))) throw new HttpError(400, '账期格式应为 YYYY-MM');
  const [y, m] = period.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return { period_start: `${period}-01`, period_end: `${period}-${pad(last)}` };
}

export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** 识别「同房间同账期收款账单」唯一约束冲突（MySQL 1062 / SQLite UNIQUE） */
function isDuplicateBillError(e) {
  if (!e) return false;
  const code = String(e.code || '');
  return code === 'ER_DUP_ENTRY' || code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT_PRIMARYKEY'
    || (typeof e.errno === 'number' && e.errno === 1062);
}

function uidOf(userId) {
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(401, '未登录或登录已过期，请重新登录');
  return id;
}

/* ---------- 数值解析 ---------- */
function toNum(v, field, { min = -Infinity, max = Infinity, allowEmpty = false, def = null } = {}) {
  if (v === '' || v === null || v === undefined) {
    if (allowEmpty) return def;
    throw new HttpError(400, `${field}不能为空`);
  }
  const n = Number(v);
  if (!Number.isFinite(n)) throw new HttpError(400, `${field}必须为数字`);
  if (n < min) throw new HttpError(400, `${field}不能小于 ${min}`);
  if (n > max) throw new HttpError(400, `${field}不能大于 ${max}`);
  return n;
}
function toCents(v, field, { allowEmpty = true, def = 0, min = 0, max = 99999999999 } = {}) {
  const n = toNum(v, field, { min, max: max / 100, allowEmpty, def: allowEmpty ? def : null });
  return Math.round(n * 100);
}
function nonNegNum(v, field, def = 0) {
  return round2(toNum(v, field, { min: 0, max: 1e7, allowEmpty: true, def }));
}

/** 从文字中解析金额（取最后一个数字）；无数字返回 0 分。备注金额已不参与账单计算，此函数仅保留兼容 */
export function parseRemarkAmountCents(remark) {
  const s = String(remark || '');
  const matches = s.match(/\d+(?:\.\d+)?/g);
  if (!matches || !matches.length) return 0;
  const n = Number(matches[matches.length - 1]);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100);
}

async function getSetting(key, userId = 0, def = '') {
  const row = await db.get('SELECT value FROM rentbill_settings WHERE user_id = ? AND `key` = ?', [Number(userId) || 0, key]);
  return row ? row.value : def;
}
async function setSetting(key, value, userId = 0) {
  const u = Number(userId) || 0;
  const ts = nowStr();
  const v = String(value);
  // UPSERT：原来「先查再插/更」2 次往返合并为 1 次（主键 user_id+key）
  if (dialect === 'mysql') {
    await db.run(
      'INSERT INTO rentbill_settings (user_id, `key`, value, updated_at) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = VALUES(updated_at)',
      [u, key, v, ts]
    );
  } else {
    await db.run(
      'INSERT INTO rentbill_settings (user_id, `key`, value, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, `key`) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      [u, key, v, ts]
    );
  }
  return value;
}

export async function getUserSettings(userId) {
  const uid = uidOf(userId);
  // 一次查询取回全部个人设置（原来 4 次独立 SELECT），减少 MySQL 往返次数。
  const rows = await db.all(
    'SELECT `key`, value FROM rentbill_settings WHERE user_id = ? AND `key` IN (?, ?, ?, ?)',
    [uid, 'default_electricity_price', 'default_water_price', 'global_qr_code_path', 'show_net_profit']
  );
  const m = {};
  for (const r of rows) m[r.key] = r.value;
  const priceRaw = m.default_electricity_price == null ? '1.20' : m.default_electricity_price;
  const waterRaw = m.default_water_price == null ? '5.00' : m.default_water_price;
  const qr = m.global_qr_code_path || '';
  const npRaw = m.show_net_profit == null ? '1' : m.show_net_profit;
  return {
    defaultElectricityPrice: Number(priceRaw) > 0 ? Number(priceRaw) : 1.2,
    defaultWaterPrice: Number(waterRaw) > 0 ? Number(waterRaw) : 5,
    globalQrCodePath: qr,
    showNetProfit: npRaw !== '0',
    placeholderQr: '/uploads/placeholder-qr.png',
  };
}

/** 解析价格优先级：房间 > 房源组(公寓) > 账号默认；前面未设置(空/0)自动使用下一级兜底。
 *  收款码优先级：房源组 > 账号全局。集中到一处，避免各接口口径不一致。 */
function resolvePrice(roomVal, propVal, accountDefault, fallback) {
  if (roomVal != null && Number(roomVal) > 0) return round2(Number(roomVal));
  if (propVal != null && Number(propVal) > 0) return round2(Number(propVal));
  if (accountDefault != null && Number(accountDefault) > 0) return round2(Number(accountDefault));
  return round2(fallback);
}
function resolveQr(propQr, globalQr, fallback = '/uploads/placeholder-qr.png') {
  return propQr || globalQr || fallback;
}

/** 首页「净利润」卡片开关，默认开启 */
export async function updateShowNetProfit(userId, show) {
  const uid = uidOf(userId);
  if (typeof show !== 'boolean') throw new HttpError(400, '参数 show 应为布尔值');
  await setSetting('show_net_profit', show ? '1' : '0', uid);
  return getUserSettings(uid);
}

export async function updateDefaultElectricityPrice(userId, price) {
  const uid = uidOf(userId);
  const p = toNum(price, '默认电价', { min: 0.01, max: 100 });
  await setSetting('default_electricity_price', String(round2(p)), uid);
  return getUserSettings(uid);
}

export async function updateDefaultWaterPrice(userId, price) {
  const uid = uidOf(userId);
  const p = toNum(price, '默认水价', { min: 0.01, max: 100 });
  await setSetting('default_water_price', String(round2(p)), uid);
  return getUserSettings(uid);
}

export async function updateGlobalQr(userId, qrPath) {
  const uid = uidOf(userId);
  await setSetting('global_qr_code_path', String(qrPath || ''), uid);
  return getUserSettings(uid);
}

/* ===================== 公寓 / 房源组 ===================== */
async function getPropertyOwned(propertyId, userId) {
  const p = await db.get('SELECT * FROM rentbill_properties WHERE id = ? AND user_id = ?', [Number(propertyId), userId]);
  if (!p) throw new HttpError(404, '公寓不存在');
  return p;
}

export async function listProperties(userId) {
  const uid = uidOf(userId);
  const rows = await db.all(
    `SELECT p.*,
      (SELECT COUNT(*) FROM rentbill_rooms r WHERE r.property_id = p.id AND r.user_id = p.user_id) AS room_count,
      (SELECT COUNT(*) FROM rentbill_rooms r WHERE r.property_id = p.id AND r.user_id = p.user_id AND IFNULL(r.tenant_name, '') <> '') AS rented_count
     FROM rentbill_properties p WHERE p.user_id = ? ORDER BY p.id ASC`,
    [uid]
  );
  return rows.map((p) => ({
    id: Number(p.id),
    name: p.name,
    address: p.address || '',
    qr_code_path: p.qr_code_path || '',
    default_electricity_price: Number(p.default_electricity_price),
    default_water_price: Number(p.default_water_price || 5),
    room_count: Number(p.room_count),
    rented_count: Number(p.rented_count),
    created_at: p.created_at,
  }));
}

export async function createProperty(userId, { name, address = '', default_electricity_price, default_water_price } = {}) {
  const uid = uidOf(userId);
  const n = String(name || '').trim();
  if (!n) throw new HttpError(400, '公寓/房源组名称不能为空');
  if (n.length > 60) throw new HttpError(400, '名称不能超过 60 个字');
  const settings = await getUserSettings(uid);
  let price = settings.defaultElectricityPrice;
  if (default_electricity_price !== undefined && default_electricity_price !== '' && default_electricity_price !== null) {
    price = round2(toNum(default_electricity_price, '默认电价', { min: 0.01, max: 100 }));
  }
  let waterPrice = settings.defaultWaterPrice;
  if (default_water_price !== undefined && default_water_price !== '' && default_water_price !== null) {
    waterPrice = round2(toNum(default_water_price, '默认水价', { min: 0.01, max: 100 }));
  }
  const ts = nowStr();
  const res = await db.run(
    'INSERT INTO rentbill_properties (user_id, name, address, qr_code_path, default_electricity_price, default_water_price, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [uid, n, String(address || '').trim(), '', price, waterPrice, ts, ts]
  );
  return db.get('SELECT * FROM rentbill_properties WHERE id = ? AND user_id = ?', [res.id, uid]);
}

export async function updateProperty(id, userId, { name, address = '', default_electricity_price, default_water_price } = {}) {
  const uid = uidOf(userId);
  const p = await getPropertyOwned(id, uid);
  const n = String(name == null ? p.name : name).trim();
  if (!n) throw new HttpError(400, '公寓/房源组名称不能为空');
  let price = Number(p.default_electricity_price);
  if (default_electricity_price !== undefined && default_electricity_price !== '' && default_electricity_price !== null) {
    price = round2(toNum(default_electricity_price, '默认电价', { min: 0.01, max: 100 }));
  }
  let waterPrice = Number(p.default_water_price || 5);
  if (default_water_price !== undefined && default_water_price !== '' && default_water_price !== null) {
    waterPrice = round2(toNum(default_water_price, '默认水价', { min: 0.01, max: 100 }));
  }
  await db.run('UPDATE rentbill_properties SET name = ?, address = ?, default_electricity_price = ?, default_water_price = ?, updated_at = ? WHERE id = ? AND user_id = ?', [
    n, String(address == null ? '' : address).trim(), price, waterPrice, nowStr(), id, uid,
  ]);
  return db.get('SELECT * FROM rentbill_properties WHERE id = ? AND user_id = ?', [id, uid]);
}

export async function deleteProperty(id, userId) {
  const uid = uidOf(userId);
  await getPropertyOwned(id, uid);
  return db.withTransaction(async () => {
    const c = await db.get('SELECT COUNT(*) AS c FROM rentbill_rooms WHERE property_id = ? AND user_id = ?', [id, uid]);
    if (Number(c.c) > 0) throw new HttpError(400, `该公寓下还有 ${c.c} 个房间，请先删除或转移房间`);
    await db.run('DELETE FROM rentbill_settings WHERE user_id = ? AND `key` = ?', [uid, `property_qr_${id}`]);
    await db.run('DELETE FROM rentbill_properties WHERE id = ? AND user_id = ?', [id, uid]);
    return { ok: true };
  });
}

export async function updatePropertyQr(id, userId, qrPath) {
  const uid = uidOf(userId);
  await getPropertyOwned(id, uid);
  await db.run('UPDATE rentbill_properties SET qr_code_path = ?, updated_at = ? WHERE id = ? AND user_id = ?', [qrPath, nowStr(), id, uid]);
  return db.get('SELECT * FROM rentbill_properties WHERE id = ? AND user_id = ?', [id, uid]);
}

/* ===================== 房间 ===================== */
function decorateRoom(r, today = todayStr(), settings = null) {
  const rented = !!String(r.tenant_name || '').trim();
  const daysLeft = r.contract_end ? diffDays(today, r.contract_end) : null;
  const expiring = rented && r.contract_end && daysLeft <= 30;
  // 价格优先级：房间 > 房源组(公寓) > 账号默认；均未设置则取兜底值。
  const elecDefault = settings ? settings.defaultElectricityPrice : null;
  const waterDefault = settings ? settings.defaultWaterPrice : null;
  const price = resolvePrice(r.electricity_price, r.prop_price, elecDefault, 1.2);
  const waterPrice = resolvePrice(r.water_price, r.prop_water_price, waterDefault, 5);
  return {
    id: Number(r.id),
    property_id: Number(r.property_id),
    property_name: r.property_name || '',
    full_name: `${r.property_name || ''}${r.room_no}`,
    room_no: r.room_no,
    tenant_name: r.tenant_name || '',
    tenant_phone: r.tenant_phone || '',
    base_rent_cents: Number(r.base_rent_cents || 0),
    electricity_price: price,
    water_price: waterPrice,
    // 房间自身显式设置的单价（NULL 表示跟随公寓/账号默认），供编辑表单区分「显式值」与「兜底值」
    own_electricity_price: r.electricity_price == null ? null : round2(Number(r.electricity_price)),
    own_water_price: r.water_price == null ? null : round2(Number(r.water_price)),
    contract_start: r.contract_start || '',
    contract_end: r.contract_end || '',
    status: rented ? 'rented' : 'vacant',
    status_label: !rented ? '空置' : (expiring ? '即将到期' : '在租'),
    expiring: !!expiring,
    contract_days_left: daysLeft,
    remark: r.remark || '',
    created_at: r.created_at,
  };
}

async function latestReading(roomId, userId) {
  return db.get(
    'SELECT * FROM rentbill_meter_readings WHERE room_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1',
    [roomId, userId]
  );
}

async function latestUnusedReading(roomId, userId) {
  return db.get(
    `SELECT * FROM rentbill_meter_readings
     WHERE room_id = ? AND user_id = ?
       AND id NOT IN (SELECT reading_id FROM rentbill_bills WHERE user_id = ? AND reading_id IS NOT NULL)
     ORDER BY id DESC LIMIT 1`,
    [roomId, userId, userId]
  );
}

async function latestUnusedWaterReading(roomId, userId) {
  return db.get(
    `SELECT * FROM rentbill_water_readings
     WHERE room_id = ? AND user_id = ?
       AND id NOT IN (SELECT water_reading_id FROM rentbill_bills WHERE user_id = ? AND water_reading_id IS NOT NULL)
     ORDER BY id DESC LIMIT 1`,
    [roomId, userId, userId]
  );
}

export async function listRooms(userId, { property_id, filter = 'all', q = '' } = {}) {
  const uid = uidOf(userId);
  const params = [uid];
  let where = 'WHERE r.user_id = ?';
  const pid = Number(property_id) || 0;
  if (pid > 0) { where += ' AND r.property_id = ?'; params.push(pid); }
  const kw = String(q || '').trim();
  if (kw) {
    where += " AND (r.room_no LIKE ? OR IFNULL(r.tenant_name,'') LIKE ? OR IFNULL(r.tenant_phone,'') LIKE ?)";
    params.push(`%${kw}%`, `%${kw}%`, `%${kw}%`);
  }
  // 单条 SQL 带出：房间 + 公寓默认 + 最近电表/水表/收款账单。
  // 原来每个房间 3 次独立查询（N+1，30 间房 = 90+ 次 MySQL 往返），现在一次查询完成。
  const rows = await db.all(
    `SELECT r.*, p.name AS property_name, p.default_electricity_price AS prop_price, p.default_water_price AS prop_water_price,
       el.id AS el_id, el.previous_reading AS el_prev, el.current_reading AS el_cur, el.\`usage\` AS el_usage,
       el.electricity_price AS el_price, el.reading_date AS el_date, el.period_start AS el_ps, el.period_end AS el_pe,
       wl.id AS wl_id, wl.previous_reading AS wl_prev, wl.current_reading AS wl_cur,
       wl.reading_date AS wl_date, wl.period_start AS wl_ps, wl.period_end AS wl_pe,
       lb.id AS lb_id, lb.period_start AS lb_ps, lb.period_end AS lb_pe,
       lb.total_amount_cents AS lb_total, lb.status AS lb_status
     FROM rentbill_rooms r JOIN rentbill_properties p ON p.id = r.property_id AND p.user_id = r.user_id
     LEFT JOIN rentbill_meter_readings el ON el.id = (
       SELECT e.id FROM rentbill_meter_readings e WHERE e.room_id = r.id AND e.user_id = r.user_id ORDER BY e.id DESC LIMIT 1)
     LEFT JOIN rentbill_water_readings wl ON wl.id = (
       SELECT w.id FROM rentbill_water_readings w WHERE w.room_id = r.id AND w.user_id = r.user_id ORDER BY w.id DESC LIMIT 1)
     LEFT JOIN rentbill_bills lb ON lb.id = (
       SELECT b.id FROM rentbill_bills b WHERE b.room_id = r.id AND b.user_id = r.user_id AND b.bill_type = 'receivable'
       ORDER BY b.period_start DESC, b.id DESC LIMIT 1)
     ${where} ORDER BY r.property_id ASC, r.room_no ASC, r.id ASC`,
    params
  );
  const today = todayStr();
  const settings = await getUserSettings(uid);
  let list = rows.map((r) => {
    const item = decorateRoom(r, today, settings);
    item.latest_reading = r.el_id != null ? {
      id: Number(r.el_id), previous_reading: Number(r.el_prev), current_reading: Number(r.el_cur),
      usage: Number(r.el_usage), electricity_price: Number(r.el_price), reading_date: r.el_date,
      period_start: r.el_ps, period_end: r.el_pe,
    } : null;
    item.latest_water = r.wl_id != null ? {
      id: Number(r.wl_id), previous_reading: Number(r.wl_prev), current_reading: Number(r.wl_cur),
      reading_date: r.wl_date, period_start: r.wl_ps, period_end: r.wl_pe,
    } : null;
    item.latest_bill = r.lb_id != null ? {
      id: Number(r.lb_id), period_start: r.lb_ps, period_end: r.lb_pe,
      total_amount_cents: Number(r.lb_total), status: r.lb_status,
    } : null;
    return item;
  });
  if (filter === 'rented') list = list.filter((x) => x.status === 'rented');
  else if (filter === 'vacant') list = list.filter((x) => x.status === 'vacant');
  else if (filter === 'expiring') list = list.filter((x) => x.expiring);
  return list;
}

async function validateRoomInput(data, uid, existing = null) {
  const current = existing || {};
  const propertyId = Number(data.property_id != null ? data.property_id : current.property_id);
  if (!propertyId) throw new HttpError(400, '请选择所属公寓');
  const prop = await getPropertyOwned(propertyId, uid);

  const roomNo = String(data.room_no != null ? data.room_no : (current.room_no || '')).trim();
  if (!roomNo) throw new HttpError(400, '房号不能为空');
  if (roomNo.length > 20) throw new HttpError(400, '房号不能超过 20 个字');

  const dupWhere = existing
    ? 'SELECT id FROM rentbill_rooms WHERE user_id = ? AND property_id = ? AND room_no = ? AND id <> ?'
    : 'SELECT id FROM rentbill_rooms WHERE user_id = ? AND property_id = ? AND room_no = ?';
  const dupParams = existing ? [uid, propertyId, roomNo, existing.id] : [uid, propertyId, roomNo];
  const dup = await db.get(dupWhere, dupParams);
  if (dup) throw new HttpError(409, `该公寓下已存在房号「${roomNo}」`);

  const tenantName = String(data.tenant_name != null ? data.tenant_name : (current.tenant_name || '')).trim();
  const tenantPhone = String(data.tenant_phone != null ? data.tenant_phone : (current.tenant_phone || '')).trim();

  let baseRentCents = Number(current.base_rent_cents || 0);
  if (data.base_rent !== undefined) baseRentCents = toCents(data.base_rent, '月租金', { allowEmpty: true, def: 0 });

  let elecPrice = current.electricity_price != null ? Number(current.electricity_price) : null;
  if (data.electricity_price !== undefined) {
    if (data.electricity_price === '' || data.electricity_price === null) elecPrice = null;
    else elecPrice = round2(toNum(data.electricity_price, '电价', { min: 0.01, max: 100 }));
  }

  let waterPrice = current.water_price != null ? Number(current.water_price) : null;
  if (data.water_price !== undefined) {
    if (data.water_price === '' || data.water_price === null) waterPrice = null;
    else waterPrice = round2(toNum(data.water_price, '水价', { min: 0.01, max: 100 }));
  }

  const start = String(data.contract_start != null ? data.contract_start : (current.contract_start || '')).trim();
  const end = String(data.contract_end != null ? data.contract_end : (current.contract_end || '')).trim();
  if (start && !isValidDate(start)) throw new HttpError(400, '合同开始日期格式应为 YYYY-MM-DD');
  if (end && !isValidDate(end)) throw new HttpError(400, '合同结束日期格式应为 YYYY-MM-DD');
  if (start && end && start > end) throw new HttpError(400, '合同结束日期不能早于开始日期');

  return {
    propertyId, prop, roomNo, tenantName, tenantPhone, baseRentCents,
    elecPrice, waterPrice, start, end, status: tenantName ? 'rented' : 'vacant',
  };
}

export async function createRoom(userId, data = {}) {
  const uid = uidOf(userId);
  const v = await validateRoomInput(data, uid, null);
  const ts = nowStr();
  const res = await db.run(
    'INSERT INTO rentbill_rooms (user_id, property_id, room_no, tenant_name, tenant_phone, base_rent_cents, electricity_price, water_price, contract_start, contract_end, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [uid, v.propertyId, v.roomNo, v.tenantName, v.tenantPhone, v.baseRentCents, v.elecPrice, v.waterPrice, v.start, v.end, v.status, ts, ts]
  );
  return getRoomRow(res.id, uid);
}

async function getRoomRow(id, uid) {
  const r = await db.get(
    `SELECT r.*, p.name AS property_name, p.default_electricity_price AS prop_price, p.default_water_price AS prop_water_price
     FROM rentbill_rooms r JOIN rentbill_properties p ON p.id = r.property_id AND p.user_id = r.user_id
     WHERE r.id = ? AND r.user_id = ?`, [id, uid]
  );
  if (!r) throw new HttpError(404, '房间不存在');
  return r;
}

export async function updateRoom(id, userId, data = {}) {
  const uid = uidOf(userId);
  const existing = await getRoomRow(id, uid);
  const v = await validateRoomInput(data, uid, existing);
  await db.run(
    'UPDATE rentbill_rooms SET property_id = ?, room_no = ?, tenant_name = ?, tenant_phone = ?, base_rent_cents = ?, electricity_price = ?, water_price = ?, contract_start = ?, contract_end = ?, status = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    [v.propertyId, v.roomNo, v.tenantName, v.tenantPhone, v.baseRentCents, v.elecPrice, v.waterPrice, v.start, v.end, v.status, nowStr(), id, uid]
  );
  return getRoomRow(id, uid);
}

export async function deleteRoom(id, userId) {
  const uid = uidOf(userId);
  await getRoomRow(id, uid);
  return db.withTransaction(async () => {
    const bills = await db.all('SELECT id FROM rentbill_bills WHERE room_id = ? AND user_id = ?', [id, uid]);
    const billIds = bills.map((b) => Number(b.id));
    // 批量删除明细与流水（原来逐账单 2N 次 DELETE，合并为 2 次）
    if (billIds.length) {
      const ph = billIds.map(() => '?').join(',');
      await db.run(`DELETE FROM rentbill_bill_items WHERE bill_id IN (${ph}) AND user_id = ?`, [...billIds, uid]);
      await db.run(`DELETE FROM rentbill_transactions WHERE bill_id IN (${ph}) AND user_id = ?`, [...billIds, uid]);
    }
    await db.run('DELETE FROM rentbill_bills WHERE room_id = ? AND user_id = ?', [id, uid]);
    await db.run('DELETE FROM rentbill_meter_readings WHERE room_id = ? AND user_id = ?', [id, uid]);
    await db.run('DELETE FROM rentbill_water_readings WHERE room_id = ? AND user_id = ?', [id, uid]);
    await db.run('UPDATE rentbill_transactions SET room_id = NULL WHERE room_id = ? AND user_id = ?', [id, uid]);
    await db.run('DELETE FROM rentbill_rooms WHERE id = ? AND user_id = ?', [id, uid]);
    return { ok: true };
  });
}

/**
 * 退租结算：登记期末电/水表读数 -> 生成一张结算收款账单 -> 房间转为空置并清空租客与合同。
 * 读数留空表示本次不抄表（对应费用按 0 计），填写后复用首笔底数规则：首笔仍记为入住底数。
 */
export async function checkoutRoom(roomId, userId, body = {}) {
  const uid = uidOf(userId);
  const room = await getRoomRow(Number(roomId), uid);
  if (!String(room.tenant_name || '').trim()) throw new HttpError(400, '该房间当前为空置，无需退租结算');
  return db.withTransaction(() => checkoutRoomInner(room, uid, body));
}

async function checkoutRoomInner(room, uid, body = {}) {

  const today = todayStr();
  const periodEnd = body.period_end || today;
  const periodStart = body.period_start || (periodEnd.slice(0, 7) + '-01');
  if (!isValidDate(periodStart) || !isValidDate(periodEnd)) throw new HttpError(400, '结算账期日期格式应为 YYYY-MM-DD');
  if (periodStart > periodEnd) throw new HttpError(400, '结算账期结束日期不能早于开始日期');
  const due = body.due_date || periodEnd;
  if (!isValidDate(due)) throw new HttpError(400, '交租日格式应为 YYYY-MM-DD');

  const has = (v) => v !== undefined && v !== null && v !== '';
  let readingId = null;
  if (has(body.electricity_current)) {
    const reading = await insertReading(room, uid, {
      current_reading: body.electricity_current,
      reading_date: body.electricity_reading_date || today,
      period_start: periodStart,
      period_end: periodEnd,
      electricity_price: has(body.electricity_price) ? body.electricity_price : undefined,
    });
    readingId = reading.id;
  }
  let waterReadingId = null;
  if (has(body.water_current)) {
    const wr = await insertWaterReading(room, uid, {
      current_reading: body.water_current,
      reading_date: body.water_reading_date || today,
      period_start: body.water_period_start || periodStart,
      period_end: body.water_period_end || periodEnd,
      water_price: has(body.water_price) ? body.water_price : undefined,
      note: '退租结算',
    });
    waterReadingId = wr.id;
  }

  const rentAmount = has(body.rent_amount) ? body.rent_amount : round2(Number(room.base_rent_cents || 0) / 100);
  const userRemark = String(body.remark || '').trim();
  const bill = await createBill(uid, {
    property_id: room.property_id,
    room_id: room.id,
    bill_type: 'receivable',
    period_start: periodStart,
    period_end: periodEnd,
    due_date: due,
    source: 'manual',
    rent_amount: rentAmount,
    rent_discount: has(body.rent_discount) ? body.rent_discount : 0,
    electricity_usage: has(body.electricity_usage) ? body.electricity_usage : undefined,
    electricity_price: has(body.electricity_price) ? body.electricity_price : undefined,
    water_usage: has(body.water_usage) ? body.water_usage : undefined,
    water_price: has(body.water_price) ? body.water_price : undefined,
    other_items: Array.isArray(body.other_items) ? body.other_items : [],
    remark: (userRemark ? userRemark + '；' : '') + '退租结算',
    reading_id: readingId,
    water_reading_id: waterReadingId,
  });

  await db.run(
    "UPDATE rentbill_rooms SET tenant_name = '', tenant_phone = '', contract_start = '', contract_end = '', status = 'vacant', updated_at = ? WHERE id = ? AND user_id = ?",
    [nowStr(), room.id, uid]
  );
  return { bill, room: decorateRoom(await getRoomRow(room.id, uid)) };
}

function decorateBillRow(b, today = todayStr()) {
  const paid = b.status === 'paid';
  const receivable = b.bill_type === 'receivable';
  const days = b.due_date ? diffDays(today, b.due_date) : 0;
  let due_text = '';
  if (paid) due_text = '';
  else if (days > 0) due_text = `${days}天后到期`;
  else if (days === 0) due_text = '今天到期';
  else due_text = `已逾期 ${-days} 天`;
  const overdue = !paid && days < 0;
  return {
    id: Number(b.id),
    property_id: Number(b.property_id),
    property_name: b.property_name || '',
    room_id: b.room_id ? Number(b.room_id) : null,
    room_no: b.room_no || '',
    tenant_name: b.tenant_name || '',
    full_name: `${b.property_name || ''}${b.room_no || ''}`,
    bill_type: b.bill_type,
    period_start: b.period_start,
    period_end: b.period_end,
    due_date: b.due_date,
    days_left: days,
    due_text,
    overdue,
    rent_amount_cents: Number(b.rent_amount_cents || 0),
    rent_discount_cents: Number(b.rent_discount_cents || 0),
    actual_rent_cents: Number(b.rent_amount_cents || 0) - Number(b.rent_discount_cents || 0),
    electricity_usage: Number(b.electricity_usage || 0),
    electricity_price: Number(b.electricity_price || 0),
    electricity_amount_cents: Number(b.electricity_amount_cents || 0),
    other_fee_cents: Number(b.other_fee_cents || 0),
    previous_reading: b.previous_reading == null ? null : Number(b.previous_reading),
    current_reading: b.current_reading == null ? null : Number(b.current_reading),
    reading_period_start: b.reading_period_start || '',
    reading_period_end: b.reading_period_end || '',
    reading_id: b.reading_id ? Number(b.reading_id) : null,
    water_usage: Number(b.water_usage || 0),
    water_price: Number(b.water_price || 0),
    water_amount_cents: Number(b.water_amount_cents || 0),
    water_previous_reading: b.water_previous_reading == null ? null : Number(b.water_previous_reading),
    water_current_reading: b.water_current_reading == null ? null : Number(b.water_current_reading),
    water_period_start: b.water_period_start || '',
    water_period_end: b.water_period_end || '',
    water_reading_id: b.water_reading_id ? Number(b.water_reading_id) : null,
    remark: b.remark || '',
    remark_amount_cents: Number(b.remark_amount_cents || 0),
    remark_in_total: !!Number(b.remark_in_total || 0),
    total_amount_cents: Number(b.total_amount_cents || 0),
    status: b.status,
    status_label: paid ? (receivable ? '已收' : '已付') : (overdue ? '逾期' : (receivable ? '待收' : '待付')),
    paid_at: b.paid_at || null,
    source: b.source || 'manual',
    source_label: b.source === 'meter' ? '抄表生成' : b.source === 'batch' ? '批量生成' : '手动新增',
    created_at: b.created_at,
  };
}

export async function getRoomDetail(id, userId) {
  const uid = uidOf(userId);
  const roomId = Number(id);
  // 一条 SQL 带出房间 + 公寓默认 + 最近电表/未用电表/未用水表；原 3 次独立查询合并。
  const row = await db.get(
    `SELECT r.*, p.id AS prop_id, p.name AS property_name, p.address AS prop_address, p.qr_code_path AS prop_qr,
       p.default_electricity_price AS prop_price, p.default_water_price AS prop_water_price,
       lr.id AS lr_id, lr.previous_reading AS lr_prev, lr.current_reading AS lr_cur, lr.\`usage\` AS lr_usage,
       lr.electricity_price AS lr_price, lr.reading_date AS lr_date, lr.period_start AS lr_ps, lr.period_end AS lr_pe,
       ur.id AS ur_id, ur.previous_reading AS ur_prev, ur.current_reading AS ur_cur, ur.\`usage\` AS ur_usage,
       ur.electricity_price AS ur_price, ur.reading_date AS ur_date, ur.period_start AS ur_ps, ur.period_end AS ur_pe,
       uw.id AS uw_id, uw.previous_reading AS uw_prev, uw.current_reading AS uw_cur,
       uw.water_price AS uw_price, uw.reading_date AS uw_date, uw.period_start AS uw_ps, uw.period_end AS uw_pe,
       wl.id AS wl_id, wl.current_reading AS wl_cur, wl.reading_date AS wl_date
     FROM rentbill_rooms r JOIN rentbill_properties p ON p.id = r.property_id AND p.user_id = r.user_id
     LEFT JOIN rentbill_meter_readings lr ON lr.id = (
       SELECT e.id FROM rentbill_meter_readings e WHERE e.room_id = r.id AND e.user_id = r.user_id ORDER BY e.id DESC LIMIT 1)
     LEFT JOIN rentbill_meter_readings ur ON ur.id = (
       SELECT e.id FROM rentbill_meter_readings e WHERE e.room_id = r.id AND e.user_id = r.user_id
       AND e.id NOT IN (SELECT b.reading_id FROM rentbill_bills b WHERE b.user_id = r.user_id AND b.reading_id IS NOT NULL)
       ORDER BY e.id DESC LIMIT 1)
     LEFT JOIN rentbill_water_readings uw ON uw.id = (
       SELECT w.id FROM rentbill_water_readings w WHERE w.room_id = r.id AND w.user_id = r.user_id
       AND w.id NOT IN (SELECT b.water_reading_id FROM rentbill_bills b WHERE b.user_id = r.user_id AND b.water_reading_id IS NOT NULL)
       ORDER BY w.id DESC LIMIT 1)
     LEFT JOIN rentbill_water_readings wl ON wl.id = (
       SELECT w.id FROM rentbill_water_readings w WHERE w.room_id = r.id AND w.user_id = r.user_id ORDER BY w.id DESC LIMIT 1)
     WHERE r.id = ? AND r.user_id = ?`, [roomId, uid]
  );
  if (!row) throw new HttpError(404, '房间不存在');
  const settings = await getUserSettings(uid);
  const room = decorateRoom(row, todayStr(), settings);
  const readings = await db.all(
    'SELECT * FROM rentbill_meter_readings WHERE room_id = ? AND user_id = ? ORDER BY id DESC LIMIT 24',
    [roomId, uid]
  );
  const billRows = await db.all(
    `SELECT b.*, p.name AS property_name, r.room_no, r.tenant_name
     FROM rentbill_bills b
     JOIN rentbill_properties p ON p.id = b.property_id AND p.user_id = b.user_id
     LEFT JOIN rentbill_rooms r ON r.id = b.room_id AND r.user_id = b.user_id
     WHERE b.room_id = ? AND b.user_id = ? ORDER BY b.period_start DESC, b.id DESC`, [roomId, uid]
  );
  const bills = billRows.map((b) => decorateBillRow(b));
  // reading_id -> 出账账单：已出账的电费回填账单实际金额与电价；未出账按公寓默认价估算
  const billByReading = new Map();
  for (const b of billRows) {
    if (b.reading_id != null) billByReading.set(Number(b.reading_id), b);
  }
  const estimateElecPrice = Number(row.prop_price) > 0 ? Number(row.prop_price)
    : (Number(settings.defaultElectricityPrice) > 0 ? Number(settings.defaultElectricityPrice) : 1.2);
  const unusedWaterPrice = row.uw_id != null
    ? (Number(row.uw_price) > 0 ? round2(Number(row.uw_price)) : room.water_price)
    : null;
  return {
    room,
    property: {
      id: Number(row.prop_id), name: row.property_name, address: row.prop_address || '',
      qr_code_path: row.prop_qr || '', default_electricity_price: Number(row.prop_price),
      default_water_price: Number(row.prop_water_price || 5),
    },
    latest_reading: row.lr_id != null ? {
      id: Number(row.lr_id), previous_reading: Number(row.lr_prev), current_reading: Number(row.lr_cur),
      usage: Number(row.lr_usage), electricity_price: Number(row.lr_price), reading_date: row.lr_date,
      period_start: row.lr_ps, period_end: row.lr_pe,
    } : null,
    unused_reading: row.ur_id != null ? {
      id: Number(row.ur_id), previous_reading: Number(row.ur_prev), current_reading: Number(row.ur_cur),
      usage: Number(row.ur_usage), electricity_price: Number(row.ur_price), reading_date: row.ur_date,
      period_start: row.ur_ps, period_end: row.ur_pe,
    } : null,
    unused_water_reading: row.uw_id != null ? {
      id: Number(row.uw_id), previous_reading: Number(row.uw_prev), current_reading: Number(row.uw_cur),
      usage: round2(Number(row.uw_cur) - Number(row.uw_prev)),
      water_price: unusedWaterPrice,
      period_start: row.uw_ps || '', period_end: row.uw_pe || '',
      reading_date: row.uw_date,
      // 是否在「近 1 月」内抄录：生成账单据此决定水费来源默认值
      is_recent: isWithinRecentMonths(row.uw_date),
    } : null,
    // 最近一次水表读数（不论是否已出账），供单房抄表显示「水表上期」
    latest_water: row.wl_id != null ? {
      id: Number(row.wl_id), current_reading: Number(row.wl_cur), reading_date: row.wl_date,
    } : null,
    readings: readings.map((x) => {
      const billed = billByReading.get(Number(x.id));
      const isBilled = !!billed;
      // 已出账：回填账单实际电费与实际电价；未出账：按公寓默认价估算（仅作参考）
      const effPrice = isBilled ? Number(billed.electricity_price) : estimateElecPrice;
      const amountCents = isBilled
        ? Number(billed.electricity_amount_cents || 0)
        : Math.round(Number(x.usage) * effPrice * 100);
      return {
        id: Number(x.id), period_start: x.period_start, period_end: x.period_end,
        previous_reading: Number(x.previous_reading), current_reading: Number(x.current_reading),
        usage: Number(x.usage), electricity_price: Number(x.electricity_price), reading_date: x.reading_date,
        amount_cents: amountCents,
        billed: isBilled,
        effective_price: effPrice,
      };
    }),
    bills,
    current_bill: bills[0] || null,
    default_electricity_price: settings.defaultElectricityPrice,
    default_water_price: settings.defaultWaterPrice,
  };
}

/* ===================== 抄表 ===================== */
/**
 * 由房间 + 上期记录 + 本期数据，纯计算一条电表抄表的入库值（不访问数据库）。
 * 单条与批量入口共用，保证「首笔为入住底数、第二笔起按差值计费」逻辑完全一致。
 */
function computeMeterReadingValues(uid, room, last, data, ts) {
  const current = round2(toNum(data.current_reading, '本期读数', { min: 0, max: 1e7 }));
  const isFirst = !last;
  let prev, usage;
  if (isFirst) {
    prev = current;
    usage = 0;
  } else {
    if (data.previous_reading !== undefined && data.previous_reading !== null && data.previous_reading !== '') {
      prev = round2(toNum(data.previous_reading, '上期读数', { min: 0, max: 1e7 }));
    } else {
      prev = round2(Number(last.current_reading));
    }
    usage = round2(current - prev);
    if (usage < 0) {
      throw new HttpError(400, `本期读数（${current}）小于上期读数（${prev}），请核对后再保存`);
    }
  }
  let price = Number(room.electricity_price) > 0 ? Number(room.electricity_price) : Number(room.prop_price || 1.2);
  if (data.electricity_price !== undefined && data.electricity_price !== '' && data.electricity_price !== null) {
    price = round2(toNum(data.electricity_price, '电价', { min: 0.01, max: 100 }));
  }
  const readingDate = data.reading_date || todayStr();
  if (!isValidDate(readingDate)) throw new HttpError(400, '抄表日期格式应为 YYYY-MM-DD');
  let periodEnd = data.period_end || readingDate;
  if (!isValidDate(periodEnd)) throw new HttpError(400, '抄表区间结束日期格式应为 YYYY-MM-DD');
  let periodStart = data.period_start;
  if (!periodStart) {
    periodStart = last && last.period_end ? addDays(last.period_end, 1) : addDays(periodEnd, -29);
  }
  if (!isValidDate(periodStart)) throw new HttpError(400, '抄表区间开始日期格式应为 YYYY-MM-DD');
  if (periodStart > periodEnd) throw new HttpError(400, '抄表区间开始日期不能晚于结束日期');
  return {
    params: [uid, room.property_id, room.id, periodStart, periodEnd, prev, current, usage, price, readingDate, ts],
    meta: { room, prev, current, usage, price, readingDate, periodStart, periodEnd },
  };
}

function meterReadingOut(row, meta) {
  const room = meta.room;
  return {
    id: Number(row.id), room_id: Number(row.room_id), room_no: room.room_no, full_name: `${room.property_name || ''}${room.room_no}`,
    period_start: row.period_start, period_end: row.period_end,
    previous_reading: Number(row.previous_reading), current_reading: Number(row.current_reading),
    usage: Number(row.usage), electricity_price: Number(row.electricity_price), reading_date: row.reading_date,
    amount_cents: Math.round(Number(row.usage) * Number(row.electricity_price) * 100),
  };
}

async function insertReading(room, userId, data = {}) {
  const uid = uidOf(userId);
  const last = await latestReading(room.id, uid);
  const { params } = computeMeterReadingValues(uid, room, last, data, nowStr());
  const res = await db.run(
    `INSERT INTO rentbill_meter_readings (user_id, property_id, room_id, period_start, period_end, previous_reading, current_reading, \`usage\`, electricity_price, reading_date, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, params
  );
  const row = await db.get('SELECT * FROM rentbill_meter_readings WHERE id = ? AND user_id = ?', [res.id, uid]);
  return meterReadingOut(row, { room });
}

export async function addReading(roomId, userId, data = {}) {
  const uid = uidOf(userId);
  const room = await getRoomRow(roomId, uid);
  return insertReading(room, uid, data);
}

/** 多条 INSERT 占位符：MySQL / SQLite 均支持 (...) , (...) 形式 */
function multiValues(rows, cols) {
  const one = `(${cols.map(() => '?').join(',')})`;
  return rows.map(() => one).join(',');
}

/** 多行 INSERT 后返回的自增 id 起始值：MySQL 返回首条 id，SQLite 返回末条 rowid */
function firstInsertId(res, count) {
  const id = Number(res && res.id) || 0;
  return dialect === 'mysql' ? id : id - (count - 1);
}

/** 批量回查：按 id 一次性取回，保持与单条返回顺序一致 */
async function rowsByIds(table, ids, uid) {
  if (!ids.length) return new Map();
  const ph = ids.map(() => '?').join(',');
  const rows = await db.all(`SELECT * FROM ${table} WHERE user_id = ? AND id IN (${ph})`, [uid, ...ids]);
  const map = new Map();
  for (const r of rows) map.set(Number(r.id), r);
  return map;
}

/** 批量保存抄表：items=[{room_id, current_reading, reading_date?, period_start?, period_end?}]
 *  3 条 SQL 完成（房间 + 上期读数 + 一条多行 INSERT + 一次回查），与房间数无关。 */
export async function addReadingsBatch(userId, { items = [] } = {}) {
  const uid = uidOf(userId);
  if (!Array.isArray(items) || !items.length) throw new HttpError(400, '没有可保存的抄表记录');
  const roomIds = [...new Set(items.map((it) => Number(it.room_id)))];
  const ph = roomIds.map(() => '?').join(',');
  const rooms = await db.all(
    `SELECT r.*, p.name AS property_name, p.default_electricity_price AS prop_price, p.default_water_price AS prop_water_price
     FROM rentbill_rooms r JOIN rentbill_properties p ON p.id = r.property_id AND p.user_id = r.user_id
     WHERE r.user_id = ? AND r.id IN (${ph})`, [uid, ...roomIds]
  );
  const roomMap = new Map(rooms.map((r) => [Number(r.id), r]));
  for (const id of roomIds) if (!roomMap.has(id)) throw new HttpError(404, '房间不存在');
  const latestRows = await db.all(
    `SELECT * FROM rentbill_meter_readings WHERE user_id = ? AND room_id IN (${ph}) ORDER BY id ASC`, [uid, ...roomIds]
  );
  const lastMap = new Map();
  for (const r of latestRows) lastMap.set(Number(r.room_id), r); // id ASC，最后一条即最新
  const ts = nowStr();
  const computed = items.map((it) => {
    const room = roomMap.get(Number(it.room_id));
    const last = lastMap.get(Number(it.room_id));
    const cur = round2(toNum(it.current_reading, `房号 ${room.room_no} 的本期读数`, { min: 0, max: 1e7 }));
    if (last && cur < round2(Number(last.current_reading))) {
      throw new HttpError(400, `房号 ${room.room_no} 的本期读数（${cur}）小于上期读数（${round2(Number(last.current_reading))}），请核对`);
    }
    const { params, meta } = computeMeterReadingValues(uid, room, last, it, ts);
    return { params, meta };
  });
  const cols = ['user_id','property_id','room_id','period_start','period_end','previous_reading','current_reading','`usage`','electricity_price','reading_date','created_at'];
  const flat = computed.flatMap((c) => c.params);
  const res = await db.run(
    `INSERT INTO rentbill_meter_readings (${cols.join(',')}) VALUES ${multiValues(computed, cols)}`, flat
  );
  // 自增连续：MySQL 返回首条 id、SQLite 返回末条 rowid，统一换算为起始 id 后一次回查
  const firstId = firstInsertId(res, computed.length);
  const ids = computed.map((_, i) => firstId + i);
  const rowMap = await rowsByIds('rentbill_meter_readings', ids, uid);
  return computed.map((c, i) => {
    const row = rowMap.get(ids[i]);
    return row ? meterReadingOut(row, c.meta) : null;
  }).filter(Boolean);
}

/* ===================== 账单 ===================== */
function computeBill(raw, reading, waterReading) {
  const billType = raw.bill_type === 'payable' ? 'payable' : 'receivable';
  const rentCents = toCents(raw.rent_amount, '标准房租', { allowEmpty: true, def: 0 });
  const discountCents = toCents(raw.rent_discount, '减免金额', { allowEmpty: true, def: 0 });
  if (discountCents > rentCents) throw new HttpError(400, '减免金额不能大于标准房租');

  let usage = 0, price = 0, prev = null, cur = null, rps = '', rpe = '', readingId = null;
  if (reading) {
    usage = round2(Number(reading.usage));
    // 电价在出账时确定：显式传入的 electricity_price 覆盖抄表时记录的快照价；未传则沿用抄表价
    price = round2(Number(reading.electricity_price));
    if (raw.electricity_price !== undefined && raw.electricity_price !== '' && raw.electricity_price !== null) {
      price = round2(toNum(raw.electricity_price, '电价', { min: 0, max: 100 }));
    }
    prev = round2(Number(reading.previous_reading));
    cur = round2(Number(reading.current_reading));
    rps = reading.period_start; rpe = reading.period_end; readingId = Number(reading.id);
  } else {
    if (raw.previous_reading !== undefined && raw.previous_reading !== '' && raw.previous_reading !== null) prev = round2(toNum(raw.previous_reading, '上期读数', { min: 0 }));
    if (raw.current_reading !== undefined && raw.current_reading !== '' && raw.current_reading !== null) cur = round2(toNum(raw.current_reading, '本期读数', { min: 0 }));
    if (raw.electricity_usage !== undefined && raw.electricity_usage !== '' && raw.electricity_usage !== null) {
      usage = round2(toNum(raw.electricity_usage, '用电量', { min: 0 }));
    } else if (prev != null && cur != null) {
      usage = round2(cur - prev);
      if (usage < 0) throw new HttpError(400, '本期读数小于上期读数，请核对');
    }
    if (raw.electricity_price !== undefined && raw.electricity_price !== '' && raw.electricity_price !== null) {
      price = round2(toNum(raw.electricity_price, '电价', { min: 0, max: 100 }));
    }
    rps = raw.reading_period_start || ''; rpe = raw.reading_period_end || '';
  }
  const elecCents = Math.round(usage * price * 100);

  // ---- 水费（与电费对称：用量 × 单价，可关联水表记录或手填，账期独立） ----
  let waterUsage = 0, waterPrice = 0, waterPrev = null, waterCur = null,
    waterRps = '', waterRpe = '', waterReadingId = null;
  if (waterReading) {
    const wr = waterReading;
    waterUsage = round2(Number(wr.usage));
    waterPrev = round2(Number(wr.previous_reading));
    waterCur = round2(Number(wr.current_reading));
    waterRps = wr.period_start || ''; waterRpe = wr.period_end || '';
    waterReadingId = Number(wr.id);
    // 水表单价优先取账单传入，其次取水表记录保存时的单价
    if (raw.water_price !== undefined && raw.water_price !== '' && raw.water_price !== null) {
      waterPrice = round2(toNum(raw.water_price, '水价', { min: 0, max: 100 }));
    } else {
      waterPrice = round2(Number(wr.water_price || 0));
    }
  } else {
    if (raw.water_previous_reading !== undefined && raw.water_previous_reading !== '' && raw.water_previous_reading !== null) waterPrev = round2(toNum(raw.water_previous_reading, '水上期读数', { min: 0 }));
    if (raw.water_current_reading !== undefined && raw.water_current_reading !== '' && raw.water_current_reading !== null) waterCur = round2(toNum(raw.water_current_reading, '水本期读数', { min: 0 }));
    if (raw.water_usage !== undefined && raw.water_usage !== '' && raw.water_usage !== null) {
      waterUsage = round2(toNum(raw.water_usage, '用水量', { min: 0 }));
    } else if (waterPrev != null && waterCur != null) {
      waterUsage = round2(waterCur - waterPrev);
      if (waterUsage < 0) throw new HttpError(400, '水表本期读数小于上期读数，请核对');
    }
    if (raw.water_price !== undefined && raw.water_price !== '' && raw.water_price !== null) {
      waterPrice = round2(toNum(raw.water_price, '水价', { min: 0, max: 100 }));
    }
    waterRps = raw.water_period_start || ''; waterRpe = raw.water_period_end || '';
  }
  const waterCents = Math.round(waterUsage * waterPrice * 100);

  const itemsIn = Array.isArray(raw.other_items) ? raw.other_items : [];
  const items = [];
  for (const it of itemsIn) {
    const name = String((it && it.item_name) || '').trim();
    // 其他费用可为负：正数=追加，负数=减免（如 -20 表示减免 20 元）
    const amt = toCents(it && it.amount, '其他费用金额', { allowEmpty: true, def: 0, min: -99999999999 });
    if (!name && amt === 0) continue;
    if (!name) throw new HttpError(400, '其他费用需填写名称');
    items.push({ item_name: name.slice(0, 30), amount_cents: amt, note: String((it && it.note) || '').trim().slice(0, 120) });
  }
  const otherCents = items.reduce((s, x) => s + x.amount_cents, 0);
  const remark = String(raw.remark == null ? '' : raw.remark).trim().slice(0, 300);
  // 备注仅作为文字说明，不参与金额计算（兼容字段保留但恒为 0 / 不计入）
  const remarkAmt = 0;
  const remarkInTotal = 0;
  const totalCents = rentCents - discountCents + elecCents + waterCents + otherCents;
  if (totalCents < 0) throw new HttpError(400, '账单总计不能为负数');
  return {
    billType, rentCents, discountCents, usage, price, prev, cur, rps, rpe, elecCents, readingId,
    waterUsage, waterPrice, waterPrev, waterCur, waterRps, waterRpe, waterCents, waterReadingId,
    items, otherCents, remark, remarkAmt, remarkInTotal, totalCents,
  };
}

function periodFields(body) {
  let periodStart = body.period_start;
  let periodEnd = body.period_end;
  if (body.period && !periodStart) {
    const r = monthRange(body.period);
    periodStart = r.period_start; periodEnd = r.period_end;
  }
  if (!isValidDate(periodStart)) throw new HttpError(400, '账期开始日期格式应为 YYYY-MM-DD');
  if (!isValidDate(periodEnd)) throw new HttpError(400, '账期结束日期格式应为 YYYY-MM-DD');
  if (periodStart > periodEnd) throw new HttpError(400, '账期结束日期不能早于开始日期');
  const due = body.due_date || periodStart;
  if (!isValidDate(due)) throw new HttpError(400, '交租日/到期日格式应为 YYYY-MM-DD');
  return { periodStart, periodEnd, due };
}

/**
 * ctx（内部可选）：{ prop, room, reading } —— 批量生成时调用方已加载这些对象，
 * 传入后可跳过重复的权限/房间/读数查询；未传时保持原有逐条查询行为不变。
 */
export async function createBill(userId, body = {}, ctx = null) {
  const uid = uidOf(userId);
  const billType = body.bill_type === 'payable' ? 'payable' : 'receivable';
  const propertyId = Number(body.property_id);
  if (!propertyId) throw new HttpError(400, '请选择公寓');
  if (!(ctx && ctx.prop)) await getPropertyOwned(propertyId, uid);
  let room = null;
  if (body.room_id) {
    room = (ctx && ctx.room && Number(ctx.room.id) === Number(body.room_id))
      ? ctx.room
      : await getRoomRow(Number(body.room_id), uid);
    if (Number(room.property_id) !== propertyId) throw new HttpError(400, '房间不属于所选公寓');
  } else if (billType === 'receivable') {
    throw new HttpError(400, '收款账单需要选择房间');
  }
  const { periodStart, periodEnd, due } = periodFields(body);

  let reading = null;
  if (body.reading_id && room) {
    if (ctx && ctx.reading && Number(ctx.reading.id) === Number(body.reading_id) && Number(ctx.reading.room_id) === Number(room.id)) {
      reading = ctx.reading;
    } else {
      reading = await db.get('SELECT * FROM rentbill_meter_readings WHERE id = ? AND room_id = ? AND user_id = ?', [Number(body.reading_id), room.id, uid]);
      if (!reading) throw new HttpError(400, '所选抄表记录不属于该房间');
    }
  }
  // 水表记录：可关联一条水表抄表，自动带出上期/本期读数、账期、用量
  let waterReading = null;
  if (body.water_reading_id && room) {
    const wr = (ctx && ctx.waterReading && Number(ctx.waterReading.id) === Number(body.water_reading_id) && Number(ctx.waterReading.room_id) === Number(room.id))
      ? ctx.waterReading
      : await db.get('SELECT * FROM rentbill_water_readings WHERE id = ? AND room_id = ? AND user_id = ?', [Number(body.water_reading_id), room.id, uid]);
    if (!wr) throw new HttpError(400, '所选水表记录不属于该房间');
    const wrUsage = round2(Number(wr.current_reading) - Number(wr.previous_reading));
    const wrPrice = Number(wr.water_price) > 0 ? Number(wr.water_price)
      : (Number(room.water_price) > 0 ? Number(room.water_price) : Number(room.prop_water_price || 5));
    waterReading = { ...wr, usage: wrUsage, water_price: wrPrice };
  }
  const raw = { ...body, bill_type: billType };
  if (billType === 'payable' && body.rent_amount === undefined && body.electricity_usage === undefined && !body.reading_id) {
    raw.rent_amount = 0;
  }
  const c = computeBill(raw, reading, waterReading);
  const source = ['meter', 'batch', 'manual'].includes(body.source) ? body.source : 'manual';
  const ts = nowStr();
  return db.withTransaction(async () => {
    let res;
    try {
      res = await db.run(
        `INSERT INTO rentbill_bills (user_id, property_id, room_id, bill_type, period_start, period_end, due_date,
          rent_amount_cents, rent_discount_cents, electricity_usage, electricity_price, electricity_amount_cents, other_fee_cents,
          previous_reading, current_reading, reading_period_start, reading_period_end, reading_id,
          water_usage, water_price, water_amount_cents, water_previous_reading, water_current_reading,
          water_period_start, water_period_end, water_reading_id,
          remark, remark_amount_cents, remark_in_total, total_amount_cents, source, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [uid, propertyId, room ? room.id : null, billType, periodStart, periodEnd, due,
          c.rentCents, c.discountCents, c.usage, c.price, c.elecCents, c.otherCents,
          c.prev, c.cur, c.rps, c.rpe, c.readingId,
          c.waterUsage, c.waterPrice, c.waterCents, c.waterPrev, c.waterCur,
          c.waterRps, c.waterRpe, c.waterReadingId,
          c.remark, c.remarkAmt, c.remarkInTotal, c.totalCents, source, ts]
      );
    } catch (e) {
      if (billType === 'receivable' && room && isDuplicateBillError(e)) {
        throw new HttpError(409, `${periodStart} 账单已存在，请勿重复生成`, 'BILL_DUPLICATE');
      }
      throw e;
    }
    const billId = Number(res.id);
    for (const it of c.items) {
      await db.run('INSERT INTO rentbill_bill_items (user_id, bill_id, item_name, amount_cents, note) VALUES (?, ?, ?, ?, ?)', [uid, billId, it.item_name, it.amount_cents, it.note]);
    }
    return getBillDetail(billId, uid);
  });
}

export async function getBillDetail(id, userId) {
  const uid = uidOf(userId);
  const row = await db.get(
    `SELECT b.*, p.name AS property_name, p.qr_code_path AS property_qr, r.room_no, r.tenant_name, r.tenant_phone, r.base_rent_cents
     FROM rentbill_bills b
     JOIN rentbill_properties p ON p.id = b.property_id AND p.user_id = b.user_id
     LEFT JOIN rentbill_rooms r ON r.id = b.room_id AND r.user_id = b.user_id
     WHERE b.id = ? AND b.user_id = ?`, [id, uid]
  );
  if (!row) throw new HttpError(404, '账单不存在');
  const items = await db.all('SELECT id, item_name, amount_cents, note FROM rentbill_bill_items WHERE bill_id = ? AND user_id = ? ORDER BY id ASC', [id, uid]);
  const bill = decorateBillRow(row);
  const settings = await getUserSettings(uid);
  // 收款码优先级：房源组(公寓) > 账号全局 > 占位图
  const qr = resolveQr(row.property_qr, settings.globalQrCodePath);
  let linkedTxn = null;
  if (bill.status === 'paid') {
    linkedTxn = await db.get('SELECT id, txn_date, amount_cents FROM rentbill_transactions WHERE bill_id = ? AND user_id = ? LIMIT 1', [id, uid]);
  }
  return {
    ...bill,
    items: items.map((x) => ({ id: Number(x.id), item_name: x.item_name, amount_cents: Number(x.amount_cents), note: x.note || '' })),
    property: { id: Number(row.property_id), name: row.property_name, qr_code_path: qr },
    tenant_phone: row.tenant_phone || '',
    qr_code_path: qr,
    linked_txn: linkedTxn ? { id: Number(linkedTxn.id), txn_date: linkedTxn.txn_date } : null,
  };
}

export async function listBills(userId, params = {}) {
  const uid = uidOf(userId);
  const billType = params.type === 'payable' ? 'payable' : 'receivable';
  const statusFilter = ['pending', 'paid'].includes(params.status) ? params.status : 'all';
  const feeType = ['rent', 'electricity', 'water', 'other'].includes(params.fee_type) ? params.fee_type : 'all';
  const source = ['meter', 'batch', 'manual'].includes(params.source) ? params.source : '';
  const params2 = [uid, billType];
  let where = 'WHERE b.user_id = ? AND b.bill_type = ?';
  const pid = Number(params.property_id) || 0;
  if (pid > 0) { where += ' AND b.property_id = ?'; params2.push(pid); }
  if (source) { where += ' AND b.source = ?'; params2.push(source); }
  if (feeType === 'rent') where += ' AND b.rent_amount_cents > 0';
  else if (feeType === 'electricity') where += ' AND b.electricity_amount_cents > 0';
  else if (feeType === 'water') where += ' AND b.water_amount_cents > 0';
  else if (feeType === 'other') where += ' AND b.other_fee_cents > 0';
  if (params.period && /^\d{4}-\d{2}$/.test(params.period)) {
    where += ' AND substr(b.period_start, 1, 7) = ?'; params2.push(params.period);
  }
  const kw = String(params.q || '').trim();
  if (kw) {
    where += " AND (IFNULL(r.room_no,'') LIKE ? OR IFNULL(r.tenant_name,'') LIKE ? OR p.name LIKE ?)";
    params2.push(`%${kw}%`, `%${kw}%`, `%${kw}%`);
  }
  const rows = await db.all(
    `SELECT b.*, p.name AS property_name, r.room_no, r.tenant_name
     FROM rentbill_bills b
     JOIN rentbill_properties p ON p.id = b.property_id AND p.user_id = b.user_id
     LEFT JOIN rentbill_rooms r ON r.id = b.room_id AND r.user_id = b.user_id
     ${where} ORDER BY b.due_date ASC, b.id DESC`, params2
  );
  const all = rows.map((b) => decorateBillRow(b));
  const summary = {
    total: all.reduce((s, b) => s + b.total_amount_cents, 0),
    pending: all.filter((b) => b.status === 'pending').reduce((s, b) => s + b.total_amount_cents, 0),
    paid: all.filter((b) => b.status === 'paid').reduce((s, b) => s + b.total_amount_cents, 0),
    count: all.length,
    pendingCount: all.filter((b) => b.status === 'pending').length,
  };
  let list = statusFilter === 'all' ? all : all.filter((b) => b.status === statusFilter);
  if (params.sort === 'room') {
    list = [...list].sort((a, b) => (a.full_name || '').localeCompare(b.full_name || '', 'zh-Hans-CN') || b.id - a.id);
  }
  return { list, summary };
}

export async function generateBillsForPeriod(userId, { property_id, period, due_date, overrides, water_source, electricity_price } = {}) {
  return db.withTransaction(() => generateBillsForPeriodInner(userId, { property_id, period, due_date, overrides, water_source, electricity_price }));
}

async function generateBillsForPeriodInner(userId, { property_id, period, due_date, overrides, water_source, electricity_price } = {}) {
  const uid = uidOf(userId);
  const propertyId = Number(property_id);
  if (!propertyId) throw new HttpError(400, '请选择公寓');
  const prop = await getPropertyOwned(propertyId, uid);
  const { period_start, period_end } = monthRange(period);
  const due = due_date || period_start;
  if (!isValidDate(due)) throw new HttpError(400, '交租日格式应为 YYYY-MM-DD');
  // 批次水费来源：auto（近1月有抄表才带出当前，否则不用水费，默认）/ current（强制当前）/ none（不使用）
  const VALID_WS = ['auto', 'current', 'none'];
  const batchWaterSource = VALID_WS.includes(water_source) ? water_source : 'auto';
  const rooms = await db.all(
    "SELECT r.*, p.name AS property_name, p.default_electricity_price AS prop_price, p.default_water_price AS prop_water_price FROM rentbill_rooms r JOIN rentbill_properties p ON p.id = r.property_id AND p.user_id = r.user_id WHERE r.user_id = ? AND r.property_id = ? AND IFNULL(r.tenant_name, '') <> '' ORDER BY r.room_no ASC",
    [uid, propertyId]
  );
  const created = [];
  const skipped = [];
  // 低压优化：把「每房间查是否已有账单」「每房间查未使用读数」两类逐条查询，
  // 合并为各 1 条批量查询（结果按 room_id 建 Map），循环内不再逐条访问 MySQL。
  const roomIds = rooms.map((r) => Number(r.id));
  let existSet = new Set();
  let readingMap = new Map();
  let waterReadingMap = new Map();
  if (roomIds.length) {
    const ph = roomIds.map(() => '?').join(',');
    const existRows = await db.all(
      `SELECT room_id FROM rentbill_bills WHERE user_id = ? AND bill_type = 'receivable' AND period_start = ? AND room_id IN (${ph})`,
      [uid, period_start, ...roomIds]
    );
    existSet = new Set(existRows.map((r) => Number(r.room_id)));
    const unusedRows = await db.all(
      `SELECT * FROM rentbill_meter_readings
       WHERE user_id = ? AND room_id IN (${ph})
         AND id NOT IN (SELECT reading_id FROM rentbill_bills WHERE user_id = ? AND reading_id IS NOT NULL)
       ORDER BY id ASC`, [uid, ...roomIds, uid]
    );
    for (const r of unusedRows) readingMap.set(Number(r.room_id), r); // id ASC，最后一条即最新未使用
    // 水表：同样批量预取每个房间最近一条未结算记录（不再逐房间查库）
    const unusedWaterRows = await db.all(
      `SELECT * FROM rentbill_water_readings
       WHERE user_id = ? AND room_id IN (${ph})
         AND id NOT IN (SELECT water_reading_id FROM rentbill_bills WHERE user_id = ? AND water_reading_id IS NOT NULL)
       ORDER BY id ASC`, [uid, ...roomIds, uid]
    );
    for (const r of unusedWaterRows) waterReadingMap.set(Number(r.room_id), r); // id ASC，最后一条即最新
  }
  for (const room of rooms) {
    if (existSet.has(Number(room.id))) {
      skipped.push({ room_id: Number(room.id), room_no: room.room_no, full_name: `${prop.name}${room.room_no}`, reason: `${period} 账单已存在` });
      continue;
    }
    const reading = readingMap.get(Number(room.id)) || null;
    const wr = waterReadingMap.get(Number(room.id)) || null;
    // 逐房间覆盖：减免 / 追加与减免费用 / 备注 / 水费来源，各自独立
    const ov = overrides && typeof overrides === 'object' ? overrides[String(room.id)] : null;
    // 水费来源优先级：房间独立设置 > 批次设置。auto 按「近1月内有抄表」决定是否带出当前记录
    const ovWs = ov && VALID_WS.includes(ov.water_source) ? ov.water_source : null;
    const ws = ovWs || batchWaterSource;
    let waterReadingId = null;
    if (wr && ws !== 'none') {
      if (ws === 'current' || (ws === 'auto' && isWithinRecentMonths(wr.reading_date))) waterReadingId = wr.id;
    }
    // 电价优先级：房间独立设置 > 批次设置。留空/未设置则沿用抄表记录里的电价（computeBill 不传即沿用）
    const ovPrice = ov && ov.electricity_price !== undefined && ov.electricity_price !== '' && ov.electricity_price !== null
      ? ov.electricity_price : null;
    const batchPrice = electricity_price !== undefined && electricity_price !== '' && electricity_price !== null
      ? electricity_price : null;
    const elecPrice = ovPrice != null ? ovPrice : batchPrice;
    let bill;
    try {
      bill = await createBill(uid, {
        bill_type: 'receivable',
        property_id: propertyId,
        room_id: room.id,
        period_start,
        period_end,
        due_date: due,
        rent_amount: Number(room.base_rent_cents) / 100,
        rent_discount: ov && ov.rent_discount != null ? ov.rent_discount : 0,
        reading_id: reading ? reading.id : null,
        electricity_price: elecPrice != null ? elecPrice : undefined,
        water_reading_id: waterReadingId,
        other_items: ov && Array.isArray(ov.other_items) ? ov.other_items : [],
        remark: ov && ov.remark ? ov.remark : '',
        remark_in_total: false,
        source: 'batch',
      }, { prop, room, reading, waterReading: waterReadingId ? wr : null });
    } catch (e) {
      // 并发双击 / 与其它入口同时生成时由唯一约束兜底，转为跳过，不影响整批
      if (e && e.code === 'BILL_DUPLICATE') {
        skipped.push({ room_id: Number(room.id), room_no: room.room_no, full_name: `${prop.name}${room.room_no}`, reason: `${period} 账单已存在` });
        continue;
      }
      throw e;
    }
    created.push({ id: bill.id, room_no: bill.room_no, full_name: bill.full_name, total_amount_cents: bill.total_amount_cents, has_electricity: !!bill.reading_id, has_water: !!bill.water_reading_id, water_source: ws });
  }
  return { period, property_id: propertyId, created, skipped, water_source: batchWaterSource };
}

export async function updateBillStatus(id, userId, status) {
  const uid = uidOf(userId);
  if (!['paid', 'pending'].includes(status)) throw new HttpError(400, '账单状态不合法');
  return db.withTransaction(async () => {
    const bill = await getBillDetail(id, uid);
    if (bill.status === status) return bill;
    const ts = nowStr();
    if (status === 'paid') {
      await db.run("UPDATE rentbill_bills SET status = 'paid', paid_at = ? WHERE id = ? AND user_id = ?", [ts, id, uid]);
      const existTxn = await db.get('SELECT id FROM rentbill_transactions WHERE bill_id = ? AND user_id = ? LIMIT 1', [id, uid]);
      if (!existTxn) {
        await db.run(
          'INSERT INTO rentbill_transactions (user_id, property_id, room_id, bill_id, type, category, amount_cents, note, txn_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [uid, bill.property_id, bill.room_id, id, bill.bill_type === 'receivable' ? 'income' : 'expense', bill.bill_type === 'receivable' ? '账单收款' : '账单支出', bill.total_amount_cents, `${bill.full_name} ${bill.period_start} 至 ${bill.period_end}`, todayStr(), ts]
        );
      }
    } else {
      await db.run("UPDATE rentbill_bills SET status = 'pending', paid_at = NULL WHERE id = ? AND user_id = ?", [id, uid]);
      await db.run('DELETE FROM rentbill_transactions WHERE bill_id = ? AND user_id = ?', [id, uid]);
    }
    return getBillDetail(id, uid);
  });
}

export async function batchUpdateBillStatus(userId, ids, status) {
  const uid = uidOf(userId);
  const arr = Array.isArray(ids) ? ids.map(Number).filter((x) => x > 0) : [];
  if (!arr.length) throw new HttpError(400, '请选择账单');
  return db.withTransaction(async () => {
    let updated = 0;
    for (const id of arr) {
      const row = await db.get('SELECT id, status FROM rentbill_bills WHERE id = ? AND user_id = ?', [id, uid]);
      if (!row) continue;
      if (row.status !== status) { await updateBillStatus(id, uid, status); updated += 1; }
    }
    return { updated, total: arr.length };
  });
}

export async function deleteBill(id, userId) {
  const uid = uidOf(userId);
  return db.withTransaction(async () => {
    const bill = await db.get('SELECT id FROM rentbill_bills WHERE id = ? AND user_id = ?', [id, uid]);
    if (!bill) throw new HttpError(404, '账单不存在');
    await db.run('DELETE FROM rentbill_bill_items WHERE bill_id = ? AND user_id = ?', [id, uid]);
    await db.run('DELETE FROM rentbill_transactions WHERE bill_id = ? AND user_id = ?', [id, uid]);
    await db.run('DELETE FROM rentbill_bills WHERE id = ? AND user_id = ?', [id, uid]);
    return { ok: true };
  });
}

/** 批量删除账单：连带清理账单明细与自动生成的收支流水 */
export async function batchDeleteBills(userId, ids = []) {
  const uid = uidOf(userId);
  const arr = Array.isArray(ids) ? ids.map(Number).filter((x) => Number.isInteger(x) && x > 0).slice(0, 500) : [];
  if (!arr.length) throw new HttpError(400, '请选择要删除的账单');
  return db.withTransaction(async () => {
    let deleted = 0;
    for (const id of arr) {
      const bill = await db.get('SELECT id FROM rentbill_bills WHERE id = ? AND user_id = ?', [id, uid]);
      if (!bill) continue;
      await db.run('DELETE FROM rentbill_bill_items WHERE bill_id = ? AND user_id = ?', [id, uid]);
      await db.run('DELETE FROM rentbill_transactions WHERE bill_id = ? AND user_id = ?', [id, uid]);
      await db.run('DELETE FROM rentbill_bills WHERE id = ? AND user_id = ?', [id, uid]);
      deleted += 1;
    }
    return { deleted, total: arr.length };
  });
}

/* ===================== 收支流水 ===================== */
export function decorateTxn(t) {
  const roomPart = t.room_no ? ` · ${t.room_no}` : '';
  return {
    id: Number(t.id),
    property_id: Number(t.property_id),
    property_name: t.property_name || '',
    room_id: t.room_id ? Number(t.room_id) : null,
    room_no: t.room_no || '',
    bill_id: t.bill_id ? Number(t.bill_id) : null,
    type: t.type,
    category: t.category,
    amount_cents: Number(t.amount_cents),
    note: t.note || '',
    txn_date: t.txn_date,
    created_at: t.created_at,
    room_label: `${t.property_name || ''}${roomPart}`,
  };
}

export async function listTransactions(userId, { property_id, limit = 100 } = {}) {
  const uid = uidOf(userId);
  const params = [uid];
  let where = 'WHERE t.user_id = ?';
  const pid = Number(property_id) || 0;
  if (pid > 0) { where += ' AND t.property_id = ?'; params.push(pid); }
  const lim = Math.min(Math.max(Number(limit) || 100, 1), 500);
  const rows = await db.all(
    `SELECT t.*, p.name AS property_name, r.room_no
     FROM rentbill_transactions t
     JOIN rentbill_properties p ON p.id = t.property_id AND p.user_id = t.user_id
     LEFT JOIN rentbill_rooms r ON r.id = t.room_id AND r.user_id = t.user_id
     ${where} ORDER BY t.txn_date DESC, t.id DESC LIMIT ${lim}`, params
  );
  return rows.map(decorateTxn);
}

export async function createTransaction(userId, data = {}) {
  const uid = uidOf(userId);
  const type = data.type === 'expense' ? 'expense' : data.type === 'income' ? 'income' : null;
  if (!type) throw new HttpError(400, '请选择收入或支出');
  const category = String(data.category || '').trim().slice(0, 20);
  if (!category) throw new HttpError(400, '请填写费用类型');
  const cents = toCents(data.amount, '金额', { allowEmpty: false, def: 0, min: 0.01 });
  const propertyId = Number(data.property_id);
  if (!propertyId) throw new HttpError(400, '请选择公寓');
  await getPropertyOwned(propertyId, uid);
  let roomId = null;
  if (data.room_id) {
    const room = await getRoomRow(Number(data.room_id), uid);
    if (Number(room.property_id) !== propertyId) throw new HttpError(400, '房间不属于所选公寓');
    roomId = Number(room.id);
  }
  const d = data.txn_date || todayStr();
  if (!isValidDate(d)) throw new HttpError(400, '日期格式应为 YYYY-MM-DD');
  const note = String(data.note || '').trim().slice(0, 200);
  const res = await db.run(
    'INSERT INTO rentbill_transactions (user_id, property_id, room_id, bill_id, type, category, amount_cents, note, txn_date, created_at) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)',
    [uid, propertyId, roomId, type, category, cents, note, d, nowStr()]
  );
  return getTransaction(res.id, uid);
}

async function getTransaction(id, uid) {
  const row = await db.get(
    `SELECT t.*, p.name AS property_name, r.room_no
     FROM rentbill_transactions t
     JOIN rentbill_properties p ON p.id = t.property_id AND p.user_id = t.user_id
     LEFT JOIN rentbill_rooms r ON r.id = t.room_id AND r.user_id = t.user_id
     WHERE t.id = ? AND t.user_id = ?`, [id, uid]
  );
  if (!row) throw new HttpError(404, '流水不存在');
  return decorateTxn(row);
}

export async function deleteTransaction(userId, id) {
  const uid = uidOf(userId);
  const row = await db.get('SELECT * FROM rentbill_transactions WHERE id = ? AND user_id = ?', [id, uid]);
  if (!row) throw new HttpError(404, '流水不存在');
  if (row.bill_id) throw new HttpError(400, '该流水由账单收款自动生成，请在账单详情中取消「已收」状态');
  await db.run('DELETE FROM rentbill_transactions WHERE id = ? AND user_id = ?', [id, uid]);
  return { ok: true };
}

/* ===================== 首页工作台 ===================== */
export async function getOverview(userId, { property_id } = {}) {
  const uid = uidOf(userId);
  const pid = Number(property_id) || 0;
  const today = todayStr();
  const in7 = addDays(today, 7);

  const in30 = addDays(today, 30);
  const monthPrefix = today.slice(0, 7) + '%';
  // 一次聚合同时算出「今日收支」与「本月收支」（原两次 transactions 聚合合并为一次）
  const txParams = [today, today, monthPrefix, uid];
  let txFilter = '';
  if (pid > 0) { txFilter = ' AND property_id = ?'; txParams.push(pid); }
  const txRows = await db.all(
    `SELECT type,
       SUM(CASE WHEN txn_date = ? THEN 1 ELSE 0 END) AS today_count,
       SUM(CASE WHEN txn_date = ? THEN amount_cents ELSE 0 END) AS today_sum,
       SUM(CASE WHEN txn_date LIKE ? THEN amount_cents ELSE 0 END) AS month_sum
     FROM rentbill_transactions WHERE user_id = ?${txFilter} GROUP BY type`, txParams
  );
  const income = txRows.find((r) => r.type === 'income');
  const expense = txRows.find((r) => r.type === 'expense');

  // 账单汇总与即将到期合同合并为一条 SQL（两个子查询 CROSS JOIN）
  const bParams = [in7, uid];
  let bWhere = "WHERE user_id = ? AND bill_type = 'receivable'";
  if (pid > 0) { bWhere += ' AND property_id = ?'; bParams.push(pid); }
  const rParams = [uid, in30];
  let rWhere = "WHERE user_id = ? AND IFNULL(tenant_name, '') <> '' AND contract_end IS NOT NULL AND contract_end <> '' AND contract_end <= ?";
  if (pid > 0) { rWhere += ' AND property_id = ?'; rParams.push(pid); }
  const agg = await db.get(
    `SELECT b.pending_amount, b.paid_amount, b.pending_count, b.due_count, e.c AS expiring_count
     FROM (
       SELECT
         IFNULL(SUM(CASE WHEN status = 'pending' THEN total_amount_cents ELSE 0 END), 0) AS pending_amount,
         IFNULL(SUM(CASE WHEN status = 'paid' THEN total_amount_cents ELSE 0 END), 0) AS paid_amount,
         IFNULL(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count,
         IFNULL(SUM(CASE WHEN status = 'pending' AND due_date <= ? THEN 1 ELSE 0 END), 0) AS due_count
       FROM rentbill_bills ${bWhere}
     ) b
     CROSS JOIN (
       SELECT COUNT(*) AS c FROM rentbill_rooms ${rWhere}
     ) e`, [...bParams, ...rParams]
  );

  const recent = await listTransactions(uid, { property_id: pid, limit: 5 });

  // 本月净利润 = 本月收入流水 − 本月支出流水（收入/支出分开记录，不做自动抵扣）
  const monthIncome = Number(income ? income.month_sum : 0);
  const monthExpense = Number(expense ? expense.month_sum : 0);

  return {
    today: {
      income: Number(income ? income.today_sum : 0), incomeCount: Number(income ? income.today_count : 0),
      expense: Number(expense ? expense.today_sum : 0), expenseCount: Number(expense ? expense.today_count : 0),
    },
    receivable: {
      pendingAmount: Number(agg.pending_amount), paidAmount: Number(agg.paid_amount),
      pendingCount: Number(agg.pending_count),
    },
    netProfit: { income: monthIncome, expense: monthExpense, profit: monthIncome - monthExpense },
    todo: {
      dueBills: Number(agg.due_count),
      expiringContracts: Number(agg.expiring_count),
    },
    recent,
  };
}

/* ===================== 导出用：汇总账单明细行 ===================== */
export async function getExportRows(userId, { ids, property_id, period, type } = {}) {
  const uid = uidOf(userId);
  let rows;
  if (Array.isArray(ids) && ids.length) {
    const clean = ids.map(Number).filter((x) => Number.isInteger(x) && x > 0).slice(0, 500);
    if (!clean.length) throw new HttpError(400, '请选择账单');
    const ph = clean.map(() => '?').join(',');
    rows = await db.all(
      `SELECT b.*, p.name AS property_name, r.room_no, r.tenant_name
       FROM rentbill_bills b
       JOIN rentbill_properties p ON p.id = b.property_id AND p.user_id = b.user_id
       LEFT JOIN rentbill_rooms r ON r.id = b.room_id AND r.user_id = b.user_id
       WHERE b.user_id = ? AND b.id IN (${ph}) ORDER BY b.due_date ASC, b.id ASC`, [uid, ...clean]
    );
  } else {
    const params = [uid];
    let where = 'WHERE b.user_id = ?';
    if (type === 'receivable' || type === 'payable') { where += ' AND b.bill_type = ?'; params.push(type); }
    const pid = Number(property_id) || 0;
    if (pid > 0) { where += ' AND b.property_id = ?'; params.push(pid); }
    if (period && /^\d{4}-\d{2}$/.test(period)) { where += ' AND substr(b.period_start, 1, 7) = ?'; params.push(period); }
    rows = await db.all(
      `SELECT b.*, p.name AS property_name, r.room_no, r.tenant_name
       FROM rentbill_bills b
       JOIN rentbill_properties p ON p.id = b.property_id AND p.user_id = b.user_id
       LEFT JOIN rentbill_rooms r ON r.id = b.room_id AND r.user_id = b.user_id
       ${where} ORDER BY b.property_id ASC, b.due_date ASC, r.room_no ASC, b.id ASC`, params
    );
  }
  // 一次批量取回所有账单的其他费用明细（原来每张账单 1 次查询，N+1）
  const billIds = rows.map((b) => Number(b.id));
  const itemsByBill = new Map();
  if (billIds.length) {
    const ph = billIds.map(() => '?').join(',');
    const allItems = await db.all(
      `SELECT bill_id, item_name, amount_cents, note FROM rentbill_bill_items
       WHERE user_id = ? AND bill_id IN (${ph}) ORDER BY bill_id ASC, id ASC`, [uid, ...billIds]
    );
    for (const x of allItems) {
      const k = Number(x.bill_id);
      if (!itemsByBill.has(k)) itemsByBill.set(k, []);
      itemsByBill.get(k).push(x);
    }
  }
  return rows.map((b) => {
    const items = itemsByBill.get(Number(b.id)) || [];
    const d = decorateBillRow(b);
    return {
      ...d,
      other_items: items.map((x) => ({ item_name: x.item_name, amount_cents: Number(x.amount_cents), note: x.note || '' })),
      other_fee_text: items.length ? items.map((x) => Number(x.amount_cents) < 0 ? `${x.item_name}（减免） ${(Math.abs(Number(x.amount_cents)) / 100).toFixed(2)}` : `${x.item_name} ${(Number(x.amount_cents) / 100).toFixed(2)}`).join('；') : '',
    };
  });
}

/** 抄表清单（房号 + 上期读数 + 空白本期读数） */
export async function getMeterTemplateRows(userId, { property_id } = {}) {
  const uid = uidOf(userId);
  const params = [uid];
  let where = 'WHERE r.user_id = ?';
  const pid = Number(property_id) || 0;
  if (pid > 0) { where += ' AND r.property_id = ?'; params.push(pid); }
  const rows = await db.all(
    `SELECT r.*, p.name AS property_name, p.default_electricity_price AS prop_price, p.default_water_price AS prop_water_price,
       lr.current_reading AS lr_cur
     FROM rentbill_rooms r JOIN rentbill_properties p ON p.id = r.property_id AND p.user_id = r.user_id
     LEFT JOIN rentbill_meter_readings lr ON lr.id = (
       SELECT e.id FROM rentbill_meter_readings e WHERE e.room_id = r.id AND e.user_id = r.user_id ORDER BY e.id DESC LIMIT 1)
     ${where} ORDER BY r.property_id ASC, r.room_no ASC`, params
  );
  const settings = await getUserSettings(uid);
  return rows.map((r) => {
    const room = decorateRoom(r, todayStr(), settings);
    return {
      property_name: r.property_name,
      room_no: r.room_no,
      tenant_name: room.tenant_name,
      previous_reading: r.lr_cur != null ? Number(r.lr_cur) : 0,
      electricity_price: room.electricity_price,
      water_price: room.water_price,
      status_label: room.status_label,
    };
  });
}
/* ============================================================
 * 水表抄表（与电表分开，频率低，如一年一次）
 * 表：rentbill_water_readings
 * ============================================================ */

/** 取某房间最近一条水表记录 */
async function latestWaterReading(roomId, userId) {
  return db.get(
    'SELECT * FROM rentbill_water_readings WHERE room_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1',
    [roomId, userId]
  );
}

/**
 * 新增水表记录。
 * 上期读数：优先用 data.previous_reading，否则取该房间最近一次水表读数，再否则 0。
 * 用量 = 本期 - 上期；本期必须大于等于上期，首次抄表作为入住底数除外，否则用量/账单金额会出错。
 */
/** 纯计算一条水表记录的入库值（不访问数据库），单条/批量共用 */
function computeWaterReadingValues(uid, room, last, data, ts) {
  const current = round2(toNum(data.current_reading, '本期水表读数', { min: 0, max: 1e7 }));
  const isFirst = !last;
  let prev;
  if (isFirst) {
    prev = current;
  } else if (data.previous_reading !== undefined && data.previous_reading !== null && data.previous_reading !== '') {
    prev = round2(toNum(data.previous_reading, '上期水表读数', { min: 0, max: 1e7 }));
  } else {
    prev = round2(Number(last.current_reading));
  }
  if (!isFirst && round2(current - prev) < 0) {
    throw new HttpError(400, `本期水表读数（${current}）小于上期读数（${prev}），请核对后再保存`);
  }
  const readingDate = data.reading_date || todayStr();
  if (!isValidDate(readingDate)) throw new HttpError(400, '抄表日期格式应为 YYYY-MM-DD');
  let periodEnd = data.period_end || readingDate;
  if (!isValidDate(periodEnd)) throw new HttpError(400, '水表账期结束日期格式应为 YYYY-MM-DD');
  let periodStart = data.period_start;
  if (!periodStart) {
    if (last && last.period_end && isValidDate(last.period_end)) periodStart = addDays(last.period_end, 1);
    else {
      const d = new Date(readingDate + 'T00:00:00');
      d.setFullYear(d.getFullYear() - 1);
      periodStart = todayStr(d);
    }
  }
  if (!isValidDate(periodStart)) throw new HttpError(400, '水表账期开始日期格式应为 YYYY-MM-DD');
  if (periodStart > periodEnd) throw new HttpError(400, '水表账期开始日期不能晚于结束日期');
  let wPrice = Number(room.prop_water_price || 5);
  if (room.water_price != null && Number(room.water_price) > 0) wPrice = Number(room.water_price);
  if (data.water_price !== undefined && data.water_price !== '' && data.water_price !== null) {
    wPrice = round2(toNum(data.water_price, '水价', { min: 0, max: 100 }));
  }
  const note = String(data.note || '').trim().slice(0, 200);
  return { params: [uid, room.property_id, room.id, periodStart, periodEnd, prev, current, round2(wPrice), readingDate, note, ts] };
}

function waterReadingOut(row, room) {
  return {
    id: Number(row.id), room_id: Number(row.room_id), room_no: room.room_no,
    full_name: `${room.property_name || ''}${room.room_no}`,
    period_start: row.period_start, period_end: row.period_end,
    previous_reading: Number(row.previous_reading), current_reading: Number(row.current_reading),
    usage: round2(Number(row.current_reading) - Number(row.previous_reading)), water_price: Number(row.water_price), reading_date: row.reading_date, note: row.note || '',
  };
}

async function insertWaterReading(room, userId, data = {}) {
  const uid = uidOf(userId);
  const last = await latestWaterReading(room.id, uid);
  const { params } = computeWaterReadingValues(uid, room, last, data, nowStr());
  const res = await db.run(
    `INSERT INTO rentbill_water_readings (user_id, property_id, room_id, period_start, period_end, previous_reading, current_reading, water_price, reading_date, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, params
  );
  const row = await db.get('SELECT * FROM rentbill_water_readings WHERE id = ? AND user_id = ?', [res.id, uid]);
  return waterReadingOut(row, room);
}

export async function addWaterReading(roomId, userId, data = {}) {
  const uid = uidOf(userId);
  const room = await getRoomRow(roomId, uid);
  return insertWaterReading(room, uid, data);
}

/** 批量水表录入：items=[{room_id, current_reading, reading_date?, note?, previous_reading?}]
 *  房间 + 上期读数批量预取，一条多行 INSERT + 一次回查，SQL 次数与房间数无关。 */
export async function addWaterReadingsBatch(userId, { items = [] } = {}) {
  const uid = uidOf(userId);
  if (!Array.isArray(items) || !items.length) throw new HttpError(400, '没有可保存的水表记录');
  const roomIds = [...new Set(items.map((it) => Number(it.room_id)))];
  const ph = roomIds.map(() => '?').join(',');
  const rooms = await db.all(
    `SELECT r.*, p.name AS property_name, p.default_electricity_price AS prop_price, p.default_water_price AS prop_water_price
     FROM rentbill_rooms r JOIN rentbill_properties p ON p.id = r.property_id AND p.user_id = r.user_id
     WHERE r.user_id = ? AND r.id IN (${ph})`, [uid, ...roomIds]
  );
  const roomMap = new Map(rooms.map((r) => [Number(r.id), r]));
  for (const id of roomIds) if (!roomMap.has(id)) throw new HttpError(404, '房间不存在');
  const latestRows = await db.all(
    `SELECT * FROM rentbill_water_readings WHERE user_id = ? AND room_id IN (${ph}) ORDER BY id ASC`, [uid, ...roomIds]
  );
  const lastMap = new Map();
  for (const r of latestRows) lastMap.set(Number(r.room_id), r); // id ASC，最后一条即最新
  const ts = nowStr();
  const computed = items.map((it) => {
    const room = roomMap.get(Number(it.room_id));
    return computeWaterReadingValues(uid, room, lastMap.get(Number(it.room_id)), it, ts);
  });
  const cols = ['user_id','property_id','room_id','period_start','period_end','previous_reading','current_reading','water_price','reading_date','note','created_at'];
  const flat = computed.flatMap((c) => c.params);
  const res = await db.run(
    `INSERT INTO rentbill_water_readings (${cols.join(',')}) VALUES ${multiValues(computed, cols)}`, flat
  );
  const firstId = firstInsertId(res, computed.length);
  const ids = computed.map((_, i) => firstId + i);
  const rowMap = await rowsByIds('rentbill_water_readings', ids, uid);
  return computed.map((c, i) => {
    const row = rowMap.get(ids[i]);
    return row ? waterReadingOut(row, roomMap.get(Number(items[i].room_id))) : null;
  }).filter(Boolean);
}

/** 读取某房间的水表历史 */
export async function listWaterReadings(userId, roomId, limit = 24) {
  const uid = uidOf(userId);
  const rows = await db.all(
    `SELECT w.* FROM rentbill_water_readings w
     JOIN rentbill_rooms r ON r.id = w.room_id AND r.user_id = w.user_id
     WHERE w.room_id = ? AND w.user_id = ? ORDER BY w.id DESC LIMIT ?`,
    [Number(roomId), uid, Number(limit) || 24]
  );
  return rows.map((x) => ({
    id: Number(x.id), previous_reading: Number(x.previous_reading),
    current_reading: Number(x.current_reading), usage: round2(Number(x.current_reading) - Number(x.previous_reading)),
    water_price: Number(x.water_price || 0),
    period_start: x.period_start || '', period_end: x.period_end || '',
    reading_date: x.reading_date, note: x.note || '',
  }));
}

/** 取某公寓下所有房间最近一次水表读数（用于抄表清单/导出） */
export async function getLatestWaterByProperty(userId, propertyId) {
  const uid = uidOf(userId);
  const params = [uid];
  let where = 'WHERE r.user_id = ?';
  const pid = Number(propertyId) || 0;
  if (pid > 0) { where += ' AND r.property_id = ?'; params.push(pid); }
  // 单条 SQL 带出所有房间 + 各自最近一次水表读数（原 N+1 查询合并为 1 次往返）
  const rooms = await db.all(
    `SELECT r.*, p.name AS property_name,
       wl.id AS wl_id, wl.previous_reading AS wl_prev, wl.current_reading AS wl_cur,
       wl.water_price AS wl_price, wl.period_start AS wl_ps, wl.period_end AS wl_pe, wl.reading_date AS wl_date
     FROM rentbill_rooms r
     JOIN rentbill_properties p ON p.id = r.property_id AND p.user_id = r.user_id
     LEFT JOIN rentbill_water_readings wl ON wl.id = (
       SELECT w.id FROM rentbill_water_readings w WHERE w.room_id = r.id AND w.user_id = r.user_id ORDER BY w.id DESC LIMIT 1)
     ${where} ORDER BY r.room_no ASC`, params
  );
  return rooms.map((r) => {
    const room = decorateRoom(r);
    return {
      room_id: Number(r.id), room_no: r.room_no, tenant_name: room.tenant_name,
      status: room.status, status_label: room.status_label,
      current_reading: r.wl_id != null ? Number(r.wl_cur) : null,
      previous_reading: r.wl_id != null ? Number(r.wl_prev) : null,
      water_price: r.wl_id != null ? Number(r.wl_price || 0) : 0,
      period_start: r.wl_id != null ? (r.wl_ps || '') : '',
      period_end: r.wl_id != null ? (r.wl_pe || '') : '',
      reading_date: r.wl_id != null ? r.wl_date : '',
    };
  });
}

/**
 * 抄表公示 PDF 的数据源：按公寓 + 月份，返回每个房间的电表读数、水表读数、状态。
 * month 形如 2026-11。电表取该月内的抄表记录（按 reading_date 过滤）；
 * 若该月无记录则回退到该房间最近一次（标注 isFallback）。
 * 水表取该房间最近一次记录（水表频率低，不严格按月）。
 */
export async function getMeterSheetData(userId, { property_id, month } = {}) {
  const uid = uidOf(userId);
  const pid = Number(property_id) || 0;
  if (!pid) throw new HttpError(400, '请选择公寓');
  const m = String(month || '');
  if (!/^\d{4}-\d{2}$/.test(m)) throw new HttpError(400, '月份格式应为 YYYY-MM');
  const prop = await getPropertyOwned(pid, uid);
  const monthStart = `${m}-01`;
  const [yy, mm] = m.split('-').map(Number);
  const monthEnd = `${m}-${String(new Date(yy, mm, 0).getDate()).padStart(2, '0')}`;
  // 一条 SQL 带出所有房间 + 当月电表 + 兜底最近电表 + 最近水表（原每房间 2~3 次查询合并为 1 次）
  const rooms = await db.all(
    `SELECT r.*, p.name AS property_name,
       em.id AS em_id, em.current_reading AS em_cur, em.previous_reading AS em_prev,
       em.\`usage\` AS em_usage, em.reading_date AS em_date,
       el.id AS el_id, el.current_reading AS el_cur, el.previous_reading AS el_prev,
       el.\`usage\` AS el_usage, el.reading_date AS el_date,
       wl.id AS wl_id, wl.current_reading AS wl_cur, wl.previous_reading AS wl_prev,
       wl.reading_date AS wl_date, wl.period_start AS wl_ps, wl.period_end AS wl_pe
     FROM rentbill_rooms r
     JOIN rentbill_properties p ON p.id = r.property_id AND p.user_id = r.user_id
     LEFT JOIN rentbill_meter_readings em ON em.id = (
       SELECT e.id FROM rentbill_meter_readings e
       WHERE e.room_id = r.id AND e.user_id = r.user_id AND e.reading_date >= ? AND e.reading_date <= ?
       ORDER BY e.id DESC LIMIT 1)
     LEFT JOIN rentbill_meter_readings el ON el.id = (
       SELECT e.id FROM rentbill_meter_readings e WHERE e.room_id = r.id AND e.user_id = r.user_id ORDER BY e.id DESC LIMIT 1)
     LEFT JOIN rentbill_water_readings wl ON wl.id = (
       SELECT w.id FROM rentbill_water_readings w WHERE w.room_id = r.id AND w.user_id = r.user_id ORDER BY w.id DESC LIMIT 1)
     WHERE r.user_id = ? AND r.property_id = ? ORDER BY r.room_no ASC`,
    [monthStart, monthEnd, uid, pid]
  );
  const settings = await getUserSettings(uid);
  const rows = rooms.map((r) => {
    const room = decorateRoom(r, todayStr(), settings);
    const inMonth = r.em_id != null;
    const eId = inMonth ? r.em_id : r.el_id;
    const eCur = inMonth ? r.em_cur : r.el_cur;
    const ePrev = inMonth ? r.em_prev : r.el_prev;
    const eUsage = inMonth ? r.em_usage : r.el_usage;
    const eDate = inMonth ? r.em_date : r.el_date;
    return {
      room_id: Number(r.id),
      room_no: r.room_no,
      full_name: room.full_name,
      tenant_name: room.tenant_name,
      status: room.status,
      // "空房"判定：当月没有抄表读数的房间视为空房（停租后不再抄表）。
      vacant: !inMonth,
      electric: eId != null ? {
        reading: Number(eCur), previous: Number(ePrev), usage: Number(eUsage),
        reading_date: eDate, in_month: inMonth,
      } : null,
      water: r.wl_id != null ? {
        reading: Number(r.wl_cur), previous: Number(r.wl_prev), reading_date: r.wl_date,
        period_start: r.wl_ps || '', period_end: r.wl_pe || '',
      } : null,
    };
  });
  return {
    property_name: prop.name,
    month: m,
    rows,
  };
}
