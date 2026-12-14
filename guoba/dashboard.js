;(() => {
  "use strict"

  const q = new URLSearchParams(window.location.search)
  const host = window.__GUOBA__ || {}
  const apiBase = (host.apiBase || q.get("__apiBase") || "/api/custom/douyin-auto-spark").replace(/\/$/, "")
  const tokenKey = host.tokenKey || "guoba-access-token"
  const token = host.token || q.get("token") || ""

  function resolveWebBase() {
    const fromQuery = q.get("__webBase")
    if (fromQuery) return fromQuery.replace(/\/$/, "")
    const idx = apiBase.indexOf("/api/custom/")
    if (idx >= 0) return apiBase.slice(0, idx)
    return ""
  }
  const webBase = resolveWebBase()

  function readGateToken() {
    try {
      return (
        window.sessionStorage.getItem("guoba:gate-token") ||
        window.localStorage.getItem("guoba:gate-token") ||
        ""
      )
    } catch {
      return ""
    }
  }

  // Sync initial theme with Guoba preference or system setting
  function initTheme() {
    let mode = "light"
    try {
      const saved = window.localStorage.getItem("spark-guoba-theme")
      if (saved === "dark" || saved === "light") {
        mode = saved
      } else {
        const guobaTheme = window.localStorage.getItem("guoba:theme") || ""
        if (guobaTheme.includes("dark")) mode = "dark"
      }
    } catch {
      // ignore
    }
    document.documentElement.dataset.theme = mode
  }

  function toggleTheme() {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark"
    document.documentElement.dataset.theme = next
    try {
      window.localStorage.setItem("spark-guoba-theme", next)
    } catch {
      // ignore
    }
  }

  // Safe DOM element builder (never uses innerHTML for untrusted text)
  function el(tag, attrs, ...children) {
    const node = document.createElement(tag)
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === undefined || v === null || v === false) continue
        if (k === "className") node.className = String(v)
        else if (k === "style" && typeof v === "object") Object.assign(node.style, v)
        else if (k.startsWith("on") && typeof v === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), v)
        } else if (k === "checked" || k === "disabled" || k === "selected" || k === "value") {
          node[k] = v
        } else {
          node.setAttribute(k, v === true ? "" : String(v))
        }
      }
    }
    for (const child of children.flat()) {
      if (child === undefined || child === null || child === false) continue
      node.appendChild(typeof child === "string" || typeof child === "number" ? document.createTextNode(String(child)) : child)
    }
    return node
  }

  function clearNode(node) {
    while (node.firstChild) node.removeChild(node.firstChild)
  }

  // Formatting helpers (Beijing time UTC+8)
  function fmtDateTime(ms) {
    if (!ms) return "暂无"
    const d = new Date(Number(ms) + 8 * 3600 * 1000)
    const y = d.getUTCFullYear()
    const m = String(d.getUTCMonth() + 1).padStart(2, "0")
    const day = String(d.getUTCDate()).padStart(2, "0")
    const h = String(d.getUTCHours()).padStart(2, "0")
    const min = String(d.getUTCMinutes()).padStart(2, "0")
    return `${y}-${m}-${day} ${h}:${min}`
  }

  function fmtBytes(bytes) {
    const n = Number(bytes || 0)
    if (n < 1024) return `${n} B`
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`
    return `${(n / (1024 * 1024)).toFixed(2)} MiB`
  }

  function fmtDurationMs(ms) {
    const n = Number(ms || 0)
    if (n <= 0) return "0ms"
    if (n < 1000) return `${n}ms`
    return `${(n / 1000).toFixed(2)}s`
  }

  function loginBadge(login) {
    if (login === "online") return el("span", { className: "badge badge-ok" }, "在线")
    if (login === "expired") return el("span", { className: "badge badge-danger" }, "登录失效")
    return el("span", { className: "badge badge-warn" }, "状态未知")
  }

  function actionLabel(act) {
    const map = {
      disableUser: "停用用户",
      enableUser: "恢复用户",
      deleteUser: "删除用户",
      pauseAccount: "暂停账号定时",
      resumeAccount: "恢复账号定时",
      unbindAccount: "解绑账号",
    }
    return map[act] || act
  }

  function sourceLabel(src) {
    return { scheduled: "定时任务", manual: "手动执行", retry: "失败重试" }[src] || src
  }

  function reasonLabel(reason) {
    const map = {
    upload_failed: "图片上传失败",
    invalid_image: "图片无效或已删除",
    image_unsupported: "请联系主人发送 #抖音安装依赖 更新桥接",
    emoji_unsupported: "请联系主人发送 #抖音安装依赖 更新桥接",
    emoji_missing: "账号未设置续火花地址",
    emoji_expired: "续火花地址已过期",
    template_changed: "部分已发送，模板已修改，今日跳过",
      already_sent: "当日已有回执",
      uncertain: "当日已有未确认结果",
      expired: "账号登录失效",
      rejected: "抖音服务端拒绝",
      unknown: "未收到明确回执",
      interrupted: "进程中断",
      deselected: "发送前取消勾选",
      cancelled: "任务取消或用户停用",
      invalid: "模板校验失败",
      offline: "桥接离线或超时",
    }
    return map[reason] || reason || "未标注原因"
  }

  function detailLabel(detail) {
    if (!detail) return ""
    const map = {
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

  function diagCodeParts(row) {
    const parts = []
    if (row.httpStatus !== null && row.httpStatus !== undefined) parts.push(`HTTP ${row.httpStatus}`)
    if (row.bizCode) parts.push(`业务码 ${row.bizCode}`)
    if (row.checkCode) parts.push(`审核码 ${row.checkCode}`)
    return parts
  }

  async function copyPlainText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text)
        return true
      }
    } catch {}
    try {
      const ta = document.createElement("textarea")
      ta.value = text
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

  // Toast & Auth Banner
  const authBanner = document.getElementById("auth-banner")
  const toastRoot = document.getElementById("toast-root")
  const panelRoot = document.getElementById("panel-root")
  const modalRoot = document.getElementById("modal-root")
  const topbarMeta = document.getElementById("topbar-meta")

  function showToast(message, tone = "ok") {
    const item = el("div", { className: `toast toast-${tone}` }, message)
    toastRoot.appendChild(item)
    window.setTimeout(() => item.remove(), 4200)
  }

  function setAuthBanner(message, tone = "warn") {
    if (!message) {
      authBanner.classList.add("hidden")
      clearNode(authBanner)
      return
    }
    authBanner.className = `banner banner-${tone}`
    clearNode(authBanner)
    authBanner.appendChild(el("span", null, message))
    authBanner.appendChild(
      el(
        "button",
        {
          type: "button",
          className: "btn btn-sm",
          onClick: () => setAuthBanner(""),
        },
        "我知道了",
      ),
    )
  }

  function handleAuthGateFailure(status, code, message) {
    if (status === 401 || code === 4233 || code === 4234) {
      setAuthBanner(
        "锅巴登录状态已失效，请返回锅巴主界面重新登录后再刷新本页面（本扩展不收集锅巴密码）。",
        "danger",
      )
      return true
    }
    if (status === 423 || code === 4230) {
      setAuthBanner("锅巴面板当前处于冻结状态，请在聊天中向机器人发送 #锅巴解冻 后重试。", "danger")
      return true
    }
    if (status === 403 || code === 4231 || code === 4232) {
      setAuthBanner(
        "此管理操作受锅巴二级密码保护。请先返回锅巴面板完成二级解锁，再回来重新执行（本扩展不收集锅巴密码）。",
        "warn",
      )
      return true
    }
    if (message && message.includes("二级密码")) {
      setAuthBanner("请返回锅巴面板完成二级密码解锁后再执行管理操作。", "warn")
      return true
    }
    return false
  }

  // Custom API Request (GuobaReply<T>)
  async function guobaRequest(route, options = {}) {
    const method = options.method || "GET"
    const qs = new URLSearchParams()
    if (options.query) {
      for (const [k, v] of Object.entries(options.query)) {
        if (v !== undefined && v !== null && v !== "") qs.set(k, String(v))
      }
    }
    const queryStr = qs.toString() ? `?${qs.toString()}` : ""
    const headers = {}
    if (token) headers[tokenKey] = token
    let body
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json"
      body = JSON.stringify(options.body)
    }

    const res = await fetch(`${apiBase}${route}${queryStr}`, {
      method,
      headers,
      body,
      credentials: "same-origin",
      cache: "no-store",
    })

    let payload = null
    try {
      payload = await res.json()
    } catch {
      payload = null
    }

    if (!res.ok || !payload || !payload.ok) {
      const code = payload?.code ?? res.status
      const msg = payload?.message || `请求失败 (${res.status})`
      handleAuthGateFailure(res.status, code, msg)
      throw new Error(msg)
    }

    return payload.result
  }

  // Native Guoba Plugin Action Request
  async function runPluginAction(action, payloadObj) {
    const headers = { "Content-Type": "application/json" }
    if (token) headers[tokenKey] = token
    const gateToken = readGateToken()
    if (gateToken) headers["guoba-gate-token"] = gateToken

    const endpoint = `${webBase}/api/plugin/do/douyin-auto-spark/action`
    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify({
        action,
        args: [payloadObj],
      }),
    })

    let data = null
    try {
      data = await res.json()
    } catch {
      data = null
    }

    if (!res.ok || !data || !data.ok) {
      const code = data?.code ?? res.status
      const msg = data?.message || `执行管理操作失败 (${res.status})`
      handleAuthGateFailure(res.status, code, msg)
      throw new Error(msg)
    }
    return data.result
  }

  // Modal controller
  let closeModalHandler = null
  function openModal(title, contentNode, footerNodes = [], wide = false) {
    clearNode(modalRoot)
    const panel = el(
      "div",
      { className: `modal-panel${wide ? " modal-panel-wide" : ""}` },
      el(
        "div",
        { className: "modal-head" },
        el("h2", { className: "modal-title" }, title),
        el(
          "button",
          {
            type: "button",
            className: "btn btn-sm",
            "aria-label": "关闭弹窗",
            onClick: closeModal,
          },
          "关闭",
        ),
      ),
      contentNode,
      footerNodes.length ? el("div", { className: "modal-foot" }, ...footerNodes) : null,
    )
    modalRoot.appendChild(panel)
    modalRoot.classList.remove("hidden")
    closeModalHandler = ev => {
      if (ev.key === "Escape") closeModal()
    }
    window.addEventListener("keydown", closeModalHandler)
  }

  function closeModal() {
    modalRoot.classList.add("hidden")
    clearNode(modalRoot)
    if (closeModalHandler) {
      window.removeEventListener("keydown", closeModalHandler)
      closeModalHandler = null
    }
  }

  modalRoot.addEventListener("mousedown", ev => {
    if (ev.target === modalRoot) closeModal()
  })

  // Sensitive Admin Action Confirmation Dialog
  function confirmAdminAction({ action, user, account, onDone }) {
    const targetId = account ? account.id : user.id
    const confirmCode = `${action}:${targetId}`
    const isDestructive = action === "deleteUser" || action === "unbindAccount"

    const impactMap = {
      disableUser:
        "停用将立即撤销该用户的全部个人 WebUI 会话与未用链接，并阻止后续定时和手动续火。注意：无法撤回已经提交给抖音的消息。恢复后将保留原账号与目标配置。",
      enableUser: "恢复后该用户可重新获取个人链接，原账号与已勾选会话配置将恢复生效。",
      deleteUser:
        "删除将永久清除该用户、名下全部抖音账号、会话缓存与发送历史，不可撤销。删除后该用户仍可通过私聊重新注册绑定。",
      pauseAccount:
        "管理员暂停该账号的每日定时续火任务，用户本人的 enabled 开关保持不变且无法自行解除暂停。",
      resumeAccount: "恢复该账号的管理员定时放行，之后按用户自身的定时设置执行。",
      unbindAccount:
        "解绑将永久删除该抖音账号的凭证、关联会话与发送明细，不可撤销。",
    }

    let typedConfirm = ""
    let busy = false
    const confirmBtn = el(
      "button",
      {
        type: "button",
        className: isDestructive ? "btn btn-danger" : "btn btn-primary",
        disabled: isDestructive,
        onClick: async () => {
          if (busy) return
          if (isDestructive && typedConfirm.trim() !== targetId) {
            showToast("请输入完整的目标 ID 以确认操作", "warn")
            return
          }
          busy = true
          confirmBtn.disabled = true
          confirmBtn.textContent = "执行中..."
          try {
            const payload = {
              userId: account ? account.userId : user.id,
              confirm: confirmCode,
            }
            if (account) payload.accountId = account.id
            await runPluginAction(action, payload)
            closeModal()
            showToast(`已执行：${actionLabel(action)}`, "ok")
            await refreshOverviewMeta()
            if (onDone) await onDone()
          } catch (err) {
            showToast(err.message || "操作失败", "danger")
            busy = false
            confirmBtn.disabled = false
            confirmBtn.textContent = `确认${actionLabel(action)}`
          }
        },
      },
      `确认${actionLabel(action)}`,
    )

    const body = el(
      "div",
      { className: "stack" },
      el(
        "div",
        { className: isDestructive ? "banner banner-danger" : "banner banner-warn", style: { marginBottom: "0" } },
        impactMap[action] || "请确认是否执行此管理操作。",
      ),
      el(
        "div",
        { className: "diag-item" },
        el("div", { className: "diag-key" }, "受影响目标"),
        user
          ? el(
              "div",
              { className: "diag-val" },
              `用户：${user.nickname}（QQ ${user.qq} · ID ${user.id}）`,
            )
          : null,
        account
          ? el(
              "div",
              { className: "diag-val" },
              `账号：${account.name}（昵称 ${account.nickname || "未知"} · UID ${account.uid} · ID ${account.id}）`,
            )
          : null,
        el("div", { className: "muted mono", style: { marginTop: "4px" } }, `confirm = ${confirmCode}`),
      ),
    )

    if (isDestructive) {
      const input = el("input", {
        type: "text",
        className: "input mono",
        placeholder: `输入目标 ID：${targetId}`,
        onInput: ev => {
          typedConfirm = ev.target.value
          confirmBtn.disabled = typedConfirm.trim() !== targetId
        },
      })
      body.appendChild(
        el(
          "div",
          { className: "field-group" },
          el("label", { className: "field-label" }, `高风险操作二次确认：请输入目标 ID (${targetId})`),
          input,
        ),
      )
    }

    openModal(`确认操作 · ${actionLabel(action)}`, body, [
      el("button", { type: "button", className: "btn", onClick: closeModal }, "取消"),
      confirmBtn,
    ])
  }

  // Reusable SVG Trend Chart (safe DOM namespace creation)
  function buildTrendSvg(points, days) {
    if (!points || points.length === 0) {
      return el("div", { className: "empty-state" }, "暂无统计数据。")
    }
    const maxVal = Math.max(
      1,
      ...points.map(p => p.success + p.failed + p.unknown + p.skipped + p.cancelled),
    )
    const width = Math.max(600, points.length * (days === 30 ? 22 : 76))
    const height = 215
    const padL = 38
    const padR = 14
    const padT = 16
    const padB = 30
    const plotW = width - padL - padR
    const plotH = height - padT - padB
    const slotW = plotW / points.length
    const barW = Math.max(8, Math.min(28, slotW * 0.56))

    const svgNS = "http://www.w3.org/2000/svg"
    function svgEl(tag, attrs = {}) {
      const node = document.createElementNS(svgNS, tag)
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v))
      return node
    }

    const summaryBar = el("div", { className: "banner banner-info tabular", style: { marginBottom: "10px" } })
    function updateSummary(pt) {
      clearNode(summaryBar)
      const rate = pt.successRate === null ? "无有效发送" : `${Math.round(pt.successRate * 100)}%`
      summaryBar.appendChild(
        el(
          "span",
          null,
          `${pt.day} · 确认 ${pt.success} · 失败 ${pt.failed} · 未确认 ${pt.unknown} · 跳过 ${pt.skipped} · 取消 ${pt.cancelled} · 活跃用户 ${pt.active}`,
        ),
      )
      summaryBar.appendChild(
        el(
          "strong",
          null,
          `确认率 ${rate} · 定时 ${pt.scheduled} / 手动 ${pt.manual} · 平均耗时 ${fmtDurationMs(pt.avgMs)}`,
        ),
      )
    }
    updateSummary(points[points.length - 1])

    const svg = svgEl("svg", {
      viewBox: `0 0 ${width} ${height}`,
      width: "100%",
      height,
      role: "img",
      "aria-label": `近 ${days} 天续火执行趋势图`,
    })
    svg.style.minWidth = days === 30 ? "640px" : "440px"
    svg.style.display = "block"

    for (const ratio of [0, 0.5, 1]) {
      const y = padT + plotH * (1 - ratio)
      svg.appendChild(
        svgEl("line", {
          x1: padL,
          x2: width - padR,
          y1: y,
          y2: y,
          stroke: "var(--border)",
          ...(ratio > 0 ? { "stroke-dasharray": "3 3" } : {}),
        }),
      )
      const txt = svgEl("text", {
        x: padL - 6,
        y: y + 4,
        "text-anchor": "end",
        fill: "var(--ink-muted)",
        "font-size": "11",
      })
      txt.textContent = String(Math.round(maxVal * ratio))
      svg.appendChild(txt)
    }

    points.forEach((pt, idx) => {
      const cx = padL + idx * slotW + slotW / 2
      const x = cx - barW / 2
      const g = svgEl("g", { tabindex: "0" })
      g.style.cursor = "pointer"
      const hoverRect = svgEl("rect", {
        x: padL + idx * slotW,
        y: padT,
        width: slotW,
        height: plotH,
        fill: "transparent",
        rx: 4,
      })
      g.appendChild(hoverRect)
      g.addEventListener("mouseenter", () => {
        hoverRect.setAttribute("fill", "var(--accent-soft)")
        updateSummary(pt)
      })
      g.addEventListener("mouseleave", () => {
        hoverRect.setAttribute("fill", "transparent")
      })
      g.addEventListener("focus", () => updateSummary(pt))

      const segs = [
        [pt.success, "var(--ok)"],
        [pt.unknown, "var(--warn)"],
        [pt.failed, "var(--danger)"],
        [pt.skipped + pt.cancelled, "var(--border-strong)"],
      ]
      let cursorY = padT + plotH
      for (const [val, color] of segs) {
        if (val <= 0) continue
        const h = (val / maxVal) * plotH
        cursorY -= h
        g.appendChild(
          svgEl("rect", {
            x,
            y: cursorY,
            width: barW,
            height: Math.max(1.5, h),
            fill: color,
            rx: 2,
          }),
        )
      }

      if (days === 7 || idx % 5 === 0 || idx === points.length - 1) {
        const lbl = svgEl("text", {
          x: cx,
          y: height - 8,
          "text-anchor": "middle",
          fill: "var(--ink-muted)",
          "font-size": "11",
        })
        lbl.textContent = pt.day.slice(5)
        g.appendChild(lbl)
      }
      svg.appendChild(g)
    })

    return el(
      "div",
      null,
      summaryBar,
      el("div", { className: "chart-wrap" }, svg),
      el(
        "div",
        { className: "chart-legend" },
        el("span", { className: "legend-item" }, el("span", { className: "legend-swatch", style: { background: "var(--ok)" } }), "已获确认"),
        el("span", { className: "legend-item" }, el("span", { className: "legend-swatch", style: { background: "var(--warn)" } }), "未确认回执"),
        el("span", { className: "legend-item" }, el("span", { className: "legend-swatch", style: { background: "var(--danger)" } }), "发送失败"),
        el("span", { className: "legend-item" }, el("span", { className: "legend-swatch", style: { background: "var(--border-strong)" } }), "跳过 / 取消"),
      ),
    )
  }

  // State per tab
  const state = {
    tab: "overview",
    users: { page: 1, size: 20, search: "", disabled: "", abnormal: "", sort: "created", order: "desc" },
    accounts: { page: 1, size: 20, search: "", login: "", userId: "" },
    statsDays: 7,
    auditPage: 1,
    feedbackCode: "",
    templateDraft: null,
    templateVars: null,
    globalTemplate: "",
    sampleAccount: "示例主号",
    sampleFriend: "小明",
    previewText: "",
    quote: null,
  }

  async function refreshOverviewMeta() {
    try {
      const ov = await guobaRequest("/overview")
      topbarMeta.textContent = `北京时间 ${ov.day} · 用户 ${ov.users.total} · 账号 ${ov.accounts.total} · 队列 ${ov.queue.active}/${ov.queue.limit}（等待 ${ov.queue.waiting}）`
    } catch {
      topbarMeta.textContent = "等待锅巴接口连接"
    }
  }

  // 1. Overview Tab
  async function renderOverview() {
    panelRoot.appendChild(el("div", { className: "empty-state" }, "正在加载全局运行总览..."))
    const [ov, queue, failures] = await Promise.all([
      guobaRequest("/overview"),
      guobaRequest("/queue"),
      guobaRequest("/failures"),
    ])
    clearNode(panelRoot)
    topbarMeta.textContent = `北京时间 ${ov.day} · 用户 ${ov.users.total} · 账号 ${ov.accounts.total} · 队列 ${queue.active}/${queue.limit}（等待 ${queue.waiting}）`

    const totalSent = ov.sent.success + ov.sent.failed + ov.sent.unknown
    const rateStr = totalSent > 0 ? `${Math.round((ov.sent.success / totalSent) * 100)}%` : "暂无发送"

    panelRoot.appendChild(
      el(
        "section",
        { className: "metrics-grid" },
        el(
          "div",
          { className: "metric-card" },
          el("div", { className: "metric-label" }, "总用户数"),
          el("div", { className: "metric-value tabular" }, ov.users.total),
          el("div", { className: "metric-detail tabular" }, `正常 ${ov.users.enabled} · 已停用 ${ov.users.disabled}`),
        ),
        el(
          "div",
          { className: "metric-card" },
          el("div", { className: "metric-label" }, "绑定抖音账号"),
          el("div", { className: "metric-value tabular" }, ov.accounts.total),
          el("div", { className: "metric-detail tabular" }, `在线 ${ov.accounts.online} · 失效 ${ov.accounts.expired}`),
        ),
        el(
          "div",
          { className: "metric-card" },
          el("div", { className: "metric-label" }, "已勾选续火目标"),
          el("div", { className: "metric-value tabular" }, ov.targets.total),
          el("div", { className: "metric-detail tabular" }, `好友 ${ov.targets.friends} · 群聊 ${ov.targets.groups}`),
        ),
        el(
          "div",
          { className: "metric-card" },
          el("div", { className: "metric-label" }, "实时工作队列（含扫码/同步/发送）"),
          el("div", { className: "metric-value tabular" }, `${queue.active} / ${queue.limit}`),
          el(
            "div",
            { className: "queue-bar-track" },
            el("div", {
              className: "queue-bar-fill",
              style: { width: `${queue.limit > 0 ? Math.min(100, Math.round((queue.active / queue.limit) * 100)) : 0}%` },
            }),
          ),
          el("div", { className: "metric-detail tabular" }, `排队等待 ${queue.waiting} 个单元`),
        ),
      ),
    )

    const todayCard = el(
      "section",
      { className: "card" },
      el(
        "div",
        { className: "card-head" },
        el(
          "div",
          null,
          el("h2", { className: "card-title" }, `今日执行汇总 (${ov.day})`),
          el("p", { className: "card-sub tabular" }, `上次定时：${fmtDateTime(ov.lastScheduled)} · 下次预计：${fmtDateTime(ov.nextScheduled)}`),
        ),
        el("span", { className: "badge badge-info tabular" }, `今日确认率：${rateStr}`),
      ),
      el(
        "div",
        { className: "diag-grid tabular" },
        el("div", { className: "diag-item" }, el("div", { className: "diag-key" }, "已获确认"), el("div", { className: "diag-val", style: { color: "var(--ok)" } }, ov.sent.success)),
        el("div", { className: "diag-item" }, el("div", { className: "diag-key" }, "发送失败"), el("div", { className: "diag-val", style: { color: "var(--danger)" } }, ov.sent.failed)),
        el("div", { className: "diag-item" }, el("div", { className: "diag-key" }, "未确认回执"), el("div", { className: "diag-val", style: { color: "var(--warn)" } }, ov.sent.unknown)),
        el("div", { className: "diag-item" }, el("div", { className: "diag-key" }, "跳过 / 取消"), el("div", { className: "diag-val" }, `${ov.sent.skipped} / ${ov.sent.cancelled}`)),
      ),
    )

    const failCard = el(
      "section",
      { className: "card" },
      el(
        "div",
        { className: "card-head" },
        el(
          "div",
          null,
          el("h2", { className: "card-title" }, "保留期内失败与未确认原因分布"),
          el("p", { className: "card-sub" }, "按失败原因统计，方便看是不是掉登录或桥接出错"),
        ),
      ),
      failures.length === 0
        ? el("div", { className: "empty-state" }, "保留期内暂无失败或未确认记录。")
        : el(
            "div",
            { className: "table-wrap" },
            el(
              "table",
              { className: "data-table" },
              el("thead", null, el("tr", null, el("th", null, "原因代码"), el("th", null, "说明"), el("th", null, "次数"))),
              el(
                "tbody",
                null,
                ...failures.map(f =>
                  el(
                    "tr",
                    null,
                    el("td", { className: "mono" }, f.reason || "(空)"),
                    el("td", null, reasonLabel(f.reason)),
                    el("td", { className: "tabular" }, f.count),
                  ),
                ),
              ),
            ),
          ),
    )

    panelRoot.appendChild(el("div", { className: "two-col" }, todayCard, failCard))
  }

  // User Detail Modal
  async function openUserDetail(userId) {
    openModal("加载用户详情...", el("div", { className: "empty-state" }, "正在读取用户资料、名下账号与近 7 天统计..."), [], true)
    try {
      const [detail, accPage, stats7] = await Promise.all([
        guobaRequest(`/users/${encodeURIComponent(userId)}`),
        guobaRequest(`/users/${encodeURIComponent(userId)}/accounts`, { query: { page: 1, size: 50 } }),
        guobaRequest(`/users/${encodeURIComponent(userId)}/statistics`, { query: { days: 7 } }),
      ])
      const ov = detail.overview
      const accTable =
        accPage.items.length === 0
          ? el("div", { className: "empty-state" }, "该用户尚未绑定任何抖音账号。")
          : el(
              "div",
              { className: "table-wrap" },
              el(
                "table",
                { className: "data-table" },
                el(
                  "thead",
                  null,
                  el("tr", null, el("th", null, "别名 / 昵称 / UID"), el("th", null, "登录状态"), el("th", null, "定时与目标"), el("th", null, "操作")),
                ),
                el(
                  "tbody",
                  null,
                  ...accPage.items.map(acc =>
                    el(
                      "tr",
                      null,
                      el(
                        "td",
                        null,
                        el("div", { style: { fontWeight: "650" } }, acc.name),
                        el("div", { className: "muted" }, `${acc.nickname || "未知"} · UID ${acc.uid}`),
                      ),
                      el("td", null, loginBadge(acc.login)),
                      el(
                        "td",
                        { className: "tabular" },
                        el("div", null, `${acc.enabled ? acc.time : "个人关闭"}${acc.paused ? " (管理暂停)" : ""}`),
                        el("div", { className: "muted" }, `好友 ${acc.friends} · 群聊 ${acc.groups}`),
                      ),
                      el(
                        "td",
                        null,
                        el(
                          "div",
                          { className: "action-cell" },
                          el(
                            "button",
                            {
                              type: "button",
                              className: "btn btn-sm",
                              onClick: () =>
                                confirmAdminAction({
                                  action: acc.paused ? "resumeAccount" : "pauseAccount",
                                  user: detail,
                                  account: acc,
                                  onDone: () => openUserDetail(userId),
                                }),
                            },
                            acc.paused ? "恢复定时" : "暂停定时",
                          ),
                          el(
                            "button",
                            {
                              type: "button",
                              className: "btn btn-sm btn-danger",
                              onClick: () =>
                                confirmAdminAction({
                                  action: "unbindAccount",
                                  user: detail,
                                  account: acc,
                                  onDone: () => openUserDetail(userId),
                                }),
                            },
                            "解绑",
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            )

      const content = el(
        "div",
        { className: "stack" },
        el(
          "div",
          { className: "diag-grid" },
          el("div", { className: "diag-item" }, el("div", { className: "diag-key" }, "用户身份"), el("div", { className: "diag-val" }, `${detail.nickname} (QQ ${detail.qq})`), el("div", { className: "muted mono" }, `${detail.adapter} / Bot ${detail.bot} / ${detail.id}`)),
          el("div", { className: "diag-item" }, el("div", { className: "diag-key" }, "账户状态"), el("div", { className: "diag-val" }, detail.disabled ? "已停用" : "正常"), el("div", { className: "muted tabular" }, `注册 ${fmtDateTime(detail.created)} · 活跃 ${fmtDateTime(detail.lastSeen)}`)),
          el("div", { className: "diag-item" }, el("div", { className: "diag-key" }, "今日概览"), el("div", { className: "diag-val tabular" }, `目标 ${ov.targets.total} · 确认 ${ov.sent.success}`), el("div", { className: "muted tabular" }, `失败 ${ov.sent.failed} · 未确认 ${ov.sent.unknown} · 跳过 ${ov.sent.skipped}`)),
        ),
        el("h3", { className: "card-title" }, `名下抖音账号 (${accPage.total})`),
        accTable,
        el("h3", { className: "card-title" }, "该用户近 7 天送达趋势"),
        buildTrendSvg(stats7, 7),
      )

      openModal(`用户详情 · ${detail.nickname}`, content, [], true)
    } catch (err) {
      openModal("用户详情加载失败", el("div", { className: "banner banner-danger" }, err.message))
    }
  }

  // 2. Users Tab
  async function renderUsers() {
    const f = state.users
    panelRoot.appendChild(el("div", { className: "empty-state" }, "正在加载用户列表..."))
    const res = await guobaRequest("/users", {
      query: {
        page: f.page,
        size: f.size,
        search: f.search,
        disabled: f.disabled,
        abnormal: f.abnormal,
        sort: f.sort,
        order: f.order,
      },
    })
    clearNode(panelRoot)

    const searchInput = el("input", {
      type: "search",
      className: "input input-grow",
      placeholder: "搜索 QQ、昵称或名下账号别名",
      value: f.search,
      "aria-label": "搜索用户",
      onKeydown: ev => {
        if (ev.key === "Enter") {
          f.search = searchInput.value.trim()
          f.page = 1
          void renderActiveTab()
        }
      },
    })

    const toolbar = el(
      "div",
      { className: "toolbar" },
      searchInput,
      el(
        "select",
        {
          className: "select",
          "aria-label": "按停用状态筛选",
          value: f.disabled,
          onChange: ev => {
            f.disabled = ev.target.value
            f.page = 1
            void renderActiveTab()
          },
        },
        el("option", { value: "", selected: f.disabled === "" }, "全部状态"),
        el("option", { value: "false", selected: f.disabled === "false" }, "仅正常用户"),
        el("option", { value: "true", selected: f.disabled === "true" }, "仅已停用"),
      ),
      el(
        "select",
        {
          className: "select",
          "aria-label": "按异常账号筛选",
          value: f.abnormal,
          onChange: ev => {
            f.abnormal = ev.target.value
            f.page = 1
            void renderActiveTab()
          },
        },
        el("option", { value: "", selected: f.abnormal === "" }, "全部健康度"),
        el("option", { value: "true", selected: f.abnormal === "true" }, "存在异常账号"),
        el("option", { value: "false", selected: f.abnormal === "false" }, "全部账号正常"),
      ),
      el(
        "select",
        {
          className: "select",
          "aria-label": "排序字段",
          value: f.sort,
          onChange: ev => {
            f.sort = ev.target.value
            f.page = 1
            void renderActiveTab()
          },
        },
        el("option", { value: "created", selected: f.sort === "created" }, "按注册时间"),
        el("option", { value: "lastSeen", selected: f.sort === "lastSeen" }, "按最近活跃"),
        el("option", { value: "accounts", selected: f.sort === "accounts" }, "按绑定账号数"),
        el("option", { value: "targets", selected: f.sort === "targets" }, "按续火目标数"),
      ),
      el(
        "select",
        {
          className: "select",
          "aria-label": "排序方向",
          value: f.order,
          onChange: ev => {
            f.order = ev.target.value
            f.page = 1
            void renderActiveTab()
          },
        },
        el("option", { value: "desc", selected: f.order === "desc" }, "降序"),
        el("option", { value: "asc", selected: f.order === "asc" }, "升序"),
      ),
      el(
        "button",
        {
          type: "button",
          className: "btn btn-primary",
          onClick: () => {
            f.search = searchInput.value.trim()
            f.page = 1
            void renderActiveTab()
          },
        },
        "查询",
      ),
    )

    const totalPages = Math.max(1, Math.ceil(res.total / f.size))
    const card = el(
      "section",
      { className: "card" },
      el(
        "div",
        { className: "card-head" },
        el("div", null, el("h2", { className: "card-title" }, `总用户管理 (${res.total})`), el("p", { className: "card-sub" }, "所有停用、删除、暂停等操作都会记入操作日志")),
      ),
      toolbar,
      res.items.length === 0
        ? el("div", { className: "empty-state" }, "没有匹配的用户记录。")
        : el(
            "div",
            { className: "table-wrap" },
            el(
              "table",
              { className: "data-table" },
              el(
                "thead",
                null,
                el(
                  "tr",
                  null,
                  el("th", null, "用户 / QQ"),
                  el("th", null, "状态"),
                  el("th", null, "账号 / 目标"),
                  el("th", null, "今日确认"),
                  el("th", null, "最近活跃"),
                  el("th", null, "管理操作"),
                ),
              ),
              el(
                "tbody",
                null,
                ...res.items.map(u =>
                  el(
                    "tr",
                    null,
                    el(
                      "td",
                      null,
                      el("div", { style: { fontWeight: "650" } }, u.nickname),
                      el("div", { className: "muted mono" }, `QQ ${u.qq} · ${u.adapter} · ${u.id}`),
                    ),
                    el(
                      "td",
                      null,
                      el(
                        "div",
                        { style: { display: "flex", gap: "6px", flexWrap: "wrap" } },
                        u.disabled ? el("span", { className: "badge badge-danger" }, "已停用") : el("span", { className: "badge badge-ok" }, "正常"),
                        u.abnormal ? el("span", { className: "badge badge-warn" }, "账号异常") : null,
                      ),
                    ),
                    el("td", { className: "tabular" }, `${u.accounts} 账号 / ${u.targets} 目标`),
                    el("td", { className: "tabular", style: { color: "var(--ok)", fontWeight: "650" } }, u.success),
                    el("td", { className: "tabular muted" }, fmtDateTime(u.lastSeen)),
                    el(
                      "td",
                      null,
                      el(
                        "div",
                        { className: "action-cell" },
                        el("button", { type: "button", className: "btn btn-sm", onClick: () => void openUserDetail(u.id) }, "详情与账号"),
                        el(
                          "button",
                          {
                            type: "button",
                            className: "btn btn-sm",
                            onClick: () =>
                              confirmAdminAction({
                                action: u.disabled ? "enableUser" : "disableUser",
                                user: u,
                                onDone: renderActiveTab,
                              }),
                          },
                          u.disabled ? "恢复" : "停用",
                        ),
                        el(
                          "button",
                          {
                            type: "button",
                            className: "btn btn-sm btn-danger",
                            onClick: () =>
                              confirmAdminAction({
                                action: "deleteUser",
                                user: u,
                                onDone: renderActiveTab,
                              }),
                          },
                          "删除",
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
      buildPagination(f.page, totalPages, res.total, nextP => {
        f.page = nextP
        void renderActiveTab()
      }),
    )

    panelRoot.appendChild(card)
  }

  // Account History Modal
  async function openAccountHistory(accountId) {
    openModal("加载账号历史...", el("div", { className: "empty-state" }, "正在读取账号状态与执行历史..."), [], true)
    let page = 1
    async function loadModalPage() {
      try {
        const [acc, hist] = await Promise.all([
          guobaRequest(`/accounts/${encodeURIComponent(accountId)}`),
          guobaRequest(`/accounts/${encodeURIComponent(accountId)}/history`, { query: { page, size: 15 } }),
        ])
        const totalPages = Math.max(1, Math.ceil(hist.total / 15))
        const body = el(
          "div",
          { className: "stack" },
          el(
            "div",
            { className: "diag-grid" },
            el("div", { className: "diag-item" }, el("div", { className: "diag-key" }, "抖音账号"), el("div", { className: "diag-val" }, `${acc.name} (${acc.nickname || "未知"})`), el("div", { className: "muted mono" }, `UID ${acc.uid} · ID ${acc.id}`)),
            el("div", { className: "diag-item" }, el("div", { className: "diag-key" }, "所属用户"), el("div", { className: "diag-val" }, `${acc.owner} (QQ ${acc.qq})`), el("div", { className: "muted" }, acc.disabled ? "用户已停用" : "用户正常")),
            el("div", { className: "diag-item" }, el("div", { className: "diag-key" }, "调度与目标"), el("div", { className: "diag-val tabular" }, `${acc.time} · 好友 ${acc.friends} / 群聊 ${acc.groups}`), el("div", { className: "muted tabular" }, `最近执行：${fmtDateTime(acc.lastRun)}`)),
          ),
          acc.error ? el("div", { className: "banner banner-danger", style: { marginBottom: "0" } }, `最近异常：${acc.error}`) : null,
          hist.items.length === 0
            ? el("div", { className: "empty-state" }, "该账号暂无执行历史。")
            : el(
                "div",
                { className: "table-wrap" },
                el(
                  "table",
                  { className: "data-table" },
                  el("thead", null, el("tr", null, el("th", null, "日期 / 来源"), el("th", null, "总计"), el("th", null, "确认"), el("th", null, "失败"), el("th", null, "未确认"), el("th", null, "跳过"), el("th", null, "时间"))),
                  el(
                    "tbody",
                    null,
                    ...hist.items.map(h =>
                      el(
                        "tr",
                        null,
                        el("td", null, el("span", { className: "tabular", style: { fontWeight: "600" } }, h.day), " ", el("span", { className: "badge badge-muted" }, sourceLabel(h.source))),
                        el("td", { className: "tabular" }, h.total),
                        el("td", { className: "tabular", style: { color: "var(--ok)" } }, h.success),
                        el("td", { className: "tabular", style: { color: "var(--danger)" } }, h.failed),
                        el("td", { className: "tabular", style: { color: "var(--warn)" } }, h.unknown),
                        el("td", { className: "tabular" }, h.skipped),
                        el("td", { className: "tabular muted" }, fmtDateTime(h.created)),
                      ),
                    ),
                  ),
                ),
              ),
          buildPagination(page, totalPages, hist.total, nextP => {
            page = nextP
            void loadModalPage()
          }),
        )
        openModal(`账号执行历史 · ${acc.name}`, body, [], true)
      } catch (err) {
        openModal("读取失败", el("div", { className: "banner banner-danger" }, err.message))
      }
    }
    await loadModalPage()
  }

  // 3. Accounts Tab
  async function renderAccounts() {
    const f = state.accounts
    panelRoot.appendChild(el("div", { className: "empty-state" }, "正在加载全部账号列表..."))
    const res = await guobaRequest("/accounts", {
      query: { page: f.page, size: f.size, search: f.search, login: f.login, userId: f.userId },
    })
    clearNode(panelRoot)

    const searchInput = el("input", {
      type: "search",
      className: "input input-grow",
      placeholder: "搜索 QQ、主人昵称、账号别名、抖音昵称或 UID",
      value: f.search,
      "aria-label": "搜索账号",
      onKeydown: ev => {
        if (ev.key === "Enter") {
          f.search = searchInput.value.trim()
          f.page = 1
          void renderActiveTab()
        }
      },
    })

    const toolbar = el(
      "div",
      { className: "toolbar" },
      searchInput,
      el(
        "select",
        {
          className: "select",
          "aria-label": "按登录状态筛选",
          value: f.login,
          onChange: ev => {
            f.login = ev.target.value
            f.page = 1
            void renderActiveTab()
          },
        },
        el("option", { value: "", selected: f.login === "" }, "全部登录状态"),
        el("option", { value: "online", selected: f.login === "online" }, "在线"),
        el("option", { value: "expired", selected: f.login === "expired" }, "登录失效"),
        el("option", { value: "unknown", selected: f.login === "unknown" }, "状态未知"),
      ),
      el(
        "button",
        {
          type: "button",
          className: "btn btn-primary",
          onClick: () => {
            f.search = searchInput.value.trim()
            f.page = 1
            void renderActiveTab()
          },
        },
        "查询",
      ),
    )

    const totalPages = Math.max(1, Math.ceil(res.total / f.size))
    panelRoot.appendChild(
      el(
        "section",
        { className: "card" },
        el(
          "div",
          { className: "card-head" },
          el("div", null, el("h2", { className: "card-title" }, `全部账号管理 (${res.total})`), el("p", { className: "card-sub" }, "不显示用户的私人文案、好友名单和登录凭据")),
        ),
        toolbar,
        res.items.length === 0
          ? el("div", { className: "empty-state" }, "没有匹配的抖音账号。")
          : el(
              "div",
              { className: "table-wrap" },
              el(
                "table",
                { className: "data-table" },
                el(
                  "thead",
                  null,
                  el("tr", null, el("th", null, "账号 / UID"), el("th", null, "归属用户"), el("th", null, "登录与定时"), el("th", null, "目标数"), el("th", null, "最近执行"), el("th", null, "操作")),
                ),
                el(
                  "tbody",
                  null,
                  ...res.items.map(acc =>
                    el(
                      "tr",
                      null,
                      el(
                        "td",
                        null,
                        el("div", { style: { fontWeight: "650" } }, acc.name),
                        el("div", { className: "muted mono" }, `${acc.nickname || "未知"} · UID ${acc.uid}`),
                        acc.error ? el("div", { style: { color: "var(--danger)", fontSize: "12px" } }, `异常：${acc.error}`) : null,
                      ),
                      el(
                        "td",
                        null,
                        el("div", null, acc.owner),
                        el("div", { className: "muted mono" }, `QQ ${acc.qq}${acc.disabled ? " (已停用)" : ""}`),
                      ),
                      el(
                        "td",
                        null,
                        el(
                          "div",
                          { style: { display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" } },
                          loginBadge(acc.login),
                          acc.paused
                            ? el("span", { className: "badge badge-warn" }, "管理暂停")
                            : acc.enabled
                              ? el("span", { className: "badge badge-muted tabular" }, acc.time)
                              : el("span", { className: "badge badge-muted" }, "个人关闭"),
                        ),
                      ),
                      el("td", { className: "tabular" }, `好友 ${acc.friends} / 群 ${acc.groups}`),
                      el("td", { className: "tabular muted" }, fmtDateTime(acc.lastRun)),
                      el(
                        "td",
                        null,
                        el(
                          "div",
                          { className: "action-cell" },
                          el("button", { type: "button", className: "btn btn-sm", onClick: () => void openAccountHistory(acc.id) }, "历史"),
                          el(
                            "button",
                            {
                              type: "button",
                              className: "btn btn-sm",
                              onClick: () =>
                                confirmAdminAction({
                                  action: acc.paused ? "resumeAccount" : "pauseAccount",
                                  user: { id: acc.userId, nickname: acc.owner, qq: acc.qq },
                                  account: acc,
                                  onDone: renderActiveTab,
                                }),
                            },
                            acc.paused ? "恢复定时" : "暂停定时",
                          ),
                          el(
                            "button",
                            {
                              type: "button",
                              className: "btn btn-sm btn-danger",
                              onClick: () =>
                                confirmAdminAction({
                                  action: "unbindAccount",
                                  user: { id: acc.userId, nickname: acc.owner, qq: acc.qq },
                                  account: acc,
                                  onDone: renderActiveTab,
                                }),
                            },
                            "解绑",
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
        buildPagination(f.page, totalPages, res.total, nextP => {
          f.page = nextP
          void renderActiveTab()
        }),
      ),
    )
  }

  // 4. Statistics Tab
  async function renderStatistics() {
    panelRoot.appendChild(el("div", { className: "empty-state" }, "正在加载全局趋势统计..."))
    const [trend, failures] = await Promise.all([
      guobaRequest("/statistics", { query: { days: state.statsDays } }),
      guobaRequest("/failures"),
    ])
    clearNode(panelRoot)

    const totals = trend.reduce(
      (acc, d) => {
        acc.success += d.success
        acc.failed += d.failed
        acc.unknown += d.unknown
        acc.friends += d.friends
        acc.groups += d.groups
        acc.manual += d.manual
        acc.scheduled += d.scheduled
        acc.newUsers += d.newUsers
        acc.newAccounts += d.newAccounts
        return acc
      },
      { success: 0, failed: 0, unknown: 0, friends: 0, groups: 0, manual: 0, scheduled: 0, newUsers: 0, newAccounts: 0 },
    )
    const denom = totals.success + totals.failed + totals.unknown
    const overallRate = denom > 0 ? `${Math.round((totals.success / denom) * 100)}%` : "暂无发送"

    panelRoot.appendChild(
      el(
        "section",
        { className: "card" },
        el(
          "div",
          { className: "card-head" },
          el("div", null, el("h2", { className: "card-title" }, `近 ${state.statsDays} 天全站发送趋势`), el("p", { className: "card-sub" }, "manual 含手动重试，friends/groups 为成功会话数，确认率分母为 成功+失败+未确认")),
          el(
            "div",
            { className: "action-cell" },
            el("button", { type: "button", className: `btn btn-sm${state.statsDays === 7 ? " btn-primary" : ""}`, onClick: () => { state.statsDays = 7; void renderActiveTab() } }, "近 7 天"),
            el("button", { type: "button", className: `btn btn-sm${state.statsDays === 30 ? " btn-primary" : ""}`, onClick: () => { state.statsDays = 30; void renderActiveTab() } }, "近 30 天"),
          ),
        ),
        el(
          "div",
          { className: "diag-grid tabular", style: { marginBottom: "14px" } },
          el("div", { className: "diag-item" }, el("div", { className: "diag-key" }, `近 ${state.statsDays} 天总确认率`), el("div", { className: "diag-val" }, overallRate), el("div", { className: "muted" }, `确认 ${totals.success} / 失败 ${totals.failed} / 未确认 ${totals.unknown}`)),
          el("div", { className: "diag-item" }, el("div", { className: "diag-key" }, "成功会话构成"), el("div", { className: "diag-val" }, `好友 ${totals.friends} · 群聊 ${totals.groups}`), el("div", { className: "muted" }, `定时 ${totals.scheduled} 次 · 手动 ${totals.manual} 次`)),
          el("div", { className: "diag-item" }, el("div", { className: "diag-key" }, "新增规模"), el("div", { className: "diag-val" }, `新用户 ${totals.newUsers} · 新账号 ${totals.newAccounts}`), el("div", { className: "muted" }, "删除用户或账号后统计按剩余数据重算")),
        ),
        buildTrendSvg(trend, state.statsDays),
      ),
    )

    panelRoot.appendChild(
      el(
        "section",
        { className: "card" },
        el("div", { className: "card-head" }, el("h2", { className: "card-title" }, "每日明细与异常原因")),
        el(
          "div",
          { className: "two-col" },
          el(
            "div",
            { className: "table-wrap" },
            el(
              "table",
              { className: "data-table tabular" },
              el("thead", null, el("tr", null, el("th", null, "日期"), el("th", null, "确认/失败/未确认"), el("th", null, "确认率"), el("th", null, "活跃用户"), el("th", null, "平均耗时"))),
              el(
                "tbody",
                null,
                ...[...trend].reverse().slice(0, 14).map(r =>
                  el(
                    "tr",
                    null,
                    el("td", null, r.day),
                    el("td", null, `${r.success} / ${r.failed} / ${r.unknown}`),
                    el("td", null, r.successRate === null ? "-" : `${Math.round(r.successRate * 100)}%`),
                    el("td", null, r.active),
                    el("td", null, fmtDurationMs(r.avgMs)),
                  ),
                ),
              ),
            ),
          ),
          failures.length === 0
            ? el("div", { className: "empty-state" }, "当前保留期内无失败或未确认记录。")
            : el(
                "div",
                { className: "table-wrap" },
                el(
                  "table",
                  { className: "data-table" },
                  el("thead", null, el("tr", null, el("th", null, "失败/未确认原因"), el("th", null, "次数"))),
                  el("tbody", null, ...failures.map(f => el("tr", null, el("td", null, `${reasonLabel(f.reason)} (${f.reason || "空"})`), el("td", { className: "tabular" }, f.count)))),
                ),
              ),
        ),
      ),
    )
  }

  // 5. Diagnostics Tab
  async function renderDiagnostics() {
    panelRoot.appendChild(el("div", { className: "empty-state" }, "正在检查运行环境与服务诊断..."))
    const [diag, queue] = await Promise.all([guobaRequest("/diagnostics"), guobaRequest("/queue")])
    clearNode(panelRoot)

    panelRoot.appendChild(
      el(
        "section",
        { className: "card" },
        el(
          "div",
          { className: "card-head" },
          el("div", null, el("h2", { className: "card-title" }, "服务诊断与部署检查"), el("p", { className: "card-sub" }, `插件版本 v${diag.version}`)),
        ),
        el(
          "div",
          { className: "diag-grid" },
          el(
            "div",
            { className: "diag-item" },
            el("div", { className: "diag-key" }, "JumpByte 桥接二进制"),
            el("div", { className: "diag-val" }, diag.bridge.installed ? el("span", { className: "badge badge-ok" }, "已安装") : el("span", { className: "badge badge-danger" }, "未安装")),
            el("div", { className: "muted mono", style: { marginTop: "6px" } }, `构建版本：${diag.bridge.build || "未知"}`),
          ),
          el(
            "div",
            { className: "diag-item" },
            el("div", { className: "diag-key" }, "SQLite 数据库"),
            el("div", { className: "diag-val" }, diag.db.connected ? el("span", { className: "badge badge-ok" }, "连接正常") : el("span", { className: "badge badge-danger" }, "连接异常")),
            el("div", { className: "muted tabular", style: { marginTop: "6px" } }, `占用空间：${fmtBytes(diag.db.bytes)}`),
          ),
          el(
            "div",
            { className: "diag-item" },
            el("div", { className: "diag-key" }, "个人 WebUI 服务"),
            el(
              "div",
              { className: "diag-val", style: { display: "flex", gap: "6px", flexWrap: "wrap" } },
              diag.web.listening ? el("span", { className: "badge badge-ok" }, "监听中") : el("span", { className: "badge badge-danger" }, "未监听"),
              diag.web.deployed ? el("span", { className: "badge badge-ok" }, "前端已部署") : el("span", { className: "badge badge-warn" }, "前端未构建"),
            ),
            el("div", { className: "muted tabular", style: { marginTop: "6px" } }, `${diag.web.mode === "mounted" ? "TRSS 共享" : "独立"}端口：${diag.web.port ?? "—"} · ${diag.web.path || "/"}`),
          ),
          el(
            "div",
            { className: "diag-item" },
            el("div", { className: "diag-key" }, "全局定时调度"),
            el("div", { className: "diag-val" }, diag.schedule.enabled ? el("span", { className: "badge badge-ok" }, "已开启") : el("span", { className: "badge badge-warn" }, "全局关闭")),
            el("div", { className: "muted tabular", style: { marginTop: "6px" } }, `新账号默认时间：${diag.schedule.time} (北京时间)`),
          ),
          el(
            "div",
            { className: "diag-item" },
            el("div", { className: "diag-key" }, "工作队列状态"),
            el("div", { className: "diag-val tabular" }, `活动 ${queue.active} / 上限 ${queue.limit}`),
            el("div", { className: "muted tabular", style: { marginTop: "6px" } }, `当前等待：${queue.waiting} 个任务单元`),
          ),
          el(
            "div",
            { className: "diag-item" },
            el("div", { className: "diag-key" }, "文案与一言词库"),
            el("div", { className: "diag-val" }, diag.templateValid ? el("span", { className: "badge badge-ok" }, "全局模板有效") : el("span", { className: "badge badge-danger" }, "模板无效")),
            el("div", { className: "muted tabular", style: { marginTop: "6px" } }, `内置随机一言：${diag.quotes} 条`),
          ),
        ),
      ),
    )
  }

  // 5.5 Feedback Lookup Tab
  async function renderFeedback() {
    panelRoot.appendChild(el("div", { className: "empty-state" }, "正在加载反馈排查数据..."))
    let data = null
    let lookupError = ""
    try {
      data = await guobaRequest("/feedback", { query: state.feedbackCode ? { code: state.feedbackCode } : {} })
    } catch (err) {
      lookupError = err.message || "未找到对应反馈编号"
      try {
        data = await guobaRequest("/feedback")
      } catch {
        data = { query: state.feedbackCode, version: "", task: null, recent: [] }
      }
    }
    clearNode(panelRoot)

    const codeInput = el("input", {
      type: "search",
      className: "input input-grow mono",
      placeholder: "输入用户反馈编号（如 SPK-1214-XXXXXX）或完整任务 ID",
      value: state.feedbackCode,
      "aria-label": "输入反馈编号",
      onKeydown: ev => {
        if (ev.key === "Enter") {
          state.feedbackCode = codeInput.value.trim()
          void renderActiveTab()
        }
      },
    })

    const searchCard = el(
      "section",
      { className: "card" },
      el(
        "div",
        { className: "card-head" },
        el(
          "div",
          null,
          el("h2", { className: "card-title" }, "按反馈编号查询任务诊断"),
          el("p", { className: "card-sub" }, "输入用户提供的反馈编号定位对应任务与上游错误码，不包含好友姓名与消息内容"),
        ),
      ),
      el(
        "div",
        { className: "toolbar", style: { marginBottom: lookupError ? "12px" : "0" } },
        codeInput,
        el(
          "button",
          {
            type: "button",
            className: "btn btn-primary",
            onClick: () => {
              state.feedbackCode = codeInput.value.trim()
              void renderActiveTab()
            },
          },
          "查询",
        ),
        state.feedbackCode
          ? el(
              "button",
              {
                type: "button",
                className: "btn",
                onClick: () => {
                  state.feedbackCode = ""
                  void renderActiveTab()
                },
              },
              "清空",
            )
          : null,
      ),
      lookupError ? el("div", { className: "banner banner-warn", style: { marginBottom: "0" } }, lookupError) : null,
    )
    panelRoot.appendChild(searchCard)

    if (data && data.task) {
      const t = data.task
      const reportLines = [
        "【抖音续火 · 脱敏诊断报告】",
        `反馈编号：${t.feedbackCode || "无"}`,
        `插件版本：v${data.version || "2.0.0"}`,
        `任务日期：${t.day} (${sourceLabel(t.source)} / ${t.status})`,
        `执行时间：${fmtDateTime(t.created)}`,
        `汇总：总计 ${t.summary.total}，确认 ${t.summary.success}，失败 ${t.summary.failed}，未确认 ${t.summary.unknown}，跳过 ${t.summary.skipped}，取消 ${t.summary.cancelled}`,
        ...(t.errors.length
          ? [
              "错误汇总：",
              ...t.errors.map(e => {
                const codes = diagCodeParts(e).join(" / ")
                return `- [${e.count}条] ${[e.reason, codes, detailLabel(e.detail)].filter(Boolean).join(" · ")}`
              }),
            ]
          : ["错误汇总：无异常"]),
      ]

      const detailCard = el(
        "section",
        { className: "card stack" },
        el(
          "div",
          { className: "card-head", style: { marginBottom: "0" } },
          el(
            "div",
            null,
            el("h2", { className: "card-title" }, `诊断详情 · ${t.feedbackCode || t.taskId}`),
            el(
              "p",
              { className: "card-sub tabular" },
              `任务 ID ${t.taskId} · ${t.day} · ${sourceLabel(t.source)} · 插件 v${data.version || "2.0.0"}`,
            ),
          ),
          el(
            "button",
            {
              type: "button",
              className: "btn btn-sm",
              onClick: async () => {
                const ok = await copyPlainText(reportLines.join("\n"))
                showToast(ok ? "已复制脱敏诊断报告" : "复制失败", ok ? "ok" : "warn")
              },
            },
            "复制脱敏诊断报告",
          ),
        ),
        el(
          "div",
          { className: "diag-grid" },
          el(
            "div",
            { className: "diag-item" },
            el("div", { className: "diag-key" }, "归属用户"),
            el("div", { className: "diag-val" }, t.user ? `${t.user.nickname} (QQ ${t.user.qq})` : "用户已删除"),
            el("div", { className: "muted mono" }, t.user ? `${t.user.adapter} · ${t.user.disabled ? "已停用" : "正常"}` : "-"),
          ),
          el(
            "div",
            { className: "diag-item" },
            el("div", { className: "diag-key" }, "执行汇总"),
            el("div", { className: "diag-val tabular" }, `确认 ${t.summary.success} / 总计 ${t.summary.total}`),
            el(
              "div",
              { className: "muted tabular" },
              `失败 ${t.summary.failed} · 未确认 ${t.summary.unknown} · 跳过 ${t.summary.skipped} · 取消 ${t.summary.cancelled}`,
            ),
          ),
          el(
            "div",
            { className: "diag-item" },
            el("div", { className: "diag-key" }, "执行时间"),
            el("div", { className: "diag-val tabular" }, fmtDateTime(t.created)),
            el("div", { className: "muted tabular" }, `结束：${fmtDateTime(t.finished)}`),
          ),
        ),
        t.errors.length > 0
          ? el(
              "div",
              { className: "stack", style: { gap: "8px" } },
              el("h3", { className: "card-title" }, "错误码聚合"),
              el(
                "div",
                { className: "table-wrap" },
                el(
                  "table",
                  { className: "data-table" },
                  el("thead", null, el("tr", null, el("th", null, "原因"), el("th", null, "上游错误码"), el("th", null, "说明"), el("th", null, "次数"))),
                  el(
                    "tbody",
                    null,
                    ...t.errors.map(e => {
                      const codes = diagCodeParts(e)
                      return el(
                        "tr",
                        null,
                        el("td", null, `${reasonLabel(e.reason)} (${e.reason || "-"})`),
                        el(
                          "td",
                          null,
                          codes.length
                            ? el("div", { className: "diag-code-list" }, ...codes.map(c => el("span", { className: "diag-code-pill" }, c)))
                            : el("span", { className: "muted" }, "无返回码"),
                        ),
                        el("td", null, detailLabel(e.detail) || "-"),
                        el("td", { className: "tabular" }, e.count),
                      )
                    }),
                  ),
                ),
              ),
            )
          : el("div", { className: "banner banner-info", style: { marginBottom: "0" } }, "本次任务没有失败或未确认记录。"),
        t.items.length > 0
          ? el(
              "div",
              { className: "stack", style: { gap: "8px" } },
              el("h3", { className: "card-title" }, `异常条目明细 (${t.items.length}，已隐藏好友名与消息内容)`),
              el(
                "div",
                { className: "table-wrap" },
                el(
                  "table",
                  { className: "data-table" },
                  el("thead", null, el("tr", null, el("th", null, "账号"), el("th", null, "会话类型"), el("th", null, "状态"), el("th", null, "原因与错误码"), el("th", null, "时间"))),
                  el(
                    "tbody",
                    null,
                    ...t.items.map(it => {
                      const codes = diagCodeParts(it)
                      return el(
                        "tr",
                        null,
                        el("td", null, it.accountName),
                        el("td", null, it.kind === "group" ? "群聊" : "好友"),
                        el(
                          "td",
                          null,
                          it.status === "failed"
                            ? el("span", { className: "badge badge-danger" }, "发送失败")
                            : it.status === "unknown"
                              ? el("span", { className: "badge badge-warn" }, "未确认")
                              : el("span", { className: "badge badge-muted" }, "已取消"),
                        ),
                        el(
                          "td",
                          null,
                          el("div", null, reasonLabel(it.reason)),
                          codes.length
                            ? el("div", { className: "diag-code-list" }, ...codes.map(c => el("span", { className: "diag-code-pill" }, c)))
                            : null,
                          it.detail ? el("div", { className: "muted", style: { marginTop: "3px" } }, detailLabel(it.detail)) : null,
                        ),
                        el("td", { className: "tabular muted" }, fmtDateTime(it.updated)),
                      )
                    }),
                  ),
                ),
              ),
            )
          : null,
      )
      panelRoot.appendChild(detailCard)
    }

    const recentList = data?.recent || []
    panelRoot.appendChild(
      el(
        "section",
        { className: "card" },
        el(
          "div",
          { className: "card-head" },
          el("div", null, el("h2", { className: "card-title" }, `最近有异常的任务 (${recentList.length})`), el("p", { className: "card-sub" }, "点击「查看」可直接载入该任务的脱敏诊断信息")),
        ),
        recentList.length === 0
          ? el("div", { className: "empty-state" }, "最近暂无失败或未确认任务。")
          : el(
              "div",
              { className: "table-wrap" },
              el(
                "table",
                { className: "data-table" },
                el("thead", null, el("tr", null, el("th", null, "反馈编号"), el("th", null, "用户"), el("th", null, "日期 / 来源"), el("th", null, "失败 / 未确认 / 总计"), el("th", null, "操作"))),
                el(
                  "tbody",
                  null,
                  ...recentList.map(r =>
                    el(
                      "tr",
                      null,
                      el("td", { className: "mono", style: { fontWeight: "700" } }, r.feedbackCode || r.taskId),
                      el("td", null, `${r.owner} (QQ ${r.qq})`),
                      el("td", { className: "tabular" }, `${r.day} · ${sourceLabel(r.source)}`),
                      el("td", { className: "tabular" }, `${r.failed} / ${r.unknown} / ${r.total}`),
                      el(
                        "td",
                        null,
                        el(
                          "button",
                          {
                            type: "button",
                            className: "btn btn-sm",
                            onClick: () => {
                              state.feedbackCode = r.feedbackCode || r.taskId
                              void renderActiveTab()
                            },
                          },
                          "查看",
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
      ),
    )
  }

  // 6. Template Preview Tab
  async function renderTemplateTab() {
    if (state.templateDraft === null) {
      panelRoot.appendChild(el("div", { className: "empty-state" }, "正在读取全局模板配置..."))
      const tpl = await guobaRequest("/template")
      state.globalTemplate = tpl.template || ""
      state.templateDraft = state.globalTemplate
      state.templateVars = tpl.variables || {}
    }
    clearNode(panelRoot)

    const previewBox = el("div", { className: "preview-box" }, state.previewText || "点击「生成模拟预览」查看渲染效果。")
    const quoteBox = el(
      "div",
      { className: "preview-box" },
      state.quote ? `${state.quote.yiyan}${state.quote.from ? `\n出处：${state.quote.from}` : ""}` : "点击「抽一条一言」查看词库内容。",
    )
    const errorBox = el("div", { className: "banner banner-danger hidden", role: "alert" })

    const textarea = el("textarea", {
      className: "textarea",
      maxLength: 2000,
      value: state.templateDraft,
      placeholder: "输入模拟模板正文（留空回退随机一言），支持换行与字面 \\n",
      onInput: ev => {
        state.templateDraft = ev.target.value
      },
    })
    textarea.value = state.templateDraft

    const accInput = el("input", {
      type: "text",
      className: "input",
      value: state.sampleAccount,
      onInput: ev => {
        state.sampleAccount = ev.target.value
      },
    })
    const friendInput = el("input", {
      type: "text",
      className: "input",
      value: state.sampleFriend,
      onInput: ev => {
        state.sampleFriend = ev.target.value
      },
    })

    async function doPreview() {
      errorBox.classList.add("hidden")
      try {
        const res = await guobaRequest("/template/preview", {
          method: "POST",
          body: {
            template: state.templateDraft || "",
            account: state.sampleAccount.trim() || "示例主号",
            friend: state.sampleFriend.trim() || "小明",
          },
        })
        state.previewText = res.text
        previewBox.textContent = res.text
      } catch (err) {
        errorBox.textContent = err.message
        errorBox.classList.remove("hidden")
      }
    }

    async function doQuote() {
      try {
        const qRes = await guobaRequest("/yiyan")
        state.quote = qRes
        quoteBox.textContent = `${qRes.yiyan}${qRes.from ? `\n出处：${qRes.from}` : ""}`
      } catch (err) {
        showToast(err.message, "danger")
      }
    }

    const varChips = Object.entries(state.templateVars || {}).map(([k, desc]) =>
      el(
        "button",
        {
          type: "button",
          className: "var-chip",
          onClick: () => {
            state.templateDraft = `${state.templateDraft || ""}{{${k}}}`
            textarea.value = state.templateDraft
          },
        },
        el("span", { className: "mono" }, `{{${k}}}`),
        desc,
      ),
    )

    panelRoot.appendChild(
      el(
        "div",
        { className: "banner banner-info", style: { marginBottom: "0" } },
        "这里只做效果预览，不会保存也不会发消息。改全局默认文案请去「插件管理 → 抖音续火 → 配置」。",
      ),
    )

    panelRoot.appendChild(
      el(
        "div",
        { className: "two-col" },
        el(
          "section",
          { className: "card stack" },
          el("div", { className: "card-head", style: { marginBottom: "0" } }, el("h2", { className: "card-title" }, "模拟模板编辑器")),
          errorBox,
          el("div", { className: "field-group" }, el("label", { className: "field-label" }, "模板正文（最大 2000 字符）"), textarea),
          el("div", null, el("div", { className: "muted" }, "点击插入变量："), el("div", { className: "chip-row" }, ...varChips)),
          el(
            "div",
            { className: "toolbar", style: { marginBottom: "0" } },
            el("div", { className: "field-group", style: { flex: "1 1 160px" } }, el("label", { className: "field-label" }, "示例账号 ({{account}})"), accInput),
            el("div", { className: "field-group", style: { flex: "1 1 160px" } }, el("label", { className: "field-label" }, "示例好友 ({{friend}})"), friendInput),
          ),
          el(
            "div",
            { className: "action-cell" },
            el("button", { type: "button", className: "btn btn-primary", onClick: () => void doPreview() }, "生成模拟预览"),
            el(
              "button",
              {
                type: "button",
                className: "btn",
                onClick: () => {
                  state.templateDraft = state.globalTemplate
                  textarea.value = state.globalTemplate
                },
              },
              "还原全局默认模板",
            ),
          ),
        ),
        el(
          "div",
          { className: "stack" },
          el("section", { className: "card stack" }, el("h2", { className: "card-title" }, "模拟渲染输出"), previewBox),
          el(
            "section",
            { className: "card stack" },
            el(
              "div",
              { className: "row-between" },
              el("h2", { className: "card-title" }, "随机一言抽样"),
              el("button", { type: "button", className: "btn btn-sm", onClick: () => void doQuote() }, "抽一条一言"),
            ),
            quoteBox,
          ),
        ),
      ),
    )
  }

  // 7. Audit Logs Tab
  async function renderAudit() {
    panelRoot.appendChild(el("div", { className: "empty-state" }, "正在加载管理操作日志..."))
    const res = await guobaRequest("/audit-logs", { query: { page: state.auditPage, size: 20 } })
    clearNode(panelRoot)
    const totalPages = Math.max(1, Math.ceil(res.total / 20))

    panelRoot.appendChild(
      el(
        "section",
        { className: "card" },
        el(
          "div",
          { className: "card-head" },
          el("div", null, el("h2", { className: "card-title" }, `管理操作审计日志 (${res.total})`), el("p", { className: "card-sub" }, "按时间倒序记录全部锅巴管理动作，actor 固定为 guoba，默认保留 90 天")),
        ),
        res.items.length === 0
          ? el("div", { className: "empty-state" }, "暂无管理操作日志。")
          : el(
              "div",
              { className: "table-wrap" },
              el(
                "table",
                { className: "data-table" },
                el("thead", null, el("tr", null, el("th", null, "#"), el("th", null, "时间（北京时间）"), el("th", null, "操作人"), el("th", null, "动作"), el("th", null, "目标用户 ID"), el("th", null, "目标账号 ID"), el("th", null, "结果"))),
                el(
                  "tbody",
                  null,
                  ...res.items.map(row =>
                    el(
                      "tr",
                      null,
                      el("td", { className: "tabular muted" }, row.id),
                      el("td", { className: "tabular" }, fmtDateTime(row.created)),
                      el("td", { className: "mono" }, row.actor),
                      el("td", null, `${actionLabel(row.action)} (${row.action})`),
                      el("td", { className: "mono" }, row.userId || "-"),
                      el("td", { className: "mono" }, row.accountId || "-"),
                      el("td", null, row.ok ? el("span", { className: "badge badge-ok" }, "成功") : el("span", { className: "badge badge-danger" }, "失败")),
                    ),
                  ),
                ),
              ),
            ),
        buildPagination(state.auditPage, totalPages, res.total, nextP => {
          state.auditPage = nextP
          void renderActiveTab()
        }),
      ),
    )
  }

  function buildPagination(page, totalPages, total, onPage) {
    if (total <= 0 || totalPages <= 1) return null
    return el(
      "div",
      { className: "pagination" },
      el("span", { className: "tabular" }, `第 ${page} / ${totalPages} 页 · 共 ${total} 条`),
      el(
        "div",
        { className: "action-cell" },
        el("button", { type: "button", className: "btn btn-sm", disabled: page <= 1, onClick: () => onPage(page - 1) }, "上一页"),
        el("button", { type: "button", className: "btn btn-sm", disabled: page >= totalPages, onClick: () => onPage(page + 1) }, "下一页"),
      ),
    )
  }

  async function renderActiveTab() {
    clearNode(panelRoot)
    try {
      if (state.tab === "overview") await renderOverview()
      else if (state.tab === "users") await renderUsers()
      else if (state.tab === "accounts") await renderAccounts()
      else if (state.tab === "statistics") await renderStatistics()
      else if (state.tab === "diagnostics") await renderDiagnostics()
      else if (state.tab === "feedback") await renderFeedback()
      else if (state.tab === "template") await renderTemplateTab()
      else if (state.tab === "audit") await renderAudit()
    } catch (err) {
      clearNode(panelRoot)
      panelRoot.appendChild(
        el(
          "div",
          { className: "card stack" },
          el("div", { className: "banner banner-danger", style: { marginBottom: "0" } }, err.message || "加载数据失败"),
          el("div", null, el("button", { type: "button", className: "btn btn-primary", onClick: () => void renderActiveTab() }, "重新加载")),
        ),
      )
    }
  }

  function bindTabs() {
    const tabBtns = Array.from(document.querySelectorAll(".tab-btn"))
    for (const btn of tabBtns) {
      btn.addEventListener("click", () => {
        state.tab = btn.dataset.tab
        for (const other of tabBtns) {
          other.setAttribute("aria-selected", String(other === btn))
        }
        void renderActiveTab()
      })
    }
  }

  initTheme()
  bindTabs()
  document.getElementById("btn-refresh").addEventListener("click", () => {
    void refreshOverviewMeta()
    void renderActiveTab()
  })
  document.getElementById("btn-theme").addEventListener("click", toggleTheme)

  void refreshOverviewMeta()
  void renderActiveTab()
})()
