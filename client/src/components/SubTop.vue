<template>
  <div class="sub-top">
    <button type="button" class="sub-back" aria-label="返回" @click="goBack">
      <svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" /></svg>
    </button>
    <div class="sub-title">{{ title }}</div>
    <div class="sub-right"><slot name="right" /></div>
  </div>
</template>

<script setup>
import { useRouter } from 'vue-router';
const props = defineProps({ title: { type: String, default: '' }, fallback: { type: String, default: '/' } });
const router = useRouter();
function goBack() {
  if (window.history.length > 1) router.back();
  else router.replace(props.fallback);
}
</script>