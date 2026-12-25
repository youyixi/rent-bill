import crypto from 'node:crypto';
import { db } from './db.js';

/* ============================================================
 * RentBill 登录鉴权（与 CrediCustomer 同一套安全方案）
 * - scrypt + 随机盐哈希密码；常量时间校验
 * - HMAC-SHA256 签名 Token（默认 7 天），支持 Bearer 头与 HttpOnly Cookie
 * - 每次请求回查账号是否存在、cred_version 是否一致，删号/重置密码后旧 Token 立即失效
 * - 防爆破：单 IP 10 分钟失败 5 次锁定 15 分钟；全站 10 分钟失败 20 次锁定 15 分钟
 * ============================================================ */

const TOKEN_TTL_SEC = Number(process.env.AUTH_TOKEN_TTL_SEC || 7 * 24 * 3600);
export const MAX_FAILS = Math.max(1, Number(process.env.AUTH_MAX_FAILS || 5));
export const LOCK_MS = Math.max(10, Number(process.env.AUTH_LOCK_MINUTES || 15)) * 60 * 1000;
export const WINDOW_MS = (Number(process.env.AUTH_FAIL_WINDOW_MINUTES || 10)) * 60 * 1000;
export const GLOBAL_MAX_FAILS = Math.max(5, Number(process.env.AUTH_GLOBAL_MAX_FAILS || 20));
export const GLOBAL_LOCK_MS = LOCK_MS;
export const GLOBAL_WINDOW_MS = WINDOW_MS;
export const TOKEN_TTL = TOKEN_TTL_SEC;

let AUTH_SECRET = String(process.env.AUTH_SECRET || '').trim();
if (!AUTH_SECRET || AUTH_SECRET === 'please-change-me') {
  AUTH_SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('[auth] AUTH_SECRET 未配置，已生成临时密钥；服务重启后现有登录态会失效');
}

/* ---------- 密码哈希 ---------- */
const SCRYPT_KEYLEN = 64;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  try {
    const parts = String(stored || '').split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const [, salt, hashHex] = parts;
    const expect = Buffer.from(hashHex, 'hex');
    const actual = crypto.scryptSync(String(password), salt, SCRYPT_KEYLEN);
    if (expect.length !== actual.length) return false;
    return crypto.timingSafeEqual(expect, actual);
  } catch (e) {
    return false;
  }
}

export const DUMMY_HASH = hashPassword(crypto.randomBytes(12).toString('hex'));

/* ---------- Token ---------- */
function sign(payloadB64) {
  return crypto.createHmac('sha256', AUTH_SECRET).update(payloadB64).digest('base64url');
}

export function signToken(user, opts = {}) {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    uid: Number(user.id),
    u: user.username,
    r: user.role,
    v: Number(user.cred_version || 1),
    iat: now,
    exp: now + TOKEN_TTL_SEC,
  };
  // 超级管理员身份模拟：业务身份指向被模拟账号，签名仍绑定真实管理员账号
  if (opts.impersonate) {
    payload.imp = Number(opts.impersonate.id);
    payload.impu = opts.impersonate.username;
    payload.impr = opts.impersonate.role;
    if (opts.readOnly) payload.ro = 1;
  }
  const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${b64}.${sign(b64)}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [b64, sig] = parts;
  if (!/^[A-Za-z0-9_-]+$/.test(b64) || !/^[A-Za-z0-9_-]+$/.test(sig)) return null;
  const expect = sign(b64);
  const a = Buffer.from(sig);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
    if (!payload || typeof payload.uid !== 'number' || typeof payload.u !== 'string') return null;
    if (typeof payload.exp !== 'number' || payload.exp <= Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch (e) {
    return null;
  }
}

/* ---------- 防爆破限流 ---------- */
const ipState = new Map();
const globalState = { fails: 0, windowStart: Date.now(), lockedUntil: 0 };

export function clientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (xff) {
    const first = String(xff).split(',')[0].trim();
    if (first) return first;
  }
  const real = req.headers['x-real-ip'];
  if (real) return String(real).trim();
  return (req.ip || (req.socket && req.socket.remoteAddress) || 'unknown').replace(/^::ffff:/, '');
}

function prune(now) {
  if (ipState.size < 500) return;
  for (const [key, st] of ipState) {
    const idle = now - (st.lastAt || 0);
    if (st.lockedUntil < now && idle > WINDOW_MS * 2) ipState.delete(key);
  }
}

export function loginGuard(ip) {
  const now = Date.now();
  prune(now);
  const st = ipState.get(ip);
  if (st && st.lockedUntil && now < st.lockedUntil) {
    return { allowed: false, retryAfterSec: Math.ceil((st.lockedUntil - now) / 1000), scope: 'ip' };
  }
  if (globalState.lockedUntil && now < globalState.lockedUntil) {
    return { allowed: false, retryAfterSec: Math.ceil((globalState.lockedUntil - now) / 1000), scope: 'global' };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordFailure(ip) {
  const now = Date.now();
  let st = ipState.get(ip);
  if (!st || now - (st.windowStart || 0) > WINDOW_MS) {
    st = { fails: 0, windowStart: now, lockedUntil: 0, lastAt: now };
  }
  st.fails += 1;
  st.lastAt = now;
  let locked = false;
  let retryAfterSec = 0;
  if (st.fails >= MAX_FAILS) {
    st.lockedUntil = now + LOCK_MS;
    st.fails = 0;
    st.windowStart = now;
    locked = true;
    retryAfterSec = Math.ceil(LOCK_MS / 1000);
  }
  ipState.set(ip, st);

  if (now - globalState.windowStart > GLOBAL_WINDOW_MS) {
    globalState.fails = 0;
    globalState.windowStart = now;
  }
  globalState.fails += 1;
  if (globalState.fails >= GLOBAL_MAX_FAILS) {
    globalState.lockedUntil = now + GLOBAL_LOCK_MS;
    globalState.fails = 0;
    globalState.windowStart = now;
    locked = true;
    retryAfterSec = Math.ceil(GLOBAL_LOCK_MS / 1000);
  }
  return { locked, retryAfterSec, remaining: Math.max(0, MAX_FAILS - st.fails) };
}

export function recordSuccess(ip) {
  ipState.delete(ip);
}

/* ---------- 鉴权中间件 ---------- */
function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  if (!raw) return '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) {
      try { return decodeURIComponent(part.slice(idx + 1).trim()); } catch (e) { return part.slice(idx + 1).trim(); }
    }
  }
  return '';
}

export function extractToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  return readCookie(req, 'rb_token');
}

export async function requireAuth(req, res, next) {
  try {
    // 反向代理网关可能注入自己的 Authorization: Bearer 头（如网关令牌），
    // 此时应回退校验应用 Cookie 中的 rb_token，避免合法登录态被误判失效。
    const candidates = [];
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ')) candidates.push(header.slice(7).trim());
    candidates.push(readCookie(req, 'rb_token'));
    let payload = null;
    for (const t of candidates) {
      payload = verifyToken(t);
      if (payload) break;
    }
    if (!payload) {
      return res.status(401).json({ ok: false, code: 'UNAUTHORIZED', error: '未登录或登录已过期，请重新登录' });
    }
    const real = await db.get(
      'SELECT id, username, role, cred_version FROM rentbill_users WHERE id = ?',
      [payload.uid]
    );
    if (!real || real.username !== payload.u || Number(real.cred_version) !== Number(payload.v)) {
      return res.status(401).json({ ok: false, code: 'UNAUTHORIZED', error: '登录态已失效，请重新登录' });
    }
    let user = {
      id: Number(real.id), username: real.username, role: real.role,
      realId: Number(real.id), realRole: real.role,
      impersonating: false, readOnly: false,
    };
    if (payload.imp) {
      const target = await db.get('SELECT id, username, role FROM rentbill_users WHERE id = ?', [payload.imp]);
      if (!target || target.username !== payload.impu) {
        return res.status(401).json({ ok: false, code: 'UNAUTHORIZED', error: '身份模拟已失效，请重新登录' });
      }
      user = {
        id: Number(target.id), username: target.username, role: target.role,
        realId: Number(real.id), realRole: real.role,
        impersonating: true, readOnly: !!payload.ro,
      };
    }
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

export function requireAdmin(req, res, next) {
  const rr = req.user && req.user.realRole;
  if (rr !== 'admin' && rr !== 'superadmin') {
    return res.status(403).json({ ok: false, code: 'FORBIDDEN', error: '需要管理员权限' });
  }
  next();
}

export function requireSuperAdmin(req, res, next) {
  if (!req.user || req.user.realRole !== 'superadmin') {
    return res.status(403).json({ ok: false, code: 'FORBIDDEN', error: '需要超级管理员权限' });
  }
  next();
}

/** 普通管理员的「只读查看」模式：禁止一切写操作，放行退出只读接口 */
export function writeGuard(req, res, next) {
  if (req.user && req.user.readOnly && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)
      && !String(req.path).endsWith('/admin/stop-impersonate')) {
    return res.status(403).json({ ok: false, code: 'READ_ONLY', error: '当前为只读查看模式，不能修改数据' });
  }
  next();
}