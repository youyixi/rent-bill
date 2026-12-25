/**
 * RentBill 端到端自动化测试（playwright-core + 系统 chromium）
 * 用法：先启动本地服务 cd server && PORT=3200 node src/index.js
 *      再 cd client && node ../tests/e2e.mjs [baseURL]
 * 环境变量 ORIGIN 可覆盖地址（默认 http://127.0.0.1:3200），SHARECODE 为线上访问码（可选）。
 */
import { chromium } from 'playwright-core';
const ORIGIN = process.env.ORIGIN || 'http://127.0.0.1:3200';
const SHARECODE = process.env.SHARECODE || '';
const CHROME = process.env.CHROME || '/usr/bin/chromium';
const api = (path) => ORIGIN + path + (SHARECODE ? (path.includes('?') ? '&' : '?') + 'sharecode=' + SHARECODE : '');
const pageUrl = () => ORIGIN + '/' + (SHARECODE ? '?sharecode=' + SHARECODE : '');
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
let pass = 0, fail = 0;
const ck = (n, ok, d='') => { console.log(`${ok?'✅':'❌'} ${n}${d?' — '+d:''}`); ok?pass++:fail++; };
const wait = (p, ms=1200) => p.waitForTimeout(ms);
// 线上网关会额外下发 __wb_rsc Cookie，需精确提取应用登录令牌
const cookieFrom = (res) => {
  const raw = String(res.headers()['set-cookie'] || '');
  const m = raw.match(/rb_token=([^;,]+)/);
  return m ? 'rb_token=' + m[1] : '';
};

async function newSignedInPage(viewport){
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type()==='error' && !/favicon|net::ERR|ResizeObserver/i.test(m.text())) errs.push(m.text()); });
  const lr = await page.request.post(api('/api/auth/login'),{data:{username:'hello',password:'55555'}});
  const token = (await lr.json()).data?.token;
  await page.goto(pageUrl(),{waitUntil:'domcontentloaded'});
  await page.evaluate(t=>{localStorage.setItem('rb_token',t);localStorage.setItem('rb_user',JSON.stringify({id:2,username:'hello',role:'user'}));localStorage.setItem('rb_property','2');},token);
  return { page, errs };
}

// ===== PC 端 =====
const { page: p, errs } = await newSignedInPage({width:1366,height:900});
// 登录接口
const lr = await p.request.post(api('/api/auth/login'),{data:{username:'hello',password:'55555'}});
ck('登录接口', lr.status()===200 && (await lr.json()).ok===true);
// 复用登录态 cookie，供后续带认证的 API 请求使用
const cookie = (await p.context().cookies()).map(c=>`${c.name}=${c.value}`).join('; ');
// 侧边栏
await p.evaluate(()=>location.hash='#/'); await wait(p);
ck('PC 侧边栏渲染', (await p.locator('.side-nav').count())>0);
// 各页面无错误
for(const [h,n] of [['#/','工作台'],['#/rooms','房源'],['#/bills','账单'],['#/meter','抄表'],['#/meter-sheet','抄表公示'],['#/record','记账流水'],['#/mine','我的']]){
  errs.length=0;
  await p.evaluate(x=>location.hash=x,h); await wait(p);
  const len=(await p.locator('#app').innerHTML()).length;
  ck(`页面 ${n}`, len>800 && errs.length===0, `DOM=${len} 错误=${errs.length}`);
}
// 抄表页：初次加载房间行
await p.evaluate(()=>location.hash='#/meter'); await wait(p,1800);
let rows=await p.evaluate(()=>document.querySelectorAll('.uni-row').length);
if(!rows){ await wait(p,1800); rows=await p.evaluate(()=>document.querySelectorAll('.uni-row').length); }
ck('统一抄表初次加载房间', rows>0, `uni-row=${rows}`);
// 刷新按钮
await p.locator('.uni-row .unit-input input').first().fill('9999'); await wait(p,200);
await p.locator('button').filter({hasText:'刷新上期读数'}).first().click(); await wait(p,2500);
const val=await p.locator('.uni-row .unit-input input').first().inputValue().catch(()=>null);
const body=await p.locator('body').innerText();
ck('刷新按钮重置本期输入', val==='', `值=${val}`);
ck('刷新按钮 toast 提示', body.includes('已刷新上期读数'));
// 四个 tab
for(const t of ['统一抄表','单房抄表','批量电表','水表抄表']){
  errs.length=0;
  const b=p.locator('.seg-big button').filter({hasText:t}).first();
  if(await b.count()){await b.click();await wait(p,600);}
  ck(`tab ${t}`, errs.length===0, `错误=${errs.length}`);
}
// 房源水表展示
await p.evaluate(()=>location.hash='#/rooms'); await wait(p,1200);
let roomsHasWater=(await p.locator('body').innerText()).includes('水表读数');
if(!roomsHasWater){ await wait(p,1500); roomsHasWater=(await p.locator('body').innerText()).includes('水表读数'); }
ck('房源列表展示水表读数', roomsHasWater);
// 首笔抄表=入住底数：房间1电表历史按 id 升序，最早一笔用量应为0，第二笔用量为正常差值
const room1 = await (await p.request.get(api('/api/rooms/1'),{headers:{Cookie:cookie}})).json();
const elecHist = (room1.data?.readings||[]).slice().sort((a,b)=>a.id-b.id);
ck('电表首笔为入住底数(用量0)', elecHist.length>=1 && Number(elecHist[0].usage)===0 && Number(elecHist[0].previous_reading)===Number(elecHist[0].current_reading), `首笔上期=${elecHist[0]?.previous_reading} 本期=${elecHist[0]?.current_reading} 用量=${elecHist[0]?.usage}`);
ck('电表第二笔用量按差值计算', elecHist.length>=2 && Number(elecHist[1].usage)>0, `第二笔用量=${elecHist[1]?.usage}`);
const waterHist=await (await p.request.get(api('/api/rooms/1/water-readings'),{headers:{Cookie:cookie}})).json();
const wRows=(waterHist.data||[]).slice().sort((a,b)=>a.id-b.id);
ck('水表首笔为入住底数(用量0)', wRows.length>=1 && Number(wRows[0].previous_reading)===Number(wRows[0].current_reading), `首笔上期=${wRows[0]?.previous_reading} 本期=${wRows[0]?.current_reading}`);
// 账单无测试残留数据：按备注标记判断，不再用固定金额（正常批量账单也可能出现相同金额）
await p.evaluate(()=>location.hash='#/bills'); await wait(p,1000);
const billsCheck=await (await p.request.get(api('/api/bills?property_id=2&status=all'),{headers:{Cookie:cookie}})).json();
const testBills=(billsCheck.data?.list||[]).filter(b=>/测试|test|demo/i.test(String(b.remark||'')));
ck('账单测试数据已清理', testBills.length===0, `疑似测试账单=${testBills.length}`);

// ===== PDF 三类型 =====
// 用带 cookie 的 page.request（复用登录态）
async function getPdfText(type, prev){
  const res=await p.request.get(api(`/api/reports/meter-sheet.pdf?property_id=2&month=2026-11&type=${type}&show_previous=${prev}`),{headers:{Cookie:cookie}});
  const buf=await res.body();
  const fs=await import('node:fs'); fs.writeFileSync('/tmp/_t.pdf',buf);
  const {execSync}=await import('node:child_process');
  let txt=''; try{txt=execSync('pdftotext -layout /tmp/_t.pdf - 2>/dev/null').toString();}catch(e){}
  return txt;
}
for(const t of ['electric','water','both']){
  const show=await getPdfText(t,1), hide=await getPdfText(t,0);
  const hasElec=t!=='water', hasWater=t!=='electric';
  const eOK=show.includes('电')&&hide.includes('电');
  const wOK=show.includes('吨')&&hide.includes('吨');
  ck(`PDF ${t} 样式统一`, (hasElec?show.includes('上期'):true) && (hasWater?show.includes('吨'):true), `显示版含上期=${show.includes('上期')} 含吨=${show.includes('吨')}`);
  ck(`PDF ${t} 上期/用量联动隐藏`, hide.split('上期').length-1<=2 && hide.split('用量').length-1<=1, `隐藏版上期数=${hide.split('上期').length-1} 用量数=${hide.split('用量').length-1}`);
}

// 租户姓名开关：默认不展示；show_tenant=1 才展示
const tenantOffPdf=await getPdfText('both',1);
const tenantOnRes=await p.request.get(api('/api/reports/meter-sheet.pdf?property_id=2&month=2026-11&type=both&show_previous=1&show_tenant=1'),{headers:{Cookie:cookie}});
const {execSync:exT}=await import('node:child_process'); const {writeFileSync:wfT}=await import('node:fs');
wfT('/tmp/_tt.pdf', await tenantOnRes.body());
let tenantOnPdf=''; try{tenantOnPdf=exT('pdftotext -layout /tmp/_tt.pdf - 2>/dev/null').toString();}catch(e){}
ck('抄表公示默认不展示租户姓名', !/租客[：:]/.test(tenantOffPdf), `默认含租客=${/租客[：:]/.test(tenantOffPdf)}`);
ck('抄表公示可开启展示租户姓名', /租客[：:]/.test(tenantOnPdf), `开启含租客=${/租客[：:]/.test(tenantOnPdf)}`);

// ===== 移动端 =====
const { page: m, errs: mErr } = await newSignedInPage({width:390,height:844});
await m.evaluate(()=>location.hash='#/meter'); await wait(m,1800);
const wide=await m.evaluate(()=>{const o=[];document.querySelectorAll('*').forEach(el=>{const r=el.getBoundingClientRect();if(r.right>window.innerWidth+1&&r.width>0)o.push(el.className);});return o;});
ck('移动端无元素溢出屏幕', wide.length===0, `溢出=${wide.length}`);
for(const [h,n] of [['#/','工作台'],['#/meter','抄表'],['#/bills','账单'],['#/rooms','房源']]){
  mErr.length=0; await m.evaluate(x=>location.hash=x,h); await wait(m);
  ck(`移动端 ${n}`, mErr.length===0, `错误=${mErr.length}`);
}

// ===== 本轮改造验证 =====
// 账单已被清空（按用户要求），临时创建一张待收账单用于快捷标记断言，验证后删除
let probeBillId=0;
const qProbeRooms=(await (await p.request.get(api('/api/rooms?property_id=2&filter=all'),{headers:{Cookie:cookie}})).json()).data||[];
if(qProbeRooms.length){
  const qp=await p.request.post(api('/api/bills'),{headers:{Cookie:cookie},data:{
    bill_type:'receivable', property_id:2, room_id:qProbeRooms[0].id,
    period_start:'2026-12-01', period_end:'2026-12-31', due_date:'2026-12-01',
    rent_amount:0, rent_discount:0, electricity_usage:0, electricity_price:0,
    water_usage:0, water_price:0, other_items:[], remark:'快捷标记探针', source:'manual'
  }});
  if(qp.ok) probeBillId=(await qp.json()).data?.id||0;
}
await p.evaluate(()=>location.hash='#/bills'); await wait(p,800);
// 进入账单默认选中「未收款」chip
const activeChip = await p.locator('.bills-toolbar .chip.active').first().innerText().catch(()=> '');
ck('账单默认选中未收款', activeChip.includes('未收款'), `当前=${activeChip}`);
// 账单默认排序为「房间排序」
const sortBtnTxt = await p.locator('.sort-btn:not(.batch-toggle)').first().innerText().catch(()=> '');
ck('账单默认房间排序', sortBtnTxt.includes('房间排序'), `当前=${sortBtnTxt}`);
// 多选按钮文案切换后不被挤到下一行：按钮组保持同一行、按钮有固定最小宽度
const multiBtn = p.locator('.batch-toggle').first();
const btnBefore = await multiBtn.boundingBox();
await multiBtn.click(); await wait(p,400);
const btnAfter = await multiBtn.boundingBox();
const batchTxt = await multiBtn.innerText();
ck('多选切换为退出多选且布局不换行', batchTxt.includes('退出多选') && btnBefore && btnAfter && Math.abs(btnBefore.y - btnAfter.y) < 4, `文案=${batchTxt} y前=${btnBefore?.y} y后=${btnAfter?.y}`);
// 普通账号在多选模式下也能看到批量删除按钮
ck('普通账号可见批量删除按钮', (await p.locator('.batch-bar .btn-del').count()) === 1);
await multiBtn.click(); await wait(p,300); // 退出多选，恢复
// 页面此前已在 #/bills，hash 不变不会重新加载列表；点「未收款」chip 触发列表刷新以加载探针
await p.locator('.chip:has-text("未收款")').first().click(); await wait(p,1000);
const quickCount=await p.locator('.bc-quick').count();
ck('账单卡片快捷标记按钮', quickCount>0, `按钮数=${quickCount}`);
// 快捷按钮只显示"标记已收/已付"，不再有"取消已收/已付"
const quickLabels = await p.locator('.bc-quick').allTextContents();
ck('列表快捷按钮无取消操作', quickLabels.length>0 && quickLabels.every(t=>/标记已[收付]/.test(t)), `样本=${quickLabels.slice(0,3).join(',')}`);
// 未收款：点击标记弹出二次确认，取消后状态不变
if(quickCount>0){
  await p.locator('.bc-quick').first().click(); await wait(p,500);
  const confirmText=await p.locator('body').innerText();
  ck('快捷标记弹出二次确认', /自动生成一条收支流水/.test(confirmText) && /确定将/.test(confirmText));
  await p.locator('button:has-text("取消"):visible').last().click(); await wait(p,500);
  ck('取消确认后未改动账单', (await p.locator('.bc-quick').count())>0);
}
// 已收款筛选下不应出现任何快捷按钮（取消必须进详情）
await p.locator('.chip:has-text("已收款")').first().click(); await wait(p,1000);
ck('已收账单列表无快捷按钮', (await p.locator('.bc-quick').count())===0, `按钮数=${await p.locator('.bc-quick').count()}`);
// 清理快捷标记探针账单，保持生产账号账单为空
if(probeBillId) await p.request.delete(api(`/api/bills/${probeBillId}`),{headers:{Cookie:cookie}});

await p.evaluate(()=>location.hash='#/rooms'); await wait(p,1200);
let roomText=await p.locator('body').innerText();
if(!/退租结算|认租登记/.test(roomText)){ await wait(p,1800); roomText=await p.locator('body').innerText(); }
ck('房源页即将到期筛选项', roomText.includes('即将到期'));
ck('房源页退租/认租操作', /退租结算|认租登记/.test(roomText));
const stayRoom=(await (await p.request.get(api('/api/rooms?property_id=2&filter=all'),{headers:{Cookie:cookie}})).json()).data?.[0];
if(stayRoom){
  const oldStart=stayRoom.contract_start||'';
  const back=new Date(); back.setMonth(back.getMonth()-8);
  const testStart=`${back.getFullYear()}-${String(back.getMonth()+1).padStart(2,'0')}-01`;
  const upStay=await p.request.put(api(`/api/rooms/${stayRoom.id}`),{headers:{Cookie:cookie},data:{contract_start:testStart}});
  await p.reload({waitUntil:'domcontentloaded'});
  await p.evaluate(()=>location.hash='#/rooms'); await wait(p,1500);
  const stayText=await p.locator('body').innerText();
  ck('房源页入住时长标签', /入住\d+天|入住\d+个月|入住\d+年/.test(stayText), `${(stayText.match(/入住\d+[^\s]{0,6}/)||[])[0]||'无'} 更新=${upStay.status()}`);
  await p.request.put(api(`/api/rooms/${stayRoom.id}`),{headers:{Cookie:cookie},data:{contract_start:oldStart}});
} else ck('房源页入住时长标签', false, '无房间可测');
await p.evaluate(()=>location.hash='#/rooms?expiring=1'); await wait(p,1200);
ck('即将到期筛选自动选中', (await p.locator('.expiring-banner').count())>0);
await p.evaluate(()=>location.hash='#/rooms'); await wait(p,800);

await p.evaluate(()=>location.hash='#/'); await wait(p,1000);
ck('首页净利润卡片默认显示', (await p.locator('.profit-card').count())>0);
const npOff=await p.request.put(api('/api/settings/net-profit'),{headers:{Cookie:cookie},data:{show:false}});
ck('净利润开关接口可用', npOff.status()===200 && (await npOff.json()).data?.showNetProfit===false);
await p.request.put(api('/api/settings/net-profit'),{headers:{Cookie:cookie},data:{show:true}});

const delTry=await p.request.post(api('/api/bills/batch-delete'),{headers:{Cookie:cookie},data:{ids:[999999]}});
ck('普通账号可使用批量删除', delTry.status()===200);

const anyRoom=(await (await p.request.get(api('/api/rooms?property_id=2'),{headers:{Cookie:cookie}})).json()).data?.[0];
if(anyRoom){
  const badPeriod=await p.request.post(api(`/api/rooms/${anyRoom.id}/checkout`),{headers:{Cookie:cookie},data:{period_start:'bad'}});
  ck('退租结算接口可用且校验参数', badPeriod.status()===400);
}

const ar=await p.request.post(api('/api/auth/login'),{data:{username:'admin',password:'admin'}});
const adminCookie=cookieFrom(ar);
if(ar.status()===200){
  const ul=await (await p.request.get(api('/api/admin/users'),{headers:{Cookie:adminCookie}})).json();
  const helloUser=(ul.data||[]).find(u=>u.username==='hello');
  ck('内置admin为超级管理员', !!helloUser && (ul.data||[]).some(u=>u.role==='superadmin'));
  if(helloUser){
    const imp=await p.request.post(api(`/api/admin/users/${helloUser.id}/impersonate`),{headers:{Cookie:adminCookie},data:{read_only:false}});
    const impOk=imp.status()===200;
    const impData=impOk?(await imp.json()).data:null;
    ck('超级管理员可切换身份', impOk && impData?.user?.impersonating===true && impData?.user?.id===helloUser.id);
    if(impOk){
      const impCk=cookieFrom(imp);
      const me=await (await p.request.get(api('/api/auth/me'),{headers:{Cookie:impCk}})).json();
      ck('模拟身份下业务账号正确', me.data?.id===helloUser.id && me.data?.realRole==='superadmin', `id=${me.data?.id}`);
      const stop=await p.request.post(api('/api/admin/stop-impersonate'),{headers:{Cookie:impCk}});
      ck('一键切回管理员', stop.status()===200 && (await stop.json()).data?.user?.role==='superadmin');
    }
  }
} else ck('内置admin为超级管理员', false, 'admin 登录失败');

// ===== 本轮新需求验证（四个需求）=====
// 身份模拟测试后登录态被切回 admin，这里重置为 hello 普通账号，避免数据串号
const reLogin=await p.request.post(api('/api/auth/login'),{data:{username:'hello',password:'55555'}});
const reToken=(await reLogin.json()).data?.token;
await p.evaluate(t=>{localStorage.setItem('rb_token',t);localStorage.setItem('rb_user',JSON.stringify({id:2,username:'hello',role:'user'}));localStorage.setItem('rb_property','2');},reToken);
await p.reload({waitUntil:'domcontentloaded'}); await wait(p,600);

// 需求②：首页生成账单支持批量/单个两种模式
await p.evaluate(()=>location.hash='#/bills/generate'); await wait(p,1200);
const genText=await p.locator('body').innerText();
ck('生成账单有批量/单个模式切换', /批量生成/.test(genText) && /单个生成/.test(genText));
// 切到单个生成进入 BillNew
await p.locator('button:has-text("单个生成")').first().click(); await wait(p,400);
const genText2=await p.locator('body').innerText();
ck('单个生成入口可用', /单个生成/.test(genText2) && /进入单个生成/.test(genText2));

// 本轮：批量生成水费来源（批次选项 + 近一个月说明）
await p.evaluate(()=>location.hash='#/bills/generate'); await wait(p,900);
// 切回批量（上一步点过单个）
const batchBtn=p.locator('.seg-big button:has-text("批量生成")').first();
if(await batchBtn.count()){ await batchBtn.click(); await wait(p,500); }
const wsText=await p.locator('body').innerText();
ck('批量水费来源批次选项', /批次水费来源/.test(wsText) && /近一个月/.test(wsText), `命中=${/批次水费来源/.test(wsText)}`);
// 房间详情的未结算水表带 is_recent 标记（前端据此设默认）
const wsRoom = await (await p.request.get(api('/api/rooms/1'),{headers:{Cookie:cookie}})).json();
const uw = wsRoom.data?.unused_water_reading;
ck('房间详情水表含近一月标记(is_recent)', uw == null || typeof uw.is_recent === 'boolean',
  uw ? `is_recent=${uw.is_recent} 抄录=${uw.reading_date}` : '无未结算水表');
const lw = wsRoom.data?.latest_water;
ck('房间详情带出最新水表读数', lw == null || (typeof lw.current_reading === 'number' && !!lw.reading_date),
  lw ? `最新水表=${lw.current_reading} 抄录=${lw.reading_date}` : '无历史水表');
// 单个生成页水费来源下拉选项含「不使用水费」与「手动填写」（需展开下拉）
await p.evaluate(()=>location.hash='#/bills/new?property_id=2&room_id=1'); await wait(p,1400);
// Select 组件的 title 只渲染在展开面板头部，trigger 无 title 属性；用 label 定位其所在的 field
const wsTrigger=p.locator('.field').filter({hasText:'水费来源'}).locator('.cselect-trigger').first();
let waterOptsTxt='';
if(await wsTrigger.count()){
  await wsTrigger.click(); await wait(p,300);
  waterOptsTxt=(await p.locator('.cselect-panel .cselect-opt-text').allInnerTexts()).join('|');
  await p.locator('.cselect-cancel').first().click().catch(()=>{});
}
ck('单个生成水费来源选项完整', /不使用水费/.test(waterOptsTxt) && /手动填写/.test(waterOptsTxt) && !/非近/.test(waterOptsTxt), `选项=${waterOptsTxt}`);

// 需求③：抄表公示图片导出（与PDF同HTML渲染）
const imgRes=await p.request.get(api('/api/reports/meter-sheet.image?property_id=2&month=2026-11&type=electric&show_previous=1'),{headers:{Cookie:cookie}});
const imgBuf=Buffer.from(await imgRes.body());
ck('抄表公示图片导出', imgRes.status()===200 && (imgBuf.slice(0,4).toString('hex')==='89504e47'||imgBuf.slice(0,2).toString()==='PK'), `状态=${imgRes.status()} 头=${imgBuf.slice(0,4).toString('hex')}`);
// 图片高度自适应：宽度仍为 A4(约1241px@150dpi)，但高度小于整页 A4(约1754px)，底部空白已裁剪
if(imgBuf.slice(0,4).toString('hex')==='89504e47'){
  const {writeFileSync:wfImg}=await import('node:fs'); const {execSync:exImg}=await import('node:child_process');
  wfImg('/tmp/_meter_img.png', imgBuf);
  const dims=exImg("python3.11 -c \"from PIL import Image;im=Image.open('/tmp/_meter_img.png');print(im.size[0],im.size[1])\"").toString().trim().split(' ').map(Number);
  ck('图片宽度A4且高度自适应', dims[0]>=1200 && dims[0]<=1300 && dims[1]<1754, `尺寸=${dims[0]}x${dims[1]}`);
  // 底部留白约一个房间卡片高度（>=90px），不再只有薄薄一条
  const tail=exImg(`python3.11 -c 'from PIL import Image; im=Image.open("/tmp/_meter_img.png").convert("RGB"); w,h=im.size; px=im.load(); print(h-1-max(y for y in range(h) if any(min(px[x,y])<245 for x in range(w))))'`).toString().trim();
  ck('图片底部留白约一个房间高度', Number(tail)>=90, `底部留白=${tail}px`);
}
// 导出页：默认图片、图片在左PDF在右、租户姓名默认不展示、文案已改名
await p.evaluate(()=>location.hash='#/meter-sheet'); await wait(p,900);
const sheetBody=await p.locator('body').innerText();
const fmtBtns=await p.locator('.field').filter({hasText:'导出格式'}).locator('.seg-big button').allInnerTexts();
const tenantBtns=await p.locator('.field').filter({hasText:'租户姓名'}).locator('.seg-big button').allInnerTexts();
const prevBtns=await p.locator('.field').filter({hasText:'上期读数'}).locator('.seg-big button').allInnerTexts();
const activeFmt=await p.locator('.field').filter({hasText:'导出格式'}).locator('.seg-big button.active').first().innerText().catch(()=> '');
const activeTenant=await p.locator('.field').filter({hasText:'租户姓名'}).locator('.seg-big button.active').first().innerText().catch(()=> '');
const activePrev=await p.locator('.field').filter({hasText:'上期读数'}).locator('.seg-big button.active').first().innerText().catch(()=> '');
ck('导出页默认图片且图片在左', fmtBtns.join('|')==='图片|PDF' && activeFmt==='图片', `顺序=${fmtBtns.join('|')} 默认=${activeFmt}`);
ck('租户姓名默认不展示', tenantBtns.join('|')==='不展示|展示姓名' && activeTenant==='不展示', `默认=${activeTenant}`);
ck('上期读数默认不显示且不显示在左', prevBtns.join('|')==='不显示上期|显示上期' && activePrev==='不显示上期', `顺序=${prevBtns.join('|')} 默认=${activePrev}`);
ck('抄表公示文案已改名', sheetBody.includes('抄表公示导出') && !sheetBody.includes('抄表公示 PDF'), `含新文案=${sheetBody.includes('抄表公示导出')}`);
// 四个字段下方的提示改为问号弹出；展开前正文里不含这些长提示
const tipQs = await p.locator('.tip-q').count();
ck('导出页四个问号提示按钮', tipQs === 4, `问号数=${tipQs}`);
const bodyBeforeTip = await p.locator('body').innerText();
ck('问号提示默认收起', !bodyBeforeTip.includes('在同一页按') && !bodyBeforeTip.includes('保护租客隐私'), `仍含长提示=${bodyBeforeTip.includes('保护租客隐私')}`);
// 点导出内容问号 → 弹出提示；再点一次 → 收起
await p.locator('.field').filter({hasText:'导出内容'}).locator('.tip-q').first().click(); await wait(p,200);
const tipTxt = await p.locator('.tip-pop').first().innerText().catch(()=> '');
ck('点问号弹出对应提示文字', tipTxt.includes('电水合并') && tipTxt.includes('房间号'), `提示=${tipTxt}`);
await p.locator('.field').filter({hasText:'导出内容'}).locator('.tip-q').first().click(); await wait(p,200);
ck('再点问号收起提示', (await p.locator('.tip-pop').count()) === 0);

// 需求①：房源退租弹窗采用生成账单样式（费用卡片 + 其他费用 + 预估）
await p.evaluate(()=>location.hash='#/rooms'); await wait(p,800);
await p.reload({waitUntil:'domcontentloaded'});
await p.evaluate(()=>location.hash='#/rooms');
let coBtn=0;
for(let i=0;i<4;i++){ await wait(p,900); coBtn=await p.locator('.act-btn:has-text("退租结算")').count(); if(coBtn>0) break; }
if(coBtn>0){
  await p.locator('.act-btn:has-text("退租结算")').first().click(); await wait(p,500);
  const coText=await p.locator('body').innerText();
  ck('退租弹窗含生成账单样式', /标准房租/.test(coText) && /其他费用/.test(coText) && /结算账单预估/.test(coText) && /电价/.test(coText));
  await p.keyboard.press('Escape');
} else ck('退租弹窗含生成账单样式', false, '无在租房间按钮');

// 需求④：手动生成账单不回填房间单价（手填模式电价为0，不从房间带出）
const r4rooms=(await (await p.request.get(api('/api/rooms?property_id=2&filter=all'),{headers:{Cookie:cookie}})).json()).data||[];
const r4room=r4rooms[0];
if(r4room){
  const probe=await p.request.post(api('/api/bills'),{headers:{Cookie:cookie},data:{
    bill_type:'receivable', property_id:2, room_id:r4room.id,
    period_start:'2026-12-01', period_end:'2026-12-31', due_date:'2026-12-01',
    rent_amount:0, rent_discount:0, electricity_usage:0, electricity_price:0,
    water_usage:0, water_price:0, other_items:[], remark:'单价回填探针', source:'manual'
  }});
  const probeData=probe.ok?(await probe.json()).data:null;
  ck('生成账单不回填房间单价', probe.ok && Number(probeData?.electricity_price)===0 && Number(probeData?.water_price)===0, `电价=${probeData?.electricity_price} 水价=${probeData?.water_price}`);
  if(probe.ok) await p.request.delete(api(`/api/bills/${probeData.id}`),{headers:{Cookie:cookie}});
}

// ===== 本轮 5 项需求验证 =====
// ① 房间详情区分「自身显式单价」与「兜底单价」：hello 房间 own_* 为 null，编辑表单应留空
const d1 = (await (await p.request.get(api('/api/rooms/1'), { headers: { Cookie: cookie } })).json()).data;
ck('房间自身单价为空(跟随公寓)', d1?.room?.own_electricity_price == null && d1?.room?.own_water_price == null
  && Number(d1?.room?.electricity_price) === 1.2 && Number(d1?.room?.water_price) === 7,
  `own电=${d1?.room?.own_electricity_price} own水=${d1?.room?.own_water_price} 电=${d1?.room?.electricity_price} 水=${d1?.room?.water_price}`);
await p.evaluate(()=>location.hash='#/rooms/1'); await p.reload({waitUntil:'domcontentloaded'}); await wait(p,800);
await p.evaluate(()=>location.hash='#/rooms/1'); await wait(p,1000);
const editBtn = p.locator('button:has-text("编辑")').first();
if(await editBtn.count()){ await editBtn.click(); await wait(p,600); }
// 电价框是弹窗内占位含「电价」的数字框，按占位符关键字精确定位，不依赖序号
const elecInput = p.locator('.sheet input[type=number][placeholder*="电价"]').first();
try { await elecInput.waitFor({ state: 'attached', timeout: 3000 }); } catch (e) { /* 超时按实际值判定 */ }
const epVal = await elecInput.inputValue().catch(()=>null);
ck('编辑房间不携带公寓默认单价', epVal === '', `电价输入框=${epVal}`);
await p.keyboard.press('Escape');

// ③ 统一抄表：水表自动带出上次读数 + 上期抄录日期；电价已不在抄表环节录入
await p.evaluate(()=>location.hash='#/meter'); await wait(p,1600);
let uniTxt = await p.locator('body').innerText();
if(!/抄录/.test(uniTxt)){ await wait(p,1200); uniTxt = await p.locator('body').innerText(); }
ck('统一抄表水表带出上期读数与抄录日期', /上期\s*[\d.]+\s*吨（\d{4}-\d{2}-\d{2}\s*抄录）/.test(uniTxt));
ck('统一抄表电表带出上期抄录日期', /上期\s*[\d.]+\s*度（\d{4}-\d{2}-\d{2}\s*抄录）/.test(uniTxt));
ck('抄表页说明首次抄表底数逻辑', uniTxt.includes('首次抄表') && uniTxt.includes('入住底数'));
const elecPriceInputs = await p.locator('.uni-row input[placeholder="留空跟随优先级"], .uni-row input[placeholder="留空跟随房间"]').count();
ck('抄表页不再录入电价', elecPriceInputs === 0 && uniTxt.includes('单价在生成账单时'), `电价输入框=${elecPriceInputs}`);

// 抄表页独立公寓选择器：默认选中第一个公寓、不含「全部公寓」、切换可加载对应房间
const scopeSelectTxt = await p.locator('.scope-select').first().innerText().catch(()=> '');
ck('抄表页显示公寓选择器', scopeSelectTxt.includes('富鑫公寓'), `选择=${scopeSelectTxt}`);
await p.locator('.scope-select .cselect-trigger').first().click(); await wait(p,300);
const scopeOpts = await p.locator('.cselect-panel .cselect-opt-text').allInnerTexts();
ck('抄表公寓选择器不含「全部公寓」', !scopeOpts.some(x=>x.includes('全部公寓')), `选项=${scopeOpts.join('|')}`);
await p.locator('.cselect-cancel').first().click(); await wait(p,200);

// 单房抄表：水电都抄 / 只抄电 / 只抄水，按模式只提交对应记录（POST 拦截，不写入数据库）
await p.locator('.seg-big button').filter({hasText:'单房抄表'}).first().click(); await wait(p,700);
const modeButtons = () => p.locator('.field').filter({hasText:'抄表内容'}).locator('.seg-big button');
const modeLabels = await modeButtons().allInnerTexts();
ck('单房抄表提供三种模式', modeLabels.join('|') === '水电都抄|只抄电|只抄水', `模式=${modeLabels.join('|')}`);
const roomPickTrigger = p.locator('.field').filter({hasText:'选择房间'}).locator('.cselect-trigger').first();
if (await roomPickTrigger.count()) {
  await roomPickTrigger.click(); await wait(p,250);
  const roomOpt = p.locator('.cselect-panel .cselect-opt').first();
  if (await roomOpt.count()) await roomOpt.click();
  await wait(p,900);
}
ck('单房抄表选中房间后展示水电录入', (await p.locator('input[placeholder="输入电表读数"]').count()) === 1 && (await p.locator('input[placeholder="输入水表读数"]').count()) === 1);
const prevTexts = await p.locator('.single-cell .uc-prev').allInnerTexts();
ck('单房本期读数上方显示上期与抄录时间',
  prevTexts.some(x=>x.includes('上期') && x.includes('度') && x.includes('抄录')) && prevTexts.some(x=>x.includes('上期') && x.includes('吨') && x.includes('抄录')),
  `提示=${prevTexts.join(' | ')}`);
const miLabels = await p.locator('.meter-info .mi-item span').allInnerTexts();
ck('单房抄表内容卡片只展示租客/标准房租/参考单价',
  miLabels.length === 3 && miLabels.includes('租客') && miLabels.includes('标准房租') && miLabels.includes('参考单价') && !miLabels.some(x=>x.includes('上期') || x.includes('上次') || x.includes('电价')),
  `卡片=${miLabels.join('|')}`);
const posts = { electric: [], water: [] };
const elecRoute = '**/api/rooms/*/readings';
const waterRoute = '**/api/rooms/*/water-readings';
await p.route(elecRoute, async route => {
  if (route.request().method() !== 'POST') return route.continue();
  const body = route.request().postDataJSON();
  posts.electric.push(body);
  await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ ok:true, data:{ id: 990001, current_reading: body.current_reading, usage: 1 } }) });
});
await p.route(waterRoute, async route => {
  if (route.request().method() !== 'POST') return route.continue();
  const body = route.request().postDataJSON();
  posts.water.push(body);
  await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ ok:true, data:{ id: 990002, current_reading: body.current_reading, usage: 1 } }) });
});
const setSingleMode = async (label) => { await modeButtons().filter({hasText:label}).first().click(); await wait(p,250); };
const nextReading = async (label) => {
  const unit = label === '水表上期' ? '吨' : '度';
  const prevTxt = await p.locator('.single-cell .uc-prev').filter({hasText:unit}).first().innerText().catch(()=> '');
  const m = prevTxt.match(new RegExp('上期\\s*([\\d.]+)'));
  return m ? Number(m[1]) + 1 : 1;
};
// 单房：本期 < 上期时立即拦截，且不允许保存
await setSingleMode('水电都抄');
await p.locator('input[placeholder="输入电表读数"]').fill('0');
await p.locator('input[placeholder="输入水表读数"]').fill('0');
const singleNegTxt = await p.locator('body').innerText();
ck('单房拒绝本期小于上期',
  singleNegTxt.includes('本期读数必须大于等于上期') && await p.locator('button').filter({hasText:'保存水电读数'}).first().isDisabled() && posts.electric.length === 0 && posts.water.length === 0);
await p.locator('input[placeholder="输入电表读数"]').fill('');
await p.locator('input[placeholder="输入水表读数"]').fill('');
posts.electric.length = 0; posts.water.length = 0;
await setSingleMode('只抄水');
ck('只抄水隐藏电表输入', (await p.locator('input[placeholder="输入电表读数"]').count()) === 0 && (await p.locator('input[placeholder="输入水表读数"]').count()) === 1);
await p.locator('input[placeholder="输入水表读数"]').fill(String(await nextReading('水表上期')));
await p.locator('button').filter({hasText:'保存水表读数'}).first().click(); await wait(p,900);
ck('只抄水仅提交水表记录', posts.electric.length === 0 && posts.water.length === 1 && Number(posts.water[0]?.current_reading) > 0, `电=${posts.electric.length} 水=${posts.water.length}`);
posts.electric.length = 0; posts.water.length = 0;
await setSingleMode('只抄电');
ck('只抄电隐藏水表输入', (await p.locator('input[placeholder="输入电表读数"]').count()) === 1 && (await p.locator('input[placeholder="输入水表读数"]').count()) === 0);
const elecNext = await nextReading('电表上期');
await p.locator('input[placeholder="输入电表读数"]').fill(String(elecNext));
await wait(p,200);
const singleUsageTxt = await p.locator('.single-cell .uc-usage').first().innerText().catch(()=> '');
ck('单房输入本期后自动计算用量', singleUsageTxt.includes('用量') && singleUsageTxt.includes('度'), `用量文案=${singleUsageTxt}`);
await p.locator('button').filter({hasText:'保存电表读数'}).first().click(); await wait(p,900);
ck('只抄电仅提交电表记录', posts.electric.length === 1 && posts.water.length === 0 && Number(posts.electric[0]?.current_reading) > 0, `电=${posts.electric.length} 水=${posts.water.length}`);
posts.electric.length = 0; posts.water.length = 0;
await setSingleMode('水电都抄');
await p.locator('input[placeholder="输入电表读数"]').fill(String(await nextReading('电表上期')));
await p.locator('input[placeholder="输入水表读数"]').fill(String(await nextReading('水表上期')));
await p.locator('button').filter({hasText:'保存水电读数'}).first().click(); await wait(p,900);
ck('水电都抄同时提交两条记录', posts.electric.length === 1 && posts.water.length === 1, `电=${posts.electric.length} 水=${posts.water.length}`);
await p.unroute(elecRoute); await p.unroute(waterRoute);

// 统一抄表 / 批量电表 / 批量水表：本期小于上期一律判定异常
await p.locator('.seg-big button').filter({hasText:'统一抄表'}).first().click(); await wait(p,700);
const uniBadRow = p.locator('.uni-row').filter({hasText:'上期'}).first();
if (await uniBadRow.count()) await uniBadRow.locator('input').first().fill('0');
await wait(p,300);
const uniNegTxt = await p.locator('body').innerText();
ck('统一抄表拒绝本期小于上期',
  uniNegTxt.includes('读数异常（本期小于上期）') && await p.locator('button').filter({hasText:'确认保存'}).first().isDisabled());
await p.locator('button').filter({hasText:'刷新上期读数'}).first().click(); await wait(p,1800);

const room1ForNo = await (await p.request.get(api('/api/rooms/1'), {headers:{Cookie:cookie}})).json();
const roomNo = String(room1ForNo.data?.room?.room_no || '');
await p.locator('.seg-big button').filter({hasText:'批量电表'}).first().click(); await wait(p,500);
await p.locator('textarea').first().fill(`${roomNo}:0`);
await p.locator('button').filter({hasText:'解析并生成待确认列表'}).first().click(); await wait(p,500);
const batchNegTxt = await p.locator('body').innerText();
ck('批量电表拒绝本期小于上期', /异常\s*1\s*条/.test(batchNegTxt) && batchNegTxt.includes('小于上期'), `房号=${roomNo}`);

await p.locator('.seg-big button').filter({hasText:'水表抄表'}).first().click(); await wait(p,500);
await p.locator('button').filter({hasText:'带出上期读数'}).first().click(); await wait(p,900);
await p.locator('textarea').first().fill(`${roomNo}:0`);
await p.locator('button').filter({hasText:'解析并生成待确认列表'}).first().click(); await wait(p,700);
const waterNegTxt = await p.locator('body').innerText();
ck('批量水表拒绝本期小于上期', /异常\s*1\s*条/.test(waterNegTxt) && waterNegTxt.includes('小于上期'), `房号=${roomNo}`);
const badWaterRes = await p.request.post(api('/api/rooms/1/water-readings'), {headers:{Cookie:cookie}, data:{current_reading:0}});
ck('后端拒绝水表本期小于上期', badWaterRes.status()===400, `状态=${badWaterRes.status()}`);

// ② 说明文字
await p.evaluate(()=>location.hash='#/record'); await wait(p,600);
ck('记账流水含说明文字', (await p.locator('body').innerText()).includes('实际发生的现金收支'));
await p.evaluate(()=>location.hash='#/bills/new'); await wait(p,600);
await p.locator('.seg-big button:has-text("付款账单")').first().click(); await wait(p,300);
ck('付款账单含说明文字', (await p.locator('body').innerText()).includes('对外支付的款项'));

// ===== 电价移到出账环节：单个可编辑 / 批次可设 / 房间详情金额回填 =====
// 单个生成：关联抄表时电价输入框可编辑
await p.evaluate(()=>location.hash='#/bills/new?property_id=2&room_id=1'); await wait(p,1400);
const readingPriceInput = p.locator('input[placeholder="0.00"]').first();
const rpCount = await readingPriceInput.count();
let rpEditable = false;
if (rpCount) {
  const ro = await readingPriceInput.getAttribute('readonly');
  rpEditable = ro == null;
}
ck('单个生成电价可编辑', rpCount > 0 && rpEditable, `电价输入=${rpCount} 只读=${!rpEditable}`);
// 批量生成：批次电价 + 逐房间电价输入
await p.evaluate(()=>location.hash='#/bills/generate'); await wait(p,1000);
const batchBtn2 = p.locator('.seg-big button:has-text("批量生成")').first();
if (await batchBtn2.count()) { await batchBtn2.click(); await wait(p,400); }
const genTxt3 = await p.locator('body').innerText();
const batchPriceInput = await p.locator('input[placeholder="留空按抄表参考价"]').count();
ck('批量生成含批次电价设置', genTxt3.includes('批次电价') && batchPriceInput > 0, `文案=${genTxt3.includes('批次电价')} 输入框=${batchPriceInput}`);
// 逐房间：展开第一个房间后出现电价输入
const firstOv = p.locator('.ov-head').first();
if (await firstOv.count()) { await firstOv.click(); await wait(p,300); }
ck('批量生成含单房间电价覆盖', (await p.locator('.ov-body input[placeholder="跟随批次"]').count()) > 0);
// 批量生成后改为弹窗提示去账单列表查看，页面不再列出结果明细
const genRoute = '**/api/bills/generate*';
await p.route(genRoute, r => r.fulfill({ status:200, contentType:'application/json', body: JSON.stringify({ ok:true, data:{ created:[{id:990111,full_name:'模拟101',total_amount_cents:1000,has_electricity:false,has_water:false}], skipped:[] } }) }));
await p.locator('button:has-text("一键批量生成账单")').first().click(); await wait(p,700);
const genDialogTxt = await p.locator('.confirm-box').innerText().catch(()=> '');
ck('批量生成弹窗提示去账单列表', genDialogTxt.includes('生成完成') && genDialogTxt.includes('去账单列表查看') && genDialogTxt.includes('1 张账单'), `弹窗=${genDialogTxt.replace(/\n/g,' ').slice(0,80)}`);
ck('批量生成后页面不再列出结果明细', (await p.locator('.mini-bill').count())===0);
// 关闭弹窗（留在此页），恢复路由
await p.locator('.confirm-box button:has-text("留在此页")').click(); await wait(p,300);
await p.unroute(genRoute);
// 房间详情：抄表记录金额带 billed/effective_price 语义（已出账回填、未出账估算）
const rdRoom = await (await p.request.get(api('/api/rooms/1'), { headers: { Cookie: cookie } })).json();
const readings = (rdRoom.data && rdRoom.data.readings) || [];
const shapeOk = readings.length === 0 || readings.every(r => typeof r.billed === 'boolean' && typeof r.effective_price === 'number');
ck('房间详情金额含回填/估算标记', shapeOk, `记录数=${readings.length} 样本=${readings.length ? JSON.stringify({billed:readings[0].billed, price:readings[0].effective_price, amount:readings[0].amount_cents}) : 'n/a'}`);

// 备份导出：结构与表齐全
const bakRes = await p.request.get(api('/api/backup/export'), { headers: { Cookie: cookie } });
const bakBody = await bakRes.json().catch(()=>null);
const bakData = bakBody && bakBody.data;
const bakTables = ['rentbill_properties','rentbill_rooms','rentbill_meter_readings','rentbill_water_readings','rentbill_bills','rentbill_bill_items','rentbill_transactions','rentbill_settings'];
ck('全量备份导出结构正确', bakRes.ok() && bakBody && bakBody.format==='rentbill-backup' && bakBody.version===1 && bakTables.every(t=>Array.isArray(bakData && bakData[t])), `format=${bakBody && bakBody.format} 表数=${bakData ? Object.keys(bakData).length : 0}`);
ck('备份不含生成列 dedup_key', !!(bakData && bakData.rentbill_bills && bakData.rentbill_bills.every(r=>!('dedup_key' in r))));
// 恢复接口拒绝非法备份（不会改动数据）
const badRestore = await p.request.post(api('/api/backup/restore'), { headers: { Cookie: cookie }, data: { backup: { format: 'invalid', data: {} } } });
ck('恢复接口拒绝非法备份格式', badRestore.status()===400, `状态=${badRestore.status()}`);
// 唯一约束：重复创建同房间同账期收款账单返回 409 且不新增数据
const allBills = (await (await p.request.get(api('/api/bills?status=all'), { headers: { Cookie: cookie } })).json()).data;
const billList = Array.isArray(allBills) ? allBills : (allBills.list || []);
const sampleBill = billList.find(b=>b.bill_type==='receivable' && b.room_id && b.period_start && b.property_id);
if (sampleBill) {
  const dupRes = await p.request.post(api('/api/bills'), { headers: { Cookie: cookie }, data: {
    property_id: sampleBill.property_id, room_id: sampleBill.room_id, bill_type: 'receivable',
    period_start: sampleBill.period_start, period_end: sampleBill.period_end || sampleBill.period_start,
    due_date: sampleBill.due_date || sampleBill.period_start, rent_amount: 100,
  } });
  const dupBody = await dupRes.json().catch(()=>null);
  ck('同房间同账期收款账单唯一约束拦截', dupRes.status()===409 && dupBody && dupBody.code==='BILL_DUPLICATE', `状态=${dupRes.status()} code=${dupBody && dupBody.code}`);
} else {
  ck('同房间同账期收款账单唯一约束拦截（无样本跳过）', true, '无收款账单样本');
}

console.log(`\n===== 结果: ${pass} 通过 / ${fail} 失败 =====`);
await browser.close();
process.exit(fail?1:0);
