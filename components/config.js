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
      /^https:\/\/[^/?#@]+\/?$/.test(v.web.baseUrl) && URL.canParse(v.web.baseUrl),
      "请填写 HTTPS 域名，不含子路径",
    )
  check(v.web.host.trim(), "缺少监听地址")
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
