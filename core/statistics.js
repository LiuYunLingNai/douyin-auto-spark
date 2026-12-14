import { check, day } from "./common.js"
const counts = `count(*) FILTER(WHERE status='success') success,count(*) FILTER(WHERE status='failed') failed,count(*) FILTER(WHERE status='skipped') skipped,count(*) FILTER(WHERE status='unknown') unknown,count(*) FILTER(WHERE status='cancelled') cancelled`
export function overview(s, u = null) {
  const { one, all } = s.db,
    today = day(s.now())
  const targets = one(
    `SELECT count(*) total,count(*) FILTER(WHERE kind='friend') friends,count(*) FILTER(WHERE kind='group') groups FROM chats JOIN accounts ON accounts.id=accountId WHERE selected=1 AND (? IS NULL OR userId=?)`,
    u,
    u,
  )
  const accounts = one(
    `SELECT count(*) total,count(*) FILTER(WHERE login='online') online,count(*) FILTER(WHERE login='expired') expired FROM accounts WHERE (? IS NULL OR userId=?)`,
    u,
    u,
  )
  const sent = one(
    `SELECT ${counts} FROM results JOIN accounts ON accounts.id=accountId WHERE day=? AND (? IS NULL OR userId=?)`,
    today,
    u,
    u,
  )
  const last = one(
    `SELECT max(created) AS ts FROM tasks WHERE source='scheduled' AND (? IS NULL OR userId=?)`,
    u,
    u,
  ).ts
  const upcoming = all(
    `SELECT time,scheduled FROM accounts a JOIN users u ON u.id=a.userId WHERE (? IS NULL OR a.userId=?) AND a.enabled AND NOT a.paused AND NOT u.disabled AND a.login<>'expired' AND EXISTS(SELECT 1 FROM chats WHERE accountId=a.id AND selected)`,
    u,
    u,
  )
  const next = s.cfg.schedule.enabled
    ? upcoming
        .map(r =>
          r.scheduled === today
            ? Date.parse(`${day(s.now() + 86400000)}T${r.time}:00+08:00`)
            : Math.max(s.now(), Date.parse(`${today}T${r.time}:00+08:00`)),
        )
        .sort((a, b) => a - b)[0]
    : null
  const result = {
    day: today,
    targets,
    accounts,
    sent,
    lastScheduled: last,
    nextScheduled: next ?? null,
  }
  if (!u)
    Object.assign(result, {
      users: one(
        "SELECT count(*) total,count(*) FILTER(WHERE disabled) disabled,count(*) FILTER(WHERE NOT disabled) enabled FROM users",
      ),
      queue: s.queue.counts(),
    })
  return result
}
export function statistics(s, u = null, days = 7) {
  days = Number(days)
  check([7, 30].includes(days), "仅支持 7 或 30 天")
  const { all } = s.db
  const trend = Array.from({ length: days }, (_, i) => ({
    day: day(s.now() - (days - i - 1) * 86400000),
    success: 0,
    failed: 0,
    unknown: 0,
    skipped: 0,
    cancelled: 0,
    friends: 0,
    groups: 0,
    manual: 0,
    scheduled: 0,
    avgMs: 0,
    active: 0,
    newAccounts: 0,
    newUsers: 0,
  }))
  const index = new Map(trend.map(x => [x.day, x]))
  const since = trend[0].day
  const merge = rows => {
    for (const r of rows) if (index.has(r.day)) Object.assign(index.get(r.day), r)
  }
  merge(
    all(
      `SELECT day,${counts},count(*) FILTER(WHERE kind='friend' AND status='success') friends,count(*) FILTER(WHERE kind='group' AND status='success') groups FROM results JOIN accounts ON accounts.id=accountId WHERE day>=? AND (? IS NULL OR userId=?) GROUP BY day`,
      since,
      u,
      u,
    ),
  )
  merge(
    all(
      `SELECT day,count(*) FILTER(WHERE source<>'scheduled') manual,count(*) FILTER(WHERE source='scheduled') scheduled,coalesce(round(avg(finished-created)),0) avgMs FROM tasks WHERE day>=? AND (? IS NULL OR userId=?) GROUP BY day`,
      since,
      u,
      u,
    ),
  )
  merge(
    all(
      `SELECT day,count(*) active FROM activity WHERE day>=? AND (? IS NULL OR userId=?) GROUP BY day`,
      since,
      u,
      u,
    ),
  )
  for (const [table, field, key] of [
    ["accounts", "newAccounts", "userId"],
    ["users", "newUsers", "id"],
  ])
    merge(
      all(
        `SELECT date(created/1000,'unixepoch','+8 hours') day,count(*) ${field} FROM ${table} WHERE (? IS NULL OR ${key}=?) GROUP BY day`,
        u,
        u,
      ),
    )
  for (const r of trend) {
    const n = r.success + r.failed + r.unknown
    r.successRate = n ? r.success / n : null
  }
  return trend
}
