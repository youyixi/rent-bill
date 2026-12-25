import * as XLSX from 'xlsx';

/* ============================================================
 * Excel 导出（SheetJS）
 * - 账单明细：单张 / 批量 / 全部账单共用同一套字段
 * - 抄表清单：房号 + 上期读数 + 本期读数（空，供下次批量导入填写）
 * ============================================================ */

const yuan = (c) => Math.round(Number(c || 0)) / 100;

function setColFormats(ws, moneyCols, numCols, rowCount) {
  for (let r = 1; r <= rowCount; r++) {
    for (const c of moneyCols) {
      const addr = XLSX.utils.encode_cell({ r, c });
      if (ws[addr] && ws[addr].t === 'n') ws[addr].z = '0.00';
    }
    for (const c of numCols) {
      const addr = XLSX.utils.encode_cell({ r, c });
      if (ws[addr] && ws[addr].t === 'n') ws[addr].z = '0.##';
    }
  }
}

export function buildBillWorkbook(rows) {
  const header = [
    '公寓', '房号', '租客', '账单周期', '交租日',
    '上期读数', '本期读数', '用量', '电价', '电费',
    '水上期读数', '水本期读数', '用水量', '水价', '水费', '水账期',
    '标准房租', '减免', '实收房租', '其他费用', '备注', '总计',
    '账单类型', '状态', '账单来源', '其他费用明细',
  ];
  const data = rows.map((b) => [
    b.property_name || '',
    b.room_no || '',
    b.tenant_name || '',
    `${b.period_start} 至 ${b.period_end}`,
    b.due_date || '',
    b.previous_reading == null ? '' : Number(b.previous_reading),
    b.current_reading == null ? '' : Number(b.current_reading),
    Number(b.electricity_usage || 0),
    Number(b.electricity_price || 0),
    yuan(b.electricity_amount_cents),
    b.water_previous_reading == null ? '' : Number(b.water_previous_reading),
    b.water_current_reading == null ? '' : Number(b.water_current_reading),
    Number(b.water_usage || 0),
    Number(b.water_price || 0),
    yuan(b.water_amount_cents),
    (b.water_period_start && b.water_period_end) ? `${b.water_period_start} 至 ${b.water_period_end}` : '',
    yuan(b.rent_amount_cents),
    yuan(b.rent_discount_cents),
    yuan(b.actual_rent_cents),
    yuan(b.other_fee_cents),
    b.remark || '',
    yuan(b.total_amount_cents),
    b.bill_type === 'payable' ? '付款账单' : '收款账单',
    b.status_label || (b.status === 'paid' ? '已收' : '待收'),
    b.source_label || '',
    b.other_fee_text || (b.other_items || []).map((x) => `${x.item_name} ${(Number(x.amount_cents) / 100).toFixed(2)}`).join('；'),
  ]);
  const ws = XLSX.utils.aoa_to_sheet([header, ...data]);
  ws['!cols'] = [
    { wch: 26 }, { wch: 8 }, { wch: 10 }, { wch: 24 }, { wch: 12 },
    { wch: 10 }, { wch: 10 }, { wch: 8 }, { wch: 7 }, { wch: 10 },
    { wch: 10 }, { wch: 10 }, { wch: 8 }, { wch: 7 }, { wch: 10 }, { wch: 24 },
    { wch: 10 }, { wch: 8 }, { wch: 10 }, { wch: 10 }, { wch: 24 }, { wch: 10 },
    { wch: 10 }, { wch: 8 }, { wch: 10 }, { wch: 26 },
  ];
  // 金额列（0基索引）：电费(9) 水费(14) 标准房租(16) 减免(17) 实收房租(18) 其他费用(19) 总计(21)
  // 读数/用量/电价(5-8)，水上期/本期/用水/水价(10-13)
  setColFormats(ws, [9, 14, 16, 17, 18, 19, 21], [5, 6, 7, 8, 10, 11, 12, 13], data.length);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '账单明细');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

export function buildMeterWorkbook(rows) {
  const header = ['公寓', '房号', '租客', '上期读数', '本期读数', '状态', '电价'];
  const data = rows.map((r) => [
    r.property_name || '', r.room_no || '', r.tenant_name || '',
    Number(r.previous_reading || 0), '', r.status_label || '', Number(r.electricity_price || 0),
  ]);
  const ws = XLSX.utils.aoa_to_sheet([header, ...data]);
  ws['!cols'] = [{ wch: 26 }, { wch: 8 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 10 }, { wch: 7 }];
  setColFormats(ws, [], [3, 4, 6], data.length);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '抄表清单');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

export function xlsxHeaders(filename) {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  return {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
  };
}