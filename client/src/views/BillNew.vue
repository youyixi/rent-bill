<template>
  <div style="padding-bottom:30px">
    <SubTop :title="billType === 'payable' ? '新增付款账单' : '生成账单'" fallback="/bills" />
    <div class="page" style="padding-top:12px">
      <div class="seg-big">
        <button type="button" :class="{ active: billType === 'receivable' }" @click="billType = 'receivable'">收款账单</button>
        <button type="button" :class="{ active: billType === 'payable' }" @click="billType = 'payable'">付款账单</button>
      </div>
      <div v-if="billType === 'payable'" class="hint" style="font-size:11.5px;color:var(--muted);margin:8px 2px -4px">付款账单用于记录你<b>对外支付的款项</b>（如公摊水电、维修费、物业费等），不需要关联租客，也可不关联房间作为公共支出。它与收款账单分开统计；若想记一笔简单的现金收支，请到「记账流水」。</div>

      <div v-if="!store.properties.length" class="card empty">
        <div class="e-ico">🏢</div>
        <div class="e-title">请先创建公寓 / 房源组</div>
        <div class="e-sub">创建公寓并添加房间后，就能为房间生成账单</div>
        <router-link to="/mine" class="btn btn-primary btn-sm" style="margin-top:14px">去「我的」新增公寓</router-link>
      </div>

      <template v-else>
        <div class="form-card">
          <div class="form-card-title">基本信息</div>
          <div class="field">
            <label>公寓 / 房源组</label>
            <Select v-model="form.property_id" :options="propertyOptions(false)" placeholder="请选择公寓" title="选择公寓" @update:model-value="onPropertyChange" />
          </div>
          <div class="field">
            <label>{{ billType === 'receivable' ? '房间（租客）' : '关联房间（可选）' }}</label>
            <Select v-model="form.room_id" :options="roomOptions" :placeholder="billType === 'receivable' ? '请选择房间' : '不关联房间（公共费用）'" :title="billType === 'receivable' ? '选择房间' : '选择房间（可选）'" @update:model-value="onRoomChange" />
          </div>
          <div v-if="selectedRoom" class="calc-banner" style="margin-bottom:12px">
            <div class="cb-left">
              <b>{{ selectedRoom.tenant_name || '空置房间' }}</b><br />
              月租 ¥{{ fmtNum(selectedRoom.base_rent_cents / 100) }} · 电价 {{ selectedRoom.electricity_price }} 元/度
            </div>
            <span class="tag" :class="selectedRoom.status === 'vacant' ? 'gray' : 'green'">{{ selectedRoom.status_label }}</span>
          </div>
          <div class="field-row2">
            <div class="field">
              <label>账单月份（账期）</label>
              <MonthPicker v-model="form.period" @update:model-value="onPeriodChange" />
            </div>
            <div class="field">
              <label>交租日 / 到期日</label>
              <DatePicker v-model="form.due_date" />
            </div>
          </div>
          <div class="hint" style="font-size:11.5px;color:var(--muted);margin-top:-6px">账单周期：{{ range.start }} 至 {{ range.end }}</div>
        </div>

        <div class="form-card">
          <div class="form-card-title">
            <span>租金</span>
            <span style="font-size:11.5px;font-weight:500;color:var(--muted)">实收房租 = 标准房租 − 减免</span>
          </div>
          <div class="field-row2">
            <div class="field">
              <label>标准房租（元）</label>
              <div class="unit-input"><input v-model="form.rent_amount" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" /><span class="unit">元</span></div>
            </div>
            <div class="field">
              <label>减免（元）</label>
              <div class="unit-input"><input v-model="form.rent_discount" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" /><span class="unit">元</span></div>
            </div>
          </div>
        </div>

        <div class="form-card">
          <div class="form-card-title">
            <span>电费</span>
            <router-link v-if="selectedRoom" :to="{ path: '/meter', query: { room_id: selectedRoom.id } }" class="section-more">去抄表 ›</router-link>
          </div>
          <div class="field">
            <label>电费来源</label>
            <Select v-model="form.reading_choice" :options="readingOptions" title="选择电费来源" @update:model-value="onReadingChoice" />
          </div>

          <template v-if="form.reading_choice !== '' && form.reading_choice !== 'manual'">
            <div class="field-row2">
              <div class="field">
                <label>用电量（度）</label>
                <div class="unit-input"><input :value="fmtNum(calc.usage)" type="text" readonly /><span class="unit">度</span></div>
              </div>
              <div class="field">
                <label>电价（元/度）</label>
                <div class="unit-input"><input v-model="form.reading_price" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" /><span class="unit">元/度</span></div>
              </div>
            </div>
            <div class="calc-banner" style="margin-top:-4px">
              <div class="cb-left">
                电费 = 用电量 × 电价<br />
                <span style="font-size:11.5px;color:var(--muted)">{{ calc.prev }} → {{ calc.cur }} 度 · 抄表区间 {{ form.reading_period_start }} 至 {{ form.reading_period_end }}</span>
              </div>
              <b>{{ yuan(elecCents) }}</b>
            </div>
          </template>
          <template v-else-if="form.reading_choice === 'manual'">
            <div class="field-row2">
              <div class="field">
                <label>用电量（度）</label>
                <div class="unit-input"><input v-model="form.manual_usage" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0" /><span class="unit">度</span></div>
              </div>
              <div class="field">
                <label>电价（元/度）</label>
                <div class="unit-input"><input v-model="form.manual_price" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" /><span class="unit">元/度</span></div>
              </div>
            </div>
            <div class="calc-banner" style="margin-top:-4px">
              <div class="cb-left">电费 = 用电量 × 电价</div>
              <b>{{ yuan(elecCents) }}</b>
            </div>
          </template>
          <div v-else class="hint" style="font-size:12px;color:var(--muted)">不使用抄表电费时，本张账单电费按 0 计算。</div>
        </div>

        <div class="form-card">
          <div class="form-card-title">
            <span>水费</span>
            <router-link v-if="selectedRoom" :to="{ path: '/meter', query: { room_id: selectedRoom.id, tab: 'water' } }" class="section-more">去抄水表 ›</router-link>
          </div>
          <div class="field">
            <label>水费来源</label>
            <Select v-model="form.water_choice" :options="waterOptions" title="选择水费来源" @update:model-value="onWaterChoice" />
          </div>

          <template v-if="form.water_choice !== '' && form.water_choice !== 'manual'">
            <div class="calc-banner">
              <div class="cb-left">
                用量 {{ fmtNum(waterCalc.usage) }} 吨 × 水价 {{ fmtNum(waterCalc.price) }} 元/吨<br />
                <span style="font-size:11.5px;color:var(--muted)">{{ waterCalc.prev }} → {{ waterCalc.cur }} 吨 · 账期 {{ form.water_period_start }} 至 {{ form.water_period_end }}</span>
              </div>
              <b>{{ yuan(waterCents) }}</b>
            </div>
          </template>
          <template v-else-if="form.water_choice === 'manual'">
            <div class="field-row2">
              <div class="field">
                <label>用水量（吨）</label>
                <div class="unit-input"><input v-model="form.water_manual_usage" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0" /><span class="unit">吨</span></div>
              </div>
              <div class="field">
                <label>水价（元/吨）</label>
                <div class="unit-input"><input v-model="form.water_manual_price" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" /><span class="unit">元/吨</span></div>
              </div>
            </div>
            <div class="field-row2" style="margin-top:2px">
              <div class="field">
                <label>账期起（选填）</label>
                <DatePicker v-model="form.water_period_start" placeholder="选择开始日期" />
              </div>
              <div class="field">
                <label>账期止（选填）</label>
                <DatePicker v-model="form.water_period_end" placeholder="选择结束日期" />
              </div>
            </div>
            <div class="calc-banner" style="margin-top:-4px">
              <div class="cb-left">水费 = 用水量 × 水价（水表通常很久结算一次，账期可与电费不同）</div>
              <b>{{ yuan(waterCents) }}</b>
            </div>
          </template>
          <div v-else class="hint" style="font-size:12px;color:var(--muted)">不使用水表时，本张账单水费按 0 计算，可按需要在某个月单独计入。</div>
        </div>

        <div class="form-card">
          <div class="form-card-title">
            <span>{{ billType === 'payable' ? '费用项' : '其他费用' }}</span>
            <button type="button" class="add-link" @click="addItem">＋ 添加一项</button>
          </div>
          <div v-if="!form.other_items.length" class="hint" style="font-size:12.5px;color:var(--muted);padding:4px 0 6px">如物业费、卫生费、维修费、公摊电费等；每项可选择「追加」或「减免」，点击右上角添加。</div>
          <div v-for="(it, idx) in form.other_items" :key="idx" class="other-item-row" style="grid-template-columns:1fr 82px 52px 34px">
            <input v-model.trim="it.item_name" type="text" placeholder="费用名称" maxlength="30" />
            <input v-model="it.amount" type="number" inputmode="decimal" min="0" step="0.01" placeholder="金额" />
            <button type="button" class="oi-kind" :class="{ deduct: it.kind === 'deduct' }" :title="it.kind === 'deduct' ? '该项为减免，将从总计中扣减' : '该项为追加，将计入总计'" @click="it.kind = it.kind === 'deduct' ? 'add' : 'deduct'">{{ it.kind === 'deduct' ? '减免' : '追加' }}</button>
            <button type="button" class="oi-del" aria-label="删除该项" @click="form.other_items.splice(idx, 1)">×</button>
          </div>
        </div>

        <div class="form-card">
          <div class="form-card-title">备注</div>
          <div class="field" style="margin-bottom:2px">
            <textarea v-model="form.remark" placeholder="仅作文字说明，不影响金额，例如：本月水费下次一起结算" maxlength="300" style="min-height:64px"></textarea>
          </div>
          <div class="hint" style="font-size:11.5px;color:var(--muted)">备注只用于补充说明，不参与金额计算。</div>
        </div>

        <div class="calc-banner" style="margin-bottom:0">
          <div class="cb-left">
            实收房租 {{ yuan(actualRentCents) }} + 电费 {{ yuan(elecCents) }} + 水费 {{ yuan(waterCents) }} + 追加 {{ yuan(otherAddCents) }} − 减免 {{ yuan(otherDeductCents) }}
          </div>
          <b>{{ yuan(totalCents) }}</b>
        </div>
        <div v-if="errMsg" class="form-err" style="margin-top:12px">{{ errMsg }}</div>
        <div class="form-foot">
          <button type="button" class="btn btn-ghost" @click="router.back()">取消</button>
          <button type="button" class="btn btn-primary" :disabled="saving" @click="submit">{{ saving ? '保存中…' : '保存并查看账单' }}</button>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, yuan, fmtNum, currentMonth, monthRange, addDays } from '../api.js';
import { store, loadProperties, propertyOptions } from '../store.js';
import { showToast } from '../toast.js';
import SubTop from '../components/SubTop.vue';
import Select from '../components/Select.vue';
import DatePicker from '../components/DatePicker.vue';
import MonthPicker from '../components/MonthPicker.vue';

const route = useRoute();
const router = useRouter();

const billType = ref('receivable');
const saving = ref(false);
const errMsg = ref('');
const rooms = ref([]);
const roomDetail = ref(null);
let dueTouched = false;

const form = reactive({
  property_id: 0,
  room_id: 0,
  period: currentMonth(),
  due_date: '',
  rent_amount: '',
  rent_discount: '',
  reading_choice: '',
  reading_price: '',
  reading_period_start: '',
  reading_period_end: '',
  manual_usage: '',
  manual_price: '',
  water_choice: '',
  water_period_start: '',
  water_period_end: '',
  water_manual_usage: '',
  water_manual_price: '',
  other_items: [],
  remark: '',
});

const range = computed(() => monthRange(form.period));
const selectedRoom = computed(() => rooms.value.find((r) => r.id === Number(form.room_id)) || null);
const roomOptions = computed(() => {
  const opts = rooms.value.map((r) => ({
    value: r.id,
    label: `${r.room_no}${r.tenant_name ? ' · ' + r.tenant_name : '（空置）'}${r.status === 'rented' ? '' : ''}`,
  }));
  if (billType.value === 'payable') opts.unshift({ value: 0, label: '不关联房间（公共费用）' });
  return opts;
});

const unusedReading = computed(() => (roomDetail.value && roomDetail.value.unused_reading) || null);
const readingOptions = computed(() => {
  const opts = [{ value: '', label: '不使用抄表电费（电费为 0）' }];
  const ur = unusedReading.value;
  if (ur) {
    opts.push({
      value: ur.id,
      label: `最近未出账抄表：${fmtNum(ur.previous_reading)} → ${fmtNum(ur.current_reading)} 度，用量 ${fmtNum(ur.usage)} 度（${ur.electricity_price} 元/度）`,
    });
  }
  opts.push({ value: 'manual', label: '手动填写用电量与电价' });
  return opts;
});

const calc = computed(() => {
  if (form.reading_choice !== '' && form.reading_choice !== 'manual') {
    const ur = unusedReading.value;
    if (ur && Number(form.reading_choice) === ur.id) {
      return { usage: ur.usage, price: Number(form.reading_price) || 0, prev: ur.previous_reading, cur: ur.current_reading };
    }
  }
  if (form.reading_choice === 'manual') {
    return { usage: Number(form.manual_usage) || 0, price: Number(form.manual_price) || 0, prev: null, cur: null };
  }
  return { usage: 0, price: 0, prev: null, cur: null };
});
const elecCents = computed(() => Math.round(calc.value.usage * calc.value.price * 100));

// ---- 水费（低频结算，可关联一条水表记录或手填，账期独立于电费） ----
const unusedWaterReading = computed(() => (roomDetail.value && roomDetail.value.unused_water_reading) || null);
const waterOptions = computed(() => {
  const opts = [{ value: '', label: '不使用水费（水费为 0）' }];
  const uw = unusedWaterReading.value;
  if (uw) {
    const period = uw.period_start && uw.period_end ? `，账期 ${uw.period_start} 至 ${uw.period_end}` : '';
    opts.push({
      value: uw.id,
      label: `最近未结算水表：${fmtNum(uw.previous_reading)} → ${fmtNum(uw.current_reading)} 吨，用量 ${fmtNum(uw.usage)} 吨（${uw.water_price} 元/吨${period}）`,
    });
  }
  opts.push({ value: 'manual', label: '手动填写用水量与水价' });
  return opts;
});
const waterCalc = computed(() => {
  if (form.water_choice !== '' && form.water_choice !== 'manual') {
    const uw = unusedWaterReading.value;
    if (uw && Number(form.water_choice) === uw.id) {
      return { usage: uw.usage, price: uw.water_price, prev: uw.previous_reading, cur: uw.current_reading };
    }
  }
  if (form.water_choice === 'manual') {
    return { usage: Number(form.water_manual_usage) || 0, price: Number(form.water_manual_price) || 0, prev: null, cur: null };
  }
  return { usage: 0, price: 0, prev: null, cur: null };
});
const waterCents = computed(() => Math.round(waterCalc.value.usage * waterCalc.value.price * 100));

const rentCents = computed(() => Math.round((Number(form.rent_amount) || 0) * 100));
const discountCents = computed(() => Math.round((Number(form.rent_discount) || 0) * 100));
const actualRentCents = computed(() => Math.max(0, rentCents.value - discountCents.value));
const otherAddCents = computed(() => form.other_items.reduce((s, it) => (it.kind === 'deduct' ? s : s + Math.round((Number(it.amount) || 0) * 100)), 0));
const otherDeductCents = computed(() => form.other_items.reduce((s, it) => (it.kind === 'deduct' ? s + Math.round((Number(it.amount) || 0) * 100) : s), 0));
const otherCents = computed(() => otherAddCents.value - otherDeductCents.value);
const totalCents = computed(() => Math.max(0, actualRentCents.value + elecCents.value + waterCents.value + otherCents.value));

async function loadRooms(propertyId) {
  rooms.value = [];
  if (!propertyId) return;
  try {
    rooms.value = await api.rooms.list({ property_id: propertyId, filter: 'all' });
  } catch (e) { showToast(e.message || '加载房间失败', 'err'); }
}

async function loadRoomDetail(roomId) {
  roomDetail.value = null;
  if (!roomId) return;
  try {
    roomDetail.value = await api.rooms.detail(roomId);
  } catch (e) { /* ignore */ }
}

async function onPropertyChange(pid) {
  form.room_id = 0;
  roomDetail.value = null;
  form.reading_choice = '';
  form.water_choice = '';
  await loadRooms(pid);
  form.room_id = 0;
}

function onRoomChange(roomId) {
  const rid = Number(roomId) || 0;
  if (!rid) {
    roomDetail.value = null;
    form.reading_choice = '';
    form.water_choice = '';
    return;
  }
  loadRoomDetail(rid).then(() => {
    const r = selectedRoom.value;
    if (r) {
      // 租金仍按房间月租带出；水电单价不从房间回填（房间单价仅手动设置时才保存）
      if (form.rent_amount === '' && billType.value === 'receivable') form.rent_amount = String(r.base_rent_cents / 100);
    }
    const ur = unusedReading.value;
    if (ur) {
      form.reading_choice = ur.id;
      onReadingChoice(ur.id);
    } else {
      form.reading_choice = '';
    }
    const uw = unusedWaterReading.value;
    // 默认：近1月有抄表记录才带出当前记录，否则不使用水费
    if (uw && uw.is_recent) {
      form.water_choice = uw.id;
      onWaterChoice(uw.id);
    } else {
      form.water_choice = '';
    }
  });
}

function onReadingChoice(v) {
  if (v !== '' && v !== 'manual') {
    const ur = unusedReading.value;
    if (ur && Number(v) === ur.id) {
      form.reading_period_start = ur.period_start;
      form.reading_period_end = ur.period_end;
      // 电价在出账时确定：默认带出抄表参考价，用户可改
      form.reading_price = String(ur.electricity_price);
    }
  }
}

function onWaterChoice(v) {
  if (v !== '' && v !== 'manual') {
    const uw = unusedWaterReading.value;
    if (uw && Number(v) === uw.id) {
      form.water_period_start = uw.period_start || '';
      form.water_period_end = uw.period_end || '';
      if (!form.water_manual_price) form.water_manual_price = String(uw.water_price);
    }
  }
}

function onPeriodChange() {
  if (!dueTouched) form.due_date = range.value.start;
}
function addItem() {
  form.other_items.push({ item_name: '', amount: '', kind: 'add', note: '' });
}

async function submit() {
  errMsg.value = '';
  if (!form.property_id) { errMsg.value = '请选择公寓'; return; }
  if (billType.value === 'receivable' && !form.room_id) { errMsg.value = '收款账单需要选择房间'; return; }
  if (!form.period) { errMsg.value = '请选择账单月份'; return; }
  const payload = {
    bill_type: billType.value,
    property_id: Number(form.property_id),
    room_id: Number(form.room_id) || null,
    period_start: range.value.start,
    period_end: range.value.end,
    due_date: form.due_date || range.value.start,
    rent_amount: billType.value === 'payable' && form.rent_amount === '' ? 0 : (form.rent_amount === '' ? 0 : Number(form.rent_amount)),
    rent_discount: form.rent_discount === '' ? 0 : Number(form.rent_discount),
    other_items: form.other_items
      .filter((it) => String(it.item_name || '').trim() || Number(it.amount))
      .map((it) => {
        const amt = Number(it.amount) || 0;
        return { item_name: String(it.item_name || '').trim(), amount: it.kind === 'deduct' ? -amt : amt, note: it.note || '' };
      }),
    remark: form.remark,
    source: 'manual',
  };
  if (form.reading_choice !== '' && form.reading_choice !== 'manual') {
    payload.reading_id = Number(form.reading_choice);
    payload.electricity_price = Number(form.reading_price) || 0;
    payload.source = 'meter';
  } else if (form.reading_choice === 'manual') {
    payload.electricity_usage = Number(form.manual_usage) || 0;
    payload.electricity_price = Number(form.manual_price) || 0;
  } else {
    payload.electricity_usage = 0;
    payload.electricity_price = 0;
  }
  // 水费：关联水表记录 or 手填（含账期）
  if (form.water_choice !== '' && form.water_choice !== 'manual') {
    payload.water_reading_id = Number(form.water_choice);
  } else if (form.water_choice === 'manual') {
    payload.water_usage = Number(form.water_manual_usage) || 0;
    payload.water_price = Number(form.water_manual_price) || 0;
    payload.water_period_start = form.water_period_start || '';
    payload.water_period_end = form.water_period_end || '';
  } else {
    payload.water_usage = 0;
    payload.water_price = 0;
  }
  if (payload.rent_amount === '' || Number.isNaN(payload.rent_amount)) { errMsg.value = '标准房租格式不正确'; return; }
  saving.value = true;
  try {
    const b = await api.bills.create(payload);
    showToast('账单已生成');
    router.replace('/bills/' + b.id);
  } catch (e) {
    errMsg.value = e.message || '保存失败';
  } finally {
    saving.value = false;
  }
}

watch(() => form.due_date, (v, old) => {
  if (old && v !== range.value.start) dueTouched = true;
});

onMounted(async () => {
  try { await loadProperties(); } catch (e) { /* ignore */ }
  if (route.query.bill_type === 'payable') billType.value = 'payable';
  form.period = currentMonth();
  form.due_date = range.value.start;
  dueTouched = false;
  const qrid = Number(route.query.room_id) || 0;
  let qpid = Number(route.query.property_id) || (store.propertyId > 0 ? store.propertyId : (store.properties[0] ? store.properties[0].id : 0));
  // 带 room_id 进入时，以房间实际所属公寓为准（避免跨公寓时房间不在列表里）
  if (qrid) {
    try {
      const rd = await api.rooms.detail(qrid);
      qpid = rd.room.property_id;
      roomDetail.value = rd;
    } catch (e) { /* 房间不存在或不属于当前账号：忽略，按默认公寓处理 */ }
  }
  form.property_id = qpid;
  await loadRooms(qpid);
  if (qrid && rooms.value.some((r) => r.id === qrid)) {
    form.room_id = qrid;
    const r = rooms.value.find((x) => x.id === qrid);
    // 水电单价不从房间回填（房间单价仅手动设置时才保存）；手填模式留空由用户填写
    if (r && billType.value === 'receivable' && form.rent_amount === '') form.rent_amount = String(r.base_rent_cents / 100);
    const ur = unusedReading.value;
    if (ur) {
      form.reading_choice = ur.id;
      onReadingChoice(ur.id);
    } else {
      // 详情接口可能未及时返回时兜底（一般不会发生）
      const ur2 = roomDetail.value && roomDetail.value.unused_reading;
      if (ur2) { form.reading_choice = ur2.id; onReadingChoice(ur2.id); }
    }
    const uw = unusedWaterReading.value;
    // 默认：近1月有抄表记录才带出当前记录，否则不使用水费
    if (uw && uw.is_recent) { form.water_choice = uw.id; onWaterChoice(uw.id); }
    else form.water_choice = '';
  }
});
</script>