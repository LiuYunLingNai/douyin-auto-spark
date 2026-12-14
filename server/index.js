import express from "express"
import path from "node:path"
import fs from "node:fs"
import { root, id, text, check, found, Problem, errorText } from "../core/common.js"
import { overview, statistics } from "../core/statistics.js"
import { preview, variables, quote } from "../core/template.js"
function edit(s, u, b, key) {
  const old = key ? found(s.db.one("SELECT * FROM templates WHERE id=? AND userId=?", key, u)) : {}
  const r = {
    id: key || id(),
    name: text(b.name ?? old.name, 64),
    template: s.images.validate(u, text(b.template ?? old.template)),
  }
  if (key)
    s.db.run(
      "UPDATE templates SET name=?,template=? WHERE id=? AND userId=?",
      r.name,
      r.template,
      key,
      u,
    )
  else s.db.run("INSERT INTO templates VALUES(?,?,?,?)", r.id, u, r.name, r.template)
  return r
}
// The documentation generator consumes the same route definitions as Express.
export const routes = [
  [
    "POST",
    "/images",
    "上传本人图片，传纯 Base64",
    "base64!",
    ({ s, u, b }) => s.images.create(u, b.base64),
  ],
  ["POST", "/images/import", "从公开 HTTPS 直链导入本人图片", "url!", ({ s, u, b }) =>
    s.images.fromUrl(u, b.url)],
  ["GET", "/images", "本人图片列表", "", ({ s, u }) => s.images.list(u)],
  ["GET", "/images/:id", "预览本人图片", "", ({ s, u, a }) => s.images.data(u, a)],
  ["DELETE", "/images/:id", "删除未使用的图片", "", ({ s, u, a }) => s.images.remove(u, a)],
  [
    "POST",
    "/auth/exchange",
    "兑换私聊链接",
    "ticket!",
    ({ s, b }) => s.account.exchange(text(b.ticket, 100)),
  ],
  ["GET", "/auth/me", "当前身份", "", ({ s, u }) => s.account.user(u)],
  [
    "POST",
    "/auth/logout",
    "退出并关闭本会话扫码",
    "",
    ({ s, key }) => {
      s.account.logout(key)
      return { saved: true }
    },
  ],
  ["GET", "/dashboard", "本人今日统计", "", ({ s, u }) => overview(s, u)],
  ["GET", "/accounts", "账号列表", "", ({ s, u }) => s.account.list(u)],
  [
    "GET",
    "/accounts/:id",
    "账号详情",
    "",
    ({ s, u, a }) => found(s.account.list(u).find(x => x.id === a)),
  ],
  [
    "PATCH",
    "/accounts/:id",
    "修改账号",
    "name,time,enabled,template,sparkEmojiUrl",
    ({ s, u, a, b }) => s.account.patch(u, a, b),
  ],
  [
    "DELETE",
    "/accounts/:id",
    "解绑本人账号，confirm 填账号 ID",
    "confirm!",
    ({ s, u, a, b }) => {
      s.account.get(u, a)
      check(b.confirm === a, "请确认解绑")
      s.account.remove(u, a)
      return { saved: true }
    },
  ],
  ["POST", "/accounts/:id/check", "检查登录", "", ({ s, u, a }) => s.account.sync(u, a, true)],
  [
    "POST",
    "/login",
    "新绑定传 name，重登传 accountId",
    "name,accountId",
    ({ s, u, key, b }) => s.account.startLogin(u, key, b),
  ],
  ["GET", "/login/:id", "扫码进度", "", ({ s, u, key, a }) => s.account.login(u, a, key)],
  [
    "POST",
    "/login/:id/verify",
    "提交二次验证",
    "code!",
    ({ s, u, key, a, b }) => s.account.login(u, a, key, "verify", b.code),
  ],
  [
    "DELETE",
    "/login/:id",
    "取消登录",
    "",
    ({ s, u, key, a }) => s.account.login(u, a, key, "cancel"),
  ],
  [
    "GET",
    "/accounts/:id/conversations",
    "缓存会话",
    "page,size,kind,selected,search",
    ({ s, u, a, q }) => s.account.chats(u, a, q),
  ],
  [
    "POST",
    "/accounts/:id/conversations/sync",
    "同步会话，partial 表示列表不完整",
    "",
    ({ s, u, a }) => s.account.sync(u, a),
  ],
  [
    "PATCH",
    "/accounts/:id/conversations/:cid",
    "设置会话",
    "remark,selected,template",
    ({ s, u, a, c, b }) => s.account.editChat(u, a, c, b),
  ],
  [
    "PUT",
    "/accounts/:id/targets",
    "全量覆盖已选会话 ID",
    "convIds!",
    ({ s, u, a, b }) => s.account.targets(u, a, b.convIds),
  ],
  [
    "GET",
    "/templates",
    "个人模板列表",
    "",
    ({ s, u }) => s.db.all("SELECT id,name,template FROM templates WHERE userId=?", u),
  ],
  ["POST", "/templates", "新建模板", "name!,template!", ({ s, u, b }) => edit(s, u, b)],
  ["PATCH", "/templates/:id", "修改模板", "name,template", ({ s, u, a, b }) => edit(s, u, b, a)],
  [
    "DELETE",
    "/templates/:id",
    "删除模板",
    "",
    ({ s, u, a }) => {
      found(s.db.run("DELETE FROM templates WHERE id=? AND userId=?", a, u).changes)
      return { saved: true }
    },
  ],
  ["GET", "/templates/variables", "模板变量", "", () => variables],
  [
    "POST",
    "/templates/preview",
    "文本预览",
    "template!,friend,account",
    ({ s, u, b }) =>
      preview(b, s.cfg.message.includeSource, s.now(), key => s.images.owned(u, key)),
  ],
  ["GET", "/yiyan", "随机一言", "", () => quote()],
  [
    "POST",
    "/spark/run",
    "执行续火，空对象表示本人全部账号",
    "accountId,convIds",
    ({ s, u, b }) => s.runner.start(u, b),
  ],
  ["GET", "/tasks/:id", "任务进度", "", ({ s, u, a }) => s.runner.read(u, a)],
  [
    "GET",
    "/tasks/:id/results",
    "会话执行明细",
    "page,size,status,accountId",
    ({ s, u, a, q }) => s.runner.details(u, a, q),
  ],
  [
    "POST",
    "/tasks/:id/retry",
    "重试今日明确失败的已选会话",
    "",
    ({ s, u, a }) => s.runner.retry(u, a),
  ],
  [
    "GET",
    "/history",
    "任务历史",
    "page,size,day,source,accountId,status",
    ({ s, u, q }) => s.runner.history(u, q),
  ],
  ["GET", "/statistics", "本人趋势", "days", ({ s, u, q }) => statistics(s, u, q.days)],
]
export function api(s, prefix = "") {
  const app = express()
  app.disable("x-powered-by")
  app.use((req, res, next) => {
    res.set({
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    })
    next()
  })
  app.post(
    "/api/v1/images",
    (req, res, next) => {
      s.account.auth(req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1])
      next()
    },
    express.json({ limit: "7mb" }),
  )
  app.use(
    "/api",
    express.json({
      limit: "512kb",
      verify(req, res, buf) {
        req.hasJsonBody = buf.length > 0
      },
    }),
  )
  for (const [method, route, , fields, handler] of routes)
    app[method.toLowerCase()]("/api/v1" + route, async (req, res) => {
      const key = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1]
      const u = route === "/auth/exchange" ? null : s.account.auth(key)
      const b = req.body ?? {},
        q = req.query
      check(
        typeof b === "object" &&
          !Array.isArray(b) &&
          Object.values(q).every(v => typeof v === "string"),
      )
      if (method !== "GET") {
        if (
          req.body === undefined &&
          (req.headers["transfer-encoding"] || Number(req.headers["content-length"]) > 0)
        )
          throw new Problem("请使用 application/json")
        if (route === "/spark/run") check(req.hasJsonBody, "请明确提交发送范围，全部账号请使用 {}")
        if (route === "/login")
          check(
            Object.hasOwn(b, "name") !== Object.hasOwn(b, "accountId"),
            "请提供账号别名或重新登录的账号 ID",
          )
        for (const field of fields.split(","))
          if (field.endsWith("!")) check(Object.hasOwn(b, field.slice(0, -1)), "缺少必要参数")
        const allowed = fields.replaceAll("!", "").split(",")
        check(
          Object.keys(b).every(k => allowed.includes(k)),
          "不支持的字段",
        )
        for (const k of Object.keys(b))
          check(
            k === "convIds"
              ? Array.isArray(b[k]) && b[k].every(i => typeof i === "string")
              : typeof b[k] === (["enabled", "selected"].includes(k) ? "boolean" : "string"),
            "字段类型不匹配",
          )
      }
      const data = await handler({ s, u, b, q, key, a: req.params.id, c: req.params.cid })
      res.json({ code: 0, message: "ok", data })
    })
  app.use("/api", (req, res) =>
    res.status(404).json({ code: 404, message: "未知接口", data: null }),
  )
  const dist = path.join(root, "web/dist")
  app.use(express.static(dist, { redirect: false }))
  app.get("/{*path}", (req, res) => {
    let html
    try {
      html = fs.readFileSync(path.join(dist, "index.html"), "utf8")
    } catch (e) {
      if (e.code !== "ENOENT") throw e
      return res.status(503).type("text").send("续火后端运行中，个人 WebUI 尚未部署。")
    }
    res.type("html").send(html.replace("<head>", `<head><base href="${prefix}/">`))
  })
  app.use((req, res) => res.sendStatus(404))
  app.use((e, req, res, next) => {
    if (res.headersSent) return res.end()
    const code =
      e instanceof Problem
        ? e.status
        : e.type === "entity.too.large"
          ? 413
          : e.status === 400
            ? 400
            : 500
    res.status(code).json({
      code,
      message:
        e instanceof Problem ? errorText(e) : code === 500 ? "服务异常" : "请求格式或大小不正确",
      data: null,
    })
  })
  return app
}
