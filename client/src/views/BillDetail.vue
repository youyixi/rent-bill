<template>
  <div style="padding-bottom:96px">
    <SubTop title="账单详情" fallback="/bills">
      <template #right>
        <button type="button" class="sub-back" aria-label="删除账单" @click="confirmDelete = true">
          <svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5" /></svg>
        </button>
      </template>
    </SubTop>

    <div class="page" style="padding-top:10px">
      <div v-if="loading && !bill" class="skeleton" style="height:360px"></div>
      <template v-else-if="bill">
        <!-- 状态与操作 -->
        <div class="bp-status-card" style="margin-top:0">
          <div class="bsc-left">
            <div class="bsc-title">
              <span class="tag" :class="statusTagClass">{{ bill.status_label }}</span>
              <span v-if="bill.status === 'pending'">{{ bill.due_text }}</span>
              <span v-else style="color:#0b7a48">已{{ bill.bill_type === 'payable' ? '付' : '收' }} · {{ (bill.paid_at || '').slice(0, 16) }}</span>
            </div>
            <div class="bsc-sub">{{ bill.bill_type === 'payable' ? '付款账单' : '收款账单' }} · {{ bill.source_label }} · 创建于 {{ bill.created_at }}</div>
          </div>
        </div>
        <div class="bp-ops">
          <button v-if="bill.status === 'pending'" type="button" class="btn btn-success" :disabled="busy" @click="markPaid">
            <svg viewBox="0 0 24 24"><path d="M20 6L9 17l-5-5" /></svg>
            <span>{{ bill.bill_type === 'payable' ? '标记已付款' : '标记已收款' }}</span>
          </button>
          <button v-else type="button" class="btn btn-ghost" :disabled="busy" @click="confirmUnpay = true">
            <span>取消{{ bill.bill_type === 'payable' ? '已付' : '已收' }}状态</span>
          </button>
          <router-link :to="{ path: '/bills/new', query: { room_id: bill.room_id, property_id: bill.property_id } }" class="btn btn-soft" v-if="bill.room_id">
            <span>再记一笔</span>
          </router-link>
        </div>

        <!-- ★ 账单卡片预览（严格还原视觉规格） -->
        <div class="bp-wrap">
          <div ref="captureRef" class="bp-capture">
            <!-- 卡片1：房源全称 -->
            <div class="bp-card">
              <div class="bp-title">{{ bill.full_name }}</div>
            </div>

            <!-- 卡片2：交租日 / 账单周期 -->
            <div class="bp-card">
              <div class="bp-row"><span class="bp-label">交租日</span><span class="bp-val">{{ bill.due_date }}</span></div>
              <div class="bp-row"><span class="bp-label">账单周期</span><span class="bp-val">{{ bill.period_start }} 至 {{ bill.period_end }}</span></div>
            </div>

            <!-- 卡片3：费用明细 -->
            <div class="bp-card">
              <div class="bp-sec-title">费用明细</div>

              <div v-if="bill.rent_amount_cents > 0 || bill.bill_type !== 'payable'" class="bp-fee">
                <div class="bp-fee-top">
                  <div class="bp-fee-name">租金</div>
                  <div class="bp-fee-right">
                    <div class="bp-fee-amt">{{ yuanPlain(bill.rent_amount_cents) }}</div>
                    <div v-if="bill.rent_discount_cents > 0" class="bp-tag-blue">
                      <svg viewBox="0 0 24 24"><path d="M20.6 13.4l-7.2 7.2a2 2 0 01-2.8 0L3 13V3h10l7.6 7.6a2 2 0 010 2.8z" /><circle cx="7.5" cy="7.5" r="1.3" /></svg>
                      <span>减免 {{ yuanPlain(bill.rent_discount_cents) }}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div v-if="bill.electricity_amount_cents > 0 || bill.electricity_usage > 0 || bill.electricity_price > 0" class="bp-fee">
                <div class="bp-fee-top">
                  <div class="bp-fee-name">
                    <span>电费</span>
                    <span class="bp-tag-gray">单价 {{ fmtNum(bill.electricity_price) }}元/度</span>
                  </div>
                  <div class="bp-fee-right">
                    <div class="bp-fee-amt">{{ yuanPlain(bill.electricity_amount_cents) }}</div>
                  </div>
                </div>
                <div class="bp-sub">
                  房间用量：{{ fmtNum(bill.electricity_usage) }}度<template v-if="bill.previous_reading != null && bill.current_reading != null">（{{ fmtNum(bill.previous_reading) }} - {{ fmtNum(bill.current_reading) }}）</template>
                </div>
                <div v-if="bill.reading_period_start && bill.reading_period_end" class="bp-sub" style="margin-top:0">{{ bill.reading_period_start }} 至 {{ bill.reading_period_end }}</div>
              </div>

              <div v-if="bill.water_amount_cents > 0 || bill.water_usage > 0 || bill.water_price > 0" class="bp-fee">
                <div class="bp-fee-top">
                  <div class="bp-fee-name">
                    <span>水费</span>
                    <span class="bp-tag-gray">单价 {{ fmtNum(bill.water_price) }}元/吨</span>
                  </div>
                  <div class="bp-fee-right">
                    <div class="bp-fee-amt">{{ yuanPlain(bill.water_amount_cents) }}</div>
                  </div>
                </div>
                <div class="bp-sub">
                  房间用量：{{ fmtNum(bill.water_usage) }}吨<template v-if="bill.water_previous_reading != null && bill.water_current_reading != null">（{{ fmtNum(bill.water_previous_reading) }} - {{ fmtNum(bill.water_current_reading) }}）</template>
                </div>
                <div v-if="bill.water_period_start && bill.water_period_end" class="bp-sub" style="margin-top:0">{{ bill.water_period_start }} 至 {{ bill.water_period_end }}</div>
              </div>

              <div v-for="it in bill.items" :key="it.id" class="bp-fee">
                <div class="bp-fee-top">
                  <div class="bp-fee-name">{{ it.item_name }}<span v-if="it.amount_cents < 0" class="tag blue" style="margin-left:6px">减免</span></div>
                  <div class="bp-fee-right"><div class="bp-fee-amt">{{ absYuan(it.amount_cents) }}</div></div>
                </div>
                <div v-if="it.note" class="bp-sub">{{ it.note }}</div>
              </div>
            </div>

            <!-- 卡片4：总计 -->
            <div class="bp-card">
              <div class="bp-total-row">
                <span>总计</span>
                <span>{{ yuanPlain(bill.total_amount_cents) }}</span>
              </div>
            </div>

            <!-- 卡片5：备注 -->
            <div v-if="bill.remark" class="bp-card">
              <div class="bp-remark">备注：{{ bill.remark }}</div>
            </div>

            <!-- 卡片6：收款二维码 -->
            <div v-if="bill.bill_type !== 'payable'" class="bp-card">
              <img class="bp-qr-img" :src="bill.qr_code_path || '/uploads/placeholder-qr.png'" alt="收款二维码" crossorigin="anonymous" />
              <div class="bp-qr-tip">长按识别二维码，完成支付</div>
            </div>
          </div>
        </div>

        <!-- 底部固定操作栏 -->
        <div class="bp-actions">
          <button type="button" class="btn btn-primary" :disabled="imgBusy" @click="makeImage">
            <svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="3" /><circle cx="8.5" cy="10" r="1.5" /><path d="M21 16l-5-5-8 8" /></svg>
            <span>{{ imgBusy ? '生成中…' : '生成图片' }}</span>
          </button>
          <button type="button" class="btn btn-soft" :disabled="xlsxBusy" @click="exportExcel">
            <svg viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5z" /><path d="M14 3v5h5M9 13l6 6M15 13l-6 6" /></svg>
            <span>{{ xlsxBusy ? '导出中…' : '导出 Excel' }}</span>
          </button>
          <button type="button" class="btn btn-ghost" @click="copyText">
            <svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2.5" /><path d="M16 8V6.5A2.5 2.5 0 0013.5 4h-7A2.5 2.5 0 004 6.5v7A2.5 2.5 0 006.5 16H8" /></svg>
            <span>复制文本</span>
          </button>
        </div>
      </template>
      <div v-else class="card empty">
        <div class="e-ico">🧾</div>
        <div class="e-title">账单不存在或已被删除</div>
        <router-link to="/bills" class="btn btn-primary btn-sm" style="margin-top:14px">返回账单列表</router-link>
      </div>
    </div>

    <!-- 图片预览 -->
    <Sheet :show="showImg" title="账单图片已生成" @update:show="showImg = false">
      <div class="img-preview">
        <img v-if="imgUrl" :src="imgUrl" alt="账单图片" />
        <div class="ip-tip">手机上可长按图片保存到相册；也可以点击下方按钮下载 PNG 文件。</div>
        <button type="button" class="btn btn-primary btn-block" @click="saveImg">保存 / 下载图片</button>
      </div>
    </Sheet>

    <ConfirmDialog
      :show="confirmDelete"
      title="删除账单"
      :message="`确定删除这张账单（${bill ? bill.full_name + ' ' + bill.period_start.slice(0, 7) : ''}）吗？删除后无法恢复${bill && bill.status === 'paid' ? '，已自动生成的收支流水也会一并撤销' : ''}。`"
      confirm-text="确认删除"
      :loading="busy"
      @cancel="confirmDelete = false"
      @confirm="doDelete"
    />
    <ConfirmDialog
      :show="confirmUnpay"
      :title="bill ? '取消' + (bill.bill_type === 'payable' ? '已付' : '已收') + '状态' : ''"
      message="取消后账单会回到待收/待付状态，并自动撤销这笔账单生成的收支流水。"
      :confirm-text="'确认取消'"
      :danger="false"
      :loading="busy"
      @cancel="confirmUnpay = false"
      @confirm="doUnpay"
    />
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, yuanPlain, fmtNum, downloadFile } from '../api.js';
import { showToast } from '../toast.js';
import SubTop from '../components/SubTop.vue';
import Sheet from '../components/Sheet.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import { renderBillBlob, saveBlob, billFileName, billText } from '../billImage.js';

const route = useRoute();
const router = useRouter();
const absYuan = (cents) => yuanPlain(Math.abs(Number(cents) || 0));
const bill = ref(null);
const loading = ref(false);
const busy = ref(false);
const imgBusy = ref(false);
const xlsxBusy = ref(false);
const confirmDelete = ref(false);
const confirmUnpay = ref(false);
const showImg = ref(false);
const imgUrl = ref('');
const imgBlob = ref(null);
const captureRef = ref(null);

const statusTagClass = computed(() => {
  if (!bill.value) return 'blue';
  if (bill.value.status === 'paid') return 'green';
  if (bill.value.overdue) return 'red';
  return bill.value.bill_type === 'payable' ? 'purple' : 'blue';
});

async function load() {
  loading.value = true;
  try {
    bill.value = await api.bills.detail(route.params.id);
  } catch (e) {
    bill.value = null;
    showToast(e.message || '加载失败', 'err');
  } finally {
    loading.value = false;
  }
}

async function markPaid() {
  if (busy.value) return;
  busy.value = true;
  try {
    bill.value = await api.bills.setStatus(route.params.id, 'paid');
    showToast(bill.value.bill_type === 'payable' ? '已标记为已付款，并生成支出流水' : '已标记为已收款，并生成收入流水');
  } catch (e) {
    showToast(e.message || '操作失败', 'err');
  } finally {
    busy.value = false;
  }
}
async function doUnpay() {
  busy.value = true;
  try {
    bill.value = await api.bills.setStatus(route.params.id, 'pending');
    confirmUnpay.value = false;
    showToast('已取消收款状态');
  } catch (e) {
    showToast(e.message || '操作失败', 'err');
  } finally {
    busy.value = false;
  }
}
async function doDelete() {
  busy.value = true;
  try {
    await api.bills.remove(route.params.id);
    confirmDelete.value = false;
    showToast('账单已删除');
    router.replace('/bills');
  } catch (e) {
    showToast(e.message || '删除失败', 'err');
  } finally {
    busy.value = false;
  }
}

async function makeImage() {
  if (imgBusy.value || !bill.value) return;
  imgBusy.value = true;
  try {
    const blob = await renderBillBlob(bill.value);
    imgBlob.value = blob;
    if (imgUrl.value) URL.revokeObjectURL(imgUrl.value);
    imgUrl.value = URL.createObjectURL(blob);
    showImg.value = true;
  } catch (e) {
    showToast(e.message || '图片生成失败，请重试', 'err');
  } finally {
    imgBusy.value = false;
  }
}
function saveImg() {
  if (!imgBlob.value || !bill.value) return;
  saveBlob(imgBlob.value, billFileName(bill.value));
  showToast('PNG 图片已保存');
}

async function exportExcel() {
  if (xlsxBusy.value || !bill.value) return;
  xlsxBusy.value = true;
  try {
    await downloadFile(`/bills/${bill.value.id}/export.xlsx`, `账单-${bill.value.room_no || ''}-${bill.value.period_start}-${bill.value.period_end}.xlsx`);
    showToast('Excel 已导出');
  } catch (e) {
    showToast(e.message || '导出失败', 'err');
  } finally {
    xlsxBusy.value = false;
  }
}

async function copyText() {
  if (!bill.value) return;
  const text = billText(bill.value);
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      if (!ok) throw new Error('copy failed');
    }
    showToast('账单纯文本已复制');
  } catch (e) {
    showToast('复制失败，请长按页面手动复制', 'err');
  }
}

onMounted(load);
</script>