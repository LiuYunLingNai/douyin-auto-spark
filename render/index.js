import { version as pkgVersion } from "../core/common.js"

const PLUGIN_ID = "douyin-auto-spark"

const REASON_LABELS = {
    upload_failed: "图片上传失败",
    invalid_image: "图片无效或已删除",
    image_unsupported: "请联系主人发送 #抖音安装依赖 更新桥接",
    emoji_unsupported: "请联系主人发送 #抖音安装依赖 更新桥接",
    emoji_missing: "账号未设置续火花地址",
    emoji_expired: "续火花地址已过期",
    template_changed: "部分已发送，模板已修改，今日跳过",
  rejected: "平台拒绝发送",
  unknown: "未收到明确回执",
  expired: "账号掉登录",
  unverified: "账号身份校验失败",
  timeout: "请求超时",
  offline: "连接失败",
  closed: "桥接未就绪",
  invalid: "消息或模板无效",
  interrupted: "服务中断",
  cancelled: "任务已取消",
}

const DETAIL_LABELS = {
  envelope_rejected: "外层协议拒收",
  upstream_rejected: "抖音接口拒收",
  review_check_unconfirmed: "触发审核校验，结果不确定",
  missing_server_msg_id: "未返回消息 ID，结果不确定",
  request_timeout: "请求超时",
  connection_interrupted: "连接中断",
  transport_error: "网络传输异常",
  template_invalid: "文案模板有误",
}

function reasonText(reason) {
  return REASON_LABELS[reason] || reason || "发送异常"
}

function detailText(detail) {
  if (!detail) return ""
  if (DETAIL_LABELS[detail]) return DETAIL_LABELS[detail]
  if (/^http_status_\d{3}$/.test(detail)) return `上游返回 HTTP ${detail.slice(12)}`
  return detail
}

const HELP_META = new Map([
  ["#抖音安装依赖", { group:"manage",scope:"仅主人",title:"安装或更新 JumpByte",hint:"自动匹配系统及架构，校验后安装" }],
  [
    "#抖音添加账号",
    {
      group: "manage",
      icon: "qr",
      scope: "私聊",
      title: "绑定新账号",
      hint: "拿一条临时链接，进网页扫码登录抖音",
    },
  ],
  [
    "#抖音账号列表",
    {
      group: "manage",
      icon: "list",
      scope: "私聊",
      title: "看已绑账号",
      hint: "查看每个号是否在线、选了几个人和定时",
    },
  ],
  [
    "#抖音修改账号 账号名",
    {
      group: "manage",
      icon: "sliders",
      scope: "私聊",
      title: "改设置和名单",
      hint: "进网页改好友勾选、文案和发送时间",
    },
  ],
  [
    "#抖音取消添加",
    {
      group: "manage",
      icon: "ban",
      scope: "私聊",
      title: "作废绑定链接",
      hint: "把还没用过的临时链接立刻取消",
    },
  ],
  [
    "#抖音删除账号 账号名",
    {
      group: "manage",
      icon: "trash",
      scope: "私聊",
      title: "解绑账号",
      hint: "删掉这个抖音号以及它的缓存和记录",
      danger: true,
    },
  ],
  [
    "#抖音续火帮助",
    {
      group: "manage",
      icon: "book",
      scope: "群聊 / 私聊",
      title: "看帮助",
      hint: "再发一次这张指令图",
    },
  ],
  [
    "#续火（本人全部账号）",
    {
      group: "spark",
      icon: "flame",
      scope: "群聊 / 私聊",
      title: "全部账号一起续",
      hint: "立刻给名下所有勾选的好友和群发消息",
      featured: true,
    },
  ],
  [
    "#续火",
    {
      group: "spark",
      icon: "flame",
      scope: "群聊 / 私聊",
      title: "全部账号一起续",
      hint: "立刻给名下所有勾选的好友和群发消息",
      featured: true,
    },
  ],
  [
    "#抖音续火 账号名",
    {
      group: "spark",
      icon: "target",
      scope: "群聊 / 私聊",
      title: "只续单个账号",
      hint: "只发这一个抖音号勾选的对象",
      featured: false,
    },
  ],
])

function splitCommandParts(cmd) {
  const parenMatch = cmd.match(/^([^（(]+)[（(]([^）)]+)[）)]$/)
  if (parenMatch) {
    return { prefix: parenMatch[1].trim(), arg: parenMatch[2].trim() }
  }
  const spaceIdx = cmd.indexOf(" ")
  if (spaceIdx > 0) {
    return { prefix: cmd.slice(0, spaceIdx), arg: cmd.slice(spaceIdx + 1).trim() }
  }
  return { prefix: cmd, arg: "" }
}

function safeNum(v) {
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0
}

function safeStr(v) {
  return v == null ? "" : String(v)
}

function nowBeijingLabel() {
  const d = new Date(Date.now() + 8 * 3600 * 1000)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, "0")
  const day = String(d.getUTCDate()).padStart(2, "0")
  const h = String(d.getUTCHours()).padStart(2, "0")
  const min = String(d.getUTCMinutes()).padStart(2, "0")
  return `${y}-${m}-${day} ${h}:${min}`
}

function prepareHelpData(data) {
  const rawList = Array.isArray(data?.commands) ? data.commands : []
  const sparkCommands = []
  const manageCommands = []

  for (const raw of rawList) {
    const cmd = safeStr(raw)
    const meta = HELP_META.get(cmd)
    const parts = splitCommandParts(cmd)
    const inferredGroup =
      meta?.group || (/^#(?:抖音)?续火(?!帮助)/.test(cmd) ? "spark" : "manage")

    const item = {
      cmd,
      prefix: parts.prefix,
      arg: parts.arg,
      icon: meta?.icon || (inferredGroup === "spark" ? "flame" : "book"),
      scope: meta?.scope || (inferredGroup === "spark" ? "群聊 / 私聊" : "私聊"),
      title: meta?.title || cmd,
      hint: meta?.hint || "",
      featured: Boolean(meta?.featured),
      danger: Boolean(meta?.danger),
    }

    if (inferredGroup === "spark") sparkCommands.push(item)
    else manageCommands.push(item)
  }

  return {
    tpl: "help/index",
    view: {
      generatedAt: nowBeijingLabel(),
      totalCommands: rawList.length,
      sparkCommands,
      manageCommands,
    },
  }
}

function prepareAccountListData(data) {
  const rawList = Array.isArray(data?.accounts) ? data.accounts : []
  let onlineCount = 0
  let expiredCount = 0
  let targetSum = 0

  const accounts = rawList.map(acc => {
    const login = acc?.login === "online" || acc?.login === "expired" ? acc.login : "unknown"
    const enabled = Boolean(acc?.enabled)
    const paused = Boolean(acc?.paused)
    const targets = safeNum(acc?.targets)
    const time = safeStr(acc?.time || "20:00")

    if (login === "online") onlineCount += 1
    if (login === "expired") expiredCount += 1
    targetSum += targets

    let loginLabel = "状态待检"
    let loginTone = "warn"
    if (login === "online") {
      loginLabel = "在线"
      loginTone = "ok"
    } else if (login === "expired") {
      loginLabel = "登录失效"
      loginTone = "danger"
    }

    let scheduleLabel = "定时已关闭"
    let scheduleTone = "muted"
    if (login === "expired") {
      scheduleLabel = "需重新登录"
      scheduleTone = "danger"
    } else if (paused) {
      scheduleLabel = "管理员暂停定时"
      scheduleTone = "warn"
    } else if (enabled) {
      scheduleLabel = `每日 ${time}`
      scheduleTone = "info"
    }

    return {
      name: safeStr(acc?.name || "未命名账号"),
      targets,
      time,
      enabled,
      paused,
      login,
      loginLabel,
      loginTone,
      scheduleLabel,
      scheduleTone,
    }
  })

  return {
    tpl: "account-list/index",
    view: {
      generatedAt: nowBeijingLabel(),
      totalAccounts: accounts.length,
      onlineCount,
      expiredCount,
      targetSum,
      accounts,
    },
  }
}

function prepareSparkResultData(data) {
  const s = data?.summary || {}
  const summary = {
    total: safeNum(s.total),
    success: safeNum(s.success),
    failed: safeNum(s.failed),
    skipped: safeNum(s.skipped),
    unknown: safeNum(s.unknown),
    cancelled: safeNum(s.cancelled),
  }

  const hasAccounts = Array.isArray(data?.accounts) && data.accounts.length > 0
  const accounts = hasAccounts
    ? data.accounts.map(a => {
        const total = safeNum(a?.total)
        const completed = safeNum(a?.completed)
        const progressPct = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0
        return {
          accountId: safeStr(a?.accountId),
          name: safeStr(a?.name || "未命名账号"),
          total,
          completed,
          progressPct,
          success: safeNum(a?.success),
          failed: safeNum(a?.failed),
          skipped: safeNum(a?.skipped),
          unknown: safeNum(a?.unknown),
          cancelled: safeNum(a?.cancelled),
        }
      })
    : []

  const denom = summary.success + summary.failed + summary.unknown
  const confirmPct = denom > 0 ? Math.round((summary.success / denom) * 100) : null
  const confirmRate = confirmPct !== null ? `${confirmPct}%` : "暂无"
  const ringCircumference = 163.36 // 2 * Math.PI * 26
  const ringOffset =
    confirmPct !== null ? Number((ringCircumference * (1 - confirmPct / 100)).toFixed(2)) : ringCircumference
  const ringColor =
    confirmPct === null
      ? "rgba(255,255,255,0.3)"
      : confirmPct >= 80
        ? "#4ade80"
        : confirmPct >= 40
          ? "#fbbf24"
          : "#fb7185"

  let headline = "续火发完了"
  let headlineTone = "ok"
  if (summary.total === 0) {
    headline = "没有要发的会话"
    headlineTone = "muted"
  } else if (summary.cancelled === summary.total) {
    headline = "这次任务已取消"
    headlineTone = "muted"
  } else if (summary.failed > 0 && summary.success === 0 && summary.unknown === 0) {
    headline = "这次都没发出去"
    headlineTone = "danger"
  } else if (summary.failed > 0 || summary.unknown > 0 || summary.cancelled > 0) {
    headline = "发完了，部分未成功"
    headlineTone = "warn"
  }

  const rawErrors = Array.isArray(data?.errors) ? data.errors : []
  const errors = rawErrors.slice(0, 6).map(err => {
    const httpNum = Number(err?.httpStatus)
    const httpStatus = Number.isInteger(httpNum) && httpNum >= 100 && httpNum <= 599 ? httpNum : null
    const bizCode = safeStr(err?.bizCode).trim()
    const checkCode = safeStr(err?.checkCode).trim()
    const reason = safeStr(err?.reason).trim()
    const detail = detailText(safeStr(err?.detail).trim())
    const codes = []
    if (httpStatus !== null) codes.push({ label: "HTTP", value: String(httpStatus) })
    if (bizCode) codes.push({ label: "业务码", value: bizCode })
    if (checkCode) codes.push({ label: "审核码", value: checkCode })
    return {
      reasonLabel: reasonText(reason),
      reasonCode: reason,
      codes,
      detail,
      count: safeNum(err?.count || 1),
    }
  })

  const feedbackCode = safeStr(data?.feedbackCode).trim()
  const pluginVersion = safeStr(data?.version).trim() || pkgVersion

  return {
    tpl: "spark-result/index",
    view: {
      generatedAt: nowBeijingLabel(),
      headline,
      headlineTone,
      confirmRate,
      confirmPctLabel: confirmPct !== null ? `${confirmPct}%` : "--",
      ringCircumference,
      ringOffset,
      ringColor,
      isGroupSummaryOnly: !hasAccounts,
      feedbackCode,
      pluginVersion,
      summary,
      accounts,
      errors,
    },
  }
}

function extractImageResult(raw) {
  if (!raw) return null
  if (Buffer.isBuffer(raw)) return raw
  if (typeof raw === "string") {
    const cleaned = raw.replace(/^base64:\/\//, "").replace(/^data:image\/[^;]+;base64,/, "")
    if (!cleaned) return null
    return Buffer.from(cleaned, "base64")
  }
  if (typeof raw === "object" && raw.type === "image") {
    if (Buffer.isBuffer(raw.file)) return raw.file
    if (typeof raw.file === "string") {
      if (raw.file.startsWith("base64://")) {
        return Buffer.from(raw.file.slice("base64://".length), "base64")
      }
      if (raw.file.startsWith("data:image/")) {
        const idx = raw.file.indexOf("base64,")
        if (idx >= 0) return Buffer.from(raw.file.slice(idx + 7), "base64")
      }
    }
    return raw
  }
  return null
}

/**
 * Render a Yunzai image card for douyin-auto-spark.
 * Must NEVER call e.reply(); returns Buffer, Yunzai image segment, or null.
 *
 * @param {object} e Yunzai event object
 * @param {'help'|'account-list'|'spark-result'} type View type
 * @param {object} data View payload matching docs/types.d.ts Views
 * @returns {Promise<Buffer|object|null>}
 */
export async function renderView(e, type, data) {
  if (!e?.runtime || typeof e.runtime.render !== "function") return null

  let prepared = null
  if (type === "help") prepared = prepareHelpData(data)
  else if (type === "account-list") prepared = prepareAccountListData(data)
  else if (type === "spark-result") prepared = prepareSparkResultData(data)
  else return null

  const rendered = await e.runtime.render(
    PLUGIN_ID,
    prepared.tpl,
    {
      ...prepared.view,
      imgType: "png",
      pageGotoParams: { waitUntil: "load" },
    },
    { retType: "base64" },
  )

  return extractImageResult(rendered)
}
