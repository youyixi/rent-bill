<template>
  <div class="dp">
    <button type="button" class="dp-trigger" :id="id" @click="open">
      <svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>
      <span class="dp-value" :class="{ empty: !modelValue }">{{ modelValue || placeholder }}</span>
      <span class="dp-caret">▾</span>
    </button>

    <Teleport to="body">
      <div v-if="show" class="dp-mask" @click.self="show = false">
        <div class="dp-panel" role="dialog" aria-modal="true" aria-label="选择日期">
          <div class="dp-head">
            <button type="button" class="dp-nav" aria-label="上一年" @click="shiftYear(-1)">«</button>
            <button type="button" class="dp-nav" aria-label="上一月" @click="shiftMonth(-1)">‹</button>
            <div class="dp-title">{{ viewYear }}年{{ viewMonth + 1 }}月</div>
            <button type="button" class="dp-nav" aria-label="下一月" @click="shiftMonth(1)">›</button>
            <button type="button" class="dp-nav" aria-label="下一年" @click="shiftYear(1)">»</button>
          </div>

          <div class="dp-week">
            <span v-for="w in WEEK" :key="w">{{ w }}</span>
          </div>

          <div class="dp-grid">
            <template v-for="(c, i) in cells" :key="i">
              <span v-if="!c" class="dp-cell blank"></span>
              <button
                v-else
                type="button"
                class="dp-cell"
                :class="{ today: c.date === today, selected: c.date === modelValue }"
                @click="pick(c.date)"
              >{{ c.day }}</button>
            </template>
          </div>

          <div class="dp-foot">
            <span class="dp-hint">{{ modelValue ? '已选 ' + modelValue : '请选择日期' }}</span>
            <button type="button" class="dp-today-btn" @click="pick(today)">回到今天</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import { todayStr } from '../api.js';

const props = defineProps({
  modelValue: { type: String, default: '' },
  id: { type: String, default: '' },
  placeholder: { type: String, default: '请选择日期' },
});
const emit = defineEmits(['update:modelValue']);

const WEEK = ['一', '二', '三', '四', '五', '六', '日'];
const today = todayStr();
const show = ref(false);
const viewYear = ref(2026);
const viewMonth = ref(0);

function parseDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const dt = new Date(y, mo, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo || dt.getDate() !== d) return null;
  return { y, m: mo, d };
}

function open() {
  const cur = parseDate(props.modelValue) || parseDate(today) || { y: 2026, m: 0, d: 1 };
  viewYear.value = cur.y;
  viewMonth.value = cur.m;
  show.value = true;
}

function shiftMonth(delta) {
  let m = viewMonth.value + delta;
  let y = viewYear.value;
  if (m < 0) { m = 11; y -= 1; }
  if (m > 11) { m = 0; y += 1; }
  viewYear.value = y;
  viewMonth.value = m;
}
function shiftYear(delta) { viewYear.value += delta; }

const cells = computed(() => {
  const y = viewYear.value;
  const m = viewMonth.value;
  const first = new Date(y, m, 1);
  const lead = (first.getDay() + 6) % 7; // 周一为一周第一天
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const out = [];
  for (let i = 0; i < lead; i++) out.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    const date = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    out.push({ day: d, date });
  }
  return out;
});

function pick(date) {
  emit('update:modelValue', date);
  show.value = false;
}

watch(() => props.modelValue, () => { if (show.value) show.value = false; });
</script>