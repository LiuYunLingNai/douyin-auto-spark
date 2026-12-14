import { active } from "../core/service.js"
import { check, found, errorText, text } from "../core/common.js"
const operations = [
  "disableUser",
  "enableUser",
  "deleteUser",
  "pauseAccount",
  "resumeAccount",
  "unbindAccount",
]
export function manage(s, action, args) {
  const { one, run, tx } = s.db
  let u = null,
    a = null
  const audit = ok =>
    run(
      `INSERT INTO audit(created,actor,action,userId,accountId,ok) VALUES(?,'guoba',?,?,?,?)`,
      s.now(),
      action,
      u,
      a,
      ok,
    )
  try {
    check(operations.includes(action))
    u = text(args?.userId, 64)
    found(one("SELECT id FROM users WHERE id=?", u))
    if (action.endsWith("Account")) {
      a = text(args?.accountId, 64)
      found(one("SELECT id FROM accounts WHERE id=? AND userId=?", a, u))
    }
    check(args.confirm === `${action}:${a || u}`, "请确认操作和目标")
    tx(() => {
      if (action === "deleteUser") {
        s.account.revoke(u)
        run("DELETE FROM users WHERE id=?", u)
      } else if (action === "unbindAccount") s.account.remove(u, a)
      else if (a) {
        const pause = action === "pauseAccount"
        run("UPDATE accounts SET paused=? WHERE id=?", +pause, a)
        if (pause) s.queue.cancel(j => j.key === a && j.kind === "scheduled")
      } else {
        const disable = action === "disableUser"
        run("UPDATE users SET disabled=? WHERE id=?", +disable, u)
        if (disable) s.account.revoke(u)
      }
      audit(1)
    })
    return { saved: true }
  } catch (e) {
    audit(0)
    throw e
  }
}
export const actions = Object.assign(
  Object.create(null),
  Object.fromEntries(
    operations.map(name => [
      name,
      (args, { Result }) => {
        try {
          return Result.ok(manage(active(), name, Array.isArray(args) ? args[0] : args), "已执行")
        } catch (e) {
          return Result.error(errorText(e))
        }
      },
    ]),
  ),
)
