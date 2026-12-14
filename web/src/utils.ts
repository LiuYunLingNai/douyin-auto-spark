import type { DiagError, LoginState, ResultStatus, Task } from "./types"

// Format millisecond timestamp in Beijing time (UTC+8)
export function formatBjDateTime(ms: number | null | undefined): string {
  if (!ms) return "暂无"
  const d = new Date(ms + 8 * 3600 * 1000)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, "0")
  const day = String(d.getUTCDate()).padStart(2, "0")
  const h = String(d.getUTCHours()).padStart(2, "0")
  const min = String(d.getUTCMinutes()).padStart(2, "0")
  return `${y}-${m}-${day} ${h}:${min}`
}

export function formatBjShortTime(ms: number | null | undefined): string {
  if (!ms) return "暂无"
  const d = new Date(ms + 8 * 3600 * 1000)
  const m = String(d.getUTCMonth() + 1).padStart(2, "0")
  const day = String(d.getUTCDate()).padStart(2, "0")
  const h = String(d.getUTCHours()).padStart(2, "0")
  const min = String(d.getUTCMinutes()).padStart(2, "0")
  return `${m}-${day} ${h}:${min}`
}

// lastMessage is Unix seconds from upstream; 0 means unknown
export function formatUnixSeconds(sec: number): string {
  if (!sec || sec <= 0) return "未知时间"
  return formatBjShortTime(sec * 1000)
}

export function currentBjDay(): string {
  const d = new Date(Date.now() + 8 * 3600 * 1000)
  return d.toISOString().slice(0, 10)
}

export function currentBjHHmm(): string {
  const d = new Date(Date.now() + 8 * 3600 * 1000)
  return d.toISOString().slice(11, 16)
}

export function formatCountdown(expiresMs: number, nowMs: number): string {
  const diff = Math.max(0, Math.floor((expiresMs - nowMs) / 1000))
  const hours = Math.floor(diff / 3600)
  const mins = Math.floor((diff % 3600) / 60)
  const secs = diff % 60
  if (hours > 0) return `${hours}小时 ${String(mins).padStart(2, "0")}分`
  if (mins > 0) return `${mins}分 ${String(secs).padStart(2, "0")}秒`
  return `${secs}秒`
}

export function formatDuration(startMs: number, endMs: number | null): string {
  if (!endMs) return "进行中"
  const diff = Math.max(0, endMs - startMs)
  if (diff < 1000) return `${diff}ms`
  if (diff < 60000) return `${(diff / 1000).toFixed(1)}秒`
  const mins = Math.floor(diff / 60000)
  const secs = Math.floor((diff % 60000) / 1000)
  return `${mins}分${secs}秒`
}

export function loginStatusLabel(state: LoginState): { text: string; tone: "ok" | "danger" | "warn" } {
  switch (state) {
    case "online":
      return { text: "在线", tone: "ok" }
    case "expired":
      return { text: "登录失效", tone: "danger" }
    default:
      return { text: "状态待检测", tone: "warn" }
  }
}

export function resultStatusMeta(
  status: ResultStatus,
): { label: string; tone: "ok" | "danger" | "warn" | "muted" | "info" } {
  switch (status) {
    case "success":
      return { label: "已获确认", tone: "ok" }
    case "failed":
      return { label: "发送失败", tone: "danger" }
    case "unknown":
      return { label: "未确认", tone: "warn" }
    case "skipped":
      return { label: "已跳过", tone: "muted" }
    case "cancelled":
      return { label: "已取消", tone: "muted" }
    case "sending":
      return { label: "发送中", tone: "info" }
    case "queued":
      return { label: "排队中", tone: "info" }
  }
}

export function taskStatusMeta(
  status: "running" | "finished" | "interrupted",
): { label: string; tone: "info" | "ok" | "warn" } {
  switch (status) {
    case "running":
      return { label: "执行中", tone: "info" }
    case "finished":
      return { label: "已结束", tone: "ok" }
    case "interrupted":
      return { label: "异常中断", tone: "warn" }
  }
}

export function sourceLabel(source: "scheduled" | "manual" | "retry"): string {
  switch (source) {
    case "scheduled":
      return "定时任务"
    case "manual":
      return "手动执行"
    case "retry":
      return "失败重试"
  }
}

export function reasonText(reason: string): string {
  const map: Record<string, string> = {
    upload_failed: "图片上传失败",
    invalid_image: "图片无效或已删除",
    image_unsupported: "请联系主人发送 #抖音安装依赖 更新桥接",
    emoji_unsupported: "请联系主人发送 #抖音安装依赖 更新桥接",
    emoji_missing: "账号未设置续火花地址",
    emoji_expired: "续火花地址已过期",
    template_changed: "部分已发送，模板已修改，今日跳过",
    already_sent: "当日已有确认回执，自动跳过",
    uncertain: "当日已有未确认结果，为避免重复发送已跳过",
    expired: "账号登录状态失效，请重新扫码登录",
    rejected: "抖音服务端拒绝发送",
    unknown: "未收到明确回执，请勿视为成功，以抖音实际消息为准",
    interrupted: "服务重启或进程中断",
    deselected: "执行前已被取消勾选",
    cancelled: "任务被取消或账号被停用",
    invalid: "文案模板校验未通过",
    offline: "桥接连接离线或超时",
  }
  return map[reason] || reason || ""
}

export function validateAlias(name: string, existingNames: string[], selfName?: string): string | null {
  const trimmed = name.trim()
  if (!trimmed) return "请填写账号别名"
  if (trimmed.length > 64) return "账号别名不能超过 64 个字符"
  if (/[\r\n]/.test(trimmed)) return "账号别名不能包含换行符"
  if (trimmed === "帮助" || trimmed === "全部") return "「帮助」和「全部」为系统保留词，请换一个名称"
  if (trimmed !== selfName && existingNames.includes(trimmed)) return "该别名已被您的其他账号使用"
  return null
}

export function extractTicketFromInput(input: string): string | null {
  const trimmed = input.trim()
  if (!trimmed) return null
  const hashMatch = trimmed.match(/[#?&]ticket=([A-Za-z0-9_-]+)/)
  if (hashMatch) return hashMatch[1]
  if (/^[A-Za-z0-9_-]{16,120}$/.test(trimmed)) return trimmed
  return null
}

export function detailText(detail: string): string {
  if (!detail) return ""
  const map: Record<string, string> = {
    envelope_rejected: "外层协议拒收",
    upstream_rejected: "抖音接口拒收",
    review_check_unconfirmed: "触发审核校验，结果不确定",
    missing_server_msg_id: "未返回消息 ID，结果不确定",
    request_timeout: "请求超时",
    connection_interrupted: "连接中断",
    transport_error: "网络传输异常",
    template_invalid: "文案模板有误",
  }
  if (map[detail]) return map[detail]
  if (/^http_status_\d{3}$/.test(detail)) return `上游返回 HTTP ${detail.slice(12)}`
  return detail
}

export function formatDiagCodes(d: Pick<DiagError, "httpStatus" | "bizCode" | "checkCode">): string[] {
  const out: string[] = []
  if (d.httpStatus !== null && d.httpStatus !== undefined) out.push(`HTTP ${d.httpStatus}`)
  if (d.bizCode) out.push(`业务码 ${d.bizCode}`)
  if (d.checkCode) out.push(`审核码 ${d.checkCode}`)
  return out
}

// Strictly sanitized diagnostic report: no cookies, tokens, codes, UIDs, QQ, friend names, convIds, or message text.
export function buildSanitizedReport(task: Task): string {
  const lines = [
    "【抖音续火 · 脱敏诊断报告】",
    `反馈编号：${task.feedbackCode || "无"}`,
    `插件版本：v${task.version || "2.0.0"}`,
    `任务日期：${task.day} (${sourceLabel(task.source)} / ${taskStatusMeta(task.status).label})`,
    `执行时间：${formatBjDateTime(task.created)} · 耗时 ${formatDuration(task.created, task.finished)}`,
    `汇总结果：总计 ${task.total}，已确认 ${task.success}，失败 ${task.failed}，未确认 ${task.unknown}，跳过 ${task.skipped}，取消 ${task.cancelled}`,
  ]
  if (task.errors && task.errors.length > 0) {
    lines.push("错误明细（已脱敏，不含账号/好友/消息内容）：")
    for (const err of task.errors) {
      const codes = formatDiagCodes(err).join(" / ")
      const parts = [
        err.reason || "unknown",
        codes,
        detailText(err.detail),
      ].filter(Boolean)
      lines.push(`- [${err.count}条] ${parts.join(" · ")}`)
    }
  } else {
    lines.push("错误明细：无失败或未确认记录")
  }
  return lines.join("\n")
}

export async function copyToClipboard(content: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(content)
      return true
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement("textarea")
    ta.value = content
    ta.setAttribute("readonly", "")
    ta.style.position = "fixed"
    ta.style.opacity = "0"
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand("copy")
    ta.remove()
    return ok
  } catch {
    return false
  }
}

export function initialChar(text: string): string {
  const s = text.trim()
  return s ? Array.from(s)[0] : "?"
}
