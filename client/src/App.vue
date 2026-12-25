<template>
  <template v-if="isLogin">
    <router-view />
  </template>
  <div v-else class="app-shell">
    <!-- PC 端左侧导航 -->
    <aside class="side-nav">
      <div class="sn-brand">
        <div class="sn-logo">租</div>
        <div>
          <div class="sn-name">RentBill</div>
          <div class="sn-sub">公寓账单管理</div>
        </div>
      </div>
      <nav class="sn-nav">
        <router-link to="/" class="sn-link" :class="{ active: route.name === 'home' }">
          <svg viewBox="0 0 24 24"><path d="M3 10.5L12 3l9 7.5" /><path d="M5 9.5V20a1 1 0 001 1h4v-6h4v6h4a1 1 0 001-1V9.5" /></svg><span>工作台</span>
        </router-link>
        <router-link to="/rooms" class="sn-link" :class="{ active: route.path.startsWith('/rooms') }">
          <svg viewBox="0 0 24 24"><path d="M4 21V5a2 2 0 012-2h8a2 2 0 012 2v16" /><path d="M16 9h2a2 2 0 012 2v10M2 21h20M8 7h2M8 11h2M8 15h2" /></svg><span>房源管理</span>
        </router-link>
        <router-link to="/meter" class="sn-link" :class="{ active: route.path.startsWith('/meter') }">
          <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg><span>抄表录入</span>
        </router-link>
        <router-link to="/meter-sheet" class="sn-link" :class="{ active: route.name === 'meter-sheet' }">
          <svg viewBox="0 0 24 24"><path d="M6 2h9l4 4v16H6z" /><path d="M14 2v5h5M9 12h6M9 16h6" /></svg><span>抄表公示导出</span>
        </router-link>
        <router-link to="/bills" class="sn-link" :class="{ active: route.path.startsWith('/bills') }">
          <svg viewBox="0 0 24 24"><path d="M5 3h14a1 1 0 011 1v17l-3-2-3 2-3-2-3 2-3-2V4a1 1 0 011-1z" /><path d="M8 8h8M8 12h8M8 16h4" /></svg><span>账单管理</span>
        </router-link>
        <router-link to="/record" class="sn-link" :class="{ active: route.name === 'record' }">
          <svg viewBox="0 0 24 24"><path d="M4 5h16M4 10h16M4 15h10M4 20h7" /></svg><span>记账流水</span>
        </router-link>
        <router-link to="/mine" class="sn-link" :class="{ active: route.path.startsWith('/mine') }">
          <svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4" /><path d="M4.5 20c.8-3.7 3.7-6 7.5-6s6.7 2.3 7.5 6" /></svg><span>我的</span>
        </router-link>
        <router-link v-if="isAdmin" to="/admin/users" class="sn-link" :class="{ active: route.path.startsWith('/admin') }">
          <svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5" /><path d="M3 20c.6-3.2 3-5 6-5s5.4 1.8 6 5M16 4a3.5 3.5 0 010 7M17 14c2 .6 3.4 2.4 4 5" /></svg><span>账号管理</span>
        </router-link>
      </nav>
      <div class="sn-foot">
        <div class="sn-user">{{ store.user && store.user.username ? store.user.username : '用户' }}</div>
        <button type="button" class="sn-logout" @click="logout">退出登录</button>
      </div>
    </aside>

    <div class="app-frame" :class="{ 'with-tab': showTab }">
      <div v-if="store.user.impersonating" class="imp-banner">
        <span class="imp-text">
          ⚠️ 正在以 <b>{{ store.user.username }}</b> 身份操作
          <em v-if="store.user.readOnly">（只读模式，不能修改数据）</em>
        </span>
        <button type="button" class="imp-back" @click="stopImpersonate">切回管理员</button>
      </div>
      <router-view v-slot="{ Component }">
        <transition name="page" mode="out-in">
          <component :is="Component" />
        </transition>
      </router-view>
    </div>

    <nav v-if="showTab" class="tabbar">
      <router-link to="/" class="tab" :class="{ active: route.name === 'home' }">
        <svg viewBox="0 0 24 24"><path d="M3 10.5L12 3l9 7.5" /><path d="M5 9.5V20a1 1 0 001 1h4v-6h4v6h4a1 1 0 001-1V9.5" /></svg>
        <span>首页</span>
      </router-link>
      <router-link to="/rooms" class="tab" :class="{ active: route.path.startsWith('/rooms') }">
        <svg viewBox="0 0 24 24"><path d="M4 21V5a2 2 0 012-2h8a2 2 0 012 2v16" /><path d="M16 9h2a2 2 0 012 2v10M2 21h20M8 7h2M8 11h2M8 15h2" /></svg>
        <span>房源</span>
      </router-link>
      <router-link to="/bills" class="tab" :class="{ active: route.path.startsWith('/bills') }">
        <svg viewBox="0 0 24 24"><path d="M5 3h14a1 1 0 011 1v17l-3-2-3 2-3-2-3 2-3-2V4a1 1 0 011-1z" /><path d="M8 8h8M8 12h8M8 16h4" /></svg>
        <span>账单</span>
      </router-link>
      <router-link to="/mine" class="tab" :class="{ active: route.path.startsWith('/mine') || route.path.startsWith('/admin') }">
        <svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4" /><path d="M4.5 20c.8-3.7 3.7-6 7.5-6s6.7 2.3 7.5 6" /></svg>
        <span>我的</span>
      </router-link>
    </nav>

    <div class="toast-wrap" :class="{ show: toast.show }">
      <div class="toast-msg" :class="{ err: toast.type === 'err' }"><span>{{ toast.msg }}</span></div>
    </div>
  </div>
</template>

<script setup>
import { computed, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, getToken, getUser, setUser, setToken, clearAuth } from './api.js';
import { store, loadStoredProperty, resetStore, loadProperties, loadSettings, setCurrentProperty } from './store.js';
import { toast, showToast } from './toast.js';

const route = useRoute();
const router = useRouter();

const isLogin = computed(() => route.name === 'login');
const showTab = computed(() => !!route.meta.tab);
function adminRoleOf(u) { return u && (u.realRole || u.role); }
const isAdmin = computed(() => ['admin', 'superadmin'].includes(adminRoleOf(store.user)));

function syncUser(u) {
  if (!u) return;
  store.user = {
    id: u.id || 0, username: u.username || '', role: u.role || 'user',
    realId: u.realId != null ? u.realId : (u.id || 0),
    realRole: u.realRole || u.role || 'user',
    impersonating: !!u.impersonating, readOnly: !!u.readOnly,
  };
}

async function verifyAuth() {
  if (!getToken()) return;
  const cached = getUser();
  if (cached) syncUser(cached);
  try {
    const me = await api.auth.me();
    syncUser(me);
    setUser(me);
    if (route.meta.admin && !['admin', 'superadmin'].includes(adminRoleOf(me))) router.replace('/');
  } catch (e) { /* 401 由 api.js 统一处理 */ }
}

async function refreshIdentityData() {
  setCurrentProperty(0);
  try { await loadProperties(); } catch (e) { /* ignore */ }
  try { await loadSettings(); } catch (e) { /* ignore */ }
}

async function stopImpersonate() {
  try {
    const r = await api.admin.stopImpersonate();
    if (r && r.token) setToken(r.token);
    const u = (r && r.user) ? r.user : await api.auth.me();
    syncUser(u);
    setUser(u);
    await refreshIdentityData();
    showToast('已切回管理员身份');
    router.replace('/');
  } catch (e) {
    showToast(e.message || '切回失败', 'err');
  }
}

// 退出登录事件（各页面通过 window.dispatchEvent(new Event('rb-logout')) 触发或直接调用）
async function logout() {
  try { await api.auth.logout(); } catch (e) { /* ignore */ }
  clearAuth();
  resetStore();
  router.replace('/login');
}
window.__rbLogout = logout;

watch(() => route.name, (n) => {
  if (n && n !== 'login') {
    loadStoredProperty();
    verifyAuth();
  }
}, { immediate: true });
</script>

<style scoped>
.imp-banner{display:flex;align-items:center;justify-content:space-between;gap:10px;background:#fff7e6;color:#b45309;font-size:12.5px;font-weight:600;padding:9px 14px;border-bottom:1px solid #ffe4b5;position:sticky;top:0;z-index:30}
.imp-text em{font-style:normal;color:var(--muted);font-weight:500}
.imp-back{font-size:12px;font-weight:700;color:#fff;background:#b45309;border:none;border-radius:999px;padding:4px 11px;white-space:nowrap}
</style>
