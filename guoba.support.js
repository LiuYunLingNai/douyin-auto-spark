import { actions } from "./guoba/actions.js"
import { load, save, defaults } from "./components/config.js"
import { active } from "./core/service.js"
import { errorText } from "./core/common.js"
const labels = {
  "web.mountToTrss": "挂载到 TRSS 网页服务",
  "web.host": "独立网页监听地址",
  "web.port": "独立网页监听端口",
  "web.baseUrl": "个人网页访问地址",
  "web.linkExpiresMinutes": "链接有效分钟",
  "web.sessionExpiresMinutes": "会话有效分钟",
  "schedule.time": "新账号默认时间（北京时间 HH:mm）",
  "schedule.enabled": "开启定时任务",
  "runner.concurrency": "并行账号上限",
  "history.retentionDays": "执行记录保留天数",
  "history.auditDays": "管理日志保留天数",
  "render.enabled": "启用可选图片渲染",
  "message.template": "全局文案",
  "message.includeSource": "随机一言附带出处",
}
const webHelp = {
  "web.mountToTrss": "开启后复用 TRSS 端口，页面路径为 /douyin-auto-spark/。重启生效。",
  "web.host": "独立模式使用，重启生效。",
  "web.port": "独立模式使用，重启生效。",
  "web.baseUrl":
    "填写访客能访问的 HTTP 或 HTTPS 地址，不含子路径。留空时，挂载模式使用 Bot.url，独立模式使用本机地址。",
}
export function supportGuoba() {
  return {
    pluginInfo: {
      name: "douyin-auto-spark",
      title: "抖音续火",
      description: "多用户抖音续火管理",
      version: "2.0.0",
      author: "LiuYunLingNai",
      icon: "ant-design:fire-filled",
    },
    configInfo: {
      actions,
      schemas: [
        { component: "Divider", label: "依赖安装" },
        {
          field: "download.githubMode",
          label: "GitHub 下载方式",
          component: "Select",
          defaultValue: "direct",
          componentProps: {
            options: [
              { label: "直连 GitHub", value: "direct" },
              { label: "GitHub 镜像", value: "mirror" },
            ],
          },
          bottomHelpMessage: "安装指令和命令行安装共用配置，优先使用本地文件。",
        },
        {
          field: "download.githubMirror",
          label: "GitHub 镜像地址",
          component: "Input",
          componentProps: { placeholder: "https://你的镜像地址" },
          bottomHelpMessage: "镜像模式使用 HTTP 或 HTTPS 前缀。下载后仍校验 SHA-256。",
        },
        { component: "Divider", label: "个人网页" },
        ...Object.entries(labels).map(([field, label]) => {
          const [section, key] = field.split(".")
          const type = typeof defaults[section][key]
          return {
            field,
            label,
            ...(webHelp[field] ? { bottomHelpMessage: webHelp[field] } : {}),
            component:
              type === "boolean"
                ? "Switch"
                : type === "number"
                  ? "InputNumber"
                  : field === "message.template"
                    ? "InputTextArea"
                    : "Input",
          }
        }),
      ],
      getConfigData: load,
      setConfigData(data, { Result }) {
        try {
          const next = save(data)
          let s
          try {
            s = active()
          } catch {}
          if (s) {
            next.web.mountToTrss = s.cfg.web.mountToTrss
            next.web.host = s.cfg.web.host
            next.web.port = s.cfg.web.port
            s.cfg = next
          }
          return Result.ok({}, "已保存。网页挂载模式、监听地址和端口需重启生效。")
        } catch (e) {
          return Result.error(errorText(e))
        }
      },
    },
  }
}
