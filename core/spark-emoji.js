import { check } from "./common.js"

const cdn = /\.(?:douyinpic|douyinstatic|byteimg|douyincdn|pstatp|douyin|douyinvod)\.com$/i

export function sparkEmojiLink(value, now) {
  const url = typeof value === "string" && value.length <= 2048 && URL.parse(value.trim())
  check(
    url && url.protocol === "https:" && !url.username && !url.password && !url.port &&
      !url.hash && cdn.test(url.hostname) && url.pathname !== "/",
    "请输入抖音原生续火花的 HTTPS CDN 地址",
  )
  const expiration = url.searchParams.getAll("x-expires")
  check(expiration.length <= 1, "表情地址有效期无效")
  let expires = null
  if (expiration.length) {
    check(/^\d{1,12}$/.test(expiration[0]), "表情地址有效期无效")
    expires = Number(expiration[0]) * 1000
    check(expires > now, "续火花地址已过期，请换一个")
  }
  return { url: url.href, expires }
}
