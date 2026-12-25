<template>
  <div class="cselect">
    <button type="button" class="cselect-trigger" :aria-expanded="show" @click="show = true">
      <span class="cselect-value" :class="{ empty: !selectedLabel }">{{ selectedLabel || placeholder }}</span>
      <svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" /></svg>
    </button>

    <Teleport to="body">
      <div v-if="show" class="cselect-mask" @click.self="show = false">
        <div class="cselect-panel" role="listbox">
          <div class="cselect-head">{{ title }}</div>
          <div class="cselect-list">
            <button
              v-for="o in options"
              :key="String(o.value)"
              type="button"
              class="cselect-opt"
              :class="{ active: String(o.value) === String(modelValue) }"
              @click="choose(o)"
            >
              <span class="cselect-opt-text">{{ o.label }}</span>
              <svg v-if="String(o.value) === String(modelValue)" viewBox="0 0 24 24"><path d="M20 6L9 17l-5-5" /></svg>
            </button>
          </div>
          <button type="button" class="cselect-cancel" @click="show = false">取消</button>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';

const props = defineProps({
  modelValue: { type: [String, Number], default: '' },
  options: { type: Array, default: () => [] },
  placeholder: { type: String, default: '请选择' },
  title: { type: String, default: '请选择' },
});
const emit = defineEmits(['update:modelValue']);
const show = ref(false);

const selectedLabel = computed(() => {
  const hit = props.options.find((o) => String(o.value) === String(props.modelValue));
  return hit ? hit.label : '';
});

function choose(o) {
  emit('update:modelValue', o.value);
  show.value = false;
}
</script>