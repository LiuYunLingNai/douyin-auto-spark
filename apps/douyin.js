import { check, errorText, found } from "../core/common.js"
import { help, replyView } from "../components/reply.js"
export const patterns = [
  "^#抖音添加账号$",
  "^#抖音取消添加$",
  "^#抖音账号列表$",
  "^#抖音删除账号\\s+.+$",
  "^#抖音修改账号\\s+.+$",
  "^#(?:抖音)?续火(?:\\s*(?:帮助|.+))?$",
]
export async function dispatch(s, e) {
  const msg = String(e.msg),
    privateChat = e.isPrivate && !e.isGroup
  const view = (type, data) => replyView(e, type, data, s.cfg.render.enabled)
  try {
    const isSpark = /^#(?:抖音)?续火/.test(msg),
      arg = msg.replace(/^#(?:抖音)?续火/, "").trim()
    if (isSpark && arg === "帮助")
      return view("help", { commands: e.isMaster ? [...help, "#抖音安装依赖"] : help })
    if (!privateChat && !isSpark) {
      await e.reply("请私聊机器人管理账号")
      return true
    }
    const u = s.account.identify({
      adapter: e.bot?.adapter?.id || e.bot?.adapter?.name || "TRSS",
      bot: e.self_id,
      qq: e.user_id,
      nickname: e.sender?.nickname,
    })
    const accounts = s.account.list(u)
    if (isSpark) {
      check(arg !== "全部", "请发送 #续火 执行自己的全部账号")
      const accountId = arg ? found(accounts.find(x => x.name === arg)).id : null
      const { id } = s.runner.start(u, { accountId })
      await s.runner.wait(id)
      const {
        accounts: results,
        feedbackCode,
        version,
        errors,
        total,
        success,
        failed,
        skipped,
        unknown,
        cancelled,
      } = s.runner.read(u, id)
      const data = {
        feedbackCode,
        version,
        errors,
        summary: { total, success, failed, skipped, unknown, cancelled },
      }
      if (privateChat) data.accounts = results
      return view("spark-result", data)
    }
    if (msg === "#抖音账号列表")
      return view("account-list", {
        accounts: accounts.map(({ name, targets, enabled, paused, login, time }) => ({
          name,
          targets,
          enabled,
          paused,
          login,
          time,
        })),
      })
    if (msg === "#抖音取消添加") {
      s.account.revokeLinks(u)
      await e.reply("未使用的链接已失效")
      return true
    }
    let accountId = null
    if (msg !== "#抖音添加账号") {
      const name = msg.replace(/^#抖音(?:修改|删除)账号\s+/, "").trim()
      accountId = found(accounts.find(a => a.name === name)).id
      if (msg.startsWith("#抖音删除账号")) {
        s.account.remove(u, accountId)
        await e.reply("已解除账号绑定")
        return true
      }
    }
    check(s.server?.listening, "个人网页服务尚未启动", 503)
    await e.reply(
      `个人配置链接（${s.cfg.web.linkExpiresMinutes} 分钟内有效，请勿转发）\n${s.account.issue(u, accountId)}`,
    )
  } catch (e1) {
    await e.reply(privateChat ? errorText(e1) : "暂时无法执行，请私聊查看账号状态")
  }
  return true
}
