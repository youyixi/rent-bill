<template>
  <div class="page">
    <div class="page-head" style="margin-top:6px">
      <div>
        <div class="page-title">账单</div>
        <div class="page-sub">{{ currentPropertyName() }} · 共 {{ list.length }} 张</div>
      </div>
      <div style="display:flex;gap:7px">
        <router-link :to="{ path: '/bills/new', query: store.propertyId ? { property_id: store.propertyId } : {} }" class="btn btn-soft btn-sm">＋ 新账单</router-link>
      </div>
    </div>

    <div class="seg-big">
      <button type="button" :class="{ active: type === 'receivable' }" @click="switchType('receivable')">收款账单</button>
      <button type="button" :class="{ active: type === 'payable' }" @click="switchType('payable')">付款账单</button>
    </div>

    <div class="bills-toolbar">
      <div class="chips">
        <button v-for="s in currentStatusOpts" :key="s.value" type="button" class="chip" :class="{ active: status === s.value }" @click="setStatus(s.value)">{{ s.label }}</button>
      </div>
      <div class="toolbar-actions">
        <button type="button" class="sort-btn" @click="toggleSort">
          <svg viewBox="0 0 24 24"><path d="M4 7h16M6.5 12h11M9.5 17h5" /></svg>
          <span>{{ sort === 'due' ? '到期日排序' : '房间排序' }}</span>
        </button>
        <button type="button" class="sort-btn batch-toggle" :class="{ 'batch-on': batchMode }" @click="toggleBatch">
          <span>{{ batchMode ? '退出多选' : '多选' }}</span>
        </button>
      </div>
    </div>

    <div class="mini-select-row" :style="{ gridTemplateColumns: '1fr 1fr' + (q ? ' auto' : '') }">
      <Select v-model="feeType" :options="feeOpts" title="按费用类型筛选" @update:model-value="load" />
      <Select v-model="source" :options="sourceOpts" title="按账单来源筛选" @update:model-value="load" />
      <button v-if="q" type="button" class="sort-btn" style="background:var(--red-soft);color:var(--red);height:38px" @click="clearQ">“{{ q }}” ×</button>
    </div>

    <div class="summary-strip">
      <div class="ss-item">
        <div class="ss-label">总计{{ type === 'receivable' ? '应收' : '应付' }}</div>
        <div class="ss-val blue">{{ yuan(summary.total) }}</div>
      </div>
      <div class="ss-item">
        <div class="ss-label">{{ type === 'receivable' ? '待收' : '待付' }}</div>
        <div class="ss-val red">{{ yuan(summary.pending) }}</div>
      </div>
      <div class="ss-item">
        <div class="ss-label">{{ type === 'receivable' ? '已收' : '已付' }}</div>
        <div class="ss-val green">{{ yuan(summary.paid) }}</div>
      </div>
    </div>

    <div v-if="loading && !loaded">
      <div class="skeleton" style="height:88px;margin-bottom:11px" v-for="i in 3" :key="i"></div>
    </div>
    <div v-else-if="!list.length" class="card empty">
      <div class="e-ico">🧾</div>
      <div class="e-title">暂无{{ statusLabel }}{{ type === 'receivable' ? '收款' : '付款' }}账单</div>
      <div class="e-sub">{{ emptyHint }}</div>
      <div style="margin-top:14px;display:flex;gap:8px;justify-content:center">
        <router-link v-if="type === 'receivable'" to="/bills/generate" class="btn btn-primary btn-sm">批量生成账单</router-link>
        <button v-if="hasFilter" type="button" class="btn btn-ghost btn-sm" @click="resetFilters">清空筛选</button>
      </div>
    </div>

    <template v-else>
      <div v-for="b in list" :key="b.id" class="bill-card" :class="{ selected: isSelected(b.id) }" @click="onCardClick(b)">
        <div v-if="batchMode" class="bc-check" :class="{ on: isSelected(b.id) }" @click.stop="toggleSelect(b.id)">
          <svg v-if="isSelected(b.id)" viewBox="0 0 24 24"><path d="M20 6L9 17l-5-5" /></svg>
        </div>
        <div class="bc-main">
          <div class="bc-title">
            <span class="room-tag">{{ b.room_no || '公共' }}</span>
            <span v-if="b.tenant_name" class="bc-tenant">{{ b.tenant_name }}</span>
            <span v-if="store.propertyId === 0 && b.property_name" style="font-size:11px;font-weight:500;color:var(--muted)">{{ b.property_name }}</span>
          </div>
          <div class="bc-sub">
            <span>交租日 {{ b.due_date }}</span>
            <span v-if="b.status === 'pending'" :class="b.overdue ? 'due-over' : (b.days_left <= 3 ? 'due-urgent' : '')">· {{ b.due_text }}</span>
            <span v-else>· 已{{ b.bill_type === 'payable' ? '付' : '收' }}</span>
            <span>· {{ b.source_label }}</span>
          </div>
        </div>
        <div class="bc-right">
          <div class="bc-amt" :class="{ paid: b.status === 'paid' }">{{ yuan(b.total_amount_cents) }}</div>
          <span class="tag" :class="tagClass(b)">{{ b.status_label }}</span>
          <button v-if="!batchMode && b.status === 'pending'" type="button" class="bc-quick mark" :disabled="quickBusy === b.id" @click.stop="quickMark(b)">
            {{ quickBusy === b.id ? '处理中…' : quickLabel(b) }}
          </button>
        </div>
      </div>
    </template>

    <!-- 底部批量操作栏 -->
    <div v-if="batchMode" class="batch-bar">
      <button type="button" class="bb-count" @click="toggleSelectAll">{{ allSelected ? '取消全选' : '全选' }}<br />{{ selected.length }}/{{ list.length }}</button>
      <button type="button" class="btn btn-soft" :disabled="!selected.length || batchBusy" @click="batchImages">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3" /><circle cx="8.5" cy="10" r="1.5" /><path d="M21 16l-5-5-8 8" /></svg>
        <span>生成图片</span>
      </button>
      <button type="button" class="btn btn-ghost" :disabled="!selected.length || batchBusy" @click="batchExport">导出</button>
      <button type="button" class="btn btn-success" :disabled="!selected.length || batchBusy" @click="batchMark">{{ markLabel }}</button>
      <button type="button" class="btn btn-del" :disabled="!selected.length || batchBusy" @click="askBatchDelete">删除</button>
    </div>

    <ConfirmDialog
      :show="confirmMark"
      :title="markLabel"
      :message="`确定将选中的 ${selected.length} 张账单标记为「${markLabel.replace('标记', '')}」吗？${markTarget === 'paid' ? '标记后会按账单金额自动生成一条收支流水。' : '对应自动生成的收支流水也会一并撤销。'}`"
      :confirm-text="markLabel"
      :danger="false"
      :loading="batchBusy"
      @cancel="confirmMark = false"
      @confirm="doBatchMark"
    />

    <ConfirmDialog
      :show="confirmQuick"
      :title="quickTarget ? (quickTarget.bill_type === 'payable' ? '标记已付' : '标记已收') : '标记已收'"
      :message="quickTarget ? `确定将「${quickTarget.room_no || '公共'}」这张账单标记为「已${quickTarget.bill_type === 'payable' ? '付' : '收'}」吗？标记后会按账单金额自动生成一条收支流水。` : ''"
      :confirm-text="quickTarget && quickTarget.bill_type === 'payable' ? '确认标记已付' : '确认标记已收'"
      :danger="false"
      :loading="!!quickBusy"
      @cancel="confirmQuick = false; quickTarget = null"
      @confirm="doQuickMark"
    />

    <ConfirmDialog
      :show="confirmDelete"
      title="批量删除账单"
      :message="`确定删除选中的 ${selected.length} 张账单吗？账单及其自动生成的收支流水会一并删除，此操作不可恢复。`"
      confirm-text="确认删除"
      :danger="true"
      :loading="batchBusy"
      @cancel="confirmDelete = false"
      @confirm="doBatchDelete"
    />
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, yuan, downloadFile } from '../api.js';
import { store, loadProperties, currentPropertyName } from '../store.js';
import { showToast } from '../toast.js';
import Select from '../components/Select.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import { downloadBillsZip } from '../billImage.js';

const route = useRoute();
const router = useRouter();

const type = ref('receivable');
// 进入账单菜单默认展示未收款（未付款）账单
const status = ref('pending');
const feeType = ref('all');
const source = ref('');
// 进入账单菜单默认按房间排序
const sort = ref('room');
const q = ref('');
const list = ref([]);
const summary = reactive({ total: 0, pending: 0, paid: 0, count: 0, pendingCount: 0 });
const loading = ref(false);
const loaded = ref(false);
const batchMode = ref(false);
const selected = ref([]);
const batchBusy = ref(false);
const confirmMark = ref(false);
const markTarget = ref('paid');
const confirmDelete = ref(false);
const confirmQuick = ref(false);
const quickTarget = ref(null);
const quickBusy = ref(0);

const statusOpts = [
  { value: 'all', label: '全部' },
  { value: 'pending', label: '未收款' },
  { value: 'paid', label: '已收款' },
];
const statusOptsPayable = [
  { value: 'all', label: '全部' },
  { value: 'pending', label: '未付款' },
  { value: 'paid', label: '已付款' },
];
const feeOpts = [
  { value: 'all', label: '全部费用' },
  { value: 'rent', label: '含租金' },
  { value: 'electricity', label: '含电费' },
  { value: 'other', label: '含其他费用' },
];
const sourceOpts = [
  { value: '', label: '全部来源' },
  { value: 'meter', label: '抄表生成' },
  { value: 'batch', label: '批量生成' },
  { value: 'manual', label: '手动新增' },
];

const currentStatusOpts = computed(() => (type.value === 'payable' ? statusOptsPayable : statusOpts));
const statusLabel = computed(() => {
  if (status.value === 'all') return '';
  if (type.value === 'payable') return status.value === 'pending' ? '未付款' : '已付款';
  return status.value === 'pending' ? '未收款' : '已收款';
});
const hasFilter = computed(() => status.value !== 'all' || feeType.value !== 'all' || source.value !== '' || !!q.value);
const emptyHint = computed(() => {
  if (hasFilter.value) return '可以调整筛选条件或清空筛选后再看看';
  return type.value === 'receivable' ? '到「首页 → 生成账单」按账期批量生成房间账单' : '点击右上角「新账单」新增一笔付款账单（如公摊电费、维修费）';
});
const allSelected = computed(() => list.value.length > 0 && selected.value.length === list.value.length);
const markLabel = computed(() => {
  const isPay = type.value === 'payable';
  const allPaid = selected.value.length > 0 && list.value.filter((b) => selected.value.includes(b.id)).every((b) => b.status === 'paid');
  if (allPaid) return isPay ? '标记未付' : '标记未收';
  return isPay ? '标记已付' : '标记已收';
});

function tagClass(b) {
  if (b.status === 'paid') return 'green';
  if (b.overdue) return 'red';
  return b.bill_type === 'payable' ? 'purple' : 'blue';
}

function applyQuery() {
  const qs = route.query;
  if (qs.type === 'payable' || qs.type === 'receivable') type.value = qs.type;
  if (qs.status === 'pending' || qs.status === 'paid' || qs.status === 'all') status.value = qs.status;
  q.value = qs.q ? String(qs.q) : '';
  if (qs.sort === 'room' || qs.sort === 'due') sort.value = qs.sort;
}

async function load() {
  loading.value = true;
  try {
    const data = await api.bills.list({
      type: type.value, status: status.value, fee_type: feeType.value, source: source.value,
      property_id: store.propertyId, sort: sort.value, q: q.value,
    });
    list.value = data.list;
    Object.assign(summary, data.summary);
    loaded.value = true;
    selected.value = selected.value.filter((id) => list.value.some((b) => b.id === id));
  } catch (e) {
    showToast(e.message || '加载失败', 'err');
  } finally {
    loading.value = false;
  }
}

function switchType(t) {
  if (type.value === t) return;
  type.value = t;
  status.value = 'pending';
  selected.value = [];
  batchMode.value = false;
  load();
}
function setStatus(s) { status.value = s; selected.value = []; load(); }
function toggleSort() { sort.value = sort.value === 'due' ? 'room' : 'due'; load(); }
function clearQ() { q.value = ''; router.replace({ path: '/bills', query: status.value !== 'all' ? { status: status.value } : {} }); load(); }
function resetFilters() {
  status.value = 'all'; feeType.value = 'all'; source.value = ''; q.value = '';
  router.replace({ path: '/bills', query: type.value === 'payable' ? { type: 'payable' } : {} });
  load();
}
function toggleBatch() {
  batchMode.value = !batchMode.value;
  if (!batchMode.value) selected.value = [];
}
function isSelected(id) { return selected.value.includes(id); }
function toggleSelect(id) {
  const i = selected.value.indexOf(id);
  if (i >= 0) selected.value.splice(i, 1);
  else selected.value.push(id);
}
function toggleSelectAll() {
  if (selected.value.length === list.value.length) selected.value = [];
  else selected.value = list.value.map((b) => b.id);
}
function onCardClick(b) {
  if (batchMode.value) { toggleSelect(b.id); return; }
  router.push('/bills/' + b.id);
}

function quickLabel(b) {
  return b.bill_type === 'payable' ? '标记已付' : '标记已收';
}
function quickMark(b) {
  if (quickBusy.value || b.status !== 'pending') return;
  quickTarget.value = b;
  confirmQuick.value = true;
}
async function doQuickMark() {
  const b = quickTarget.value;
  if (!b) return;
  quickBusy.value = b.id;
  try {
    await api.bills.setStatus(b.id, 'paid');
    showToast(b.bill_type === 'payable' ? '已标记已付' : '已标记已收');
    confirmQuick.value = false;
    quickTarget.value = null;
    await load();
  } catch (e) {
    showToast(e.message || '操作失败', 'err');
  } finally {
    quickBusy.value = 0;
  }
}

async function batchImages() {
  if (batchBusy.value) return;
  if (!selected.value.length) { showToast('请先选择账单', 'err'); return; }
  batchBusy.value = true;
  try {
    showToast(`正在生成 ${selected.value.length} 张账单图片…`);
    const bills = [];
    for (const id of selected.value) bills.push(await api.bills.detail(id));
    await downloadBillsZip(bills, (cur, total) => { if (cur === 1 || cur === total) showToast(`正在生成图片 ${cur}/${total}…`); });
    showToast(`已打包 ${bills.length} 张账单图片（ZIP）`);
  } catch (e) {
    showToast(e.message || '生成图片失败', 'err');
  } finally {
    batchBusy.value = false;
  }
}

async function batchExport() {
  if (batchBusy.value) return;
  if (!selected.value.length) { showToast('请先选择账单', 'err'); return; }
  batchBusy.value = true;
  try {
    await downloadFile(`/bills/export.xlsx?ids=${selected.value.join(',')}`, `账单明细-${selected.value.length}张.xlsx`);
    showToast('Excel 已导出');
  } catch (e) {
    showToast(e.message || '导出失败', 'err');
  } finally {
    batchBusy.value = false;
  }
}

function batchMark() {
  if (!selected.value.length) { showToast('请先选择账单', 'err'); return; }
  markTarget.value = markLabel.value.includes('未') ? 'pending' : 'paid';
  confirmMark.value = true;
}

async function doBatchMark() {
  batchBusy.value = true;
  try {
    const r = await api.bills.batchStatus(selected.value, markTarget.value);
    showToast(`已更新 ${r.updated} 张账单`);
    confirmMark.value = false;
    batchMode.value = false;
    selected.value = [];
    await load();
  } catch (e) {
    showToast(e.message || '操作失败', 'err');
  } finally {
    batchBusy.value = false;
  }
}

function askBatchDelete() {
  if (!selected.value.length) { showToast('请先选择账单', 'err'); return; }
  confirmDelete.value = true;
}
async function doBatchDelete() {
  batchBusy.value = true;
  try {
    const r = await api.bills.batchRemove(selected.value);
    showToast(`已删除 ${r.deleted} 张账单`);
    confirmDelete.value = false;
    batchMode.value = false;
    selected.value = [];
    await load();
  } catch (e) {
    showToast(e.message || '删除失败', 'err');
  } finally {
    batchBusy.value = false;
  }
}

watch(() => route.query, () => { applyQuery(); load(); });
watch(() => store.propertyId, () => { selected.value = []; load(); });

onMounted(async () => {
  try { await loadProperties(); } catch (e) { /* ignore */ }
  applyQuery();
  load();
});
</script>

<style scoped>
/* 工具栏右侧按钮组：窄屏下整体不换行、不被压缩，避免「多选」变「退出多选」时被挤到下一行 */
.toolbar-actions{display:flex;gap:6px;align-items:center;flex-shrink:0;white-space:nowrap}
/* 多选按钮固定最小宽度，两种文案占位一致，切换时布局不跳动 */
.batch-toggle{min-width:76px;justify-content:center}
.sort-btn.batch-on{background:linear-gradient(135deg,var(--primary),#4f82ff);color:#fff}
.bb-count{background:none;border:none;font-size:11.5px;line-height:1.35;color:var(--text-2);text-align:center;width:48px}
.bc-quick{margin-top:2px;font-size:11px;font-weight:700;padding:3px 10px;border-radius:999px;border:1px solid var(--line);background:#fff;color:var(--text-2);white-space:nowrap}
.bc-quick.mark{color:#12b76a;border-color:#12b76a;background:rgba(18,183,106,.08)}
.bc-quick.undo{color:var(--muted)}
.bc-quick:disabled{opacity:.6}
.btn-del{color:var(--red);border:1px solid var(--line)}
</style>
