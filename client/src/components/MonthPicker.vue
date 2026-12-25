<template>
  <div class="dp">
    <button type="button" class="dp-trigger" @click="open">
      <svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>
      <span class="dp-value" :class="{ empty: !modelValue }">{{ modelValue ? modelValue.replace('-', '年') + '月' : (placeholder || '请选择月份') }}</span>
      <span class="dp-caret">▾</span>
    </button>
    <Teleport to="body">
      <div v-if="show" class="dp-mask" @click.self="show = false">
        <div class="dp-panel" role="dialog" aria-modal="true" aria-label="选择月份">
          <div class="dp-head">
            <button type="button" class="dp-nav" aria-label="上一年" @click="viewYear--">«</button>
            <div class="dp-title">{{ viewYear }}年</div>
            <button type="button" class="dp-nav" aria-label="下一年" @click="viewYear++">»</button>
          </div>
          <div class="mp-grid">
            <button v-for="(m, i) in 12" :key="i" type="button" class="mp-cell"
              :class="{ selected: cur === viewYear + '-' + pad2(i + 1), now: nowMonth === viewYear + '-' + pad2(i + 1) }"
              @click="pick(i + 1)">{{ i + 1 }}月</button>
          </div>
          <div class="dp-foot" style="justify-content:center">
            <button type="button" class="dp-today-btn" @click="pickNow">回到本月</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { currentMonth, pad2 } from '../api.js';

const props = defineProps({
  modelValue: { type: String, default: '' },
  placeholder: { type: String, default: '请选择月份' },
});
const emit = defineEmits(['update:modelValue']);
const nowMonth = currentMonth();
const cur = ref('');
const viewYear = ref(new Date().getFullYear());
const show = ref(false);

function open() {
  const v = props.modelValue || nowMonth;
  cur.value = v;
  viewYear.value = Number(String(v).slice(0, 4)) || new Date().getFullYear();
  show.value = true;
}
function pick(m) {
  emit('update:modelValue', `${viewYear.value}-${pad2(m)}`);
  show.value = false;
}
function pickNow() {
  const [y, m] = nowMonth.split('-').map(Number);
  viewYear.value = y;
  pick(m);
}
</script>

<style scoped>
.mp-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;padding:4px 2px 6px}
.mp-cell{height:44px;border-radius:12px;font-size:14.5px;font-weight:600;color:var(--text);background:#f6f8fc;transition:all .15s}
.mp-cell:active{background:var(--primary-soft);color:var(--primary)}
.mp-cell.now{color:var(--primary);box-shadow:inset 0 0 0 1.5px rgba(47,107,255,.45)}
.mp-cell.selected{background:linear-gradient(135deg,var(--primary),var(--primary-2));color:#fff;box-shadow:0 6px 14px rgba(47,107,255,.32)}
</style>