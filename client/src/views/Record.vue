<template>
  <div>
    <SubTop title="记账流水" fallback="/" />
    <div class="page" style="padding-top:12px">
      <div class="form-card">
        <div class="form-card-title">记一笔</div>
        <div class="hint" style="font-size:11.5px;color:var(--muted);margin:-2px 0 12px">这里记录<b>实际发生的现金收支</b>（如维修、物业、公摊水电、押金等），与「账单」不同：账单是应收/应付的房租水电；把账单标记为已收 / 已付后，系统会自动在这里生成对应流水，无需重复手工记账。</div>
        <div class="seg-big" style="margin-bottom:14px">
          <button type="button" :class="{ active: form.type === 'income' }" @click="setType('income')">收入</button>
          <button type="button" :class="{ active: form.type === 'expense' }" @click="setType('expense')">支出</button>
        </div>
        <div v-if="!store.properties.length" class="empty" style="padding:14px 0">
          <div class="e-sub">请先到「我的」新增公寓 / 房源组，再进行记账</div>
          <router-link to="/mine" class="btn btn-primary btn-sm" style="margin-top:10px">去新增公寓</router-link>
        </div>
        <template v-else>
          <div class="amount-box">
            <span>¥</span>
            <input v-model="form.amount" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" />
          </div>
          <div class="field-row2">
            <div class="field">
              <label>公寓 / 房源组</label>
              <Select v-model="form.property_id" :options="propertyOptions(false)" placeholder="请选择公寓" title="选择公寓" @update:model-value="onPropChange" />
            </div>
            <div class="field">
              <label>费用类型</label>
              <Select v-model="form.category" :options="categoryOptions" placeholder="请选择类型" title="选择费用类型" />
            </div>
          </div>
          <div class="field-row2">
            <div class="field">
              <label>关联房间（可选）</label>
              <Select v-model="form.room_id" :options="roomOptions" title="选择房间" placeholder="不关联房间" />
            </div>
            <div class="field">
              <label>日期</label>
              <DatePicker v-model="form.txn_date" />
            </div>
          </div>
          <div class="field">
            <label>备注（可选）</label>
            <input v-model.trim="form.note" type="text" placeholder="如：302 补交租金差额" maxlength="200" />
          </div>
          <div v-if="errMsg" class="form-err">{{ errMsg }}</div>
          <button type="button" class="btn btn-primary btn-block" :disabled="saving" @click="submit">{{ saving ? '保存中…' : (form.type === 'income' ? '保存收入' : '保存支出') }}</button>
        </template>
      </div>

      <div class="section-head">
        <div class="section-title">流水明细</div>
        <span style="font-size:12px;color:var(--muted)">{{ currentPropertyName() }} · {{ list.length }} 条</span>
      </div>
      <div class="card" style="padding:6px 16px">
        <div v-if="loading && !loaded" class="skeleton" style="height:56px;margin:12px 0"></div>
        <div v-else-if="!list.length" class="empty" style="padding:26px 10px">
          <div class="e-ico">📒</div>
          <div class="e-title">还没有流水记录</div>
          <div class="e-sub">手工记账、或把账单标记为已收 / 已付后，会在这里显示</div>
        </div>
        <template v-else>
          <div v-for="t in list" :key="t.id" class="txn">
            <div class="txn-ico" :class="t.type">{{ t.type === 'income' ? '收' : '支' }}</div>
            <div class="txn-main">
              <div class="txn-title">
                {{ t.category }}
                <span v-if="t.bill_id" class="tag blue" style="margin-left:5px;cursor:pointer" @click="router.push('/bills/' + t.bill_id)">账单 ›</span>
                <span v-if="t.note" style="font-weight:500;color:var(--muted)"> · {{ t.note }}</span>
              </div>
              <div class="txn-meta">{{ t.txn_date }} · {{ t.room_label || t.property_name }}</div>
            </div>
            <div class="txn-amt" :class="t.type">{{ t.type === 'income' ? '+' : '-' }}{{ yuan(t.amount_cents) }}</div>
            <button v-if="!t.bill_id" type="button" class="txn-del" aria-label="删除流水" @click="askDelete(t)">
              <svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13" /></svg>
            </button>
          </div>
        </template>
      </div>
    </div>

    <ConfirmDialog
      :show="!!deleting"
      title="删除流水"
      :message="deleting ? `确定删除这笔${deleting.type === 'income' ? '收入' : '支出'}流水（${deleting.category} ${yuan(deleting.amount_cents)}）吗？删除后无法恢复。` : ''"
      confirm-text="确认删除"
      :loading="busy"
      @cancel="deleting = null"
      @confirm="doDelete"
    />
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue';
import { useRouter } from 'vue-router';
import { api, yuan, todayStr } from '../api.js';
import { store, loadProperties, propertyOptions, currentPropertyName } from '../store.js';
import { showToast } from '../toast.js';
import SubTop from '../components/SubTop.vue';
import Select from '../components/Select.vue';
import DatePicker from '../components/DatePicker.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';

const router = useRouter();
const list = ref([]);
const rooms = ref([]);
const loading = ref(false);
const loaded = ref(false);
const saving = ref(false);
const errMsg = ref('');
const deleting = ref(null);
const busy = ref(false);

const form = reactive({
  type: 'expense', amount: '', property_id: 0, category: '', room_id: 0, txn_date: todayStr(), note: '',
});

const incomeCats = ['租金', '押金', '水电费', '违约金', '其他收入'];
const expenseCats = ['维修', '水电费', '保洁', '物业费', '网费', '其他支出'];
const categoryOptions = computed(() => (form.type === 'income' ? incomeCats : expenseCats).map((c) => ({ value: c, label: c })));
const roomOptions = computed(() => {
  const opts = [{ value: 0, label: '不关联房间' }];
  rooms.value.forEach((r) => opts.push({ value: r.id, label: `${r.room_no}${r.tenant_name ? ' · ' + r.tenant_name : ''}` }));
  return opts;
});

function setType(t) {
  form.type = t;
  form.category = t === 'income' ? '租金' : '维修';
}

async function load() {
  loading.value = true;
  try {
    list.value = await api.transactions.list({ property_id: store.propertyId, limit: 200 });
    loaded.value = true;
  } catch (e) {
    showToast(e.message || '加载失败', 'err');
  } finally {
    loading.value = false;
  }
}

async function loadRooms() {
  rooms.value = [];
  if (!form.property_id) return;
  try { rooms.value = await api.rooms.list({ property_id: form.property_id, filter: 'all' }); } catch (e) { /* ignore */ }
}
function onPropChange() {
  form.room_id = 0;
  loadRooms();
}

async function submit() {
  errMsg.value = '';
  if (!form.property_id) { errMsg.value = '请选择公寓'; return; }
  if (!(Number(form.amount) > 0)) { errMsg.value = '请输入大于 0 的金额'; return; }
  if (!form.category) { errMsg.value = '请选择费用类型'; return; }
  if (!form.txn_date) { errMsg.value = '请选择日期'; return; }
  saving.value = true;
  try {
    await api.transactions.create({
      type: form.type, category: form.category, amount: Number(form.amount),
      property_id: Number(form.property_id), room_id: Number(form.room_id) || null,
      txn_date: form.txn_date, note: form.note,
    });
    showToast(form.type === 'income' ? '收入已记录' : '支出已记录');
    form.amount = '';
    form.note = '';
    form.txn_date = todayStr();
    await load();
  } catch (e) {
    errMsg.value = e.message || '保存失败';
  } finally {
    saving.value = false;
  }
}

function askDelete(t) { deleting.value = t; }
async function doDelete() {
  if (!deleting.value) return;
  busy.value = true;
  try {
    await api.transactions.remove(deleting.value.id);
    showToast('流水已删除');
    deleting.value = null;
    await load();
  } catch (e) {
    showToast(e.message || '删除失败', 'err');
  } finally {
    busy.value = false;
  }
}

watch(() => store.propertyId, () => { load(); });

onMounted(async () => {
  try { await loadProperties(); } catch (e) { /* ignore */ }
  form.property_id = store.propertyId > 0 ? store.propertyId : (store.properties[0] ? store.properties[0].id : 0);
  form.category = '维修';
  await loadRooms();
  load();
});
</script>