<template>
  <Teleport to="body">
    <div v-if="show" class="sheet-mask" @click.self="close">
      <div class="sheet" role="dialog" aria-modal="true">
        <div class="sheet-grip"></div>
        <div class="sheet-head">
          <div class="sheet-title">{{ title }}</div>
          <button class="sheet-close" type="button" aria-label="关闭" @click="close">✕</button>
        </div>
        <slot />
      </div>
    </div>
  </Teleport>
</template>

<script setup>
const props = defineProps({
  show: { type: Boolean, default: false },
  title: { type: String, default: '' },
});
const emit = defineEmits(['update:show', 'close']);
function close() {
  emit('update:show', false);
  emit('close');
}
</script>
