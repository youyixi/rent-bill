<template>
  <div>
    <SubTop title="生成账单" fallback="/bills" />
    <div class="page" style="padding-top:12px">
      <div class="seg-big">
        <button type="button" :class="{ active: mode === 'batch' }" @click="mode = 'batch'">批量生成</button>
        <button type="button" :class="{ active: mode === 'single' }" @click="mode = 'single'">单个生成</button>
      </div>

      <!-- 单个生成：走房间详情的生成账单逻辑 -->
      <template v-if="mode === 'single'">
        <div class="form-card">
          <div class="form-card-title">单个生成</div>
          <div class="hint" style="font-size:12.5px;color:var(--muted);line-height:1.7">
            按「房间详情 → 生成账单」的完整流程，为单个房间逐项设置租金、减免、电费、水费、其他费用与备注，并实时预览账单金额。
          </div>
          <div class="field" style="margin-top:10px">
            <label>公寓 / 房源组</label>
            <Select v-model="singleProperty" :options="propertyOptions(false)" placeholder="请选择公寓" title="选择公寓" />
          </div>
          <div class="hint" style="font-size:11.5px;color:var(--muted)">进入后可自由选择该公寓下的房间，水电单价仅在手动填写时保存、不从房间自动回填。</div>
        </div>
        <button type="button" class="btn btn-primary btn-block" :disabled="!singleProperty" @click="goSingle">
          进入单个生成
        </button>
      </template>

      <!-- 批量生成：现有逻辑 + 逐房间设置 -->
      <template v-else>
        <div v-if="!store.properties.length" class="card empty">
          <div class="e-ico">🏢</div>
          <div class="e-title">请先创建公寓 / 房源组</div>
          <router-link to="/mine" class="btn btn-primary btn-sm" style="margin-top:14px">去「我的」新增公寓</router-link>
        </div>
        <template v-else>
          <div class="form-card">
            <div class="form-card-title">生成规则</div>
            <div class="info-row" style="padding-top:0"><span class="ir-label">账单类型</span><span class="ir-val">收款账单（按月租客）</span></div>
            <div class="info-row"><span class="ir-label">房间范围</span><span class="ir-val">当前公寓下所有在租房间（有租客姓名）</span></div>
            <div class="info-row"><span class="ir-label">标准房租</span><span class="ir-val">房间月租金</span></div>
            <div class="info-row"><span class="ir-label">电费</span><span class="ir-val">取该房间最近一条「尚未出账」的抄表用电量，电价可在此按批次或单房间设置</span></div>
            <div class="info-row"><span class="ir-label">水费</span><span class="ir-val">默认近一个月有抄水表记录才计入，否则不使用；可在下方按批次或单房间调整</span></div>
            <div class="info-row"><span class="ir-label">逐房间设置</span><span class="ir-val">可为每个房间单独设置水费来源、减免、追加/减免费用与备注</span></div>
            <div class="info-row"><span class="ir-label">已存在账单</span><span class="ir-val">同房同账期自动跳过，不会重复生成</span></div>
          </div>

          <div class="form-card">
            <div class="form-card-title">选择账期</div>
            <div class="field">
              <label>公寓 / 房源组</label>
              <Select v-model="form.property_id" :options="propertyOptions(false)" placeholder="请选择公寓" title="选择公寓" @update:model-value="onPropChange" />
            </div>
            <div class="field-row2">
              <div class="field">
                <label>账单月份</label>
                <MonthPicker v-model="form.period" @update:model-value="onPeriodChange" />
              </div>
              <div class="field">
                <label>交租日</label>
                <DatePicker v-model="form.due_date" @update:model-value="dueTouched = true" />
              </div>
            </div>
            <div class="field" style="margin-top:10px">
              <label>批次电价（元/度，选填）</label>
              <div class="unit-input"><input v-model="form.electricity_price" type="number" inputmode="decimal" min="0" step="0.01" placeholder="留空按抄表参考价" @update:model-value="result = null" /><span class="unit">元/度</span></div>
              <div class="hint" style="font-size:11.5px;color:var(--muted)">留空时按各房间抄表记录里记录的电价（房间 &gt; 公寓 &gt; 账号默认）计算；填写后本批次所有房间统一按此电价。房间级可单独覆盖。</div>
            </div>
            <div class="field" style="margin-top:10px">
              <label>批次水费来源</label>
              <Select v-model="form.water_source" :options="waterSourceOptions" title="选择水费来源" @update:model-value="result = null" />
              <div class="hint" style="font-size:11.5px;color:var(--muted)">默认「自动」：近一个月内有未结算水表记录的房间计入水费，否则水费为 0；房间级可单独覆盖此设置。</div>
            </div>
            <div class="hint" style="font-size:11.5px;color:var(--muted);margin-top:-4px">账单周期：{{ range.start }} 至 {{ range.end }}；抄表用电量取未出账的最近读数，电价按上方设置，生成后可在账单详情查看。</div>
          </div>

          <div class="form-card" v-if="rentedRooms.length">
            <div class="form-card-title">
              <span>逐房间设置（可选）</span>
              <span style="font-size:11.5px;font-weight:500;color:var(--muted)">共 {{ rentedRooms.length }} 间在租</span>
            </div>
            <div class="hint" style="font-size:11.5px;color:var(--muted);margin-bottom:10px">展开房间可单独设置电价、水费来源、减免、追加/减免费用与备注；电价与水费来源默认「跟随批次」，未设置的房间按批次设置生成。</div>
            <div v-for="r in rentedRooms" :key="r.id" class="ov-room">
              <button type="button" class="ov-head" @click="toggleRoom(r.id)">
                <span class="ov-name">{{ r.room_no }}<em v-if="r.tenant_name"> · {{ r.tenant_name }}</em></span>
                <span class="ov-summary">{{ ovSummary(r.id) }}</span>
                <span class="ov-arrow" :class="{ open: expanded[r.id] }">›</span>
              </button>
              <div v-if="expanded[r.id]" class="ov-body">
                <div class="field-row2" style="margin-top:8px">
                  <div class="field">
                    <label>电价（单独设置，元/度）</label>
                    <div class="unit-input"><input v-model="ov(r.id).electricity_price" type="number" inputmode="decimal" min="0" step="0.01" placeholder="跟随批次" /><span class="unit">元/度</span></div>
                  </div>
                  <div class="field">
                    <label>水费来源（单独设置）</label>
                    <Select v-model="ov(r.id).water_source" :options="roomWaterSourceOptions" title="水费来源" />
                  </div>
                </div>
                <div class="field-row2">
                  <div class="field">
                    <label>房租减免（元）</label>
                    <div class="unit-input"><input v-model="ov(r.id).rent_discount" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" /><span class="unit">元</span></div>
                  </div>
                  <div class="field">
                    <label>备注</label>
                    <input v-model.trim="ov(r.id).remark" type="text" placeholder="选填，如押金抵扣" maxlength="200" />
                  </div>
                </div>
                <div class="ov-items-title">
                  <span>其他费用</span>
                  <button type="button" class="add-link" @click="addOvItem(r.id)">＋ 添加一项</button>
                </div>
                <div v-if="!ov(r.id).other_items.length" class="hint" style="font-size:11.5px;color:var(--muted)">如物业费、维修费等，每项可选「追加」或「减免」。</div>
                <div v-for="(it, idx) in ov(r.id).other_items" :key="idx" class="other-item-row" style="grid-template-columns:1fr 82px 52px 34px">
                  <input v-model.trim="it.item_name" type="text" placeholder="费用名称" maxlength="30" />
                  <input v-model="it.amount" type="number" inputmode="decimal" min="0" step="0.01" placeholder="金额" />
                  <button type="button" class="oi-kind" :class="{ deduct: it.kind === 'deduct' }" @click="it.kind = it.kind === 'deduct' ? 'add' : 'deduct'">{{ it.kind === 'deduct' ? '减免' : '追加' }}</button>
                  <button type="button" class="oi-del" @click="ov(r.id).other_items.splice(idx, 1)">×</button>
                </div>
              </div>
            </div>
          </div>

          <div class="calc-banner">
            <div class="cb-left">还将为 <b>{{ rentedCount }}</b> 间在租房间尝试生成 {{ form.period }} 账单</div>
          </div>
          <button type="button" class="btn btn-primary btn-block" :disabled="busy || !form.property_id" @click="run">
            {{ busy ? '正在生成…' : '一键批量生成账单' }}
          </button>

        </template>
      </template>
    </div>

    <ConfirmDialog
      :show="showResultDialog"
      title="生成完成"
      :message="resultMessage"
      confirm-text="去账单列表查看"
      cancel-text="留在此页"
      :danger="false"
      @cancel="showResultDialog = false"
      @confirm="goBills"
    />
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { api, currentMonth, monthRange } from '../api.js';
import { store, loadProperties, propertyOptions } from '../store.js';
import { showToast } from '../toast.js';
import SubTop from '../components/SubTop.vue';
import Select from '../components/Select.vue';
import DatePicker from '../components/DatePicker.vue';
import MonthPicker from '../components/MonthPicker.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';

const router = useRouter();
const mode = ref('batch');
const singleProperty = ref(0);
const form = reactive({ property_id: 0, period: currentMonth(), due_date: '', water_source: 'auto', electricity_price: '' });
// 水费来源选项：auto=近一个月有抄表才计入 / current=强制当前 / none=不使用；批次与房间均支持
const waterSourceOptions = [
  { value: 'auto', label: '自动（近一个月有抄水表才计入，否则不使用）' },
  { value: 'current', label: '始终使用最近未结算水表记录' },
  { value: 'none', label: '不使用水费（水费为 0）' },
];
// 房间级：inherit=跟随批次（默认），其余同上
const roomWaterSourceOptions = [
  { value: 'inherit', label: '跟随批次设置' },
  ...waterSourceOptions,
];
const rooms = ref([]);
const busy = ref(false);
const result = ref(null);
const showResultDialog = ref(false);
const resultMessage = ref('');
const expanded = reactive({});
const overridesMap = reactive({});
let dueTouched = false;

const range = computed(() => monthRange(form.period));
const rentedRooms = computed(() => rooms.value.filter((r) => r.status === 'rented'));
const rentedCount = computed(() => rentedRooms.value.length);

async function loadRooms() {
  rooms.value = [];
  if (!form.property_id) return;
  try { rooms.value = await api.rooms.list({ property_id: form.property_id, filter: 'all' }); } catch (e) { /* ignore */ }
}
function onPropChange() { result.value = null; loadRooms(); }
function onPeriodChange() {
  if (!dueTouched) form.due_date = range.value.start;
  result.value = null;
}
function goSingle() {
  router.push({ path: '/bills/new', query: singleProperty.value ? { property_id: singleProperty.value } : {} });
}

function ov(roomId) {
  if (!overridesMap[roomId]) {
    overridesMap[roomId] = { rent_discount: '', remark: '', other_items: [], water_source: 'inherit', electricity_price: '' };
  }
  if (!overridesMap[roomId].water_source) overridesMap[roomId].water_source = 'inherit';
  if (overridesMap[roomId].electricity_price === undefined) overridesMap[roomId].electricity_price = '';
  return overridesMap[roomId];
}
function toggleRoom(id) { expanded[id] = !expanded[id]; }
function addOvItem(roomId) { ov(roomId).other_items.push({ item_name: '', amount: '', kind: 'add' }); }
function ovSummary(id) {
  const o = overridesMap[id];
  if (!o) return '';
  const parts = [];
  if (Number(o.rent_discount) > 0) parts.push(`减免${o.rent_discount}`);
  const items = (o.other_items || []).filter((it) => String(it.item_name || '').trim() || Number(it.amount));
  if (items.length) parts.push(`其他${items.length}项`);
  if (o.remark) parts.push('有备注');
  if (o.electricity_price !== '' && o.electricity_price != null) parts.push(`电价${o.electricity_price}`);
  if (o.water_source && o.water_source !== 'inherit') {
    parts.push('水费:' + (o.water_source === 'none' ? '不用' : o.water_source === 'current' ? '当前' : '自动'));
  }
  return parts.join(' · ');
}

function buildOverrides() {
  const out = {};
  for (const [roomId, o] of Object.entries(overridesMap)) {
    const items = (o.other_items || [])
      .filter((it) => String(it.item_name || '').trim() || Number(it.amount))
      .map((it) => {
        const amt = Number(it.amount) || 0;
        return { item_name: String(it.item_name || '').trim(), amount: it.kind === 'deduct' ? -amt : amt, note: '' };
      });
    const discount = Number(o.rent_discount) || 0;
    const remark = String(o.remark || '').trim();
    const ws = o.water_source || 'inherit';
    const ep = (o.electricity_price !== '' && o.electricity_price != null) ? o.electricity_price : null;
    if (discount > 0 || items.length || remark || ws !== 'inherit' || ep != null) {
      const entry = { rent_discount: discount, other_items: items, remark };
      if (ws !== 'inherit') entry.water_source = ws; // inherit 不传，交给后端用批次设置
      if (ep != null) entry.electricity_price = ep;
      out[String(roomId)] = entry;
    }
  }
  return Object.keys(out).length ? out : undefined;
}

async function run() {
  if (busy.value) return;
  if (!form.property_id) { showToast('请选择公寓', 'err'); return; }
  busy.value = true;
  try {
    const payload = { property_id: form.property_id, period: form.period, due_date: form.due_date || range.value.start, water_source: form.water_source };
    if (form.electricity_price !== '' && form.electricity_price != null) payload.electricity_price = form.electricity_price;
    const overrides = buildOverrides();
    if (overrides) payload.overrides = overrides;
    result.value = await api.bills.generate(payload);
    const { created, skipped } = result.value;
    resultMessage.value = created.length
      ? `本次已生成 ${created.length} 张账单${skipped.length ? `，跳过 ${skipped.length} 张（同房同账期已存在）` : ''}。是否前往账单列表查看？`
      : `本次没有新账单生成${skipped.length ? `，跳过 ${skipped.length} 张（同房同账期已存在）` : ''}。是否前往账单列表查看？`;
    showResultDialog.value = true;
  } catch (e) {
    showToast(e.message || '生成失败', 'err');
  } finally {
    busy.value = false;
  }
}
function goBills() {
  showResultDialog.value = false;
  router.push('/bills');
}

onMounted(async () => {
  try { await loadProperties(); } catch (e) { /* ignore */ }
  form.property_id = store.propertyId > 0 ? store.propertyId : (store.properties[0] ? store.properties[0].id : 0);
  singleProperty.value = form.property_id;
  form.period = currentMonth();
  form.due_date = range.value.start;
  dueTouched = false;
  loadRooms();
});
</script>

<style scoped>
.ov-room{border:1px solid var(--line);border-radius:12px;margin-bottom:8px;overflow:hidden;background:#fff}
.ov-head{width:100%;display:flex;align-items:center;gap:8px;padding:11px 12px;background:none;border:none;text-align:left;cursor:pointer}
.ov-name{font-size:13.5px;font-weight:700;color:var(--text)}
.ov-name em{font-style:normal;font-weight:500;color:var(--muted)}
.ov-summary{flex:1;font-size:11.5px;color:var(--muted);text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ov-arrow{font-size:18px;color:var(--muted);transition:transform .18s}
.ov-arrow.open{transform:rotate(90deg)}
.ov-body{padding:0 12px 12px;border-top:1px solid var(--line)}
.ov-items-title{display:flex;align-items:center;justify-content:space-between;font-size:13px;font-weight:700;margin:8px 0 6px}
</style>
