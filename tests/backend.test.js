import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { once } from "node:events"
import { setImmediate as turn } from "node:timers/promises"
import { createService, attach } from "../core/service.js"
import { bridgeError } from "../core/bridge.js"
import { textView } from "../components/reply.js"
import { renderView } from "../render/index.js"
import { api, routes } from "../server/index.js"
import { queries } from "../guoba/api.js"
import { manage } from "../guoba/actions.js"
import { init } from "../guoba/index.js"
import { supportGuoba } from "../guoba.support.js"
import { preview } from "../core/template.js"
import { config } from "../components/config.js"
import { patterns, dispatch } from "../apps/douyin.js"
const identity = { adapter: "QQ", bot: "123", qq: "456", nickname: "小林" }
const uid = "90071992547409999",
  friend = `0:1:2:${uid}`,
  group = "90071992547409000"
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spark-test-"))
  const ctx = { now: Date.parse("2026-12-14T11:59:01Z"), sent: [], name: "小明", uid }
  const makeWorker = () => {
    let resolve, reject
    return {
      verify(code) {
        assert.equal(code, "123456")
        resolve()
      },
      close() {
        reject?.(bridgeError("cancelled"))
      },
      async request(action, data, event) {
        if (action === "login") {
          event({ event: "qr", qr: "data:image/png;base64,AABB" })
          if (ctx.mfa) {
            event({ event: "verify" })
            await new Promise((ok, fail) => {
              resolve = ok
              reject = fail
            })
          }
          return { cookie: "test-secret", deviceId: "device", uid: ctx.uid, nickname: "测试昵称" }
        }
        if (action === "open") {
          assert.equal(data.cookie, "test-secret")
          if (ctx.expired) throw bridgeError("expired")
          return { nickname: "测试昵称", images: !ctx.oldBridge, sparkEmoji: !ctx.oldBridge }
        }
        if (action === "list")
          return {
            rows: [
              { kind: "friend", convId: friend, name: ctx.name },
              { kind: "group", convId: group, name: "小明" },
            ],
          }
        if (action === "upload") {
          ctx.uploads = (ctx.uploads || 0) + 1
          if (ctx.failUpload) throw ctx.failUpload
          return { uploaded: true }
        }
        if (action === "text" || action === "image" || action === "sparkEmoji") {
          ctx.sent.push(data)
          if (ctx.send) return ctx.send(data)
          return { messageId: "1234" }
        }
        throw Error("unknown action")
      },
    }
  }
  ctx.boot = () => (ctx.s = createService({ dir, makeWorker, now: () => ctx.now, cfg: config() }))
  ctx.boot()
  t.after(async () => {
    await ctx.s.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  ctx.u = ctx.s.account.identify(identity)
  ctx.ticket = () => ctx.s.account.issue(ctx.u).split("ticket=")[1]
  ctx.session = () => ctx.s.account.exchange(ctx.ticket()).token
  ctx.bind = async (name = "主号") => {
    const { account } = ctx.s,
      key = ctx.session()
    const { id } = account.startLogin(ctx.u, key, { name })
    await turn()
    const r = account.login(ctx.u, id, key)
    assert.equal(r.status, "success", r.message)
    return r.accountId
  }
  ctx.ready = async () => {
    const a = await ctx.bind()
    await ctx.s.account.sync(ctx.u, a)
    ctx.s.account.targets(ctx.u, a, [friend, group])
    return a
  }
  ctx.cmd = (action, a) =>
    manage(ctx.s, action, { userId: ctx.u, accountId: a, confirm: `${action}:${a || ctx.u}` })
  return ctx
}
test("原版正则、渲染缺失回退、群聊不暴露详情", async t => {
  const f = fixture(t)
  await f.ready()
  let answer
  const e = {
    bot: { adapter: { id: "QQ" } },
    self_id: 123,
    user_id: 456,
    isGroup: true,
    reply: v => (answer = v),
  }
  for (const msg of [
    "#抖音添加账号",
    "#抖音取消添加",
    "#抖音修改账号 主号",
    "#抖音删除账号 主号",
    "#抖音账号列表",
    "#续火帮助",
    "#抖音续火 主号",
    "#续火",
  ])
    assert.equal(patterns.filter(p => new RegExp(p).test(msg)).length, 1)
  for (const msg of ["#抖音账号列表", "#续火帮助", "#续火 主号"]) {
    await dispatch(f.s, { ...e, msg })
    assert.doesNotMatch(answer, /小明|主号|ticket=/)
  }
  assert.match(answer, /成功 2/)
  assert.equal(f.sent.length, 2)
})
test("手动与定时竞争，跨重启去重，改名保留目标，按北京时间跨天", async t => {
  const f = fixture(t),
    a = await f.ready(),
    { u, s } = f
  s.account.editChat(u, a, friend, { template: "{{friend}}专属" })
  f.name = "新昵称"
  await s.account.sync(u, a)
  assert.throws(() => s.account.targets(u, a, ["unknown"]))
  s.runner.tick()
  assert.equal(s.runner.history(u, {}).total, 0)
  const first = s.runner.start(u)
  f.now += 60000
  s.runner.tick()
  await s.runner.drain()
  assert.equal(s.runner.read(u, first.id).success, 2)
  assert.equal(f.sent.length, 2)
  assert.ok(f.sent.some(c => c.text === "新昵称专属"))
  assert.equal(s.runner.history(u, {}).total, 2)
  assert.equal(s.runner.details(u, first.id, {}).total, 2)
  assert.ok(!s.db.one("SELECT secret FROM accounts").secret.includes("test-secret"))
  await s.close()
  const r = f.boot().runner
  r.tick()
  const again = r.start(u)
  await r.drain()
  assert.equal(r.read(u, again.id).skipped, 2)
  f.now += 86400000
  r.tick()
  await r.drain()
  assert.equal(f.sent.length, 4)
})
test("未知回执当日不补发，明确失败可单独重试", async t => {
  const f = fixture(t)
  await f.ready()
  const { s, u } = f
  f.send = ({ convId }) => {
    throw bridgeError(convId === group ? "timeout" : "rejected")
  }
  const k = s.runner.start(u).id
  await s.runner.drain()
  const r = s.runner.read(u, k)
  assert.equal(r.failed, 1)
  assert.equal(r.unknown, 1)
  f.send = null
  s.runner.retry(u, k)
  await s.runner.drain()
  s.runner.start(u)
  await s.runner.drain()
  assert.equal(f.sent.length, 3)
  assert.equal(f.sent[2].convId, friend)
})
test("停用中断发送、取消队列、使链接和会话失效，恢复保留选项", async t => {
  const f = fixture(t),
    a = await f.ready(),
    { u, s } = f,
    key = f.session(),
    ticket = f.ticket()
  f.send = () => {
    f.cmd("disableUser")
    return { messageId: "123" }
  }
  const k = s.runner.start(u).id
  s.runner.start(u)
  await s.runner.drain()
  assert.equal(f.sent.length, 1)
  assert.throws(() => s.account.identify(identity))
  assert.throws(() => s.runner.start(u))
  f.cmd("enableUser")
  assert.throws(() => s.account.auth(key))
  assert.throws(() => s.account.exchange(ticket))
  assert.equal(s.runner.read(u, k).cancelled, 1)
  assert.equal(s.account.list(u)[0].targets, 2)
  f.cmd("pauseAccount", a)
  s.account.patch(u, a, { enabled: true })
  assert.equal(s.account.list(u)[0].paused, true)
  f.cmd("resumeAccount", a)
  assert.throws(() => manage(s, "deleteUser", { userId: u }))
  f.cmd("unbindAccount", a)
  assert.equal(s.account.list(u).length, 0)
  f.cmd("deleteUser")
  assert.equal(s.db.one("SELECT count(*) n FROM users").n, 0)
  assert.equal(queries["/audit-logs"](s, {}).total, 7)
})
test("模板校验和时区", () => {
  assert.throws(() => preview({ template: "{{image:x}}" }))
  assert.throws(() => preview({ template: "{{unknown}}" }))
  assert.equal(
    preview(
      { template: "{{date}}\\n{{ time }} {{weekday}}" },
      true,
      Date.parse("2026-12-13T16:01:00Z"),
    ).text,
    "2026-12-14\n00:01 星期一",
  )
})
test("个人 HTTP 生命周期、验证码、权限、分页、模板与任务", async t => {
  const f = fixture(t),
    { s } = f
  const server = api(s).listen(0, "127.0.0.1")
  await once(server, "listening")
  t.after(() => server.close())
  let key = ""
  async function call(path, method = "GET", body, status = 200) {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/v1${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
    })
    const response = await res.json()
    assert.equal(res.status, status, `${method} ${path} ${response.message}`)
    assert.ok(!JSON.stringify(response).includes("test-secret"))
    return response.data
  }
  await call("/dashboard", "GET", undefined, 401)
  const ticket = f.ticket()
  key = (await call("/auth/exchange", "POST", { ticket })).token
  await call("/auth/exchange", "POST", { ticket }, 401)
  f.mfa = true
  const scan = await call("/login", "POST", { name: "主号" })
  const login = "/login/" + scan.id
  assert.equal((await call(login)).status, "verify")
  await call(login + "/verify", "POST", { code: "123456" })
  const a = (await call(login)).accountId
  const account = "/accounts/" + a
  assert.equal((await call("/accounts"))[0].uid, uid)
  await call(account, "PATCH", { time: "25:00" }, 400)
  await call(account, "PATCH", { time: "21:00", enabled: true, template: "{{date}}" })
  const sparkUrl = "https://cdn.douyinpic.com/emoji.png?x-signature=sample-private"
  const updated = await call(account, "PATCH", { sparkEmojiUrl: sparkUrl })
  assert.equal(updated.sparkEmojiConfigured, true)
  assert.doesNotMatch(JSON.stringify(updated), /sample-private/)
  assert.equal((await call("/templates/preview", "POST", { template: "{{spark_emoji}}" })).text, "[续火花]")
  await call(account + "/check", "POST", {})
  await call(account + "/conversations/sync", "POST", {})
  assert.equal((await call(account + "/conversations?kind=group")).total, 1)
  await call(account + "/targets", "PUT", { convIds: [friend] })
  await call(account + "/conversations/" + encodeURIComponent(friend), "PATCH", { remark: "a" })
  const template = await call("/templates", "POST", { name: "文本", template: "hello" })
  await call("/templates/" + template.id, "PATCH", { template: "世界" })
  assert.equal((await call("/templates"))[0].template, "世界")
  await call("/templates/" + template.id, "DELETE")
  await call("/templates/preview", "POST", { template: "{{unknown}}" }, 400)
  await call("/spark/run", "POST", { accountId: a, convIds: [group] }, 400)
  await call("/spark/run", "POST", undefined, 400)
  const image = await call("/images", "POST", { base64: png })
  assert.equal((await call("/images")).length, 1)
  assert.ok((await call("/images/" + image.id)).dataUrl.endsWith(png))
  const rendered = await call("/templates/preview", "POST", { template: "hello" + image.marker })
  assert.equal(rendered.parts[1].value, image.id)
  await call("/images", "POST", { base64: "bm90IGltYWdl" }, 400)
  assert.equal(f.sent.length, 0)
  const task = await call("/spark/run", "POST", {})
  await s.runner.drain()
  assert.equal((await call("/tasks/" + task.id)).success, 1)
  assert.equal((await call("/tasks/" + task.id + "/results")).items[0].name, "a")
  assert.equal((await call("/history?status=success")).total, 1)
  assert.equal((await call("/statistics?days=30")).length, 30)
  assert.equal((await call("/dashboard")).sent.success, 1)
  const saved = key
  const other = s.account.identify({ ...identity, qq: "789" })
  key = s.account.exchange(s.account.issue(other).split("ticket=")[1]).token
  await call("/images/" + image.id, "GET", undefined, 404)
  await call("/templates", "POST", { name: "cross-user", template: image.marker }, 400)
  await call(account, "GET", undefined, 404)
  await call(account, "PATCH", { sparkEmojiUrl: "" }, 404)
  await call("/tasks/" + task.id, "GET", undefined, 404)
  await call(account, "DELETE", { confirm: a }, 404)
  await call("/users", "GET", undefined, 404)
  await call("/auth/logout", "POST", {})
  await call("/auth/me", "GET", undefined, 401)
  key = saved
  await call(account, "DELETE", { confirm: a })
  assert.equal((await call("/accounts")).length, 0)
})
test("锅巴扫描与统计，敏感数据隔离，管理动作", async t => {
  const f = fixture(t),
    a = await f.ready(),
    { s, u } = f
  attach(s)
  t.after(() => attach(null))
  s.account.patch(u, a, { template: "private-template" })
  s.runner.start(u)
  await s.runner.drain()
  const registered = new Map(),
    pages = new Map()
  const ctx = {
    pluginDir: path.dirname(s.db.file),
    registerApi: (method, path, handler) => registered.set(path, handler),
    registerPage: def => pages.set(def.id, def),
  }
  init(ctx)
  assert.equal(pages.size, 0)
  for (const file of ["dashboard.js", "dashboard.html", "dashboard.css"])
    fs.writeFileSync(path.join(ctx.pluginDir, file), "")
  init(ctx)
  init(ctx)
  assert.equal(pages.size, 1)
  assert.equal(registered.size, 17)
  for (const [route, fn] of registered) {
    let result
    fn(
      {
        params: { id: route.startsWith("/users") ? u : a },
        query: {},
        body: { template: "{{date}}" },
      },
      {
        set() {},
        json(v) {
          result = v
        },
        status() {
          return this
        },
      },
    )
    assert.equal(result.ok, true, route)
    assert.doesNotMatch(JSON.stringify(result), /private-template|test-secret|小明/)
  }
  const { configInfo } = supportGuoba()
  const Result = { ok: x => x, error: x => ({ error: x }) }
  assert.equal(
    configInfo.actions.disableUser([{ userId: u, confirm: `disableUser:${u}` }], { Result }).saved,
    true,
  )
  assert.throws(() => s.account.user(u))
})
test("多账号、链接过期、会话失效、并发上限及停用独立", async t => {
  const f = fixture(t),
    { s, u } = f,
    a = await f.ready()
  f.uid = "111"
  const b = await f.bind("二号")
  await s.account.sync(u, b)
  s.account.targets(u, b, [group])
  assert.equal(s.account.list(u).length, 2)
  const link = f.ticket(),
    k = f.session()
  f.now += 601000
  assert.throws(() => s.account.exchange(link))
  assert.equal(s.account.auth(k), u)
  f.now += 7200000
  assert.throws(() => s.account.auth(k))
  s.cfg.runner.concurrency = 1
  f.cmd("pauseAccount", a)
  s.runner.tick()
  await s.runner.drain()
  assert.equal(f.sent.length, 1)
  f.expired = true
  await assert.rejects(s.account.sync(u, a))
  assert.equal(s.account.get(u, a).login, "expired")
})

test("取消扫码后可重新绑定，拒绝重复 UID 和错误重登账号", async t => {
  const f = fixture(t),
    { s, u } = f,
    key = f.session()
  f.mfa = true
  const pending = s.account.startLogin(u, key, { name: "旧任务" })
  await turn()
  assert.equal(s.account.login(u, pending.id, key).status, "verify")
  s.account.login(u, pending.id, key, "cancel")
  f.mfa = false
  const a = await f.bind()
  const duplicate = s.account.startLogin(u, key, { name: "重复" })
  await turn()
  assert.equal(s.account.login(u, duplicate.id, key).status, "failed")
  f.uid = "12345"
  const wrong = s.account.startLogin(u, key, { accountId: a })
  await turn()
  assert.equal(s.account.login(u, wrong.id, key).status, "failed")
  assert.equal(s.account.get(u, a).uid, uid)
})
test("进程在定时任务中断，仅恢复未开始的会话", async t => {
  const f = fixture(t),
    a = await f.ready(),
    { s, u } = f
  f.now += 60000
  s.db.run(`INSERT INTO tasks VALUES('t',?,'scheduled','2026-12-14','running',?,NULL)`, u, f.now)
  s.db.run(`UPDATE accounts SET scheduled='2026-12-14' WHERE id=?`, a)
  for (const [c, kind, status] of [
    [friend, "friend", "sending"],
    [group, "group", "queued"],
  ])
    s.db.run(`INSERT INTO results VALUES('t',?,?,?,'2026-12-14',?,'',?)`, a, c, kind, status, f.now)
  await s.close()
  const r = f.boot().runner
  r.tick()
  await r.drain()
  assert.equal(r.read(u, "t").unknown, 1)
  assert.deepEqual(
    f.sent.map(x => x.convId),
    [group],
  )
})
test("并行不同账号，串行同账号", async t => {
  const f = fixture(t)
  const { queue } = f.s
  f.s.cfg.runner.concurrency = 2
  let release
  const first = new Promise(resolve => (release = resolve))
  const order = []
  const jobs = ["a", "a", "b", "c"].map(k =>
    queue.push(
      k,
      f.u,
      async () => {
        order.push(k)
        await first
      },
      "test",
    ),
  )
  await turn()
  assert.deepEqual(order, ["a", "b"])
  assert.equal(queue.counts().waiting, 2)
  release()
  await Promise.all(jobs)
  assert.deepEqual(order, ["a", "b", "a", "c"])
})
test("OpenAPI 方法、路径、请求字段、响应引用与路由同步", async () => {
  const { parse } = await import("yaml")
  const doc = parse(fs.readFileSync(new URL("../docs/openapi.yaml", import.meta.url), "utf8"))
  assert.equal(Object.values(doc.paths).flatMap(p => Object.keys(p)).length, routes.length)
  for (const [method, path, , fields] of routes) {
    const def = doc.paths[path.replace(/:(\w+)/g, "{$1}")][method.toLowerCase()]
    assert.ok(def.responses[200])
    assert.equal(def.security?.length === 0, path === "/auth/exchange")
    if (method !== "GET" && fields)
      assert.deepEqual(
        Object.keys(def.requestBody.content["application/json"].schema.properties),
        fields.replaceAll("!", "").split(","),
      )
  }
  JSON.stringify(doc, (k, v) => {
    if (k === "$ref") assert.ok(doc.components.schemas[v.split("/").at(-1)])
    return v
  })
})

test("失败诊断持久化、反馈编号查询、脱敏、不编造错误码与不重发不确定结果", async t => {
  const f = fixture(t)
  await f.ready()
  const { s, u } = f
  f.send = ({ convId }) => {
    if (convId === group) {
      throw bridgeError("unknown", {
        httpStatus: 200,
        checkCode: "55",
        detail: "review_check_unconfirmed cookie=secret_cookie_value",
      })
    }
    throw bridgeError("rejected", {
      httpStatus: 200,
      bizCode: "7188",
      checkCode: "102",
      detail: "对方限制私信 token=secret_tok_999",
    })
  }
  const { id: taskId } = s.runner.start(u)
  await s.runner.drain()

  const task = s.runner.read(u, taskId)
  assert.match(task.feedbackCode, /^SPK-\d{4}-[2-9A-HJ-NP-Z]{6}$/)
  assert.equal(task.version, "2.0.0")
  assert.equal(task.failed, 1)
  assert.equal(task.unknown, 1)
  assert.equal(task.errors.length, 2)

  // Verify sensitive values are redacted and absent codes are not fabricated
  const serialized = JSON.stringify(task)
  assert.ok(!serialized.includes("secret_cookie_value"))
  assert.ok(!serialized.includes("secret_tok_999"))
  const unknownErr = task.errors.find(e => e.reason === "unknown")
  assert.equal(unknownErr.httpStatus, 200)
  assert.equal(unknownErr.bizCode, "")
  assert.equal(unknownErr.checkCode, "55")

  // Verify personal task results include diagnostic fields
  const details = s.runner.details(u, taskId, {})
  const rejectedRow = details.items.find(r => r.status === "failed")
  assert.equal(rejectedRow.bizCode, "7188")
  assert.equal(rejectedRow.checkCode, "102")
  assert.equal(rejectedRow.httpStatus, 200)
  assert.ok(!rejectedRow.detail.includes("secret_tok_999"))

  // Verify Guoba feedback lookup by feedbackCode returns sanitized task & zero friend names/secrets
  const lookup = queries["/feedback"](s, { code: task.feedbackCode.toLowerCase() })
  assert.equal(lookup.task.taskId, taskId)
  assert.equal(lookup.task.feedbackCode, task.feedbackCode)
  assert.equal(lookup.task.errors.length, 2)
  assert.equal(lookup.task.items.length, 2)
  assert.doesNotMatch(JSON.stringify(lookup), /小明|test-secret|secret_cookie_value|secret_tok_999/)

  // Verify uncertain result is STILL not retried automatically on retry or manual re-run
  f.send = null
  s.runner.retry(u, taskId)
  await s.runner.drain()
  assert.equal(f.sent.length, 3)
  assert.equal(f.sent[2].convId, friend)
})
const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
test("原生续火花独立发送，缺少或过期素材时保留待重试", async t => {
  const f = fixture(t)
  const a = await f.ready()
  const { s, u } = f
  const marker = "{{spark_emoji}}"
  s.account.patch(u, a, { template: "早安" + marker })
  assert.throws(() => s.account.patch(u, a, { template: marker.repeat(2) }), /最多插入一个/)
  assert.throws(() => s.account.patch(u, a, { sparkEmojiUrl: "https://douyinpic.com.example/a" }), /HTTPS CDN/)
  const run = async () => {
    const { id } = s.runner.start(u, { accountId: a, convIds: [friend] })
    await s.runner.drain()
    return s.runner.read(u, id)
  }
  const missing = await run()
  assert.equal(missing.errors[0].reason, "emoji_missing")
  assert.match(missing.errors[0].detail, /选中执行账号.*填写原生续火花.*重试失败项/)
  assert.equal(
    queries["/feedback"](s, { code: missing.feedbackCode }).task.items[0].detail,
    missing.errors[0].detail,
  )
  const expires = Math.floor(f.now / 1000) + 1
  const base = "https://cdn.douyinpic.com/spark.png?x-signature=sample-private"
  s.account.patch(u, a, { sparkEmojiUrl: base + "&x-expires=" + expires })
  f.now += 1100
  const expired = (await run()).errors[0]
  assert.equal(expired.reason, "emoji_expired")
  assert.match(expired.detail, /换一个有效的原生续火花地址/)
  s.account.patch(u, a, { sparkEmojiUrl: base })
  assert.doesNotMatch(s.db.one("SELECT secret FROM spark_emojis WHERE accountId=?", a).secret, /sample-private/)
  f.oldBridge = true
  const unsupported = (await run()).errors[0]
  assert.equal(unsupported.reason, "emoji_unsupported")
  assert.match(unsupported.detail, /#抖音安装依赖/)
  assert.equal(f.sent.length, 0)
  f.oldBridge = false
  const k = s.runner.retry(u, missing.id).id
  await s.runner.drain()
  assert.equal(s.runner.read(u, k).success, 1)
  assert.deepEqual(f.sent.map(r => r.text || r.url), ["早安", base])
  assert.equal(f.uploads, undefined)
  s.account.patch(u, a, { sparkEmojiUrl: "" })
  assert.equal(s.account.list(u)[0].sparkEmojiConfigured, false)
})
test("纯图和图文混排，上传去重，拒绝后重试只补未成功的段", async t => {
  const f = fixture(t),
    a = await f.ready(),
    { s, u } = f
  const pic = s.images.create(u, png)
  assert.equal(pic.id, s.images.create(u, png).id)
  s.account.patch(u, a, { template: pic.marker })
  s.account.editChat(u, a, friend, { template: `你好${pic.marker}晚安` })
  assert.throws(() => s.images.remove(u, pic.id))
  assert.throws(() => s.account.patch(u, a, { template: pic.marker.repeat(11) }))
  f.send = data => {
    if (data.convId === friend && data.imageId) throw bridgeError("rejected", { bizCode: "42" })
    return { messageId: "1" }
  }
  const k = s.runner.start(u).id
  await s.runner.drain()
  assert.equal(s.runner.read(u, k).failed, 1)
  assert.equal(f.uploads, 1)
  assert.deepEqual(
    f.sent.filter(r => r.convId === group).map(r => r.imageId),
    [pic.id],
  )
  assert.equal(s.runner.read(u, k).errors[0].bizCode, "42")
  await s.close()
  f.send = null
  const next = f.boot()
  const r = next.runner.retry(u, k).id
  await next.runner.drain()
  assert.equal(next.runner.read(u, r).success, 1)
  assert.deepEqual(
    f.sent.filter(r => r.convId === friend).map(r => r.text || r.imageId),
    ["你好", pic.id, pic.id, "晚安"],
  )
  next.runner.start(u)
  await next.runner.drain()
  assert.equal(f.sent.length, 5)
})
test("旧桥接和上传失败不发送前置文字，未确认的图片不重发", async t => {
  const f = fixture(t),
    a = await f.ready(),
    { s, u } = f
  const pic = s.images.create(u, png)
  s.account.patch(u, a, { template: `早安${pic.marker}` })
  f.oldBridge = true
  const run = async () => {
    const { id } = s.runner.start(u)
    await s.runner.drain()
    return s.runner.read(u, id)
  }
  assert.equal((await run()).errors[0].reason, "image_unsupported")
  f.oldBridge = false
  f.failUpload = bridgeError("upload_failed")
  const legacy = await run()
  assert.equal(legacy.failed, 2)
  assert.match(legacy.errors[0].detail, /桥接未提供上传详情/)
  f.failUpload = bridgeError("invalid_image")
  assert.equal((await run()).errors[0].reason, "invalid_image")
  assert.equal(f.sent.length, 0)
  f.failUpload = false
  f.send = data => {
    if (data.imageId) throw bridgeError("timeout")
    return { messageId: "1" }
  }
  assert.equal((await run()).unknown, 2)
  assert.equal((await run()).skipped, 2)
  assert.equal(f.sent.length, 4)
})
test("上传失败展示具体步骤和真实状态码，重试只覆盖失败目标", async t => {
  const f = fixture(t),
    a = await f.ready(),
    { s, u } = f
  const gif = s.images.create(u, "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==")
  s.account.editChat(u, a, friend, { template: `早安${gif.marker}` })
  f.failUpload = bridgeError("upload_failed", {
    httpStatus: 403,
    bizCode: "7821",
    checkCode: "27",
    detail: "config:http",
  })
  const { id } = s.runner.start(u)
  await s.runner.drain()
  const task = s.runner.read(u, id)
  const [err] = task.errors
  assert.deepEqual(err, {
    reason: "upload_failed",
    httpStatus: 403,
    bizCode: "7821",
    checkCode: "27",
    detail: "获取上传配置时服务端返回异常状态",
    count: 1,
  })
  assert.equal(f.sent.length, 1)
  assert.equal(f.sent[0].convId, group)
  const row = s.runner.details(u, id, { status: "failed" }).items[0]
  const admin = queries["/feedback"](s, { code: task.feedbackCode }).task
  for (const entry of [row, admin.items[0], admin.errors[0]]) {
    for (const key of ["httpStatus", "bizCode", "checkCode", "detail"])
      assert.equal(entry[key], err[key])
  }
  const data = { ...task, summary: task }
  const text = textView("spark-result", data)
  assert.match(text, /图片上传失败.*HTTP 403.*业务码 7821.*审核码 27.*获取上传配置/)
  let card
  await renderView(
    {
      runtime: {
        render: async (_plugin, _tpl, view) => {
          card = view
        },
      },
    },
    "spark-result",
    data,
  )
  assert.equal(card.errors[0].detail, err.detail)
  assert.deepEqual(
    card.errors[0].codes.map(c => c.value),
    ["403", "7821", "27"],
  )
  assert.equal(card.feedbackCode, task.feedbackCode)
  f.failUpload = null
  const retry = s.runner.retry(u, id)
  await s.runner.drain()
  assert.equal(s.runner.read(u, retry.id).success, 1)
  assert.deepEqual(
    f.sent.slice(1).map(r => r.text || r.imageId),
    ["早安", gif.id],
  )
})
test("上传超时、旧记录和未知详情不显示重复原因、原始响应或虚构状态码", async t => {
  const f = fixture(t),
    a = await f.ready(),
    { s, u } = f
  s.account.patch(u, a, { template: s.images.create(u, png).marker })
  for (const [detail, expected] of [
    ["put:timeout", /传输图片时请求超时/],
    ["commit:missing", /确认图片上传时未返回完整的图片回执/],
    ["commit:no_results", /确认图片上传时没有返回上传结果/],
    ["commit:no_uri", /确认图片上传时回执缺少图片标识/],
    ["upload_failed", /旧记录未保存/],
    ["unexpected private-body", /未提供上传详情/],
    ["put:timeout:private-body", /未提供上传详情/],
  ]) {
    f.failUpload = bridgeError("upload_failed", { detail })
    const { id } = s.runner.start(u)
    await s.runner.drain()
    const task = s.runner.read(u, id)
    const [err] = task.errors
    assert.equal(err.count, 2)
    assert.match(err.detail, expected)
    assert.equal(err.httpStatus, null)
    assert.equal(err.bizCode, "")
    assert.equal(err.checkCode, "")
    assert.doesNotMatch(
      JSON.stringify(queries["/feedback"](s, { code: task.feedbackCode })),
      /private-body/,
    )
    assert.doesNotMatch(
      JSON.stringify(s.db.all("SELECT detail FROM result_diag WHERE taskId=?", id)),
      /private-body/,
    )
  }
  assert.equal(f.sent.length, 0)
})
test("安装依赖识别六个平台、校验失败保留旧文件、重复运行跳过、权限和忙碌控制", async t => {
  const { install, installCommand, target } = await import("../bridge/install.mjs")
  const { createHash } = await import("node:crypto")
  const f = fixture(t)
  const assets = new Set()
  for (const platform of ["win32", "darwin", "linux"])
    for (const cpu of ["arm64", "x64"]) assets.add(target(platform, cpu).asset)
  assert.equal(assets.size, 6)
  const dir = path.dirname(f.s.db.file),
    data = Buffer.from("test-bridge"),
    file = path.join(dir, "jumpbyte")
  const options = {
    dir,
    platform: "linux",
    arch: "x64",
    manifest: {
      tag: "v1",
      hashes: { "jumpbyte-linux-amd64": createHash("sha256").update(data).digest("hex") },
    },
  }
  fs.writeFileSync(file, "original")
  await assert.rejects(
    install({ ...options, fetchAsset: async () => Buffer.from("wrong") }),
    /校验失败/,
  )
  assert.equal(fs.readFileSync(file, "utf8"), "original")
  let downloads = 0
  options.fetchAsset = async () => {
    downloads++
    return data
  }
  await install(options)
  await install(options)
  assert.equal(downloads, 1)
  let calls = 0
  const run = ({ settings }) => {
    assert.deepEqual(settings, f.s.cfg.download)
    calls++
    return "ok"
  }
  const e = { reply: () => {} }
  await installCommand(f.s, e, run)
  assert.equal(calls, 0)
  e.isMaster = true
  f.s.installing = true
  await installCommand(f.s, e, run)
  assert.equal(calls, 0)
  f.s.installing = false
  await installCommand(f.s, e, run)
  assert.equal(calls, 1)
})

test("镜像只改变下载地址，离线文件和 SHA-256 校验继续生效", async t => {
  const { install } = await import("../bridge/install.mjs")
  const { createHash } = await import("node:crypto")
  const f = fixture(t)
  const base = path.dirname(f.s.db.file)
  const { download: settings } = config({
    web: { mountToTrss: true, baseUrl: "http://192.168.0.9:2536" },
    download: { githubMode: "mirror", githubMirror: "https://mirror.example.com/proxy/" },
  })
  for (const url of ["", "file:///tmp", "https://user@mirror.example.com/", "https://mirror.example.com/?x=1"])
    assert.throws(() => config({ download: { githubMode: "mirror", githubMirror: url } }), /镜像前缀/)
  const data = Buffer.from("verified-bridge")
  const asset = "jumpbyte-linux-amd64"
  const manifest = {
    tag: "bridge-test",
    hashes: { [asset]: createHash("sha256").update(data).digest("hex") },
  }
  const direct = `https://github.com/LiuYunLingNai/douyin-auto-spark/releases/download/bridge-test/${asset}`
  const urls = []
  const fetchAsset = async url => {
    urls.push(url)
    return data
  }
  const options = { platform: "linux", arch: "x64", manifest, settings, fetchAsset }
  await install({ ...options, dir: path.join(base, "mirror") })
  await install({ ...options, dir: path.join(base, "direct"), settings: { ...settings, githubMode: "direct" } })
  const offline = path.join(base, "offline")
  fs.mkdirSync(offline)
  fs.writeFileSync(path.join(offline, asset), data)
  await install({ ...options, dir: offline })
  assert.deepEqual(urls, [`https://mirror.example.com/proxy/${direct}`, direct])
})
