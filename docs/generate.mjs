import fs from "node:fs"
import { stringify } from "yaml"
import { routes } from "../server/index.js"
import { variables } from "../core/template.js"
const out = (name, content) => fs.writeFileSync(new URL(name, import.meta.url), content)
const string = { type: "string" },
  integer = { type: "integer" },
  boolean = { type: "boolean" },
  nullable = { type: ["string", "null"] },
  date = { type: ["integer", "null"] }
const enumeration = (...values) => ({ type: "string", enum: values })
const array = items => ({ type: "array", items })
const ref = name => ({ $ref: `#/components/schemas/${name}` })
const object = (properties, required = Object.keys(properties)) => ({
  type: "object",
  properties,
  required,
})
const page = item => object({ page: integer, size: integer, total: integer, items: array(item) })
const login = enumeration("online", "expired", "unknown"),
  kind = enumeration("friend", "group"),
  source = enumeration("scheduled", "manual", "retry"),
  status = enumeration("queued", "sending", "success", "failed", "skipped", "unknown", "cancelled")
const sent = {
    success: integer,
    failed: integer,
    skipped: integer,
    unknown: integer,
    cancelled: integer,
  },
  counts = { ...sent, total: integer, completed: integer }
const schemas = {
  Session: object({ token: string, accountId: nullable, expires: integer }),
  User: object({
    id: string,
    adapter: string,
    bot: string,
    qq: string,
    nickname: string,
    disabled: integer,
    created: integer,
    lastSeen: integer,
  }),
  Saved: object({ saved: boolean }),
  Dashboard: object({
    day: string,
    targets: object({ total: integer, friends: integer, groups: integer }),
    accounts: object({ total: integer, online: integer, expired: integer }),
    sent: object(sent),
    lastScheduled: date,
    nextScheduled: date,
  }),
  Account: object({
    id: string,
    uid: string,
    name: string,
    nickname: string,
    enabled: boolean,
    paused: boolean,
    login,
    time: string,
    template: string,
    created: integer,
    error: string,
    targets: integer,
    sparkEmojiConfigured: boolean,
    sparkEmojiExpires: date,
  }),
  Checked: object({ login }),
  Job: object({ id: string }),
  Login: object(
    {
      id: string,
      status: enumeration(
        "queued",
        "starting",
        "qr",
        "scanned",
        "verify",
        "verifying",
        "success",
        "failed",
      ),
      qr: string,
      message: string,
      accountId: nullable,
      expires: integer,
    },
    ["id", "status", "accountId", "expires"],
  ),
  Cancelled: object({ cancelled: boolean }),
  Conversation: object({
    convId: string,
    kind,
    name: string,
    avatar: string,
    lastMessage: integer,
    selected: boolean,
    remark: string,
    template: string,
    today: { anyOf: [status, { type: "null" }] },
  }),
  Conversations: page(ref("Conversation")),
  Sync: object({ count: integer, partial: boolean }),
  Targets: object({ count: integer }),
  Template: object({ id: string, name: string, template: string }),
  Variables: object(Object.fromEntries(Object.keys(variables).map(k => [k, string]))),
  Preview: object({
    text: string,
    parts: array(object({ type: enumeration("text", "image", "sparkEmoji"), value: string })),
  }),
  ImageItem: object({ id: string, mime: string, bytes: integer, created: integer }),
  ImageUpload: object({ id: string, marker: string }),
  ImageData: object({ dataUrl: string }),
  Quote: object({ yiyan: string, from: string }),
  Task: object({
    id: string,
    feedbackCode: string,
    version: string,
    day: string,
    source,
    status: enumeration("running", "finished", "interrupted"),
    created: integer,
    finished: date,
    ...counts,
    errors: array(
      object({
        reason: string,
        httpStatus: date,
        bizCode: string,
        checkCode: string,
        detail: string,
        count: integer,
      }),
    ),
    accounts: array(object({ accountId: string, name: string, ...counts })),
  }),
  Results: page(
    object({
      accountId: string,
      convId: string,
      name: string,
      kind,
      status,
      reason: string,
      httpStatus: date,
      bizCode: string,
      checkCode: string,
      detail: string,
      updated: integer,
    }),
  ),
  History: page(ref("Task")),
  Trend: object({
    day: string,
    ...sent,
    friends: integer,
    groups: integer,
    manual: integer,
    scheduled: integer,
    avgMs: integer,
    active: integer,
    newAccounts: integer,
    newUsers: integer,
    successRate: { type: ["number", "null"] },
  }),
  Error: object({ code: integer, message: string, data: { type: "null" } }),
}
const returns = {
  "GET /images": "ImageItem[]",
  "GET /images/:id": "ImageData",
  "POST /images": "ImageUpload",
  "POST /images/import": "ImageUpload",
  "DELETE /images/:id": "Saved",
  "POST /auth/exchange": "Session",
  "GET /auth/me": "User",
  "POST /auth/logout": "Saved",
  "GET /dashboard": "Dashboard",
  "GET /accounts": "Account[]",
  "GET /accounts/:id": "Account",
  "PATCH /accounts/:id": "Account",
  "DELETE /accounts/:id": "Saved",
  "POST /accounts/:id/check": "Checked",
  "POST /login": "Job",
  "GET /login/:id": "Login",
  "POST /login/:id/verify": "Login",
  "DELETE /login/:id": "Cancelled",
  "GET /accounts/:id/conversations": "Conversations",
  "POST /accounts/:id/conversations/sync": "Sync",
  "PATCH /accounts/:id/conversations/:cid": "Saved",
  "PUT /accounts/:id/targets": "Targets",
  "GET /templates": "Template[]",
  "POST /templates": "Template",
  "PATCH /templates/:id": "Template",
  "DELETE /templates/:id": "Saved",
  "GET /templates/variables": "Variables",
  "POST /templates/preview": "Preview",
  "GET /yiyan": "Quote",
  "POST /spark/run": "Job",
  "GET /tasks/:id": "Task",
  "GET /tasks/:id/results": "Results",
  "POST /tasks/:id/retry": "Job",
  "GET /history": "History",
  "GET /statistics": "Trend[]",
}
const spec = {
  openapi: "3.1.0",
  info: { title: "douyin-auto-spark 个人 API", version: "2.0.0" },
  servers: [{ url: "/api/v1" }, { url: "/douyin-auto-spark/api/v1" }],
  components: { securitySchemes: { bearer: { type: "http", scheme: "bearer" } }, schemas },
  security: [{ bearer: [] }],
  paths: {},
}
const typeMap = {
  page: { type: "integer", minimum: 1, default: 1 },
  size: { type: "integer", minimum: 1, maximum: 200, default: 20 },
  days: { type: "integer", enum: [7, 30] },
  convIds: array(string),
  kind,
  status,
  source,
  selected: boolean,
  enabled: boolean,
  time: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" },
  code: { type: "string", pattern: "^\\d{4,10}$" },
}
const json = schema => ({ "application/json": { schema } })
const lines = []
for (const [method, route, summary, fields] of routes) {
  const path = route.replace(/:(\w+)/g, "{$1}"),
    name = returns[`${method} ${route}`]
  if (!name || !schemas[name.replace("[]", "")]) throw Error(route)
  const result = name.endsWith("[]") ? array(ref(name.slice(0, -2))) : ref(name)
  const op = {
    summary,
    parameters: [...route.matchAll(/:(\w+)/g)].map(m => ({
      name: m[1],
      in: "path",
      required: true,
      schema: string,
    })),
    responses: {
      200: {
        description: "成功",
        content: json(object({ code: { const: 0 }, message: string, data: result })),
      },
      default: { description: "失败，code 为 HTTP 状态码", content: json(ref("Error")) },
    },
  }
  if (route === "/auth/exchange") op.security = []
  const keys = fields.split(",").filter(Boolean)
  if (method === "GET")
    for (const k of keys) op.parameters.push({ name: k, in: "query", schema: typeMap[k] || string })
  else if (keys.length) {
    const required = keys.filter(k => k.endsWith("!")).map(k => k.slice(0, -1))
    const schema = object(
      Object.fromEntries(keys.map(k => k.replace("!", "")).map(k => [k, typeMap[k] || string])),
      required,
    )
    schema.additionalProperties = false
    if (route === "/login") schema.oneOf = [{ required: ["accountId"] }, { required: ["name"] }]
    if (route === "/spark/run") schema.dependentRequired = { convIds: ["accountId"] }
    op.requestBody = {
      required: !!required.length || route === "/login" || route === "/spark/run",
      content: json(schema),
    }
  }
  ;(spec.paths[path] ??= {})[method.toLowerCase()] = op
  lines.push(`| ${method} | \`${route}\` | ${summary} | ${fields || "—"} | ${name} |`)
}
out("openapi.yaml", stringify(spec, { aliasDuplicateObjects: false, lineWidth: 120 }))
out(
  "API.md",
  `# 个人 API 2.0

从插件路由生成。完整字段见 [OpenAPI](openapi.yaml) 和 [TypeScript](types.d.ts)。

基地址为同源 \`/api/v1\`。除兑换外都需要 \`Authorization: Bearer <token>\`。GET 使用查询字符串，其余使用 JSON 对象，默认最大 512 KiB，图片上传请求最大 7 MiB，单张图片解码后最大 5 MiB。参数末尾 ! 表示必填，发送时去掉 !。路径里的 :id 指相应资源的内部 ID，:cid 使用 URL 编码的 convId。所有 ID 均传字符串。

| 方法 | 路径 | 用途 | 参数 | 成功 data |
|---|---|---|---|---|
${lines.join("\n")}

成功返回 HTTP 200 及 \`{"code":0,"message":"ok","data":{"saved":true}}\`。失败格式为 \`{"code":401,"message":"链接或登录已失效","data":null}\`。400 参数错误，401 重新获取个人链接，403 用户已停用，404 记录不存在或不属于本人，409 冲突，413 请求过大，500 内部异常，502 桥接异常。前端根据 HTTP 状态处理并以纯文本展示 message。

分页从 1 开始，每页默认 20 条，最大 200 条。day 为北京时间 YYYY-MM-DD，time 为 HH:mm。时间戳单位为毫秒，lastMessage 使用上游 Unix 秒，0 表示未知。统计 days 可选 7 或 30。\n`,
)
// Emit the response types from the exact same JSON schemas as OpenAPI.
function ts(schema) {
  if (schema.$ref) return schema.$ref.split("/").at(-1)
  if (schema.enum) return schema.enum.map(v => JSON.stringify(v)).join(" | ")
  if (schema.anyOf) return schema.anyOf.map(ts).join(" | ")
  if (Array.isArray(schema.type)) return schema.type.map(type => ts({ type })).join(" | ")
  if (schema.type === "integer") return "number"
  if (schema.type === "array") return `Array<${ts(schema.items)}>`
  if (schema.type === "object")
    return `{\n${Object.entries(schema.properties)
      .map(
        ([k, v]) =>
          `  ${k}${schema.required.includes(k) ? "" : "?"}: ${ts(v).replaceAll("\n", "\n  ")}`,
      )
      .join("\n")}\n}`
  return schema.type
}
const types = Object.entries(schemas)
  .map(([k, v]) => `export type ${k} = ${ts(v)}`)
  .join("\n")
const requests = Object.entries(returns)
  .map(([route, name]) => `  '${route}': ${name}`)
  .join("\n")
out(
  "types.d.ts",
  `// Generated by docs/generate.mjs. Do not edit this file directly.
${types}
export type ResponseData = {
${requests}
}
export type ApiReply<T> = {code: 0, message: string, data: T} | Error
${fs.readFileSync(new URL("extensions.ts.txt", import.meta.url), "utf8")}`,
)
