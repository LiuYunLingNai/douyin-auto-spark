import { imageInput, webpSize } from './template-images.js'
import { groupMessageParts } from './message-template.js'
import { emojiName } from './template-emojis.js'

async function uploadImage(bot, source) {
  let bytes, size
  try {
    bytes = await imageInput(source)
    size = webpSize(bytes)
  } catch (error) {
    throw new Error(error.code === 'ENOENT' ? '本地图片不存在，请重新上传' : `读取图片失败，${error.message}`, { cause: error })
  }
  const image = await bot.upload(bytes).catch(error => {
    throw new Error(`上传图片失败，${error.message}`, { cause: error })
  })
  if (!image?.oid || !image.skey) throw new Error('上传图片失败，抖音未返回完整的图片信息')
  if (size) [image.cover_width, image.cover_height] = size
  if (!(image.cover_width > 0 && image.cover_height > 0)) throw new Error('图片尺寸无效，请检查原图或转换格式')
  return image
}

export async function sendTemplateMessages(bot, chatId, parts, imageCache = new Map(), onSent = () => {}) {
  const groups = groupMessageParts(parts)
  if (!groups.length) throw new Error('消息模板没有可发送的内容')
  for (const part of groups) {
    let body
    if (part.type === 'image') {
      if (!imageCache.has(part.source)) {
        const upload = uploadImage(bot, part.source)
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
      throw new Error('抖音未确认' + (body.type === 'image' ? '图片' : '文字') + '发送成功（状态码 ' + (result?.status ?? '未知') + '）' + check)
    }
    onSent()
  }
}
