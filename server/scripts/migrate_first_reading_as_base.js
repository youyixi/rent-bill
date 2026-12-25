/**
 * 迁移：将每个房间「首笔抄表」视为入住底数（用量=0，不产生费用）。
 *
 * 背景：电表/水表不是归零后计算的，入住时抄的第一笔读数只是表底数，
 *       不应作为用量计入账单。从第二笔起才按「本期 − 上期」计算用量。
 *
 * 幂等：仅当首笔记录仍满足「previous=0 且电表 usage>0 / 水表 previous<>current」时修正；
 *       重复执行不会二次改动已修正的数据。
 *
 * 用法：node scripts/migrate_first_reading_as_base.js
 * 执行前会把两张表整体备份到 artifact 目录（JSON），便于回滚。
 */
import mysql from 'mysql2/promise';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKUP_DIR = process.env.BACKUP_DIR ||
  '/root/.codebuddy/artifact/2f8a7d30-9c21-4f0b-1d9b-7e82b8adb000';

const conn = await mysql.createConnection({
  host: process.env.MYSQL_HOST || 'mysql6.sqlpub.com',
  port: Number(process.env.MYSQL_PORT || 3311),
  user: process.env.MYSQL_USER || 'rent_bill',
  password: process.env.MYSQL_PASSWORD || 'VxZ8UbMmUE7Y68Lm',
  database: process.env.MYSQL_DATABASE || 'rent_bill',
});

function ts() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

try {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = ts();

  // ---------- 备份 ----------
  const [elecAll] = await conn.query('SELECT * FROM rentbill_meter_readings ORDER BY id');
  const [waterAll] = await conn.query('SELECT * FROM rentbill_water_readings ORDER BY id');
  const backupPath = path.join(BACKUP_DIR, `readings_backup_${stamp}.json`);
  fs.writeFileSync(backupPath, JSON.stringify({
    backed_up_at: new Date().toISOString(),
    rentbill_meter_readings: elecAll,
    rentbill_water_readings: waterAll,
  }, null, 2));
  console.log(`[备份] 已写出 ${backupPath}（电表 ${elecAll.length} 条 / 水表 ${waterAll.length} 条）`);

  // ---------- 定位每个房间的首笔 ----------
  const [elecFirst] = await conn.query(`
    SELECT r.* FROM rentbill_meter_readings r
    JOIN (SELECT user_id, room_id, MIN(id) AS first_id FROM rentbill_meter_readings GROUP BY user_id, room_id) f
      ON r.id = f.first_id
    ORDER BY r.room_id`);
  const [waterFirst] = await conn.query(`
    SELECT w.* FROM rentbill_water_readings w
    JOIN (SELECT user_id, room_id, MIN(id) AS first_id FROM rentbill_water_readings GROUP BY user_id, room_id) f
      ON w.id = f.first_id
    ORDER BY w.room_id`);

  let elecFixed = 0, waterFixed = 0;

  // 电表首笔：usage=0 且 previous=current（已修正的会自然跳过）
  for (const r of elecFirst) {
    if (Number(r.usage) === 0 && Number(r.previous_reading) === Number(r.current_reading)) continue;
    await conn.query(
      'UPDATE rentbill_meter_readings SET `usage` = 0, previous_reading = current_reading WHERE id = ? AND user_id = ?',
      [r.id, r.user_id]
    );
    elecFixed++;
  }

  // 水表首笔：previous=current（使动态用量 current−previous = 0）
  for (const w of waterFirst) {
    if (Number(w.previous_reading) === Number(w.current_reading)) continue;
    await conn.query(
      'UPDATE rentbill_water_readings SET previous_reading = current_reading WHERE id = ? AND user_id = ?',
      [w.id, w.user_id]
    );
    waterFixed++;
  }

  console.log(`[迁移] 电表首笔修正 ${elecFixed} 条（共 ${elecFirst.length} 房间）`);
  console.log(`[迁移] 水表首笔修正 ${waterFixed} 条（共 ${waterFirst.length} 房间）`);

  // ---------- 校验 ----------
  const [elecCheck] = await conn.query(`
    SELECT COUNT(*) AS bad FROM rentbill_meter_readings r
    JOIN (SELECT user_id, room_id, MIN(id) AS first_id FROM rentbill_meter_readings GROUP BY user_id, room_id) f
      ON r.id = f.first_id
    WHERE r.\`usage\` <> 0 OR r.previous_reading <> r.current_reading`);
  const [waterCheck] = await conn.query(`
    SELECT COUNT(*) AS bad FROM rentbill_water_readings w
    JOIN (SELECT user_id, room_id, MIN(id) AS first_id FROM rentbill_water_readings GROUP BY user_id, room_id) f
      ON w.id = f.first_id
    WHERE w.previous_reading <> w.current_reading`);
  console.log(`[校验] 电表首笔异常剩余 ${elecCheck[0].bad} 条 / 水表首笔异常剩余 ${waterCheck[0].bad} 条`);
  if (elecCheck[0].bad || waterCheck[0].bad) process.exitCode = 1;
} finally {
  await conn.end();
}
