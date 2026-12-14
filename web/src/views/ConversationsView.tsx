import {ImageEditor,MessagePreview} from '../components/ImageEditor'
import type {PreviewResult} from '../types'
import { useCallback, useEffect, useMemo, useState } from "react"
import { api } from "../api"
import type { Account, Conversation, TemplateItem, VariablesMap } from "../types"
import {
  currentBjHHmm,
  formatUnixSeconds,
  initialChar,
  resultStatusMeta,
} from "../utils"
import {
  AlertIcon,
  FlameIcon,
  GroupIcon,
  QrIcon,
  SearchIcon,
  SyncIcon,
} from "../components/Icons"
import { Modal } from "../components/Modal"

type ConversationsViewProps = {
  accounts: Account[]
  activeAccount: Account | null
  templates: TemplateItem[]
  variables: VariablesMap | null
  onRefreshAccounts: () => Promise<void>
  onOpenRelogin: (account: Account) => void
  onOpenAddAccount: () => void
  onTaskStarted: (taskId: string) => void
  onToast: (msg: string, tone?: "ok" | "warn" | "danger") => void
}

function Avatar({ name, url }: { name: string; url: string }) {
  const [failed, setFailed] = useState(false)
  if (url && !failed) {
    return (
      <img
        src={url}
        alt=""
        width={44}
        height={44}
        className="avatar"
        onError={() => setFailed(true)}
      />
    )
  }
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0
  const tone = Math.abs(hash) % 5
  return (
    <div className={`avatar avatar-tone-${tone}`} aria-hidden="true">
      {initialChar(name)}
    </div>
  )
}

export function ConversationsView({
  accounts,
  activeAccount,
  templates,
  variables,
  onRefreshAccounts,
  onOpenRelogin,
  onOpenAddAccount,
  onTaskStarted,
  onToast,
}: ConversationsViewProps) {
  const [items, setItems] = useState<Conversation[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [kind, setKind] = useState<"" | "friend" | "group">("")
  const [selectedFilter, setSelectedFilter] = useState<"" | "true" | "false">("")
  const [searchInput, setSearchInput] = useState("")
  const [searchQuery, setSearchQuery] = useState("")

  const [loading, setLoading] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [partialNotice, setPartialNotice] = useState(false)
  const [error, setError] = useState("")

  // Cross-page selected convIds state (hydrated from server when account changes)
  const [savedSelectedIds, setSavedSelectedIds] = useState<Set<string>>(new Set())
  const [draftSelectedIds, setDraftSelectedIds] = useState<Set<string>>(new Set())
  const [hydratingSelection, setHydratingSelection] = useState(false)
  const [savingTargets, setSavingTargets] = useState(false)
  const [confirmSaveModal, setConfirmSaveModal] = useState(false)

  // Subset spark confirmation modal
  const [confirmSubsetSpark, setConfirmSubsetSpark] = useState(false)
  const [runningSubset, setRunningSubset] = useState(false)

  // Single-row edit modal
  const [editingChat, setEditingChat] = useState<Conversation | null>(null)
  const [editSelected, setEditSelected] = useState(false)
  const [editRemark, setEditRemark] = useState("")
  const [editTemplate, setEditTemplate] = useState("")
  const [editPreview, setEditPreview] = useState<PreviewResult|null>(null)
  const [savingEdit, setSavingEdit] = useState(false)
  const [previewingEdit, setPreviewingEdit] = useState(false)

  const pageSize = 50
  const accountId = activeAccount?.id ?? null

  // Debounce search input
  useEffect(() => {
    const t = window.setTimeout(() => {
      setSearchQuery(searchInput.trim())
      setPage(1)
    }, 260)
    return () => window.clearTimeout(t)
  }, [searchInput])

  // Hydrate full cross-page selection whenever account changes
  const hydrateSelection = useCallback(async (accId: string) => {
    setHydratingSelection(true)
    try {
      const ids = await api.fetchAllSelectedConvIds(accId)
      const s = new Set(ids)
      setSavedSelectedIds(s)
      setDraftSelectedIds(new Set(s))
    } catch {
      // Errors surfaced by main list load
    } finally {
      setHydratingSelection(false)
    }
  }, [])

  const loadConversations = useCallback(async () => {
    if (!accountId) return
    setLoading(true)
    setError("")
    try {
      const res = await api.conversations(accountId, {
        page,
        size: pageSize,
        kind,
        selected: selectedFilter,
        search: searchQuery,
      })
      setItems(res.items)
      setTotal(res.total)
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载会话列表失败")
    } finally {
      setLoading(false)
    }
  }, [accountId, page, kind, selectedFilter, searchQuery])

  useEffect(() => {
    setPage(1)
    setPartialNotice(false)
    if (accountId) {
      void hydrateSelection(accountId)
    } else {
      setSavedSelectedIds(new Set())
      setDraftSelectedIds(new Set())
      setItems([])
      setTotal(0)
    }
  }, [accountId, hydrateSelection])

  useEffect(() => {
    void loadConversations()
  }, [loadConversations])

  const hasUnsavedSelection = useMemo(() => {
    if (savedSelectedIds.size !== draftSelectedIds.size) return true
    for (const id of draftSelectedIds) {
      if (!savedSelectedIds.has(id)) return true
    }
    return false
  }, [savedSelectedIds, draftSelectedIds])

  const isAfterScheduleTime =
    !!activeAccount &&
    activeAccount.enabled &&
    !activeAccount.paused &&
    currentBjHHmm() >= activeAccount.time

  function toggleDraft(convId: string) {
    setDraftSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(convId)) next.delete(convId)
      else next.add(convId)
      return next
    })
  }

  function selectAllCurrentPage() {
    setDraftSelectedIds(prev => {
      const next = new Set(prev)
      for (const item of items) next.add(item.convId)
      return next
    })
  }

  function deselectAllCurrentPage() {
    setDraftSelectedIds(prev => {
      const next = new Set(prev)
      for (const item of items) next.delete(item.convId)
      return next
    })
  }

  async function handleSync() {
    if (!accountId || syncing) return
    setSyncing(true)
    setError("")
    try {
      const res = await api.syncConversations(accountId)
      setPartialNotice(res.partial)
      await Promise.all([loadConversations(), hydrateSelection(accountId), onRefreshAccounts()])
      onToast(
        res.partial
          ? `同步完成（获取 ${res.count} 条，结果不完整，已保留旧数据）`
          : `同步完成，共更新 ${res.count} 条会话`,
        res.partial ? "warn" : "ok",
      )
    } catch (err) {
      await onRefreshAccounts()
      const msg = err instanceof Error ? err.message : "同步会话失败"
      setError(msg)
      onToast(msg, "danger")
    } finally {
      setSyncing(false)
    }
  }

  async function commitTargets() {
    if (!accountId || savingTargets) return
    setSavingTargets(true)
    try {
      const list = Array.from(draftSelectedIds)
      const res = await api.replaceTargets(accountId, list)
      setSavedSelectedIds(new Set(list))
      setConfirmSaveModal(false)
      await Promise.all([loadConversations(), onRefreshAccounts()])
      onToast(`已保存勾选列表，共 ${res.count} 个续火目标`, "ok")
    } catch (err) {
      onToast(err instanceof Error ? err.message : "保存勾选失败", "danger")
    } finally {
      setSavingTargets(false)
    }
  }

  function handleSaveTargetsClick() {
    // Warn before saving if first-time selection or if today's schedule time has already passed
    if (draftSelectedIds.size > 0 && (savedSelectedIds.size === 0 || isAfterScheduleTime)) {
      setConfirmSaveModal(true)
    } else {
      void commitTargets()
    }
  }

  function openSingleEdit(chat: Conversation) {
    setEditingChat(chat)
    setEditSelected(draftSelectedIds.has(chat.convId))
    setEditRemark(chat.remark)
    setEditTemplate(chat.template)
    setEditPreview(null)
  }

  async function handleSaveSingleEdit(ev: React.FormEvent) {
    ev.preventDefault()
    if (!accountId || !editingChat || savingEdit) return
    if (editRemark.length > 64) {
      onToast("备注不能超过 64 个字符", "warn")
      return
    }
    if (editTemplate.length > 2000) {
      onToast("会话文案模板不能超过 2000 个字符", "warn")
      return
    }
    setSavingEdit(true)
    try {
      await api.editConversation(accountId, editingChat.convId, {
        selected: editSelected,
        remark: editRemark,
        template: editTemplate,
      })
      setSavedSelectedIds(prev => {
        const next = new Set(prev)
        if (editSelected) next.add(editingChat.convId)
        else next.delete(editingChat.convId)
        return next
      })
      setDraftSelectedIds(prev => {
        const next = new Set(prev)
        if (editSelected) next.add(editingChat.convId)
        else next.delete(editingChat.convId)
        return next
      })
      setEditingChat(null)
      await Promise.all([loadConversations(), onRefreshAccounts()])
      onToast("会话设置已更新", "ok")
    } catch (err) {
      onToast(err instanceof Error ? err.message : "保存会话设置失败", "danger")
    } finally {
      setSavingEdit(false)
    }
  }

  async function handlePreviewSingleEdit() {
    if (!activeAccount || !editingChat || previewingEdit) return
    setPreviewingEdit(true)
    try {
      const res = await api.previewTemplate({
        template: editTemplate || activeAccount.template,
        account: activeAccount.name,
        friend: editRemark.trim() || editingChat.name,
      })
      setEditPreview(res)
    } catch (err) {
      onToast(err instanceof Error ? err.message : "预览失败", "danger")
    } finally {
      setPreviewingEdit(false)
    }
  }

  // Subset of currently saved selected IDs visible on the current page
  const pageSavedSelectedIds = useMemo(
    () => items.filter(i => savedSelectedIds.has(i.convId)).map(i => i.convId),
    [items, savedSelectedIds],
  )

  async function handleRunSubsetSpark() {
    if (!accountId || pageSavedSelectedIds.length === 0 || runningSubset) return
    setRunningSubset(true)
    try {
      const job = await api.runSpark({
        accountId,
        convIds: pageSavedSelectedIds,
      })
      setConfirmSubsetSpark(false)
      onToast(`已对当前页 ${pageSavedSelectedIds.length} 个已保存目标发起续火`, "ok")
      onTaskStarted(job.id)
    } catch (err) {
      onToast(err instanceof Error ? err.message : "发起续火失败", "danger")
    } finally {
      setRunningSubset(false)
    }
  }

  if (accounts.length === 0 || !activeAccount) {
    return (
      <div className="empty-state">
        <p className="empty-title">请先绑定抖音账号</p>
        <p className="empty-desc">绑定账号后即可同步该账号的好友与群聊列表并勾选续火目标。</p>
        <button type="button" className="btn btn-primary" onClick={onOpenAddAccount}>
          <QrIcon size={16} />
          扫码添加账号
        </button>
      </div>
    )
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  return (
    <div className="list-stack" style={{ gap: 16 }}>
      <div className="page-head">
        <div>
          <h1 className="page-title">好友与群聊选择</h1>
          <p className="page-desc">
            当前账号：{activeAccount.name}（UID <span className="mono">{activeAccount.uid}</span>）·
            群聊需主动勾选才会发送
          </p>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {pageSavedSelectedIds.length > 0 && !hasUnsavedSelection ? (
            <button
              type="button"
              className="btn"
              onClick={() => setConfirmSubsetSpark(true)}
            >
              <FlameIcon size={16} />
              续火本页已选 ({pageSavedSelectedIds.length})
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-primary"
            disabled={syncing}
            onClick={() => void handleSync()}
          >
            <SyncIcon size={16} />
            {syncing ? "正在同步会话（可能需数分钟）..." : "同步好友与群聊"}
          </button>
        </div>
      </div>

      {activeAccount.login === "expired" ? (
        <div className="banner banner-danger" role="alert">
          <span>当前账号登录已失效，无法同步最新会话或执行续火，请先重新登录。</span>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => onOpenRelogin(activeAccount)}
          >
            重新登录
          </button>
        </div>
      ) : null}

      {syncing ? (
        <div className="banner banner-info">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span className="spinner" />
            <span>
              正在从抖音同步好友与最近会话，最多读取 500 条最近会话和 50 页好友，请耐心等待不要关闭页面。
            </span>
          </div>
        </div>
      ) : null}

      {partialNotice ? (
        <div className="banner banner-warn">
          <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
            <AlertIcon size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              这次同步没拉全（partial=true），受接口范围或网络波动影响，之前缓存的列表和勾选项都还留着。
            </span>
          </div>
        </div>
      ) : null}

      {isAfterScheduleTime ? (
        <div className="banner banner-info">
          <span>
            提示：当前北京时间已过本账号定时时间（{activeAccount.time}
            ），若今日尚未触发定时，勾选并保存目标后下一轮定时检查可能立即发送。
          </span>
        </div>
      ) : null}

      <section className="card">
        <div className="conv-toolbar">
          <div className="search-wrap">
            <SearchIcon size={16} className="search-icon" />
            <input
              type="search"
              aria-label="搜索昵称、备注或会话 ID"
              className="input search-input"
              placeholder="搜索好友昵称、备注或会话 ID (convId)"
              value={searchInput}
              onChange={ev => setSearchInput(ev.target.value)}
            />
          </div>

          <select
            aria-label="筛选会话类型"
            className="select"
            style={{ width: "auto", minWidth: 120 }}
            value={kind}
            onChange={ev => {
              setKind(ev.target.value as "" | "friend" | "group")
              setPage(1)
            }}
          >
            <option value="">全部类型</option>
            <option value="friend">仅好友</option>
            <option value="group">仅群聊</option>
          </select>

          <select
            aria-label="筛选勾选状态"
            className="select"
            style={{ width: "auto", minWidth: 120 }}
            value={selectedFilter}
            onChange={ev => {
              setSelectedFilter(ev.target.value as "" | "true" | "false")
              setPage(1)
            }}
          >
            <option value="">全部状态</option>
            <option value="true">仅已勾选</option>
            <option value="false">仅未勾选</option>
          </select>
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            marginBottom: 12,
            fontSize: 13,
            color: "var(--ink-secondary)",
          }}
        >
          <span className="tabular">
            共 {total} 条会话 · 跨页累计已选{" "}
            <strong style={{ color: "var(--ink)" }}>
              {hydratingSelection ? "加载中..." : draftSelectedIds.size}
            </strong>{" "}
            个目标
          </span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={items.length === 0}
              onClick={selectAllCurrentPage}
            >
              全选本页
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={items.length === 0}
              onClick={deselectAllCurrentPage}
            >
              取消本页
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={draftSelectedIds.size === 0}
              onClick={() => setDraftSelectedIds(new Set())}
            >
              清空全部已选
            </button>
          </div>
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
              <span>正在加载缓存会话...</span>
            </div>
          </div>
        ) : items.length === 0 ? (
          <div className="empty-state">
            <p className="empty-title">
              {searchQuery || kind || selectedFilter ? "没有匹配的会话" : "暂无缓存会话"}
            </p>
            <p className="empty-desc">
              {searchQuery || kind || selectedFilter
                ? "请尝试清空搜索词或切换筛选条件。"
                : "点击「同步好友与群聊」从抖音拉取好友和群聊列表。"}
            </p>
            {!searchQuery && !kind && !selectedFilter ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={syncing}
                onClick={() => void handleSync()}
              >
                <SyncIcon size={16} />
                立即同步会话
              </button>
            ) : null}
          </div>
        ) : (
          <div className="list-stack" style={{ gap: 8 }}>
            {items.map(chat => {
              const checked = draftSelectedIds.has(chat.convId)
              const displayName = chat.remark || chat.name
              const todayMeta = chat.today ? resultStatusMeta(chat.today) : null
              return (
                <div
                  key={chat.convId}
                  className={`conv-row${checked ? " conv-row-selected" : ""}`}
                >
                  <label
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      minWidth: 32,
                      minHeight: 44,
                    }}
                  >
                    <input
                      type="checkbox"
                      aria-label={`选择会话 ${displayName}`}
                      checked={checked}
                      onChange={() => toggleDraft(chat.convId)}
                      style={{ width: 18, height: 18, accentColor: "var(--accent)" }}
                    />
                  </label>

                  <Avatar name={displayName} url={chat.avatar} />

                  <div className="conv-main">
                    <div className="conv-name-row">
                      <span className="conv-name">{displayName}</span>
                      {chat.remark && chat.remark !== chat.name ? (
                        <span className="field-hint">({chat.name})</span>
                      ) : null}
                      {chat.kind === "group" ? (
                        <span className="badge badge-muted">
                          <GroupIcon size={12} />
                          群聊
                        </span>
                      ) : (
                        <span className="badge badge-muted">好友</span>
                      )}
                      {chat.template ? <span className="badge badge-info">专属文案</span> : null}
                      {todayMeta ? (
                        <span className={`badge badge-${todayMeta.tone}`}>
                          今日：{todayMeta.label}
                        </span>
                      ) : null}
                    </div>
                    <div className="conv-meta">
                      <span className="mono">convId: {chat.convId}</span>
                      <span className="tabular">
                        最近消息：{formatUnixSeconds(chat.lastMessage)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => openSingleEdit(chat)}
                  >
                    备注与文案
                  </button>
                </div>
              )
            })}
          </div>
        )}

        {total > pageSize ? (
          <div className="pagination">
            <span className="tabular">
              第 {page} / {totalPages} 页 · 共 {total} 条会话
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

      {hasUnsavedSelection ? (
        <div className="sticky-save-bar" role="region" aria-label="保存勾选目标">
          <div style={{ fontSize: 14 }}>
            已修改续火目标：跨页共勾选{" "}
            <strong className="tabular" style={{ color: "var(--accent)" }}>
              {draftSelectedIds.size}
            </strong>{" "}
            个会话（原保存 {savedSelectedIds.size} 个）
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={savingTargets}
              onClick={() => setDraftSelectedIds(new Set(savedSelectedIds))}
            >
              撤销更改
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={savingTargets || hydratingSelection}
              onClick={handleSaveTargetsClick}
            >
              {savingTargets ? "正在保存..." : "保存勾选列表"}
            </button>
          </div>
        </div>
      ) : null}

      {/* Confirm Save Modal (First selection or past schedule time warning) */}
      <Modal
        open={confirmSaveModal}
        title="保存前确认"
        onClose={() => !savingTargets && setConfirmSaveModal(false)}
        footer={
          <>
            <button
              type="button"
              className="btn"
              disabled={savingTargets}
              onClick={() => setConfirmSaveModal(false)}
            >
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={savingTargets}
              onClick={() => void commitTargets()}
            >
              {savingTargets ? "保存中..." : "确认保存目标"}
            </button>
          </>
        }
      >
        <div className="list-stack" style={{ gap: 10 }}>
          <p style={{ margin: 0 }}>
            即将为账号「{activeAccount.name}」保存共 <strong>{draftSelectedIds.size}</strong>{" "}
            个续火目标（跨页全量替换）。
          </p>
          <div className="banner banner-warn">
            <span>
              {isAfterScheduleTime
                ? `当前已超过本账号设定的定时时间（${activeAccount.time}），保存后下一轮定时检查可能会立即向已勾选会话发送续火消息。`
                : `保存后，若当前时间已超过账号定时时间（${activeAccount.time}），下一轮定时检查可能立即触发发送。`}
            </span>
          </div>
        </div>
      </Modal>

      {/* Confirm Subset Spark Modal */}
      <Modal
        open={confirmSubsetSpark}
        title="确认对本页已选目标执行续火"
        onClose={() => !runningSubset && setConfirmSubsetSpark(false)}
        footer={
          <>
            <button
              type="button"
              className="btn"
              disabled={runningSubset}
              onClick={() => setConfirmSubsetSpark(false)}
            >
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={runningSubset}
              onClick={() => void handleRunSubsetSpark()}
            >
              <FlameIcon size={16} />
              {runningSubset ? "提交中..." : "确认发送"}
            </button>
          </>
        }
      >
        <p style={{ margin: 0 }}>
          即将仅对账号「{activeAccount.name}」当前页中已保存勾选的{" "}
          <strong>{pageSavedSelectedIds.length}</strong> 个会话发起续火。发送成功仅表示消息已获回执确认，火花点亮以抖音为准。
        </p>
      </Modal>

      {/* Single Conversation Editor Modal */}
      <Modal
        open={editingChat !== null}
        title={editingChat ? `设置会话 · ${editingChat.remark || editingChat.name}` : "设置会话"}
        onClose={() => !savingEdit && setEditingChat(null)}
      >
        {editingChat ? (
          <form className="list-stack" style={{ gap: 14 }} onSubmit={handleSaveSingleEdit}>
            <div className="field-hint">
              原名：{editingChat.name} · 类型：{editingChat.kind === "group" ? "群聊" : "好友"} ·{" "}
              <span className="mono">{editingChat.convId}</span>
            </div>

            <div className="switch-row">
              <button
                type="button"
                role="switch"
                aria-checked={editSelected}
                aria-label="是否勾选该会话参与续火"
                className="switch-track"
                onClick={() => setEditSelected(v => !v)}
              >
                <span className="switch-thumb" />
              </button>
              <span style={{ fontSize: 14 }}>
                {editSelected ? "已勾选参与每日续火" : "未勾选（不发送）"}
              </span>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="chat-remark">
                自定义备注（用于显示与 {"{{friend}}"} 变量）
                <span className="field-hint tabular">{editRemark.length}/64</span>
              </label>
              <input
                id="chat-remark"
                className="input"
                type="text"
                maxLength={64}
                placeholder="留空则使用抖音原昵称"
                value={editRemark}
                onChange={ev => setEditRemark(ev.target.value)}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="chat-template">
                会话专属文案模板
                <span className="field-hint tabular">{editTemplate.length}/2000</span>
              </label>
              <ImageEditor key={editingChat.convId} id="chat-template" value={editTemplate} onChange={v=>{setEditTemplate(v);setEditPreview(null)}} placeholder="可输入文字、变量或只插入图片" />
            </div>

            {variables ? (
              <div className="chip-row">
                {Object.entries(variables).map(([key, desc]) => (
                  <button
                    key={key}
                    type="button"
                    className="var-chip"
                    onClick={() => setEditTemplate(prev => `${prev}{{${key}}}`)}
                  >
                    <span className="mono">{`{{${key}}}`}</span>
                    <span>{desc}</span>
                  </button>
                ))}
              </div>
            ) : null}

            {templates.length > 0 ? (
              <select
                aria-label="从模板库复制到当前会话"
                className="select"
                value=""
                onChange={ev => {
                  const chosen = templates.find(t => t.id === ev.target.value)
                  if (chosen) setEditTemplate(chosen.template)
                }}
              >
                <option value="">从个人模板库复制文案内容...</option>
                {templates.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            ) : null}

            {editPreview ? (
              <div className="field">
                <span className="field-label">渲染预览</span>
                <MessagePreview result={editPreview} />
              </div>
            ) : null}

            <div className="modal-foot" style={{ marginTop: 4 }}>
              <button
                type="button"
                className="btn"
                disabled={previewingEdit}
                onClick={() => void handlePreviewSingleEdit()}
              >
                {previewingEdit ? "预览中..." : "预览效果"}
              </button>
              <button
                type="button"
                className="btn"
                disabled={savingEdit}
                onClick={() => setEditingChat(null)}
              >
                取消
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingEdit}>
                {savingEdit ? "保存中..." : "保存会话设置"}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  )
}
