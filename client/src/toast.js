import { reactive } from 'vue';

export const toast = reactive({ show: false, msg: '', type: 'ok' });
let timer = null;

export function showToast(msg, type = 'ok') {
  toast.msg = msg;
  toast.type = type;
  toast.show = true;
  clearTimeout(timer);
  timer = setTimeout(() => { toast.show = false; }, 2200);
}
