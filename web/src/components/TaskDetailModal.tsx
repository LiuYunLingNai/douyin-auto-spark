import { useCallback, useEffect, useState } from "react"
import { api } from "../api"
import type { ResultRow, Task } from "../types"
import {
  buildSanitizedReport,
  copyToClipboard,
  currentBjDay,
  detailText,
  formatBjDateTime,
  formatDiagCodes,
  formatDuration,
  reasonText,
  resultStatusMeta,
  sourceLabel,
  taskStatusMeta,
} from "../utils"
import { CopyIcon } from "./Icons"
import { Modal } from "./Modal"

type TaskDetailModalProps = {
  taskId: string | null
  onClose: () => void
  onSwitchTask: (newTaskId: string) => void
  onToast: (msg: string, tone?: "ok" | "warn" | "danger") => void
}

export function TaskDetailModal({
  taskId,
  onClose,
  onSwitchTask,
  onToast,
}: TaskDetailModalProps) {
  const [task, setTask] = useState<Task | null>(null)
  const [results, setResults] = useState<ResultRow[]>([])
  const [totalResults, setTotalResults] = useState(0)
  const [page, setPage] = useState(1)
  const [statusFilter, setStatusFilter] = useState("")
  const [accountFilter, setAccountFilter] = useState("")
  const [loading, setLoading] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [error, setError] = useState("")

  const pageSize = 20

  const loadResults = useCallback(
    async (id: string, p: number, st: string, acc: string) => {
      try {
        const res = await api.getTaskResults(id, {
          page: p,
          size: pageSize,
          status: st,
          accountId: acc,
        })
        setResults(res.items)
        setTotalResults(res.total)
      } catch (err) {
        setError(err instanceof Error ? err.message : "读取任务明细失败")
      }
    },
    [],
  )

  useEffect(() => {
    if (!taskId) return
    setPage(1)
    setStatusFilter("")
    setAccountFilter("")
    setError("")
    setLoading(true)

    let cancelled = false
    async function init() {
      if (!taskId) return
      try {
        const t = await api.getTask(taskId)
        if (cancelled) return
        setTask(t)
        await loadResults(taskId, 1, "", "")
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "加载任务失败")
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void init()
    return () => {
      cancelled = true
    }
  }, [taskId, loadResults])

  // Poll every 2 seconds while task is running; stop immediately on finished or interrupted.
  useEffect(() => {
    if (!taskId || !task || task.status !== "running") return
    const timer = window.setInterval(async () => {
      try {
        const next = await api.getTask(taskId)
        setTask(next)
        await loadResults(taskId, page, statusFilter, accountFilter)
      } catch {
        // Keep current view; user can refresh manually
      }
    }, 2000)
    return () => window.clearInterval(timer)
  }, [taskId, task, page, statusFilter, accountFilter, loadResults])

  useEffect(() => {
    if (!taskId || !task) return
    void loadResults(taskId, page, statusFilter, accountFilter)
  }, [taskId, page, statusFilter, accountFilter, loadResults]) // eslint-disable-line react-hooks/exhaustive-deps

  async function handleRetry() {
    if (!task || retrying) return
    setRetrying(true)
    try {
      const job = await api.retryTask(task.id)
      onToast("已发起失败会话重试任务", "ok")
      onSwitchTask(job.id)
    } catch (err) {
      onToast(err instanceof Error ? err.message : "发起重试失败", "danger")
    } finally {
      setRetrying(false)
    }
  }

  async function handleCopyReport() {
    if (!task) return
    const ok = await copyToClipboard(buildSanitizedReport(task))
    if (ok) onToast("已复制脱敏诊断报告（不含账号、好友及消息隐私）", "ok")
    else onToast("复制失败，请手动选中反馈编号反馈", "warn")
  }

  const canRetry =
    task !== null &&
    task.status !== "running" &&
    task.day === currentBjDay() &&
    task.failed > 0

  const pct = task && task.total > 0 ? Math.min(100, Math.round((task.completed / task.total) * 100)) : 0
  const totalPages = Math.max(1, Math.ceil(totalResults / pageSize))

  return (
    <Modal open={!!taskId} title="续火任务详情" onClose={onClose} wide>
      {loading && !task ? (
        <div className="empty-state">
          <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
            <span className="spinner" />
            <span>正在加载任务进度与执行明细...</span>
          </div>
        </div>
      ) : error && !task ? (
        <div className="banner banner-danger">{error}</div>
      ) : task ? (
        <div className="list-stack" style={{ gap: 16 }}>
          <div className="card" style={{ padding: 14 }}>
            <div className="card-header" style={{ marginBottom: 10 }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span className={`badge badge-${taskStatusMeta(task.status).tone}`}>
                    <span className="status-dot" />
                    {taskStatusMeta(task.status).label}
                  </span>
                  <span className="badge badge-muted">{sourceLabel(task.source)}</span>
                  <span className="field-hint tabular">{task.day}</span>
                  {task.feedbackCode ? (
                    <span className="badge badge-info mono">反馈编号 {task.feedbackCode}</span>
                  ) : null}
                  {task.version ? (
                    <span className="badge badge-muted tabular">v{task.version}</span>
                  ) : null}
                </div>
                <div className="field-hint" style={{ marginTop: 4 }}>
                  任务 ID：<span className="mono">{task.id}</span> · 创建于 {formatBjDateTime(task.created)} · 耗时{" "}
                  {formatDuration(task.created, task.finished)}
                </div>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void handleCopyReport()}
                >
                  <CopyIcon size={14} />
                  复制诊断报告
                </button>
                {canRetry ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={handleRetry}
                    disabled={retrying}
                  >
                    {retrying ? "提交中..." : `重试明确失败项 (${task.failed})`}
                  </button>
                ) : null}
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 6 }}>
              <span>执行进度</span>
              <span className="tabular" style={{ fontWeight: 600 }}>
                {task.completed} / {task.total} ({pct}%)
              </span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${pct}%` }} />
            </div>

            <div className="delivery-strip" style={{ marginTop: 12 }}>
              <div className="delivery-cell">
                <div className="delivery-label">已获确认</div>
                <div className="delivery-val tabular" style={{ color: "var(--ok)" }}>
                  {task.success}
                </div>
              </div>
              <div className="delivery-cell">
                <div className="delivery-label">发送失败</div>
                <div className="delivery-val tabular" style={{ color: "var(--danger)" }}>
                  {task.failed}
                </div>
              </div>
              <div className="delivery-cell">
                <div className="delivery-label">未确认</div>
                <div className="delivery-val tabular" style={{ color: "var(--warn)" }}>
                  {task.unknown}
                </div>
              </div>
              <div className="delivery-cell">
                <div className="delivery-label">已跳过</div>
                <div className="delivery-val tabular">{task.skipped}</div>
              </div>
              <div className="delivery-cell">
                <div className="delivery-label">已取消</div>
                <div className="delivery-val tabular">{task.cancelled}</div>
              </div>
            </div>

            {task.errors && task.errors.length > 0 ? (
              <div className="diag-panel" style={{ marginTop: 12 }}>
                <div className="diag-panel-head">
                  <span>异常与上游错误码汇总</span>
                  <span className="field-hint">仅显示实际返回项</span>
                </div>
                <div className="list-stack" style={{ gap: 8 }}>
                  {task.errors.map((err, idx) => {
                    const codes = formatDiagCodes(err)
                    return (
                      <div key={idx} className="diag-panel-row">
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                          <strong style={{ fontSize: 13.5 }}>
                            {reasonText(err.reason) || err.reason || "发送异常"}
                          </strong>
                          <span className="badge badge-danger tabular">{err.count} 条</span>
                        </div>
                        {codes.length > 0 ? (
                          <div className="chip-row" style={{ marginTop: 6 }}>
                            {codes.map(c => (
                              <span key={c} className="diag-code-chip mono">
                                {c}
                              </span>
                            ))}
                          </div>
                        ) : null}
                        {err.detail ? (
                          <div className="field-hint" style={{ marginTop: 5 }}>
                            详情：{detailText(err.detail)}
                          </div>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              </div>
            ) : null}

            {task.unknown > 0 ? (
              <div className="banner banner-warn" style={{ marginTop: 12 }}>
                <span>
                  存在 {task.unknown} 条未确认回执：消息可能已发出也可能未送达，系统不会将其标为成功，也不会在当日自动补发，请在抖音客户端确认。
                </span>
              </div>
            ) : null}
          </div>

          {task.accounts.length > 0 ? (
            <div>
              <h3 className="card-title" style={{ marginBottom: 8 }}>
                分账号汇总
              </h3>
              <div className="list-stack" style={{ gap: 8 }}>
                {task.accounts.map(acc => (
                  <div
                    key={acc.accountId}
                    className="account-row"
                    style={{ padding: "10px 14px" }}
                  >
                    <div>
                      <div style={{ fontWeight: 600 }}>{acc.name}</div>
                      <div className="field-hint mono">{acc.accountId}</div>
                    </div>
                    <div className="tabular" style={{ fontSize: 13, display: "flex", flexWrap: "wrap", gap: 10 }}>
                      <span>进度 {acc.completed}/{acc.total}</span>
                      <span style={{ color: "var(--ok)" }}>确认 {acc.success}</span>
                      <span style={{ color: "var(--danger)" }}>失败 {acc.failed}</span>
                      <span style={{ color: "var(--warn)" }}>未确认 {acc.unknown}</span>
                      <span>跳过 {acc.skipped}</span>
                      <span>取消 {acc.cancelled}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div>
            <div className="card-header" style={{ marginBottom: 10 }}>
              <h3 className="card-title">会话执行明细 ({totalResults})</h3>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <select
                  aria-label="按账号筛选明细"
                  className="select"
                  style={{ width: "auto", minHeight: 36, padding: "4px 10px" }}
                  value={accountFilter}
                  onChange={ev => {
                    setAccountFilter(ev.target.value)
                    setPage(1)
                  }}
                >
                  <option value="">全部账号</option>
                  {task.accounts.map(a => (
                    <option key={a.accountId} value={a.accountId}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="按状态筛选明细"
                  className="select"
                  style={{ width: "auto", minHeight: 36, padding: "4px 10px" }}
                  value={statusFilter}
                  onChange={ev => {
                    setStatusFilter(ev.target.value)
                    setPage(1)
                  }}
                >
                  <option value="">全部状态</option>
                  <option value="success">已获确认</option>
                  <option value="failed">发送失败</option>
                  <option value="unknown">未确认</option>
                  <option value="skipped">已跳过</option>
                  <option value="cancelled">已取消</option>
                  <option value="sending">发送中</option>
                  <option value="queued">排队中</option>
                </select>
              </div>
            </div>

            {results.length === 0 ? (
              <div className="empty-state" style={{ padding: 24 }}>
                <p className="empty-title">暂无匹配的明细记录</p>
                <p className="empty-desc" style={{ marginBottom: 0 }}>
                  可切换状态或账号筛选条件查看其他会话。
                </p>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>会话</th>
                      <th>类型</th>
                      <th>状态</th>
                      <th>说明</th>
                      <th>更新时间</th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.map(item => {
                      const st = resultStatusMeta(item.status)
                      return (
                        <tr key={`${item.accountId}-${item.convId}`}>
                          <td>
                            <div style={{ fontWeight: 600 }}>{item.name}</div>
                            <div className="field-hint mono">{item.convId}</div>
                          </td>
                          <td>{item.kind === "group" ? "群聊" : "好友"}</td>
                          <td>
                            <span className={`badge badge-${st.tone}`}>{st.label}</span>
                          </td>
                          <td style={{ maxWidth: 260, fontSize: 12.5, color: "var(--ink-secondary)" }}>
                            <div>
                              {reasonText(item.reason) || (item.status === "success" ? "已收到消息回执" : "无")}
                            </div>
                            {formatDiagCodes(item).length > 0 ? (
                              <div className="mono" style={{ marginTop: 3, color: "var(--danger)" }}>
                                {formatDiagCodes(item).join(" · ")}
                              </div>
                            ) : null}
                            {item.detail ? (
                              <div className="field-hint" style={{ marginTop: 2 }}>
                                {detailText(item.detail)}
                              </div>
                            ) : null}
                          </td>
                          <td className="tabular" style={{ whiteSpace: "nowrap", fontSize: 12.5 }}>
                            {formatBjDateTime(item.updated)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {totalResults > pageSize ? (
              <div className="pagination">
                <span>
                  第 {page} / {totalPages} 页 · 共 {totalResults} 条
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
          </div>
        </div>
      ) : null}
    </Modal>
  )
}
