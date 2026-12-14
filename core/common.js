import { randomBytes, randomUUID } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
export const root = fileURLToPath(new URL("../", import.meta.url))
export const version = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version
export const id = randomUUID
export class Problem extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}
export function check(ok, message = "参数不正确", status = 400) {
  if (!ok) throw new Problem(message, status)
  return ok
}
export function found(value) {
  check(value, "找不到记录", 404)
  return value
}
export function text(s, max = 2000, empty = false) {
  check(typeof s === "string" && s.length <= max && (empty || s.trim()))
  return s.trim()
}
export function flag(b) {
  check(typeof b === "boolean")
  return +b
}
export function time(t) {
  check(typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t), "时间应为 HH:mm")
  return t
}
export function bj(ms = Date.now()) {
  return new Date(ms + 28800000).toISOString().slice(0, 16)
}
export function day(ms) {
  return bj(ms).slice(0, 10)
}
export function page(rows, q = {}) {
  const page = Number(q.page ?? 1),
    size = Number(q.size ?? 20)
  check(
    Number.isSafeInteger(page) && page >= 1 && Number.isInteger(size) && size > 0 && size <= 200,
  )
  return { page, size, total: rows.length, items: rows.slice((page - 1) * size, page * size) }
}
export function errorText(e) {
  return e instanceof Problem ? e.message : "服务异常，请稍后重试"
}

const FEEDBACK_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
export function makeFeedbackCode(dayStr = day()) {
  const mmdd = String(dayStr || "").replace(/-/g, "").slice(4, 8) || "0000"
  const bytes = randomBytes(6)
  let suffix = ""
  for (let i = 0; i < 6; i++) suffix += FEEDBACK_ALPHABET[bytes[i] % FEEDBACK_ALPHABET.length]
  return `SPK-${mmdd}-${suffix}`
}

const RE_SENSITIVE_KV =
  /\b(cookie|token|ticket|sessionid|authorization|passport_csrf_token|secret|password|ttwid|odin_tt)\s*[=:]\s*[^\s,;'"&]+/gi
const RE_VERIFY_CODE = /(验证码|verify[_\s-]?code|sms[_\s-]?code)\s*[=:：]?\s*\d{4,10}/gi
const RE_LONG_SECRET = /[A-Za-z0-9+/=_-]{28,}/g
const RE_URL = /https?:\/\/\S+/gi

function cleanCode(value) {
  if (value === undefined || value === null || value === "") return ""
  const s = String(value).trim()
  if (!s || s === "0") return ""
  return /^-?\d{1,20}$/.test(s) ? s : ""
}

export function sanitizeDetail(value) {
  if (typeof value !== "string") return ""
  const s = value
    .replace(/[\r\n\t]+/g, " ")
    .replace(RE_URL, "[REDACTED]")
    .replace(RE_SENSITIVE_KV, "$1=[REDACTED]")
    .replace(RE_VERIFY_CODE, "$1=[REDACTED]")
    .replace(RE_LONG_SECRET, "[REDACTED]")
    .trim()
  return Array.from(s).slice(0, 120).join("").trim()
}

export function sanitizeDiag(raw) {
  if (!raw || typeof raw !== "object") {
    return { httpStatus: null, bizCode: "", checkCode: "", detail: "" }
  }
  const n = Number(raw.httpStatus)
  const httpStatus = Number.isInteger(n) && n >= 100 && n <= 599 ? n : null
  return {
    httpStatus,
    bizCode: cleanCode(raw.bizCode),
    checkCode: cleanCode(raw.checkCode),
    detail: sanitizeDetail(raw.detail),
  }
}
