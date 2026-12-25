import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { initDb, db } from './db.js';
import * as svc from './service.js';
import { HttpError } from './service.js';
import {
  signToken, verifyPassword, DUMMY_HASH, loginGuard, recordFailure, recordSuccess,
  clientIp, requireAuth, requireAdmin, requireSuperAdmin, writeGuard, TOKEN_TTL,
} from './auth.js';
import {
  ensureSeedAccounts, findUserByUsername, normalizeUsername, publicUser,
  registerUser, listUsers, createUser, updateUser, deleteUser, isRegisterAllowed, setSetting, changeOwnPassword,
} from './users.js';
import { buildBillWorkbook, buildMeterWorkbook, xlsxHeaders } from './excel.js';
import { generateMeterSheetPdf, generateMeterSheetImage } from './pdf.js';
import { exportBackup, restoreBackup } from './backup.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.resolve(rootDir, '../client/dist');
const assetsDir = path.resolve(rootDir, 'assets');
// 运行时生成的文件（上传的收款码等）目录：容器部署时用 RB_DATA_DIR 指向可写目录
const dataDir = process.env.RB_DATA_DIR ? path.resolve(process.env.RB_DATA_DIR) : path.resolve(rootDir, 'data');
const uploadDir = path.join(dataDir, 'uploads');
const PORT = Number(process.env.PORT || 3200);
const HOST = process.env.HOST || '0.0.0.0';

fs.mkdirSync(uploadDir, { recursive: true });
const placeholderSrc = path.join(assetsDir, 'placeholder-qr.png');
if (fs.existsSync(placeholderSrc) && !fs.existsSync(path.join(uploadDir, 'placeholder-qr.png'))) {
  fs.copyFileSync(placeholderSrc, path.join(uploadDir, 'placeholder-qr.png'));
}

const dialect = await initDb();
const seeded = await ensureSeedAccounts();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '8mb' }));
app.use('/uploads', express.static(uploadDir, { maxAge: '7d' }));

const api = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function issueLogin(res, user) {
  const token = signToken(user);
  res.setHeader('Set-Cookie', `rb_token=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${TOKEN_TTL}`);
  return { token, user: publicUser(user), expiresIn: TOKEN_TTL };
}

function saveBase64Image(dataUrl) {
  const m = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new HttpError(400, '请上传 PNG / JPG / WEBP 格式的收款码图片');
  const buf = Buffer.from(m[2].replace(/\s/g, ''), 'base64');
  if (buf.length < 16) throw new HttpError(400, '图片内容无效');
  if (buf.length > 3 * 1024 * 1024) throw new HttpError(400, '图片大小不能超过 3MB');
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const name = `qr-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(uploadDir, name), buf);
  return '/uploads/' + name;
}

/* ===================== 登录 / 注册（公开） ===================== */
const LOGIN_DELAY_MS = 350;

api.get('/auth/config', wrap(async (req, res) => {
  res.json({ ok: true, data: { allowRegister: await isRegisterAllowed() } });
}));

api.post('/auth/login', wrap(async (req, res) => {
  const ip = clientIp(req);
  const guard = loginGuard(ip);
  if (!guard.allowed) {
    return res.status(429).json({ ok: false, code: 'RATE_LIMITED', error: `尝试次数过多，请 ${guard.retryAfterSec} 秒后再试`, retryAfterSec: guard.retryAfterSec });
  }
  const username = normalizeUsername(req.body && req.body.username);
  const password = String(req.body && req.body.password != null ? req.body.password : '');
  if (!username || !password) return res.status(400).json({ ok: false, code: 'BAD_REQUEST', error: '请输入账号和密码' });
  await new Promise((r) => setTimeout(r, LOGIN_DELAY_MS));
  const user = await findUserByUsername(username, true);
  let ok = false;
  if (user) ok = verifyPassword(password, user.password_hash);
  else verifyPassword(password, DUMMY_HASH);
  if (!ok) {
    const r = recordFailure(ip);
    if (r.locked) {
      return res.status(429).json({ ok: false, code: 'RATE_LIMITED', error: `密码错误次数过多，登录已锁定，请 ${r.retryAfterSec} 秒后再试`, retryAfterSec: r.retryAfterSec });
    }
    return res.status(401).json({ ok: false, code: 'BAD_CREDENTIALS', error: `账号或密码错误，还可尝试 ${r.remaining} 次` });
  }
  recordSuccess(ip);
  res.json({ ok: true, data: issueLogin(res, user) });
}));

api.post('/auth/register', wrap(async (req, res) => {
  const ip = clientIp(req);
  const guard = loginGuard(ip);
  if (!guard.allowed) {
    return res.status(429).json({ ok: false, code: 'RATE_LIMITED', error: `尝试次数过多，请 ${guard.retryAfterSec} 秒后再试`, retryAfterSec: guard.retryAfterSec });
  }
  if (!(await isRegisterAllowed())) {
    return res.status(403).json({ ok: false, code: 'REGISTER_DISABLED', error: '当前暂未开放注册，请联系管理员' });
  }
  const { username, password } = req.body || {};
  await new Promise((r) => setTimeout(r, LOGIN_DELAY_MS));
  const user = await registerUser({ username, password });
  res.status(201).json({ ok: true, data: issueLogin(res, user) });
}));

api.post('/auth/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'rb_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
  res.json({ ok: true, data: { ok: true } });
});

api.get('/auth/me', requireAuth, (req, res) => {
  res.json({ ok: true, data: {
    id: req.user.id, username: req.user.username, role: req.user.role,
    realId: req.user.realId, realRole: req.user.realRole,
    impersonating: req.user.impersonating, readOnly: req.user.readOnly,
  } });
});

/* 以下接口全部需要登录；只读查看模式下拦截所有写操作 */
api.use(requireAuth);
api.use(writeGuard);

api.get('/meta', (req, res) => {
  res.json({ ok: true, data: { appName: 'RentBill 公寓账单管理系统', version: '1.0.0' } });
});

/* ===================== 个人设置 ===================== */
api.get('/settings', wrap(async (req, res) => {
  res.json({ ok: true, data: await svc.getUserSettings(req.user.id) });
}));

api.put('/settings/electricity', wrap(async (req, res) => {
  const data = await svc.updateDefaultElectricityPrice(req.user.id, (req.body || {}).defaultElectricityPrice);
  res.json({ ok: true, data });
}));

api.put('/settings/water', wrap(async (req, res) => {
  const data = await svc.updateDefaultWaterPrice(req.user.id, (req.body || {}).defaultWaterPrice);
  res.json({ ok: true, data });
}));

api.put('/settings/net-profit', wrap(async (req, res) => {
  const data = await svc.updateShowNetProfit(req.user.id, (req.body || {}).show);
  res.json({ ok: true, data });
}));

api.post('/settings/password', wrap(async (req, res) => {
  const { oldPassword, newPassword } = req.body || {};
  const data = await changeOwnPassword(req.user.id, { oldPassword, newPassword });
  res.json({ ok: true, data });
}));

api.post('/settings/qr', wrap(async (req, res) => {
  const qrPath = saveBase64Image((req.body || {}).image);
  const data = await svc.updateGlobalQr(req.user.id, qrPath);
  res.json({ ok: true, data });
}));

/* ===================== 公寓 / 房源组 ===================== */
api.get('/properties', wrap(async (req, res) => {
  res.json({ ok: true, data: await svc.listProperties(req.user.id) });
}));
api.post('/properties', wrap(async (req, res) => {
  res.status(201).json({ ok: true, data: await svc.createProperty(req.user.id, req.body || {}) });
}));
api.put('/properties/:id', wrap(async (req, res) => {
  res.json({ ok: true, data: await svc.updateProperty(Number(req.params.id), req.user.id, req.body || {}) });
}));
api.delete('/properties/:id', wrap(async (req, res) => {
  res.json({ ok: true, data: await svc.deleteProperty(Number(req.params.id), req.user.id) });
}));
api.post('/properties/:id/qr', wrap(async (req, res) => {
  const qrPath = saveBase64Image((req.body || {}).image);
  res.json({ ok: true, data: await svc.updatePropertyQr(Number(req.params.id), req.user.id, qrPath) });
}));

/* ===================== 房间 ===================== */
api.get('/rooms', wrap(async (req, res) => {
  res.json({ ok: true, data: await svc.listRooms(req.user.id, { property_id: req.query.property_id, filter: req.query.filter, q: req.query.q }) });
}));
api.post('/rooms', wrap(async (req, res) => {
  res.status(201).json({ ok: true, data: await svc.createRoom(req.user.id, req.body || {}) });
}));
api.get('/rooms/:id', wrap(async (req, res) => {
  res.json({ ok: true, data: await svc.getRoomDetail(Number(req.params.id), req.user.id) });
}));
api.put('/rooms/:id', wrap(async (req, res) => {
  res.json({ ok: true, data: await svc.updateRoom(Number(req.params.id), req.user.id, req.body || {}) });
}));
api.delete('/rooms/:id', wrap(async (req, res) => {
  res.json({ ok: true, data: await svc.deleteRoom(Number(req.params.id), req.user.id) });
}));
api.post('/rooms/:id/checkout', wrap(async (req, res) => {
  res.json({ ok: true, data: await svc.checkoutRoom(Number(req.params.id), req.user.id, req.body || {}) });
}));
api.post('/rooms/:id/readings', wrap(async (req, res) => {
  res.status(201).json({ ok: true, data: await svc.addReading(Number(req.params.id), req.user.id, req.body || {}) });
}));
api.post('/readings/batch', wrap(async (req, res) => {
  res.status(201).json({ ok: true, data: await svc.addReadingsBatch(req.user.id, req.body || {}) });
}));

/* ===================== 水表抄表 ===================== */
api.get('/rooms/:id/water-readings', wrap(async (req, res) => {
  res.json({ ok: true, data: await svc.listWaterReadings(req.user.id, Number(req.params.id)) });
}));
api.post('/rooms/:id/water-readings', wrap(async (req, res) => {
  res.status(201).json({ ok: true, data: await svc.addWaterReading(Number(req.params.id), req.user.id, req.body || {}) });
}));
api.post('/water-readings/batch', wrap(async (req, res) => {
  res.status(201).json({ ok: true, data: await svc.addWaterReadingsBatch(req.user.id, req.body || {}) });
}));
api.get('/water-readings/latest', wrap(async (req, res) => {
  res.json({ ok: true, data: await svc.getLatestWaterByProperty(req.user.id, req.query.property_id) });
}));

/* ===================== 账单 ===================== */
api.get('/bills/export.xlsx', wrap(async (req, res) => {
  const ids = String(req.query.ids || '').split(',').map((x) => Number(x)).filter((x) => x > 0);
  if (!ids.length) throw new HttpError(400, '请选择要导出的账单');
  const rows = await svc.getExportRows(req.user.id, { ids });
  const buf = buildBillWorkbook(rows);
  res.set(xlsxHeaders(`rentbill-bills-${svc.todayStr()}.xlsx`));
  res.send(buf);
}));

api.post('/bills/batch-status', wrap(async (req, res) => {
  const { ids, status } = req.body || {};
  res.json({ ok: true, data: await svc.batchUpdateBillStatus(req.user.id, ids, status) });
}));

api.post('/bills/batch-delete', wrap(async (req, res) => {
  const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.map(Number).filter((x) => x > 0) : [];
  if (!ids.length) throw new HttpError(400, '请选择要删除的账单');
  res.json({ ok: true, data: await svc.batchDeleteBills(req.user.id, ids) });
}));

api.post('/bills/generate', wrap(async (req, res) => {
  const { property_id, period, due_date, overrides, water_source, electricity_price } = req.body || {};
  res.json({ ok: true, data: await svc.generateBillsForPeriod(req.user.id, { property_id, period, due_date, overrides, water_source, electricity_price }) });
}));

api.get('/bills', wrap(async (req, res) => {
  const data = await svc.listBills(req.user.id, {
    type: req.query.type, status: req.query.status, fee_type: req.query.fee_type, source: req.query.source,
    property_id: req.query.property_id, period: req.query.period, sort: req.query.sort, q: req.query.q,
  });
  res.json({ ok: true, data });
}));

api.post('/bills', wrap(async (req, res) => {
  res.status(201).json({ ok: true, data: await svc.createBill(req.user.id, req.body || {}) });
}));

api.get('/bills/:id', wrap(async (req, res) => {
  res.json({ ok: true, data: await svc.getBillDetail(Number(req.params.id), req.user.id) });
}));

api.put('/bills/:id/status', wrap(async (req, res) => {
  const status = (req.body || {}).status;
  res.json({ ok: true, data: await svc.updateBillStatus(Number(req.params.id), req.user.id, status) });
}));

api.delete('/bills/:id', wrap(async (req, res) => {
  res.json({ ok: true, data: await svc.deleteBill(Number(req.params.id), req.user.id) });
}));

api.get('/bills/:id/export.xlsx', wrap(async (req, res) => {
  const rows = await svc.getExportRows(req.user.id, { ids: [Number(req.params.id)] });
  if (!rows.length) throw new HttpError(404, '账单不存在');
  const b = rows[0];
  const buf = buildBillWorkbook(rows);
  res.set(xlsxHeaders(`账单-${b.room_no || ''}-${b.period_start}-${b.period_end}.xlsx`));
  res.send(buf);
}));

/* ===================== 流水 ===================== */
api.get('/transactions', wrap(async (req, res) => {
  res.json({ ok: true, data: await svc.listTransactions(req.user.id, { property_id: req.query.property_id, limit: req.query.limit }) });
}));
api.post('/transactions', wrap(async (req, res) => {
  res.status(201).json({ ok: true, data: await svc.createTransaction(req.user.id, req.body || {}) });
}));
api.delete('/transactions/:id', wrap(async (req, res) => {
  res.json({ ok: true, data: await svc.deleteTransaction(req.user.id, Number(req.params.id)) });
}));

/* ===================== 首页 ===================== */
api.get('/overview', wrap(async (req, res) => {
  res.json({ ok: true, data: await svc.getOverview(req.user.id, { property_id: req.query.property_id }) });
}));

/* ===================== 导出报表 ===================== */
api.get('/reports/bills.xlsx', wrap(async (req, res) => {
  const rows = await svc.getExportRows(req.user.id, {
    property_id: req.query.property_id, period: req.query.period, type: req.query.type === 'payable' || req.query.type === 'receivable' ? req.query.type : undefined,
  });
  if (!rows.length) throw new HttpError(404, '当前筛选条件下没有账单可导出');
  const buf = buildBillWorkbook(rows);
  res.set(xlsxHeaders(`RentBill-全部账单-${svc.todayStr()}.xlsx`));
  res.send(buf);
}));

api.get('/reports/meter-template.xlsx', wrap(async (req, res) => {
  const rows = await svc.getMeterTemplateRows(req.user.id, { property_id: req.query.property_id });
  const buf = buildMeterWorkbook(rows);
  res.set(xlsxHeaders(`抄表清单-${svc.todayStr()}.xlsx`));
  res.send(buf);
}));

/* 抄表公示 PDF（电表 / 水表 / 两者合并） */
api.get('/reports/meter-sheet.pdf', wrap(async (req, res) => {
  const propertyId = Number(req.query.property_id) || 0;
  const month = String(req.query.month || '');
  const typeRaw = String(req.query.type || 'electric');
  const types = typeRaw === 'both' ? ['electric', 'water'] : (typeRaw === 'water' ? ['water'] : ['electric']);
  const showPrevious = String(req.query.show_previous || '1') !== '0';
  const showTenant = String(req.query.show_tenant || '0') === '1';
  const data = await svc.getMeterSheetData(req.user.id, { property_id: propertyId, month });
  data.types = types;
  data.showPrevious = showPrevious;
  data.showTenant = showTenant;
  const buf = generateMeterSheetPdf(data);
  const name = `抄表公示-${data.property_name}-${month}-${typeRaw}.pdf`;
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="meter-sheet.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`,
  });
  res.send(buf);
}));

api.get('/reports/meter-sheet.image', wrap(async (req, res) => {
  const propertyId = Number(req.query.property_id) || 0;
  const month = String(req.query.month || '');
  const typeRaw = String(req.query.type || 'electric');
  const types = typeRaw === 'both' ? ['electric', 'water'] : (typeRaw === 'water' ? ['water'] : ['electric']);
  const showPrevious = String(req.query.show_previous || '1') !== '0';
  const showTenant = String(req.query.show_tenant || '0') === '1';
  const data = await svc.getMeterSheetData(req.user.id, { property_id: propertyId, month });
  data.types = types;
  data.showPrevious = showPrevious;
  data.showTenant = showTenant;
  const buf = generateMeterSheetImage(data);
  const isZip = buf.slice(0, 2).toString() === 'PK';
  const ext = isZip ? 'zip' : 'png';
  const name = `抄表公示-${data.property_name}-${month}-${typeRaw}.${ext}`;
  res.set({
    'Content-Type': isZip ? 'application/zip' : 'image/png',
    'Content-Disposition': `attachment; filename="meter-sheet.${ext}"; filename*=UTF-8''${encodeURIComponent(name)}`,
  });
  res.send(buf);
}));

/* ===================== 数据备份 / 恢复 ===================== */
api.get('/backup/export', wrap(async (req, res) => {
  const data = await exportBackup(req.user.id, req.user.username);
  const name = `RentBill-备份-${svc.todayStr()}.json`;
  res.set({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Disposition': `attachment; filename="rentbill-backup.json"; filename*=UTF-8''${encodeURIComponent(name)}`,
  });
  res.send(JSON.stringify(data, null, 2));
}));

api.post('/backup/restore', wrap(async (req, res) => {
  const data = await restoreBackup(req.user.id, req.body && req.body.backup ? req.body.backup : req.body);
  res.json({ ok: true, data });
}));

/* ===================== 管理员 ===================== */
api.use('/admin', requireAdmin);

api.post('/admin/users/:id/impersonate', requireSuperAdmin, wrap(async (req, res) => {
  const target = await db.get('SELECT id, username, role FROM rentbill_users WHERE id = ?', [Number(req.params.id)]);
  if (!target) throw new HttpError(404, '账号不存在');
  if (Number(target.id) === Number(req.user.realId)) throw new HttpError(400, '不能切换到自己当前的账号');
  const readOnly = !!(req.body && req.body.read_only);
  const real = await db.get('SELECT id, username, role, cred_version FROM rentbill_users WHERE id = ?', [req.user.realId]);
  const token = signToken(real, {
    impersonate: { id: target.id, username: target.username, role: target.role },
    readOnly,
  });
  res.setHeader('Set-Cookie', `rb_token=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${TOKEN_TTL}`);
  res.json({ ok: true, data: {
    token,
    user: {
      id: Number(target.id), username: target.username, role: target.role,
      realId: Number(real.id), realRole: real.role,
      impersonating: true, readOnly,
    },
  } });
}));

api.post('/admin/stop-impersonate', wrap(async (req, res) => {
  const real = await db.get('SELECT * FROM rentbill_users WHERE id = ?', [req.user.realId || req.user.id]);
  if (!real) throw new HttpError(401, '登录态已失效，请重新登录');
  const token = signToken(real);
  res.setHeader('Set-Cookie', `rb_token=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${TOKEN_TTL}`);
  res.json({ ok: true, data: { token, user: publicUser(real) } });
}));

api.get('/admin/users', wrap(async (req, res) => {
  res.json({ ok: true, data: await listUsers() });
}));
api.post('/admin/users', wrap(async (req, res) => {
  const { username, password, role } = req.body || {};
  res.status(201).json({ ok: true, data: await createUser({ username, password, role }) });
}));
api.put('/admin/users/:id', wrap(async (req, res) => {
  const { password, role } = req.body || {};
  res.json({ ok: true, data: await updateUser(Number(req.params.id), { password, role }, req.user) });
}));
api.delete('/admin/users/:id', wrap(async (req, res) => {
  res.json({ ok: true, data: await deleteUser(Number(req.params.id), req.user) });
}));
api.get('/admin/settings', wrap(async (req, res) => {
  res.json({ ok: true, data: { allowRegister: await isRegisterAllowed() } });
}));
api.put('/admin/settings', wrap(async (req, res) => {
  const raw = req.body && req.body.allowRegister;
  if (typeof raw !== 'boolean') throw new HttpError(400, '参数 allowRegister 应为布尔值');
  const v = await setSetting('allow_register', raw ? '1' : '0', 0);
  res.json({ ok: true, data: { allowRegister: v === '1' } });
}));

app.use('/api', api);
app.use('/api', (req, res) => res.status(404).json({ ok: false, error: '接口不存在' }));

/* 前端静态资源 */
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir, { index: false, maxAge: '1h' }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
} else {
  app.get('/', (req, res) => res.type('text/plain; charset=utf-8').send('RentBill API 已启动，前端尚未构建。'));
}

/* 统一错误处理 */
app.use((err, req, res, next) => {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ ok: false, code: err.code, error: err.message });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ ok: false, code: 'BAD_REQUEST', error: '请求体格式错误' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ ok: false, code: 'TOO_LARGE', error: '上传内容过大' });
  }
  console.error('[ERROR]', err);
  res.status(500).json({ ok: false, error: '服务器内部错误' });
});

const server = app.listen(PORT, HOST, () => {
  console.log(`[RentBill] listening on http://${HOST}:${PORT} (db: ${dialect}${db.net ? `/${db.net.mode}` : ''}, data: ${dataDir}, seed admin: ${seeded.admin}, demo user: ${seeded.demo})`);
});

function shutdown() {
  server.close(async () => {
    try { await db.close(); } catch (e) { /* ignore */ }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);