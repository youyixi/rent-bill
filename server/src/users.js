import { db, dialect } from './db.js';
import { hashPassword, verifyPassword } from './auth.js';
import { nowStr, HttpError } from './service.js';

/* ============================================================
 * 账号与系统配置
 * - 首次启动初始化内置超级管理员 admin/admin 与演示账号 hello/55555
 * - 角色：superadmin（超级管理员，可切换任意身份 / 批量删除账单）
 *         admin（普通管理员，只能只读查看其他账号数据）
 *         user（普通账号）
 * - 全局配置存 rentbill_settings(user_id=0)：allow_register
 * - 个人配置存 rentbill_settings(user_id=用户id)：default_electricity_price / global_qr_code_path
 * ============================================================ */

export const BUILTIN_ADMIN_USERNAME = String(process.env.ADMIN_USERNAME || 'admin').trim().toLowerCase();
const BUILTIN_ADMIN_PASSWORD = String(process.env.ADMIN_PASSWORD || 'admin');
export const DEMO_USERNAME = String(process.env.AUTH_USERNAME || 'hello').trim().toLowerCase();
const DEMO_PASSWORD = String(process.env.AUTH_PASSWORD || '55555');

const USERNAME_RE = /^[a-z0-9_\u4e00-\u9fa5]{2,20}$/;

export function normalizeUsername(input) {
  return String(input == null ? '' : input).trim().toLowerCase();
}

export function validateUsername(username) {
  const u = normalizeUsername(username);
  if (!USERNAME_RE.test(u)) throw new HttpError(400, '账号需为 2–20 位字母、数字、下划线或中文');
  return u;
}

export function validatePassword(password) {
  const p = String(password == null ? '' : password);
  if (p.length < 4 || p.length > 64) throw new HttpError(400, '密码长度需为 4–64 位');
  return p;
}

/* ---------- 配置读写（user_id=0 为全局） ---------- */
export async function getSetting(key, defaultValue = '', userId = 0) {
  const row = await db.get('SELECT value FROM rentbill_settings WHERE user_id = ? AND `key` = ?', [Number(userId) || 0, key]);
  return row ? row.value : defaultValue;
}

export async function setSetting(key, value, userId = 0) {
  const uid = Number(userId) || 0;
  const ts = nowStr();
  const v = String(value);
  // UPSERT：原「先查再插/更」2 次往返合并为 1 次
  if (dialect === 'mysql') {
    await db.run(
      'INSERT INTO rentbill_settings (user_id, `key`, value, updated_at) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = VALUES(updated_at)',
      [uid, key, v, ts]
    );
  } else {
    await db.run(
      'INSERT INTO rentbill_settings (user_id, `key`, value, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, `key`) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      [uid, key, v, ts]
    );
  }
  return v;
}

export async function isRegisterAllowed() {
  return (await getSetting('allow_register', '0', 0)) === '1';
}

/* ---------- 初始化账号 ---------- */
async function ensureAccount(username, password, role) {
  const name = normalizeUsername(username);
  let user = await db.get('SELECT * FROM rentbill_users WHERE username = ?', [name]);
  if (!user) {
    const ts = nowStr();
    const res = await db.run(
      'INSERT INTO rentbill_users (username, password_hash, role, cred_version, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)',
      [name, hashPassword(password), role, ts, ts]
    );
    user = await db.get('SELECT * FROM rentbill_users WHERE id = ?', [res.id]);
    const label = role === 'superadmin' ? '超级管理员' : (role === 'admin' ? '管理员' : '账号');
    console.log(`[users] 已初始化${label}：${name}`);
  }
  return user;
}

export async function ensureSeedAccounts() {
  const admin = await ensureAccount(BUILTIN_ADMIN_USERNAME, BUILTIN_ADMIN_PASSWORD, 'superadmin');
  // 历史库中已存在的 admin 账号幂等升级为超级管理员
  if (admin.role !== 'superadmin') {
    await db.run("UPDATE rentbill_users SET role = 'superadmin', updated_at = ? WHERE id = ?", [nowStr(), admin.id]);
    admin.role = 'superadmin';
    console.log('[users] 内置管理员已升级为超级管理员');
  }
  const demo = await ensureAccount(DEMO_USERNAME, DEMO_PASSWORD, 'user');
  if (!(await db.get('SELECT `key` FROM rentbill_settings WHERE user_id = 0 AND `key` = ?', ['allow_register']))) {
    await setSetting('allow_register', '0', 0);
  }
  // 个人默认配置
  for (const u of [admin, demo]) {
    if (!(await db.get('SELECT `key` FROM rentbill_settings WHERE user_id = ? AND `key` = ?', [u.id, 'default_electricity_price']))) {
      await setSetting('default_electricity_price', '1.20', u.id);
    }
  }
  return { admin: admin.username, demo: demo.username, demoUserId: Number(demo.id) };
}

/* ---------- 账号管理 ---------- */
export function publicUser(u) {
  return { id: Number(u.id), username: u.username, role: u.role };
}

export async function findUserByUsername(username, withHash = false) {
  const row = await db.get('SELECT * FROM rentbill_users WHERE username = ?', [normalizeUsername(username)]);
  if (!row) return null;
  return withHash ? row : publicUser(row);
}

export async function listUsers() {
  const rows = await db.all(
    `SELECT u.id, u.username, u.role, u.created_at,
      (SELECT COUNT(*) FROM rentbill_properties p WHERE p.user_id = u.id) AS property_count,
      (SELECT COUNT(*) FROM rentbill_rooms r WHERE r.user_id = u.id) AS room_count
     FROM rentbill_users u ORDER BY CASE WHEN u.role = 'superadmin' THEN 0 WHEN u.role = 'admin' THEN 1 ELSE 2 END, u.id ASC`
  );
  return rows.map((r) => ({
    id: Number(r.id),
    username: r.username,
    role: r.role,
    created_at: r.created_at,
    builtin: r.username === BUILTIN_ADMIN_USERNAME,
    property_count: Number(r.property_count),
    room_count: Number(r.room_count),
  }));
}

export async function createUser({ username, password, role = 'user' }) {
  const name = validateUsername(username);
  const pwd = validatePassword(password);
  // 不允许新建超级管理员：超级权限仅内置 admin 账号持有
  const r = role === 'admin' ? 'admin' : 'user';
  const exist = await db.get('SELECT id FROM rentbill_users WHERE username = ?', [name]);
  if (exist) throw new HttpError(409, `账号「${name}」已存在`);
  const ts = nowStr();
  const res = await db.run(
    'INSERT INTO rentbill_users (username, password_hash, role, cred_version, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)',
    [name, hashPassword(pwd), r, ts, ts]
  );
  await setSetting('default_electricity_price', '1.20', res.id);
  const row = await db.get('SELECT id, username, role, created_at FROM rentbill_users WHERE id = ?', [res.id]);
  return { id: Number(row.id), username: row.username, role: row.role, created_at: row.created_at, builtin: false, property_count: 0, room_count: 0 };
}

export async function registerUser({ username, password }) {
  if (!(await isRegisterAllowed())) throw new HttpError(403, '当前暂未开放注册，请联系管理员');
  const user = await createUser({ username, password, role: 'user' });
  return db.get('SELECT * FROM rentbill_users WHERE id = ?', [user.id]);
}

export async function updateUser(id, { password, role }, actor) {
  const target = await db.get('SELECT * FROM rentbill_users WHERE id = ?', [id]);
  if (!target) throw new HttpError(404, '账号不存在');
  const changes = [];
  let bumped = false;

  if (role && role !== target.role) {
    if (role !== 'admin' && role !== 'user') throw new HttpError(400, '角色不合法');
    if (target.username === BUILTIN_ADMIN_USERNAME || target.role === 'superadmin') throw new HttpError(400, '超级管理员账号不能修改角色');
    if (Number(target.id) === Number(actor.id)) throw new HttpError(400, '不能修改自己的账号角色');
    if (target.role === 'admin' && role === 'user') {
      const c = await db.get("SELECT COUNT(*) AS c FROM rentbill_users WHERE role IN ('admin','superadmin')");
      if (Number(c.c) <= 1) throw new HttpError(400, '至少需要保留一个管理员账号');
    }
    await db.run('UPDATE rentbill_users SET role = ?, updated_at = ? WHERE id = ?', [role, nowStr(), id]);
    changes.push(role === 'admin' ? '已设为普通管理员（只读）' : '已设为普通账号');
  }

  if (password != null && password !== '') {
    const pwd = validatePassword(password);
    await db.run(
      'UPDATE rentbill_users SET password_hash = ?, cred_version = cred_version + 1, updated_at = ? WHERE id = ?',
      [hashPassword(pwd), nowStr(), id]
    );
    bumped = true;
    changes.push('密码已重置');
  }
  if (!changes.length) throw new HttpError(400, '没有需要修改的内容');
  const row = await db.get('SELECT id, username, role, created_at FROM rentbill_users WHERE id = ?', [id]);
  return { id: Number(row.id), username: row.username, role: row.role, created_at: row.created_at, bumped };
}

export async function deleteUser(id, actor) {
  const target = await db.get('SELECT * FROM rentbill_users WHERE id = ?', [id]);
  if (!target) throw new HttpError(404, '账号不存在');
  if (Number(target.id) === Number(actor.id)) throw new HttpError(400, '不能删除当前登录的账号');
  if (target.username === BUILTIN_ADMIN_USERNAME || target.role === 'superadmin') throw new HttpError(400, '超级管理员账号不能删除');
  if (target.role === 'admin') {
    const c = await db.get("SELECT COUNT(*) AS c FROM rentbill_users WHERE role IN ('admin','superadmin')");
    if (Number(c.c) <= 1) throw new HttpError(400, '至少需要保留一个管理员账号');
  }
  // 清理该账号名下全部业务数据
  await db.run('DELETE FROM rentbill_bill_items WHERE user_id = ?', [id]);
  await db.run('DELETE FROM rentbill_transactions WHERE user_id = ?', [id]);
  await db.run('DELETE FROM rentbill_bills WHERE user_id = ?', [id]);
  await db.run('DELETE FROM rentbill_meter_readings WHERE user_id = ?', [id]);
  await db.run('DELETE FROM rentbill_rooms WHERE user_id = ?', [id]);
  await db.run('DELETE FROM rentbill_properties WHERE user_id = ?', [id]);
  await db.run('DELETE FROM rentbill_settings WHERE user_id = ?', [id]);
  await db.run('DELETE FROM rentbill_users WHERE id = ?', [id]);
  return { ok: true };
}
/**
 * 用户自行修改密码：需校验旧密码，再更新为新密码。
 * 修改后 cred_version +1，使旧的 JWT 令牌失效（需重新登录）。
 */
export async function changeOwnPassword(userId, { oldPassword, newPassword } = {}) {
  const uid = Number(userId) || 0;
  const user = await db.get('SELECT * FROM rentbill_users WHERE id = ?', [uid]);
  if (!user) throw new HttpError(404, '账号不存在');
  const oldPwd = String(oldPassword == null ? '' : oldPassword);
  if (!verifyPassword(oldPwd, user.password_hash)) throw new HttpError(400, '当前密码不正确');
  const newPwd = validatePassword(newPassword);
  if (newPwd === oldPwd) throw new HttpError(400, '新密码不能与当前密码相同');
  await db.run(
    'UPDATE rentbill_users SET password_hash = ?, cred_version = cred_version + 1, updated_at = ? WHERE id = ?',
    [hashPassword(newPwd), nowStr(), uid]
  );
  return { ok: true, changed: true };
}
