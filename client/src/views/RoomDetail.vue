<template>
  <div>
    <SubTop title="房间详情" fallback="/rooms">
      <template #right>
        <button type="button" class="sub-back" aria-label="编辑" @click="openEdit">
          <svg viewBox="0 0 24 24"><path d="M4 20h16M6 16l9.5-9.5a2 2 0 012.8 0l.7.7a2 2 0 010 2.8L9.5 19.5 5 20l1-4z" /></svg>
        </button>
      </template>
    </SubTop>

    <div class="page" style="padding-top:10px">
      <div v-if="loading && !data" class="skeleton" style="height:150px"></div>
      <template v-else-if="data">
        <div class="detail-hero">
          <div class="detail-top">
            <div class="avatar" :style="{ background: data.room.status === 'vacant' ? 'linear-gradient(135deg,#98a2b3,#c5ccd8)' : 'linear-gradient(135deg,#2f6bff,#6d6bff)' }">{{ data.room.room_no.slice(-2) }}</div>
            <div style="flex:1;min-width:0">
              <div class="detail-name" style="font-size:16px;line-height:1.45;word-break:break-all">{{ data.room.full_name }}</div>
              <div class="detail-phone" style="margin-top:5px">
                <template v-if="data.room.status === 'rented'">租客：{{ data.room.tenant_name }}<template v-if="data.room.tenant_phone"> · {{ data.room.tenant_phone }}</template></template>
                <template v-else>当前空置，可录入租客</template>
              </div>
            </div>
            <span class="tag" :class="statusTagClass" style="flex-shrink:0">{{ data.room.status_label }}</span>
          </div>
          <div class="detail-balance" style="margin-top:14px">
            <div>
              <div class="db-label">月租金</div>
              <div class="db-num" style="font-size:27px">{{ yuan(data.room.base_rent_cents) }}</div>
            </div>
            <div style="text-align:right">
              <div class="db-label">电价</div>
              <div style="font-size:17px;font-weight:800;margin-top:2px">{{ data.room.electricity_price }} <small style="font-size:11px;font-weight:500;color:var(--muted)">元/度</small></div>
            </div>
          </div>
          <div v-if="data.room.expiring" class="expire-warn" :class="{ over: data.room.contract_days_left < 0 }">
            ⏰ {{ data.room.contract_days_left < 0 ? `合同已于 ${data.room.contract_end} 到期（已超 ${-data.room.contract_days_left} 天）` : (data.room.contract_days_left === 0 ? '合同今天到期，请及时续签' : `合同将于 ${data.room.contract_end} 到期（还有 ${data.room.contract_days_left} 天）`) }}
          </div>
        </div>

        <div class="action-row3">
          <router-link :to="{ path: '/meter', query: { room_id: data.room.id } }" class="btn btn-primary">
            <svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="3" /><path d="M8 8h8M8 12h3M15 12h1M8 16h3M15 16h1" /></svg>
            <span>抄表</span>
          </router-link>
          <router-link :to="{ path: '/bills/new', query: { room_id: data.room.id } }" class="btn btn-soft">
            <svg viewBox="0 0 24 24"><path d="M5 3h14a1 1 0 011 1v17l-3-2-3 2-3-2-3 2-3-2V4a1 1 0 011-1z" /><path d="M12 7v7M9 11h6" /></svg>
            <span>生成账单</span>
          </router-link>
          <button type="button" class="btn btn-ghost" @click="openEdit">
            <svg viewBox="0 0 24 24"><path d="M4 20h16M6 16l9.5-9.5a2 2 0 012.8 0l.7.7a2 2 0 010 2.8L9.5 19.5 5 20l1-4z" /></svg>
            <span>编辑</span>
          </button>
        </div>

        <!-- 当前账期账单状态 -->
        <div class="section-head" style="margin-top:20px">
          <div class="section-title">当前账期账单</div>
          <router-link :to="{ path: '/bills', query: { q: data.room.room_no } }" class="section-more">全部账单 ›</router-link>
        </div>
        <div v-if="data.current_bill" class="card" style="padding:14px 16px" @click="router.push('/bills/' + data.current_bill.id)">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
            <div style="min-width:0">
              <div style="font-size:14px;font-weight:800">{{ data.current_bill.period_start }} 至 {{ data.current_bill.period_end }}</div>
              <div style="font-size:12px;color:var(--muted);margin-top:3px">{{ data.current_bill.due_text || '已收款' }} · 交租日 {{ data.current_bill.due_date }}</div>
            </div>
            <div style="text-align:right;flex-shrink:0">
              <div style="font-size:17px;font-weight:800;font-variant-numeric:tabular-nums">{{ yuan(data.current_bill.total_amount_cents) }}</div>
              <span class="tag" :class="billTag(data.current_bill)" style="margin-top:4px">{{ data.current_bill.status_label }}</span>
            </div>
          </div>
          <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--line);display:flex;justify-content:space-between;font-size:12px;color:var(--muted)">
            <span>租金 {{ yuan(data.current_bill.rent_amount_cents) }}<template v-if="data.current_bill.rent_discount_cents">（减免 {{ yuan(data.current_bill.rent_discount_cents) }}）</template> · 电费 {{ yuan(data.current_bill.electricity_amount_cents) }}<template v-if="data.current_bill.other_fee_cents"> · 其他 {{ yuan(data.current_bill.other_fee_cents) }}</template></span>
            <span style="color:var(--primary);font-weight:700">查看 ›</span>
          </div>
        </div>
        <div v-else class="card empty" style="padding:24px 16px">
          <div class="e-title">当前账期尚未出账</div>
          <div class="e-sub">可以先抄表录入本期读数，再生成账单</div>
          <div style="margin-top:12px;display:flex;gap:8px;justify-content:center">
            <router-link :to="{ path: '/bills/new', query: { room_id: data.room.id } }" class="btn btn-primary btn-sm">生成账单</router-link>
          </div>
        </div>

        <!-- 基本信息 -->
        <div class="section-head"><div class="section-title">基本信息</div></div>
        <div class="info-card" style="margin-top:0">
          <div class="info-row"><span class="ir-label">房号</span><span class="ir-val">{{ data.room.room_no }}</span></div>
          <div class="info-row"><span class="ir-label">所属公寓</span><span class="ir-val">{{ data.room.property_name }}</span></div>
          <div class="info-row"><span class="ir-label">租客</span><span class="ir-val">{{ data.room.tenant_name || '—' }}</span></div>
          <div class="info-row"><span class="ir-label">手机号</span><span class="ir-val">{{ data.room.tenant_phone || '—' }}</span></div>
          <div class="info-row"><span class="ir-label">月租金</span><span class="ir-val">{{ yuan(data.room.base_rent_cents) }}</span></div>
          <div class="info-row"><span class="ir-label">电价</span><span class="ir-val">{{ data.room.electricity_price }} 元/度<template v-if="store.settings"><span style="color:var(--muted);font-weight:400;font-size:11.5px">（公寓默认 {{ data.property.default_electricity_price }}）</span></template></span></div>
          <div class="info-row"><span class="ir-label">水价</span><span class="ir-val">{{ data.room.water_price }} 元/吨<template v-if="store.settings"><span style="color:var(--muted);font-weight:400;font-size:11.5px">（公寓默认 {{ data.property.default_water_price }}）</span></template></span></div>
          <div class="info-row"><span class="ir-label">合同周期</span><span class="ir-val">{{ data.room.contract_start || '—' }} 至 {{ data.room.contract_end || '—' }}</span></div>
          <div class="info-row"><span class="ir-label">最近抄表</span><span class="ir-val">{{ data.latest_reading ? `${data.latest_reading.reading_date} · ${fmtNum(data.latest_reading.previous_reading)} → ${fmtNum(data.latest_reading.current_reading)} 度（用量 ${fmtNum(data.latest_reading.usage)} 度）` : '暂无抄表记录' }}</span></div>
        </div>

        <!-- 历史账单 -->
        <div class="section-head">
          <div class="section-title">历史账单</div>
          <span style="font-size:12px;color:var(--muted)">共 {{ data.bills.length }} 张</span>
        </div>
        <div class="info-card" style="margin-top:0">
          <template v-if="!data.bills.length"><div class="empty" style="padding:18px 0"><div class="e-sub">还没有账单记录</div></div></template>
          <div v-for="b in data.bills" :key="b.id" class="mini-bill" @click="router.push('/bills/' + b.id)">
            <div class="mb-main">
              <div class="mb-title">{{ b.period_start }} 至 {{ b.period_end }}</div>
              <div class="mb-sub">{{ b.bill_type === 'payable' ? '付款账单' : '收款账单' }} · {{ b.source_label }} · 交租日 {{ b.due_date }}</div>
            </div>
            <div class="mb-right">
              <div class="mb-amt">{{ yuan(b.total_amount_cents) }}</div>
              <span class="tag" :class="billTag(b)" style="margin-top:4px">{{ b.status_label }}</span>
            </div>
          </div>
        </div>

        <!-- 抄表记录 -->
        <div class="section-head">
          <div class="section-title">抄表记录</div>
          <router-link :to="{ path: '/meter', query: { room_id: data.room.id } }" class="section-more">去抄表 ›</router-link>
        </div>
        <div class="info-card" style="margin-top:0">
          <template v-if="!data.readings.length"><div class="empty" style="padding:18px 0"><div class="e-sub">还没有抄表记录，下一步保存的本期读数将成为下期上期读数</div></div></template>
          <div v-for="r in data.readings" :key="r.id" class="info-row" style="align-items:flex-start">
            <div>
              <div style="font-weight:700;font-size:13.5px">{{ fmtNum(r.previous_reading) }} → {{ fmtNum(r.current_reading) }} 度</div>
              <div style="font-size:11.5px;color:var(--muted);margin-top:2px">抄表 {{ r.reading_date }} · 区间 {{ r.period_start }} 至 {{ r.period_end }}</div>
            </div>
            <div style="text-align:right;flex-shrink:0">
              <div style="font-size:13.5px;font-weight:800">{{ fmtNum(r.usage) }} 度 · {{ r.billed ? yuan(r.amount_cents) : '约 ' + yuan(r.amount_cents) }}</div>
              <div style="font-size:11.5px;color:var(--muted);margin-top:2px">{{ r.billed ? '已出账 · 单价 ' + r.effective_price + ' 元/度' : '未出账 · 按公寓默认价 ' + r.effective_price + ' 元/度估算' }}</div>
            </div>
          </div>
        </div>

        <div style="text-align:center;margin-top:18px">
          <button type="button" class="link-danger" @click="confirmDelete = true">删除该房间</button>
        </div>
      </template>
    </div>

    <!-- 编辑房间 -->
    <Sheet :show="showEdit" title="编辑房间信息" @update:show="showEdit = false">
      <form v-if="data" @submit.prevent="submitEdit">
        <div class="field">
          <label>所属公寓 / 房源组</label>
          <Select v-model="edit.property_id" :options="propertyOptions(false)" placeholder="请选择公寓" title="选择公寓" />
        </div>
        <div class="field-row2">
          <div class="field">
            <label>房号 <span style="color:var(--red)">*</span></label>
            <input v-model.trim="edit.room_no" type="text" maxlength="20" />
          </div>
          <div class="field">
            <label>月租金（元）</label>
            <div class="unit-input"><input v-model="edit.base_rent" type="number" inputmode="decimal" min="0" step="0.01" /><span class="unit">元</span></div>
          </div>
        </div>
        <div class="field-row2">
          <div class="field">
            <label>租客姓名</label>
            <input v-model.trim="edit.tenant_name" type="text" placeholder="清空则房间变为空置" maxlength="20" />
          </div>
          <div class="field">
            <label>租客手机号</label>
            <input v-model.trim="edit.tenant_phone" type="tel" maxlength="20" />
          </div>
        </div>
        <div class="field-row2">
          <div class="field">
            <label>电价（元/度）</label>
            <div class="unit-input"><input v-model="edit.electricity_price" type="number" inputmode="decimal" min="0.01" step="0.01" placeholder="留空跟随公寓默认电价" /><span class="unit">元/度</span></div>
          </div>
          <div class="field">
            <label>水价（元/吨）</label>
            <div class="unit-input"><input v-model="edit.water_price" type="number" inputmode="decimal" min="0.01" step="0.01" placeholder="留空跟随公寓默认水价" /><span class="unit">元/吨</span></div>
          </div>
        </div>
        <div class="field-row2">
          <div class="field"><label>合同开始日期</label><DatePicker v-model="edit.contract_start" /></div>
          <div class="field"><label>合同结束日期</label><DatePicker v-model="edit.contract_end" /></div>
        </div>
        <div v-if="editErr" class="form-err">{{ editErr }}</div>
        <button type="submit" class="btn btn-primary btn-block" :disabled="saving">{{ saving ? '保存中…' : '保存修改' }}</button>
      </form>
    </Sheet>

    <ConfirmDialog
      :show="confirmDelete"
      title="删除房间"
      :message="data ? `确定删除「${data.room.full_name}」吗？该房间名下的抄表记录、账单与自动生成的流水也会一并删除，且无法恢复。` : ''"
      confirm-text="确认删除"
      :loading="deleting"
      @cancel="confirmDelete = false"
      @confirm="doDelete"
    />
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, yuan, yuanPlain, fmtNum } from '../api.js';
import { store, loadProperties, propertyOptions } from '../store.js';
import { showToast } from '../toast.js';
import SubTop from '../components/SubTop.vue';
import Sheet from '../components/Sheet.vue';
import Select from '../components/Select.vue';
import DatePicker from '../components/DatePicker.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';

const route = useRoute();
const router = useRouter();
const data = ref(null);
const loading = ref(false);
const showEdit = ref(false);
const editErr = ref('');
const saving = ref(false);
const confirmDelete = ref(false);
const deleting = ref(false);
const edit = reactive({
  property_id: 0, room_no: '', tenant_name: '', tenant_phone: '', base_rent: '', electricity_price: '', water_price: '', contract_start: '', contract_end: '',
});

const statusTagClass = computed(() => {
  if (!data.value) return 'gray';
  const r = data.value.room;
  if (r.status === 'vacant') return 'gray';
  if (r.expiring) return r.contract_days_left < 0 ? 'red' : 'orange';
  return 'green';
});
function billTag(b) {
  if (b.status === 'paid') return 'green';
  if (b.overdue) return 'red';
  return b.bill_type === 'payable' ? 'purple' : 'blue';
}

async function load() {
  loading.value = true;
  try {
    data.value = await api.rooms.detail(route.params.id);
  } catch (e) {
    showToast(e.message || '加载失败', 'err');
  } finally {
    loading.value = false;
  }
}

function openEdit() {
  if (!data.value) return;
  const r = data.value.room;
  edit.property_id = r.property_id;
  edit.room_no = r.room_no;
  edit.tenant_name = r.tenant_name;
  edit.tenant_phone = r.tenant_phone;
  edit.base_rent = String(r.base_rent_cents / 100);
  // 只回填房间「自身显式设置」的单价；若房间跟随公寓/账号默认（own_* 为 null），留空让用户看到占位提示。
  edit.electricity_price = r.own_electricity_price != null ? String(r.own_electricity_price) : '';
  edit.water_price = r.own_water_price != null ? String(r.own_water_price) : '';
  edit.contract_start = r.contract_start || '';
  edit.contract_end = r.contract_end || '';
  editErr.value = '';
  showEdit.value = true;
}

async function submitEdit() {
  editErr.value = '';
  if (!edit.room_no) { editErr.value = '房号不能为空'; return; }
  saving.value = true;
  try {
    // 留空表示「跟随公寓/账号默认」；只有用户主动填写的值才会作为房间自身单价保存
    await api.rooms.update(route.params.id, {
      property_id: Number(edit.property_id),
      room_no: edit.room_no,
      tenant_name: edit.tenant_name,
      tenant_phone: edit.tenant_phone,
      base_rent: edit.base_rent === '' ? 0 : Number(edit.base_rent),
      electricity_price: edit.electricity_price === '' ? null : Number(edit.electricity_price),
      water_price: edit.water_price === '' ? null : Number(edit.water_price),
      contract_start: edit.contract_start,
      contract_end: edit.contract_end,
    });
    showToast('已保存');
    showEdit.value = false;
    await Promise.all([load(), loadProperties()]);
  } catch (e) {
    editErr.value = e.message || '保存失败';
  } finally {
    saving.value = false;
  }
}

async function doDelete() {
  deleting.value = true;
  try {
    await api.rooms.remove(route.params.id);
    showToast('房间已删除');
    confirmDelete.value = false;
    await loadProperties();
    router.replace('/rooms');
  } catch (e) {
    showToast(e.message || '删除失败', 'err');
  } finally {
    deleting.value = false;
  }
}

onMounted(async () => {
  try { await loadProperties(); } catch (e) { /* ignore */ }
  load();
});
</script>

<style scoped>
.expire-warn{margin-top:13px;background:var(--orange-soft);color:#b45309;font-size:12.5px;font-weight:600;border-radius:11px;padding:8px 11px;position:relative}
.expire-warn.over{background:var(--red-soft);color:#d92d20}
.link-danger{font-size:13px;font-weight:600;color:var(--red);padding:8px 14px;border-radius:10px;background:var(--red-soft)}
</style>