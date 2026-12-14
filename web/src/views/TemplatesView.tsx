import {ImageEditor,MessagePreview} from '../components/ImageEditor'
import type {PreviewResult} from '../types'
import { useState } from "react"
import { api } from "../api"
import type { Account, Quote, TemplateItem, VariablesMap } from "../types"
import { PlusIcon, TrashIcon } from "../components/Icons"
import { Modal } from "../components/Modal"

type TemplatesViewProps = {
  templates: TemplateItem[]
  variables: VariablesMap | null
  activeAccount: Account | null
  onRefreshTemplates: () => Promise<void>
  onRefreshAccounts: () => Promise<void>
  onToast: (msg: string, tone?: "ok" | "warn" | "danger") => void
}

export function TemplatesView({
  templates,
  variables,
  activeAccount,
  onRefreshTemplates,
  onRefreshAccounts,
  onToast,
}: TemplatesViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState("")
  const [content, setContent] = useState("")
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState("")

  // Preview state
  const [sampleFriend, setSampleFriend] = useState("小明")
  const [sampleAccount, setSampleAccount] = useState(activeAccount?.name || "主号")
  const [previewText, setPreviewText] = useState<PreviewResult|null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [quote, setQuote] = useState<Quote | null>(null)
  const [loadingQuote, setLoadingQuote] = useState(false)

  // Delete confirm
  const [deleteTarget, setDeleteTarget] = useState<TemplateItem | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [applyingId, setApplyingId] = useState<string | null>(null)

  function startNew() {
    setEditingId(null)
    setName("")
    setContent("")
    setPreviewText(null)
    setFormError("")
  }

  function startEdit(item: TemplateItem) {
    setEditingId(item.id)
    setName(item.name)
    setContent(item.template)
    setPreviewText(null)
    setFormError("")
  }

  async function handleSave(ev: React.FormEvent) {
    ev.preventDefault()
    if (saving) return
    setFormError("")

    const trimmedName = name.trim()
    if (!trimmedName) {
      setFormError("请填写模板名称")
      return
    }
    if (trimmedName.length > 64) {
      setFormError("模板名称不能超过 64 个字符")
      return
    }
    if (content.length > 2000) {
      setFormError("模板内容不能超过 2000 个字符")
      return
    }

    setSaving(true)
    try {
      if (editingId) {
        await api.updateTemplate(editingId, { name: trimmedName, template: content })
        onToast("模板已更新", "ok")
      } else {
        const created = await api.createTemplate(trimmedName, content)
        setEditingId(created.id)
        onToast("模板已创建", "ok")
      }
      await onRefreshTemplates()
    } catch (err) {
      const msg = err instanceof Error ? err.message : "保存模板失败"
      setFormError(msg)
      onToast(msg, "danger")
    } finally {
      setSaving(false)
    }
  }

  async function handlePreview(tplText = content) {
    if (previewing) return
    setPreviewing(true)
    setFormError("")
    try {
      const res = await api.previewTemplate({
        template: tplText,
        friend: sampleFriend.trim() || "小明",
        account: sampleAccount.trim() || activeAccount?.name || "主号",
      })
      setPreviewText(res)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "预览失败，请检查占位符语法")
    } finally {
      setPreviewing(false)
    }
  }

  async function handleRandomQuote() {
    if (loadingQuote) return
    setLoadingQuote(true)
    try {
      const q = await api.yiyan()
      setQuote(q)
    } catch (err) {
      onToast(err instanceof Error ? err.message : "获取随机一言失败", "danger")
    } finally {
      setLoadingQuote(false)
    }
  }

  async function handleDelete() {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    try {
      await api.deleteTemplate(deleteTarget.id)
      if (editingId === deleteTarget.id) startNew()
      setDeleteTarget(null)
      await onRefreshTemplates()
      onToast("模板已删除", "ok")
    } catch (err) {
      onToast(err instanceof Error ? err.message : "删除模板失败", "danger")
    } finally {
      setDeleting(false)
    }
  }

  async function applyToCurrentAccount(item: TemplateItem) {
    if (!activeAccount || applyingId) return
    setApplyingId(item.id)
    try {
      await api.patchAccount(activeAccount.id, { template: item.template })
      await onRefreshAccounts()
      onToast(`已将「${item.name}」内容复制并保存为账号「${activeAccount.name}」的默认文案`, "ok")
    } catch (err) {
      onToast(err instanceof Error ? err.message : "应用到账号失败", "danger")
    } finally {
      setApplyingId(null)
    }
  }

  return (
    <div className="list-stack" style={{ gap: 18 }}>
      <div className="page-head">
        <div>
          <h1 className="page-title">文案模板与实时预览</h1>
          <p className="page-desc">
            保存常用图片和文案，可复制到账号或好友。
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={startNew}>
          <PlusIcon size={16} />
          新建模板
        </button>
      </div>

      <div className="banner banner-info">
        <span>
          发送文案优先级：<strong>会话专属文案 &gt; 账号默认文案 &gt; 全局默认文案 &gt; 随机一言</strong>
          。支持直接换行与字面 <span className="mono">\n</span>，模板和渲染结果各限 2000 个 UTF-16 码元。
        </span>
      </div>

      <div className="two-col">
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">{editingId ? "编辑模板" : "创建新模板"}</h2>
              <p className="card-sub">
                {editingId ? `模板 ID: ${editingId}` : "填写名称与正文，支持变量占位符"}
              </p>
            </div>
            {editingId ? (
              <button type="button" className="btn btn-sm" onClick={startNew}>
                切换为新建
              </button>
            ) : null}
          </div>

          {formError ? (
            <div className="banner banner-danger" role="alert" style={{ marginBottom: 14 }}>
              <span>{formError}</span>
            </div>
          ) : null}

          <form className="list-stack" style={{ gap: 14 }} onSubmit={handleSave}>
            <div className="field">
              <label className="field-label" htmlFor="tpl-name">
                模板名称
                <span className="field-hint tabular">{name.length}/64</span>
              </label>
              <input
                id="tpl-name"
                className="input"
                type="text"
                maxLength={64}
                placeholder="例如：晚安问候、周末一言"
                value={name}
                onChange={ev => setName(ev.target.value)}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="tpl-body">
                模板正文
                <span className="field-hint tabular">{content.length}/2000</span>
              </label>
              <ImageEditor key={editingId} id="tpl-body" value={content} onChange={v=>{setContent(v);setPreviewText(null)}} placeholder="可输入文字、变量或只插入图片" />
            </div>

            {variables ? (
              <div className="field">
                <span className="field-hint">可用变量（点击插入）：</span>
                <div className="chip-row">
                  {Object.entries(variables).map(([key, desc]) => (
                    <button
                      key={key}
                      type="button"
                      className="var-chip"
                      onClick={() => setContent(prev => `${prev}{{${key}}}`)}
                    >
                      <span className="mono">{`{{${key}}}`}</span>
                      <span>{desc}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="split-equal" style={{ gap: 10 }}>
              <div className="field">
                <label className="field-label" htmlFor="preview-friend">
                  预览会话名（{"{{friend}}"}）
                </label>
                <input
                  id="preview-friend"
                  className="input"
                  type="text"
                  value={sampleFriend}
                  onChange={ev => setSampleFriend(ev.target.value)}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="preview-account">
                  预览账号别名（{"{{account}}"}）
                </label>
                <input
                  id="preview-account"
                  className="input"
                  type="text"
                  value={sampleAccount}
                  onChange={ev => setSampleAccount(ev.target.value)}
                />
              </div>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? "保存中..." : editingId ? "保存修改" : "保存到模板库"}
              </button>
              <button
                type="button"
                className="btn"
                disabled={previewing}
                onClick={() => void handlePreview(content)}
              >
                {previewing ? "渲染中..." : "生成图文预览"}
              </button>
            </div>

            {previewText ? (
              <div className="field">
                <span className="field-label">
                  预览渲染结果
                  <span className="field-hint tabular">{previewText.text.length}/2000 字符</span>
                </span>
                <MessagePreview result={previewText} />
              </div>
            ) : null}
          </form>
        </section>

        <div className="list-stack" style={{ gap: 16 }}>
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">我的模板库 ({templates.length})</h2>
                <p className="card-sub">保存的常用文案，可一键复制到当前账号</p>
              </div>
            </div>

            {templates.length === 0 ? (
              <div className="empty-state" style={{ padding: 24 }}>
                <p className="empty-title">模板库还是空的</p>
                <p className="empty-desc" style={{ marginBottom: 0 }}>
                  在左侧填写名称与文案即可保存，后续可在账号或会话设置中快速复制使用。
                </p>
              </div>
            ) : (
              <div className="list-stack">
                {templates.map(item => (
                  <div
                    key={item.id}
                    className={`account-row${editingId === item.id ? " account-row-active" : ""}`}
                    style={{ alignItems: "flex-start" }}
                  >
                    <div style={{ minWidth: 0, flex: "1 1 220px" }}>
                      <div style={{ fontWeight: 650 }}>{item.name}</div>
                      <div
                        className="field-hint"
                        style={{
                          marginTop: 4,
                          whiteSpace: "pre-wrap",
                          wordBreak: "break-word",
                        }}
                      >
                        {item.template.replace(/{{image:[a-f0-9-]+}}/g,"[图片]").replaceAll("{{spark_emoji}}","[续火花]") || "（空模板，将自动回退随机一言）"}
                      </div>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => startEdit(item)}
                      >
                        编辑
                      </button>
                      {activeAccount ? (
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={applyingId === item.id}
                          onClick={() => void applyToCurrentAccount(item)}
                        >
                          {applyingId === item.id ? "应用中..." : `复制到「${activeAccount.name}」`}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        aria-label={`删除模板 ${item.name}`}
                        onClick={() => setDeleteTarget(item)}
                      >
                        <TrashIcon size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">随机一言抽样</h2>
                <p className="card-sub">测试 {"{{yiyan}}"} 与 {"{{from}}"} 的实际内容</p>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                disabled={loadingQuote}
                onClick={() => void handleRandomQuote()}
              >
                {loadingQuote ? "抽取中..." : "抽一条一言"}
              </button>
            </div>
            {quote ? (
              <div className="preview-box">
                <div>{quote.yiyan}</div>
                {quote.from ? (
                  <div className="field-hint" style={{ marginTop: 6 }}>
                    出处：{quote.from}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="field-hint">点击「抽一条一言」查看内置一言词库样例。</div>
            )}
          </section>
        </div>
      </div>

      <Modal
        open={deleteTarget !== null}
        title="确认删除模板"
        onClose={() => !deleting && setDeleteTarget(null)}
        footer={
          <>
            <button
              type="button"
              className="btn"
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
            >
              取消
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={deleting}
              onClick={() => void handleDelete()}
            >
              {deleting ? "删除中..." : "确认删除"}
            </button>
          </>
        }
      >
        <p style={{ margin: 0 }}>
          确定要删除个人模板「{deleteTarget?.name}」吗？已复制到账号或会话中的文案不会受影响。
        </p>
      </Modal>
    </div>
  )
}
