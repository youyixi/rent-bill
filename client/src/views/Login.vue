<template>
  <div class="login-wrap">
    <div class="login-orb o1"></div>
    <div class="login-orb o2"></div>
    <div class="login-grid-bg"></div>

    <div class="login-card">
      <div class="login-brand">
        <div class="login-logo">R</div>
        <div class="login-brand-name">RentBill</div>
        <div class="login-brand-sub">公寓账单管理系统</div>
      </div>

      <div class="login-mode-title">
        <span>{{ mode === 'login' ? '账号登录' : '注册新账号' }}</span>
        <span v-if="mode === 'register'" class="login-mode-tag">独立账本</span>
      </div>

      <form class="login-form" @submit.prevent="submit" autocomplete="off">
        <div class="field">
          <label for="login-user">账号</label>
          <div class="login-input">
            <svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4" /><path d="M4.5 20c.8-3.7 3.7-6 7.5-6s6.7 2.3 7.5 6" /></svg>
            <input
              id="login-user"
              ref="userInput"
              v-model="username"
              type="text"
              placeholder="请输入账号"
              autocomplete="username"
              autocapitalize="none"
              spellcheck="false"
              maxlength="20"
            />
          </div>
        </div>
        <div class="field">
          <label for="login-pwd">密码</label>
          <div class="login-input">
            <svg viewBox="0 0 24 24"><rect x="4.5" y="10.5" width="15" height="10" rx="2.5" /><path d="M8 10.5V7.5a4 4 0 018 0v3" /></svg>
            <input
              id="login-pwd"
              ref="pwdInput"
              v-model="password"
              :type="showPwd ? 'text' : 'password'"
              :placeholder="mode === 'register' ? '设置密码（4–64 位）' : '请输入密码'"
              :autocomplete="mode === 'register' ? 'new-password' : 'current-password'"
              maxlength="64"
            />
            <button type="button" class="login-eye" tabindex="-1" @click="showPwd = !showPwd">
              <span>{{ showPwd ? '隐藏' : '显示' }}</span>
            </button>
          </div>
        </div>

        <div v-if="mode === 'register'" class="field">
          <label for="login-pwd2">确认密码</label>
          <div class="login-input">
            <svg viewBox="0 0 24 24"><rect x="4.5" y="10.5" width="15" height="10" rx="2.5" /><path d="M8 10.5V7.5a4 4 0 018 0v3" /><path d="M9.5 15.5l1.8 1.8 3.4-3.4" /></svg>
            <input
              id="login-pwd2"
              v-model="password2"
              :type="showPwd ? 'text' : 'password'"
              placeholder="请再次输入密码"
              autocomplete="new-password"
              maxlength="64"
            />
          </div>
        </div>

        <div v-if="errMsg" class="form-err login-err"><span>{{ errMsg }}</span></div>

        <button class="btn btn-primary btn-block login-btn" type="submit" :disabled="loading || lockSeconds > 0">
          <span>{{ loading ? (mode === 'login' ? '登录中…' : '注册中…') : (lockSeconds > 0 ? '已锁定，请稍候' : (mode === 'login' ? '登 录' : '注册并登录')) }}</span>
        </button>
      </form>

      <div class="login-switch">
        <template v-if="mode === 'login'">
          <template v-if="allowRegister">
            <span>还没有账号？</span>
            <button type="button" class="login-link" @click="switchMode('register')">立即注册</button>
          </template>
          <span v-else class="login-switch-off">当前未开放注册，请联系管理员开通</span>
        </template>
        <template v-else>
          <span>已有账号？</span>
          <button type="button" class="login-link" @click="switchMode('login')">返回登录</button>
        </template>
      </div>

      <div class="login-tip">
        <span v-if="mode === 'register'">注册后房源与账单数据独立，仅本账号可见</span>
        <template v-else>
          <span>仅限授权人员使用</span>
          <span class="login-dot"></span>
          <span>连续输错将临时锁定</span>
        </template>
      </div>
    </div>

    <div class="login-foot">RentBill · 公寓账单管理系统</div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import { api, setToken, setUser } from '../api.js';
import { resetStore } from '../store.js';

const router = useRouter();
const mode = ref('login'); // login | register
const username = ref('');
const password = ref('');
const password2 = ref('');
const showPwd = ref(false);
const loading = ref(false);
const error = ref('');
const lockSeconds = ref(0);
const allowRegister = ref(false);
const userInput = ref(null);
const pwdInput = ref(null);
let timer = null;

const errMsg = computed(() => {
  if (lockSeconds.value > 0) return `尝试次数过多，请 ${lockSeconds.value} 秒后再试`;
  return error.value;
});

function startLock(sec) {
  lockSeconds.value = Math.max(1, Number(sec) || 60);
  clearInterval(timer);
  timer = setInterval(() => {
    lockSeconds.value = Math.max(0, lockSeconds.value - 1);
    if (lockSeconds.value <= 0) {
      clearInterval(timer);
      error.value = '';
    }
  }, 1000);
}

function switchMode(next) {
  mode.value = next;
  error.value = '';
  password.value = '';
  password2.value = '';
  showPwd.value = false;
}

function afterLoggedIn(data) {
  setToken(data.token);
  setUser(data.user);
  resetStore();
  password.value = '';
  password2.value = '';
  router.replace('/');
}

async function submit() {
  if (loading.value || lockSeconds.value > 0) return;
  error.value = '';
  const u = username.value.trim();
  if (!u) { error.value = '请输入账号'; if (userInput.value) userInput.value.focus(); return; }
  if (!password.value) { error.value = '请输入密码'; if (pwdInput.value) pwdInput.value.focus(); return; }

  if (mode.value === 'register') {
    if (password.value.length < 4) { error.value = '密码长度需为 4–64 位'; return; }
    if (password.value !== password2.value) { error.value = '两次输入的密码不一致'; return; }
  }

  loading.value = true;
  try {
    const data = mode.value === 'login'
      ? await api.auth.login(u, password.value)
      : await api.auth.register(u, password.value);
    afterLoggedIn(data);
  } catch (e) {
    if (e.retryAfter > 0) {
      startLock(e.retryAfter);
    } else {
      error.value = e.message || (mode.value === 'login' ? '登录失败，请稍后重试' : '注册失败，请稍后重试');
    }
    if (mode.value === 'login') {
      password.value = '';
      if (pwdInput.value) pwdInput.value.focus();
    }
  } finally {
    loading.value = false;
  }
}

onMounted(async () => {
  try {
    const cfg = await api.auth.config();
    allowRegister.value = !!(cfg && cfg.allowRegister);
  } catch (e) { /* 默认不展示注册 */ }
  if (userInput.value) userInput.value.focus();
});
onBeforeUnmount(() => clearInterval(timer));
</script>