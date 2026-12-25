<template>
  <div class="page">
    <div class="page-head" style="margin-top:6px">
      <div>
        <div class="page-title">我的</div>
        <div class="page-sub">公寓设置 · 收款码 · 数据导出</div>
      </div>
    </div>

    <div class="mine-head">
      <div class="mine-avatar">{{ (store.user.username || 'R').slice(0, 1).toUpperCase() }}</div>
      <div class="mine-info">
        <div class="mine-name">{{ store.user.username }}</div>
        <div class="mine-role">{{ roleLabel }}</div>
      </div>
      <button type="button" class="mine-logout" @click="logout">退出登录</button>
    </div>

    <!-- 公寓 / 房源组管理 -->
    <div class="section-head">
      <div class="section-title">公寓 / 房源组管理</div>
      <button type="button" class="link-more" @click="openPropForm(null)">＋ 新增</button>
    </div>
    <div v-if="!store.properties.length" class="card empty" style="padding:26px 16px">
      <div class="e-ico">🏢</div>
      <div class="e-title">还没有公寓 / 房源组</div>
      <div class="e-sub">先新增一个公寓，再为它添加房间和租客</div>
      <button type="button" class="btn btn-primary btn-sm" style="margin-top:12px" @click="openPropForm(null)">新增公寓 / 房源组</button>
    </div>
    <div v-for="p in store.properties" :key="p.id" class="prop-card" :class="{ active: store.propertyId === p.id }">
      <div class="prop-top">
        <div style="flex:1;min-width:0">
          <div class="prop-name">{{ p.name }}</div>
          <div class="prop-sub">
            <span v-if="p.address">{{ p.address }} · </span>{{ p.room_count }} 间房 · 在租 {{ p.rented_count }} 间 · 电 {{ p.default_electricity_price }} 元/度 · 水 {{ p.default_water_price }} 元/吨
          </div>
        </div>
        <img class="qr-thumb" :src="p.qr_code_path || store.settings.globalQrCodePath || placeholderQr" alt="收款码" />
      </div>
      <div class="prop-actions">
        <button type="button" class="btn" :class="store.propertyId === p.id ? 'btn-primary' : 'btn-soft'" @click="chooseCurrent(p)">
          {{ store.propertyId === p.id ? '当前查看中' : '设为当前' }}
        </button>
        <button type="button" class="btn btn-ghost" @click="openQrSheet(p)">收款码</button>
        <button type="button" class="btn btn-ghost" @click="openPropForm(p)">编辑</button>
        <button type="button" class="btn btn-danger" @click="askDeleteProp(p)">删除</button>
      </div>
    </div>

    <!-- 账号安全 -->
    <div class="section-head"><div class="section-title">账号安全</div></div>
    <div class="mine-group">
      <button type="button" class="mine-row" @click="openPwdSheet">
        <span class="mine-row-ico qi-purple"><svg viewBox="0 0 24 24"><rect x="4" y="10" width="16" height="11" rx="2.5" /><path d="M8 10V7a4 4 0 018 0v3M12 15v2" /></svg></span>
        <span class="mine-row-main">
          <span class="mine-row-title">修改密码</span>
          <span class="mine-row-sub">修改当前账号 {{ store.user.username }} 的登录密码</span>
        </span>
        <span class="mine-row-val"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg></span>
      </button>
    </div>

    <!-- 系统设置 -->
    <div class="section-head"><div class="section-title">默认设置</div></div>
    <div class="mine-group">
      <button type="button" class="mine-row" @click="openPriceSheet">
        <span class="mine-row-ico qi-orange"><svg viewBox="0 0 24 24"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" /></svg></span>
        <span class="mine-row-main">
          <span class="mine-row-title">默认电价</span>
          <span class="mine-row-sub">新增房间未单独设置电价时使用</span>
        </span>
        <span class="mine-row-val">{{ store.settings.defaultElectricityPrice }} 元/度 <svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg></span>
      </button>
      <button type="button" class="mine-row" @click="openWaterPriceSheet">
        <span class="mine-row-ico qi-cyan"><svg viewBox="0 0 24 24"><path d="M12 2.7C12 2.7 5.5 10 5.5 14.5a6.5 6.5 0 0013 0C18.5 10 12 2.7 12 2.7z" /></svg></span>
        <span class="mine-row-main">
          <span class="mine-row-title">默认水价</span>
          <span class="mine-row-sub">新增房间未单独设置水价时使用</span>
        </span>
        <span class="mine-row-val">{{ store.settings.defaultWaterPrice }} 元/吨 <svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg></span>
      </button>
      <button type="button" class="mine-row" @click="openGlobalQr">
        <span class="mine-row-ico qi-blue"><svg viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><path d="M13.5 13.5h3v3h-3zM17.5 17.5h3v3h-3z" /></svg></span>
        <span class="mine-row-main">
          <span class="mine-row-title">全局收款码</span>
          <span class="mine-row-sub">{{ store.settings.globalQrCodePath ? '已设置 · 公寓未单独设置时默认使用' : '未设置 · 当前使用占位二维码' }}</span>
        </span>
        <span class="mine-row-val">{{ store.settings.globalQrCodePath ? '更换' : '上传' }} <svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg></span>
      </button>
      <button type="button" class="mine-row" :disabled="profitSaving" @click="toggleNetProfit">
        <span class="mine-row-ico qi-green"><svg viewBox="0 0 24 24"><path d="M4 18V9M10 18V5M16 18v-6M22 18H2" /></svg></span>
        <span class="mine-row-main">
          <span class="mine-row-title">首页净利润卡片</span>
          <span class="mine-row-sub">按本月收入流水减支出流水统计</span>
        </span>
        <span class="mine-row-val">{{ store.settings.showNetProfit ? '显示' : '隐藏' }} <svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg></span>
      </button>
    </div>

    <!-- 数据导出 -->
    <div class="section-head"><div class="section-title">数据导出</div></div>
    <div class="mine-group">
      <button type="button" class="mine-row" :disabled="exporting" @click="exportAllBills">
        <span class="mine-row-ico qi-green"><svg viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5z" /><path d="M14 3v5h5M12 11v6M9.5 14.5L12 17l2.5-2.5" /></svg></span>
        <span class="mine-row-main">
          <span class="mine-row-title">{{ exporting ? '正在导出…' : '导出全部账单 Excel' }}</span>
          <span class="mine-row-sub">{{ currentPropertyName() }} · 一行一房，含租金/电费/其他费用/总计</span>
        </span>
        <span class="mine-row-val"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg></span>
      </button>
      <button type="button" class="mine-row" :disabled="meterExporting" @click="exportMeterTemplate">
        <span class="mine-row-ico qi-cyan"><svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="3" /><path d="M8 8h8M8 12h3M15 12h1M8 16h3M15 16h1" /></svg></span>
        <span class="mine-row-main">
          <span class="mine-row-title">{{ meterExporting ? '正在导出…' : '导出抄表清单 Excel' }}</span>
          <span class="mine-row-sub">{{ currentPropertyName() }} · 房号 + 上期读数 + 空白本期读数，供下次批量导入</span>
        </span>
        <span class="mine-row-val"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg></span>
      </button>
      <router-link to="/meter-sheet" class="mine-row">
        <span class="mine-row-ico qi-orange"><svg viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5z" /><path d="M14 3v5h5M9 13h6M9 17h6" /></svg></span>
        <span class="mine-row-main">
          <span class="mine-row-title">导出抄表公示</span>
          <span class="mine-row-sub">按月导出电表 / 水表，可选图片或 PDF，可电水合并</span>
        </span>
        <span class="mine-row-val"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg></span>
      </router-link>
    </div>

    <!-- 备份与恢复 -->
    <div class="section-head"><div class="section-title">备份与恢复</div></div>
    <div class="mine-group">
      <button type="button" class="mine-row" :disabled="backupExporting" @click="exportBackupData">
        <span class="mine-row-ico qi-blue"><svg viewBox="0 0 24 24"><path d="M12 3v12M7 10l5 5 5-5M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" /></svg></span>
        <span class="mine-row-main">
          <span class="mine-row-title">{{ backupExporting ? '正在备份…' : '导出全量备份（JSON）' }}</span>
          <span class="mine-row-sub">包含公寓、房间、抄表、账单、流水与设置，建议定期保存</span>
        </span>
        <span class="mine-row-val"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg></span>
      </button>
      <button type="button" class="mine-row" @click="showRestoreSheet = true">
        <span class="mine-row-ico qi-purple"><svg viewBox="0 0 24 24"><path d="M12 21V9M7 14l5-5 5 5M4 7V5a2 2 0 012-2h12a2 2 0 012 2v2" /></svg></span>
        <span class="mine-row-main">
          <span class="mine-row-title">从备份文件恢复</span>
          <span class="mine-row-sub">恢复将覆盖当前账号全部数据，操作前请先导出备份</span>
        </span>
        <span class="mine-row-val"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg></span>
      </button>
    </div>

    <!-- 管理员 -->
    <template v-if="isAdmin">
      <div class="section-head"><div class="section-title">管理员</div></div>
      <div class="mine-group">
        <router-link to="/admin/users" class="mine-row">
          <span class="mine-row-ico qi-purple"><svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.6-3.4 3.2-5.5 6.5-5.5s5.9 2.1 6.5 5.5" /><path d="M17 8v6M14 11h6" /></svg></span>
          <span class="mine-row-main">
            <span class="mine-row-title">账号管理</span>
            <span class="mine-row-sub">新增 / 删除账号、重置密码、设置管理员、开启注册</span>
          </span>
          <span class="mine-row-val"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg></span>
        </router-link>
      </div>
    </template>

    <div class="foot-note">RentBill · 公寓账单管理系统 v1.0<br />移动端优先 · 电脑端居中预览</div>

    <!-- 新增 / 编辑公寓 -->
    <Sheet :show="showPropForm" :title="propEditId ? '编辑公寓 / 房源组' : '新增公寓 / 房源组'" @update:show="showPropForm = false">
      <form @submit.prevent="submitPropForm">
        <div class="field">
          <label>名称 <span style="color:var(--red)">*</span></label>
          <input v-model.trim="propForm.name" type="text" placeholder="如：坳新小区·富鑫公寓9号楼3层" maxlength="60" />
        </div>
        <div class="field">
          <label>地址（可选）</label>
          <input v-model.trim="propForm.address" type="text" placeholder="如：坳新小区 9 号楼 3 层" maxlength="120" />
        </div>
        <div class="field">
          <label>默认电价（元/度）</label>
          <div class="unit-input"><input v-model="propForm.default_electricity_price" type="number" inputmode="decimal" min="0.01" step="0.01" placeholder="1.20" /><span class="unit">元/度</span></div>
          <div class="hint">该公寓下未单独设置电价的房间将使用这个单价</div>
        </div>
        <div class="field">
          <label>默认水价（元/吨）</label>
          <div class="unit-input"><input v-model="propForm.default_water_price" type="number" inputmode="decimal" min="0.01" step="0.01" placeholder="5.00" /><span class="unit">元/吨</span></div>
          <div class="hint">该公寓下未单独设置水价的房间将使用这个单价；按实际用量计算</div>
        </div>
        <div v-if="propErr" class="form-err">{{ propErr }}</div>
        <button type="submit" class="btn btn-primary btn-block" :disabled="saving">{{ saving ? '保存中…' : '保存' }}</button>
      </form>
    </Sheet>

    <!-- 收款码上传 -->
    <Sheet :show="showQrSheet" :title="qrTarget ? '收款码 · ' + qrTarget.name : '全局收款码'" @update:show="showQrSheet = false">
      <div class="qr-preview-box">
        <img :src="qrPreviewSrc" alt="收款码预览" />
        <div class="qr-tip">{{ qrTarget ? '仅用于该公寓的账单；未设置时回退到全局收款码' : '账号下所有未单独设置收款码的公寓默认使用' }}</div>
        <label class="btn btn-primary btn-block" style="position:relative;overflow:hidden">
          <span>{{ qrUploading ? '上传中…' : (qrTarget ? '上传 / 更换该公寓收款码' : '上传 / 更换全局收款码') }}</span>
          <input type="file" accept="image/png,image/jpeg,image/webp" style="position:absolute;inset:0;opacity:0;cursor:pointer" :disabled="qrUploading" @change="onQrFile" />
        </label>
        <div class="qr-tip" style="margin-top:10px">支持 PNG / JPG / WEBP，图片会自动压缩后上传，建议使用正方形收款码</div>
      </div>
    </Sheet>

    <!-- 修改密码 -->
    <Sheet :show="showPwdSheet" title="修改密码" @update:show="showPwdSheet = false">
      <form @submit.prevent="submitPwd">
        <div class="field">
          <label>当前密码 <span style="color:var(--red)">*</span></label>
          <input v-model="pwdForm.old" type="password" autocomplete="current-password" placeholder="请输入当前登录密码" />
        </div>
        <div class="field">
          <label>新密码 <span style="color:var(--red)">*</span></label>
          <input v-model="pwdForm.next" type="password" autocomplete="new-password" placeholder="4–64 位" />
        </div>
        <div class="field">
          <label>确认新密码 <span style="color:var(--red)">*</span></label>
          <input v-model="pwdForm.confirm" type="password" autocomplete="new-password" placeholder="再次输入新密码" />
        </div>
        <div v-if="pwdErr" class="form-err">{{ pwdErr }}</div>
        <button type="submit" class="btn btn-primary btn-block" :disabled="savingPwd">{{ savingPwd ? '保存中…' : '确认修改' }}</button>
        <div class="hint" style="font-size:11.5px;color:var(--muted);margin-top:10px;text-align:center">修改成功后当前登录态失效，需要用新密码重新登录</div>
      </form>
    </Sheet>

    <!-- 默认电价 -->
    <Sheet :show="showPriceSheet" title="默认电价设置" @update:show="showPriceSheet = false">
      <form @submit.prevent="submitPrice">
        <div class="field">
          <label>默认电价（元/度）</label>
          <div class="unit-input"><input v-model="priceInput" type="number" inputmode="decimal" min="0.01" max="100" step="0.01" placeholder="1.20" /><span class="unit">元/度</span></div>
          <div class="hint">影响之后新录入房间（未单独填电价时）的默认单价；已有房间若单独设置了电价则不受影响</div>
        </div>
        <div v-if="priceErr" class="form-err">{{ priceErr }}</div>
        <button type="submit" class="btn btn-primary btn-block" :disabled="savingPrice">{{ savingPrice ? '保存中…' : '保存默认电价' }}</button>
      </form>
    </Sheet>

    <!-- 默认水价 -->
    <Sheet :show="showWaterPriceSheet" title="默认水价设置" @update:show="showWaterPriceSheet = false">
      <form @submit.prevent="submitWaterPrice">
        <div class="field">
          <label>默认水价（元/吨）</label>
          <div class="unit-input"><input v-model="waterPriceInput" type="number" inputmode="decimal" min="0.01" max="100" step="0.01" placeholder="5.00" /><span class="unit">元/吨</span></div>
          <div class="hint">影响之后新录入房间（未单独填水价时）的默认单价；水表通常很久才抄一次，按实际用量 × 本单价计入账单</div>
        </div>
        <div v-if="waterPriceErr" class="form-err">{{ waterPriceErr }}</div>
        <button type="submit" class="btn btn-primary btn-block" :disabled="savingWaterPrice">{{ savingWaterPrice ? '保存中…' : '保存默认水价' }}</button>
      </form>
    </Sheet>

    <!-- 从备份恢复 -->
    <Sheet :show="showRestoreSheet" title="从备份文件恢复" @update:show="showRestoreSheet = false">
      <div class="field">
        <label>选择 RentBill 备份文件（.json）</label>
        <input ref="restoreFileInput" type="file" accept="application/json,.json" @change="onRestoreFile" />
        <div class="hint" v-if="restoreFileName">已选择：{{ restoreFileName }}</div>
        <div class="hint">恢复会先清空当前账号的全部公寓、房间、抄表、账单与流水，再按备份文件重建，不可撤销。建议先导出一份当前备份。</div>
      </div>
      <div v-if="restoreErr" class="form-err">{{ restoreErr }}</div>
      <button type="button" class="btn btn-primary btn-block" :disabled="restoring || !restoreData" @click="confirmRestoreOpen = true">
        {{ restoring ? '正在恢复…' : '继续并确认恢复' }}
      </button>
    </Sheet>

    <ConfirmDialog
      :show="confirmRestoreOpen"
      title="确认覆盖恢复"
      message="确定用所选备份覆盖当前账号的全部数据吗？此操作不可撤销，恢复失败会自动回滚。"
      confirm-text="确认恢复"
      :loading="restoring"
      @cancel="confirmRestoreOpen = false"
      @confirm="doRestore"
    />

    <ConfirmDialog
      :show="!!deletingProp"
      title="删除公寓 / 房源组"
      :message="deletingProp ? `确定删除「${deletingProp.name}」吗？仅当该公寓下没有房间时才能删除，删除后无法恢复。` : ''"
      confirm-text="确认删除"
      :loading="busy"
      @cancel="deletingProp = null"
      @confirm="doDeleteProp"
    />
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { api, yuan, todayStr, downloadFile, fileToDataUrl } from '../api.js';
import { store, loadProperties, loadSettings, setCurrentProperty, currentPropertyName, resetStore } from '../store.js';
import { showToast } from '../toast.js';
import Sheet from '../components/Sheet.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';

const router = useRouter();
function adminRoleOf(u) { return u && (u.realRole || u.role); }
const isAdmin = computed(() => ['admin', 'superadmin'].includes(adminRoleOf(store.user)));
const roleLabel = computed(() => {
  const r = adminRoleOf(store.user);
  if (r === 'superadmin') return '超级管理员 · 可切换身份 / 管理账号';
  if (r === 'admin') return '普通管理员 · 可只读查看账号数据';
  return '普通账号 · 数据独立仅自己可见';
});
const placeholderQr = '/uploads/placeholder-qr.png';

const showPropForm = ref(false);
const propEditId = ref(0);
const propErr = ref('');
const propForm = reactive({ name: '', address: '', default_electricity_price: '', default_water_price: '' });
const saving = ref(false);

const showQrSheet = ref(false);
const qrTarget = ref(null); // null = 全局
const qrUploading = ref(false);

const showPriceSheet = ref(false);
const priceInput = ref('');
const priceErr = ref('');
const savingPrice = ref(false);

const showWaterPriceSheet = ref(false);
const waterPriceInput = ref('');
const waterPriceErr = ref('');
const savingWaterPrice = ref(false);
const profitSaving = ref(false);

async function toggleNetProfit() {
  if (profitSaving.value) return;
  profitSaving.value = true;
  try {
    const s = await api.settings.setShowNetProfit(!store.settings.showNetProfit);
    store.settings = { ...store.settings, ...s };
    showToast(s.showNetProfit ? '已开启首页净利润卡片' : '已关闭首页净利润卡片');
  } catch (e) {
    showToast(e.message || '设置失败', 'err');
  } finally {
    profitSaving.value = false;
  }
}

const showPwdSheet = ref(false);
const pwdForm = reactive({ old: '', next: '', confirm: '' });
const pwdErr = ref('');
const savingPwd = ref(false);

const exporting = ref(false);
const meterExporting = ref(false);
const backupExporting = ref(false);
const showRestoreSheet = ref(false);
const confirmRestoreOpen = ref(false);
const restoreFileInput = ref(null);
const restoreFileName = ref('');
const restoreData = ref(null);
const restoreErr = ref('');
const restoring = ref(false);
const deletingProp = ref(null);
const busy = ref(false);

const qrPreviewSrc = computed(() => {
  if (qrTarget.value) return qrTarget.value.qr_code_path || store.settings.globalQrCodePath || placeholderQr;
  return store.settings.globalQrCodePath || placeholderQr;
});

function chooseCurrent(p) {
  setCurrentProperty(store.propertyId === p.id ? 0 : p.id);
  showToast(store.propertyId === p.id ? `当前查看：${p.name}` : '已切换为全部公寓汇总');
}

function openPropForm(p) {
  propErr.value = '';
  if (p) {
    propEditId.value = p.id;
    propForm.name = p.name;
    propForm.address = p.address || '';
    propForm.default_electricity_price = String(p.default_electricity_price);
    propForm.default_water_price = String(p.default_water_price || 5);
  } else {
    propEditId.value = 0;
    propForm.name = '';
    propForm.address = '';
    propForm.default_electricity_price = String(store.settings.defaultElectricityPrice || 1.2);
    propForm.default_water_price = String(store.settings.defaultWaterPrice || 5);
  }
  showPropForm.value = true;
}

async function submitPropForm() {
  propErr.value = '';
  if (!propForm.name) { propErr.value = '请填写名称'; return; }
  const price = Number(propForm.default_electricity_price);
  if (propForm.default_electricity_price !== '' && !(price >= 0.01 && price <= 100)) { propErr.value = '默认电价需在 0.01 ~ 100 元/度之间'; return; }
  const waterPrice = Number(propForm.default_water_price);
  if (propForm.default_water_price !== '' && !(waterPrice >= 0.01 && waterPrice <= 100)) { propErr.value = '默认水价需在 0.01 ~ 100 元/吨之间'; return; }
  saving.value = true;
  try {
    const payload = {
      name: propForm.name,
      address: propForm.address,
      default_electricity_price: propForm.default_electricity_price === '' ? undefined : price,
      default_water_price: propForm.default_water_price === '' ? undefined : waterPrice,
    };
    if (propEditId.value) await api.properties.update(propEditId.value, payload);
    else await api.properties.create(payload);
    showToast(propEditId.value ? '公寓信息已更新' : '公寓 / 房源组已新增');
    showPropForm.value = false;
    await loadProperties();
  } catch (e) {
    propErr.value = e.message || '保存失败';
  } finally {
    saving.value = false;
  }
}

function askDeleteProp(p) { deletingProp.value = p; }
async function doDeleteProp() {
  if (!deletingProp.value) return;
  busy.value = true;
  try {
    await api.properties.remove(deletingProp.value.id);
    showToast('已删除');
    deletingProp.value = null;
    await loadProperties();
  } catch (e) {
    showToast(e.message || '删除失败', 'err');
    deletingProp.value = null;
  } finally {
    busy.value = false;
  }
}

function openQrSheet(p) {
  qrTarget.value = p;
  showQrSheet.value = true;
}
function openGlobalQr() {
  qrTarget.value = null;
  showQrSheet.value = true;
}

async function onQrFile(e) {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file || qrUploading.value) return;
  qrUploading.value = true;
  try {
    const dataUrl = await fileToDataUrl(file, 1000);
    if (qrTarget.value) {
      const updated = await api.properties.uploadQr(qrTarget.value.id, dataUrl);
      qrTarget.value.qr_code_path = updated.qr_code_path || '';
    } else {
      await api.settings.uploadQr(dataUrl);
      await loadSettings();
    }
    await loadProperties();
    showToast('收款码已更新');
    showQrSheet.value = false;
  } catch (err) {
    showToast(err.message || '上传失败', 'err');
  } finally {
    qrUploading.value = false;
  }
}

function openPriceSheet() {
  priceInput.value = String(store.settings.defaultElectricityPrice || 1.2);
  priceErr.value = '';
  showPriceSheet.value = true;
}
async function submitPrice() {
  priceErr.value = '';
  const p = Number(priceInput.value);
  if (!(p >= 0.01 && p <= 100)) { priceErr.value = '默认电价需在 0.01 ~ 100 元/度之间'; return; }
  savingPrice.value = true;
  try {
    await api.settings.setElectricity(p);
    await loadSettings();
    showToast('默认电价已保存');
    showPriceSheet.value = false;
  } catch (e) {
    priceErr.value = e.message || '保存失败';
  } finally {
    savingPrice.value = false;
  }
}

function openWaterPriceSheet() {
  waterPriceInput.value = String(store.settings.defaultWaterPrice || 5);
  waterPriceErr.value = '';
  showWaterPriceSheet.value = true;
}
async function submitWaterPrice() {
  waterPriceErr.value = '';
  const p = Number(waterPriceInput.value);
  if (!(p >= 0.01 && p <= 100)) { waterPriceErr.value = '默认水价需在 0.01 ~ 100 元/吨之间'; return; }
  savingWaterPrice.value = true;
  try {
    await api.settings.setWater(p);
    await loadSettings();
    showToast('默认水价已保存');
    showWaterPriceSheet.value = false;
  } catch (e) {
    waterPriceErr.value = e.message || '保存失败';
  } finally {
    savingWaterPrice.value = false;
  }
}

async function exportAllBills() {
  if (exporting.value) return;
  exporting.value = true;
  try {
    const q = store.propertyId ? `?property_id=${store.propertyId}` : '';
    await downloadFile('/reports/bills.xlsx' + q, `RentBill-全部账单-${todayStr()}.xlsx`);
    showToast('全部账单 Excel 已导出');
  } catch (e) {
    showToast(e.message || '导出失败', 'err');
  } finally {
    exporting.value = false;
  }
}
async function exportMeterTemplate() {
  if (meterExporting.value) return;
  meterExporting.value = true;
  try {
    const q = store.propertyId ? `?property_id=${store.propertyId}` : '';
    await downloadFile('/reports/meter-template.xlsx' + q, `抄表清单-${todayStr()}.xlsx`);
    showToast('抄表清单 Excel 已导出');
  } catch (e) {
    showToast(e.message || '导出失败', 'err');
  } finally {
    meterExporting.value = false;
  }
}

async function exportBackupData() {
  if (backupExporting.value) return;
  backupExporting.value = true;
  try {
    await downloadFile('/backup/export', `RentBill-备份-${todayStr()}.json`);
    showToast('全量备份已导出');
  } catch (e) {
    showToast(e.message || '备份失败', 'err');
  } finally {
    backupExporting.value = false;
  }
}

function onRestoreFile(e) {
  const file = e.target.files && e.target.files[0];
  restoreData.value = null;
  restoreErr.value = '';
  restoreFileName.value = '';
  if (!file) return;
  if (file.size > 20 * 1024 * 1024) {
    restoreErr.value = '备份文件不能超过 20MB';
    return;
  }
  const reader = new FileReader();
  reader.onerror = () => { restoreErr.value = '读取文件失败'; };
  reader.onload = () => {
    try {
      const obj = JSON.parse(String(reader.result || ''));
      if (!obj || obj.format !== 'rentbill-backup' || !obj.data) {
        restoreErr.value = '不是有效的 RentBill 备份文件';
        return;
      }
      restoreFileName.value = file.name;
      restoreData.value = obj;
    } catch (err) {
      restoreErr.value = '备份文件不是合法的 JSON';
    }
  };
  reader.readAsText(file, 'utf-8');
}

async function doRestore() {
  if (restoring.value || !restoreData.value) return;
  restoring.value = true;
  try {
    await api.backup.restore(restoreData.value);
    confirmRestoreOpen.value = false;
    showRestoreSheet.value = false;
    restoreData.value = null;
    restoreFileName.value = '';
    if (restoreFileInput.value) restoreFileInput.value.value = '';
    showToast('数据恢复成功');
    await Promise.all([loadProperties(), loadSettings()]);
  } catch (e) {
    showToast(e.message || '恢复失败', 'err');
  } finally {
    restoring.value = false;
  }
}

function openPwdSheet() {
  pwdForm.old = ''; pwdForm.next = ''; pwdForm.confirm = ''; pwdErr.value = '';
  showPwdSheet.value = true;
}
async function submitPwd() {
  pwdErr.value = '';
  if (!pwdForm.old) { pwdErr.value = '请输入当前密码'; return; }
  if (!pwdForm.next) { pwdErr.value = '请输入新密码'; return; }
  if (pwdForm.next.length < 4 || pwdForm.next.length > 64) { pwdErr.value = '新密码长度需为 4–64 位'; return; }
  if (pwdForm.next !== pwdForm.confirm) { pwdErr.value = '两次输入的新密码不一致'; return; }
  savingPwd.value = true;
  try {
    await api.settings.changePassword(pwdForm.old, pwdForm.next);
    showPwdSheet.value = false;
    showToast('密码已修改，请用新密码重新登录');
    setTimeout(async () => { if (window.__rbLogout) await window.__rbLogout(); else router.replace('/login'); }, 800);
  } catch (e) {
    pwdErr.value = e.message || '修改失败';
  } finally {
    savingPwd.value = false;
  }
}

async function logout() {
  if (window.__rbLogout) await window.__rbLogout();
  else router.replace('/login');
}

onMounted(async () => {
  try { await Promise.all([loadProperties(), loadSettings()]); } catch (e) { /* ignore */ }
});
</script>

<style scoped>
.qr-preview-box{text-align:center}
.qr-preview-box img{width:190px;height:190px;object-fit:contain;border-radius:14px;border:1px solid var(--line);background:#fafbfc;display:block;margin:0 auto 10px}
.qr-tip{font-size:12px;color:var(--muted);line-height:1.6;margin-bottom:14px}
.mine-row .mine-row-main{display:flex;flex-direction:column}
.mine-row:disabled{opacity:.6}
</style>