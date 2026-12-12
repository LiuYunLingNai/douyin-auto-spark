import { imageInput } from './template-images.js'
import { groupMessageParts } from './message-template.js'
import { emojiName } from './template-emojis.js'

export async function sendTemplateMessages(bot, chatId, parts, imageCache = new Map(), onSent = () => {}) {
  const groups = groupMessageParts(parts)
  if (!groups.length) throw new Error('消息模板没有可发送的内容')
  for (const part of groups) {
    let body
    if (part.type === 'image') {
      if (!imageCache.has(part.source)) {
        const upload = imageInput(part.source).then(bytes => bot.upload(bytes))
        imageCache.set(part.source, upload)
        upload.catch(() => { if (imageCache.get(part.source) === upload) imageCache.delete(part.source) })
      }
      body = { type: 'image', image: await imageCache.get(part.source) }
    } else {
      const text = part.parts.map(item => item.type === 'text' ? item.text : emojiName(item.emoji)).join('')
      body = { type: 'text', text }
    }
    const result = await bot.send(chatId, body)
    if (result?.status !== 0 || !/^[1-9]\d*$/.test(result?.messageId || '') || (result.checkCode && result.checkCode !== 10502)) {
      const check = result?.checkCode ? '（审核码 ' + result.checkCode + '）' : ''
      throw new Error('抖音未确认消息发送成功（状态码 ' + (result?.status ?? '未知') + '）' + check)
    }
    onSent()
  }
}
