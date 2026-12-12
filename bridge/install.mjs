import { installJumpbyte } from './installer.mjs'
import { getConfig } from '../components/config.js'

try {
  const result = await installJumpbyte({ file: process.argv[2], settings: getConfig().download })
  console.log('JumpByte 已就绪 ' + result.target + ' ' + result.tag + (result.skipped ? '，无需重复下载' : ''))
} catch (error) {
  console.error(error.message + '。请检查锅巴的 GitHub 下载配置，或运行 node bridge/install.mjs 文件路径进行离线安装')
  process.exitCode = 1
}
