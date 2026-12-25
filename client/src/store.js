import { reactive } from 'vue';
import { api, getUser, getToken } from './api.js';

/* 全局状态：当前账号、公寓列表、当前选中的公寓（0 = 全部公寓）、个人设置 */
export const store = reactive({
  user: getUser() || { id: 0, username: '', role: 'user' },
  properties: [],
  propertiesLoaded: false,
  propertyId: 0, // 0 = 全部公寓
  settings: { defaultElectricityPrice: 1.2, defaultWaterPrice: 5, globalQrCodePath: '', showNetProfit: true, placeholderQr: '/uploads/placeholder-qr.png' },
});

const PROP_KEY = 'rb_property';

export function loadStoredProperty() {
  try {
    const v = Number(localStorage.getItem(PROP_KEY) || 0);
    store.propertyId = Number.isFinite(v) && v > 0 ? v : 0;
  } catch (e) { store.propertyId = 0; }
}

export function setCurrentProperty(id) {
  const v = Number(id) || 0;
  store.propertyId = v;
  try { localStorage.setItem(PROP_KEY, String(v)); } catch (e) { /* ignore */ }
}

export async function loadProperties() {
  if (!getToken()) return [];
  const list = await api.properties.list();
  store.properties = list;
  store.propertiesLoaded = true;
  if (store.propertyId > 0 && !list.some((p) => p.id === store.propertyId)) {
    setCurrentProperty(0);
  }
  return list;
}

export async function loadSettings() {
  if (!getToken()) return null;
  try {
    const s = await api.settings.get();
    store.settings = { ...store.settings, ...s };
    return s;
  } catch (e) { return null; }
}

export function currentProperty() {
  if (store.propertyId > 0) return store.properties.find((p) => p.id === store.propertyId) || null;
  return null;
}
export function currentPropertyName() {
  const p = currentProperty();
  return p ? p.name : '全部公寓';
}
export function propertyOptions(includeAll = true) {
  const out = store.properties.map((p) => ({ value: p.id, label: p.name }));
  if (includeAll) out.unshift({ value: 0, label: '全部公寓（汇总）' });
  return out;
}
export function resetStore() {
  store.user = { id: 0, username: '', role: 'user' };
  store.properties = [];
  store.propertiesLoaded = false;
  setCurrentProperty(0);
}