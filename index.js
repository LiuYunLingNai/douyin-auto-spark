import plugin from "../../lib/plugins/plugin.js"
import { createService, attach, active } from "./core/service.js"
import { patterns, dispatch } from "./apps/douyin.js"
import { api } from "./server/index.js"
import { installCommand } from "./bridge/install.mjs"
async function boot(options) {
  const s = createService(options)
  attach(s)
  const { host, port } = s.cfg.web
  await new Promise(resolve => {
    s.server = api(s)
      .listen(port, host)
      .once("listening", resolve)
      .on("error", e => {
        globalThis.logger?.error(`[抖音续火] 网页服务启动失败 ${e.code}`)
        resolve()
      })
  })
  s.server.unref()
  return s
}
class DouyinAutoSpark extends plugin {
  constructor() {
    super({
      name: "抖音续火",
      dsc: "多人多账号续火",
      event: "message",
      priority: -5000,
      rule: [
        { reg: "^#抖音安装依赖$", fnc: "installDependency", permission: "master", log: false },
        ...patterns.map(reg => ({ reg, fnc: "handle", permission: "all" })),
      ],
      task: {
        name: "抖音续火调度",
        cron: "0 * * * * *",
        log: false,
        fnc: () => active().runner.tick(),
      },
    })
  }
  async init(options) {
    let service = await boot(options)
    this.addCleanup(
      async () => {
        attach(null)
        const stopped = new Promise(resolve => service.server.close(resolve))
        service.server.closeAllConnections()
        await Promise.all([service.close(), stopped])
      },
      async () => {
        service = await boot(options)
      },
    )
  }
  handle(e) {
    return dispatch(active(), e)
  }
  installDependency(e) {
    return installCommand(active(), e)
  }
}
export const apps = { DouyinAutoSpark }
