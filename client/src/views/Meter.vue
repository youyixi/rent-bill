<template>
  <div>
    <SubTop title="抄表" fallback="/" />
    <div class="page" style="padding-top:12px">
      <div class="seg-big">
        <button type="button" :class="{ active: tab === 'uniform' }" @click="tab = 'uniform'">统一抄表</button>
        <button type="button" :class="{ active: tab === 'single' }" @click="tab = 'single'">单房抄表</button>
        <button type="button" :class="{ active: tab === 'batch' }" @click="tab = 'batch'">批量电表</button>
        <button type="button" :class="{ active: tab === 'water' }" @click="tab = 'water'">水表抄表</button>
      </div>

      <div class="scope-tip">
        <span>抄表公寓：</span>
        <div class="scope-select">
          <Select v-model="meterPropertyId" :options="propertyOptions(false)" placeholder="请选择公寓" title="选择抄表公寓" />
        </div>
      </div>

      <!-- ============ 统一抄表（月底整租一次性录入水电） ============ -->
      <template v-if="tab === 'uniform'">
        <div class="card empty" v-if="!store.properties.length">
          <div class="e-ico">🏢</div>
          <div class="e-title">请先创建公寓并添加房间</div>
          <router-link to="/mine" class="btn btn-primary btn-sm" style="margin-top:14px">去「我的」新增公寓</router-link>
        </div>
        <template v-else>
          <div class="form-card">
            <div class="form-card-title">本次抄表设置</div>
            <div class="field">
              <label>抄表内容</label>
              <div class="seg-big" style="margin-bottom:0">
                <button type="button" :class="{ active: uni.mode === 'both' }" @click="uni.mode = 'both'">水电都抄</button>
                <button type="button" :class="{ active: uni.mode === 'electric' }" @click="uni.mode = 'electric'">只抄电</button>
                <button type="button" :class="{ active: uni.mode === 'water' }" @click="uni.mode = 'water'">只抄水</button>
              </div>
            </div>
            <div class="field">
              <label>抄表日期</label>
              <DatePicker v-model="uni.reading_date" />
            </div>
            <div class="field-row2" v-if="uni.mode !== 'water'">
              <div class="field">
                <label>电表账期起（选填）</label>
                <DatePicker v-model="uni.elec_period_start" placeholder="留空自动推算" />
              </div>
              <div class="field">
                <label>电表账期止（选填）</label>
                <DatePicker v-model="uni.elec_period_end" placeholder="默认今天" />
              </div>
            </div>
            <div class="field-row2" v-if="uni.mode !== 'electric'">
              <div class="field">
                <label>水表账期起（选填）</label>
                <DatePicker v-model="uni.water_period_start" placeholder="留空自动推算" />
              </div>
              <div class="field">
                <label>水表账期止（选填）</label>
                <DatePicker v-model="uni.water_period_end" placeholder="默认今天" />
              </div>
            </div>
            <div class="hint" style="font-size:11.5px;color:var(--muted)">已自动带出各房间上期读数（水表同样取最近一次抄表，并显示抄录日期）；只填本期读数即可，留空的房间不保存。<b style="color:var(--red)">本期读数必须大于等于上期</b>，首次抄表作为入住底数除外。抄表只记录读数，单价在生成账单时再设置。月底统一抄表用这里，退租等个别房间请用「单房抄表」。</div>
            <div class="hint" style="font-size:11.5px;color:var(--muted);margin-top:4px">「首次抄表·入住底数」表示该房间此前没有同类抄表记录，本次读数作为入住底数（用量记 0、不计费）；从第二次起自动以最近一次抄表读数作为上期。</div>
          </div>

          <div class="form-card">
            <div class="form-card-title">
              <span>房间读数（{{ uniRows.length }} 间）</span>
              <button type="button" class="add-link" @click="loadUniformPrev(true)">刷新上期读数 ›</button>
            </div>
            <div class="uni-head">
              <span class="uh-room">房间号</span>
              <span v-if="uni.mode !== 'water'" class="uh-col">电表（上期→本期）</span>
              <span v-if="uni.mode !== 'electric'" class="col-water">水表（上期→本期）</span>
            </div>
            <div v-if="!uniRows.length" class="empty" style="padding:20px 0"><div class="e-sub">当前公寓下暂无房间</div></div>
            <div v-for="row in uniRows" :key="row.id" class="uni-row">
              <div class="uni-room">
                <div class="ur-no">{{ row.room_no }}</div>
                <div class="ur-sub">{{ row.tenant_name || '空置' }}</div>
              </div>
              <div v-if="uni.mode !== 'water'" class="uni-cell">
                <div class="uc-prev">{{ row.elecFirst ? '首次抄表·入住底数' : '上期 ' + fmtNum(row.elecPrev) + ' 度' + (row.elecPrevDate ? '（' + row.elecPrevDate + ' 抄录）' : '') }}</div>
                <div class="unit-input"><input v-model="row.elecCur" type="number" inputmode="decimal" min="0" step="0.01" :placeholder="row.elecFirst ? '入住底数' : '本期读数'" /><span class="unit">度</span></div>
                <div v-if="row.elecUsage != null" class="uc-usage" :class="{ neg: row.elecUsage < 0 }">{{ row.elecFirst ? '入住底数·本笔不计费用' : '用量 ' + fmtNum(row.elecUsage) + ' 度' }}</div>
              </div>
              <div v-if="uni.mode !== 'electric'" class="uni-cell">
                <div class="uc-prev">{{ row.waterFirst ? '首次抄表·入住底数' : '上期 ' + fmtNum(row.waterPrev) + ' 吨' + (row.waterPrevDate ? '（' + row.waterPrevDate + ' 抄录）' : '') }}</div>
                <div class="unit-input"><input v-model="row.waterCur" type="number" inputmode="decimal" min="0" step="0.01" :placeholder="row.waterFirst ? '入住底数' : '本期读数'" /><span class="unit">吨</span></div>
                <div v-if="row.waterUsage != null" class="uc-usage" :class="{ neg: row.waterUsage < 0 }">{{ row.waterFirst ? '入住底数·本笔不计费' : '用量 ' + fmtNum(row.waterUsage) + ' 吨' }}</div>
              </div>
            </div>
          </div>

          <div class="calc-banner" v-if="uniSummary.filled > 0">
            <div class="cb-left">已填写：{{ uniSummary.elecCount }} 间电表 · {{ uniSummary.waterCount }} 间水表<template v-if="uniSummary.badCount"> · <span style="color:var(--red)">{{ uniSummary.badCount }} 间读数异常（本期小于上期）</span></template></div>
          </div>
          <div v-if="uniErr" class="form-err" style="margin-top:10px">{{ uniErr }}</div>
          <button type="button" class="btn btn-primary btn-block" style="margin-top:12px" :disabled="uniSaving || uniSummary.filled === 0 || uniSummary.badCount > 0" @click="saveUniform">
            {{ uniSaving ? '保存中…' : `确认保存（${uniSummary.elecCount} 电 / ${uniSummary.waterCount} 水）` }}
          </button>
          <div class="hint" style="font-size:11.5px;color:var(--muted);margin-top:8px;text-align:center">保存后，本期读数自动成为对应房间下期的上期读数。</div>
        </template>
      </template>

      <!-- ============ 单房抄表 ============ -->
      <template v-else-if="tab === 'single'">
        <div v-if="!store.properties.length" class="card empty">
          <div class="e-ico">🏢</div>
          <div class="e-title">请先创建公寓并添加房间</div>
          <router-link to="/mine" class="btn btn-primary btn-sm" style="margin-top:14px">去「我的」新增公寓</router-link>
        </div>
        <template v-else>
          <div class="form-card">
            <div class="field">
              <label>选择房间</label>
              <Select v-model="single.room_id" :options="roomOptions" placeholder="请选择要抄表的房间" title="选择房间" @update:model-value="onRoomPick" />
            </div>
            <div class="field" style="margin-top:12px">
              <label>抄表内容</label>
              <div class="seg-big" style="margin-bottom:0">
                <button type="button" :class="{ active: single.mode === 'both' }" @click="single.mode = 'both'">水电都抄</button>
                <button type="button" :class="{ active: single.mode === 'electric' }" @click="single.mode = 'electric'">只抄电</button>
                <button type="button" :class="{ active: single.mode === 'water' }" @click="single.mode = 'water'">只抄水</button>
              </div>
            </div>
            <div v-if="roomInfo" class="meter-info" style="margin-top:12px">
              <div class="mi-item"><span>租客</span><b>{{ roomInfo.room.tenant_name || '空置' }}</b></div>
              <div class="mi-item"><span>标准房租</span><b>¥{{ fmtNum(roomInfo.room.base_rent_cents / 100) }}</b></div>
              <div class="mi-item mi-price">
                <span>参考单价</span>
                <div class="mp-row">水：<b>{{ fmtNum(waterPrice) }}</b> 元/吨</div>
                <div class="mp-row">电：<b>{{ fmtNum(price) }}</b> 元/度</div>
              </div>
            </div>
          </div>

          <div v-if="single.room_id" class="form-card">
            <div class="form-card-title">本期抄表</div>
            <div class="field single-cell" v-if="single.mode !== 'water'">
              <label>电表本期读数 <span style="color:var(--red)">*</span></label>
              <div class="uc-prev">{{ isFirstSingle ? '首次抄表·入住底数' : '上期 ' + fmtNum(prevReading) + ' 度' + (elecPrevDate ? '（' + elecPrevDate + ' 抄录）' : '') }}</div>
              <div class="unit-input"><input ref="curInput" v-model="single.current_reading" type="number" inputmode="decimal" min="0" step="0.01" placeholder="输入电表读数" /><span class="unit">度</span></div>
              <div v-if="single.current_reading !== ''" class="uc-usage" :class="{ neg: !isFirstSingle && usageVal < 0 }">{{ isFirstSingle ? '入住底数·本笔不计费用' : '用量 ' + fmtNum(usageVal) + ' 度' }}</div>
            </div>
            <div class="field single-cell" v-if="single.mode !== 'electric'">
              <label>水表本期读数 <span style="color:var(--red)">*</span></label>
              <div class="uc-prev">{{ isFirstWaterSingle ? '首次抄表·入住底数' : '上期 ' + fmtNum(prevWaterReading) + ' 吨' + (waterPrevDate ? '（' + waterPrevDate + ' 抄录）' : '') }}</div>
              <div class="unit-input"><input v-model="single.water_current_reading" type="number" inputmode="decimal" min="0" step="0.01" placeholder="输入水表读数" /><span class="unit">吨</span></div>
              <div v-if="single.water_current_reading !== ''" class="uc-usage" :class="{ neg: !isFirstWaterSingle && waterUsageVal < 0 }">{{ isFirstWaterSingle ? '入住底数·本笔不计费' : '用量 ' + fmtNum(waterUsageVal) + ' 吨' }}</div>
            </div>
            <div class="field" style="margin-top:10px">
              <label>抄表日期</label>
              <DatePicker v-model="single.reading_date" @update:model-value="onDateChange" />
            </div>
            <div class="field-row2" v-if="single.mode !== 'water'" style="margin-top:8px">
              <div class="field">
                <label>电表区间开始</label>
                <DatePicker v-model="single.period_start" />
              </div>
              <div class="field">
                <label>电表区间结束</label>
                <DatePicker v-model="single.period_end" />
              </div>
            </div>
            <div class="field-row2" v-if="single.mode !== 'electric'" style="margin-top:8px">
              <div class="field">
                <label>水表区间开始</label>
                <DatePicker v-model="single.water_period_start" :placeholder="waterPeriodStartHint" />
              </div>
              <div class="field">
                <label>水表区间结束</label>
                <DatePicker v-model="single.water_period_end" />
              </div>
            </div>

            <div v-if="single.mode !== 'water' && !isFirstSingle && single.current_reading !== '' && usageVal < 0" class="warn-text">⚠ 电表本期读数必须大于等于上期（{{ fmtNum(prevReading) }}），当前 {{ fmtNum(currentVal) }} 小于上期，请核对后再保存</div>
            <div v-else-if="single.mode !== 'electric' && !isFirstWaterSingle && single.water_current_reading !== '' && waterUsageVal < 0" class="warn-text">⚠ 水表本期读数必须大于等于上期（{{ fmtNum(prevWaterReading) }}），当前 {{ fmtNum(waterCurrentVal) }} 小于上期，请核对后再保存</div>
            <div v-if="singleErr" class="form-err" style="margin-top:10px">{{ singleErr }}</div>
            <button type="button" class="btn btn-primary btn-block" style="margin-top:14px" :disabled="saving || !singleCanSave || singleBad" @click="saveSingle">
              {{ saving ? '保存中…' : saveBtnLabel }}
            </button>
            <button type="button" class="btn btn-ghost btn-block" style="margin-top:9px" @click="goBillFromMeter">顺便生成账单 ›</button>
          </div>
          <div v-else-if="roomOptions.length" class="card empty" style="padding:30px 16px">
            <div class="e-ico">⚡</div>
            <div class="e-title">先选择一个房间</div>
            <div class="e-sub">系统会自动带出上期读数、参考单价和标准房租</div>
          </div>
        </template>
      </template>

      <!-- ============ 批量抄表 ============ -->
      <template v-else-if="tab === 'batch'">
        <div class="form-card">
          <div class="form-card-title">
            <span>粘贴「房号:读数」</span>
            <button type="button" class="add-link" :disabled="templateBusy" @click="downloadTemplate">{{ templateBusy ? '导出中…' : '下载抄表清单 ›' }}</button>
          </div>
          <textarea v-model="batchText" class="paste-area" placeholder="每行一条，例如：&#10;301:3300&#10;302:3360&#10;303:1011" spellcheck="false"></textarea>
          <div class="hint" style="font-size:11.5px;color:var(--muted);margin-top:7px">支持中英文冒号、空格或逗号分隔（如 303:1011 / 303：1011）；系统按房号自动匹配当前范围内的房间。<b style="color:var(--red)">本期读数必须大于等于上期</b>，小于上期的行会标为异常且不会保存。</div>
          <div style="display:flex;gap:8px;margin-top:12px">
            <button type="button" class="btn btn-soft" style="flex:1" @click="parseBatch">解析并生成待确认列表</button>
            <button type="button" class="btn btn-ghost" style="flex:0 0 auto" @click="batchText = ''; batchParsed = null">清空</button>
          </div>
        </div>

        <template v-if="batchParsed">
          <div class="section-head" style="margin-top:14px">
            <div class="section-title">待确认列表</div>
            <span style="font-size:12px;color:var(--muted)">可保存 {{ validItems.length }} 条<template v-if="badCount"> · 异常 {{ badCount }} 条</template></span>
          </div>
          <div class="info-card" style="margin-top:0">
            <div v-if="!batchParsed.rows.length" class="empty" style="padding:18px 0"><div class="e-sub">没有识别到有效行，请检查格式</div></div>
            <div v-for="(row, i) in batchParsed.rows" :key="i" class="parse-row" :class="{ bad: !row.ok }">
              <div class="pr-room">{{ row.room_no }}</div>
              <div class="pr-main">
                <div style="font-weight:700;font-size:13.5px">{{ row.room ? (row.room.tenant_name || '空置') + ' · ' + row.room.full_name : '未匹配到房间' }}</div>
                <div class="pr-sub">{{ row.reason }}</div>
              </div>
              <div class="pr-amt" :style="{ color: row.ok ? 'var(--text)' : 'var(--red)' }">
                <template v-if="row.ok">{{ row.isFirst ? '入住底数' : fmtNum(row.usage) + ' 度' }}</template>
                <template v-else>—</template>
              </div>
            </div>
          </div>
          <div v-if="batchErr" class="form-err" style="margin-top:10px">{{ batchErr }}</div>
          <button type="button" class="btn btn-primary btn-block" style="margin-top:12px" :disabled="saving || !validItems.length" @click="saveBatch">
            {{ saving ? '保存中…' : `确认保存 ${validItems.length} 条抄表记录` }}
          </button>
          <div class="hint" style="font-size:11.5px;color:var(--muted);margin-top:8px;text-align:center">抄表日期默认今天；保存后每条的本期读数自动成为对应房间下期的上期读数</div>
        </template>
      </template>

      <!-- ============ 水表抄表 ============ -->
      <template v-else-if="tab === 'water'">
        <div class="form-card">
          <div class="form-card-title">
            <span>批量水表录入（房号:读数）</span>
            <button type="button" class="add-link" @click="loadLatestWater">带出上期读数 ›</button>
          </div>
          <textarea v-model="waterText" class="paste-area" placeholder="每行一条，例如：&#10;301:186&#10;302:363&#10;303:316" spellcheck="false"></textarea>
          <div class="hint" style="font-size:11.5px;color:var(--muted);margin-top:7px">水表一般一年抄一次；按房号匹配当前公寓房间，系统自动以该房间最近一次水表读数作为上期并显示抄录日期。若此前无水表记录，本次作为入住底数（用量记 0、不计费）。<b style="color:var(--red)">本期读数必须大于等于上期</b>，小于上期的行会标为异常且不会保存。抄表只记录读数，水价在生成账单时再设置。</div>
          <div class="field" style="margin-top:10px">
            <label>抄表日期</label>
            <DatePicker v-model="waterDate" />
          </div>
          <div class="field-row2" style="margin-top:8px">
            <div class="field">
              <label>账期起（选填）</label>
              <DatePicker v-model="waterPeriodStart" placeholder="默认上次账期末次日" />
            </div>
            <div class="field">
              <label>账期止（选填）</label>
              <DatePicker v-model="waterPeriodEnd" placeholder="默认今天" />
            </div>
          </div>
          <div style="display:flex;gap:8px;margin-top:12px">
            <button type="button" class="btn btn-soft" style="flex:1" @click="parseWater">解析并生成待确认列表</button>
            <button type="button" class="btn btn-ghost" style="flex:0 0 auto" @click="waterText=''; waterParsed=null">清空</button>
          </div>
        </div>
        <template v-if="waterParsed">
          <div class="section-head" style="margin-top:14px">
            <div class="section-title">待确认列表</div>
            <span style="font-size:12px;color:var(--muted)">可保存 {{ waterValid.length }} 条<template v-if="waterBadCount"> · 异常 {{ waterBadCount }} 条</template></span>
          </div>
          <div class="info-card" style="margin-top:0">
            <div v-if="!waterParsed.length" class="empty" style="padding:18px 0"><div class="e-sub">没有识别到有效行</div></div>
            <div v-for="(row, i) in waterParsed" :key="i" class="parse-row" :class="{ bad: !row.ok }">
              <div class="pr-room">{{ row.room_no }}</div>
              <div class="pr-main">
                <div style="font-weight:700;font-size:13.5px">{{ row.room ? (row.room.tenant_name || '空置') + ' · ' + row.room.full_name : '未匹配到房间' }}</div>
                <div class="pr-sub">{{ row.reason }}</div>
              </div>
              <div class="pr-amt" :style="{ color: row.ok ? 'var(--text)' : 'var(--red)' }">
                <template v-if="row.ok">{{ fmtNum(row.prev) }} → {{ fmtNum(row.cur) }}</template>
                <template v-else>—</template>
              </div>
            </div>
          </div>
          <div v-if="waterErr" class="form-err" style="margin-top:10px">{{ waterErr }}</div>
          <button type="button" class="btn btn-primary btn-block" style="margin-top:12px" :disabled="savingWater || !waterValid.length" @click="saveWater">
            {{ savingWater ? '保存中…' : `确认保存 ${waterValid.length} 条水表记录` }}
          </button>
        </template>
      </template>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api, fmtNum, todayStr, addDays, downloadFile } from '../api.js';
import { store, loadProperties, propertyOptions } from '../store.js';
import { showToast } from '../toast.js';
import SubTop from '../components/SubTop.vue';
import Select from '../components/Select.vue';
import DatePicker from '../components/DatePicker.vue';

const route = useRoute();
const router = useRouter();
const tab = ref('uniform');
const rooms = ref([]);
// 抄表页独立的公寓范围：不允许「全部公寓」，打开时默认第一个公寓（与首页全局范围解耦）
const meterPropertyId = ref(0);

// 统一抄表
const uni = reactive({
  mode: 'both',
  reading_date: todayStr(),
  elec_period_start: '', elec_period_end: '',
  water_period_start: '', water_period_end: '',
});
const uniRows = ref([]);
const uniSaving = ref(false);
const uniErr = ref('');
const roomInfo = ref(null);
const curInput = ref(null);
const saving = ref(false);
const singleErr = ref('');
const templateBusy = ref(false);
const batchText = ref('');
const batchParsed = ref(null);
const batchErr = ref('');

// 水表
const waterDate = ref(todayStr());
const waterPeriodStart = ref('');
const waterPeriodEnd = ref('');
const waterText = ref('');
const waterParsed = ref(null);
const waterErr = ref('');
const savingWater = ref(false);
const waterLatest = ref({}); // room_no -> 上次水表记录（含 current_reading / reading_date）

const single = reactive({
  mode: 'both', // both=水电都抄 / electric=只抄电 / water=只抄水
  room_id: 0, current_reading: '', water_current_reading: '',
  reading_date: todayStr(), period_start: '', period_end: todayStr(),
  water_period_start: '', water_period_end: todayStr(),
});

const roomOptions = computed(() => rooms.value.map((r) => ({
  value: r.id,
  label: `${r.room_no}${r.tenant_name ? ' · ' + r.tenant_name : '（空置）'}${meterPropertyId.value === 0 ? ' · ' + r.property_name : ''}`,
})));
const prevReading = computed(() => (roomInfo.value && roomInfo.value.latest_reading ? Number(roomInfo.value.latest_reading.current_reading) : 0));
// 水表：上期读数取最近一次水表（不论是否出账），无记录则本次为入住底数
const prevWaterReading = computed(() => (roomInfo.value && roomInfo.value.latest_water ? Number(roomInfo.value.latest_water.current_reading) : 0));
const waterPrevDate = computed(() => (roomInfo.value && roomInfo.value.latest_water ? (roomInfo.value.latest_water.reading_date || '') : ''));
const isFirstWaterSingle = computed(() => !(roomInfo.value && roomInfo.value.latest_water));
const waterCurrentVal = computed(() => (single.water_current_reading === '' ? NaN : Number(single.water_current_reading)));
const waterUsageVal = computed(() => {
  if (isFirstWaterSingle.value) return 0;
  if (single.water_current_reading === '' || !Number.isFinite(waterCurrentVal.value)) return NaN;
  return Math.round((waterCurrentVal.value - prevWaterReading.value) * 100) / 100;
});
const waterPeriodStartHint = computed(() => (roomInfo.value && roomInfo.value.latest_water && roomInfo.value.latest_water.reading_date ? '默认 ' + roomInfo.value.latest_water.reading_date + ' 次日' : '留空自动推算'));
// 电表不归零：房间首次抄表视为「入住底数」，用量记 0，不产生电费
const isFirstSingle = computed(() => !!(roomInfo.value && !roomInfo.value.latest_reading));
const elecPrevDate = computed(() => (roomInfo.value && roomInfo.value.latest_reading ? (roomInfo.value.latest_reading.reading_date || '') : ''));
const currentVal = computed(() => (single.current_reading === '' ? NaN : Number(single.current_reading)));
// 只读参考价（房间 > 公寓 > 账号默认），抄表本身不记录单价，单价在生成账单时确定
const price = computed(() => Number(roomInfo.value && roomInfo.value.room && roomInfo.value.room.electricity_price) || 0);
const waterPrice = computed(() => Number(roomInfo.value && roomInfo.value.room && roomInfo.value.room.water_price) || 0);
const usageVal = computed(() => {
  if (!Number.isFinite(currentVal.value)) return 0;
  if (isFirstSingle.value) return 0; // 入住底数，用量记 0
  return Math.round((currentVal.value - prevReading.value) * 100) / 100;
});
// 按当前模式判断必填项：只抄电/水电都抄要填电表，只抄水/水电都抄要填水表
const needElec = computed(() => single.mode !== 'water');
const needWater = computed(() => single.mode !== 'electric');
const singleCanSave = computed(() => {
  if (needElec.value && single.current_reading === '') return false;
  if (needWater.value && single.water_current_reading === '') return false;
  return true;
});
const singleBad = computed(() => {
  if (needElec.value && !isFirstSingle.value && single.current_reading !== '' && usageVal.value < 0) return true;
  if (needWater.value && !isFirstWaterSingle.value && single.water_current_reading !== '' && Number.isFinite(waterUsageVal.value) && waterUsageVal.value < 0) return true;
  return false;
});
const saveBtnLabel = computed(() => {
  if (single.mode === 'electric') return '保存电表读数';
  if (single.mode === 'water') return '保存水表读数';
  return '保存水电读数';
});

async function loadRooms() {
  if (!meterPropertyId.value) { rooms.value = []; return; }
  try {
    rooms.value = await api.rooms.list({ property_id: meterPropertyId.value, filter: 'all' });
  } catch (e) { showToast(e.message || '加载房间失败', 'err'); }
}

/* ---------- 统一抄表 ---------- */
let uniRecalc = false;
function calcUniUsage() {
  if (uniRecalc) return;
  uniRecalc = true;
  try {
  for (const row of uniRows.value) {
    row.elecUsage = (row.elecCur === '' || row.elecCur == null) ? null
      : (row.elecFirst ? 0 : Math.round((Number(row.elecCur) - Number(row.elecPrev || 0)) * 100) / 100);
    row.waterUsage = (row.waterCur === '' || row.waterCur == null) ? null
      : (row.waterFirst ? 0 : Math.round((Number(row.waterCur) - Number(row.waterPrev || 0)) * 100) / 100);
  }
  } finally { uniRecalc = false; }
}
async function loadUniformPrev(showTip = false) {
  // 重新从服务端拉取最新读数，确保"刷新"能拿到别处/上次保存后的新值。
  // listRooms 已在单条 SQL 中带出每个房间的 latest_reading / latest_water（含上期读数与抄录日期），
  // 无需再逐房间或额外调用水表接口，统一抄表在「全部公寓」下也能正确带出水上期读数。
  await loadRooms();
  uniRows.value = rooms.value.map((r) => ({
    id: r.id, room_no: r.room_no, tenant_name: r.tenant_name || '',
    elecPrev: r.latest_reading ? Number(r.latest_reading.current_reading) : 0,
    // 电表上期抄录日期（用于「上期 x 度」后展示具体抄录时间）
    elecPrevDate: r.latest_reading ? (r.latest_reading.reading_date || '') : '',
    waterPrev: r.latest_water ? Number(r.latest_water.current_reading) : 0,
    waterPrevDate: r.latest_water ? (r.latest_water.reading_date || '') : '',
    elecFirst: !r.latest_reading,                       // 无历史电表记录 → 首笔为入住底数
    waterFirst: !r.latest_water,                        // 无历史水表记录 → 首笔为入住底数
    elecCur: '', waterCur: '', elecUsage: null, waterUsage: null,
  }));
  calcUniUsage();
  if (showTip) showToast('已刷新上期读数');
}
const uniSummary = computed(() => {
  let elecCount = 0, waterCount = 0, badCount = 0;
  for (const row of uniRows.value) {
    if (uni.mode !== 'water' && row.elecCur !== '' && row.elecCur != null) {
      elecCount++;
      if (row.elecUsage != null && row.elecUsage < 0) badCount++;
    }
    if (uni.mode !== 'electric' && row.waterCur !== '' && row.waterCur != null) {
      waterCount++;
      if (row.waterUsage != null && row.waterUsage < 0) badCount++;
    }
  }
  return { elecCount, waterCount, badCount, filled: elecCount + waterCount };
});
watch(() => uniRows.value, calcUniUsage, { deep: true });
watch(() => uni.mode, () => { uniErr.value = ''; });

async function saveUniform() {
  uniErr.value = '';
  const s = uniSummary.value;
  if (!s.filled) { uniErr.value = '请先填写至少一个房间的本期读数'; return; }
  if (s.badCount) { uniErr.value = '有房间本期读数小于上期读数，请核对后再保存'; return; }
  uniSaving.value = true;
  try {
    const date = uni.reading_date || todayStr();
    let savedE = 0, savedW = 0;
    if (uni.mode !== 'water' && s.elecCount) {
      const items = uniRows.value
        .filter((r) => r.elecCur !== '' && r.elecCur != null)
        .map((r) => ({
          room_id: r.id,
          current_reading: Number(r.elecCur),
          reading_date: date,
          ...(uni.elec_period_start ? { period_start: uni.elec_period_start } : {}),
          ...(uni.elec_period_end ? { period_end: uni.elec_period_end } : {}),
        }));
      const saved = await api.readings.batch(items);
      savedE = saved.length;
    }
    if (uni.mode !== 'electric' && s.waterCount) {
      const items = uniRows.value
        .filter((r) => r.waterCur !== '' && r.waterCur != null)
        .map((r) => ({
          room_id: r.id,
          current_reading: Number(r.waterCur),
          reading_date: date,
          ...(uni.water_period_start ? { period_start: uni.water_period_start } : {}),
          ...(uni.water_period_end ? { period_end: uni.water_period_end } : {}),
        }));
      const saved = await api.water.batch(items);
      savedW = saved.length;
    }
    showToast(`已保存：电表 ${savedE} 条 · 水表 ${savedW} 条`);
    await loadUniformPrev();
  } catch (e) {
    uniErr.value = e.message || '保存失败';
  } finally {
    uniSaving.value = false;
  }
}

function fillRoomDetail() {
  const info = roomInfo.value;
  if (!info) return;
  const lr = info.latest_reading;
  const lw = info.latest_water;
  single.reading_date = todayStr();
  // 电表账期
  single.period_end = single.reading_date;
  single.period_start = lr && lr.period_end ? addDays(lr.period_end, 1) : addDays(single.reading_date, -29);
  if (single.period_start > single.period_end) single.period_start = addDays(single.period_end, -29);
  // 水表账期：上次水表有抄录日期则从其次日算起，否则留空由后端按一年推算
  single.water_period_end = single.reading_date;
  single.water_period_start = lw && lw.reading_date ? addDays(lw.reading_date, 1) : '';
  if (single.water_period_start && single.water_period_start > single.water_period_end) single.water_period_start = '';
}

async function onRoomPick(roomId) {
  singleErr.value = '';
  single.current_reading = '';
  single.water_current_reading = '';
  roomInfo.value = null;
  if (!roomId) return;
  try {
    roomInfo.value = await api.rooms.detail(roomId);
    fillRoomDetail();
    setTimeout(() => { if (curInput.value) curInput.value.focus(); }, 80);
  } catch (e) {
    showToast(e.message || '加载房间失败', 'err');
  }
}
function onDateChange() {
  single.period_end = single.reading_date;
  const lr = roomInfo.value && roomInfo.value.latest_reading;
  single.period_start = lr && lr.period_end ? addDays(lr.period_end, 1) : addDays(single.period_end, -29);
  if (single.period_start > single.period_end) single.period_start = addDays(single.period_end, -29);
  single.water_period_end = single.reading_date;
  const lw = roomInfo.value && roomInfo.value.latest_water;
  single.water_period_start = lw && lw.reading_date ? addDays(lw.reading_date, 1) : '';
  if (single.water_period_start && single.water_period_start > single.water_period_end) single.water_period_start = '';
}

async function saveSingle() {
  singleErr.value = '';
  if (!single.room_id) { singleErr.value = '请选择房间'; return; }
  if (needElec.value && (single.current_reading === '' || !Number.isFinite(currentVal.value))) { singleErr.value = '请输入电表本期读数'; return; }
  if (needWater.value && (single.water_current_reading === '' || !Number.isFinite(waterCurrentVal.value))) { singleErr.value = '请输入水表本期读数'; return; }
  if (needElec.value && !isFirstSingle.value && usageVal.value < 0) { singleErr.value = `电表本期读数（${fmtNum(currentVal.value)}）小于上期读数（${fmtNum(prevReading.value)}），请核对`; return; }
  if (needWater.value && !isFirstWaterSingle.value && Number.isFinite(waterUsageVal.value) && waterUsageVal.value < 0) { singleErr.value = `水表本期读数（${fmtNum(waterCurrentVal.value)}）小于上期读数（${fmtNum(prevWaterReading.value)}），请核对`; return; }
  saving.value = true;
  try {
    const done = [];
    if (needElec.value) {
      const saved = await api.rooms.addReading(single.room_id, {
        current_reading: currentVal.value,
        reading_date: single.reading_date,
        period_start: single.period_start,
        period_end: single.period_end,
      });
      done.push(isFirstSingle.value ? `电表入住底数 ${fmtNum(saved.current_reading)} 度` : `电表用量 ${fmtNum(saved.usage)} 度`);
    }
    if (needWater.value) {
      const saved = await api.water.add(single.room_id, {
        current_reading: waterCurrentVal.value,
        reading_date: single.reading_date,
        period_start: single.water_period_start,
        period_end: single.water_period_end,
      });
      done.push(isFirstWaterSingle.value ? `水表入住底数 ${fmtNum(saved.current_reading)} 吨` : `水表用量 ${fmtNum(saved.usage)} 吨`);
    }
    showToast('已保存：' + done.join('，'));
    // 刷新房间详情：新的本期读数已成为下期上期读数
    roomInfo.value = await api.rooms.detail(single.room_id);
    fillRoomDetail();
    single.current_reading = '';
    single.water_current_reading = '';
    await loadRooms();
  } catch (e) {
    singleErr.value = e.message || '保存失败';
  } finally {
    saving.value = false;
  }
}

function goBillFromMeter() {
  if (!single.room_id || !roomInfo.value) return;
  router.push({ path: '/bills/new', query: { room_id: single.room_id, property_id: roomInfo.value.room.property_id } });
}

/* ---------- 批量 ---------- */
function parseBatch() {
  batchErr.value = '';
  batchParsed.value = null;
  if (!store.properties.length) { showToast('请先创建公寓和房间', 'err'); return; }
  if (!meterPropertyId.value) { showToast('批量抄表请先选择具体的公寓', 'err'); return; }
  const lines = batchText.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) { showToast('请先粘贴「房号:读数」内容', 'err'); return; }
  const rows = lines.map((line) => {
    const m = /^([^:：,，\s]+)\s*[:：,，\s]\s*(\d+(?:\.\d+)?)$/.exec(line);
    if (!m) return { room_no: line.slice(0, 14), ok: false, reason: '格式无法识别，应为「房号:读数」，如 303:1011' };
    const roomNo = m[1];
    const cur = Math.round(Number(m[2]) * 100) / 100;
    const room = rooms.value.find((r) => String(r.room_no).toLowerCase() === roomNo.toLowerCase());
    if (!room) return { room_no: roomNo, cur, ok: false, reason: `当前公寓下没有找到房号「${roomNo}」` };
    const isFirst = !room.latest_reading;
    const prev = room.latest_reading ? Number(room.latest_reading.current_reading) : 0;
    const usage = isFirst ? 0 : Math.round((cur - prev) * 100) / 100;
    if (!isFirst && usage < 0) return { room_no: roomNo, cur, room, ok: false, reason: `本期 ${fmtNum(cur)} 小于上期 ${fmtNum(prev)}，请核对` };
    const reason = isFirst
      ? `首次抄表：${fmtNum(cur)} 度作为入住底数，用量记 0，本笔不计费用`
      : `上期 ${fmtNum(prev)} → 本期 ${fmtNum(cur)}，用量 ${fmtNum(usage)} 度`;
    return { room_no: roomNo, room, cur, prev, usage, isFirst, ok: true, reason };
  });
  // 同一房号重复出现时只保留最后一条
  const seen = {};
  for (let i = rows.length - 1; i >= 0; i--) {
    const key = String(rows[i].room_no).toLowerCase();
    if (rows[i].room && seen[key]) { rows[i].ok = false; rows[i].reason = '该房号在列表中重复，已忽略，仅保留最后一条'; rows[i].room = null; }
    else if (rows[i].room) seen[key] = true;
  }
  batchParsed.value = { rows };
}
const validItems = computed(() => (batchParsed.value ? batchParsed.value.rows.filter((r) => r.ok) : []));
const badCount = computed(() => (batchParsed.value ? batchParsed.value.rows.filter((r) => !r.ok).length : 0));

async function saveBatch() {
  batchErr.value = '';
  if (!validItems.value.length) return;
  saving.value = true;
  try {
    const items = validItems.value.map((r) => ({ room_id: r.room.id, current_reading: r.cur, reading_date: todayStr() }));
    const saved = await api.readings.batch(items);
    showToast(`已保存 ${saved.length} 条抄表读数`);
    batchText.value = '';
    batchParsed.value = null;
    await loadRooms();
  } catch (e) {
    batchErr.value = e.message || '批量保存失败';
  } finally {
    saving.value = false;
  }
}

async function downloadTemplate() {
  if (templateBusy.value) return;
  templateBusy.value = true;
  try {
    const q = meterPropertyId.value ? `?property_id=${meterPropertyId.value}` : '';
    await downloadFile('/reports/meter-template.xlsx' + q, `抄表清单-${todayStr()}.xlsx`);
    showToast('抄表清单已导出');
  } catch (e) {
    showToast(e.message || '导出失败', 'err');
  } finally {
    templateBusy.value = false;
  }
}

/* ---------- 水表 ---------- */
async function loadLatestWater() {
  if (!meterPropertyId.value) { showToast('请先选择具体的公寓', 'err'); return; }
  try {
    const list = await api.water.latest(meterPropertyId.value);
    const map = {};
    list.forEach((x) => { if (x.current_reading != null) map[x.room_no] = x; });
    waterLatest.value = map;
    showToast(`已带出 ${Object.keys(map).length} 个房间的上期水表读数`);
  } catch (e) { showToast(e.message || '加载失败', 'err'); }
}

async function parseWater() {
  waterErr.value = '';
  waterParsed.value = null;
  if (!store.properties.length) { showToast('请先创建公寓和房间', 'err'); return; }
  if (!meterPropertyId.value) { showToast('水表录入请先选择具体的公寓', 'err'); return; }
  // 未手动点「带出上期读数」时也先加载，确保能识别本期小于上期的异常行
  if (!Object.keys(waterLatest.value).length) await loadLatestWater();
  const lines = waterText.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) { showToast('请先粘贴「房号:读数」内容', 'err'); return; }
  const rows = lines.map((line) => {
    const m = /^([^:：,，\s]+)\s*[:：,，\s]\s*(\d+(?:\.\d+)?)$/.exec(line);
    if (!m) return { room_no: line.slice(0, 14), ok: false, reason: '格式无法识别，应为「房号:读数」' };
    const roomNo = m[1];
    const cur = Math.round(Number(m[2]) * 100) / 100;
    const room = rooms.value.find((r) => String(r.room_no).toLowerCase() === roomNo.toLowerCase());
    if (!room) return { room_no: roomNo, cur, ok: false, reason: `当前公寓下没有找到房号「${roomNo}」` };
    const prevRec = waterLatest.value[roomNo];
    const isFirst = prevRec == null;
    const prev = isFirst ? 0 : Number(prevRec.current_reading || 0);
    const prevDate = isFirst ? '' : (prevRec.reading_date || '');
    const usage = isFirst ? 0 : Math.round((cur - prev) * 100) / 100;
    if (!isFirst && usage < 0) return { room_no: roomNo, cur, room, prev, prevDate, ok: false, reason: `本期 ${fmtNum(cur)} 小于上期 ${fmtNum(prev)}（${prevDate} 抄录），请核对` };
    const reason = isFirst
      ? `首次抄表：${fmtNum(cur)} 吨作为入住底数，用量记 0，本笔不计费`
      : `上期 ${fmtNum(prev)} 吨（${prevDate} 抄录）→ 本期 ${fmtNum(cur)}，用量 ${fmtNum(usage)} 吨`;
    return { room_no: roomNo, room, cur, prev, prevDate, usage, isFirst, ok: true, reason };
  });
  waterParsed.value = rows;
}
const waterValid = computed(() => (waterParsed.value ? waterParsed.value.filter((r) => r.ok) : []));
const waterBadCount = computed(() => (waterParsed.value ? waterParsed.value.filter((r) => !r.ok).length : 0));

async function saveWater() {
  waterErr.value = '';
  if (!waterValid.value.length) return;
  savingWater.value = true;
  try {
    const items = waterValid.value.map((r) => ({
      room_id: r.room.id, current_reading: r.cur, reading_date: waterDate.value,
      ...(waterLatest.value[r.room_no] != null ? { previous_reading: Number(waterLatest.value[r.room_no].current_reading) } : {}),
      ...(waterPeriodStart.value ? { period_start: waterPeriodStart.value } : {}),
      ...(waterPeriodEnd.value ? { period_end: waterPeriodEnd.value } : {}),
    }));
    const saved = await api.water.batch(items);
    showToast(`已保存 ${saved.length} 条水表记录`);
    waterText.value = '';
    waterParsed.value = null;
    await loadLatestWater();
  } catch (e) {
    waterErr.value = e.message || '批量保存失败';
  } finally {
    savingWater.value = false;
  }
}

let propWatchReady = false;
watch(meterPropertyId, async () => {
  if (!propWatchReady) return; // 首屏初始化由 onMounted 统一处理，避免重复加载/清掉深链 room_id
  roomInfo.value = null;
  single.room_id = 0;
  single.current_reading = '';
  single.water_current_reading = '';
  batchParsed.value = null;
  waterParsed.value = null;
  waterLatest.value = {};
  await loadUniformPrev();
});

onMounted(async () => {
  try { await loadProperties(); } catch (e) { /* ignore */ }
  // 范围固定为具体公寓：默认选中第一个公寓（不使用「全部公寓」）
  meterPropertyId.value = store.properties.length ? store.properties[0].id : 0;
  await loadUniformPrev();
  propWatchReady = true;
  const qtab = String(route.query.tab || '');
  if (qtab === 'water' || qtab === 'single' || qtab === 'batch') tab.value = qtab;
  const qid = Number(route.query.room_id) || 0;
  if (qid && rooms.value.some((r) => r.id === qid)) {
    single.room_id = qid;
    tab.value = 'single';
    onRoomPick(qid);
  }
});
</script>

<style scoped>
.scope-tip{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--muted);margin-bottom:12px;padding:0 2px}
.scope-select{flex:1;min-width:0}
.scope-select :deep(.cselect-trigger){min-height:42px;background:#fff}
.meter-info{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:2px}
.mi-item{background:#f7f8fb;border-radius:11px;padding:9px 11px;display:flex;flex-direction:column;gap:2px;min-width:0}
.mi-item span{font-size:11px;color:var(--muted)}
.mi-item b{font-size:13px;font-weight:700;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* 参考单价卡片：标题 + 水/电两行 */
.mi-price .mp-row{font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mi-price .mp-row b{font-size:12px;font-weight:700;color:var(--text)}
/* 单房本期读数：与统一抄表同款（上期→本期输入→实时用量） */
.single-cell .uc-prev{margin-bottom:5px}
/* 统一抄表 */
.uni-head{display:flex;align-items:center;gap:8px;padding:0 2px 8px;border-bottom:1px solid var(--line);font-size:11.5px;font-weight:700;color:var(--muted)}
.uh-room{flex:0 0 74px}
.uh-col,.col-water{flex:1}
.uni-row{display:flex;align-items:flex-start;gap:8px;padding:11px 2px;border-bottom:1px solid #f2f3f7}
.uni-room{flex:0 0 74px}
.ur-no{font-size:14px;font-weight:700;color:var(--text)}
.ur-sub{font-size:11px;color:var(--muted);margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.uni-cell{flex:1;min-width:0}
.uc-prev{font-size:11px;color:var(--muted);margin-bottom:5px}
.uc-usage{font-size:11px;color:var(--green);font-weight:600;margin-top:4px}
.uc-usage.neg{color:var(--red)}
.uni-row .field{flex:0 0 92px}
.uni-row .field label{font-size:10.5px}
.uni-row .unit-input input{padding:9px 8px;font-size:13px}
/* ===== 移动端自适应：窄屏下双列改单列、房间行改卡片式 ===== */
@media (max-width: 600px){
  /* 单房信息三卡在窄屏收紧内边距与字号，避免文字被挤没 */
  .meter-info{gap:6px}
  .mi-item{padding:8px 7px}
  .mi-item b{font-size:12px}
  .mi-item span{font-size:10.5px}
  .mi-price .mp-row{font-size:10.5px}
  .mi-price .mp-row b{font-size:11.5px}
  /* 设置区的双列字段在窄屏改为单列，避免日期框被挤出屏幕 */
  .page .field-row2{grid-template-columns:1fr !important;gap:12px}
  .page .field-row2 .field{min-width:0;width:100%}
  .page .field-row2 .dp-trigger{min-width:0;width:100%}
  .page .field-row2 .dp-value{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
  /* 统一抄表表头在窄屏隐藏（改用卡片内标签） */
  .uni-head{display:none}
  /* 房间行改为纵向卡片：房号一行，电表区/水表区各自成块 */
  .uni-row{display:block;padding:12px;margin-bottom:10px;border:1px solid var(--line);border-radius:12px;background:#fff}
  .uni-room{flex:none;display:flex;align-items:baseline;gap:8px;margin-bottom:10px;padding-bottom:8px;border-bottom:1px dashed var(--line)}
  .ur-no{font-size:15px}
  .ur-sub{font-size:12px;margin-top:0}
  .uni-cell{flex:none;width:100%;margin-bottom:12px}
  .uni-cell:last-child{margin-bottom:0}
  .uc-prev{font-size:12px;margin-bottom:6px}
  .uc-usage{font-size:12px;margin-top:6px}
  .uni-row .field{flex:none;width:100%;margin-top:8px}
  .uni-row .field label{font-size:12px}
  .uni-row .unit-input input{padding:11px 10px;font-size:15px}
  /* 房间卡片内给电/水表加视觉区分 */
  .uni-cell .unit-input input:focus{border-color:var(--primary)}
}
</style>