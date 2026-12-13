import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { createAdminSession, revokeAdminSessions, handleAdminRequest } from './admin-web.js'
import { getConfig } from './config.js'
import { addAccount, getUserNotificationSettings, listAccounts, setUserEmail, setUserSuccessEmailEnabled, updateAccount } from './database.js'
import { isValidEmail, parseCookies, parseTargetNames, validateTemplate } from './account-setup.js'
import { toCookieArray, getBot, loginWithQr, closeBot, toCookieHeader, formatError } from './douyin.js'
import { SETUP_CSS, MESSAGE_CSS, heroHtml } from './web-theme.js'
import { TEMPLATE_EDITOR_CSS, templateEditorHtml, templateEditorScript } from './template-editor.js'
import { createTemplateSession, revokeTemplateSessions, handleTemplateRequest } from './template-web.js'
import { parseMessageTemplate } from './message-template.js'
import { assertTemplateImages } from './template-images.js'

const mountedRoutePrefix = '/douyin-auto-spark'
const standaloneRoutePrefix = '/douyin-auto-spark'
const sessions = new Map()
const scanSessions = new Map()
const SCAN_RESTART_INTERVAL_MS = 5000
let routesRegistered = false
let webState
let standaloneServer
let standaloneError

export function createSetupLink({ userId, accountId }) {
  registerSetupRoutes()
  purgeExpiredSessions()
  const token = randomBytes(32).toString('hex')
  const config = getConfig()
  const minutes = Number(config.web?.linkExpiresMinutes) || 10
  const session = {
    userId: String(userId),
    accountId: accountId === undefined ? undefined : Number(accountId),
    expiresAt: Date.now() + minutes * 60 * 1000,
    submitting: false,
  }
  sessions.set(token, session)
  const expiryTimer = setTimeout(() => {
    if (sessions.get(token) !== session) return
    sessions.delete(token)
    void closeScanSession(token)
  }, minutes * 60 * 1000)
  expiryTimer.unref?.()
  session.expiryTimer = expiryTimer
  return {
    token,
    expiresMinutes: minutes,
    url: new URL(`${webState.prefix}/setup/${token}`, getBaseUrl(config)).toString(),
  }
}

export function createAdminLink({ userId }) {
  registerSetupRoutes()
  const baseUrl = getBaseUrl(getConfig())
  const result = createAdminSession(userId)
  return { ...result, url: new URL(webState.prefix + '/admin?token=' + result.token, baseUrl).toString() }
}

export function createDefaultTemplateLink({ userId }) {
  registerSetupRoutes()
  const result = createTemplateSession(userId)
  return { ...result, url: new URL(`${webState.prefix}/template/${result.token}`, getBaseUrl(getConfig())).toString() }
}

export function bindSetupMessage(token, event, messageId) {
  const session = sessions.get(token)
  if (!session || messageId === undefined || messageId === null) return false
  const recall = event?.group?.recallMsg?.bind(event.group)
    || event?.friend?.recallMsg?.bind(event.friend)
    || event?.bot?.recallMsg?.bind(event.bot)
  if (!recall) return false
  session.messageId = messageId
  session.recallMessage = recall
  const seconds = Number(getConfig().web?.setupMessageRecallSeconds)
  if (Number.isFinite(seconds) && seconds > 0) {
    const timer = setTimeout(() => { void recallBoundSetupMessage(session) }, seconds * 1000)
    timer.unref?.()
    session.recallTimer = timer
  }
  return true
}

export async function recallSetupMessage(token) {
  const session = sessions.get(token)
  return recallBoundSetupMessage(session)
}

async function recallBoundSetupMessage(session) {
  if (!session?.recallMessage || session.messageRecalled) return false
  session.messageRecalled = true
  clearTimeout(session.recallTimer)
  try {
    await session.recallMessage(session.messageId)
    return true
  } catch (error) {
    session.messageRecalled = false
    logger.warn(`[抖音续火] 撤回网页链接消息失败：${error.message}`)
    return false
  }
}

export function revokeSetupLinks(userId) {
  revokeTemplateSessions(userId)
  revokeAdminSessions(userId)
  for (const [token, session] of sessions) {
    if (session.userId === String(userId)) {
      sessions.delete(token)
      clearTimeout(session.expiryTimer)
      closeScanSession(token)
    }
  }
}

export function registerSetupRoutes() {
  if (routesRegistered) return
  const config = getConfig()
  webState = getWebState(config)
  if (webState.mode === 'mounted') registerMountedRoutes()
  else startStandaloneServer()
  routesRegistered = true
}

function getBaseUrl(config) {
  if (standaloneError) throw new Error(`独立网页服务启动失败：${standaloneError.message}`)
  const fallback = webState.mode === 'mounted'
    ? globalThis.Bot?.url
    : `http://127.0.0.1:${webState.port}`
  const value = String(config.web?.baseUrl || fallback || '').trim()
  if (!value) throw new Error('请先在插件配置中填写 web.baseUrl')
  let url
  try {
    url = new URL(value.endsWith('/') ? value : `${value}/`)
  } catch {
    throw new Error('web.baseUrl 不是有效的网址')
  }
  warnPlainHttp(url)
  return url
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])
let plainHttpWarned = ''

/** 配置页会提交 Cookie 和短信验证码，非本机的 http 地址上这些都是明文 */
function warnPlainHttp(url) {
  if (url.protocol !== 'http:' || LOOPBACK_HOSTS.has(url.hostname) || plainHttpWarned === url.origin) return
  plainHttpWarned = url.origin
  logger.warn(`[抖音续火] 网页链接使用明文 HTTP（${url.origin}）：Cookie 和验证码会以明文传输，公网或不可信网络请改用 HTTPS 反向代理`)
}

function getWebState(config) {
  const mode = config.web?.mountToTrss === false ? 'standalone' : 'mounted'
  const port = Number(config.web?.standalonePort) || 3065
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('web.standalonePort 必须是 1 到 65535 之间的端口')
  return { mode, port, host: getStandaloneHost(config), prefix: mode === 'mounted' ? mountedRoutePrefix : standaloneRoutePrefix }
}

/**
 * 独立服务的监听地址。显式配置优先；否则按 baseUrl 推断：
 * 没填或填的是本机地址时只监听 127.0.0.1，不把配置页暴露给局域网；
 * 填了其它地址说明要从别的设备访问，才监听全部网卡。
 */
function getStandaloneHost(config) {
  const configured = String(config.web?.standaloneHost || '').trim()
  if (configured) return configured
  const baseUrl = String(config.web?.baseUrl || '').trim()
  if (!baseUrl) return '127.0.0.1'
  try {
    return LOOPBACK_HOSTS.has(new URL(baseUrl).hostname) ? '127.0.0.1' : undefined
  } catch {
    return '127.0.0.1'
  }
}

function registerMountedRoutes() {
  if (!globalThis.Bot?.express) throw new Error('Yunzai HTTP 服务尚未就绪，请稍后重试')
  const app = globalThis.Bot.express
  app.skip_auth.push(webState.prefix)
  app.quiet.push(webState.prefix, '/favicon.ico', '/hybridaction/')
  app.use(webState.prefix, (req, res, next) => {
    const pathname = new URL(req.originalUrl, 'http://localhost').pathname
    handleTemplateRequest(req, res, pathname, webState.prefix, getSession, readJsonBody)
      .then(handled => handled || handleAdminRequest(req, res, pathname, webState.prefix, createSetupLink, readJsonBody))
      .then((handled) => { if (!handled) next() }).catch(next)
  })
  app.get(`${webState.prefix}/setup/:token`, (req, res) => handleSetupPage(req.params.token, res))
  app.post(`${webState.prefix}/api/setup/:token`, (req, res) => handleSetupSubmit(req.params.token, req.body, res))
  app.post(`${webState.prefix}/api/scan/start/:token`, (req, res) => handleScanStart(req.params.token, res))
  app.post(`${webState.prefix}/api/scan/mfa/:token`, (req, res) => handleScanMfa(req.params.token, req.body, res))
  app.get(`${webState.prefix}/api/scan/status/:token`, (req, res) => handleScanStatus(req.params.token, res))
  app.post(`${webState.prefix}/api/sessions/:token`, (req, res) => handleSessionList(req.params.token, req.body, res))
}

function startStandaloneServer() {
  standaloneServer = createServer((req, res) => {
    handleStandaloneRequest(req, res).catch((error) => {
      logger.error('[抖音续火] 独立网页服务请求失败', error)
      sendJson(res, 500, { ok: false, message: '服务器内部错误。' })
    })
  })
  standaloneServer.once('error', (error) => {
    standaloneError = error
    logger.error('[抖音续火] 独立网页服务启动失败', error)
  })
  standaloneServer.listen(webState.port, webState.host, () => {
    logger.mark(`[抖音续火] 独立网页服务已启动，监听 ${webState.host || '全部网卡'}:${webState.port}`)
  })
  standaloneServer.unref()
}

async function handleStandaloneRequest(req, res) {
  const url = new URL(req.url || '/', 'http://localhost')
  if (await handleTemplateRequest(req, res, url.pathname, webState.prefix, getSession, readJsonBody)) return
  if (await handleAdminRequest(req, res, url.pathname, webState.prefix, createSetupLink, readJsonBody)) return
  const page = new RegExp(`^${webState.prefix}/setup/([a-f0-9]{64})$`).exec(url.pathname)
  const api = new RegExp(`^${webState.prefix}/api/setup/([a-f0-9]{64})$`).exec(url.pathname)
  const scanStart = new RegExp(`^${webState.prefix}/api/scan/start/([a-f0-9]{64})$`).exec(url.pathname)
  const scanMfa = new RegExp(`^${webState.prefix}/api/scan/mfa/([a-f0-9]{64})$`).exec(url.pathname)
  const scanStatus = new RegExp(`^${webState.prefix}/api/scan/status/([a-f0-9]{64})$`).exec(url.pathname)
  const sessionList = new RegExp(`^${webState.prefix}/api/sessions/([a-f0-9]{64})$`).exec(url.pathname)
  if (req.method === 'POST' && sessionList) return handleSessionList(sessionList[1], await readJsonBody(req), res)
  if (req.method === 'GET' && page) return handleSetupPage(page[1], res)
  if (req.method === 'POST' && api) return handleSetupSubmit(api[1], await readJsonBody(req), res)
  if (req.method === 'POST' && scanStart) return handleScanStart(scanStart[1], res)
  if (req.method === 'POST' && scanMfa) return handleScanMfa(scanMfa[1], await readJsonBody(req), res)
  if (req.method === 'GET' && scanStatus) return handleScanStatus(scanStatus[1], res)
  sendHtml(res, 404, renderMessagePage('页面不存在。'))
}

async function handleSetupPage(token, res) {
  const session = getSession(token)
  if (!session) return sendHtml(res, 404, renderMessagePage('链接无效或已过期，请重新向机器人发送添加或修改命令。'))
  try {
    const initial = await getInitialValues(session)
    sendHtml(res, 200, renderSetupPage(token, initial, session.accountId !== undefined))
  } catch (error) {
    logger.error('[抖音续火] 读取网页配置失败', error)
    sendHtml(res, 500, renderMessagePage('读取配置失败，请重新发送命令。'))
  }
}

async function handleSetupSubmit(token, body, res) {
  const session = getSession(token)
  if (!session) return sendJson(res, 404, { ok: false, message: '链接无效或已过期，请重新发送命令。' })
  if (session.submitting) return sendJson(res, 409, { ok: false, message: '正在提交，请勿重复操作。' })
  session.submitting = true
  try {
    const message = await saveWebSetup(session, body, token)
    if (getConfig().web?.recallSetupMessageOnComplete === true) await recallSetupMessage(token)
    sessions.delete(token)
    clearTimeout(session.expiryTimer)
    closeScanSession(token)
    sendJson(res, 200, { ok: true, message })
  } catch (error) {
    session.submitting = false
    sendJson(res, 400, { ok: false, message: error.message || '提交失败，请检查输入。' })
  }
}

/**
 * 拉取该 Cookie 对应的可续火会话列表，供网页勾选。
 *
 * 客户端只提交 Cookie（扫码所得或粘贴），服务端据此建连并返回会话名。
 * 会过滤掉「自己和自己」的会话——它在好友列表里以本账号昵称出现，
 * 但发给它必然被服务端以 invalid receiverId 拒绝。
 */
async function handleSessionList(token, body, res) {
  const session = getSession(token)
  if (!session) return sendJson(res, 404, { ok: false, message: '链接无效或已过期，请重新发送命令。' })
  let cookies
  try {
    cookies = await resolveSubmittedCookies(session, body)
  } catch (error) {
    return sendJson(res, 400, { ok: false, message: error.message })
  }
  if (!cookies.length) return sendJson(res, 400, { ok: false, message: '请先扫码获取 Cookie 或粘贴 Cookie JSON。' })
  // 同一链接同时只读一次：并发读取共用同一个连接键，先结束的一方会关掉另一方正在用的连接
  if (session.loadingSessions) return sendJson(res, 409, { ok: false, message: '正在读取会话列表，请稍候。' })
  session.loadingSessions = true
  try {
    return await loadSessionList(token, session, body, cookies, res)
  } finally {
    session.loadingSessions = false
  }
}

async function loadSessionList(token, session, body, cookies, res) {
  const stored = session.accountId === undefined ? undefined : (await listAccounts(session.userId)).find((item) => item.id === session.accountId)
  const placeholder = {
    id: `setup:${token}`,
    userId: session.userId,
    name: String(body?.name || '').trim() || '当前账号',
    cookies,
    ...resolveCookieIdentity(token, cookies, stored),
  }
  let bot
  try {
    bot = await getBot(placeholder)
  } catch (error) {
    return sendJson(res, 400, { ok: false, message: error.message })
  }

  try {
    const items = await bot.list()
    items.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, 'zh') : a.type === 'group' ? -1 : 1))
    return sendJson(res, 200, { ok: true, items, warning: bot.warning })
  } catch (error) {
    logger.error('[抖音续火] 拉取会话列表失败', error)
    return sendJson(res, 400, { ok: false, message: `拉取会话列表失败：${formatError(error)}` })
  } finally {
    closeBot(placeholder.id)
  }
}

/**
 * 取本次请求应使用的 Cookie：优先请求体传来的，其次账号已存的。
 * 修改账号时 Cookie 留空表示沿用原值。
 */
async function resolveSubmittedCookies(session, body) {
  const raw = String(body?.cookies || '').trim()
  if (raw) {
    let parsed
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw new Error('Cookie 不是合法的 JSON，请重新扫码或粘贴 Cookie-Editor 导出的数组。')
    }
    if (!Array.isArray(parsed) || parsed.length === 0) throw new Error('Cookie 为空，请重新扫码或粘贴。')
    return parsed
  }
  if (session.accountId === undefined) return []
  const account = (await listAccounts(session.userId)).find((item) => item.id === session.accountId)
  return account?.cookies || []
}

async function handleScanStart(token, res) {
  const session = getSession(token)
  if (!session) return sendJson(res, 404, { ok: false, message: '链接无效或已过期，请重新发送命令。' })
  const now = Date.now()
  if (session.scanStartedAt && now - session.scanStartedAt < SCAN_RESTART_INTERVAL_MS) {
    return sendJson(res, 429, { ok: false, message: '操作太频繁，请几秒后再获取二维码。' })
  }
  session.scanStartedAt = now
  closeScanSession(token)
  const scan = { status: 'starting', message: 'JumpByte 正在获取二维码…' }
  scanSessions.set(token, scan)
  loginWithQr(token, (event, write) => {
    if (event.event === 'qr') {
      scan.qr = 'data:image/png;base64,' + event.png
      scan.status = 'waiting'
      scan.message = '请用抖音 App 扫码登录。'
    } else if (event.event === 'scanned') {
      scan.status = 'scanned'
      scan.message = '已扫码，请在手机上确认。'
    } else if (event.event === 'sms') {
      scan.status = 'mfa'
      scan.message = '请填写短信验证码完成二次验证。'
      scan.mfa = { kind: 'sms', resolve: write }
    }
  }).then(result => {
    scan.cookies = toCookieArray(result.Cookie)
    if (!scan.cookies.length || !/^[1-9]\d*$/.test(result.DeviceID)) throw new Error('登录结果不完整，请重新扫码')
    scan.userId = /^[1-9]\d*$/.test(result.UID) ? result.UID : ''
    scan.device = { deviceId: result.DeviceID }
    scan.nickname = result.Name
    scan.status = 'success'
  }).catch(error => {
    scan.status = 'error'
    scan.error = formatError(error)
  }).finally(() => {
    if (scanSessions.get(token) === scan) closeBot('scan:' + token)
  })
  sendJson(res, 200, { ok: true, status: scan.status, message: scan.message })
}

async function handleScanMfa(token, body, res) {
  if (!getSession(token)) return sendJson(res, 404, { ok: false, message: '链接无效或已过期，请重新发送命令。' })
  const scan = scanSessions.get(token)
  if (!scan?.mfa) return sendJson(res, 400, { ok: false, message: '当前无需二次验证，请先获取二维码。' })
  try {
    const value = String(body?.value || '').trim()
    if (!value) throw new Error('请输入验证码')
    if (scan.mfa.kind === 'sms' && !/^\d{4,8}$/.test(value)) throw new Error('短信验证码应为 4 到 8 位数字')
    const pending = scan.mfa
    scan.mfa = undefined
    scan.status = 'verifying'
    scan.message = '已提交，请等待登录结果。'
    pending.resolve(value)
    sendJson(res, 200, { ok: true, message: '已提交，请等待登录结果。' })
  } catch (error) {
    sendJson(res, 400, { ok: false, message: error.message || '提交二次验证失败。' })
  }
}

async function handleScanStatus(token, res) {
  if (!getSession(token)) return sendJson(res, 404, { ok: false, message: '链接无效或已过期，请重新发送命令。' })
  const scan = scanSessions.get(token)
  if (!scan) return sendJson(res, 200, { ok: true, status: 'idle' })
  if (scan.status === 'success') {
    return sendJson(res, 200, { ok: true, status: 'success', cookies: scan.cookies, douyinUid: scan.userId || '', nickname: scan.nickname || '' })
  }
  if (scan.status === 'error') {
    const message = scan.error || '扫码登录失败。'
    closeScanSession(token)
    return sendJson(res, 200, { ok: true, status: 'error', message })
  }
  const payload = { ok: true, status: scan.status }
  if (scan.qr) payload.qr = scan.qr
  if (scan.message) payload.message = scan.message
  if (scan.mfa) payload.mfa = { kind: scan.mfa.kind, maskedMobile: scan.mfa.maskedMobile }
  sendJson(res, 200, payload)
}

function closeScanSession(token) {
  scanSessions.delete(token)
  closeBot('scan:' + token)
}

function sendHtml(res, status, body) {
  if (typeof res.type === 'function') return res.status(status).type('html').send(body)
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(body)
}

function sendJson(res, status, value) {
  if (typeof res.json === 'function') return res.status(status).json(value)
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(value))
}

async function readJsonBody(req) {
  const chunks = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    if (length > 1024 * 1024) throw new Error('提交内容不能超过 1 MB')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new Error('提交内容不是有效 JSON')
  }
}

function getSession(token) {
  const session = sessions.get(token)
  if (!session || session.expiresAt <= Date.now()) {
    sessions.delete(token)
    clearTimeout(session?.expiryTimer)
    void closeScanSession(token)
    return undefined
  }
  return session
}

function purgeExpiredSessions() {
  for (const [token, session] of sessions) {
    if (session.expiresAt <= Date.now()) {
      sessions.delete(token)
      clearTimeout(session.expiryTimer)
      closeScanSession(token)
    }
  }
}

async function getInitialValues(session) {
  const notification = (await getUserNotificationSettings([session.userId])).get(session.userId)
  const email = notification?.email || ''
  const successEmailEnabled = notification?.successEmailEnabled || false
  if (session.accountId === undefined) {
    return { name: '', targetNames: '', messageTemplate: '', defaultTemplate: getConfig().message.template || '', email, successEmailEnabled, cookieRequired: true }
  }
  const account = (await listAccounts(session.userId)).find((item) => item.id === session.accountId)
  if (!account) throw new Error('账号不存在')
  return {
    name: account.name,
    targetNames: JSON.stringify(account.targetNames, null, 2),
    messageTemplate: account.messageTemplate,
    defaultTemplate: getConfig().message.template || '',
    email,
    successEmailEnabled,
    cookieRequired: false,
  }
}

function resolveCookieIdentity(token, cookies, stored) {
  const scan = scanSessions.get(token)
  const header = toCookieHeader(cookies)
  if (scan?.status === 'success' && header === toCookieHeader(scan.cookies)) return { douyinUid: scan.userId, douyinDevice: scan.device }
  if (stored && header === toCookieHeader(stored.cookies)) return { douyinUid: stored.douyinUid, douyinDevice: stored.douyinDevice }
  return { douyinUid: '', douyinDevice: undefined }
}

async function saveWebSetup(session, body, token) {
  if (!body || typeof body !== 'object') throw new Error('提交内容无效')
  const name = String(body.name || '').trim()
  if (!name || name.length > 40) throw new Error('账号名称不能为空且不能超过 40 个字符')

  const targetNames = parseTargetNames(String(body.targetNames || ''))
  const messageTemplate = String(body.messageTemplate || '').trim()
  validateTemplate(messageTemplate)
  await assertTemplateImages(parseMessageTemplate(messageTemplate))
  const email = String(body.email || '').trim()
  if (email && !isValidEmail(email)) throw new Error('邮箱格式不正确')
  const successEmailEnabled = body.successEmailEnabled === true || body.successEmailEnabled === 'true'
  if (successEmailEnabled && !email) throw new Error('开启成功邮件通知前，请先填写收件邮箱')

  const cookieText = String(body.cookieText || '').trim()
  let ignored = 0
  let previousAccount
  if (session.accountId !== undefined) {
    previousAccount = (await listAccounts(session.userId)).find((item) => item.id === session.accountId)
    if (!previousAccount) throw new Error('账号不存在，请重新发送修改命令')
  }
  if (session.accountId === undefined) {
    if (!cookieText) throw new Error('请粘贴 Cookie JSON 或选择 .txt 文件')
    const parsed = parseCookies(cookieText)
    ignored = parsed.ignored
    await addAccount({
      userId: session.userId,
      name,
      cookies: parsed.cookies,
      targetNames,
      messageTemplate,
      ...resolveCookieIdentity(token, parsed.cookies),
    })
  } else {
    const account = previousAccount
    const parsed = cookieText ? parseCookies(cookieText) : { cookies: account.cookies, ignored: 0 }
    ignored = parsed.ignored
    await updateAccount({
      id: session.accountId,
      userId: session.userId,
      name,
      cookies: parsed.cookies,
      targetNames,
      messageTemplate,
      ...(cookieText ? resolveCookieIdentity(token, parsed.cookies, account) : {}),
    })
  }
  await setUserEmail(session.userId, email)
  await setUserSuccessEmailEnabled(session.userId, successEmailEnabled)
  return `${session.accountId === undefined ? '账号已添加' : '账号已更新'}${ignored ? `，已忽略 ${ignored} 条无法使用的 Cookie` : ''}。现在可以关闭此页面。`
}

export function renderSetupPage(token, initial, editing, prefix = webState?.prefix ?? '') {
  const data = JSON.stringify(initial).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
  const title = editing ? '修改抖音账号' : '添加抖音账号'
  return String.raw`<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <meta name="theme-color" content="#161823">
  <link rel="icon" href="data:,">
  <title>${title}</title>
  <style>
    ${SETUP_CSS}
    ${TEMPLATE_EDITOR_CSS}
  </style>
</head>
<body>
  <main>
    ${heroHtml({ title, subTitle: editing ? 'Edit Account' : 'Add Account', badge: editing ? '修改已有账号' : '一次性配置页' })}
    <form id="setup-form">
      <section class="panel">
      <h2>账号与登录</h2>
      <label>账号别名<input id="name" maxlength="40" required placeholder="例如：日常号"></label>
      <div class="scan">
        <div class="scan-actions">
          <button id="scanLogin" type="button">JumpByte 扫码登录</button>
          <button id="scanRefresh" type="button" disabled>重新获取二维码</button>
        </div>
        <img id="scanQr" class="qr" alt="抖音登录二维码">
        <span id="scanStatus" class="hint" role="status">${editing ? '默认沿用已保存的登录信息。需要更新时再扫码。' : '用抖音 App 扫码并确认，然后读取好友和群聊。'}</span>
        <div id="mfaVerify" class="sms">
          <input id="mfaValue" autocomplete="one-time-code" placeholder="输入短信验证码">
          <button id="mfaSubmit" type="button">提交</button>
        </div>
      </div>
      <details class="manual"><summary>手动导入 Cookie</summary>
        <label>从文本文件读取<input id="cookieFile" type="file" accept=".txt,text/plain"></label>
        <label>Cookie JSON<textarea id="cookieText" class="cookie" placeholder="${editing ? '留空保留原值' : '粘贴 Cookie-Editor 导出的 JSON 数组'}"></textarea></label>
      </details>
      </section>
      <section class="panel picker">
        <h2>目标会话 <span id="selectedCount" aria-live="polite"></span></h2>
        <div class="scan-actions">
          <button id="loadSessions" type="button">读取好友和群聊</button>
          <button id="clearTargets" type="button" disabled>清空已选</button>
        </div>
        <span id="pickerStatus" class="hint" role="status">勾选会话或在下方输入名称。</span>
        <input id="pickerSearch" type="search" placeholder="搜索备注、昵称或群名" aria-label="搜索会话" hidden>
        <div id="pickerList" class="picker-list"></div>
        <div class="scan-actions" id="pickerPages" hidden>
          <button id="pickerPrev" type="button">上一页</button>
          <span id="pickerPageInfo" class="hint"></span>
          <button id="pickerNext" type="button">下一页</button>
        </div>
        <label>已选会话<textarea id="targetNames" rows="3" required placeholder="每行一个完整名称，或粘贴 JSON 数组"></textarea>
        <span class="hint">名字中的逗号、顿号会完整保留。</span></label>
      </section>
      ${templateEditorHtml()}
      <section class="panel">
        <h2>邮件通知</h2>
        <label>收件邮箱<input id="email" type="email" placeholder="留空则不接收邮件"></label>
        <label class="check"><input id="successEmailEnabled" type="checkbox">续火成功时也发送邮件</label>
        <span class="hint">填写后默认接收失败通知。你名下的所有账号共用此邮箱。</span>
      </section>
      <div class="save"><p id="status" role="status"></p>
      <button id="submit" type="submit">${editing ? '保存修改' : '添加账号'}</button>
      </div>
    </form>
  </main>
  <script>
    const initial = ${data};
    const form = document.querySelector('#setup-form');
    const status = document.querySelector('#status');
    const submit = document.querySelector('#submit');
    const scanLogin = document.querySelector('#scanLogin');
    const scanRefresh = document.querySelector('#scanRefresh');
    const scanQr = document.querySelector('#scanQr');
    const scanStatus = document.querySelector('#scanStatus');
    const mfaVerify = document.querySelector('#mfaVerify');
    const mfaValue = document.querySelector('#mfaValue');
    const mfaSubmit = document.querySelector('#mfaSubmit');
    const loadSessions = document.querySelector('#loadSessions');
    const clearTargets = document.querySelector('#clearTargets');
    const pickerStatus = document.querySelector('#pickerStatus');
    const pickerList = document.querySelector('#pickerList');
    const targetNames = document.querySelector('#targetNames');
    let scanTimer;
    let scanUid = '';
    for (const key of ['name', 'targetNames', 'messageTemplate', 'email']) document.querySelector('#' + key).value = initial[key] || '';
    ${templateEditorScript(token, prefix, initial.defaultTemplate || '')}
    document.querySelector('#successEmailEnabled').checked = Boolean(initial.successEmailEnabled);
    document.querySelector('#cookieFile').addEventListener('change', async event => {
      const file = event.target.files[0];
      if (!file) return;
      if (!/\.txt$/i.test(file.name)) { status.textContent = '仅支持 .txt 文件。'; return; }
      if (file.size > 1024 * 1024) { status.textContent = '文件不能超过 1 MB。'; return; }
      document.querySelector('#cookieText').value = await file.text();
      scanUid = '';
      status.textContent = '';
    });
    document.querySelector('#cookieText').addEventListener('input', () => {
      // 手动修改 Cookie 后，扫码得到的 UID 不再可信，交给服务端重新解析。
      scanUid = '';
    });
    let mfaShown = '';
    // 轮询每 2 秒会重复调用本函数，已显示的同一道验证不能重置输入框，否则会把用户
    // 正在输入的验证码清掉（表现为「吞字符」）。
    function showMfa(kind, maskedMobile) {
      const key = (kind || 'sms') + '|' + (maskedMobile || '');
      if (mfaShown === key) return;
      mfaShown = key;
      mfaVerify.style.display = 'grid';
      mfaValue.value = '';
      mfaValue.type = 'text';
      mfaValue.inputMode = 'numeric';
      mfaValue.placeholder = '输入短信验证码';
    }
    function loginBusy(busy) {
      scanLogin.disabled = busy;
      scanRefresh.disabled = busy;
    }
    function displayLoginState(result) {
      if (result.qr && scanQr.dataset.qr !== result.qr) {
        scanQr.dataset.qr = result.qr;
        scanQr.src = result.qr;
        scanQr.style.display = 'block';
        scanRefresh.disabled = false;
      }
      if (result.message) scanStatus.textContent = result.message;
      if (result.status === 'success' && result.cookies) {
        mfaVerify.style.display = 'none';
        document.querySelector('#cookieText').value = JSON.stringify(result.cookies, null, 2);
        if (result.douyinUid) scanUid = String(result.douyinUid);
        scanQr.style.display = 'none';
        scanStatus.textContent = '扫码登录成功，可以读取好友和群聊了。';
        loginBusy(false);
        scanLogin.textContent = '重新扫码';
        return true;
      }
      if (result.status === 'mfa') showMfa(result.mfa && result.mfa.kind, result.mfa && result.mfa.maskedMobile);
      if (result.status === 'error') throw new Error(result.message || '登录失败');
      return false;
    }
    function pollLogin() {
      clearInterval(scanTimer);
      scanTimer = setInterval(async () => {
        try {
          const result = await (await fetch('${prefix}/api/scan/status/${token}', { cache: 'no-store' })).json();
          if (!result.ok) throw new Error(result.message || '读取登录状态失败');
          if (displayLoginState(result)) clearInterval(scanTimer);
        } catch (error) {
          clearInterval(scanTimer);
          scanStatus.textContent = error.message || '读取登录状态失败';
          mfaVerify.style.display = 'none';
          loginBusy(false);
        }
      }, 2000);
    }
    async function requestLogin(endpoint, loadingText) {
      loginBusy(true);
      mfaVerify.style.display = 'none';
      mfaShown = '';
      scanQr.style.display = 'none';
      scanQr.removeAttribute('src');
      delete scanQr.dataset.qr;
      scanStatus.textContent = loadingText;
      try {
        const response = await fetch(endpoint, { method: 'POST' });
        const data = await response.json();
        if (!data.ok) throw new Error(data.message || '启动登录失败');
        clearInterval(scanTimer);
        if (!displayLoginState(data)) pollLogin();
      } catch (error) {
        scanStatus.textContent = error.message || '启动登录失败';
        loginBusy(false);
      }
    }
    scanLogin.addEventListener('click', () => requestLogin('${prefix}/api/scan/start/${token}', '正在获取登录二维码...'));
    scanRefresh.addEventListener('click', () => requestLogin('${prefix}/api/scan/start/${token}', '正在重新获取二维码...'));
    mfaSubmit.addEventListener('click', async () => {
      const value = mfaValue.value.trim();
      if (!value) { scanStatus.textContent = '请输入验证码。'; return; }
      mfaSubmit.disabled = true;
      try {
        const response = await fetch('${prefix}/api/scan/mfa/${token}', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value }) });
        const data = await response.json();
        if (!data.ok) throw new Error(data.message || '提交二次验证失败');
        mfaVerify.style.display = 'none';
        mfaShown = '';
        scanStatus.textContent = data.message || '已提交，请等待登录结果。';
      } catch (error) {
        scanStatus.textContent = error.message || '提交二次验证失败';
      } finally {
        mfaSubmit.disabled = false;
      }
    });

    // ---- 会话选择器 ----
    // 勾选结果直接写回「目标会话」文本框，保持文本框为唯一数据源，
    // 用户仍可手工增删，提交逻辑无需改动。
    const parseTargets = ${parseTargetNames.toString()};
    function currentTargets() {
      try { return parseTargets(targetNames.value); } catch { return []; }
    }
    function writeTargets(list) {
      const names = [...new Set(list)];
      targetNames.value = JSON.stringify(names, null, 2);
      updateCount();
    }
    const pickerSearch = document.querySelector('#pickerSearch');
    function updateCount() {
      const count = currentTargets().length;
      clearTargets.disabled = count === 0;
      document.querySelector('#selectedCount').textContent = '已选 ' + count;
    }
    updateCount();
    let allItems = [];
    let pickerItems = [];
    let pickerPage = 0;
    const pickerPageSize = 20;
    const pickerPages = document.querySelector('#pickerPages');
    const pickerPrev = document.querySelector('#pickerPrev');
    const pickerNext = document.querySelector('#pickerNext');
    const pickerPageInfo = document.querySelector('#pickerPageInfo');
    function renderPickerPage() {
      updateCount();
      pickerList.scrollTop = 0;
      const pageCount = Math.ceil(pickerItems.length / pickerPageSize);
      pickerPages.hidden = pageCount <= 1;
      pickerPrev.disabled = pickerPage === 0;
      pickerNext.disabled = pickerPage >= pageCount - 1;
      pickerPageInfo.textContent = '第 ' + (pickerPage + 1) + ' / ' + pageCount + ' 页';
      const items = pickerItems.slice(pickerPage * pickerPageSize, (pickerPage + 1) * pickerPageSize);
      pickerList.innerHTML = '';
      if (!items.length) {
        const empty = document.createElement('span');
        empty.className = 'picker-empty';
        if (!allItems.length) return;
        empty.textContent = '没有匹配的会话，请换个关键词。';
        pickerList.appendChild(empty);
        return;
      }
      const selected = new Set(currentTargets());
      for (const item of items) {
        const row = document.createElement('label');
        row.className = 'picker-item';
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = selected.has(item.name);
        box.addEventListener('change', () => {
          const now = new Set(currentTargets());
          if (box.checked) now.add(item.name); else now.delete(item.name);
          writeTargets([...now]);
        });
        const tag = document.createElement('span');
        tag.className = 'tag' + (item.type === 'group' ? ' group' : '') + (item.hasHistory ? '' : ' nohist');
        tag.textContent = item.type === 'group' ? '群' : (item.hasHistory ? '好友' : '好友·无记录');
        const text = document.createElement('span');
        text.textContent = item.nickname && item.nickname !== item.name ? item.name + '（' + item.nickname + '）' : item.name;
        row.append(box, tag, text);
        pickerList.appendChild(row);
      }
      clearTargets.disabled = currentTargets().length === 0;
    }

    function renderPicker(items) {
      allItems = items;
      pickerSearch.hidden = items.length === 0;
      pickerSearch.value = '';
      filterPicker();
    }
    function filterPicker() {
      const query = pickerSearch.value.trim().toLowerCase();
      pickerItems = allItems.filter(item => [item.name, item.nickname].some(name => name?.toLowerCase().includes(query)));
      pickerPage = 0;
      renderPickerPage();
    }
    pickerSearch.addEventListener('input', filterPicker);
    pickerSearch.addEventListener('keydown', event => { if (event.key === 'Enter') event.preventDefault(); });
    pickerPrev.addEventListener('click', () => {
      if (pickerPage > 0) { pickerPage -= 1; renderPickerPage(); }
    });
    pickerNext.addEventListener('click', () => {
      if ((pickerPage + 1) * pickerPageSize < pickerItems.length) { pickerPage += 1; renderPickerPage(); }
    });
    targetNames.addEventListener('input', () => renderPickerPage());

    loadSessions.addEventListener('click', async () => {
      const cookieRaw = document.querySelector('#cookieText').value.trim();
      if (!cookieRaw && !${editing}) { pickerStatus.textContent = '请先扫码获取 Cookie 或粘贴 Cookie JSON，再读取会话列表。'; return; }
      loadSessions.disabled = true;
      pickerStatus.textContent = '正在连接抖音并读取会话列表…';
      renderPicker([]);
      try {
        const response = await fetch('${prefix}/api/sessions/${token}', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cookies: cookieRaw, name: document.querySelector('#name').value.trim() }),
        });
        const data = await response.json();
        if (!data.ok) throw new Error(data.message || '读取会话列表失败');
        renderPicker(data.items || []);
        const groups = data.items.filter(item => item.type === 'group').length;
        pickerStatus.textContent = (data.warning ? data.warning + '。' : '') + '共 ' + (data.items.length - groups) + ' 位好友、' + groups + ' 个群。';
      } catch (error) {
        pickerStatus.textContent = error.message || '读取会话列表失败';
      } finally {
        loadSessions.disabled = false;
      }
    });
    clearTargets.addEventListener('click', () => {
      writeTargets([]);
      pickerList.querySelectorAll('input[type=checkbox]').forEach(box => { box.checked = false; });
      pickerStatus.textContent = '已清空，可重新勾选。';
    });

    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!${editing} && !document.querySelector('#cookieText').value.trim()) {
        status.textContent = '请先扫码登录或手动导入 Cookie。';
        scanLogin.focus();
        return;
      }
      clearInterval(scanTimer);
      status.className = ''; status.textContent = ''; submit.disabled = true;
      const payload = Object.fromEntries(new FormData(form));
      payload.name = document.querySelector('#name').value;
      payload.targetNames = document.querySelector('#targetNames').value;
      payload.messageTemplate = document.querySelector('#messageTemplate').value;
      payload.email = document.querySelector('#email').value;
      payload.successEmailEnabled = document.querySelector('#successEmailEnabled').checked;
      payload.cookieText = document.querySelector('#cookieText').value;
      payload.douyinUid = scanUid;
      try {
        const response = await fetch('${prefix}/api/setup/${token}', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        const data = await response.json();
        if (!data.ok) throw new Error(data.message || '提交失败');
        status.className = 'ok'; status.textContent = data.message; form.querySelectorAll('input, textarea, button').forEach(item => item.disabled = true);
      } catch (error) {
        status.textContent = error.message || '提交失败，请重试。'; submit.disabled = false;
      }
    });
  </script>
</body>
</html>`
}

function renderMessagePage(message) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#F4F1EA"><title>抖音续火</title><style>${MESSAGE_CSS}</style></head><body>
<div class="msg-card">
  ${heroHtml({ title: message, subTitle: 'One-time Link' })}
  <p>这是一次性配置链接，为保护账号安全会在生成后自动过期。</p>
  <span class="chip">回到机器人私聊重新获取链接</span>
</div></body></html>`
}
