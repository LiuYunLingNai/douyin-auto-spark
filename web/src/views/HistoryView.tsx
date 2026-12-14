import { useCallback, useEffect, useState } from "react"
import { api } from "../api"
import type { Account, Task, TrendPoint } from "../types"
import {
  formatBjDateTime,
  formatDuration,
  sourceLabel,
  taskStatusMeta,
} from "../utils"
import { TrendChart } from "../components/TrendChart"

type HistoryViewProps = {
  accounts: Account[]
  onOpenTask: (taskId: string) => void
}

export function HistoryView({ accounts, onOpenTask }: HistoryViewProps) {
  const [tasks, setTasks] = useState<Task[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [day, setDay] = useState("")
  const [source, setSource] = useState("")
  const [accountId, setAccountId] = useState("")
  const [status, setStatus] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  const [days, setDays] = useState<7 | 30>(7)
  const [trend, setTrend] = useState<TrendPoint[]>([])
  const [loadingTrend, setLoadingTrend] = useState(false)

  const pageSize = 20

  const loadHistory = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const res = await api.history({
        page,
        size: pageSize,
        day,
        source,
        accountId,
        status,
      })
      setTasks(res.items)
      setTotal(res.total)
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载任务历史失败")
    } finally {
      setLoading(false)
    }
  }, [page, day, source, accountId, status])

  const loadTrend = useCallback(async () => {
    setLoadingTrend(true)
    try {
      const res = await api.statistics(days)
      setTrend(res)
    } catch {
      setTrend([])
    } finally {
      setLoadingTrend(false)
    }
  }, [days])

  useEffect(() => {
    void loadHistory()
  }, [loadHistory])

  useEffect(() => {
    void loadTrend()
  }, [loadTrend])

  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  return (
    <div className="list-stack" style={{ gap: 18 }}>
      <div className="page-head">
        <div>
          <h1 className="page-title">执行历史与个人趋势</h1>
          <p className="page-desc">
            看每次续火的详细结果和近 7 / 30 天的发送情况
          </p>
        </div>
      </div>

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">近 {days} 天发送趋势</h2>
            <p className="card-sub">
              确认率 = 已获确认 / (已获确认 + 发送失败 + 未确认)，不含跳过与取消
            </p>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              className={`btn btn-sm${days === 7 ? " btn-primary" : ""}`}
              onClick={() => setDays(7)}
            >
              近 7 天
            </button>
            <button
              type="button"
              className={`btn btn-sm${days === 30 ? " btn-primary" : ""}`}
              onClick={() => setDays(30)}
            >
              近 30 天
            </button>
          </div>
        </div>
        {loadingTrend ? (
          <div className="empty-state" style={{ padding: 24 }}>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
              <span className="spinner" />
              <span>正在加载趋势统计...</span>
            </div>
          </div>
        ) : (
          <TrendChart data={trend} days={days} />
        )}
      </section>

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">任务执行历史 ({total})</h2>
            <p className="card-sub">
              按账号或结果状态筛选会返回包含对应明细的任务，下方统计仍为整项任务汇总
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setDay("")
              setSource("")
              setAccountId("")
              setStatus("")
              setPage(1)
            }}
          >
            重置筛选
          </button>
        </div>

        <div className="conv-toolbar">
          <input
            type="date"
            aria-label="按日期筛选（北京时间）"
            className="input tabular"
            style={{ width: "auto", minWidth: 150 }}
            value={day}
            onChange={ev => {
              setDay(ev.target.value)
              setPage(1)
            }}
          />

          <select
            aria-label="按触发来源筛选"
            className="select"
            style={{ width: "auto", minWidth: 130 }}
            value={source}
            onChange={ev => {
              setSource(ev.target.value)
              setPage(1)
            }}
          >
            <option value="">全部来源</option>
            <option value="manual">手动执行</option>
            <option value="scheduled">定时任务</option>
            <option value="retry">失败重试</option>
          </select>

          <select
            aria-label="按账号筛选"
            className="select"
            style={{ width: "auto", minWidth: 150 }}
            value={accountId}
            onChange={ev => {
              setAccountId(ev.target.value)
              setPage(1)
            }}
          >
            <option value="">全部账号</option>
            {accounts.map(a => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          <select
            aria-label="按会话结果状态筛选"
            className="select"
            style={{ width: "auto", minWidth: 140 }}
            value={status}
            onChange={ev => {
              setStatus(ev.target.value)
              setPage(1)
            }}
          >
            <option value="">全部结果状态</option>
            <option value="success">包含已获确认</option>
            <option value="failed">包含发送失败</option>
            <option value="unknown">包含未确认</option>
            <option value="skipped">包含已跳过</option>
            <option value="cancelled">包含已取消</option>
          </select>
        </div>

        {error ? (
          <div className="banner banner-danger" role="alert" style={{ marginBottom: 12 }}>
            <span>{error}</span>
          </div>
        ) : null}

        {loading ? (
          <div className="empty-state">
            <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
              <span className="spinner" />
              <span>正在加载任务历史...</span>
            </div>
          </div>
        ) : tasks.length === 0 ? (
          <div className="empty-state">
            <p className="empty-title">没有符合条件的任务记录</p>
            <p className="empty-desc" style={{ marginBottom: 0 }}>
              {day || source || accountId || status
                ? "请尝试放宽日期、来源或状态筛选条件。"
                : "执行一次续火任务后，历史记录将保留在此处。"}
            </p>
          </div>
        ) : (
          <div className="list-stack">
            {tasks.map(t => {
              const st = taskStatusMeta(t.status)
              return (
                <div key={t.id} className="account-row">
                  <div style={{ minWidth: 0, flex: "1 1 300px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span className={`badge badge-${st.tone}`}>
                        <span className="status-dot" />
                        {st.label}
                      </span>
                      <span className="badge badge-muted">{sourceLabel(t.source)}</span>
                      {t.feedbackCode ? (
                        <span className="badge badge-info mono">{t.feedbackCode}</span>
                      ) : null}
                      <span className="tabular" style={{ fontWeight: 600 }}>
                        {t.day}
                      </span>
                      <span className="field-hint tabular">
                        {formatBjDateTime(t.created)} · 耗时 {formatDuration(t.created, t.finished)}
                      </span>
                    </div>
                    <div
                      className="tabular"
                      style={{
                        marginTop: 6,
                        fontSize: 13,
                        display: "flex",
                        flexWrap: "wrap",
                        gap: 12,
                      }}
                    >
                      <span>总进度 {t.completed}/{t.total}</span>
                      <span style={{ color: "var(--ok)" }}>已确认 {t.success}</span>
                      <span style={{ color: "var(--danger)" }}>失败 {t.failed}</span>
                      <span style={{ color: "var(--warn)" }}>未确认 {t.unknown}</span>
                      <span style={{ color: "var(--ink-secondary)" }}>跳过 {t.skipped}</span>
                      <span style={{ color: "var(--ink-secondary)" }}>取消 {t.cancelled}</span>
                    </div>
                    {t.accounts.length > 0 ? (
                      <div className="field-hint" style={{ marginTop: 4 }}>
                        涉及账号：{t.accounts.map(a => a.name).join("、")}
                      </div>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onOpenTask(t.id)}
                  >
                    明细与重试
                  </button>
                </div>
              )
            })}
          </div>
        )}

        {total > pageSize ? (
          <div className="pagination">
            <span className="tabular">
              第 {page} / {totalPages} 页 · 共 {total} 条任务
            </span>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="btn btn-sm"
                disabled={page <= 1}
                onClick={() => setPage(p => Math.max(1, p - 1))}
              >
                上一页
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={page >= totalPages}
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              >
                下一页
              </button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  )
}
