import { randomInt } from "node:crypto"
import quotes from "../assets/yiyan.json" with { type: "json" }
import { check, text, bj } from "./common.js"
export const variables = {
  account: "账号别名",
  friend: "会话名称",
  date: "日期",
  weekday: "星期",
  time: "时间",
  yiyan: "随机一言",
  from: "一言出处",
}
export const quote = () => quotes[randomInt(quotes.length)]
export const quoteCount = quotes.length
const marker = /{{(image:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}|spark_emoji)}}/g
export function validate(value, ownsImage) {
  const s = text(value, 2000, true)
  let count = 0
  let sparkEmojiSeen = false
  const rest = s
    .replace(marker, (_, key) => {
      if (key === "spark_emoji") {
        check(!sparkEmojiSeen, "每份模板最多插入一个续火花")
        sparkEmojiSeen = true
        return "[续火花]"
      }
      check(++count <= 10, "每份模板最多 10 张图片")
      check(ownsImage?.(key.slice(6)), "图片不存在或不属于当前用户")
      return "[图片]"
    })
    .replace(/{{\s*(\w+)\s*}}/g, (_, key) => {
      check(Object.hasOwn(variables, key), `未知变量 ${key}`)
      return ""
    })
  check(!/{{|}}/.test(rest), "占位符无效")
  return s
}
export function preview(
  { template, account = "主号", friend = "小明" },
  includeSource = true,
  now = Date.now(),
  ownsImage,
) {
  const stamp = bj(now)
  const values = {
    account: text(account, 64),
    friend: text(friend, 512),
    date: stamp.slice(0, 10),
    time: stamp.slice(11),
    weekday: "星期" + "日一二三四五六"[new Date(now + 28800000).getUTCDay()],
    ...quote(),
  }
  const s =
    validate(template, ownsImage) || (includeSource ? "{{yiyan}}\\n——「{{from}}」" : "{{yiyan}}")
  // Interpret only the original template, never tokens inside a substituted nickname.
  const parts = []
  for (const [i, part] of s.split(marker).entries()) {
    if (i % 2) {
      parts.push(part === "spark_emoji"
        ? { type: "sparkEmoji", value: "续火花" }
        : { type: "image", value: part.slice(6) })
      continue
    }
    const value = part
      .replaceAll("\\n", "\n")
      .replace(/{{\s*(\w+)\s*}}/g, (_, key) => values[key])
      .trim()
    if (value) parts.push({ type: "text", value })
  }
  return {
    text: text(parts.map(p => p.type === "text" ? p.value : `[${p.type === "image" ? "图片" : "续火花"}]`).join("\n")),
    parts,
  }
}
