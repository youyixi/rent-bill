<template>
  <Teleport to="body">
    <div v-if="show" class="confirm-mask" @click.self="cancel">
      <div class="confirm-box" role="alertdialog" aria-modal="true">
        <div class="confirm-ico" :class="{ danger }">
          <svg viewBox="0 0 24 24"><path d="M12 8v5M12 16.5v.2" /><path d="M10.3 3.9L2.6 17.2A2 2 0 004.3 20h15.4a2 2 0 001.7-2.8L13.7 3.9a2 2 0 00-3.4 0z" /></svg>
        </div>
        <div class="confirm-title">{{ title }}</div>
        <div class="confirm-msg">{{ message }}</div>
        <div v-if="$slots.default" class="confirm-extra"><slot /></div>
        <div class="confirm-actions">
          <button type="button" class="btn btn-ghost" :disabled="loading" @click="cancel">{{ cancelText }}</button>
          <button type="button" class="btn" :class="danger ? 'btn-danger-solid' : 'btn-primary'" :disabled="loading" @click="$emit('confirm')">
            <span>{{ loading ? '处理中…' : confirmText }}</span>
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
defineProps({
  show: { type: Boolean, default: false },
  title: { type: String, default: '确认操作' },
  message: { type: String, default: '' },
  confirmText: { type: String, default: '确认删除' },
  cancelText: { type: String, default: '取消' },
  danger: { type: Boolean, default: true },
  loading: { type: Boolean, default: false },
});
const emit = defineEmits(['update:show', 'confirm', 'cancel']);
function cancel() {
  emit('update:show', false);
  emit('cancel');
}
</script>