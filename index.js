import plugin from "../../lib/plugins/plugin.js"
import { createService, attach, active } from "./core/service.js"
import { patterns, dispatch } from "./apps/douyin.js"
import { startWeb } from "./server/web.js"
import { installCommand } from "./bridge/install.mjs"
async function boot(options) {
  const s = createService(options)
  try {
    s.web = await startWeb(s, options?.bot ?? globalThis.Bot)
    s.server = s.web.server
  } catch (e) {
    await s.close()
    throw e
  }
  attach(s)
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
        await service.web.close()
        await service.close()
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
