import { useEffect, useRef, useState } from "react"
import { api, ApiError } from "../api"
import type { PreviewResult } from "../types"

const tag = /{{image:([a-f0-9-]{36})}}/g
const sparkEmojiTag = "{{spark_emoji}}"
const maxImageBytes = 5 * 1024 * 1024
function readFile(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(",")[1])
    reader.onerror = () => reject(new Error("读取图片失败"))
    reader.readAsDataURL(file)
  })
}

async function importImage(link: string) {
  try {
    return await api.importImage(link)
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 422) throw error
  }
  // Try CORS-enabled sources from the browser.
  let res
  try {
    res = await fetch(link, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      signal: AbortSignal.timeout(12_000),
    })
  } catch {
    throw new Error("服务器和浏览器都无法读取图链，请检查直链或下载图片后上传")
  }
  if (res.status !== 200 || !res.body) {
    await res.body?.cancel()
    throw new Error(`图源返回 HTTP ${res.status}，请检查链接是否仍然有效`)
  }
  const reader = res.body.getReader()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let length = 0
  try {
    if (Number(res.headers.get("content-length")) > maxImageBytes) {
      throw new Error("单张图片不能超过 5 MiB")
    }
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.length
      if (length > maxImageBytes) throw new Error("单张图片不能超过 5 MiB")
      chunks.push(Uint8Array.from(value))
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
  return api.uploadImage(await readFile(new Blob(chunks)))
}
function Photo({ id }: { id: string }) {
  const [url, setUrl] = useState("")
  useEffect(() => {
    let valid = true
    api
      .image(id)
      .then(r => {
        if (valid) setUrl(r.dataUrl)
      })
      .catch(() => {
        if (valid) setUrl("error")
      })
    return () => {
      valid = false
    }
  }, [id])
  if (!url || url === "error")
    return <span className="field-hint">{url ? "图片不可用" : "加载中…"}</span>
  return <img src={url} alt="续火图片" className="spark-image" />
}
export function MessagePreview({ result }: { result: PreviewResult }) {
  return (
    <div className="preview-box">
      {result.parts?.map((p, i) =>
        p.type === "image" ? (
          <Photo key={i + p.value} id={p.value} />
        ) : (
          <div key={i}>{p.type === "sparkEmoji" ? "[续火花]" : p.value}</div>
        ),
      ) ?? result.text}
    </div>
  )
}
type Props = { id: string; value: string; onChange: (s: string) => void; placeholder: string }
export function ImageEditor({ id, value, onChange, placeholder }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const [busy, setBusy] = useState(false)
  const [showLink, setShowLink] = useState(false)
  const [link, setLink] = useState("")
  const [error, setError] = useState("")
  const [library, setLibrary] = useState<{ id: string }[] | null>(null)
  const [page, setPage] = useState(0)
  const photos = [...value.matchAll(tag)]
  const unique = [...new Set(photos.map(m => m[1]))]
  const visible = value.replace(tag, (_, key) => `[图片${unique.indexOf(key) + 1}]`)
  const latest = useRef({ value, onChange })
  latest.current = { value, onChange }
  const expand = (raw: string) =>
    raw.replace(/\[图片(\d+)\]/g, (match, n) =>
      unique[Number(n) - 1] ? `{{image:${unique[Number(n) - 1]}}}` : match,
    )
  function insert(key: string) {
    const marker = `{{image:${key}}}`
    insertMarker(marker)
  }
  function insertMarker(marker: string) {
    if (!area.current) return
    const current = latest.current.value
    if (marker === sparkEmojiTag && current.includes(marker)) return
    if (marker !== sparkEmojiTag && [...current.matchAll(tag)].length >= 10) {
      setError("每份模板最多 10 张图片，含图片标记不超过 2000 字符")
      return
    }
    if (current.length + marker.length > 2000) {
      setError("模板含图片和表情标记不能超过 2000 字符")
      return
    }
    // Insert at the selected cursor position.
    let pos = current.length
    if (value === current && area.current.dataset.touched) {
      const end = area.current.selectionEnd
      const prefix = visible.slice(0, end)
      if (!/\[图片?\d*$/.test(prefix) && !prefix.endsWith("[")) pos = expand(prefix).length
    }
    latest.current.onChange(current.slice(0, pos) + marker + current.slice(pos))
    delete area.current.dataset.touched
    setError("")
    setLibrary(null)
  }
  async function addImage(load: () => Promise<{ id: string }>) {
    setBusy(true)
    setError("")
    try {
      const r = await load()
      insert(r.id)
      setShowLink(false)
      setLink("")
    } catch (e) {
      setError(e instanceof Error ? e.message : "上传失败")
    } finally {
      setBusy(false)
    }
  }
  function upload(file: File) {
    if (file.size > maxImageBytes) {
      setError("单张图片不能超过 5 MiB")
      return
    }
    return addImage(async () => api.uploadImage(await readFile(file)))
  }
  async function toggleLibrary() {
    if (library) {
      setLibrary(null)
      return
    }
    try {
      setPage(0)
      setLibrary(await api.images())
      setError("")
    } catch {
      setError("无法加载图片库")
    }
  }
  async function remove(key: string) {
    if (!window.confirm("从个人图片库删除这张未使用的图片？")) return
    try {
      await api.removeImage(key)
      setLibrary(prev => prev?.filter(p => p.id !== key) ?? null)
      setPage(0)
      setError("")
    } catch (e) {
      setError(e instanceof Error ? e.message : "删除失败")
    }
  }
  return (
    <>
      <textarea
        ref={area}
        id={id}
        className="textarea"
        maxLength={2000}
        placeholder={placeholder}
        value={visible}
        onSelect={e => {
          e.currentTarget.dataset.touched = "1"
        }}
        onChange={e => {
          const next = expand(e.target.value)
          if (next.length <= 2000) onChange(next)
        }}
      />
      {photos.length > 0 && (
        <div className="spark-gallery">
          {photos.map((m, i) => (
            <div className="spark-thumb" key={m[1] + i}>
              <Photo id={m[1]} />
              <button
                type="button"
                onClick={() =>
                  onChange(value.slice(0, m.index) + value.slice(m.index! + m[0].length))
                }
              >
                移除图片{unique.indexOf(m[1]) + 1}
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="chip-row">
        <button
          type="button"
          className="btn btn-sm"
          disabled={busy || value.includes(sparkEmojiTag)}
          onClick={() => insertMarker(sparkEmojiTag)}
        >
          插入续火花
        </button>
        <input
          type="file"
          hidden
          ref={input}
          accept="image/jpeg,image/png,image/gif"
          onChange={ev => {
            const file = ev.target.files?.[0]
            ev.target.value = ""
            if (file) void upload(file)
          }}
        />
        <button
          className="btn btn-sm"
          type="button"
          disabled={busy || photos.length >= 10}
          onClick={() => input.current?.click()}
        >
          {busy ? "上传中…" : "插入图片"}
        </button>
        <button
          className="btn btn-sm"
          type="button"
          disabled={busy || photos.length >= 10}
          onClick={() => setShowLink(!showLink)}
        >
          {showLink ? "收起图链" : "从链接导入"}
        </button>
        <button
          className="btn btn-sm"
          type="button"
          disabled={busy}
          onClick={() => void toggleLibrary()}
        >
          {library ? "收起图片库" : "我的图片"}
        </button>
        <span className="field-hint">{photos.length}/10 张 · PNG、JPEG、GIF · 每张 ≤ 5 MiB</span>
      </div>
      {showLink && (
        <div className="chip-row">
          <input
            className="input"
            type="text"
            inputMode="url"
            aria-label="HTTPS 图片直链"
            placeholder="粘贴 HTTPS 图片直链"
            maxLength={2048}
            value={link}
            disabled={busy}
            onChange={e => setLink(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter") {
                e.preventDefault()
                if (!busy && link.trim() && photos.length < 10) void addImage(() => importImage(link.trim()))
              }
            }}
          />
          <button
            className="btn btn-sm"
            type="button"
            disabled={busy || !link.trim() || photos.length >= 10}
            onClick={() => void addImage(() => importImage(link.trim()))}
          >
            导入并插入
          </button>
        </div>
      )}
      {library && (
        <div className="spark-gallery">
          {library.length === 0 && (
            <span className="field-hint">暂无图片，点击「插入图片」上传。</span>
          )}
          {library.slice(page * 6, page * 6 + 6).map(p => (
            <div className="spark-thumb" key={p.id}>
              <button type="button" onClick={() => insert(p.id)} aria-label="插入这张图片">
                <Photo id={p.id} />
              </button>
              <button
                type="button"
                disabled={unique.includes(p.id)}
                onClick={() => void remove(p.id)}
              >
                删除
              </button>
            </div>
          ))}
          {page > 0 && (
            <button type="button" className="btn btn-sm" onClick={() => setPage(page - 1)}>
              上一页
            </button>
          )}
          {library.length > (page + 1) * 6 && (
            <button type="button" className="btn btn-sm" onClick={() => setPage(page + 1)}>
              下一页
            </button>
          )}
        </div>
      )}
      {error && (
        <span role="alert" className="field-hint" style={{ color: "var(--danger)" }}>
          {error}
        </span>
      )}
      {photos.length > 0 && (
        <span className="field-hint">文字与图片按位置分条发送。保存配置后生效。</span>
      )}
    </>
  )
}
