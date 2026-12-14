// Run in a separate Node process because the host imports other long-lived services.
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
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
  console.log("TRSS plugin init, task, HTTP, dispose, restore OK")
} catch (err) {
  console.error(err)
  process.exitCode = 1
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
  process.exit(process.exitCode || 0)
}
