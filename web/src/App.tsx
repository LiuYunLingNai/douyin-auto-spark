import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { api, ApiError, onAuthError, setSessionToken } from "./api"
import type { Account, Dashboard, Task, TemplateItem, User, VariablesMap } from "./types"
import { extractTicketFromInput, formatCountdown } from "./utils"
import {
  AccountIcon,
  AlertIcon,
  ChatIcon,
  CloseIcon,
  FlameIcon,
  HistoryIcon,
  LogoutIcon,
  MoonIcon,
  SunIcon,
  TemplateIcon,
} from "./components/Icons"
import { QrLoginModal } from "./components/QrLoginModal"
import { TaskDetailModal } from "./components/TaskDetailModal"
import { OverviewView } from "./views/OverviewView"
import { AccountsView } from "./views/AccountsView"
import { ConversationsView } from "./views/ConversationsView"
import { TemplatesView } from "./views/TemplatesView"
import { HistoryView } from "./views/HistoryView"

type TabId = "overview" | "accounts" | "conversations" | "templates" | "history"

type AuthState =
  | { status: "booting" }
  | { status: "unauthenticated"; reason?: string }
  | { status: "expired"; reason: string }
  | { status: "disabled"; reason: string }
  | { status: "ready"; expires: number }

type ToastItem = {
  id: number
  message: string
  tone: "ok" | "warn" | "danger"
}

export function App() {
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    try {
      const saved = window.localStorage.getItem("spark-web-theme")
      if (saved === "dark" || saved === "light") return saved
    } catch {
      // ignore storage errors
    }
    return "light"
  })

  const [auth, setAuth] = useState<AuthState>({ status: "booting" })
  const [ticketInput, setTicketInput] = useState("")
  const [exchanging, setExchanging] = useState(false)
  const [now, setNow] = useState(Date.now())

  const [tab, setTab] = useState<TabId>("overview")
  const [user, setUser] = useState<User | null>(null)
  const [dashboard, setDashboard] = useState<Dashboard | null>(null)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [activeAccountId, setActiveAccountId] = useState<string | null>(null)
  const [templates, setTemplates] = useState<TemplateItem[]>([])
  const [variables, setVariables] = useState<VariablesMap | null>(null)
  const [recentTasks, setRecentTasks] = useState<Task[]>([])
  const [loadingCore, setLoadingCore] = useState(false)

  // Modals
  const [loginModal, setLoginModal] = useState<{
    open: boolean
    mode: "new" | "relogin"
    account: Account | null
  }>({ open: false, mode: "new", account: null })
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null)

  // Toasts
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const toastSeqRef = useRef(1)

  const pushToast = useCallback((message: string, tone: "ok" | "warn" | "danger" = "ok") => {
    const id = toastSeqRef.current++
    setToasts(prev => [...prev, { id, message, tone }])
    window.setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id))
    }, 4500)
  }, [])

  // Apply theme attribute
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      window.localStorage.setItem("spark-web-theme", theme)
    } catch {
      // ignore
    }
  }, [theme])

  // Global 401/403 interceptor
  useEffect(() => {
    onAuthError(err => {
      setSessionToken(null)
      if (err.status === 403) {
        setAuth({ status: "disabled", reason: err.message || "您的账号已被管理员停用" })
      } else {
        setAuth({
          status: "expired",
          reason: err.message || "登录会话已过期，请返回私聊重新获取配置链接",
        })
      }
    })
    return () => onAuthError(null)
  }, [])

  // Tick every 15s for session remaining countdown
  useEffect(() => {
    if (auth.status !== "ready") return
    const timer = window.setInterval(() => setNow(Date.now()), 15000)
    return () => window.clearInterval(timer)
  }, [auth.status])

  const loadCoreData = useCallback(async (preferredAccountId?: string | null) => {
    setLoadingCore(true)
    try {
      const [me, dash, accs, tpls, vars, hist] = await Promise.all([
        api.me(),
        api.dashboard(),
        api.accounts(),
        api.templates(),
        api.templateVariables(),
        api.history({ page: 1, size: 5 }),
      ])
      setUser(me)
      setDashboard(dash)
      setAccounts(accs)
      setTemplates(tpls)
      setVariables(vars)
      setRecentTasks(hist.items)
      setActiveAccountId(prev => {
        if (preferredAccountId && accs.some(a => a.id === preferredAccountId)) {
          return preferredAccountId
        }
        if (prev && accs.some(a => a.id === prev)) return prev
        return accs[0]?.id ?? null
      })
    } finally {
      setLoadingCore(false)
    }
  }, [])

  const exchangeAndBoot = useCallback(
    async (ticket: string) => {
      setExchanging(true)
      try {
        const session = await api.exchangeTicket(ticket)
        setSessionToken(session.token)
        setAuth({ status: "ready", expires: session.expires })
        setNow(Date.now())
        await loadCoreData(session.accountId)
        if (session.accountId) {
          setTab("accounts")
        }
      } catch (err) {
        setSessionToken(null)
        if (err instanceof ApiError && err.status === 403) {
          setAuth({ status: "disabled", reason: err.message })
        } else {
          setAuth({
            status: "expired",
            reason: err instanceof Error ? err.message : "一次性链接无效或已过期",
          })
        }
      } finally {
        setExchanging(false)
      }
    },
    [loadCoreData],
  )

  // Read #ticket=... once on boot and clear URL fragment immediately via replaceState
  useEffect(() => {
    const hash = window.location.hash
    const match = hash.match(/(?:^#|&)ticket=([^&]+)/)
    if (match) {
      const ticket = decodeURIComponent(match[1])
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search,
      )
      void exchangeAndBoot(ticket)
    } else {
      setAuth({ status: "unauthenticated" })
    }
  }, [exchangeAndBoot])

  const refreshAccountsAndDashboard = useCallback(async () => {
    try {
      const [dash, accs, hist] = await Promise.all([
        api.dashboard(),
        api.accounts(),
        api.history({ page: 1, size: 5 }),
      ])
      setDashboard(dash)
      setAccounts(accs)
      setRecentTasks(hist.items)
      setActiveAccountId(prev => {
        if (prev && accs.some(a => a.id === prev)) return prev
        return accs[0]?.id ?? null
      })
    } catch {
      // Auth interceptor handles 401/403
    }
  }, [])

  const refreshTemplates = useCallback(async () => {
    try {
      const tpls = await api.templates()
      setTemplates(tpls)
    } catch {
      // ignore
    }
  }, [])

  async function handleLogout() {
    try {
      await api.logout()
    } catch {
      // ignore
    }
    setSessionToken(null)
    setUser(null)
    setDashboard(null)
    setAccounts([])
    setActiveAccountId(null)
    setAuth({ status: "unauthenticated", reason: "已退出登录" })
  }

  async function handleManualTicketSubmit(ev: React.FormEvent) {
    ev.preventDefault()
    const extracted = extractTicketFromInput(ticketInput)
    if (!extracted) {
      pushToast("未识别到有效链接或凭据，请粘贴私聊收到的完整链接", "warn")
      return
    }
    setTicketInput("")
    await exchangeAndBoot(extracted)
  }

  const activeAccount = useMemo(
    () => accounts.find(a => a.id === activeAccountId) ?? null,
    [accounts, activeAccountId],
  )

  const navItems: Array<{ id: TabId; label: string; shortLabel: string; icon: React.ReactNode }> = [
    { id: "overview", label: "今日概览", shortLabel: "概览", icon: <FlameIcon size={18} /> },
    { id: "accounts", label: "账号与定时", shortLabel: "账号", icon: <AccountIcon size={18} /> },
    { id: "conversations", label: "好友与群聊", shortLabel: "会话", icon: <ChatIcon size={18} /> },
    { id: "templates", label: "文案模板", shortLabel: "模板", icon: <TemplateIcon size={18} /> },
    { id: "history", label: "历史与趋势", shortLabel: "历史", icon: <HistoryIcon size={18} /> },
  ]

  // Unauthenticated / Booting / Expired / Disabled states
  if (auth.status !== "ready") {
    return (
      <main className="auth-screen">
        <div className="auth-card">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: 18,
            }}
          >
            <div className="brand-mark">
              <span className="brand-emblem">
                <FlameIcon size={18} />
              </span>
              <span>抖音续火 · 个人中心</span>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              aria-label={theme === "dark" ? "切换到浅色主题" : "切换到深色主题"}
              onClick={() => setTheme(t => (t === "dark" ? "light" : "dark"))}
            >
              {theme === "dark" ? <SunIcon size={18} /> : <MoonIcon size={18} />}
            </button>
          </div>

          {auth.status === "booting" || exchanging ? (
            <div className="empty-state" style={{ padding: 28 }}>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                <span className="spinner" />
                <span>正在验证一次性访问链接...</span>
              </div>
            </div>
          ) : auth.status === "disabled" ? (
            <div className="list-stack" style={{ gap: 14 }}>
              <div className="banner banner-danger" role="alert">
                <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                  <AlertIcon size={20} style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <div style={{ fontWeight: 700 }}>账号已被停用</div>
                    <div>{auth.reason}</div>
                  </div>
                </div>
              </div>
              <p className="field-hint" style={{ margin: 0 }}>
                如需恢复使用，请联系机器人管理员在锅巴面板中解除停用。
              </p>
            </div>
          ) : (
            <div className="list-stack" style={{ gap: 16 }}>
              {auth.status === "expired" ? (
                <div className="banner banner-warn" role="alert">
                  <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                    <AlertIcon size={20} style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <div style={{ fontWeight: 700 }}>链接或会话已失效</div>
                      <div>{auth.reason}</div>
                    </div>
                  </div>
                </div>
              ) : auth.reason ? (
                <div className="banner banner-ok">
                  <span>{auth.reason}</span>
                </div>
              ) : null}

              <div>
                <h1 style={{ margin: "0 0 6px", fontSize: 20, fontWeight: 700 }}>
                  通过私聊一次性链接登录
                </h1>
                <p style={{ margin: 0, fontSize: 14, color: "var(--ink-secondary)" }}>
                  私聊机器人发 <span className="mono">#抖音添加账号</span> 或{" "}
                  <span className="mono">#抖音修改账号 账号名</span>{" "}
                  拿临时链接（10 分钟内有效，打开一次即失效，登录态只保存在当前页面内存）。
                </p>
              </div>

              <form className="list-stack" style={{ gap: 10 }} onSubmit={handleManualTicketSubmit}>
                <div className="field">
                  <label className="field-label" htmlFor="manual-ticket-input">
                    或直接粘贴私聊收到的配置链接
                  </label>
                  <input
                    id="manual-ticket-input"
                    className="input"
                    type="password"
                    autoComplete="off"
                    placeholder="粘贴含 #ticket=... 的完整链接"
                    value={ticketInput}
                    onChange={ev => setTicketInput(ev.target.value)}
                  />
                </div>
                <button type="submit" className="btn btn-primary" disabled={!ticketInput.trim()}>
                  兑换并进入个人中心
                </button>
              </form>
            </div>
          )}
        </div>

        <div className="toast-stack" aria-live="polite">
          {toasts.map(t => (
            <div key={t.id} className={`toast toast-${t.tone}`}>
              <span>{t.message}</span>
            </div>
          ))}
        </div>
      </main>
    )
  }

  return (
    <div className="app-shell">
      {/* Desktop Navigation Rail */}
      <aside className="desktop-rail" aria-label="主导航">
        <div>
          <div className="rail-header">
            <div className="brand-mark">
              <span className="brand-emblem">
                <FlameIcon size={18} />
              </span>
              <span>抖音续火</span>
            </div>
            <div className="rail-user-card">
              <div className="rail-user-avatar" aria-hidden="true">
                {user?.nickname ? Array.from(user.nickname)[0] : "火"}
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="rail-user-name">{user?.nickname || "个人管理中心"}</div>
                <div className="rail-user-sub mono">
                  {user ? `QQ ${user.qq}` : "一次性会话"}
                </div>
              </div>
            </div>
          </div>

          <nav className="rail-nav-group" aria-label="功能分区">
            <div className="rail-group-label">工作区</div>
            {navItems.map(item => (
              <button
                key={item.id}
                type="button"
                className="rail-btn"
                aria-current={tab === item.id ? "page" : undefined}
                onClick={() => setTab(item.id)}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="rail-footer">
          <div className="field-hint tabular" style={{ padding: "0 6px" }}>
            会话剩余：{formatCountdown(auth.expires, now)}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="btn btn-sm"
              style={{ flex: 1 }}
              onClick={() => setTheme(t => (t === "dark" ? "light" : "dark"))}
            >
              {theme === "dark" ? <SunIcon size={15} /> : <MoonIcon size={15} />}
              {theme === "dark" ? "浅色" : "深色"}
            </button>
            <button type="button" className="btn btn-sm" onClick={() => void handleLogout()}>
              <LogoutIcon size={15} />
              退出
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="mobile-topbar">
        <div className="brand-mark">
          <span className="brand-emblem">
            <FlameIcon size={17} />
          </span>
          <span>抖音续火</span>
        </div>
        <div className="topbar-actions">
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label={theme === "dark" ? "切换到浅色主题" : "切换到深色主题"}
            onClick={() => setTheme(t => (t === "dark" ? "light" : "dark"))}
          >
            {theme === "dark" ? <SunIcon size={18} /> : <MoonIcon size={18} />}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="退出登录"
            onClick={() => void handleLogout()}
          >
            <LogoutIcon size={18} />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="main-area">
        {accounts.length > 0 ? (
          <div className="account-strip" role="region" aria-label="当前操作账号切换">
            <div className="account-strip-left">
              <label htmlFor="global-account-switch" style={{ fontSize: 13.5, fontWeight: 600 }}>
                当前账号
              </label>
              <select
                id="global-account-switch"
                className="account-select"
                value={activeAccountId || ""}
                onChange={ev => setActiveAccountId(ev.target.value)}
              >
                {accounts.map(a => (
                  <option key={a.id} value={a.id}>
                    {a.name}（{a.login === "expired" ? "需重登" : `${a.targets}个会话`}）
                  </option>
                ))}
              </select>
              {activeAccount ? (
                <span className="field-hint mono">UID: {activeAccount.uid}</span>
              ) : null}
            </div>
            <div className="field-hint tabular">
              {user ? `${user.nickname} · ` : ""}会话剩余 {formatCountdown(auth.expires, now)}
            </div>
          </div>
        ) : null}

        {tab === "overview" ? (
          <OverviewView
            dashboard={dashboard}
            accounts={accounts}
            activeAccount={activeAccount}
            recentTasks={recentTasks}
            loading={loadingCore}
            onSelectAccount={setActiveAccountId}
            onOpenAddAccount={() => setLoginModal({ open: true, mode: "new", account: null })}
            onOpenRelogin={acc => setLoginModal({ open: true, mode: "relogin", account: acc })}
            onNavigate={setTab}
            onTaskStarted={id => {
              setActiveTaskId(id)
              void refreshAccountsAndDashboard()
            }}
            onOpenTask={setActiveTaskId}
            onToast={pushToast}
          />
        ) : null}

        {tab === "accounts" ? (
          <AccountsView
            accounts={accounts}
            activeAccount={activeAccount}
            templates={templates}
            variables={variables}
            onSelectAccount={setActiveAccountId}
            onOpenAddAccount={() => setLoginModal({ open: true, mode: "new", account: null })}
            onOpenRelogin={acc => setLoginModal({ open: true, mode: "relogin", account: acc })}
            onRefreshAccounts={refreshAccountsAndDashboard}
            onToast={pushToast}
          />
        ) : null}

        {tab === "conversations" ? (
          <ConversationsView
            accounts={accounts}
            activeAccount={activeAccount}
            templates={templates}
            variables={variables}
            onRefreshAccounts={refreshAccountsAndDashboard}
            onOpenRelogin={acc => setLoginModal({ open: true, mode: "relogin", account: acc })}
            onOpenAddAccount={() => setLoginModal({ open: true, mode: "new", account: null })}
            onTaskStarted={id => {
              setActiveTaskId(id)
              void refreshAccountsAndDashboard()
            }}
            onToast={pushToast}
          />
        ) : null}

        {tab === "templates" ? (
          <TemplatesView
            templates={templates}
            variables={variables}
            activeAccount={activeAccount}
            onRefreshTemplates={refreshTemplates}
            onRefreshAccounts={refreshAccountsAndDashboard}
            onToast={pushToast}
          />
        ) : null}

        {tab === "history" ? (
          <HistoryView accounts={accounts} onOpenTask={setActiveTaskId} />
        ) : null}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="mobile-bottom-nav" aria-label="底部功能导航">
        {navItems.map(item => (
          <button
            key={item.id}
            type="button"
            className="mobile-nav-btn"
            aria-current={tab === item.id ? "page" : undefined}
            onClick={() => setTab(item.id)}
          >
            {item.icon}
            <span>{item.shortLabel}</span>
          </button>
        ))}
      </nav>

      {/* QR Login & Re-login Modal */}
      <QrLoginModal
        open={loginModal.open}
        mode={loginModal.mode}
        targetAccount={loginModal.account}
        existingNames={accounts.map(a => a.name)}
        onClose={() => setLoginModal({ open: false, mode: "new", account: null })}
        onSuccess={accountId => {
          pushToast(
            loginModal.mode === "relogin" ? "账号重新登录成功" : "新账号绑定成功",
            "ok",
          )
          void refreshAccountsAndDashboard().then(() => {
            if (accountId) setActiveAccountId(accountId)
          })
        }}
      />

      {/* Live Task Progress & Results Detail Modal */}
      <TaskDetailModal
        taskId={activeTaskId}
        onClose={() => {
          setActiveTaskId(null)
          void refreshAccountsAndDashboard()
        }}
        onSwitchTask={newId => setActiveTaskId(newId)}
        onToast={pushToast}
      />

      {/* Toasts */}
      <div className="toast-stack" aria-live="polite">
        {toasts.map(t => (
          <div key={t.id} className={`toast toast-${t.tone}`}>
            <span>{t.message}</span>
            <button
              type="button"
              className="toast-close"
              aria-label="关闭提示"
              onClick={() => setToasts(prev => prev.filter(x => x.id !== t.id))}
            >
              <CloseIcon size={14} />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
