import { createHash, randomUUID } from 'node:crypto'
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'

let installing = false
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

export function isInstallingJumpbyte() {
  return installing
}

export function downloadUrl(url, settings = {}) {
  if (!settings.githubMode || settings.githubMode === 'direct') return url
  if (settings.githubMode !== 'mirror') throw new Error('GitHub 下载方式无效')
  const prefix = String(settings.githubMirror || '').trim()
  let parsed
  try { parsed = new URL(prefix) } catch { throw new Error('请填写完整的 GitHub 镜像地址') }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('GitHub 镜像地址需为不带账号、参数和片段的 HTTP/HTTPS 地址')
  }
  return prefix.replace(/\/+$/, '') + '/' + url
}

export async function installJumpbyte({ file, settings = {} } = {}) {
  if (installing) throw new Error('正在安装 JumpByte，请稍后再试')
  installing = true
  let temporary
  try {
    const { tag, hashes } = JSON.parse(await readFile(new URL('./release.json', import.meta.url), 'utf8'))
    const platform = process.platform === 'win32' ? 'windows' : process.platform
    const arch = process.arch === 'x64' ? 'amd64' : process.arch
    const target = platform + '-' + arch
    if (!Object.hasOwn(hashes, target)) throw new Error('暂未提供 ' + target + ' 预编译版，请使用 pnpm run build:jumpbyte')
    const extension = platform === 'windows' ? '.exe' : ''
    const asset = 'jumpbyte-' + target + extension
    const directory = new URL('../artifacts/', import.meta.url)
    const destination = new URL('jumpbyte' + extension, directory)
    const current = await readFile(destination).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (current && digest(current) === hashes[target]) {
      if (!extension) await chmod(destination, 0o755)
      return { target, tag, skipped: true }
    }
    let bytes
    if (file) {
      bytes = await readFile(file)
    } else {
      const url = downloadUrl('https://github.com/LiuYunLingNai/douyin-auto-spark/releases/download/' + tag + '/' + asset, settings)
      const response = await fetch(url, { signal: AbortSignal.timeout(120000) })
      if (!response.ok) {
        await response.body?.cancel()
        throw new Error('下载失败，HTTP ' + response.status)
      }
      const chunks = []
      let length = 0
      for await (const chunk of response.body) {
        length += chunk.length
        if (length > 64 * 1024 * 1024) throw new Error('下载文件超过 64 MB，请检查镜像地址')
        chunks.push(chunk)
      }
      bytes = Buffer.concat(chunks)
    }
    if (digest(bytes) !== hashes[target]) throw new Error('SHA-256 校验失败，请确认文件平台和版本')
    await mkdir(directory, { recursive: true })
    temporary = new URL('jumpbyte-' + randomUUID() + '.tmp', directory)
    await writeFile(temporary, bytes, { mode: 0o755, flag: 'wx' })
    await rename(temporary, destination)
    if (!extension) await chmod(destination, 0o755)
    return { target, tag, skipped: false }
  } finally {
    try { if (temporary) await rm(temporary, { force: true }) }
    finally { installing = false }
  }
}
