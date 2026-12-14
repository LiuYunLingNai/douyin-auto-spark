# 部署与备份

## 环境

使用支持 `addCleanup` 的 TRSS-Yunzai 和 Node.js 22.13+（建议 24）。运行时使用 `node:sqlite`、Express 5、YAML。插件放在 `plugins/douyin-auto-spark`。如宿主未安装依赖，在云崽根目录执行 `pnpm install`。锅巴可选，扩展页按 Guoba-Plugin Next 2.1.0 的接口开发。

Windows 本机构建使用 `artifacts/jumpbyte.exe`，Unix 使用 `artifacts/jumpbyte` 并赋予运行权限。插件按需启动子进程，无需单独运行网关。使用与当前架构匹配的原生文件可免装 Go。

## 从源码构建

在云崽根目录准备 `jumpbyte-bot` 的 Git 仓库，需要包含提交 `b2524422524343b18e8af047ac36887b448c3daf`。也可设置 `JUMPBYTE_SOURCE` 指向仓库。准备 Git 和 Go 1.25+，Windows 优先查找该仓库下 `go/bin/go.exe`，也可指定环境变量 `GO_BINARY`。首次构建需要 Go 依赖缓存或联网下载依赖。

```sh
# 仅当本地缺少上游仓库时执行
 git clone https://github.com/sisi0318/jumpbyte-bot.git jumpbyte-bot
cd plugins/douyin-auto-spark
npm run build:jumpbyte
npm test
```

只读取固定提交的文件，临时源码在 `.build/`。`artifacts/native.json` 保存版本与 SHA-256。`npm run release:jumpbyte` 为 Windows、Linux、macOS 的 amd64 和 arm64 交叉编译，产物带平台后缀，配套 `release.json`。部署时核对摘要，将目标平台文件按上面的运行时名称放入 artifacts。无 native.json 时诊断页的构建提交为 null。

## 配置与启动

默认值见 `config/default_config.yaml`。锅巴保存后写入 `config/config.yaml`，手动编辑后重启生效。端口与监听地址需重启。每个数据目录只运行一个插件进程。使用云崽自身的重启方式加载插件，不单独执行 index.js。默认 `127.0.0.1:3065`，`web.baseUrl` 留空生成本机链接。提供给其他人时设置独立 HTTPS 域名，例如 `https://spark.example.org`，不含子路径。仅把个人站点反代至插件，锅巴另行管理。

```nginx
# 放在已配置证书的 HTTPS server 块中
location / {
    proxy_pass http://127.0.0.1:3065;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 240s;
    client_max_body_size 7m;
}
```

`web/dist/index.html` 缺失时根路径返回 503 提示，个人 API 仍可运行。未登录访问 `GET /api/v1/auth/me` 应返回 401。锅巴页面资产齐备后在扩展页面管理中重新扫描。管理接口只应通过受信任的锅巴面板访问。

## 数据与恢复

登录信息用 AES-256-GCM 加密，密钥位于云崽 `data/douyin-auto-spark/secret.key`，与 SQLite 文件分开。限制该目录只允许服务账号读写，Windows 请同时检查 ACL。停机后完整备份该目录和插件配置，密钥需妥善保管，丢失后不能解密，勿将其或数据库发给前端开发者。恢复时还原整个目录，保留 `spark.sqlite` 和对应 WAL 文件。私聊链接和网页会话仅存内存，重启后重新获取。

执行记录默认留 30 天，审计默认留 90 天。删除账号会清理关联的会话与发送记录，重新绑定后不会沿用旧的每日去重信息。重启只追赶当天遗漏的定时任务。处理中断的已发请求记为结果不确定，未开始的手动任务需用户重新发起。系统不判断用户通过抖音客户端自行发送的消息。

## 安装与更新图片桥接

完整离线包解压到云崽 `plugins` 目录，按宿主要求装好 Node 依赖，加载插件后由主人发送 `#抖音安装依赖`。也可在启动云崽前于插件目录运行 `npm run install:jumpbyte`。此命令只安装 JumpByte 桥接。单独下载的文件可用 `node bridge/install.mjs 文件路径` 安装。不要把上游的独立网关程序放到此位置。

发布者运行 `npm run release:jumpbyte` 后保留 `bridge/release.json`，按清单内的 `tag` 发布六个同名平台文件。下载源为 LiuYunLingNai/douyin-auto-spark 的 GitHub Releases。安装程序比对本机文件、离线平台文件或下载文件的 SHA-256。校验失败时保留原程序。旧模板无需修改，数据库首次加载会添加图片与分段进度表。图片保存在账号所属用户的数据库记录中，备份和访问控制需一并覆盖。
