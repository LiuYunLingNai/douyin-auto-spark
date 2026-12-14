import fs from "node:fs"
import path from "node:path"
import { root } from "../core/common.js"
import { failures } from "../core/bridge.js"
export const help = [
  "#抖音添加账号",
  "#抖音取消添加",
  "#抖音账号列表",
  "#抖音修改账号 账号名",
  "#抖音删除账号 账号名",
  "#抖音续火帮助",
  "#续火（本人全部账号）",
  "#抖音续火 账号名",
]
export function textView(type, data) {
  if (type === "help") return ["抖音续火 · 请私聊管理账号", ...data.commands].join("\n")
  if (type === "account-list")
    return data.accounts.length
      ? [
          "抖音账号",
          ...data.accounts.map(
            x =>
              `${x.name} · ${x.targets} 个会话 · ${x.login === "expired" ? "需登录" : x.enabled && !x.paused ? x.time : "定时暂停"}`,
          ),
        ].join("\n")
      : "请私聊发送 #抖音添加账号"
  const { total, success, failed, skipped, unknown, cancelled } = data.summary
  const errorLines = (data.errors || []).slice(0, 5).map(err => {
    const codes = [
      err.httpStatus != null ? `HTTP ${err.httpStatus}` : "",
      err.bizCode ? `业务码 ${err.bizCode}` : "",
      err.checkCode ? `审核码 ${err.checkCode}` : "",
    ]
      .filter(Boolean)
      .join(" / ")
    const label = Object.hasOwn(failures, err.reason)
      ? failures[err.reason]
      : err.reason || "unknown"
    const parts = [label, codes, err.detail].filter(Boolean).join(" · ")
    return `异常(${err.count})：${parts}`
  })
  const metaLine = [
    data.feedbackCode ? `反馈编号 ${data.feedbackCode}` : "",
    data.version ? `版本 v${data.version}` : "",
  ]
    .filter(Boolean)
    .join(" · ")
  return [
    `续火任务结束，共 ${total} 个会话`,
    `发送成功 ${success}，失败 ${failed}，跳过 ${skipped}，未确认 ${unknown}，取消 ${cancelled}`,
    ...(data.accounts || []).map(
      a => `${a.name} · 成功 ${a.success}，失败 ${a.failed}，未确认 ${a.unknown}`,
    ),
    ...errorLines,
    ...(metaLine ? [metaLine] : []),
  ].join("\n")
}
export async function replyView(e, type, data, enabled) {
  if (enabled && fs.existsSync(path.join(root, "render/index.js"))) {
    let timer
    try {
      const image = await Promise.race([
        import("../render/index.js").then(mod => mod.renderView(e, type, structuredClone(data))),
        new Promise(resolve => {
          timer = setTimeout(() => resolve(null), 10000)
        }),
      ])
      if (image) {
        const ret = await e.reply(Buffer.isBuffer(image) ? globalThis.segment.image(image) : image)
        if (ret !== false && !ret?.error) return true
      }
    } catch {
      globalThis.logger?.warn("[抖音续火] 渲染失败，改用文字")
    } finally {
      clearTimeout(timer)
    }
  }
  await e.reply(textView(type, data))
  return true
}
