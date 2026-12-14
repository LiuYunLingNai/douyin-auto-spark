import { Resolver } from "node:dns/promises"
import { get } from "node:https"
import { BlockList, isIPv4, isIP } from "node:net"
import { networkInterfaces } from "node:os"
import { check, Problem } from "./common.js"

export const imageByteLimit = 5 * 1024 * 1024
const resolver = new Resolver({ timeout: 1500, tries: 2 })
const nonPublic = new BlockList()
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
])
  nonPublic.addSubnet(address, prefix)

const redirects = new Set([301, 302, 303, 307, 308])

function parseLink(value, base) {
  check(typeof value === "string" && value.length <= 2048, "图片链接不能超过 2048 字符")
  let url
  try {
    url = new URL(value, base)
  } catch {
    throw new Problem("请输入完整的 HTTPS 图片直链")
  }
  check(
    url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      url.hostname.includes(".") &&
      !isIP(url.hostname) &&
      url.href.length <= 2048,
    "请使用公开网站的 HTTPS 图片直链",
  )
  return url
}

export async function downloadImage(
  link,
  {
    resolve = name => resolver.resolve4(name),
    request = (url, options) => new Promise((ok, fail) => get(url, options, ok).on("error", fail)),
  } = {},
) {
  let url = parseLink(link)
  const signal = AbortSignal.timeout(12_000)
  const local = new Set(
    Object.values(networkInterfaces())
      .flat()
      .map(item => item.address),
  )
  try {
    for (let hop = 0; hop <= 3; hop++) {
      const addresses = await resolve(url.hostname)
      check(
        addresses.length &&
          addresses.every(ip => isIPv4(ip) && !local.has(ip) && !nonPublic.check(ip)),
        "服务器未能将图片域名解析为公网地址",
        422,
      )
      signal.throwIfAborted()
      const res = await request(url, {
        signal,
        agent: false,
        family: 4,
        autoSelectFamily: false,
        // Pin the validated address while keeping the URL hostname for TLS.
        lookup: (_host, _options, callback) => callback(null, addresses[0], 4),
      })
      try {
        if (redirects.has(res.statusCode)) {
          check(hop < 3 && res.headers.location, "图片链接重定向无效或次数过多", 422)
          url = parseLink(res.headers.location, url)
          continue
        }
        check(res.statusCode === 200, `图源返回 HTTP ${res.statusCode}`, 422)
        check(!(Number(res.headers["content-length"]) > imageByteLimit), "图片不能超过 5 MiB", 413)
        const chunks = []
        let length = 0
        for await (const chunk of res) {
          length += chunk.length
          check(length <= imageByteLimit, "图片不能超过 5 MiB", 413)
          chunks.push(chunk)
        }
        return Buffer.concat(chunks, length)
      } finally {
        res.destroy()
      }
    }
  } catch (err) {
    if (err instanceof Problem) throw err
    throw new Problem(
      signal.aborted ? "下载图片超时" : "无法下载图片，请检查直链是否可公开访问",
      422,
    )
  }
}
