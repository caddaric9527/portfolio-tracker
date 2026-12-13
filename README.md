# 投资组合月度收益统计

> 自托管的个人投资组合记账站：每月填两个数，自动算出收益、收益率、本月盈亏和跨组合汇总。

![Node](https://img.shields.io/badge/Node.js-22-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-better--sqlite3-003B57?logo=sqlite&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![Frontend](https://img.shields.io/badge/Frontend-Vanilla_JS-F7DF1E?logo=javascript&logoColor=black)
[![License](https://img.shields.io/badge/License-MIT-3DA639)](LICENSE)

![界面预览](docs/screenshots/hero.png)

---

## 目录

- [为什么做这个](#为什么做这个)
- [功能特性](#功能特性)
- [界面预览](#界面预览)
- [快速开始](#快速开始)
- [收益口径](#收益口径)
- [配置项](#配置项)
- [数据与备份](#数据与备份)
- [自动备份到邮箱](#自动备份到邮箱)
- [项目结构](#项目结构)
- [技术选型](#技术选型)
- [安全说明](#安全说明)
- [常见问题](#常见问题)
- [参与贡献](#参与贡献)
- [声明](#声明)
- [许可证](#许可证)

---

## 为什么做这个

原本用一张 Excel 表记「模拟盘」：每个组合一行，写累计投入和当前市值，收益和收益率手算。月份一多，表格越来越长，跨表汇总容易错，还只能在电脑上看。

这个项目把那套表格逻辑原样搬到网页上：

- **只填两个数** —— 投入本金（累计）、当前市值，其余全自动
- **重复提交即覆盖** —— 同月再录一次就是改数，不会出现两条记录
- **数据在自己手里** —— SQLite 单文件落在 NAS 上，不联网、不上云、不接券商 API

## 功能特性

**录入**

- 组合增删改，支持名称、配置明细、定投方案、计价币种（USD / CNY / HKD）
- 按月录入累计本金与市值，支持补录历史月份
- 同月重复提交自动 upsert 覆盖，改数不留脏数据

**计算**

- 收益金额 = 市值 − 本金；收益率 = 收益 ÷ 本金
- 本月投入 = 本月累计 − 上月累计；本月盈亏 = (本月市值 − 上月市值) − 本月投入
- 跨币种自动折人民币汇总（汇率 6 小时缓存，可手动覆盖，汇总卡上方标明来源）
- 首月、跳月、缺记录都不会算出 NaN，边界按「首月即全额」处理

**展示**

- 汇总卡：累计投入 / 当前市值 / 累计收益 / 总收益率
- 组合卡：每个组合的最新四项指标 + 迷你走势线
- 走势图：收益率、收益金额、投入与市值三视图切换，手写 SVG，无图表库
- 月度明细：全部记录的平铺表格，可逐条改删

**其他**

- 一键生成 **1080 宽 PNG 分享图**（Canvas 手绘，可直接发微信）
- JSON 全量导出 / 导入（合并或替换两种模式）
- **每月自动把 JSON 备份发到邮箱**（可设日期时间，关机错过会补发）
- 密码认证：HMAC 无状态 Cookie，同 IP 5 次失败锁 10 分钟
- 敏感操作二次确认：删除组合、删除记录、修改组合、覆盖同月、替换导入，都要手输「确认」
- 响应式布局，手机浏览器可直接用

## 界面预览

| 主页汇总与组合卡 | 分享图（1080 × 1308） |
|---|---|
| ![主页](docs/screenshots/dashboard.png) | ![分享图](docs/screenshots/share-card.png) |

| 收益走势 | 月度明细 |
|---|---|
| ![走势](docs/screenshots/trend.png) | ![明细](docs/screenshots/records.png) |

登录页（密码认证开启时，未登录拿不到任何数据和接口）：

![登录页](docs/screenshots/login.png)

> 截图中的组合名称与金额均为虚构演示数据。

## 快速开始

> 只有一条路径：**在干净环境里从零装好**。没有升级包、没有迁移工具 —— 换版本就拿新代码重装一遍，数据用 JSON 搬。

### Docker Compose（推荐）

```bash
git clone https://github.com/caddaric9527/portfolio-tracker.git
cd portfolio-tracker
cp .env.example .env
# 编辑 .env，把 AUTH_PASSWORD 设成你自己的密码；不改也行，deploy.sh 会自动生成
sudo bash deploy.sh
```

打开 `http://<设备IP>:8888`，输入密码。首次构建约 1~3 分钟（主要耗在拉基础镜像）。

`deploy.sh` 只负责全新安装，**检测到已有部署会直接退出**而不是覆盖数据，由你显式选模式：

| 命令 | 场景 | 对数据做什么 |
|---|---|---|
| `sudo bash deploy.sh` | 干净设备首次安装 | 要求无 `data/`、无同名容器 |
| `sudo bash deploy.sh --wipe` | 彻底清空重来 | 旧 `data/` 改名成 `data.bak.<时间戳>` 保留，空库重装 |
| `sudo bash deploy.sh --keep-data` | 只换代码 | 原样保留，仅重建镜像 |
| `sudo bash deploy.sh --help` | — | 打印帮助 |

装完想确认真的生效：

```bash
sudo bash check-deploy.sh   # 六段自检：源码 → 容器 → 镜像内文件 → 端口真实返回 → 数据 → 认证
```

### 不用 deploy.sh 的等价写法

```bash
docker compose up -d --build && docker compose ps
```

默认不设 `AUTH_PASSWORD` 时认证是关闭的，启动日志会告警 —— 自己手动装的话记得在 `.env` 里填上。

### 本地开发

```bash
npm install
AUTH_PASSWORD=dev PORT=8080 npm start      # http://localhost:8080
npm run dev                                 # 或带 --watch 热重启
```

需要 Node.js ≥ 20（推荐 22，见 `.nvmrc`）。`better-sqlite3` 是原生模块，首次 `npm install` 会编译。

### 部署到 NAS

飞牛 fnOS / 群晖 DSM 的图形化步骤、端口修改、镜像加速、权限报错处理，见 [`部署说明.txt`](部署说明.txt)。

## 收益口径

所有指标都由「累计投入」与「当前市值」两条时间序列推导，不猜行情、不插值。

| 指标 | 公式 | 说明 |
|---|---|---|
| 收益金额 | `市值 − 本金` | 累计口径 |
| 收益率 | `收益 ÷ 本金 × 100%` | 本金为 0 时返回 `null`，不显示 0% |
| 本月投入 | `本月累计本金 − 上月累计本金` | 首月即全额 |
| 本月盈亏 | `(本月市值 − 上月市值) − 本月投入` | 首月即收益金额 |
| 汇总币种 | 全部组合同币种 → 用该币种；跨币种 → 折 CNY | 汇率来自 open.er-api.com，失败回落手动值 |

### 汇率来源

汇总卡上方会显示一行状态条，只有存在非人民币组合时才出现：

| 提示 | 含义 |
|---|---|
| 🟢 实时汇率 | 接口取数成功，标注汇率数值与更新时间 |
| ⚪ 手动汇率 | 设置里把来源固定为「手动」，直接用你填的数值 |
| 🟠 汇率接口不可用 | 请求失败（DNS / 超时 / 无外网），已按手动汇率折算，括号内是失败原因 |

橙色时数字仍然可用，只是不跟行情走。失败结果只缓存 10 分钟，网络恢复后会自动重试；改汇率设置会立即清缓存，不必重启容器。

> 市值由你从券商/交易所 App 看到的数字手动填入，本项目不拉行情、不接交易接口。

### 涨跌配色

顶栏右侧的「● 红涨绿跌」是一个开关，点一下切到「● 绿涨红跌」（欧美习惯），再点切回来：

- 圆点上下两半分别是「涨色 / 跌色」，一眼看出当前用的是哪套
- 偏好保存在服务端 `settings.updown`，换浏览器、换设备、清缓存都不会丢
- 首屏用 `localStorage` 预置，刷新时不会闪一下另一种颜色
- 生成分享图时同样按当前配色出图，不会出现「页面绿涨、图片红涨」
- 手机端这个开关收在右上角「⋮ 更多」菜单里

## 配置项

全部通过环境变量注入，`.env` 只在本机生效、不入库。

| 变量 | 默认 | 说明 |
|---|---|---|
| `HOST_PORT` | `8888` | 宿主机映射端口（仅 `docker-compose.yml` 使用） |
| `AUTH_PASSWORD` | 空 | 访问密码。留空 = 关闭认证（启动日志会告警，不推荐） |
| `AUTH_DAYS` | `30` | 登录状态保留天数 |
| `DATA_DIR` | `./data`（容器内 `/app/data`） | SQLite 与签名密钥存放目录 |
| `PORT` | `8080` | 容器内监听端口 |
| `TZ` | `Asia/Shanghai` | 时区，影响「本月」判定 |

## 数据与备份

三种备份方式，按可靠性排序：

1. **网页导出**：右上 ⚙ → 导出 JSON（全量组合 + 记录），体积小、可读、可 diff
2. **拷数据库**：`cp data/portfolio.db /path/to/backup/`（WAL 模式下建议先 `docker compose down`）
3. **整目录**：迁移到新设备时整个 `data/` 拷走即可，含签名密钥（登录态也跟着走）

再加一层**自动防线**：开启每月邮件备份后，即使忘了手动导出、数据库盘也挂了，邮箱里仍有一份 JSON（见「自动备份到邮箱」）。

恢复：⚙ → 导入备份（合并 / 替换），或停容器后用备份文件覆盖 `data/portfolio.db` 并删掉同目录 `-shm` / `-wal`。

**迁移到新设备**：新设备走一遍全新安装，再导入 JSON。不用拷数据库、不用拷任何旧版文件。

**彻底重置成刚装好的样子**：

```bash
sudo bash deploy.sh --wipe    # 旧库改名备份 → 空库重装
```

## 自动备份到邮箱

设置 →「每月自动备份到邮箱」，填 SMTP 信息、勾选启用即可。配置存在数据库里，不改 `.env`、不用重启。

| 邮箱服务 | SMTP 服务器 | 端口 | 加密方式 |
|---|---|---|---|
| QQ 邮箱 | `smtp.qq.com` | 465 | SSL/TLS |
| 163 邮箱 | `smtp.163.com` | 465 | SSL/TLS |
| Gmail | `smtp.gmail.com` | 587 | STARTTLS |
| Outlook / Microsoft 365 | `smtp.office365.com` | 587 | STARTTLS |

> QQ / 163 / Gmail 需先在邮箱网页端开启 SMTP 并生成**授权码**，直接填登录密码会认证失败。

| 行为 | 说明 |
|---|---|
| 发送时间 | 默认每月 **5 号 9 点后**，日期（1–28）与时间（0–23）都可改 |
| 附件 | `portfolio-backup-YYYY-MM-DD.json`，与「导出 JSON 备份」逐字节一致 |
| 错过补发 | 关机错过当月，下次启动后自动补发；同一个月只发一次 |
| 手动发送 | 「立即备份一次」是临时备份，**不占用**当月自动备份名额 |
| 授权码 | 只进不出：接口不回传明文，表单留空表示不修改 |
| 结果可见 | 上次发送时间与成败原因显示在按钮右侧，失败不静默 |

第一次配置时点「发送测试邮件」，能收到就是通了。若报 `ETIMEDOUT` / `ENOTFOUND`，说明容器出不了网或被内网 DNS 拦住，给 `docker-compose.yml` 加：

```yaml
    dns:
      - 223.5.5.5
      - 119.29.29.29
```

## 项目结构

```
portfolio-tracker/
├── server/
│   ├── index.js        # 入口：中间件顺序、静态资源、错误兜底
│   ├── routes.js       # 全部 API：组合 CRUD、记录 upsert、汇总、导入导出
│   ├── db.js           # better-sqlite3 建表、迁移、设置读写
│   ├── auth.js         # 密码校验、HMAC 令牌、限流、页面/接口守卫
│   ├── fx.js           # 汇率抓取与缓存
│   ├── mailer.js       # SMTP 传输层与配置校验
│   └── backup.js       # 备份载荷、邮件发送、每月调度（无 cron）
├── public/
│   ├── index.html      # 主页面骨架 + 三个弹窗
│   ├── login.html      # 登录页（内联样式，不依赖其他资源）
│   ├── app.js          # 全部交互：渲染、表单、图表、分享图、二次确认
│   └── style.css       # 设计变量、卡片、图表、响应式
├── docs/
│   ├── API.md          # 接口清单与请求示例
│   ├── ARCHITECTURE.md # 数据流、表结构、中间件顺序
│   └── screenshots/    # README 用截图
├── .github/            # CI、Issue/PR 模板、dependabot
├── Dockerfile
├── docker-compose.yml
├── deploy.sh           # 全新安装：环境校验 → 生成密码 → 构建 → 等待健康 → 自检（支持 --wipe / --keep-data）
├── check-deploy.sh     # 部署后六段自检
└── 部署说明.txt         # 全新安装指南（NAS 命令行 + 图形面板）
```

## 技术选型

| 选择 | 原因 |
|---|---|
| Express + better-sqlite3 | 单机自托管场景，同步 SQLite 足够快，没有连接池和迁移框架的负担 |
| 原生 HTML/CSS/JS | 零构建、零 CDN，内网离线可用；页面逻辑量级不值得引入框架 |
| 手写 SVG 折线图 | 图表需求只有三条线，Canvas/SVG 直接画比引库更可控，也能直接复用到分享图 |
| 无状态 HMAC 令牌 | 不引入 session 存储，容器重建不掉登录；密钥持久化在 `data/.auth-secret` |
| 单镜像 Compose | 目标用户是 NAS 用户，一条 `up -d` 要能跑起来 |

## 安全说明

- 密码以 **SHA-256 摘要** 存储比对，使用 `timingSafeEqual` 防时序侧信道；明文只在 `.env` 和容器环境变量里
- 登录令牌为 `base64url(payload) + HMAC-SHA256` 签名，放在 `HttpOnly` + `SameSite=Lax` Cookie，前端 JS 读不到
- 同 IP 连续 5 次密码错误锁定 10 分钟；改密码后想强制所有设备下线，删 `data/.auth-secret` 重启即可
- 所有 SQL 走 `prepare` 参数绑定；用户输入在渲染前经 `esc()` 转义
- 默认走 **HTTP 明文**，只适合内网。需要外网访问请用 Nginx Proxy Manager / Caddy 套 HTTPS

## 常见问题

**改了代码，浏览器还是旧页面？**
分两种情况，别混：

1. **改了代码但容器里还是旧的** —— `server/` 与 `public/` 都是 `COPY` 进镜像的，`docker compose restart` **不会**让新文件生效，必须 `docker compose up -d --build`。判断方法：`docker compose exec portfolio grep -c "pf.dca_plan" public/app.js`，返回 0 说明镜像里是旧文件
2. **镜像已更新但浏览器还缓存** —— 静态资源已设 `Cache-Control: no-cache` + ETag，正常刷新即可；仍不生效就 `Ctrl+Shift+R` 强制刷新

**端口被占用 / 打不开？**
改 `.env` 的 `HOST_PORT` 后 `docker compose up -d`；打不开先跑 `bash check-deploy.sh`，按 `[FAIL]` 项排查。

**拉镜像卡住？**
首次构建要从 Docker Hub 拉 `node:22-bookworm-slim`。在 NAS 的 Docker 设置里加国内镜像加速地址后重试。

**忘了密码？**
`.env` 里改 `AUTH_PASSWORD`，`docker compose up -d` 即可。被锁定了就 `docker compose restart` 清空限流计数。

**能接行情自动更新吗？**
不做。这个工具的定位是「记录你自己确认过的快照」，自动拉行情会把口径搞混（复权、汇率、时点）。

## 参与贡献

欢迎 issue 和 PR。提交前请先看 [CONTRIBUTING.md](CONTRIBUTING.md)，安全问题请按 [SECURITY.md](SECURITY.md) 的方式私下反馈。

版本变更见 [CHANGELOG.md](CHANGELOG.md)。

## 声明

- **开发方式**：借助 AI 编程助手辅助编写与重构
- 仓库内容已脱敏：不含真实持仓金额、真实组合配置、个人昵称、内网地址、密码与密钥；`.env` 不入库，仅提供 `.env.example`
- 本项目仅用于个人记账，**不构成任何投资建议**；数据由使用者自行录入与判断
- 以 [MIT 许可证](LICENSE) 开源，可自由使用、修改与分发，保留版权声明即可
- 作者：[caddaric9527](https://github.com/caddaric9527)

## 许可证

[MIT License](LICENSE) © 2026 caddaric9527

你可以自由地使用、复制、修改、合并、发布、分发、再授权或销售本软件的副本，唯一要求是在所有副本或实质性部分中保留上述版权声明与许可声明。本软件按「原样」提供，不附带任何明示或暗示的担保。

---

如果这个项目帮你省下了维护 Excel 表的时间，欢迎点个 ⭐
