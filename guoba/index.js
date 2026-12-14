import fs from "node:fs"
import path from "node:path"
import { active } from "../core/service.js"
import { Problem, errorText } from "../core/common.js"
import { queries } from "./api.js"
export function init(ctx) {
  for (const [route, handler] of Object.entries(queries))
    ctx.registerApi(route === "/template/preview" ? "post" : "get", route, (req, res) => {
      res.set("Cache-Control", "no-store")
      try {
        const result = handler(active(), req.query, req.params.id, req.body || {})
        res.json({ ok: true, code: 0, result, message: "ok" })
      } catch (e) {
        const code = e instanceof Problem ? e.status : 500
        res.status(code).json({ ok: false, code, result: null, message: errorText(e) })
      }
    })
  if (
    ["dashboard.html", "dashboard.js", "dashboard.css"].every(f =>
      fs.existsSync(path.join(ctx.pluginDir, f)),
    )
  )
    ctx.registerPage({
      id: "douyin-auto-spark",
      title: "抖音续火",
      icon: "ant-design:fire-filled",
      src: "dashboard.html",
      style: "dashboard.css",
      script: "dashboard.js",
      priority: 50,
    })
}
