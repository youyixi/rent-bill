const TOKEN_KEY = 'rb_token';
const USER_KEY = 'rb_user';

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
}
export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch (e) { /* ignore */ }
}
export function getUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}
export function setUser(user) {
  try {
    if (user) {
      localStorage.setItem(USER_KEY, JSON.stringify({
        id: user.id, username: user.username, role: user.role,
        realId: user.realId != null ? user.realId : user.id,
        realRole: user.realRole || user.role,
        impersonating: !!user.impersonating, readOnly: !!user.readOnly,
      }));
    } else localStorage.removeItem(USER_KEY);
  } catch (e) { /* ignore */ }
}
export function clearAuth() {
  try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); } catch (e) { /* ignore */ }
}

async function request(path, options = {}) {
  const token = getToken();
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  let res;
  try {
    res = await fetch('/api' + path, { ...options, headers: { ...headers, ...(options.headers || {}) } });
  } catch (e) {
    const err = new Error('网络异常，请检查网络后重试');
    err.network = true;
    throw err;
  }
  let json = null;
  try { json = await res.json(); } catch (e) { /* ignore */ }
  if (!res.ok || !json || json.ok === false) {
    const err = new Error((json && json.error) || '请求失败，请稍后重试');
    err.status = res.status;
    err.code = json && json.code;
    err.retryAfter = (json && json.retryAfterSec) || 0;
    if (res.status === 401 && !path.startsWith('/auth/login') && !path.startsWith('/auth/register')) {
      clearAuth();
      if (!window.location.hash.startsWith('#/login')) window.location.hash = '#/login';
    }
    throw err;
  }
  return json.data;
}

function qs(params = {}) {
  const p = new URLSearchParams();
  Object.keys(params).forEach((k) => {
    const v = params[k];
    if (v !== undefined && v !== null && v !== '' && v !== 0 && v !== '0') p.set(k, v);
  });
  const s = p.toString();
  return s ? '?' + s : '';
}

/** 带 Token 下载文件（Excel 等），失败时抛错 */
export async function downloadFile(path, filename) {
  const token = getToken();
  let res;
  try {
    res = await fetch('/api' + path, { headers: token ? { Authorization: 'Bearer ' + token } : {} });
  } catch (e) {
    throw new Error('网络异常，请稍后重试');
  }
  if (!res.ok) {
    let msg = '下载失败，请稍后重试';
    try { const j = await res.json(); if (j && j.error) msg = j.error; } catch (e) { /* ignore */ }
    if (res.status === 401) { clearAuth(); window.location.hash = '#/login'; }
    throw new Error(msg);
  }
  const blob = await res.blob();
  let name = filename || 'download.xlsx';
  const cd = res.headers.get('Content-Disposition') || '';
  const m = /filename\*=UTF-8''([^;]+)/i.exec(cd);
  if (!filename && m) { try { name = decodeURIComponent(m[1]); } catch (e) { /* ignore */ } }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const api = {
  auth: {
    config: () => request('/auth/config'),
    login: (username, password) => request('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
    register: (username, password) => request('/auth/register', { method: 'POST', body: JSON.stringify({ username, password }) }),
    me: () => request('/auth/me'),
    logout: () => request('/auth/logout', { method: 'POST' }),
  },
  meta: () => request('/meta'),
  settings: {
    get: () => request('/settings'),
    setElectricity: (defaultElectricityPrice) => request('/settings/electricity', { method: 'PUT', body: JSON.stringify({ defaultElectricityPrice }) }),
    setWater: (defaultWaterPrice) => request('/settings/water', { method: 'PUT', body: JSON.stringify({ defaultWaterPrice }) }),
    uploadQr: (image) => request('/settings/qr', { method: 'POST', body: JSON.stringify({ image }) }),
    changePassword: (oldPassword, newPassword) => request('/settings/password', { method: 'POST', body: JSON.stringify({ oldPassword, newPassword }) }),
    setShowNetProfit: (show) => request('/settings/net-profit', { method: 'PUT', body: JSON.stringify({ show }) }),
  },
  properties: {
    list: () => request('/properties'),
    create: (data) => request('/properties', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => request(`/properties/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    remove: (id) => request(`/properties/${id}`, { method: 'DELETE' }),
    uploadQr: (id, image) => request(`/properties/${id}/qr`, { method: 'POST', body: JSON.stringify({ image }) }),
  },
  rooms: {
    list: (params = {}) => request('/rooms' + qs(params)),
    create: (data) => request('/rooms', { method: 'POST', body: JSON.stringify(data) }),
    detail: (id) => request(`/rooms/${id}`),
    update: (id, data) => request(`/rooms/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    remove: (id) => request(`/rooms/${id}`, { method: 'DELETE' }),
    checkout: (id, data) => request(`/rooms/${id}/checkout`, { method: 'POST', body: JSON.stringify(data) }),
    addReading: (id, data) => request(`/rooms/${id}/readings`, { method: 'POST', body: JSON.stringify(data) }),
  },
  readings: {
    batch: (items) => request('/readings/batch', { method: 'POST', body: JSON.stringify({ items }) }),
  },
  water: {
    list: (roomId) => request(`/rooms/${roomId}/water-readings`),
    add: (roomId, data) => request(`/rooms/${roomId}/water-readings`, { method: 'POST', body: JSON.stringify(data) }),
    batch: (items) => request('/water-readings/batch', { method: 'POST', body: JSON.stringify({ items }) }),
    latest: (propertyId) => request('/water-readings/latest' + qs({ property_id: propertyId })),
  },
  bills: {
    list: (params = {}) => request('/bills' + qs(params)),
    create: (data) => request('/bills', { method: 'POST', body: JSON.stringify(data) }),
    detail: (id) => request(`/bills/${id}`),
    setStatus: (id, status) => request(`/bills/${id}/status`, { method: 'PUT', body: JSON.stringify({ status }) }),
    batchStatus: (ids, status) => request('/bills/batch-status', { method: 'POST', body: JSON.stringify({ ids, status }) }),
    batchRemove: (ids) => request('/bills/batch-delete', { method: 'POST', body: JSON.stringify({ ids }) }),
    remove: (id) => request(`/bills/${id}`, { method: 'DELETE' }),
    generate: (data) => request('/bills/generate', { method: 'POST', body: JSON.stringify(data) }),
  },
  transactions: {
    list: (params = {}) => request('/transactions' + qs(params)),
    create: (data) => request('/transactions', { method: 'POST', body: JSON.stringify(data) }),
    remove: (id) => request(`/transactions/${id}`, { method: 'DELETE' }),
  },
  overview: (propertyId) => request('/overview' + qs({ property_id: propertyId })),
  backup: {
    restore: (backup) => request('/backup/restore', { method: 'POST', body: JSON.stringify({ backup }) }),
  },
  admin: {
    users: () => request('/admin/users'),
    createUser: (data) => request('/admin/users', { method: 'POST', body: JSON.stringify(data) }),
    updateUser: (id, data) => request(`/admin/users/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    deleteUser: (id) => request(`/admin/users/${id}`, { method: 'DELETE' }),
    settings: () => request('/admin/settings'),
    updateSettings: (data) => request('/admin/settings', { method: 'PUT', body: JSON.stringify(data) }),
    impersonate: (id, readOnly = false) => request(`/admin/users/${id}/impersonate`, { method: 'POST', body: JSON.stringify({ read_only: readOnly }) }),
    stopImpersonate: () => request('/admin/stop-impersonate', { method: 'POST' }),
  },
};

/* ---------- 格式化工具 ---------- */
export function yuan(cents) {
  const n = Number(cents || 0) / 100;
  return '¥' + n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
export function yuanPlain(cents) {
  const n = Number(cents || 0) / 100;
  return n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
export function yuanNum(cents) {
  return (Math.round(Number(cents || 0)) / 100);
}
export function pad2(n) { return String(n).padStart(2, '0'); }
export function todayStr(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
export function currentMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}
export function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return todayStr(d);
}
export function fmtNum(n) {
  const v = Number(n || 0);
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
}
export function monthRange(period) {
  const [y, m] = String(period).split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return { start: `${period}-01`, end: `${period}-${pad2(last)}` };
}
export function parseRemarkAmount(remark) {
  const matches = String(remark || '').match(/\d+(?:\.\d+)?/g);
  if (!matches || !matches.length) return 0;
  const n = Number(matches[matches.length - 1]);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
}
/** 读取图片文件为 DataURL（用于收款码上传，自动压缩到 1000px 内） */
export function fileToDataUrl(file, maxSize = 1000) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('未选择图片'));
    if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) return reject(new Error('仅支持 PNG / JPG / WEBP 图片'));
    if (file.size > 6 * 1024 * 1024) return reject(new Error('图片不能超过 6MB'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('图片解析失败'));
      img.onload = () => {
        let { width, height } = img;
        const scale = Math.min(1, maxSize / Math.max(width, height));
        width = Math.round(width * scale);
        height = Math.round(height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.9));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
const AVATAR_PALETTE = [
  'linear-gradient(135deg,#2f6bff,#6d6bff)',
  'linear-gradient(135deg,#12b76a,#0ea371)',
  'linear-gradient(135deg,#f79009,#f0650b)',
  'linear-gradient(135deg,#ef5da8,#c33dff)',
  'linear-gradient(135deg,#14a6d8,#2f6df6)',
  'linear-gradient(135deg,#8b5cf6,#5b4fe9)',
];
export function avatarBg(name) {
  let h = 0;
  const s = String(name || '');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 997;
  return AVATAR_PALETTE[h % AVATAR_PALETTE.length];
}
