# 抖音续火 Yunzai 插件

面向 TRSS-Yunzai 的抖音自动续火插件，基于 [jumpbyte-bot](https://github.com/sisi0318/jumpbyte-bot) 的登录与消息引擎。每位 QQ 用户可独立管理多个抖音账号，支持网页扫码登录、会话勾选、图文与小表情模板、定时续火及邮件通知。

## 核心特性

- **多用户多账号**：按 QQ 用户隔离数据，单个用户可添加多个抖音账号并分别配置目标会话与模板。
- **网页扫码与会话勾选**：通过一次性网页链接完成 JumpByte 扫码登录（支持短信二次验证）或导入 Cookie，直接勾选好友与群聊。
- **可视化消息模板**：内置占位符、图链、本地上传图片与抖音小表情，支持在配置页、`#抖音默认模板` 及原版 Guoba 中实时预览。
- **定时执行与结果通知**：按东八区 Cron 自动续火，支持私聊结果推送、主人汇总及 SMTP 失败/成功邮件通知。
- **本地轻量桥接**：构建为单个本地可执行文件，通过标准输入输出通信，运行时无需 Go 环境或独立网关服务。

## 安装与升级

普通用户无需安装 Go。以下两种方式都需要 TRSS-Yunzai、Node.js 和 pnpm。安装完成后重启云崽。

### 直接解压安装

从 [Releases](https://github.com/LiuYunLingNai/douyin-auto-spark/releases) 下载与运行云崽的系统和 CPU 匹配的 `douyin-auto-spark-系统-架构.zip`。支持 Windows、Linux 和 macOS（文件名为 `darwin`），每种系统均提供 `amd64`（Intel / AMD x64）及 `arm64` 版本。Docker 用户按容器环境选择。

1. 解压到云崽的 `plugins/`，确认入口为 `plugins/douyin-auto-spark/index.js`，不要多套一层目录。
2. 在云崽根目录执行 `pnpm install`。
3. Linux 和 macOS 若解压后丢失执行权限，执行 `chmod +x plugins/douyin-auto-spark/artifacts/jumpbyte`。

压缩包不含 Git 历史。升级时备份 `config/config.yaml` 和 `data/`，再用新版完整包覆盖插件文件并更新依赖。希望使用插件更新命令的用户请选择 Git 安装。

### Git 安装

在云崽根目录执行以下命令。安装脚本按当前 Node.js 的系统和架构选择桥接文件，校验 SHA-256 后才会替换原文件。

```bash
git clone -b yunzai-plugin --single-branch https://github.com/LiuYunLingNai/douyin-auto-spark.git plugins/douyin-auto-spark
pnpm install
node plugins/douyin-auto-spark/bridge/install.mjs
```

也可以启动云崽后，由机器人主人发送 `#抖音安装依赖`。该命令安装或更新当前平台的预编译文件，已安装且校验一致时跳过下载。安装期间请等待完成后再扫码或续火。

锅巴新增“依赖安装”配置，可选择 GitHub 直连或镜像。默认直连，镜像模式会将地址拼为 `镜像前缀/https://github.com/…`。命令行安装和聊天命令共用这份设置，保存后下一次安装生效。此设置用于预编译文件下载。

```yaml
download:
  githubMode: direct  # direct 或 mirror
  githubMirror: ""    # mirror 模式填写完整 HTTP/HTTPS 前缀
```

更新插件后，再执行一次安装命令。已安装文件与 `bridge/release.json` 匹配时会跳过下载。离线安装可从清单中 `tag` 对应的 Release 下载单独的 `jumpbyte-系统-架构` 文件（Windows 带 `.exe`），在插件目录运行 `node bridge/install.mjs 文件路径`。

### 从源码构建

其他平台或自行修改桥接代码时，在插件目录运行 `pnpm run build:jumpbyte`。需要 Git、Go 1.25 或更高版本，并能访问 GitHub 和 Go 模块源。可通过 `GO_BINARY` 指定 Go 可执行文件路径。构建脚本使用固定的 JumpByte 提交 `b252442`，生成 `artifacts/jumpbyte`（Windows 带 `.exe`）。

维护者运行 `pnpm run release:jumpbyte` 可生成六个平台的桥接文件、完整 ZIP 包和校验清单。将 `bridge/release.json` 随源码提交，在其 `tag` 对应的 GitHub Release 上传 `artifacts/release/` 下的文件。

## 快速上手

1. **配置网页访问地址**（如需在手机或其他设备上打开配置页）：在 Guoba 或 `config/config.yaml` 中填写 `web.baseUrl`。
2. **添加抖音账号**：向机器人发送 `#抖音添加账号`，打开机器人返回的一次性链接。
3. **登录并选择会话**：在网页中点击“JumpByte 扫码登录”并用抖音 App 确认（或粘贴 Cookie JSON），再点击“从抖音读取好友/群列表”勾选目标会话，保存提交。
4. **验证续火**：发送 `#抖音续火` 手动测试，确认发送正常后即可交给每日定时任务自动执行。

## 命令一览

发送 `#抖音续火帮助`（或 `#抖音续火 帮助`）可在聊天中随时查看命令卡片。

### 账号管理

| 命令 | 权限 | 范围 | 说明 |
| --- | --- | --- | --- |
| `#抖音添加账号` | 全部 | 群聊 / 私聊 | 生成一次性网页链接，添加新账号 |
| `#抖音账号列表` | 全部 | 群聊 / 私聊 | 查看自己的账号别名与目标会话数 |
| `#抖音修改账号 账号名` | 全部 | 仅私聊 | 生成一次性修改链接，可更新会话、模板、邮箱或 Cookie |
| `#抖音删除账号 账号名` | 全部 | 群聊 / 私聊 | 删除自己的指定账号 |
| `#抖音取消添加` | 全部 | 群聊 / 私聊 | 撤销当前未使用的配置链接（主人同时撤销管理会话） |

### 续火执行

| 命令 | 权限 | 范围 | 说明 |
| --- | --- | --- | --- |
| `#抖音续火`（可简写 `#续火`） | 全部 | 群聊 / 私聊 | 执行自己名下的全部账号 |
| `#抖音续火 账号名` | 全部 | 群聊 / 私聊 | 仅执行自己的指定账号 |
| `#抖音续火 全部` | 仅主人 | 群聊 / 私聊 | 执行数据库内全部用户的账号 |
| `#抖音续火帮助` | 全部 | 群聊 / 私聊 | 查看帮助清单 |

### 邮件通知

| 命令 | 权限 | 范围 | 说明 |
| --- | --- | --- | --- |
| `#抖音设置邮箱 邮箱` | 全部 | 仅私聊 | 设置失败通知收件邮箱 |
| `#抖音成功邮件开启` | 全部 | 仅私聊 | 开启续火成功邮件通知（需先设置邮箱） |
| `#抖音成功邮件关闭` | 全部 | 仅私聊 | 关闭续火成功邮件通知 |
| `#抖音邮箱` | 全部 | 仅私聊 | 查看当前收件邮箱与开关状态 |
| `#抖音清除邮箱` | 全部 | 仅私聊 | 清除收件邮箱并关闭邮件通知 |

### 主人管理与更新

| 命令 | 权限 | 范围 | 说明 |
| --- | --- | --- | --- |
| `#抖音管理账号` | 仅主人 | 仅私聊 | 打开管理网页，支持搜索、分页查看、编辑与删除全部账号 |
| `#抖音默认模板` | 仅主人 | 仅私聊 | 打开可视化编辑器修改全局默认消息模板 |
| `#抖音安装依赖` | 仅主人 | 群聊 / 私聊 | 安装或更新当前平台的 JumpByte 预编译文件 |
| `#抖音插件更新` | 仅主人 | 群聊 / 私聊 | 更新本插件 |
| `#抖音插件强制更新` | 仅主人 | 群聊 / 私聊 | 丢弃本地改动后强制更新 |
| `#抖音插件更新日志` | 全部 | 群聊 / 私聊 | 查看插件提交日志 |

## 账号与会话配置

### 登录方式

- **JumpByte 扫码登录（推荐）**：在配置页点击“JumpByte 扫码登录”，使用抖音 App 扫码并确认。如触发短信二次验证，按页面提示输入验证码即可。每次新发起扫码都会使用新的设备 ID。
- **手动导入 Cookie**：粘贴 Cookie-Editor 导出的 JSON 数组，或选择本地 `.txt` 文件读取（文件仅在浏览器本地读取，不会直接上传）。修改已有账号时，Cookie 留空表示保留原值。

<details>
<summary>手动获取 Cookie 教程（Cookie-Editor）</summary>

1. 在 Chrome 或 Edge 安装 Cookie-Editor：[Chrome 商店](https://chromewebstore.google.com/detail/cookie-editor/hlkenndednhfkekhgcdicdfddnkalmdm) / [Edge 商店](https://microsoftedge.microsoft.com/addons/detail/cookieeditor/neaplmfkghagebokkhpjpoebhdledlfi)。
2. 打开 [抖音聊天页](https://www.douyin.com/chat) 并登录账号。
3. 点击浏览器右上角的 Cookie-Editor 图标，选择 `Export` -> `JSON`，复制导出的完整数组。

![cookie](https://github.com/bling-yshs/douyin-auto-spark/blob/main/assets/readme/cookie.png?raw=true)

导出格式示例：

```json
[
  {
    "domain": ".douyin.com",
    "expirationDate": 1800175766.87008,
    "hostOnly": false,
    "httpOnly": false,
    "name": "UIFID",
    "path": "/",
    "sameSite": "no_restriction",
    "secure": true,
    "session": false,
    "storeId": null,
    "value": "xxx"
  }
]
```

</details>

### 目标会话与匹配规则

- 填写目标会话时，每行输入一个完整名称，或粘贴 JSON 字符串数组；名称中的逗号、顿号会完整保留，不会被拆分。
- 在网页中点击“从抖音读取好友/群列表”后，插件会按每页 20 条分页读取会话（最多 500 条），并与好友列表合并去重。勾选后会自动以 JSON 数组写回文本框。
- 名称优先级：好友优先使用抖音备注名，其次为昵称；若缺少名称，则回退为好友 UID 或群会话 ID。
- 重名保护：如果多个好友或群聊同名而无法区分，续火时会跳过该名称并记为失败，避免发错对象；建议在抖音中为其设置唯一备注名。
- 凭据校验：运行时会验证 Cookie 与 UID，若登录态失效，请私聊发送 `#抖音修改账号 账号名` 重新扫码更新。

## 消息模板

### 生效优先级

1. 账号专属模板（在添加/修改账号网页中填写）。
2. 全局默认模板（Guoba、`#抖音默认模板` 或 `config/config.yaml` 中的 `message.template`）。
3. 随机一言（前两者均留空时启用，由 `message.includeSource` 控制是否附带 `——「出处」`）。

### 可视化编辑

- **配置网页与 `#抖音默认模板`**：提供占位符插入、图链添加、本地图片上传、抖音小表情选择和实时发送预览（预览使用示例数据，不会真正发消息）。
- **原版 Guoba 集成**：在 Guoba 的“默认消息模板”字段直接渲染可视化编辑器，不修改 Guoba-Plugin 磁盘文件；更新插件后重启云崽并刷新 Guoba 页面即可生效。

### 可用占位符

| 占位符 | 说明 | 示例值 |
| --- | --- | --- |
| `{{account}}` | 当前账号别名 | `小号` |
| `{{friend}}` | 当前目标会话名 | `张三` |
| `{{yiyan}}` | 随机一言正文 | `愿你成为自己的太阳` |
| `{{from}}` | 该条一言出处 | `《夏目友人帐》` |
| `{{date}}` | 东八区日期（`YYYY-MM-DD`） | `2026-09-01` |
| `{{time}}` | 东八区时间（`HH:mm`） | `09:30` |
| `{{weekday}}` | 中文星期 | `星期二` |

- 占位符区分大小写，两侧允许空格（如 `{{ friend }}`）。写错占位符时，网页与 Guoba 均会阻止保存；直接改写 `config.yaml` 导致错误时，仅影响使用默认模板的账号。
- 同一份模板发往多个会话时，`{{friend}}` 按会话分别替换，`{{yiyan}}` 与 `{{from}}` 每次独立随机抽取；未使用一言占位符时不会加载一言。

### 图片、小表情与换行

- **图片**：使用 `{{image:https://example.com/image.png}}`，上传本地图片后自动生成 `{{image:local:<hash>.<ext>}}`。支持 PNG、JPEG、GIF、WebP，单张不超过 5 MB，单份模板最多 10 张。图片会作为独立消息发送。
- **小表情**：使用内置图片目录，简写格式如 `{{emoji:weixiao}}`，单份模板最多 20 个。发送时与前后文字合并为同一条消息，换行保持原样。
- **长度与换行**：单份模板最多 64000 个字符。换行可直接回车或写字面 `\n`（YAML 中推荐用单引号包裹以保留 `\n` 交由插件转换）。

示例模板：

```yaml
message:
  template: '{{friend}}，今天的火花到账啦🔥\n{{yiyan}}\n——「{{from}}」\n{{date}} {{weekday}}'
```

实际发出效果：

```text
张三，今天的火花到账啦🔥
愿你成为自己的太阳
——「《夏目友人帐》」
2026-09-01 星期二
```

## 配置说明

配置文件位于 `config/config.yaml`（首次启动会自动从 `config/default_config.yaml` 生成并补全缺失项），也可在 Guoba 面板中直接修改。除标注“需重启”的选项外，其余配置保存后自动热重载。

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `download.githubMode` | `direct` | 预编译文件下载方式，可选 `direct` 或 `mirror` |
| `download.githubMirror` | `""` | GitHub 镜像前缀，直连时忽略 |
| `schedule.enabled` | `true` | 是否启用定时续火 |
| `schedule.cron` | `0 10 0 * * *` | 6 段 Cron（秒 分 时 日 月 周），按东八区（`Asia/Shanghai`）执行 |
| `message.includeSource` | `true` | 模板留空回落随机一言时，是否附带出处 |
| `message.template` | 默认火花模板 | 全局默认消息模板 |
| `web.mountToTrss` | `true` | `true` 挂载到 TRSS HTTP 服务（`/douyin-auto-spark`）；`false` 启用独立端口（**需重启**） |
| `web.standalonePort` | `3065` | 独立网页服务端口（**需重启**） |
| `web.standaloneHost` | `""` | 独立模式监听地址，留空自动判断（**需重启**） |
| `web.baseUrl` | `""` | 机器人发出的网页链接前缀 |
| `web.linkExpiresMinutes` | `10` | 配置链接与管理链接的有效分钟数 |
| `web.recallSetupMessageOnComplete` | `false` | 账号保存成功后是否自动撤回链接消息 |
| `web.setupMessageRecallSeconds` | `0` | 链接发出后自动撤回秒数，`0` 表示不自动撤回 |
| `smtp.enabled` | `false` | 是否启用 SMTP 邮件通知 |
| `smtp.host` / `port` / `secure` | `smtp.qq.com` / `465` / `true` | SMTP 服务器地址、端口与 SSL 开关 |
| `smtp.username` / `password` / `from` | `""` | SMTP 账号、邮箱授权码与发件人地址 |
| `render.enabled` | `true` | 帮助、账号列表和续火结果是否以图片卡片输出，关闭后回退纯文字 |

### 网页访问地址（`web.baseUrl`）

`web.baseUrl` 只决定机器人发出的链接地址，不改变服务实际监听位置。请填写**打开链接的那台设备**能访问到的完整地址（必须带 `http://` 或 `https://`，端口与实际服务一致）：

```yaml
web:
  # 局域网内手机访问：填机器人所在主机的内网 IP 与端口
  baseUrl: "http://192.168.1.10:2536"
  # 公网域名或反向代理：填对外暴露的 HTTPS 地址
  # baseUrl: "https://bot.example.com"
```

- **留空回落**：挂载模式取云崽对外地址 `Bot.url`；独立模式取 `http://127.0.0.1:<standalonePort>`（仅本机可访问，手机访问时必须显式填写）。
- **独立模式监听**：`web.standaloneHost` 留空时，若 `baseUrl` 为空或指向本机则仅监听 `127.0.0.1`，否则监听全部网卡。
- **反向代理 / Docker**：反代需将 `/douyin-auto-spark` 转发至云崽端口；Docker 部署时请填写宿主机 IP 与映射端口。

### SMTP 邮件通知

管理员在 `config/config.yaml` 或 Guoba 中配置发件服务器后，用户可私聊发送 `#抖音设置邮箱 邮箱` 绑定个人收件箱：

```yaml
smtp:
  enabled: true
  host: smtp.qq.com
  port: 465
  secure: true
  username: your@qq.com
  password: 邮箱授权码
  from: your@qq.com
```

- 绑定邮箱后默认接收失败通知；成功通知需在配置页勾选或私聊发送 `#抖音成功邮件开启`。
- 邮件按用户隔离，只包含当前用户自己账号的发送结果或报错。

## 运行机制与安全说明

### 执行与回执

- **串行保护**：同一时间只执行一轮续火。上一轮未结束时，手动 `#抖音续火` 会提示稍后再试，定时任务则排队等待。
- **错误隔离**：单个账号失效或单个会话发送失败不会中断其他账号和会话。
- **结果推送**：定时任务结束后，插件会尝试私聊通知对应用户，并向机器人主人发送全量汇总。
- **回执判定**：发送使用 JumpByte HTTP 通道，仅在返回正常业务状态、有效消息 ID 且无拒绝审核码时计为成功（审核中 `10502` 视为已提交）。每次读取列表或续火结束后都会关闭对应的本地桥接进程。

### 数据与安全

- **本地数据**：账号与 Cookie 存储在 `data/data.db`，上传的模板图片保存在 `data/template-images/`，请限制服务器文件权限并做好备份。
- **一次性链接**：挂载模式会将 `/douyin-auto-spark` 加入云崽 `skip_auth`，访问安全依赖一次性随机 token（提交即失效，超时自动过期）。管理链接使用独立会话，重复获取会撤销旧链接。
- **传输安全**：配置页会提交 Cookie 和短信验证码，非本机地址使用明文 `http://` 时插件会在日志中告警；公网访问请务必使用 HTTPS 反向代理，并避免转发一次性链接。
