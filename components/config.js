import fs from "node:fs"
import path from "node:path"
import { parse, stringify } from "yaml"
import { root, check, time } from "../core/common.js"
import { validate } from "../core/template.js"
const file = path.join(root, "config/config.yaml")
export const defaults = parse(
  fs.readFileSync(path.join(root, "config/default_config.yaml"), "utf8"),
)
export function config(input = {}) {
  const v = structuredClone(defaults)
  for (const section in v)
    for (const k in v[section]) {
      const base = v[section][k],
        value = input[section]?.[k] ?? base
      check(typeof base === typeof value, `配置格式错误 ${section}.${k}`)
      if (typeof base === "number")
        check(
          Number.isInteger(value) &&
            value >= 1 &&
            value <=
              ({
                port: 65535,
                concurrency: 32,
                linkExpiresMinutes: 120,
                sessionExpiresMinutes: 1440,
              }[k] ?? 3650),
          "配置数值越界",
        )
      v[section][k] = value
    }
  if (v.web.baseUrl)
    check(
      /^https?:\/\/[^/?#@\s\\]+\/?$/.test(v.web.baseUrl) && URL.canParse(v.web.baseUrl),
      "请填写 HTTP 或 HTTPS 访问地址，不含子路径",
    )
  check(v.web.host.trim(), "缺少监听地址")
  check(["direct", "mirror"].includes(v.download.githubMode), "未知依赖下载方式")
  v.download.githubMirror = v.download.githubMirror.trim()
  if (v.download.githubMode === "mirror") {
    const url = URL.parse(v.download.githubMirror)
    check(
      url &&
        /^https?:\/\//.test(v.download.githubMirror) &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash &&
        !/[?#\\\s]/.test(v.download.githubMirror),
      "请填写完整的 HTTP 或 HTTPS 镜像前缀",
    )
    v.download.githubMirror = url.href.replace(/\/+$/, "")
  }
  time(v.schedule.time)
  validate(v.message.template)
  return v
}
export function load() {
  return config(fs.existsSync(file) ? parse(fs.readFileSync(file, "utf8")) || {} : {})
}
export function save(flat) {
  const v = load()
  for (const [key, value] of Object.entries(flat)) {
    const [section, name] = key.split(".")
    check(Object.hasOwn(v, section) && Object.hasOwn(v[section], name))
    v[section][name] = value
  }
  const result = config(v)
  fs.writeFileSync(file + ".tmp", stringify(result))
  fs.renameSync(file + ".tmp", file)
  return result
}
