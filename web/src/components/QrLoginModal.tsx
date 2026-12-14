import { useEffect, useRef, useState } from "react"
import { api, ApiError } from "../api"
import type { Account, LoginJob } from "../types"
import { formatCountdown, validateAlias } from "../utils"
import { Modal } from "./Modal"
import { AlertIcon, CheckIcon, QrIcon } from "./Icons"

type QrLoginModalProps = {
  open: boolean
  mode: "new" | "relogin"
  targetAccount: Account | null
  existingNames: string[]
  onClose: () => void
  onSuccess: (accountId: string | null) => void
}

export function QrLoginModal({
  open,
  mode,
  targetAccount,
  existingNames,
  onClose,
  onSuccess,
}: QrLoginModalProps) {
  const [alias, setAlias] = useState("")
  const [job, setJob] = useState<LoginJob | null>(null)
  const [error, setError] = useState("")
  const [starting, setStarting] = useState(false)
  const [verifyCode, setVerifyCode] = useState("")
  const [submittingCode, setSubmittingCode] = useState(false)
  const [now, setNow] = useState(Date.now())

  const activeJobIdRef = useRef<string | null>(null)
  const activeStatusRef = useRef<LoginJob["status"] | null>(null)
  const handledSuccessRef = useRef(false)

  // Reset state whenever modal opens
  useEffect(() => {
    if (!open) return
    setAlias("")
    setJob(null)
    setError("")
    setVerifyCode("")
    setSubmittingCode(false)
    activeJobIdRef.current = null
    activeStatusRef.current = null
    handledSuccessRef.current = false

    if (mode === "relogin" && targetAccount) {
      void startJob(null, targetAccount.id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, targetAccount?.id])

  // Countdown tick
  useEffect(() => {
    if (!open || !job) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [open, job])

  // Poll GET /login/:id every 2s while active
  useEffect(() => {
    if (!open || !job) return
    if (job.status === "success" || job.status === "failed") return

    const timer = window.setInterval(async () => {
      try {
        const next = await api.getLogin(job.id)
        setJob(next)
        activeStatusRef.current = next.status
        if (next.status === "success" && !handledSuccessRef.current) {
          handledSuccessRef.current = true
          onSuccess(next.accountId)
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          setJob(prev =>
            prev ? { ...prev, status: "failed", message: "扫码任务已过期或被取消，请重新生成" } : null,
          )
          activeStatusRef.current = "failed"
        } else {
          setError(err instanceof Error ? err.message : "查询登录状态失败")
        }
      }
    }, 2000)

    return () => window.clearInterval(timer)
  }, [open, job, onSuccess])

  async function startJob(newName: string | null, reloginAccountId: string | null) {
    setError("")
    if (newName !== null) {
      const aliasErr = validateAlias(newName, existingNames)
      if (aliasErr) {
        setError(aliasErr)
        return
      }
    }
    setStarting(true)
    try {
      const created = reloginAccountId
        ? await api.startLoginRelogin(reloginAccountId)
        : await api.startLoginNew((newName || "").trim())
      activeJobIdRef.current = created.id
      const initial = await api.getLogin(created.id)
      setJob(initial)
      activeStatusRef.current = initial.status
      setNow(Date.now())
      if (initial.status === "success" && !handledSuccessRef.current) {
        handledSuccessRef.current = true
        onSuccess(initial.accountId)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "启动扫码登录失败")
    } finally {
      setStarting(false)
    }
  }

  async function handleVerifySubmit(ev: React.FormEvent) {
    ev.preventDefault()
    if (!job || job.status !== "verify" || submittingCode) return
    const cleaned = verifyCode.trim()
    if (!/^\d{4,10}$/.test(cleaned)) {
      setError("请输入 4 至 10 位数字验证码")
      return
    }
    setError("")
    setSubmittingCode(true)
    try {
      const next = await api.verifyLogin(job.id, cleaned)
      setJob(next)
      activeStatusRef.current = next.status
      setVerifyCode("")
    } catch (err) {
      setError(err instanceof Error ? err.message : "提交验证码失败")
    } finally {
      setSubmittingCode(false)
    }
  }

  async function handleClose() {
    const jobId = activeJobIdRef.current
    const st = activeStatusRef.current
    // Cancel active login task on close; never unbind an already succeeded account.
    if (jobId && st && st !== "success" && st !== "failed") {
      try {
        await api.cancelLogin(jobId)
      } catch {
        // Ignore cancel failures when task already expired or finished
      }
    }
    activeJobIdRef.current = null
    activeStatusRef.current = null
    onClose()
  }

  const title =
    mode === "relogin" && targetAccount
      ? `重新登录 · ${targetAccount.name}`
      : "扫码绑定抖音账号"

  const isExpired = job ? job.expires <= now && job.status !== "success" && job.status !== "failed" : false

  return (
    <Modal open={open} title={title} onClose={handleClose}>
      <div className="list-stack" style={{ gap: 14 }}>
        {error ? (
          <div className="banner banner-danger" role="alert">
            <span>{error}</span>
          </div>
        ) : null}

        {mode === "new" && !job ? (
          <form
            className="list-stack"
            style={{ gap: 14 }}
            onSubmit={ev => {
              ev.preventDefault()
              void startJob(alias, null)
            }}
          >
            <div className="field">
              <label className="field-label" htmlFor="new-account-alias">
                账号别名
              </label>
              <input
                id="new-account-alias"
                className="input"
                type="text"
                maxLength={64}
                placeholder="例如：主号、小号（最多 64 字符）"
                value={alias}
                onChange={ev => setAlias(ev.target.value)}
                autoFocus
              />
              <span className="field-hint">
                别名在您的名下必须唯一，不可使用保留词「帮助」或「全部」。
              </span>
            </div>

            <div className="banner banner-info">
              <span>同一用户同时仅可进行一个扫码任务，最长有效 240 秒。凭据与二维码仅在本次会话中处理。</span>
            </div>

            <div className="modal-foot" style={{ marginTop: 4 }}>
              <button type="button" className="btn" onClick={handleClose}>
                取消
              </button>
              <button type="submit" className="btn btn-primary" disabled={starting}>
                <QrIcon size={16} />
                {starting ? "正在准备二维码..." : "获取登录二维码"}
              </button>
            </div>
          </form>
        ) : null}

        {!job && mode === "relogin" ? (
          <div className="empty-state">
            <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
              <span className="spinner" />
              <span>正在为「{targetAccount?.name}」申请重新登录二维码...</span>
            </div>
            {error ? (
              <div style={{ marginTop: 14 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => targetAccount && void startJob(null, targetAccount.id)}
                  disabled={starting}
                >
                  重试获取二维码
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        {job ? (
          <div className="list-stack" style={{ gap: 12 }}>
            {(job.status === "queued" || job.status === "starting") && !isExpired ? (
              <div className="empty-state">
                <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                  <span className="spinner" />
                  <span>
                    {job.status === "queued"
                      ? "任务排队中，等待空闲桥接通道..."
                      : "正在启动抖音登录会话，请稍候..."}
                  </span>
                </div>
              </div>
            ) : null}

            {job.status === "qr" && !isExpired ? (
              <div style={{ textAlign: "center" }}>
                <div className="qr-frame">
                  {job.qr ? (
                    <img src={job.qr} alt="抖音登录二维码" width={198} height={198} />
                  ) : (
                    <span className="spinner" />
                  )}
                </div>
                <p style={{ margin: "6px 0 4px", fontWeight: 600 }}>
                  请打开手机抖音 App 扫描上方二维码
                </p>
                <p className="field-hint tabular" style={{ margin: 0 }}>
                  {mode === "relogin" && targetAccount
                    ? `请使用原抖音号（UID: ${targetAccount.uid}）扫码确认 · `
                    : ""}
                  剩余有效期：{formatCountdown(job.expires, now)}
                </p>
              </div>
            ) : null}

            {job.status === "scanned" && !isExpired ? (
              <div className="empty-state">
                <div style={{ display: "inline-flex", alignItems: "center", gap: 10, fontWeight: 600 }}>
                  <span className="spinner" />
                  <span>已扫描二维码，请在手机抖音上点击确认登录</span>
                </div>
                <p className="field-hint tabular" style={{ marginTop: 8 }}>
                  剩余有效期：{formatCountdown(job.expires, now)}
                </p>
              </div>
            ) : null}

            {(job.status === "verify" || job.status === "verifying") && !isExpired ? (
              <form className="list-stack" style={{ gap: 12 }} onSubmit={handleVerifySubmit}>
                <div className="banner banner-warn">
                  <span>
                    抖音要求二次安全验证，请输入手机收到的短信或安全验证码（仅用于本次登录，不会被记录）。
                  </span>
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="login-verify-code">
                    二次验证码
                  </label>
                  <input
                    id="login-verify-code"
                    className="input mono"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={10}
                    placeholder="输入 4 至 10 位数字验证码"
                    value={verifyCode}
                    onChange={ev => setVerifyCode(ev.target.value.replace(/\D/g, ""))}
                    disabled={job.status === "verifying" || submittingCode}
                    autoFocus
                  />
                </div>
                <div className="modal-foot" style={{ marginTop: 4 }}>
                  <button type="button" className="btn" onClick={handleClose}>
                    取消登录
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={job.status === "verifying" || submittingCode}
                  >
                    {job.status === "verifying" || submittingCode ? "正在校验..." : "提交验证码"}
                  </button>
                </div>
              </form>
            ) : null}

            {job.status === "success" ? (
              <div className="banner banner-ok">
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <CheckIcon size={20} />
                  <div>
                    <div style={{ fontWeight: 650 }}>
                      {mode === "relogin" ? "重新登录成功，凭证已更新" : "账号绑定成功"}
                    </div>
                    <div className="field-hint">
                      内部账号 ID：<span className="mono">{job.accountId}</span> · 关闭窗口不会解绑账号。
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {job.status === "failed" || isExpired ? (
              <div className="banner banner-danger">
                <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                  <AlertIcon size={20} />
                  <div>
                    <div style={{ fontWeight: 650 }}>登录未完成</div>
                    <div>{isExpired ? "扫码任务已超时，请重新创建扫码任务" : job.message || "登录失败"}</div>
                  </div>
                </div>
              </div>
            ) : null}

            {job.status !== "verify" && job.status !== "verifying" ? (
              <div className="modal-foot" style={{ marginTop: 6 }}>
                {(job.status === "failed" || isExpired) ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={starting}
                    onClick={() => {
                      setJob(null)
                      if (mode === "relogin" && targetAccount) {
                        void startJob(null, targetAccount.id)
                      }
                    }}
                  >
                    重新创建扫码任务
                  </button>
                ) : null}
                <button
                  type="button"
                  className={job.status === "success" ? "btn btn-primary" : "btn"}
                  onClick={handleClose}
                >
                  {job.status === "success" ? "完成并管理账号" : "关闭并取消扫码"}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </Modal>
  )
}
