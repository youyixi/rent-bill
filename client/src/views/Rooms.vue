<template>
  <div class="page">
    <div class="page-head" style="margin-top:6px">
      <div>
        <div class="page-title">房源</div>
        <div class="page-sub">{{ currentPropertyName() }} · 共 {{ rooms.length }} 间</div>
      </div>
      <button type="button" class="btn btn-soft btn-sm" @click="switchProp">切换公寓</button>
    </div>

    <div class="filter-chips">
      <button v-for="f in filters" :key="f.value" type="button" class="chip" :class="{ active: expiringOnly ? f.value === 'expiring' : filter === f.value }" @click="setFilter(f.value)">
        {{ f.label }}<template v-if="countOf(f.value) !== null"> {{ countOf(f.value) }}</template>
      </button>
    </div>

    <div v-if="expiringOnly" class="expiring-banner">
      <span>⏰ 仅显示 30 天内到期的在租合同</span>
      <button type="button" @click="clearExpiring">查看全部 ×</button>
    </div>

    <div class="search-row">
      <div class="search-box">
        <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="5.5" /><path d="M20 20l-4.2-4.2" /></svg>
        <input v-model="q" type="search" placeholder="搜索房号 / 租客 / 电话" @input="debouncedLoad" />
      </div>
      <button type="button" class="add-btn" @click="openAdd">
        <svg viewBox="0 0 24 24" style="width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round"><path d="M12 5v14M5 12h14" /></svg>
        <span>新增</span>
      </button>
    </div>

    <div v-if="loading && !loaded">
      <div class="skeleton" style="height:104px;margin-bottom:10px" v-for="i in 3" :key="i"></div>
    </div>
    <div v-else-if="!rooms.length" class="card empty">
      <div class="e-ico">🏠</div>
      <div class="e-title">{{ store.properties.length ? '这里还没有房间' : '还没有公寓' }}</div>
      <div class="e-sub">{{ store.properties.length ? '点击右上角「新增」录入第一个房间与租客' : '请先到「我的」里新增公寓 / 房源组' }}</div>
      <div style="margin-top:16px">
        <button v-if="store.properties.length" type="button" class="btn btn-primary" @click="openAdd">新增房间</button>
        <router-link v-else to="/mine" class="btn btn-primary">去新增公寓</router-link>
      </div>
    </div>

    <template v-else>
      <div v-for="r in rooms" :key="r.id" class="room-card" @click="router.push('/rooms/' + r.id)">
        <div class="room-top">
          <div class="room-ico" :class="{ vacant: r.status === 'vacant' }">
            <svg viewBox="0 0 24 24"><path d="M4 21V5a2 2 0 012-2h8a2 2 0 012 2v16" /><path d="M16 9h2a2 2 0 012 2v10M2 21h20M8 7h2M8 11h2M8 15h2" /></svg>
          </div>
          <div class="room-main">
            <div class="room-name">{{ r.full_name }}</div>
            <div class="room-tenant">
              <template v-if="r.status === 'rented'"><span>👤 {{ r.tenant_name }}</span><span v-if="r.tenant_phone" class="muted">{{ r.tenant_phone }}</span></template>
              <span v-else class="muted">暂无租客</span>
            </div>
          </div>
          <div class="room-rent">
            <div class="rr-val">{{ yuanPlain(r.base_rent_cents) }}<span class="rr-unit"> 元/月</span></div>
            <div class="rr-tags">
              <span class="tag" :class="tagClass(r)">{{ r.status_label }}</span>
              <span v-if="stayLabel(r)" class="tag stay-tag">{{ stayLabel(r) }}</span>
            </div>
          </div>
        </div>
        <div class="room-meta">
          <span v-if="r.expiring" :style="{ color: r.contract_days_left < 0 ? 'var(--red)' : 'var(--orange)', fontWeight: 700 }">
            ⏰ 合同{{ r.contract_days_left < 0 ? '已到期 ' + Math.abs(r.contract_days_left) + ' 天' : '还剩 ' + r.contract_days_left + ' 天' }}
          </span>
          <span v-else-if="r.latest_bill">最新账单：<b>{{ r.latest_bill.period_start.slice(0, 7) }}</b> {{ yuan(r.latest_bill.total_amount_cents) }} · {{ r.latest_bill.status === 'paid' ? '已收' : '待收' }}</span>
          <span v-else class="muted">暂无账单记录</span>
        </div>
        <div v-if="r.latest_bill && r.expiring" class="room-extra">
          <span>最新账单：<b>{{ r.latest_bill.period_start.slice(0, 7) }}</b> {{ yuan(r.latest_bill.total_amount_cents) }} · {{ r.latest_bill.status === 'paid' ? '已收' : '待收' }}</span>
        </div>
        <div v-if="r.latest_reading || r.latest_water" class="room-extra">
          <span v-if="r.latest_reading">电表读数：<b>{{ fmtNum(r.latest_reading.current_reading) }}</b> 度（{{ r.latest_reading.reading_date }}）</span>
          <span v-if="r.latest_water">水表读数：<b>{{ fmtNum(r.latest_water.current_reading) }}</b> 吨（{{ r.latest_water.reading_date }}<template v-if="r.latest_water.period_start && r.latest_water.period_end"> · 账期 {{ r.latest_water.period_start.slice(5) }}~{{ r.latest_water.period_end.slice(5) }}</template>）</span>
        </div>
        <div class="room-actions">
          <button v-if="r.status === 'rented'" type="button" class="act-btn" @click.stop="openCheckout(r)">退租结算</button>
          <button v-else type="button" class="act-btn on" @click.stop="openCheckin(r)">认租登记</button>
        </div>
      </div>
    </template>

    <!-- 新增 / 录入租客 -->
    <Sheet :show="showForm" :title="formTitle" @update:show="showForm = false">
      <div v-if="!store.properties.length" class="empty" style="padding:22px 0">
        <div class="e-title">请先创建公寓 / 房源组</div>
        <router-link to="/mine" class="btn btn-primary" style="margin-top:12px" @click="showForm = false">去「我的」新增公寓</router-link>
      </div>
      <form v-else @submit.prevent="submitForm">
        <div class="field">
          <label>所属公寓 / 房源组</label>
          <Select v-model="form.property_id" :options="propertyOptions(false)" placeholder="请选择公寓" title="选择公寓" @update:model-value="onPropChange" />
        </div>
        <div class="field-row2">
          <div class="field">
            <label>房号 <span style="color:var(--red)">*</span></label>
            <input v-model.trim="form.room_no" type="text" placeholder="如 303" maxlength="20" />
          </div>
          <div class="field">
            <label>月租金（元）</label>
            <div class="unit-input"><input v-model="form.base_rent" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" /><span class="unit">元</span></div>
          </div>
        </div>
        <div class="field-row2">
          <div class="field">
            <label>租客姓名</label>
            <input v-model.trim="form.tenant_name" type="text" placeholder="留空表示空置" maxlength="20" />
          </div>
          <div class="field">
            <label>租客手机号</label>
            <input v-model.trim="form.tenant_phone" type="tel" placeholder="选填" maxlength="20" />
          </div>
        </div>
        <div class="field-row2">
          <div class="field">
            <label>电价（元/度）</label>
            <div class="unit-input">
              <input v-model="form.electricity_price" type="number" inputmode="decimal" min="0.01" step="0.01" :placeholder="`默认 ${formPropPrice} 元/度（留空跟随公寓）`" />
              <span class="unit">元/度</span>
            </div>
          </div>
          <div class="field">
            <label>水价（元/吨）</label>
            <div class="unit-input">
              <input v-model="form.water_price" type="number" inputmode="decimal" min="0.01" step="0.01" :placeholder="`默认 ${formPropWaterPrice} 元/吨（留空跟随公寓）`" />
              <span class="unit">元/吨</span>
            </div>
          </div>
        </div>
        <div class="field-row2">
          <div class="field">
            <label>合同开始日期</label>
            <DatePicker v-model="form.contract_start" placeholder="选择开始日期" />
          </div>
          <div class="field">
            <label>合同结束日期</label>
            <DatePicker v-model="form.contract_end" placeholder="选择结束日期" />
          </div>
        </div>
        <div v-if="formErr" class="form-err">{{ formErr }}</div>
        <button type="submit" class="btn btn-primary btn-block" :disabled="saving">{{ saving ? '保存中…' : (form.tenant_name ? '保存并设为在租' : '保存房间') }}</button>
      </form>
    </Sheet>

    <!-- 退租结算（采用房间详情「生成账单」样式，支持其他费用并实时算费） -->
    <Sheet :show="showCheckout" title="退租结算" @update:show="showCheckout = false">
      <div class="op-room">房间：<b>{{ coRoom ? coRoom.full_name : '' }}</b><span v-if="coRoom && coRoom.tenant_name"> · 租客 {{ coRoom.tenant_name }}</span></div>

      <div class="co-card">
        <div class="co-card-title">账期</div>
        <div class="field-row2">
          <div class="field">
            <label>结算账期开始</label>
            <DatePicker v-model="coForm.period_start" placeholder="选择开始日期" />
          </div>
          <div class="field">
            <label>结算账期结束</label>
            <DatePicker v-model="coForm.period_end" placeholder="选择结束日期" />
          </div>
        </div>
      </div>

      <div class="co-card">
        <div class="co-card-title">租金<span style="font-size:11px;font-weight:500;color:var(--muted)">实收 = 标准 − 减免</span></div>
        <div class="field-row2">
          <div class="field">
            <label>标准房租（元）</label>
            <div class="unit-input"><input v-model="coForm.rent_amount" type="number" inputmode="decimal" min="0" step="0.01" /><span class="unit">元</span></div>
          </div>
          <div class="field">
            <label>减免（元）</label>
            <div class="unit-input"><input v-model="coForm.rent_discount" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" /><span class="unit">元</span></div>
          </div>
        </div>
      </div>

      <div class="co-card">
        <div class="co-card-title">电费</div>
        <div class="field-row2">
          <div class="field">
            <label>电表当前读数</label>
            <div class="unit-input"><input v-model="coForm.electricity_current" type="number" inputmode="decimal" min="0" step="0.01" :placeholder="coRoom && coRoom.latest_reading ? '上次 ' + fmtNum(coRoom.latest_reading.current_reading) + '，不抄表请留空' : '留空表示不抄表'" /><span class="unit">度</span></div>
          </div>
          <div class="field">
            <label>电价（元/度）</label>
            <div class="unit-input"><input v-model="coForm.electricity_price" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" /><span class="unit">元/度</span></div>
          </div>
        </div>
        <div class="co-calc" v-if="coElecUsage > 0">用量 {{ fmtNum(coElecUsage) }} 度 × 电价 {{ fmtNum(Number(coForm.electricity_price) || 0) }} = <b>{{ yuan(coElecCents) }}</b></div>
        <div class="co-hint" v-else>留空当前读数表示本次不抄表、电费按 0 计；首笔抄表按入住底数不计费用。</div>
      </div>

      <div class="co-card">
        <div class="co-card-title">水费</div>
        <div class="field-row2">
          <div class="field">
            <label>水表当前读数</label>
            <div class="unit-input"><input v-model="coForm.water_current" type="number" inputmode="decimal" min="0" step="0.01" :placeholder="coRoom && coRoom.latest_water ? '上次 ' + fmtNum(coRoom.latest_water.current_reading) + '，不抄表请留空' : '留空表示不抄表'" /><span class="unit">吨</span></div>
          </div>
          <div class="field">
            <label>水价（元/吨）</label>
            <div class="unit-input"><input v-model="coForm.water_price" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" /><span class="unit">元/吨</span></div>
          </div>
        </div>
        <div class="co-calc" v-if="coWaterUsage > 0">用量 {{ fmtNum(coWaterUsage) }} 吨 × 水价 {{ fmtNum(Number(coForm.water_price) || 0) }} = <b>{{ yuan(coWaterCents) }}</b></div>
        <div class="co-hint" v-else>留空当前读数表示本次不抄表、水费按 0 计。</div>
      </div>

      <div class="co-card">
        <div class="co-card-title">
          <span>其他费用</span>
          <button type="button" class="add-link" @click="coForm.other_items.push({ item_name: '', amount: '', kind: 'add' })">＋ 添加一项</button>
        </div>
        <div v-if="!coForm.other_items.length" class="co-hint">如物业费、押金抵扣等；每项可选「追加」或「减免」。</div>
        <div v-for="(it, idx) in coForm.other_items" :key="idx" class="other-item-row" style="grid-template-columns:1fr 82px 52px 34px">
          <input v-model.trim="it.item_name" type="text" placeholder="费用名称" maxlength="30" />
          <input v-model="it.amount" type="number" inputmode="decimal" min="0" step="0.01" placeholder="金额" />
          <button type="button" class="oi-kind" :class="{ deduct: it.kind === 'deduct' }" @click="it.kind = it.kind === 'deduct' ? 'add' : 'deduct'">{{ it.kind === 'deduct' ? '减免' : '追加' }}</button>
          <button type="button" class="oi-del" @click="coForm.other_items.splice(idx, 1)">×</button>
        </div>
      </div>

      <div class="co-card">
        <div class="co-card-title">备注</div>
        <input v-model.trim="coForm.remark" type="text" placeholder="选填，如押金抵扣说明" maxlength="200" />
      </div>

      <div class="co-total">结算账单预估：<b>{{ yuan(coTotalCents) }}</b></div>
      <div class="op-tip">保存后自动生成一张结算收款账单（含以上全部费用），房间转为「空置」并清空租客与合同。</div>
      <div v-if="coErr" class="form-err">{{ coErr }}</div>
      <button type="button" class="btn btn-primary btn-block" :disabled="coBusy" @click="doCheckout">{{ coBusy ? '结算中…' : '确认退租并结算' }}</button>
    </Sheet>

    <!-- 认租登记 -->
    <Sheet :show="showCheckin" title="认租登记" @update:show="showCheckin = false">
      <div class="op-room">房间：<b>{{ ciRoom ? ciRoom.full_name : '' }}</b></div>
      <div class="field">
        <label>租客姓名 <span style="color:var(--red)">*</span></label>
        <input v-model.trim="ciForm.tenant_name" type="text" placeholder="请输入租客姓名" maxlength="20" />
      </div>
      <div class="field">
        <label>租客手机号</label>
        <input v-model.trim="ciForm.tenant_phone" type="tel" placeholder="选填" maxlength="20" />
      </div>
      <div class="field-row2">
        <div class="field">
          <label>合同开始日期</label>
          <DatePicker v-model="ciForm.contract_start" placeholder="选择开始日期" />
        </div>
        <div class="field">
          <label>合同结束日期</label>
          <DatePicker v-model="ciForm.contract_end" placeholder="选择结束日期" />
        </div>
      </div>
      <div class="field">
        <label>月租金（元）</label>
        <div class="unit-input"><input v-model="ciForm.base_rent" type="number" inputmode="decimal" min="0" step="0.01" :placeholder="ciRoom ? '保持原租金 ' + yuanPlain(ciRoom.base_rent_cents) : '0.00'" /><span class="unit">元</span></div>
      </div>
      <div class="op-tip">保存后房间状态变为「在租」，原电表 / 水表底数保留，下一笔抄表继续按上次读数计算用量。</div>
      <div v-if="ciErr" class="form-err">{{ ciErr }}</div>
      <button type="button" class="btn btn-primary btn-block" :disabled="ciBusy" @click="doCheckin">{{ ciBusy ? '保存中…' : '确认认租' }}</button>
    </Sheet>

    <Sheet :show="showSwitch" title="切换公寓 / 房源组" @update:show="showSwitch = false">
      <div class="prop-pick-list">
        <button type="button" class="prop-pick" :class="{ active: store.propertyId === 0 }" @click="chooseProp(0)">
          <span class="pp-main"><b>全部公寓（汇总）</b><small>查看所有公寓的房间</small></span>
        </button>
        <button v-for="p in store.properties" :key="p.id" type="button" class="prop-pick" :class="{ active: store.propertyId === p.id }" @click="chooseProp(p.id)">
          <span class="pp-main"><b>{{ p.name }}</b><small>{{ p.room_count }} 间房 · 在租 {{ p.rented_count }} 间</small></span>
          <svg v-if="store.propertyId === p.id" viewBox="0 0 24 24" class="pp-check"><path d="M20 6L9 17l-5-5" /></svg>
        </button>
      </div>
    </Sheet>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, yuan, yuanPlain, fmtNum, todayStr, currentMonth, monthRange } from '../api.js';
import { store, loadProperties, setCurrentProperty, currentPropertyName, propertyOptions } from '../store.js';
import { showToast } from '../toast.js';
import Sheet from '../components/Sheet.vue';
import Select from '../components/Select.vue';
import DatePicker from '../components/DatePicker.vue';

const route = useRoute();
const router = useRouter();
const filters = [
  { value: 'all', label: '全部' },
  { value: 'rented', label: '在租' },
  { value: 'vacant', label: '空置' },
  { value: 'expiring', label: '即将到期' },
];
const filter = ref('all');
const expiringOnly = ref(false);
const q = ref('');
const rooms = ref([]);
const allCounts = ref(null);
const loading = ref(false);
const loaded = ref(false);
const showForm = ref(false);
const showSwitch = ref(false);
const saving = ref(false);
const formErr = ref('');
const formTitle = ref('新增房间');
const form = reactive({
  property_id: 0, room_no: '', tenant_name: '', tenant_phone: '', base_rent: '', electricity_price: '', water_price: '', contract_start: '', contract_end: '',
});

const showCheckout = ref(false);
const coBusy = ref(false);
const coErr = ref('');
const coRoom = ref(null);
const coForm = reactive({ rent_amount: '', rent_discount: '', electricity_current: '', electricity_price: '', water_current: '', water_price: '', period_start: '', period_end: '', other_items: [], remark: '' });

// 退租结算费用预算（与账单生成口径一致：读数差 × 单价，其他费用追加/减免）
const coElecUsage = computed(() => {
  if (coForm.electricity_current === '' || coForm.electricity_current == null) return 0;
  const cur = Number(coForm.electricity_current) || 0;
  const last = coRoom.value && coRoom.value.latest_reading ? Number(coRoom.value.latest_reading.current_reading) : null;
  if (last == null) return 0; // 首笔为入住底数，用量 0
  const usage = Math.round((cur - last) * 100) / 100;
  return usage > 0 ? usage : 0;
});
const coElecCents = computed(() => Math.round(coElecUsage.value * (Number(coForm.electricity_price) || 0) * 100));
const coWaterUsage = computed(() => {
  if (coForm.water_current === '' || coForm.water_current == null) return 0;
  const cur = Number(coForm.water_current) || 0;
  const last = coRoom.value && coRoom.value.latest_water ? Number(coRoom.value.latest_water.current_reading) : null;
  if (last == null) return 0;
  const usage = Math.round((cur - last) * 100) / 100;
  return usage > 0 ? usage : 0;
});
const coWaterCents = computed(() => Math.round(coWaterUsage.value * (Number(coForm.water_price) || 0) * 100));
const coOtherCents = computed(() => coForm.other_items.reduce((s, it) => {
  const amt = Math.round((Number(it.amount) || 0) * 100);
  return s + (it.kind === 'deduct' ? -amt : amt);
}, 0));
const coTotalCents = computed(() => {
  const rent = Math.max(0, Math.round((Number(coForm.rent_amount) || 0) * 100) - Math.round((Number(coForm.rent_discount) || 0) * 100));
  return Math.max(0, rent + coElecCents.value + coWaterCents.value + coOtherCents.value);
});

const showCheckin = ref(false);
const ciBusy = ref(false);
const ciErr = ref('');
const ciRoom = ref(null);
const ciForm = reactive({ tenant_name: '', tenant_phone: '', contract_start: '', contract_end: '', base_rent: '' });

let debounceTimer = null;

const formPropPrice = computed(() => {
  const p = store.properties.find((x) => x.id === Number(form.property_id));
  return p ? p.default_electricity_price : 1.2;
});
const formPropWaterPrice = computed(() => {
  const p = store.properties.find((x) => x.id === Number(form.property_id));
  return p ? (p.default_water_price || 5) : 5;
});

function tagClass(r) {
  if (r.status === 'vacant') return 'gray';
  if (r.expiring) return r.contract_days_left < 0 ? 'red' : 'orange';
  return 'green';
}
function calcCounts(list) {
  return {
    all: list.length,
    rented: list.filter((x) => x.status === 'rented').length,
    vacant: list.filter((x) => x.status === 'vacant').length,
    expiring: list.filter((x) => x.expiring).length,
  };
}
function countOf(v) {
  if (!allCounts.value) return null;
  if (v === 'expiring') return allCounts.value.expiring;
  if (v === 'all') return allCounts.value.all;
  if (v === 'rented') return allCounts.value.rented;
  if (v === 'vacant') return allCounts.value.vacant;
  return null;
}
/** 入住时长：按合同开始日期计算，展示为 X天 / X个月 / X年X个月 */
function stayLabel(r) {
  if (!r.contract_start) return '';
  const start = new Date(r.contract_start + 'T00:00:00');
  const now = new Date();
  if (Number.isNaN(start.getTime()) || start > now) return '';
  let months = (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth());
  if (now.getDate() < start.getDate()) months -= 1;
  if (months < 0) return '';
  if (months < 1) {
    const days = Math.max(1, Math.floor((now - start) / 86400000));
    return `入住${days}天`;
  }
  if (months < 12) return `入住${months}个月`;
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return rest ? `入住${years}年${rest}个月` : `入住${years}年`;
}

async function load() {
  loading.value = true;
  try {
    const params = { property_id: store.propertyId, filter: expiringOnly.value ? 'expiring' : filter.value, q: q.value };
    const list = await api.rooms.list(params);
    rooms.value = list;
    loaded.value = true;
    if (q.value === '' && !expiringOnly.value && !allCounts.value) allCounts.value = calcCounts(list);
  } catch (e) {
    showToast(e.message || '加载失败', 'err');
  } finally {
    loading.value = false;
  }
}
function refreshCounts() {
  allCounts.value = null;
  load().then(async () => {
    try {
      const list = await api.rooms.list({ property_id: store.propertyId, filter: 'all', q: '' });
      allCounts.value = calcCounts(list);
    } catch (e) { /* ignore */ }
  });
}
function debouncedLoad() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => { load(); }, 280);
}
function setFilter(v) {
  expiringOnly.value = v === 'expiring';
  filter.value = expiringOnly.value ? 'all' : v;
  load();
}
function clearExpiring() {
  expiringOnly.value = false;
  filter.value = 'all';
  router.replace({ path: '/rooms' });
  refreshCounts();
}
function chooseProp(id) {
  setCurrentProperty(id);
  showSwitch.value = false;
  refreshCounts();
}
function switchProp() { showSwitch.value = true; }

function openAdd() {
  formErr.value = '';
  form.property_id = store.propertyId > 0 ? store.propertyId : (store.properties[0] ? store.properties[0].id : 0);
  form.room_no = '';
  form.tenant_name = '';
  form.tenant_phone = '';
  form.base_rent = '';
  form.electricity_price = '';
  form.water_price = '';
  form.contract_start = '';
  form.contract_end = '';
  formTitle.value = route.query.renter === '1' ? '录入租客' : '新增房间';
  showForm.value = true;
}
function onPropChange() { /* placeholder price hint updates reactively */ }

async function submitForm() {
  formErr.value = '';
  if (!form.property_id) { formErr.value = '请选择所属公寓'; return; }
  if (!form.room_no) { formErr.value = '请填写房号'; return; }
  if (form.base_rent !== '' && (Number(form.base_rent) < 0 || !Number.isFinite(Number(form.base_rent)))) { formErr.value = '月租金必须为不小于 0 的数字'; return; }
  saving.value = true;
  try {
    const dup = await api.rooms.list({ property_id: Number(form.property_id), q: form.room_no, filter: 'all' });
    if (dup.some((x) => x.room_no === form.room_no)) {
      formErr.value = `该公寓下已存在房号「${form.room_no}」，请换一个`;
      return;
    }
    const payload = {
      property_id: Number(form.property_id),
      room_no: form.room_no,
      tenant_name: form.tenant_name,
      tenant_phone: form.tenant_phone,
      base_rent: form.base_rent === '' ? 0 : Number(form.base_rent),
      electricity_price: form.electricity_price === '' ? null : Number(form.electricity_price),
      water_price: form.water_price === '' ? null : Number(form.water_price),
      contract_start: form.contract_start,
      contract_end: form.contract_end,
    };
    await api.rooms.create(payload);
    showToast(form.tenant_name ? '已保存，房间状态：在租' : '房间已添加');
    showForm.value = false;
    await loadProperties();
    refreshCounts();
  } catch (e) {
    formErr.value = e.message || '保存失败';
  } finally {
    saving.value = false;
  }
}

function openCheckout(r) {
  coRoom.value = r;
  coErr.value = '';
  const mr = monthRange(currentMonth());
  coForm.rent_amount = String(Math.round(Number(r.base_rent_cents || 0) / 100));
  coForm.rent_discount = '';
  coForm.electricity_current = '';
  coForm.electricity_price = r.electricity_price != null ? String(r.electricity_price) : '';
  coForm.water_current = '';
  coForm.water_price = r.water_price != null ? String(r.water_price) : '';
  coForm.period_start = mr.start;
  coForm.period_end = todayStr() > mr.end ? todayStr() : mr.end;
  coForm.other_items = [];
  coForm.remark = '';
  showCheckout.value = true;
}
async function doCheckout() {
  if (!coRoom.value) return;
  coErr.value = '';
  coBusy.value = true;
  try {
    const otherItems = coForm.other_items
      .filter((it) => String(it.item_name || '').trim() || Number(it.amount))
      .map((it) => {
        const amt = Number(it.amount) || 0;
        return { item_name: String(it.item_name || '').trim(), amount: it.kind === 'deduct' ? -amt : amt, note: '' };
      });
    await api.rooms.checkout(coRoom.value.id, {
      rent_amount: coForm.rent_amount === '' ? 0 : Number(coForm.rent_amount),
      rent_discount: coForm.rent_discount === '' ? 0 : Number(coForm.rent_discount),
      electricity_current: coForm.electricity_current,
      electricity_price: coForm.electricity_price === '' ? undefined : Number(coForm.electricity_price),
      water_current: coForm.water_current,
      water_price: coForm.water_price === '' ? undefined : Number(coForm.water_price),
      period_start: coForm.period_start,
      period_end: coForm.period_end,
      due_date: coForm.period_end,
      other_items: otherItems,
      remark: coForm.remark,
    });
    showToast('退租结算完成，已生成结算账单，房间转为空置');
    showCheckout.value = false;
    await loadProperties();
    refreshCounts();
  } catch (e) {
    coErr.value = e.message || '退租结算失败';
  } finally {
    coBusy.value = false;
  }
}

function openCheckin(r) {
  ciRoom.value = r;
  ciErr.value = '';
  ciForm.tenant_name = '';
  ciForm.tenant_phone = '';
  ciForm.contract_start = todayStr();
  ciForm.contract_end = '';
  ciForm.base_rent = '';
  showCheckin.value = true;
}
async function doCheckin() {
  if (!ciRoom.value) return;
  ciErr.value = '';
  if (!ciForm.tenant_name.trim()) { ciErr.value = '请填写租客姓名'; return; }
  ciBusy.value = true;
  try {
    const payload = {
      tenant_name: ciForm.tenant_name,
      tenant_phone: ciForm.tenant_phone,
      contract_start: ciForm.contract_start,
      contract_end: ciForm.contract_end,
    };
    if (ciForm.base_rent !== '') payload.base_rent = Number(ciForm.base_rent);
    await api.rooms.update(ciRoom.value.id, payload);
    showToast('认租登记完成，房间已设为在租');
    showCheckin.value = false;
    await loadProperties();
    refreshCounts();
  } catch (e) {
    ciErr.value = e.message || '认租登记失败';
  } finally {
    ciBusy.value = false;
  }
}

watch(() => store.propertyId, () => { refreshCounts(); });
watch(() => route.query, (qs) => {
  if (qs.add === '1' || qs.renter === '1') {
    refresherOpen();
  }
  if (qs.expiring === '1') {
    expiringOnly.value = true;
    filter.value = 'all';
    load();
  }
}, { immediate: true });

async function refresherOpen() {
  try {
    if (!store.properties.length) await loadProperties();
    if (!store.properties.length) { showToast('请先到「我的」新增公寓', 'err'); router.replace('/rooms'); showSwitch.value = false; return; }
    openAdd();
    router.replace({ path: '/rooms' });
  } catch (e) { /* ignore */ }
}

onMounted(async () => {
  try { await loadProperties(); } catch (e) { /* ignore */ }
  if (route.query.add !== '1' && route.query.renter !== '1') refreshCounts();
});
onBeforeUnmount(() => clearTimeout(debounceTimer));
</script>

<style scoped>
.expiring-banner{display:flex;align-items:center;justify-content:space-between;gap:8px;background:var(--orange-soft);color:#b45309;font-size:12.5px;font-weight:600;padding:9px 12px;border-radius:12px;margin-bottom:10px}
.expiring-banner button{font-size:12px;font-weight:700;color:#b45309;white-space:nowrap}
.room-extra{display:flex;flex-wrap:wrap;gap:4px 14px;margin-top:7px;font-size:11.5px;color:var(--muted)}
.room-extra b{color:var(--text-2);font-weight:700}
.room-meta{margin-top:8px;font-size:12px;color:var(--muted);display:flex;flex-wrap:wrap;gap:4px 14px}
.room-meta b{color:var(--text-2);font-weight:700}
.rr-tags{display:flex;flex-wrap:wrap;gap:4px;justify-content:flex-end;margin-top:5px}
.stay-tag{background:var(--blue-soft,#eef4ff);color:var(--primary)}
.room-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:9px;padding-top:9px;border-top:1px solid var(--line)}
.act-btn{font-size:12px;font-weight:700;padding:5px 12px;border-radius:999px;border:1px solid var(--line);background:#fff;color:var(--text-2)}
.act-btn.on{background:var(--primary-soft);color:var(--primary);border-color:transparent}
.op-room{font-size:13px;color:var(--text-2);margin-bottom:12px}
.op-tip{font-size:12px;line-height:1.5;color:var(--muted);background:#f8f9fc;border-radius:10px;padding:9px 11px;margin-bottom:12px}
.co-card{border:1px solid var(--line);border-radius:12px;padding:12px;margin-bottom:10px;background:#fff}
.co-card-title{display:flex;align-items:center;justify-content:space-between;font-size:13.5px;font-weight:800;margin-bottom:10px;color:var(--text)}
.co-calc{font-size:12px;color:var(--muted);background:linear-gradient(135deg,#eef4ff,#f4f0ff);border-radius:8px;padding:7px 10px;margin-top:8px}
.co-calc b{color:var(--primary);font-size:13.5px}
.co-hint{font-size:11.5px;color:var(--muted);line-height:1.6}
.co-total{display:flex;align-items:center;justify-content:space-between;font-size:14px;font-weight:700;color:var(--text);background:linear-gradient(135deg,#eef4ff,#f4f0ff);border-radius:12px;padding:12px 14px;margin-bottom:12px}
.co-total b{font-size:20px;color:var(--primary);font-variant-numeric:tabular-nums}
.prop-pick-list{display:flex;flex-direction:column;gap:8px}
.prop-pick{display:flex;align-items:center;gap:10px;width:100%;text-align:left;padding:12px;border-radius:14px;background:#f8f9fc;border:1.5px solid transparent}
.prop-pick.active{background:#f3f7ff;border-color:var(--primary)}
.pp-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.pp-main b{font-size:13.5px;font-weight:700;word-break:break-all;line-height:1.4}
.pp-main small{font-size:11.5px;color:var(--muted)}
.pp-check{width:18px;height:18px;fill:none;stroke:var(--primary);stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0}
</style>
