// Run in a separate Node process because the host imports other long-lived services.
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { once } from "node:events"
import express from "express"
import { apps } from "../index.js"
import { PluginCleanup } from "../../../lib/plugins/plugin.js"
import { active } from "../core/service.js"
import { config } from "../components/config.js"
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spark-loader-"))
const plugin = new apps.DouyinAutoSpark()
const cfg = config()
cfg.web.port = 0
try {
  await plugin.init({ dir, cfg })
  const [cleanup] = plugin[PluginCleanup]
  for (let pass = 0; pass < 2; pass++) {
    if (pass) await cleanup.restore()
    assert.equal(plugin.rule.length, 7)
    assert.equal(
      plugin.rule.find(r => new RegExp(r.reg).test("#抖音安装依赖")).permission,
      "master",
    )
    assert.equal(plugin.priority, -5000)
    await plugin.task.fnc()
    const { server } = active()
    const base = `http://127.0.0.1:${server.address().port}`
    assert.equal((await fetch(base + "/api/v1/auth/me")).status, 401)
    const status = (await fetch(base + "/")).status
    assert.ok([200, 503].includes(status))
    await cleanup.dispose()
    assert.equal(server.listening, false)
    assert.throws(() => active())
  }
  const app = express()
  app.use(express.json({ limit: "100kb" }))
  app.use((req, res) => res.status(req.path === "/host-health" ? 200 : 403).send("host"))
  const server = app.listen(0, "127.0.0.1")
  await once(server, "listening")
  try {
    const base = `http://127.0.0.1:${server.address().port}`
    const mount = base + "/douyin-auto-spark"
    const layers = app.router.stack.length
    const cfg = config({ web: { mountToTrss: true } })
    const mounted = new apps.DouyinAutoSpark()
    await mounted.init({ dir, cfg, bot: { server, express: app, url: base } })
    const [cleanup] = mounted[PluginCleanup]
    for (let pass = 0; pass < 2; pass++) {
      if (pass) await cleanup.restore()
      assert.equal(active().server, server)
      assert.equal(app.router.stack.length, layers + 1)
      assert.equal((await fetch(base + "/host-health")).status, 200)
      assert.equal((await fetch(mount + "/api/v1/auth/me")).status, 401)
      assert.equal((await fetch(mount + "/unmatched", { method: "POST" })).status, 404)
      const page = await fetch(mount)
      assert.equal(page.status, 200)
      const html = await page.text()
      assert.match(html, /<base href="\/douyin-auto-spark\/">/)
      const script = html.match(/src="(\.\/assets\/[^"]+)"/)?.[1]
      assert.ok(script)
      assert.equal((await fetch(new URL(script, mount + "/"))).status, 200)
      const user = active().account.identify({ adapter: "test", bot: "test", qq: "1" })
      const link = new URL(active().account.issue(user))
      assert.equal(link.pathname, "/douyin-auto-spark/")
      const post = (route, body, token) =>
        fetch(mount + "/api/v1" + route, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token && { Authorization: `Bearer ${token}` }),
          },
          body: JSON.stringify(body),
        })
      const session = await post("/auth/exchange", { ticket: link.hash.slice("#ticket=".length) })
      const { token } = (await session.json()).data
      const png = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      )
      const base64 = Buffer.concat([png, Buffer.alloc(110 * 1024)]).toString("base64")
      assert.equal((await post("/images", { base64 }, token)).status, 200)
      await cleanup.dispose()
      assert.equal(app.router.stack.length, layers)
      assert.equal((await fetch(mount + "/api/v1/auth/me")).status, 403)
      assert.equal((await fetch(base + "/host-health")).status, 200)
      assert.ok(server.listening)
    }
  } finally {
    server.close()
    server.closeAllConnections()
  }
  console.log("TRSS plugin init, task, HTTP, dispose, restore OK")
} catch (err) {
  console.error(err)
  process.exitCode = 1
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
  process.exit(process.exitCode || 0)
}
