import { createHash, randomUUID } from 'node:crypto'
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const { tag, hashes } = JSON.parse(await readFile(new URL('./release.json', import.meta.url), 'utf8'))
const platform = process.platform === 'win32' ? 'windows' : process.platform
const arch = process.arch === 'x64' ? 'amd64' : process.arch
const target = platform + '-' + arch
const extension = platform === 'windows' ? '.exe' : ''
const asset = 'jumpbyte-' + target + extension
const directory = new URL('../artifacts/', import.meta.url)
const destination = fileURLToPath(new URL('jumpbyte' + extension, directory))
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

async function install() {
  if (!Object.hasOwn(hashes, target)) throw new Error('暂未提供 ' + target + ' 预编译版，请使用 pnpm run build:jumpbyte')
  const current = await readFile(destination).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (current && digest(current) === hashes[target]) return
  let bytes
  if (process.argv[2]) {
    bytes = await readFile(process.argv[2])
  } else {
    const url = 'https://github.com/LiuYunLingNai/douyin-auto-spark/releases/download/' + tag + '/' + asset
    console.log('下载 ' + url)
    const response = await fetch(url, { signal: AbortSignal.timeout(120000) })
    if (!response.ok) throw new Error('下载失败，HTTP ' + response.status)
    bytes = Buffer.from(await response.arrayBuffer())
  }
  if (digest(bytes) !== hashes[target]) throw new Error('SHA-256 校验失败，请确认文件平台和版本')
  await mkdir(directory, { recursive: true })
  const temporary = destination + '.' + randomUUID()
  try {
    await writeFile(temporary, bytes, { mode: 0o755, flag: 'wx' })
    await rename(temporary, destination)
  } finally {
    await rm(temporary, { force: true })
  }
}

try {
  await install()
  if (!extension) await chmod(destination, 0o755)
  console.log('JumpByte 已就绪 ' + target + ' ' + tag)
} catch (error) {
  console.error(error.message + '。也可以手动下载对应版本的 ' + asset + '，运行 node bridge/install.mjs 文件路径')
  process.exitCode = 1
}
