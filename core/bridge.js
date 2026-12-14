import { spawn } from "node:child_process"
import { createInterface } from "node:readline"
import path from "node:path"
import { root, Problem, check, sanitizeDiag } from "./common.js"
export const binary = path.join(
  root,
  "artifacts",
  process.platform === "win32" ? "jumpbyte.exe" : "jumpbyte",
)
export const failures = {
  upload_failed: "图片上传失败",
  invalid_image: "图片无效或已删除",
  image_unsupported: "请联系主人执行 #抖音安装依赖 更新桥接",
  emoji_unsupported: "桥接不支持续火花，请执行 #抖音安装依赖",
  emoji_missing: "账号未设置续火花地址",
  emoji_expired: "续火花地址已过期",
  template_changed: "图文已有部分发送，模板已变更，当天不再补发",
  expired: "登录已失效",
  unverified: "无法确认账号身份",
  sync_failed: "会话同步失败",
  login_failed: "扫码失败或二维码过期",
  unknown: "未确认发送结果",
  rejected: "平台拒绝发送",
  closed: "桥接未就绪",
  timeout: "桥接超时",
  invalid: "消息或参数无效",
  cancelled: "操作已取消",
  offline: "连接失败",
}
const uploadStages = {
  config: ["获取上传配置", "未返回完整的上传配置"],
  apply: ["申请上传地址", "未返回可用的上传地址"],
  put: ["传输图片", "未返回有效的存储回执"],
  commit: ["确认图片上传", "未返回完整的图片回执"],
}
const uploadCauses = {
  timeout: "请求超时",
  dns: "域名解析失败",
  tls: "服务器证书校验失败",
  network: "网络连接或读取响应失败",
  oversize: "响应内容过大",
  empty: "服务端返回了空响应",
  invalid: "响应格式异常",
  rejected: "服务端拒绝了上传请求",
  http: "服务端返回异常状态",
}
function uploadLabel(detail) {
  if (detail === "upload_failed") return "旧记录未保存具体上传步骤"
  if (detail === "invalid_image") return "图片解码失败，请更换图片"
  if (detail === "timeout") return "等待图片桥接响应超时"
  if (detail === "closed" || detail === "offline") return "图片桥接连接中断"
  if (detail === "prepare:encryption") return "上传前加密图片失败"
  if (detail === "commit:no_results") return "确认图片上传时没有返回上传结果"
  if (detail === "commit:no_uri") return "确认图片上传时回执缺少图片标识"
  const [stage, kind, extra] = (detail || "").split(":")
  if (extra === undefined && Object.hasOwn(uploadStages, stage)) {
    const [step, missing] = uploadStages[stage]
    if (kind === "missing") return `${step}时${missing}`
    if (Object.hasOwn(uploadCauses, kind)) return `${step}时${uploadCauses[kind]}`
  }
  return ""
}
// Store only known upload tags.
export function uploadFailure(e) {
  const reason = ["image_unsupported", "invalid_image"].includes(e.reason)
    ? e.reason
    : "upload_failed"
  const diag = sanitizeDiag(e)
  if (!diag.detail && ["timeout", "closed", "offline"].includes(e.reason)) diag.detail = e.reason
  if (!uploadLabel(diag.detail)) diag.detail = ""
  return { reason, diag }
}
const emojiHelp = {
  emoji_missing: "请在个人页「账号与定时」选中执行账号，填写原生续火花的 CDN 地址并保存，再重试失败项。",
  emoji_expired: "请在执行账号的设置中换一个有效的原生续火花地址，再重试失败项。",
  emoji_unsupported: "请由机器人主人发送 #抖音安装依赖 更新 JumpByte 桥接，再重试失败项。",
}
export function diagnosticDetail(reason, detail) {
  if (reason === "upload_failed")
    return uploadLabel(detail) || "桥接未提供上传详情，请联系主人执行 #抖音安装依赖 检查更新"
  if (detail && detail !== reason) return detail
  return Object.hasOwn(emojiHelp, reason) ? emojiHelp[reason] : ""
}
export function bridgeError(key, rawDiag = null) {
  const reason = Object.hasOwn(failures, key) ? key : "offline"
  const diag = sanitizeDiag(rawDiag)
  return Object.assign(new Problem(failures[reason], 502), {
    reason,
    httpStatus: diag.httpStatus,
    bizCode: diag.bizCode,
    checkCode: diag.checkCode,
    detail: diag.detail,
  })
}
export function worker() {
  const child = spawn(binary, [], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] })
  let pending,
    closed = false
  function close(code = "closed") {
    if (closed) return
    closed = true
    child.stdin.destroy()
    child.kill()
    if (pending) {
      clearTimeout(pending.timer)
      pending.reject(bridgeError(code))
      pending = null
    }
  }
  child.on("error", () => close())
  child.stdin.on("error", () => close())
  child.on("close", () => close())
  createInterface({ input: child.stdout }).on("line", line => {
    if (!pending) return
    try {
      const data = JSON.parse(line)
      if (data.event) return pending.event?.(data)
      clearTimeout(pending.timer)
      if (data.error) pending.reject(bridgeError(data.error, data))
      else pending.resolve(data)
      pending = null
    } catch {
      close("invalid")
    }
  })
  const write = msg => child.stdin.write(JSON.stringify(msg) + "\n")
  return {
    close,
    request(action, params = {}, event) {
      return new Promise((resolve, reject) => {
        if (closed || pending) return reject(bridgeError("closed"))
        const timer = setTimeout(
          () => close("timeout"),
          // Let each upload stage report its own timeout.
          ({ login: 240, list: 180, upload: 285, version: 5 }[action] || 45) * 1000,
        )
        pending = { resolve, reject, timer, event }
        write({ ...params, action })
      })
    },
    verify(code) {
      check(!closed && pending, "登录已结束")
      write({ action: "verify", code })
    },
  }
}
