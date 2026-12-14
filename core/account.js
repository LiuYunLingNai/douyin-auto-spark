import { randomBytes } from "node:crypto"
import { check, found, day, id, text, time, flag, Problem, page } from "./common.js"
import { sparkEmojiLink } from "./spark-emoji.js"
const token = () => randomBytes(32).toString("base64url")
function alias(s) {
  s = text(s, 64)
  check(!["帮助", "全部"].includes(s) && !/[\r\n]/.test(s), "账号别名无效")
  return s
}
export function accounts(s) {
  const { run, all, one, tx, seal, open } = s.db
  const links = new Map(),
    sessions = new Map(),
    logins = new Map()
  function user(u) {
    const row = found(one("SELECT * FROM users WHERE id=?", u))
    check(!row.disabled, "用户已停用", 403)
    return row
  }
  function touch(u) {
    const now = s.now()
    run("UPDATE users SET lastSeen=? WHERE id=?", now, u)
    run("INSERT OR IGNORE INTO activity VALUES(?,?)", u, day(now))
  }
  function identify({ adapter, bot, qq, nickname }) {
    check(adapter && bot && qq, "无法识别用户")
    const key = [String(adapter), String(bot), String(qq)]
    run(
      `INSERT INTO users(id,adapter,bot,qq,nickname,created,lastSeen) VALUES(?,?,?,?,?,?,?) ON CONFLICT(adapter,bot,qq) DO UPDATE SET nickname=excluded.nickname`,
      id(),
      ...key,
      String(nickname || qq).slice(0, 128),
      s.now(),
      s.now(),
    )
    const u = one("SELECT id FROM users WHERE adapter=? AND bot=? AND qq=?", ...key).id
    user(u)
    touch(u)
    return u
  }
  function revokeLinks(u) {
    for (const [k, v] of links) if (v.userId === u) links.delete(k)
  }
  function issue(u, accountId = null) {
    user(u)
    if (accountId) get(u, accountId)
    revokeLinks(u)
    const k = token(),
      { baseUrl, port, linkExpiresMinutes } = s.cfg.web
    links.set(k, { userId: u, accountId, expires: s.now() + linkExpiresMinutes * 60000 })
    const origin = baseUrl || s.web?.origin() || `http://127.0.0.1:${port}`
    return `${origin.replace(/\/$/, "")}${s.web?.prefix || ""}/#ticket=${k}`
  }
  function read(map, k) {
    const v = map.get(k)
    check(v && v.expires > s.now(), "链接或登录已失效", 401)
    user(v.userId)
    return v
  }
  function exchange(ticket) {
    const v = read(links, ticket)
    links.delete(ticket)
    const key = token(),
      expires = s.now() + s.cfg.web.sessionExpiresMinutes * 60000
    sessions.set(key, { ...v, expires })
    return { token: key, expires, accountId: v.accountId }
  }
  function auth(key) {
    const session = read(sessions, key)
    if (
      !session.touched ||
      s.now() - session.touched >= 60000 ||
      day(session.touched) !== day(s.now())
    ) {
      touch(session.userId)
      session.touched = s.now()
    }
    return session.userId
  }
  function logout(k) {
    sessions.delete(k)
    for (const [key, job] of logins) if (job.session === k) cancelLogin(key)
  }
  function cancelLogin(key) {
    logins.delete(key)
    s.queue.cancel(j => j.key === key)
  }
  function revoke(u, a) {
    if (!a) {
      revokeLinks(u)
      for (const [key, v] of sessions) if (v.userId === u) logout(key)
    } else for (const [key, v] of links) if (v.accountId === a) links.delete(key)
    for (const [key, j] of logins) if (j.userId === u && (!a || j.accountId === a)) cancelLogin(key)
    s.queue.cancel(j => j.userId === u && (!a || j.key === a))
  }
  function clean() {
    for (const map of [sessions, links, logins])
      for (const [key, v] of map)
        if (v.expires <= s.now()) {
          if (map === logins) cancelLogin(key)
          else if (map === sessions) logout(key)
          else map.delete(key)
        }
  }
  function get(u, a) {
    user(u)
    return found(one("SELECT * FROM accounts WHERE userId=? AND id=?", u, a))
  }
  function list(u) {
    user(u)
    return all(
      `SELECT accounts.id,uid,name,nickname,enabled,paused,time,login,template,created,error,
 e.accountId IS NOT NULL AS sparkEmojiConfigured,e.expires AS sparkEmojiExpires,
 (SELECT count(*) FROM chats WHERE accountId=accounts.id AND selected=1) AS targets
 FROM accounts LEFT JOIN spark_emojis e ON e.accountId=accounts.id WHERE userId=? ORDER BY created`,
      u,
    ).map(r => ({
      ...r, enabled: !!r.enabled, paused: !!r.paused, sparkEmojiConfigured: !!r.sparkEmojiConfigured,
    }))
  }
  function available(u, name, a = "") {
    check(
      !one("SELECT id FROM accounts WHERE userId=? AND name=? AND id<>?", u, name, a),
      "账号别名已使用",
      409,
    )
  }
  function bind(u, a, name, r) {
    user(u)
    check(/^\d+$/.test(r.uid) && r.cookie && r.deviceId, "登录信息不完整")
    const secret = seal({ cookie: r.cookie, deviceId: r.deviceId }, r.uid)
    if (a) {
      check(get(u, a).uid === r.uid, "扫码账号与原账号不符", 409)
      run(
        `UPDATE accounts SET secret=?,login='online',nickname=?,error='' WHERE id=?`,
        secret,
        r.nickname || r.uid,
        a,
      )
      return a
    }
    available(u, name)
    check(!one("SELECT id FROM accounts WHERE uid=?", r.uid), "该抖音账号已绑定", 409)
    const key = id()
    run(
      `INSERT INTO accounts(id,userId,uid,name,nickname,secret,login,time,created) VALUES(?,?,?,?,?,?,'online',?,?)`,
      key,
      u,
      r.uid,
      name,
      r.nickname || r.uid,
      secret,
      s.cfg.schedule.time,
      s.now(),
    )
    return key
  }
  function startLogin(u, session, { name, accountId = null }) {
    check(auth(session) === u)
    clean()
    if (accountId !== null) name = get(u, text(accountId, 64)).name
    else {
      name = alias(name)
      available(u, name)
    }
    for (const j of logins.values()) check(j.userId !== u || j.done, "已有扫码任务", 409)
    const key = id(),
      job = { id: key, userId: u, session, accountId, status: "queued", expires: s.now() + 240000 }
    logins.set(key, job)
    s.queue
      .push(
        key,
        u,
        async signal => {
          check(job.expires > s.now() && auth(session) === u, "扫码任务过期")
          job.status = "starting"
          const w = s.worker()
          signal.onabort = () => w.close("cancelled")
          job.worker = w
          try {
            const r = await w.request("login", {}, event => {
              job.status = event.event
              job.qr = event.qr
            })
            signal.throwIfAborted()
            check(auth(session) === u && job.expires > s.now(), "扫码超时")
            job.accountId = bind(u, accountId, name, r)
            job.status = "success"
          } finally {
            w.close()
            delete job.worker
            delete job.qr
          }
        },
        "login",
      )
      .catch(e => {
        job.status = "failed"
        job.message = e instanceof Problem ? e.message : "登录失败"
      })
      .finally(() => {
        job.done = true
        job.expires = s.now() + 60000
      })
    return { id: key }
  }
  function login(u, k, session, action, code) {
    const j = found(logins.get(k))
    check(j.userId === u && j.session === session && j.expires > s.now(), "登录任务无效", 404)
    if (action === "cancel") {
      cancelLogin(k)
      return { cancelled: true }
    }
    if (action === "verify") {
      check(
        j.status === "verify" && typeof code === "string" && /^\d{4,10}$/.test(code),
        "验证码或登录阶段错误",
      )
      j.worker.verify(code)
      j.status = "verifying"
    }
    return {
      id: k,
      status: j.status,
      qr: j.qr,
      accountId: j.accountId,
      message: j.message,
      expires: j.expires,
    }
  }
  function patch(u, a, b) {
    const old = get(u, a)
    const name = alias(b.name ?? old.name)
    available(u, name, a)
    const emoji = b.sparkEmojiUrl ? sparkEmojiLink(b.sparkEmojiUrl, s.now()) : null
    tx(() => {
      run(
        "UPDATE accounts SET name=?,time=?,enabled=?,template=? WHERE id=?",
        name, time(b.time ?? old.time), flag(b.enabled ?? !!old.enabled),
        s.images.validate(u, b.template ?? old.template), a,
      )
      if (emoji) {
        run(
          `INSERT INTO spark_emojis VALUES(?,?,?) ON CONFLICT(accountId) DO UPDATE SET secret=excluded.secret,expires=excluded.expires`,
          a, seal({ url: emoji.url }, "spark_emoji:" + a), emoji.expires,
        )
      } else if (b.sparkEmojiUrl === "") run("DELETE FROM spark_emojis WHERE accountId=?", a)
    })
    return list(u).find(x => x.id === a)
  }
  function sparkEmoji(u, a) {
    get(u, a)
    const row = one("SELECT secret,expires FROM spark_emojis WHERE accountId=?", a)
    if (!row) return { error: "emoji_missing" }
    if (row.expires !== null && row.expires <= s.now()) return { error: "emoji_expired" }
    return { url: open(row.secret, "spark_emoji:" + a).url }
  }
  function remove(u, a) {
    revoke(u, a)
    run("DELETE FROM accounts WHERE id=? AND userId=?", a, u)
    run(
      "DELETE FROM tasks WHERE userId=? AND NOT EXISTS (SELECT 1 FROM results WHERE taskId=tasks.id)",
      u,
    )
  }
  async function connection(u, a, signal) {
    const account = get(u, a),
      w = s.worker()
    signal.onabort = () => w.close("cancelled")
    try {
      const info = await w.request("open", {
        uid: account.uid,
        ...open(account.secret, account.uid),
      })
      signal.throwIfAborted()
      run(
        `UPDATE accounts SET login='online',error='',nickname=? WHERE id=?`,
        info.nickname || account.nickname,
        a,
      )
      w.images = info.images === true
      w.sparkEmoji = info.sparkEmoji === true
      return w
    } catch (e) {
      w.close()
      if (!signal.aborted)
        run(
          "UPDATE accounts SET login=?,error=? WHERE id=?",
          e.reason === "expired" ? "expired" : "unknown",
          e.reason || "offline",
          a,
        )
      throw e
    }
  }
  function sync(u, a, onlyCheck = false) {
    get(u, a)
    return s.queue.push(
      a,
      u,
      async signal => {
        const w = await connection(u, a, signal)
        try {
          if (onlyCheck) return { login: "online" }
          const res = await w.request("list")
          signal.throwIfAborted()
          const owner = get(u, a)
          tx(() => {
            for (const r of res.rows) {
              const parts = r.convId.split(":")
              const valid =
                r.kind === "group"
                  ? /^\d+$/.test(r.convId)
                  : /^0:1:\d+:\d+$/.test(r.convId) &&
                    parts.slice(2).includes(owner.uid) &&
                    parts[2] !== parts[3]
              if (!valid) continue
              run(
                `INSERT INTO chats(accountId,convId,shortId,kind,name,avatar,lastMessage) VALUES(?,?,?,?,?,?,?) ON CONFLICT(accountId,convId) DO UPDATE SET name=excluded.name,avatar=excluded.avatar,shortId=excluded.shortId,lastMessage=excluded.lastMessage`,
                a,
                r.convId,
                r.shortId || "",
                r.kind,
                (r.name || r.convId).slice(0, 512),
                /^https?:\/\//.test(r.avatar) ? r.avatar : "",
                r.lastMessage || 0,
              )
            }
          })
          return { count: res.rows.length, partial: !!res.partial }
        } finally {
          w.close()
        }
      },
      "sync",
    )
  }
  function chats(u, a, q) {
    get(u, a)
    const items = all(
      `SELECT convId,kind,name,avatar,lastMessage,selected,remark,template,(SELECT status FROM results WHERE accountId=? AND convId=chats.convId AND day=? AND status NOT IN ('skipped','cancelled') ORDER BY updated DESC,rowid DESC LIMIT 1) AS today FROM chats WHERE accountId=? ORDER BY lastMessage DESC,convId`,
      a,
      day(s.now()),
      a,
    )
      .filter(
        r =>
          (!q.kind || r.kind === q.kind) &&
          (q.selected == null || String(!!r.selected) === q.selected) &&
          [r.name, r.remark, r.convId].some(x => x.includes(q.search || "")),
      )
      .map(r => ({ ...r, selected: !!r.selected }))
    return page(items, q)
  }
  function editChat(u, a, c, b) {
    get(u, a)
    const old = found(one("SELECT * FROM chats WHERE accountId=? AND convId=?", a, c))
    run(
      "UPDATE chats SET selected=?,remark=?,template=? WHERE accountId=? AND convId=?",
      flag(b.selected ?? !!old.selected),
      text(b.remark ?? old.remark, 64, true),
      s.images.validate(u, b.template ?? old.template),
      a,
      c,
    )
    return { saved: true }
  }
  function targets(u, a, ids) {
    get(u, a)
    check(Array.isArray(ids) && ids.every(i => typeof i === "string"))
    return tx(() => {
      run("UPDATE chats SET selected=0 WHERE accountId=?", a)
      for (const c of new Set(ids))
        check(
          run("UPDATE chats SET selected=1 WHERE accountId=? AND convId=?", a, c).changes,
          "未知会话",
        )
      return { count: new Set(ids).size }
    })
  }
  return {
    user,
    touch,
    identify,
    revokeLinks,
    issue,
    exchange,
    auth,
    logout,
    revoke,
    clean,
    startLogin,
    login,
    get,
    list,
    patch,
    sparkEmoji,
    remove,
    connection,
    sync,
    chats,
    editChat,
    targets,
  }
}
