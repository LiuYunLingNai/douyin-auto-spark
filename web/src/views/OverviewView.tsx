import { useState } from "react"
import { api } from "../api"
import type { Account, Dashboard, Task } from "../types"
import { formatBjDateTime, loginStatusLabel, sourceLabel, taskStatusMeta } from "../utils"
import { AlertIcon, FlameIcon, PlusIcon, QrIcon } from "../components/Icons"
import { Modal } from "../components/Modal"

type OverviewViewProps = {
  dashboard: Dashboard | null
  accounts: Account[]
  activeAccount: Account | null
  recentTasks: Task[]
  loading: boolean
  onSelectAccount: (id: string) => void
  onOpenAddAccount: () => void
  onOpenRelogin: (account: Account) => void
  onNavigate: (tab: "overview" | "accounts" | "conversations" | "templates" | "history") => void
  onTaskStarted: (taskId: string) => void
  onOpenTask: (taskId: string) => void
  onToast: (msg: string, tone?: "ok" | "warn" | "danger") => void
}

export function OverviewView({
  dashboard,
  accounts,
  activeAccount,
  recentTasks,
  loading,
  onSelectAccount,
  onOpenAddAccount,
  onOpenRelogin,
  onNavigate,
  onTaskStarted,
  onOpenTask,
  onToast,
}: OverviewViewProps) {
  const [confirmScope, setConfirmScope] = useState<"all" | "single" | null>(null)
  const [running, setRunning] = useState(false)

  const expiredAccounts = accounts.filter(a => a.login === "expired")
  const totalTargets = dashboard?.targets.total ?? accounts.reduce((sum, a) => sum + a.targets, 0)
  const sentSuccess = dashboard?.sent.success ?? 0
  const sentFailed = dashboard?.sent.failed ?? 0
  const sentUnknown = dashboard?.sent.unknown ?? 0
  const sentSkipped = dashboard?.sent.skipped ?? 0
  const sentCancelled = dashboard?.sent.cancelled ?? 0
  const effectiveDenom = sentSuccess + sentFailed + sentUnknown
  const confirmRatio = effectiveDenom > 0 ? sentSuccess / effectiveDenom : null
  const ringRadius = 26
  const ringCirc = 2 * Math.PI * ringRadius
  const ringOffset = confirmRatio !== null ? ringCirc * (1 - confirmRatio) : ringCirc

  async function executeSpark() {
    if (!confirmScope || running) return
    setRunning(true)
    try {
      const payload =
        confirmScope === "single" && activeAccount ? { accountId: activeAccount.id } : {}
      const job = await api.runSpark(payload)
      setConfirmScope(null)
      onToast("已创建续火任务，正在追踪发送进度", "ok")
      onTaskStarted(job.id)
    } catch (err) {
      onToast(err instanceof Error ? err.message : "启动续火任务失败", "danger")
    } finally {
      setRunning(false)
    }
  }

  if (loading && !dashboard) {
    return (
      <div className="empty-state">
        <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
          <span className="spinner" />
          <span>正在加载今日续火概览...</span>
        </div>
      </div>
    )
  }

  return (
    <div className="dashboard-layout">
      <div className="page-head">
        <div>
          <h1 className="page-title">今日续火概览</h1>
          <p className="page-desc">
            北京时间 {dashboard?.day || "今日"} · 查看今天的账号状态和发送情况
          </p>
        </div>
        <button type="button" className="btn" onClick={onOpenAddAccount}>
          <PlusIcon size={16} />
          绑定新抖音号
        </button>
      </div>

      {expiredAccounts.length > 0 ? (
        <div className="banner banner-danger" role="alert">
          <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
            <AlertIcon size={20} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>
                {expiredAccounts.length} 个账号登录状态已失效（
                {expiredAccounts.map(a => a.name).join("、")}）
              </strong>
              <div>掉登录的号发不了消息，需要重新扫码。</div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => onOpenRelogin(expiredAccounts[0])}
          >
            <QrIcon size={15} />
            立即重登
          </button>
        </div>
      ) : null}

      {accounts.length === 0 ? (
        <div className="empty-state">
          <p className="empty-title">还没有绑定抖音账号</p>
          <p className="empty-desc">
            先扫码绑一个抖音号，再勾选好友或群聊、设好时间就能每天自动发。
          </p>
          <button type="button" className="btn btn-primary" onClick={onOpenAddAccount}>
            <QrIcon size={16} />
            扫码添加第一个账号
          </button>
        </div>
      ) : (
        <>
          <section className="spark-hero card-elevated" aria-label="立即执行续火">
            <div>
              <p className="hero-kicker tabular">
                上次定时：{formatBjDateTime(dashboard?.lastScheduled)} · 下次预计：
                {formatBjDateTime(dashboard?.nextScheduled)}
              </p>
              <h2 className="hero-headline tabular">
                已勾选 {dashboard?.targets.total ?? 0} 个会话（好友{" "}
                {dashboard?.targets.friends ?? 0}，群聊 {dashboard?.targets.groups ?? 0}）
              </h2>
              <p className="hero-meta">
                名下共 {dashboard?.accounts.total ?? accounts.length} 个账号，其中{" "}
                {dashboard?.accounts.online ?? 0} 个在线、{dashboard?.accounts.expired ?? 0} 个失效。
              </p>
              <div className="hero-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={totalTargets === 0}
                  onClick={() => setConfirmScope("all")}
                >
                  <FlameIcon size={17} />
                  立即续火（全部账号）
                </button>
                {activeAccount ? (
                  <button
                    type="button"
                    className="btn btn-hero-secondary"
                    disabled={activeAccount.targets === 0}
                    onClick={() => setConfirmScope("single")}
                  >
                    仅执行「{activeAccount.name}」({activeAccount.targets})
                  </button>
                ) : null}
                {totalTargets === 0 ? (
                  <button
                    type="button"
                    className="btn btn-hero-secondary"
                    onClick={() => onNavigate("conversations")}
                  >
                    前往勾选好友与群聊
                  </button>
                ) : null}
              </div>
            </div>

            <div className="hero-metrics-panel">
              <div className="hero-ring-row">
                <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true" style={{ flexShrink: 0 }}>
                  <circle
                    cx="32"
                    cy="32"
                    r={ringRadius}
                    fill="none"
                    stroke="rgba(255,255,255,0.14)"
                    strokeWidth="6"
                  />
                  <circle
                    cx="32"
                    cy="32"
                    r={ringRadius}
                    fill="none"
                    stroke={
                      confirmRatio === null
                        ? "rgba(255,255,255,0.28)"
                        : confirmRatio >= 0.8
                          ? "#4ade80"
                          : confirmRatio >= 0.4
                            ? "#fbbf24"
                            : "#fb7185"
                    }
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={ringCirc}
                    strokeDashoffset={ringOffset}
                    transform="rotate(-90 32 32)"
                  />
                  <text
                    x="32"
                    y="36"
                    textAnchor="middle"
                    fill="#fcfaf7"
                    fontSize="13"
                    fontWeight="700"
                  >
                    {confirmRatio === null ? "--" : `${Math.round(confirmRatio * 100)}%`}
                  </text>
                </svg>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 650, color: "var(--hero-ink)" }}>
                    今日回执确认率
                  </div>
                  <div className="tabular" style={{ fontSize: 12.5, color: "var(--hero-muted)", marginTop: 2 }}>
                    {effectiveDenom > 0
                      ? `已确认 ${sentSuccess} / 有效尝试 ${effectiveDenom} 条`
                      : "今日暂未发起续火发送"}
                  </div>
                </div>
              </div>

              <div className="hero-tile-grid">
                <div className="hero-tile">
                  <div className="hero-tile-label">已获确认</div>
                  <div className="hero-tile-val tabular" style={{ color: "#4ade80" }}>
                    {sentSuccess}
                  </div>
                </div>
                <div className="hero-tile">
                  <div className="hero-tile-label">发送失败</div>
                  <div className="hero-tile-val tabular" style={{ color: sentFailed > 0 ? "#fb7185" : "var(--hero-ink)" }}>
                    {sentFailed}
                  </div>
                </div>
                <div className="hero-tile">
                  <div className="hero-tile-label">未确认回执</div>
                  <div className="hero-tile-val tabular" style={{ color: sentUnknown > 0 ? "#fbbf24" : "var(--hero-ink)" }}>
                    {sentUnknown}
                  </div>
                </div>
                <div className="hero-tile">
                  <div className="hero-tile-label">跳过 / 取消</div>
                  <div className="hero-tile-val tabular" style={{ color: "var(--hero-ink)" }}>
                    {sentSkipped + sentCancelled}
                  </div>
                </div>
              </div>
            </div>
          </section>

          <div className="two-col">
            <section className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">我的抖音账号 ({accounts.length})</h2>
                  <p className="card-sub">点击账号可切换为当前操作对象</p>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onNavigate("accounts")}
                >
                  管理全部
                </button>
              </div>
              <div className="list-stack">
                {accounts.map(acc => {
                  const login = loginStatusLabel(acc.login)
                  const isActive = activeAccount?.id === acc.id
                  return (
                    <div
                      key={acc.id}
                      className={`account-row${isActive ? " account-row-active" : ""}`}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <span style={{ fontWeight: 650 }}>{acc.name}</span>
                          <span className={`badge badge-${login.tone}`}>
                            <span className="status-dot" />
                            {login.text}
                          </span>
                          {acc.paused ? (
                            <span className="badge badge-warn">管理员已暂停定时</span>
                          ) : acc.enabled ? (
                            <span className="badge badge-muted tabular">每日 {acc.time}</span>
                          ) : (
                            <span className="badge badge-muted">定时关闭</span>
                          )}
                        </div>
                        <div className="field-hint" style={{ marginTop: 4 }}>
                          昵称：{acc.nickname || "未知"} · UID：<span className="mono">{acc.uid}</span>{" "}
                          · 已选 {acc.targets} 个会话
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 8 }}>
                        {acc.login === "expired" ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() => onOpenRelogin(acc)}
                          >
                            重新登录
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            onSelectAccount(acc.id)
                            onNavigate("conversations")
                          }}
                        >
                          选对象
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>

            <section className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">最近续火记录</h2>
                  <p className="card-sub">点击记录查看明细、失败原因或重试</p>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onNavigate("history")}
                >
                  全部历史
                </button>
              </div>
              {recentTasks.length === 0 ? (
                <div className="empty-state" style={{ padding: 24 }}>
                  <p className="empty-title">暂无执行记录</p>
                  <p className="empty-desc" style={{ marginBottom: 0 }}>
                    点一次「立即续火」或者等到定时发送后，记录会出现在这里。
                  </p>
                </div>
              ) : (
                <div className="list-stack">
                  {recentTasks.slice(0, 5).map(t => {
                    const st = taskStatusMeta(t.status)
                    return (
                      <div key={t.id} className="account-row" style={{ padding: "12px 14px" }}>
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                            <span className={`badge badge-${st.tone}`}>{st.label}</span>
                            <span className="badge badge-muted">{sourceLabel(t.source)}</span>
                            <span className="field-hint tabular">{formatBjDateTime(t.created)}</span>
                          </div>
                          <div className="field-hint tabular" style={{ marginTop: 4 }}>
                            进度 {t.completed}/{t.total} · 确认 {t.success} · 失败 {t.failed} · 未确认{" "}
                            {t.unknown} · 跳过 {t.skipped}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onOpenTask(t.id)}
                        >
                          查看明细
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          </div>
        </>
      )}

      <Modal
        open={confirmScope !== null}
        title="确认立即执行续火"
        onClose={() => !running && setConfirmScope(null)}
        footer={
          <>
            <button
              type="button"
              className="btn"
              disabled={running}
              onClick={() => setConfirmScope(null)}
            >
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={running}
              onClick={executeSpark}
            >
              <FlameIcon size={16} />
              {running ? "正在提交任务..." : "确认发送"}
            </button>
          </>
        }
      >
        <div className="list-stack" style={{ gap: 12 }}>
          <p style={{ margin: 0 }}>
            {confirmScope === "single" && activeAccount
              ? `即将对账号「${activeAccount.name}」下已勾选的 ${activeAccount.targets} 个会话发起续火消息发送。`
              : `即将对您名下全部账号共 ${totalTargets} 个已勾选会话发起续火消息发送。`}
          </p>
          <div className="banner banner-info">
            <div>
              <div>· 今天已经发成功或没收到回执的会话会自动跳过，不会重复发。</div>
              <div>· 显示成功只代表消息发出去了，火花亮没亮以抖音为准。</div>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  )
}
