# 个人 API 2.0

从插件路由生成。完整字段见 [OpenAPI](openapi.yaml) 和 [TypeScript](types.d.ts)。

基地址为同源 `/api/v1`。除兑换外都需要 `Authorization: Bearer <token>`。GET 使用查询字符串，其余使用 JSON 对象，默认最大 512 KiB，图片上传请求最大 7 MiB，单张图片解码后最大 5 MiB。参数末尾 ! 表示必填，发送时去掉 !。路径里的 :id 指相应资源的内部 ID，:cid 使用 URL 编码的 convId。所有 ID 均传字符串。

| 方法 | 路径 | 用途 | 参数 | 成功 data |
|---|---|---|---|---|
| POST | `/images` | 上传本人图片，传纯 Base64 | base64! | ImageUpload |
| POST | `/images/import` | 从公开 HTTPS 直链导入本人图片 | url! | ImageUpload |
| GET | `/images` | 本人图片列表 | — | ImageItem[] |
| GET | `/images/:id` | 预览本人图片 | — | ImageData |
| DELETE | `/images/:id` | 删除未使用的图片 | — | Saved |
| POST | `/auth/exchange` | 兑换私聊链接 | ticket! | Session |
| GET | `/auth/me` | 当前身份 | — | User |
| POST | `/auth/logout` | 退出并关闭本会话扫码 | — | Saved |
| GET | `/dashboard` | 本人今日统计 | — | Dashboard |
| GET | `/accounts` | 账号列表 | — | Account[] |
| GET | `/accounts/:id` | 账号详情 | — | Account |
| PATCH | `/accounts/:id` | 修改账号 | name,time,enabled,template,sparkEmojiUrl | Account |
| DELETE | `/accounts/:id` | 解绑本人账号，confirm 填账号 ID | confirm! | Saved |
| POST | `/accounts/:id/check` | 检查登录 | — | Checked |
| POST | `/login` | 新绑定传 name，重登传 accountId | name,accountId | Job |
| GET | `/login/:id` | 扫码进度 | — | Login |
| POST | `/login/:id/verify` | 提交二次验证 | code! | Login |
| DELETE | `/login/:id` | 取消登录 | — | Cancelled |
| GET | `/accounts/:id/conversations` | 缓存会话 | page,size,kind,selected,search | Conversations |
| POST | `/accounts/:id/conversations/sync` | 同步会话，partial 表示列表不完整 | — | Sync |
| PATCH | `/accounts/:id/conversations/:cid` | 设置会话 | remark,selected,template | Saved |
| PUT | `/accounts/:id/targets` | 全量覆盖已选会话 ID | convIds! | Targets |
| GET | `/templates` | 个人模板列表 | — | Template[] |
| POST | `/templates` | 新建模板 | name!,template! | Template |
| PATCH | `/templates/:id` | 修改模板 | name,template | Template |
| DELETE | `/templates/:id` | 删除模板 | — | Saved |
| GET | `/templates/variables` | 模板变量 | — | Variables |
| POST | `/templates/preview` | 文本预览 | template!,friend,account | Preview |
| GET | `/yiyan` | 随机一言 | — | Quote |
| POST | `/spark/run` | 执行续火，空对象表示本人全部账号 | accountId,convIds | Job |
| GET | `/tasks/:id` | 任务进度 | — | Task |
| GET | `/tasks/:id/results` | 会话执行明细 | page,size,status,accountId | Results |
| POST | `/tasks/:id/retry` | 重试今日明确失败的已选会话 | — | Job |
| GET | `/history` | 任务历史 | page,size,day,source,accountId,status | History |
| GET | `/statistics` | 本人趋势 | days | Trend[] |

成功返回 HTTP 200 及 `{"code":0,"message":"ok","data":{"saved":true}}`。失败格式为 `{"code":401,"message":"链接或登录已失效","data":null}`。400 参数错误，401 重新获取个人链接，403 用户已停用，404 记录不存在或不属于本人，409 冲突，413 请求过大，500 内部异常，502 桥接异常。前端根据 HTTP 状态处理并以纯文本展示 message。

分页从 1 开始，每页默认 20 条，最大 200 条。day 为北京时间 YYYY-MM-DD，time 为 HH:mm。时间戳单位为毫秒，lastMessage 使用上游 Unix 秒，0 表示未知。统计 days 可选 7 或 30。
