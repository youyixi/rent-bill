import html2canvas from 'html2canvas';
import JSZip from 'jszip';
import { yuanPlain, fmtNum } from './api.js';

/* ============================================================
 * 账单卡片图片生成（与账单详情页视觉严格一致）
 * 用内联样式构建独立的离屏 DOM，再用 html2canvas 输出 PNG。
 * ============================================================ */

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const TAG_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px;margin-right:2px"><path d="M20.6 13.4l-7.2 7.2a2 2 0 01-2.8 0L3 13V3h10l7.6 7.6a2 2 0 010 2.8z"/><circle cx="7.5" cy="7.5" r="1.3"/></svg>';

function feeRowsHtml(b) {
  let html = '';
  if (b.rent_amount_cents > 0 || b.bill_type !== 'payable') {
    const disc = b.rent_discount_cents > 0
      ? `<div style="margin-top:6px;"><span style="display:inline-flex;align-items:center;background:#eaf3ff;color:#3b82f6;font-size:12.5px;font-weight:600;padding:3px 9px;border-radius:999px;line-height:1.5;white-space:nowrap;">${TAG_ICON}减免 ${yuanPlain(b.rent_discount_cents)}</span></div>`
      : '';
    html += `<div style="padding:13px 0 4px;border-bottom:1px solid #f5f5f5;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
        <div style="font-size:15.5px;font-weight:600;color:#111;padding-top:2px;">租金</div>
        <div style="text-align:right;flex-shrink:0;"><div style="font-size:16px;font-weight:700;color:#111;line-height:1.5;">${yuanPlain(b.rent_amount_cents)}</div>${disc}</div>
      </div>
    </div>`;
  }
  if (b.electricity_amount_cents > 0 || b.electricity_usage > 0 || b.electricity_price > 0) {
    const hasReading = b.previous_reading != null && b.current_reading != null;
    const sub = [];
    if (hasReading) sub.push(`房间用量：${fmtNum(b.electricity_usage)}度（${fmtNum(b.previous_reading)} - ${fmtNum(b.current_reading)}）`);
    else sub.push(`房间用量：${fmtNum(b.electricity_usage)}度`);
    if (b.reading_period_start && b.reading_period_end) sub.push(`${b.reading_period_start} 至 ${b.reading_period_end}`);
    html += `<div style="padding:13px 0 4px;border-bottom:1px solid #f5f5f5;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
        <div style="font-size:15.5px;font-weight:600;color:#111;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding-top:2px;">电费<span style="display:inline-flex;align-items:center;background:#f3f4f6;color:#6b7280;font-size:12.5px;font-weight:500;padding:2px 9px;border-radius:999px;line-height:1.5;white-space:nowrap;">单价 ${fmtNum(b.electricity_price)}元/度</span></div>
        <div style="text-align:right;flex-shrink:0;"><div style="font-size:16px;font-weight:700;color:#111;line-height:1.5;">${yuanPlain(b.electricity_amount_cents)}</div></div>
      </div>
      ${sub.map((s) => `<div style="font-size:13px;color:#6b7280;line-height:1.75;margin-top:2px;">${esc(s)}</div>`).join('')}
    </div>`;
  }
  if (b.water_amount_cents > 0 || b.water_usage > 0 || b.water_price > 0) {
    const hasReading = b.water_previous_reading != null && b.water_current_reading != null;
    const sub = [];
    if (hasReading) sub.push(`房间用量：${fmtNum(b.water_usage)}吨（${fmtNum(b.water_previous_reading)} - ${fmtNum(b.water_current_reading)}）`);
    else sub.push(`房间用量：${fmtNum(b.water_usage)}吨`);
    if (b.water_period_start && b.water_period_end) sub.push(`${b.water_period_start} 至 ${b.water_period_end}`);
    html += `<div style="padding:13px 0 4px;border-bottom:1px solid #f5f5f5;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
        <div style="font-size:15.5px;font-weight:600;color:#111;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding-top:2px;">水费<span style="display:inline-flex;align-items:center;background:#f3f4f6;color:#6b7280;font-size:12.5px;font-weight:500;padding:2px 9px;border-radius:999px;line-height:1.5;white-space:nowrap;">单价 ${fmtNum(b.water_price)}元/吨</span></div>
        <div style="text-align:right;flex-shrink:0;"><div style="font-size:16px;font-weight:700;color:#111;line-height:1.5;">${yuanPlain(b.water_amount_cents)}</div></div>
      </div>
      ${sub.map((s) => `<div style="font-size:13px;color:#6b7280;line-height:1.75;margin-top:2px;">${esc(s)}</div>`).join('')}
    </div>`;
  }
  (b.items || []).forEach((it) => {
    const isDeduct = Number(it.amount_cents) < 0;
    const nameHtml = isDeduct
      ? `${esc(it.item_name)}<span style="display:inline-flex;align-items:center;background:#eaf3ff;color:#3b82f6;font-size:12px;font-weight:600;padding:2px 8px;border-radius:999px;line-height:1.5;margin-left:6px;vertical-align:2px;">减免</span>`
      : esc(it.item_name);
    html += `<div style="padding:13px 0 4px;border-bottom:1px solid #f5f5f5;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
        <div style="font-size:15.5px;font-weight:600;color:#111;padding-top:2px;">${nameHtml}</div>
        <div style="font-size:16px;font-weight:700;color:#111;line-height:1.5;flex-shrink:0;">${yuanPlain(Math.abs(Number(it.amount_cents)))}</div>
      </div>
      ${it.note ? `<div style="font-size:13px;color:#6b7280;line-height:1.75;margin-top:2px;">${esc(it.note)}</div>` : ''}
    </div>`;
  });
  return html;
}

export function buildBillHtml(b) {
  const card = (inner, extra = '') => `<div style="background:#ffffff;border-radius:12px;padding:16px;margin-bottom:12px;${extra}">${inner}</div>`;
  const row = (label, val) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:6px 0;font-size:15px;line-height:1.6;"><span style="color:#444;">${esc(label)}</span><span style="color:#111;font-weight:500;text-align:right;">${esc(val)}</span></div>`;

  let html = '';
  html += card(`<div style="font-size:17px;font-weight:800;text-align:center;line-height:1.5;color:#111;word-break:break-all;">${esc(b.full_name)}</div>`);
  html += card(row('交租日', b.due_date) + row('账单周期', `${b.period_start} 至 ${b.period_end}`));
  html += card(`<div style="font-size:15px;font-weight:600;color:#222;padding-bottom:11px;border-bottom:1px solid #f0f0f0;">费用明细</div>${feeRowsHtml(b)}`);
  html += card(`<div style="display:flex;justify-content:space-between;align-items:center;font-size:17px;font-weight:800;color:#e53935;"><span>总计</span><span>${yuanPlain(b.total_amount_cents)}</span></div>`);
  if (b.remark) html += card(`<div style="font-size:15px;color:#111;line-height:1.65;word-break:break-word;">备注：${esc(b.remark)}</div>`);
  if (b.bill_type !== 'payable') {
    html += card(`<img src="${esc(b.qr_code_path || '/uploads/placeholder-qr.png')}" crossorigin="anonymous" style="width:140px;height:140px;object-fit:contain;display:block;background:#fff;" /><div style="font-size:15px;color:#111;margin-top:12px;line-height:1.6;">长按识别二维码，完成支付</div>`);
  }
  return `<div style="width:360px;background:#f5f5f5;padding:12px;box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Microsoft YaHei','Noto Sans SC',sans-serif;-webkit-font-smoothing:antialiased;">${html}</div>`;
}

/** 渲染单张账单为 PNG Blob */
export async function renderBillBlob(bill) {
  const holder = document.createElement('div');
  holder.style.cssText = 'position:fixed;left:-99999px;top:0;z-index:-1;';
  holder.innerHTML = buildBillHtml(bill);
  document.body.appendChild(holder);
  try {
    // 等二维码图片加载
    const imgs = Array.from(holder.querySelectorAll('img'));
    await Promise.all(imgs.map((img) => (img.complete ? Promise.resolve() : new Promise((res) => { img.onload = res; img.onerror = res; }))));
    await new Promise((r) => setTimeout(r, 60));
    const target = holder.firstElementChild;
    const canvas = await html2canvas(target, { backgroundColor: '#f5f5f5', scale: 2, useCORS: true, logging: false });
    return await new Promise((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('图片生成失败'))), 'image/png');
    });
  } finally {
    holder.remove();
  }
}

export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function billFileName(b) {
  return `账单-${b.room_no || '公寓'}-${b.period_start}-${b.period_end}.png`;
}

/** 批量渲染多张账单并打包为 ZIP 下载 */
export async function downloadBillsZip(bills, onProgress) {
  const zip = new JSZip();
  const used = {};
  for (let i = 0; i < bills.length; i++) {
    const b = bills[i];
    if (onProgress) onProgress(i + 1, bills.length);
    const blob = await renderBillBlob(b);
    let name = billFileName(b);
    if (used[name]) { used[name] += 1; name = name.replace(/\.png$/, `-${used[name]}.png`); } else { used[name] = 1; }
    zip.file(name, blob);
  }
  const out = await zip.generateAsync({ type: 'blob' });
  saveBlob(out, `账单图片-${bills.length}张.zip`);
}

/** 纯文本账单（复制兜底） */
export function billText(b) {
  const lines = [];
  lines.push(`【${b.bill_type === 'payable' ? '付款' : '收款'}账单】${b.full_name}`);
  lines.push(`交租日：${b.due_date}`);
  lines.push(`账单周期：${b.period_start} 至 ${b.period_end}`);
  lines.push('');
  if (b.rent_amount_cents > 0 || b.bill_type !== 'payable') {
    let s = `租金：${yuanPlain(b.rent_amount_cents)}`;
    if (b.rent_discount_cents > 0) s += `（减免 ${yuanPlain(b.rent_discount_cents)}，实收 ${yuanPlain(b.rent_amount_cents - b.rent_discount_cents)}）`;
    lines.push(s);
  }
  if (b.electricity_amount_cents > 0 || b.electricity_usage > 0) {
    let s = `电费：${yuanPlain(b.electricity_amount_cents)}（单价 ${fmtNum(b.electricity_price)}元/度`;
    if (b.previous_reading != null && b.current_reading != null) s += `，房间用量：${fmtNum(b.electricity_usage)}度（${fmtNum(b.previous_reading)} - ${fmtNum(b.current_reading)}）`;
    else s += `，房间用量：${fmtNum(b.electricity_usage)}度`;
    if (b.reading_period_start && b.reading_period_end) s += `，${b.reading_period_start} 至 ${b.reading_period_end}`;
    s += '）';
    lines.push(s);
  }
  if (b.water_amount_cents > 0 || b.water_usage > 0) {
    let s = `水费：${yuanPlain(b.water_amount_cents)}（单价 ${fmtNum(b.water_price)}元/吨`;
    if (b.water_previous_reading != null && b.water_current_reading != null) s += `，房间用量：${fmtNum(b.water_usage)}吨（${fmtNum(b.water_previous_reading)} - ${fmtNum(b.water_current_reading)}）`;
    else s += `，房间用量：${fmtNum(b.water_usage)}吨`;
    if (b.water_period_start && b.water_period_end) s += `，${b.water_period_start} 至 ${b.water_period_end}`;
    s += '）';
    lines.push(s);
  }
  (b.items || []).forEach((it) => lines.push(Number(it.amount_cents) < 0 ? `${it.item_name}（减免）：${yuanPlain(Math.abs(it.amount_cents))}` : `${it.item_name}：${yuanPlain(it.amount_cents)}`));
  lines.push(`总计：${yuanPlain(b.total_amount_cents)} 元`);
  if (b.remark) lines.push(`备注：${b.remark}`);
  if (b.bill_type !== 'payable') lines.push('长按识别二维码，完成支付');
  return lines.join('\n');
}