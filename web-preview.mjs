import puppeteer from 'puppeteer'
import fs from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { renderSetupPage } from './components/web-setup.js'
import { renderAdminPage } from './components/admin-web.js'
import { renderDefaultTemplatePage } from './components/template-editor.js'
import { MESSAGE_CSS, heroHtml } from './components/web-theme.js'

const outDir = new URL('./.preview/', import.meta.url)
await fs.mkdir(outDir, { recursive: true })
const prefix = '/douyin-auto-spark'
const initial = {
  name: '我的抖音小号',
  targetNames: JSON.stringify(['张三', '李四', '家人群'], null, 2),
  messageTemplate: '{{friend}}，今天也要开开心心呀\n{{yiyan}}',
  email: 'user@example.com',
  successEmailEnabled: true,
}
const sessions = ['家人群', '张三', '李四', '同事，阿文', '大学室友'].map((name, index) => ({
  name, nickname: index === 1 ? '小张' : name, type: index ? 'friend' : 'group', hasHistory: index !== 3,
}))
const accounts = ['大号', '工作号备用机', '另一个用户的号'].map((name, index) => ({
  name, id: index + 1, userId: index === 2 ? '10002' : '10001', douyinUid: String(1234567890 + index), targetCount: 3 - index, hasCookie: index !== 1,
}))
const notice = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>${MESSAGE_CSS}</style>
<div class="msg-card">${heroHtml({ title: '链接无效或已过期' })}<p>请私聊机器人重新获取配置链接。</p></div></html>`
const setup = editing => renderSetupPage('TOKEN', initial, editing, prefix)
const admin = renderAdminPage('TOKEN', prefix)
const pages = [
  ['web-setup-add', setup(false), 960], ['web-setup-edit', setup(true), 960],
  ['web-setup-mobile', setup(false), 390], ['web-admin', admin, 1180],
  ['web-admin-mobile', admin, 390], ['web-expired', notice, 760],
  ['web-template', renderDefaultTemplatePage('TOKEN', prefix, initial.messageTemplate), 960],
]

const browser = await puppeteer.launch()
try {
  for (const [name, html, width] of pages) {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.setViewport({ width, height: 900, deviceScaleFactor: 2 })
    await page.setRequestInterception(true)
    page.on('request', request => {
      if (request.isNavigationRequest()) return request.respond({ contentType: 'text/html; charset=utf-8', body: html })
      const path = new URL(request.url()).pathname
      const items = path.endsWith('/admin/list') ? accounts : path.includes('/sessions/') ? sessions : []
      return request.respond({ contentType: 'application/json', body: JSON.stringify({ ok: true, items }) })
    })
    await page.goto('https://preview.invalid/' + name)
    if (name.startsWith('web-setup')) {
      await page.evaluate(() => {
        document.querySelector('#cookieText').value = '[]'
        document.querySelector('#loadSessions').click()
      })
      await page.waitForSelector('.picker-item')
      await page.evaluate(() => {
        const checked = document.querySelectorAll('.picker-item input:checked').length
        if (document.querySelector('#selectedCount').textContent !== '已选 ' + checked) throw Error('选择数量不一致')
      })
    }
    if (name.startsWith('web-admin')) await page.waitForSelector('#rows tr')
    if (errors.length) throw new Error(name + ' ' + errors.join('\n'))
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error(name + ' 页面溢出')
    await fs.writeFile(new URL(name + '.html', outDir), html)
    await page.screenshot({ path: fileURLToPath(new URL(name + '.png', outDir)), fullPage: true })
    await page.close()
    console.log(name + ' ✓')
  }
} finally {
  await browser.close()
}
