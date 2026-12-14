import fs from "node:fs"
import path from "node:path"
import { day, root, found, page, version } from "../core/common.js"
import { binary, diagnosticDetail } from "../core/bridge.js"
import { overview, statistics } from "../core/statistics.js"
import { variables, preview, quote, quoteCount } from "../core/template.js"
function users(s, q) {
  const rows = s.db.all(
    `SELECT u.*,count(DISTINCT a.id) accounts,count(c.convId) targets,coalesce(max(a.login<>'online' OR a.error<>''),0) abnormal,
 (SELECT count(*) FROM results r JOIN accounts x ON r.accountId=x.id WHERE x.userId=u.id AND r.day=? AND r.status='success') success
 FROM users u LEFT JOIN accounts a ON a.userId=u.id LEFT JOIN chats c ON c.accountId=a.id AND c.selected WHERE instr(u.qq,?) OR instr(u.nickname,?) OR EXISTS(SELECT 1 FROM accounts x WHERE x.userId=u.id AND instr(x.name,?)) GROUP BY u.id`,
    day(s.now()),
    ...Array(3).fill(String(q.search || "")),
  )
  const sort = ["created", "accounts", "lastSeen", "targets"].includes(q.sort) ? q.sort : "created"
  return page(
    rows
      .filter(
        r =>
          (q.disabled == null || String(!!r.disabled) === q.disabled) &&
          (q.abnormal == null || String(!!r.abnormal) === q.abnormal),
      )
      .sort((a, b) => (q.order === "asc" ? 1 : -1) * (a[sort] - b[sort])),
    q,
  )
}
function accounts(s, q, id) {
  const rows = s.db
    .all(`SELECT a.id,a.userId,a.uid,a.name,a.nickname,a.enabled,a.paused,a.time,a.login,a.created,a.error,u.qq,u.nickname owner,u.disabled,
 count(*) FILTER(WHERE c.kind='friend') friends,count(*) FILTER(WHERE c.kind='group') groups,
 (SELECT max(updated) FROM results WHERE accountId=a.id) lastRun FROM accounts a JOIN users u ON u.id=a.userId LEFT JOIN chats c ON c.accountId=a.id AND c.selected GROUP BY a.id`)
  if (id) return found(rows.find(r => r.id === id))
  return page(
    rows.filter(
      r =>
        (!q.userId || q.userId === r.userId) &&
        (!q.login || r.login === q.login) &&
        [r.qq, r.owner, r.name, r.nickname, r.uid].some(x => x.includes(q.search || "")),
    ),
    q,
  )
}
function diagnostics(s) {
  const installed = fs.existsSync(binary)
  let build = null
  try {
    build = JSON.parse(fs.readFileSync(path.join(root, "artifacts/native.json"), "utf8")).revision
  } catch {}
  return {
    version,
    bridge: { installed, build },
    db: {
      bytes: s.db.one("PRAGMA page_count").page_count * s.db.one("PRAGMA page_size").page_size,
      connected: s.db.one("SELECT 1 ok").ok === 1,
    },
    queue: s.queue.counts(),
    schedule: s.cfg.schedule,
    web: {
      listening: !!s.server?.listening,
      port: s.server?.address()?.port ?? (s.cfg.web.mountToTrss ? null : s.cfg.web.port),
      mode: s.web?.prefix ? "mounted" : "standalone",
      path: (s.web?.prefix || "") + "/",
      deployed: fs.existsSync(path.join(root, "web/dist/index.html")),
    },
    quotes: quoteCount,
    templateValid: true,
  }
}
function feedback(s, q) {
  const code = String(q.code || "").trim()
  const recent = s.db
    .all(
      `SELECT t.id taskId,coalesce(m.feedbackCode,'') feedbackCode,t.day,t.source,t.status,t.created,t.finished,u.qq,u.nickname owner,
       count(*) total,count(*) FILTER(WHERE r.status='success') success,count(*) FILTER(WHERE r.status='failed') failed,count(*) FILTER(WHERE r.status='unknown') unknown,count(*) FILTER(WHERE r.status='skipped') skipped,count(*) FILTER(WHERE r.status='cancelled') cancelled
       FROM tasks t JOIN users u ON u.id=t.userId JOIN results r ON r.taskId=t.id LEFT JOIN task_meta m ON m.taskId=t.id
       GROUP BY t.id HAVING failed>0 OR unknown>0 ORDER BY t.created DESC LIMIT 20`,
    )
  if (!code) return { query: "", version, task: null, recent }
  const upper = code.toUpperCase()
  const task = s.db.one(
    `SELECT t.id,t.userId,t.source,t.day,t.status,t.created,t.finished,coalesce(m.feedbackCode,'') feedbackCode
     FROM tasks t LEFT JOIN task_meta m ON m.taskId=t.id
     WHERE upper(coalesce(m.feedbackCode,''))=? OR t.id=?`,
    upper,
    code,
  )
  found(task)
  const user = s.db.one("SELECT id,adapter,bot,qq,nickname,disabled FROM users WHERE id=?", task.userId)
  const counters = `count(*) total,count(*) FILTER(WHERE status='success') success,count(*) FILTER(WHERE status='failed') failed,count(*) FILTER(WHERE status='skipped') skipped,count(*) FILTER(WHERE status='unknown') unknown,count(*) FILTER(WHERE status='cancelled') cancelled,count(*) FILTER(WHERE status NOT IN ('queued','sending')) completed`
  const summary = s.db.one(`SELECT ${counters} FROM results WHERE taskId=?`, task.id)
  const accounts = s.db.all(
    `SELECT r.accountId,a.name,a.uid,a.login,${counters} FROM results r JOIN accounts a ON a.id=r.accountId WHERE r.taskId=? GROUP BY r.accountId`,
    task.id,
  )
  const errors = s.runner.errorSummary(task.id)
  // Strictly privacy-isolated: never expose friend names, convId, private templates, or message text.
  const items = s.db
    .all(
      `SELECT r.accountId,a.name accountName,r.kind,r.status,r.reason,d.httpStatus,coalesce(d.bizCode,'') bizCode,coalesce(d.checkCode,'') checkCode,coalesce(d.detail,'') detail,r.updated
       FROM results r JOIN accounts a ON a.id=r.accountId LEFT JOIN result_diag d USING(taskId,accountId,convId)
       WHERE r.taskId=? AND r.status IN ('failed','unknown','cancelled')
       ORDER BY r.updated DESC LIMIT 200`,
      task.id,
    )
    .map(r => ({
      ...r,
      httpStatus: r.httpStatus ?? null,
      bizCode: r.bizCode || "",
      checkCode: r.checkCode || "",
      detail: diagnosticDetail(r.reason, r.detail),
    }))
  return {
    query: code,
    version,
    task: {
      taskId: task.id,
      feedbackCode: task.feedbackCode,
      day: task.day,
      source: task.source,
      status: task.status,
      created: task.created,
      finished: task.finished,
      user,
      summary,
      accounts,
      errors,
      items,
    },
    recent,
  }
}
export const queries = {
  "/overview": s => overview(s),
  "/users": (s, q) => users(s, q),
  "/users/:id": (s, q, id) => {
    const user = found(s.db.one("SELECT * FROM users WHERE id=?", id))
    return { ...user, overview: overview(s, id) }
  },
  "/users/:id/accounts": (s, q, id) => accounts(s, { ...q, userId: id }),
  "/users/:id/statistics": (s, q, id) => statistics(s, id, q.days),
  "/accounts": (s, q) => accounts(s, q),
  "/accounts/:id": (s, q, id) => accounts(s, q, id),
  "/accounts/:id/history": (s, q, id) =>
    page(
      s.db.all(
        `SELECT r.taskId,t.source,t.created,t.finished,r.day,count(*) total,count(*) FILTER(WHERE r.status='success') success,count(*) FILTER(WHERE r.status='failed') failed,count(*) FILTER(WHERE r.status='skipped') skipped,count(*) FILTER(WHERE r.status='unknown') unknown FROM results r JOIN tasks t ON t.id=r.taskId WHERE accountId=? GROUP BY r.taskId ORDER BY t.created DESC`,
        id,
      ),
      q,
    ),
  "/statistics": (s, q) => statistics(s, null, q.days),
  "/diagnostics": diagnostics,
  "/queue": s => s.queue.counts(),
  "/failures": s =>
    s.db.all(
      `SELECT reason,count(*) count FROM results WHERE status IN ('failed','unknown') GROUP BY reason ORDER BY count DESC`,
    ),
  "/template": s => ({ template: s.cfg.message.template, variables }),
  "/template/preview": (s, q, id, body) => preview(body, s.cfg.message.includeSource, s.now()),
  "/yiyan": () => quote(),
  "/audit-logs": (s, q) => page(s.db.all("SELECT * FROM audit ORDER BY id DESC"), q),
  "/feedback": (s, q) => feedback(s, q),
}
