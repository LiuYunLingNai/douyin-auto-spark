import { createHash, randomUUID } from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { root, check, Problem } from "../core/common.js"
import { load } from "../components/config.js"

export function target(platform = process.platform, arch = process.arch) {
  const os = platform === "win32" ? "windows" : platform
  const cpu = arch === "x64" ? "amd64" : arch
  check(
    ["windows", "linux", "darwin"].includes(os) && ["amd64", "arm64"].includes(cpu),
    "暂不支持当前系统或架构",
  )
  const suffix = os === "windows" ? ".exe" : ""
  return { asset: `jumpbyte-${os}-${cpu}${suffix}`, name: `jumpbyte${suffix}` }
}
const hash = data => createHash("sha256").update(data).digest("hex")
async function read(file) {
  try {
    return await fs.readFile(file)
  } catch (e) {
    if (e.code !== "ENOENT") throw e
    return null
  }
}
async function download(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(90000) })
  check(res.ok, `下载失败（HTTP ${res.status}），请使用完整离线安装包`, res.status)
  const chunks = []
  let size = 0
  for await (const chunk of res.body) {
    size += chunk.byteLength
    check(size <= 64 * 1024 * 1024, "下载文件过大")
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
export async function install({
  dir = path.join(root, "artifacts"),
  platform = process.platform,
  arch = process.arch,
  fetchAsset = download,
  manifest,
  source,
  settings = {},
} = {}) {
  const { asset, name } = target(platform, arch)
  manifest ??= JSON.parse(await fs.readFile(new URL("./release.json", import.meta.url), "utf8"))
  const sha = manifest.hashes[asset]
  check(/^[a-f0-9]{64}$/.test(sha), "没有对应平台的校验信息")
  await fs.mkdir(dir, { recursive: true })
  const binary = path.join(dir, name),
    local = path.join(dir, asset)
  const current = await read(binary)
  const matched = !!current && hash(current) === sha
  if (!matched) {
    let data = await read(source || local)
    if (!data && !source) {
      const url = `https://github.com/LiuYunLingNai/douyin-auto-spark/releases/download/${encodeURIComponent(manifest.tag)}/${asset}`
      const mirror = settings.githubMode === "mirror"
      const prefix = mirror ? String(settings.githubMirror || "").replace(/\/+$/, "") : ""
      check(!mirror || prefix, "请先设置 GitHub 镜像地址")
      try {
        data = await fetchAsset(prefix ? `${prefix}/${url}` : url)
      } catch (e) {
        if (e instanceof Problem && e.status === 404)
          throw new Problem(`下载失败（HTTP 404），${mirror ? "镜像未找到" : "GitHub 未找到"} ${manifest.tag} 的 ${asset}，请检查发布文件或使用离线包`, 404)
        throw e
      }
    }
    check(data && hash(data) === sha, "JumpByte 校验失败，保留原文件")
    const tmp = path.join(dir, `.jumpbyte-${randomUUID()}.tmp`)
    try {
      await fs.writeFile(tmp, data, { flag: "wx", mode: 0o755 })
      if (platform !== "win32") await fs.chmod(tmp, 0o755)
      await fs.rename(tmp, binary)
    } finally {
      await fs.rm(tmp, { force: true })
    }
  } else if (platform !== "win32") await fs.chmod(binary, 0o755)
  await fs.writeFile(
    path.join(dir, "native.json"),
    JSON.stringify(
      { revision: manifest.revision, tag: manifest.tag, hashes: { [name]: sha } },
      null,
      2,
    ),
  )
  return `${asset} ${matched ? "已是当前版本" : "已安装"}，SHA-256 校验通过`
}
export async function installCommand(s, e, installer = install) {
  if (!e.isMaster) {
    await e.reply("只有机器人主人可以安装抖音续火依赖")
    return true
  }
  const { active, waiting } = s.queue.counts()
  if (s.installing || active || waiting) {
    await e.reply("正在安装或处理抖音任务，请稍后再试")
    return true
  }
  s.installing = true
  try {
    await e.reply("正在检查并安装 JumpByte…")
    let message
    try {
      message = await installer({ settings: s.cfg.download })
    } catch (err) {
      message = err instanceof Problem ? err.message : "安装失败，请检查网络、目录权限或使用离线包"
    }
    await e.reply(message)
  } finally {
    s.installing = false
  }
  return true
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(await install({ source: process.argv[2], settings: load().download }))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}
