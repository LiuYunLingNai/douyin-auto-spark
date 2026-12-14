import {ImageEditor,MessagePreview} from '../components/ImageEditor'
import type {PreviewResult} from '../types'
import { useEffect, useState } from "react"
import { api } from "../api"
import type { Account, TemplateItem, VariablesMap } from "../types"
import { formatBjDateTime, loginStatusLabel, validateAlias } from "../utils"
import { AlertIcon, PlusIcon, QrIcon, SyncIcon, TrashIcon } from "../components/Icons"
import { Modal } from "../components/Modal"

type AccountsViewProps = {
  accounts: Account[]
  activeAccount: Account | null
  templates: TemplateItem[]
  variables: VariablesMap | null
  onSelectAccount: (id: string) => void
  onOpenAddAccount: () => void
  onOpenRelogin: (account: Account) => void
  onRefreshAccounts: () => Promise<void>
  onToast: (msg: string, tone?: "ok" | "warn" | "danger") => void
}

export function AccountsView({
  accounts,
  activeAccount,
  templates,
  variables,
  onSelectAccount,
  onOpenAddAccount,
  onOpenRelogin,
  onRefreshAccounts,
  onToast,
}: AccountsViewProps) {
  const [name, setName] = useState("")
  const [time, setTime] = useState("20:00")
  const [enabled, setEnabled] = useState(true)
  const [template, setTemplate] = useState("")
  const [sparkEmojiUrl, setSparkEmojiUrl] = useState("")
  const [clearSparkEmoji, setClearSparkEmoji] = useState(false)
  const [saving, setSaving] = useState(false)
  const [checkingId, setCheckingId] = useState<string | null>(null)
  const [previewText, setPreviewText] = useState<PreviewResult|null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [formError, setFormError] = useState("")

  // Unbind two-step confirmation
  const [unbindTarget, setUnbindTarget] = useState<Account | null>(null)
  const [unbindInput, setUnbindInput] = useState("")
  const [unbinding, setUnbinding] = useState(false)

  useEffect(() => {
    if (!activeAccount) return
    setName(activeAccount.name)
    setTime(activeAccount.time)
    setEnabled(activeAccount.enabled)
    setTemplate(activeAccount.template)
    setSparkEmojiUrl("")
    setClearSparkEmoji(false)
    setPreviewText(null)
    setFormError("")
  }, [activeAccount])

  async function handleSave(ev: React.FormEvent) {
    ev.preventDefault()
    if (!activeAccount || saving) return
    setFormError("")

    const aliasErr = validateAlias(
      name,
      accounts.map(a => a.name),
      activeAccount.name,
    )
    if (aliasErr) {
      setFormError(aliasErr)
      return
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      setFormError("定时时间格式应为 HH:mm（例如 20:00）")
      return
    }
    if (template.length > 2000) {
      setFormError("账号文案模板长度不能超过 2000 个字符")
      return
    }

    setSaving(true)
    try {
      await api.patchAccount(activeAccount.id, {
        name: name.trim(),
        time,
        enabled,
        template,
        ...(sparkEmojiUrl.trim()
          ? { sparkEmojiUrl: sparkEmojiUrl.trim() }
          : clearSparkEmoji ? { sparkEmojiUrl: "" } : {}),
      })
      await onRefreshAccounts()
      onToast("账号配置已保存", "ok")
    } catch (err) {
      const msg = err instanceof Error ? err.message : "保存失败"
      setFormError(msg)
      onToast(msg, "danger")
    } finally {
      setSaving(false)
    }
  }

  async function handleCheck(account: Account) {
    if (checkingId) return
    setCheckingId(account.id)
    try {
      const res = await api.checkAccount(account.id)
      await onRefreshAccounts()
      const st = loginStatusLabel(res.login)
      onToast(`账号「${account.name}」检测完成：${st.text}`, res.login === "online" ? "ok" : "warn")
    } catch (err) {
      await onRefreshAccounts()
      onToast(err instanceof Error ? err.message : "检测登录状态失败", "danger")
    } finally {
      setCheckingId(null)
    }
  }

  async function handlePreview() {
    if (!activeAccount || previewing) return
    setPreviewing(true)
    setFormError("")
    try {
      const res = await api.previewTemplate({
        template,
        account: name.trim() || activeAccount.name,
        friend: "小明",
      })
      setPreviewText(res)
    } catch (err) {
      const msg = err instanceof Error ? err.message : "模板预览失败"
      setFormError(msg)
    } finally {
      setPreviewing(false)
    }
  }

  async function handleConfirmUnbind() {
    if (!unbindTarget || unbinding) return
    if (unbindInput.trim() !== unbindTarget.id) {
      onToast("请输入完整的内部账号 ID 以确认解绑", "warn")
      return
    }
    setUnbinding(true)
    try {
      await api.unbindAccount(unbindTarget.id, unbindTarget.id)
      onToast(`已解绑账号「${unbindTarget.name}」`, "ok")
      setUnbindTarget(null)
      setUnbindInput("")
      await onRefreshAccounts()
    } catch (err) {
      onToast(err instanceof Error ? err.message : "解绑失败", "danger")
    } finally {
      setUnbinding(false)
    }
  }

  return (
    <div className="list-stack" style={{ gap: 18 }}>
      <div className="page-head">
        <div>
          <h1 className="page-title">账号与定时设置</h1>
          <p className="page-desc">
            设置账号别名、每天定时时间（北京时间）和默认文案
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={onOpenAddAccount}>
          <PlusIcon size={16} />
          扫码添加账号
        </button>
      </div>

      {accounts.length === 0 ? (
        <div className="empty-state">
          <p className="empty-title">当前没有已绑定的抖音账号</p>
          <p className="empty-desc">
            点击上方「扫码添加账号」，输入账号别名并用手机抖音扫码完成绑定。
          </p>
          <button type="button" className="btn btn-primary" onClick={onOpenAddAccount}>
            <QrIcon size={16} />
            立即扫码添加
          </button>
        </div>
      ) : (
        <div className="two-col">
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">已绑定账号 ({accounts.length})</h2>
                <p className="card-sub">区分账号别名、抖音 UID 与内部账号 ID</p>
              </div>
            </div>
            <div className="list-stack">
              {accounts.map(acc => {
                const login = loginStatusLabel(acc.login)
                const selected = activeAccount?.id === acc.id
                return (
                  <div
                    key={acc.id}
                    className={`account-row${selected ? " account-row-active" : ""}`}
                    style={{ alignItems: "flex-start" }}
                  >
                    <div style={{ minWidth: 0, flex: "1 1 220px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <span style={{ fontWeight: 700 }}>{acc.name}</span>
                        <span className={`badge badge-${login.tone}`}>
                          <span className="status-dot" />
                          {login.text}
                        </span>
                        {acc.paused ? <span className="badge badge-warn">管理员暂停定时</span> : null}
                      </div>
                      <div className="field-hint" style={{ marginTop: 6 }}>
                        <div>抖音昵称：{acc.nickname || "未知"}</div>
                        <div>
                          抖音 UID：<span className="mono">{acc.uid}</span>
                        </div>
                        <div>
                          内部账号 ID：<span className="mono">{acc.id}</span>
                        </div>
                        <div className="tabular">
                          定时：{acc.enabled ? `每日 ${acc.time}` : "已关闭"} · 已选 {acc.targets} 个会话 · 绑定于{" "}
                          {formatBjDateTime(acc.created)}
                        </div>
                        {acc.error ? (
                          <div style={{ color: "var(--danger)", marginTop: 4 }}>
                            最近异常：{acc.error}
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      <button
                        type="button"
                        className={`btn btn-sm${selected ? " btn-primary" : ""}`}
                        onClick={() => onSelectAccount(acc.id)}
                      >
                        {selected ? "编辑中" : "编辑配置"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={checkingId === acc.id}
                        onClick={() => void handleCheck(acc)}
                      >
                        <SyncIcon size={14} />
                        {checkingId === acc.id ? "检测中..." : "检查登录"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onOpenRelogin(acc)}
                      >
                        <QrIcon size={14} />
                        重登
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>

          {activeAccount ? (
            <section className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">编辑「{activeAccount.name}」</h2>
                  <p className="card-sub mono">
                    UID {activeAccount.uid} · ID {activeAccount.id}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={() => {
                    setUnbindTarget(activeAccount)
                    setUnbindInput("")
                  }}
                >
                  <TrashIcon size={14} />
                  解绑账号
                </button>
              </div>

              {activeAccount.paused ? (
                <div className="banner banner-warn" style={{ marginBottom: 14 }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                    <AlertIcon size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>
                      管理员暂停了这个号的定时任务，这边没法自己恢复。下面的开关和时间照常能改，恢复后会按你设的来。
                    </span>
                  </div>
                </div>
              ) : null}

              {formError ? (
                <div className="banner banner-danger" role="alert" style={{ marginBottom: 14 }}>
                  <span>{formError}</span>
                </div>
              ) : null}

              <form className="list-stack" style={{ gap: 14 }} onSubmit={handleSave}>
                <div className="field">
                  <label className="field-label" htmlFor="acc-name">
                    账号别名
                    <span className="field-hint tabular">{name.length}/64</span>
                  </label>
                  <input
                    id="acc-name"
                    className="input"
                    type="text"
                    maxLength={64}
                    value={name}
                    onChange={ev => setName(ev.target.value)}
                  />
                </div>

                <div className="split-equal" style={{ gap: 12 }}>
                  <div className="field">
                    <label className="field-label" htmlFor="acc-time">
                      每日定时时间（北京时间）
                    </label>
                    <input
                      id="acc-time"
                      className="input tabular"
                      type="time"
                      value={time}
                      onChange={ev => setTime(ev.target.value)}
                    />
                  </div>

                  <div className="field">
                    <span className="field-label">个人定时开关</span>
                    <div className="switch-row">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        aria-label="开启或关闭此账号每日定时续火"
                        className="switch-track"
                        onClick={() => setEnabled(v => !v)}
                      >
                        <span className="switch-thumb" />
                      </button>
                      <span style={{ fontSize: 14 }}>
                        {enabled ? "已开启每日自动续火" : "已关闭定时（仅手动续火）"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="acc-template">
                    账号默认文案模板
                    <span className="field-hint tabular">{template.length}/2000</span>
                  </label>
                  <ImageEditor key={activeAccount.id} id="acc-template" value={template} onChange={v=>{setTemplate(v);setPreviewText(null)}} placeholder="可输入文字、变量或只插入图片" />
                  <span className="field-hint">
                    文案优先级：会话专属文案 &gt; 账号文案 &gt; 全局默认文案 &gt; 随机一言
                  </span>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="acc-spark-emoji">
                    <span>原生续火花地址</span>
                    {activeAccount.sparkEmojiConfigured ? (
                      activeAccount.sparkEmojiExpires && activeAccount.sparkEmojiExpires <= Date.now() ? (
                        <span className="badge badge-danger">已过期</span>
                      ) : (
                        <span className="badge badge-ok">已配置</span>
                      )
                    ) : (
                      <span className="badge badge-muted">未设置</span>
                    )}
                  </label>
                  <input
                    id="acc-spark-emoji"
                    className="input"
                    type="url"
                    maxLength={2048}
                    autoComplete="off"
                    disabled={clearSparkEmoji}
                    placeholder="粘贴抖音原生续火花的 HTTPS CDN 地址"
                    value={sparkEmojiUrl}
                    onChange={ev => setSparkEmojiUrl(ev.target.value)}
                  />
                  <span className="field-hint">
                    {activeAccount.sparkEmojiConfigured
                      ? activeAccount.sparkEmojiExpires
                        ? `${activeAccount.sparkEmojiExpires <= Date.now() ? "已过期" : "有效期至"} ${formatBjDateTime(activeAccount.sparkEmojiExpires)}`
                        : "已设置，链接未声明到期时间"
                      : "尚未设置"}
                    。用上方「插入续火花」加进文案，留空保留现有地址。
                  </span>
                  {activeAccount.sparkEmojiConfigured && (
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={clearSparkEmoji}
                        onChange={ev => {
                          setClearSparkEmoji(ev.target.checked)
                          if (ev.target.checked) setSparkEmojiUrl("")
                        }}
                      />
                      <span>保存时清除续火花地址</span>
                    </label>
                  )}
                </div>

                {variables ? (
                  <div className="field">
                    <span className="field-hint">点击插入模板变量：</span>
                    <div className="chip-row">
                      {Object.entries(variables).map(([key, desc]) => (
                        <button
                          key={key}
                          type="button"
                          className="var-chip"
                          onClick={() => setTemplate(prev => `${prev}{{${key}}}`)}
                        >
                          <span className="mono">{`{{${key}}}`}</span>
                          <span>{desc}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {templates.length > 0 ? (
                  <div className="field">
                    <label className="field-label" htmlFor="copy-lib-tpl">
                      从个人模板库复制文案（仅复制内容，不绑定模板 ID）
                    </label>
                    <select
                      id="copy-lib-tpl"
                      className="select"
                      value=""
                      onChange={ev => {
                        const chosen = templates.find(t => t.id === ev.target.value)
                        if (chosen) {
                          setTemplate(chosen.template)
                          onToast(`已将模板「${chosen.name}」复制到编辑框`, "ok")
                        }
                      }}
                    >
                      <option value="">选择一个个人模板复制进上方编辑框...</option>
                      {templates.map(t => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                  <button type="submit" className="btn btn-primary" disabled={saving}>
                    {saving ? "保存中..." : "保存账号设置"}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={previewing}
                    onClick={() => void handlePreview()}
                  >
                    {previewing ? "生成预览..." : "预览文案效果"}
                  </button>
                </div>

                {previewText ? (
                  <div className="field">
                    <span className="field-label">预览结果（示例对象：小明）</span>
                    <MessagePreview result={previewText} />
                  </div>
                ) : null}
              </form>
            </section>
          ) : null}
        </div>
      )}

      <Modal
        open={unbindTarget !== null}
        title="二次确认：解绑抖音账号"
        onClose={() => !unbinding && setUnbindTarget(null)}
        footer={
          <>
            <button
              type="button"
              className="btn"
              disabled={unbinding}
              onClick={() => setUnbindTarget(null)}
            >
              取消
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={unbinding || !unbindTarget || unbindInput.trim() !== unbindTarget.id}
              onClick={() => void handleConfirmUnbind()}
            >
              {unbinding ? "正在解绑..." : "确认永久解绑"}
            </button>
          </>
        }
      >
        {unbindTarget ? (
          <div className="list-stack" style={{ gap: 12 }}>
            <div className="banner banner-danger">
              <span>
                解绑账号「{unbindTarget.name}」（UID: {unbindTarget.uid}）将同时清除该账号保存的登录凭证、已勾选的{" "}
                {unbindTarget.targets} 个会话及历史发送明细，且无法撤销。
              </span>
            </div>
            <div className="field">
              <label className="field-label" htmlFor="unbind-confirm-id">
                请输入完整内部账号 ID 以确认解绑：
              </label>
              <div className="preview-box mono" style={{ minHeight: "auto", padding: "8px 12px" }}>
                {unbindTarget.id}
              </div>
              <input
                id="unbind-confirm-id"
                className="input mono"
                type="text"
                placeholder="粘贴或输入上方内部账号 ID"
                value={unbindInput}
                onChange={ev => setUnbindInput(ev.target.value)}
                autoFocus
              />
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  )
}
