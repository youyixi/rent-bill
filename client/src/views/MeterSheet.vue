<template>
  <div>
    <SubTop title="抄表公示导出" fallback="/mine" />
    <div class="page" style="padding-top:12px">
      <div class="form-card">
        <div class="form-card-title">导出设置</div>
        <div class="field">
          <label>公寓 / 房源组</label>
          <Select v-model="form.property_id" :options="propertyOptions(false)" placeholder="请选择公寓" title="选择公寓" />
        </div>
        <div class="field">
          <label>抄表月份</label>
          <MonthPicker v-model="form.month" />
          <div class="hint">导出该月电表读数（水表为最近一次抄表记录）</div>
        </div>
        <div class="field">
          <label>导出内容 <button type="button" class="tip-q" :class="{ on: activeTip === 'type' }" @click.stop="toggleTip('type')" aria-label="导出内容说明">?</button></label>
          <div class="seg-big" style="margin-bottom:0">
            <button type="button" :class="{ active: form.type === 'electric' }" @click="form.type = 'electric'">仅电表</button>
            <button type="button" :class="{ active: form.type === 'water' }" @click="form.type = 'water'">仅水表</button>
            <button type="button" :class="{ active: form.type === 'both' }" @click="form.type = 'both'">电水合并</button>
          </div>
          <div v-if="activeTip === 'type'" class="tip-pop">“电水合并”在同一页按「房间号 → 电表 → 水表」展示，不分两页。</div>
        </div>
        <div class="field" style="margin-top:2px">
          <label>上期读数 <button type="button" class="tip-q" :class="{ on: activeTip === 'previous' }" @click.stop="toggleTip('previous')" aria-label="上期读数说明">?</button></label>
          <div class="seg-big" style="margin-bottom:0">
            <button type="button" :class="{ active: !form.showPrevious }" @click="form.showPrevious = false">不显示上期</button>
            <button type="button" :class="{ active: form.showPrevious }" @click="form.showPrevious = true">显示上期</button>
          </div>
          <div v-if="activeTip === 'previous'" class="tip-pop">默认不显示上期读数：合并页只展示本期读数与本月用量/账期；需要核对时可选“显示上期”。</div>
        </div>
        <div class="field" style="margin-top:2px">
          <label>租户姓名 <button type="button" class="tip-q" :class="{ on: activeTip === 'tenant' }" @click.stop="toggleTip('tenant')" aria-label="租户姓名说明">?</button></label>
          <div class="seg-big" style="margin-bottom:0">
            <button type="button" :class="{ active: !form.showTenant }" @click="form.showTenant = false">不展示</button>
            <button type="button" :class="{ active: form.showTenant }" @click="form.showTenant = true">展示姓名</button>
          </div>
          <div v-if="activeTip === 'tenant'" class="tip-pop">默认不展示租户姓名，保护租客隐私；需要核对时可选「展示姓名」。</div>
        </div>
        <div class="field" style="margin-top:2px">
          <label>导出格式 <button type="button" class="tip-q" :class="{ on: activeTip === 'format' }" @click.stop="toggleTip('format')" aria-label="导出格式说明">?</button></label>
          <div class="seg-big" style="margin-bottom:0">
            <button type="button" :class="{ active: form.format === 'image' }" @click="form.format = 'image'">图片</button>
            <button type="button" :class="{ active: form.format === 'pdf' }" @click="form.format = 'pdf'">PDF</button>
          </div>
          <div v-if="activeTip === 'format'" class="tip-pop">默认导出图片：宽度与 A4 一致、高度随内容自适应，不留多余空白；PDF 保持 A4 纵向版式。两者内容样式一致，多页时图片会打包为 ZIP。</div>
        </div>
        <button type="button" class="btn btn-primary btn-block" style="margin-top:6px" :disabled="busy || !form.property_id" @click="exportFile">
          {{ busy ? '正在生成…' : (form.format === 'image' ? '生成并下载图片' : '生成并下载 PDF') }}
        </button>
      </div>

      <div class="info-card">
        <div class="info-title">导出说明</div>
        <div class="info-row"><span class="ir-label">图片</span><span class="ir-val">宽度 A4、高度自适应，不留多余空白</span></div>
        <div class="info-row"><span class="ir-label">PDF</span><span class="ir-val">A4 纵向版式，样式清晰，含单位与注释</span></div>
        <div class="info-row"><span class="ir-label">电水合并</span><span class="ir-val">单页展示：房间号 → 电表 → 水表，不分页</span></div>
        <div class="info-row"><span class="ir-label">电表</span><span class="ir-val">本期读数、上期读数、本月用量（度）</span></div>
        <div class="info-row"><span class="ir-label">水表</span><span class="ir-val">最近读数、上期读数、账期（吨）</span></div>
        <div class="info-row"><span class="ir-label">上期读数</span><span class="ir-val">默认不显示，可选显示方便核对用量</span></div>
        <div class="info-row"><span class="ir-label">租户姓名</span><span class="ir-val">默认不展示，可选展示</span></div>
        <div class="info-row"><span class="ir-label">空房</span><span class="ir-val">当月无抄表读数的房间显示“空房”</span></div>
      </div>
      <div class="foot-note">RentBill · 抄表公示导出</div>
    </div>
  </div>
</template>

<script setup>
import { reactive, ref, onMounted, onBeforeUnmount } from 'vue';
import { downloadFile, currentMonth } from '../api.js';
import { store, loadProperties, propertyOptions } from '../store.js';
import { showToast } from '../toast.js';
import SubTop from '../components/SubTop.vue';
import Select from '../components/Select.vue';
import MonthPicker from '../components/MonthPicker.vue';

const form = reactive({ property_id: 0, month: currentMonth(), type: 'electric', showPrevious: false, format: 'image', showTenant: false });
const busy = ref(false);
const activeTip = ref('');
function toggleTip(key) { activeTip.value = activeTip.value === key ? '' : key; }
function closeTip() { activeTip.value = ''; }
onMounted(() => document.addEventListener('click', closeTip));
onBeforeUnmount(() => document.removeEventListener('click', closeTip));

async function exportFile() {
  if (busy.value) return;
  if (!form.property_id) { showToast('请选择公寓', 'err'); return; }
  busy.value = true;
  try {
    const typeText = { electric: '电表', water: '水表', both: '电水合并' }[form.type];
    const isImage = form.format === 'image';
    const route = isImage ? '/reports/meter-sheet.image' : '/reports/meter-sheet.pdf';
    const ext = isImage ? 'png' : 'pdf';
    const name = `抄表公示-${form.month}-${typeText}.${ext}`;
    await downloadFile(`${route}?property_id=${form.property_id}&month=${form.month}&type=${form.type}&show_previous=${form.showPrevious ? 1 : 0}&show_tenant=${form.showTenant ? 1 : 0}`, name);
    showToast((isImage ? '图片' : 'PDF') + ' 已生成并下载');
  } catch (e) {
    showToast(e.message || '导出失败', 'err');
  } finally {
    busy.value = false;
  }
}

onMounted(async () => {
  try { await loadProperties(); } catch (e) { /* ignore */ }
  form.property_id = store.propertyId > 0 ? store.propertyId : (store.properties[0] ? store.properties[0].id : 0);
});
</script>

<style scoped>
.tip-q{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;margin-left:4px;padding:0;border:1px solid #f0d9a0;border-radius:50%;background:#fff6d6;color:#a8791b;font-size:11px;font-weight:700;line-height:1;cursor:pointer;vertical-align:middle;transition:all .15s}
.tip-q:hover{background:#ffe9a8;border-color:#e5c268;color:#8a620f}
.tip-q.on{background:var(--primary);border-color:var(--primary);color:#fff}
.tip-pop{margin-top:8px;padding:9px 11px;border-radius:9px;background:#eef3ff;color:var(--text);font-size:12px;line-height:1.55;border:1px solid #dbe6ff}
</style>
