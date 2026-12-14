import {
  id,
  day,
  bj,
  check,
  found,
  page,
  version,
  makeFeedbackCode,
  sanitizeDiag,
} from "./common.js"
import { preview } from "./template.js"
import { createHash } from "node:crypto"
import { bridgeError, diagnosticDetail, uploadFailure } from "./bridge.js"
export function runner(s) {
  const { run, one, all, tx } = s.db
  const pending = new Map()
  // Interrupted sends have unknown outcomes.
  tx(() => {
    run(
      `UPDATE accounts SET scheduled='' WHERE scheduled=? AND id IN (
   SELECT accountId FROM results JOIN tasks ON tasks.id=taskId WHERE tasks.status='running' AND source='scheduled' AND results.status='queued' AND tasks.day=?
  )`,
      day(s.now()),
      day(s.now()),
    )
    run("UPDATE results SET status='unknown',reason='interrupted' WHERE status='sending'")
    run("UPDATE results SET status='cancelled',reason='interrupted' WHERE status='queued'")
    run("UPDATE tasks SET status='interrupted',finished=? WHERE status='running'", s.now())
  })
  const counters = `count(*) total,count(*) FILTER(WHERE status='success') success,count(*) FILTER(WHERE status='failed') failed,count(*) FILTER(WHERE status='skipped') skipped,count(*) FILTER(WHERE status='unknown') unknown,count(*) FILTER(WHERE status='cancelled') cancelled,count(*) FILTER(WHERE status NOT IN ('queued','sending')) completed`

  function ensureFeedbackCode(taskId, taskDay) {
    const existing = one("SELECT feedbackCode FROM task_meta WHERE taskId=?", taskId)
    if (existing?.feedbackCode) return existing.feedbackCode
    for (let i = 0; i < 8; i++) {
      const code = makeFeedbackCode(taskDay)
      try {
        run("INSERT INTO task_meta(taskId,feedbackCode) VALUES(?,?)", taskId, code)
        return code
      } catch {}
    }
    return ""
  }

  function recordDiag(taskId, accountId, convId, rawDiag) {
    const d = sanitizeDiag(rawDiag)
    if (d.httpStatus === null && !d.bizCode && !d.checkCode && !d.detail) return
    run(
      `INSERT INTO result_diag(taskId,accountId,convId,httpStatus,bizCode,checkCode,detail) VALUES(?,?,?,?,?,?,?)
       ON CONFLICT(taskId,accountId,convId) DO UPDATE SET httpStatus=excluded.httpStatus,bizCode=excluded.bizCode,checkCode=excluded.checkCode,detail=excluded.detail`,
      taskId,
      accountId,
      convId,
      d.httpStatus,
      d.bizCode,
      d.checkCode,
      d.detail,
    )
  }

  function errorSummary(taskId) {
    return all(
      `SELECT r.reason,d.httpStatus,coalesce(d.bizCode,'') bizCode,coalesce(d.checkCode,'') checkCode,coalesce(d.detail,'') detail,count(*) count
       FROM results r LEFT JOIN result_diag d USING(taskId,accountId,convId)
       WHERE r.taskId=? AND r.status IN ('failed','unknown')
       GROUP BY r.reason,d.httpStatus,coalesce(d.bizCode,''),coalesce(d.checkCode,''),coalesce(d.detail,'')
       ORDER BY count DESC,r.reason`,
      taskId,
    ).map(r => ({
      reason: r.reason || "",
      httpStatus: r.httpStatus ?? null,
      bizCode: r.bizCode || "",
      checkCode: r.checkCode || "",
      detail: diagnosticDetail(r.reason, r.detail),
      count: r.count,
    }))
  }

  function read(u, k) {
    s.account.user(u)
    const task = found(
      one("SELECT id,day,source,status,created,finished FROM tasks WHERE id=? AND userId=?", k, u),
    )
    const feedbackCode = ensureFeedbackCode(task.id, task.day)
    return {
      ...task,
      feedbackCode,
      version,
      ...one(`SELECT ${counters} FROM results WHERE taskId=?`, k),
      errors: errorSummary(k),
      accounts: all(
        `SELECT accountId,a.name,${counters} FROM results r JOIN accounts a ON a.id=r.accountId WHERE taskId=? GROUP BY accountId`,
        k,
      ),
    }
  }
  function details(u, k, q) {
    read(u, k)
    return page(
      all(
        `SELECT r.accountId,r.convId,coalesce(nullif(c.remark,''),c.name) name,r.kind,r.status,r.reason,d.httpStatus,coalesce(d.bizCode,'') bizCode,coalesce(d.checkCode,'') checkCode,coalesce(d.detail,'') detail,r.updated
         FROM results r JOIN chats c USING(accountId,convId) LEFT JOIN result_diag d USING(taskId,accountId,convId)
         WHERE r.taskId=? ORDER BY r.updated DESC`,
        k,
      )
        .filter(
          r =>
            (!q.status || r.status === q.status) && (!q.accountId || q.accountId === r.accountId),
        )
        .map(r => ({
          ...r,
          httpStatus: r.httpStatus ?? null,
          bizCode: r.bizCode || "",
          checkCode: r.checkCode || "",
          detail: diagnosticDetail(r.reason, r.detail),
        })),
      q,
    )
  }
  function history(u, q) {
    s.account.user(u)
    const data = page(
      all(
        `SELECT DISTINCT t.id,t.created FROM tasks t JOIN results r ON r.taskId=t.id WHERE t.userId=? AND (?='' OR t.day=?) AND (?='' OR t.source=?) AND (?='' OR r.accountId=?) AND (?='' OR r.status=?) ORDER BY t.created DESC`,
        u,
        ...["day", "source", "accountId", "status"].flatMap(k => [
          String(q[k] || ""),
          String(q[k] || ""),
        ]),
      ),
      q,
    )
    data.items = data.items.map(r => read(u, r.id))
    return data
  }
  async function send(task, a, signal) {
    const { id: k, userId: u, source } = task
    let w
    const uploaded = new Set()
    const update = (c, status, reason = "", diag = null) => {
      run(
        "UPDATE results SET status=?,reason=?,updated=? WHERE taskId=? AND accountId=? AND convId=?",
        status,
        reason,
        s.now(),
        k,
        a,
        c,
      )
      if (diag) recordDiag(k, a, c, diag)
    }
    function allowed() {
      signal.throwIfAborted()
      const account = s.account.get(u, a)
      check(
        task.day === day(s.now()) &&
          (source !== "scheduled" ||
            (account.enabled && !account.paused && s.cfg.schedule.enabled)),
        "任务已取消",
        409,
      )
      return account
    }
    const targets = all("SELECT convId FROM results WHERE taskId=? AND accountId=?", k, a)
    try {
      for (const { convId: c } of targets) {
        allowed()
        const previous = one(
          `SELECT status FROM results WHERE accountId=? AND convId=? AND day=? AND status IN ('success','unknown','sending')`,
          a,
          c,
          task.day,
        )
        if (previous) {
          update(c, "skipped", previous.status === "success" ? "already_sent" : "uncertain")
          continue
        }
        if (!w) {
          w = await s.account.connection(u, a, signal)
          uploaded.clear()
        }
        const account = allowed()
        const chat = one("SELECT * FROM chats WHERE accountId=? AND convId=? AND selected=1", a, c)
        if (!chat) {
          update(c, "cancelled", "deselected")
          continue
        }
        const template = chat.template || account.template || s.cfg.message.template
        const digest = createHash("sha256").update(template).digest("hex")
        const progress = one(
          "SELECT digest,nextPart FROM image_progress WHERE accountId=? AND convId=? AND day=?",
          a,
          c,
          task.day,
        )
        if (progress && progress.digest !== digest) {
          update(c, "skipped", "template_changed")
          continue
        }
        let parts
        try {
          parts = preview(
            {
              template,
              account: account.name,
              friend: chat.remark || chat.name,
            },
            s.cfg.message.includeSource,
            s.now(),
            key => s.images.owned(u, key),
          ).parts
        } catch {
          update(c, "failed", "invalid", { detail: "template_invalid" })
          continue
        }
        const offset = progress?.nextPart ?? 0
        const remaining = parts.slice(offset)
        if (remaining.some(part => part.type === "sparkEmoji")) {
          const error = w.sparkEmoji ? s.account.sparkEmoji(u, a).error : "emoji_unsupported"
          if (error) {
            update(c, "failed", error)
            continue
          }
        }
        // Upload images before sending any message.
        try {
          for (const part of remaining) {
            if (part.type !== "image" || uploaded.has(part.value)) continue
            allowed()
            if (!w.images) throw bridgeError("image_unsupported")
            const bytes = s.images.get(u, part.value).content
            const receipt = await w.request("upload", {
              imageId: part.value,
              data: Buffer.from(bytes).toString("base64"),
            })
            if (!receipt?.uploaded) throw bridgeError("upload_failed")
            uploaded.add(part.value)
          }
        } catch (e) {
          allowed()
          const { reason, diag } = uploadFailure(e)
          update(c, "failed", reason, diag)
          w.close()
          w = null
          continue
        }
        const latest = allowed()
        const target = one(
          "SELECT selected,template FROM chats WHERE accountId=? AND convId=?",
          a,
          c,
        )
        if (
          !target?.selected ||
          template !== (target.template || latest.template || s.cfg.message.template)
        ) {
          update(c, "cancelled", "deselected")
          continue
        }
        // Reserve the target before sending.
        update(c, "sending")
        try {
          for (let index = offset; index < parts.length; index++) {
            allowed()
            const part = parts[index]
            let payload
            if (part.type === "sparkEmoji") {
              const emoji = s.account.sparkEmoji(u, a)
              if (emoji.error) throw bridgeError(emoji.error)
              payload = { url: emoji.url }
            } else {
              payload = part.type === "image" ? { imageId: part.value } : { text: part.value }
            }
            const r = await w.request(part.type, { convId: c, shortId: chat.shortId, ...payload })
            if (!/^[1-9]\d*$/.test(r.messageId))
              throw bridgeError("unknown", { detail: "missing_server_msg_id" })
            if (index + 1 < parts.length) {
              allowed()
              run(
                `INSERT INTO image_progress VALUES(?,?,?,?,?) ON CONFLICT(accountId,convId,day) DO UPDATE SET nextPart=excluded.nextPart`,
                a,
                c,
                task.day,
                digest,
                index + 1,
              )
            }
          }
          update(c, "success")
        } catch (e) {
          if (["rejected", "emoji_missing", "emoji_expired"].includes(e.reason))
            update(c, "failed", e.reason, e)
          else {
            // Uncertain outcomes must never be auto-retried on the same day.
            update(c, "unknown", e.reason || "unknown", e)
            w.close()
            w = null
          }
        }
      }
    } finally {
      w?.close()
    }
  }
  function start(u, { accountId = null, convIds = null } = {}, source = "manual", retry = null) {
    check(!s.installing, "正在安装依赖，请稍后再试", 409)
    s.account.user(u)
    if (accountId !== null) s.account.get(u, accountId)
    if (convIds !== null) check(accountId && Array.isArray(convIds) && convIds.length, "请选择会话")
    const selected = convIds && new Set(convIds)
    const rows = all(
      `SELECT c.accountId,c.convId,c.kind FROM chats c JOIN accounts a ON c.accountId=a.id WHERE a.userId=? AND c.selected=1 AND (? IS NULL OR accountId=?)`,
      u,
      accountId,
      accountId,
    ).filter(
      c =>
        (!selected || selected.has(c.convId)) &&
        (!retry || retry.has(c.accountId + "/" + c.convId)),
    )
    check(rows.length && (!selected || selected.size === rows.length), "没有可用的已选会话")
    const keys = [...new Set(rows.map(c => c.accountId))]
    const now = s.now(),
      k = id(),
      task = { id: k, userId: u, day: day(now), source }
    tx(() => {
      run(`INSERT INTO tasks VALUES(?,?,?,?,'running',?,NULL)`, k, u, source, task.day, now)
      ensureFeedbackCode(k, task.day)
      for (const c of rows)
        run(
          `INSERT INTO results(taskId,accountId,convId,kind,day,status,updated) VALUES(?,?,?,?,?,'queued',?)`,
          k,
          c.accountId,
          c.convId,
          c.kind,
          task.day,
          now,
        )
      if (source === "scheduled")
        run("UPDATE accounts SET scheduled=? WHERE id=?", task.day, accountId)
    })
    const jobs = keys.map(a =>
      s.queue
        .push(a, u, signal => send(task, a, signal), source)
        .catch(e => {
          const cancelled = e.reason === "cancelled" || [403, 404, 409].includes(e.status)
          const pendingRows = all(
            `SELECT convId FROM results WHERE taskId=? AND accountId=? AND status='queued'`,
            k,
            a,
          )
          run(
            `UPDATE results SET status=?,reason=?,updated=? WHERE taskId=? AND accountId=? AND status='queued'`,
            cancelled ? "cancelled" : "failed",
            e.reason || (cancelled ? "cancelled" : "offline"),
            s.now(),
            k,
            a,
          )
          for (const row of pendingRows) recordDiag(k, a, row.convId, e)
        }),
    )
    const promise = Promise.allSettled(jobs)
      .then(() => {
        run(`UPDATE tasks SET finished=?,status='finished' WHERE id=?`, s.now(), k)
      })
      .finally(() => pending.delete(k))
    pending.set(k, promise)
    promise.catch(() => globalThis.logger?.error("[抖音续火] 任务状态写入失败"))
    return { id: k }
  }
  function retry(u, k) {
    const prior = read(u, k)
    check(prior.status !== "running" && prior.day === day(s.now()), "只能重试今天已结束的任务")
    const keys = new Set(
      all(`SELECT accountId,convId FROM results WHERE taskId=? AND status='failed'`, k).map(
        c => c.accountId + "/" + c.convId,
      ),
    )
    return start(u, {}, "retry", keys)
  }
  let lastClean
  function tick() {
    const now = s.now(),
      today = day(now)
    s.account.clean()
    if (lastClean !== today) {
      const cutoff = now - s.cfg.history.retentionDays * 86400000
      run("DELETE FROM tasks WHERE created<? AND status<>'running'", cutoff)
      run("DELETE FROM activity WHERE day<?", day(cutoff))
      run("DELETE FROM audit WHERE created<?", now - s.cfg.history.auditDays * 86400000)
      run("DELETE FROM image_progress WHERE day<?", today)
      s.images.clean()
      lastClean = today
    }
    if (!s.cfg.schedule.enabled || s.installing) return
    for (const a of all(
      `SELECT a.id,a.userId FROM accounts a JOIN users u ON u.id=a.userId WHERE a.enabled=1 AND a.paused=0 AND u.disabled=0 AND a.time<=? AND a.scheduled<>? AND a.login<>'expired' AND EXISTS (SELECT 1 FROM chats WHERE accountId=a.id AND selected=1)`,
      bj(now).slice(11),
      today,
    ))
      start(a.userId, { accountId: a.id }, "scheduled")
  }
  return {
    start,
    retry,
    tick,
    read,
    details,
    history,
    errorSummary,
    wait: k => pending.get(k),
    drain: () => Promise.allSettled([...pending.values()]),
  }
}
