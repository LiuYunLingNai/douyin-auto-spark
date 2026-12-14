import assert from "node:assert/strict"
import { Readable } from "node:stream"
import test from "node:test"
import { downloadImage, imageByteLimit } from "../core/image-url.js"

function response(statusCode, headers = {}, chunks = []) {
  return Object.assign(Readable.from(chunks), { statusCode, headers })
}

test("图链导入固定公网地址，验证跳转并保留图片原始字节", async () => {
  const bytes = Buffer.from("original-bytes")
  const calls = []
  const result = await downloadImage("https://images.example.com/start", {
    resolve: async host => [host === "images.example.com" ? "8.8.8.8" : "1.1.1.1"],
    async request(url, opts) {
      opts.lookup(url.hostname, {}, (_, ip) => calls.push([url.hostname, ip]))
      return calls.length === 1
        ? response(302, { location: "https://cdn.example.com/pic.gif" })
        : response(200, {}, [bytes])
    },
  })
  assert.deepEqual(result, bytes)
  assert.deepEqual(calls, [
    ["images.example.com", "8.8.8.8"],
    ["cdn.example.com", "1.1.1.1"],
  ])
})

test("图链导入阻止非公网跳转和超限内容", async () => {
  let attempts = 0
  const resolve = async host => [host === "images.example.com" ? "8.8.8.8" : "169.254.169.254"]
  await assert.rejects(
    downloadImage("https://images.example.com/pic", {
      resolve,
      async request() {
        attempts++
        return response(302, { location: "https://local.example.com/" })
      },
    }),
    /公网地址/,
  )
  assert.equal(attempts, 1)
  await assert.rejects(downloadImage("https://127.0.0.1/pic", { resolve }), /公开网站/)
  await assert.rejects(
    downloadImage("https://images.example.com/pic", {
      resolve,
      request: async () => response(200, {}, [Buffer.alloc(imageByteLimit), Buffer.from("x")]),
    }),
    /5 MiB/,
  )
})
