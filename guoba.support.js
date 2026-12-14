import { actions } from "./guoba/actions.js"
import { load, save, defaults } from "./components/config.js"
import { active } from "./core/service.js"
import { errorText } from "./core/common.js"
const labels = {
  "web.host": "监听地址（重启生效）",
  "web.port": "监听端口（重启生效）",
  "web.baseUrl": "个人网页 HTTPS 地址",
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
      schemas: Object.entries(labels).map(([field, label]) => {
        const [section, key] = field.split(".")
        const type = typeof defaults[section][key]
        return {
          field,
          label,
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
      getConfigData: load,
      setConfigData(data, { Result }) {
        try {
          const next = save(data)
          let s
          try {
            s = active()
          } catch {}
          if (s) {
            next.web.host = s.cfg.web.host
            next.web.port = s.cfg.web.port
            s.cfg = next
          }
          return Result.ok({}, "已保存，监听地址和端口需重启生效")
        } catch (e) {
          return Result.error(errorText(e))
        }
      },
    },
  }
}
