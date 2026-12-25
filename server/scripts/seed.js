import 'dotenv/config';
import { initDb, db } from '../src/db.js';
import * as svc from '../src/service.js';
import { ensureSeedAccounts, findUserByUsername } from '../src/users.js';

await initDb();
await ensureSeedAccounts();

// 演示数据默认归属 hello 账号，可用 --user=admin 指定其他账号
const argUser = (process.argv.find((a) => a.startsWith('--user=')) || '').slice(7) || 'hello';
const owner = await findUserByUsername(argUser);
if (!owner) { console.error('账号不存在：' + argUser); process.exit(1); }
const uid = owner.id;

const reset = process.argv.includes('--reset');
if (reset) {
  await db.run('DELETE FROM rentbill_bill_items WHERE user_id = ?', [uid]);
  await db.run('DELETE FROM rentbill_transactions WHERE user_id = ?', [uid]);
  await db.run('DELETE FROM rentbill_bills WHERE user_id = ?', [uid]);
  await db.run('DELETE FROM rentbill_meter_readings WHERE user_id = ?', [uid]);
  await db.run('DELETE FROM rentbill_rooms WHERE user_id = ?', [uid]);
  await db.run('DELETE FROM rentbill_properties WHERE user_id = ?', [uid]);
  console.log(`已清空账号 ${owner.username} 的旧数据`);
}

const existing = await db.get('SELECT COUNT(*) AS c FROM rentbill_properties WHERE user_id = ?', [uid]);
if (Number(existing.c) > 0 && !reset) {
  console.log(`账号 ${owner.username} 已有数据，跳过初始化（如需重置：node scripts/seed.js --reset --user=${owner.username}）`);
  await db.close();
  process.exit(0);
}

const today = svc.todayStr();

/* 1. 公寓 */
const p1 = await svc.createProperty(uid, { name: '坳新小区·富鑫公寓9号楼3层', address: '坳新小区 9 号楼 3 层', default_electricity_price: 1.2 });
const p2 = await svc.createProperty(uid, { name: '坳新小区·富鑫公寓9号楼4层', address: '坳新小区 9 号楼 4 层', default_electricity_price: 1.2 });

/* 2. 房间（合同结束日期以今天为基准生成，保证“即将到期合同”始终有演示数据） */
const d = (days) => svc.addDays(today, days);
const room303 = await svc.createRoom(uid, {
  property_id: p1.id, room_no: '303', tenant_name: '陈志强', tenant_phone: '13800001234',
  base_rent: 680, electricity_price: 1.2, contract_start: d(-350), contract_end: d(14),
});
const room302 = await svc.createRoom(uid, {
  property_id: p1.id, room_no: '302', tenant_name: '林晓梅', tenant_phone: '13900002222',
  base_rent: 650, electricity_price: 1.2, contract_start: d(-200), contract_end: d(180),
});
await svc.createRoom(uid, {
  property_id: p1.id, room_no: '301', tenant_name: '', tenant_phone: '',
  base_rent: 650, electricity_price: 1.2, contract_start: '', contract_end: '',
});
const room401 = await svc.createRoom(uid, {
  property_id: p2.id, room_no: '401', tenant_name: '周敏', tenant_phone: '13700003333',
  base_rent: 720, electricity_price: 1.2, contract_start: d(-150), contract_end: d(210),
});
await svc.createRoom(uid, {
  property_id: p2.id, room_no: '402', tenant_name: '', tenant_phone: '',
  base_rent: 720, electricity_price: 1.2, contract_start: '', contract_end: '',
});

/* 3. 抄表记录（2026-10-31 ~ 2026-11-29） */
const reading303 = await svc.addReading(room303.id, uid, {
  previous_reading: 910, current_reading: 1011, reading_date: '2026-11-29',
  period_start: '2026-10-31', period_end: '2026-11-29', electricity_price: 1.2,
});
const reading302 = await svc.addReading(room302.id, uid, {
  previous_reading: 880, current_reading: 920, reading_date: '2026-11-29',
  period_start: '2026-10-31', period_end: '2026-11-29', electricity_price: 1.2,
});
await svc.addReading(room401.id, uid, {
  previous_reading: 1200, current_reading: 1235, reading_date: '2026-11-29',
  period_start: '2026-10-31', period_end: '2026-11-29', electricity_price: 1.2,
});

/* 4. 账单 */
// ★ 核心示例账单：303 · 2026-12，总计 801.20
const bill303 = await svc.createBill(uid, {
  bill_type: 'receivable', property_id: p1.id, room_id: room303.id,
  period_start: '2026-12-01', period_end: '2026-12-31', due_date: '2026-12-01',
  rent_amount: 680, rent_discount: 20, reading_id: reading303.id,
  other_items: [{ item_name: '物业费', amount: 20, note: '' }],
  remark: '物业费 20', source: 'meter',
});

// 302 · 2026-12：已收（650 + 40×1.2 + 水费15 = 713.00）
const bill302 = await svc.createBill(uid, {
  bill_type: 'receivable', property_id: p1.id, room_id: room302.id,
  period_start: '2026-12-01', period_end: '2026-12-31', due_date: '2026-12-01',
  rent_amount: 650, rent_discount: 0, reading_id: reading302.id,
  other_items: [{ item_name: '水费', amount: 15, note: '' }],
  remark: '水费 15', source: 'meter',
});
await svc.updateBillStatus(bill302.id, uid, 'paid');
await db.run("UPDATE rentbill_bills SET paid_at = '2026-12-01 10:20:00' WHERE id = ? AND user_id = ?", [bill302.id, uid]);
await db.run('UPDATE rentbill_transactions SET txn_date = ? WHERE bill_id = ? AND user_id = ?', ['2026-12-01', bill302.id, uid]);

// 401 · 2026-12：待收（720 + 35×1.2 = 762.00）
await svc.createBill(uid, {
  bill_type: 'receivable', property_id: p2.id, room_id: room401.id,
  period_start: '2026-12-01', period_end: '2026-12-31', due_date: '2026-12-01',
  rent_amount: 720, rent_discount: 0, reading_id: (await db.get('SELECT id FROM rentbill_meter_readings WHERE room_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1', [room401.id, uid])).id,
  other_items: [], remark: '', source: 'meter',
});

// 付款账单示例：3层公共照明电费 45.00（待付）
await svc.createBill(uid, {
  bill_type: 'payable', property_id: p1.id,
  period_start: '2026-12-01', period_end: '2026-12-31', due_date: '2026-12-10',
  other_items: [{ item_name: '公共照明电费', amount: 45, note: '' }],
  remark: '12月楼梯灯公摊', source: 'manual',
});

/* 5. 今日流水示例（让工作台“今日收入 / 今日支出”有数据） */
await svc.createTransaction(uid, { type: 'income', category: '租金', amount: 300, property_id: p1.id, room_id: room302.id, txn_date: today, note: '302 补交租金差额' });
await svc.createTransaction(uid, { type: 'expense', category: '维修', amount: 120, property_id: p1.id, room_id: room303.id, txn_date: today, note: '303 热水器维修' });

console.log(`演示数据完成（账号 ${owner.username}）：2 个公寓、5 个房间、3 条抄表、4 张账单、2 条今日流水`);
console.log(`核心示例账单 303（2026-12）：ID=${bill303.id}，总计 ¥${(bill303.total_amount_cents / 100).toFixed(2)}`);
await db.close();