import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { isInstallingJumpbyte } from '../bridge/installer.mjs'

const executable = fileURLToPath(new URL('../artifacts/' + (process.platform === 'win32' ? 'jumpbyte.exe' : 'jumpbyte'), import.meta.url))
const workers = new Map()
const ATTRIBUTE_FIELDS = new Set(['path', 'domain', 'expires', 'max-age', 'secure', 'httponly', 'samesite'])

export function toCookieHeader(cookies) {
  if (!Array.isArray(cookies)) return ''
  const pairs = []
  for (const cookie of cookies) {
    if (!cookie || typeof cookie !== 'object') continue
    const name = typeof cookie.name === 'string' ? cookie.name.trim() : ''
    if (!name || ATTRIBUTE_FIELDS.has(name.toLowerCase())) continue
    const value = cookie.value == null ? '' : String(cookie.value)
    pairs.push(`${name}=${value}`)
  }
  return pairs.join('; ')
}

/**
 * "a=1; b=2" 请求头串 → Cookie-Editor 形状数组（登录成功后回填网页与落库）。
 * 值里可能含 "="（如 base64），故只按第一个 "=" 切分。
 */
export function toCookieArray(header, { domain = '.douyin.com' } = {}) {
  if (typeof header !== 'string' || !header.trim()) return []
  const cookies = []
  const seen = new Set()
  for (const part of header.split(/[;\n]/)) {
    const item = part.trim()
    if (!item) continue
    const eq = item.indexOf('=')
    if (eq <= 0) continue
    const name = item.slice(0, eq).trim()
    if (!name || ATTRIBUTE_FIELDS.has(name.toLowerCase()) || seen.has(name)) continue
    seen.add(name)
    cookies.push({
      domain,
      hostOnly: false,
      httpOnly: false,
      name,
      path: '/',
      sameSite: 'no_restriction',
      secure: true,
      session: true,
      value: item.slice(eq + 1).trim(),
    })
  }
  return cookies
}

export function formatError(error) {
  return error?.message || String(error)
}

function startWorker(key) {
  if (isInstallingJumpbyte()) throw new Error('JumpByte 正在安装，请完成后再试')
  closeBot(key)
  const child = spawn(executable, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
  let pending
  let stopped = false
  function close(error = new Error('JumpByte 连接已关闭')) {
    if (stopped) return
    stopped = true
    workers.delete(key)
    child.kill()
    pending?.reject(error)
    clearTimeout(pending?.timer)
    pending = undefined
  }
  workers.set(key, close)
  child.on('error', error => close(new Error(error.code === 'ENOENT'
    ? '缺少 JumpByte，请主人发送 #抖音安装依赖 安装预编译版'
    : '启动 JumpByte 失败，' + error.message)))
  child.stdin.on('error', () => close())
  child.on('close', () => close())
  const write = data => child.stdin.write(JSON.stringify(data) + '\n')
  createInterface({ input: child.stdout }).on('line', line => {
    if (!pending) return
    try {
      const data = JSON.parse(line)
      if (data.event) return pending.onEvent(data, write)
      clearTimeout(pending.timer)
      if (data.error) pending.reject(new Error(data.error))
      else pending.resolve(data.result)
      pending = undefined
    } catch {
      close(new Error('JumpByte 返回数据无效'))
    }
  })
  return function request(action, params = {}, onEvent) {
    return new Promise((resolve, reject) => {
      if (stopped) return reject(new Error('JumpByte 连接已关闭'))
      if (pending) return reject(new Error('JumpByte 正在处理上一条请求'))
      const timeout = action === 'login' ? 240000 : action === 'list' || action === 'upload' ? 180000 : 60000
      const timer = setTimeout(() => close(new Error('JumpByte 请求超时，' + action)), timeout)
      pending = { resolve, reject, timer, onEvent }
      write({ action, ...params })
    })
  }
}

export function loginWithQr(token, onEvent) {
  return startWorker('scan:' + token)('login', {}, onEvent)
}

export function closeBot(key) {
  workers.get(key)?.()
}

export function closeAllBots() {
  for (const close of workers.values()) close()
}

export function hasActiveBots() {
  return workers.size > 0
}

export async function getBot(account, { persistUid, persistDevice } = {}) {
  const key = account.id ?? account.name
  const request = startWorker(key)
  try {
    const { uid, deviceId } = await request('open', {
      cookie: toCookieHeader(account.cookies),
      uid: account.douyinUid,
      deviceId: account.douyinDevice?.deviceId,
    })
    if (!account.douyinUid) await persistUid?.(uid)
    if (!account.douyinDevice) await persistDevice?.({ deviceId })
    return {
      async list() {
        const rows = await request('list', {}, event => {
          if (event.event === 'warning') {
            this.warning = event.message
            globalThis.logger?.warn?.('[抖音续火] ' + event.message)
          }
        })
        return normalizeChats(rows)
      },
      upload: bytes => request('upload', { data: bytes.toString('base64') }),
      send: (chatId, body) => request(body.type, { chatId, text: body.text, image: body.image }),
    }
  } catch (error) {
    closeBot(key)
    throw error
  }
}

export function normalizeChats(rows) {
  return rows.map(row => ({
    name: row.Remark?.trim() || row.Name?.trim() || row.UID || row.ID,
    nickname: row.Name?.trim(),
    chatId: row.ID,
    type: row.Group ? 'group' : 'friend',
    hasHistory: row.History,
  }))
}

export async function buildChatIndex(bot) {
  const index = new Map()
  const ambiguous = new Set()
  for (const chat of await bot.list()) {
    addName(index, ambiguous, chat.name, chat.chatId)
    addName(index, ambiguous, chat.nickname, chat.chatId)
    addName(index, ambiguous, chat.chatId, chat.chatId)
  }
  return { index, ambiguous }
}

function addName(index, ambiguous, name, chatId) {
  const key = typeof name === 'string' ? name.trim() : ''
  if (!key || !chatId) return
  if (index.has(key) && index.get(key) !== chatId) {
    ambiguous.add(key)
    return
  }
  index.set(key, chatId)
}
