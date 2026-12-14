import { createHash } from "node:crypto"
import { imageSize } from "image-size"
import { check, found, id } from "./common.js"
import { validate } from "./template.js"
import { downloadImage, imageByteLimit as limit } from "./image-url.js"
const mime = { jpg: "image/jpeg", png: "image/png", gif: "image/gif" }
export function images(s) {
  const { run, one } = s.db
  const imports = new Set()
  function create(u, base64) {
    s.account.user(u)
    check(
      typeof base64 === "string" && base64.length <= 4 * Math.ceil(limit / 3),
      "图片不能超过 5 MiB",
    )
    const bytes = Buffer.from(base64, "base64")
    check(
      bytes.length && bytes.length <= limit && bytes.toString("base64") === base64,
      "图片数据无效",
    )
    return save(u, bytes)
  }
  async function fromUrl(u, url) {
    s.account.user(u)
    check(!imports.has(u) && imports.size < 4, "图片导入繁忙，请稍后再试", 429)
    imports.add(u)
    try {
      const bytes = await downloadImage(url)
      s.account.user(u)
      return save(u, bytes)
    } finally {
      imports.delete(u)
    }
  }
  function save(u, bytes) {
    let info
    try {
      info = imageSize(bytes)
    } catch {}
    check(
      info &&
        Object.hasOwn(mime, info.type) &&
        info.width > 0 &&
        info.height > 0 &&
        info.width * info.height <= 25000000,
      "仅支持 PNG、JPEG、GIF，最多 2500 万像素",
    )
    const hash = createHash("sha256").update(bytes).digest("hex")
    let key = one("SELECT id FROM images WHERE userId=? AND hash=?", u, hash)?.id
    if (!key) {
      clean()
      const used = one(
        "SELECT coalesce(sum(length(content)),0) bytes FROM images WHERE userId=?",
        u,
      ).bytes
      check(
        used + bytes.length <= 100 * 1024 * 1024,
        "个人图片容量上限为 100 MiB，请先删除不用的图片",
        409,
      )
      key = id()
      run("INSERT INTO images VALUES(?,?,?,?,?,?)", key, u, hash, mime[info.type], bytes, s.now())
    } else run("UPDATE images SET created=? WHERE id=?", s.now(), key)
    return { id: key, marker: `{{image:${key}}}` }
  }
  function get(u, key) {
    return found(one("SELECT mime,content FROM images WHERE userId=? AND id=?", u, key))
  }
  function data(u, key) {
    const r = get(u, key)
    return { dataUrl: `data:${r.mime};base64,${Buffer.from(r.content).toString("base64")}` }
  }
  function owned(u, key) {
    return !!one("SELECT id FROM images WHERE userId=? AND id=?", u, key)
  }
  const referenced = `EXISTS(SELECT 1 FROM templates WHERE userId=images.userId AND instr(template,images.id)) OR EXISTS(SELECT 1 FROM accounts WHERE userId=images.userId AND instr(template,images.id)) OR EXISTS(SELECT 1 FROM chats JOIN accounts ON accountId=accounts.id WHERE accounts.userId=images.userId AND instr(chats.template,images.id))`
  function remove(u, key) {
    found(owned(u, key))
    check(
      run(`DELETE FROM images WHERE userId=? AND id=? AND NOT (${referenced})`, u, key).changes,
      "图片仍在模板、账号或会话中使用",
      409,
    )
    return { saved: true }
  }
  function clean() {
    run(`DELETE FROM images WHERE created<? AND NOT (${referenced})`, s.now() - 86400000)
  }
  return {
    create,
    fromUrl,
    get,
    data,
    remove,
    clean,
    owned,
    validate: (u, t) => validate(t, key => owned(u, key)),
    list: u =>
      s.db.all(
        "SELECT id,mime,length(content) bytes,created FROM images WHERE userId=? ORDER BY created DESC",
        u,
      ),
  }
}
