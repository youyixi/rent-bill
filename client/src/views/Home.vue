<template>
  <div class="page">
    <div class="home-head">
      <div class="home-greet">
        <div class="hg-hi">{{ greeting }}，{{ store.user.username || '房东' }}</div>
        <div class="hg-date">{{ todayLabel }} · 公寓账单工作台</div>
      </div>
      <div class="home-avatar">{{ (store.user.username || 'R').slice(0, 1).toUpperCase() }}</div>
    </div>

    <div class="hero-home">
      <div class="hero-prop">
        <div class="hero-prop-label"><i></i><span>当前公寓 / 房源组</span></div>
        <button type="button" class="hero-prop-btn" @click="showPropSheet = true">
          <span>{{ currentPropertyName() }}</span>
          <svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" /></svg>
        </button>
      </div>

      <div class="hero-today">
        <div class="ht-item">
          <div class="ht-label"><span>今日收入</span><b>{{ ov.today.incomeCount }} 笔</b></div>
          <div class="ht-val">{{ yuan(ov.today.income) }}</div>
        </div>
        <div class="ht-item">
          <div class="ht-label"><span>今日支出</span><b>{{ ov.today.expenseCount }} 笔</b></div>
          <div class="ht-val">{{ yuan(ov.today.expense) }}</div>
        </div>
      </div>
    </div>

    <div class="recv-card">
      <div class="recv-item">
        <div class="ri-label">待收金额</div>
        <div class="ri-val orange">{{ yuan(ov.receivable.pendingAmount) }}</div>
      </div>
      <div class="recv-item">
        <div class="ri-label">已收金额</div>
        <div class="ri-val green">{{ yuan(ov.receivable.paidAmount) }}</div>
      </div>
      <div class="recv-item">
        <div class="ri-label">欠款笔数</div>
        <div class="ri-val red">{{ ov.receivable.pendingCount }} 笔</div>
      </div>
    </div>

    <!-- 净利润卡片（可在「我的」中关闭） -->
    <div v-if="store.settings.showNetProfit" class="profit-card">
      <div class="pc-main">
        <div class="pc-label">本月净利润</div>
        <div class="pc-value" :class="{ neg: (ov.netProfit ? ov.netProfit.profit : 0) < 0 }">{{ yuan(ov.netProfit ? ov.netProfit.profit : 0) }}</div>
        <div class="pc-sub">收入 {{ yuan(ov.netProfit ? ov.netProfit.income : 0) }} − 支出 {{ yuan(ov.netProfit ? ov.netProfit.expense : 0) }} · 按本月收支流水统计</div>
      </div>
      <button type="button" class="pc-hide" title="关闭净利润卡片" @click="toggleProfit(false)">×</button>
    </div>

    <div class="quick-grid">
      <router-link to="/record" class="quick-item">
        <span class="quick-ico qi-blue"><svg viewBox="0 0 24 24"><path d="M4 20h16M6 16l9.5-9.5a2 2 0 012.8 0l.7.7a2 2 0 010 2.8L9.5 19.5 5 20l1-4z" /></svg></span>
        <span>记账</span>
      </router-link>
      <router-link :to="{ path: '/rooms', query: { add: '1' } }" class="quick-item">
        <span class="quick-ico qi-green"><svg viewBox="0 0 24 24"><circle cx="10" cy="8" r="3.5" /><path d="M3.5 20c.6-3.4 3-5.5 6.5-5.5 1.5 0 2.9.4 4 1.2" /><path d="M18 14v6M15 17h6" /></svg></span>
        <span>录租客</span>
      </router-link>
      <router-link to="/meter" class="quick-item">
        <span class="quick-ico qi-orange"><svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="3" /><path d="M8 8h8M8 12h3M15 12h1M8 16h3M15 16h1" /></svg></span>
        <span>抄表</span>
      </router-link>
      <router-link to="/bills/generate" class="quick-item">
        <span class="quick-ico qi-purple"><svg viewBox="0 0 24 24"><path d="M5 3h14a1 1 0 011 1v17l-3-2-3 2-3-2-3 2-3-2V4a1 1 0 011-1z" /><path d="M12 7v7M9 11h6" /></svg></span>
        <span>生成账单</span>
      </router-link>
      <router-link to="/mine" class="quick-item">
        <span class="quick-ico qi-cyan"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg></span>
        <span>更多</span>
      </router-link>
    </div>

    <div class="todo-grid">
      <router-link :to="{ path: '/bills', query: { status: 'pending' } }" class="todo-card">
        <div class="todo-ico quick-ico qi-orange"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg></div>
        <div>
          <div class="todo-num orange">{{ ov.todo.dueBills }}<span style="font-size:12px;font-weight:600;margin-left:2px">笔</span></div>
          <div class="todo-title">到期账单</div>
          <div class="todo-sub">7 天内到期 / 已逾期</div>
        </div>
      </router-link>
      <router-link :to="{ path: '/rooms', query: { expiring: '1' } }" class="todo-card">
        <div class="todo-ico quick-ico qi-purple"><svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg></div>
        <div>
          <div class="todo-num blue">{{ ov.todo.expiringContracts }}<span style="font-size:12px;font-weight:600;margin-left:2px">份</span></div>
          <div class="todo-title">即将到期合同</div>
          <div class="todo-sub">30 天内到期</div>
        </div>
      </router-link>
    </div>

    <div class="section-head">
      <div class="section-title">抄表公示</div>
      <router-link to="/meter-sheet" class="link-more">导出 PDF ›</router-link>
    </div>
    <router-link to="/meter-sheet" class="todo-card" style="display:flex;align-items:center;gap:12px">
      <div class="todo-ico quick-ico qi-orange"><svg viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5z" /><path d="M14 3v5h5M9 13h6M9 17h6" /></svg></div>
      <div style="flex:1">
        <div style="font-size:14px;font-weight:800">导出当月水电抄表公示</div>
        <div class="todo-sub">按月份生成与原图一致的 PDF，支持仅电表 / 仅水表 / 电水合并</div>
      </div>
      <span class="todo-arrow">›</span>
    </router-link>

    <div class="section-head">
      <div class="section-title">最近流水</div>
      <router-link to="/record" class="link-more">全部流水 ›</router-link>
    </div>
    <div class="card recent-list" style="padding:6px 16px">
      <template v-if="loading && !loaded"><div class="skeleton" style="height:56px;margin:12px 0"></div></template>
      <template v-else-if="!ov.recent.length">
        <div class="empty" style="padding:26px 10px">
          <div class="e-ico">🧾</div>
          <div class="e-title">还没有收支流水</div>
          <div class="e-sub">点击上方「记账」添加第一笔，或把账单标记为已收/已付</div>
        </div>
      </template>
      <template v-else>
        <div v-for="t in ov.recent" :key="t.id" class="txn">
          <div class="txn-ico" :class="t.type">{{ t.type === 'income' ? '收' : '支' }}</div>
          <div class="txn-main">
            <div class="txn-title">{{ t.category }}<span v-if="t.note" style="font-weight:500;color:var(--muted)"> · {{ t.note }}</span></div>
            <div class="txn-meta">{{ t.txn_date }} {{ (t.created_at || '').slice(10, 16) }} · {{ t.room_label || t.property_name }}</div>
          </div>
          <div class="txn-amt" :class="t.type">{{ t.type === 'income' ? '+' : '-' }}{{ yuan(t.amount_cents) }}</div>
        </div>
      </template>
    </div>

    <div class="foot-note">RentBill · 公寓账单管理系统</div>

    <Sheet :show="showPropSheet" title="切换公寓 / 房源组" @update:show="showPropSheet = false">
      <div class="prop-pick-list">
        <button type="button" class="prop-pick" :class="{ active: store.propertyId === 0 }" @click="pickProp(0)">
          <span class="pp-ico">🏘️</span>
          <span class="pp-main"><b>全部公寓（汇总）</b><small>汇总当前账号下所有公寓的数据</small></span>
          <svg v-if="store.propertyId === 0" viewBox="0 0 24 24" class="pp-check"><path d="M20 6L9 17l-5-5" /></svg>
        </button>
        <button v-for="p in store.properties" :key="p.id" type="button" class="prop-pick" :class="{ active: store.propertyId === p.id }" @click="pickProp(p.id)">
          <span class="pp-ico">🏢</span>
          <span class="pp-main"><b>{{ p.name }}</b><small>{{ p.room_count }} 间房 · 在租 {{ p.rented_count }} 间 · 默认电价 {{ p.default_electricity_price }} 元/度</small></span>
          <svg v-if="store.propertyId === p.id" viewBox="0 0 24 24" class="pp-check"><path d="M20 6L9 17l-5-5" /></svg>
        </button>
      </div>
      <router-link to="/mine" class="btn btn-ghost btn-block" style="margin-top:12px" @click="showPropSheet = false">管理公寓 / 房源组</router-link>
    </Sheet>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue';
import { api, yuan } from '../api.js';
import { store, loadProperties, setCurrentProperty, currentPropertyName, loadSettings } from '../store.js';
import { showToast } from '../toast.js';
import Sheet from '../components/Sheet.vue';

const loaded = ref(false);
const loading = ref(false);
const showPropSheet = ref(false);
const ov = reactive({
  today: { income: 0, incomeCount: 0, expense: 0, expenseCount: 0 },
  receivable: { pendingAmount: 0, paidAmount: 0, pendingCount: 0 },
  netProfit: { income: 0, expense: 0, profit: 0 },
  todo: { dueBills: 0, expiringContracts: 0 },
  recent: [],
});

const greeting = computed(() => {
  const h = new Date().getHours();
  if (h < 6) return '夜深了';
  if (h < 12) return '早上好';
  if (h < 14) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
});
const todayLabel = computed(() => {
  const d = new Date();
  const w = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
  return `${d.getMonth() + 1}月${d.getDate()}日 周${w}`;
});

async function load() {
  loading.value = true;
  try {
    const data = await api.overview(store.propertyId);
    Object.assign(ov, data);
    loaded.value = true;
  } catch (e) {
    showToast(e.message || '加载失败', 'err');
  } finally {
    loading.value = false;
  }
}

function pickProp(id) {
  setCurrentProperty(id);
  showPropSheet.value = false;
  load();
}

async function toggleProfit(show) {
  try {
    const s = await api.settings.setShowNetProfit(show);
    store.settings = { ...store.settings, ...s };
    showToast(show ? '已显示净利润卡片' : '已关闭净利润卡片，可在「我的」中重新打开');
  } catch (e) {
    showToast(e.message || '设置失败', 'err');
  }
}

watch(() => store.propertyId, () => { load(); });

onMounted(async () => {
  try { await loadProperties(); } catch (e) { /* ignore */ }
  loadSettings();
  load();
});
</script>

<style scoped>
.profit-card{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;background:linear-gradient(135deg,#f0fdf4,#ecfdf5);border:1px solid #d1fae5;border-radius:16px;padding:14px 16px;margin-bottom:14px}
.pc-main{min-width:0}
.pc-label{font-size:12.5px;font-weight:700;color:#047857}
.pc-value{font-size:26px;font-weight:800;letter-spacing:-.5px;color:#059669;font-variant-numeric:tabular-nums;margin:3px 0}
.pc-value.neg{color:var(--red)}
.pc-sub{font-size:11.5px;color:#6b7280}
.pc-hide{flex-shrink:0;width:24px;height:24px;border:none;border-radius:50%;background:rgba(4,120,87,.08);color:#047857;font-size:17px;line-height:1;font-weight:700}
.hero-prop{flex-direction:column;align-items:flex-start;gap:8px}
.hero-prop-btn{max-width:100%;font-size:14px;padding:7px 12px}
.prop-pick-list{display:flex;flex-direction:column;gap:8px}
.prop-pick{display:flex;align-items:center;gap:11px;width:100%;text-align:left;padding:12px;border-radius:14px;background:#f8f9fc;border:1.5px solid transparent}
.prop-pick.active{background:#f3f7ff;border-color:var(--primary)}
.pp-ico{font-size:20px;flex-shrink:0}
.pp-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.pp-main b{font-size:13.5px;font-weight:700;word-break:break-all;line-height:1.4}
.pp-main small{font-size:11.5px;color:var(--muted)}
.pp-check{width:18px;height:18px;fill:none;stroke:var(--primary);stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0}
.todo-ico{width:38px;height:38px;flex-shrink:0}
.todo-ico svg{width:19px;height:19px}
</style>