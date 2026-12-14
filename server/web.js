import { check } from "../core/common.js"
import { api } from "./index.js"

const mountPath = "/douyin-auto-spark"

function mount(s, bot) {
  const app = bot?.express
  const stack = (app?._router ?? app?.router)?.stack
  check(typeof app?.use === "function" && Array.isArray(stack) && bot.server, "TRSS 网页服务不可用")
  const web = api(s, mountPath)
  const inflight = new Set()
  const handle = (req, res, next) => {
    let done
    const pending = new Promise(resolve => {
      done = resolve
    })
    inflight.add(pending)
    const finish = () => {
      res.off("finish", finish)
      res.off("close", finish)
      inflight.delete(pending)
      done()
    }
    res.once("finish", finish)
    res.once("close", finish)
    web(req, res, next)
  }
  app.use(mountPath, handle)
  const index = stack.findIndex(layer => layer.handle === handle)
  check(index !== -1, "无法挂载 TRSS 网页路由")
  // Keep this route ahead of host auth and body parsers.
  const [layer] = stack.splice(index, 1)
  stack.unshift(layer)
  return {
    prefix: mountPath,
    server: bot.server,
    origin: () => {
      const url = typeof bot.url === "string" && URL.parse(bot.url)
      return url && ["https:", "http:"].includes(url.protocol)
        ? url.origin
        : `http://127.0.0.1:${bot.server.address()?.port ?? 2536}`
    },
    async close() {
      const pos = stack.indexOf(layer)
      if (pos !== -1) stack.splice(pos, 1)
      await Promise.all(inflight)
    },
  }
}

export async function startWeb(s, bot) {
  if (s.cfg.web.mountToTrss) return mount(s, bot)
  const { port, host } = s.cfg.web
  const server = await new Promise((resolve, reject) => {
    const local = api(s).listen(port, host)
    local.once("error", reject).once("listening", () => {
      local.off("error", reject)
      resolve(local)
    })
  })
  server.on("error", e => globalThis.logger?.error(`[抖音续火] 网页服务异常 ${e.code}`))
  server.unref()
  return {
    prefix: "",
    server,
    origin: () => `http://127.0.0.1:${server.address()?.port ?? port}`,
    async close() {
      const stopped = new Promise(resolve => server.close(resolve))
      server.closeAllConnections()
      await stopped
    },
  }
}
