import { expandDotPaths, getConfig, saveConfig } from '../components/config.js'
import { validateTemplate } from '../components/account-setup.js'
import { parseMessageTemplate } from '../components/message-template.js'
import { assertTemplateImages } from '../components/template-images.js'
import { templateActions } from './template-extension.js'

const schemas = [
  { component: 'Divider', label: '依赖安装' },
  {
    field: 'download.githubMode',
    label: 'GitHub 下载方式',
    component: 'Select',
    defaultValue: 'direct',
    componentProps: {
      options: [
        { label: '直连 GitHub', value: 'direct' },
        { label: 'GitHub 镜像', value: 'mirror' },
      ],
    },
    bottomHelpMessage: '保存后由主人发送 #抖音安装依赖，仅下载当前平台的预编译文件。命令行安装也使用此配置。',
  },
  {
    field: 'download.githubMirror',
    label: 'GitHub 镜像地址',
    component: 'Input',
    bottomHelpMessage: '使用镜像时填写完整 HTTP/HTTPS 前缀。下载地址按“镜像前缀/https://github.com/…”拼接，下载后仍校验 SHA-256。直连时忽略此项。',
    componentProps: { placeholder: 'https://你的镜像地址' },
  },
  {
    field: 'render.enabled',
    label: '图片卡片输出',
    bottomHelpMessage: '帮助、账号列表、续火结果渲染为图片卡片并附带快捷按钮；关闭后回退纯文字输出。',
    component: 'Switch',
    defaultValue: true,
  },
  {
    field: 'schedule.enabled',
    label: '启用定时续火',
    bottomHelpMessage: '关闭后不会按计划自动执行，仍可手动发送 #抖音续火。保存后立即生效。',
    component: 'Switch',
    defaultValue: true,
  },
  {
    field: 'schedule.cron',
    label: 'Cron 表达式',
    bottomHelpMessage: '使用 6 段（秒 分 时 日 月 周），例如每天 08:10：0 10 8 * * *。保存后会自动重新安排定时任务。',
    component: 'EasyCron',
    required: false,
    componentProps: { placeholder: '0 10 8 * * *' },
  },
  {
    field: 'message.includeSource',
    label: '一言附带出处',
    bottomHelpMessage: '未设置账号专属消息模板时，是否在随机一言后附带出处。',
    component: 'Switch',
    defaultValue: true,
  },
  {
    field: 'message.template',
    label: '默认消息模板',
    bottomHelpMessage: '直接编辑文字、图片和抖音表情，下方实时预览。表情选择器按图片和名称展示，选一个账号读取后点击添加。编辑完成后点击锅巴的“保存”。模板留空则发送随机一言；账号未填写专属模板时使用这份模板。',
    component: 'InputTextArea',
    componentProps: {
      sparkTemplateEditor: true,
      rows: 3,
      placeholder: '{{friend}}，今天的火花到账啦🔥\\n{{yiyan}}\\n——「{{from}}」\\n{{date}} {{weekday}}',
    },
    defaultValue: '{{friend}}，今天的火花到账啦🔥\\n{{yiyan}}\\n——「{{from}}」\\n{{date}} {{weekday}}',
  },
  { component: 'Divider', label: '网页账号配置' },
  {
    field: 'web.mountToTrss',
    label: '挂载到 TRSS 网页服务',
    bottomHelpMessage: '开启时页面路径为 /douyin-auto-spark；关闭后插件使用独立端口。添加账号可在群聊或私聊使用，修改账号必须私聊。',
    component: 'Switch',
    defaultValue: true,
  },
  {
    field: 'web.standalonePort',
    label: '独立网页端口',
    bottomHelpMessage: '仅在未挂载到 TRSS 时使用。端口需未被其他程序占用；修改端口后需重启云崽。',
    component: 'InputNumber',
    min: 1,
    max: 65535,
    defaultValue: 3065,
  },
  {
    field: 'web.standaloneHost',
    label: '独立网页监听地址',
    bottomHelpMessage: '仅在未挂载到 TRSS 时使用，修改后需重启云崽。留空自动判断：网页访问地址为空或是本机地址时只监听 127.0.0.1，否则监听全部网卡。',
    component: 'Input',
    placeholder: '留空自动；如 0.0.0.0 或 127.0.0.1',
  },
  {
    field: 'web.baseUrl',
    label: '网页访问地址',
    bottomHelpMessage: '机器人发出的链接以此地址开头，填写你点链接的那台设备能访问到的完整地址，端口要和实际服务端口一致，例如 http://192.168.1.10:2536。末尾斜杠可省略，但必须带 http:// 或 https://。留空时挂载模式取云崽的 Bot.url，独立模式取 http://127.0.0.1:独立端口（手机访问不到）。',
    component: 'Input',
    placeholder: 'http://192.168.1.10:2536',
  },
  {
    field: 'web.linkExpiresMinutes',
    label: '链接有效分钟数',
    bottomHelpMessage: '添加或修改账号时生成的网页链接有效时长，过期后需要重新向机器人发送命令。',
    component: 'InputNumber',
    min: 1,
    max: 60,
    defaultValue: 10,
  },
  {
    field: 'web.recallSetupMessageOnComplete',
    label: '账号保存后撤回链接',
    bottomHelpMessage: '账号添加或修改成功后撤回机器人发送的网页链接消息；关闭则保留链接直到过期。',
    component: 'Switch',
    defaultValue: false,
  },
  {
    field: 'web.setupMessageRecallSeconds',
    label: '网页链接自动撤回秒数',
    bottomHelpMessage: '网页链接发送后自动撤回的时间，0 表示不自动撤回；与“账号保存后撤回链接”可同时开启。',
    component: 'InputNumber',
    min: 0,
    max: 86400,
    defaultValue: 0,
  },
  { component: 'Divider', label: 'SMTP 邮件通知' },
  {
    field: 'smtp.enabled',
    label: '启用邮件通知',
    bottomHelpMessage: '开启后可向用户发送续火失败邮件；用户开启成功通知时也会使用此邮件配置。',
    component: 'Switch',
    defaultValue: false,
  },
  {
    field: 'smtp.host',
    label: 'SMTP 主机',
    bottomHelpMessage: '邮件服务商的 SMTP 服务器地址，例如 QQ 邮箱为 smtp.qq.com。',
    component: 'Input',
  },
  {
    field: 'smtp.port',
    label: 'SMTP 端口',
    bottomHelpMessage: '常用 SSL 端口为 465；非 SSL 服务通常使用 25、587 等端口。',
    component: 'InputNumber',
    min: 1,
    max: 65535,
    defaultValue: 465,
  },
  {
    field: 'smtp.secure',
    label: '启用 SSL',
    bottomHelpMessage: '端口为 465 时通常需要开启；请以邮件服务商的说明为准。',
    component: 'Switch',
    defaultValue: true,
  },
  {
    field: 'smtp.username',
    label: 'SMTP 用户名',
    bottomHelpMessage: '用于登录 SMTP 服务，通常填写完整邮箱地址。',
    component: 'Input',
  },
  {
    field: 'smtp.password',
    label: 'SMTP 授权码',
    bottomHelpMessage: '填写邮件服务商生成的 SMTP 授权码，不是邮箱登录密码。',
    component: 'InputPassword',
  },
  {
    field: 'smtp.from',
    label: '发件人',
    bottomHelpMessage: '邮件中显示的发件人地址；留空时使用 SMTP 用户名。',
    component: 'Input',
  },
]

export default {
  schemas,
  actions: templateActions,
  getConfigData: () => getConfig(),
  async setConfigData(data, { Result }) {
    // 全局模板写错占位符会让所有未设专属模板的账号续火失败，必须在保存前拦下
    const settings = expandDotPaths(data)
    try {
      const template = settings.message?.template
      if (typeof template === 'string') validateTemplate(template)
      if (typeof template === 'string') await assertTemplateImages(parseMessageTemplate(template))
    } catch (error) {
      return Result.error(`默认消息模板${error.message}`)
    }
    saveConfig(settings)
    return Result.ok({}, '保存成功')
  },
}
