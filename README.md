# RentBill · 公寓账单管理系统

移动端优先（电脑端居中预览）的「房东 / 公寓账单管理系统」：管理公寓与房间、录入电表/水表抄表、生成租金/电费/水费账单、导出 Excel、生成可分享的账单卡片图片与抄表公示（图片 / PDF）。内置多账号权限与超级管理员身份模拟，每个账号的房源与账单数据完全隔离。

- 技术栈：**Node.js 22 + Express 4（ESM）** ｜ **Vue 3 + Vite + vue-router（hash 路由，无 UI 库）** ｜ 默认 **SQLite**（`better-sqlite3`），`.env` 一处切换 **MySQL 8.4**（`mysql2`）
- Excel：`xlsx`（SheetJS） ｜ 账单 PNG：`html2canvas` ｜ 批量 PNG 打包：`jszip` ｜ 抄表公示 PDF/图片：`WeasyPrint`（`server/src/scripts/html2pdf.py` / `html2image.py`）
- 数据表前缀：所有表均以 **`rentbill_`** 开头（共 9 张表）
- 数据一致性：核心多步写操作统一用 `db.withTransaction()` 事务包裹（双库适配）；`rentbill_bills` 通过生成列 `dedup_key` + 唯一索引保证「同账号 + 房间 + 账期」仅一张收款账单；支持全量 JSON 备份导出与一键恢复
- 默认端口：**3200**

---

## 1. 默认账号

| 账号 | 密码 | 角色 | 说明 |
| --- | --- | --- | --- |
| `admin` | `admin` | 超级管理员 | 首次启动自动创建；可进入「我的 → 账号管理」管理账号与注册开关，并可「切换身份 / 只读查看」任意账号；自身有独立账本 |
| `hello` | `55555` | 普通账号 | 首次启动自动创建；`node scripts/seed.js` 会把演示数据写入该账号 |

- 账号创建逻辑在 `server/src/users.js`，`.env` 中的 `ADMIN_USERNAME/ADMIN_PASSWORD`、`AUTH_USERNAME/AUTH_PASSWORD` **仅首次初始化时生效**。
- 管理员可在「账号管理」里重置密码、切换角色、删除账号、开启/关闭「开放新用户注册」（存 `rentbill_settings` 的 `allow_register`，`user_id=0`）。
- 登录安全：密码 scrypt + 随机盐哈希；HMAC-SHA256 签名 Token（Bearer 头 + HttpOnly Cookie `rb_token`，默认 7 天）；每次请求回查账号是否存在及 `cred_version`（删号 / 重置密码后旧 Token 立即失效）；防爆破：单 IP 10 分钟输错 5 次锁定 15 分钟 + 全站 10 分钟 20 次锁定 15 分钟。

---

## 2. 项目结构

```
rentbill/
├── credictl.sh                  # 服务控制：start|stop|restart|status|build|seed|logs
├── .gitignore
├── README.md
├── sql/
│   ├── schema.sqlite.sql        # SQLite 建表脚本（8 张表 + 9 个索引）
│   ├── schema.mysql.sql         # MySQL 8.4 建表脚本（同上，表前缀 rentbill_）
│   └── demo-data.json           # hello 账号演示数据导出（便于核对/迁移）
├── server/
│   ├── package.json
│   ├── .env.example             # 环境变量模板（.env 不入库，请自行复制修改）
│   ├── assets/placeholder-qr.png# 占位收款码（通过 /assets/placeholder-qr.png 提供）
│   ├── data/                    # SQLite 文件、日志（git 忽略；收款码已入库不再落盘）
│   ├── scripts/seed.js          # 演示种子数据（可重复执行；--reset 重置）
│   └── src/
│       ├── db.js                # SQLite / MySQL 双驱动适配 + 建表 DDL + 幂等补列/补索引 + withTransaction 事务封装 + 账单去重唯一索引
│       ├── auth.js              # scrypt 密码、HMAC Token、防爆破、requireAuth/requireAdmin/requireSuperAdmin/writeGuard
│       ├── users.js             # 账号初始化、管理员 CRUD、注册开关、改密
│       ├── service.js           # 核心业务：公寓/房间/电水抄表/账单/流水/工作台/抄表公示/导出数据
│       ├── backup.js            # 全量 JSON 备份导出与事务恢复（重新分配 id 并映射外键）
│       ├── excel.js             # Excel 生成（账单明细 / 抄表清单）
│       ├── pdf.js               # 抄表公示 HTML 渲染 + PDF/图片导出
│       ├── scripts/html2pdf.py  # WeasyPrint HTML → PDF
│       ├── scripts/html2image.py# HTML → 图片（底部留白裁剪 / 多页打包 ZIP）
│       └── index.js             # Express 入口：全部路由、收款码 DataURL 校验入库、静态托管、错误处理
└── client/
    ├── package.json
    ├── index.html
    ├── test/e2e.mjs             # Playwright 端到端回归测试（109 断言）
    ├── vite.config.js           # 开发代理 /api、/assets → 127.0.0.1:3200
    └── src/
        ├── main.js / router.js / App.vue / api.js / store.js / toast.js / billImage.js
        ├── style.css            # 全局样式（移动端优先、电脑端 480px 居中）
        ├── components/          # Sheet / ConfirmDialog / DatePicker（中文日历）/ MonthPicker / Select / SubTop
        └── views/
            ├── Login.vue        # 登录 / 注册（受管理员注册开关控制）
            ├── Home.vue         # 首页工作台
            ├── Rooms.vue        # 房源 Tab（全部/在租/空置，卡片）
            ├── RoomDetail.vue   # 房间详情（基本信息/当前账期/历史账单/抄表记录/退租结算/编辑/删除）
            ├── Bills.vue        # 账单 Tab（收款/付款、筛选、汇总、排序、多选批量、批量删除）
            ├── BillDetail.vue   # ★ 账单详情 / 账单卡片预览（核心输出）
            ├── BillNew.vue      # 新建单张账单（房间预填、电/水费、其他费用）
            ├── Generate.vue     # 按账期批量生成账单（批次电价 + 逐房间覆盖）
            ├── Meter.vue        # 抄表（单房水电都抄/只抄电/只抄水 + 「房号:读数」批量抄表）
            ├── MeterSheet.vue   # 抄表公示导出（默认图片、可选 PDF，电/水/合并，租户姓名与上期读数开关）
            ├── Record.vue       # 记账 / 收支流水
            ├── Mine.vue         # 我的：公寓管理、收款码、默认电/水价、净利润开关、数据导出、备份与恢复、改密
            └── AdminUsers.vue   # 管理员：账号管理、注册开关、切换身份 / 只读查看
```

---

## 3. 快速开始（本地 SQLite 测试）

环境要求：Node.js ≥ 20（推荐 22），npm。

```bash
cd rentbill

# 1) 安装依赖
cd server && npm install --no-audit --no-fund && cd ..
cd client && npm install --no-audit --no-fund && cd ..

# 2) 配置环境变量（.env 不入 git，必须自己生成）
cp server/.env.example server/.env
# 把 AUTH_SECRET 改成随机长字符串：openssl rand -hex 32

# 3) 初始化演示数据（首次执行会自动创建 admin / hello 账号，并把演示数据写入 hello）
node server/scripts/seed.js
# 重置演示数据：node server/scripts/seed.js --reset

# 4) 构建前端
./credictl.sh build        # 等价于 cd client && npm run build

# 5) 启动服务（默认 0.0.0.0:3200）
./credictl.sh start        # 常用：start | stop | restart | status | logs
# 或者前台直接运行：cd server && npm start
```

打开 `http://127.0.0.1:3200`（或云主机公网 IP:3200）。用 `hello / 55555` 登录即可看到演示数据；用 `admin / admin` 登录可进入「我的 → 账号管理」。

### 前端开发模式（可选）

```bash
cd client && npm run dev     # http://127.0.0.1:5173，自动代理 /api、/assets 到 127.0.0.1:3200
```

---

## 4. 环境变量说明（`server/.env`）

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` / `HOST` | `3200` / `0.0.0.0` | 服务监听端口与地址 |
| `DB_CLIENT` | `sqlite` | `sqlite` 本地测试；`mysql` 部署 |
| `SQLITE_FILE` | `./data/rentbill.db` | SQLite 文件路径（相对 `server/`） |
| `MYSQL_HOST` `MYSQL_PORT` `MYSQL_USER` `MYSQL_PASSWORD` `MYSQL_DATABASE` `MYSQL_CONNECTION_LIMIT` | — | MySQL 8.4 连接信息（`DB_CLIENT=mysql` 时生效） |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | `admin` / `admin` | 内置管理员（仅首次初始化） |
| `AUTH_USERNAME` / `AUTH_PASSWORD` | `hello` / `55555` | 演示账号（仅首次初始化） |
| `AUTH_SECRET` | 无 | **必须配置**为随机长字符串；未配置时每次启动随机生成，重启后登录态失效 |
| `AUTH_TOKEN_TTL_SEC` | `604800` | 登录态有效期（秒），默认 7 天 |
| `AUTH_MAX_FAILS` / `AUTH_FAIL_WINDOW_MINUTES` / `AUTH_LOCK_MINUTES` | `5` / `10` / `15` | 单 IP 防爆破：窗口内失败次数 / 窗口分钟 / 锁定时长 |
| `AUTH_GLOBAL_MAX_FAILS` | `20` | 全站窗口内失败次数上限 |

---

## 5. 切换 MySQL 8.4

1. 在 MySQL 中建库：
   ```sql
   CREATE DATABASE IF NOT EXISTS rentbill DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   ```
2. 修改 `server/.env`：
   ```ini
   DB_CLIENT=mysql
   MYSQL_HOST=127.0.0.1
   MYSQL_PORT=3306
   MYSQL_USER=rentbill
   MYSQL_PASSWORD=你的密码
   MYSQL_DATABASE=rentbill
   ```
3. 重启服务（`./credictl.sh restart`）。服务启动时会自动执行幂等建表（`CREATE TABLE IF NOT EXISTS`）与建索引、补列；也可手工执行 `sql/schema.mysql.sql`。
4. 需要演示数据时再执行 `node server/scripts/seed.js`（会创建 `admin` / `hello` 并把演示数据写入 `hello`）。

说明：`sql/schema.mysql.sql` 与 `server/src/db.js` 的 `MYSQL_DDL` 完全一致；全部 SQL 均使用参数化查询，MySQL 保留字 `key` 已使用反引号转义；`rentbill_settings` 主键 `(user_id, key)`。

---

## 6. 功能清单

### 底部 4 个 Tab
1. **首页（工作台）**：顶部当前公寓/房源组（可切换，支持「全部公寓」汇总）；今日收入 / 今日支出、本月收支与净利润（可在「我的」切换显示）、待收金额 / 已收金额 / 欠款笔数；快捷操作：记账、录租客、抄表、生成账单、更多；待办卡片：到期账单（7 天内到期或已逾期）、即将到期合同（30 天内到期）、抄表公示导出入口；最近流水 5 条。
2. **房源**：顶部筛选「全部 / 在租 / 空置」；搜索房号/租客/电话；新增房间/录入租客；房间卡片显示房源全称、租客姓名、月租金、合同周期、状态标签（在租 / 空置 / 即将到期）；点击进入房间详情：基本信息（房号、租客、租金、电价、水价、合同周期、最近电/水抄表）、当前账期账单状态、历史账单、电表/水表抄表记录，操作按钮「抄表 / 生成账单 / 退租结算 / 编辑 / 删除」。**退租结算**：登记期末电/水表读数 → 生成结算收款账单 → 房间转为空置并清空租客与合同，全程事务保证。
3. **账单**：顶部切换「收款账单 / 付款账单」；筛选：全部 / 未收（未付）/ 已收（已付），按费用类型、账单来源筛选；汇总条：总计应收 / 待收 / 已收；排序默认「房间排序」（可切到期日）；账单卡片：房号 + 租客、交租日 + 剩余天数、金额、状态标签（待收 / 已收 / 逾期）；「多选」后支持批量生成图片（ZIP）、批量导出 Excel、批量标记已收 / 已付（或取消）、**批量删除**（所有用户可用，只读查看模式仍拦截）；PC/H5 多选工具栏不换行。
4. **我的**：公寓 / 房源组管理；收款码设置（公寓专属 / 账号全局 / 占位码；上传图片以 base64 DataURL 存数据库，不落盘）；默认电价、默认水价设置；首页净利润显示开关；导出全部账单 Excel、导出抄表清单 Excel、抄表公示导出；**全量备份导出（JSON）与从备份恢复**；修改密码；管理员可见「账号管理」。

### 抄表模块
- **单房抄表**：支持「水电都抄 / 只抄电 / 只抄水」三模式，统一输入样式；选择房间后自动带出上期读数与抄录时间（在本期读数上方突出展示），并展示卡片的租客、标准房租、参考单价（水价 / 电价上下两行）；输入本期读数 → 实时计算用量；本期小于上期红色提示并禁止保存；保存后本期读数自动成为下期「上期读数」。
- **批量抄表**：粘贴多行「房号:读数」（支持中英文冒号、空格、逗号）→ 按房号匹配当前公寓房间 → 生成待确认列表（未匹配房号 / 读数倒退 / 同房号重复均标红并忽略）→ 确认后批量保存；电表、水表均支持批量操作。
- **首笔底数规则**：房间首次抄表视为入住底数，记为 `previous_reading = current_reading`、`usage = 0`；抄表只记录读数，单价在生成账单时确定。

### 抄表模块
- **单房抄表**：选择房间 → 自动带出上期读数（该房间最近一条抄表的本期读数，无则 0）、电价、标准房租、上次抄表区间；输入本期读数 → 实时计算 `用量 = 本期 − 上期`、`电费 = 用量 × 电价`（保留两位）；本期小于上期红色提示并禁止保存；保存后本期读数自动成为该房间下期「上期读数」；抄表区间默认 `上期区间结束次日 ~ 抄表日期`（首次默认抄表日期前 29 天 ~ 抄表日期）。
- **批量抄表**：粘贴多行「房号:读数」（支持中英文冒号、空格、逗号；如 `303:1011`）→ 按房号匹配当前公寓房间 → 生成待确认列表（显示租客、上期→本期、用量、电费；未匹配房号 / 读数倒退 / 同房号重复均标红并忽略）→ 确认后批量保存，同样自动衔接下期上期读数。

### 计算规则（金额内部以「分」整数存储，展示保留两位小数）
- `用量 = 本期读数 − 上期读数`（负数拒绝并提示核对）；`电费 = 用电量 × 电价`，`水费 = 用水量 × 水价`，四舍五入到分
- 价格优先级：**房间 > 公寓 > 账号**；收款码优先级：**公寓 > 账号 > 占位图**
- `实收房租 = 标准房租 − 减免`（减免不能大于标准房租）；`总计 = 实收房租 + 电费 + 水费 + 其他费用`
- 备注仅作文字说明，不参与金额计算；其他费用项支持负数（减免）
- 本期读数保存后自动作为该房间下期「上期读数」
- 批量生成账单时，同一房间同一账期（`period_start` 相同）的收款账单由 `existSet` 跳过，并由数据库唯一索引 `uk_rentbill_bills_receivable_dedup`（生成列 `dedup_key`）兜底防止并发/双击重复生成；电/水费自动取该房间最近一条「尚未被任何账单使用」的抄表记录，避免重复计费
- 水费来源 `water_source`：`auto`（近 1 个月内有水表抄表才带出当前读数，默认）/ `current`（强制）/ `none`（不使用）；房间独立设置优先于批次设置
- 抄表月份判定：电表按 `reading_date` 过滤取该月最后一条；水表取最近一次（水表通常很久才抄一次）

### 账单详情 / 预览页（核心输出，严格还原示例视觉）
背景 `#f5f5f5`，白色圆角卡片（圆角 12px、内边距 16px、间距 12px）：
1. 顶部居中加粗房源全称（如 `坳新小区·富鑫公寓9号楼3层303`）
2. 交租日 / 账单周期（左标签右值）
3. 「费用明细」：租金（加粗金额 + 蓝色浅底胶囊「减免 20.00」带标签图标）；电费（灰色胶囊「单价 1.2元/度」+ 灰字「房间用量：101度（910 - 1011）」「2026-10-31 至 2026-11-29」）；其他费用项（如「物业费 20.00」）
4. 红色加粗「总计」行
5. 「备注：物业费：20」
6. 收款二维码 + 「长按识别二维码，完成支付」
- 页面底部固定操作栏：**生成图片**（html2canvas 输出 PNG，2 倍清晰度，弹层可长按保存或下载）、**导出 Excel**（当前账单）、**复制文本**（纯文本账单兜底）
- 状态操作：「标记已收款 / 已付款」自动生成一条收支流水（`bill_id` 关联）；取消已收 / 已付会撤销该条流水；删除账单会同时删除明细与关联流水。

### Excel 导出
- 单张账单字段：公寓、房号、租客、账单周期、交租日、上期读数、本期读数、用量、电价、电费、标准房租、减免、实收房租、其他费用、备注、总计、账单类型、状态、账单来源、其他费用明细（金额列带 `0.00` 格式，读数/用量/电价保留小数不补零）
- 批量导出：账单列表多选 → 导出所选账单（一行一房）；「我的 → 导出全部账单 Excel」导出当前范围（全部公寓或当前公寓）的全部账单
- 抄表清单：`/api/reports/meter-template.xlsx?property_id=` 字段：公寓、房号、租客、上期读数、本期读数（空，供填写）、状态、电价

### 抄表公示导出（`/meter-sheet`）
- 按月导出，支持「仅电表 / 仅水表 / 电水合并」；默认**图片**（左）可选 **PDF**（右），PDF 保持 A4
- 图片宽度 A4、高度自适应并保留约一个房间卡片高度的底部留白；多页图片自动打包 ZIP
- 可切换「是否展示租户姓名」（默认不展示）、「是否展示上期读数」（默认不显示，「不显示」选项在左）；说明文字为问号点击弹出（未点淡黄、点开变蓝）

### 备份与恢复
- 「我的 → 备份与恢复」：导出全量 JSON 备份（`/api/backup/export`，含公寓、房间、电/水抄表、账单、明细、流水、设置，不含账号密码）；从备份文件恢复（`/api/backup/restore`）
- 恢复时先清空当前账号数据，再重新分配全部主键 id 并映射外键引用，整段在单个事务内完成，失败自动回滚；可跨账号恢复（归属强制改为当前账号）

### 权限与身份模拟
- 角色：`user` 普通账号、`admin` 管理员、`superadmin` 超级管理员；超级管理员可在「账号管理」中「切换身份」进入任意账号，可选「只读查看」模式（`writeGuard` 拦截所有写操作）
- 只读查看模式下除退出只读接口外禁止一切写操作；`/api/auth/me` 返回 `impersonating`、`readOnly`、`realId`、`realRole`

---

## 7. 数据模型（9 张表，均带 `rentbill_` 前缀与 `user_id` 归属，`users` 除外）

| 表 | 说明 | 主要字段 |
| --- | --- | --- |
| `rentbill_users` | 账号 | `id, username, password_hash, role(user/admin/superadmin), cred_version, created_at, updated_at` |
| `rentbill_settings` | 配置（`user_id=0` 为全局） | `user_id, key, value(LONGTEXT), updated_at`（`allow_register`、`default_electricity_price`、`default_water_price`、`show_net_profit`、`global_qr_code_path`，收款码存 base64 DataURL） |
| `rentbill_properties` | 公寓 / 房源组 | `id, user_id, name, address, qr_code_path(LONGTEXT，base64 DataURL), default_electricity_price, default_water_price, created_at, updated_at` |
| `rentbill_rooms` | 房间 | `id, user_id, property_id, room_no, tenant_name, tenant_phone, base_rent_cents, electricity_price, water_price, contract_start, contract_end, status(rented/vacant), created_at, updated_at` |
| `rentbill_meter_readings` | 电表抄表记录 | `id, user_id, property_id, room_id, period_start, period_end, previous_reading, current_reading, usage, electricity_price, reading_date, created_at` |
| `rentbill_water_readings` | 水表抄表记录 | `id, user_id, property_id, room_id, period_start, period_end, previous_reading, current_reading, water_price, reading_date, note, created_at` |
| `rentbill_bills` | 账单 | `id, user_id, property_id, room_id, bill_type(receivable/payable), period_start, period_end, due_date, rent_amount_cents, rent_discount_cents, electricity_usage/price/amount_cents, previous_reading, current_reading, reading_period_start/end, reading_id, water_usage/price/amount_cents, water_previous_reading, water_current_reading, water_period_start/end, water_reading_id, remark, remark_amount_cents, remark_in_total, total_amount_cents, status(pending/paid), paid_at, source(meter/batch/manual), created_at, dedup_key(生成列)` |
| `rentbill_bill_items` | 账单其他费用明细 | `id, user_id, bill_id, item_name, amount_cents, note` |
| `rentbill_transactions` | 收支流水（手工记账 + 账单收付自动生成） | `id, user_id, property_id, room_id, bill_id, type(income/expense), category, amount_cents, note, txn_date, created_at` |

- 金额全部用 `*_cents` 整数存储（单位：分），避免浮点误差；读数 / 用量 / 电价用 REAL/DOUBLE。
- **唯一约束**：`rentbill_bills.dedup_key` 是生成列，仅当 `bill_type='receivable' AND room_id IS NOT NULL` 时取值 `user_id:room_id:period_start`，其他情况为 NULL；唯一索引 `uk_rentbill_bills_receivable_dedup` 保证同账号同房间同账期仅一张收款账单，不影响付款账单或手动补账。
- **事务**：核心多步写（账单创建/状态/删除、批量生成/删除、退租结算、删房间/公寓、备份恢复）均通过 `db.withTransaction()` 包裹，MySQL 取专用连接、SQLite 用串行队列 + `BEGIN IMMEDIATE`，支持嵌套复用，异常整体回滚。
- 完整建表脚本：`sql/schema.sqlite.sql`、`sql/schema.mysql.sql`；`server/src/db.js` 启动时自动幂等建表、补列、建索引（含 `dedup_key` 与唯一索引）。
- 种子数据：`server/scripts/seed.js`，演示数据导出见 `sql/demo-data.json`。

---

## 8. 种子数据（写入 hello 账号）

- 公寓 1：`坳新小区·富鑫公寓9号楼3层`（地址 坳新小区 9 号楼 3 层，默认电价 1.2）
  - 房间 `303`（ID=1）：租客 陈志强，月租 680，电价 1.2，合同结束日 = 今天 + 14 天 → 状态「即将到期」
  - 房间 `302`：租客 林晓梅，月租 650，电价 1.2，在租；2026-12 账单已收（650 + 40×1.2 + 水费 15 = 713.00）
  - 房间 `301`：空置，月租 650
- 公寓 2：`坳新小区·富鑫公寓9号楼4层`
  - 房间 `401`：租客 周敏，月租 720，在租；2026-12 账单待收（720 + 35×1.2 = 762.00）
  - 房间 `402`：空置，月租 720
- ★ **核心示例账单（ID=1，303 · 2026-12）**：房源全称 `坳新小区·富鑫公寓9号楼3层303`；交租日 `2026-12-01`；账单周期 `2026-12-01 至 2026-12-31`；租金 680.00、减免 20.00；电价 1.2 元/度，上期 910、本期 1011、用量 101 度、电费 121.20，抄表区间 `2026-10-31 至 2026-11-29`；其他费用「物业费」20.00；备注 `物业费：20`；总计 **801.20**；收款码为占位图
- 付款账单示例（ID=4）：3 层公共照明电费 45.00（待付）
- 今日流水示例：收入 300.00（租金 · 302 补交租金差额）、支出 120.00（维修 · 303 热水器维修）；另有 2026-12-01 已收账单自动生成的 713.00 收入流水
- 合同结束日期按「执行 seed 的当天」相对生成，保证任何日期执行后「即将到期合同」都有演示数据；账单账期固定为 2026-12（示例账单号会显示「已逾期 N 天」，属正常）

---

## 9. 接口清单（除 `/api/auth/config|login|register|logout` 外全部需要登录，按账号隔离）

- 认证：`GET /api/auth/config`、`POST /api/auth/login`、`POST /api/auth/register`、`POST /api/auth/logout`、`GET /api/auth/me`
- 个人设置：`GET /api/settings`、`PUT /api/settings/electricity`、`PUT /api/settings/water`、`PUT /api/settings/net-profit`、`POST /api/settings/qr`、`POST /api/settings/password`
- 公寓：`GET|POST /api/properties`、`PUT|DELETE /api/properties/:id`、`POST /api/properties/:id/qr`
- 房间：`GET|POST /api/rooms`、`GET|PUT|DELETE /api/rooms/:id`、`POST /api/rooms/:id/readings`、`POST /api/rooms/:id/checkout`（退租结算）
- 电表抄表：`POST /api/readings/batch`
- 水表抄表：`GET|POST /api/rooms/:id/water-readings`、`POST /api/water-readings/batch`、`GET /api/water-readings/latest`
- 账单：`GET|POST /api/bills`、`GET|DELETE /api/bills/:id`、`PUT /api/bills/:id/status`、`POST /api/bills/batch-status`、`POST /api/bills/batch-delete`、`POST /api/bills/generate`、`GET /api/bills/:id/export.xlsx`、`GET /api/bills/export.xlsx?ids=1,2`
- 流水：`GET|POST /api/transactions`、`DELETE /api/transactions/:id`
- 工作台：`GET /api/overview?property_id=`
- 报表导出：`GET /api/reports/bills.xlsx`、`GET /api/reports/meter-template.xlsx`、`GET /api/reports/meter-sheet.pdf`、`GET /api/reports/meter-sheet.image`
- 备份恢复：`GET /api/backup/export`、`POST /api/backup/restore`
- 管理员（需 `realRole=admin/superadmin`）：`GET|POST /api/admin/users`、`PUT|DELETE /api/admin/users/:id`、`GET|PUT /api/admin/settings`、`POST /api/admin/users/:id/impersonate`（需 superadmin）、`POST /api/admin/stop-impersonate`
- 静态：`/assets/placeholder-qr.png`（内置占位收款码）、其余路径回退 `client/dist/index.html`

统一响应：`{ "ok": true, "data": ... }` 或 `{ "ok": false, "code": "...", "error": "中文提示" }`；重复收款账单冲突返回 `409 BILL_DUPLICATE`。除 `/api/auth/*` 外全部需要登录，只读查看模式拦截所有非 GET 写操作（退出只读除外）。

---

## 10. 部署说明（MySQL 8.4）

1. 服务器安装 Node.js 20/22、MySQL 8.4、Nginx（可选）。
2. 上传项目（无需 `node_modules`、`client/dist`、`server/.env`、`server/data`），安装依赖并构建：
   ```bash
   cd server && npm ci --omit=dev && cd ../client && npm ci && npm run build && cd ..
   ```
3. 准备 `server/.env`：设置 `DB_CLIENT=mysql`、MySQL 连接信息、`AUTH_SECRET=$(openssl rand -hex 32)`，并**修改默认账号密码**（或首次启动后立刻在系统内改密码）。
4. 启动：`./credictl.sh start`（或使用 systemd，见下）。首次启动会自动建表、初始化 `admin` 与 `hello` 账号；执行 `node server/scripts/seed.js` 可选写入演示数据（生产环境不要执行）。
5. Nginx 反向代理（建议上 HTTPS）：
   ```nginx
   server {
     listen 80;
     server_name rentbill.example.com;
     client_max_body_size 10m;
     location / {
       proxy_pass http://127.0.0.1:3200;
       proxy_set_header Host $host;
       proxy_set_header X-Real-IP $remote_addr;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       proxy_set_header X-Forwarded-Proto $scheme;
     }
   }
   ```
6. systemd 示例（可选）：
   ```ini
   [Unit]
   Description=RentBill Apartment Billing
   After=network.target mysql.service

   [Service]
   WorkingDirectory=/opt/rentbill/server
   ExecStart=/usr/bin/node src/index.js
   Restart=always
   EnvironmentFile=/opt/rentbill/server/.env

   [Install]
   WantedBy=multi-user.target
   ```
7. 持久化与备份：上传的收款码以 base64 DataURL 直接存入 MySQL（`rentbill_settings.value` 全局码、`rentbill_properties.qr_code_path` 公寓码，均为 `LONGTEXT`），随数据库备份一并保存，无需单独备份上传目录；MySQL 库 `rentbill` 定时 `mysqldump`；也可在「我的 → 备份与恢复」导出全量 JSON 备份 / 一键恢复。
8. 安全提醒：`server/.env` 含密钥与数据库密码，**不要提交 git**；`client/dist` 为构建产物，CI 重新 `npm run build` 即可；`AUTH_SECRET` 务必配置为随机长串，否则重启后登录态失效。

---

## 11. 验收标准对照

| # | 验收项 | 实现位置 |
| --- | --- | --- |
| 1 | 首页工作台显示今日收支、待收汇总、快捷操作、待办数量 | `Home.vue` + `GET /api/overview` |
| 2 | 房源 Tab 按在租/空置筛选，卡片显示合同周期与状态 | `Rooms.vue` + `GET /api/rooms` |
| 3 | 账单 Tab 切换收款/付款，显示总计/待收/已收，支持批量选择 | `Bills.vue` + `GET /api/bills`、`POST /api/bills/batch-status` |
| 4 | 抄表单房录入 + 「房号:读数」批量导入，自动计算用量与电费 | `Meter.vue` + `POST /api/rooms/:id/readings`、`POST /api/readings/batch` |
| 5 | 账单详情页严格还原视觉规格（白卡片、蓝减免标签、灰单价标签、红色总计、底部二维码） | `BillDetail.vue` |
| 6 | 一键生成账单图片 PNG | `billImage.js`（html2canvas）+ `BillDetail.vue`「生成图片」；账单列表多选可批量打包 ZIP |
| 7 | 导出单张 / 批量 Excel，字段完整 | `excel.js` + `/api/bills/:id/export.xlsx`、`/api/bills/export.xlsx`、`/api/reports/bills.xlsx`、`/api/reports/meter-template.xlsx` |
| 8 | 本期读数保存后自动衔接下期上期读数 | `service.js` `insertReading()`（上期默认取该房间最近一条的本期读数） |
| 9 | 水表抄表、水费计算与近一月水费来源判断 | `Meter.vue` + `service.js` `addWaterReading(s)`、`isWithinRecentMonths()` |
| 10 | 抄表公示导出（默认图片 / PDF，租户姓名与上期读数开关） | `MeterSheet.vue` + `pdf.js` + `/api/reports/meter-sheet.image|pdf` |
| 11 | 电子/水表退租结算、账号权限与身份模拟只读查看 | `service.js` `checkoutRoom()`、`auth.js` `writeGuard`、`AdminUsers.vue` |
| 12 | 核心多步写事务 + 收款账单唯一约束防重复 | `db.js` `withTransaction()`、`uk_rentbill_bills_receivable_dedup` |
| 13 | 全量 JSON 备份导出与事务恢复 | `backup.js` + `/api/backup/export|restore` + `Mine.vue` |
| 14 | 端到端自动化回归（109 项断言） | `client/test/e2e.mjs`（`npm run test:e2e`） |