import plugin from '../../../lib/plugins/plugin.js'
import { update as Update } from '../../other/update.js'
import { closeAllBots, hasActiveBots } from '../components/douyin.js'
import { isSparkRunning } from '../components/runner.js'
import { installJumpbyte, isInstallingJumpbyte } from '../bridge/installer.mjs'
import { getConfig } from '../components/config.js'

const PLUGIN_NAME = 'douyin-auto-spark'

export class DouyinAutoSparkUpdate extends plugin {
  constructor() {
    super({
      name: '抖音续火更新',
      dsc: '更新抖音续火 Yunzai 插件',
      event: 'message',
      priority: 10,
      rule: [
        {
          reg: '^#抖音安装依赖$',
          fnc: 'installDependency',
          permission: 'master',
          log: false,
        },
        {
          reg: '^#抖音插件更新$',
          fnc: 'update',
          log: false,
        },
        {
          reg: '^#抖音插件强制更新$',
          fnc: 'update',
          log: false,
        },
        {
          reg: '^#抖音插件更新日志$',
          fnc: 'updateLog',
          log: false,
        },
      ],
    })
  }

  async installDependency(e = this.e) {
    if (!e?.isMaster) return this.reply('只有主人可以安装抖音续火依赖')
    if (isInstallingJumpbyte()) return this.reply('正在安装 JumpByte，请稍后再试')
    if (isSparkRunning() || hasActiveBots()) return this.reply('抖音账号正在使用，请等待续火、扫码或会话读取结束后再安装')
    try {
      const task = installJumpbyte({ settings: getConfig().download })
      const [result] = await Promise.all([
        task,
        Promise.resolve().then(() => this.reply('正在安装当前平台的 JumpByte，完成后会通知结果。')).catch(() => {}),
      ])
      return this.reply(result.skipped
        ? 'JumpByte 已是当前版本，校验通过，无需重复下载。'
        : 'JumpByte 安装成功（' + result.target + '），现在可以扫码或续火。')
    } catch (error) {
      return this.reply('JumpByte 安装失败，' + error.message + '。可在锅巴中调整 GitHub 下载方式后重试。')
    }
  }

  async update(e = this.e) {
    if (!e?.isMaster) return this.reply('只有主人可以更新抖音续火插件')
    if (isInstallingJumpbyte()) return this.reply('依赖正在安装，请完成后再更新插件')
    // 更新前要断开全部连接，续火途中断开会让剩下的会话发送失败
    if (isSparkRunning()) return this.reply('续火正在执行，请等本轮结束后再更新')
    e.msg = `#${e.msg?.includes('强制') ? '强制' : ''}更新${PLUGIN_NAME}`
    const updater = new Update(e)
    updater.e = e
    // 更新会替换磁盘上的插件文件，先释放正在运行的抖音长连接，避免更新后连接悬空
    try {
      closeAllBots()
    } catch (error) {
      logger?.warn?.(`[抖音续火] 更新前关闭抖音连接失败：${error?.message || error}`)
    }
    return updater.update()
  }

  async updateLog(e = this.e) {
    const updater = new Update()
    updater.e = e
    if (await updater.getPlugin(PLUGIN_NAME)) return this.reply(await updater.getLog(PLUGIN_NAME))
    return this.reply('未找到抖音续火插件 Git 仓库')
  }
}
