import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HTML2PDF_PY = path.resolve(__dirname, 'scripts', 'html2pdf.py');
const HTML2IMAGE_PY = path.resolve(__dirname, 'scripts', 'html2image.py');

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function fmtNum(n) {
  const v = Number(n || 0);
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
}

/** 按原 PDF 布局排序：先按房间尾号(01,02,03,05,06,07)，再按楼层(2,3,4,5,6)。 */
function sortByPdfLayout(rows) {
  return [...rows].sort((a, b) => {
    const ta = String(a.room_no).slice(-2), tb = String(b.room_no).slice(-2);
    if (ta !== tb) return ta.localeCompare(tb);
    return String(a.room_no).localeCompare(String(b.room_no));
  });
}

/* ---------- 统一卡片样式：电水合并 / 仅电 / 仅水 共用，按 types 过滤显示 ---------- */
function buildCombinedHtml(data) {
  const showElec = data.types.includes('electric');
  const showWater = data.types.includes('water');
  const sorted = sortByPdfLayout(data.rows);
  let elecDate = '', waterDate = '';
  for (const r of sorted) {
    if (!elecDate && r.electric && r.electric.reading_date) elecDate = r.electric.reading_date;
    if (!waterDate && r.water && r.water.reading_date) waterDate = r.water.reading_date;
  }
  const fmtDate = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    return m ? `${m[1]}年${m[2]}月${m[3]}日` : '—';
  };

  const showPrev = data.showPrevious !== false; // 默认展示上期/用量，兼容旧调用
  // 是否展示租户姓名：默认不展示（需要显式 showTenant=true 才显示）
  const showTenant = data.showTenant === true;
  const titleText = showElec && showWater ? '水电抄表公示' : (showElec ? '电表抄表公示' : '水表抄表公示');
  const cards = sorted.map((r) => {
    const roomTitle = esc(r.room_no);
    const tenant = showTenant && r.tenant_name && r.tenant_name !== r.room_no ? `<span class="tenant">租客：${esc(r.tenant_name)}</span>` : '';
    const meterRows = [];
    // 电表行：本期读数为主；上期与用量作为同一组小字，由 showPrev 一起控制
    if (showElec) {
      let elecBody;
      if (r.vacant) {
        elecBody = '<span class="vacant">空房</span>';
      } else if (r.electric) {
        const e = r.electric;
        const sub = showPrev
          ? `<span class="sub">上期 ${e.previous == null ? '—' : fmtNum(e.previous)} · 用量 ${e.usage == null ? '—' : fmtNum(e.usage)}</span>`
          : '';
        elecBody = `<span class="metric"><b>${fmtNum(e.reading)}</b><small>度</small></span>${sub}`;
      } else {
        elecBody = '<span class="vacant">—</span>';
      }
      meterRows.push(`<div class="meter-row"><span class="meter-tag elec-tag">电</span><div class="meter-body">${elecBody}</div></div>`);
    }
    // 水表行：本期读数为主；上期随 showPrev 隐藏，账期始终保留（账期非用量数据）
    if (showWater) {
      let waterBody;
      if (r.vacant) {
        waterBody = '<span class="vacant">空房</span>';
      } else if (r.water) {
        const w = r.water;
        const period = w.period_start && w.period_end ? `${esc(w.period_start)}~${esc(w.period_end)}` : '账期见账单';
        const subParts = [];
        if (showPrev) subParts.push(`上期 ${w.previous == null ? '—' : fmtNum(w.previous)}`);
        subParts.push(period);
        waterBody = `<span class="metric"><b>${fmtNum(w.reading)}</b><small>吨</small></span><span class="sub">${subParts.join(' · ')}</span>`;
      } else {
        waterBody = '<span class="vacant">无记录</span>';
      }
      meterRows.push(`<div class="meter-row"><span class="meter-tag water-tag">水</span><div class="meter-body">${waterBody}</div></div>`);
    }
    return `<div class="room-card">
      <div class="room-head"><span class="room-no">${roomTitle}</span>${tenant}</div>
      ${meterRows.join('')}
    </div>`;
  }).join('');

  // 图片导出底部留白提示：约等于一个房间卡片高度（合并更高）。PDF 忽略此属性。
  // 仅电/仅水一行读数 ≈ 105px@150dpi；水电合并两行读数 ≈ 125px@150dpi。
  const bottomPad = showElec && showWater ? 125 : 105;
  const unitText = showElec && showWater ? '度 / 吨' : (showElec ? '度' : '吨');
  const dateLine = [
    showElec ? `电表抄表：${esc(fmtDate(elecDate))}` : '',
    showWater ? `水表抄表：${esc(fmtDate(waterDate))}` : '',
  ].filter(Boolean).join(' &nbsp;|&nbsp; ');
  return `<section class="page page-combined" data-bottom-pad="${bottomPad}">
    <h1 class="title">${esc(data.property_name)} · ${titleText}</h1>
    <p class="subtitle">${esc(data.month)} 抄表汇总 &nbsp;|&nbsp; ${dateLine}</p>
    <div class="legend">
      <span>每间房列出${showElec && showWater ? '「电」「水」' : (showElec ? '「电表」' : '「水表」')}读数；${showElec ? '电表为本月数，' : ''}${showWater ? '水表为最近一次结算数。' : ''}单位：${unitText}，空房表示当月未抄表。${showPrev ? '小字含上期读数与用量/账期，便于核对。' : '本次未展示上期读数与用量（如需核对请开启上期显示）。'}</span>
    </div>
    <div class="room-grid">${cards}</div>
  </section>`;
}

function buildFullHtml(data) {
  // 三种类型统一使用卡片式布局（仅电/仅水时按 types 只渲染对应表）
  const parts = [buildCombinedHtml(data)];
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    @page { size: A4 portrait; margin: 18mm 14mm; }
    * { box-sizing: border-box; }
    body { font-family: "Noto Sans CJK SC", "Noto Sans SC", sans-serif; color: #111; margin: 0; }
    .page { break-after: page; }
    .page:last-child { break-after: auto; }
    .title { text-align: center; font-size: 20px; font-weight: 700; margin: 6px 0 18px; }
    .subtitle { text-align: center; font-size: 13px; color: #333; margin: 0 0 26px; }
    .subtitle.en { font-family: Arial, sans-serif; letter-spacing: 1px; }
    .grid-elec { display: grid; grid-template-columns: repeat(5, 1fr); row-gap: 34px; column-gap: 6px; margin-top: 10px; }
    .cell { font-size: 13px; line-height: 2; }
    .cell .room, .cell .fee { white-space: nowrap; }
    .vacant { color: #888; }
    .water-table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 14px; }
    .water-table th, .water-table td { padding: 14px 4px; text-align: center; border: none; }
    .water-table th { font-weight: 700; }
    .water-table .w-room { font-weight: 600; }
    .water-date { text-align: right; font-size: 12px; margin-top: 28px; }
    /* 电水合并单页样式（紧凑 5 列，30 间房一页内） */
    .page-combined .title { margin-bottom: 4px; font-size: 18px; }
    .page-combined .subtitle { font-size: 11px; margin-bottom: 10px; }
    .legend { background: #f4f6fb; border: 1px solid #e6eaf3; border-radius: 6px; padding: 6px 10px; margin: 0 0 10px; }
    .legend span { display: block; font-size: 10px; color: #475467; line-height: 1.6; }
    .room-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; }
    .room-card { border: 1px solid #e6eaf3; border-radius: 7px; overflow: hidden; break-inside: avoid; }
    .room-head { background: linear-gradient(135deg,#eef3ff,#f7f4ff); padding: 5px 8px; display: flex; align-items: center; justify-content: space-between; gap: 4px; }
    .room-no { font-size: 12px; font-weight: 700; color: #1d2939; }
    .tenant { font-size: 9px; color: #667085; }
    .meter-row { padding: 4px 8px; display: flex; align-items: center; gap: 6px; border-top: 1px solid #f0f2f6; }
    .meter-tag { flex-shrink: 0; font-size: 9.5px; font-weight: 700; color: #fff; border-radius: 4px; padding: 1px 5px; line-height: 1.5; }
    .elec-tag { background: #f79009; }
    .water-tag { background: #2f80ed; }
    .meter-body { display: flex; align-items: baseline; gap: 5px; flex-wrap: wrap; line-height: 1.35; }
    .metric b { font-size: 13px; color: #101828; font-variant-numeric: tabular-nums; }
    .metric small { font-size: 9px; color: #667085; margin-left: 1px; }
    .sub { font-size: 9px; color: #98a2b3; white-space: nowrap; }
    .vacant { color: #98a2b3; font-size: 10.5px; }
  </style></head><body>${parts.join('')}</body></html>`;
}

/** 生成抄表公示 PDF，返回 Buffer */
export function generateMeterSheetPdf(data) {
  const html = buildFullHtml(data);
  const res = spawnSync('python3.11', [HTML2PDF_PY], {
    input: Buffer.from(html, 'utf-8'),
    maxBuffer: 20 * 1024 * 1024,
    encoding: 'buffer',
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error('PDF 生成失败：' + (res.stderr ? res.stderr.toString().slice(-500) : '未知错误'));
  }
  return res.stdout;
}

/** 生成抄表公示图片（PNG/ZIP），与 PDF 使用同一份 HTML 与 WeasyPrint 渲染，视觉一致 */
export function generateMeterSheetImage(data) {
  const html = buildFullHtml(data);
  const res = spawnSync('python3.11', [HTML2IMAGE_PY], {
    input: Buffer.from(html, 'utf-8'),
    maxBuffer: 40 * 1024 * 1024,
    encoding: 'buffer',
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error('图片生成失败：' + (res.stderr ? res.stderr.toString().slice(-500) : '未知错误'));
  }
  return res.stdout;
}
